import "server-only";

// yönetici-kapsamı: kapali dosya: panel asistanı şubelerle sınırlı yöneticiye kapalı (K12)

import { and, asc, eq, gte } from "drizzle-orm";
import { z } from "zod";

import { splitSupplier } from "@/app/panel/faturalar/rules";
import { type BranchRow, type BranchScope, tumuDisindakiSubeIdleri } from "@/lib/branches";
import { debtLabel, invoiceLabel } from "@/lib/cari/account";
import { round2 } from "@/lib/cari/balance";
import { linkedInvoiceProblem, linkedInvoiceRefusal } from "@/lib/cari/match";
import { kisiKategorisi, personelKalemi } from "@/lib/calc/gider-artisi";
import { ayniOdeme, giderSuruyor, hatirlaticininGideri, paidFixedRatesOf } from "@/lib/cash-plan";
import { COMMISSION_CATEGORY } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import { kayitliKategori } from "@/lib/harcama-kayit-metin";
import { type InvoiceCategories, invoiceCategoryRoleLabel, isGoodsCategory, isMappableCategory } from "@/lib/invoice-categories";
import { GOODS_PART, invoiceParts } from "@/lib/invoice-split";
import { kararHata } from "@/lib/karar-hata-metin";
import { foldName } from "@/lib/mcp/answers/common";
import { appliedKeyOf } from "@/lib/price-hold";
import {
  addDays,
  FIXED_REMINDER_NOTE,
  fixedReminderAt,
  fixedReminderFollows,
  type PostponeBy,
  postponeDate,
  postponedFrom,
  postponeNote,
  reminderCategory,
  shiftMonth,
} from "@/lib/reminders";
import { assertPeriodOpen } from "@/server/closed-period";
import { loadHandledCashOuts, loadPendingCashOutInvoices, type PendingCashOutInvoice, scopeCashOutInvoiceState } from "@/server/data/cash-out-invoices";
import { kisiAdlariOku } from "@/server/data/icgoruler";
import { loadSplitLines } from "@/server/data/invoice-split";
import { loadTermDays } from "@/server/data/suppliers";
import { getDb, schema as s } from "@/server/db";
import { readInvoiceCategories } from "@/server/invoice-categories";
import { loadNotifySettings } from "@/server/notify/settings";
import { PRICE_KEY } from "@/server/parasut/keys";
import { UserError } from "@/server/user-error";

/*
 * Var olan hatırlatıcı, fatura ve kasadan alım kartlarının ortak okumaları (T24, docs/ASISTAN-ISLEMLER.md § 2.4; SALT OKUR).
 * Üç yer aynı okumayı kullanır: önizleme (kartın "eski" değeri ve bayatlık), uygulama (Geri al'ın "hâlâ bizim yazdığımız mı"
 * denetimi) ve doğrulama. Kaydın bütün alanları okunur: kartın göstermediği bir alan arada değiştiyse de geri alınmaz, çünkü
 * geri yazılan görüntü onu ezerdi.
 */

const db = () => getDb();

// ---------------------------------------------------------------- Hatırlatıcı

/** Hatırlatıcının insanın değiştirebildiği bütün alanları (`lastDoneAt` ISO metin; bağımsız değişken olarak saklanır) */
export const hatirlaticiHali = z.object({
  title: z.string(),
  kind: z.enum(["odeme", "vergi", "kira", "maas", "fatura", "diger"]),
  amount: z.number().nullable(),
  dueDate: z.string(),
  anchorDate: z.string(),
  repeat: z.enum(["none", "weekly", "monthly", "quarterly", "yearly"]),
  remindDaysBefore: z.number().int(),
  note: z.string().nullable(),
  active: z.boolean(),
  lastDoneAt: z.string().nullable(),
  branchId: z.string().nullable(),
  muhtasarRolu: z.enum(["muhtasar", "kira_stopaji", "degil"]).nullable(),
});
export type HatirlaticiHali = z.output<typeof hatirlaticiHali>;
const HATIRLATICI_ALANLARI = Object.keys(hatirlaticiHali.shape) as (keyof HatirlaticiHali)[];

type HatirlaticiSatiri = typeof s.reminders.$inferSelect;

/** Satırın hâli: kimlik ve açılış anı dışında her alan */
export const hatirlaticiHaliOf = (r: HatirlaticiSatiri): HatirlaticiHali => ({
  title: r.title,
  kind: r.kind,
  amount: r.amount,
  dueDate: r.dueDate,
  anchorDate: r.anchorDate,
  repeat: r.repeat,
  remindDaysBefore: r.remindDaysBefore,
  note: r.note,
  active: r.active,
  lastDoneAt: r.lastDoneAt ? r.lastDoneAt.toISOString() : null,
  branchId: r.branchId,
  muhtasarRolu: r.muhtasarRolu,
});

/** Hatırlatıcının şimdiki hâli; silindiyse null */
export async function hatirlaticiOku(id: number): Promise<HatirlaticiHali | null> {
  const [r] = await db().select().from(s.reminders).where(eq(s.reminders.id, id)).limit(1);
  return r ? hatirlaticiHaliOf(r) : null;
}

/** İki hâl aynı mı; `haric`: karşılaştırılmayan alanlar */
export const ayniHatirlatici = (a: HatirlaticiHali | null, b: HatirlaticiHali | null, haric: readonly (keyof HatirlaticiHali)[] = []): boolean =>
  a !== null && b !== null && HATIRLATICI_ALANLARI.every((k) => haric.includes(k) || a[k] === b[k]);

/**
 * Sabit giderin adını taşıyan hatırlatıcılar. `acik`: aynı ödemenin açık hatırlatıcısı (ikincisi açılmaz; kural eylemle ortak:
 * ayniOdeme), `kapali`: kapalısı var, `baskaSubede`: başka şubenin aynı adlı açık hatırlatıcıları (iki kira; kart yalnız uyarır)
 */
export async function giderinHatirlaticilari(ad: string, branchId: string | null) {
  const rows = await db().select({ ad: s.reminders.title, dueDate: s.reminders.dueDate, active: s.reminders.active, branchId: s.reminders.branchId }).from(s.reminders).orderBy(s.reminders.id);
  const bu = rows.filter((r) => ayniOdeme(r, { ad, branchId }));
  return { acik: bu.find((r) => r.active) ?? null, kapali: bu.some((r) => !r.active), baskaSubede: rows.filter((r) => r.active && !bu.includes(r) && foldName(r.ad) === foldName(ad)) };
}

/**
 * Kapanan hatırlatıcının ödemesini nakit planı kendi tahmininden saymayı sürdürür mü. Sıra planınkiyle aynı (src/lib/cash-plan.ts
 * classify): sabit gideri (hatirlaticininGideri, bu ay ve gelecek ay; yıllığı, biteni ve başlamamışı yayılmaz), her ay girilen harcama (bu ay ya da geçen ay girilmişse),
 * maaş ve SGK (bordrodan; sabit giderden açılan bordro değildir)
 */
export async function planTahminEder(r: Pick<HatirlaticiHali, "title" | "branchId" | "kind" | "note">, ay: string, branches: readonly BranchRow[]): Promise<boolean> {
  const yabanci = new Set(tumuDisindakiSubeIdleri(branches));
  const bu = (ad: string) => foldName(ad) === foldName(r.title);
  // para-kapsamı: küçük tablo, adla eşleşir; yabancı para birimli şubenin kalemi aşağıda düşer
  const giderler = await db().select().from(s.fixedExpenses).orderBy(asc(s.fixedExpenses.id));
  const turkLirasi = giderler.filter((x) => x.branchId === null || !yabanci.has(x.branchId));
  const aylar = [ay, shiftMonth(ay, 1)].map((m) => ({ m, f: hatirlaticininGideri(r, turkLirasi, m) }));
  if (aylar[0].f) return aylar.some(({ m, f }) => f && f.amount > 0 && f.period !== "yillik" && giderSuruyor(f, m));
  const girilen = await db()
    .selectDistinct({ ad: s.expenseCategories.name, bolum: s.expenseCategories.section })
    // para-kapsamı: yalnız kategorinin adı okunur, tutar toplanmaz
    .from(s.expenseEntries)
    .innerJoin(s.expenseCategories, eq(s.expenseCategories.id, s.expenseEntries.categoryId))
    .where(and(eq(s.expenseCategories.monthly, true), eq(s.expenseCategories.active, true), gte(s.expenseEntries.date, `${shiftMonth(ay, -1)}-01`)));
  if (girilen.some((x) => x.bolum !== "mal" && bu(x.ad))) return true;
  return ["maas", "sgk"].includes(reminderCategory(r.kind, r.title)) && !r.note?.startsWith(FIXED_REMINDER_NOTE);
}

/** Türü bunlardan biri seçilmiş hatırlatıcı ücret değildir: adına bakılmaz (dükkân sahibi bir çalışanın adaşı olabilir) */
const UCRET_DISI_TURLER: readonly HatirlaticiHali["kind"][] = ["kira", "vergi", "fatura"];

/**
 * Hatırlatıcının tutarı bir kişinin ücreti olabilir mi: öyleyse kart gösterir, modele gitmez (docs/ASISTAN-ISLEMLER.md § 2.4).
 * Türü maaş; bağlanabileceği bir sabit gider personelin (ayniOdeme, personelKalemi; ayına bakılmaz); ya da türü ödeme veya diğer olup adı ücreti
 * ya da bir kişiyi anıyor (kisiKategorisi). Muhtasar ve öteki vergiler kişinin değildir. Birden çok hâl verilirse biri yeter
 */
export async function kisiyeBagliHatirlatici(...haller: Pick<HatirlaticiHali, "title" | "kind" | "branchId">[]): Promise<boolean> {
  if (haller.some((h) => h.kind === "maas")) return true;
  const f = s.fixedExpenses;
  const [giderler, adlar] = await Promise.all([
    // para-kapsamı: küçük tablo, adla eşleşir; tutar okunmaz
    db().select({ id: f.id, name: f.name, branchId: f.branchId, section: f.section, panelGroup: f.panelGroup }).from(f),
    kisiAdlariOku(db()),
  ]);
  return haller.some((h) => {
    if (giderler.some((g) => personelKalemi(g) && ayniOdeme({ ad: h.title, branchId: h.branchId }, { ad: g.name, branchId: g.branchId }))) return true;
    if (UCRET_DISI_TURLER.includes(h.kind) || reminderCategory(h.kind, h.title) === "vergi") return false;
    return kisiKategorisi({ name: h.title, section: "genel", panelGroup: "diger" }, adlar);
  });
}

/**
 * Notun panelin yazdığı başı (ertelemenin "Ertelendi · asıl tarih …"i ve "Sabit giderlerden") ile kişinin kendi yazısı.
 * Nakit planı ertelenen dönemi ve sabit gideri izleyen hatırlatıcıyı bu baştan tanır: açıklama değişirken başı kalır
 */
export function notAyir(note: string | null): { bas: string; kisi: string } {
  let kalan = note ?? "";
  const bas: string[] = [];
  const al = (n: number) => {
    bas.push(kalan.slice(0, n));
    kalan = kalan.slice(n).replace(/^ · /, "");
  };
  const asil = postponedFrom(kalan);
  if (asil) al(postponeNote(null, asil).length);
  if (kalan === FIXED_REMINDER_NOTE || kalan.startsWith(`${FIXED_REMINDER_NOTE} · `)) al(FIXED_REMINDER_NOTE.length);
  return { bas: bas.join(" · "), kisi: kalan.trim() };
}

/**
 * Hatırlatıcının izlediği sabit gider ("Sabit giderlerden ekle" ile açılmış, tutarı ve dönemi gideriyle aynı): giderin
 * tutarı değişince hatırlatıcınınki de değişir. Eşleşme "Ödendi"ninkiyle aynı (src/server/actions/reminders.ts
 * followedAmount): hatirlaticininGideri, sıradaki dönemin ayında; yabancı para birimli şubenin kalemi dışında
 */
export async function izlenenSabitGider(r: HatirlaticiHali, branches: readonly BranchRow[]): Promise<{ ad: string; izlerMi: (h: HatirlaticiHali) => boolean } | null> {
  if (!r.note?.startsWith(FIXED_REMINDER_NOTE) || r.amount === null) return null;
  const yabanci = new Set(tumuDisindakiSubeIdleri(branches));
  // para-kapsamı: küçük tablo, adla eşleşir; yabancı para birimli şubenin kalemi aşağıda düşer
  const kalemler = await db().select().from(s.fixedExpenses).orderBy(asc(s.fixedExpenses.id));
  const giderler = kalemler.filter((x) => foldName(x.name) === foldName(r.title) && (x.branchId === null || !yabanci.has(x.branchId)));
  const surumler = new Map(await Promise.all(giderler.map(async (x) => [x.id, await sabitGiderSurumleri(x.id)] as const)));
  const gideri = (h: HatirlaticiHali) => hatirlaticininGideri(h, giderler, h.dueDate.slice(0, 7));
  const izlerMi = (h: HatirlaticiHali) => {
    const f = gideri(h);
    return f !== undefined && fixedReminderFollows(h, paidFixedRatesOf(f, Number(h.dueDate.slice(0, 4))), surumler.get(f.id)!);
  };
  return izlerMi(r) ? { ad: gideri(r)!.name, izlerMi } : null;
}

const sabitGiderSurumleri = (id: number) =>
  db()
    .select({ fromMonth: s.fixedExpenseVersions.fromMonth, period: s.fixedExpenseVersions.period, amount: s.fixedExpenseVersions.amount })
    .from(s.fixedExpenseVersions)
    .where(eq(s.fixedExpenseVersions.fixedExpenseId, id));

/** Sabit giderden açılacak hatırlatıcının alanları: eylemin (addFixedExpenseReminder) yazacağıyla aynı işlevlerden */
export const sabitGiderHali = z.object({
  name: z.string(),
  branchId: z.string().nullable(),
  endMonth: z.string().nullable(),
  /** Günlük giderde null: hatırlatıcısı olmaz */
  repeat: z.enum(["weekly", "monthly", "yearly"]).nullable(),
  kind: z.enum(["kira", "maas", "odeme"]),
  amount: z.number().nullable(),
  changesFrom: z.string().nullable(),
});
export type SabitGiderHali = z.output<typeof sabitGiderHali>;

export async function sabitGiderOku(id: number, ilkGun: string): Promise<SabitGiderHali | null> {
  // para-kapsamı: tek kalem, kimliğiyle; şubesinin para birimi kartın kapısında
  const [f] = await db().select().from(s.fixedExpenses).where(eq(s.fixedExpenses.id, id)).limit(1);
  if (!f) return null;
  const at = fixedReminderAt(paidFixedRatesOf(f, Number(ilkGun.slice(0, 4))), await sabitGiderSurumleri(id), ilkGun.slice(0, 7));
  return {
    name: f.name,
    branchId: f.branchId,
    endMonth: f.endMonth,
    repeat: at.period === "gunluk" ? null : at.period === "yillik" ? "yearly" : at.period === "haftalik" ? "weekly" : "monthly",
    kind: f.section === "kira" ? "kira" : f.section === "personel" ? "maas" : "odeme",
    amount: at.amount,
    changesFrom: at.changesFrom,
  };
}

// ---------------------------------------------------------------- Fatura

/** Faturanın bu kartların dokunduğu ve gösterdiği alanları */
export const faturaHali = z.object({
  supplier: z.string(),
  invoiceNo: z.string().nullable(),
  date: z.string(),
  payable: z.number(),
  dueDate: z.string().nullable(),
  unpaid: z.boolean(),
  category: z.string(),
  needsReview: z.boolean(),
});
export type FaturaHali = z.output<typeof faturaHali>;

export async function faturaOku(id: number): Promise<FaturaHali | null> {
  const [r] = await db()
    .select({
      supplier: s.invoices.supplier,
      invoiceNo: s.invoices.invoiceNo,
      date: s.invoices.date,
      payable: s.invoices.payable,
      dueDate: s.invoices.dueDate,
      unpaid: s.invoices.unpaid,
      category: s.invoices.category,
      needsReview: s.invoices.needsReview,
    })
    // para-kapsamı: faturanın şubesi yabancı para birimli şube olamaz (P3, src/lib/invoice-branch.ts)
    .from(s.invoices)
    .where(eq(s.invoices.id, id))
    .limit(1);
  return r ?? null;
}

/**
 * Vadeyi ertelemenin sonucu, eylemin (postponeInvoice) hesabıyla: yazılı vadeden, yoksa tahmini vadeden (fatura günü +
 * tedarikçinin ya da ayarın vade günü) ileri; gecikmiş vade bugünden sayılır
 */
export async function vadeErtelenince(
  r: { supplier: string; supplierTaxNumber: string | null; date: string; dueDate: string | null },
  by: PostponeBy,
  today: string,
): Promise<{ simdiki: string; hedef: string }> {
  const simdiki = await vadeTahmini(r);
  return { simdiki, hedef: postponeDate(simdiki, by, today) };
}

/** Faturanın yazılı vadesi, yoksa Ödemeler'in tahmini */
export async function vadeTahmini(r: { supplier: string; supplierTaxNumber: string | null; date: string; dueDate: string | null }): Promise<string> {
  if (r.dueDate) return r.dueDate;
  const [ayar, vadeGunu] = await Promise.all([loadNotifySettings(), loadTermDays()]);
  return addDays(r.date, vadeGunu(r.supplier, r.supplierTaxNumber) ?? ayar.invoiceTermDays);
}

/** Kapalı ayda sayılan faturanın kategorisi değişmez (eylemin denetimi): nedeni `dil`'de, açıksa null */
export async function kapaliFatura(r: { date: string; createdAt: Date; periodDate: string | null }, dil: Dil): Promise<string | null> {
  try {
    await assertPeriodOpen(db(), r);
    return null;
  } catch (e) {
    if (e instanceof UserError) return cozHata(e.message, dil);
    throw e;
  }
}

/**
 * Kategori değişince faturanın KDV hariç tutarının gelir-giderdeki yeri, gelir-giderin kendi bölüşümünden (src/lib/invoice-split.ts):
 * hammaddeye bağlı kalem kategorisi ne olursa olsun mal alışında kalır, nedenli "hammadde değil" ürün nedeninin yerinde, gider
 * kategorisi ancak bir aylık harcamaya bağlıysa sayılır. `tasinan` yer değiştiren, `cikan` artık sayılmayan, `giren` yeni sayılan
 * tutar (iadede eksi)
 */
export async function kategoriEtkisi(cats: InvoiceCategories, r: { id: number; supplier: string; category: string; amount: number; discount: number }, category: string, dil: Dil) {
  const kategoriler = await db().select({ name: s.expenseCategories.name, bagli: s.expenseCategories.invoiceCategory }).from(s.expenseCategories).orderBy(asc(s.expenseCategories.id));
  const yeri = (pay: string): string | null => {
    if (pay === GOODS_PART) return invoiceCategoryRoleLabel("mal", dil);
    if (pay === COMMISSION_CATEGORY) return invoiceCategoryRoleLabel("komisyon", dil);
    const k = isMappableCategory(cats, pay) ? kategoriler.find((x) => x.bagli === pay) : undefined;
    return k ? kayitliKategori(k.name, dil) : null;
  };
  const yerler = async (key: string) => {
    const lines = (await loadSplitLines(db(), cats, [{ id: r.id, category: key, supplier: r.supplier }])).get(r.id);
    const paylar = invoiceParts(cats, { category: key, amount: r.amount, discount: r.discount, lines });
    const out = new Map<string, number>();
    for (const [pay, tutar] of paylar) {
      const yer = yeri(pay);
      if (yer !== null) out.set(yer, (out.get(yer) ?? 0) + Math.abs(tutar));
    }
    return { out, mal: Math.abs(paylar.get(GOODS_PART) ?? 0) > 0 };
  };
  const [once, sonra] = [await yerler(r.category), await yerler(category)];
  const farklar = [...new Set([...once.out.keys(), ...sonra.out.keys()])].map((yer) => ({ yer, fark: round2((sonra.out.get(yer) ?? 0) - (once.out.get(yer) ?? 0)) }));
  const [azalan, artan] = [farklar.filter((x) => x.fark < 0), farklar.filter((x) => x.fark > 0)];
  const topla = (l: typeof farklar) => l.reduce((a, x) => a + Math.abs(x.fark), 0);
  const [eksi, arti] = [topla(azalan), topla(artan)];
  const yon = r.amount - r.discount < 0 ? -1 : 1;
  return {
    eski: azalan.map((x) => x.yer).join(", "),
    yeni: artan.map((x) => x.yer).join(", "),
    tasinan: round2(yon * Math.min(eksi, arti)),
    cikan: round2(yon * Math.max(0, eksi - arti)),
    giren: round2(yon * Math.max(0, arti - eksi)),
    /** Bağlı kalemi mal alışında kalan (yeni kategorisi mal alışı olmayan) fatura */
    bagliKalir: once.mal && sonra.mal && !isGoodsCategory(cats, category),
  };
}

/** Faturanın hammaddeye bağlı kalemi var mı */
export async function bagliKalemi(id: number): Promise<boolean> {
  return (await bagliKalemler(id)).length > 0;
}

const bagliKalemler = (id: number) =>
  db()
    .select({
      ingredientId: s.parasutProductLinks.ingredientId,
      productKey: s.parasutProductLinks.productKey,
      factor: s.parasutProductLinks.factor,
      updatePrice: s.parasutProductLinks.updatePrice,
      quantity: s.parasutBillLines.quantity,
      netTotal: s.parasutBillLines.netTotal,
    })
    .from(s.parasutBillLines)
    .innerJoin(s.parasutProductLinks, eq(s.parasutProductLinks.productKey, s.parasutBillLines.productKey))
    .where(eq(s.parasutBillLines.invoiceId, id));

/**
 * Kafe dışından kafeye dönen fatura hammadde fiyatını da yazabilir mi: eylem kalemleri o anda hammaddelere uygular
 * (src/server/parasut/sync.ts applyProductLinks); bir faturanın fiyatı bağlantı başına bir kez uygulanır
 */
export async function fiyatYazabilir(r: { id: number; date: string }): Promise<boolean> {
  const kalemler = (await bagliKalemler(r.id)).filter((l) => l.updatePrice && l.quantity > 0 && l.netTotal > 0);
  if (!kalemler.length) return false;
  const [st] = await db().select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, PRICE_KEY)).limit(1);
  const uygulanan = (st?.value ?? {}) as Record<string, string>;
  return kalemler.some((l) => (uygulanan[appliedKeyOf(l.ingredientId, l.productKey, l.factor)] ?? "") < r.date);
}

/**
 * Faturasız alımı bağlı fatura kafe dışına ya da komisyona alınamaz (E-45; eylemin denetimi): nedeni `dil`'de, sorun yoksa null.
 * Alım günüyle anılır: eylemin metni alımın açıklamasını da yazar, o serbest yazıdır ve kartın yanıtı modele gider
 */
export async function bagliAlimReddi(
  cats: InvoiceCategories,
  r: { id: number; supplier: string; invoiceNo: string | null; date: string; payable: number; category: string },
  category: string,
  dil: Dil,
): Promise<string | null> {
  const reason = linkedInvoiceProblem(cats, r, { category, payable: r.payable }, dil);
  if (!reason) return null;
  const debts = await db()
    .select({ date: s.supplierEntries.date })
    .from(s.supplierEntries)
    .where(and(eq(s.supplierEntries.invoiceId, r.id), eq(s.supplierEntries.kind, "borc")))
    .orderBy(s.supplierEntries.date, s.supplierEntries.id);
  if (!debts.length) return null;
  const invoice = `${splitSupplier(r.supplier).base} ${invoiceLabel(r, dil)}`;
  return linkedInvoiceRefusal({ blocked: [{ invoice, purchases: debts.map((d) => debtLabel({ date: d.date, description: null }, dil)), reason }], kept: kararHata(dil).bagliAlim.kategoriKaldi }, dil);
}

/** Onayda eylem kategoriyi yazmadıysa nedeni bağlı alımsa kartın metni (faturanın şimdiki hâliyle); başka nedense null */
export async function kategoriReddi(id: number, category: string, dil: Dil): Promise<string | null> {
  const [r] = await db()
    .select({ id: s.invoices.id, supplier: s.invoices.supplier, invoiceNo: s.invoices.invoiceNo, date: s.invoices.date, payable: s.invoices.payable, category: s.invoices.category })
    // para-kapsamı: faturanın şubesi yabancı para birimli şube olamaz (P3, src/lib/invoice-branch.ts)
    .from(s.invoices)
    .where(eq(s.invoices.id, id))
    .limit(1);
  return r ? bagliAlimReddi(await readInvoiceCategories(db()), r, category, dil) : null;
}

// ---------------------------------------------------------------- Faturası beklenen kasadan alım

/** Kapsamın bekleyen kasadan alımları (ekranla aynı süzgeç: "Tümü"de yalnız Türk lirası şubeleri), eskiden yeniye */
export async function bekleyenAlimlar(scope: BranchScope, branches: readonly BranchRow[]): Promise<PendingCashOutInvoice[]> {
  const { pending } = scopeCashOutInvoiceState({ pending: await loadPendingCashOutInvoices(db()), duplicates: [] }, scope, branches);
  return pending.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
}

/** Alım hâlâ faturasını bekliyor mu (eylemin kendi denetimiyle aynı okuma); beklemiyorsa null */
export async function bekleyenAlim(id: number): Promise<PendingCashOutInvoice | null> {
  return (await loadPendingCashOutInvoices(db(), { ids: [id] }))[0] ?? null;
}

/** Kasa satırının şimdiki kaydı (bekleyen listesinde olmasa da); silindiyse null */
export async function kasaSatiri(id: number): Promise<Pick<PendingCashOutInvoice, "date" | "amount" | "store" | "receiptDate" | "branchId"> | null> {
  const [r] = await db()
    // para-kapsamı: tek kasa satırı, kimliğiyle; toplama değil
    .select({ date: s.cashOuts.date, amount: s.cashOuts.amount, store: s.cashOuts.store, receiptDate: s.cashOuts.receiptDate, branchId: s.cashOuts.branchId })
    .from(s.cashOuts)
    .where(eq(s.cashOuts.id, id))
    .limit(1);
  return r ?? null;
}

/**
 * "Listeden çıkar"ın bıraktığı işaret: `yok` (satır listede ya da hiç kapatılmadı), `cikarildi` (elle çıkarıldı), `faturali`
 * (Faturalar'a ekle ile faturasına bağlandı; bu bağ kesilirse alım iki kez sayılırdı, asistan ona dokunmaz)
 */
export async function alimIsareti(id: number): Promise<"yok" | "cikarildi" | "faturali"> {
  const h = (await loadHandledCashOuts(db())).find((x) => x.id === id);
  return !h ? "yok" : h.invoiceId ? "faturali" : "cikarildi";
}

/** Kasa satırından Aylık harcamalar'a yazılmış kayıt; yoksa null */
export async function alimGideri(cashOutId: number, expenseId?: number) {
  // para-kapsamı: tek kasa satırının kaydı (cashOutId), toplama değil; satırın para birimi kartın kapısında
  const [r] = await db()
    .select({ id: s.expenseEntries.id, date: s.expenseEntries.date, amount: s.expenseEntries.amount, categoryId: s.expenseEntries.categoryId, branchId: s.expenseEntries.branchId })
    .from(s.expenseEntries)
    .where(and(eq(s.expenseEntries.cashOutId, cashOutId), expenseId === undefined ? undefined : eq(s.expenseEntries.id, expenseId)))
    .limit(1);
  return r ?? null;
}
