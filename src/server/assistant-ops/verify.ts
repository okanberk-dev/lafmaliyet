import "server-only";

import { and, eq } from "drizzle-orm";

import type { OpName } from "@/lib/assistant/op-specs";
import { onizlemeMetin } from "@/lib/assistant/onizleme-metin";
import { sonucMetin } from "@/lib/assistant/sonuc-metin";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { paraDilde } from "@/lib/dil/ortak-bicim";
import { miktarBirimi } from "@/lib/dil/birim";
import { cleanName } from "@/lib/mcp/answers/common";
import { ANA_PARA_BICIMI, subeninParasi } from "@/lib/para";
import { expenseDateFor } from "@/lib/photo-read/receipt";
import { shiftMonth } from "@/lib/calc/engine";
import { valueAt, versionValueText, type VersionKey } from "@/lib/month-settings";
import { payAt, sameTimeline, type PayTimeline } from "@/lib/staff-pay";
import { dayLong, formatShiftCell, parseShiftCell, weekDays } from "@/lib/vardiya";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { settingVersionState } from "@/server/setting-versions";
import { readSiteSnapshot } from "@/server/site-menu/sync";

import { countedQty, createdRecipeRequestId, createdReminderId, currentLink, ingredientPrice, personCells, productPrice, recipeRequestState, reminderState } from "./preview";
import { weekTexts } from "./shift-week";
import { staffPayOf } from "./staff";
import type { OpVerifier } from "./types";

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

const soldOut: OpVerifier<{ siteMenuId: string; soldOut: boolean }, unknown> = async (args, _before, ctx) => {
  const { m, o, e, diff, missing } = yazi(ctx.dil);
  const item = (await readSiteSnapshot()).items.find((i) => i.id === args.siteMenuId);
  if (!item) return missing(m.siteKalemi);
  const state = (active: boolean) => (active ? o.tukendi.satista : o.tukendi.tukendi);
  if (item.isActive === !args.soldOut) return [];
  // Site yazdı ama yanıtı okunamadı (push.ts applyPushed): kopya eski kalır, panelin satırı yazılmıştır. Bu fark değil,
  // doğrulanamayan yazımdır
  const rows = await db().select({ showOnMenu: s.products.showOnMenu }).from(s.products).where(and(eq(s.products.siteMenuId, args.siteMenuId), eq(s.products.active, true)));
  // dil-sabit: sunucu kaydı
  if (rows.some((r) => r.showOnMenu === !args.soldOut)) throw new Error("site yanıtı okunamadı");
  return { diffs: diff(e.durum, state(item.isActive), state(!args.soldOut)), undo: { soldOut: args.soldOut, isActive: item.isActive } };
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
  return [
    ...text(e.baslik, r.title, args.title),
    ...same(e.tur, r.kind === args.kind),
    ...diff(e.tutar, r.amount === null ? m.yok : tl(r.amount, 2), args.amount === null ? m.yok : tl(args.amount, 2), r.amount === args.amount || (r.amount !== null && args.amount !== null && near(r.amount, args.amount))),
    ...day(e.ilkTarih, r.dueDate, args.dueDate),
    ...same(e.tekrar, r.repeat === args.repeat),
    ...diff(e.hatirlatma, o.hatirlatici.gunOnce(r.remindDaysBefore), o.hatirlatici.gunOnce(args.remindDaysBefore)),
    ...same(e.sube, r.branchId === args.branchId),
    ...(r.active ? [] : [m.hatirlaticiKapali]),
  ];
};

const reminderPaid: OpVerifier<{ reminderId: number }, { dueDate: string }> = async (args, before, ctx) => {
  const { m, e, day, missing } = yazi(ctx.dil);
  const now = await reminderState(args.reminderId);
  if (!now) return missing(m.hatirlatici);
  // Sıradaki dönemi eylem hesaplar; tutar dönemle birlikte değişebilir (vergi, sabit gider): yalnız dönem ve açık / kapalı
  const next = (ctx.undo as { next?: string | null } | null)?.next ?? null;
  const undo = { ...(ctx.undo as object | null), now: { dueDate: now.dueDate, active: now.active } };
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

const supplierPayment: OpVerifier<{ cardId: number; amount: number; date: string; method: string; note: string | null }, unknown> = async (args, _before, ctx) => {
  const { m, e, tl, diff, text, day, same, missing } = yazi(ctx.dil);
  const [r] = ctx.made ? await db().select().from(s.supplierEntries).where(eq(s.supplierEntries.id, ctx.made)).limit(1) : [];
  if (!r || r.kind !== "odeme") return missing(m.odemeKaydi);
  return [
    ...same(e.tedarikci, r.supplierId === args.cardId),
    ...diff(e.tutar, tl(r.amount, 2), tl(args.amount, 2), near(r.amount, args.amount, 0.0051)),
    ...day(e.odemeGunu, r.date, args.date),
    ...same(e.odemeSekli, r.method === args.method),
    ...text(e.not, r.note, args.note),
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
};
