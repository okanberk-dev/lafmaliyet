import { z } from "zod";

import { DEFAULT_BRANCH_ID } from "./branches";
import type { ParaBicimi } from "./format";
import { addDays, dayMonthTR, daysBetween, isCalendarDate, longDateTR } from "./reminders";
import { kurus } from "./money";
import type { Dil } from "./dil";
import { kasaRaporuMetin } from "./kasa-raporu-metin";
import { isYeriMetni } from "./sube-tipi";

/**
 * Kapalı gün ve personelin özel günleri (saf; plan docs/planlar/personel-yetki.md §2.9; docs/OZEL-GUNLER.md ›
 * Ekran, docs/KASA-RAPORU.md › Kafe kapalıydı). Tek kavram: özel günlerin `kapali` satırı. Personel
 * yalnız dün için "Kafe kapalıydı" der (yöneticinin onayıyla, kanıta karşı); ileri tarihli maç, AVM etkinliği,
 * kampanya ve diğerini onaysız ekler (sınırlı). Kanıt sayıları, kırmızı kural, sınırlar ve metinler burada; testler
 * tests/kapali-gun.test.ts.
 */

// ---------------------------------------------------------------- Kapalı günler

/** Özel günün tarih aralığı ve türü (special_days) */
export interface SpecialRange {
  kind: string;
  dateFrom: string;
  dateTo: string;
}

/**
 * [from, to] içindeki kapalı işaretli günler, artan sırayla ve tekrarsız. Raporu olan gün kapalı sayılmaz (kafe o gün
 * açılmış; ay bilgisi, komisyon ve eksik rapor listesi kapalı günü raporlu günün önüne koymaz).
 */
export function closedDaysIn(special: readonly SpecialRange[], from: string, to: string, reported: Iterable<string> = []): string[] {
  if (from > to) return [];
  const have = new Set(reported);
  const days = new Set<string>();
  for (const r of special) {
    if (r.kind !== "kapali" || r.dateTo < from || r.dateFrom > to) continue;
    for (let d = r.dateFrom < from ? from : r.dateFrom; d <= r.dateTo && d <= to; d = addDays(d, 1)) if (!have.has(d)) days.add(d);
  }
  return [...days].sort();
}

/** Üst üste günleri aralıklara toplar: ["3","4","5","9"] → [{3,5},{9,9}] (yöneticinin kartlarında "3 gün üst üste") */
export function consecutiveRuns(days: readonly string[]): { from: string; to: string; days: string[] }[] {
  const out: { from: string; to: string; days: string[] }[] = [];
  for (const d of [...new Set(days)].sort()) {
    const last = out[out.length - 1];
    if (last && addDays(last.to, 1) === d) {
      last.to = d;
      last.days.push(d);
    } else out.push({ from: d, to: d, days: [d] });
  }
  return out;
}

// ---------------------------------------------------------------- Kanıt

/**
 * İşlem geçmişinde kanıt sayılmayan personel işlemleri (adın başıyla): hesap, parola, iki adımlı doğrulama, kurtarma
 * kodları, diğer cihazlar, oturum, bildirim ayarı, hatırlatıcı, özel gün ve kapalı gün. Kalan her yazım (silme kayıtları
 * dahil) o gün panelde çalışıldığını gösterir.
 */
export const EVIDENCE_IGNORED_ACTIONS: readonly string[] = [
  "Hesap",
  "Parola",
  "Hatalı parola",
  "İki adımlı",
  "Kurtarma",
  "Diğer cihazlar",
  "Oturumlar",
  "Bildirim",
  "Hatırlatıcı",
  "Özel gün",
  "Kapalı gün",
];

/** Bu işlem kapalı gün için kanıt sayılır mı */
export function isEvidenceAction(action: string): boolean {
  return !EVIDENCE_IGNORED_ACTIONS.some((p) => action.startsWith(p));
}

/**
 * Kendi tablosunda şube şube sayılan işlemler (adın başıyla): kasa raporu, kasadan çıkan, zayi ve ikram. Şubenin kanıtı
 * bunları işlem geçmişinden değil kaydın şubesinden sayar: şubesiz personelin Tuzla'ya girdiği rapor Marina'nın kapalı
 * gününe iz sayılmasın (docs/SUBE.md › Kapalı gün). Silme kaydı ("Kasadan çıkan silindi") sayılır: satır tablodan gitti
 */
export const BRANCH_COUNTED_ACTIONS: readonly string[] = ["Kasa raporu", "Kasadan çıkan", "Zayi", "İkram"];

/** İşlem kendi tablosunda şube şube sayılıyor mu (`BRANCH_COUNTED_ACTIONS`; silme kaydı değil) */
export function isBranchCountedAction(action: string): boolean {
  return BRANCH_COUNTED_ACTIONS.some((p) => action.startsWith(p)) && !action.includes("silindi");
}

/**
 * Şubenin kapalı günü için personelin işlem geçmişi (saf; closedDayEvidence okur, docs/SUBE.md › Kapalı gün). Yazımın
 * şubesi kaydın kendi şubesidir (`branchId`, şube ayrımı migration 0101: formun ya da seçili şube); kayıtta yoksa (eski
 * kayıt, "Tümü"de yazılan) kişinin hesabının şubesi (`userBranchId`):
 * - `own`: o şubede yapılmış kanıt sayılan yazımlar: kırmızı;
 * - `shared`: şubesi belli olmayan yazımlar (kayıtta da hesapta da şube yok): uyarı;
 * - başka şubenin yazımı sayılmaz; kendi tablosunda şube şube sayılan işlemler (`isBranchCountedAction`) hiç sayılmaz.
 */
export function branchStaffWrites(logs: readonly { action: string; userBranchId: string | null; branchId?: string | null }[], branchId: string): { own: number; shared: number } {
  let own = 0;
  let shared = 0;
  for (const l of logs) {
    if (!isEvidenceAction(l.action) || isBranchCountedAction(l.action)) continue;
    const where = l.branchId ?? l.userBranchId;
    if (where === branchId) own++;
    else if (where === null) shared++;
  }
  return { own, shared };
}

/**
 * Şubenin kapalı günü için açılan kontrol listeleri (saf; docs/SUBE.md › Kapalı gün): kaydın şubesi o şubeyse kırmızı
 * (`own`), başka şubenin kaydı sayılmaz. Kaydın şubesi şube ayrımından beri hep bilinir (migration 0101: bütün
 * şubelerin listesinin her şubede kendi kaydı var); şubesiz kayıt (`branchId` boş) gelirse uyarıdır (`shared`)
 */
export function branchChecklistRuns(runs: readonly { branchId: string | null }[], branchId: string): { own: number; shared: number } {
  return {
    own: runs.filter((r) => r.branchId === branchId).length,
    // yönetici-kapsamı: genel bütün şubelerin kapalı günü her şubeye uygulanır, okunur
    shared: runs.filter((r) => r.branchId === null).length,
  };
}

/** Bir günün panelde ve sitede bıraktığı izler (closedDayEvidence sayar; tutar yok) */
export interface ClosedEvidence {
  /** Kasa raporu var */
  report: boolean;
  cashOuts: number;
  waste: number;
  /** Açılan kontrol listesi */
  checklists: number;
  /** Karaoke oturumu (iş günü penceresinde başlayan, iptal edilmemiş) */
  karaoke: number;
  /** Personelin İşlem geçmişindeki yazımları (iş günü penceresinde; hesap ve hatırlatıcı hariç) */
  staffWrites: number;
  /**
   * Şubenin kanıtında hangi şubede bırakıldığı belli olmayan izler (yalnız şube verilince; closedDayEvidence): bütün
   * şubelerin kontrol listesinin koşusu ve şubesiz personelin işlem geçmişi. Uyarıdır, onayı kapatmaz
   */
  sharedTraces?: number;
  /**
   * Aynı şubenin önceki ve sonraki raporunun Z no'ları arasında bu güne düşen boşluk (şube başına, mergeBranchContinuity):
   * "red" kesin, "warn" arada başka raporsuz gün var
   */
  zGap: { level: "red" | "warn"; text: string } | null;
  /** Aynı şubenin sonraki raporunun açılışı önceki raporunun devriyle tutmuyor (yalnız uyarı) */
  opening: { ok: boolean; text: string } | null;
  /** Sitenin sayıları (null: okunamadı ya da bağlantı kapalı; yönetici kartı ayrı sorar) */
  site?: { cafe: number; manual: number; counter: number; shop: number } | null;
  /**
   * AsilPOS'un o günkü gün sonu (denetim E-36; yalnız AsilPOS günlerinde, geçiş günü seçili ve gün ondan önce değilse):
   * Z no, fiş sayısı ve Z toplamı. Geçiş günü boşken ya da gün ondan önceyse hep null (deneme günleri kanıt değil)
   */
  asilpos?: { zNo: number; receipts: number; zTotal: number } | null;
}

export const EMPTY_EVIDENCE: ClosedEvidence = { report: false, cashOuts: 0, waste: 0, checklists: 0, karaoke: 0, staffWrites: 0, zGap: null, opening: null };

/** Kanıtın satırları: kırmızı (onayı kapatır), uyarı ve bilgi; tutar yazılmaz */
export interface EvidenceLines {
  red: string[];
  warn: string[];
  info: string[];
}

/**
 * Kanıtın yönetici kartındaki satırları. Kırmızı (onay kapalı): kasa raporu, AsilPOS'ta satışlı gün sonu, kasadan
 * çıkan, zayi / ikram, açılan kontrol listesi, karaoke, personelin işlem geçmişi yazımı, Z no boşluğu, sitede kafe, elle
 * girilen ya da kasada ödenen sipariş. Uyarı: açılış devri, arada başka raporsuz gün varken Z boşluğu, AsilPOS'ta satışsız
 * gün sonu, şubesi belli olmayan izler (`sharedTraces`). Bilgi: mağaza kolisi. Tutar yazılmaz (AsilPOS'ta yalnız Z no ve fiş sayısı).
 */
export function closedEvidenceText(e: ClosedEvidence, dil: Dil = "tr"): EvidenceLines {
  const soz = kasaRaporuMetin(dil);
  const red: string[] = [];
  const warn: string[] = [];
  const info: string[] = [];
  if (e.report) red.push(soz.closedDays.kasaRaporuGirilmis);
  if (e.asilpos) (asilposSold(e.asilpos) ? red : warn).push(asilposEvidenceText(e.asilpos, dil));
  if (e.cashOuts) red.push(soz.closedDays.kasadanCikanSatiri(e.cashOuts));
  if (e.waste) red.push(soz.closedDays.zayiIkramKaydi(e.waste));
  if (e.checklists) red.push(soz.closedDays.kontrolListesiAcilmis(e.checklists));
  if (e.karaoke) red.push(soz.closedDays.karaokeOturumu(e.karaoke));
  if (e.staffWrites) red.push(soz.closedDays.islemGecmisindePersonelinKaydi(e.staffWrites));
  if (e.sharedTraces) warn.push(soz.closedDays.subesiBelliOlmayanIz(e.sharedTraces));
  if (e.zGap) (e.zGap.level === "red" ? red : warn).push(e.zGap.text);
  if (e.opening && !e.opening.ok) warn.push(e.opening.text);
  else if (e.opening) info.push(e.opening.text);
  if (e.site) {
    if (e.site.cafe) red.push(soz.closedDays.sitedeKafeSiparisi(e.site.cafe));
    if (e.site.manual) red.push(soz.closedDays.paneldenElleGirilenSiparis(e.site.manual));
    if (e.site.counter) red.push(soz.closedDays.kasadaOdenenUygulamaSiparisi(e.site.counter));
    if (e.site.shop) info.push(soz.closedDays.sitedeMagazaSiparisiKargo(e.site.shop));
  }
  return { red, warn, info };
}

/** AsilPOS'un gün sonunda satış var mı (fiş ya da Z toplamı): kafe açıktı */
export function asilposSold(z: NonNullable<ClosedEvidence["asilpos"]>): boolean {
  return z.receipts > 0 || z.zTotal > 0;
}

/** "AsilPOS'ta Z 14 · 63 fiş" (tutar yok); satışsız gün sonu "AsilPOS'ta Z 14 alınmış, satış yok" */
export function asilposEvidenceText(z: NonNullable<ClosedEvidence["asilpos"]>, dil: Dil = "tr"): string {
  const soz = kasaRaporuMetin(dil);
  return asilposSold(z) ? soz.closedDays.asilposZ(z.zNo, z.receipts > 0 ? soz.closedDays.fis(z.receipts) : "") : soz.closedDays.asilposZAlinmisSatis(z.zNo);
}

/**
 * Panelde iz var mı (personelin isteği yalnız iz yokken açılır; site sayılmaz, yönetici kartında ayrı). AsilPOS'un
 * satışlı gün sonu da iz sayılır (yalnız AsilPOS günlerinde gelir; E-36). Şubesi belli olmayan izler (`sharedTraces`)
 * sayılmaz: yalnız yöneticinin kartında uyarıdır
 */
export function hasPanelEvidence(e: ClosedEvidence): boolean {
  return e.report || (e.asilpos ? asilposSold(e.asilpos) : false) || e.cashOuts > 0 || e.waste > 0 || e.checklists > 0 || e.karaoke > 0 || e.staffWrites > 0 || e.zGap?.level === "red";
}

const zNumber = (z: string | null | undefined): number | null => {
  const t = (z ?? "").trim();
  return /^\d+$/.test(t) ? Number(t) : null;
};

/**
 * Z no sürekliliği: önceki ve sonraki raporun Z no'ları arasındaki boşluk. Boşluk arada raporsuz (ve kapalı işaretli
 * olmayan) öteki günlerin sayısından büyükse bu güne de bir Z düşmüştür (kırmızı); değilse uyarı. Z no sayı değilse ya
 * da komşu yoksa yargı yok.
 */
export function zGapOf(
  date: string,
  prev: { date: string; zNo: string | null } | null,
  next: { date: string; zNo: string | null } | null,
  otherOpenDays: number,
  dil: Dil = "tr",
): ClosedEvidence["zGap"] {
  const soz = kasaRaporuMetin(dil);
  const p = zNumber(prev?.zNo);
  const q = zNumber(next?.zNo);
  if (p === null || q === null || !prev || !next) return null;
  const gap = q - p - 1;
  if (gap <= 0) return null;
  const text = soz.closedDays.zNoIleArasinda(prev.zNo ?? "", dayMonthTR(prev.date, dil), next.zNo ?? "", dayMonthTR(next.date, dil), gap);
  return gap > otherOpenDays ? { level: "red", text } : { level: "warn", text: soz.closedDays.aradaRaporsuzBaskaGun(text) };
}

/** Açılış sürekliliği: "25 Eki açılışı 23 Eki devriyle tutuyor" ya da "… 600 ₺ az" */
export function openingText(prev: { date: string; carry: number } | null, next: { date: string; opening: number } | null, para: ParaBicimi, dil: Dil = "tr"): ClosedEvidence["opening"] {
  const soz = kasaRaporuMetin(dil);
  if (!prev || !next) return null;
  const diff = kurus(next.opening - prev.carry);
  const head = soz.closedDays.acilisiDevriyle(dayMonthTR(next.date, dil), dayMonthTR(prev.date, dil));
  if (Math.abs(diff) < 1) return { ok: true, text: soz.closedDays.tutuyor(head) };
  return { ok: false, text: soz.closedDays.tutmuyor(head, para.money(Math.abs(diff)), diff < 0 ? soz.closedDays.az : soz.closedDays.fazla) };
}

/**
 * Şube şube bakılan Z no ve açılış süreklilikleri tek kanıtta (docs/SUBE.md › Kasa raporu "Tümü"de): her şubenin Z
 * sırası ve devri yalnız kendi raporlarıyla karşılaştırılır (Tuzla'nın Z'si Marina'nınkiyle değil), kapalı gün ise
 * işletmenindir. Z boşluğu herhangi bir şubede kırmızıysa kırmızı, yoksa ilk uyarı; açılış ilk tutmayan, yoksa ilk
 * tutan. Şubesiz (hiç komşu raporu olmayan) gün için ikisi de null.
 */
export function mergeBranchContinuity(parts: readonly Pick<ClosedEvidence, "zGap" | "opening">[]): Pick<ClosedEvidence, "zGap" | "opening"> {
  const zGap = parts.find((p) => p.zGap?.level === "red")?.zGap ?? parts.find((p) => p.zGap)?.zGap ?? null;
  const opening = parts.find((p) => p.opening && !p.opening.ok)?.opening ?? parts.find((p) => p.opening)?.opening ?? null;
  return { zGap, opening };
}

// ---------------------------------------------------------------- Kapalı gün bildirimi

export const CLOSED_REASON_MAX = 60;
/** Kişinin son 30 günde açabildiği bildirim */
export const CLOSED_REQUESTS_PER_30 = 3;

/** `kapali-gun` isteğinin yükü */
export const ClosedDayPayload = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().max(CLOSED_REASON_MAX).nullable(),
  /**
   * Kapalı bildirilen şube: isteği AÇAN personelin kasası (denetim 13 Kasım KP-05; docs/SUBE.md › Kapalı gün). Bu
   * alandan önceki bildirimlerde yok: Tuzla sayılır (closedRequestBranch)
   */
  branchId: z.string().max(24).nullish(),
});
export type ClosedDayPayloadT = z.output<typeof ClosedDayPayload>;

/**
 * Kapalı gün bildiriminin şubesi: yükteki şube; yoksa konudan (`gun:G:şube`, cashDaySubject), o da yoksa (şubelerden
 * önceki bildirim, konu `gun:G`) Tuzla. Bir şubenin raporu, onayı ya da işareti yalnız kendi bildirimlerini kapatır
 */
export function closedRequestBranch(row: { subject?: string | null; payload: unknown }): string {
  const b = (row.payload as { branchId?: unknown } | null)?.branchId;
  if (typeof b === "string" && b) return b;
  const m = /^gun:\d{4}-\d{2}-\d{2}:(.+)$/.exec(row.subject ?? "");
  return m ? m[1] : DEFAULT_BRANCH_ID;
}

/**
 * Kapalı satırı bu şubede geçerli mi: şubenin kendi satırı ya da işletme geneli (şubesi boş). Şube verilmezse ("Tümü",
 * işletme geneli okuma) her satır
 */
export function closedRowApplies(row: { branchId?: string | null }, branchId?: string | null): boolean {
  // yönetici-kapsamı: genel bütün şubelerin kapalı günü her şubeye uygulanır, okunur
  return !branchId || row.branchId == null || row.branchId === branchId;
}

/** Bir günün kapalı işaretleri, şube şube (src/server/closed-days.ts › closedMarksOn) */
export interface ClosedMarks {
  /** İşletme geneli (şubesi boş) kapalı satırı var */
  all: boolean;
  /** Kendi kapalı satırı olan şubeler */
  branches: ReadonlySet<string>;
  /** O gün açık fiziksel şubeler (etkin, açılış günü gelmiş): hepsinin kendi satırı varsa işletme de kapalıdır */
  open: readonly string[];
}

/** Günü kapsayan `kapali` satırlarından ve şube kütüğünden günün işaretleri (saf; closedMarksOn okur) */
export function closedMarksOf(
  rows: readonly { branchId: string | null }[],
  branches: readonly { id: string; kind: string; active: boolean; openedOn: string | null }[],
  day: string,
): ClosedMarks {
  return {
    // yönetici-kapsamı: genel bütün şubelerin kapalı günü her şubeye uygulanır, okunur
    all: rows.some((r) => r.branchId === null),
    branches: new Set(rows.flatMap((r) => (r.branchId ? [r.branchId] : []))),
    open: branches.filter((b) => b.active && b.kind === "fiziksel" && (!b.openedOn || b.openedOn <= day)).map((b) => b.id),
  };
}

/**
 * Kayıt o gün kapalı işaretli mi, kaydın şubesine göre (docs/SUBE.md › Kapalı gün). Şubeli kayıt (şubenin kontrol
 * listesi): şubesinin ya da işletme genelinin işareti; öteki şubenin kapalı günü bu şubenin günü değil. Şubesiz kayıt
 * (bütün şubelerin listesi): işletme kapalıysa, yani işletme geneli işaret ya da o gün açık her fiziksel şubenin kendi
 * işareti varsa (yalnız Tuzla kapalıyken Marina açıktı, bütün şubelerin listesi beklenir)
 */
export function closedForBranch(branchId: string | null | undefined, marks: ClosedMarks): boolean {
  if (marks.all) return true;
  if (branchId) return marks.branches.has(branchId);
  return marks.open.length > 0 && marks.open.every((b) => marks.branches.has(b));
}

/**
 * Zilin dünkü kontrol listeleri (src/server/actions/notifications.ts): şubesi o gün kapalı işaretli, hiç açılmamış liste
 * eksik sayılmaz (dalga 10 §2.9), şube şube. Önceden herhangi bir şubenin kapalı işareti bütün şubelerin açılmamış
 * listelerini susturuyordu: Marina dün kapalıyken Tuzla'nın eksik listesi zile düşmüyordu
 */
export function closedDayBellLists<T extends { branchId?: string | null; run: unknown }>(lists: readonly T[], marks: ClosedMarks): T[] {
  return lists.filter((l) => Boolean(l.run) || !closedForBranch(l.branchId, marks));
}

/**
 * Sabah e-postasının kontrol kutusu (src/server/data/checklists.ts › loadKontrolDigest), şube şube: hiç açılmamış liste,
 * şubesi o gün kapalı işaretliyse ve şubede günün izi yoksa eksik sayılmaz, kutuya girmez (onaylı kapalı gün kutuya
 * girmez, dalga 10 §2.9). İz: şubenin kasa raporu (`reported`, raporu olan şubeler) ya da başlamış listesi; bütün
 * şubelerin listesinde herhangi bir rapor ya da başlamış liste. Önceden kural işletmenin tamamına bakıyordu (herhangi bir
 * kapalı işaret, hiç rapor yok, hiç liste açılmamış): Marina'nın raporu Tuzla'nın kapalı gününün listelerini eksik
 * yazdırıyor, Marina'nın kapalı işareti raporsuz sabahta Tuzla'nın eksik listelerini düşürüyordu
 */
export function closedDayDigestLists<T extends { branchId?: string | null; run: unknown }>(lists: readonly T[], marks: ClosedMarks, reported: ReadonlySet<string>): T[] {
  const started = new Set(lists.filter((l) => l.run).map((l) => l.branchId ?? null));
  const anyTrace = reported.size > 0 || started.size > 0;
  return lists.filter((l) => {
    if (l.run) return true;
    const branch = l.branchId ?? null;
    if (!closedForBranch(branch, marks)) return true;
    return branch === null ? anyTrace : reported.has(branch) || started.has(branch);
  });
}

/** İsteğin başlığı (tutarsız): "23 Ekim kapalı gün" */
export const closedTitle = (date: string) => `${dayMonthTR(date)} kapalı gün`;
/** Kapalı satırının adı (Kasa raporu; ileri tarihli kapalı günler listesinde de görünür) */
export const closedSpecialTitle = (reason: string | null) => (reason?.trim() ? reason.trim().slice(0, 60) : kasaRaporuMetin.tr.closedDays.kafeKapali);
/** Satırın adı ekranda: notsuz günün hazır adı okuyanın dilinde ve şubenin iş türüyle, kişinin yazdığı not olduğu gibi */
export const kapaliGunAdi = (title: string, isTuru: string | null | undefined, dil: Dil = "tr") =>
  title === closedSpecialTitle(null) ? isYeriMetni(kasaRaporuMetin(dil).closedDays.kafeKapali, isTuru) : title;

export const closedText = (dil: Dil = "tr") => {
  const soz = kasaRaporuMetin(dil);
  return {
    onlyYesterday: soz.closedDays.yalnizDunIcinKafe,
    evidence: soz.closedDays.oGunPaneldeKayit,
    already: soz.closedDays.buGunIcinBildiriminiz,
    rejected: soz.closedDays.yoneticiBuGunIcin,
    approved: soz.closedDays.buGunZatenKapali,
    tooMany: soz.closedDays.son30GundeEn,
    withdrawOnce: soz.closedDays.kapaliGunBildirimiGunde,
    adminOnly: soz.closedDays.yoneticiDogrudanIsaretler,
    red: soz.closedDays.oGunKayitVar,
    reportExists: soz.closedDays.buGununKasaRaporu,
    refusal: soz.closedDays.buGunKafeKapali,
    future: soz.closedDays.bugunYaDaIleri,
  } as const;
};
export const CLOSED_TEXT = closedText();

/**
 * Kasa raporu › İleri tarihli kapalı günler (Özel günler bölümü 4 Aralık 2026'da kaldırıldı, L5): yönetici ve müdür
 * yarından itibaren kapalı gün ekler, başlamamış olanı siler (src/server/actions/special-days.ts › saveClosedDayAhead)
 */
export const closedAheadText = (dil: Dil = "tr") => {
  const soz = kasaRaporuMetin(dil);
  return {
    notFuture: soz.closedDays.ileriTarihliKapaliGun,
    overlap: (range: string) => soz.closedDays.buGunlerdeZatenKapali(range),
    ended: soz.closedDays.buKapaliGunBuradan,
    sharedAdminOnly: soz.closedDays.butunSubelerinKapaliGununu,
  } as const;
};
export const CLOSED_AHEAD_TEXT = closedAheadText();

/** Personelin kasa sayfasındaki pencere metni */
export const closedDialogText = (date: string, dil: Dil = "tr") =>
  {
  const soz = kasaRaporuMetin(dil);
  return soz.closedDays.yoneticiOnaylayincaIcinEksik(longDateTR(date, dil));
};

/**
 * Personelin kasa satırı (denetim SB-X1): dünün bildirimi kapandı ama gün kapalı işaretli değil. Yeniden bildirilemez;
 * satır nedenini söyler: "Kapalı gün bildirimi geri alındı: Yönetici kapalı işaretini kaldırdı. Raporu girin."
 */
export function closedEndedTitle(status: string, note: string | null, dil: Dil = "tr"): string {
  const soz = kasaRaporuMetin(dil);
  const head = status === "expired" ? soz.closedDays.kapaliGunBildirimininSuresi : status === "superseded" ? soz.closedDays.kapaliGunBildirimiKapandi : soz.closedDays.kapaliGunBildirimiGeri;
  return soz.closedDays.raporuGirin(head, note ? `: ${note}` : "");
}

/** Personelin zil satırı: "23 Eki Per: kapalı gün onaylandı" */
export function closedBellTitle(shortDay: string, status: "approved" | "rejected" | "revoked" | "superseded" | "expired"): string {
  const verb = { approved: "onaylandı", rejected: "reddedildi", revoked: "geri alındı", superseded: "kapandı", expired: "süresi doldu" }[status];
  return `${shortDay}: kapalı gün ${verb}`;
}

// ---------------------------------------------------------------- Personelin özel günleri

/** Personelin seçebildiği türler ve etkiler (kapalı yok; ±%30 yöneticinin) */
export const STAFF_SPECIAL_KINDS = ["derbi", "avm", "kampanya", "diger"] as const;
export type StaffSpecialKind = (typeof STAFF_SPECIAL_KINDS)[number];
export const STAFF_EFFECTS = [0.15, 0, -0.15] as const;

export const STAFF_SPECIAL_LIMITS = {
  /** En geç bugünden bu kadar gün ileriye */
  aheadDays: 60,
  /** Bir özel gün en çok bu kadar gün sürer */
  maxSpan: 3,
  /** Kişinin gelecekte kapsadığı günler toplamı */
  futureDays: 14,
  /** Personelin iş gününde en çok yazımı (ekleme, düzeltme, silme; hepsi birlikte) */
  dailyWrites: 20,
} as const;

export const STAFF_SPECIAL_TEXT = {
  title: "Ad gerekli",
  order: "Bitiş başlangıçtan önce olamaz",
  span: "En çok 3 gün seçilebilir",
  ahead: "En çok 60 gün ileriye girilebilir",
  tomorrow: "Özel gün yarından itibaren girilebilir",
  overlap: (name: string) => `Bu günlerde zaten bir özel gün var: ${name}`,
  future: "Gelecekte en çok 14 gün işaretleyebilirsiniz",
  locked: "Başlamış ya da yöneticinin düzenlediği özel gün değiştirilemez",
  daily: "Bugün en çok 20 değişiklik yapılabilir; yarın yeniden deneyin",
  kind: "Bu türü yönetici girer",
  effect: "Etkiyi listeden seçin",
  date: "Geçersiz tarih",
  adminDirect: "Yönetici kapalı günleri Kasa raporu'nda düzenler",
} as const;

export interface StaffSpecialInput {
  kind: string;
  title: string;
  dateFrom: string;
  dateTo: string;
  effect: number;
}

/**
 * Personelin özel gün girdisi geçerli mi (null: evet). `ctx`: iş günü, kişinin bu satır dışındaki gelecekte kapsadığı
 * günler (bugünden sonra), bu satır dışında aralıkla çakışan özel günlerin adları, bugünkü yazım sayısı; düzenlemede satır
 * başlamış mı, yönetici dokunmuş mu.
 */
export function staffSpecialCheck(
  input: StaffSpecialInput,
  ctx: { today: string; ownFutureDays: number; overlapping: readonly string[]; writesToday: number; editing?: { started: boolean; adminTouched: boolean; own: boolean } | null },
): string | null {
  const L = STAFF_SPECIAL_LIMITS;
  const T = STAFF_SPECIAL_TEXT;
  if (ctx.writesToday >= L.dailyWrites) return T.daily;
  if (ctx.editing && (ctx.editing.started || ctx.editing.adminTouched || !ctx.editing.own)) return T.locked;
  if (!(STAFF_SPECIAL_KINDS as readonly string[]).includes(input.kind)) return T.kind;
  if (!(STAFF_EFFECTS as readonly number[]).some((e) => Math.abs(e - input.effect) < 1e-9)) return T.effect;
  if (!input.title.trim()) return T.title;
  if (!isCalendarDate(input.dateFrom) || !isCalendarDate(input.dateTo)) return T.date;
  if (input.dateTo < input.dateFrom) return T.order;
  if (input.dateFrom <= ctx.today) return T.tomorrow;
  if (daysBetween(input.dateFrom, input.dateTo) + 1 > L.maxSpan) return T.span;
  if (input.dateTo > addDays(ctx.today, L.aheadDays)) return T.ahead;
  if (ctx.overlapping.length) return T.overlap(ctx.overlapping[0]);
  if (ctx.ownFutureDays + daysBetween(input.dateFrom, input.dateTo) + 1 > L.futureDays) return T.future;
  return null;
}

/** Personelin listesindeki ikinci satır: "25 Eki Cmt · Derbi / maç · +%15 · Ahmet ekledi" (tutar ve not yok) */
export function staffSpecialLine(range: string, tail: string, addedBy: string | null): string {
  return [range, tail, addedBy ? `${addedBy} ekledi` : null].filter(Boolean).join(" · ");
}
