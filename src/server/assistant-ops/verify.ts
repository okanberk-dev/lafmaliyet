import "server-only";

import { and, eq } from "drizzle-orm";

import type { OpName } from "@/lib/assistant/op-specs";
import { dateTR, monthLabel, num, tl } from "@/lib/format";
import { cleanName } from "@/lib/mcp/answers/common";
import { ANA_PARA_BICIMI, subeninParasi } from "@/lib/para";
import { expenseDateFor } from "@/lib/photo-read/receipt";
import { shiftMonth } from "@/lib/calc/engine";
import { valueAt, versionValueText, type VersionKey } from "@/lib/month-settings";
import { payAt, sameTimeline, type PayTimeline } from "@/lib/staff-pay";
import { dayLong, formatShiftCell, weekDays } from "@/lib/vardiya";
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

/** Değer adları aynıysa boş, farklıysa tek fark: "Satış fiyatı: okunan 85,00 ₺, beklenen 90,00 ₺" */
const diff = (label: string, found: string, expected: string, same = found === expected): string[] => (same ? [] : [`${label}: okunan ${found}, beklenen ${expected}`]);
const textOf = (v: string | null | undefined) => (v ? `“${cleanName(v, 60)}”` : "boş");
const text = (label: string, found: string | null, expected: string | null) => diff(label, textOf(found), textOf(expected), (found || null) === (expected || null));
const day = (label: string, found: string | null, expected: string | null) => diff(label, found ? dateTR(found) : "boş", expected ? dateTR(expected) : "boş", found === expected);
const near = (a: number, b: number, eps = 0.005) => Math.abs(a - b) < eps;
const same = (label: string, ok: boolean) => (ok ? [] : [`${label} karttakinden farklı`]);
const missing = (what: string) => [`${what} bulunamadı`];
/** Uzun listede ilk üçü; kalanı sayıyla (toplu vardiya) */
const brief = (list: string[], unit: string) => (list.length > 3 ? [...list.slice(0, 3), `${list.length - 3} ${unit} daha`] : list);

/** Kaydın şubesinin para birimiyle tutar (P10: yabancı şubede "₺" yazılmaz) */
async function money(branchId: string | null | undefined): Promise<(n: number) => string> {
  const para = branchId ? subeninParasi(await listBranches(), branchId) : ANA_PARA_BICIMI;
  return (n) => para.tl(n, 2);
}

// ---------------------------------------------------------------- Tükendi / satışa aç

const soldOut: OpVerifier<{ siteMenuId: string; soldOut: boolean }, unknown> = async (args) => {
  const item = (await readSiteSnapshot()).items.find((i) => i.id === args.siteMenuId);
  if (!item) return missing("Ürünün site kalemi");
  const state = (active: boolean) => (active ? "Satışta" : "Tükendi");
  if (item.isActive === !args.soldOut) return [];
  // Site yazdı ama yanıtı okunamadı (push.ts applyPushed): kopya eski kalır, panelin satırı yazılmıştır. Bu fark değil,
  // doğrulanamayan yazımdır
  const rows = await db().select({ showOnMenu: s.products.showOnMenu }).from(s.products).where(and(eq(s.products.siteMenuId, args.siteMenuId), eq(s.products.active, true)));
  if (rows.some((r) => r.showOnMenu === !args.soldOut)) throw new Error("site yanıtı okunamadı");
  return { diffs: diff("Durum", state(item.isActive), state(!args.soldOut)), undo: { soldOut: args.soldOut, isActive: item.isActive } };
};

// ---------------------------------------------------------------- Paraşüt ürünü → hammadde

const parasutLink: OpVerifier<{ productKey: string; ingredientId: number; factor: number; updatePrice: boolean }, unknown> = async (args, _before, ctx) => {
  const now = await currentLink(args.productKey);
  if (!now) return missing("Ürünün bağlantısı");
  const yesNo = (v: boolean) => (v ? "Evet" : "Hayır");
  const diffs = [
    ...same("Bağlanan hammadde", now.ingredientId === args.ingredientId),
    ...diff("Çarpan", num(now.factor, 3), num(args.factor, 3), near(now.factor, args.factor, 1e-9)),
    ...diff("Fiyat güncellensin", yesNo(now.updatePrice), yesNo(args.updatePrice)),
  ];
  return { diffs, undo: { ...(ctx.undo as object | null), now: { ingredientId: now.ingredientId, factor: now.factor, updatePrice: now.updatePrice } } };
};

// ---------------------------------------------------------------- Hatırlatıcı

type ReminderArgs = { title: string; kind: string; amount: number | null; dueDate: string; repeat: string; remindDaysBefore: number; branchId: string | null };

const reminderAdd: OpVerifier<ReminderArgs, { maxId: number }> = async (args, before, ctx) => {
  const id = (ctx.undo as { reminderId?: number } | null)?.reminderId ?? (await createdReminderId(args, before.maxId));
  const [r] = id ? await db().select().from(s.reminders).where(eq(s.reminders.id, id)).limit(1) : [];
  if (!r) return missing("Eklenen hatırlatıcı");
  return [
    ...text("Başlık", r.title, args.title),
    ...same("Tür", r.kind === args.kind),
    ...diff("Tutar", r.amount === null ? "yok" : tl(r.amount, 2), args.amount === null ? "yok" : tl(args.amount, 2), r.amount === args.amount || (r.amount !== null && args.amount !== null && near(r.amount, args.amount))),
    ...day("İlk tarih", r.dueDate, args.dueDate),
    ...same("Tekrar", r.repeat === args.repeat),
    ...diff("Hatırlatma", `${r.remindDaysBefore} gün önce`, `${args.remindDaysBefore} gün önce`),
    ...same("Şube", r.branchId === args.branchId),
    ...(r.active ? [] : ["Hatırlatıcı kapalı"]),
  ];
};

const reminderPaid: OpVerifier<{ reminderId: number }, { dueDate: string }> = async (args, before, ctx) => {
  const now = await reminderState(args.reminderId);
  if (!now) return missing("Hatırlatıcı");
  // Sıradaki dönemi eylem hesaplar; tutar dönemle birlikte değişebilir (vergi, sabit gider): yalnız dönem ve açık / kapalı
  const next = (ctx.undo as { next?: string | null } | null)?.next ?? null;
  const undo = { ...(ctx.undo as object | null), now: { dueDate: now.dueDate, active: now.active } };
  if (next) return { diffs: [...day("Sıradaki dönem", now.dueDate, next), ...(now.active ? [] : ["Hatırlatıcı kapalı"])], undo };
  return { diffs: [...day("Dönem", now.dueDate, before.dueDate), ...(now.active ? ["Hatırlatıcı hâlâ açık"] : [])], undo };
};

// ---------------------------------------------------------------- Fatura ödendi

const invoicePaid: OpVerifier<{ invoiceId: number; status: "paid" | "requested"; date: string; via: string | null }, unknown> = async (args, _before, ctx) => {
  const [r] = await db()
    .select({ unpaid: s.invoices.unpaid, paidAt: s.invoices.paidAt, paidVia: s.invoices.paidVia, requested: s.invoices.paymentRequestedAt, ledger: s.invoices.paidByLedger })
    .from(s.invoices)
    .where(eq(s.invoices.id, args.invoiceId))
    .limit(1);
  if (!r) return missing("Fatura");
  const undo = { ...(ctx.undo as object | null), after: { unpaid: r.unpaid, paidAt: r.paidAt, paidVia: r.paidVia, paymentRequestedAt: r.requested } };
  if (args.status === "requested") return { diffs: [...(r.unpaid ? [] : ["Fatura ödenmiş görünüyor"]), ...day("Ödeme talebi", r.requested, args.date)], undo };
  if (r.unpaid) return { diffs: ["Fatura hâlâ ödenmemiş görünüyor"], undo };
  // Hesaptaki para faturayı kapattıysa gün ve şekil o ödemenindir (kart da öyle der): karşılaştırılmaz
  if (r.ledger) return [];
  return { diffs: [...day("Ödeme günü", r.paidAt, args.date), ...same("Ödeme şekli", r.paidVia === args.via)], undo };
};

// ---------------------------------------------------------------- Tedarikçiye ödeme

const supplierPayment: OpVerifier<{ cardId: number; amount: number; date: string; method: string; note: string | null }, unknown> = async (args, _before, ctx) => {
  const [r] = ctx.made ? await db().select().from(s.supplierEntries).where(eq(s.supplierEntries.id, ctx.made)).limit(1) : [];
  if (!r || r.kind !== "odeme") return missing("Ödeme kaydı");
  return [
    ...same("Tedarikçi", r.supplierId === args.cardId),
    ...diff("Tutar", tl(r.amount, 2), tl(args.amount, 2), near(r.amount, args.amount, 0.0051)),
    ...day("Ödeme günü", r.date, args.date),
    ...same("Ödeme şekli", r.method === args.method),
    ...text("Not", r.note, args.note),
  ];
};

// ---------------------------------------------------------------- Fiyatlar

const ingredientPriceChange: OpVerifier<{ ingredientId: number; price: number; clearEstimate: boolean }, { isEstimate: boolean }> = async (args, before) => {
  const now = await ingredientPrice(args.ingredientId);
  if (!now) return missing("Hammadde");
  const estimate = args.clearEstimate ? false : before.isEstimate;
  const diffs = [
    ...diff("Paket fiyatı", tl(now.packagePrice, 2), tl(args.price, 2), near(now.packagePrice, args.price, 0.0001)),
    ...diff("Tahmini", now.isEstimate ? "Evet" : "Hayır", estimate ? "Evet" : "Hayır"),
  ];
  return { diffs, undo: { price: now.packagePrice } };
};

const productPriceChange: OpVerifier<{ productId: number; price: number }, unknown> = async (args) => {
  const now = await productPrice(args.productId);
  return now === null ? missing("Ürün") : { diffs: diff("Satış fiyatı", tl(now, 2), tl(args.price, 2), near(now, args.price)), undo: { price: now } };
};

// ---------------------------------------------------------------- Kasadan çıkan, harcama

type CashOutArgs = { branchId: string; date: string; kind: "harcama" | "teslim"; amount: number; store: string | null; description: string | null; docType: string; categoryId: number | null; toExpenses: boolean; receipt?: { photoId: number; receiptDate: string | null } | null };

const cashOutAdd: OpVerifier<CashOutArgs, unknown> = async (args, _before, ctx) => {
  const [r] = ctx.made ? await db().select().from(s.cashOuts).where(eq(s.cashOuts.id, ctx.made)).limit(1) : [];
  if (!r) return missing("Kasa satırı");
  const tutar = await money(args.branchId);
  const [gider] = await db().select({ categoryId: s.expenseEntries.categoryId, amount: s.expenseEntries.amount, date: s.expenseEntries.date }).from(s.expenseEntries).where(eq(s.expenseEntries.cashOutId, r.id)).limit(1);
  return [
    ...same("Kasa", r.branchId === args.branchId),
    ...day("Gün", r.date, args.date),
    ...same("Tür", r.kind === args.kind),
    ...diff("Tutar", tutar(r.amount), tutar(args.amount), near(r.amount, args.amount)),
    ...text(args.kind === "teslim" ? "Kime" : "Yer", r.store, args.store),
    ...text("Ne alındı", r.description, args.description),
    // Teslimin belgesi olmaz: eylem "yok" yazar
    ...same("Belge", r.docType === (args.kind === "teslim" ? "yok" : args.docType)),
    ...same("Fiş fotoğrafı", r.photoId === (args.receipt?.photoId ?? null)),
    ...(args.toExpenses
      ? gider
        ? [
            ...same("Gider kategorisi", gider.categoryId === args.categoryId),
            ...diff("Giderin tutarı", tutar(gider.amount), tutar(args.amount), near(gider.amount, args.amount)),
            // Kasa satırı kasanın gününe, gider fişin gününe yazılır (fiş en çok 3 gün önceyse; cash-outs/write.ts)
            ...day("Giderin günü", gider.date, expenseDateFor(args.date, args.receipt?.receiptDate ?? null)),
          ]
        : missing("Aylık harcamalar'daki gider kaydı")
      : gider
        ? ["Aylık harcamalar'a da yazılmış"]
        : []),
  ];
};

type ExpenseArgs = { categoryId: number; date: string; amount: number; paymentMethod: string | null; description: string | null; branchId?: string | null; receipt?: { photoId: number } | null };

const expenseAdd: OpVerifier<ExpenseArgs, unknown> = async (args, _before, ctx) => {
  const [r] = ctx.made ? await db().select().from(s.expenseEntries).where(eq(s.expenseEntries.id, ctx.made)).limit(1) : [];
  if (!r) return missing("Gider kaydı");
  const tutar = await money(args.branchId);
  return [
    ...same("Kategori", r.categoryId === args.categoryId),
    ...day("Gün", r.date, args.date),
    ...diff("Tutar", tutar(r.amount), tutar(args.amount), near(r.amount, args.amount)),
    ...same("Ödeme şekli", r.paymentMethod === args.paymentMethod),
    ...text("Açıklama", r.description, args.description),
    // Eski bekleyen kartta şube yok (seçili şubeye yazılır): bakılmaz
    ...(args.branchId === undefined ? [] : same("Şube", r.branchId === args.branchId)),
    ...same("Fiş fotoğrafı", r.photoId === (args.receipt?.photoId ?? null)),
  ];
};

// ---------------------------------------------------------------- Zayi / ikram, mal girişi

type WasteArgs = { date: string; kind: string; productId: number | null; ingredientId: number | null; qty: number; reason: string | null };

const wasteAdd: OpVerifier<WasteArgs, unknown> = async (args, _before, ctx) => {
  // para-kapsamı: onaylanan kartın az önce yazdığı kayıt (tekil istemci anahtarı), tutar okunmaz
  const [r] = await db().select().from(s.wasteEntries).where(eq(s.wasteEntries.clientKey, ctx.opId)).limit(1);
  if (!r) return missing("Zayi / ikram kaydı");
  return [
    ...same("Şube", r.branchId === ctx.branch),
    ...day("Gün", r.date, args.date),
    ...same("Tür", r.kind === args.kind),
    ...same(args.productId ? "Ürün" : "Hammadde", r.productId === args.productId && r.ingredientId === args.ingredientId),
    ...diff("Miktar", `${num(r.qty, 3)} ${r.unit}`, `${num(args.qty, 3)} ${r.unit}`, near(r.qty, args.qty, 1e-6)),
    ...text("Neden", r.reason, args.reason),
  ];
};

type StockEntryArgs = { branchId: string; date: string; ingredientId: number; qty: number; unit: string; factor: number; supplier: string | null };

const stockEntryAdd: OpVerifier<StockEntryArgs, unknown> = async (args, _before, ctx) => {
  // Eylem satırın anahtarını formun anahtarı ve sırasından kurar (src/server/stok-girisi.ts).
  // para-kapsamı: onaylanan kartın az önce yazdığı kayıt (tekil istemci anahtarı), tutar okunmaz
  const [r] = await db().select().from(s.stockEntries).where(eq(s.stockEntries.clientKey, `${ctx.opId}:0`)).limit(1);
  if (!r) return missing("Mal girişi kaydı");
  return [
    ...same("Şube", r.branchId === args.branchId),
    ...day("Gün", r.date, args.date),
    ...same("Tür", r.kind === "giris"),
    ...same("Malzeme", r.ingredientId === args.ingredientId),
    ...diff("Miktar", `${num(r.enteredQty, 3)} ${r.enteredUnit}`, `${num(args.qty, 3)} ${args.unit}`, near(r.enteredQty, args.qty, 1e-6) && r.enteredUnit === args.unit && near(r.factor, args.factor, 1e-9)),
    ...text("Tedarikçi", r.supplier, args.supplier),
    ...(r.voidedAt ? ["Kayıt iptal edilmiş"] : []),
  ];
};

// ---------------------------------------------------------------- Vardiya

/** Yedi hücrenin farkları ("18 Aralık Cuma: okunan boş, beklenen 10–18") */
function cellDiffs(monday: string, found: readonly string[], expected: readonly string[], name?: string): string[] {
  const shown = (t: string | undefined) => t || "boş";
  return weekDays(monday).flatMap((d, i) => diff(`${name ? `${cleanName(name, 40)}, ` : ""}${dayLong(d, i)}`, shown(found[i]), shown(expected[i])));
}

const shiftCells: OpVerifier<{ branchId: string; monday: string; ref: string; changes: { date: string; text: string }[] }, { cells: string[] }> = async (args, before) => {
  const days = weekDays(args.monday);
  const expected = [...before.cells];
  for (const c of args.changes) expected[days.indexOf(c.date)] = c.text;
  const cells = (await personCells(args.branchId, args.monday, args.ref)).map((c) => formatShiftCell(c));
  return { diffs: brief(cellDiffs(args.monday, cells, expected), "gün"), undo: { cells } };
};

const shiftBatch: OpVerifier<{ branchId: string; monday: string; rows: { ref: string; name: string; cells: string[] }[] }, unknown> = async (args) => {
  const now = await weekTexts(args.branchId, args.monday);
  const diffs = args.rows.flatMap((r) => cellDiffs(args.monday, now(r.ref), r.cells, r.name));
  return { diffs: brief(diffs, "hücre"), undo: { rows: args.rows.map((r) => ({ ref: r.ref, cells: now(r.ref) })) } };
};

// ---------------------------------------------------------------- Liste

/** Her işlemin doğrulaması (katalog testi eksik olanı düşürür) */
// ---------------------------------------------------------------- Personel (AS1-5)

const kindText = (k: string) => (k === "part_time" ? "Part-time" : "Tam zamanlı");
const monthText = (m: string | null) => (m ? monthLabel(m) : "yok");
const yesNoText = (v: boolean) => (v ? "Evet" : "Hayır");

type HireArgs = { branchId: string; name: string; kind: string; netSalary: number; extras: number; mealCard: boolean; dailyWage: number; startMonth: string };

/** İşe giriş: eylemin açtığı satır kartın yazdığı gibi mi (ad, şube, tür, ücret, başladığı ay; ücret geçmişi boş) */
const staffHire: OpVerifier<HireArgs, unknown> = async (args, _before, ctx) => {
  const now = ctx.made ? await staffPayOf(ctx.made) : null;
  if (!now) return missing("Eklenen kişi");
  const { row, timeline } = now;
  const pay = timeline.base;
  return [
    ...text("Ad", row.name, args.name),
    ...same("Şube", row.branchId === args.branchId),
    ...diff("Çalışma türü", kindText(row.kind), kindText(args.kind)),
    ...diff("Net maaş", tl(pay.netSalary, 2), tl(args.netSalary, 2), near(pay.netSalary, args.netSalary)),
    ...diff("Günlük ücret", tl(pay.dailyWage, 2), tl(args.dailyWage, 2), near(pay.dailyWage, args.dailyWage)),
    ...diff("Ek ödeme", tl(pay.extras, 2), tl(args.extras, 2), near(pay.extras, args.extras)),
    ...diff("Yemek kartı", yesNoText(pay.mealCard), yesNoText(args.mealCard)),
    ...diff("Başladığı ay", monthText(row.startMonth), monthText(args.startMonth)),
    ...diff("Son çalıştığı ay", monthText(row.endMonth), monthText(null)),
    ...same("Ücret geçmişi", timeline.versions.length === 0),
  ];
};

/** Son çalıştığı ay; Geri al okunan ayla "bizim mi"ye bakar */
const staffLeave: OpVerifier<{ id: number; endMonth: string | null }, unknown> = async (args, _before, ctx) => {
  const now = await staffPayOf(args.id);
  if (!now) return missing("Kişi");
  return { diffs: diff("Son çalıştığı ay", monthText(now.row.endMonth), monthText(args.endMonth), now.row.endMonth === args.endMonth), undo: { ...(ctx.undo as object | null), now: now.row.endMonth } };
};

type PayArgs = { id: number; month: string; netSalary?: number; extras?: number; dailyWage?: number };

/** Ücret: o aydaki değer kartın yazdığı mı, çizelge eylemin döndürdüğü mü (yalnız bu ay: sonraki ay eski tutarında) */
const staffPay: OpVerifier<PayArgs, unknown> = async (args, _before, ctx) => {
  const now = await staffPayOf(args.id);
  if (!now) return missing("Kişi");
  const at = payAt(now.timeline, args.month);
  const written = (ctx.undo as { after?: PayTimeline } | null)?.after;
  const m = monthLabel(args.month);
  const diffs = [
    ...(args.netSalary === undefined ? [] : diff(`${m} net maaş`, tl(at.netSalary, 2), tl(args.netSalary, 2), near(at.netSalary, args.netSalary))),
    ...(args.dailyWage === undefined ? [] : diff(`${m} günlük ücret`, tl(at.dailyWage, 2), tl(args.dailyWage, 2), near(at.dailyWage, args.dailyWage))),
    ...(args.extras === undefined ? [] : diff(`${m} ek ödeme`, tl(at.extras, 2), tl(args.extras, 2), near(at.extras, args.extras))),
    ...(written ? same("Ücret geçmişi", sameTimeline(now.timeline, written)) : []),
  ];
  return { diffs, undo: { ...(ctx.undo as object | null), now: now.timeline } };
};

// ---------------------------------------------------------------- Reçete önerisi (AS1-5)

const REQUEST_STATUS: Record<string, string> = { pending: "Onay bekliyor", approved: "Onaylandı", rejected: "Reddedildi", withdrawn: "Geri çekildi" };

/** Açılan öneri: beklemede, bu ürünün, önerilen satır kartın miktarıyla ve reçetenin öteki satırları olduğu gibi */
const recipeProposal: OpVerifier<{ userId: number; productId: number; ingredientId: number; qty: number; items: unknown[] }, { maxId: number }> = async (args, before, ctx) => {
  const id = ctx.made ?? (await createdRecipeRequestId(args, before.maxId));
  const r = id ? await recipeRequestState(id) : null;
  if (!r) return missing("Açılan öneri");
  const line = r.after.items.find((i) => i.ingredientId === args.ingredientId);
  return [
    ...diff("Önerinin durumu", REQUEST_STATUS[r.status] ?? r.status, REQUEST_STATUS.pending),
    ...same("Önerinin ürünü", r.productId === args.productId),
    ...(line ? diff("Önerilen miktar", `${num(line.qty, 3)} ${line.unit}`.trim(), `${num(args.qty, 3)} ${line.unit}`.trim(), near(line.qty, args.qty, 1e-9)) : missing("Önerideki satır")),
    ...same("Önerinin satır sayısı", r.after.items.length === args.items.length),
  ];
};

// ---------------------------------------------------------------- Stok sayımı satırı, ay bazlı ayar (AS1-6)

/** Şubenin o ayki sayımında kalemin miktarı kartın yazdığı; Geri al okunan miktardan döner */
const stockCount: OpVerifier<{ branchId: string; month: string; ingredientId: number; unit: string; qty: number }, unknown> = async (args) => {
  const now = await countedQty(args.branchId, args.month, args.ingredientId);
  const show = (q: number | null) => (q === null ? "sayılmadı" : `${num(q, 3)} ${args.unit}`);
  return { diffs: diff(`${monthLabel(args.month)} sayımı`, show(now?.qty ?? null), show(args.qty), now !== null && near(now.qty, args.qty, 1e-9)), undo: { qty: now?.qty ?? null } };
};

/**
 * Ayarın kartın ayındaki değeri yeni değer; "yalnız bu ay"da ertesi ay eski değerinde. Geri al'ın görüntüsünde sürümlerin
 * "sonraki hâli" okunan sürümlerle yenilenir (Ayarlar'ın geri alması o listeyi şimdiki kayıtla karşılaştırır; önceki hâl ve
 * asıl girenlerin mührü değişmez)
 */
const monthSetting: OpVerifier<{ key: string; value: number; month: string; onlyMonth: boolean }, { versions: { fromMonth: string; value: number }[]; base: number }> = async (args, before, ctx) => {
  const key = args.key as VersionKey;
  const now = await settingVersionState(getDb(), key);
  const at = (m: string) => valueAt(now.sorted, now.base, m);
  const next = shiftMonth(args.month, 1);
  const was = valueAt(before.versions.map((v) => ({ key, branchId: "", ...v })), before.base, next);
  const read = now.sorted.map((v) => ({ fromMonth: v.fromMonth, value: v.value }));
  const u = ctx.undo as { snapshots?: { key?: unknown }[] } | null;
  return {
    diffs: [
      ...diff(monthLabel(args.month), versionValueText(key, at(args.month)), versionValueText(key, args.value), at(args.month) === args.value),
      ...(args.onlyMonth ? diff(monthLabel(next), versionValueText(key, at(next)), versionValueText(key, was), at(next) === was) : []),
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
