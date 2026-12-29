import "server-only";

import { and, desc, eq, gt, lt, sql } from "drizzle-orm";
import { z } from "zod";

import {
  businessDate,
  carryCheck,
  carryDiffText,
  computeCash,
  MOBILE_MONEY_TEXT,
  mobileMoneyError,
  mobileMoneyOf,
  OKC_FORM_KEYS,
  openingNeedsNote,
  revisionChanges,
  revisionDataOf,
  staffCanReport,
  staffCashGate,
  staffLateDay,
  type CashReportFields,
  type FieldChange,
} from "@/lib/cash-report";
import { dilli, ikiDilde } from "@/lib/dil/hata";
import { kasaHata } from "@/lib/kasa-hata-metin";
import { CASH_OUT_NOTE_REQUIRED, cashOutNoteMissing, cashOutNoteOf, type CashOutKind } from "@/lib/cash-outs";
import { CASH_REQUEST_TEXT, cashDaySubject } from "@/lib/cash-requests";
import type { Role } from "@/lib/constants";
import { ASILPOS_STAFF_WRITE_TEXT } from "@/lib/asilpos/foto";
import { mobilParaAcik } from "@/lib/branch-features";
import { iadelerOf } from "@/lib/asilpos/iadeler";
import { iadeNakdi, unreceiptedCashOut } from "@/lib/asilpos/prefill";
import { isAsilposDay } from "@/lib/asilpos/switch";
import { normalizeVat, OKC_KNOWN_RATES, okcCumulativeToStore, okcFormError, type OkcVatInput, type OkcVatLine } from "@/lib/okc-z";
import { DELETED_REPORT_DAYS, linkedUntil, MAX_OKC_PHOTOS, MAX_REPORT_PHOTOS, OKC_PHOTOS_TEXT } from "@/lib/photo-rules";
import { longDateTR, todayTR } from "@/lib/reminders";
import { linksAnyPhoto } from "@/lib/roles";
import { HANDED_TO_BANK, HANDED_TO_MAX, handedToMissing, handedToName, HANDOVER_TEXT, type HandedToInput } from "@/lib/teslim";
import type { ParaBicimi } from "@/lib/format";
import { zAmount, zDate, zOptText } from "@/server/actions/util";
import { assertBlindCount } from "@/server/cash/blind-count";
import { onNextReport, onReportSaved } from "@/server/closed-days";
import { okcReadOfReport } from "@/server/data/cash-photos";
import { previousOkc } from "@/server/data/cash-reports";
import { currentBranches, currentTillBranch } from "@/server/branch-scope";
import { schema as s, type DB } from "@/server/db";
import { genelYoneticiMi, kasaKisisiYazilir } from "@/server/yonetici-kapsami";
import type { WriteHooks } from "@/server/closed-period";
import { switchDayOf } from "@/server/pos/tills";
import { assertNotHeld, supersede } from "@/server/staff-requests/core";
import { sendableRecipients } from "@/server/notify/recipients";
import { getPhoto, keepPhoto, linkable, releasePhoto } from "@/server/storage/photos";
import { UserError } from "@/server/user-error";
import { currentVia } from "@/server/activity-via";
import { kurus } from "@/lib/money";
import { KESIRSIZ_TUTAR, kesirAsar } from "@/lib/para";
import { kayitParasi, paraKaydiKilidi } from "@/server/para";

/*
 * Kasa raporunun yazım yolu (docs/KASA-RAPORU.md): formun şeması, raporun kaydı (yeni ya da yeni sürüm) ve silinmesi.
 * Personelin ve yöneticinin gönderimi (submitCashReport) ve yöneticinin onayları (src/server/actions/cash-requests.ts)
 * aynı işlevlerden geçer: devir, açılış notu, teslim, sayan ve fotoğraf denetimleri tek yerde. Sunucu eylemi değil
 * (dışarıdan çağrılan uç yok); oturum ve rol denetimi eylemlerde. Veritabanını ya da işlemi parametre
 * alır (tests/kasa-istek-db.test.ts doğrudan çalıştırır).
 */

/** Açık bir işlem */
export type CashTx = Parameters<Parameters<DB["transaction"]>[0]>[0];

/** Raporu yazan hesap (CurrentUser'ın gereken alanları) */
export interface CashActor {
  id: number;
  name: string;
  role: "admin" | "staff";
  /**
   * Gerçek rol (src/lib/roles.ts › asActor): müdür "admin" düzeyinde yazar ama başkasının fotoğrafını bağlayamaz. Elle
   * kurulan kişide yok: düzeyin kendisi sayılır
   */
  realRole?: Role;
}

export type CashReportRow = typeof s.cashReports.$inferSelect;

/** Eksik yazarkasa anahtarı "gönderilmedi"dir (eski sayfa): `optional`, boş metin null */
const okcAmount = zAmount.nullable().optional();

/** Formdan gelen yazarkasa tutarları ve dökümü (oranın toplamı ya da KDV'si boş olabilir) */
type OkcInput = Parameters<typeof okcFormError>[0] & { okcVat?: readonly OkcVatInput[] | null };

/** "Kime" (src/lib/teslim.ts HandedToInput) */
export const zHandedTo = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("user"), id: z.number().int().positive() }),
  z.object({ kind: z.literal("banka") }),
  z.object({ kind: z.literal("ad"), name: z.string().trim().min(1, HANDOVER_TEXT.nameMissing).max(HANDED_TO_MAX * 2) }),
]);

export const reportSchema = z.object({
  date: zDate,
  zNo: zOptText(30),
  receipts: z.number().int().min(0).max(100_000).nullable(),
  zTotal: zAmount,
  cash: zAmount,
  card: zAmount,
  mealCard: zAmount,
  online: zAmount,
  other: zAmount,
  /**
   * Mobil para (M-Pesa; Diğer'in içindeki pay, docs/KASA-RAPORU.md › Mobil para): yalnız şubede `mobilpara` açıkken formda.
   * Anahtarı olmayan gönderim (özelliği kapalı şubenin formu, eski sayfa) "gönderilmedi"dir (withMobileOf)
   */
  mobileMoney: zAmount.nullable().optional(),
  openingCash: zAmount,
  /** Gün içinde kasaya giren (cashOut'la aynı tutar kuralı; eski bir sekme göndermezse 0) */
  cashIn: zAmount.default(0),
  cashOut: zAmount,
  cashOutNote: zOptText(200),
  countedCash: zAmount,
  handedOver: zAmount,
  bankPos: zAmount.nullable(),
  offRevenue: zAmount.nullable(),
  /** Z raporundaki indirim (isteğe bağlı; eski bir sekme göndermezse boş) */
  discounts: zAmount.nullish().transform((v) => v ?? null),
  note: zOptText(1000),
  /** Kasayı sayan (etkin bir kullanıcı); gönderilmezse gönderen */
  countedBy: z.number().int().positive().nullish(),
  /**
   * Sayımdan sonra teslim edileni alan ("Kime"; Teslim defteri): yönetici kullanıcı, banka ya da elle yazılan ad.
   * Gönderilmezse (eski sayfa) kayıtlı değer kalır; null: yok
   */
  handedTo: zHandedTo.nullish(),
  /** Formun açıldığı andaki sürüm (0: yeni): arada başkası gönderdiyse üzerine yazılmaz */
  revision: z.number().int().min(0),
  /** Bu gönderimle eklenen Z ve banka POS fotoğrafları (henüz bağlanmamış; eskileri bağlı kalır) */
  photos: z.array(z.number().int().positive()).max(MAX_REPORT_PHOTOS).default([]),
  /**
   * Yazarkasanın (banka POS) mali Z'si (dalga 13; docs/planlar/okc-z.md §3.2, §7): isteğe bağlı. Anahtarı hiç olmayan
   * gönderim (eski sayfa) kayıtlı değerlere dokunmaz. Zorunluluk ve döküm kuralları okcFieldsIn'de (formla aynı metin)
   */
  okcZNo: z
    .string()
    .trim()
    .max(30)
    .nullable()
    .transform((v) => v || null)
    .optional(),
  okcReceipts: z.number().int().min(0).max(100_000).nullable().optional(),
  okcTotal: okcAmount,
  okcVatTotal: okcAmount,
  /** Oran oran döküm: oranın toplamı ya da KDV'si boş gelebilir (kural ikisini birlikte ister) */
  okcVat: z
    .array(z.object({ rate: z.number().finite(), total: zAmount.nullable(), vat: zAmount.nullable() }))
    .max(OKC_KNOWN_RATES.length)
    .nullable()
    .optional(),
  okcCash: okcAmount,
  okcCard: okcAmount,
  okcMealCard: okcAmount,
  okcOther: okcAmount,
});

export type ReportInput = z.output<typeof reportSchema>;

/** Formun tutar alanları (formun LABELS'ı): kesirsiz para biriminde (KES) küsurat reddedilir */
const KASA_TUTARLARI = ["zTotal", "cash", "card", "mealCard", "online", "other", "mobileMoney", "openingCash", "cashIn", "cashOut", "countedCash", "handedOver", "bankPos", "offRevenue", "discounts"] as const;
/** Yazarkasa bölümünün tutarları (oran dökümü ayrıca): aynı kural */
const OKC_TUTARLARI = ["okcTotal", "okcVatTotal", "okcCash", "okcCard", "okcMealCard", "okcOther"] as const;

/**
 * Kesirsiz para biriminde (KES) küsuratlı tutar yazılmaz (form da reddeder); Türk lirası değişmez. Doğrudan kayıt, düzeltme
 * önerisi, geç rapor ve yöneticinin "Düzeltip onayla"sı aynı kuralla: onaylanan istek de tam şilindir
 */
export function tamTutarOlmali(data: Partial<CashReportFields>, para: ParaBicimi): void {
  const kesirli = (v: unknown) => typeof v === "number" && kesirAsar(v, para);
  if (
    KASA_TUTARLARI.some((k) => kesirli(data[k])) ||
    OKC_TUTARLARI.some((k) => kesirli(data[k])) ||
    (data.okcVat ?? []).some((l) => kesirli(l.total) || kesirli(l.vat))
  )
    throw new UserError(KESIRSIZ_TUTAR);
}

/**
 * Formun yazarkasa alanları kayıtlı biçime (plan §3.2, §6.1; form aynı kuralı okcFormError ile söyler): bölüm boş
 * kalabilir; herhangi bir tutar yazıldıysa günlük toplam, nakit ve kredi kartı gerekli; bir oranın toplamı ile KDV'si
 * birlikte, KDV toplamdan büyük değil, oran %0 / %1 / %8 / %10 / %18 / %20 ve tekrarsız. Döküm sıfır gruplar atılmış,
 * orana göre sıralı (boşsa null). Gönderilmeyen anahtar eksik kalır (yazımda kayıtlı değer korunur, withOkcOf)
 */
export function okcFieldsIn<T extends OkcInput>(data: T): Omit<T, "okcVat"> & { okcVat?: OkcVatLine[] | null } {
  if (okcFormError(data)) throw new UserError(ikiDilde((dil) => okcFormError(data, dil) ?? ""));
  if (data.okcVat === undefined) return data as Omit<T, "okcVat">;
  const lines = data.okcVat ?? [];
  for (const l of lines) if (!OKC_KNOWN_RATES.includes(l.rate)) throw new UserError(dilli(kasaHata, (m) => m.kdvOraniOlamaz110(l.rate)));
  if (new Set(lines.map((l) => l.rate)).size !== lines.length) throw new UserError(dilli(kasaHata, (m) => m.ayniKdvOraniIkiKez));
  const vat = normalizeVat(lines.filter((l): l is OkcVatLine => l.total !== null && l.vat !== null));
  return { ...data, okcVat: vat.length ? vat : null };
}

/** Yazarkasa alanlarının kayıtlı hâli: gönderilmeyen anahtar (eski sayfa, eski istek) kayıtlı değeri korur; yeni raporda boş */
export function withOkcOf(data: CashReportFields, prev: Pick<CashReportRow, (typeof OKC_FORM_KEYS)[number]> | null): CashReportFields {
  const out: CashReportFields = { ...data };
  for (const k of OKC_FORM_KEYS) if (out[k] === undefined) (out as unknown as Record<string, unknown>)[k] = prev ? prev[k] : null;
  return out;
}

/**
 * Şubenin Kasa raporunda mobil para alanı var mı (src/lib/branch-features.ts mobilParaAcik): kütük isteğin belleğinden
 * (kayitParasi gibi). Şube kütükte yoksa yok
 */
export async function mobilParaSubede(branchId: string): Promise<boolean> {
  const b = (await currentBranches()).find((x) => x.id === branchId);
  return b ? mobilParaAcik(b) : false;
}

/**
 * Mobil paranın kayıtlı hâli (docs/KASA-RAPORU.md › Mobil para; form aynı kuralları söyler). Şubede `mobilpara` açıksa
 * gönderilen değer; gönderilmeyen anahtar (eski sayfa, eski istek yükü) kayıtlı değeri korur, yeni raporda boş. 0 boş
 * yazılır. Diğer'den büyükse ret (mobileMoneyError). Özellik kapalıysa (Türkiye şubeleri) dolu değer gelirse ret
 * (MOBILE_MONEY_TEXT.off); gönderilmeyen anahtar kayıtlı değeri korur (özelliği sonradan kapatılan şubenin eski raporunda
 * not düzeltmesi M-Pesa payını silmez; Türkiye'de kayıtlı değer hep boş), boş ya da 0 gönderim temizler. Ret, kapalı
 * özelliğe yazımın öbür yollarıyla aynı desen (stok, site saatleri: UserError) ve kesirli KES gibi sessizce düzeltilmez;
 * Türkiye formu anahtarı hiç göndermez, bugünkü gönderimler etkilenmez
 */
export function withMobileOf(data: CashReportFields, prev: Pick<CashReportRow, "mobileMoney"> | null, acik: boolean): CashReportFields {
  if (!acik) {
    if (mobileMoneyOf(data) > 0) throw new UserError(MOBILE_MONEY_TEXT.off);
    return { ...data, mobileMoney: data.mobileMoney === undefined ? (prev?.mobileMoney ?? null) : null };
  }
  const mobile = mobileMoneyOf(data.mobileMoney === undefined ? { mobileMoney: prev?.mobileMoney ?? null } : data);
  const out = { ...data, mobileMoney: mobile > 0 ? mobile : null };
  const err = mobileMoneyError(out);
  if (err) throw new UserError(err);
  return out;
}

/**
 * İsteğe (düzeltme önerisi, geç rapor) yazılan mobil para: kuralları doğrudan kaydınki (withMobileOf), böylece onaylanamayacak
 * istek açılmaz. Gönderilmemiş ve kayıtlı değeri de olmayan alanın anahtarı yüke yazılmaz (Türkiye'nin istekleri bugünkü gibi)
 */
export function istekMobili(data: CashReportFields, prev: Pick<CashReportRow, "mobileMoney"> | null, acik: boolean): CashReportFields {
  const { mobileMoney, ...rest } = withMobileOf(data, prev, acik);
  return data.mobileMoney !== undefined || mobileMoney ? { ...rest, mobileMoney } : rest;
}

/**
 * Günün kilidi (danışma kilidi, işlemin sonuna kadar): aynı günün geç rapor isteği (late.ts), onayı ve yöneticinin
 * doğrudan girişi (saveCashReport) sıraya girer. Raporun satırından ve istek satırından önce alınır: raporu henüz olmayan
 * günde satır kilidi yoktur, onay ile doğrudan giriş aynı günü yazarken birbirini ters sırayla beklemesin.
 */
export async function lockLateDay(tx: CashTx, date: string, branchId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`kasa-gec:${branchId}:${date}`}))`);
}

/** Günün raporunu kilitleyerek okur (FOR UPDATE); yoksa null */
export async function lockCashReport(tx: CashTx, date: string, branchId: string): Promise<CashReportRow | null> {
  const [row] = await tx
    .select()
    .from(s.cashReports)
    .where(and(eq(s.cashReports.date, date), eq(s.cashReports.branchId, branchId)))
    .for("update")
    .limit(1);
  return row ?? null;
}

/**
 * Gün şubenin kendi kasasının AsilPOS günü mü (çok şube: şubenin kasası AsilPOS ve gün şubenin geçiş gününden önce değil).
 * Personele kör kasa günüdür (src/lib/asilpos/kor-kasa.ts): yazım ve düzeltme önerisi reddedilir, WhatsApp metni sayımsız
 */
export async function isAsilposTillDay(db: Pick<DB, "select"> | CashTx, date: string, branchId: string): Promise<boolean> {
  return isAsilposDay(date, await switchDayOf(branchId, db));
}

/**
 * Personelin AsilPOS gününde formdan yazımı (son denetim, 24 Kasım 2026; docs/ASILPOS.md › Gün sonu otomasyonu ve Kör
 * kasa): AsilPOS'un şubesinde geçiş gününden itibaren rapor AsilPOS'un gün sonundan kendiliğinden yazılır. Personel yeni
 * rapor girmez (gün sonundan önce de: girseydi otomasyon raporu "elle girildi" sayar, Z'si ve kasası AsilPOS'tan
 * yazılmazdı), otomatik raporu değiştirmez (salt okunur yalnız arayüzde değil) ve yöneticinin elle girdiği raporu da
 * değiştirmez (kör kasa, bulgu 0: düzenleme sayılanı, açılışı ve farkı gösterirdi; yanıt da farkı söylerdi). Red metni;
 * yazılabilirse null
 */
async function staffAsilposRefusal(tx: CashTx, date: string, branchId: string, prev: CashReportRow | null): Promise<string | null> {
  if (!(await isAsilposTillDay(tx, date, branchId))) return null;
  if (!prev) return ASILPOS_STAFF_WRITE_TEXT.fresh;
  const [state] = await tx.select({ autoValues: s.asilposDayEnds.autoValues }).from(s.asilposDayEnds).where(eq(s.asilposDayEnds.reportId, prev.id)).limit(1);
  return state?.autoValues ? ASILPOS_STAFF_WRITE_TEXT.auto : ASILPOS_STAFF_WRITE_TEXT.manual;
}

/**
 * Personelin fişsiz çıkışı (denetim 25 Kasım 2026, bulgu 2): "Gün içinde çıkan" o günün (şubenin) kasadan çıkan
 * satırlarından fazlaysa "Neye çıktı" zorunlu (cashOutNoteMissing; form aynı kuralla). Yeni raporda ya da çıkış veya
 * açıklaması değiştiyse denetlenir (`prev`: kayıtlı hâl; dokunulmayan eski satır yeniden sorulmaz). Personel AsilPOS
 * gününe raporu formdan yazmaz (staffAsilposRefusal), bu yüzden AsilPOS'un teslimi burada düşülmez. Çağıranlar:
 * saveCashReport, proposeLateReport, proposeCashCorrection (yalnız personelde)
 */
export async function assertStaffOutNote(
  tx: CashTx,
  date: string,
  branchId: string,
  data: Pick<CashReportFields, "cashOut" | "cashOutNote">,
  prev: Pick<CashReportRow, "cashOut" | "cashOutNote"> | null,
): Promise<void> {
  if (prev && prev.cashOut === data.cashOut && (prev.cashOutNote ?? null) === (data.cashOutNote ?? null)) return;
  const rows = await tx
    .select({ kind: s.cashOuts.kind, amount: s.cashOuts.amount, store: s.cashOuts.store, description: s.cashOuts.description })
    .from(s.cashOuts)
    .where(and(eq(s.cashOuts.date, date), eq(s.cashOuts.branchId, branchId)));
  const lines = rows.map((o) => ({ ...o, kind: o.kind as CashOutKind }));
  // Mağaza kasasının önceki gün nakit iadesi (KP-17a) gün içinde çıkandadır, Kasadan çıkanlar'da değil: fişsiz sayılmaz
  const [pos] = await tx
    .select({ iadeler: s.posDayReports.iadeler })
    .from(s.posDayReports)
    .where(and(eq(s.posDayReports.date, date), eq(s.posDayReports.branchId, branchId)))
    .limit(1);
  const iade = iadeNakdi(iadelerOf(pos?.iadeler));
  const { unreceipted } = unreceiptedCashOut(data.cashOut, lines, iade > 0 ? { spent: 0, handed: 0, iade } : null);
  if (cashOutNoteMissing({ unreceipted, note: data.cashOutNote, outsNote: cashOutNoteOf(lines) })) throw new UserError(CASH_OUT_NOTE_REQUIRED);
}

/** Bu günden sonra girilmiş bir rapor var mı (varsa bu raporun devri ertesi günün açılışına dayanak olmuştur) */
export async function hasLaterReport(tx: CashTx, date: string, branchId: string): Promise<boolean> {
  const [later] = await tx
    .select({ id: s.cashReports.id })
    .from(s.cashReports)
    .where(and(gt(s.cashReports.date, date), eq(s.cashReports.branchId, branchId)))
    .limit(1);
  return Boolean(later);
}

/**
 * Kasayı sayan: etkin bir kullanıcı ya da raporda zaten kayıtlı olan (sonradan pasif olsa da). `kept`: kayıtlı raporun
 * sayanı (yeni raporda null). Yeni sayan formun listesinden (cashCounters): raporun kasasına yazılamayan hesap bulunamamış
 * sayılır, adı okunmaz (`kasaKisisiYazilir`)
 */
export async function resolveCounter(tx: CashTx, me: CashActor, branchId: string, counterId: number, kept: number | null): Promise<{ id: number; name: string }> {
  const [counter] = await tx.select({ id: s.users.id, name: s.users.name, active: s.users.active }).from(s.users).where(eq(s.users.id, counterId)).limit(1);
  if (!counter || (!counter.active && counter.id !== kept)) throw new UserError(dilli(kasaHata, (m) => m.sayanKisiBulunamadiListedenSecin));
  if (counter.id !== kept && !(await kasaKisisiYazilir(tx, counterId, { branchId, genelYonetici: genelYoneticiMi(me) }))) throw new UserError(dilli(kasaHata, (m) => m.sayanKisiBulunamadiListedenSecin));
  return { id: counter.id, name: counter.name };
}

/** Bu günden önceki son raporun ertesi güne devri (işlemin içinden) */
export async function carryBefore(tx: CashTx, date: string, branchId: string): Promise<{ date: string; amount: number } | null> {
  const [before] = await tx
    .select({ date: s.cashReports.date, counted: s.cashReports.countedCash, handed: s.cashReports.handedOver })
    .from(s.cashReports)
    .where(and(lt(s.cashReports.date, date), eq(s.cashReports.branchId, branchId)))
    .orderBy(desc(s.cashReports.date))
    .limit(1);
  return before ? { date: before.date, amount: kurus(before.counted - before.handed) } : null;
}

/** Ekranda görülen sürüm hâlâ raporun sürümü mü (arada başkası gönderdiyse üzerine yazılmaz) */
export function assertRevision(prev: CashReportRow | null, revision: number): void {
  if (prev && prev.revision !== revision) {
    throw new UserError(dilli(kasaHata, (m) => m.buGununRaporunuAzOnce(prev.submittedByName)));
  }
  if (!prev && revision !== 0) throw new UserError(dilli(kasaHata, (m) => m.raporBuAradaSilinmisSayfayi));
}

/** Kişinin bu şubenin bu günkü raporu için bekleyen silme isteği var mı (varken raporu düzenleyemez ve düzeltme öneremez) */
export async function ownDeletePending(tx: CashTx, userId: number, date: string, branchId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: s.staffRequests.id })
    .from(s.staffRequests)
    .where(
      and(eq(s.staffRequests.kind, "kasa-silme"), eq(s.staffRequests.subject, cashDaySubject(date, branchId)), eq(s.staffRequests.requestedBy, userId), eq(s.staffRequests.status, "pending")),
    )
    .limit(1);
  return Boolean(row);
}

export interface WriteOptions {
  /** Formun açıldığı andaki sürüm (0: yeni rapor) */
  revision: number;
  /**
   * Raporun şubesi (docs/SUBE.md). Kasa raporunun anahtarı (gün, şube): aynı güne her şube kendi raporunu girer,
   * bu yüzden okuma, kilit ve devir zinciri hep şube içinde kalır. Çağıran panelin seçimini geçer.
   */
  branchId: string;
  /** Kasayı sayan; boşsa raporu gönderen */
  countedBy?: number | null;
  /**
   * Sayımdan sonra teslim edileni alan ("Kime"; Teslim defteri). Verilmezse (eski sayfa, düzeltme onayı) kayıtlı değer
   * kalır; null: seçilmedi (teslim varsa ve yeni ya da tutarı değiştiyse ret, handedToMissing)
   */
  handedTo?: HandedToInput | null;
  /** Bu gönderimle eklenen fotoğraflar (bağlanmamış) */
  photos?: readonly number[];
  /** Raporu gönderen; verilmezse yazan hesap (geç raporun onayında isteyen personel) */
  submittedBy?: { id: number | null; name: string };
  /** İşlemin içinde kilitlenmiş satır (verilmezse burada kilitlenir; null: rapor yok) */
  prev?: CashReportRow | null;
  /**
   * Fotoğrafları tutan istek (geç raporun onayı): o isteğin kendi fotoğrafları bağlanabilir; başka bir bekleyen isteğin
   * tuttuğu fotoğraf hiçbir zaman bağlanmaz (assertNotHeld)
   */
  heldBy?: number;
  /** Sayan sonradan pasif olsa da kabul edilir (geç raporun onayında sayan isteyendir) */
  keepCounter?: boolean;
  /**
   * Açılış notu denetimi atlanır: yalnız yöneticinin "Düzeltip onayla"sında isteyenin 1. sürümü için (aynı işlemde
   * yazılan 2. sürüm denetlenir)
   */
  skipOpeningNote?: boolean;
}

/**
 * Teslimin "Kime"si (Teslim defteri; src/lib/teslim.ts): teslim yoksa boş. Verilmezse kayıtlı değer kalır. Yönetici
 * kullanıcı etkin bir yönetici olmalı (raporda zaten kayıtlı olan sonradan pasif olsa da kalır); adı kayıt anında
 * yazılır. Banka "Banka", elle yazılan ad boşlukları teke inmiş, en çok 60 karakter. Teslim var, Kime yoksa: yeni raporda
 * ya da teslim tutarı değiştiyse ret (handedToMissing)
 */
export async function resolveHandedTo(
  tx: CashTx,
  me: CashActor,
  branchId: string,
  handedOver: number,
  input: HandedToInput | null | undefined,
  prev: Pick<CashReportRow, "handedOver" | "handedTo" | "handedToUserId"> | null,
): Promise<{ name: string | null; userId: number | null }> {
  if (!(handedOver > 0)) return { name: null, userId: null };
  if (input === undefined) return { name: prev?.handedTo ?? null, userId: prev?.handedToUserId ?? null };
  let out: { name: string | null; userId: number | null } = { name: null, userId: null };
  if (input?.kind === "banka") out = { name: HANDED_TO_BANK, userId: null };
  else if (input?.kind === "ad") out = { name: handedToName(input.name), userId: null };
  else if (input?.kind === "user") {
    const [u] = await tx.select({ id: s.users.id, name: s.users.name, role: s.users.role, active: s.users.active }).from(s.users).where(eq(s.users.id, input.id)).limit(1);
    const kept = prev?.handedToUserId === input.id;
    // yönetici-kapsamı: muaf teslimi alan hesabın rolü, isteği yapanın değil
    if (!u || (!kept && (!u.active || u.role !== "admin"))) throw new UserError(HANDOVER_TEXT.userMissing);
    // Yalnız listede çıkan yönetici (handoverAdmins; kimlikle öbür hesabın adı okunmaz)
    if (!kept && !(await kasaKisisiYazilir(tx, input.id, { branchId, genelYonetici: genelYoneticiMi(me) }))) throw new UserError(HANDOVER_TEXT.userMissing);
    out = { name: kept && prev?.handedTo ? prev.handedTo : u.name, userId: u.id };
  }
  if (handedToMissing({ handedOver, to: out.name, prev })) throw new UserError(HANDOVER_TEXT.required);
  return out;
}

export interface WriteResult {
  row: CashReportRow;
  /** Yerine yenisi gelen sürüm (yeni raporda null) */
  prev: CashReportRow | null;
  /** Önceki sürümle farklar (yeni raporda boş) */
  changes: FieldChange[];
  /** Önceki sürümün ertesi güne devri (sonraki raporun zinciri bu düzeltmeyle mi bozuldu) */
  prevCarry: number | null;
}

/**
 * Raporu yazar (işlemin içinde): yoksa ekler, varsa yeni sürüm olarak günceller (önceki sürümün kopyası aynı işlemde
 * cash_report_revisions'a). Denetimler: ekranda görülen sürüm, teslim ≤ sayılan, sayan, açılışın önceki devirle tutmaması
 * (nedeni notta), fotoğraflar (Z / POS, bağlanabilir, personelde kendisinin, rapor başına en çok 6).
 */
export async function writeCashReport(tx: CashTx, actor: CashActor, data: CashReportFields, o: WriteOptions): Promise<WriteResult> {
  if (data.handedOver > data.countedCash) throw new UserError(dilli(kasaHata, (m) => m.teslimEdilenSayilanNakittenFazla));
  // Metinlerin tutarı raporun şubesinin para biriminde (açılış notu, değişenler)
  const para = await kayitParasi(o.branchId);
  const prev = o.prev === undefined ? await lockCashReport(tx, data.date, o.branchId) : o.prev;
  assertRevision(prev, o.revision);
  // Yeni rapor şubenin para kaydıdır: şube satırı kilitli, para birimi raporun tutarlarınınki (K-05)
  if (!prev) await paraKaydiKilidi(tx, para.birim, o.branchId);
  // Yazarkasa alanları: gönderilmeyen anahtar kayıtlı değeri korur; kural formla aynı (okcFormError), döküm normal biçimde.
  // Mobil para (Diğer'in içindeki pay) yalnız özelliği açık şubede, Diğer'i aşmadan (withMobileOf)
  const okc = withMobileOf(withOkcOf(data, prev), prev, await mobilParaSubede(o.branchId));
  if (okcFormError(okc)) throw new UserError(ikiDilde((dil) => okcFormError(okc, dil) ?? ""));
  const okcVat = normalizeVat(okc.okcVat);
  const handed = await resolveHandedTo(tx, actor, o.branchId, data.handedOver, o.handedTo, prev);
  const submitter = o.submittedBy ?? { id: actor.id, name: actor.name };
  // Kasayı sayan: etkin bir kullanıcı ya da raporda zaten kayıtlı olan (sonradan pasif olsa da)
  const counterId = o.countedBy ?? submitter.id ?? actor.id;
  const counter = await resolveCounter(tx, actor, o.branchId, counterId, prev ? (prev.countedBy ?? prev.submittedBy) : o.keepCounter ? counterId : null);
  // Açılış önceki raporun devriyle tutmuyorsa nedeni nota yazılır (yeni raporda ya da açılış değiştiyse)
  const check = o.skipOpeningNote ? null : carryCheck(data.date, data.openingCash, await carryBefore(tx, data.date, o.branchId));
  if (check && openingNeedsNote({ check, openingCash: data.openingCash, prevOpening: prev?.openingCash ?? null, note: data.note })) {
    throw new UserError(ikiDilde((dil) => kasaHata(dil).acilisOncekiGununDevrindenFarkli(carryDiffText(check, para, dil))));
  }
  // Yerine yenisi gelen sürüm geçmişe: satır kilitliyken aynı işlemde (iki gönderim bir sürümü kaybetmez)
  if (prev) {
    await tx.insert(s.cashReportRevisions).values({
      reportId: prev.id,
      date: prev.date,
      revision: prev.revision,
      data: revisionDataOf(prev),
      submittedBy: prev.submittedBy,
      submittedByName: prev.submittedByName,
      submittedAt: prev.updatedAt,
    });
  }
  const values = {
    ...okc,
    discounts: data.discounts ?? null,
    okcVat: okcVat.length ? okcVat : null,
    cashDiff: computeCash(okc).cashDiff,
    handedTo: handed.name,
    handedToUserId: handed.userId,
    submittedBy: submitter.id,
    submittedByName: submitter.name,
    countedBy: counter.id,
    countedByName: counter.name,
    emailStatus: null,
    emailError: null,
    updatedAt: new Date(),
  };
  const [written] = prev
    ? await tx
        .update(s.cashReports)
        .set({ ...values, revision: prev.revision + 1 })
        .where(eq(s.cashReports.id, prev.id))
        .returning()
    : await tx.insert(s.cashReports).values({ ...values, branchId: o.branchId }).returning();
  let row = written;
  // Yeni rapor: gün açık demektir (kapalı işareti ve bildirimi kalkar); önceki gün kapalı işaretliyse Z no ve açılış
  // sürekliliği denetlenir (src/server/closed-days.ts)
  if (!prev) {
    await onReportSaved(tx, row.date, new Date(), row.branchId);
    await onNextReport(tx, row);
  }
  // Fotoğraflar kanıttır: yalnız eklenir (yeniden gönderimde eskileri bağlı kalır), rapor gününden 180 gün saklanır
  // (geçmiş bir güne sonradan eklenen bugünden)
  const ids = [...new Set(o.photos ?? [])];
  // AsilPOS günü: sayım yokken eklenip bekleyen gün sonu fotoğrafları elle girilen bu rapora bağlanır (kaybolmaz)
  let okcLinked = !prev && (await adoptPendingDayPhotos(tx, row)) > 0;
  if (ids.length) {
    const linked = await tx.select({ kind: s.cashReportPhotos.kind }).from(s.cashReportPhotos).where(eq(s.cashReportPhotos.reportId, row.id));
    if (linked.length + ids.length > MAX_REPORT_PHOTOS) throw new UserError(dilli(kasaHata, (m) => m.birRaporaEnCokFotograf(MAX_REPORT_PHOTOS)));
    let okcCount = linked.filter((l) => l.kind === "kasa-okc").length;
    for (const id of ids) {
      const p = await getPhoto(id, tx);
      // kasa-okc: yazarkasa Z'si; geçişte eski sayfanın banka POS fotoğrafı da sunucuda kasa-okc olur (okc-z.md D2)
      // Başkasının fotoğrafı: yalnız yönetici; müdür onayladığı geç raporun fotoğraflarını (heldBy) bağlar (linksAnyPhoto)
      // yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi eylemde ve çekirdekte denetlenir
      if (!p || (p.kind !== "kasa-z" && p.kind !== "kasa-pos" && p.kind !== "kasa-okc") || !linkable(p) || (!linksAnyPhoto(actor, o.heldBy !== undefined) && p.createdBy !== actor.id)) {
        throw new UserError(dilli(kasaHata, (m) => m.fotografBulunamadiYaDaSuresi));
      }
      // Yazarkasa Z bölümüne en çok 3 fotoğraf (uzun fişin parçaları)
      if (p.kind === "kasa-okc" && ++okcCount > MAX_OKC_PHOTOS) throw new UserError(OKC_PHOTOS_TEXT);
      // Onay bekleyen bir isteğin (geç rapor) fotoğrafı başka bir kayda bağlanmaz
      await assertNotHeld(tx, id, o.heldBy);
      await tx.insert(s.cashReportPhotos).values({ reportId: row.id, photoId: id, kind: p.kind });
      await keepPhoto(id, linkedUntil(p.kind, data.date, todayTR()), tx);
      if (p.kind === "kasa-okc") okcLinked = true;
    }
  }
  // Sunucu sütunları (kümülatif, yazarkasa dışı tahsilat; plan §6.1, D10): yeni raporda, yazarkasa fotoğrafı bağlanınca ya
  // da yazarkasa Z no'su veya günlük toplamı değişince yeniden hesaplanır. Başka bir düzeltme onlara dokunmaz: yöneticinin
  // temizlediği kümülatif, rapor yeni bir yazarkasa okumasıyla ya da değişen Z no / toplamla yeniden yazılana kadar boş kalır
  if (!prev || okcLinked || (prev.okcZNo ?? null) !== (row.okcZNo ?? null) || (prev.okcTotal ?? null) !== (row.okcTotal ?? null)) {
    const server = await okcServerColumns(tx, row);
    if (server.okcCumTotal !== row.okcCumTotal || server.okcCumVat !== row.okcCumVat || server.okcOutside !== row.okcOutside) {
      [row] = await tx.update(s.cashReports).set(server).where(eq(s.cashReports.id, row.id)).returning();
    }
  }
  return {
    row,
    prev,
    changes: prev ? revisionChanges(revisionDataOf(prev), revisionDataOf(row), para) : [],
    prevCarry: prev ? kurus(prev.countedCash - prev.handedOver) : null,
  };
}

/**
 * Raporun sunucu sütunları (plan §6.1, D10; src/lib/okc-z.ts okcCumulativeToStore): rapora bağlı yazarkasa Z
 * fotoğraflarının okumalarından. Okunan Z no kaydedilen Z no'ya ve okunan günlük toplam kaydedilen toplama (±0,01) eşit
 * değilse (elle düzeltilmiş ya da elle girilmiş rapor) üçü de boş; kümülatif yalnız inandırıcıysa (zincir tutuyor, ilk
 * kümülatif ya da aradaki girilmemiş Z'lerle büyümüş), zincir son saklanan kümülatife bağlanır (previousOkc). Yazarkasa
 * dışı tahsilat 1 ₺'yi geçerse
 */
/**
 * AsilPOS gününün bekleyen gün sonu fotoğrafları (asilpos_day_ends.pending_photos: AsilPOS sayımsız kapandı, rapor yokken
 * personel ekledi) günün raporuna bağlanır ve bekleyen liste boşalır. Otomatik rapor kendi yolunda bağlar
 * (src/server/asilpos/foto.ts linkPendingPhotos); bu, rapor elle girildiğinde (formun kaydı ya da AsilPOS'un sonraki
 * gönderiminde elle girilmiş rapor) fotoğrafın sahipsiz kalmaması içindir. Sınırı aşan ya da bulunamayan fotoğraf
 * atlanır (kayıt düşmez). Bağlananların sayısı
 */
export async function adoptPendingDayPhotos(tx: CashTx, row: CashReportRow, now = new Date()): Promise<number> {
  const [state] = await tx
    .select({ pending: s.asilposDayEnds.pendingPhotos })
    .from(s.asilposDayEnds)
    .where(and(eq(s.asilposDayEnds.date, row.date), eq(s.asilposDayEnds.branchId, row.branchId)))
    .for("update")
    .limit(1);
  if (!state?.pending.length) return 0;
  const linked = await tx.select({ id: s.cashReportPhotos.photoId, kind: s.cashReportPhotos.kind }).from(s.cashReportPhotos).where(eq(s.cashReportPhotos.reportId, row.id));
  let total = linked.length;
  let okc = linked.filter((l) => l.kind === "kasa-okc" || l.kind === "kasa-pos").length;
  let adopted = 0;
  for (const id of state.pending) {
    if (linked.some((l) => l.id === id)) continue;
    const p = await getPhoto(id, tx);
    if (!p || (p.kind !== "kasa-okc" && p.kind !== "kasa-pos")) continue;
    if (total >= MAX_REPORT_PHOTOS || okc >= MAX_OKC_PHOTOS) break;
    await tx.insert(s.cashReportPhotos).values({ reportId: row.id, photoId: id, kind: p.kind });
    await keepPhoto(id, linkedUntil("kasa-okc", row.date, todayTR(now)), tx);
    total++;
    okc++;
    adopted++;
  }
  await tx
    .update(s.asilposDayEnds)
    .set({ pendingPhotos: [], updatedAt: now })
    .where(and(eq(s.asilposDayEnds.date, row.date), eq(s.asilposDayEnds.branchId, row.branchId)));
  return adopted;
}

export async function okcServerColumns(tx: CashTx, row: CashReportRow): Promise<{ okcCumTotal: number | null; okcCumVat: number | null; okcOutside: number | null }> {
  const none = { okcCumTotal: null, okcCumVat: null, okcOutside: null };
  if (!row.okcZNo || row.okcTotal === null) return none;
  const read = await okcReadOfReport(tx, row.id, row.date, await kayitParasi(row.branchId, tx));
  if (!read) return none;
  // Kümülatif zinciri raporun kendi kasasının (şubenin) zinciridir: başka şubenin yazarkasası karışmaz
  const { cum } = await previousOkc(row.date, tx, row.branchId);
  const out = okcCumulativeToStore({
    savedZNo: row.okcZNo,
    savedTotal: row.okcTotal,
    readZNo: read.zNo,
    readTotal: read.total,
    readVatTotal: read.vatTotal,
    cumTotal: read.cumTotal,
    cumVat: read.cumVat,
    outside: read.outside,
    prevCum: cum,
  });
  return { okcCumTotal: out.cumTotal, okcCumVat: out.cumVat, okcOutside: out.outside };
}

/**
 * Yöneticinin "Kümülatifi temizle"si (plan §3.7, §6.1): yanlış okunup saklanmış kümülatifin iki sütununu boşaltır; zincir
 * bir önceki saklanan kümülatife bağlanır. Raporun sürümü ve gönderim anı değişmez (personelin yazdığı alan değil),
 * işlem geçmişine düşer (aynı işlemde). Yalnız yönetici
 */
export async function clearOkcCumulativeCore(db: DB, me: CashActor, reportId: number, hooks: WriteHooks = {}): Promise<{ date: string; cumTotal: number | null; cumVat: number | null }> {
  // yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi eylemde ve çekirdekte denetlenir
  if (me.role !== "admin") throw new UserError(dilli(kasaHata, (m) => m.kumulatifiYalnizYoneticiTemizler));
  return db.transaction(async (tx) => {
    // Çağıranın aynı işlemdeki denetimi (panelin kapalı ay kilidi, src/server/closed-period.ts); kasanın yolu vermez
    await hooks.beforeWrite?.(tx);
    const [row] = await tx.select().from(s.cashReports).where(eq(s.cashReports.id, reportId)).for("update").limit(1);
    if (!row) throw new UserError(dilli(kasaHata, (m) => m.raporBulunamadi));
    if (row.okcCumTotal === null && row.okcCumVat === null) throw new UserError(dilli(kasaHata, (m) => m.buRapordaSaklanmisKumulatifYok));
    await tx.update(s.cashReports).set({ okcCumTotal: null, okcCumVat: null }).where(eq(s.cashReports.id, row.id));
    const { money } = await kayitParasi(row.branchId, tx);
    const detail = [
      longDateTR(row.date),
      row.okcZNo ? `Banka POS Z no ${row.okcZNo}` : null,
      row.okcCumTotal !== null ? `kümülatif ${money(row.okcCumTotal)}` : null,
      row.okcCumVat !== null ? `KDV ${money(row.okcCumVat)}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    await tx.insert(s.activityLog).values({ userName: me.name, userId: me.id, action: "Yazarkasa kümülatifi temizlendi", detail, via: currentVia(), branchId: row.branchId });
    return { date: row.date, cumTotal: row.okcCumTotal, cumVat: row.okcCumVat };
  });
}

export type SaveResult =
  | ({ kind: "saved" } & WriteResult)
  | { kind: "needsApproval"; request: "kasa-duzeltme"; gate: "kilitli" | "gec" }
  | { kind: "needsApproval"; request: "kasa-gec"; gate: "gec" };

/**
 * Formdan gönderilen raporu kaydeder (personel ve yönetici; submitCashReport). İleri gün yok; personel yalnız bugünü ve
 * dünü girer. Personelin kayıtlı rapordaki değişikliği kapıdan geçer (staffCashGate): ertesi günün raporu girildiyse
 * (kilitli) ya da iş günü kapandıktan sonra kasa alanı veya sayan değiştiyse hiçbir şey yazılmaz, "needsApproval" döner
 * ve form yazılanları koruyarak düzeltme önerisine geçer (src/server/cash/requests.ts). Kendi silme isteği bekleyen
 * raporu personel düzenleyemez. Gün bu arada personelin penceresinden çıktıysa (05:00 dönüşü) ve raporu yoksa geç
 * rapor olur: hiçbir şey yazılmaz, "needsApproval" (kasa-gec) döner, form geç rapora geçer (src/server/cash/late.ts).
 * Yeni rapor aynı günün bekleyen geç rapor isteklerini kapatır ("Yönetici günü kendisi girdi"; fotoğrafları 30 gün).
 */
export async function saveCashReport(db: DB, me: CashActor, input: ReportInput, now = new Date(), hooks: WriteHooks = {}): Promise<SaveResult> {
  const { revision, photos, countedBy, handedTo, ...form } = input;
  // Raporun şubesi: formun gösterdiği kasa (docs/SUBE.md › Yazarken hangi şube). submitCashReport formun kasasını
  // doğrular ve bunu onun kapsamında çağırır (formTillBranch, withBranchScope): gönderim anındaki çerez başka sekmede
  // değişmiş olabilir. Gün bir kez değil, şube başına bir kez girilir
  const branchId = await currentTillBranch();
  const data = okcFieldsIn(form);
  if (data.date > businessDate(now)) throw new UserError(dilli(kasaHata, (m) => m.ileriBirGununRaporuGirilemez));
  const para = await kayitParasi(branchId);
  tamTutarOlmali(data, para);
  // yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi eylemde ve çekirdekte denetlenir
  if (me.role !== "admin" && !staffCanReport(data.date, now)) {
    // 05:00 dönüşü: dünün formu artık geç rapor (yöneticinin onayıyla); yazılanlar formda kalır
    if (revision === 0 && staffLateDay(data.date, now)) {
      const [had] = await db
        .select({ id: s.cashReports.id })
        .from(s.cashReports)
        .where(and(eq(s.cashReports.date, data.date), eq(s.cashReports.branchId, branchId)))
        .limit(1);
      if (!had) return { kind: "needsApproval", request: "kasa-gec", gate: "gec" };
    }
    throw new UserError(dilli(kasaHata, (m) => m.personelYalnizBugununVeDunun));
  }
  return db.transaction(async (tx) => {
    // Çağıranın aynı işlemdeki denetimi (panelin kapalı ay kilidi, src/server/closed-period.ts); kasanın yolu vermez
    await hooks.beforeWrite?.(tx);
    await lockLateDay(tx, data.date, branchId);
    const prev = await lockCashReport(tx, data.date, branchId);
    // yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi eylemde ve çekirdekte denetlenir
    if (me.role !== "admin") {
      const asilpos = await staffAsilposRefusal(tx, data.date, branchId, prev);
      if (asilpos) throw new UserError(asilpos);
      await assertStaffOutNote(tx, data.date, branchId, data, prev);
    }
    // yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi eylemde ve çekirdekte denetlenir
    if (prev && me.role !== "admin") {
      assertRevision(prev, revision);
      if (await ownDeletePending(tx, me.id, data.date, branchId)) throw new UserError(CASH_REQUEST_TEXT.deletePending);
      // Ertesi günün raporu girildiyse (ertesi günün açılışı bu raporun devrine dayanır) ya da iş günü kapandıktan sonra
      // kasa alanı ya da sayan değiştiyse personel doğrudan kaydetmez: yöneticinin onayına gider
      const laterReport = await hasLaterReport(tx, data.date, branchId);
      const counter = await resolveCounter(tx, me, branchId, countedBy ?? me.id, prev.countedBy ?? prev.submittedBy);
      // Gönderilmeyen yazarkasa alanı (eski sayfa) ve mobil para kayıtlı değerdir, değişiklik sayılmaz
      const sent = withMobileOf(withOkcOf(data, prev), prev, await mobilParaSubede(branchId));
      const changes = revisionChanges(revisionDataOf(prev), { ...sent, discounts: sent.discounts ?? null, cashDiff: computeCash(sent).cashDiff, countedByName: counter.name }, para);
      const gate = staffCashGate({ date: data.date, now, hasReport: true, laterReport, changes });
      if (gate === "closed") throw new UserError(CASH_REQUEST_TEXT.closed);
      if (gate === "request") return { kind: "needsApproval" as const, request: "kasa-duzeltme" as const, gate: laterReport ? ("kilitli" as const) : ("gec" as const) };
    }
    // Kör sayım (Tuzla; docs/KASA-RAPORU.md › Kör sayım): personelin doğrudan yazımında sayılan nakit kilitli sayıma eşit
    // (değişmeyen kayıtlı sayılan da geçer). Onaya giden değişiklik yukarıda döndü: yöneticinin onayından geçer
    // yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi eylemde ve çekirdekte denetlenir
    if (me.role !== "admin") await assertBlindCount(tx, data.date, branchId, data.countedCash, prev?.countedCash ?? null);
    const out = await writeCashReport(tx, me, data, { revision, countedBy, photos, prev, branchId, handedTo });
    // Gün artık raporlu: bekleyen geç rapor istekleri kapanır (reddedilmez), Z fotoğrafları kanıt olarak 30 gün kalır
    if (!prev) {
      // Yalnız bu şubenin günü: başka şubenin aynı gün için bekleyen geç raporu açık kalır
      // yönetici-kapsamı: sube yazım düzeyi; kaydın şubesi eylemde ve çekirdekte denetlenir
      await supersede(tx, { kinds: ["kasa-gec"], subject: cashDaySubject(data.date, branchId) }, me.role === "admin" ? "Yönetici günü kendisi girdi" : "Bu günün raporu girildi", now, DELETED_REPORT_DAYS);
    }
    return { kind: "saved" as const, ...out };
  });
}

/**
 * Kasa e-postasının gönderim anındaki alıcıları: kayıtlı adreslerden personel hesabının ya da pasif hesabın adresi düşer
 * (ayarlar kaydedildikten sonra personele indirilen, pasif yapılan ya da personel hesabı açılan adres: kasa e-postasında
 * karaoke ön ödemesi var). Hesabı olmayan adres (muhasebeci) kalır. Kural ayarı kaydederken de denetlenir
 * (updateCashSettings); gönderim ona güvenmez. Sıra korunur. Düşenler `dropped`ta (yönetici zilde ve ayarda görür;
 * src/lib/notify-recipients.ts). `branchId`: raporun şubesi (şubelerle sınırlı yönetici yalnız kendi şubesininkini alır).
 */
export async function cashEmailRecipients(db: DB | CashTx, emails: readonly string[], branchId?: string): Promise<string[]> {
  return (await sendableRecipients(db, emails, branchId ? { subeler: [branchId] } : undefined)).to;
}

/**
 * Raporu siler (işlemin içinde; yönetici): fotoğrafların bağı kalkar, 30 gün daha saklanır; önceki sürümleri raporla
 * gider (cascade). Aynı günün bekleyen düzeltme, silme ve fotoğraf kaldırma istekleri kapanır ("Rapor silindi";
 * reddedilmez), silmeyi onaylanan istek (`exceptRequestId`) hariç. Silinen raporun değerleri dönüşte (işlem
 * geçmişine yazılır).
 */
export async function removeCashReport(tx: CashTx, id: number, o: { exceptRequestId?: number } = {}) {
  const links = await tx.select({ photoId: s.cashReportPhotos.photoId }).from(s.cashReportPhotos).where(eq(s.cashReportPhotos.reportId, id));
  for (const l of links) await releasePhoto(l.photoId, DELETED_REPORT_DAYS, tx);
  const [row] = await tx.delete(s.cashReports).where(eq(s.cashReports.id, id)).returning({
    date: s.cashReports.date,
    zTotal: s.cashReports.zTotal,
    countedCash: s.cashReports.countedCash,
    cashDiff: s.cashReports.cashDiff,
    by: s.cashReports.submittedByName,
    countedByName: s.cashReports.countedByName,
    branchId: s.cashReports.branchId,
  });
  if (!row) throw new UserError(dilli(kasaHata, (m) => m.raporBulunamadi));
  // Yalnız bu raporun istekleri: şubenin günündeki düzeltme ve silme, raporun fotoğraflarının kaldırma istekleri. Gün
  // ile kapatılsaydı Tuzla'nın raporu silinince Marina'nın aynı gündeki istekleri de kapanırdı
  const superseded = [
    ...(await supersede(tx, { kinds: ["kasa-duzeltme", "kasa-silme"], subject: cashDaySubject(row.date, row.branchId), exceptId: o.exceptRequestId }, "Rapor silindi")),
    ...(await supersede(tx, { kinds: ["foto-kaldir"], subjects: links.map((l) => `foto:${l.photoId}`), exceptId: o.exceptRequestId }, "Rapor silindi")),
  ].sort((a, b) => a - b);
  return { row, photos: links.length, superseded };
}
