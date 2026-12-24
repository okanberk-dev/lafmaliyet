import "server-only";

import { eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { EXPENSE_SHARED } from "@/lib/branches";
import { dateTR, tl } from "@/lib/format";
import { priceReminder } from "@/lib/prices/pos";
import type { OpName } from "@/lib/assistant/op-specs";
import { formatShiftCell, nameRef, parseShiftCell, refUserId, weekDays } from "@/lib/vardiya";
import { saveSupplierPayment } from "@/server/actions/cari";
import { saveCashOut } from "@/server/actions/cash-outs";
import { endStaff, hireStaff, restoreStaffPay, setStaffPay } from "@/server/actions/costs";
import { saveExpenseEntry } from "@/server/actions/expenses";
import { setIngredientEstimate, updateIngredientPrice } from "@/server/actions/ingredients";
import { restoreInvoicePayment, setInvoicePayment } from "@/server/actions/invoices";
import { logActivity } from "@/server/actions/log";
import { setSoldOut } from "@/server/actions/menu-status";
import { saveProductLink } from "@/server/actions/parasut";
import { updateProductPrice } from "@/server/actions/products";
import { proposeRecipeChanges, withdrawRecipeChange } from "@/server/actions/recipe-requests";
import { markReminderDone, restoreReminder, saveReminder, setReminderActive } from "@/server/actions/reminders";
import { restoreSettingChanges, saveSettings } from "@/server/actions/settings";
import { saveStockCounts } from "@/server/actions/stock";
import type { ActionResult } from "@/server/actions/util";
import { addStockEntries } from "@/server/actions/stok-girisi";
import { saveShiftWeekAction } from "@/server/actions/vardiya";
import { addWasteEntry } from "@/server/actions/waste";
import { getDb, schema as s } from "@/server/db";

import { countedQty, createdRecipeRequestId, createdReminderId, ingredientPrice, invoicePaymentState, leaveRefusal, personCells, productPrice, recipeRequestState, reminderState } from "./preview";
import { weekTexts } from "./shift-week";
import { staffPayOf } from "./staff";
import type { ApplyResult, OpApplier, UndoResult } from "./types";

/*
 * İşlemlerin uygulanması (docs/ASISTAN-ISLEMLER.md § 2): her uyarlayıcı mevcut sunucu eylemini AYNI doğrulama ve
 * yetkiyle düz işlev gibi çağırır (eylemin requireAdmin'i, zod'u, iş kuralları ve işlem geçmişi kaydı çalışır).
 * Yalnız kartın Onayla / Geri al düğmesinin sunucu eyleminden çalışır (eylemler refresh() çağırır; sohbet ucunda bu
 * hata fırlatırdı). Silme, toplu işlem ve şifre onayı isteyen hiçbir eylem burada içe aktarılmaz (kaynak testi).
 *
 * "ok: true her zaman başarı değil": değişiklik olmadan dönen yanıt (`changed: 0`, `changed: false`) başarı sayılmaz.
 */

const INVOICE_VIA_LABEL: Record<string, string> = { havale: "Havale / EFT", nakit: "Nakit", kart: "Kart", cek: "Çek", diger: "Diğer" };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const notOk = <T>(r: ActionResult<T>): r is { ok: false; error: string } => !r.ok;

// ---------------------------------------------------------------- Tükendi / satışa aç

type SoldOutArgs = { siteMenuId: string; soldOut: boolean; name: string };

/** `isActive`: yalnız doğrulama tutmadığında, sitede okunan durum (verify.ts) */
const soldOutUndo = z.object({ isActive: z.boolean().optional() });

const soldOut: OpApplier<SoldOutArgs, { isActive: boolean }> = {
  async apply(args) {
    const r = await setSoldOut({ siteMenuId: args.siteMenuId, soldOut: args.soldOut });
    if (notOk(r)) return r;
    // changed:false başarı değil (zaten tükendi / satışta). setSoldOutCore'un "Tükenenler listesi dolu" dalı (capHit)
    // yalnız personelde olur (capRefusal yöneticiye sınır koymaz); kartı yalnız yönetici onaylar
    if (!r.data.changed) return fail(r.data.message || "Değişiklik olmadı.");
    return { ok: true, message: r.data.message || (args.soldOut ? "Ürün Tükendi yapıldı." : "Ürün satışa açıldı."), undo: { soldOut: args.soldOut } };
  },
  async undo(args, _before, data) {
    const { isActive } = soldOutUndo.parse(data);
    const r = await setSoldOut({ siteMenuId: args.siteMenuId, soldOut: !args.soldOut });
    if (notOk(r)) return r;
    // Doğrulama "değişmemiş" demişti ve hâlâ öyle: geri yazılacak bir şey yok
    if (!r.data.changed && isActive === args.soldOut) return { ok: true, message: `Ürün zaten eski durumunda (${isActive ? "satışta" : "Tükendi"}).` };
    if (!r.data.changed) return fail(r.data.message || "Ürünün durumu bu arada değişmiş; Siparişler › Tükenenler'e bakın.");
    return { ok: true, message: r.data.message || "Geri alındı." };
  },
};

// ---------------------------------------------------------------- Paraşüt ürünü → hammadde

type LinkTriple = { ingredientId: number; factor: number; updatePrice: boolean };
type LinkArgs = LinkTriple & { productKey: string; productName: string };

const linkTriple = z.object({ ingredientId: z.number().int(), factor: z.number(), updatePrice: z.boolean() });
/** `now`: yalnız doğrulama tutmadığında, yazımdan sonra okunan bağlantı (verify.ts); Geri al "bizim mi"ye onunla bakar */
const linkUndo = z.object({ now: linkTriple.optional() });

const linkOf = async (productKey: string) =>
  (
    await getDb()
      .select({ ingredientId: s.parasutProductLinks.ingredientId, factor: s.parasutProductLinks.factor, updatePrice: s.parasutProductLinks.updatePrice })
      .from(s.parasutProductLinks)
      .where(eq(s.parasutProductLinks.productKey, productKey))
      .limit(1)
  )[0] ?? null;

const parasutLink: OpApplier<LinkArgs, { link: LinkTriple | null }> = {
  async apply(args, before) {
    const r = await saveProductLink({ productKey: args.productKey, productName: args.productName, ingredientId: args.ingredientId, factor: args.factor, updatePrice: args.updatePrice });
    if (notOk(r)) return r;
    return { ok: true, message: "Bağlandı; bu ürünün alınan miktarları hammaddeye sayıldı.", undo: before.link ? { prev: before.link } : null };
  },
  async undo(args, before, data) {
    if (!before.link) return fail("Yeni bağlantı asistanla geri alınmaz (kaldırmak silmedir): Paraşüt › Ürün → hammadde bağlantıları › Sil.");
    const ours = linkUndo.parse(data).now ?? args;
    const now = await linkOf(args.productKey);
    if (!now || now.ingredientId !== ours.ingredientId || Math.abs(now.factor - ours.factor) > 1e-9 || now.updatePrice !== ours.updatePrice) {
      return fail("Bağlantı bu arada değişmiş; Paraşüt ekranında bakın.");
    }
    const r = await saveProductLink({ productKey: args.productKey, productName: args.productName, ...before.link });
    return notOk(r) ? r : { ok: true, message: "Önceki bağlantı geri yazıldı (yazılmış fiyatlar kendiliğinden dönmez)." };
  },
};

// ---------------------------------------------------------------- Hatırlatıcı

type ReminderArgs = { title: string; kind: "odeme" | "vergi" | "kira" | "maas" | "fatura" | "diger"; amount: number | null; dueDate: string; repeat: "none" | "weekly" | "monthly" | "quarterly" | "yearly"; remindDaysBefore: number; branchId: string | null };
const reminderUndo = z.object({ reminderId: z.number().int().positive() });

const reminderAdd: OpApplier<ReminderArgs, { maxId: number }> = {
  async apply(args, before) {
    const r = await saveReminder({ id: null, title: args.title, kind: args.kind, amount: args.amount, dueDate: args.dueDate, repeat: args.repeat, remindDaysBefore: args.remindDaysBefore, note: null, active: true, branchId: args.branchId ?? EXPENSE_SHARED });
    if (notOk(r)) return r;
    // Yazımdan sonraki okuma düşerse iş yine yapılmıştır: yalnız kartın Geri al'ı olmaz (doğrulama da okuyamazsa kart söyler)
    const id = await createdReminderId(args, before.maxId).catch(() => null);
    return { ok: true, message: "Hatırlatıcı eklendi (Ödemeler › Hatırlatıcılar).", undo: id ? { reminderId: id } : null };
  },
  async undo(args, _before, data, ctx) {
    const { reminderId } = reminderUndo.parse(data);
    const r = await setReminderActive(reminderId, false);
    if (notOk(r)) return r;
    // setReminderActive işlem geçmişine yazmaz: uyarlayıcı kendi satırını yazar
    await logActivity(ctx.me, "Asistan: hatırlatıcı kapatıldı", args.title);
    return { ok: true, message: "Hatırlatıcı kapatıldı (silinmedi)." };
  },
};

// ---------------------------------------------------------------- Hatırlatıcı ödendi

/** `now`: yalnız doğrulama tutmadığında, yazımdan sonra okunan dönem (verify.ts) */
const reminderPaidUndo = z.object({ prev: z.record(z.string(), z.unknown()), next: z.string().nullable(), now: z.object({ dueDate: z.string(), active: z.boolean() }).optional() });

const reminderPaid: OpApplier<{ reminderId: number; title: string }, { dueDate: string; active: boolean; amount: number | null }> = {
  async apply(args) {
    // Tek dönem: `through` verilmez (çok dönemi kapatmak toplu işlem, rehber)
    const r = await markReminderDone(args.reminderId);
    if (notOk(r)) return r;
    return { ok: true, message: r.data.next ? `Ödendi; sıradaki dönem ${dateTR(r.data.next)}.` : "Ödendi; hatırlatıcı kapandı.", undo: { prev: r.data.prev, next: r.data.next } };
  },
  async undo(args, before, data) {
    const { prev, next, now: found } = reminderPaidUndo.parse(data);
    const now = await reminderState(args.reminderId);
    const ours = now && (found ? now.dueDate === found.dueDate && now.active === found.active : next ? now.dueDate === next && now.active : !now.active && now.dueDate === before.dueDate);
    if (!ours) return fail("Hatırlatıcı bu arada değişmiş; Ödemeler › Son ödenenler'den bakın.");
    // removeId verilmez: geri al hiçbir kaydı silmez
    const r = await restoreReminder(args.reminderId, prev as Parameters<typeof restoreReminder>[1]);
    return notOk(r) ? r : { ok: true, message: "Hatırlatıcı ödenmeden önceki hâline döndü." };
  },
};

// ---------------------------------------------------------------- Fatura ödendi

type InvoiceArgs = { invoiceId: number; status: "paid" | "requested"; date: string; via: "havale" | "nakit" | "kart" | "cek" | "diger" | null; separately: boolean };
type InvoiceState = { unpaid: boolean; paidAt: string | null; paidVia: string | null; paymentRequestedAt: string | null };
const invoiceStateSchema = z.object({ unpaid: z.boolean(), paidAt: z.string().nullable(), paidVia: z.string().nullable(), paymentRequestedAt: z.string().nullable() });
/** previous: eylemin geri yazacağı önceki durum; after: yazımdan hemen sonra okunan durum ("bizim mi" denetimi) */
const invoiceUndo = z.object({ previous: z.array(z.record(z.string(), z.unknown())).min(1).max(1), after: invoiceStateSchema.nullable().optional() });

const sameInvoiceState = (a: InvoiceState, b: InvoiceState) =>
  a.unpaid === b.unpaid && a.paidAt === b.paidAt && a.paidVia === b.paidVia && a.paymentRequestedAt === b.paymentRequestedAt;

const invoicePaid: OpApplier<InvoiceArgs, InvoiceState> = {
  async apply(args) {
    const change = args.status === "paid" ? { status: "paid" as const, date: args.date, via: args.via } : { status: "requested" as const, date: args.date };
    const r = await setInvoicePayment([args.invoiceId], change, { onlyOpen: true, separately: args.separately });
    if (notOk(r)) return r;
    if (!r.data.changed) return fail("Fatura zaten ödenmiş; değişiklik yapılmadı.");
    // Gerçek durum: hesaptaki para faturayı tamamen kapattıysa gün ve şekil ödemeninkidir (kartınki değil)
    // Okunamazsa iş yine yapılmıştır (ileti kısa kalır; Geri al eski plandaki gibi kartın gününe bakar)
    const after = await invoicePaymentState(args.invoiceId).catch(() => null);
    const used = r.data.credit.used > 0 ? ` Tedarikçinin hesabındaki ${tl(r.data.credit.used, 2)} önce sayıldı.` : "";
    const fromLedger =
      args.status === "paid" && after && !after.unpaid && after.paidAt && (after.paidAt !== args.date || after.paidVia !== args.via)
        ? ` Fatura hesaptaki ödemeyle kapandı: ödeme günü ${dateTR(after.paidAt)}${after.paidVia ? `, ${INVOICE_VIA_LABEL[after.paidVia] ?? after.paidVia}` : ""}.`
        : "";
    return {
      ok: true,
      message: `${args.status === "paid" ? "Fatura ödendi işaretlendi." : "Faturanın ödemesi talep edildi."}${used}${fromLedger}`,
      undo: { previous: r.data.previous, after },
    };
  },
  async undo(args, _before, data) {
    const { previous, after } = invoiceUndo.parse(data);
    const now = await invoicePaymentState(args.invoiceId);
    // Bizim mi: yazımdan sonra okunan durum hâlâ duruyorsa (eski planlarda: kartın günü ya da talep)
    const ours = now && (after ? sameInvoiceState(now, after) : args.status === "paid" ? !now.unpaid && now.paidAt === args.date : now.unpaid && now.paymentRequestedAt !== null);
    if (!ours) return fail("Faturanın ödeme durumu bu arada değişmiş; Ödemeler › Son ödenenler'den bakın.");
    const r = await restoreInvoicePayment(previous as Parameters<typeof restoreInvoicePayment>[0]);
    if (notOk(r)) return r;
    return r.data.changed ? { ok: true, message: "Faturanın eski ödeme durumu geri yazıldı." } : fail("Geri yazılacak değişiklik bulunamadı.");
  },
};

// ---------------------------------------------------------------- Tedarikçiye ödeme

type SupplierPayArgs = { cardId: number; amount: number; date: string; method: "havale" | "elden" | "kart" | "cek" | "diger"; mode: "auto" | "none"; note: string | null };

const supplierPayment: OpApplier<SupplierPayArgs, Record<string, never>> = {
  async apply(args) {
    const r = await saveSupplierPayment({
      target: { cardId: args.cardId },
      id: null,
      date: args.date,
      amount: args.amount,
      method: args.method,
      cashOut: null,
      allocation: { mode: args.mode, lines: [] },
      note: args.note,
      photoId: null,
    });
    if (notOk(r)) return r;
    if (!r.data.created) return fail("Ödeme yeni kayıt olarak yazılmadı; Tedarikçiler ekranında bakın.");
    const counted = r.data.lines.length ? `${r.data.closed} kalem kapandı${r.data.partial ? `, ${r.data.partial} kısmen` : ""}` : "hiçbir kaleme sayılmadı";
    return { ok: true, message: `Ödeme kaydedildi: ${counted}; hesapta ${tl(r.data.left, 2)}.`, undo: null, made: { id: r.data.id } };
  },
};

// ---------------------------------------------------------------- Hammadde fiyatı

type IngredientPriceArgs = { ingredientId: number; price: number; clearEstimate: boolean };
type IngredientPriceBefore = { packagePrice: number; isEstimate: boolean };

const priceUndo = z.object({ price: z.number().min(0) });

const ingredientPriceChange: OpApplier<IngredientPriceArgs, IngredientPriceBefore> = {
  async apply(args) {
    const r = await updateIngredientPrice(args.ingredientId, args.price, args.clearEstimate);
    if (notOk(r)) return r;
    return { ok: true, message: "Paket fiyatı değişti; ürün maliyetleri yeniden hesaplandı.", undo: { price: args.price } };
  },
  async undo(args, before, data) {
    const { price } = priceUndo.parse(data);
    const now = await ingredientPrice(args.ingredientId);
    if (!now || Math.abs(now.packagePrice - price) > 0.0001) return fail("Fiyat bu arada yeniden değişmiş; Hammaddeler ekranında bakın.");
    const r = await updateIngredientPrice(args.ingredientId, before.packagePrice, false);
    if (notOk(r)) return r;
    if (before.isEstimate && !now.isEstimate) {
      const e = await setIngredientEstimate(args.ingredientId, true);
      if (notOk(e)) return { ok: true, message: `Eski fiyat geri yazıldı; “Tahmini” işareti geri konamadı (${e.error}).` };
    }
    return { ok: true, message: "Eski paket fiyatı geri yazıldı." };
  },
};

// ---------------------------------------------------------------- Ürün fiyatı

type ProductPriceArgs = { productId: number; price: number };

const productPriceChange: OpApplier<ProductPriceArgs, { price: number }> = {
  async apply(args, before) {
    // Eylemin kendi bayatlık denetimi: önizlemede görülen fiyat (seenPrice)
    const r = await updateProductPrice(args.productId, args.price, false, "manual", before.price);
    if (notOk(r)) return r;
    // Ekranın kullandığı ortak metin (Ürünler, Reçete): site, fiyat listesinin tarihi ve günün kasası (AsilPOS / ModPOS)
    const reminder = priceReminder({ site: r.data.site, posPending: r.data.posPending, kasa: r.data.kasa });
    return { ok: true, message: `Fiyat ${tl(r.data.price, 2)} oldu.${reminder ? ` ${reminder}` : ""}`, undo: { price: r.data.price } };
  },
  async undo(args, before, data) {
    const { price } = priceUndo.parse(data);
    const now = await productPrice(args.productId);
    if (now === null || Math.abs(now - price) > 0.005) return fail("Fiyat bu arada yeniden değişmiş; Ürünler ekranında bakın.");
    const r = await updateProductPrice(args.productId, before.price, false, "manual", price);
    return notOk(r) ? r : { ok: true, message: `Eski fiyat (${tl(r.data.price, 2)}) geri yazıldı.` };
  },
};

// ---------------------------------------------------------------- Kasadan çıkan

/**
 * Sohbete eklenen fiş (önizlemenin denetleyip okuduğu; docs/ASISTAN-ISLEMLER.md › Fiş fotoğrafı): kimliği ve fişten
 * okunan tarih, numara, KDV. Fotoğrafı eylemin kendisi bir kez daha denetler (fiş türü, bağlanmamış, süresi işliyor) ve
 * kayda bağlar; eski planlarda yok
 */
type ReceiptArgs = { photoId: number; ownerId: number; receiptDate: string | null; receiptNo: string | null; vat: number | null } | null | undefined;

type CashOutArgs = {
  branchId: string;
  date: string;
  kind: "harcama" | "teslim";
  amount: number;
  store: string | null;
  description: string | null;
  docType: "fis" | "e_arsiv" | "fatura" | "yok";
  categoryId: number | null;
  toExpenses: boolean;
  receipt?: ReceiptArgs;
};

const cashOutAdd: OpApplier<CashOutArgs, Record<string, never>> = {
  async apply(args) {
    const r = await saveCashOut({
      id: null,
      date: args.date,
      kind: args.kind,
      amount: args.amount,
      store: args.store,
      description: args.description,
      receiptDate: args.receipt?.receiptDate ?? null,
      receiptNo: args.receipt?.receiptNo ?? null,
      vat: args.receipt?.vat ?? null,
      docType: args.docType,
      categoryId: args.categoryId,
      toExpenses: args.toExpenses,
      photoId: args.receipt?.photoId ?? null,
      branchId: args.branchId,
    });
    if (notOk(r)) return r;
    return { ok: true, message: `Kasadan çıkan eklendi${args.receipt ? " (fiş fotoğrafıyla)" : ""}${r.data.expenseId ? "; Aylık harcamalar'a da yazıldı" : ""}.`, undo: null, made: { id: r.data.id } };
  },
};

// ---------------------------------------------------------------- Harcama

type ExpenseArgs = { categoryId: number; date: string; amount: number; paymentMethod: "nakit" | "kart" | "havale" | "diger" | null; description: string | null; branchId?: string | null; receipt?: ReceiptArgs };

const expenseAdd: OpApplier<ExpenseArgs, Record<string, never>> = {
  async apply(args) {
    const r = await saveExpenseEntry({
      id: null,
      date: args.date,
      categoryId: args.categoryId,
      description: args.description,
      amount: args.amount,
      paymentMethod: args.paymentMethod,
      note: null,
      photoId: args.receipt?.photoId ?? null,
      vat: args.receipt?.vat ?? null,
      // Önizlemede çözülen şube; null işletme geneli (açıkça söylendi). Eski bekleyen kartta alan yok: seçili şube
      ...(args.branchId === undefined ? {} : { branchId: args.branchId ?? EXPENSE_SHARED }),
    });
    if (notOk(r)) return r;
    return { ok: true, message: `Gider Aylık harcamalar'a eklendi${args.receipt ? " (fiş fotoğrafıyla)" : ""}.`, undo: null, made: { id: r.data.id } };
  },
};

// ---------------------------------------------------------------- Zayi / ikram

type WasteArgs = { date: string; kind: "zayi" | "ikram"; productId: number | null; ingredientId: number | null; qty: number; reason: string | null };

const wasteAdd: OpApplier<WasteArgs, Record<string, never>> = {
  async apply(args, _before, ctx) {
    // İstemci anahtarı = planın kimliği: aynı plan ikinci kayıt açamaz (tek kullanımlık onaya ek koruma)
    const r = await addWasteEntry({ ...args, note: null, clientKey: ctx.opId });
    if (notOk(r)) return r;
    if (r.data.repeated) return fail("Bu kayıt zaten girilmiş; yeni kayıt açılmadı.");
    return { ok: true, message: "Kayıt girildi (Zayi ekranı).", undo: null };
  },
};

// ---------------------------------------------------------------- Mal girişi (ST1-7)

type StockEntryArgs = { branchId: string; date: string; ingredientId: number; qty: number; unit: string; factor: number; supplier: string | null };

/**
 * Mal girişi sayfasının eylemi (`addStockEntries`) düz işlev gibi: yetki (kayit.yaz), gün ve 62 gün sınırı, şube (formun
 * kuralı), birim ve çarpan, açık dönemin başı ve mühürlü dönem (kilidin içinde) oradan. Tek satır, tutarsız, faturaya
 * bağlamasız; istemci anahtarı planın kimliği (aynı plan ikinci kayıt açamaz)
 */
const stockEntryAdd: OpApplier<StockEntryArgs, Record<string, never>> = {
  async apply(args, _before, ctx) {
    const r = await addStockEntries({
      kind: "giris",
      date: args.date,
      lines: [{ ingredientId: args.ingredientId, qty: args.qty, unit: args.unit, factor: args.factor, amount: null }],
      supplier: args.supplier,
      note: null,
      clientKey: ctx.opId,
      branchId: args.branchId,
      invoiceId: null,
    });
    if (notOk(r)) return r;
    if (r.data.repeated) return fail("Bu mal girişi zaten yazılmış; yeni kayıt açılmadı.");
    return { ok: true, message: "Mal girişi yazıldı (Stok sayımı › Mal girişi).", undo: null };
  },
};

// ---------------------------------------------------------------- Vardiya

type ShiftArgs = { branchId: string; monday: string; ref: string; name: string; changes: { date: string; text: string }[] };
const shiftUndo = z.object({ cells: z.array(z.string()).length(7) });

/**
 * Kişinin bütün haftası metin olarak yazılır (eylem kişinin yedi hücresini birden alır). `seen` kartın gördüğü hafta:
 * kayıt yalnız ondan farklı günlere dokunur, o günü arada başkası değiştirdiyse reddedilir (bulgu 46)
 */
async function writeWeek(args: ShiftArgs, cells: string[], seen: string[]): Promise<ActionResult<{ written: number; removed: number; after: string[] }>> {
  const uid = refUserId(args.ref);
  const [u] = uid ? await getDb().select({ id: s.users.id, name: s.users.name }).from(s.users).where(eq(s.users.id, uid)).limit(1) : [];
  const name = u?.name ?? args.name;
  if (cells.some((t) => !parseShiftCell(t).ok)) return { ok: false, error: "Hücre okunamadı; Vardiya ekranından kaydedin." };
  const r = await saveShiftWeekAction({ branchId: args.branchId, week: args.monday, rows: [{ ref: args.ref, name, cells, seen }] });
  return notOk(r) ? r : { ok: true, data: { written: r.data.written, removed: r.data.removed, after: r.data.after.find((x) => x.ref === args.ref)?.cells ?? EMPTY_WEEK } };
}

const shiftCells: OpApplier<ShiftArgs, { cells: string[] }> = {
  async apply(args, before) {
    const days = weekDays(args.monday);
    const next = [...before.cells];
    for (const c of args.changes) next[days.indexOf(c.date)] = c.text;
    const r = await writeWeek(args, next, before.cells);
    if (notOk(r)) return r;
    if (!r.data.written && !r.data.removed) return fail("Değişiklik olmadı; hücreler zaten böyle.");
    return { ok: true, message: `Vardiya kaydedildi (${r.data.written} hücre yazıldı${r.data.removed ? `, ${r.data.removed} boşaltıldı` : ""}).`, undo: { cells: r.data.after } };
  },
  async undo(args, before, data) {
    const { cells } = shiftUndo.parse(data);
    const now = (await personCells(args.branchId, args.monday, args.ref)).map((c) => formatShiftCell(c));
    if (now.some((c, i) => c !== cells[i])) return fail("Bu kişinin vardiyası bu arada değişmiş; Vardiya ekranında bakın.");
    const r = await writeWeek(args, before.cells, cells);
    return notOk(r) ? r : { ok: true, message: "Eski vardiya geri yazıldı." };
  },
};

// ---------------------------------------------------------------- Toplu vardiya (AS1-2)

type BatchArgs = { branchId: string; monday: string; rows: { ref: string; name: string; cells: string[] }[] };
type BatchBefore = { rows: { ref: string; cells: string[] }[] };
const batchUndo = z.object({ rows: z.array(z.object({ ref: z.string(), cells: z.array(z.string()).length(7) })).min(1) });
const EMPTY_WEEK = Array<string>(7).fill("");

/**
 * Bütün kişilerin satırları TEK saveShiftWeekAction çağrısıyla (eylemin tek veritabanı işlemi: biri yazılamazsa hiçbiri;
 * yetki, şube kilidi, işlem geçmişi ve bildirim eylemin kendisinde). `seen` kartın gördüğü hafta: kayıt yalnız ondan farklı
 * günlere dokunur, o günü arada başkası değiştirdiyse bütün kayıt reddedilir (weekSaveDiff). Hesabın adı tazeden; hesabı
 * olmayan kişinin anahtarı adından türediği için ad anahtarla uyuşmalı
 */
async function writeRows(
  branchId: string,
  monday: string,
  rows: { ref: string; name: string; cells: string[]; seen: string[] }[],
): Promise<ActionResult<{ written: number; removed: number; after: Map<string, string[]> }>> {
  if (rows.some((r) => r.cells.some((t) => !parseShiftCell(t).ok))) return { ok: false, error: "Hücre okunamadı; Vardiya ekranından kaydedin." };
  if (rows.some((r) => refUserId(r.ref) === null && nameRef(r.name) !== r.ref)) return { ok: false, error: "Kişinin adı plandakiyle uyuşmuyor; Vardiya ekranından kaydedin." };
  // Kapalı ay eylemin kendi işleminde (saveShiftWeek › assertMonthOpen): değişen gün kapalı aydaysa hiçbir şey yazılmaz
  const ids = rows.flatMap((r) => refUserId(r.ref) ?? []);
  const users = ids.length ? await getDb().select({ id: s.users.id, name: s.users.name }).from(s.users).where(inArray(s.users.id, ids)) : [];
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const r = await saveShiftWeekAction({
    branchId,
    week: monday,
    rows: rows.map((x) => ({ ref: x.ref, name: nameOf.get(refUserId(x.ref) ?? -1) ?? x.name, cells: x.cells, seen: x.seen })),
  });
  return notOk(r) ? r : { ok: true, data: { written: r.data.written, removed: r.data.removed, after: new Map(r.data.after.map((x) => [x.ref, x.cells])) } };
}

const shiftBatch: OpApplier<BatchArgs, BatchBefore> = {
  async apply(args, before) {
    const seen = new Map(before.rows.map((r) => [r.ref, r.cells]));
    const r = await writeRows(args.branchId, args.monday, args.rows.map((x) => ({ ...x, seen: seen.get(x.ref) ?? EMPTY_WEEK })));
    if (notOk(r)) return r;
    if (!r.data.written && !r.data.removed) return fail("Değişiklik olmadı; hücreler zaten böyle.");
    // Geri al'ın anlık görüntüsü kaydın kendi işleminden okunan hâl (araya başka yazım girmez); beklenenle karşılaştırma
    // her işlemdeki gibi doğrulamada (verify.ts)
    const now = (ref: string) => r.data.after.get(ref) ?? EMPTY_WEEK;
    const counts = `${args.rows.length} kişi, ${r.data.written} hücre yazıldı${r.data.removed ? `, ${r.data.removed} boşaltıldı` : ""}`;
    return { ok: true, message: `Vardiya kaydedildi (${counts}).`, undo: { rows: args.rows.map((x) => ({ ref: x.ref, cells: now(x.ref) })) } };
  },
  async undo(args, before, data) {
    const { rows } = batchUndo.parse(data);
    const now = await weekTexts(args.branchId, args.monday);
    if (rows.some((x) => now(x.ref).some((c, i) => c !== x.cells[i]))) return fail("Vardiya bu arada değişmiş; Vardiya ekranında bakın.");
    const was = new Map(before.rows.map((r) => [r.ref, r.cells]));
    const name = new Map(args.rows.map((r) => [r.ref, r.name]));
    const r = await writeRows(args.branchId, args.monday, rows.map((x) => ({ ref: x.ref, name: name.get(x.ref) ?? "Kişi", cells: was.get(x.ref) ?? EMPTY_WEEK, seen: x.cells })));
    if (notOk(r)) return r;
    // Yazım tutmamış ve hafta zaten kartın gördüğü gibi (doğrulama söyledi): geri yazılacak bir şey yok
    if (!r.data.written && !r.data.removed) return { ok: true, message: "Vardiya zaten eski hâlinde." };
    // Geri almanın da doğrulaması (kaydın işleminden): kartın gördüğü haftaya döndü mü
    const off = rows.filter((x) => (r.data.after.get(x.ref) ?? EMPTY_WEEK).some((c, i) => c !== (was.get(x.ref) ?? EMPTY_WEEK)[i]));
    return {
      ok: true,
      message: off.length ? `Eski vardiya geri yazıldı ama ${off.length} kişinin hücreleri kartın gördüğüyle uyuşmuyor; Vardiya ekranında bakın.` : `Eski vardiya geri yazıldı (${rows.length} kişi).`,
    };
  },
};

// ---------------------------------------------------------------- Liste

// ---------------------------------------------------------------- Personel (AS1-5)

type HireArgs = { branchId: string; name: string; kind: "full_time" | "part_time"; netSalary: number; extras: number; mealCard: boolean; dailyWage: number; startMonth: string };

/** İşe giriş: tek yeni maaş satırı (dar eylem hireStaff; saveStaff çağrılmaz). Geri alması ekrandan (silme) */
const staffHire: OpApplier<HireArgs, { sameName: number }> = {
  async apply(args) {
    const r = await hireStaff({ name: args.name, kind: args.kind, netSalary: args.netSalary, extras: args.extras, mealCard: args.mealCard, dailyWage: args.dailyWage, startMonth: args.startMonth, branchId: args.branchId });
    if (notOk(r)) return r;
    return { ok: true, message: r.data.message, undo: null, made: { id: r.data.id } };
  },
};

type LeaveArgs = { id: number; name: string; branchId: string; endMonth: string | null };
/** `now`: yalnız doğrulama tutmadığında, yazımdan sonra okunan son ay (verify.ts) */
const leaveUndo = z.object({ now: z.string().nullable().optional() });

/** Son çalıştığı ay: Maaşlar ekranının kendi eylemi (endStaff); Geri al eski son ayı aynı eylemle yazar */
const staffLeave: OpApplier<LeaveArgs, { startMonth: string | null; endMonth: string | null }> = {
  async apply(args) {
    const r = await endStaff(args.id, args.endMonth);
    if (notOk(r)) return r;
    return { ok: true, message: r.data.message, undo: {} };
  },
  async undo(args, before, data) {
    const { now: found } = leaveUndo.parse(data);
    const now = await staffPayOf(args.id);
    if (!now) return fail("Kişi bulunamadı; Maaşlar ekranında bakın.");
    if (now.row.endMonth !== (found === undefined ? args.endMonth : found)) return fail("Kişinin son çalıştığı ay bu arada değişmiş; Maaşlar ekranında bakın.");
    if (now.row.endMonth === before.endMonth) return { ok: true, message: "Son çalıştığı ay zaten eski hâlinde." };
    // endStaff kapalı aya bakmaz (Maaşlar ekranının kuralı); Geri al kapalı ayı değiştirmez
    const closed = await leaveRefusal(now.row.endMonth, before.endMonth);
    if (closed) return fail(closed);
    const r = await endStaff(args.id, before.endMonth);
    return notOk(r) ? r : { ok: true, message: "Son çalıştığı ay eski hâline döndü." };
  },
};

type PayArgs = { id: number; name: string; branchId: string; month: string; onlyMonth: boolean; netSalary?: number; extras?: number; dailyWage?: number };
const payValues = z.object({ netSalary: z.number(), extras: z.number(), mealCard: z.boolean(), dailyWage: z.number() });
const payTimeline = z.object({ base: payValues, versions: z.array(payValues.extend({ fromMonth: z.string() })).max(240) });
/** Önceki ve yazılan çizelge; `now`: yalnız doğrulama tutmadığında, yazımdan sonra okunan çizelge (verify.ts) */
const payUndo = z.object({ before: payTimeline, after: payTimeline, now: payTimeline.optional() });

/** Ücret değişikliği: dar eylem setStaffPay (kartın gördüğü çizelgeyle); Geri al restoreStaffPay ile önceki çizelgeyi yazar */
const staffPay: OpApplier<PayArgs, { timeline: z.output<typeof payTimeline>; startMonth: string | null; endMonth: string | null }> = {
  async apply(args, before) {
    const r = await setStaffPay({ id: args.id, month: args.month, onlyMonth: args.onlyMonth, netSalary: args.netSalary, extras: args.extras, dailyWage: args.dailyWage, seen: before.timeline });
    if (notOk(r)) return r;
    return { ok: true, message: r.data.message, undo: { before: r.data.before, after: r.data.after } };
  },
  async undo(args, _before, data) {
    const u = payUndo.parse(data);
    const r = await restoreStaffPay({ id: args.id, expected: u.now ?? u.after, restore: u.before });
    return notOk(r) ? r : { ok: true, message: r.data.message };
  },
};

// ---------------------------------------------------------------- Reçete önerisi (AS1-5)

type RecipeLine = { ingredientId: number; qty: number; qtyExpr: string | null; note: string | null };
type RecipeArgs = { userId: number; productId: number; label: string; ingredientId: number; qty: number; message: string | null; note: string | null; items: RecipeLine[] };
const recipeUndo = z.object({ requestId: z.number().int().positive() });

/** Reçete satırı önerisi: tek ürün, tek boy (proposeRecipeChanges); reçete değişmez, Onaylar'a düşer. Geri al öneriyi geri çeker */
const recipeProposal: OpApplier<RecipeArgs, { items: RecipeLine[]; note: string | null; maxId: number }> = {
  async apply(args, before) {
    const r = await proposeRecipeChanges({ message: args.message, changes: [{ productId: args.productId, note: args.note, items: args.items }] });
    if (notOk(r)) return r;
    if (!r.data.submitted) return fail("Reçete zaten böyle; öneri açılmadı.");
    const id = await createdRecipeRequestId(args, before.maxId).catch(() => null);
    return { ok: true, message: `${args.label} için öneri Onaylar'a düştü; reçete onaylanınca değişir.`, undo: id ? { requestId: id } : null, ...(id ? { made: { id } } : {}) };
  },
  async undo(_args, _before, data) {
    const { requestId } = recipeUndo.parse(data);
    const now = await recipeRequestState(requestId);
    if (!now || now.status !== "pending") return fail("Öneri artık beklemede değil (onaylandı, reddedildi ya da geri çekildi); Onaylar'da bakın.");
    if (now.version !== 1) return fail("Öneri bu arada güncellendi; Onaylar'da bakın.");
    const r = await withdrawRecipeChange(requestId);
    return notOk(r) ? r : { ok: true, message: "Öneri geri çekildi; reçete değişmedi." };
  },
};

// ---------------------------------------------------------------- Stok sayımı satırı (AS1-6)

type CountArgs = { branchId: string; month: string; ingredientId: number; name: string; unit: string; qty: number };
/** Yazımdan sonra okunan miktar (yalnız doğrulama tutmadığında; verify.ts) */
const countUndo = z.object({ qty: z.number().nullable().optional() });

/**
 * Sayımın tek satırı: ekranın kendi eylemi (saveStockCounts) tek kalemle ve şubesiyle; kartın gördüğü miktar eylemin
 * bayatlık denetimine (base) gider. Yetki, şube kilidi, personelin (müdürün) ay kuralı, kapalı ay ve mühür eylemde. Geri al
 * eski miktarı aynı eylemle yazar (base: kartın yazdığı miktar); ilk sayımın kartında Geri al yok (silme ekrandan)
 */
const stockCount: OpApplier<CountArgs, { qty: number | null; factor: number | null }> = {
  async apply(args, before) {
    const r = await saveStockCounts(args.month, [{ ingredientId: args.ingredientId, qty: args.qty, base: before.qty }], args.branchId);
    if (notOk(r)) return r;
    if (!r.data.saved) return fail("Sayım yazılmadı.");
    return { ok: true, message: `${args.name} sayımı kaydedildi (${args.qty.toLocaleString("tr-TR", { maximumFractionDigits: 3 })} ${args.unit}).`, undo: before.qty === null ? null : {} };
  },
  async undo(args, before, data) {
    const { qty: found } = countUndo.parse(data ?? {});
    if (before.qty === null) return fail("İlk sayım kartla geri alınmaz; Stok sayımı ekranından silin.");
    const now = await countedQty(args.branchId, args.month, args.ingredientId);
    const written = found === undefined ? args.qty : found;
    if ((now?.qty ?? null) !== written) return fail("Sayım bu arada yeniden değişmiş; Stok sayımı ekranında bakın.");
    if (now?.qty === before.qty) return { ok: true, message: "Sayım zaten eski miktarında." };
    const r = await saveStockCounts(args.month, [{ ingredientId: args.ingredientId, qty: before.qty, base: written }], args.branchId);
    return notOk(r) ? r : { ok: true, message: `${args.name} sayımı eski miktarına döndü.` };
  },
};

// ---------------------------------------------------------------- Ay bazlı ayar (AS1-6)

type SettingArgs = { key: string; value: number; month: string; onlyMonth: boolean };
/** Eylemin verdiği "Geri al" görüntüsü (sürümlerin önceki ve sonraki hâli; restoreSettingChanges denetler) */
const settingUndo = z.object({ snapshots: z.array(z.unknown()).min(1).max(20) });

/**
 * Ay bazlı genel ayar: Ayarlar'ın kendi eylemi (saveSettings) tek alanla ve kartın kapsamıyla (şu aydan itibaren ya da
 * yalnız o ay). Yetki, değer sınırı, kapalı ay ve sürümlerin planı eylemde. Geri al Ayarlar'ın "Geri al"ı
 * (restoreSettingChanges): sürümler bu arada değiştiyse ya da kapalı aya dokunursa eylem reddeder
 */
const monthSetting: OpApplier<SettingArgs, { versions: { fromMonth: string; value: number }[]; base: number }> = {
  async apply(args) {
    const r = await saveSettings({ [args.key]: args.value }, { mode: args.onlyMonth ? "only" : "from", month: args.month });
    if (notOk(r)) return r;
    if (!r.data.changes.length || !r.data.undo.length) return fail("Ayar zaten bu değerde; değişiklik olmadı.");
    return { ok: true, message: `Ayar değişti: ${r.data.changes.join(", ")}.`, undo: { snapshots: r.data.undo } };
  },
  async undo(_args, _before, data) {
    const { snapshots } = settingUndo.parse(data);
    const r = await restoreSettingChanges(snapshots as Parameters<typeof restoreSettingChanges>[0]);
    return notOk(r) ? r : { ok: true, message: `${r.data.changes.join(", ")}.` };
  },
};

export const APPLIERS: { [N in OpName]: OpApplier<never, never> } = {
  urun_tukendi_yap: soldOut as OpApplier<never, never>,
  urun_satisa_ac: soldOut as OpApplier<never, never>,
  parasut_urun_bagla: parasutLink as OpApplier<never, never>,
  hatirlatici_ekle: reminderAdd as OpApplier<never, never>,
  hatirlatici_odendi: reminderPaid as OpApplier<never, never>,
  fatura_odendi: invoicePaid as OpApplier<never, never>,
  tedarikci_odemesi_ekle: supplierPayment as OpApplier<never, never>,
  hammadde_fiyati_degistir: ingredientPriceChange as OpApplier<never, never>,
  urun_fiyati_degistir: productPriceChange as OpApplier<never, never>,
  kasadan_cikan_ekle: cashOutAdd as OpApplier<never, never>,
  harcama_ekle: expenseAdd as OpApplier<never, never>,
  zayi_ikram_ekle: wasteAdd as OpApplier<never, never>,
  mal_girisi_ekle: stockEntryAdd as OpApplier<never, never>,
  vardiya_hucre_yaz: shiftCells as OpApplier<never, never>,
  vardiya_hafta_yaz: shiftBatch as OpApplier<never, never>,
  vardiya_hafta_kopyala: shiftBatch as OpApplier<never, never>,
  vardiya_gun_bosalt: shiftBatch as OpApplier<never, never>,
  personel_ise_giris: staffHire as OpApplier<never, never>,
  personel_bitis_ayi: staffLeave as OpApplier<never, never>,
  personel_ucret_degistir: staffPay as OpApplier<never, never>,
  recete_degisikligi_oner: recipeProposal as OpApplier<never, never>,
  sayim_miktari: stockCount as OpApplier<never, never>,
  aylik_ayar_degistir: monthSetting as OpApplier<never, never>,
};

export type { ApplyResult, UndoResult };
