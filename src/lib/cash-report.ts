import { kasaHal, kasaIc } from "./asilpos/kasa-adi";
import { DEFAULT_BRANCH_ID } from "./branches";
import { CASH_OUT_LINES_SHOWN, cashOutNoteText, cashOutShortLine, type CashOutLine } from "./cash-outs";
import { dayRevenue } from "./cash-revenue";
import { markaAdi, type EpostaMarkasi } from "./eposta-marka";
import type { Dil } from "./dil";
import { paraDilde } from "./dil/ortak-bicim";
import type { ParaBicimi } from "./format";
import { moreLess, okcFromDevice, okcHasFigures, okcReconcile, sameVat, type OkcReconcileLine, type OkcReportFields, type OkcVatLine } from "./okc-z";
import { asilposDiffsLine, type AsilposDiff } from "./asilpos/diffs";
import { iadeTextLines, type IadeOzeti } from "./asilpos/iadeler";
import { staffAutoNote } from "./asilpos/foto";
import { blindNote, blindText } from "./asilpos/kor-kasa";
import { asilposKasaMetin } from "./asilpos/kasa-metin";
import { otomatikNotDilinde, yazarDilinde } from "./asilpos/otomatik-not";
import { photoDiffText, type PhotoDiff } from "./photo-read/kasa";
import { addDays, dayMonthTR, daysBetween, longDateTR, todayTR } from "./reminders";
import { handedOverLine } from "./teslim";
import { kurus } from "./money";
import { kasaRaporuMetin } from "./kasa-raporu-metin";
import { onayKasaEkMetin } from "./onaylar-kasa-ek-metin";
import { raporMetni } from "./rapor-metni-metin";
import { zilMetin } from "./zil-metin";

/**
 * Gün sonu kasa raporu (saf; testli: tests/kasa-raporu.test.ts). Personel her akşam ModPOS'un Z raporuna ve kasaya
 * bakıp girer; burada olması gereken nakit, kasa farkı (eksik / fazla), kart farkı ve ertesi güne devir hesaplanır,
 * WhatsApp'a yapıştırılacak ayrıntılı metin yazılır. Ayrıntı: docs/KASA-RAPORU.md.
 */

export interface CashReportFields {
  /** İş günü (YYYY-MM-DD) */
  date: string;
  zNo: string | null;
  receipts: number | null;
  /** Z raporu: toplam satış ve ödeme türleri */
  zTotal: number;
  cash: number;
  card: number;
  mealCard: number;
  online: number;
  other: number;
  /**
   * Mobil para (M-Pesa; şube özelliği `mobilpara`, yalnız Kenya; docs/KASA-RAPORU.md › Mobil para): `other`'ın İÇİNDEKİ pay,
   * toplamlara ayrıca girmez (computeCash değişmez). Boş ya da 0: yok, metin ve ekran bugünkü gibi. Alan sonradan geldi:
   * eski kopyalarda, istek yüklerinde ve özelliği kapalı şubenin formunda anahtar yok (boş sayılır)
   */
  mobileMoney?: number | null;
  /** Kasa: açılış (dünden devir), gün içinde giren ve çıkan, akşam sayılan, sayımdan sonra teslim edilen */
  openingCash: number;
  /**
   * Gün içinde kasaya giren: nakit satış dışında çekmeceye konan (bozuk para, nakit tahsilat, nakit bahşiş). Alan
   * sonradan geldi: eski jsonb kopyalarında (önceki sürümler, istek yükleri) yoktur, 0 sayılır
   */
  cashIn: number;
  cashOut: number;
  cashOutNote: string | null;
  countedCash: number;
  handedOver: number;
  /**
   * Banka gün sonu fişinin net toplamı (yazarkasa Z'sinin kart satırı değil); yazarkasa kartı da girilmediyse kart
   * karşılaştırılmaz. Yazarkasa bölümünden önceki raporlarda tek kart kanıtı ("Banka POS")
   */
  bankPos: number | null;
  /** Z raporundaki ödenmez / ikram tutarı (ciroya girmez); girilmediyse null */
  offRevenue: number | null;
  /**
   * Z raporundaki indirim toplamı (isteğe bağlı); girilmediyse null: ayın indirimine yalnız girilen günler gider.
   * Alan sonradan geldi: eski kopyalarda ve elle kurulan raporlarda olmayabilir (boş sayılır)
   */
  discounts?: number | null;
  note: string | null;
  /**
   * Yazarkasanın (banka POS) mali Z raporu (dalga 13; docs/planlar/okc-z.md §6.5): bölüm isteğe bağlı. Alanlar sonradan
   * geldi: eski kopyalarda, bekleyen eski isteklerde ve elle kurulan raporlarda olmayabilir (boş sayılır). Kümülatif ve
   * yazarkasa dışı tahsilat burada değil: sunucu sütunlarıdır, yalnız yöneticinin DTO'sunda
   */
  okcZNo?: string | null;
  okcReceipts?: number | null;
  okcTotal?: number | null;
  okcVatTotal?: number | null;
  /** Oran oran KDV dökümü: sıfır gruplar yok, orana göre sıralı */
  okcVat?: OkcVatLine[] | null;
  okcCash?: number | null;
  /** K.KARTI / KREDİ satırı (altındaki banka satırları hariç) */
  okcCard?: number | null;
  okcMealCard?: number | null;
  okcOther?: number | null;
}

/** Yazarkasa alanları (formun; sunucu sütunları değil), formdaki sırayla */
export const OKC_FORM_KEYS = ["okcZNo", "okcReceipts", "okcTotal", "okcVatTotal", "okcVat", "okcCash", "okcCard", "okcMealCard", "okcOther"] as const satisfies readonly (keyof CashReportFields)[];
export type OkcFormKey = (typeof OKC_FORM_KEYS)[number];

/**
 * AsilPOS gününde yazarkasadan geçmeyen satış ödemeleri (Faz 2; gövdenin `offDevice`'ı, src/lib/asilpos/prefill.ts
 * AsilposDay): mali fişi yazarkasada kesilmedi, yazarkasanın Z'sinde ve Pavo'nun banka gün sonunda yok. Kaydedilmez
 */
export interface CashOffDevice {
  card: number;
  cash: number;
  /** AsilPOS'un cihaz belgelerinin kartı (okc.card; src/lib/okc-z.ts okcFromDevice); eski gövdede yok */
  okcCard?: number | null;
}

/** Günün zayi ve ikram özeti (src/lib/waste.ts summarize): "2× Latte M, Süt 1 LT" */
export interface DayWaste {
  zayi: string | null;
  ikram: string | null;
}

/** Bu kadarın altındaki fark (bozuk para) "tutuyor" sayılır */
export const CASH_TOLERANCE = 1;

export type DiffKind = "short" | "over" | "even";


export function diffKind(diff: number): DiffKind {
  if (Math.abs(diff) < CASH_TOLERANCE) return "even";
  return diff < 0 ? "short" : "over";
}

/** "120 ₺ eksik", "30 ₺ fazla", "Kasa tutuyor" */
export function diffText(diff: number, para: ParaBicimi, dil: Dil = "tr"): string {
  const m = kasaRaporuMetin(dil);
  const k = diffKind(diff);
  return k === "even" ? m.cashReport.kasaTutuyor : `${para.money(Math.abs(diff))} ${k === "short" ? m.cashReport.eksik : m.cashReport.fazla}`;
}

export interface CashResult {
  /**
   * Ödeme türlerinin toplamı ve günün cirosundan farkı (tutmuyorsa yanlış yazılmış bir tutar var). Ödenmez / ikram
   * ödeme türü değildir: Z toplamı onu içeriyorsa fark cirodan ölçülür, yoksa Z toplamından (ikisi aynı şey)
   */
  paymentsTotal: number;
  paymentsDiff: number;
  /** Günün cirosu: Z toplamı − Z toplamının içindeki ödenmez / ikram (src/lib/cash-revenue.ts dayRevenue) */
  revenue: number;
  /** Z toplamından ciroya girmediği için düşülen ödenmez / ikram (0: Z toplamı zaten hariç ya da döküm kanıtlamıyor) */
  offInZTotal: number;
  /** Açılış + nakit satış + gün içinde giren − gün içinde çıkan */
  expectedCash: number;
  /** Sayılan − olması gereken: eksi eksik, artı fazla */
  cashDiff: number;
  kind: DiffKind;
  /** Sayılan − teslim edilen: ertesi günün açılışı */
  carryOver: number;
  /**
   * Kart farkı (docs/planlar/okc-z.md D5): yazarkasa kartı varsa o, yoksa banka gün sonu − ModPOS kart (ikisi de
   * girilmediyse null). Yazarkasa alanı boş eski raporda bugünkü sonuç birebir
   */
  cardDiff: number | null;
  /** Kart farkının kaynağı: yazarkasanın kart satırı, banka gün sonu ya da yok */
  cardSource: "okc" | "bank" | null;
}

/**
 * Raporun hesabı; olması gereken nakit her yerde buradan (form, döküm, e-posta, WhatsApp, istekler, AsilPOS'tan doldur).
 * Gün içinde giren eski jsonb kopyasında yoksa 0 (CashReportFields.cashIn).
 */
export function computeCash(
  f: Pick<CashReportFields, "zTotal" | "cash" | "card" | "mealCard" | "online" | "other" | "openingCash" | "cashIn" | "cashOut" | "countedCash" | "handedOver" | "bankPos" | "okcCard"> & {
    /** AsilPOS gününde kartla bahşiş + kartla cari tahsilatı (G11): banka POS'unda var, Z'nin kartında yok; kart farkı düşer */
    cardExtra?: number | null;
    /**
     * AsilPOS gününde yazarkasadan geçmeyen satış ödemeleri (Faz 2; withCardExtra): kartı Z'nin kartında var, yazarkasanın
     * kartında ve Pavo'nun banka gün sonunda yok; kart farkı Z'nin kartından düşerek ölçülür
     */
    offDevice?: CashOffDevice | null;
    /**
     * AsilPOS günü (gün sonu tam, 24 Kasım 2026; withCardExtra): kart farkı önce Pavo'nun banka gün sonuyla ölçülür.
     * Banka yoksa yazarkasa kartıyla: AsilPOS'un cihaz belgelerinden geldiyse (okcFromDevice; bahşiş ve tahsilat içermez)
     * bahşiş / tahsilat düşülmeden, elle yazıldıysa eskisi gibi düşülerek
     */
    cardBank?: boolean;
    /** Ödenmez / ikram (ciro dışı); verilmezse ciro = Z toplamı (eski kayıt, kısmi test nesnesi) */
    offRevenue?: number | null;
  },
): CashResult {
  const paymentsTotal = kurus(f.cash + f.card + f.mealCard + f.online + f.other);
  // Ciro: Z toplamı ödenmez / ikramı içeriyorsa (ödeme dökümü bunu söylüyorsa) düşülür; ödemeler ciroyla karşılaştırılır
  const { revenue, offInZTotal } = dayRevenue({ zTotal: f.zTotal, offRevenue: f.offRevenue ?? null, payments: paymentsTotal });
  const expectedCash = kurus(f.openingCash + f.cash + (f.cashIn ?? 0) - f.cashOut);
  const cashDiff = kurus(f.countedCash - expectedCash);
  const okcCard = f.okcCard ?? null;
  const bankPos = f.bankPos ?? null;
  const useBank = f.cardBank ? bankPos !== null : okcCard === null && bankPos !== null;
  const cardRef = useBank ? bankPos : okcCard;
  // Bahşiş ve cari tahsilatı bankadadır; ModPOS gününün yazarkasa kartında da (entegre POS), AsilPOS gününün belge kartında değil
  const extra = useBank || !(f.cardBank && okcFromDevice(okcCard, f.offDevice)) ? (f.cardExtra ?? 0) : 0;
  return {
    paymentsTotal,
    paymentsDiff: kurus(paymentsTotal - revenue),
    revenue,
    offInZTotal,
    expectedCash,
    cashDiff,
    kind: diffKind(cashDiff),
    carryOver: kurus(f.countedCash - f.handedOver),
    cardDiff: cardRef === null ? null : kurus(cardRef - (f.card - (f.offDevice?.card ?? 0)) - extra),
    cardSource: cardRef === null ? null : useBank ? "bank" : "okc",
  };
}

/** İş gününün döndüğü saat (Türkiye): gece bundan önce kapatılan gün bir önceki güne yazılır */
export const DAY_TURN_HOUR = 5;
/** Kasa raporunun "akşam" sayıldığı saat: bugünün raporu bundan sonra beklenir (zil ve Bugün ekranı) */
export const CASH_EVENING_HOUR = 20;

/** Türkiye saatiyle saat (0–23) */
export function trHour(now: Date = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", hourCycle: "h23" }).format(now));
}

/**
 * Akşam (20:00 ve sonrası) ya da gece 05:00'ten önce: bugünün kasa raporu beklenir (zil ve Bugün aynı kurala bakar).
 * `eveningHour`: şubenin saati (şube ayarı isletme.takvim, Çalışma takvimi; docs/SUBE.md › Şube başına ayarlar)
 */
export function isCashEvening(now: Date = new Date(), eveningHour: number = CASH_EVENING_HOUR): boolean {
  const hour = trHour(now);
  return hour >= eveningHour || hour < DAY_TURN_HOUR;
}

/**
 * Formdaki iş günü: gece 05:00'ten önce kapatılan gün bir önceki güne yazılır (kafe gece yarısından sonra kapanabilir).
 * Türkiye saatiyle.
 */
export function businessDate(now: Date = new Date()): string {
  const today = todayTR(now);
  return trHour(now) < DAY_TURN_HOUR ? addDays(today, -1) : today;
}

/** Personelin rapor girebileceği günler: iş günü ve bir önceki gün (unutulan akşam ertesi gün girilir) */
export function staffCanReport(date: string, now: Date = new Date()): boolean {
  const day = businessDate(now);
  return date === day || date === addDays(day, -1);
}

/**
 * Personel bu günün kasasına (rapor, kasadan çıkanlar, fotoğraflar) hâlâ dokunabilir mi: bugün ve dün; ama günün raporu
 * varken sonraki bir günün raporu da girildiyse artık yalnız yönetici düzeltir (ertesi günün açılışı bu raporun devrine
 * dayanır). Unutulan dünü girmek serbest: o günün raporu yoksa kilit yok. Kasa sayfası, rapor eylemi, kasadan
 * çıkanlar ve fotoğraflar (src/server/photo-read/rules.ts staffDayOpen) aynı kuralı kullanır.
 */
export function staffDayEditable(date: string, state: { hasReport: boolean; laterReport: boolean }, now: Date = new Date()): boolean {
  return staffCanReport(date, now) && !(state.hasReport && state.laterReport);
}

// ---------------------------------------------------------------- Açılış ↔ önceki devir

/** Açılışın önceki raporun ertesi güne devriyle karşılaştırması (yalnız tutmadığında üretilir) */
export interface CarryCheck {
  /** Denetlenen raporun günü */
  date: string;
  /** Önceki raporun günü ve ertesi güne devri */
  prevDate: string;
  carry: number;
  opening: number;
  /** Açılış − devir: eksi az, artı fazla */
  diff: number;
  /** İki rapor arasında rapor girilmemiş gün */
  gapDays: number;
}

/**
 * Açılış önceki raporun devriyle tutuyor mu (1 ₺ altı tutar). Önceki rapor yoksa ya da tutuyorsa null. Okurken
 * hesaplanır: ertesi günün açılışını kullandıktan sonra düzeltilen bir önceki gün de yakalanır.
 */
export function carryCheck(date: string, openingCash: number, prev: { date: string; amount: number } | null): CarryCheck | null {
  if (!prev) return null;
  const diff = kurus(openingCash - prev.amount);
  if (Math.abs(diff) < CASH_TOLERANCE) return null;
  return { date, prevDate: prev.date, carry: prev.amount, opening: openingCash, diff, gapDays: Math.max(0, daysBetween(prev.date, date) - 1) };
}

/** "120 ₺ az", "30 ₺ fazla" (açılış devre göre) */
export function carryDiffText(c: Pick<CarryCheck, "diff">, para: ParaBicimi, dil: Dil = "tr"): string {
  const m = kasaRaporuMetin(dil);
  return `${para.money(Math.abs(c.diff))} ${c.diff < 0 ? m.cashReport.az : m.cashReport.fazla}`;
}

/**
 * Raporların açılış ↔ devir zinciri (günden güne listesi): her raporun açılışı kendinden önceki raporun devriyle.
 * `before`: listenin ilk raporundan önceki son raporun devri (previousCarryOver). Yalnız tutmayanlar, denetlenen
 * raporun gününe göre.
 */
export function carryChecks(
  reports: Pick<CashReportFields, "date" | "openingCash" | "countedCash" | "handedOver">[],
  before: { date: string; amount: number } | null,
): Map<string, CarryCheck> {
  const out = new Map<string, CarryCheck>();
  let prev = before;
  for (const r of [...reports].sort((a, b) => a.date.localeCompare(b.date))) {
    const c = carryCheck(r.date, r.openingCash, prev);
    if (c) out.set(r.date, c);
    prev = { date: r.date, amount: kurus(r.countedCash - r.handedOver) };
  }
  return out;
}

/** Şubenin günü: birden çok şubenin raporları birlikteyken ("Tümü") günle değil bununla eşlenir */
export const branchDayKey = (branchId: string, date: string) => `${branchId}:${date}`;

/**
 * Birden çok şubenin raporlarının açılış ↔ devir zinciri ("Tümü"): her şubenin zinciri kendi içinde (Marina'nın
 * açılışı Tuzla'nın deviriyle karşılaştırılmaz; docs/SUBE.md › Kasa raporu). `beforeOf`: şubenin listedeki ilk
 * raporundan önceki son raporun devri. Anahtar `branchDayKey(şube, gün)`.
 */
export function carryChecksByBranch(
  reports: (Pick<CashReportFields, "date" | "openingCash" | "countedCash" | "handedOver"> & { branchId: string })[],
  beforeOf: (branchId: string) => { date: string; amount: number } | null,
): Map<string, CarryCheck> {
  const out = new Map<string, CarryCheck>();
  for (const branchId of new Set(reports.map((r) => r.branchId))) {
    const own = reports.filter((r) => r.branchId === branchId);
    for (const [date, c] of carryChecks(own, beforeOf(branchId))) out.set(branchDayKey(branchId, date), c);
  }
  return out;
}

/** Bu günün devriyle tutmayan sonraki rapor (zincirdeki denetimlerden) */
export function nextCheckOf(checks: Iterable<CarryCheck>, date: string): CarryCheck | null {
  for (const c of checks) if (c.prevDate === date) return c;
  return null;
}

/**
 * Açılış devirle tutmuyorsa not zorunlu: yalnız rapor yeniyse ya da açılış değiştiyse (tutmayan eski bir raporda Z
 * yazım hatasını düzeltmek engellenmez). `prevOpening`: kayıtlı raporun açılışı (yeni raporda null).
 */
export function openingNeedsNote(o: { check: CarryCheck | null; openingCash: number; prevOpening: number | null; note: string | null }): boolean {
  if (!o.check || (o.note ?? "").trim()) return false;
  return o.prevOpening === null || Math.abs(o.openingCash - o.prevOpening) >= 0.005;
}

// ---------------------------------------------------------------- Düzeltmeler (önceki sürümler)

/** Önceki sürümün kopyası (cash_report_revisions.data): formun alanları, kasa farkı ve sayan */
export type CashRevisionData = CashReportFields & { cashDiff: number; countedByName: string | null };

type ChangeKey = Exclude<keyof CashRevisionData, "date" | "cashDiff">;

/** Değişiklik listesindeki adlar ve sıra: önce kasa (nakit), sonra ModPOS Z raporu, yazarkasa (banka POS) Z'si, kart ve notlar */
export const changeLabels = (dil: Dil = "tr"): Record<ChangeKey, string> => {
  const m = kasaRaporuMetin(dil);
  return {
    openingCash: m.cashReport.acilis,
    cash: m.cashReport.nakitSatis,
    cashIn: m.cashReport.gunIcindeGiren,
    cashOut: m.cashReport.gunIcindeCikan,
    countedCash: m.cashReport.sayilanNakit,
    handedOver: m.cashReport.teslimEdilen,
    zTotal: m.cashReport.toplamSatis,
    card: m.cashReport.kart,
    mealCard: m.cashReport.yemekKarti,
    online: "Online",
    other: m.cashReport.diger,
    mobileMoney: m.cashReport.mobilPara,
    discounts: m.cashReport.indirim,
    offRevenue: m.cashReport.odenmezIkram,
    okcTotal: m.cashReport.yazarkasaToplam,
    okcCash: m.cashReport.yazarkasaNakit,
    okcCard: m.cashReport.yazarkasaKart,
    okcMealCard: m.cashReport.yazarkasaYemekKarti,
    okcOther: m.cashReport.yazarkasaDiger,
    okcVatTotal: m.cashReport.yazarkasaKdv,
    okcVat: m.cashReport.kdvDokumu,
    bankPos: m.cashReport.bankaGunSonu,
    zNo: "Z no",
    receipts: m.cashReport.fisSayisi,
    okcZNo: m.cashReport.yazarkasaZNo,
    okcReceipts: m.cashReport.yazarkasaFisSayisi,
    cashOutNote: m.cashReport.neyeCikti,
    note: m.cashReport.not,
    countedByName: m.cashReport.sayan,
  };
};
export const CHANGE_LABELS = changeLabels();

/**
 * Kasadaki nakdi değiştiren alanlar ve kasayı sayan: bunlar iş günü kapandıktan sonra değişirse yönetici uyarılır,
 * personel ertesi gün yalnız yönetici onayıyla değiştirir (staffCashGate)
 */
export const SENSITIVE: readonly ChangeKey[] = ["openingCash", "cash", "cashIn", "cashOut", "countedCash", "handedOver", "countedByName"];

const TEXT_FIELDS: readonly ChangeKey[] = ["cashOutNote", "note"];
const PLAIN_FIELDS: readonly ChangeKey[] = ["zNo", "receipts", "okcZNo", "okcReceipts", "countedByName"];
/**
 * Değeri yazılmadan "… değişti" diye gösterilenler: metin alanları ve KDV dökümü (bir dizi: metin ya da sayı gibi
 * karşılaştırılmaz, sameVat; docs/planlar/okc-z.md §6.5)
 */
const QUIET_FIELDS: readonly ChangeKey[] = [...TEXT_FIELDS, "okcVat"];

export interface FieldChange {
  key: ChangeKey;
  label: string;
  /** Önceki ve yeni değer (metin alanında boş: yalnız "değişti" yazılır) */
  from: string;
  to: string;
  sensitive: boolean;
}

/**
 * Eksik alan (eski bir kopyada olmayan) boş sayılır; gün içinde giren 0 (alan gelmeden önce giren yazılmazdı: eski
 * kopyayla ilk düzeltmede "Gün içinde giren — → 0 ₺" görünmez); mobil paranın 0'ı boş (yok)
 */
const valueOf = (d: Partial<CashRevisionData>, k: ChangeKey) => (k === "cashIn" ? (d.cashIn ?? 0) : k === "mobileMoney" ? mobileMoneyOf(d) || null : (d[k] ?? null));

/**
 * İki sürüm arasındaki değişiklikler. Tutarlar 0,005 hassasiyetle, boş "—"; metin alanı (not, neye çıktı) içeriği
 * yazılmadan "Not değişti". Değişiklik yoksa boş liste.
 */
export function revisionChanges(before: Partial<CashRevisionData>, after: Partial<CashRevisionData>, para: ParaBicimi, dil: Dil = "tr"): FieldChange[] {
  const out: FieldChange[] = [];
  for (const key of Object.keys(changeLabels(dil)) as ChangeKey[]) {
    const quiet = QUIET_FIELDS.includes(key);
    if (key === "okcVat") {
      // Döküm sıralı ve kuruşa yuvarlı karşılaştırılır: aynı döküm farklı sırada değişmemiştir, boş ve [] eşit
      if (!sameVat(before.okcVat, after.okcVat)) out.push({ key, label: changeLabels(dil)[key], from: "", to: "", sensitive: false });
      continue;
    }
    const a = valueOf(before, key) as string | number | null;
    const b = valueOf(after, key) as string | number | null;
    const text = TEXT_FIELDS.includes(key) || PLAIN_FIELDS.includes(key);
    const same = text
      ? String(a ?? "").trim() === String(b ?? "").trim()
      : (a === null && b === null) || (a !== null && b !== null && Math.abs(Number(a) - Number(b)) < 0.005);
    if (same) continue;
    const shown = (v: string | number | null) => (v === null || v === "" ? "—" : PLAIN_FIELDS.includes(key) ? (key === "countedByName" ? yazarDilinde(String(v), dil) : String(v)) : para.money(Number(v)));
    out.push({ key, label: changeLabels(dil)[key], from: quiet ? "" : shown(a), to: quiet ? "" : shown(b), sensitive: SENSITIVE.includes(key) });
  }
  return out;
}

/** "Sayılan nakit: 2.880 ₺ → 2.980 ₺", metin alanında ve KDV dökümünde "Not değişti" (`colon: false`: iki noktasız, satır içi) */
export function changeLine(c: FieldChange, colon = true, dil: Dil = "tr"): string {
  const m = kasaRaporuMetin(dil);
  if (QUIET_FIELDS.includes(c.key)) return m.cashReport.degisti(c.label);
  return `${c.label}${colon ? ":" : ""} ${c.from} → ${c.to}`;
}

/** "Sayılan nakit 2.880 ₺ → 2.980 ₺; Not değişti" */
export function changesText(changes: FieldChange[], dil: Dil = "tr"): string {
  return changes.map((c) => changeLine(c, false, dil)).join("; ");
}

/** İş günü kapandıktan sonra (ertesi gün 05:00'ten sonra) yapılan gönderim */
export function isLateEdit(date: string, submittedAt: Date): boolean {
  return businessDate(submittedAt) > date;
}

/**
 * Personelin kayıtlı rapordaki değişikliği nasıl kaydedilir (docs/KASA-RAPORU.md › Sonradan düzeltme ve silme isteği):
 * "direct" doğrudan, "request" yöneticinin onayına giden istek, "closed" personele kapalı. Rapor yoksa (unutulan dünü
 * girmek) doğrudan. Ertesi günün raporu girildiyse (kilitli gün) her değişiklik istek; iş günü kapandıktan sonra
 * (ertesi gün 05:00'ten sonra) kasa alanı ya da sayan değişirse istek; metin ve Z alanları doğrudan.
 */
export function staffCashGate(o: { date: string; now: Date; hasReport: boolean; laterReport: boolean; changes: readonly Pick<FieldChange, "sensitive">[] }): "direct" | "request" | "closed" {
  if (!staffCanReport(o.date, o.now)) return "closed";
  if (!o.hasReport) return "direct";
  if (o.laterReport) return o.changes.length ? "request" : "direct";
  return isLateEdit(o.date, o.now) && o.changes.some((c) => c.sensitive) ? "request" : "direct";
}

// ---------------------------------------------------------------- Geç rapor (onaylı; docs/KASA-RAPORU.md › Geç rapor)

/** Personelin geç rapor penceresi (takvim günü): dünden eski, iş gününden en çok bu kadar önce */
export const LATE_REPORT_DAYS = 14;

/**
 * Personel bu günün raporunu geç rapor olarak (yöneticinin onayıyla) girebilir mi: iş gününden 2 ile 14 takvim günü
 * önce. Dün normal formdadır (staffCanReport); bugün ve ileri günler yok.
 */
export function staffLateDay(date: string, now: Date = new Date()): boolean {
  const day = businessDate(now);
  return date <= addDays(day, -2) && date >= addDays(day, -LATE_REPORT_DAYS);
}

/**
 * Geç raporun yükü (staff_requests.payload, tür `kasa-gec`): raporun alanları (Z no zorunlu), teslim alan, istekte
 * tutulan fotoğraflar ve isteyenin gördüğü kasa farkı. Kasayı sayan isteyendir; çözümü src/lib/cash-requests.ts LatePayload.
 */
export type LateCashPayload = CashReportFields & {
  zNo: string;
  /** `ad`: elle yazılan ad (yalnız mağazanın ve yurt dışı şubesinin kasasında) */
  handedTo: { kind: "user"; id: number; name: string } | { kind: "banka" } | { kind: "ad"; name: string } | null;
  photos: { id: number; kind: "kasa-z" | "kasa-pos" | "kasa-okc" }[];
  cashDiff: number;
};

/** Zincirin bir halkası: kayıtlı rapor ya da onay bekleyen geç rapor (`pending`) */
export interface ZLink {
  date: string;
  zNo: string | null;
  pending?: boolean;
}

const zNumber = (z: string | null | undefined): number | null => {
  const t = (z ?? "").trim();
  return /^\d+$/.test(t) ? Number(t) : null;
};

/**
 * Z no sırası (yöneticinin geç rapor kartı): önceki halkanın Z no'su bu rapordan küçük, sonrakininki büyük olmalı.
 * `ok`: null yargı yok (Z no sayı değil ya da sayılı komşu yok), false sıra tutmuyor. Metin: "Z no 1204 · önceki 1203
 * (13 Ekim) · sonraki 1206 (15 Ekim, onay bekliyor)" ya da "Z no sırası tutmuyor: …". `dil`: kartı okuyanın dili.
 */
export function zNoOrder(prev: ZLink | null, zNo: string | null, next: ZLink | null, dil: Dil = "tr"): { ok: boolean | null; text: string } {
  const m = onayKasaEkMetin(dil);
  const n = zNumber(zNo);
  const parca = (l: ZLink) => [l.zNo?.trim() || m.zYok, `${dayMonthTR(l.date, dil)}${l.pending ? m.zBekliyor : ""}`] as const;
  const parts = [prev ? m.zOnceki(...parca(prev)) : null, next ? m.zSonraki(...parca(next)) : null].filter((x): x is string => Boolean(x));
  if (n === null) return { ok: null, text: [zNo?.trim() ? m.zNo(zNo.trim()) : m.zYokBas, ...parts].join(" · ") };
  const p = zNumber(prev?.zNo);
  const q = zNumber(next?.zNo);
  const bad = [p !== null && p >= n ? `${m.zOnceki(...parca(prev!))} ${m.raporBuyuk}` : null, q !== null && q <= n ? `${m.zSonraki(...parca(next!))} ${m.raporKucuk}` : null].filter(
    (x): x is string => Boolean(x),
  );
  if (bad.length) return { ok: false, text: m.zSirasiTutmuyor(bad.join("; "), zNo!.trim()) };
  return { ok: p === null && q === null ? null : true, text: [m.zNo(zNo!.trim()), ...parts].join(" · ") };
}

/**
 * Personelin "Girilmemiş günler"i: dünden eski geç rapor penceresindeki (staffLateDay), ilk raporun gününden sonraki,
 * raporu olmayan ve kapalı işaretli olmayan günler, en yeni önce. `pendingByDate`: o gün için onay bekleyen ya da
 * kişinin reddedilen isteği. Hiç rapor yoksa (kasa kullanılmaya başlamadı) boş. `start`: raporun beklendiği ilk gün
 * (src/lib/kasa-gunden-gune.ts raporBaslangici); ondan önceki gün yalnız onay bekleyen isteği ya da AsilPOS
 * gün sonu (`kanitli`) varsa listelenir.
 */
export function lateMissingDays(
  reportDates: Iterable<string>,
  firstDate: string | null,
  closedDays: Iterable<string>,
  pendingByDate: ReadonlyMap<string, "pending" | "rejected">,
  now: Date = new Date(),
  start: string | null = null,
  kanitli: ReadonlySet<string> = new Set(),
): { date: string; state: "missing" | "pending" | "rejected" }[] {
  if (!firstDate) return [];
  const reported = new Set(reportDates);
  const closed = new Set(closedDays);
  const day = businessDate(now);
  const out: { date: string; state: "missing" | "pending" | "rejected" }[] = [];
  for (let d = addDays(day, -2); d >= addDays(day, -LATE_REPORT_DAYS); d = addDays(d, -1)) {
    if (d <= firstDate || reported.has(d) || closed.has(d)) continue;
    if (start !== null && d < start && pendingByDate.get(d) !== "pending" && !kanitli.has(d)) continue;
    out.push({ date: d, state: pendingByDate.get(d) ?? "missing" });
  }
  return out;
}

/**
 * Bir sürümün kopyası (kayıtlı rapor satırından ya da rapor DTO'sundan). Sayanı boş rapor (bu özellikten önce
 * kaydedilmiş) gönderenin saydığı raporudur: kopyaya o yazılır, yoksa ilk düzeltmede kimsenin yapmadığı "Sayan — → Ayşe"
 * değişikliği görünür.
 */
export function revisionDataOf(r: CashReportFields & { cashDiff: number; countedByName: string | null; submittedByName?: string }): CashRevisionData {
  return {
    date: r.date,
    zNo: r.zNo,
    receipts: r.receipts,
    zTotal: r.zTotal,
    cash: r.cash,
    card: r.card,
    mealCard: r.mealCard,
    online: r.online,
    other: r.other,
    // Mobil para yalnız varken (Kenya): Türkiye raporlarının kopyası bugünkü anahtarlarla kalır
    ...(mobileMoneyOf(r) ? { mobileMoney: mobileMoneyOf(r) } : {}),
    openingCash: r.openingCash,
    cashIn: r.cashIn ?? 0,
    cashOut: r.cashOut,
    cashOutNote: r.cashOutNote,
    countedCash: r.countedCash,
    handedOver: r.handedOver,
    bankPos: r.bankPos,
    offRevenue: r.offRevenue,
    discounts: r.discounts,
    note: r.note,
    okcZNo: r.okcZNo ?? null,
    okcReceipts: r.okcReceipts ?? null,
    okcTotal: r.okcTotal ?? null,
    okcVatTotal: r.okcVatTotal ?? null,
    okcVat: r.okcVat ?? null,
    okcCash: r.okcCash ?? null,
    okcCard: r.okcCard ?? null,
    okcMealCard: r.okcMealCard ?? null,
    okcOther: r.okcOther ?? null,
    cashDiff: r.cashDiff,
    countedByName: r.countedByName ?? r.submittedByName ?? null,
  };
}

/** Kayıtlı önceki sürüm (cash_report_revisions satırı) */
export interface CashRevisionRow {
  revision: number;
  data: CashRevisionData;
  /** O sürümü gönderen (zil yöneticinin kendi düzeltmesini saymaz; kullanıcı silindiyse boş) */
  submittedBy?: number | null;
  submittedByName: string;
  /** O sürümün gönderildiği an (ISO) */
  submittedAt: string;
}

/** Sayanı boş kopya (bu özellikten önceki rapordan, düzeltilmeden alınmış): o sürümü gönderen saymış sayılır */
const withCounter = (d: CashRevisionData, by: string): CashRevisionData => (d.countedByName ? d : { ...d, countedByName: by });

export interface RevisionEntry {
  /** Bu gönderimle gelen sürüm */
  revision: number;
  /** Gönderim anı (ISO) ve gönderen */
  at: string;
  by: string;
  byId: number | null;
  /** Sürüm personelin onaylanan düzeltme önerisiyse öneren (gönderen onaylayan yöneticidir); değilse null */
  proposedBy: string | null;
  changes: FieldChange[];
  /** İş günü kapandıktan sonra ve kasa alanı değişti */
  late: boolean;
}

/**
 * Raporun düzeltme geçmişi, en yeni önce: kayıtlı sürümler sırayla birbiriyle, sonuncusu raporun şimdiki hâliyle
 * karşılaştırılır. `first`: ilk gönderim (raporun açıldığı an; gönderen yalnız 1. sürümün kopyası varsa bilinir).
 * Bu özellikten önceki raporların geçmişi ilk düzeltmeden sonra başlar. `proposedBy`: onaylanan düzeltme önerilerinin
 * sürüme göre önerenleri (src/server/data/cash-requests.ts proposedByForReports).
 */
export function historyOf(
  report: CashReportFields & {
    revision: number;
    cashDiff: number;
    countedByName: string | null;
    submittedBy?: number | null;
    submittedByName: string;
    createdAt: string;
    updatedAt: string;
  },
  revisions: CashRevisionRow[],
  para: ParaBicimi,
  proposedBy?: ReadonlyMap<number, string>,
  dil: Dil = "tr",
): { entries: RevisionEntry[]; first: { at: string; by: string | null } } {
  const snaps = [...revisions].filter((r) => r.revision < report.revision).sort((a, b) => a.revision - b.revision);
  const versions = [
    ...snaps.map((s) => ({ revision: s.revision, data: withCounter(s.data, s.submittedByName), at: s.submittedAt, by: s.submittedByName, byId: s.submittedBy ?? null })),
    { revision: report.revision, data: revisionDataOf(report), at: report.updatedAt, by: report.submittedByName, byId: report.submittedBy ?? null },
  ];
  const entries: RevisionEntry[] = [];
  for (let i = 1; i < versions.length; i++) {
    const v = versions[i];
    const changes = revisionChanges(versions[i - 1].data, v.data, para, dil);
    entries.push({
      revision: v.revision,
      at: v.at,
      by: v.by,
      byId: v.byId,
      proposedBy: proposedBy?.get(v.revision) ?? null,
      changes,
      late: isLateEdit(report.date, new Date(v.at)) && changes.some((c) => c.sensitive),
    });
  }
  const knownFirst = snaps[0]?.revision === 1 ? snaps[0].submittedByName : report.revision === 1 ? report.submittedByName : null;
  return { entries: entries.reverse(), first: { at: report.createdAt, by: knownFirst } };
}

/**
 * Kayıtlı raporun bütünlük bilgisi (WhatsApp metni, e-posta, ekran): sayan, açılışın önceki devirle tutmaması, bu
 * raporun devriyle tutmayan sonraki rapor ve son düzeltmede değişenler. `prev`: önceki raporun devri
 * (previousCarryOver), `next`: sonraki rapor (nextReportAfter), `revisions`: raporun kayıtlı önceki sürümleri.
 */
export function integrityOf(
  r: CashReportFields & { revision: number; cashDiff: number; countedByName: string | null; submittedByName: string; updatedAt: string },
  prev: { date: string; amount: number } | null,
  next: { date: string; openingCash: number } | null,
  revisions: CashRevisionRow[],
  para: ParaBicimi,
  dil: Dil = "tr",
): CashReportIntegrity {
  return {
    countedBy: r.countedByName,
    carry: carryCheck(r.date, r.openingCash, prev),
    next: next ? carryCheck(next.date, next.openingCash, { date: r.date, amount: kurus(r.countedCash - r.handedOver) }) : null,
    changes: lastRevision(r, revisions, para, dil)?.changes ?? null,
  };
}

/** Gönderim anı, Türkiye saatiyle: "22 Ekim 10:05" */
export function stampTR(iso: string, dil: Dil = "tr"): string {
  const d = new Date(iso);
  const time = new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).format(d);
  return `${dayMonthTR(todayTR(d), dil)} ${time}`;
}

/** Son düzeltme (şimdiki sürüm ile bir önceki kopya): e-posta ve WhatsApp'taki "Değişen:" satırı */
export function lastRevision(
  report: CashReportFields & { revision: number; cashDiff: number; countedByName: string | null; submittedByName: string; updatedAt: string },
  revisions: CashRevisionRow[],
  para: ParaBicimi,
  dil: Dil = "tr",
): { changes: FieldChange[]; late: boolean } | null {
  const prev = revisions.find((r) => r.revision === report.revision - 1);
  if (!prev) return null;
  const changes = revisionChanges(withCounter(prev.data, prev.submittedByName), revisionDataOf(report), para, dil);
  return { changes, late: isLateEdit(report.date, new Date(report.updatedAt)) && changes.some((c) => c.sensitive) };
}

/**
 * Zilin "Kasa raporu ertesi gün değişti" bildirimi: iş günü kapandıktan sonra kasa alanı değişen bütün düzeltmeler,
 * yalnız sonuncusu değil (ardından not için yeniden gönderilen rapor uyarıyı kapatmaz). Bakan yöneticinin kendi
 * düzeltmeleri sayılmaz (`viewer`). `revision`: en yeni geç düzeltmenin sürümü (bildirimin kimliği; yalnız yeni bir geç
 * düzeltme yeniden okunmamış yapar), `by`: düzeltenler (onaylanan öneride "Mehmet önerdi · Ayşe onayladı"),
 * `changes`: o düzeltmelerde değişen kasa alanları, eskiden yeniye. Yoksa null.
 */
export function lateCorrections(
  report: Parameters<typeof historyOf>[0],
  revisions: CashRevisionRow[],
  viewer: number | null,
  para: ParaBicimi,
  proposedBy?: ReadonlyMap<number, string>,
  dil: Dil = "tr",
): { revision: number; by: string[]; changes: FieldChange[] } | null {
  const late = historyOf(report, revisions, para, proposedBy, dil).entries.filter((e) => e.late && (viewer === null || e.byId !== viewer));
  if (!late.length) return null;
  const oldestFirst = [...late].reverse();
  return {
    revision: late[0].revision,
    // Düzelten sistemin kendisi olabilir (gün sonundan güncellenen rapor): adı okuyanın dilinde
    by: [...new Set(oldestFirst.map((e) => (e.proposedBy ? zilMetin(dil).kasa.onerdiOnayladi(yazarDilinde(e.proposedBy, dil), yazarDilinde(e.by, dil)) : yazarDilinde(e.by, dil))))],
    changes: oldestFirst.flatMap((e) => e.changes.filter((c) => c.sensitive)),
  };
}

/** Türkiye numarası wa.me biçimine: "0532 123 45 67" → "905321234567"; geçersizse null */
export function waPhone(raw: string | null | undefined): string | null {
  const d = (raw ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (/^90\d{10}$/.test(d)) return d;
  if (/^0\d{10}$/.test(d)) return `9${d}`;
  if (/^5\d{9}$/.test(d)) return `90${d}`;
  return /^\d{10,15}$/.test(d) ? d : null;
}

/** WhatsApp bağlantısı: numara varsa o sohbete, yoksa sohbet seçiciye (grup da seçilebilir) */
export function whatsappLink(text: string, phone?: string | null): string {
  const p = waPhone(phone);
  return `https://wa.me/${p ?? ""}?text=${encodeURIComponent(text)}`;
}

const PAYMENTS = (m: typeof kasaRaporuMetin.tr): { key: "cash" | "card" | "mealCard" | "online" | "other"; label: string }[] => [
  { key: "cash", label: m.cashReport.nakit },
  { key: "card", label: m.cashReport.krediBankaKarti },
  { key: "mealCard", label: m.cashReport.yemekKarti },
  { key: "online", label: m.cashReport.online },
  { key: "other", label: m.cashReport.diger },
];

/** Raporun "Mobil para" satırının adı (ekran, e-posta, metin); formdaki alan "Mobil para (M-Pesa)" */
export const mobileMoneyLabel = (dil: Dil = "tr") => kasaRaporuMetin(dil).cashReport.mobilPara;
export const MOBILE_MONEY_LABEL = mobileMoneyLabel();

/** Mobil paranın formdaki ve sunucudaki kuralları (docs/KASA-RAPORU.md › Mobil para) */
export const mobileMoneyText = (dil: Dil = "tr") => {
  const m = kasaRaporuMetin(dil);
  return {
    /** Diğer'in içindeki pay Diğer'i aşamaz */
    over: m.cashReport.mobilParaDigerBuyuk,
    /** Özelliği kapalı şubeden gelen dolu değer */
    off: m.cashReport.buSubedeMobilPara,
  } as const;
};
export const MOBILE_MONEY_TEXT = mobileMoneyText();

/** Raporun mobil parası: yoksa, boşsa ya da 0'sa 0 (anahtarı olmayan eski kopya ve Türkiye raporu dahil) */
export function mobileMoneyOf(f: Pick<CashReportFields, "mobileMoney">): number {
  return f.mobileMoney && f.mobileMoney > 0 ? f.mobileMoney : 0;
}

/**
 * Mobil paranın gösterilen payı: kayıtlı değer Diğer'i aşıyorsa Diğer kadar (yazım kuralı engeller; Diğer'i sonradan düşüren bir
 * yol kalırsa, ör. AsilPOS'un otomatik güncellemesi Diğer'i düşürüp elle düzeltilen mobil parayı korursa, P12). Mobil parayı
 * ödemelerin yanında yazan her yer (rapor metni, Günden güne) bunu okur: parçaların toplamı Z'yi aşmaz
 */
export function gosterilenMobil(f: Pick<CashReportFields, "other" | "mobileMoney">): number {
  return Math.min(mobileMoneyOf(f), Math.max(f.other, 0));
}

/** Mobil paranın hatası: Diğer'den büyükse (0 ≤ mobil ≤ Diğer; boş ve 0 her zaman geçer); yoksa null */
export function mobileMoneyError(f: Pick<CashReportFields, "other" | "mobileMoney">, dil: Dil = "tr"): string | null {
  return mobileMoneyOf(f) - f.other >= 0.005 ? mobileMoneyText(dil).over : null;
}

/**
 * Raporun satırları (WhatsApp metni, e-posta ve ekran aynı sırayı kullanır). Mobil para varsa (Kenya) "Mobil para"
 * satırı Diğer'den önce, Diğer onu düşülmüş hâliyle (other − mobil; 0 kalırsa satır yok); yoksa satırlar bugünkü gibi.
 * Kayıtlı mobil para Diğer'i aşıyorsa satır Diğer kadar gösterilir (`gosterilenMobil`): Diğer eksiye düşmez
 */
export function paymentLines(f: CashReportFields, dil: Dil = "tr"): { label: string; amount: number }[] {
  const m = kasaRaporuMetin(dil);
  const mobile = gosterilenMobil(f);
  const amountOf = (k: ReturnType<typeof PAYMENTS>[number]["key"]) => (k === "other" && mobile ? kurus(f.other - mobile) : f[k]);
  return PAYMENTS(m).flatMap((p) => {
    const line = p.key === "cash" || p.key === "card" || amountOf(p.key) !== 0 ? [{ label: p.label, amount: amountOf(p.key) }] : [];
    return p.key === "other" && mobile ? [{ label: mobileMoneyLabel(dil), amount: mobile }, ...line] : line;
  });
}

/**
 * Raporun fotoğraf ve kasadan çıkan bilgisi (WhatsApp metni ve e-posta; docs/FOTOGRAF.md). Fotoğrafın kendisi ya da
 * adresi hiçbir zaman metne girmez: "Panelde aç" yeterli.
 */
export interface CashReportExtras {
  /**
   * Rapora bağlı fotoğraflar: `z` ModPOS Z'si (`kasa-z`), `okc` banka POS Z'si (yazarkasa, `kasa-okc`; bölümünde
   * çekilen banka gün sonu fişi de), `pos` yazarkasa bölümünden önceki eski banka POS fotoğrafı (`kasa-pos`, banka fişi)
   */
  photos?: { z: boolean; okc: boolean; pos: boolean } | null;
  /** Net okunmuş ama farklı yazılan alanlar (src/lib/photo-read/kasa.ts suspiciousDiffs) */
  photoDiffs?: PhotoDiff[] | null;
  /**
   * Rapora bağlı fotoğraflardan en az biri okundu (yapay zekâ okunuşu var). Fark yoksa yöneticinin e-postası "Z fotoğrafı
   * okundu, yazılanlarla tutuyor" der (sahibin isteği, 25 Kasım 2026: "z tutsa da tutuyor diye yine rapor şeklinde")
   */
  photoRead?: boolean;
  /** Günün kasadan çıkan satırları */
  cashOuts?: (CashOutLine & { photo: boolean })[] | null;
  /**
   * Günün kasası (docs/ASILPOS.md › Kasa raporu): "AsilPOS" geçiş gününden sonraki günlerde (Z bölümünün adı "AsilPOS gün
   * sonu (Z)"); verilmezse ModPOS. Geçiş günü boşken hep ModPOS: metin bugünkü gibi
   */
  kasa?: "Eski kasa" | "AsilPOS";
  /** AsilPOS'un gün sonundan farklı yazılan alanlar (denetim E-09; src/lib/asilpos/diffs.ts), yalnız AsilPOS günlerinde */
  asilposDiffs?: AsilposDiff[] | null;
  /** AsilPOS gününde kartla bahşiş + kartla cari tahsilatı (G11): kart karşılaştırmaları bunu düşer (withCardExtra) */
  cardExtra?: number | null;
  /** AsilPOS gününde yazarkasadan geçmeyen satış ödemeleri (Faz 2): yazarkasa ve banka karşılaştırmaları bunu düşer */
  offDevice?: CashOffDevice | null;
  /**
   * Fişsiz çıkış (bulgu 2; src/lib/asilpos/prefill.ts unreceiptedCashOut): "Gün içinde çıkan"ın kasadan çıkan satırlarından
   * fazlası; yoksa null. Yöneticinin metninde (e-posta) satır, Kontrol listesinde ve ay listesinde "Fişsiz çıkış: X ₺"
   */
  unreceipted?: number | null;
  /**
   * Önceki gün iadeleri (KP-17a, mağaza kasası; gövdenin `iadeler`'i): Z bölümünden sonra ayrı bölüm (iadeTextLines).
   * Nakdi `cashOuts`'ta "Önceki gün nakit iadesi" satırıdır. Belgesiz özet (iadeOzetiOf): ekler tarayıcıya da gider.
   * Kafede yok: metin bugünkü gibi
   */
  iadeler?: IadeOzeti | null;
}

/**
 * Kart karşılaştırmasının girdisi (kaydedilmez): AsilPOS'un kartla bahşiş ve cari tahsilatı (banka POS'unda var, Z'nin
 * kartında yok) ve yazarkasadan geçmeyen ödemeler (Z'nin kartında var, yazarkasanın Z'sinde ve banka gün sonunda yok)
 * varsa rapor alanlarına eklenir. Form, kayıtlı görünüm, yöneticinin penceresi, Onaylar, günden güne listesi, WhatsApp
 * ve e-posta aynı özeti bununla alır
 */
export function withCardExtra<T extends object>(
  f: T,
  cardExtra: number | null | undefined,
  offDevice?: CashOffDevice | null,
  kasa?: "Eski kasa" | "AsilPOS",
): T & { cardExtra?: number; offDevice?: CashOffDevice; cardBank?: boolean } {
  const extra = cardExtra && cardExtra > 0 ? { cardExtra } : null;
  const off = offDevice && (offDevice.card > 0 || offDevice.cash > 0 || offDevice.okcCard != null) ? { offDevice } : null;
  // AsilPOS gününde kart farkı Pavo'nun banka gün sonuyla (computeCash cardBank)
  const bank = kasa === "AsilPOS" ? { cardBank: true } : null;
  return extra || off || bank ? { ...f, ...extra, ...off, ...bank } : f;
}

/**
 * Kart bölümünde düşülen AsilPOS kartla bahşiş + cari tahsilatı (G11): kayıtlı görünümün ve e-postanın satır adı. Banka
 * POS ile kart arasındaki farkın neden "yok" olduğunu söyler; tutarı yöneticiye yazılır, personele "düşüldü"
 */
export const cardExtraLabel = (dil: Dil = "tr") => kasaRaporuMetin(dil).cashReport.asilposKartlaBahsisCari;
export const CARD_EXTRA_LABEL = cardExtraLabel();

/**
 * Kart bölümünde AsilPOS'un kartından düşülen yazarkasadan geçmeyen kart (Faz 2): kayıtlı görünümün ve e-postanın satır
 * adı. AsilPOS kartı − bu = yazarkasanın ya da banka gün sonunun beklenen kartı; tutarı yöneticiye, personele "düşüldü"
 */
export const offDeviceCardLabel = (dil: Dil = "tr") => kasaRaporuMetin(dil).cashReport.yazarkasadanGecmeyenKart;
export const OFF_DEVICE_CARD_LABEL = offDeviceCardLabel();

/** "a", "a ve b", "a, b ve c" (boş olanlar atlanır) */
function veIle(items: readonly (string | null)[], dil: Dil): string {
  const list = items.filter((x): x is string => x !== null);
  return list.length < 2 ? (list[0] ?? "") : raporMetni(dil).ve(list.slice(0, -1).join(", "), list[list.length - 1]);
}

/**
 * WhatsApp ve e-posta metninin kart satırının eki: " (bahşiş / cari tahsilatı düşüldü)", " (yazarkasadan geçmeyen kart
 * düşüldü)" ya da ikisi birden; yöneticide tutarıyla; yoksa ""
 */
export function cardExtraSuffix(extra: number | null | undefined, audience: CashTextAudience, para: ParaBicimi, offDeviceCard?: number | null, dil: Dil = "tr"): string {
  const soz = raporMetni(dil);
  const tips = extra && extra > 0 ? extra : 0;
  const off = offDeviceCard && offDeviceCard > 0 ? offDeviceCard : 0;
  if (!tips && !off) return "";
  if (audience === "admin") {
    return soz.dusuldu(veIle([tips ? soz.ekBahsisTutar(para.money(tips)) : null, off ? soz.ekDisiTutar(para.money(off), !tips) : null], dil));
  }
  return soz.dusuldu(veIle([tips ? soz.ekBahsis : null, off ? soz.ekDisi : null], dil));
}

/** Z bölümünün adı: "ModPOS Z raporu", AsilPOS günlerinde "AsilPOS gün sonu (Z)" */
export function zSectionTitle(kasa: CashReportExtras["kasa"], dil: Dil = "tr"): string {
  const m = kasaRaporuMetin(dil);
  return kasa === "AsilPOS" ? m.cashReport.asilposGunSonuZ : m.cashReport.eskiKasaZRaporu;
}

/**
 * Fotoğrafların adları, formdaki sırayla (e-postanın satırı da bunlar): eski kasa gününde "Eski kasa Z", "banka POS Z",
 * eski "banka fişi"; AsilPOS gününde (TUT-1) "gün sonu", "yazarkasa Z", "banka fişi" (iki şubede aynı; cihazın adı
 * fotoğraf kartında)
 */
export function photoNames(p: CashReportExtras["photos"], kasa?: CashReportExtras["kasa"], dil: Dil = "tr"): string[] {
  if (!p) return [];
  const asilpos = kasa === "AsilPOS";
  const soz = raporMetni(dil).foto;
  return [p.z ? (asilpos ? soz.gunSonu : soz.eskiKasaZ) : null, p.okc ? (asilpos ? soz.yazarkasaZ : soz.bankaPosZ) : null, p.pos ? soz.bankaFisi : null].filter(
    (n): n is string => n !== null,
  );
}

/**
 * Yazarkasa (ÖKC) bölümünün adı: AsilPOS gününde "Yazarkasa Z raporu" (Marina'da Pavo, Tuzla'da Beko: ikisi de
 * yazarkasa; TUT-1), eski kasa gününde "Banka POS Z raporu" (eski metinler değişmez)
 */
export function okcSectionTitle(kasa: CashReportExtras["kasa"], dil: Dil = "tr"): string {
  const soz = raporMetni(dil);
  return kasa === "AsilPOS" ? soz.yazarkasaZRaporu : soz.bankaPosZRaporu;
}

/** Fotoğraf okundu ve yazılanlarla tutuyor (yöneticinin e-postası; sahibin isteği, 25 Kasım 2026) */
export const photoOkText = (dil: Dil = "tr") => raporMetni(dil).foto.okundu;
export const PHOTO_OK_TEXT = photoOkText();

/** "📷 ModPOS Z ve banka POS Z fotoğrafı panelde" (docs/planlar/okc-z.md §8) */
export function photosLine(p: CashReportExtras["photos"], kasa?: CashReportExtras["kasa"], dil: Dil = "tr"): string | null {
  const names = photoNames(p, kasa, dil);
  return names.length ? raporMetni(dil).foto.panelde(veIle(names, dil)) : null;
}

/** Kasadan çıkan satırları: en çok altısı, kalanı "ve 2 kalem daha" */
export function cashOutLines(lines: CashReportExtras["cashOuts"], para: ParaBicimi, dil: Dil = "tr"): string[] {
  if (!lines?.length) return [];
  const shown = lines.slice(0, CASH_OUT_LINES_SHOWN).map((l) => `${cashOutShortLine(l, para, dil)}${l.photo ? " 📷" : ""}`);
  return lines.length > CASH_OUT_LINES_SHOWN ? [...shown, raporMetni(dil).kalemDaha(lines.length - CASH_OUT_LINES_SHOWN)] : shown;
}

/**
 * Kasanın bütünlüğü (WhatsApp metni ve e-posta; docs/KASA-RAPORU.md › Açılış ve devir, Düzeltmeler): kasayı kimin
 * saydığı, açılışın önceki devirle tutmaması, bu raporun devriyle tutmayan ertesi gün ve son düzeltmede değişenler.
 */
export interface CashReportIntegrity {
  /** Kasayı sayan (gönderenden farklıysa yazılır) */
  countedBy?: string | null;
  /** Açılış önceki raporun devriyle tutmuyor */
  carry?: CarryCheck | null;
  /** Sonraki raporun açılışı bu raporun devriyle tutmuyor */
  next?: CarryCheck | null;
  /** Son düzeltmede değişenler (yalnız güncellenen raporda) */
  changes?: FieldChange[] | null;
}

/** "Önceki devir 1.200 ₺ (21 Ekim): açılış 120 ₺ az" */
export function carryWarning(c: CarryCheck, para: ParaBicimi, dil: Dil = "tr"): string {
  return raporMetni(dil).oncekiDevir(para.money(c.carry), dayMonthTR(c.prevDate, dil), carryDiffText(c, para, dil));
}

/** "22 Ekim açılışı (1.200 ₺) bu devirle tutmuyor" */
export function nextWarning(c: CarryCheck, para: ParaBicimi, dil: Dil = "tr"): string {
  const m = kasaRaporuMetin(dil);
  return m.cashReport.acilisiBuDevirleTutmuyor(dayMonthTR(c.date, dil), para.money(c.opening));
}

/** Başlıktaki kişi: "Mehmet", sayan başkaysa "Mehmet · sayan Ayşe" */
export function byLine(by: string, countedBy?: string | null, dil: Dil = "tr"): string {
  return countedBy && countedBy !== by ? raporMetni(dil).sayan(yazarDilinde(by, dil), yazarDilinde(countedBy, dil)) : yazarDilinde(by, dil);
}

/**
 * Rapor metninin okuru: `"staff"` WhatsApp metni (personel de gönderir; grup güvenli bir kanal değildir), `"admin"`
 * yöneticinin seçtiği adreslere giden e-postanın metin sürümü. Yazarkasanın toplamı, KDV'si ve ModPOS'la öteki
 * karşılaştırmaları yalnız `"admin"`de (docs/planlar/okc-z.md İlke 8, D13, §8)
 */
export type CashTextAudience = "staff" | "admin";

/** Yöneticinin metninde rapor alanları ve sunucunun yazarkasa dışı tahsilatı (K4 onu da sayar; personelde hiç yok) */
export type CashTextFields = CashReportFields &
  Pick<OkcReportFields, "okcOutside"> & {
    /** Sayımdan sonra teslimin "Kime"si (Teslim defteri; kayıtlı raporun handed_to'su): metinde teslimin yanında */
    handedToName?: string | null;
    /** "Neye çıktı"yı AsilPOS yazdı (toCashDTO): yalnız gösterimde, sistemin sözü okuyanın dilinde */
    cashOutNoteAuto?: true;
  };

/** WhatsApp metninde değeriyle yazılan yazarkasa alanları (bloğun kendi rakamları); ötekiler yalnız adıyla (İlke 8) */
const OKC_STAFF_DIFF_VALUES: readonly PhotoDiff["field"][] = ["okcZNo", "okcCash", "okcCard"];

/**
 * WhatsApp'ın "Değişen" satırında değeri yazılmayan yazarkasa alanları: bloğa girmeyen rakamlar (günlük toplam, KDV,
 * fiş sayısı, yemek kartı, diğer; döküm zaten adıyla). Z no, nakit, kart ve banka gün sonu bloktaki gibi değeriyle
 */
const OKC_STAFF_CHANGE_NAME_ONLY: readonly FieldChange["key"][] = ["okcTotal", "okcVatTotal", "okcVat", "okcReceipts", "okcMealCard", "okcOther"];

/** "Değişen" satırı: personelin metninde bloğa girmeyen yazarkasa rakamı yalnız adıyla ("Yazarkasa toplam değişti") */
function changesLine(changes: FieldChange[], audience: CashTextAudience, dil: Dil): string {
  const soz = kasaRaporuMetin(dil).cashReport;
  return changes.map((c) => (audience === "staff" && OKC_STAFF_CHANGE_NAME_ONLY.includes(c.key) ? soz.degisti(c.label) : changeLine(c, false, dil))).join("; ");
}

/**
 * Fotoğraftan farklı yazılan alan: "Kart (fotoğrafta 8.915 ₺)". Personelin metninde bloğa girmeyen yazarkasa rakamı
 * (günlük toplam, KDV, oranlar…) yalnız adıyla: "Günlük toplam (banka POS Z)"
 */
function diffLine(d: PhotoDiff, audience: CashTextAudience, para: ParaBicimi, dil: Dil): string {
  if (audience === "admin" || !d.field.startsWith("okc") || OKC_STAFF_DIFF_VALUES.includes(d.field)) return photoDiffText(d, para, false, dil);
  return /^(?:Yazarkasa|Cash register)/.test(d.label) ? d.label : raporMetni(dil).foto.bankaPosZden(d.label); // dil-sabit: alan adının başı (iki dilde)
}

const TONE_MARK: Record<OkcReconcileLine["tone"], string> = { good: "✅", info: "ℹ️", warn: "⚠️" };

/**
 * Banka POS Z bloğu (docs/planlar/okc-z.md §8). WhatsApp (`"staff"`): Z no, nakit, kredi kartı, kart satırı ve banka
 * gün sonu; yazarkasanın günlük toplamı, KDV'si, fiş sayısı ve ModPOS'la öteki karşılaştırmalar (toplam, nakit, yemek
 * kartı, banka, kendi içinde) yalnız e-postada (`"admin"`). Kart satırı `computeCash`'in kaynağıyla (D5). Yazarkasa
 * alanları boş raporda (eski ya da yalnız banka gün sonu yazılmış) bugünkü "Kart" bloğu, etiket "Banka POS" (§3.7:
 * eski günlerde alan banka gün sonunu da yazarkasanın kart satırını da tutabilir, anlam iddia edilmez). `kasa` günün
 * kasası (geçiş gününden itibaren AsilPOS; denetim E-39), karşılaştırmalar onun adıyla
 */
export function okcTextBlock(
  f: CashTextFields & { cardExtra?: number | null; offDevice?: CashOffDevice | null },
  audience: CashTextAudience,
  para: ParaBicimi,
  kasa: CashReportExtras["kasa"] = "Eski kasa",
  dil: Dil = "tr",
): string[] {
  const k = kasa ?? "Eski kasa";
  const soz = raporMetni(dil);
  const c = computeCash(f);
  const same = (d: number) => Math.abs(d) < CASH_TOLERANCE;
  // AsilPOS'un kartla bahşiş ve cari tahsilatı (G11) ya da yazarkasadan geçmeyen kartı (Faz 2) düşüldüyse kart satırı
  // söyler (personelde tutarsız)
  const extra = cardExtraSuffix(f.cardExtra, audience, para, f.offDevice?.card, dil);
  const kasadan = kasaHal(k, "tan", false, dil);
  if (!okcHasFigures(f)) {
    if (c.cardDiff === null) return [];
    return [soz.kart.baslik, `${soz.kart.bankaPos(para.money(f.bankPos))} ${same(c.cardDiff) ? soz.kart.ayni(kasaIc(k, dil)) : soz.kart.farkli(kasadan, moreLess(c.cardDiff, para, dil))}${extra}`];
  }
  const admin = audience === "admin";
  const out = [`*${okcSectionTitle(kasa, dil)}*`];
  if (f.okcZNo) out.push(soz.z.no(f.okcZNo));
  if (admin && f.okcTotal != null) {
    out.push(soz.kart.gunlukToplam(para.money(f.okcTotal), f.okcVatTotal != null ? para.money(f.okcVatTotal) : null, f.okcReceipts ?? null));
  }
  if (admin && f.okcVat?.length) out.push(soz.kart.kdvDokumu(f.okcVat.map((l) => soz.kart.kdvSatiri(l.rate, para.money(l.total), para.money(l.vat))).join(" · ")));
  if (f.okcCash != null) out.push(soz.kart.nakit(para.money(f.okcCash)));
  if (f.okcCard != null) out.push(soz.kart.krediKarti(para.money(f.okcCard)));
  if (admin && f.okcMealCard) out.push(soz.kart.yemekKarti(para.money(f.okcMealCard)));
  if (admin && f.okcOther) out.push(soz.kart.diger(para.money(f.okcOther)));
  if (c.cardDiff !== null) {
    const fark = moreLess(c.cardDiff, para, dil);
    out.push(`${same(c.cardDiff) ? soz.kart.kartAyni(kasaIc(k, dil)) : c.cardSource === "okc" ? soz.kart.yazarkasaKarti(kasadan, fark) : soz.kart.bankaFarkli(kasadan, fark)}${extra}`);
  }
  if (f.bankPos !== null) out.push(soz.kart.bankaGunSonu(para.money(f.bankPos)));
  // Yöneticinin satırları (kart satırı yukarıda kısa hâliyle)
  if (admin) for (const l of okcReconcile(f, "admin", para, k, dil)) if (l.key !== "okc-card") out.push(`${TONE_MARK[l.tone]} ${l.text}`);
  return out;
}

/**
 * Metnin şubesi: birden çok kasa açıkken raporun şubesinin adı (docs/SUBE.md › Kasa raporu "Tümü"de). İki şubenin aynı
 * günkü raporu aynı numarayı taşır, aynı alıcılara ve aynı WhatsApp sohbetine düşer: şube yazılmazsa hangi kasanın eksik
 * olduğu anlaşılmaz. Tek kasada boş (metin bugünkü gibi)
 */
export interface CashTextBranch {
  branchName?: string | null;
  /** Raporun şubesinin markası (src/lib/eposta-marka.ts): başlık satırının adı. Verilmezse L'Affogato (kafeler bugünkü gibi) */
  marka?: EpostaMarkasi;
}

/**
 * Metnin seçenekleri. `blind`: kör kasa (personelin AsilPOS günü; src/lib/asilpos/kor-kasa.ts, sahibin isteği 28 Kasım
 * 2026: "WhatsApp kopyala gitmiş ladmin'de, o olsun"). Metin personelin dökümünün gösterdiği kadardır (CashBreakdown
 * `blind`): açılış, sayılan nakit, teslim, olması gereken, kasa farkı ve ertesi güne devir yok, kasa bölümünde yalnız
 * nakit satış, gün içinde giren ve çıkan (kasadan çıkan satırlarıyla), altında BLIND_TEXT.breakdown. Açılış ↔ devir ve
 * ertesi günün açılışı uyarıları, "Değişen" satırı (sürümler sayılanı taşır) ve AsilPOS'tan farklı yazılanların sayıma
 * ait satırları da yok. Not personelin gördüğü gibi: açılış cümleleri çıkar (blindNote), yönetici yönergesi kısa satır
 * olur (staffAutoNote). Alanlar dolu gelse de yazılmaz (sıfırlanır). Verilmezse metin bugünkü gibi
 */
export interface CashTextOptions {
  blind?: boolean;
  /**
   * Metnin dili: WhatsApp metninde raporun şubesinin (okuyanın değil; `subeDili`), e-postada alıcının. Kişilerin yazdığı
   * (not, ad, fiş, yer) yazıldığı gibi kalır. Verilmezse Türkçe
   */
  dil?: Dil;
}

/** AsilPOS'tan farklı yazılanların kör metinde yazılmayan alanları: açılış, sayılan, devir ve teslimli çıkan */
const BLIND_DIFF_FIELDS: readonly AsilposDiff["field"][] = ["openingCash", "countedCash", "carry", "outflow"];

/**
 * WhatsApp'a yapıştırılacak ayrıntılı rapor (WhatsApp *kalın* yazar). Kasa farkı, kart farkı ve Z toplamının ödeme
 * türleriyle tutmaması öne çıkarılır. Her zaman personelin metni (yönetici gönderse de gruba gider); kör kasada
 * (`opts.blind`) sayımsız
 */
export function whatsappText(
  f: CashReportFields,
  meta: { by: string; revision?: number; waste?: DayWaste | null; para: ParaBicimi } & CashReportExtras & CashReportIntegrity & CashTextBranch,
  opts: CashTextOptions = {},
): string {
  return cashReportText(f, meta, "staff", opts);
}

/**
 * Ödemelerin toplamı neye göre ölçülüyor: ödenmez Z toplamının içindeyse ciroya, değilse Z toplamına ("… cirodan 120 ₺
 * eksik" / "… Z toplamından 120 ₺ eksik")
 */
export function revenueWord(c: Pick<CashResult, "offInZTotal">, dil: Dil = "tr"): string {
  const m = kasaRaporuMetin(dil);
  return c.offInZTotal ? m.cashReport.cirodan : m.cashReport.zToplamindan;
}

/**
 * Fişsiz çıkışın yöneticiye satırı (Kontrol listesi, e-posta): "Fişsiz çıkış: 500 ₺ (kasadan çıkan satırlarından fazla)".
 * Rozet ve özet kısa adı (`unreceiptedLabel`) kullanır
 */
export function unreceiptedText(amount: number, para: ParaBicimi, dil: Dil = "tr"): string {
  const m = kasaRaporuMetin(dil);
  return m.cashReport.kasadanCikanSatirlarindanFazla(unreceiptedLabel(amount, para, dil));
}

/** Fişsiz çıkışın kısa adı: ay listesinin rozeti ve tek gün görünümünün özeti */
export const unreceiptedLabel = (amount: number, para: ParaBicimi, dil: Dil = "tr") => {
  const m = kasaRaporuMetin(dil);
  return m.cashReport.fissizCikis(para.money(amount));
};

/**
 * Rapor metninin bölümünün anahtarı, WhatsApp metnindeki sırayla: başlık (rapor numarası, tarih ve kişi, Z no, fotoğraf,
 * farklı yazılanlar, değişen), Z, önceki gün iadeleri (mağaza kasası; yalnız iade varken), kasa (nakit; kasadan çıkan
 * satırlar "Gün içinde çıkan"ın altında), kart ya da yazarkasa Z, zayi ve ikram, not
 */
export type CashTextSectionKey = "head" | "z" | "iade" | "kasa" | "kart" | "waste" | "note";

/**
 * Rapor metninin bir bölümü: satırları WhatsApp'ın biçimiyle (`*kalın*`; başlıklı bölümün ilk satırı `*Başlık*`). Boş
 * bölüm listede yok
 */
export interface CashTextSection {
  key: CashTextSectionKey;
  lines: string[];
}

/**
 * Rapor metni: WhatsApp (`"staff"`) ya da e-postanın metin sürümü (`"admin"`; yıldızları şablon siler). Kör kasa
 * (`opts.blind`, CashTextOptions) yalnız personelin metnidir. Bölümleri `cashReportSections`'tan, aralarında boş satırla
 */
export function cashReportText(
  f: CashTextFields,
  meta: { by: string; revision?: number; waste?: DayWaste | null; para: ParaBicimi } & CashReportExtras & CashReportIntegrity & CashTextBranch,
  audience: CashTextAudience,
  opts: CashTextOptions = {},
): string {
  return cashReportSections(f, meta, audience, opts)
    .map((b) => b.lines.join("\n"))
    .join("\n\n");
}

/**
 * Rapor metninin bölümleri (WhatsApp metni ve iki gün sonu e-postası aynı bölümlerden; docs/KASA-RAPORU.md › WhatsApp
 * metni, Gün sonu e-postaları): sıra, başlıklar ve satırlar tek yerde. WhatsApp metni bunları birleştirir (`cashReportText`),
 * e-postalar kendi HTML biçimiyle yazar (src/lib/cash-text-email.ts)
 */
export function cashReportSections(
  f: CashTextFields,
  meta: { by: string; revision?: number; waste?: DayWaste | null; para: ParaBicimi } & CashReportExtras & CashReportIntegrity & CashTextBranch,
  audience: CashTextAudience,
  opts: CashTextOptions = {},
): CashTextSection[] {
  const blind = opts.blind === true;
  const dil = opts.dil ?? "tr";
  const soz = raporMetni(dil);
  const para = paraDilde(meta.para, dil);
  // Sistemin yazdığı notlar metnin dilinde, kişinin yazdığı aynen (gösterim; kayıt değişmez)
  const cikisNotu = f.cashOutNote ? cashOutNoteText(f.cashOutNote, dil, { otomatik: f.cashOutNoteAuto, lines: (meta.cashOuts ?? []).filter((l) => l.description !== asilposKasaMetin("tr").prefill.oncekiGunNakitIadesi) }) : null;
  if (blind) {
    // Kör kasa: sayımın rakamları ve onlardan çıkanlar hiçbir satıra girmesin (çağıran sıfırlamamış olsa da)
    f = { ...f, openingCash: 0, countedCash: 0, handedOver: 0, handedToName: null, note: staffAutoNote(blindNote(f.note), f, dil, "gonderi") };
    meta = { ...meta, carry: null, next: null, changes: null, unreceipted: null, asilposDiffs: (meta.asilposDiffs ?? []).filter((d) => !BLIND_DIFF_FIELDS.includes(d.field)) };
  }
  // AsilPOS gününde kart karşılaştırması kartla bahşiş ve cari tahsilatını (G11) ve yazarkasadan geçmeyen ödemeyi (Faz 2) düşer
  f = withCardExtra(f, meta.cardExtra, meta.offDevice, meta.kasa);
  const c = computeCash(f);
  const head = [
    `${soz.baslik(markaAdi(meta.marka ?? "laffogato", dil), `${reportNo(f.date)}${branchPart(meta.branchName)}`)}${meta.revision && meta.revision > 1 ? soz.guncellendi : ""}`,
    `${longDateTR(f.date, dil)} · ${byLine(meta.by, meta.countedBy, dil)}`,
  ];
  const zMeta = [f.zNo ? soz.z.no(f.zNo) : null, f.receipts ? soz.fis(f.receipts) : null].filter(Boolean).join(" · ");
  if (zMeta) head.push(zMeta);
  const photos = photosLine(meta.photos, meta.kasa, dil);
  if (photos) head.push(photos);
  if (meta.photoDiffs?.length) head.push(soz.foto.farkli(meta.photoDiffs.map((d) => diffLine(d, audience, para, dil)).join("; ")));
  // AsilPOS'un gün sonundan farklı yazılan (E-09): yalnız formun rakamları (personel de yazdı), her iki metinde
  const asilposLine = asilposDiffsLine(meta.asilposDiffs ?? [], para, dil);
  if (asilposLine) head.push(`⚠️ ${asilposLine}`);
  if (meta.revision && meta.revision > 1 && meta.changes?.length) head.push(`${soz.degisen} ${changesLine(meta.changes, audience, dil)}`);
  const outs = cashOutLines(meta.cashOuts, para, dil);
  const z = [`*${zSectionTitle(meta.kasa, dil)}*`, soz.z.toplamSatis(para.money(f.zTotal)), ...paymentLines(f, dil).map((p) => `• ${p.label}: ${para.money(p.amount)}`)];
  if (f.discounts) z.push(soz.z.indirim(para.money(f.discounts)));
  if (f.offRevenue) z.push(soz.z.odenmez(para.money(f.offRevenue)));
  // Ödenmez Z toplamının içindeyse ayın cirosuna girmeyen tutar burada da görünür (docs/KASA-RAPORU.md › Ciro ve ödenmez)
  if (c.offInZTotal) z.push(soz.z.ciro(para.money(c.revenue)));
  if (Math.abs(c.paymentsDiff) >= CASH_TOLERANCE) z.push(soz.z.odemeler(para.money(c.paymentsTotal), revenueWord(c, dil), para.money(Math.abs(c.paymentsDiff)), c.paymentsDiff > 0));
  const mark = c.kind === "short" ? "🔴" : c.kind === "over" ? "🟠" : "✅";
  const cashIn = f.cashIn ? [soz.kasa.giren(para.money(f.cashIn))] : [];
  const cashOut = f.cashOut || outs.length ? [soz.kasa.cikan(para.money(f.cashOut), cikisNotu), ...outs.map((l) => `  · ${l}`)] : [];
  const kasa = blind
    ? // Kör kasa: personelin dökümündeki gibi (CashBreakdown blind); açılış olmadan "+" yok
      [soz.kasa.baslik, soz.kasa.nakitSatis(para.money(f.cash)), ...cashIn, ...cashOut, blindText(dil).breakdown]
    : [
        soz.kasa.baslik,
        soz.kasa.acilis(para.money(f.openingCash)),
        ...(meta.carry ? [`⚠️ ${carryWarning(meta.carry, para, dil)}`] : []),
        `+ ${soz.kasa.nakitSatis(para.money(f.cash))}`,
        ...cashIn,
        ...cashOut,
        // Fişsiz çıkış yöneticinin metninde (e-posta); personelin WhatsApp'ında yok (bulgu 2)
        ...(audience === "admin" && meta.unreceipted ? [`⚠️ ${unreceiptedText(meta.unreceipted, para, dil)}`] : []),
        soz.kasa.olmasiGereken(para.money(c.expectedCash)),
        soz.kasa.sayilan(para.money(f.countedCash)),
        `${mark} *${c.kind === "even" ? soz.kasa.tutuyor : diffText(c.cashDiff, para, dil).toLocaleUpperCase(dil === "tr" ? "tr" : "en")}*`,
        ...(f.handedOver ? [`${soz.kasa.teslim(handedOverLine(f.handedOver, f.handedToName ?? null, para, dil))} · ${soz.kasa.devir(para.money(c.carryOver))}`] : [soz.kasa.devir(para.money(c.carryOver))]),
        ...(meta.next ? [`⚠️ ${nextWarning(meta.next, para, dil)}`] : []),
      ];
  const kart = okcTextBlock(f, audience, para, meta.kasa, dil);
  const waste = meta.waste?.ikram || meta.waste?.zayi ? [soz.zayi.baslik, ...(meta.waste.ikram ? [soz.zayi.ikram(meta.waste.ikram)] : []), ...(meta.waste.zayi ? [soz.zayi.zayi(meta.waste.zayi)] : [])] : [];
  const blocks: CashTextSection[] = [
    { key: "head", lines: head },
    { key: "z", lines: z },
    // Önceki gün iadeleri (KP-17a; kasanın metniyle aynı yerde ve satırlarla): iade yoksa bölüm yok
    { key: "iade", lines: iadeTextLines(meta.iadeler, f.zTotal, para, dil) },
    { key: "kasa", lines: kasa },
    { key: "kart", lines: kart },
    { key: "waste", lines: waste },
    { key: "note", lines: f.note ? [soz.not(otomatikNotDilinde(f.note, dil, "gonderi"))] : [] },
  ];
  return blocks.filter((b) => b.lines.length);
}

/**
 * İki gün sonu e-postasının bölümleri (docs/KASA-RAPORU.md › Gün sonu e-postaları): yöneticinin metninin bölümleri
 * (`cashReportSections(…, "admin")`; o metin ve WhatsApp metni değişmez, altın metinler tests/whatsapp-kor.test.ts) ve
 * eski e-postada görünüp metinde olmayan iki satır (inceleme, 5 Aralık 2026):
 * - Yazarkasa bölümünde yazarkasa kartı ↔ kasa kartı satırı (okcReconcile `okc-card`, fark varsa öneri cümlesiyle),
 *   öteki karşılaştırma satırlarından önce (eski e-postanın sırası). Kısa kart satırı AsilPOS gününde bankayla (Pavo)
 *   karşılaştırır: yazarkasa kartının farkını yalnız bu satır söyler
 * - Fişsiz çıkışın satırında "Neye çıktı" boşsa "; neye çıktığı yazılmadı"
 * Kısa kart satırı bankayla karşılaştırdıysa (AsilPOS gününde Pavo) neyle karşılaştırdığını söyler: "✅ Kart (banka gün
 * sonu) AsilPOS ile aynı", farkta "⚠️ Kart (banka gün sonu) AsilPOS'tan 120 ₺ fazla"; altındaki yazarkasa satırıyla
 * çelişki gibi okunmasın (inceleme, 5 Aralık 2026)
 */
export function cashEmailSections(
  f: CashTextFields,
  meta: { by: string; revision?: number; waste?: DayWaste | null; para: ParaBicimi } & CashReportExtras & CashReportIntegrity & CashTextBranch,
  dil: Dil = "tr",
): CashTextSection[] {
  const soz = raporMetni(dil);
  const para = paraDilde(meta.para, dil);
  const sections = cashReportSections(f, meta, "admin", { dil });
  const fx = withCardExtra(f, meta.cardExtra, meta.offDevice, meta.kasa);
  const k = meta.kasa ?? "Eski kasa";
  const unreceipted = meta.unreceipted ? `⚠️ ${unreceiptedText(meta.unreceipted, para, dil)}` : null;
  return sections.map((sec) => {
    if (sec.key === "kasa" && unreceipted && !f.cashOutNote?.trim()) {
      return { ...sec, lines: sec.lines.map((l) => (l === unreceipted ? `${l}${soz.kasa.neyeCiktigiYazilmadi}` : l)) };
    }
    if (sec.key === "kart" && okcHasFigures(fx)) {
      const out = [...sec.lines];
      const c = computeCash(fx);
      if (c.cardSource === "bank" && c.cardDiff !== null) {
        const kasadan = kasaHal(k, "tan", false, dil);
        const fark = moreLess(c.cardDiff, para, dil);
        // Metnin kart satırı (okcTextBlock) → e-postadaki uzun hâli; sonundaki ek (düşülen kart) aynı kalır
        for (const [kisa, uzun] of [
          [soz.kart.kartAyni(kasaIc(k, dil)), soz.kart.kartBankaAyni(kasaIc(k, dil))],
          [soz.kart.bankaFarkli(kasadan, fark), soz.kart.kartBankaFarkli(kasadan, fark)],
        ]) {
          const i = out.findIndex((l) => l.startsWith(kisa));
          if (i >= 0) out[i] = `${uzun}${out[i].slice(kisa.length)}`;
        }
      }
      const lines = okcReconcile(fx, "admin", para, k, dil);
      const card = lines.find((l) => l.key === "okc-card");
      if (!card) return { ...sec, lines: out };
      const rest = new Set(lines.filter((l) => l.key !== "okc-card").map((l) => `${TONE_MARK[l.tone]} ${l.text}`));
      const at = out.findIndex((l) => rest.has(l));
      out.splice(at < 0 ? out.length : at, 0, `${TONE_MARK[card.tone]} ${card.text}`);
      return { ...sec, lines: out };
    }
    return sec;
  });
}

/**
 * Kasa e-postasının Resend anahtarı (Idempotency-Key; denetim E-40): rapor satırına ve sürümüne özgü, `cash-{id}-r{sürüm}`.
 * Aynı sürüm iki kez gitmez ("Yeniden dene" aynı anahtarla); silinip aynı gün yeniden girilen rapor yeni satırdır, sürümü
 * yine 1'den başlar ama anahtarı silinenden farklıdır. Resend anahtarı 24 saat tutar: güne göre anahtar
 * (`cash-{gün}-r{sürüm}`) silinip yeniden girilen günün e-postasını göndermezdi (aynı gövde: eski sonuç; farklı gövde:
 * 409). İşlem geçmişinin anahtarı `cashLogKey` (şubenin günü ve sürümü): son gönderimin kaydı.
 */
export function cashEmailKey(row: { id: number; revision: number }): string {
  return `cash-${row.id}-r${row.revision}`;
}

/**
 * Kasa e-postasının işlem geçmişi anahtarı (`notification_log`): şubenin günü ve sürümü, `cash:{gün}:r{sürüm}`; Tuzla
 * dışındaki şubede sonuna `:{şube}` (Tuzla'nın anahtarı bugünkü gibi kalır). Şubesiz anahtarda aynı günün iki şube
 * raporu tek satıra düşüyor, ikincinin sonucu birincinin kaydını eziyordu (21 Kasım denetimi #2)
 */
export function cashLogKey(row: { date: string; revision: number; branchId: string }): string {
  return `cash:${row.date}:r${row.revision}${row.branchId !== DEFAULT_BRANCH_ID ? `:${row.branchId}` : ""}`;
}

/**
 * Kasa raporunun numarası (sahibin kararı, 4 Kasım 2026): iş gününden, "KR-20261103". Şubenin günü başına tek rapor
 * olduğu için (cash_reports_date_uq: gün ve şube) şube içinde benzersizdir; silinip yeniden girilen ya da geç girilen
 * rapor da aynı numarayı alır, sıra kaymaz. İki şubenin aynı günkü raporu aynı numarayı taşır: birden çok kasa açıkken
 * e-posta, WhatsApp metni ve panel numaranın yanına şubenin adını yazar (`branchPart`). Panel, e-posta ve WhatsApp aynı
 * numarayı yazar
 */
export function reportNo(date: string): string {
  return `KR-${date.replaceAll("-", "")}`;
}

/** Numaranın yanındaki şube: " · Marina" (birden çok kasa açıkken); tek kasada boş */
export function branchPart(branchName: string | null | undefined): string {
  return branchName ? ` · ${branchName}` : "";
}

/**
 * E-posta konusu: "Kasa raporu KR-20261021 · 21 Ekim Salı · 120 ₺ eksik"; birden çok kasa açıkken numaranın yanında
 * şube ("Kasa raporu KR-20261021 · Marina · 21 Ekim Salı · 120 ₺ eksik")
 */
export function reportSubject(f: CashReportFields, para: ParaBicimi, revision = 1, branchName?: string | null, dil: Dil = "tr"): string {
  const soz = raporMetni(dil);
  const c = computeCash(f);
  const fark = c.kind === "even" ? soz.kasaTutuyor : diffText(c.cashDiff, para, dil);
  return `${soz.konu(`${reportNo(f.date)}${branchPart(branchName)}`, longDateTR(f.date, dil), fark)}${revision > 1 ? soz.guncellendi : ""}`;
}

/** E-posta adresleri: virgül, noktalı virgül, boşluk ya da satırla ayrılmış metinden; tekrarlar ve geçersizler çıkar */
export function parseEmails(raw: string): { valid: string[]; invalid: string[] } {
  const parts = raw
    .split(/[\s,;]+/)
    .map((p) => p.trim().toLocaleLowerCase("en"))
    .filter(Boolean);
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(p) || p.length > 254) invalid.push(p);
    else if (!valid.includes(p)) valid.push(p);
  }
  return { valid, invalid };
}

/**
 * Yönetici alıcıları hiç kaydetmediyse kasa raporunun gittiği adresler: ortamdaki `CASH_REPORT_RECIPIENTS` (virgül,
 * noktalı virgül ya da satırla ayrılmış; Vercel'de canlı ortamda). Adresler kodda durmaz: yerel bir kurulum gerçek
 * kişilere rapor göndermesin. Tanımlı değilse liste boştur ve rapor e-postasız kaydedilir.
 */
export function defaultCashRecipients(env: Record<string, string | undefined>): string[] {
  return parseEmails(env.CASH_REPORT_RECIPIENTS ?? "").valid;
}
