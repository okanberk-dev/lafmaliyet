import "server-only";

import { and, eq } from "drizzle-orm";

import type { OpName } from "@/lib/assistant/op-specs";
import { cariKartMetin } from "@/lib/assistant/cari-kart-metin";
import { giderKartMetin } from "@/lib/assistant/gider-kart-metin";
import { gorunumKartMetin } from "@/lib/assistant/gorunum-kart-metin";
import { gunlukKartMetin } from "@/lib/assistant/gunluk-kart-metin";
import { stokKartMetin } from "@/lib/assistant/stok-kart-metin";
import { NO_PURCHASE_NOTE } from "@/lib/purchase-notes";
import { odemeKartMetin } from "@/lib/assistant/odeme-kart-metin";
import { onizlemeMetin } from "@/lib/assistant/onizleme-metin";
import { sonucMetin } from "@/lib/assistant/sonuc-metin";
import { urunKartMetin } from "@/lib/assistant/urun-kart-metin";
import { EPS, round2 } from "@/lib/cari/balance";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import { miktarBirimi } from "@/lib/dil/birim";
import { kayitliKategori } from "@/lib/harcama-kayit-metin";
import { categoryName } from "@/lib/invoice-categories";
import { cleanName } from "@/lib/mcp/answers/common";
import { ANA_PARA_BICIMI, subeninParasi } from "@/lib/para";
import { expenseDateFor } from "@/lib/photo-read/receipt";
import { shiftMonth } from "@/lib/calc/engine";
import { valueAt, versionValueText, type VersionKey } from "@/lib/month-settings";
import { ayniKalemler } from "@/lib/cash-plan";
import type { ChannelKey } from "@/lib/commission/channels";
import { giderTutari } from "@/lib/sabit-gider-kaydi";
import { payAt, sameTimeline, type PayTimeline } from "@/lib/staff-pay";
import { dayLong, formatShiftCell, parseShiftCell, weekDays } from "@/lib/vardiya";
import { branchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { ayniDagitim, type BeklenenDagitim } from "@/server/cari/entries";
import { getDb, schema as s } from "@/server/db";
import { readInvoiceCategories } from "@/server/invoice-categories";
import { settingVersionState } from "@/server/setting-versions";
import { readSiteSnapshot } from "@/server/site-menu/sync";

import { cariAlimOku, kasaSatiriAyri, yazilanDagitim } from "./cari-okuma";
import { ayNotuOku, type BakiyeHali, bakiyeHali, giderOku, type Hakedis, hakedisOku, type Hucre, hucreOku, kasaEpostasi, tahminDisi, type Yatirim, yatirimOku, zHakedis, zYatirim } from "./gider-okuma";
import {
  bolumSirasi,
  type GunMaddesi,
  gunMaddesiOku,
  type Hatirlaticim,
  hatirlaticimOku,
  type Liste,
  type ListeKaydi,
  listeOku,
  type Madde,
  maddeOku,
  type Seans,
  seansOku,
  tasinmisSira,
  type YanitIsi,
  yeniYanit,
} from "./gunluk-okuma";
import { gorunumAdi, sonOkumalar } from "./gorunum-onizleme";
import { alimGideri, alimIsareti, bekleyenAlim, type FaturaHali, faturaOku, type HatirlaticiHali, hatirlaticiHaliOf, hatirlaticiOku, type SabitGiderHali } from "./odemeler";
import { countedQty, createdRecipeRequestId, createdReminderId, currentLink, hammaddeKaydi, ingredientPrice, kalemDurumu, personCells, productPrice, recipeRequestState } from "./preview";
import { weekTexts } from "./shift-week";
import { staffPayOf } from "./staff";
import { alimSatiri, type Bulgu, bulguOku, type Esik, esikOku, faturaSubesiOku } from "./stok-okuma";
import type { OpVerifier } from "./types";
import { degilIsareti, oneriKaydi, subeMenusunde, zamKaydi } from "./urun-okuma";

/*
 * Doğrulama (SALT OKUR; docs/ASISTAN-ISLEMLER.md › Doğrulama; docs/planlar/asistan-2.md § 4.5): yazımdan sonra kartın söylediği
 * kayıt kodla yeniden okunur (model çağrısı yok, eylem yok) ve beklenenle karşılaştırılır. Dönüş fark listesi: boşsa tuttu.
 * Geri alması "bizim yazdığımız mı" diye bakan işlemler okunan değeri de verir (`undo`; types.ts OpVerifier).
 * Okuma düşerse hata fırlar; confirm.ts bunu "doğrulanamadı" sayar, yazım yapılmış kalır.
 *
 * Karşılaştırma yalnız kartın gösterdiği alanlarla: eylemin kendi yazdığı öteki alanlar (sıra, zaman, kim yazdı) bakılmaz.
 * Fark metni yalnız kartta görünür; asistana "uyuşmuyor" bilgisi gider, farkın kendisi gitmez (ops.ts cardHistoryLine).
 */

const db = () => getDb();

const near = (a: number, b: number, eps = 0.005) => Math.abs(a - b) < eps;

/** Farkların yazısı düğmeye basanın dilinde; hangi alanın farklı sayıldığı dile bakmaz (karşılaştırma ham değerlerle) */
function yazi(dil: Dil = "tr") {
  const m = sonucMetin(dil).fark;
  const o = onizlemeMetin(dil);
  const f = bicim(dil);
  /** Değer adları aynıysa boş, farklıysa tek fark: "Satış fiyatı: okunan 85,00 ₺, beklenen 90,00 ₺" */
  const diff = (label: string, found: string, expected: string, same = found === expected): string[] => (same ? [] : [m.okunan(label, found, expected)]);
  const textOf = (v: string | null | undefined) => (v ? `“${cleanName(v, 60)}”` : m.bos);
  return {
    ...f,
    dil,
    m,
    o,
    e: o.etiket,
    diff,
    text: (label: string, found: string | null, expected: string | null) => diff(label, textOf(found), textOf(expected), (found || null) === (expected || null)),
    day: (label: string, found: string | null, expected: string | null) => diff(label, found ? f.tarih(found) : m.bos, expected ? f.tarih(expected) : m.bos, found === expected),
    same: (label: string, ok: boolean) => (ok ? [] : [m.farkli(label)]),
    missing: (what: string) => [m.bulunamadi(what)],
    yesNo: (v: boolean) => (v ? o.evet : o.hayir),
    miktar: (n: number, unit: string) => miktarBirimi(f.num(n, 3), unit, dil),
    monthText: (ay: string | null) => (ay ? f.monthLabel(ay) : m.yok),
  };
}
/** Uzun listede ilk üçü; kalanı sayıyla (toplu vardiya) */
const brief = (list: string[], daha: (n: number) => string) => (list.length > 3 ? [...list.slice(0, 3), daha(list.length - 3)] : list);

/** Kaydın şubesinin para birimiyle tutar (P10: yabancı şubede "₺" yazılmaz) */
async function money(branchId: string | null | undefined, dil: Dil): Promise<(n: number) => string> {
  const para = paraDilde(branchId ? subeninParasi(await listBranches(), branchId) : ANA_PARA_BICIMI, dil);
  return (n) => para.tl(n, 2);
}

// ---------------------------------------------------------------- Tükendi / satışa aç

/**
 * Site yazdı ama yanıtı okunamadı (push.ts applyPushed): kopya eski kalır, panelin satırı yazılmıştır. Bu fark değil,
 * doğrulanamayan yazımdır
 */
async function siteYanitiOkundu(siteMenuId: string, satista: boolean): Promise<void> {
  const rows = await db().select({ showOnMenu: s.products.showOnMenu }).from(s.products).where(and(eq(s.products.siteMenuId, siteMenuId), eq(s.products.active, true)));
  // dil-sabit: sunucu kaydı
  if (rows.some((r) => r.showOnMenu === satista)) throw new Error("site yanıtı okunamadı");
}

const soldOut: OpVerifier<{ siteMenuId: string; soldOut: boolean }, unknown> = async (args, _before, ctx) => {
  const { m, o, e, diff, missing } = yazi(ctx.dil);
  const item = (await readSiteSnapshot()).items.find((i) => i.id === args.siteMenuId);
  if (!item) return missing(m.siteKalemi);
  const state = (active: boolean) => (active ? o.tukendi.satista : o.tukendi.tukendi);
  if (item.isActive === !args.soldOut) return [];
  await siteYanitiOkundu(args.siteMenuId, !args.soldOut);
  return { diffs: diff(e.durum, state(item.isActive), state(!args.soldOut)), undo: { ...(ctx.undo as object | null), soldOut: args.soldOut, isActive: item.isActive, hal: (await kalemDurumu(args.siteMenuId).then((x) => x && { isaret: x.isaret, updatedAt: x.updatedAt })) ?? undefined } };
};

// ---------------------------------------------------------------- Paraşüt ürünü → hammadde

const parasutLink: OpVerifier<{ productKey: string; ingredientId: number; factor: number; updatePrice: boolean }, unknown> = async (args, _before, ctx) => {
  const { m, e, num, diff, same, missing, yesNo } = yazi(ctx.dil);
  const now = await currentLink(args.productKey);
  if (!now) return missing(m.baglanti);
  const diffs = [
    ...same(m.baglananHammadde, now.ingredientId === args.ingredientId),
    ...diff(e.carpan, num(now.factor, 3), num(args.factor, 3), near(now.factor, args.factor, 1e-9)),
    ...diff(e.fiyatGuncellensin, yesNo(now.updatePrice), yesNo(args.updatePrice)),
  ];
  return { diffs, undo: { ...(ctx.undo as object | null), now: { ingredientId: now.ingredientId, factor: now.factor, updatePrice: now.updatePrice } } };
};

// ---------------------------------------------------------------- Hatırlatıcı

type ReminderArgs = { title: string; kind: string; amount: number | null; dueDate: string; repeat: string; remindDaysBefore: number; branchId: string | null };

const reminderAdd: OpVerifier<ReminderArgs, { maxId: number }> = async (args, before, ctx) => {
  const { m, o, e, tl, diff, text, day, same, missing } = yazi(ctx.dil);
  const id = (ctx.undo as { reminderId?: number } | null)?.reminderId ?? (await createdReminderId(args, before.maxId));
  const [r] = id ? await db().select().from(s.reminders).where(eq(s.reminders.id, id)).limit(1) : [];
  if (!r) return missing(m.eklenenHatirlatici);
  const diffs = [
    ...text(e.baslik, r.title, args.title),
    ...same(e.tur, r.kind === args.kind),
    ...diff(e.tutar, r.amount === null ? m.yok : tl(r.amount, 2), args.amount === null ? m.yok : tl(args.amount, 2), r.amount === args.amount || (r.amount !== null && args.amount !== null && near(r.amount, args.amount))),
    ...day(e.ilkTarih, r.dueDate, args.dueDate),
    ...same(e.tekrar, r.repeat === args.repeat),
    ...diff(e.hatirlatma, o.hatirlatici.gunOnce(r.remindDaysBefore), o.hatirlatici.gunOnce(args.remindDaysBefore)),
    ...same(e.sube, r.branchId === args.branchId),
    ...(r.active ? [] : [m.hatirlaticiKapali]),
  ];
  // Geri al kişinin gördüğü kayda bakar (fixedReminder gibi)
  return { diffs, undo: { reminderId: r.id, after: hatirlaticiHaliOf(r) } };
};

const reminderPaid: OpVerifier<{ reminderId: number }, { dueDate: string }> = async (args, before, ctx) => {
  const { m, e, day, missing } = yazi(ctx.dil);
  const now = await hatirlaticiOku(args.reminderId);
  if (!now) return missing(m.hatirlatici);
  // Sıradaki dönemi eylem hesaplar; tutar dönemle birlikte değişebilir (vergi, sabit gider): yalnız dönem ve açık / kapalı
  const next = (ctx.undo as { next?: string | null } | null)?.next ?? null;
  const undo = { ...(ctx.undo as object | null), now: { dueDate: now.dueDate, active: now.active }, after: now };
  if (next) return { diffs: [...day(e.siradakiDonem, now.dueDate, next), ...(now.active ? [] : [m.hatirlaticiKapali])], undo };
  return { diffs: [...day(m.donem, now.dueDate, before.dueDate), ...(now.active ? [m.hatirlaticiAcik] : [])], undo };
};

// ---------------------------------------------------------------- Fatura ödendi

const invoicePaid: OpVerifier<{ invoiceId: number; status: "paid" | "requested"; date: string; via: string | null }, unknown> = async (args, _before, ctx) => {
  const { m, e, day, same, missing } = yazi(ctx.dil);
  const [r] = await db()
    .select({ unpaid: s.invoices.unpaid, paidAt: s.invoices.paidAt, paidVia: s.invoices.paidVia, requested: s.invoices.paymentRequestedAt, ledger: s.invoices.paidByLedger })
    .from(s.invoices)
    .where(eq(s.invoices.id, args.invoiceId))
    .limit(1);
  if (!r) return missing(e.fatura);
  const undo = { ...(ctx.undo as object | null), after: { unpaid: r.unpaid, paidAt: r.paidAt, paidVia: r.paidVia, paymentRequestedAt: r.requested } };
  if (args.status === "requested") return { diffs: [...(r.unpaid ? [] : [m.faturaOdenmis]), ...day(m.odemeTalebi, r.requested, args.date)], undo };
  if (r.unpaid) return { diffs: [m.faturaOdenmemis], undo };
  // Hesaptaki para faturayı kapattıysa gün ve şekil o ödemenindir (kart da öyle der): karşılaştırılmaz
  if (r.ledger) return [];
  return { diffs: [...day(e.odemeGunu, r.paidAt, args.date), ...same(e.odemeSekli, r.paidVia === args.via)], undo };
};

// ---------------------------------------------------------------- Tedarikçiye ödeme

const supplierPayment: OpVerifier<{ cardId: number; amount: number; date: string; method: string; note: string | null }, { beklenen?: BeklenenDagitim }> = async (args, before, ctx) => {
  const { m, e, tl, diff, text, day, same, missing } = yazi(ctx.dil);
  const [r] = ctx.made ? await db().select().from(s.supplierEntries).where(eq(s.supplierEntries.id, ctx.made)).limit(1) : [];
  if (!r || r.kind !== "odeme") return missing(m.odemeKaydi);
  return [
    ...same(e.tedarikci, r.supplierId === args.cardId),
    ...diff(e.tutar, tl(r.amount, 2), tl(args.amount, 2), near(r.amount, args.amount, 0.0051)),
    ...day(e.odemeGunu, r.date, args.date),
    ...same(e.odemeSekli, r.method === args.method),
    ...text(e.not, r.note, args.note),
    // Kartın "kapanacak" dediği kalemler: eski kartta yazılmamıştır, karşılaştırılmaz
    ...(before.beklenen ? same(cariKartMetin(ctx.dil ?? "tr").fark.kapanan, ayniDagitim(await yazilanDagitim(r.id, r.amount), before.beklenen)) : []),
  ];
};

// ---------------------------------------------------------------- Fiyatlar

const ingredientPriceChange: OpVerifier<{ ingredientId: number; price: number; clearEstimate: boolean }, { isEstimate: boolean }> = async (args, before, ctx) => {
  const { e, tl, diff, missing, yesNo } = yazi(ctx.dil);
  const now = await ingredientPrice(args.ingredientId);
  if (!now) return missing(e.hammadde);
  const estimate = args.clearEstimate ? false : before.isEstimate;
  const diffs = [
    ...diff(e.paketFiyati, tl(now.packagePrice, 2), tl(args.price, 2), near(now.packagePrice, args.price, 0.0001)),
    ...diff(e.tahmini, yesNo(now.isEstimate), yesNo(estimate)),
  ];
  return { diffs, undo: { price: now.packagePrice } };
};

const productPriceChange: OpVerifier<{ productId: number; price: number }, unknown> = async (args, _before, ctx) => {
  const { e, tl, diff, missing } = yazi(ctx.dil);
  const now = await productPrice(args.productId);
  return now === null ? missing(e.urun) : { diffs: diff(e.satisFiyati, tl(now, 2), tl(args.price, 2), near(now, args.price)), undo: { price: now } };
};

// ---------------------------------------------------------------- Kasadan çıkan, harcama

type CashOutArgs = { branchId: string; date: string; kind: "harcama" | "teslim"; amount: number; store: string | null; description: string | null; docType: string; categoryId: number | null; toExpenses: boolean; receipt?: { photoId: number; receiptDate: string | null } | null };

const cashOutAdd: OpVerifier<CashOutArgs, unknown> = async (args, _before, ctx) => {
  const { m, e, dil, diff, text, day, same, missing } = yazi(ctx.dil);
  const [r] = ctx.made ? await db().select().from(s.cashOuts).where(eq(s.cashOuts.id, ctx.made)).limit(1) : [];
  if (!r) return missing(m.kasaSatiri);
  const tutar = await money(args.branchId, dil);
  const [gider] = await db().select({ categoryId: s.expenseEntries.categoryId, amount: s.expenseEntries.amount, date: s.expenseEntries.date }).from(s.expenseEntries).where(eq(s.expenseEntries.cashOutId, r.id)).limit(1);
  return [
    ...same(e.kasa, r.branchId === args.branchId),
    ...day(e.gun, r.date, args.date),
    ...same(e.tur, r.kind === args.kind),
    ...diff(e.tutar, tutar(r.amount), tutar(args.amount), near(r.amount, args.amount)),
    ...text(args.kind === "teslim" ? e.kime : e.yer, r.store, args.store),
    ...text(e.neAlindi, r.description, args.description),
    // Teslimin belgesi olmaz: eylem "yok" yazar
    ...same(e.belge, r.docType === (args.kind === "teslim" ? "yok" : args.docType)),
    ...same(e.fis, r.photoId === (args.receipt?.photoId ?? null)),
    ...(args.toExpenses
      ? gider
        ? [
            ...same(m.giderKategorisi, gider.categoryId === args.categoryId),
            ...diff(m.giderTutari, tutar(gider.amount), tutar(args.amount), near(gider.amount, args.amount)),
            // Kasa satırı kasanın gününe, gider fişin gününe yazılır (fiş en çok 3 gün önceyse; cash-outs/write.ts)
            ...day(e.giderinGunu, gider.date, expenseDateFor(args.date, args.receipt?.receiptDate ?? null)),
          ]
        : missing(m.harcamadakiGider)
      : gider
        ? [m.harcamayaDaYazilmis]
        : []),
  ];
};

type ExpenseArgs = { categoryId: number; date: string; amount: number; paymentMethod: string | null; description: string | null; branchId?: string | null; receipt?: { photoId: number } | null };

const expenseAdd: OpVerifier<ExpenseArgs, unknown> = async (args, _before, ctx) => {
  const { m, e, dil, diff, text, day, same, missing } = yazi(ctx.dil);
  const [r] = ctx.made ? await db().select().from(s.expenseEntries).where(eq(s.expenseEntries.id, ctx.made)).limit(1) : [];
  if (!r) return missing(m.giderKaydi);
  const tutar = await money(args.branchId, dil);
  return [
    ...same(e.kategori, r.categoryId === args.categoryId),
    ...day(e.gun, r.date, args.date),
    ...diff(e.tutar, tutar(r.amount), tutar(args.amount), near(r.amount, args.amount)),
    ...same(e.odemeSekli, r.paymentMethod === args.paymentMethod),
    ...text(e.aciklama, r.description, args.description),
    // Eski bekleyen kartta şube yok (seçili şubeye yazılır): bakılmaz
    ...(args.branchId === undefined ? [] : same(e.sube, r.branchId === args.branchId)),
    ...same(e.fis, r.photoId === (args.receipt?.photoId ?? null)),
  ];
};

// ---------------------------------------------------------------- Zayi / ikram, mal girişi

type WasteArgs = { date: string; kind: string; productId: number | null; ingredientId: number | null; qty: number; reason: string | null };

const wasteAdd: OpVerifier<WasteArgs, unknown> = async (args, _before, ctx) => {
  const { m, e, diff, text, day, same, missing, miktar } = yazi(ctx.dil);
  // para-kapsamı: onaylanan kartın az önce yazdığı kayıt (tekil istemci anahtarı), tutar okunmaz
  const [r] = await db().select().from(s.wasteEntries).where(eq(s.wasteEntries.clientKey, ctx.opId)).limit(1);
  if (!r) return missing(m.zayiKaydi);
  return [
    ...same(e.sube, r.branchId === ctx.branch),
    ...day(e.gun, r.date, args.date),
    ...same(e.tur, r.kind === args.kind),
    ...same(args.productId ? e.urun : e.hammadde, r.productId === args.productId && r.ingredientId === args.ingredientId),
    ...diff(e.miktar, miktar(r.qty, r.unit), miktar(args.qty, r.unit), near(r.qty, args.qty, 1e-6)),
    ...text(e.neden, r.reason, args.reason),
  ];
};

type StockEntryArgs = { branchId: string; date: string; ingredientId: number; qty: number; unit: string; factor: number; supplier: string | null };

const stockEntryAdd: OpVerifier<StockEntryArgs, unknown> = async (args, _before, ctx) => {
  const { m, e, diff, text, day, same, missing, miktar } = yazi(ctx.dil);
  // Eylem satırın anahtarını formun anahtarı ve sırasından kurar (src/server/stok-girisi.ts).
  // para-kapsamı: onaylanan kartın az önce yazdığı kayıt (tekil istemci anahtarı), tutar okunmaz
  const [r] = await db().select().from(s.stockEntries).where(eq(s.stockEntries.clientKey, `${ctx.opId}:0`)).limit(1);
  if (!r) return missing(m.girisKaydi);
  return [
    ...same(e.sube, r.branchId === args.branchId),
    ...day(e.gun, r.date, args.date),
    ...same(e.tur, r.kind === "giris"),
    ...same(e.malzeme, r.ingredientId === args.ingredientId),
    ...diff(e.miktar, miktar(r.enteredQty, r.enteredUnit), miktar(args.qty, args.unit), near(r.enteredQty, args.qty, 1e-6) && r.enteredUnit === args.unit && near(r.factor, args.factor, 1e-9)),
    ...text(e.tedarikci, r.supplier, args.supplier),
    ...(r.voidedAt ? [m.iptalEdilmis] : []),
  ];
};

// ---------------------------------------------------------------- Vardiya

/** Yedi hücrenin farkları ("18 Aralık Cuma: okunan boş, beklenen 10–18") */
function cellDiffs(monday: string, found: readonly string[], expected: readonly string[], dil: Dil | undefined, name?: string): string[] {
  const { m, diff } = yazi(dil);
  // Kayıttaki yazım karşılaştırılır; gösterilen hücre kişinin dilinde ("İzin", "Off")
  const shown = (t: string | undefined) => {
    const p = t ? parseShiftCell(t) : null;
    return p?.ok ? formatShiftCell(p.cell, dil) || m.bos : t || m.bos;
  };
  return weekDays(monday).flatMap((d, i) => diff(`${name ? `${cleanName(name, 40)}, ` : ""}${dayLong(d, i, dil)}`, shown(found[i]), shown(expected[i]), (found[i] || "") === (expected[i] || "")));
}

const shiftCells: OpVerifier<{ branchId: string; monday: string; ref: string; changes: { date: string; text: string }[] }, { cells: string[] }> = async (args, before, ctx) => {
  const days = weekDays(args.monday);
  const expected = [...before.cells];
  for (const c of args.changes) expected[days.indexOf(c.date)] = c.text;
  const cells = (await personCells(args.branchId, args.monday, args.ref)).map((c) => formatShiftCell(c, "tr"));
  return { diffs: brief(cellDiffs(args.monday, cells, expected, ctx.dil), sonucMetin(ctx.dil ?? "tr").fark.gunDaha), undo: { cells } };
};

const shiftBatch: OpVerifier<{ branchId: string; monday: string; rows: { ref: string; name: string; cells: string[] }[] }, unknown> = async (args, _before, ctx) => {
  const now = await weekTexts(args.branchId, args.monday);
  const diffs = args.rows.flatMap((r) => cellDiffs(args.monday, now(r.ref), r.cells, ctx.dil, r.name));
  return { diffs: brief(diffs, sonucMetin(ctx.dil ?? "tr").fark.hucreDaha), undo: { rows: args.rows.map((r) => ({ ref: r.ref, cells: now(r.ref) })) } };
};

// ---------------------------------------------------------------- Liste

/** Her işlemin doğrulaması (katalog testi eksik olanı düşürür) */
// ---------------------------------------------------------------- Personel (AS1-5)

type HireArgs = { branchId: string; name: string; kind: string; netSalary: number; extras: number; mealCard: boolean; dailyWage: number; startMonth: string };

/** İşe giriş: eylemin açtığı satır kartın yazdığı gibi mi (ad, şube, tür, ücret, başladığı ay; ücret geçmişi boş) */
const staffHire: OpVerifier<HireArgs, unknown> = async (args, _before, ctx) => {
  const { m, o, e, tl, diff, text, same, missing, monthText, yesNo } = yazi(ctx.dil);
  const kindText = (k: string) => (k === "part_time" ? o.personel.tur.part_time : o.personel.tur.full_time);
  const now = ctx.made ? await staffPayOf(ctx.made) : null;
  if (!now) return missing(m.eklenenKisi);
  const { row, timeline } = now;
  const pay = timeline.base;
  return [
    ...text(m.ad, row.name, args.name),
    ...same(e.sube, row.branchId === args.branchId),
    ...diff(e.calismaTuru, kindText(row.kind), kindText(args.kind)),
    ...diff(m.netMaas, tl(pay.netSalary, 2), tl(args.netSalary, 2), near(pay.netSalary, args.netSalary)),
    ...diff(e.gunlukUcret, tl(pay.dailyWage, 2), tl(args.dailyWage, 2), near(pay.dailyWage, args.dailyWage)),
    ...diff(m.ekOdeme, tl(pay.extras, 2), tl(args.extras, 2), near(pay.extras, args.extras)),
    ...diff(e.yemekKarti, yesNo(pay.mealCard), yesNo(args.mealCard)),
    ...diff(e.basladigiAy, monthText(row.startMonth), monthText(args.startMonth)),
    ...diff(e.sonAy, monthText(row.endMonth), monthText(null)),
    ...same(m.ucretGecmisi, timeline.versions.length === 0),
  ];
};

/** Son çalıştığı ay; Geri al okunan ayla "bizim mi"ye bakar */
const staffLeave: OpVerifier<{ id: number; endMonth: string | null }, unknown> = async (args, _before, ctx) => {
  const { e, diff, missing, monthText } = yazi(ctx.dil);
  const now = await staffPayOf(args.id);
  if (!now) return missing(e.kisi);
  return { diffs: diff(e.sonAy, monthText(now.row.endMonth), monthText(args.endMonth), now.row.endMonth === args.endMonth), undo: { ...(ctx.undo as object | null), now: now.row.endMonth } };
};

type PayArgs = { id: number; month: string; netSalary?: number; extras?: number; dailyWage?: number };

/** Ücret: o aydaki değer kartın yazdığı mı, çizelge eylemin döndürdüğü mü (yalnız bu ay: sonraki ay eski tutarında) */
const staffPay: OpVerifier<PayArgs, unknown> = async (args, _before, ctx) => {
  const { m, e, tl, diff, same, missing, monthLabel } = yazi(ctx.dil);
  const now = await staffPayOf(args.id);
  if (!now) return missing(e.kisi);
  const at = payAt(now.timeline, args.month);
  const written = (ctx.undo as { after?: PayTimeline } | null)?.after;
  const ay = monthLabel(args.month);
  const diffs = [
    ...(args.netSalary === undefined ? [] : diff(m.ayNetMaas(ay), tl(at.netSalary, 2), tl(args.netSalary, 2), near(at.netSalary, args.netSalary))),
    ...(args.dailyWage === undefined ? [] : diff(m.ayGunlukUcret(ay), tl(at.dailyWage, 2), tl(args.dailyWage, 2), near(at.dailyWage, args.dailyWage))),
    ...(args.extras === undefined ? [] : diff(m.ayEkOdeme(ay), tl(at.extras, 2), tl(args.extras, 2), near(at.extras, args.extras))),
    ...(written ? same(m.ucretGecmisi, sameTimeline(now.timeline, written)) : []),
  ];
  return { diffs, undo: { ...(ctx.undo as object | null), now: now.timeline } };
};

// ---------------------------------------------------------------- Reçete önerisi (AS1-5)

/** Açılan öneri: beklemede, bu ürünün, önerilen satır kartın miktarıyla ve reçetenin öteki satırları olduğu gibi */
const recipeProposal: OpVerifier<{ userId: number; productId: number; ingredientId: number; qty: number; items: unknown[] }, { maxId: number }> = async (args, before, ctx) => {
  const { m, diff, same, missing, miktar } = yazi(ctx.dil);
  const hal: Record<string, string> = m.oneriHali;
  const id = ctx.made ?? (await createdRecipeRequestId(args, before.maxId));
  const r = id ? await recipeRequestState(id) : null;
  if (!r) return missing(m.acilanOneri);
  const line = r.after.items.find((i) => i.ingredientId === args.ingredientId);
  return [
    ...diff(m.oneriDurumu, hal[r.status] ?? r.status, hal.pending),
    ...same(m.oneriUrunu, r.productId === args.productId),
    ...(line ? diff(m.onerilenMiktar, miktar(line.qty, line.unit).trim(), miktar(args.qty, line.unit).trim(), near(line.qty, args.qty, 1e-9)) : missing(m.oneriSatiri)),
    ...same(m.oneriSatirSayisi, r.after.items.length === args.items.length),
  ];
};

// ---------------------------------------------------------------- Stok sayımı satırı, ay bazlı ayar (AS1-6)

/** Şubenin o ayki sayımında kalemin miktarı kartın yazdığı; Geri al okunan miktardan döner */
const stockCount: OpVerifier<{ branchId: string; month: string; ingredientId: number; unit: string; qty: number }, unknown> = async (args, _before, ctx) => {
  const { m, diff, miktar, monthLabel } = yazi(ctx.dil);
  const now = await countedQty(args.branchId, args.month, args.ingredientId);
  const show = (q: number | null) => (q === null ? m.sayilmadi : miktar(q, args.unit));
  return { diffs: diff(m.aySayimi(monthLabel(args.month)), show(now?.qty ?? null), show(args.qty), now !== null && near(now.qty, args.qty, 1e-9)), undo: { qty: now?.qty ?? null } };
};

/**
 * Ayarın kartın ayındaki değeri yeni değer; "yalnız bu ay"da ertesi ay eski değerinde. Geri al'ın görüntüsünde sürümlerin
 * "sonraki hâli" okunan sürümlerle yenilenir (Ayarlar'ın geri alması o listeyi şimdiki kayıtla karşılaştırır; önceki hâl ve
 * asıl girenlerin mührü değişmez)
 */
const monthSetting: OpVerifier<{ key: string; value: number; month: string; onlyMonth: boolean }, { versions: { fromMonth: string; value: number }[]; base: number }> = async (args, before, ctx) => {
  const { dil, diff, monthLabel } = yazi(ctx.dil);
  const key = args.key as VersionKey;
  const now = await settingVersionState(getDb(), key);
  const at = (m: string) => valueAt(now.sorted, now.base, m);
  const next = shiftMonth(args.month, 1);
  const was = valueAt(before.versions.map((v) => ({ key, branchId: "", ...v })), before.base, next);
  const read = now.sorted.map((v) => ({ fromMonth: v.fromMonth, value: v.value }));
  const u = ctx.undo as { snapshots?: { key?: unknown }[] } | null;
  return {
    diffs: [
      ...diff(monthLabel(args.month), versionValueText(key, at(args.month), dil), versionValueText(key, args.value, dil), at(args.month) === args.value),
      ...(args.onlyMonth ? diff(monthLabel(next), versionValueText(key, at(next), dil), versionValueText(key, was, dil), at(next) === was) : []),
    ],
    undo: Array.isArray(u?.snapshots) ? { snapshots: u.snapshots.map((sn) => (sn && sn.key === key ? { ...sn, after: read } : sn)) } : ctx.undo,
  };
};

// ---------------------------------------------------------------- Var olan hatırlatıcı (T24)

/** Hatırlatıcının beklenen hâlden farkları: kartın yazdığı alanlar da, dokunmaması gerekenler de */
function hatirlaticiFarki(now: HatirlaticiHali, beklenen: HatirlaticiHali, dil: Dil | undefined, haric: readonly (keyof HatirlaticiHali)[] = []): string[] {
  const { m, o, e, tl, diff, text, day, same } = yazi(dil);
  const { etiket: et } = odemeKartMetin(dil ?? "tr");
  const tutar = (n: number | null) => (n === null ? m.yok : tl(n, 2));
  const alan: Partial<Record<keyof HatirlaticiHali, () => string[]>> = {
    title: () => text(e.baslik, now.title, beklenen.title),
    kind: () => same(e.tur, now.kind === beklenen.kind),
    amount: () => diff(e.tutar, tutar(now.amount), tutar(beklenen.amount), now.amount === beklenen.amount || (now.amount !== null && beklenen.amount !== null && near(now.amount, beklenen.amount))),
    dueDate: () => day(et.siradakiGun, now.dueDate, beklenen.dueDate),
    anchorDate: () => same(et.ayGunu, now.anchorDate === beklenen.anchorDate),
    repeat: () => same(e.tekrar, now.repeat === beklenen.repeat),
    remindDaysBefore: () => diff(e.hatirlatma, o.hatirlatici.gunOnce(now.remindDaysBefore), o.hatirlatici.gunOnce(beklenen.remindDaysBefore)),
    note: () => text(e.aciklama, now.note, beklenen.note),
    branchId: () => same(e.sube, now.branchId === beklenen.branchId),
    active: () => (now.active === beklenen.active ? [] : [now.active ? m.hatirlaticiAcik : m.hatirlaticiKapali]),
  };
  return (Object.keys(alan) as (keyof HatirlaticiHali)[]).flatMap((k) => (haric.includes(k) ? [] : alan[k]!()));
}

const reminderEdit: OpVerifier<{ reminderId: number; values: Partial<HatirlaticiHali> }, HatirlaticiHali> = async (args, before, ctx) => {
  const { m, missing } = yazi(ctx.dil);
  const now = await hatirlaticiOku(args.reminderId);
  if (!now) return missing(m.hatirlatici);
  // Gün elle değişince tekrarın bağlandığı gün de değişir (eylemin işi); gün değişmediyse yerinde kalmalı
  const diffs = hatirlaticiFarki(now, { ...before, ...args.values }, ctx.dil, args.values.dueDate === before.dueDate ? [] : ["anchorDate"]);
  return { diffs, undo: { ...(ctx.undo as object | null), after: now } };
};

const reminderPostpone: OpVerifier<{ reminderId: number; target: string; next: string | null }, HatirlaticiHali> = async (args, before, ctx) => {
  const { m, missing, day } = yazi(ctx.dil);
  const { etiket: et, fark } = odemeKartMetin(ctx.dil ?? "tr");
  const now = await hatirlaticiOku(args.reminderId);
  if (!now) return missing(m.hatirlatici);
  const undo = { ...(ctx.undo as object | null), after: now };
  // Tek seferlikte gün ve notu eylem yazar ("asıl tarih"); tekrarlıda seri yalnız sıradaki döneme geçer
  if (args.next === null) return { diffs: hatirlaticiFarki(now, { ...before, dueDate: args.target }, ctx.dil, ["anchorDate", "note"]), undo };
  const seri = hatirlaticiFarki(now, { ...before, dueDate: args.next }, ctx.dil, ["amount"]);
  const createdId = (ctx.undo as { createdId?: number | null } | null)?.createdId ?? null;
  const kopya = createdId === null ? null : await hatirlaticiOku(createdId);
  if (!kopya) return { diffs: [...seri, ...missing(et.kopya)], undo };
  // Kopyanın adı, günü, tutarı ve şubesi serininkiyle aynı olmalı
  const farklar = [
    ...day(et.buDonem, kopya.dueDate, args.target),
    ...hatirlaticiFarki(kopya, { ...before, repeat: "none" }, ctx.dil, ["dueDate", "anchorDate", "note", "active"]),
    ...(kopya.active ? [] : [fark.kopyaKapali]),
  ];
  return { diffs: [...seri, ...farklar], undo: { ...undo, kopya } };
};

const reminderClose: OpVerifier<{ reminderId: number }, HatirlaticiHali> = async (args, before, ctx) => {
  const { m, missing } = yazi(ctx.dil);
  const now = await hatirlaticiOku(args.reminderId);
  if (!now) return missing(m.hatirlatici);
  return { diffs: hatirlaticiFarki(now, { ...before, active: false }, ctx.dil), undo: { ...(ctx.undo as object | null), after: now } };
};

const fixedReminder: OpVerifier<{ title: string; dueDate: string; branchId: string | null }, { gider: SabitGiderHali }> = async (args, before, ctx) => {
  const { m, missing } = yazi(ctx.dil);
  const { reminderId } = ctx.undo as { reminderId: number };
  const now = await hatirlaticiOku(reminderId);
  if (!now) return missing(m.eklenenHatirlatici);
  const { gider } = before;
  // Notu, kaç gün önce haber vereceğini ve bağlandığı günü eylem seçer: kart onları göstermez
  const beklenen: HatirlaticiHali = { ...now, title: args.title, kind: gider.kind, amount: gider.amount, dueDate: args.dueDate, repeat: gider.repeat ?? now.repeat, branchId: args.branchId, active: true };
  return { diffs: hatirlaticiFarki(now, beklenen, ctx.dil), undo: { reminderId, after: now } };
};

// ---------------------------------------------------------------- Var olan fatura (T24)

type VadeBefore = Pick<FaturaHali, "dueDate">;

/** İki vade kartının ortak denetimi: vade yazıldı, fatura hâlâ ödenmemiş. Yazılı vadesi olmayan faturada geri al görüntüsü yoktur (null kalır) */
function vadeFarki(now: FaturaHali, dueDate: string, before: VadeBefore, undo: unknown, dil: Dil | undefined) {
  const { m, day } = yazi(dil);
  return {
    diffs: [...day(odemeKartMetin(dil ?? "tr").etiket.vade, now.dueDate, dueDate), ...(now.unpaid ? [] : [m.faturaOdenmis])],
    undo: before.dueDate === null ? null : { ...(undo as object | null), after: now },
  };
}

const invoicePostpone: OpVerifier<{ invoiceId: number; dueDate: string }, VadeBefore> = async (args, before, ctx) => {
  const { e, missing } = yazi(ctx.dil);
  const now = await faturaOku(args.invoiceId);
  return now ? vadeFarki(now, args.dueDate, before, ctx.undo, ctx.dil) : missing(e.fatura);
};

const invoiceDue: OpVerifier<{ invoiceId: number; dueDate: string }, VadeBefore> = async (args, before, ctx) => {
  const { e, missing } = yazi(ctx.dil);
  const now = await faturaOku(args.invoiceId);
  return now ? vadeFarki(now, args.dueDate, before, ctx.undo, ctx.dil) : missing(e.fatura);
};

const invoiceCategory: OpVerifier<{ invoiceId: number; category: string }, unknown> = async (args, _before, ctx) => {
  const { e, diff, missing } = yazi(ctx.dil);
  const now = await faturaOku(args.invoiceId);
  if (!now) return missing(e.fatura);
  const cats = await readInvoiceCategories(db());
  // Kontrolde kalması fark değildir: kalemi hammaddeye bağlı komisyon faturasını eylem kontrolde tutar, ileti söyler
  return {
    diffs: diff(e.kategori, cleanName(categoryName(cats, now.category)), cleanName(categoryName(cats, args.category)), now.category === args.category),
    undo: { ...(ctx.undo as object | null), after: now },
  };
};

const invoiceCheck: OpVerifier<{ invoiceId: number }, { category: string }> = async (args, before, ctx) => {
  const { e, same, missing } = yazi(ctx.dil);
  const now = await faturaOku(args.invoiceId);
  if (!now) return missing(e.fatura);
  return { diffs: [...(now.needsReview ? [odemeKartMetin(ctx.dil ?? "tr").fark.kontroldeKaldi] : []), ...same(e.kategori, now.category === before.category)], undo: { ...(ctx.undo as object | null), after: now } };
};

// ---------------------------------------------------------------- Faturası beklenen kasadan alım (T24)

const cashOutExpense: OpVerifier<{ cashOutId: number; categoryId: number; amount: number; expenseDay: string; branchId: string }, unknown> = async (args, _before, ctx) => {
  const { m, e, dil, diff, day, same, missing } = yazi(ctx.dil);
  const now = await alimGideri(args.cashOutId, ctx.made ?? undefined);
  if (!now) return missing(m.harcamadakiGider);
  const tutar = await money(now.branchId, dil);
  const kategori = async (id: number) => {
    const [c] = await db().select({ name: s.expenseCategories.name }).from(s.expenseCategories).where(eq(s.expenseCategories.id, id)).limit(1);
    return c ? cleanName(kayitliKategori(c.name, dil)) : m.yok;
  };
  const kategoriFarki = now.categoryId === args.categoryId ? [] : diff(m.giderKategorisi, await kategori(now.categoryId), await kategori(args.categoryId), false);
  return [...diff(m.giderTutari, tutar(now.amount), tutar(args.amount), near(now.amount, args.amount)), ...kategoriFarki, ...day(e.giderinGunu, now.date, args.expenseDay), ...same(e.sube, now.branchId === args.branchId)];
};

const cashOutDismiss: OpVerifier<{ cashOutId: number }, unknown> = async (args, _before, ctx) => {
  const { missing, m } = yazi(ctx.dil);
  const { fark } = odemeKartMetin(ctx.dil ?? "tr");
  const [isaret, bekliyor] = await Promise.all([alimIsareti(args.cashOutId), bekleyenAlim(args.cashOutId)]);
  if (bekliyor) return { diffs: [fark.listede], undo: { ...(ctx.undo as object | null), isaret } };
  return isaret === "yok" ? missing(m.kasaSatiri) : [];
};

// ---------------------------------------------------------------- Tedarikçinin hesabı (T24 2. bölüm)

const supplierDebt: OpVerifier<{ cardId: number; amount: number; date: string; costMode: string; categoryId: number | null; branchId: string | null; dueDate: string | null }, unknown> = async (args, _before, ctx) => {
  const { e, tl, diff, day, same, missing } = yazi(ctx.dil);
  const { fark, etiket: et } = cariKartMetin(ctx.dil ?? "tr");
  const [r] = ctx.made ? await db().select().from(s.supplierEntries).where(eq(s.supplierEntries.id, ctx.made)).limit(1) : [];
  if (!r || r.kind !== "borc") return missing(fark.alimKaydi);
  const giderler = await db().select().from(s.expenseEntries).where(eq(s.expenseEntries.supplierEntryId, r.id));
  const kayit = [
    ...same(e.tedarikci, r.supplierId === args.cardId),
    ...diff(e.tutar, tl(r.amount, 2), tl(args.amount, 2), near(r.amount, args.amount, 0.0051)),
    ...day(et.alimGunu, r.date, args.date),
    ...day(et.vade, r.dueDate, args.dueDate),
    ...same(et.gider, r.costMode === args.costMode),
  ];
  if (args.costMode !== "gider") return [...kayit, ...(giderler.length ? [fark.fazlaGider] : [])];
  const [g] = giderler;
  if (!g) return [...kayit, ...missing(fark.gider)];
  return [...kayit, ...diff(fark.gider, tl(g.amount, 2), tl(args.amount, 2), near(g.amount, args.amount, 0.0051)), ...day(fark.gider, g.date, args.date), ...same(e.kategori, g.categoryId === args.categoryId), ...same(e.sube, g.branchId === args.branchId)];
};

const debtPaid: OpVerifier<{ debtId: number; cardId: number }, { kalan: number; hesaptan: number; sekil: string }> = async (args, before, ctx) => {
  const { e, tl, diff, same, missing } = yazi(ctx.dil);
  const { fark, etiket: et } = cariKartMetin(ctx.dil ?? "tr");
  const now = await cariAlimOku(args.debtId);
  if (!now) return missing(fark.alimKaydi);
  const kalan = diff(et.kalan, tl(now.kalan, 2), tl(0, 2), near(now.kalan, 0));
  const kayit = round2(before.kalan - before.hesaptan);
  const [p] = ctx.made ? await db().select().from(s.supplierEntries).where(eq(s.supplierEntries.id, ctx.made)).limit(1) : [];
  if (kayit <= EPS) return [...kalan, ...same(fark.odemeKaydi, !p)];
  if (!p || p.kind !== "odeme") return [...kalan, ...missing(fark.odemeKaydi)];
  return [...kalan, ...diff(et.kayit, tl(p.amount, 2), tl(kayit, 2), near(p.amount, kayit, 0.0051)), ...same(e.odemeSekli, p.method === before.sekil), ...same(e.tedarikci, p.supplierId === args.cardId)];
};

const debtDue: OpVerifier<{ debtId: number; dueDate: string }, { dueDate: string | null }> = async (args, before, ctx) => {
  const { day, missing } = yazi(ctx.dil);
  const { fark, etiket: et } = cariKartMetin(ctx.dil ?? "tr");
  const now = await cariAlimOku(args.debtId);
  return now ? { diffs: day(et.vade, now.dueDate, args.dueDate), undo: before.dueDate === null ? ctx.undo : { after: now.dueDate } } : missing(fark.alimKaydi);
};

const debtSnooze: OpVerifier<{ debtId: number; until: string }, unknown> = async (args, _before, ctx) => {
  const { day, missing } = yazi(ctx.dil);
  const { fark } = cariKartMetin(ctx.dil ?? "tr");
  const now = await cariAlimOku(args.debtId);
  return now ? day(fark.yeniden, now.remindAfter, args.until) : missing(fark.alimKaydi);
};

const candidateDismiss: OpVerifier<{ debtId: number; invoiceId: number }, unknown> = async (args, _before, ctx) => {
  const { fark } = cariKartMetin(ctx.dil ?? "tr");
  const now = await cariAlimOku(args.debtId);
  if (!now) return yazi(ctx.dil).missing(fark.alimKaydi);
  return now.ayrilan.includes(args.invoiceId) ? [] : [fark.adayDuruyor];
};

const cashOutApart: OpVerifier<{ cashOutId: number }, unknown> = async (args, _before, ctx) => {
  const { same } = yazi(ctx.dil);
  return same(cariKartMetin(ctx.dil ?? "tr").etiket.hesap, await kasaSatiriAyri(args.cashOutId));
};

// ---------------------------------------------------------------- Ürün, hammadde ve fiyat önerisi (T25)

const keepSoldOut: OpVerifier<{ siteMenuId: string }, { isActive: boolean }> = async (args, before, ctx) => {
  const { m, o, e, diff, missing } = yazi(ctx.dil);
  const { kapali } = urunKartMetin(ctx.dil ?? "tr");
  const now = await kalemDurumu(args.siteMenuId);
  if (!now) return missing(m.siteKalemi);
  if (now.isActive) await siteYanitiOkundu(args.siteMenuId, false);
  const diffs = diff(e.durum, now.isActive ? o.tukendi.satista : o.tukendi.tukendi, kapali.durum, !now.isActive && now.isaret === null);
  return before.isActive ? { diffs, undo: { updatedAt: now.updatedAt } } : diffs;
};

const priceAlertClose: OpVerifier<{ productId: number }, { cost: number }> = async (args, before, ctx) => {
  const { same } = yazi(ctx.dil);
  const now = await zamKaydi(args.productId);
  return { diffs: same(urunKartMetin(ctx.dil ?? "tr").etiket.zam, now !== null && near(now.cost, before.cost)), undo: { at: now?.at ?? null } };
};

const productAdd: OpVerifier<{ name: string; size: string; categoryId: number; price: number; copyFromId: number | null; branchId: string }, unknown> = async (args, _before, ctx) => {
  const { e, tl, diff, text, same, missing } = yazi(ctx.dil);
  const { fark, etiket: et } = urunKartMetin(ctx.dil ?? "tr");
  const [r] = ctx.made ? await db().select().from(s.products).where(eq(s.products.id, ctx.made)).limit(1) : [];
  if (!r) return missing(fark.urun);
  const satir = async (id: number) => (await db().select({ i: s.recipeItems.ingredientId, q: s.recipeItems.qty }).from(s.recipeItems).where(eq(s.recipeItems.productId, id)).orderBy(s.recipeItems.ingredientId, s.recipeItems.qty)).map((x) => `${x.i}:${x.q}`).join();
  const recete = args.copyFromId === null ? true : (await satir(r.id)) === (await satir(args.copyFromId));
  return [
    ...text(et.ad, r.name, args.name),
    ...diff(e.boylar, r.size, args.size),
    ...same(e.kategori, r.categoryId === args.categoryId),
    ...diff(e.satisFiyati, tl(r.price, 2), tl(args.price, 2), near(r.price, args.price)),
    ...same(et.satis, await subeMenusunde(r.saleItemId, args.branchId)),
    ...same(et.recete, recete),
  ];
};

/** Geri al'ın baktığı an, okunan satırınki: kart farkı gösterdiyse Geri al o değerden döner */
const okunanAn = (r: { updatedAt: Date }) => ({ updatedAt: r.updatedAt.toISOString() });

const ingredientEstimate: OpVerifier<{ ingredientId: number; isEstimate: boolean }, unknown> = async (args, _before, ctx) => {
  const { e, diff, yesNo, missing } = yazi(ctx.dil);
  const now = await hammaddeKaydi(args.ingredientId);
  return now ? { diffs: diff(e.tahmini, yesNo(now.isEstimate), yesNo(args.isEstimate)), undo: okunanAn(now) } : missing(urunKartMetin(ctx.dil ?? "tr").fark.hammadde);
};

const ingredientActive: OpVerifier<{ ingredientId: number; active: boolean }, unknown> = async (args, _before, ctx) => {
  const { diff, yesNo, missing } = yazi(ctx.dil);
  const { fark, etiket: et } = urunKartMetin(ctx.dil ?? "tr");
  const now = await hammaddeKaydi(args.ingredientId);
  return now ? { diffs: diff(et.aktif, yesNo(now.active), yesNo(args.active)), undo: okunanAn(now) } : missing(fark.hammadde);
};

/** Hammaddenin kartta yazılan alanları kayıttakiyle aynı mı (kategori ve sayım grubu anahtarla karşılaştırılır, adı gösterilmez) */
function hammaddeFarki(now: typeof s.ingredients.$inferSelect, beklenen: { name?: string; category?: string; supplier?: string | null; packageDesc?: string | null; countGroup?: string | null; note?: string | null }, dil: Dil | undefined): string[] {
  const { e, text, same } = yazi(dil);
  const { etiket: et } = urunKartMetin(dil ?? "tr");
  return [
    ...(beklenen.name === undefined ? [] : text(et.ad, now.name, beklenen.name)),
    ...(beklenen.category === undefined ? [] : same(e.kategori, now.category === beklenen.category)),
    ...(beklenen.supplier === undefined ? [] : text(e.tedarikci, now.supplier, beklenen.supplier)),
    ...(beklenen.packageDesc === undefined ? [] : text(et.paketAciklamasi, now.packageDesc, beklenen.packageDesc)),
    ...(beklenen.countGroup === undefined ? [] : same(et.sayimGrubu, now.countGroup === beklenen.countGroup)),
    ...(beklenen.note === undefined ? [] : text(e.not, now.note, beklenen.note)),
  ];
}

const ingredientEdit: OpVerifier<{ ingredientId: number; yeni: Parameters<typeof hammaddeFarki>[1] }, unknown> = async (args, _before, ctx) => {
  const now = await hammaddeKaydi(args.ingredientId);
  return now ? { diffs: hammaddeFarki(now, args.yeni, ctx.dil), undo: okunanAn(now) } : yazi(ctx.dil).missing(urunKartMetin(ctx.dil ?? "tr").fark.hammadde);
};

const ingredientAdd: OpVerifier<{ name: string; category: string; supplier: string | null; packageDesc: string | null; countGroup: string | null; packagePrice: number; packageSize: number; unit: string; vatRate: number; isEstimate: boolean; countUnit: string | null }, unknown> = async (args, _before, ctx) => {
  const { e, tl, num, diff, same, yesNo, miktar, missing } = yazi(ctx.dil);
  const { fark, etiket: et } = urunKartMetin(ctx.dil ?? "tr");
  const now = ctx.made ? await hammaddeKaydi(ctx.made) : null;
  if (!now) return missing(fark.hammadde);
  return [
    ...hammaddeFarki(now, args, ctx.dil),
    ...diff(e.paketFiyati, tl(now.packagePrice, 2), tl(args.packagePrice, 2), near(now.packagePrice, args.packagePrice)),
    ...diff(e.paket, miktar(now.packageSize, now.unit), miktar(args.packageSize, args.unit), now.packageSize === args.packageSize && now.unit === args.unit),
    ...diff(e.tahmini, yesNo(now.isEstimate), yesNo(args.isEstimate)),
    ...diff(et.kdv, `%${num(now.vatRate * 100, 2)}`, `%${num(args.vatRate * 100, 2)}`),
    ...same(et.sayimda, now.countUnit === args.countUnit),
  ];
};

const holdApprove: OpVerifier<{ holdId: number }, { packagePrice: number; packageSize: number }> = async (args, before, ctx) => {
  const { e, tl, miktar, diff, same, yesNo, missing } = yazi(ctx.dil);
  const { fark, etiket: et } = urunKartMetin(ctx.dil ?? "tr");
  const now = await oneriKaydi(args.holdId);
  if (!now) return missing(fark.oneri);
  const diffs = [
    ...same(et.karar, now.status === "approved"),
    ...diff(e.paketFiyati, tl(now.packagePrice, 2), tl(before.packagePrice, 2), near(now.packagePrice, before.packagePrice)),
    ...diff(e.paket, miktar(now.packageSize, now.unit), miktar(before.packageSize, now.unit)),
    ...diff(e.tahmini, yesNo(now.isEstimate), yesNo(false)),
  ];
  return { diffs, undo: { at: now.decidedAt } };
};

const holdReject: OpVerifier<{ holdId: number; ingredientId: number; stopUpdates: boolean }, { simdiFiyat: number }> = async (args, before, ctx) => {
  const { e, tl, diff, same, missing } = yazi(ctx.dil);
  const { fark, etiket: et } = urunKartMetin(ctx.dil ?? "tr");
  const now = await oneriKaydi(args.holdId);
  if (!now) return missing(fark.oneri);
  const [bag] = await db().select({ acik: s.parasutProductLinks.updatePrice }).from(s.parasutProductLinks).where(eq(s.parasutProductLinks.productKey, now.productKey)).limit(1);
  const diffs = [
    ...same(et.karar, now.status === "rejected"),
    ...diff(e.paketFiyati, tl(now.packagePrice, 2), tl(before.simdiFiyat, 2), near(now.packagePrice, before.simdiFiyat)),
    ...same(et.guncelleme, bag?.acik === !args.stopUpdates),
  ];
  return { diffs, undo: { at: now.decidedAt } };
};

const holdReopen: OpVerifier<{ holdId: number }, unknown> = async (args, _before, ctx) => {
  const { same, missing } = yazi(ctx.dil);
  const { fark, etiket: et } = urunKartMetin(ctx.dil ?? "tr");
  const now = await oneriKaydi(args.holdId);
  return now ? same(et.karar, now.status === "pending") : missing(fark.oneri);
};

const holdRead: OpVerifier<{ invoiceId: number; productKey: string }, unknown> = async (args, _before, ctx) => {
  const r = s.invoiceReadings;
  const [now] = await db().select({ status: r.status }).from(r).where(and(eq(r.invoiceId, args.invoiceId), eq(r.productKey, args.productKey))).limit(1);
  return now?.status === "ok" ? [] : yazi(ctx.dil).missing(urunKartMetin(ctx.dil ?? "tr").fark.okuma);
};

const productIgnore: OpVerifier<{ productKey: string }, unknown> = async (args, _before, ctx) => {
  const at = await degilIsareti(args.productKey);
  return { diffs: yazi(ctx.dil).same(urunKartMetin(ctx.dil ?? "tr").etiket.bekleyen, at !== null), undo: { at } };
};

// ---------------------------------------------------------------- Nakit planı, ay kayıtları, sabit gider, yatırım (T25)

// Tutmayan doğrulamada Geri al okunan değerle karşılaştırır (`yazilan`; apply.ts)

const cashBalance: OpVerifier<{ amount: number; day?: string }, BakiyeHali> = async (args, _before, ctx) => {
  const { m, tl, diff, day } = yazi(ctx.dil);
  const { fark, etiket } = giderKartMetin(ctx.dil ?? "tr");
  const now = await bakiyeHali();
  return { diffs: [...diff(fark.bakiye, now.balance === null ? m.bos : tl(now.balance, 2), tl(args.amount, 2)), ...(args.day ? day(etiket.bakiyeGunu, now.balanceDate, args.day) : [])], undo: { yazilan: now } };
};

const cashEstimate: OpVerifier<{ excluded: string[] }, unknown> = async (args, _before, ctx) => {
  const now = await tahminDisi();
  return { diffs: yazi(ctx.dil).same(giderKartMetin(ctx.dil ?? "tr").fark.tahmin, ayniKalemler(now, args.excluded)), undo: { yazilan: now } };
};

const channelMonth: OpVerifier<Hakedis & { channel: ChannelKey; month: string }, unknown> = async (args, _before, ctx) => {
  const now = await hakedisOku(args.channel, args.month);
  return { diffs: yazi(ctx.dil).same(giderKartMetin(ctx.dil ?? "tr").fark.hakedis, JSON.stringify(now) === JSON.stringify(zHakedis.parse(args))), undo: { yazilan: now } };
};

const pnlCell: OpVerifier<{ month: string; rowKey: string; amount: number; note: string | null }, Hucre> = async (args, _before, ctx) => {
  const { m, tl, diff, text } = yazi(ctx.dil);
  const { fark, etiket } = giderKartMetin(ctx.dil ?? "tr");
  const now = await hucreOku(args.month, args.rowKey);
  return { diffs: [...diff(fark.hucre, now.amount === null ? m.bos : tl(now.amount, 2), tl(args.amount, 2)), ...text(etiket.not, now.note, args.note)], undo: { yazilan: now } };
};

const monthNote: OpVerifier<{ month: string; branchId: string; note: string }, unknown> = async (args, _before, ctx) => {
  const now = await ayNotuOku(args.month, args.branchId);
  return { diffs: yazi(ctx.dil).text(giderKartMetin(ctx.dil ?? "tr").etiket.not, now, args.note), undo: { yazilan: now } };
};

type GiderArgs = { id: number | null; name: string; section: "personel" | "faturalar" | "kira" | "genel"; period: "aylik" | "gunluk" | "haftalik" | "yillik"; amount: number; note: string | null; month: string; branchId: string | null };
const fixedExpense: OpVerifier<GiderArgs, unknown> = async (args, _before, ctx) => {
  const { dil, e, text, diff, same, missing } = yazi(ctx.dil);
  const t = giderKartMetin(dil);
  const id = args.id ?? ctx.made;
  const now = id ? await giderOku(id) : null;
  if (!now) return missing(t.fark.gider);
  const { period, amount } = giderTutari(now, args.month);
  const tl = await money(now.branchId, dil);
  const diffs = [
    ...text(t.etiket.ad, now.name, args.name),
    ...diff(t.etiket.bolum, t.gider.bolumler[now.section], t.gider.bolumler[args.section]),
    ...diff(t.etiket.tutarHaric, tl(amount), tl(args.amount), near(amount, args.amount)),
    ...diff(t.etiket.donem, t.gider.donemler[period], t.gider.donemler[args.period]),
    ...text(t.etiket.not, now.note, args.note),
    ...same(e.sube, now.branchId === args.branchId),
  ];
  // Onayın değiştirdiği hatırlatıcılar görüntüde kalır (apply.ts giderGeri)
  return args.id === null ? diffs : { diffs, undo: { ...(ctx.undo as object | null), yazilan: now } };
};

const fixedExpenseEnd: OpVerifier<{ id: number; month: string | null }, unknown> = async (args, _before, ctx) => {
  const { diff, missing, monthText } = yazi(ctx.dil);
  const t = giderKartMetin(ctx.dil ?? "tr");
  const now = await giderOku(args.id);
  return now ? { diffs: diff(t.etiket.sonAy, monthText(now.endMonth), monthText(args.month)), undo: { yazilan: now.endMonth } } : missing(t.fark.gider);
};

const investment: OpVerifier<Yatirim & { id: number | null }, unknown> = async (args, _before, ctx) => {
  const { same, missing } = yazi(ctx.dil);
  const { fark } = giderKartMetin(ctx.dil ?? "tr");
  const id = args.id ?? ctx.made;
  const now = id ? await yatirimOku(id) : null;
  if (!now) return missing(fark.yatirim);
  const diffs = same(fark.yatirim, JSON.stringify(now) === JSON.stringify(zYatirim.parse(args)));
  return args.id === null ? diffs : { diffs, undo: { yazilan: now } };
};

const cashReportEmail: OpVerifier<{ id: number }, unknown> = async (args, _before, ctx) => {
  const now = await kasaEpostasi(args.id);
  const { fark, etiket } = giderKartMetin(ctx.dil ?? "tr");
  return now ? yazi(ctx.dil).same(etiket.eposta, now.status === "sent") : yazi(ctx.dil).missing(fark.rapor);
};

// ---------------------------------------------------------------- Kritik eşik, faturanın şubesi, alım yok, bulgular (T25)

const stockThreshold: OpVerifier<{ branchId: string; ingredientId: number; qty: number }, Esik> = async (args, before, ctx) => {
  const { same, missing } = yazi(ctx.dil);
  const { fark } = stokKartMetin(ctx.dil ?? "tr");
  const now = await esikOku(args.branchId, args.ingredientId);
  if (!now) return missing(fark.malzeme);
  return { diffs: same(fark.esik, now.birim === before.birim && now.qty !== null && near(now.qty, args.qty)), undo: { yazilan: now } };
};

const invoiceBranch: OpVerifier<{ invoiceId: number; value: string }, { payable: number }> = async (args, before, ctx) => {
  const { e, same, missing } = yazi(ctx.dil);
  const now = await faturaSubesiOku(args.invoiceId);
  if (!now) return missing(e.fatura);
  return { diffs: [...same(stokKartMetin(ctx.dil ?? "tr").etiket.faturaSubesi, now.value === args.value), ...same(e.tutar, near(now.payable, before.payable))], undo: { yazilan: now.value } };
};

const noPurchase: OpVerifier<{ month: string; ingredientId: number }, unknown> = async (args, _before, ctx) => {
  const now = await alimSatiri(args.month, args.ingredientId);
  return { diffs: yazi(ctx.dil).same(stokKartMetin(ctx.dil ?? "tr").fark.alim, now?.qty === 0 && now.note === NO_PURCHASE_NOTE), undo: now ? { yazilan: now } : ctx.undo };
};

const findingSave: OpVerifier<Omit<Bulgu, "resolved"> & { id: number | null }, unknown> = async (args, _before, ctx) => {
  const { text, missing } = yazi(ctx.dil);
  const { etiket, fark } = stokKartMetin(ctx.dil ?? "tr");
  const id = args.id ?? ctx.made;
  const now = id === null ? null : await bulguOku(id);
  if (!now) return missing(fark.bulgu);
  return { diffs: [...text(etiket.bolum, now.section, args.section), ...text(etiket.baslik, now.title, args.title), ...text(etiket.ayrinti, now.detail, args.detail)], undo: { yazilan: now, id } };
};

const findingResolve: OpVerifier<{ id: number; cozuldu: boolean }, unknown> = async (args, _before, ctx) => {
  const { same, missing } = yazi(ctx.dil);
  const { etiket, fark } = stokKartMetin(ctx.dil ?? "tr");
  const now = await bulguOku(args.id);
  if (!now) return missing(fark.bulgu);
  return { diffs: same(etiket.durum, now.resolved === args.cozuldu), undo: { yazilan: now } };
};

// ---------------------------------------------------------------- Kontrol listeleri, karaoke, kişisel hatırlatıcı (T25, § 2.8)

const checklistAnswer: OpVerifier<YanitIsi & { templateId: number; day: string; branchId: string; itemId: number }, GunMaddesi> = async (args, before, ctx) => {
  const { same, missing } = yazi(ctx.dil);
  const { fark } = gunlukKartMetin(ctx.dil ?? "tr");
  const now = await gunMaddesiOku(args.templateId, args.day, args.branchId, args.itemId);
  if (!now?.yanit) return missing(fark.yanit);
  return { diffs: same(fark.yanit, JSON.stringify(now.yanit) === JSON.stringify(yeniYanit(args, before.madde))), undo: ctx.undo ? { yazilan: now } : null };
};

/** Listenin beklenenden farklı alanları, kartın etiketleriyle */
function listeFarki(now: Liste, beklenen: Liste, dil: Dil | undefined): string[] {
  const { text, same, e } = yazi(dil);
  const { etiket: et } = gunlukKartMetin(dil ?? "tr");
  return [
    ...text(et.ad, now.name, beklenen.name),
    ...text(et.aciklama, now.description, beklenen.description),
    ...text(et.saatler, `${now.opensAt} – ${now.dueAt}`, `${beklenen.opensAt} – ${beklenen.dueAt}`),
    ...same(et.gunler, now.weekdays.join() === beklenen.weekdays.join()),
    ...same(et.personel, now.staffAllowed === beklenen.staffAllowed),
    ...same(et.durum, now.active === beklenen.active),
    ...same(e.sube, now.branchId === beklenen.branchId),
  ];
}

const checklistSave: OpVerifier<Liste & { id?: number }, unknown> = async (args, _before, ctx) => {
  const { missing } = yazi(ctx.dil);
  const id = args.id ?? ctx.made;
  const now = id === null ? null : await listeOku(id);
  return now ? { diffs: listeFarki(now, args, ctx.dil), undo: { yazilan: now, id } } : missing(gunlukKartMetin(ctx.dil ?? "tr").fark.liste);
};

const checklistActivity: OpVerifier<{ id: number; etkin: boolean }, ListeKaydi> = async (args, before, ctx) => {
  const { missing } = yazi(ctx.dil);
  const now = await listeOku(args.id);
  return now ? { diffs: listeFarki(now, { ...before, active: args.etkin }, ctx.dil), undo: { yazilan: now } } : missing(gunlukKartMetin(ctx.dil ?? "tr").fark.liste);
};

const checklistItem: OpVerifier<Omit<Madde, "active"> & { id: number | null }, unknown> = async (args, _before, ctx) => {
  const { text, same, missing, num } = yazi(ctx.dil);
  const { etiket: et, fark } = gunlukKartMetin(ctx.dil ?? "tr");
  const id = args.id ?? ctx.made;
  const now = id === null ? null : await maddeOku(id);
  if (!now?.active) return missing(fark.madde);
  const aralik = (i: Pick<Madde, "min" | "max" | "unit">) => `${[i.min, i.max].map((n) => (n === null ? "" : num(n, 2))).join("–")} ${i.unit ?? ""}`;
  const diffs = [
    ...text(et.madde, now.label, args.label),
    ...text(et.bolum, now.section, args.section),
    ...text(et.ipucu, now.hint, args.hint),
    ...same(et.tur, now.type === args.type),
    ...same(et.zorunlu, now.required === args.required),
    ...text(et.aralik, aralik(now), aralik(args)),
  ];
  return { diffs, undo: ctx.undo ? { yazilan: now } : null };
};

const checklistMove: OpVerifier<{ id: number; yukari: boolean }, { sira: number[] }> = async (args, before, ctx) => {
  const { same, missing } = yazi(ctx.dil);
  const { fark } = gunlukKartMetin(ctx.dil ?? "tr");
  const now = await bolumSirasi(args.id);
  return now ? { diffs: same(fark.sira, now.join() === tasinmisSira(before.sira, args.id, args.yukari).join()), undo: { yazilan: now } } : missing(fark.madde);
};

const checklistItemBack: OpVerifier<{ id: number }, unknown> = async (args, _before, ctx) => {
  const { missing } = yazi(ctx.dil);
  return (await maddeOku(args.id))?.active ? [] : missing(gunlukKartMetin(ctx.dil ?? "tr").fark.madde);
};

const karaokeStart: OpVerifier<{ dakika: number }, unknown> = async (args, _before, ctx) => {
  const { same, missing } = yazi(ctx.dil);
  const { etiket: et, fark } = gunlukKartMetin(ctx.dil ?? "tr");
  const now = ctx.made === null ? null : await seansOku(ctx.made);
  if (!now) return missing(fark.oturum);
  const dakika = (Date.parse(now.endsAt) - Date.parse(now.startsAt)) / 60_000 + now.extraMinutes;
  return { diffs: [...same(et.sure, dakika === args.dakika), ...same(et.durum, now.endedAt === null)], undo: { yazilan: now, id: ctx.made } };
};

const karaokeExtend: OpVerifier<{ id: number; dakika: number }, Seans> = async (args, before, ctx) => {
  const { same, missing } = yazi(ctx.dil);
  const { etiket: et, fark } = gunlukKartMetin(ctx.dil ?? "tr");
  const now = await seansOku(args.id);
  return now ? same(et.bitis, now.extraMinutes === before.extraMinutes + args.dakika && now.endedAt === null) : missing(fark.oturum);
};

const karaokeEnd: OpVerifier<{ id: number }, unknown> = async (args, _before, ctx) => {
  const { same, missing } = yazi(ctx.dil);
  const { etiket: et, fark } = gunlukKartMetin(ctx.dil ?? "tr");
  const now = await seansOku(args.id);
  return now ? { diffs: same(et.durum, now.endedAt !== null), undo: ctx.undo ? { yazilan: now } : null } : missing(fark.oturum);
};

const kisiselSave: OpVerifier<Pick<Hatirlaticim, "title" | "note" | "dueDate" | "dueTime" | "repeat" | "sound"> & { id: number | null; userId: number }, unknown> = async (args, _before, ctx) => {
  const { text, day, same, missing } = yazi(ctx.dil);
  const { etiket: et, fark } = gunlukKartMetin(ctx.dil ?? "tr");
  const id = args.id ?? ctx.made;
  const now = id === null ? null : await hatirlaticimOku(id, args.userId);
  if (!now) return missing(fark.hatirlatici);
  const diffs = [
    ...text(et.baslik, now.title, args.title),
    ...same(et.kisiselNot, now.note === args.note),
    ...day(et.zaman, now.dueDate, args.dueDate),
    ...text(et.zaman, now.dueTime, args.dueTime),
    ...same(et.tekrar, now.repeat === args.repeat),
    ...same(et.ses, now.sound === args.sound),
    ...same(et.durum, now.active),
  ];
  return { diffs, undo: { yazilan: now, id } };
};

/** Tamamlandı ve ertele: kartta yazan zaman; tekrarı yoksa kapanmış */
const kisiselMoved: OpVerifier<{ id: number; userId: number; hedef: Pick<Hatirlaticim, "dueDate" | "dueTime"> | null }, unknown> = async (args, _before, ctx) => {
  const { text, day, same, missing } = yazi(ctx.dil);
  const { etiket: et, fark } = gunlukKartMetin(ctx.dil ?? "tr");
  const now = await hatirlaticimOku(args.id, args.userId);
  if (!now) return missing(fark.hatirlatici);
  const { hedef } = args;
  const diffs = hedef ? [...day(et.zaman, now.dueDate, hedef.dueDate), ...text(et.zaman, now.dueTime, hedef.dueTime), ...same(et.durum, now.active)] : same(et.durum, !now.active);
  return { diffs, undo: { yazilan: now } };
};

// ---------------------------------------------------------------- Panelin şube görünümü, site satışları

const branchView: OpVerifier<{ scope: string }, unknown> = async (args, _before, ctx) => {
  const dil = ctx.dil ?? "tr";
  const [{ scope }, branches] = [await branchScope(), await listBranches()];
  return yazi(dil).diff(gorunumKartMetin(dil).gorunum.etiket, gorunumAdi(scope, branches, dil), gorunumAdi(args.scope, branches, dil), scope === args.scope);
};

/** Okunan ayların kaydı yeni mi. Okunamayan ay fark değildir, sonuç iletisi söyler; hangisi okundu bilinmiyorsa (plan adımı) en az biri yeni olmalı */
const siteSales: OpVerifier<{ aylar: string[] }, { okuma: Record<string, string | null> }> = async (args, before, ctx) => {
  const { m, monthLabel } = yazi(ctx.dil);
  const simdi = await sonOkumalar(args.aylar);
  const eski = args.aylar.filter((ay) => simdi[ay] === null || simdi[ay] === before.okuma[ay]);
  const { okunan } = (ctx.undo ?? {}) as { okunan?: string[] };
  const fark = okunan ? eski.filter((ay) => okunan.includes(ay)) : eski.length === args.aylar.length ? eski : [];
  return fark.map((ay) => m.farkli(`${monthLabel(ay)} · ${gorunumKartMetin(ctx.dil ?? "tr").site.okunma}`));
};

export const VERIFIERS: { [N in OpName]: OpVerifier<never, never> } = {
  urun_tukendi_yap: soldOut,
  urun_satisa_ac: soldOut,
  parasut_urun_bagla: parasutLink,
  hatirlatici_ekle: reminderAdd,
  hatirlatici_odendi: reminderPaid,
  fatura_odendi: invoicePaid,
  tedarikci_odemesi_ekle: supplierPayment,
  hammadde_fiyati_degistir: ingredientPriceChange,
  urun_fiyati_degistir: productPriceChange,
  kasadan_cikan_ekle: cashOutAdd,
  harcama_ekle: expenseAdd,
  zayi_ikram_ekle: wasteAdd,
  mal_girisi_ekle: stockEntryAdd,
  vardiya_hucre_yaz: shiftCells,
  vardiya_hafta_yaz: shiftBatch,
  vardiya_hafta_kopyala: shiftBatch,
  vardiya_gun_bosalt: shiftBatch,
  personel_ise_giris: staffHire,
  personel_bitis_ayi: staffLeave,
  personel_ucret_degistir: staffPay,
  recete_degisikligi_oner: recipeProposal,
  sayim_miktari: stockCount,
  aylik_ayar_degistir: monthSetting,
  hatirlatici_duzenle: reminderEdit,
  hatirlatici_ertele: reminderPostpone,
  hatirlatici_kapat: reminderClose,
  sabit_giderden_hatirlatici: fixedReminder,
  fatura_vadesi_ertele: invoicePostpone,
  fatura_vadesi_ayarla: invoiceDue,
  fatura_kategorisi: invoiceCategory,
  fatura_kontrol_edildi: invoiceCheck,
  kasadan_alim_gidere_yaz: cashOutExpense,
  kasadan_alim_listeden_cikar: cashOutDismiss,
  tedarikci_borcu_ekle: supplierDebt,
  faturasiz_alim_odendi: debtPaid,
  faturasiz_alim_ertele: debtDue,
  faturasiz_alim_vadesi: debtDue,
  faturasiz_alim_bekle: debtSnooze,
  aday_fatura_ayri_alim: candidateDismiss,
  kasa_satiri_ayri_tut: cashOutApart,
  urun_kapali_tut: keepSoldOut,
  zam_uyarisini_kapat: priceAlertClose,
  urun_ac: productAdd,
  hammadde_tahmini: ingredientEstimate,
  hammadde_aktiflik: ingredientActive,
  hammadde_bilgisi_duzenle: ingredientEdit,
  hammadde_ac: ingredientAdd,
  fiyat_onerisini_onayla: holdApprove,
  fiyat_onerisini_reddet: holdReject,
  fiyat_kararini_geri_al: holdReopen,
  fatura_okut: holdRead,
  parasut_hammadde_degil: productIgnore,
  nakit_bakiye: cashBalance,
  nakit_tahmin_kalemi: cashEstimate,
  hakedis_ay_kaydi: channelMonth,
  gelir_gider_hucresi: pnlCell,
  ay_notu: monthNote,
  sabit_gider_kaydet: fixedExpense,
  sabit_gider_bitir: fixedExpenseEnd,
  yatirim_kaydi: investment,
  kasa_epostasini_yeniden_gonder: cashReportEmail,
  kritik_stok_esigi: stockThreshold,
  faturanin_geldigi_sube: invoiceBranch,
  alim_yok_isaretle: noPurchase,
  bulgu_yaz: findingSave,
  bulgu_cozuldu: findingResolve,
  kontrol_maddesi_yanitla: checklistAnswer,
  kontrol_listesi_ac: checklistSave,
  kontrol_listesi_duzenle: checklistSave,
  kontrol_listesi_etkinlik: checklistActivity,
  kontrol_maddesi_kaydet: checklistItem,
  kontrol_maddesi_tasi: checklistMove,
  kontrol_maddesi_geri_ekle: checklistItemBack,
  karaoke_sayaci_baslat: karaokeStart,
  karaoke_uzat: karaokeExtend,
  karaoke_bitir: karaokeEnd,
  hatirlaticim_kaydet: kisiselSave,
  hatirlaticim_tamamla: kisiselMoved,
  hatirlaticim_ertele: kisiselMoved,
  sube_gorunumu: branchView,
  site_satislarini_yenile: siteSales,
};
