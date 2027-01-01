import "server-only";

import { eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { type BranchScope, EXPENSE_SHARED } from "@/lib/branches";
import { cariKartMetin } from "@/lib/assistant/cari-kart-metin";
import { errorTag } from "@/lib/assistant/error-tag";
import { giderKartMetin } from "@/lib/assistant/gider-kart-metin";
import { gorunumKartMetin } from "@/lib/assistant/gorunum-kart-metin";
import { gunlukKartMetin } from "@/lib/assistant/gunluk-kart-metin";
import { stokKartMetin } from "@/lib/assistant/stok-kart-metin";
import { NO_PURCHASE_NOTE } from "@/lib/purchase-notes";
import { odemeKartMetin } from "@/lib/assistant/odeme-kart-metin";
import { onizlemeMetin } from "@/lib/assistant/onizleme-metin";
import { sonucMetin } from "@/lib/assistant/sonuc-metin";
import { urunKartMetin } from "@/lib/assistant/urun-kart-metin";
import { shiftMonth } from "@/lib/calc/engine";
import { type CariMethod, EPS } from "@/lib/cari/balance";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { miktarBirimi } from "@/lib/dil/birim";
import { cozHata } from "@/lib/dil/hata";
import { durationLabel, sessionEnd, timeRange } from "@/lib/karaoke/session";
import { type GiderKaydi, zGiderKaydi } from "@/lib/sabit-gider-kaydi";
import { geriHatirlaticilar } from "@/server/data/fixed-follow";
import { valueAt, VERSION_KEY_INFO, versionValueText, type VersionKey } from "@/lib/month-settings";
import type { OpName } from "@/lib/assistant/op-specs";
import { todayTR } from "@/lib/reminders";
import { esikMetni } from "@/lib/stock-estimate";
import { formatShiftCell, nameRef, parseShiftCell, refUserId, weekDays } from "@/lib/vardiya";
import { chooseBranchScope } from "@/server/actions/branches";
import { dismissCashOut, dismissLinkCandidate, payDebt, postponeSupplierDebt, saveSupplierDebt, saveSupplierPayment, setSupplierDebtDueDate, snoozeDebt } from "@/server/actions/cari";
import { dismissCashOutInvoices, writeCashOutInvoiceExpense } from "@/server/actions/cash-out-invoices";
import { saveCashOut } from "@/server/actions/cash-outs";
import { saveCashBalance, saveCashPlanExcluded } from "@/server/actions/cash-plan";
import { resendCashReportEmail } from "@/server/actions/cash-report";
import { answerChecklistItem, createChecklistTemplate, moveChecklistItem, saveChecklistItem, setChecklistItemActive, setChecklistTemplateActive, updateChecklistTemplate } from "@/server/actions/checklists";
import { saveChannelMonth } from "@/server/actions/commission";
import { saveFinding, setFindingResolved, setNoPurchase } from "@/server/actions/consistency";
import { endFixedExpense, endStaff, hireStaff, restoreFixedExpense, restoreStaffPay, saveFixedExpense, saveInvestment, setStaffPay } from "@/server/actions/costs";
import { saveExpenseEntry } from "@/server/actions/expenses";
import { saveIngredient, setIngredientActive, setIngredientEstimate, updateIngredientPrice } from "@/server/actions/ingredients";
import { readHoldInvoice } from "@/server/actions/invoice-readings";
import { confirmInvoices, restoreInvoicePayment, setInvoiceBranch, setInvoiceCategory, setInvoicePayment } from "@/server/actions/invoices";
import { endKaraokeSession, extendKaraokeSession, reopenKaraokeSession, startKaraokeTimer } from "@/server/actions/karaoke";
import { logActivity } from "@/server/actions/log";
import { holdSoldOut, setSoldOut } from "@/server/actions/menu-status";
import { ignoreProduct, saveProductLink, unignoreProduct } from "@/server/actions/parasut";
import { setMonthNote, setPnlCell } from "@/server/actions/pnl";
import { approvePriceHold, rejectPriceHold, undoPriceHold } from "@/server/actions/price-holds";
import { acknowledgePriceAlert, createProduct, updateProductPrice } from "@/server/actions/products";
import { proposeRecipeChanges, withdrawRecipeChange } from "@/server/actions/recipe-requests";
import {
  addFixedExpenseReminder,
  markReminderDone,
  postponeInvoice,
  postponeReminder,
  restoreReminder,
  saveReminder,
  setInvoiceDueDate,
  setReminderActive,
} from "@/server/actions/reminders";
import { restoreSettingChanges, saveSettings } from "@/server/actions/settings";
import { refreshSiteSales } from "@/server/actions/site-sales";
import { saveStockCounts } from "@/server/actions/stock";
import { saveStockThreshold } from "@/server/actions/stock-estimate";
import type { ActionResult } from "@/server/actions/util";
import { addStockEntries } from "@/server/actions/stok-girisi";
import { completeUserReminder, postponeUserReminder, restoreUserReminder, saveUserReminder } from "@/server/actions/user-reminders";
import { saveShiftWeekAction } from "@/server/actions/vardiya";
import { addWasteEntry } from "@/server/actions/waste";
import { branchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadCariIndex } from "@/server/data/cari";
import { acceptedStockOnly } from "@/server/data/stock-only-invoices";
import { getDb, schema as s } from "@/server/db";
import { kaliciIzinBaglami } from "@/server/kalici-izin-baglami";

import type { BeklenenDagitim } from "@/server/cari/entries";
import { ayniKasaSatiri, bekleyenKasaSatirlari, type CariAlimHali, cariAlimOku, kasaSatiriAyri, kasaSatiriBagli, type KasaSatiriHali, kasaSatiriOku } from "./cari-okuma";
import { gorunumAdi, gorunumKapali } from "./gorunum-onizleme";
import { type BakiyeHali, type Hakedis, type Hucre, type Yatirim, zHakedis, zYatirim } from "./gider-okuma";
import {
  type GunMaddesi,
  type Hatirlaticim,
  hatirlaticimOku,
  type Liste,
  type ListeKaydi,
  listeOku,
  type Madde,
  type Seans,
  seansOku,
  tasinmisSira,
  type YanitIsi,
  yanitinIsi,
  yeniYanit,
  zGunMaddesi,
  zHatirlaticim,
  zListeKaydi,
  zMadde,
  zSeans,
} from "./gunluk-okuma";
import { alimGideri, alimIsareti, ayniHatirlatici, bekleyenAlim, type FaturaHali, faturaHali, faturaOku, type HatirlaticiHali, hatirlaticiHali, hatirlaticiOku, kasaSatiri, kategoriReddi } from "./odemeler";
import { countedQty, createdRecipeRequestId, createdReminderId, type HammaddeHali, hammaddeKaydi, ingredientPrice, invoicePaymentState, kalemDurumu, kapaliAyaGider, kapaliAyaHarcama, kapanisDegisti, leaveRefusal, personCells, productPrice, recipeRequestState } from "./preview";
import { weekTexts } from "./shift-week";
import { staffPayOf } from "./staff";
import { type Bulgu, type Esik, zBulgu, zEsik } from "./stok-okuma";
import type { ApplyCtx, ApplyResult, OpApplier, UndoResult } from "./types";
import { degilIsareti, oneriKaydi, zamKaydi } from "./urun-okuma";

/*
 * İşlemlerin uygulanması (docs/ASISTAN-ISLEMLER.md § 2): her uyarlayıcı mevcut sunucu eylemini AYNI doğrulama ve
 * yetkiyle düz işlev gibi çağırır (eylemin requireAdmin'i, zod'u, iş kuralları ve işlem geçmişi kaydı çalışır).
 * Yalnız kartın Onayla / Geri al düğmesinin sunucu eyleminden çalışır (eylemler refresh() çağırır; sohbet ucunda bu
 * hata fırlatırdı). Silme, toplu işlem ve şifre onayı isteyen hiçbir eylem burada içe aktarılmaz (kaynak testi).
 *
 * "ok: true her zaman başarı değil": değişiklik olmadan dönen yanıt (`changed: 0`, `changed: false`) başarı sayılmaz.
 */

/** İletinin sözleri ve biçimleri düğmeye basanın dilinde; eylemin kendi hatası Türkçe gelir, onu confirm.ts çevirir */
const yazi = (dil: Dil = "tr") => ({ dil, m: sonucMetin(dil), ...bicim(dil) });

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });
const notOk = <T>(r: ActionResult<T>): r is { ok: false; error: string } => !r.ok;

/** Yazımdan sonraki okuma: düşerse iş yine yapılmıştır, hata yalnız sunucu kaydına */
const yazilaniOku = <T>(okuma: Promise<T>): Promise<T | null> =>
  okuma.catch((e: unknown) => {
    console.error("[asistan] yazılan okunamadı", errorTag(e));
    return null;
  });

// ---------------------------------------------------------------- Tükendi / satışa aç

type SoldOutArgs = { siteMenuId: string; soldOut: boolean; name: string };

/**
 * `hal`: kartın yazımından sonra kalemin anı ve "personel açabilir" işareti; Geri al yalnız hâlâ öyleyse yazar (eski kartta yok:
 * bakılmaz). `tutuluyordu`: satışa açılmadan önce "Kapalı tut" idi. `isActive`: yalnız doğrulama tutmadığında, sitede okunan
 * durum (verify.ts)
 */
const soldOutUndo = z.object({
  isActive: z.boolean().optional(),
  hal: z.object({ isaret: z.string().nullable(), updatedAt: z.string() }).optional(),
  tutuluyordu: z.boolean().optional(),
});

const soldOut: OpApplier<SoldOutArgs, { isActive: boolean }> = {
  async apply(args, _before, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").tukendi;
    const once = args.soldOut ? null : await kalemDurumu(args.siteMenuId);
    // Kalıcı izin yalnız hâlâ geçerli "Tükendi"yi açar: panelin kopyası eski olabilir, kalem sitenin canlı hâliyle
    // karşılaştırılır (yönetici gece sitede kapattıysa damgası değişmiştir). Ekranda ve kartta kişi karar verir
    const beklenen = once && kaliciIzinBaglami() ? { isaret: once.isaret, updatedAt: once.updatedAt } : undefined;
    if (beklenen && (beklenen.isaret === null || !beklenen.updatedAt)) return fail(m.acilmadi);
    const r = await setSoldOut({ siteMenuId: args.siteMenuId, soldOut: args.soldOut, beklenen });
    if (notOk(r)) return r;
    if (r.data.degismis) return fail(m.acilmadi);
    // changed:false başarı değil (zaten tükendi / satışta). setSoldOutCore'un "Tükenenler listesi dolu" dalı (capHit)
    // yalnız personelde olur (capRefusal yöneticiye sınır koymaz); kartı yalnız yönetici onaylar
    if (!r.data.changed) return fail(r.data.message || m.degisiklikOlmadi);
    // Yazımdan sonraki okuma düşerse iş yine yapılmıştır: yalnız Geri al olmaz (kimin kapattığı bilinmeden yazılmaz)
    const now = await yazilaniOku(kalemDurumu(args.siteMenuId));
    const undo = now && { soldOut: args.soldOut, hal: { isaret: now.isaret, updatedAt: now.updatedAt }, tutuluyordu: !!once && !once.isActive && once.isaret === null };
    return { ok: true, message: r.data.message || (args.soldOut ? m.yapildi : m.acildi), undo };
  },
  async undo(args, _before, data, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").tukendi;
    const { isActive, hal, tutuluyordu } = soldOutUndo.parse(data);
    // Site kalemin anını göndermediyse arada değişip değişmediği bilinmez
    if (hal && !hal.updatedAt) return fail(m.degismis);
    // Sonradan verilen "Kapalı tut", başkasının kapatması ya da açması ve sitede elle yapılan değişiklik kartın değildir.
    // Çekirdek kalemin kilidi altında sitenin canlı listesine bakar: panelin kopyası değişikliği henüz bilmiyor olabilir
    const r = tutuluyordu ? await holdSoldOut({ siteMenuId: args.siteMenuId, beklenen: hal }) : await setSoldOut({ siteMenuId: args.siteMenuId, soldOut: !args.soldOut, beklenen: hal });
    if (notOk(r)) return r;
    if (r.data.degismis) return fail(m.degismis);
    // Doğrulama "değişmemiş" demişti ve hâlâ öyle: geri yazılacak bir şey yok
    if (!r.data.changed && isActive === args.soldOut) return { ok: true, message: m.zatenEski(isActive) };
    if (!r.data.changed) return fail(r.data.message || m.degismis);
    return { ok: true, message: r.data.message || m.geriAlindi };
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
  async apply(args, before, ctx) {
    const r = await saveProductLink({ productKey: args.productKey, productName: args.productName, ingredientId: args.ingredientId, factor: args.factor, updatePrice: args.updatePrice });
    if (notOk(r)) return r;
    return { ok: true, message: sonucMetin(ctx.dil ?? "tr").bagla.yapildi, undo: before.link ? { prev: before.link } : null };
  },
  async undo(args, before, data, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").bagla;
    if (!before.link) return fail(m.yeniGeriAlinmaz);
    const ours = linkUndo.parse(data).now ?? args;
    const now = await linkOf(args.productKey);
    if (!now || now.ingredientId !== ours.ingredientId || Math.abs(now.factor - ours.factor) > 1e-9 || now.updatePrice !== ours.updatePrice) {
      return fail(m.degismis);
    }
    const r = await saveProductLink({ productKey: args.productKey, productName: args.productName, ...before.link });
    return notOk(r) ? r : { ok: true, message: m.geriAlindi };
  },
};

// ---------------------------------------------------------------- Hatırlatıcı

type ReminderArgs = { title: string; kind: "odeme" | "vergi" | "kira" | "maas" | "fatura" | "diger"; amount: number | null; dueDate: string; repeat: "none" | "weekly" | "monthly" | "quarterly" | "yearly"; remindDaysBefore: number; branchId: string | null };
/** `after`: yazımdan sonra okunan kayıt; Geri al yalnız hâlâ öyleyse kapatır (eski kartta ve okunamadığında yok) */
const eklenenGeri = z.object({ reminderId: z.number().int().positive(), after: hatirlaticiHali.nullable().optional() });

/** Kartın eklediği hatırlatıcıyı kapatır; arada düzenlenmiş, kapanmış ya da ödendi işaretlenmişse dokunmaz */
async function eklenenHatirlaticiyiKapat(args: { title: string; dueDate: string }, data: unknown, ctx: ApplyCtx): Promise<UndoResult> {
  const { reminderId, after } = eklenenGeri.parse(data);
  const now = await hatirlaticiOku(reminderId);
  // Ödenmiş (dönemi ilerlemiş) ya da değişmiş hatırlatıcı kapatılmaz
  if (!now?.active || now.lastDoneAt !== null || !(after ? ayniHatirlatici(now, after) : now.title === args.title && now.dueDate === args.dueDate)) return fail(odemeKartMetin(ctx.dil ?? "tr").sonuc.hatirlaticiDegismis);
  const r = await setReminderActive(reminderId, false);
  if (notOk(r)) return r;
  // setReminderActive işlem geçmişine yazmaz: uyarlayıcı kendi satırını yazar
  await logActivity(ctx.me, "Asistan: hatırlatıcı kapatıldı", args.title);
  return { ok: true, message: sonucMetin(ctx.dil ?? "tr").hatirlatici.kapatildi };
}

const reminderAdd: OpApplier<ReminderArgs, { maxId: number }> = {
  async apply(args, before, ctx) {
    const r = await saveReminder({ id: null, title: args.title, kind: args.kind, amount: args.amount, dueDate: args.dueDate, repeat: args.repeat, remindDaysBefore: args.remindDaysBefore, note: null, active: true, branchId: args.branchId ?? EXPENSE_SHARED });
    if (notOk(r)) return r;
    // Yazımdan sonraki okuma düşerse iş yine yapılmıştır: yalnız kartın Geri al'ı olmaz (doğrulama da okuyamazsa kart söyler)
    const id = await createdReminderId(args, before.maxId).catch(() => null);
    return { ok: true, message: sonucMetin(ctx.dil ?? "tr").hatirlatici.eklendi, undo: id ? { reminderId: id, after: await yazilaniOku(hatirlaticiOku(id)) } : null };
  },
  async undo(args, _before, data, ctx) {
    return eklenenHatirlaticiyiKapat(args, data, ctx);
  },
};

// ---------------------------------------------------------------- Hatırlatıcı ödendi

/**
 * `after`: yazımdan sonra okunan hâl; Geri al tutarı ve notu da geri yazdığından yalnız kayıt hâlâ öyleyse çalışır. Eski kartta
 * ve okunamadığında yoktur: o zaman dönemine bakılır (`now`: doğrulama tutmadıysa okunan dönem, verify.ts)
 */
const reminderPaidUndo = z.object({
  prev: z.record(z.string(), z.unknown()),
  next: z.string().nullable(),
  now: z.object({ dueDate: z.string(), active: z.boolean() }).optional(),
  after: hatirlaticiHali.nullable().optional(),
});

const reminderPaid: OpApplier<{ reminderId: number; title: string }, { dueDate: string; active: boolean; amount: number | null }> = {
  async apply(args, before, ctx) {
    const { m, tarih } = yazi(ctx.dil);
    // Tek dönem: `through` verilmez (çok dönemi kapatmak toplu işlem, rehber); kartın gördüğü dönem bu arada kapandıysa yazılmaz
    const r = await markReminderDone(args.reminderId, undefined, before);
    if (notOk(r)) return r;
    const after = await hatirlaticiOku(args.reminderId).catch(() => null);
    return { ok: true, message: r.data.next ? m.hatirlatici.odendi(tarih(r.data.next)) : m.hatirlatici.odendiKapandi, undo: { prev: r.data.prev, next: r.data.next, after } };
  },
  async undo(args, before, data, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").hatirlatici;
    const { prev, next, now: found, after } = reminderPaidUndo.parse(data);
    const now = await hatirlaticiOku(args.reminderId);
    const ours = now && (after ? ayniHatirlatici(now, after) : found ? now.dueDate === found.dueDate && now.active === found.active : next ? now.dueDate === next && now.active : !now.active && now.dueDate === before.dueDate);
    if (!ours) return fail(m.degismis);
    // removeId verilmez: geri al hiçbir kaydı silmez
    const r = await restoreReminder(args.reminderId, prev as Parameters<typeof restoreReminder>[1]);
    return notOk(r) ? r : { ok: true, message: m.geriAlindi };
  },
};

// ---------------------------------------------------------------- Fatura ödendi

type InvoiceArgs = { invoiceId: number; status: "paid" | "requested"; date: string; via: "havale" | "nakit" | "kart" | "cek" | "diger" | null; separately: boolean };
type InvoiceState = { unpaid: boolean; paidAt: string | null; paidVia: string | null; paymentRequestedAt: string | null };
/** Kartın hesap tahmini (preview.ts creditEstimate; null: hesapta para yoktu); hesaba bakmayan ve eski kartta yok */
type InvoiceBefore = InvoiceState & { credit?: { used: number } | null };
const invoiceStateSchema = z.object({ unpaid: z.boolean(), paidAt: z.string().nullable(), paidVia: z.string().nullable(), paymentRequestedAt: z.string().nullable() });
/** previous: eylemin geri yazacağı önceki durum; after: yazımdan hemen sonra okunan durum ("bizim mi" denetimi) */
const invoiceUndo = z.object({ previous: z.array(z.record(z.string(), z.unknown())).min(1).max(1), after: invoiceStateSchema.nullable().optional() });

const sameInvoiceState = (a: InvoiceState, b: InvoiceState) =>
  a.unpaid === b.unpaid && a.paidAt === b.paidAt && a.paidVia === b.paidVia && a.paymentRequestedAt === b.paymentRequestedAt;

const invoicePaid: OpApplier<InvoiceArgs, InvoiceBefore> = {
  async apply(args, before, ctx) {
    const { m: { fatura: m }, dil, tl, tarih } = yazi(ctx.dil);
    const change = args.status === "paid" ? { status: "paid" as const, date: args.date, via: args.via } : { status: "requested" as const, date: args.date };
    const r = await setInvoicePayment([args.invoiceId], change, { onlyOpen: true, separately: args.separately, hesaptan: before.credit === undefined ? undefined : (before.credit?.used ?? 0) });
    if (notOk(r)) return r;
    if (!r.data.changed) return fail(m.zatenOdenmis);
    // Gerçek durum: hesaptaki para faturayı tamamen kapattıysa gün ve şekil ödemeninkidir (kartınki değil)
    // Okunamazsa iş yine yapılmıştır (ileti kısa kalır; Geri al eski plandaki gibi kartın gününe bakar)
    const after = await invoicePaymentState(args.invoiceId).catch(() => null);
    const used = r.data.credit.used > 0 ? m.hesaptan(tl(r.data.credit.used, 2)) : "";
    const sekiller: Record<string, string> = onizlemeMetin(dil).fatura.sekil;
    const fromLedger =
      args.status === "paid" && after && !after.unpaid && after.paidAt && (after.paidAt !== args.date || after.paidVia !== args.via)
        ? after.paidVia
          ? m.hesaplaKapandiSekil(tarih(after.paidAt), sekiller[after.paidVia] ?? after.paidVia)
          : m.hesaplaKapandi(tarih(after.paidAt))
        : "";
    return {
      ok: true,
      message: `${args.status === "paid" ? m.odendi : m.istendi}${used}${fromLedger}`,
      undo: { previous: r.data.previous, after },
    };
  },
  async undo(args, _before, data, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").fatura;
    const { previous, after } = invoiceUndo.parse(data);
    const now = await invoicePaymentState(args.invoiceId);
    // Bizim mi: yazımdan sonra okunan durum hâlâ duruyorsa (eski planlarda: kartın günü ya da talep)
    const ours = now && (after ? sameInvoiceState(now, after) : args.status === "paid" ? !now.unpaid && now.paidAt === args.date : now.unpaid && now.paymentRequestedAt !== null);
    if (!ours) return fail(m.degismis);
    const r = await restoreInvoicePayment(previous as Parameters<typeof restoreInvoicePayment>[0]);
    if (notOk(r)) return r;
    return r.data.changed ? { ok: true, message: m.geriAlindi } : fail(m.degisiklikYok);
  },
};

// ---------------------------------------------------------------- Tedarikçiye ödeme

type SupplierPayArgs = { cardId: number; amount: number; date: string; method: "havale" | "elden" | "kart" | "cek" | "diger"; mode: "auto" | "none"; note: string | null };

const supplierPayment: OpApplier<SupplierPayArgs, { beklenen?: BeklenenDagitim }> = {
  async apply(args, before, ctx) {
    const { m: { tedarikci: m }, tl } = yazi(ctx.dil);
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
    }, before.beklenen);
    if (notOk(r)) return r;
    if (!r.data.created) return fail(m.yeniDegil);
    const counted = r.data.lines.length ? (r.data.partial ? m.kapandiKismen(r.data.closed, r.data.partial) : m.kapandi(r.data.closed)) : m.sayilmadi;
    return { ok: true, message: m.kaydedildi(counted, tl(r.data.left, 2)), undo: null, made: { id: r.data.id } };
  },
};

// ---------------------------------------------------------------- Hammadde fiyatı

type IngredientPriceArgs = { ingredientId: number; price: number; clearEstimate: boolean };
type IngredientPriceBefore = { packagePrice: number; isEstimate: boolean };

const priceUndo = z.object({ price: z.number().min(0) });

const ingredientPriceChange: OpApplier<IngredientPriceArgs, IngredientPriceBefore> = {
  async apply(args, _before, ctx) {
    const r = await updateIngredientPrice(args.ingredientId, args.price, args.clearEstimate);
    if (notOk(r)) return r;
    return { ok: true, message: sonucMetin(ctx.dil ?? "tr").hammadde.degisti, undo: { price: args.price } };
  },
  async undo(args, before, data, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").hammadde;
    const { price } = priceUndo.parse(data);
    const now = await ingredientPrice(args.ingredientId);
    if (!now || Math.abs(now.packagePrice - price) > 0.0001) return fail(m.degismis);
    const r = await updateIngredientPrice(args.ingredientId, before.packagePrice, false);
    if (notOk(r)) return r;
    if (before.isEstimate && !now.isEstimate) {
      const e = await setIngredientEstimate(args.ingredientId, true);
      if (notOk(e)) return { ok: true, message: m.tahminiKonamadi(cozHata(e.error, ctx.dil ?? "tr")) };
    }
    return { ok: true, message: m.geriAlindi };
  },
};

// ---------------------------------------------------------------- Ürün fiyatı

type ProductPriceArgs = { productId: number; price: number };

const productPriceChange: OpApplier<ProductPriceArgs, { price: number }> = {
  async apply(args, before, ctx) {
    const { m: { fiyat: m }, tl } = yazi(ctx.dil);
    // Eylemin kendi bayatlık denetimi: önizlemede görülen fiyat (seenPrice)
    const r = await updateProductPrice(args.productId, args.price, false, "manual", before.price);
    if (notOk(r)) return r;
    // Ekranın kullandığı ortak metin (Ürünler, Reçete): site, fiyat listesinin tarihi ve günün kasası (AsilPOS / ModPOS)
    const { site, posPending } = r.data;
    const asilpos = r.data.kasa === "AsilPOS";
    const reminder = site ? (posPending ? m.not.siteKasa : asilpos ? m.not.siteAsilpos : m.not.site) : posPending ? (asilpos ? m.not.kasaAsilpos : m.not.kasa) : null;
    return { ok: true, message: `${m.oldu(tl(r.data.price, 2))}${reminder ? ` ${reminder}` : ""}`, undo: { price: r.data.price } };
  },
  async undo(args, before, data, ctx) {
    const { m: { fiyat: m }, tl } = yazi(ctx.dil);
    const { price } = priceUndo.parse(data);
    const now = await productPrice(args.productId);
    if (now === null || Math.abs(now - price) > 0.005) return fail(m.degismis);
    const r = await updateProductPrice(args.productId, before.price, false, "manual", price);
    return notOk(r) ? r : { ok: true, message: m.geriAlindi(tl(r.data.price, 2)) };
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
  giderBekler?: true;
  receipt?: ReceiptArgs;
};

const cashOutAdd: OpApplier<CashOutArgs, Record<string, never>> = {
  async apply(args, _before, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").kasa;
    // Eylem kapalı aya bakmaz: ay kartla düğme arasında kapandıysa (ya da açıldıysa) gider kartın söylediğinden başka yere düşerdi
    const degisti = await kapanisDegisti(args, ctx.dil ?? "tr");
    if (degisti) return fail(degisti);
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
    const gider = !r.data.expenseId ? "yok" : args.giderBekler ? "bekler" : "yazildi";
    return { ok: true, message: m.eklendi(Boolean(args.receipt), gider), undo: null, made: { id: r.data.id } };
  },
};

// ---------------------------------------------------------------- Harcama

type ExpenseArgs = { categoryId: number; date: string; amount: number; paymentMethod: "nakit" | "kart" | "havale" | "diger" | null; description: string | null; branchId?: string | null; receipt?: ReceiptArgs };

const expenseAdd: OpApplier<ExpenseArgs, Record<string, never>> = {
  async apply(args, _before, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").harcama;
    // Eylem kapalı aya bakmaz: ay kartla düğme arasında kapandıysa yazılan harcama hiçbir hesaba girmezdi
    const kapali = await kapaliAyaHarcama(args.date, ctx.dil ?? "tr");
    if (kapali) return fail(kapali);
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
    return { ok: true, message: args.receipt ? m.eklendiFisli : m.eklendi, undo: null, made: { id: r.data.id } };
  },
};

// ---------------------------------------------------------------- Zayi / ikram

type WasteArgs = { date: string; kind: "zayi" | "ikram"; productId: number | null; ingredientId: number | null; qty: number; reason: string | null; branchId?: string };

const wasteAdd: OpApplier<WasteArgs, Record<string, never>> = {
  async apply(args, _before, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").zayi;
    // İstemci anahtarı = planın kimliği: aynı plan ikinci kayıt açamaz (tek kullanımlık onaya ek koruma)
    const r = await addWasteEntry({ ...args, note: null, clientKey: ctx.opId });
    if (notOk(r)) return r;
    if (r.data.repeated) return fail(m.zaten);
    return { ok: true, message: m.girildi, undo: null };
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
    const m = sonucMetin(ctx.dil ?? "tr").giris;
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
    if (r.data.repeated) return fail(m.zaten);
    return { ok: true, message: m.yazildi, undo: null };
  },
};

// ---------------------------------------------------------------- Vardiya

type ShiftArgs = { branchId: string; monday: string; ref: string; name: string; changes: { date: string; text: string }[] };
const shiftUndo = z.object({ cells: z.array(z.string()).length(7) });

/**
 * Kişinin bütün haftası metin olarak yazılır (eylem kişinin yedi hücresini birden alır). `seen` kartın gördüğü hafta:
 * kayıt yalnız ondan farklı günlere dokunur, o günü arada başkası değiştirdiyse reddedilir (bulgu 46)
 */
async function writeWeek(args: ShiftArgs, cells: string[], seen: string[], dil: Dil = "tr"): Promise<ActionResult<{ written: number; removed: number; after: string[] }>> {
  const uid = refUserId(args.ref);
  const [u] = uid ? await getDb().select({ id: s.users.id, name: s.users.name }).from(s.users).where(eq(s.users.id, uid)).limit(1) : [];
  const name = u?.name ?? args.name;
  if (cells.some((t) => !parseShiftCell(t).ok)) return { ok: false, error: sonucMetin(dil).vardiya.hucreOkunamadi };
  const r = await saveShiftWeekAction({ branchId: args.branchId, week: args.monday, rows: [{ ref: args.ref, name, cells, seen }] });
  return notOk(r) ? r : { ok: true, data: { written: r.data.written, removed: r.data.removed, after: r.data.after.find((x) => x.ref === args.ref)?.cells ?? EMPTY_WEEK } };
}

const shiftCells: OpApplier<ShiftArgs, { cells: string[] }> = {
  async apply(args, before, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").vardiya;
    const days = weekDays(args.monday);
    const next = [...before.cells];
    for (const c of args.changes) next[days.indexOf(c.date)] = c.text;
    const r = await writeWeek(args, next, before.cells, ctx.dil);
    if (notOk(r)) return r;
    if (!r.data.written && !r.data.removed) return fail(m.zatenBoyle);
    return { ok: true, message: m.kaydedildi(r.data.removed ? m.hucreBosaltildi(r.data.written, r.data.removed) : m.hucre(r.data.written)), undo: { cells: r.data.after } };
  },
  async undo(args, before, data, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").vardiya;
    const { cells } = shiftUndo.parse(data);
    const now = (await personCells(args.branchId, args.monday, args.ref)).map((c) => formatShiftCell(c, "tr"));
    if (now.some((c, i) => c !== cells[i])) return fail(m.kisiDegismis);
    const r = await writeWeek(args, before.cells, cells, ctx.dil);
    return notOk(r) ? r : { ok: true, message: m.geriAlindi };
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
  dil: Dil = "tr",
): Promise<ActionResult<{ written: number; removed: number; after: Map<string, string[]> }>> {
  if (rows.some((r) => r.cells.some((t) => !parseShiftCell(t).ok))) return { ok: false, error: sonucMetin(dil).vardiya.hucreOkunamadi };
  if (rows.some((r) => refUserId(r.ref) === null && nameRef(r.name) !== r.ref)) return { ok: false, error: sonucMetin(dil).vardiya.adUyusmuyor };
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
  async apply(args, before, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").vardiya;
    const seen = new Map(before.rows.map((r) => [r.ref, r.cells]));
    const r = await writeRows(args.branchId, args.monday, args.rows.map((x) => ({ ...x, seen: seen.get(x.ref) ?? EMPTY_WEEK })), ctx.dil);
    if (notOk(r)) return r;
    if (!r.data.written && !r.data.removed) return fail(m.zatenBoyle);
    // Geri al'ın anlık görüntüsü kaydın kendi işleminden okunan hâl (araya başka yazım girmez); beklenenle karşılaştırma
    // her işlemdeki gibi doğrulamada (verify.ts)
    const now = (ref: string) => r.data.after.get(ref) ?? EMPTY_WEEK;
    const counts = r.data.removed ? m.hucreBosaltildi(r.data.written, r.data.removed) : m.hucre(r.data.written);
    return { ok: true, message: m.kaydedildiToplu(args.rows.length, counts), undo: { rows: args.rows.map((x) => ({ ref: x.ref, cells: now(x.ref) })) } };
  },
  async undo(args, before, data, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").vardiya;
    const { rows } = batchUndo.parse(data);
    const now = await weekTexts(args.branchId, args.monday);
    if (rows.some((x) => now(x.ref).some((c, i) => c !== x.cells[i]))) return fail(m.degismis);
    const was = new Map(before.rows.map((r) => [r.ref, r.cells]));
    const name = new Map(args.rows.map((r) => [r.ref, r.name]));
    // dil-sabit: işlem geçmişi satırı
    const r = await writeRows(args.branchId, args.monday, rows.map((x) => ({ ref: x.ref, name: name.get(x.ref) ?? "Kişi", cells: was.get(x.ref) ?? EMPTY_WEEK, seen: x.cells })), ctx.dil);
    if (notOk(r)) return r;
    // Yazım tutmamış ve hafta zaten kartın gördüğü gibi (doğrulama söyledi): geri yazılacak bir şey yok
    if (!r.data.written && !r.data.removed) return { ok: true, message: m.zatenEski };
    // Geri almanın da doğrulaması (kaydın işleminden): kartın gördüğü haftaya döndü mü
    const off = rows.filter((x) => (r.data.after.get(x.ref) ?? EMPTY_WEEK).some((c, i) => c !== (was.get(x.ref) ?? EMPTY_WEEK)[i]));
    return {
      ok: true,
      message: off.length ? m.geriUyusmuyor(off.length) : m.geriAlindiToplu(rows.length),
    };
  },
};

// ---------------------------------------------------------------- Liste

// ---------------------------------------------------------------- Personel (AS1-5)

type HireArgs = { branchId: string; name: string; kind: "full_time" | "part_time"; netSalary: number; extras: number; mealCard: boolean; dailyWage: number; startMonth: string };

/** İşe giriş: tek yeni maaş satırı (dar eylem hireStaff; saveStaff çağrılmaz). Geri alması ekrandan (silme) */
const staffHire: OpApplier<HireArgs, { sameName: number }> = {
  async apply(args, _before, ctx) {
    const { m, dil, monthLabel } = yazi(ctx.dil);
    const r = await hireStaff({ name: args.name, kind: args.kind, netSalary: args.netSalary, extras: args.extras, mealCard: args.mealCard, dailyWage: args.dailyWage, startMonth: args.startMonth, branchId: args.branchId });
    if (notOk(r)) return r;
    return { ok: true, message: dil === "tr" ? r.data.message : m.personel.basladi(args.name, monthLabel(args.startMonth)), undo: null, made: { id: r.data.id } };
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
  async undo(args, before, data, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").personel;
    const { now: found } = leaveUndo.parse(data);
    const now = await staffPayOf(args.id);
    if (!now) return fail(m.yok);
    if (now.row.endMonth !== (found === undefined ? args.endMonth : found)) return fail(m.sonAyDegismis);
    if (now.row.endMonth === before.endMonth) return { ok: true, message: m.sonAyZatenEski };
    // endStaff kapalı aya bakmaz (Maaşlar ekranının kuralı); Geri al kapalı ayı değiştirmez
    const closed = await leaveRefusal(now.row.endMonth, before.endMonth, ctx.dil);
    if (closed) return fail(closed);
    const r = await endStaff(args.id, before.endMonth);
    return notOk(r) ? r : { ok: true, message: m.sonAyGeri };
  },
};

type PayArgs = { id: number; name: string; branchId: string; month: string; onlyMonth: boolean; netSalary?: number; extras?: number; dailyWage?: number };
const payValues = z.object({ netSalary: z.number(), extras: z.number(), mealCard: z.boolean(), dailyWage: z.number() });
const payTimeline = z.object({ base: payValues, versions: z.array(payValues.extend({ fromMonth: z.string() })).max(240) });
/** Önceki ve yazılan çizelge; `now`: yalnız doğrulama tutmadığında, yazımdan sonra okunan çizelge (verify.ts) */
const payUndo = z.object({ before: payTimeline, after: payTimeline, now: payTimeline.optional() });

/** Ücret değişikliği: dar eylem setStaffPay (kartın gördüğü çizelgeyle); Geri al restoreStaffPay ile önceki çizelgeyi yazar */
const staffPay: OpApplier<PayArgs, { timeline: z.output<typeof payTimeline>; startMonth: string | null; endMonth: string | null }> = {
  async apply(args, before, ctx) {
    const { m, dil, monthLabel } = yazi(ctx.dil);
    const r = await setStaffPay({ id: args.id, month: args.month, onlyMonth: args.onlyMonth, netSalary: args.netSalary, extras: args.extras, dailyWage: args.dailyWage, seen: before.timeline });
    if (notOk(r)) return r;
    const message =
      dil === "tr"
        ? r.data.message
        : args.onlyMonth
          ? m.personel.ucretYalniz(args.name, monthLabel(args.month), monthLabel(shiftMonth(args.month, 1)))
          : m.personel.ucret(args.name, monthLabel(args.month));
    return { ok: true, message, undo: { before: r.data.before, after: r.data.after } };
  },
  async undo(args, _before, data, ctx) {
    const u = payUndo.parse(data);
    const r = await restoreStaffPay({ id: args.id, expected: u.now ?? u.after, restore: u.before });
    return notOk(r) ? r : { ok: true, message: ctx.dil === "en" ? sonucMetin.en.personel.ucretGeri(args.name) : r.data.message };
  },
};

// ---------------------------------------------------------------- Reçete önerisi (AS1-5)

type RecipeLine = { ingredientId: number; qty: number; qtyExpr: string | null; note: string | null };
type RecipeArgs = { userId: number; productId: number; label: string; ingredientId: number; qty: number; message: string | null; note: string | null; items: RecipeLine[] };
const recipeUndo = z.object({ requestId: z.number().int().positive() });

/** Reçete satırı önerisi: tek ürün, tek boy (proposeRecipeChanges); reçete değişmez, Onaylar'a düşer. Geri al öneriyi geri çeker */
const recipeProposal: OpApplier<RecipeArgs, { items: RecipeLine[]; note: string | null; maxId: number }> = {
  async apply(args, before, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").recete;
    const r = await proposeRecipeChanges({ message: args.message, changes: [{ productId: args.productId, note: args.note, items: args.items }] });
    if (notOk(r)) return r;
    if (!r.data.submitted) return fail(m.zatenBoyle);
    const id = await createdRecipeRequestId(args, before.maxId).catch(() => null);
    return { ok: true, message: m.dustu(args.label), undo: id ? { requestId: id } : null, ...(id ? { made: { id } } : {}) };
  },
  async undo(_args, _before, data, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").recete;
    const { requestId } = recipeUndo.parse(data);
    const now = await recipeRequestState(requestId);
    if (!now || now.status !== "pending") return fail(m.beklemiyor);
    if (now.version !== 1) return fail(m.guncellendi);
    const r = await withdrawRecipeChange(requestId);
    return notOk(r) ? r : { ok: true, message: m.geriCekildi };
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
  async apply(args, before, ctx) {
    const { m: { sayim: m }, dil, num } = yazi(ctx.dil);
    const r = await saveStockCounts(args.month, [{ ingredientId: args.ingredientId, qty: args.qty, base: before.qty }], args.branchId);
    if (notOk(r)) return r;
    if (!r.data.saved) return fail(m.yazilmadi);
    return { ok: true, message: m.kaydedildi(args.name, miktarBirimi(num(args.qty, 3), args.unit, dil)), undo: before.qty === null ? null : {} };
  },
  async undo(args, before, data, ctx) {
    const m = sonucMetin(ctx.dil ?? "tr").sayim;
    const { qty: found } = countUndo.parse(data ?? {});
    if (before.qty === null) return fail(m.ilkGeriAlinmaz);
    const now = await countedQty(args.branchId, args.month, args.ingredientId);
    const written = found === undefined ? args.qty : found;
    if ((now?.qty ?? null) !== written) return fail(m.degismis);
    if (now?.qty === before.qty) return { ok: true, message: m.zatenEski };
    const r = await saveStockCounts(args.month, [{ ingredientId: args.ingredientId, qty: before.qty, base: written }], args.branchId);
    return notOk(r) ? r : { ok: true, message: m.geriAlindi(args.name) };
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
  async apply(args, before, ctx) {
    const { m: { ayar: m }, dil, monthLabel } = yazi(ctx.dil);
    const r = await saveSettings({ [args.key]: args.value }, { mode: args.onlyMonth ? "only" : "from", month: args.month });
    if (notOk(r)) return r;
    if (!r.data.changes.length || !r.data.undo.length) return fail(m.zaten);
    // Eylemin metni işlem geçmişinindir ve Türkçedir; İngilizcede aynı değişiklik kartın kendi değerlerinden yazılır
    const key = args.key as VersionKey;
    const eski = valueAt(before.versions.map((v) => ({ key, branchId: "", ...v })), before.base, args.month);
    const degisen =
      dil === "tr"
        ? r.data.changes.join(", ")
        : (args.onlyMonth ? m.degerYalniz : m.deger)(cozHata(VERSION_KEY_INFO[key].label, dil), versionValueText(key, eski, dil), versionValueText(key, args.value, dil), monthLabel(args.month));
    return { ok: true, message: m.degisti(degisen), undo: { snapshots: r.data.undo } };
  },
  async undo(_args, _before, data, ctx) {
    const { snapshots } = settingUndo.parse(data);
    const r = await restoreSettingChanges(snapshots as Parameters<typeof restoreSettingChanges>[0]);
    return notOk(r) ? r : { ok: true, message: ctx.dil === "en" ? sonucMetin.en.ayar.geriAlindi : `${r.data.changes.join(", ")}.` };
  },
};

// ---------------------------------------------------------------- Var olan hatırlatıcı (T24)

/** `after`: yazımdan sonra okunan hâl. Geri al yalnız kayıt hâlâ öyleyse yazar; okunamadıysa kartın değerlerine bakılır */
const hatirlaticiGeri = z.object({ after: hatirlaticiHali.nullable().optional() });

/** saveReminder'ın alanları (kart ve geri alma aynı biçimde yazar); şube, muhtasar rolü ve ay sonu gönderilmez: değişmez */
const kayitAlanlari = (h: HatirlaticiHali) => ({ title: h.title, kind: h.kind, amount: h.amount, dueDate: h.dueDate, repeat: h.repeat, remindDaysBefore: h.remindDaysBefore, note: h.note, active: h.active });
/** restoreReminder'ın görüntüsü; üçüncü bağımsız değişken (silinecek kopya) hiç verilmez */
const geriGoruntu = (h: HatirlaticiHali): Parameters<typeof restoreReminder>[1] => ({ dueDate: h.dueDate, anchorDate: h.anchorDate, active: h.active, lastDoneAt: h.lastDoneAt, amount: h.amount, note: h.note });

type ReminderEditArgs = { reminderId: number; title: string; values: Pick<HatirlaticiHali, "title" | "kind" | "amount" | "dueDate" | "repeat" | "remindDaysBefore" | "note"> };

const reminderEdit: OpApplier<ReminderEditArgs, HatirlaticiHali> = {
  async apply(args, before, ctx) {
    const r = await saveReminder({ id: args.reminderId, ...kayitAlanlari({ ...before, ...args.values, active: true }), gorulen: kayitAlanlari(before) });
    if (notOk(r)) return r;
    return { ok: true, message: odemeKartMetin(ctx.dil ?? "tr").sonuc.duzenlendi, undo: { after: await hatirlaticiOku(args.reminderId).catch(() => null) } };
  },
  async undo(args, before, data, ctx) {
    const m = odemeKartMetin(ctx.dil ?? "tr").sonuc;
    const { after } = hatirlaticiGeri.parse(data);
    const now = await hatirlaticiOku(args.reminderId);
    if (!now || !(after ? ayniHatirlatici(now, after) : ayniHatirlatici(now, { ...before, ...args.values }, ["anchorDate"]))) return fail(m.hatirlaticiDegismis);
    const r = await saveReminder({ id: args.reminderId, ...kayitAlanlari(before), gorulen: kayitAlanlari(now) });
    if (notOk(r)) return r;
    // Gün geri yazılınca tekrarın bağlandığı gün de o tarihe döner; eskisi başkaysa (her ayın son günü: 31) ayrıca yazılır
    const geri = await hatirlaticiOku(args.reminderId).catch(() => null);
    if (!geri || geri.anchorDate !== before.anchorDate) {
      const a = await restoreReminder(args.reminderId, geriGoruntu(before));
      if (notOk(a)) return { ok: true, message: m.duzenleGeriEksik(cozHata(a.error, ctx.dil ?? "tr")) };
    }
    return { ok: true, message: m.duzenleGeri };
  },
};

type ReminderPostponeArgs = { reminderId: number; title: string; by: "week" | "month"; target: string; next: string | null };
/** `kopya`: tekrarlıda ertelenen dönemin ayrı hatırlatıcısı ve yazımdan sonraki hâli */
const ertelemeGeri = hatirlaticiGeri.extend({ createdId: z.number().int().positive().nullable(), kopya: hatirlaticiHali.nullable().optional() });

const reminderPostpone: OpApplier<ReminderPostponeArgs, HatirlaticiHali> = {
  async apply(args, before, ctx) {
    const { tarih } = yazi(ctx.dil);
    const m = odemeKartMetin(ctx.dil ?? "tr").sonuc;
    const r = await postponeReminder(args.reminderId, args.by, kayitAlanlari(before));
    if (notOk(r)) return r;
    const { createdId, dueDate, next } = r.data;
    const [after, kopya] = await Promise.all([hatirlaticiOku(args.reminderId).catch(() => null), createdId === null ? null : hatirlaticiOku(createdId).catch(() => null)]);
    return { ok: true, message: next ? m.ertelendiSeri(tarih(dueDate), tarih(next)) : m.ertelendi(tarih(dueDate)), undo: { after, createdId, kopya } };
  },
  async undo(args, before, data, ctx) {
    const { tarih } = yazi(ctx.dil);
    const m = odemeKartMetin(ctx.dil ?? "tr").sonuc;
    const { after, createdId, kopya } = ertelemeGeri.parse(data);
    const [now, kopyaNow] = await Promise.all([hatirlaticiOku(args.reminderId), createdId === null ? null : hatirlaticiOku(createdId)]);
    const bizim = now !== null && (after ? ayniHatirlatici(now, after) : now.active && now.dueDate === (args.next ?? args.target));
    // Kopya ödendiyse, kapandıysa ya da değiştiyse dönem artık başka yerde: seri geri alınırsa aynı ödeme yeniden beklenirdi
    const kopyaBizim = createdId === null || (kopyaNow !== null && kopyaNow.active && kopyaNow.lastDoneAt === null && (kopya ? ayniHatirlatici(kopyaNow, kopya) : kopyaNow.dueDate === args.target));
    if (!bizim || !kopyaBizim) return fail(m.hatirlaticiDegismis);
    // Önce seri, sonra kopya: ikincisi olmazsa ödeme iki kez görünür, hiç görünmemesi olmaz. Kopya silinmez, kapatılır
    const r = await restoreReminder(args.reminderId, geriGoruntu(before));
    if (notOk(r)) return r;
    if (createdId === null) return { ok: true, message: m.erteleGeri };
    const k = await setReminderActive(createdId, false);
    if (notOk(k)) return { ok: true, message: m.erteleGeriEksik(tarih(args.target), cozHata(k.error, ctx.dil ?? "tr")) };
    // setReminderActive işlem geçmişine yazmaz: uyarlayıcı kendi satırını yazar
    await logActivity(ctx.me, "Asistan: ertelenen kopya kapatıldı", `${args.title} · ${bicim("tr").tarih(args.target)}`);
    return { ok: true, message: m.erteleGeriSeri };
  },
};

const reminderClose: OpApplier<{ reminderId: number; title: string }, HatirlaticiHali> = {
  async apply(args, _before, ctx) {
    const r = await setReminderActive(args.reminderId, false);
    if (notOk(r)) return r;
    // setReminderActive işlem geçmişine yazmaz: uyarlayıcı kendi satırını yazar
    await logActivity(ctx.me, "Asistan: hatırlatıcı kapatıldı", args.title);
    return { ok: true, message: odemeKartMetin(ctx.dil ?? "tr").sonuc.kapatildi, undo: { after: await hatirlaticiOku(args.reminderId).catch(() => null) } };
  },
  async undo(args, before, data, ctx) {
    const m = odemeKartMetin(ctx.dil ?? "tr").sonuc;
    const { after } = hatirlaticiGeri.parse(data);
    const now = await hatirlaticiOku(args.reminderId);
    if (!now || !ayniHatirlatici(now, after ?? { ...before, active: false })) return fail(m.hatirlaticiDegismis);
    // setReminderActive(…, true) değil: o, gecikmiş dönemi bugünden sonraya atar ve ödenmemiş dönem kaybolurdu
    const r = await restoreReminder(args.reminderId, geriGoruntu(before));
    return notOk(r) ? r : { ok: true, message: m.kapatGeri };
  },
};

type FixedReminderArgs = { fixedExpenseId: number; title: string; dueDate: string; branchId: string | null };

const fixedReminder: OpApplier<FixedReminderArgs, unknown> = {
  async apply(args, _before, ctx) {
    // Son değişken: aynı ödemenin açık hatırlatıcısı bu arada açıldıysa ikincisi açılmaz
    const r = await addFixedExpenseReminder(args.fixedExpenseId, args.dueDate, true);
    if (notOk(r)) return r;
    return { ok: true, message: sonucMetin(ctx.dil ?? "tr").hatirlatici.eklendi, undo: { reminderId: r.data.id, after: await hatirlaticiOku(r.data.id).catch(() => null) } };
  },
  async undo(args, _before, data, ctx) {
    return eklenenHatirlaticiyiKapat(args, data, ctx);
  },
};

// ---------------------------------------------------------------- Var olan fatura (T24)

type VadeBefore = Pick<FaturaHali, "date" | "payable" | "dueDate" | "unpaid">;
/** `after`: yazımdan sonra okunan fatura (doğrulama yeniler) */
const faturaGeri = z.object({ after: faturaHali.nullable().optional() });

/**
 * Vadenin geri alınması: fatura hâlâ ödenmemişse ve vadesi bizim yazdığımızsa eski vade. Yazılı vadesi olmayan faturada
 * (yalnız tahmin vardı) geri almak vadeyi boşaltmak olurdu: kart o durumda Geri al göstermez, burada da yazılmaz
 */
async function vadeGeriAl(args: { invoiceId: number; dueDate: string }, before: VadeBefore, data: unknown, dil: Dil | undefined): Promise<UndoResult> {
  const { tarih } = yazi(dil);
  const { sonuc: m, vade } = odemeKartMetin(dil ?? "tr");
  if (before.dueDate === null) return fail(vade.geriElle);
  const { after } = faturaGeri.parse(data);
  const now = await faturaOku(args.invoiceId);
  if (!now?.unpaid || now.dueDate !== (after ? after.dueDate : args.dueDate)) return fail(m.vadeDegismis);
  const r = await setInvoiceDueDate(args.invoiceId, before.dueDate, { dueDate: now.dueDate });
  return notOk(r) ? r : { ok: true, message: m.vadeGeri(tarih(before.dueDate)) };
}

/** Yazılı vadesi olmayan faturada geri al görüntüsü saklanmaz (düğme çıkmaz) */
const vadeGoruntu = async (invoiceId: number, before: VadeBefore) => (before.dueDate === null ? null : { after: await faturaOku(invoiceId).catch(() => null) });

const invoicePostpone: OpApplier<{ invoiceId: number; by: "week" | "month"; dueDate: string }, VadeBefore> = {
  async apply(args, before, ctx) {
    const { tarih } = yazi(ctx.dil);
    const r = await postponeInvoice(args.invoiceId, args.by, { dueDate: before.dueDate });
    if (notOk(r)) return r;
    return { ok: true, message: odemeKartMetin(ctx.dil ?? "tr").sonuc.vadeYazildi(tarih(r.data.dueDate)), undo: await vadeGoruntu(args.invoiceId, before) };
  },
  async undo(args, before, data, ctx) {
    return vadeGeriAl(args, before, data, ctx.dil);
  },
};

const invoiceDue: OpApplier<{ invoiceId: number; dueDate: string }, VadeBefore> = {
  async apply(args, before, ctx) {
    const { tarih } = yazi(ctx.dil);
    const r = await setInvoiceDueDate(args.invoiceId, args.dueDate, { dueDate: before.dueDate });
    if (notOk(r)) return r;
    return { ok: true, message: odemeKartMetin(ctx.dil ?? "tr").sonuc.vadeYazildi(tarih(args.dueDate)), undo: await vadeGoruntu(args.invoiceId, before) };
  },
  async undo(args, before, data, ctx) {
    return vadeGeriAl(args, before, data, ctx.dil);
  },
};

/** `fiyat`: kategori değişince hammadde fiyatı da yazılabilir (kart uyardı; Geri al fiyatı geri getirmez) */
type KategoriBefore = Pick<FaturaHali, "category" | "needsReview"> & { fiyat?: true };

const invoiceCategory: OpApplier<{ invoiceId: number; supplier: string; category: string }, KategoriBefore> = {
  async apply(args, before, ctx) {
    const m = odemeKartMetin(ctx.dil ?? "tr").sonuc;
    const r = await setInvoiceCategory([{ id: args.invoiceId, category: args.category }]);
    if (notOk(r)) {
      // Bağlı faturasız alım reddinde eylem alımın açıklamasını da yazar: kartın iletisi onu günüyle anar (kategoriReddi)
      const bagli = await kategoriReddi(args.invoiceId, args.category, ctx.dil ?? "tr").catch(() => null);
      return bagli ? fail(bagli) : r;
    }
    if (!r.data.changed) return fail(m.kategoriOlmadi);
    const kontrolde = before.needsReview ? m.kategoriKaldi : m.kategoriKontrolde;
    return { ok: true, message: r.data.stockOnly.includes(args.invoiceId) ? kontrolde : m.kategoriDegisti, undo: { after: await faturaOku(args.invoiceId).catch(() => null) } };
  },
  async undo(args, before, data, ctx) {
    const m = odemeKartMetin(ctx.dil ?? "tr").sonuc;
    const { after } = faturaGeri.parse(data);
    const now = await faturaOku(args.invoiceId);
    // Kontrolü de geri alma yazar: karttan sonra "Kalsın" denmiş ya da yeniden kontrole alınmış faturaya dokunulmaz
    if (!now || now.category !== (after ? after.category : args.category) || (after && now.needsReview !== after.needsReview)) return fail(m.kontrolDegismis);
    const r = await setInvoiceCategory([{ id: args.invoiceId, category: before.category }]);
    if (notOk(r)) return r;
    // Kategori yazımı "kontrol bekliyor"u hep kaldırır: kart açılırken bekliyorduysa yeniden bekler
    const k = before.needsReview ? await confirmInvoices([args.invoiceId], true) : null;
    if (k && notOk(k)) return { ok: true, message: m.kategoriGeriEksik(cozHata(k.error, ctx.dil ?? "tr")) };
    // "Mal alışı sayılmasın" kararı kategori değişirken düştü: eski kategorisine dönen fatura eylemde yeniden kontrole alınır
    const ileti = !k && r.data.stockOnly.includes(args.invoiceId) ? m.kategoriGeriKararsiz : m.kategoriGeri;
    return { ok: true, message: before.fiyat ? `${ileti} ${m.fiyatKaldi}` : ileti };
  },
};

const invoiceCheck: OpApplier<{ invoiceId: number; supplier: string }, KategoriBefore> = {
  async apply(args, _before, ctx) {
    const { sonuc: m, kontrol } = odemeKartMetin(ctx.dil ?? "tr");
    const r = await confirmInvoices([args.invoiceId]);
    if (notOk(r)) return r;
    if (r.data.kept.includes(args.invoiceId)) return fail(kontrol.kalir);
    if (!r.data.changed) return fail(m.kontrolZaten);
    return { ok: true, message: m.kontrolEdildi, undo: { after: await faturaOku(args.invoiceId).catch(() => null) } };
  },
  async undo(args, before, data, ctx) {
    const m = odemeKartMetin(ctx.dil ?? "tr").sonuc;
    const { after } = faturaGeri.parse(data);
    const now = await faturaOku(args.invoiceId);
    if (!now || now.needsReview !== (after?.needsReview ?? false) || now.category !== before.category) return fail(m.kontrolDegismis);
    // Doğrulama "hâlâ bekliyor" okuduysa ve öyleyse geri yazılacak bir şey yok
    if (now.needsReview) return { ok: true, message: m.kontrolGeri };
    // Eylem faturayı yeniden kontrole alırken "mal alışı sayılmasın" kararını da kaldırır: ileti söyler
    const kararli = await acceptedStockOnly(getDb()).then((x) => x.has(args.invoiceId), () => false);
    const r = await confirmInvoices([args.invoiceId], true);
    if (notOk(r)) return r;
    if (!r.data.changed) return fail(m.kontrolDegismis);
    // Eylemin geri alma dalı işlem geçmişine yazmaz: uyarlayıcı kendi satırını yazar
    await logActivity(ctx.me, "Asistan: fatura yeniden kontrol bekliyor", args.supplier);
    return { ok: true, message: kararli ? m.kontrolGeriKararsiz : m.kontrolGeri };
  },
};

// ---------------------------------------------------------------- Faturası beklenen kasadan alım (T24)

const cashOutExpense: OpApplier<{ cashOutId: number; categoryId: number; expenseDay: string }, unknown> = {
  async apply(args, _before, ctx) {
    // Eylem kapalı aya bakmaz: ay kartla düğme arasında kapandıysa yazılan harcama hiçbir hesaba girmezdi
    const kapali = await kapaliAyaGider(args.expenseDay, ctx.dil ?? "tr");
    if (kapali) return fail(kapali);
    const r = await writeCashOutInvoiceExpense({ id: args.cashOutId, categoryId: args.categoryId });
    if (notOk(r)) return r;
    return { ok: true, message: odemeKartMetin(ctx.dil ?? "tr").sonuc.gidereYazildi, undo: null, made: { id: r.data.expenseId } };
  },
};

type AlimBefore = NonNullable<Awaited<ReturnType<typeof kasaSatiri>>>;
/** `isaret`: yalnız doğrulama tutmadığında, yazımdan sonra okunan işaret */
const alimGeri = z.object({ isaret: z.enum(["yok", "cikarildi", "faturali"]).optional() });

const cashOutDismiss: OpApplier<{ cashOutId: number }, AlimBefore> = {
  async apply(args, _before, ctx) {
    const m = odemeKartMetin(ctx.dil ?? "tr");
    // Eylem iki kez sayılan satırı da kabul eder ("Ayrı alım"): kart yalnız bekleyen satırı çıkarır
    if (!(await bekleyenAlim(args.cashOutId))) return fail(m.kasa.beklemiyor);
    const r = await dismissCashOutInvoices({ ids: [args.cashOutId] });
    if (notOk(r)) return r;
    if (!r.data.ids.includes(args.cashOutId)) return fail(m.kasa.beklemiyor);
    return { ok: true, message: m.sonuc.listedenCikti, undo: {} };
  },
  async undo(args, before, data, ctx) {
    const m = odemeKartMetin(ctx.dil ?? "tr").sonuc;
    const { isaret } = alimGeri.parse(data);
    const now = await alimIsareti(args.cashOutId);
    if (now === "yok" && isaret === "yok") return { ok: true, message: m.listeyeDondu };
    // Faturasına bağlanmış satırın işareti kaldırılmaz: bağ kesilir, alım iki kez sayılırdı
    if (now !== "cikarildi") return fail(m.listeDegismis);
    // Satır silindiyse, düzeltildiyse ya da Aylık harcamalar'a yazıldıysa dönecek alım kartın gösterdiği değildir
    const [satir, gider] = await Promise.all([kasaSatiri(args.cashOutId), alimGideri(args.cashOutId)]);
    if (!satir || gider || (Object.keys(satir) as (keyof AlimBefore)[]).some((k) => satir[k] !== before[k])) return fail(m.listeDegismis);
    const r = await dismissCashOutInvoices({ ids: [args.cashOutId], undo: true });
    if (notOk(r)) return r;
    // Faturası bu arada gelen alım listeye dönmez: ileti "yeniden bekliyor" demez
    const bekliyor = await bekleyenAlim(args.cashOutId).then(Boolean, () => true);
    // Eylemin geri alma dalı işlem geçmişine yazmaz: uyarlayıcı kendi satırını yazar
    const { tarih, tl } = bicim("tr");
    await logActivity(ctx.me, bekliyor ? "Asistan: kasadan alım yeniden faturasını bekliyor" : "Asistan: kasadan alımın çıkarılması geri alındı", [tarih(before.date), before.store, tl(before.amount, 2)].filter(Boolean).join(" · "));
    return { ok: true, message: bekliyor ? m.listeyeDondu : m.listeyeDonmedi };
  },
};

// ---------------------------------------------------------------- Tedarikçinin hesabı (T24 2. bölüm)

type BorcArgs = { cardId: number; amount: number; date: string; description: string; costMode: "fatura" | "gider"; categoryId: number | null; branchId: string | null; dueDate: string | null; note: string | null };

const supplierDebt: OpApplier<BorcArgs, { ayni: number }> = {
  async apply(args, before, ctx) {
    const { tl, tarih } = yazi(ctx.dil);
    const { borc, sonuc } = cariKartMetin(ctx.dil ?? "tr");
    const r = await saveSupplierDebt({
      target: { cardId: args.cardId },
      id: null,
      date: args.date,
      amount: args.amount,
      description: args.description,
      costMode: args.costMode,
      categoryId: args.categoryId,
      adoptExpenseId: null,
      dueDate: args.dueDate,
      note: args.note,
      photoId: null,
      applyCredit: false,
      paid: null,
      confirmPast: [],
      // Giderin şubesi hep açıkça yazılır: gönderim anında seçili olan şube değil, kartın gösterdiği
      expenseBranch: args.costMode === "gider" ? (args.branchId ?? EXPENSE_SHARED) : null,
      kasaChoice: null,
      ayniAlim: before.ayni,
    });
    if (notOk(r)) return r;
    // ok: true her zaman kayıt değildir: eylem sorarsa (kasadaki satır, geçmiş ay) hiçbir şey yazılmamıştır
    if (r.data.needs === "kasa") return fail(borc.kasada(r.data.lines.slice(0, 6).map((l) => `${tarih(l.date)}, ${tl(l.amount, 2)}`).join("; ")));
    if (r.data.needs === "past") return fail(borc.gecmisAy);
    if (r.data.needs !== null || !r.data.created) return fail(sonuc.borcOlmadi);
    return { ok: true, message: sonuc.borcYazildi(tl(args.amount, 2)), undo: null, made: { id: r.data.id } };
  },
};

type OdenenAlimBefore = { kalan: number; hesaptan: number; sekil: CariMethod };

const debtPaid: OpApplier<{ debtId: number }, OdenenAlimBefore> = {
  async apply(args, before, ctx) {
    const { tl } = yazi(ctx.dil);
    const m = cariKartMetin(ctx.dil ?? "tr").sonuc;
    const r = await payDebt(args.debtId, { kalan: before.kalan, hesaptan: before.hesaptan, sekil: before.sekil });
    if (notOk(r)) return r;
    const { credited, paymentId, amount } = r.data;
    const kayit = tl(amount - credited, 2);
    const message = paymentId === null ? m.odendiHesaptan(tl(credited, 2)) : credited > EPS ? m.odendiKarisik(tl(credited, 2), kayit) : m.odendi(kayit);
    return { ok: true, message, undo: null, ...(paymentId === null ? {} : { made: { id: paymentId } }) };
  },
};

type AlimVadeBefore = Pick<CariAlimHali, "date" | "amount" | "description" | "invoiceId" | "dueDate" | "kalan">;
/** `after`: yazımdan sonra okunan vade (doğrulama yeniler) */
const alimVadeGeri = z.object({ after: z.string().nullable().optional() });

/** Yazılı vadesi olmayan alımda geri al görüntüsü saklanmaz: düğme çıkmaz (vadeyi boşaltmak olurdu) */
const alimVadeGoruntu = (before: AlimVadeBefore, dueDate: string) => (before.dueDate === null ? null : { after: dueDate });

/** Alım hâlâ açık ve kartın gördüğü gibiyse, vadesi de bizim yazdığımızsa eski vade */
async function alimVadeGeriAl(args: { debtId: number; dueDate: string }, before: AlimVadeBefore, data: unknown, dil: Dil | undefined): Promise<UndoResult> {
  const { tarih } = yazi(dil);
  const { sonuc: m, vade } = cariKartMetin(dil ?? "tr");
  if (before.dueDate === null) return fail(vade.geriElle);
  const { after } = alimVadeGeri.parse(data);
  const now = await cariAlimOku(args.debtId);
  const ayni = now && (["date", "amount", "description", "invoiceId", "kalan"] as const).every((k) => now[k] === before[k]);
  if (!ayni || now.dueDate !== (after === undefined ? args.dueDate : after)) return fail(m.alimDegismis);
  const r = await setSupplierDebtDueDate(args.debtId, before.dueDate, { dueDate: now.dueDate });
  return notOk(r) ? r : { ok: true, message: m.vadeGeri(tarih(before.dueDate)) };
}

const debtPostpone: OpApplier<{ debtId: number; by: "week" | "month"; dueDate: string }, AlimVadeBefore> = {
  async apply(args, before, ctx) {
    const { tarih } = yazi(ctx.dil);
    const r = await postponeSupplierDebt(args.debtId, args.by, { dueDate: before.dueDate });
    if (notOk(r)) return r;
    return { ok: true, message: cariKartMetin(ctx.dil ?? "tr").sonuc.vadeYazildi(tarih(r.data.dueDate)), undo: alimVadeGoruntu(before, r.data.dueDate) };
  },
  async undo(args, before, data, ctx) {
    return alimVadeGeriAl(args, before, data, ctx.dil);
  },
};

const debtDue: OpApplier<{ debtId: number; dueDate: string }, AlimVadeBefore> = {
  async apply(args, before, ctx) {
    const { tarih } = yazi(ctx.dil);
    const r = await setSupplierDebtDueDate(args.debtId, args.dueDate, { dueDate: before.dueDate });
    if (notOk(r)) return r;
    return { ok: true, message: cariKartMetin(ctx.dil ?? "tr").sonuc.vadeYazildi(tarih(args.dueDate)), undo: alimVadeGoruntu(before, args.dueDate) };
  },
  async undo(args, before, data, ctx) {
    return alimVadeGeriAl(args, before, data, ctx.dil);
  },
};

const debtSnooze: OpApplier<{ debtId: number }, unknown> = {
  async apply(args, _before, ctx) {
    const { tarih } = yazi(ctx.dil);
    const r = await snoozeDebt({ debtId: args.debtId });
    return notOk(r) ? r : { ok: true, message: cariKartMetin(ctx.dil ?? "tr").sonuc.beklemede(tarih(r.data.until)), undo: null };
  },
};

const candidateDismiss: OpApplier<{ debtId: number; invoiceId: number }, { fatura: { invoiceNo: string | null; date: string } }> = {
  async apply(args, _before, ctx) {
    const r = await dismissLinkCandidate({ debtIds: [args.debtId], invoiceId: args.invoiceId });
    return notOk(r) ? r : { ok: true, message: cariKartMetin(ctx.dil ?? "tr").sonuc.ayrildi, undo: {} };
  },
  async undo(args, before, _data, ctx) {
    const m = cariKartMetin(ctx.dil ?? "tr").sonuc;
    const now = await cariAlimOku(args.debtId);
    // Faturasına bağlanmış alıma dokunulmaz; işareti ekrandan kalkmış aday zaten eski hâlindedir
    if (!now || now.invoiceId !== null) return fail(m.alimDegismis);
    if (!now.ayrilan.includes(args.invoiceId)) return { ok: true, message: m.ayrildiGeri };
    const r = await dismissLinkCandidate({ debtIds: [args.debtId], invoiceId: args.invoiceId, undo: true });
    if (notOk(r)) return r;
    // Eylemin geri alma dalı işlem geçmişine yazmaz: uyarlayıcı kendi satırını yazar
    const { tarih } = bicim("tr");
    await logActivity(ctx.me, "Asistan: fatura yeniden alımın adayı", [`${tarih(now.date)} günkü alım`, before.fatura.invoiceNo?.trim() || `${tarih(before.fatura.date)} günkü fatura`].join(" · "));
    return { ok: true, message: m.ayrildiGeri };
  },
};

const cashOutApart: OpApplier<{ cashOutId: number }, KasaSatiriHali> = {
  async apply(args, _before, ctx) {
    const m = cariKartMetin(ctx.dil ?? "tr");
    // Eylem satırın hâlâ beklediğine bakmaz (ödemeye bağlanmış satırı da listeye yazardı): kart bakar
    if (!bekleyenKasaSatirlari(await loadCariIndex()).some((l) => l.id === args.cashOutId)) return fail(m.kasa.kalmadi);
    const r = await dismissCashOut({ cashOutId: args.cashOutId });
    return notOk(r) ? r : { ok: true, message: m.sonuc.kasaAyri, undo: {} };
  },
  async undo(args, before, _data, ctx) {
    const m = cariKartMetin(ctx.dil ?? "tr").sonuc;
    const [ayri, bagli, satir] = await Promise.all([kasaSatiriAyri(args.cashOutId), kasaSatiriBagli(args.cashOutId), kasaSatiriOku(args.cashOutId)]);
    if (bagli || !satir || !ayniKasaSatiri(satir, before)) return fail(m.kasaDegismis);
    // İşareti ekrandan kalkmış satır zaten eski hâlindedir
    if (!ayri) return { ok: true, message: m.kasaGeri };
    const r = await dismissCashOut({ cashOutId: args.cashOutId, undo: true });
    if (notOk(r)) return r;
    // Eylemin geri alma dalı işlem geçmişine yazmaz: uyarlayıcı kendi satırını yazar
    const { tarih, tl } = bicim("tr");
    await logActivity(ctx.me, "Asistan: kasa satırı yeniden tedarikçi hesabına işlenmeyi bekliyor", [tarih(before.date), before.store, tl(before.amount, 2)].filter(Boolean).join(" · "));
    return { ok: true, message: m.kasaGeri };
  },
};

// ---------------------------------------------------------------- Ürün, hammadde ve fiyat önerisi (T25)

/** Kalemin kartın yazımından sonraki anı: sonradan başkasının kapattığı ürünü Geri al açmaz */
const kalemAni = z.object({ updatedAt: z.string().nullable() });

const keepSoldOut: OpApplier<{ siteMenuId: string }, { isActive: boolean }> = {
  async apply(args, before) {
    const r = await holdSoldOut({ siteMenuId: args.siteMenuId });
    if (notOk(r)) return r;
    // Zaten kapalı olan üründe geri alınacak bir şey yok; panelin kopyası hâlâ "satışta" diyorsa (sitenin yanıtı okunamadı)
    // Geri al hiçbir şey yazmadan "satışta" derdi
    const now = before.isActive ? await kalemDurumu(args.siteMenuId) : null;
    return { ok: true, message: r.data.message, undo: now && !now.isActive ? { updatedAt: now.updatedAt } : null };
  },
  async undo(args, _before, data, ctx) {
    const m = urunKartMetin(ctx.dil ?? "tr").sonuc;
    const now = await kalemDurumu(args.siteMenuId);
    if (now?.isActive) return { ok: true, message: m.yenidenSatista };
    // Sonradan açılıp personelce kapatılan ürünün işareti vardır, sitede elle değişenin anı başkadır: o kapatma kartın değildir
    const { updatedAt } = kalemAni.parse(data);
    if (!updatedAt) return fail(m.satisDegismis);
    const r = await setSoldOut({ siteMenuId: args.siteMenuId, soldOut: false, beklenen: { updatedAt, isaret: null } });
    if (notOk(r)) return r;
    if (r.data.degismis) return fail(m.satisDegismis);
    return r.data.changed ? { ok: true, message: r.data.message || m.yenidenSatista } : fail(r.data.message || m.satisDegismis);
  },
};

/** Kartın kendi kaydının anı: Geri al yalnız o kayıt hâlâ duruyorsa siler */
const kayitAni = z.object({ at: z.string().nullable() });

const priceAlertClose: OpApplier<{ productId: number }, unknown> = {
  async apply(args, _before, ctx) {
    const r = await acknowledgePriceAlert(args.productId);
    if (notOk(r)) return r;
    return { ok: true, message: urunKartMetin(ctx.dil ?? "tr").sonuc.zamKapandi, undo: { at: (await zamKaydi(args.productId))?.at ?? null } };
  },
  async undo(args, _before, data, ctx) {
    const m = urunKartMetin(ctx.dil ?? "tr").sonuc;
    const now = await zamKaydi(args.productId);
    if (!now) return { ok: true, message: m.zamAcildi };
    if (now.at !== kayitAni.parse(data).at) return fail(m.zamDegismis);
    const r = await acknowledgePriceAlert(args.productId, true);
    return notOk(r) ? r : { ok: true, message: m.zamAcildi };
  },
};

type UrunAcArgs = { name: string; size: "M" | "L" | "Tek"; categoryId: number; price: number; copyFromId: number | null; branchId: string };

const productAdd: OpApplier<UrunAcArgs, unknown> = {
  async apply(args, _before, ctx) {
    const { branchId, ...urun } = args;
    const r = await createProduct({ ...urun, branches: [branchId] });
    if (notOk(r)) return r;
    return { ok: true, message: urunKartMetin(ctx.dil ?? "tr").sonuc.urunAcildi(args.name), undo: null, made: { id: r.data.id } };
  },
};

/** Hammaddenin kartın yazımından sonraki anı: sonradan herhangi bir alanı değişen hammaddeye Geri al dokunmaz */
const hammaddeGoruntu = z.object({ updatedAt: z.string().nullable() });
const hammaddeAni = async (id: number) => ({ updatedAt: (await hammaddeKaydi(id))?.updatedAt.toISOString() ?? null });
/** Tahmini işareti fiyatındır: işaretlenen fiyat sonradan değiştiyse (faturanın fiyatı satırın anını değiştirmez) geri alınmaz */
const ayniFiyat = async (id: number, before: HammaddeHali) => {
  const r = await hammaddeKaydi(id);
  return r !== null && r.packagePrice === before.packagePrice && r.packageSize === before.packageSize;
};
const hammaddeBizim = async (id: number, data: unknown) => {
  const { updatedAt } = hammaddeGoruntu.parse(data);
  return updatedAt !== null && (await hammaddeAni(id)).updatedAt === updatedAt;
};

const ingredientEstimate: OpApplier<{ ingredientId: number; isEstimate: boolean }, HammaddeHali> = {
  async apply(args, _before, ctx) {
    const r = await setIngredientEstimate(args.ingredientId, args.isEstimate);
    if (notOk(r)) return r;
    return { ok: true, message: urunKartMetin(ctx.dil ?? "tr").sonuc.tahmini(args.isEstimate), undo: await hammaddeAni(args.ingredientId) };
  },
  async undo(args, before, data, ctx) {
    const m = urunKartMetin(ctx.dil ?? "tr").sonuc;
    if (!(await hammaddeBizim(args.ingredientId, data)) || !(await ayniFiyat(args.ingredientId, before))) return fail(m.hammaddeDegismis);
    const r = await setIngredientEstimate(args.ingredientId, before.isEstimate);
    return notOk(r) ? r : { ok: true, message: m.geriAlindi };
  },
};

const ingredientActive: OpApplier<{ ingredientId: number; active: boolean }, HammaddeHali> = {
  async apply(args, _before, ctx) {
    const r = await setIngredientActive(args.ingredientId, args.active);
    if (notOk(r)) return r;
    return { ok: true, message: urunKartMetin(ctx.dil ?? "tr").sonuc.aktif(args.active), undo: await hammaddeAni(args.ingredientId) };
  },
  async undo(args, before, data, ctx) {
    const m = urunKartMetin(ctx.dil ?? "tr").sonuc;
    if (!(await hammaddeBizim(args.ingredientId, data))) return fail(m.hammaddeDegismis);
    const r = await setIngredientActive(args.ingredientId, before.active);
    return notOk(r) ? r : { ok: true, message: m.geriAlindi };
  },
};

type BilgiAlanlari = Pick<HammaddeHali, "name" | "category" | "supplier" | "packageDesc" | "countGroup" | "note">;

/**
 * Hammaddenin yalnız `yeni` alanlarını yazar: eylem satırı bütün hâlinde yazdığı için öbür alanlar kayıttaki değerleriyle
 * gider. `gorulen`: satır o andan sonra değiştiyse eylem kilit altında reddeder, arada yazılan fiyat ezilmez
 */
async function bilgiYaz(id: number, yeni: Partial<BilgiAlanlari>, gorulen: string): Promise<ActionResult<unknown> | null> {
  const r = await hammaddeKaydi(id);
  if (!r || r.updatedAt.toISOString() !== gorulen) return null;
  return saveIngredient({
    id,
    name: r.name,
    category: r.category,
    supplier: r.supplier,
    packageDesc: r.packageDesc,
    packagePrice: r.packagePrice,
    packageSize: r.packageSize,
    base: { packagePrice: r.packagePrice, packageSize: r.packageSize },
    unit: r.unit,
    vatRate: r.vatRate,
    note: r.note,
    isEstimate: r.isEstimate,
    priceSource: r.priceSource,
    countUnit: r.countUnit,
    countGroup: r.countGroup,
    active: r.active,
    gorulen,
    ...yeni,
  });
}

const ingredientEdit: OpApplier<{ ingredientId: number; yeni: Partial<BilgiAlanlari> }, HammaddeHali> = {
  async apply(args, before, ctx) {
    const m = urunKartMetin(ctx.dil ?? "tr");
    const r = await bilgiYaz(args.ingredientId, args.yeni, before.updatedAt);
    if (!r) return fail(m.hammadde.degisti);
    if (notOk(r)) return r;
    return { ok: true, message: m.sonuc.bilgi, undo: await hammaddeAni(args.ingredientId) };
  },
  async undo(args, before, data, ctx) {
    const m = urunKartMetin(ctx.dil ?? "tr").sonuc;
    const { updatedAt } = hammaddeGoruntu.parse(data);
    const eski = Object.fromEntries((Object.keys(args.yeni) as (keyof BilgiAlanlari)[]).map((k) => [k, before[k]])) as Partial<BilgiAlanlari>;
    const r = updatedAt === null ? null : await bilgiYaz(args.ingredientId, eski, updatedAt);
    if (!r) return fail(m.hammaddeDegismis);
    return notOk(r) ? r : { ok: true, message: m.geriAlindi };
  },
};

type HammaddeAcArgs = Omit<Parameters<typeof saveIngredient>[0], "id" | "priceSource" | "note" | "active" | "gorulen" | "base">;

const ingredientAdd: OpApplier<HammaddeAcArgs, unknown> = {
  async apply(args, _before, ctx) {
    const r = await saveIngredient({ ...args, id: null, priceSource: "manual", note: null, active: true });
    if (notOk(r)) return r;
    return { ok: true, message: urunKartMetin(ctx.dil ?? "tr").sonuc.hammaddeAcildi(args.name), undo: null, made: { id: r.data.id } };
  },
};

type KararArgs = { holdId: number; ingredientId: number };

const kararAni = async (holdId: number) => ({ at: (await oneriKaydi(holdId))?.decidedAt ?? null });

/** Kararı geri alır: yalnız karar kartın kendi kararıysa; fiyat ve yeni fatura denetimleri eylemindir (undoPriceHold) */
async function kararGeri(args: KararArgs, data: unknown, dil: Dil | undefined): Promise<UndoResult> {
  const m = urunKartMetin(dil ?? "tr").sonuc;
  const now = await oneriKaydi(args.holdId);
  if (now?.status === "pending") return { ok: true, message: m.kararGeri };
  if (!now || now.decidedAt === null || now.decidedAt !== kayitAni.parse(data).at) return fail(m.kararDegismis);
  const r = await undoPriceHold(args.holdId);
  return notOk(r) ? r : { ok: true, message: m.kararGeri };
}

const holdApprove: OpApplier<KararArgs, unknown> = {
  async apply(args, _before, ctx) {
    const r = await approvePriceHold(args.holdId);
    return notOk(r) ? r : { ok: true, message: urunKartMetin(ctx.dil ?? "tr").sonuc.onaylandi(r.data.name), undo: await kararAni(args.holdId) };
  },
  async undo(args, _before, data, ctx) {
    return kararGeri(args, data, ctx.dil);
  },
};

const holdReject: OpApplier<KararArgs & { stopUpdates: boolean; note: string | null }, unknown> = {
  async apply(args, _before, ctx) {
    const r = await rejectPriceHold({ id: args.holdId, stopUpdates: args.stopUpdates, note: args.note });
    return notOk(r) ? r : { ok: true, message: urunKartMetin(ctx.dil ?? "tr").sonuc.reddedildi(r.data.name), undo: await kararAni(args.holdId) };
  },
  async undo(args, _before, data, ctx) {
    return kararGeri(args, data, ctx.dil);
  },
};

const holdReopen: OpApplier<KararArgs, unknown> = {
  async apply(args, _before, ctx) {
    const r = await undoPriceHold(args.holdId);
    return notOk(r) ? r : { ok: true, message: urunKartMetin(ctx.dil ?? "tr").sonuc.kararGeri, undo: null };
  },
};

const holdRead: OpApplier<KararArgs & { yeniden: boolean }, unknown> = {
  async apply(args, _before, ctx) {
    const r = await readHoldInvoice({ id: args.holdId, mode: args.yeniden ? "force" : "manual" });
    if (notOk(r)) return r;
    // ok: true başarı değil: okunuyor ya da okunamadı da böyle döner
    const m = urunKartMetin(ctx.dil ?? "tr").sonuc;
    if (r.data.status === "ok") return { ok: true, message: m.okundu, undo: null };
    return fail(r.data.status === "busy" ? m.okunuyor : m.okunamadi(r.data.message));
  },
};

const productIgnore: OpApplier<{ productKey: string; productName: string }, unknown> = {
  async apply(args, _before, ctx) {
    const r = await ignoreProduct({ productKey: args.productKey, productName: args.productName });
    return notOk(r) ? r : { ok: true, message: urunKartMetin(ctx.dil ?? "tr").sonuc.hammaddeDegil, undo: { at: await degilIsareti(args.productKey) } };
  },
  async undo(args, _before, data, ctx) {
    const m = urunKartMetin(ctx.dil ?? "tr").sonuc;
    const now = await degilIsareti(args.productKey);
    if (now === null) return { ok: true, message: m.bekleyende };
    if (now !== kayitAni.parse(data).at) return fail(m.isaretDegismis);
    const r = await unignoreProduct(args.productKey);
    return notOk(r) ? r : { ok: true, message: m.bekleyende };
  },
};

// ---------------------------------------------------------------- Nakit planı, ay kayıtları, sabit gider, yatırım (T25)

/*
 * Bu ailenin Geri al'ı yazılan değeri taşır (`yazilan`; doğrulama tutmadıysa okunan değer, verify.ts): eylem kilit altında
 * kaydı onunla karşılaştırır, sonradan değiştiyse yazmaz. Kartın gördüğü değer (`before`) onayda da eyleme verilir: iki kişi
 * aynı anda onaylarsa ikincisi reddedilir. Yeni açılan kaydın geri alması yoktur (silmek ekranın işi)
 */
const yazilan = <T extends z.ZodType>(sema: T) => z.object({ yazilan: sema });
const bakiyeGeri = yazilan(z.object({ balance: z.number().nullable(), balanceDate: z.string().nullable(), balanceBy: z.string().nullable() }));
const geriAlindi = (dil: Dil | undefined): UndoResult => ({ ok: true, message: giderKartMetin(dil ?? "tr").sonuc.geriAlindi });

const cashBalance: OpApplier<{ amount: number }, BakiyeHali> = {
  async apply(args, before, ctx) {
    const { dil, tl } = yazi(ctx.dil);
    const r = await saveCashBalance(args.amount, { gorulen: before });
    if (notOk(r)) return r;
    return { ok: true, message: giderKartMetin(dil).sonuc.bakiye(tl(args.amount, 2)), undo: before.balance === null ? null : { yazilan: { balance: args.amount, balanceDate: todayTR(), balanceBy: ctx.me.name } } };
  },
  async undo(_args, before, data, ctx) {
    const r = await saveCashBalance(before.balance, { gorulen: bakiyeGeri.parse(data).yazilan, eski: before });
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

const cashEstimate: OpApplier<{ excluded: string[]; katilsin: boolean }, { excluded: string[] }> = {
  async apply(args, before, ctx) {
    const r = await saveCashPlanExcluded(args.excluded, before.excluded);
    return notOk(r) ? r : { ok: true, message: giderKartMetin(ctx.dil ?? "tr").sonuc.kalem(args.katilsin), undo: { yazilan: args.excluded } };
  },
  async undo(_args, before, data, ctx) {
    const r = await saveCashPlanExcluded(before.excluded, yazilan(z.array(z.string())).parse(data).yazilan);
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

const channelMonth: OpApplier<Hakedis & Pick<Parameters<typeof saveChannelMonth>[0], "channel" | "month">, Hakedis> = {
  async apply(args, before, ctx) {
    const deger = zHakedis.parse(args);
    const r = await saveChannelMonth({ channel: args.channel, month: args.month, ...deger }, before);
    if (notOk(r)) return r;
    const vardi = before.received !== null || before.sales !== null || before.note !== null;
    return { ok: true, message: giderKartMetin(ctx.dil ?? "tr").sonuc.hakedis, undo: vardi ? { yazilan: deger } : null };
  },
  async undo(args, before, data, ctx) {
    const r = await saveChannelMonth({ channel: args.channel, month: args.month, ...before }, yazilan(zHakedis).parse(data).yazilan);
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

const pnlCell: OpApplier<{ month: string; rowKey: string; amount: number; note: string | null }, Hucre> = {
  async apply(args, before, ctx) {
    const r = await setPnlCell(args.month, args.rowKey, args.amount, args.note, before);
    return notOk(r) ? r : { ok: true, message: giderKartMetin(ctx.dil ?? "tr").sonuc.hucre, undo: before.amount === null ? null : { yazilan: { amount: args.amount, note: args.note } } };
  },
  async undo(args, before, data, ctx) {
    const r = await setPnlCell(args.month, args.rowKey, before.amount, before.note, yazilan(z.object({ amount: z.number().nullable(), note: z.string().nullable() })).parse(data).yazilan);
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

const monthNote: OpApplier<{ month: string; branchId: string; note: string }, { note: string | null }> = {
  async apply(args, before, ctx) {
    const r = await setMonthNote(args.month, args.note, args.branchId, before);
    return notOk(r) ? r : { ok: true, message: giderKartMetin(ctx.dil ?? "tr").sonuc.ayNotu, undo: { yazilan: args.note } };
  },
  async undo(args, before, data, ctx) {
    const r = await setMonthNote(args.month, before.note, args.branchId, { note: yazilan(z.string().nullable()).parse(data).yazilan });
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

type GiderArgs = Pick<Parameters<typeof saveFixedExpense>[0], "id" | "name" | "section" | "period" | "amount" | "note"> & { month: string; branchId: string | null };

const giderGeri = z.object({ yazilan: zGiderKaydi, ...geriHatirlaticilar });

/** Yalnız kartın gösterdiği alanlar gönderilir: KDV, stopaj, kira ve grup seçimleri verilmediği için değişmez */
const fixedExpense: OpApplier<GiderArgs, { kayit: GiderKaydi | null }> = {
  async apply(args, before, ctx) {
    const m = giderKartMetin(ctx.dil ?? "tr").sonuc;
    const { month, branchId, ...alanlar } = args;
    if (!before.kayit) {
      const r = await saveFixedExpense({ ...alanlar, effectiveFrom: month, branchId: branchId ?? EXPENSE_SHARED }, { tek: true });
      return notOk(r) ? r : { ok: true, message: m.giderAcildi(args.name), undo: null, made: { id: r.data.id } };
    }
    const r = await saveFixedExpense({ ...alanlar, effectiveFrom: month }, { gorulen: before.kayit });
    return notOk(r) ? r : { ok: true, message: m.gider(r.data.reminders > 0), undo: r.data.kayit ? { yazilan: r.data.kayit, hatirlaticilar: r.data.hatirlaticilar, adlar: r.data.adlar } : null };
  },
  async undo(args, before, data) {
    const { yazilan: beklenen, ...hatirlaticilar } = giderGeri.parse(data);
    const r = await restoreFixedExpense({ id: args.id!, beklenen, eski: before.kayit!, ...hatirlaticilar });
    return notOk(r) ? r : { ok: true, message: r.data.message };
  },
};

const fixedExpenseEnd: OpApplier<{ id: number; month: string | null }, Pick<GiderKaydi, "startMonth" | "endMonth">> = {
  async apply(args, before) {
    const r = await endFixedExpense(args.id, args.month, { startMonth: before.startMonth, endMonth: before.endMonth });
    return notOk(r) ? r : { ok: true, message: r.data.message, undo: { yazilan: r.data.endMonth } };
  },
  async undo(args, before, data, ctx) {
    const r = await endFixedExpense(args.id, before.endMonth, { startMonth: before.startMonth, endMonth: yazilan(z.string().nullable()).parse(data).yazilan });
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

const investment: OpApplier<Yatirim & { id: number | null }, { kayit: Yatirim | null }> = {
  async apply(args, before, ctx) {
    const { branchId, ...alanlar } = args;
    // Var olan kaydın şubesi gönderilmez: değişmez
    const r = await saveInvestment(before.kayit ? alanlar : { ...alanlar, branchId: branchId ?? EXPENSE_SHARED }, before.kayit ? { gorulen: before.kayit } : { tek: true });
    if (notOk(r)) return r;
    const message = giderKartMetin(ctx.dil ?? "tr").sonuc.yatirim;
    return before.kayit ? { ok: true, message, undo: { yazilan: zYatirim.parse(args) } } : { ok: true, message, undo: null, made: { id: r.data.id } };
  },
  async undo(args, before, data, ctx) {
    const { name, amount, date, note } = before.kayit!;
    const r = await saveInvestment({ id: args.id, name, amount, date, note }, { gorulen: yazilan(zYatirim).parse(data).yazilan });
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

const cashReportEmail: OpApplier<{ id: number }, unknown> = {
  async apply(args, _before, ctx) {
    const { sonuc, eposta } = giderKartMetin(ctx.dil ?? "tr");
    const r = await resendCashReportEmail(args.id);
    if (notOk(r)) return r;
    // Sağlayıcının hata metninde adres olabilir: karta yazılmaz
    if (r.data.status !== "sent") return fail(r.data.status === "off" ? eposta.kapali : sonuc.epostaGitmedi);
    return { ok: true, message: sonuc.eposta(r.data.to), undo: null };
  },
};

// ---------------------------------------------------------------- Kritik eşik, faturanın şubesi, alım yok, bulgular (T25)

const stockThreshold: OpApplier<{ branchId: string; ingredientId: number; name: string; deger: string; qty: number; kat: number }, Esik> = {
  async apply(args, before, ctx) {
    const { dil } = yazi(ctx.dil);
    const r = await saveStockThreshold({ ingredientId: args.ingredientId, value: args.deger, yazim: "tr", branchId: args.branchId }, before);
    if (notOk(r)) return r;
    return { ok: true, message: stokKartMetin(dil).sonuc.esik(args.name, esikMetni(args.qty, { unit: before.birim, factor: args.kat }, dil)), undo: before.qty === null ? null : { yazilan: { qty: args.qty, birim: before.birim } } };
  },
  async undo(args, before, data, ctx) {
    // Eylem eşiği sayım biriminde alır (Tahmini stok'un kutusu)
    const value = String(before.qty! / args.kat).replace(".", ",");
    const r = await saveStockThreshold({ ingredientId: args.ingredientId, value, yazim: "tr", branchId: args.branchId }, yazilan(zEsik).parse(data).yazilan);
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

const invoiceBranch: OpApplier<{ invoiceId: number; value: string; sube: string | null }, { value: string | null }> = {
  async apply(args, before, ctx) {
    const r = await setInvoiceBranch({ ids: [args.invoiceId], value: args.value, gorulen: before.value });
    if (notOk(r)) return r;
    const ad = args.sube ?? onizlemeMetin(ctx.dil ?? "tr").isletmeGeneli;
    return { ok: true, message: stokKartMetin(ctx.dil ?? "tr").sonuc.fatura(ad), undo: { yazilan: args.value } };
  },
  async undo(args, before, data, ctx) {
    const r = await setInvoiceBranch({ ids: [args.invoiceId], value: before.value, gorulen: yazilan(z.string().nullable()).parse(data).yazilan });
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

const noPurchase: OpApplier<{ month: string; ingredientId: number }, unknown> = {
  async apply(args, _before, ctx) {
    const { sonuc } = stokKartMetin(ctx.dil ?? "tr");
    const r = await setNoPurchase(args.month, [args.ingredientId]);
    if (notOk(r)) return r;
    if (!r.data.changed.length) return fail(sonuc.alimOlmadi);
    // dil-sabit: kayıttaki işaret notu, kişi görmez
    return { ok: true, message: sonuc.alim, undo: { yazilan: { qty: 0, note: NO_PURCHASE_NOTE } } };
  },
  // Eylem yalnız verilen satırı siler: miktar ya da not sonradan değiştiyse dokunmaz ve boş liste döner
  async undo(args, _before, data, ctx) {
    const { sonuc } = stokKartMetin(ctx.dil ?? "tr");
    const r = await setNoPurchase(args.month, [args.ingredientId], true, yazilan(z.object({ qty: z.number(), note: z.string().nullable() })).parse(data).yazilan);
    if (notOk(r)) return r;
    return r.data.changed.length ? { ok: true, message: sonuc.alimGeri } : fail(sonuc.alimGeriOlmadi);
  },
};

const findingSave: OpApplier<Omit<Bulgu, "resolved"> & { id: number | null }, { kayit: Bulgu | null }> = {
  async apply(args, before, ctx) {
    const r = await saveFinding({ ...args, clientKey: ctx.opId }, before.kayit ? { gorulen: before.kayit } : { tek: true });
    if (notOk(r)) return r;
    const yazili: Bulgu = { section: args.section, title: args.title, detail: args.detail, resolved: before.kayit?.resolved ?? false };
    return { ok: true, message: stokKartMetin(ctx.dil ?? "tr").sonuc.bulgu, undo: { yazilan: yazili, id: r.data.id }, ...(before.kayit || r.data.id === null ? {} : { made: { id: r.data.id } }) };
  },
  // Yeni bulgu silinmez (silmek ekranın işi), çözüldü işaretlenir
  async undo(args, before, data, ctx) {
    const { sonuc } = stokKartMetin(ctx.dil ?? "tr");
    const { yazilan: gorulen, id } = yazilan(zBulgu).extend({ id: z.number().int().nullable() }).parse(data);
    if (before.kayit) {
      const { section, title, detail } = before.kayit;
      const r = await saveFinding({ id: args.id, section, title, detail }, { gorulen });
      return notOk(r) ? r : geriAlindi(ctx.dil);
    }
    const r = id === null ? fail(stokKartMetin(ctx.dil ?? "tr").bulgu.degisti) : await setFindingResolved(id, true, gorulen);
    return notOk(r) ? r : { ok: true, message: sonuc.bulguGeri };
  },
};

const findingResolve: OpApplier<{ id: number; cozuldu: boolean }, Bulgu> = {
  async apply(args, before, ctx) {
    const r = await setFindingResolved(args.id, args.cozuldu, before);
    return notOk(r) ? r : { ok: true, message: stokKartMetin(ctx.dil ?? "tr").sonuc.durum(args.cozuldu), undo: { yazilan: { ...before, resolved: args.cozuldu } } };
  },
  async undo(args, before, data, ctx) {
    const r = await setFindingResolved(args.id, before.resolved, yazilan(zBulgu).parse(data).yazilan);
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

// ---------------------------------------------------------------- Kontrol listeleri, karaoke, kişisel hatırlatıcı (T25, § 2.8)

type YanitArgs = YanitIsi & { templateId: number; day: string; branchId: string; itemId: number; label: string };
/** Eylemin girdisi: yanıt ya da (boşsa) yanıtı kaldırma */
function yanitGirdisi(a: YanitArgs, is: YanitIsi | null): Parameters<typeof answerChecklistItem>[0] {
  const ortak = { templateId: a.templateId, date: a.day, itemId: a.itemId, branch: a.branchId };
  if (!is) return { ...ortak, op: "clear" };
  if (is.op === "value") return { ...ortak, op: "value", value: is.value!, note: is.text };
  if (is.op === "text") return { ...ortak, op: "text", text: is.text ?? "" };
  return is.op === "issue" ? { ...ortak, op: "issue", note: is.text ?? "" } : { ...ortak, op: "ok" };
}

const checklistAnswer: OpApplier<YanitArgs, GunMaddesi> = {
  async apply(args, before, ctx) {
    const r = await answerChecklistItem(yanitGirdisi(args, args), { gorulen: { madde: before.madde, yanit: before.yanit } });
    if (notOk(r)) return r;
    const yanit = yeniYanit(args, before.madde);
    // Sorun kaydı silinmez: ilk yanıtı sorun olan maddenin döneceği bir önceki yanıtı yok
    const geri = before.yanit === null && yanit.status === "issue" ? null : { yazilan: { ...before, yanit } };
    return { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.yanit(args.label, r.data.completedNow), undo: geri };
  },
  async undo(args, before, data, ctx) {
    const { yazilan: simdi } = yazilan(zGunMaddesi).parse(data);
    const r = await answerChecklistItem(yanitGirdisi(args, before.yanit && yanitinIsi(before.yanit)), { gorulen: { madde: simdi.madde, yanit: simdi.yanit }, geri: true });
    if (notOk(r)) return r;
    return before.yanit ? geriAlindi(ctx.dil) : { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.yanitKalkti };
  },
};

/** Listenin yazılan hâli: alanları karttan, anları kayıttan; Geri al'da kayıt hâlâ buysa yazılır */
async function listeGeri(id: number, yeni: Partial<Liste>): Promise<{ yazilan: ListeKaydi; id: number } | null> {
  const t = await listeOku(id);
  return t && { yazilan: { ...t, ...yeni }, id };
}
const anlari = ({ activeFrom, inactiveFrom, staffSince }: ListeKaydi) => ({ activeFrom, inactiveFrom, staffSince });

const checklistCreate: OpApplier<Liste, unknown> = {
  async apply(args, _before, ctx) {
    const r = await createChecklistTemplate(args);
    return notOk(r) ? r : { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.liste, undo: await listeGeri(r.data.id, args), made: { id: r.data.id } };
  },
  // Yeni liste silinmez (silmek ekranın işi), kapatılır
  async undo(_args, _before, data, ctx) {
    const { yazilan: gorulen, id } = yazilan(zListeKaydi).extend({ id: z.number().int() }).parse(data);
    const r = await setChecklistTemplateActive(id, false, { gorulen });
    return notOk(r) ? r : { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.listeGeri };
  },
};

const checklistUpdate: OpApplier<Liste & { id: number }, ListeKaydi> = {
  async apply(args, before, ctx) {
    const { id, ...yeni } = args;
    const r = await updateChecklistTemplate(id, yeni, { gorulen: before });
    return notOk(r) ? r : { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.liste, undo: await listeGeri(id, yeni) };
  },
  async undo(args, before, data, ctx) {
    const r = await updateChecklistTemplate(args.id, before, { gorulen: yazilan(zListeKaydi).parse(data).yazilan, geri: anlari(before) });
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

const checklistActivity: OpApplier<{ id: number; etkin: boolean }, ListeKaydi> = {
  async apply(args, before, ctx) {
    const r = await setChecklistTemplateActive(args.id, args.etkin, { gorulen: before });
    return notOk(r) ? r : { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.listeDurum(args.etkin), undo: await listeGeri(args.id, { active: args.etkin }) };
  },
  async undo(args, before, data, ctx) {
    const r = await setChecklistTemplateActive(args.id, before.active, { gorulen: yazilan(zListeKaydi).parse(data).yazilan, geri: anlari(before) });
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

const checklistItem: OpApplier<Omit<Madde, "active"> & { templateId: number; id: number | null }, { kayit: Madde | null }> = {
  async apply(args, before, ctx) {
    const { templateId, id, ...yeni } = args;
    const r = await saveChecklistItem(templateId, yeni, id, before.kayit ? { gorulen: before.kayit } : { tek: true });
    if (notOk(r)) return r;
    const message = gunlukKartMetin(ctx.dil ?? "tr").sonuc.madde;
    // Yeni maddeyi kaldırmak ekranın işi
    return before.kayit ? { ok: true, message, undo: { yazilan: { ...yeni, active: true } } } : { ok: true, message, undo: null, made: { id: r.data.id } };
  },
  async undo(args, before, data, ctx) {
    const r = await saveChecklistItem(args.templateId, before.kayit!, args.id, { gorulen: yazilan(zMadde).parse(data).yazilan });
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

const checklistMove: OpApplier<{ id: number; yukari: boolean }, { sira: number[] }> = {
  async apply(args, before, ctx) {
    const r = await moveChecklistItem(args.id, args.yukari ? "up" : "down", before.sira);
    return notOk(r) ? r : { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.tasindi, undo: { yazilan: tasinmisSira(before.sira, args.id, args.yukari) } };
  },
  async undo(args, _before, data, ctx) {
    const r = await moveChecklistItem(args.id, args.yukari ? "down" : "up", yazilan(z.array(z.number().int())).parse(data).yazilan);
    return notOk(r) ? r : geriAlindi(ctx.dil);
  },
};

const checklistItemBack: OpApplier<{ id: number }, Madde> = {
  async apply(args, before, ctx) {
    const r = await setChecklistItemActive(args.id, true, before);
    return notOk(r) ? r : { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.eklendi, undo: null };
  },
};

/** Eylemin döndürdüğü çakışma, misafirin adı olmadan (ileti modele de gider); asistan zorlamaz */
const cakisti = (c: { bookings: { startsAt: string; endsAt: string }[] }, dil: Dil) =>
  fail(gunlukKartMetin(dil).karaoke.cakisma(c.bookings.map((b) => timeRange(Date.parse(b.startsAt), Date.parse(b.endsAt))).join(", ")));

const karaokeStart: OpApplier<{ dakika: number; kisi: number | null; etiket: string | null }, unknown> = {
  async apply(args, _before, ctx) {
    const dil = ctx.dil ?? "tr";
    const r = await startKaraokeTimer({ minutes: args.dakika, guests: args.kisi, label: args.etiket, tek: true });
    if (notOk(r)) return r;
    if (r.data.conflict) return cakisti(r.data.conflict, dil);
    const { id } = r.data;
    return { ok: true, message: gunlukKartMetin(dil).sonuc.baslatildi(durationLabel(args.dakika, dil)), undo: { yazilan: await seansOku(id), id }, made: { id } };
  },
  // Sayaç silinmez (silmek ekranın işi), bitirilir
  async undo(_args, _before, data, ctx) {
    const { yazilan: gorulen, id } = yazilan(zSeans).extend({ id: z.number().int() }).parse(data);
    const r = await endKaraokeSession(id, gorulen);
    return notOk(r) ? r : { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.sayacGeri };
  },
};

const karaokeExtend: OpApplier<{ id: number; dakika: number }, Seans> = {
  async apply(args, before, ctx) {
    const dil = ctx.dil ?? "tr";
    const r = await extendKaraokeSession(args.id, args.dakika, { gorulen: before });
    if (notOk(r)) return r;
    if (r.data.conflict) return cakisti(r.data.conflict, dil);
    return { ok: true, message: gunlukKartMetin(dil).sonuc.uzatildi(durationLabel(args.dakika, dil)), undo: null };
  },
};

const karaokeEnd: OpApplier<{ id: number }, Seans> = {
  async apply(args, before, ctx) {
    const r = await endKaraokeSession(args.id, before);
    if (notOk(r)) return r;
    // Süresi dolmuş oturumu ekran da yeniden açmaz (reopenRefusal)
    const suruyordu = sessionEnd(before) > Date.now();
    return { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.bitirildi, undo: suruyordu ? { yazilan: await seansOku(args.id) } : null };
  },
  async undo(args, _before, data, ctx) {
    const r = await reopenKaraokeSession(args.id, yazilan(zSeans).parse(data).yazilan);
    return notOk(r) ? r : { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.yenidenAcildi };
  },
};

type HatirlaticimArgs = Pick<Hatirlaticim, "title" | "note" | "dueDate" | "dueTime" | "repeat" | "sound"> & { id: number | null; userId: number };
type HedefArgs = { id: number; userId: number; hedef: Pick<Hatirlaticim, "dueDate" | "dueTime"> | null };
const eskiZamani = ({ dueDate, dueTime, active, doneAt }: Hatirlaticim) => ({ dueDate, dueTime, active, doneAt });

/** Hatırlatıcının yazılan hâli: alanları karttan, çapası ve tamamlanma anı kayıttan */
async function hatirlaticimGeri(id: number, userId: number, yeni: Partial<Hatirlaticim>): Promise<{ yazilan: Hatirlaticim; id: number } | null> {
  const r = await hatirlaticimOku(id, userId);
  return r && { yazilan: { ...r, ...yeni }, id };
}
/** "Tamamlandı" ve "Ertele"nin Geri al'ı: kayıt kartın yazdığı hâldeyken eski zamanına döner */
async function eskiZamanaDon(args: HedefArgs, before: Hatirlaticim, data: unknown, dil: Dil | undefined): Promise<UndoResult> {
  const r = await restoreUserReminder(args.id, eskiZamani(before), { gorulen: yazilan(zHatirlaticim).parse(data).yazilan });
  return notOk(r) ? r : geriAlindi(dil);
}
const zamani = (h: NonNullable<HedefArgs["hedef"]>, dil: Dil | undefined) => `${yazi(dil).tarih(h.dueDate)}${h.dueTime ? `, ${h.dueTime}` : ""}`;

const kisiselSave: OpApplier<HatirlaticimArgs, { kayit: Hatirlaticim | null }> = {
  async apply(args, before, ctx) {
    const { userId, ...girdi } = args;
    const r = await saveUserReminder(girdi, before.kayit ? { gorulen: before.kayit } : { tek: true });
    if (notOk(r)) return r;
    const { id: _id, ...yeni } = girdi;
    const id = r.data.id!;
    return { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.hatirlatici, undo: await hatirlaticimGeri(id, userId, { ...yeni, active: true }), ...(before.kayit ? {} : { made: { id } }) };
  },
  // Yeni hatırlatıcı silinmez, tamamlandı işaretlenir
  async undo(_args, before, data, ctx) {
    const { yazilan: gorulen, id } = yazilan(zHatirlaticim).extend({ id: z.number().int() }).parse(data);
    if (before.kayit) {
      const r = await restoreUserReminder(id, eskiZamani(before.kayit), { gorulen, kayit: before.kayit });
      return notOk(r) ? r : geriAlindi(ctx.dil);
    }
    const r = await restoreUserReminder(id, { ...eskiZamani(gorulen), active: false, doneAt: new Date().toISOString() }, { gorulen });
    return notOk(r) ? r : { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.hatirlaticiGeri };
  },
};

const kisiselDone: OpApplier<HedefArgs, Hatirlaticim> = {
  async apply(args, before, ctx) {
    const { id, userId, hedef } = args;
    const r = await completeUserReminder(id, { gorulen: before, hedef });
    if (notOk(r)) return r;
    return { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.tamamlandi(hedef && zamani(hedef, ctx.dil)), undo: await hatirlaticimGeri(id, userId, hedef ?? { active: false }) };
  },
  async undo(args, before, data, ctx) {
    return eskiZamanaDon(args, before, data, ctx.dil);
  },
};

const kisiselPostpone: OpApplier<HedefArgs, Hatirlaticim> = {
  async apply(args, before, ctx) {
    const { id, userId } = args;
    const hedef = args.hedef!;
    // Kartta yazan zaman yazılır; "gün" yalnız eylemin zorunlu alanı
    const r = await postponeUserReminder(id, "day", { gorulen: before, hedef });
    if (notOk(r)) return r;
    return { ok: true, message: gunlukKartMetin(ctx.dil ?? "tr").sonuc.ertelendi(zamani(hedef, ctx.dil)), undo: await hatirlaticimGeri(id, userId, hedef) };
  },
  async undo(args, before, data, ctx) {
    return eskiZamanaDon(args, before, data, ctx.dil);
  },
};

// ---------------------------------------------------------------- Panelin şube görünümü, site satışları

/** `now`: yalnız doğrulama tutmadığında, yazımdan sonra okunan görünüm (verify.ts) */
const gorunumUndo = z.object({ now: z.string().optional() });

/** Şube seçicisinin eylemi: çerezi yazar, ekran kendiliğinden yenilenir. Geri al yalnız görünüm hâlâ kartınkiyse önceki görünüme döner */
const branchView: OpApplier<{ scope: BranchScope }, { scope: BranchScope }> = {
  async apply(args, _before, ctx) {
    const dil = ctx.dil ?? "tr";
    const r = await chooseBranchScope({ scope: args.scope });
    if (notOk(r)) return r;
    const ad = gorunumAdi(args.scope, await listBranches(), dil);
    const t = gorunumKartMetin(dil).gorunum;
    return r.data.scope === args.scope ? { ok: true, message: t.yapildi(ad), undo: {} } : fail(t.subeKapali(ad));
  },
  async undo(args, before, data, ctx) {
    const dil = ctx.dil ?? "tr";
    const t = gorunumKartMetin(dil).gorunum;
    if ((await branchScope()).scope !== (gorunumUndo.parse(data ?? {}).now ?? args.scope)) return fail(t.geriDegisti);
    const kapali = await gorunumKapali(before.scope, dil);
    if (kapali) return fail(kapali);
    const r = await chooseBranchScope({ scope: before.scope });
    return notOk(r) ? r : { ok: true, message: t.geriAlindi(gorunumAdi(before.scope, await listBranches(), dil)) };
  },
};

/** "Siteden yenile": okunamayan ayın önceki kaydı durur, ileti hangisi olduğunu söyler. `undo` yalnız doğrulamaya: geri alınmaz */
const siteSales: OpApplier<{ aylar: string[] }, unknown> = {
  async apply(args, _before, ctx) {
    const { dil, monthLabel } = yazi(ctx.dil);
    const t = gorunumKartMetin(dil).site;
    const r = await refreshSiteSales(args.aylar);
    if (notOk(r)) return r;
    const { failed } = r.data;
    const okunan = args.aylar.filter((ay) => !failed.some((f) => f.month === ay));
    const kalan = failed.length ? ` ${t.kalan(failed.map((f) => `${monthLabel(f.month)}: ${f.error}`).join(" · "))}` : "";
    return { ok: true, message: `${t.yapildi(okunan.map((ay) => monthLabel(ay)).join(", "))}${kalan}`, undo: { okunan } };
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
  hatirlatici_duzenle: reminderEdit as OpApplier<never, never>,
  hatirlatici_ertele: reminderPostpone as OpApplier<never, never>,
  hatirlatici_kapat: reminderClose as OpApplier<never, never>,
  sabit_giderden_hatirlatici: fixedReminder as OpApplier<never, never>,
  fatura_vadesi_ertele: invoicePostpone as OpApplier<never, never>,
  fatura_vadesi_ayarla: invoiceDue as OpApplier<never, never>,
  fatura_kategorisi: invoiceCategory as OpApplier<never, never>,
  fatura_kontrol_edildi: invoiceCheck as OpApplier<never, never>,
  kasadan_alim_gidere_yaz: cashOutExpense as OpApplier<never, never>,
  kasadan_alim_listeden_cikar: cashOutDismiss as OpApplier<never, never>,
  tedarikci_borcu_ekle: supplierDebt as OpApplier<never, never>,
  faturasiz_alim_odendi: debtPaid as OpApplier<never, never>,
  faturasiz_alim_ertele: debtPostpone as OpApplier<never, never>,
  faturasiz_alim_vadesi: debtDue as OpApplier<never, never>,
  faturasiz_alim_bekle: debtSnooze as OpApplier<never, never>,
  aday_fatura_ayri_alim: candidateDismiss as OpApplier<never, never>,
  kasa_satiri_ayri_tut: cashOutApart as OpApplier<never, never>,
  urun_kapali_tut: keepSoldOut as OpApplier<never, never>,
  zam_uyarisini_kapat: priceAlertClose as OpApplier<never, never>,
  urun_ac: productAdd as OpApplier<never, never>,
  hammadde_tahmini: ingredientEstimate as OpApplier<never, never>,
  hammadde_aktiflik: ingredientActive as OpApplier<never, never>,
  hammadde_bilgisi_duzenle: ingredientEdit as OpApplier<never, never>,
  hammadde_ac: ingredientAdd as OpApplier<never, never>,
  fiyat_onerisini_onayla: holdApprove as OpApplier<never, never>,
  fiyat_onerisini_reddet: holdReject as OpApplier<never, never>,
  fiyat_kararini_geri_al: holdReopen as OpApplier<never, never>,
  fatura_okut: holdRead as OpApplier<never, never>,
  parasut_hammadde_degil: productIgnore as OpApplier<never, never>,
  nakit_bakiye: cashBalance as OpApplier<never, never>,
  nakit_tahmin_kalemi: cashEstimate as OpApplier<never, never>,
  hakedis_ay_kaydi: channelMonth as OpApplier<never, never>,
  gelir_gider_hucresi: pnlCell as OpApplier<never, never>,
  ay_notu: monthNote as OpApplier<never, never>,
  sabit_gider_kaydet: fixedExpense as OpApplier<never, never>,
  sabit_gider_bitir: fixedExpenseEnd as OpApplier<never, never>,
  yatirim_kaydi: investment as OpApplier<never, never>,
  kasa_epostasini_yeniden_gonder: cashReportEmail as OpApplier<never, never>,
  kritik_stok_esigi: stockThreshold as OpApplier<never, never>,
  faturanin_geldigi_sube: invoiceBranch as OpApplier<never, never>,
  alim_yok_isaretle: noPurchase as OpApplier<never, never>,
  bulgu_yaz: findingSave as OpApplier<never, never>,
  bulgu_cozuldu: findingResolve as OpApplier<never, never>,
  kontrol_maddesi_yanitla: checklistAnswer as OpApplier<never, never>,
  kontrol_listesi_ac: checklistCreate as OpApplier<never, never>,
  kontrol_listesi_duzenle: checklistUpdate as OpApplier<never, never>,
  kontrol_listesi_etkinlik: checklistActivity as OpApplier<never, never>,
  kontrol_maddesi_kaydet: checklistItem as OpApplier<never, never>,
  kontrol_maddesi_tasi: checklistMove as OpApplier<never, never>,
  kontrol_maddesi_geri_ekle: checklistItemBack as OpApplier<never, never>,
  karaoke_sayaci_baslat: karaokeStart as OpApplier<never, never>,
  karaoke_uzat: karaokeExtend as OpApplier<never, never>,
  karaoke_bitir: karaokeEnd as OpApplier<never, never>,
  hatirlaticim_kaydet: kisiselSave as OpApplier<never, never>,
  hatirlaticim_tamamla: kisiselDone as OpApplier<never, never>,
  hatirlaticim_ertele: kisiselPostpone as OpApplier<never, never>,
  sube_gorunumu: branchView as OpApplier<never, never>,
  site_satislarini_yenile: siteSales as OpApplier<never, never>,
};

export type { ApplyResult, UndoResult };
