import "server-only";

// yönetici-kapsamı: kapali dosya: panel asistanı şubelerle sınırlı yöneticiye kapalı (K12)

import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

import { splitSupplier } from "@/app/panel/faturalar/rules";
import { type BranchRow, type BranchScope, tumuDisindakiSubeIdleri } from "@/lib/branches";
import { debtLabel, invoiceLabel } from "@/lib/cari/account";
import { linkedInvoiceProblem, linkedInvoiceRefusal } from "@/lib/cari/match";
import { paidFixedRatesOf } from "@/lib/cash-plan";
import type { Dil } from "@/lib/dil";
import { cozHata } from "@/lib/dil/hata";
import type { InvoiceCategories } from "@/lib/invoice-categories";
import { kararHata } from "@/lib/karar-hata-metin";
import { foldName } from "@/lib/mcp/answers/common";
import {
  addDays,
  FIXED_REMINDER_NOTE,
  fixedReminderAt,
  fixedReminderFollows,
  type PostponeBy,
  postponeDate,
  postponedFrom,
  postponeNote,
} from "@/lib/reminders";
import { assertPeriodOpen } from "@/server/closed-period";
import { loadHandledCashOuts, loadPendingCashOutInvoices, type PendingCashOutInvoice, scopeCashOutInvoiceState } from "@/server/data/cash-out-invoices";
import { loadTermDays } from "@/server/data/suppliers";
import { getDb, schema as s } from "@/server/db";
import { loadNotifySettings } from "@/server/notify/settings";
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

/** Aynı şubede aynı adlı hatırlatıcılar (sabit giderin ikinci hatırlatıcısı açılmasın; büyük / küçük harf ve aksan fark etmez) */
export async function ayniAdliHatirlaticilar(title: string, branchId: string | null): Promise<{ id: number; dueDate: string; active: boolean }[]> {
  const rows = await db().select({ id: s.reminders.id, title: s.reminders.title, dueDate: s.reminders.dueDate, active: s.reminders.active, branchId: s.reminders.branchId }).from(s.reminders).orderBy(s.reminders.id);
  return rows.filter((r) => r.branchId === branchId && foldName(r.title) === foldName(title)).map(({ id, dueDate, active }) => ({ id, dueDate, active }));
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
 * followedAmount): katlanmış ad, en küçük kimlik, yabancı para birimli şubenin kalemi dışında
 */
export async function izlenenSabitGider(r: HatirlaticiHali, branches: readonly BranchRow[]): Promise<{ ad: string; izlerMi: (h: HatirlaticiHali) => boolean } | null> {
  if (!r.note?.startsWith(FIXED_REMINDER_NOTE) || r.amount === null) return null;
  const yabanci = new Set(tumuDisindakiSubeIdleri(branches));
  // para-kapsamı: küçük tablo, adla eşleşir; yabancı para birimli şubenin kalemi aşağıda düşer
  const kalemler = await db().select().from(s.fixedExpenses).orderBy(asc(s.fixedExpenses.id));
  const f = kalemler.find((x) => (x.branchId === null || !yabanci.has(x.branchId)) && foldName(x.name) === foldName(r.title));
  if (!f) return null;
  const surumler = await sabitGiderSurumleri(f.id);
  const izlerMi = (h: HatirlaticiHali) => foldName(h.title) === foldName(f.name) && fixedReminderFollows(h, paidFixedRatesOf(f, Number(h.dueDate.slice(0, 4))), surumler);
  return izlerMi(r) ? { ad: f.name, izlerMi } : null;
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
export const faturaHali = z.object({ date: z.string(), payable: z.number(), dueDate: z.string().nullable(), unpaid: z.boolean(), category: z.string(), needsReview: z.boolean() });
export type FaturaHali = z.output<typeof faturaHali>;

export async function faturaOku(id: number): Promise<FaturaHali | null> {
  const [r] = await db()
    .select({ date: s.invoices.date, payable: s.invoices.payable, dueDate: s.invoices.dueDate, unpaid: s.invoices.unpaid, category: s.invoices.category, needsReview: s.invoices.needsReview })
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

/** Faturasız alımı bağlı fatura kafe dışına ya da komisyona alınamaz (E-45; eylemin denetimi ve metniyle aynı): nedeni `dil`'de, sorun yoksa null */
export async function bagliAlimReddi(
  cats: InvoiceCategories,
  r: { id: number; supplier: string; invoiceNo: string | null; date: string; payable: number; category: string },
  category: string,
  dil: Dil,
): Promise<string | null> {
  const reason = linkedInvoiceProblem(cats, r, { category, payable: r.payable }, dil);
  if (!reason) return null;
  const debts = await db()
    .select({ description: s.supplierEntries.description, date: s.supplierEntries.date })
    .from(s.supplierEntries)
    .where(and(eq(s.supplierEntries.invoiceId, r.id), eq(s.supplierEntries.kind, "borc")))
    .orderBy(s.supplierEntries.date, s.supplierEntries.id);
  if (!debts.length) return null;
  const invoice = `${splitSupplier(r.supplier).base} ${invoiceLabel(r, dil)}`;
  return linkedInvoiceRefusal({ blocked: [{ invoice, purchases: debts.map((d) => debtLabel(d, dil)), reason }], kept: kararHata(dil).bagliAlim.kategoriKaldi }, dil);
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
