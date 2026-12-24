// Bugün ekranının saf mantığı (sunucuda ve testlerde çalışır; veritabanı ve tarayıcı yok): günün işleri rol rol, her
// birinin durumu ve ilgili ekranın adresi, Şimdi / Sonra / Tamam bölümleri, sayfa başlığı, "Bugün kafede" satırları ve
// ekranın kendiliğinden yenileneceği an. Olguları sunucu toplar (src/server/data/today.ts); yöneticiye ait olgular
// personel için hiç yüklenmez. Satırların kuralları ve yeni satır ekleme: docs/BUGUN.md. Testler: tests/bugun.test.ts.

import { ALL_BRANCHES, BRANCH_PARAM } from "@/lib/branches";
import { sharedRecordsNote } from "@/lib/branch-view";
import { CASH_OUT_INVOICES_HREF } from "@/lib/cash-outs";
import { anaParaBiriminde, EKRAN_PARA_SINIFI, ekranParadaAcik, ekranParaSinifi } from "@/lib/ekran-para";
import { ekranTipteAcik, isTuruOf, isYeriMetni, type SubeTipi } from "@/lib/sube-tipi";
import {
  branchDayKey,
  businessDate,
  carryChecks,
  carryChecksByBranch,
  CASH_EVENING_HOUR,
  DAY_TURN_HOUR,
  diffKind,
  diffText,
  isCashEvening,
  lateCorrections,
  type CarryCheck,
  type CashRevisionRow,
} from "@/lib/cash-report";
import { checklistHref, checklistKey, isStarted, itemsText, lateFinish, listState, listTitle, nowBusinessMinute, opensMinute, timeTR, whoText, type ChecklistLite } from "@/lib/checklists";
import { MONTH_NAMES } from "@/lib/constants";
import { unpricedNotice } from "@/lib/count-item";
import type { ParaBicimi } from "@/lib/format";
import { subeParasi } from "@/lib/para";
import { JOBS_HREF, systemAlerts, type JobHealth, type JobKey } from "@/lib/job-health";
import { isPlayable, phase, sessionEnd, sessionStart, trClock, type KaraokeSessionDTO } from "@/lib/karaoke/session";
import { asilposPhotoText, staffBeforeDayEndTextOf } from "@/lib/asilpos/foto";
import type { KasaName } from "@/lib/asilpos/kasa";
import { kasaIc } from "@/lib/asilpos/kasa-adi";
import { otomatikNotDilinde, yazarDilinde } from "@/lib/asilpos/otomatik-not";
import { kasaName } from "@/lib/asilpos/switch";
import { bugunMetin } from "@/lib/bugun-metin";
import { bugunOrtakMetin } from "@/lib/bugun-ortak-metin";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { tarihEN } from "@/lib/dil/tarih";
import { holdAlert, HOLDS_HREF } from "@/lib/price-hold";
import { pendingSummary } from "@/lib/recipe-change";
import { addDays, dayMonthTR, longDateTR, shiftMonth, todayTR, type UpcomingItem } from "@/lib/reminders";
import { requestCountText, RETIRED_REQUEST_KINDS, waitedText, type StaffRequestKind } from "@/lib/staff-requests";

import type { TaskStatus } from "../dashboard-tasks";
import { COUNT_GRACE_DAYS, staffLateEditNotice, unpricedExtrasNotice, type StaffLateEdit, type UnpricedExtras } from "../sayim/logic";

import { checklistYesterday, posRow } from "./rows-ops";
import type { OpsDayFacts } from "./rows-ops";

/**
 * Satırların anahtarları. İkinci paketin grupları kendi satırlarını ekler (docs/planlar/CRITIQUE2.md R14): kontrol
 * `liste-dun`, `liste-{templateId}` (bütün şubelerin listesinin şube satırı `liste-{templateId}-{şube}`, şube ayrımı;
 * checklistKey) ve okunamazsa `liste`; komisyon `komisyon`. Hızlı sayım ve mal siparişi satırları
 * (`hizli-sayim`, `mal-siparisi`, `mal-taslak`) 26 Eki 2026'da özellikleriyle birlikte kaldırıldı. "Tümü"de birden çok
 * kasa açıkken yöneticinin kasa satırları şube başına: `kasa-dun:{şube}`, `kasa:{şube}`.
 */
export type DayTaskKey =
  | "isler"
  | "kasa-dun"
  | `kasa-dun:${string}`
  | `kasa:${string}`
  | "liste-dun"
  | `liste-${number}`
  | `liste-${number}-${string}`
  | "liste"
  | "odeme"
  | "komisyon"
  | "fatura"
  | "urun"
  | "fiyat-yok"
  | "onay"
  | "fiyat-onay"
  | "zam"
  | "modpos"
  | "sayim-gecen"
  | "sayim-personel"
  | "sayim-ek-fiyat"
  | "zayi"
  | "kasa"
  | "kanal"
  | "sayim-son";

export interface DayTask {
  key: DayTaskKey;
  title: string;
  /** Genel bakış'taki "Bu ayın işleri"yle aynı durumlar (done / todo / warn / later) */
  status: TaskStatus;
  /** Rozet; verilmezse durumun adı yazılır (Tamam, Yapılacak, Sorun var, Sonra) */
  badge?: string;
  /** Bir iki satırlık açıklama */
  detail: string;
  /** İlgili ekranın tam adresi (gün, ay, süzgeç, bölüm) */
  href: string;
  /** Bağlantının kısa adı, ör. "Raporu gir" */
  action: string;
}

/** Kasa raporunun Bugün'e giden kısmı (fotoğraf, kasadan çıkanlar, e-posta durumu gerekmez) */
export interface CashLite {
  date: string;
  cashDiff: number;
  zTotal: number;
  cash: number;
  card: number;
  submittedByName: string;
  revision: number;
  note: string | null;
  /** Yalnız yönetici: kasanın bütünlük uyarıları (CASH_FLAGS); varsa satır "sorun var" olur */
  flags?: string[];
  /**
   * AsilPOS gününün otomatik raporu (gün sonu tam, 24 Kasım 2026; src/lib/asilpos/foto.ts): personelin tek işi gün sonu
   * fotoğrafı. "pending" istenen fotoğraf eklenmedi (ya da okunamadı); "done" eklendi. Elle girilen raporda yok
   */
  asilposPhoto?: "pending" | "done";
  /** Bekleyen fotoğrafın personel metni, yalnız Tuzla'nın Beko'sunda (Beko'dan alınan Z raporu); yoksa eski Pavo metni */
  asilposPhotoText?: string;
  /** Kör kasa (bulgu 0; personelin AsilPOS günü): fark sıfırlanmış gelir, satır farkı yazmaz */
  blind?: true;
}

/** "Tümü"de birden çok kasa açıkken bir şubenin kasası (yönetici): dünün ve bugünün raporu, şubenin ilk raporu */
export interface CashTill {
  id: string;
  name: string;
  today: CashLite | null;
  yesterday: CashLite | null;
  firstDate: string | null;
  /**
   * Şubenin dünkü kapalı gün durumu (kapalı gün şubenindir; closedYesterday şubeyle sorar): Tuzla'nın kapalı günü
   * Marina'nın "girilmedi" satırını gizlemez. Verilmezse işletmenin olgusuna (`closed`) bakılır
   */
  closed?: NonNullable<DayFacts["closed"]>["yesterday"];
  /**
   * AsilPOS gününde gün sonu geldi ama çekmece sayılmadı, rapor yazılmadı (dün ve bugünden; asilposNoCountDays): "girilmedi"
   * yerine "Sayım yok" ve AsilPOS'ta nereden sayılacağı
   */
  noCount?: string[];
  /** Şubenin yazarkasası Tuzla'nın Beko'su (AsilPOS'un son gönderdiği okc tokenkablo): gün sonundan önceki metin Beko'yu söyler */
  beko?: boolean;
  /** Türkiye'nin cihazları beklenmeyen şube (turkiyeCihaziOf): gün sonundan önceki metin fotoğraf istemez */
  cihazsiz?: true;
  /** Şubenin iş türü, yalnız mağazada: kapalı gün metni "kafe" yerine "mağaza" der (src/lib/sube-tipi.ts isYeriMetni) */
  isTuru?: string;
  /** Şubenin AsilPOS'a geçiş günü (yalnız metinler); verilmezse DayFacts.asilposSwitch */
  asilposSwitch?: string | null;
  /**
   * Şubenin kasa raporunun beklendiği saat (şube ayarı isletme.takvim): "Tümü"de her kasanın akşamı kendi saatiyle (zil
   * de kasa kasa bakar). Verilmezse DayFacts.eveningHour
   */
  eveningHour?: number;
}

/**
 * Kasanın bütünlük uyarıları (kasa'nın carryChecks ve lateCorrections'ı; docs/KASA-RAPORU.md › Açılış ve devir). ("ModPOS
 * API'den farklı" işareti canlı bağlantıyla birlikte kaldırıldı; docs/planlar/modpos-kaldirma.md.)
 */
export const CASH_FLAGS = { carry: bugunMetin.tr.acilisDevirleTutmuyor, late: bugunMetin.tr.ertesiGunDuzeltildi } as const;

/** Günün olguları. Yöneticiye ait alanlar personelin olgusunda hiç doldurulmaz; mantık da rolü ayrıca denetler */
export interface DayFacts {
  role: "admin" | "staff";
  now: Date;
  /**
   * Kasa raporunun beklendiği saat (şube ayarı isletme.takvim; seçili şubenin, "Tümü"de varsayılan şubenin; "Tümü"de
   * kasa satırları her kasanın kendi saatiyle, CashTill.eveningHour). Yoksa 20:00 (CASH_EVENING_HOUR)
   */
  eveningHour?: number;
  /**
   * AsilPOS'a geçiş günü (iki rol; yalnız metinler: günün kasası "ModPOS" ya da "AsilPOS", src/lib/asilpos/switch.ts
   * kasaName). Yoksa ya da null her metin bugünkü gibi ModPOS der
   */
  asilposSwitch?: string | null;
  /**
   * Dünün ve bugünün (iş günü) raporu, ilk raporun günü; null: okunamadı. Personelde kendi kasasının (raporu yazdığı
   * şube). `tills`: yalnız yönetici, "Tümü"de birden çok kasa açıkken her şubenin kasası; verilince kasa satırları şube
   * başına çıkar (tek şubede yok, satırlar bugünkü gibi)
   */
  cash: { today: CashLite | null; yesterday: CashLite | null; firstDate: string | null; tills?: CashTill[]; noCount?: string[]; beko?: boolean; cihazsiz?: true; isTuru?: string } | null;
  /**
   * Yalnız personel: iş gününün zayi / ikram kayıtları (src/lib/waste.ts summarize özeti); `asilpos`: iş günü AsilPOS
   * günü (ürün ikramı AsilPOS'ta işaretlenir; yoksa ya da false bugünkü gibi)
   */
  waste?: { count: number; zayi: string | null; ikram: string | null; asilpos?: boolean } | null;
  /**
   * Bu ayın (takvim) sayılan / sayılacak kalemi; geçen ayın sayımı var mı (sayım ya da ek kalem) ve orada sayılan /
   * sayılacak kalem
   */
  stock: { month: string; counted: number; total: number; prevMonth: string; prevHasData: boolean; prevCounted: number; prevTotal: number } | null;
  /**
   * Seçim bir online kanal (şube ayrımı, 27 Kasım 2026): kanalın adı. Kanalın kasası, stoğu ve vardiyası yok; kasa ve
   * sayım satırları yerine tek satır "Bu kanalın kasası ve stoğu yok" (`channelRow`). Önceden kanal seçiliyken Tuzla'nın
   * kasası ve sayımı görünüyordu. Yoksa ya da null bugünkü gibi
   */
  channel?: string | null;
  // ---- Yalnız yönetici
  /** Günlük işlerin ciddi sorunları (ops'un sistem uyarıları, yalnız canlıda; systemIssues) */
  system?: { title: string; body: string }[] | null;
  /** Ödemeler & hatırlatıcılar listesi (loadUpcoming); null: okunamadı */
  payments?: UpcomingItem[] | null;
  /**
   * Şube seçiliyken "Yalnız not" kipinde (şube ayrımı 2) listeye girmeyen, zamanı gelmiş işletme geneli ödemelerin sayısı:
   * Ödemeler satırında tek satır not ("N işletme geneli kayıt · Tümü'de"); tutar ve ad yok. Yoksa ya da 0 not yok
   */
  paymentsSharedHidden?: number;
  /**
   * Geciken hakedişler (yemek kartı ve platformlar; src/server/data/commission.ts loadOverduePayouts): kanal, satış ayı
   * ve son gün, en eski son gün önce
   */
  commission?: { overdue: { label: string; month: string; due: string }[] } | null;
  /** Kontrol bekleyen faturalar */
  /**
   * Kontrol bekleyen faturalar; `stockOnly`: bunların kalemi hammaddeye bağlı ama mal alışı sayılmayanları (E-07);
   * `cashOuts`: kasadan faturalı alımlar, faturası Faturalar'da yok ve Aylık harcamalar'a yazılmadı (E-42; sayı ve
   * "Migros 2.400,00 ₺ ve 1 alım daha"); `duplicates`: Aylık harcamalar'a yazılmışken faturası sonradan gelenler (iki
   * kez sayılıyor)
   */
  invoices?: { review: number; stockOnly?: number; cashOuts?: { count: number; summary: string; duplicates?: number } | null } | null;
  /** Hammaddeye bağlanmayı bekleyen fatura ürünleri */
  unlinked?: number | null;
  /** Fiyatı girilmemiş hammaddeler (ilk birkaç ad) */
  unpriced?: { count: number; names: string[] } | null;
  /**
   * Onay bekleyenler: reçete değişiklikleri ve yeni ürün önerileri (ürün başına bir) ve ürün adları; personel
   * istekleri türüne göre (staff_requests) ve hepsinin en eskisinin anı (docs/ONAYLAR.md)
   */
  approvals?: { changes: number; newProducts: number; names: string[]; requests?: { kind: StaffRequestKind; count: number }[]; oldestAt?: string | null } | null;
  /** Paraşüt faturasında %40'tan fazla farklı gelen, onay bekleyen hammadde fiyatları */
  holds?: { count: number; items: { name: string; pct: number | null }[] } | null;
  /** Hammadde zammı uyarısı (priceAlert; Genel bakış ve zille aynı metin) ve fiyatına bakılacak ürün sayısı */
  prices?: { detail: string; href: string; count: number } | null;
  /**
   * Sayımın yöneticiye uyarıları (src/server/data/count-alerts.ts; zil ile aynı metin): bu ayın ve geçen ayın fiyatı
   * girilmemiş ek kalemleri ve personelin ay bittikten sonra geçen ayın sayımına yaptığı kayıtlar
   */
  countAlerts?: { extras: UnpricedExtras[]; late: { month: string; edits: StaffLateEdit[] } | null } | null;
  /**
   * Kasada (ModPOS) değişecek fiyatlar, en eskisinin anı ve bugünün kasası (operasyonun yükleyicisi,
   * src/server/data/today-ops.ts; AsilPOS gününde yalnız siteye bağlı olmayan ürünler). "Tümü"de birden çok kasa açıkken
   * seçimin kasalarının toplamı ve `byBranch` kasa başına sayı (combineTillPos; şube kapsamı A3)
   */
  pos?: { count: number; oldest: string | null; kasa?: KasaName; byBranch?: { name: string; count: number }[] | null } | null;
  // ---- İkisi (kontrol listeleri)
  /** Dünün (iş günü) kontrol listeleri: tamamlanmayan ve sorunlu olan (docs/KONTROL-LISTELERI.md); personelde kendininkiler */
  checklistsYesterday?: { day: string; lists: ChecklistLite[] } | null;
  /** Bugünün (iş günü) kontrol listeleri; personelde yalnız personelin doldurabildikleri. null: okunamadı */
  checklists?: { day: string; lists: ChecklistLite[] } | null;
  // ---- İkisi (dalga 10; docs/planlar/personel-yetki.md)
  /** Operasyonun olguları (Tükendi, kasaya işle): tipi ve satırları rows-ops.ts'te */
  ops?: OpsDayFacts | null;
  /**
   * Dün kafe kapalı mıydı: yöneticinin onayladığı ya da personelin bildirdiği, onay bekleyen kapalı gün (özel günün
   * `kapali` satırı; src/server/closed-days.ts). Yoksa null
   */
  closed?: { yesterday: { state: "approved" | "pending" | "rejected"; by: string; requestId: number | null; note?: string | null } | null } | null;
}

/** Günün saatleri: takvim günü, iş günü (05:00'te döner), akşam, ayın günü ve sayımın ayları */
export interface DayContext {
  /** Takvim günü (Türkiye): ödemeler, hatırlatıcılar ve sayım */
  today: string;
  /** İş günü: kasa ve zayi (Kasa ve Zayi ekranlarıyla aynı) */
  day: string;
  yesterday: string;
  /** 20:00 ve sonrası ya da gece 05:00'ten önce: bugünün kasa raporu beklenir */
  evening: boolean;
  dayOfMonth: number;
  /** Takvim günü ayın son günü (ay sonu sayımı) */
  lastDay: boolean;
  month: string;
  prevMonth: string;
  /** Satırların dili (docs/DIL.md); verilmezse Türkçe */
  dil: Dil;
}

export function dayContext(now: Date, eveningHour: number = CASH_EVENING_HOUR, dil: Dil = "tr"): DayContext {
  const today = todayTR(now);
  const day = businessDate(now);
  const month = today.slice(0, 7);
  return {
    today,
    day,
    yesterday: addDays(day, -1),
    evening: isCashEvening(now, eveningHour),
    dayOfMonth: Number(today.slice(8, 10)),
    lastDay: addDays(today, 1).slice(0, 7) !== month,
    month,
    prevMonth: shiftMonth(month, -1),
    dil,
  };
}

/** Geciken listenin rozeti, iki dilde: satırlar kişinin dilinde gelir, sıralama ondan etkilenmez */
const GECIKTI: ReadonlySet<string> = new Set([bugunMetin.tr.gecikti, bugunMetin.en.gecikti]);

/** Metni en çok `max` karaktere kısaltır; kısalınca sonuna "…" (o da sayılır) */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

/** Zayi / ikram özetinin en uzun hâli */
export const WASTE_SUMMARY_MAX = 140;

/** Cümle sonu: nokta, soru ya da üç nokta yoksa nokta eklenir */
const sentence = (s: string) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/** Gece 05:00'ten önce iş günü dündür: kasa ve zayi açıklaması hangi güne baktığını tarihle söyler */
const dated = (c: DayContext, date: string, text: string) => (c.day !== c.today ? `${longDateTR(date, c.dil)} · ${text}` : text);

/** Bir satırın kuralı: olgulardan satır (ya da satırlar), çıkmazsa null. Operasyonun satırları rows-ops.ts'te */
export type DayRow = (f: DayFacts, c: DayContext, para: ParaBicimi) => DayTask | DayTask[] | null;
type Row = DayRow;

// ---------------------------------------------------------------- Kasa

/** Bütünlük uyarıları için raporun gerekenleri (CashReportDTO bunları taşır) */
export type CashFlagReport = Parameters<typeof lateCorrections>[0] & { id: number };

/**
 * Yöneticinin kasa satırlarının bütünlük uyarıları, rapor gününe göre (kasa'nın kuralları, zil ile aynı;
 * docs/KASA-RAPORU.md › Açılış ve devir, Düzeltmeler). "Açılış devirle tutmuyor": açılış kendinden önceki raporun
 * ertesi güne devriyle tutmuyor; zincir `before`'dan, listenin en eski raporundan önceki son raporun devrinden başlar
 * (previousCarryOver), dünün raporu yoksa bugünün açılışı ondan önceki raporla karşılaştırılır. "Ertesi gün
 * düzeltildi": rapor iş günü kapandıktan sonra kasa alanı değiştirilerek düzeltildi; bakan yöneticinin (`viewer`)
 * kendi düzeltmesi sayılmaz. `revisions`: raporların kayıtlı önceki sürümleri. Listenin sırası önemsiz.
 */
export function cashFlags(
  reports: CashFlagReport[],
  before: { date: string; amount: number } | null,
  revisions: (CashRevisionRow & { reportId: number })[],
  viewer: number,
  para: ParaBicimi,
): Map<string, string[]> {
  return flagsOf(reports, (r) => r.date, carryChecks(reports, before), revisions, viewer, para);
}

/**
 * "Tümü"de birden çok kasa: cashFlags'in şube şube olanı. Açılış ↔ devir zinciri her şubenin kendi raporlarıyla
 * (carryChecksByBranch; `beforeOf`: şubenin listedeki ilk raporundan önceki devri, previousCarryOverByBranch); anahtar
 * `branchDayKey(şube, gün)`. Marina'nın açılışı Tuzla'nın
 * deviriyle karşılaştırılmaz, aynı günün iki raporunun işaretleri birbirine karışmaz.
 */
export function cashFlagsByBranch(
  reports: (CashFlagReport & { branchId: string })[],
  beforeOf: (branchId: string) => { date: string; amount: number } | null,
  revisions: (CashRevisionRow & { reportId: number })[],
  viewer: number,
  para: ParaBicimi,
): Map<string, string[]> {
  return flagsOf(reports, (r) => branchDayKey(r.branchId, r.date), carryChecksByBranch(reports, beforeOf), revisions, viewer, para);
}

function flagsOf<R extends CashFlagReport>(
  reports: R[],
  keyOf: (r: R) => string,
  checks: ReadonlyMap<string, CarryCheck>,
  revisions: (CashRevisionRow & { reportId: number })[],
  viewer: number,
  para: ParaBicimi,
): Map<string, string[]> {
  return new Map(
    reports.map((r) => {
      const key = keyOf(r);
      const late = r.revision > 1 && lateCorrections(r, revisions.filter((x) => x.reportId === r.id), viewer, para, undefined, "tr") !== null; // metni yazılmaz, yalnız var mı diye bakılır
      return [key, [...(checks.has(key) ? [CASH_FLAGS.carry] : []), ...(late ? [CASH_FLAGS.late] : [])]];
    }),
  );
}

/** Eksik kasa ya da bütünlük uyarısı sorun, fazla yapılacak (bakılmalı), tutuyorsa tamam */
function cashStatus(r: CashLite): TaskStatus {
  const kind = diffKind(r.cashDiff);
  if (kind === "short" || r.flags?.length) return "warn";
  return kind === "over" ? "todo" : "done";
}

/** Rozet kasa farkıdır; kasa tutuyor ama bütünlük uyarısı varsa uyarı ("Kasa tutuyor" kırmızı rozette çelişirdi) */
/** Kasanın uyarısı olgudur (CASH_FLAGS, Türkçe); ekranda kişinin dilinde yazılır */
function uyari(flag: string, dil: Dil): string {
  const m = bugunMetin(dil);
  return flag === CASH_FLAGS.carry ? m.acilisDevirleTutmuyor : flag === CASH_FLAGS.late ? m.ertesiGunDuzeltildi : flag;
}

function cashBadge(r: CashLite, para: ParaBicimi, dil: Dil): string {
  return diffKind(r.cashDiff) === "even" && r.flags?.length ? uyari(r.flags[0], dil) : diffText(r.cashDiff, para, dil);
}

/** "Mehmet · Z 12.400 ₺ · nakit 3.100 ₺ · kart 9.300 ₺ · güncellendi · Not: …" (`full` değilse yalnız gönderen ve Z) */
function cashDetail(r: CashLite, full: boolean, para: ParaBicimi, dil: Dil): string {
  const m = bugunMetin(dil);
  const flags = r.flags ?? [];
  const parts = [`${yazarDilinde(r.submittedByName, dil)} · Z ${para.money(r.zTotal)}`];
  if (full) parts.push(m.nakitTutar(para.money(r.cash)), m.kartTutar(para.money(r.card)));
  // Ertesi gün düzeltildiyse "güncellendi" ayrıca yazılmaz
  if (full && r.revision > 1 && !flags.includes(CASH_FLAGS.late)) parts.push(m.guncellendi);
  if (flags.length && diffKind(r.cashDiff) === "even") parts.push(diffText(r.cashDiff, para, dil));
  parts.push(...flags.map((f) => uyari(f, dil)));
  if (full && r.note?.trim()) parts.push(m.not(clip(otomatikNotDilinde(r.note.trim(), dil), 120)));
  return parts.join(" · ");
}

/** Bir kasanın günleri (DayFacts.cash ya da "Tümü"de şubenin kasası CashTill) */
type TillDays = Pick<CashTill, "today" | "yesterday" | "firstDate" | "closed" | "noCount" | "asilposSwitch" | "beko" | "cihazsiz" | "isTuru">;

/** Kasanın günü AsilPOS günü mü (şubenin geçiş günü; verilmezse işletmenin olgusu) */
const tillKasa = (f: DayFacts, till: TillDays | null, day: string) => kasaName(day, till?.asilposSwitch !== undefined ? till.asilposSwitch : (f.asilposSwitch ?? null));

/** "Tümü"de birden çok kasa açıkken yöneticinin kasaları (şube başına satır); yoksa null (tek kasa, bugünkü gibi) */
function tillsOf(f: DayFacts): CashTill[] | null {
  // yönetici-kapsamı: sube görünüm düzeyi; olgular kapsamla okundu
  const tills = f.role === "admin" ? f.cash?.tills : undefined;
  return tills && tills.length > 1 ? tills : null;
}

/**
 * Şubenin satırı: anahtar `kasa-dun:{şube}`, başlıkta şubenin adı, kasa sayfasının adresinde `?sube=` (seçici onu
 * seçer, form o kasayı gösterir). Onaylar'a giden adrese şube eklenmez
 */
function ofTill(t: DayTask, b: Pick<CashTill, "id" | "name">): DayTask {
  const href = t.href.startsWith("/panel/kasa") ? `${t.href}${t.href.includes("?") ? "&" : "?"}sube=${encodeURIComponent(b.id)}` : t.href;
  return { ...t, key: `${t.key}:${b.id}` as DayTaskKey, title: `${t.title} · ${b.name}`, href };
}

/**
 * Dünün raporu: yöneticiye farkı ve bütünlüğü; ikisine de girilmediyse (kasa kullanılmaya başladıysa). "Tümü"de birden
 * çok kasa açıkken yöneticiye şube başına (her şubenin raporu ya da "girilmedi"si ayrı; kafe kapalı bildirimi işletmenin,
 * onay bekliyorsa tek satır)
 */
const cashYesterday: Row = (f, c, para) => {
  // Online kanal seçili: kasası yok (satır channelRow'da)
  if (f.channel) return null;
  const tills = tillsOf(f);
  if (!tills) return cashYesterdayOf(f, c, f.cash, para);
  const out: DayTask[] = [];
  let pending: DayTask | null = null;
  for (const t of tills) {
    const row = cashYesterdayOf(f, c, t, para);
    if (!row) continue;
    // Şubenin kendi kapalı gün durumu varsa satır şubenindir. Yoksa (işletmenin olgusu) raporu olmayan şubelerin
    // "Onay bekliyor"u aynı bildirimdir: bir kez, şubesiz
    if (t.closed === undefined && !t.yesterday && f.closed?.yesterday?.state === "pending") pending ??= row;
    else out.push(ofTill(row, t));
  }
  return pending ? [...out, pending] : out;
};

/** Bir kasanın dünkü satırı (`till` null: raporlar okunamadı) */
function cashYesterdayOf(f: DayFacts, c: DayContext, till: TillDays | null, para: ParaBicimi): DayTask | null {
  const { dil } = c;
  const m = bugunMetin(dil);
  // yönetici-kapsamı: sube görünüm düzeyi; olgular kapsamla okundu
  const admin = f.role === "admin";
  const title = m.dunkuKasaRaporu;
  const href = `/panel/kasa?gun=${c.yesterday}`;
  if (!till) return admin ? { key: "kasa-dun", title, status: "later", badge: m.okunamadi, detail: m.kasaRaporlariSuAn, href: "/panel/kasa", action: m.kasaRaporu } : null;
  const r = till.yesterday;
  const soz = (metin: string) => isYeriMetni(metin, till.isTuru);
  // AsilPOS gününün otomatik raporu: personele yalnız gün sonu fotoğrafı (sayılar AsilPOS'tan)
  if (r && !admin && r.asilposPhoto === "pending") return { key: "kasa-dun", title: m.dunkuGunSonuFotografi, status: "todo", detail: r.asilposPhotoText ?? asilposPhotoText(dil).slip, href, action: m.fotografEkle };
  if (r) return admin ? { key: "kasa-dun", title, status: cashStatus(r), badge: cashBadge(r, para, dil), detail: dated(c, r.date, cashDetail(r, true, para, dil)), href, action: m.raporaBak } : null;
  // AsilPOS gün sonu geldi, çekmece sayılmadı: rapor sayım gelince kendiliğinden yazılır; iş AsilPOS'ta saymak
  if (till.noCount?.includes(c.yesterday)) {
    return admin
      ? { key: "kasa-dun", title, status: "todo", badge: m.sayimYok, detail: `${longDateTR(c.yesterday, dil)}: ${bugunOrtakMetin(dil).sayimsizGun.yonetici}`, href, action: m.raporaBak }
      : { key: "kasa-dun", title, status: "todo", badge: m.sayimYok, detail: bugunOrtakMetin(dil).sayimsizGun.personel, href, action: m.kasaRaporu };
  }
  // Kasa hiç kullanılmadıysa ya da ilk rapor dünden sonraysa dünün raporu beklenmez (kurulum sakin açılır)
  if (!till.firstDate || c.yesterday < till.firstDate) return null;
  // Dün kafe kapalıydı (dalga 10 §2.9): onaylıysa satır yok; bildirim bekliyorsa yöneticiye "Onaya bak", personele
  // "Onayda"; reddedildiyse personele yöneticinin notu
  const closed = (till?.closed !== undefined ? till.closed : f.closed?.yesterday) ?? null;
  if (closed?.state === "approved") return null;
  if (closed?.state === "pending") {
    return admin
      ? {
          key: "kasa-dun",
          title,
          status: "todo",
          badge: m.onayBekliyor,
          detail: m.icinDediOnaylamadanOnce(closed.by, longDateTR(c.yesterday, dil), soz(m.kafeKapaliydi), kasaIc(kasaName(c.yesterday, f.asilposSwitch ?? null), dil)),
          href: closed.requestId ? `/panel/onaylar#istek-${closed.requestId}` : "/panel/onaylar",
          action: m.onayaBak,
        }
      : {
          key: "kasa-dun",
          title,
          status: "todo",
          badge: m.onayda,
          detail: m.kapaliydiDediOnayBekliyor(closed.by, soz(m.kafeAciktiysa)),
          href,
          action: m.dunuGir,
        };
  }
  if (closed?.state === "rejected" && !admin) {
    return {
      key: "kasa-dun",
      title,
      status: "todo",
      badge: m.girilmedi,
      detail: m.yoneticiBildirimiReddettiRaporu(closed.note ? `: ${clip(closed.note, 120)}` : ""),
      href,
      action: m.dunuGir,
    };
  }
  return admin
    ? {
        key: "kasa-dun",
        title,
        status: "todo",
        badge: m.girilmedi,
        detail: m.raporuGirilmediPersonelBugun(longDateTR(c.yesterday, dil), soz(m.kafeAciktiysa)),
        href,
        action: m.raporuGir,
      }
    : {
        key: "kasa-dun",
        title,
        status: "todo",
        badge: m.girilmedi,
        // Yarından itibaren geç rapor (Z fotoğrafıyla, yöneticinin onayıyla; docs/KASA-RAPORU.md › Geç rapor)
        detail: m.raporuGirilmediBugunGirin(longDateTR(c.yesterday, dil), soz(m.kafeAciktiysa), soz(m.kafeKapaliydi2)),
        href,
        action: m.dunuGir,
      };
}

/**
 * Personelin akşam kasa satırı ve zili (src/server/bell/kasa.ts): ModPOS gününde Z raporu ModPOS'tan alınır; AsilPOS
 * gününde (geçiş gününden itibaren) AsilPOS'ta "Günü kapat" gün sonunu panele gönderir, form ondan dolar
 */
export function eveningCashText(kasa: KasaName, cihaz?: boolean | "cihazsiz", dil: Dil = "tr"): string {
  const m = bugunMetin(dil);
  // AsilPOS gününde rapor AsilPOS'un gün sonundan kendiliğinden yazılır; personel rakam girmez (son denetim, 24 Kasım 2026)
  return kasa === "AsilPOS" ? staffBeforeDayEndTextOf(cihaz, dil) : m.kapanistaEskiKasadanZ;
}

/**
 * Bugünün (iş günü) raporu: gündüz "Akşam", 20:00'den sonra yapılacak; gönderilince yöneticiye farkı. "Tümü"de birden
 * çok kasa açıkken yöneticiye şube başına
 */
const cashToday: Row = (f, c, para) => {
  if (f.channel) return null;
  const tills = tillsOf(f);
  if (tills) {
    return tills.flatMap((t) => {
      // Her kasanın akşamı kendi saatiyle (zil gibi; bell/kasa.ts staffTillsWaiting)
      const tc = t.eveningHour === undefined ? c : { ...c, evening: isCashEvening(f.now, t.eveningHour) };
      const row = cashTodayOf(f, tc, t, para);
      return row ? [ofTill(row, t)] : [];
    });
  }
  return cashTodayOf(f, c, f.cash, para);
};

/** Bir kasanın bugünkü satırı (`till` null: raporlar okunamadı; yöneticide satır yok, dünün satırı söylüyor) */
function cashTodayOf(f: DayFacts, c: DayContext, till: TillDays | null, para: ParaBicimi): DayTask | null {
  const { dil } = c;
  const m = bugunMetin(dil);
  const href = `/panel/kasa?gun=${c.day}`;
  // yönetici-kapsamı: sube görünüm düzeyi; olgular kapsamla okundu
  if (f.role === "admin") {
    const title = m.bugunkuKasaRaporu;
    // Okunamadıysa dünün satırı zaten söylüyor
    if (!till) return null;
    const r = till.today;
    if (r) return { key: "kasa", title, status: cashStatus(r), badge: cashBadge(r, para, dil), detail: dated(c, r.date, cashDetail(r, false, para, dil)), href, action: m.raporuAc };
    if (till.noCount?.includes(c.day)) return { key: "kasa", title, status: "todo", badge: m.sayimYok, detail: dated(c, c.day, bugunOrtakMetin(dil).sayimsizGun.yonetici), href, action: m.kasaRaporu };
    // AsilPOS gününde rapor AsilPOS'un gün sonundan kendiliğinden yazılır; personel girmez
    const asilpos = tillKasa(f, till, c.day) === "AsilPOS";
    if (c.evening) return { key: "kasa", title, status: "todo", badge: m.girilmedi, detail: dated(c, c.day, asilpos ? m.henuzGelmediAsilposGun : m.henuzGirilmediPersonelKapanista), href, action: m.kasaRaporu };
    return { key: "kasa", title, status: "later", badge: m.aksam, detail: asilpos ? m.asilposGunSonuGelince : m.personelKapanistaGirer, href, action: m.kasaRaporu };
  }
  const title = m.kasaRaporu;
  if (!till) return { key: "kasa", title, status: "later", badge: m.okunamadi, detail: m.kasaRaporlariSuAn, href: "/panel/kasa", action: m.kasaRaporu };
  const r = till.today;
  // AsilPOS gününün otomatik raporu: rakamlar AsilPOS'tan, personelin tek işi gün sonu fotoğrafı; "Raporu gönder" yok
  if (r?.asilposPhoto === "pending") return { key: "kasa", title: m.gunSonuFotografi, status: "todo", detail: r.asilposPhotoText ?? asilposPhotoText(dil).slip, href, action: m.fotografEkle };
  // Kör kasa (bulgu 0): AsilPOS gününde fark personele yazılmaz
  const diff = r?.blind ? "" : ` · ${diffText(r?.cashDiff ?? 0, para, dil)}`;
  if (r?.asilposPhoto === "done") return { key: "kasa", title, status: "done", badge: m.tamam, detail: dated(c, r.date, m.asilposGunSonu(asilposPhotoText(dil).done, diff)), href, action: m.raporuAc };
  if (r) return { key: "kasa", title, status: "done", badge: m.gonderildi, detail: dated(c, r.date, m.gonderdi(yazarDilinde(r.submittedByName, dil), diff)), href, action: m.raporuAc };
  // Gün sonu geldi ama çekmece sayılmadı: "Günü kapat"a yeniden değil, AsilPOS'ta sayıma
  if (till.noCount?.includes(c.day)) return { key: "kasa", title, status: "todo", badge: m.sayimYok, detail: dated(c, c.day, bugunOrtakMetin(dil).sayimsizGun.personel), href, action: m.kasaRaporu };
  const kasa = tillKasa(f, till, c.day);
  if (c.evening) return { key: "kasa", title, status: "todo", detail: dated(c, c.day, eveningCashText(kasa, till.cihazsiz ? "cihazsiz" : till.beko, dil)), href: "/panel/kasa", action: kasa === "AsilPOS" ? m.kasaRaporu : m.raporuGir };
  const later = kasa === "AsilPOS" ? m.kapanistaAsilposTaGunu : m.kapanistaGirilirZRaporu;
  return { key: "kasa", title, status: "later", badge: m.aksam, detail: later, href: "/panel/kasa", action: m.kasaRaporu };
}

/**
 * Online kanal seçiliyken kasa ve sayım satırlarının yerinde tek bilgi satırı (şube ayrımı, 27 Kasım 2026; iki rolde):
 * kanalın kasası ve stoğu yok, bağlantı "Tümü"nü seçer (`?sube=hepsi`; seçici çereze benimsetir)
 */
const channelRow: Row = (f, { dil }) => {
  const m = bugunMetin(dil);
  if (!f.channel) return null;
  return {
    key: "kanal",
    title: m.kasaVeStok(f.channel),
    status: "done",
    badge: m.yok,
    detail: m.kasaRaporuSayimVe(bugunOrtakMetin(dil).kanalKasasiYok),
    href: `/panel/bugun?${BRANCH_PARAM}=${ALL_BRANCHES}`,
    action: m.tumuNuGoster,
  };
};

// ---------------------------------------------------------------- Zayi (personel)

/** Zayi / ikram: gün içinde bilgi, akşam rapordan önce yapılacak, rapor gönderilince tamam */
const wasteRow: Row = (f, c) => {
  const { dil } = c;
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  const w = f.waste;
  if (!w) return null;
  const summary = clip([w.ikram ? m.ikram(w.ikram) : null, w.zayi ? m.zayi(w.zayi) : null].filter(Boolean).join(" · "), WASTE_SUMMARY_MAX);
  const entries = w.count > 0 ? (summary ? m.kayit(num(w.count), summary) : m.kayit2(num(w.count))) : null;
  const base = { key: "zayi" as const, title: m.zayiIkram, href: "/panel/zayi", action: m.zayiIkramEkle };
  if (f.cash?.today) return { ...base, status: "done", detail: dated(c, c.day, entries ?? m.bugunKayitYok) };
  if (c.evening) {
    return {
      ...base,
      status: "todo",
      badge: m.rapordanOnce,
      detail: dated(
        c,
        c.day,
        entries
          ? m.eksikVarsaKasaRaporundan(sentence(entries))
          : w.asilpos
            ? m.bugunKayitYokAtilan
            : m.bugunKayitYokAtilanYa,
      ),
    };
  }
  const during = w.asilpos
    ? m.atilanDokulenBirSey
    : m.atilanDokulenYaDa;
  return { ...base, status: "later", badge: m.gunIcinde, detail: entries ?? during };
};

// ---------------------------------------------------------------- Sayım (ikisi)

/**
 * Ayın ilk 10 gününde geçen ayın sayımı yoksa ya da yarım kaldıysa (Stok sayımı ekranının açılış ayı kuralıyla aynı:
 * sayim/logic.ts defaultCountMonth, tamam = countStatus). Ay sonu sayımı kapanıştan sonra yapılır, çoğu zaman ertesi
 * sabah biter: gece yarısı "Ay sonu stok sayımı" satırı kalkınca yarım sayım burada sürer ve geçen aya götürür. Ay
 * adreste sabittir (ekran ay vermeyen açılışı çözülen aya yönlendirir); kalan kalemler yanlış aya yazılmaz.
 */
const countPrevious: Row = (f, c) => {
  const { dil } = c;
  const m = bugunMetin(dil);
  const { monthLabel, num } = ortakBicim(dil);
  const s = f.stock;
  if (!s || c.dayOfMonth > COUNT_GRACE_DAYS) return null;
  const base = { key: "sayim-gecen" as const, title: m.gecenAyinStokSayimi, href: `/panel/sayim?ay=${s.prevMonth}` };
  const month = monthLabel(s.prevMonth);
  if (!s.prevHasData) {
    return {
      ...base,
      status: "todo",
      badge: m.girilmedi,
      // yönetici-kapsamı: sube görünüm düzeyi; olgular kapsamla okundu
      detail: f.role === "admin" ? m.sayimiYokMalMaliyeti(month) : m.aySonuSayimiGirilmedi(month),
      action: m.sayimGir,
    };
  }
  if (s.prevCounted >= s.prevTotal) return null;
  const progress = `${num(s.prevCounted)} / ${num(s.prevTotal)}`;
  return {
    ...base,
    status: "todo",
    badge: progress,
    detail:
      // yönetici-kapsamı: sube görünüm düzeyi; olgular kapsamla okundu
      f.role === "admin"
        ? m.sayimiYarimKaldiKalem(month, progress)
        : m.aySonuSayimiYarim(month, progress),
    action: m.sayimaDevam,
  };
};

/**
 * Personel geçen ayın sayımını ay bittikten sonra değiştirdi (yalnız yönetici; zil ile aynı metin). Son kayıt son üç iş
 * gününde olduğu sürece satır; sonrası yalnız zilde kalır.
 */
const countStaffEdit: Row = (f, c) => {
  const { dil } = c;
  const m = bugunMetin(dil);
  const late = f.countAlerts?.late;
  const n = late ? staffLateEditNotice(late.month, late.edits, dil) : null;
  if (!n || businessDate(new Date(n.lastAt)) < addDays(c.day, -2)) return null;
  return { key: "sayim-personel", title: n.title, status: "todo", badge: m.kontrolEt, detail: n.body, href: n.href, action: m.sayimaBak };
};

/** Sayımda fiyatı girilmemiş ek kalemler, bu ay ve geçen ay (yalnız yönetici; zil ile aynı metin, denetim E-22) */
const countExtrasPrice: Row = (f, { dil }, para) => {
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  const notices = (f.countAlerts?.extras ?? []).flatMap((u) => {
    const n = unpricedExtrasNotice(u, para, dil);
    return n ? [{ u, n }] : [];
  });
  if (!notices.length) return null;
  const total = notices.reduce((a, x) => a + x.u.count, 0);
  return {
    key: "sayim-ek-fiyat",
    title: m.sayimdaFiyatiOlmayanEk,
    status: "todo",
    badge: m.rozetKalem(num(total)),
    detail: notices.length === 1 ? `${notices[0].n.title}: ${notices[0].n.body}` : m.birimFiyatiGirilmezseKapanis(notices.map((x) => x.n.title).join(" · "), para.simge),
    href: notices[0].n.href,
    action: m.fiyatiGir,
  };
};

/** Ayın son günü (takvim): sayımın ilerlemesi, sayım formundaki "n / toplam kalem sayıldı" ile aynı kural */
const countMonthEnd: Row = (f, c) => {
  const { dil } = c;
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  const s = f.stock;
  if (!c.lastDay || !s || s.total <= 0) return null;
  const base = { key: "sayim-son" as const, title: m.aySonuStokSayimi, href: `/panel/sayim?ay=${s.month}` };
  if (s.counted <= 0) return { ...base, status: "todo", badge: m.bugun, detail: m.bugunAyinSonGunu, action: m.sayimaBasla };
  if (s.counted < s.total) {
    const progress = `${num(s.counted)} / ${num(s.total)}`;
    return { ...base, status: "todo", badge: progress, detail: m.kalemSayildiKalanlariDa(progress), action: m.sayimaDevam };
  }
  return { ...base, status: "done", detail: m.kaleminHepsiSayildi(num(s.total)), action: m.sayimiAc };
};

// ---------------------------------------------------------------- Kontrol listeleri (ikisi)

/** Bugünün listesinin satırı (docs/BUGUN.md › Kontrol listeleri): aralıktan önce sonra, aralıkta yapılacak, son saatten sonra gecikti */
function listRow(f: DayFacts, day: string, l: ChecklistLite, nowBm: number, dil: Dil): DayTask {
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  // yönetici-kapsamı: sube görünüm düzeyi; olgular kapsamla okundu
  const admin = f.role === "admin";
  const run = l.run;
  // Bütün şubelerin listesinin şube satırı: anahtar ve bağlantı şubeyi taşır (şube ayrımı; "Tümü"de iki şubenin satırı)
  const base = { key: `liste-${checklistKey(l)}` as DayTaskKey, title: listTitle(l.name, dil), href: checklistHref(l) };
  const state = listState(l, nowBm, false);
  const started = isStarted(l);
  const progress = run ? `${num(run.done)} / ${num(run.required)}` : `0 / ${num(l.required)}`;
  if (state === "done" && run) {
    const who = [whoText(run.contributors, dil), run.completedAt ? timeTR(run.completedAt) : null].filter(Boolean).join(" · ");
    const open = run.issues.filter((x) => x.open);
    if (open.length && admin) {
      return { ...base, status: "warn", badge: m.rozetSorun(num(open.length)), detail: clip(`${who} · ${open.map((x) => x.text).join("; ")}`, 140), action: m.listeyeBak };
    }
    if (open.length) return { ...base, status: "done", badge: m.tamam, detail: m.sorunBildirildi(who, num(open.length)), action: m.listeyeBak };
    const late = lateFinish({ date: day, dueAt: l.dueAt, completedAt: run.completedAt }) ? m.gec : "";
    return { ...base, status: "done", badge: m.tamam, detail: `${who}${late}${run.photos ? m.fotograf(num(run.photos)) : ""}`, action: m.listeyeBak };
  }
  if (state === "overdue") {
    const detail = started ? m.maddeSonSaatIdi(progress, l.dueAt) : m.henuzBaslanmadiSonSaat(l.dueAt);
    return { ...base, status: "warn", badge: m.gecikti, detail: admin ? detail : m.gun0500Te(detail), action: started ? m.devamEt : m.listeyiAc };
  }
  if (started && run) {
    const left = run.photosLeft ? m.fotografKaldi(num(run.photosLeft)) : "";
    return { ...base, status: "todo", badge: progress, detail: m.maddeSonSaat(progress, whoText(run.contributors, dil), l.dueAt, left), action: m.devamEt };
  }
  if (state === "before") {
    return { ...base, status: "later", badge: `${l.opensAt}–${l.dueAt}`, detail: m.arasi(itemsText(l, dil), l.opensAt, l.dueAt), action: m.listeyiAc };
  }
  return { ...base, status: "todo", detail: m.sonSaat(itemsText(l, dil), l.dueAt), action: m.listeyiAc };
}

/** Bugünün kontrol listeleri, açılış saatine göre; okunamadıysa tek gri satır */
const checklistRows: Row = (f, { dil }) => {
  const m = bugunMetin(dil);
  const c = f.checklists;
  if (c === undefined) return null;
  if (c === null) {
    return { key: "liste", title: m.kontrolListeleri, status: "later", badge: m.okunamadi, detail: m.kontrolListeleriSuAn, href: "/panel/kontrol", action: m.kontrolListeleri };
  }
  const nowBm = nowBusinessMinute(f.now);
  return [...c.lists].sort((a, b) => opensMinute(a.opensAt) - opensMinute(b.opensAt)).map((l) => listRow(f, c.day, l, nowBm, dil));
};

// ---------------------------------------------------------------- Yalnız yönetici

/**
 * `isler` satırının uyarıları (yalnız canlıda): ops'un sistem uyarılarının ciddileri, Genel bakış şeridindekiler
 * (src/lib/job-health.ts systemAlerts). Zil ve şerit Paraşüt işinin eşitleme hatasını zilin kendi "Paraşüt eşitlemesi
 * başarısız" satırına bırakır; Bugün'de öyle bir satır yok (Faturalar satırı eşitlemeyi sormaz), bu yüzden uyarılar o
 * yinelenme denetimi olmadan alınır. Bunun yerine Paraşüt işinin hatası ya da yarıda kesilmesi, o çalışmadan sonra
 * başlayan bir eşitleme başarılı olunca düşer (sabah işinin yeniden denemesi ya da Paraşüt › Şimdi eşitle; zilin
 * eşitleme satırı da o an kalkar): yapılacak bir şey kalmamışken ertesi sabaha kadar "sorun var" denmez.
 * `lastSyncOkAt`: günlük eşitlemenin (tedarikçi geçmişi hariç) son başarılı çalışmasının başlangıcı.
 */
export function systemIssues(
  o: { production: boolean; cronSecret: boolean; health: Record<JobKey, JobHealth> },
  now: Date,
  lastSyncOkAt: string | null,
  dil: Dil = "tr",
): { title: string; body: string }[] {
  const run = o.health.parasut.run;
  const synced = run !== null && lastSyncOkAt !== null && Date.parse(lastSyncOkAt) > Date.parse(run.startedAt);
  return systemAlerts({ production: o.production, cronSecret: o.cronSecret, now, health: o.health, parasutSyncErrorAt: null, dil })
    .filter((a) => a.level === "danger" && !(synced && a.id.startsWith("is-parasut-")))
    .map(({ title, body }) => ({ title, body }));
}

/** Günlük işlerin ciddi sorunları (sabah işi çalışmadı / hata verdi, Paraşüt işi hata verdi, CRON_SECRET yok) */
const systemRow: Row = (f, { dil }) => {
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  const items = f.system;
  if (!items?.length) return null;
  const [first, ...rest] = items;
  return {
    key: "isler",
    title: m.gunlukIsler,
    status: "warn",
    badge: rest.length ? m.rozetSorun(num(items.length)) : undefined,
    detail: `${first.title}: ${sentence(first.body)}${rest.length ? m.ayrica(rest.map((r) => r.title).join(", ")) : ""}`,
    href: JOBS_HREF,
    action: m.gunlukIslereBak,
  };
};

/** Tutarı bilinenlerin toplamı parantez içinde (hiçbirinin tutarı yoksa yazılmaz) */
function amountOf(items: UpcomingItem[], para: ParaBicimi): string {
  const total = items.reduce((a, i) => a + (i.amount ?? 0), 0);
  return total > 0 ? ` (${para.money(total)})` : "";
}

/**
 * Ödemeler: geciken sorun, bugünkü yapılacak, ikisi de yoksa tamam (yaklaşanlar bilgi olarak). Tutar Türk lirası: ödemeler
 * işletme geneli kayıt (satır yabancı para birimli şubede acikIsler ile düşer; Ödemeler orada kapalı)
 */
const paymentsRow: Row = (f, { dil }) => {
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  const tr = ortakBicim(dil).paraBicimi(subeParasi(null).birim);
  const base = { key: "odeme" as const, title: m.odemeler, href: "/panel/hatirlaticilar" };
  const items = f.payments;
  if (!items) return { ...base, status: "later", badge: m.okunamadi, detail: m.odemeListesiSuAn, action: m.odemeler };
  const note = f.paymentsSharedHidden ? ` ${sharedRecordsNote(f.paymentsSharedHidden, dil)}.` : "";
  const overdue = items.filter((i) => i.status === "overdue");
  const today = items.filter((i) => i.status === "today");
  const soon = items.filter((i) => i.status === "soon");
  if (overdue.length) {
    return {
      ...base,
      status: "warn",
      badge: m.rozetGecikti(num(overdue.length)),
      detail: m.odemeGeciktiOdendiyseIsaretleyin(num(overdue.length), amountOf(overdue, tr), today.length ? m.bugunOdeme(num(today.length), amountOf(today, tr)) : "", note),
      action: m.odemelereBak,
    };
  }
  if (today.length) {
    const titles = `${today
      .slice(0, 2)
      .map((i) => i.title)
      .join(", ")}${today.length > 2 ? "…" : ""}`;
    return { ...base, status: "todo", badge: m.bugun, detail: m.odemeBugun(num(today.length), amountOf(today, tr), titles, note), action: m.odemelereBak };
  }
  return { ...base, status: "done", detail: m.bugunOdenecekYok(soon.length ? m.yaklasanOdeme(num(soon.length), amountOf(soon, tr)) : "", note), action: m.odemeler };
};

/**
 * Hakedişler (docs/KOMISYON.md): ödeme süresi geçen ve "Hakediş geldi" işaretlenmeyen yemek kartı ya da platform
 * hakedişi varsa; yoksa satır çıkmaz. En eski son gün yazılır. Ay, Komisyon & hakediş'teki gibi hakedişin satış ayıdır
 * (platformda son gün 90 güne kadar sonra); bu yıldan değilse yılıyla.
 */
const commissionRow: Row = (f, c) => {
  const { dil } = c;
  const m = bugunMetin(dil);
  const { monthLabel, num } = ortakBicim(dil);
  // yönetici-kapsamı: sube görünüm düzeyi; olgular kapsamla okundu
  const list = f.role === "admin" ? f.commission?.overdue : null;
  if (!list?.length) return null;
  const [first] = list;
  // dil-sabit: ayın Türkçe adı; İngilizcesi yanındaki dalda
  const month = first.month.slice(0, 4) === c.today.slice(0, 4) ? (dil === "en" ? tarihEN.ay(first.month) : MONTH_NAMES[Number(first.month.slice(5, 7)) - 1]) : monthLabel(first.month);
  const more = list.length > 1 ? m.hakedisDahaGecikti(num(list.length - 1)) : "";
  return {
    key: "komisyon",
    title: m.hakedisler,
    status: "warn",
    badge: m.rozetGecikti(num(list.length)),
    detail: m.hakedisiSatislariSonGun(first.label, month, dayMonthTR(first.due, dil), more),
    href: "/panel/komisyonlar",
    action: m.hakedislereBak,
  };
};

/**
 * Faturalar: kontrol bekleyenler. Paraşüt eşitlemesinin hatası burada değil, `isler` satırında (ops'un sistem
 * uyarıları; docs/planlar/CRITIQUE.md §3 today): aynı hata iki satırda yazılmaz.
 */
const invoicesRow: Row = (f, { dil }) => {
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  const inv = f.invoices;
  if (!inv) return null;
  // Kasadan faturalı alımlar (E-42): faturası Faturalar'da yok, hiçbir hesaba girmedi; ya da Aylık harcamalar'a
  // yazılmışken faturası geldi, iki kez sayılıyor
  const cash = inv.cashOuts?.count || inv.cashOuts?.duplicates ? inv.cashOuts : null;
  const twice = cash?.duplicates ?? 0;
  const cashText = cash
    ? [
        cash.count
          ? m.kasadanFaturaliAlimFaturalar(num(cash.count), cash.summary)
          : "",
        twice ? m.kasaAlimiIkiKez(num(twice)) : "",
      ]
        .filter(Boolean)
        .join("; ")
    : "";
  const cashCount = (cash?.count ?? 0) + twice;
  if (inv.review > 0) {
    const stockOnly = Math.min(inv.stockOnly ?? 0, inv.review);
    const guessed = inv.review - stockOnly;
    // Stoğa girip gelir-gidere girmeyen (kalemi hammaddeye bağlı, kategorisi mal alışı değil) tek dokunuşla onaylanmaz
    const why = [
      guessed ? m.kategorisiTahminleYazildiDogruysa(stockOnly ? m.faturanin(num(guessed)) : "") : "",
      stockOnly ? m.faturaMalAlisiSayilmiyor(num(stockOnly)) : "",
    ].filter(Boolean);
    return {
      key: "fatura",
      title: m.faturalar,
      status: "todo",
      badge: m.rozetKontrol(num(inv.review + cashCount)),
      detail: m.faturaKontrolBekliyor(num(inv.review), why.join("; "), cash ? m.ayrica2(cashText) : ""),
      href: "/panel/faturalar?durum=kontrol",
      action: m.kontrolEt,
    };
  }
  if (cash) {
    return {
      key: "fatura",
      title: m.faturalar,
      status: "todo",
      badge: m.kasaAlimi(num(cashCount)),
      detail: `${cashText.charAt(0).toLocaleUpperCase(dil === "tr" ? "tr-TR" : "en")}${cashText.slice(1)}.`,
      href: CASH_OUT_INVOICES_HREF,
      action: m.kontrolEt,
    };
  }
  return { key: "fatura", title: m.faturalar, status: "done", detail: m.kontrolBekleyenFaturaYok, href: "/panel/faturalar", action: m.faturalar };
};

const unlinkedRow: Row = (f, { dil }) => {
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  const n = f.unlinked ?? 0;
  if (n <= 0) return null;
  return {
    key: "urun",
    title: m.urunBaglantilari,
    status: "todo",
    badge: m.rozetBekliyor(num(n)),
    detail: m.faturaUrunuHammaddeyeBaglanmayi(num(n)),
    href: "/panel/parasut?durum=bekleyen",
    action: m.bagla,
  };
};

/** Fiyatı girilmemiş hammaddeler (çoğu sayımda "Listeye ekle" ile eklenen kalem; zil ile aynı metin) */
const unpricedRow: Row = (f, { dil }) => {
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  const u = f.unpriced;
  if (!u || u.count <= 0) return null;
  return {
    key: "fiyat-yok",
    title: m.fiyatiGirilmemisHammaddeler,
    status: "todo",
    badge: m.rozetHammadde(num(u.count)),
    detail: unpricedNotice(u.count, u.names, 3, dil).body,
    href: "/panel/hammaddeler?durum=fiyatsiz",
    action: m.fiyatiGir,
  };
};

/** Onay satırında türlerin sırası: kasa istekleri, reçete önerileri, zayi ve karaoke istekleri */
const KASA_KINDS: StaffRequestKind[] = ["kasa-duzeltme", "kasa-silme", "kasa-gec", "kasa-cikan", "foto-kaldir", "kapali-gun"];
const OPS_KINDS: StaffRequestKind[] = ["zayi-gec", "zayi-sil", "karaoke-sil"];

/**
 * Onaylar (yönetici): reçete önerileri ve personel istekleri. İstek yoksa reçete metni ("Personelin önerdiği 2 reçete
 * değişikliği … onay bekliyor: Latte, …"); varsa türler tek satırda ve en eskisinin beklediği ("1 kasa düzeltmesi ·
 * 2 reçete değişikliği · 1 geç zayi / ikram · en eskisi 2 gündür"). Kaldırılan türler (eski mal siparişi taslağı)
 * sayılmaz: yükleyici de okumaz, satır yine de onlarla şişmez. Tutar yok.
 */
const approvalsRow: Row = (f, { dil }) => {
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  // yönetici-kapsamı: sube görünüm düzeyi; olgular kapsamla okundu
  const a = f.role === "admin" ? f.approvals : null;
  const retired: readonly StaffRequestKind[] = RETIRED_REQUEST_KINDS;
  const requests = (a?.requests ?? []).filter((r) => r.count > 0 && !retired.includes(r.kind));
  const asked = requests.reduce((n, r) => n + r.count, 0);
  const n = (a?.changes ?? 0) + (a?.newProducts ?? 0) + asked;
  if (!a || n <= 0) return null;
  const base = { key: "onay" as const, title: m.onaylar, status: "todo" as const, badge: m.rozetBekliyor(num(n)), href: "/panel/onaylar", action: m.incele };
  if (!asked) {
    const names = a.names.slice(0, 3).join(", ");
    return { ...base, detail: m.personelinOnerdigi(pendingSummary(a.changes, a.newProducts, dil), names ? `: ${names}${a.names.length > 3 ? "…" : ""}` : ".") };
  }
  const count = (kinds: StaffRequestKind[]) =>
    kinds.flatMap((k) => {
      const c = requests.filter((r) => r.kind === k).reduce((x, r) => x + r.count, 0);
      return c ? [requestCountText(k, c, dil)] : [];
    });
  const parts = [
    ...count(KASA_KINDS),
    ...(a.changes ? [m.receteDegisikligi(num(a.changes))] : []),
    ...(a.newProducts ? [m.yeniUrunOnerisi(num(a.newProducts))] : []),
    ...count(OPS_KINDS),
  ];
  const oldest = a.oldestAt ? m.enEskisi(waitedText(new Date(a.oldestAt), f.now, dil)) : "";
  return { ...base, detail: `${parts.join(" · ")}${oldest}` };
};

/**
 * Onay bekleyen hammadde fiyatları (Genel bakış'taki uyarıyla aynı metin). Tutar Türk lirası: hammadde fiyatı işletme
 * geneli kayıt (satır yabancı para birimli şubede acikIsler ile düşer; Hammaddeler orada kapalı)
 */
const holdsRow: Row = (f, { dil }) => {
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  const tr = ortakBicim(dil).paraBicimi(subeParasi(null).birim);
  const h = f.holds;
  const alert = h && h.count > 0 ? holdAlert(h.items, tr, dil) : null;
  if (!h || !alert) return null;
  return { key: "fiyat-onay", title: m.fiyatOnayi, status: "todo", badge: m.rozetHammadde(num(h.count)), detail: alert.detail, href: HOLDS_HREF, action: m.incele };
};

const pricesRow: Row = (f, { dil }) => {
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  const p = f.prices;
  if (!p) return null;
  return { key: "zam", title: m.hammaddeZammi, status: "todo", badge: m.urun(num(p.count)), detail: p.detail, href: p.href, action: m.fiyatlaraBak };
};

/**
 * Yöneticinin satır sırası (Şimdi / Sonra / Tamamlananlar bölümlerinde de korunur). Yorumdaki yuvalar ikinci paketin
 * satırlarıdır (docs/planlar/CRITIQUE2.md R14; olgusu, fonksiyonu ve testiyle o gruplar ekler).
 */
const ADMIN_ROWS: Row[] = [
  systemRow, // isler
  cashYesterday, // kasa-dun
  checklistYesterday, // liste-dun
  paymentsRow, // odeme
  commissionRow, // komisyon
  invoicesRow, // fatura
  unlinkedRow, // urun
  unpricedRow, // fiyat-yok
  approvalsRow, // onay
  holdsRow, // fiyat-onay
  pricesRow, // zam
  posRow, // modpos
  countPrevious, // sayim-gecen
  countStaffEdit, // sayim-personel
  countExtrasPrice, // sayim-ek-fiyat
  checklistRows, // liste-{templateId} (açılış saatine göre)
  cashToday, // kasa
  channelRow, // kanal
  countMonthEnd, // sayim-son
];

/**
 * Personelin satır sırası; yönetici satırları burada hiç yok. Operasyonun satırları (rows-ops.ts) personelin olgusu
 * gelince çıkar: dünün listeleri ve kasadaki fiyatlar
 */
const STAFF_ROWS: Row[] = [
  cashYesterday, // kasa-dun
  checklistYesterday, // liste-dun
  countPrevious, // sayim-gecen
  checklistRows, // liste-{templateId} (açılış saatine göre)
  posRow, // modpos
  wasteRow, // zayi
  cashToday, // kasa
  channelRow, // kanal
  countMonthEnd, // sayim-son
];

/** Günün işleri, rolün sırasıyla */
export function dayTasks(f: DayFacts, para: ParaBicimi, dil: Dil = "tr"): DayTask[] {
  const c = dayContext(f.now, f.eveningHour, dil);
  // yönetici-kapsamı: sube görünüm düzeyi; olgular kapsamla okundu
  return (f.role === "admin" ? ADMIN_ROWS : STAFF_ROWS).flatMap((row) => row(f, c, para) ?? []);
}

/**
 * Ekrandaki bölümler: Şimdi (sorunlu ve yapılacak), Sonra (zamanı gelmemiş), Tamamlananlar; her biri günün sırasıyla.
 * Sıradaki iş: ilk sorunlu, yoksa ilk yapılacak. Açık bir kontrol listesi varken sabahtan beri geciken liste ("Gecikti")
 * sıradaki iş olmaz: gece kapanışta önce süresi işleyen Kapanış listesi, gecikmiş Açılış listesi arkasından. Dünün
 * kontrol listeleri (`liste-dun`; geçmişe bakmak) başka yapılacak ya da sorunlu satır varken sıradaki olmaz (iki rolde).
 */
export function splitTasks(tasks: DayTask[]): { now: DayTask[]; later: DayTask[]; done: DayTask[]; next: DayTask | null } {
  const isList = (t: DayTask) => t.key.startsWith("liste-") && t.key !== "liste-dun";
  const open = (t: DayTask) => t.status === "warn" || t.status === "todo";
  const othersOpen = tasks.some((t) => open(t) && t.key !== "liste-dun");
  const eligible = tasks.filter((t) => !(t.key === "liste-dun" && othersOpen));
  const openList = eligible.find((t) => t.status === "todo" && isList(t));
  const urgent = eligible.find((t) => t.status === "warn" && !(openList && isList(t) && GECIKTI.has(t.badge ?? "")));
  return {
    now: tasks.filter(open),
    later: tasks.filter((t) => t.status === "later"),
    done: tasks.filter((t) => t.status === "done"),
    next: urgent ?? openList ?? eligible.find((t) => t.status === "warn") ?? eligible.find((t) => t.status === "todo") ?? null,
  };
}

/** Sayfa başlığının özeti: "3 iş bekliyor (1 sorun)", "Şimdilik iş yok · 2 iş sonra", "Bugünün işleri tamam" (+ hatırlatıcı) */
export function daySummary(tasks: DayTask[], reminders: number, dil: Dil = "tr"): { open: number; warn: number; later: number; done: number; total: number; headline: string } {
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  const count = (s: TaskStatus) => tasks.filter((t) => t.status === s).length;
  const warn = count("warn");
  const open = count("todo") + warn;
  const later = count("later");
  const head = open ? m.isBekliyor(num(open), warn ? m.sorunParantez(num(warn)) : "") : later ? m.simdilikIsYokIs(num(later)) : m.bugununIsleriTamam;
  return { open, warn, later, done: count("done"), total: tasks.length, headline: reminders > 0 ? m.hatirlatici(head, num(reminders)) : head };
}

// ---------------------------------------------------------------- Şubenin türü ve para birimi

/**
 * Seçili şubede açık ekrana götüren işler: şubenin tipinde (KP-10: perakendede sayım, zayi, Paraşüt ve hammadde satırı yok)
 * ve para biriminde (P3, KP-56: yabancı para birimli mağazada ödeme, fatura, onay ve ayarlar satırı yok; Kasa raporu P8a'da
 * hazır: kasa satırı şubenin para biriminde kalır, kalanı kontrol listeleridir). "Tümü"de, kafede ve Türk lirası şubesinde
 * liste aynı. Zil de aynı kuralla süzer (src/server/actions/notifications.ts loadPanelNotifications; P8)
 */
export function acikIsler<T extends { href?: string }>(tasks: T[], tip: SubeTipi | null, para: string | null): T[] {
  return tasks.filter((t) => !t.href || (ekranTipteAcik(t.href, tip) && ekranParadaAcik(t.href, para, tip)));
}

/**
 * Bugün'ün kartları seçili şubenin türüne ve para birimine göre (KP-56, P8; docs/BUGUN.md › Mağaza şubesinde).
 * - `kafe`: "Bugün kafede" kartı ve Bar ekranı düğmesi. Mağazada (perakende) yok: karaoke, uygulama siparişi ve Tükendi
 *   kafenin işi, Bar ekranı orada kapalı ekrana (Siparişler) giderdi; vardiya satırı mağaza kartına geçer.
 * - `para`: şubenin para biriminde biçimlenen kartlar (şubelerin günü, içgörüler, kritik stok). Türk lirasında ve Bugün'ün
 *   para birimine hazır olduğu kafede açık; yabancı para birimli mağazada yok (Bugün orada parasız: src/lib/ekran-para.ts ›
 *   "/panel/bugun").
 * - `odemeler`: ödemeler kartı. Ödemeler işletme geneli Türk lirası kayıttır: yalnız ana para biriminde.
 * - `genelBakis`: "Ayın işleri Genel bakış'ta" bağlantısı, Genel bakış o şubede ayın işlerini gösteriyorsa. Ayın işleri
 *   Türkiye'nin aylık işleridir (eşleştirme, fatura, ödeme): yalnız ana para biriminde. Yabancı para birimli şubede Genel
 *   bakış P10a'dan beri açık ama ayın işleri orada çizilmez; bağlantı da yok.
 * "Tümü"de ve Türk lirası kafede hepsi açık: ekran bugünkü gibi
 */
export function bugunKartlari(tip: SubeTipi | null, para: string | null): { kafe: boolean; para: boolean; odemeler: boolean; genelBakis: boolean } {
  const ana = anaParaBiriminde(para);
  return {
    kafe: !tip || isTuruOf(tip.businessType) !== "perakende",
    para: ana || ekranParaSinifi(EKRAN_PARA_SINIFI["/panel/bugun"], tip) === "hazir",
    odemeler: ana,
    genelBakis: ana && ekranParadaAcik("/panel", para, tip),
  };
}

// ---------------------------------------------------------------- Bugün kafede

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Türkiye UTC+3, yaz saati yok (panelin her yerindeki varsayım) */
const TR_OFFSET_MS = 3 * HOUR_MS;

/** İş gününün aralığı: [gün 05:00, ertesi gün 05:00) Türkiye saatiyle */
export function businessDayRange(day: string): { from: Date; to: Date } {
  const from = Date.parse(`${day}T00:00:00Z`) - TR_OFFSET_MS + DAY_TURN_HOUR * HOUR_MS;
  return { from: new Date(from), to: new Date(from + DAY_MS) };
}

export interface KaraokeToday {
  /** Sitenin rezervasyonları ve bar ekranından açılan rezervasyonsuz oturumlar (iptal ve ödenmemiş tutma sayılmaz) */
  reservations: number;
  walkIns: number;
  /** Süren oturum: bitiş saati (uzatmalar dahil), süresi doldu mu */
  active: { until: string; overtime: boolean } | null;
  /** Sıradaki oturum */
  next: { time: string; guests: number | null; name: string | null } | null;
  /** Kartın değişeceği sıradaki an (bir oturumun başlaması ya da bitmesi; kendiliğinden yenileme), yoksa null */
  changeAt: number | null;
}

/** İş gününde başlayan oturumların özeti (tutar hiçbir rolde taşınmaz) */
export function karaokeToday(sessions: KaraokeSessionDTO[], day: string, nowMs: number): KaraokeToday {
  const { from, to } = businessDayRange(day);
  const list = sessions
    .filter((s) => {
      const p = phase(s, nowMs);
      const start = sessionStart(s);
      return isPlayable(s) && p !== "cancelled" && p !== "held" && start >= from.getTime() && start < to.getTime();
    })
    .sort((a, b) => sessionStart(a) - sessionStart(b) || a.id - b.id);
  // Süresi dolup bitirilmeyen oturum önce: bar ekranında alarmı çalıyor, odaya haber verilmeli
  const active = list.find((s) => phase(s, nowMs) === "overtime") ?? list.find((s) => phase(s, nowMs) === "active") ?? null;
  const next = list.find((s) => phase(s, nowMs) === "upcoming") ?? null;
  const changes = list
    .filter((s) => phase(s, nowMs) === "upcoming" || phase(s, nowMs) === "active")
    .flatMap((s) => [sessionStart(s), sessionEnd(s)])
    .filter((t) => t > nowMs);
  return {
    reservations: list.filter((s) => s.source === "site").length,
    walkIns: list.filter((s) => s.source === "panel").length,
    active: active ? { until: trClock(sessionEnd(active)).time, overtime: phase(active, nowMs) === "overtime" } : null,
    next: next ? { time: trClock(sessionStart(next)).time, guests: next.guests, name: next.customerName } : null,
    changeAt: changes.length ? Math.min(...changes) : null,
  };
}

/** Uygulama siparişleri: sitenin son listesinin kopyasından yalnız sayılar (ad, tutar taşınmaz) */
export interface OrdersLite {
  /** Listenin son doğrulandığı an: panelin siteden son başarılı çekmesi (liste değişmese de) */
  at: string | null;
  /** Hazırlanacaklar (yeni ve hazırlanan) */
  open: number;
  /** Tezgâhta teslim bekleyen gel-al'lar */
  ready: number;
}

/** Sipariş listesinin kopyası bundan eskiyse sayı gösterilmez (bağlantı kopmuş olabilir) */
export const ORDERS_FRESH_MS = 30 * 60_000;

export interface CafeLine {
  key: "oda" | "karaoke" | "siradaki" | "siparis" | "tukendi" | "vardiya";
  text: string;
  tone: "info" | "warn";
  /** Satırın götürdüğü adres; verilmezse bar ekranı */
  href?: string;
}

/**
 * "Bugün kafede" kartının satırları. laffogato.net bağlantısı kurulu değilse ve bugün oturum yoksa karaoke satırı
 * yazılmaz; liste boşsa kart çizilmez. Tutar hiçbir rolde yazılmaz. `extra`: operasyonun satırları (Tükendi; rows-ops.ts
 * soldOutLine), sonda. Satış tahmininin yoğunluk ve tatlı satırları 4 Kasım 2026'da kaldırıldı (tahmin tamamen kalktı).
 */
export function cafeLines(
  i: { karaoke: KaraokeToday | null; orders: OrdersLite | null; configured: boolean },
  nowMs: number,
  extra: CafeLine[] = [],
  dil: Dil = "tr",
): CafeLine[] {
  const m = bugunMetin(dil);
  const { num } = ortakBicim(dil);
  const out: CafeLine[] = [];
  const k = i.karaoke;
  const any = k ? k.reservations + k.walkIns > 0 : false;
  if (k && (i.configured || any)) {
    if (k.active) out.push(k.active.overtime ? { key: "oda", text: m.sureDolduOdayaHaber, tone: "warn" } : { key: "oda", text: m.odaDoluBitis(k.active.until), tone: "info" });
    const counts = [k.reservations ? m.rezervasyon(num(k.reservations)) : m.rezervasyonYok, k.walkIns ? m.rezervasyonsuz(num(k.walkIns)) : null].filter(Boolean).join(" · ");
    out.push({ key: "karaoke", text: any ? m.bugun2(counts) : m.bugunKaraokeRezervasyonuYok, tone: "info" });
    if (k.next) out.push({ key: "siradaki", text: [m.siradaki(k.next.time), k.next.guests ? m.kisi(num(k.next.guests)) : null, k.next.name?.trim() || null].filter(Boolean).join(" · "), tone: "info" });
  }
  const o = i.orders;
  const fresh = Boolean(o?.at && nowMs - Date.parse(o.at) <= ORDERS_FRESH_MS);
  if (i.configured && o && fresh && (o.open > 0 || o.ready > 0)) {
    const text = o.open > 0 ? m.acikUygulamaSiparisi(num(o.open), o.ready > 0 ? m.teslimeHazir(num(o.ready)) : "") : m.uygulamaSiparisiTeslimeHazir(num(o.ready));
    // Siparişler kendi ekranında (6 Kas 2026; eskiden Karaoke'deydi)
    out.push({ key: "siparis", text, tone: "info", href: "/panel/siparisler" });
  }
  return [...out, ...extra];
}

// ---------------------------------------------------------------- Kendiliğinden yenileme

/** Ekranın kasa raporu saatleri: seçili şubenin (ya da varsayılanın) ve "Tümü"de her kasanın kendi saati (nextRefreshAt) */
export function eveningHours(f: Pick<DayFacts, "eveningHour" | "cash">): number[] {
  return [f.eveningHour ?? CASH_EVENING_HOUR, ...(f.cash?.tills ?? []).flatMap((t) => (t.eveningHour === undefined ? [] : [t.eveningHour]))];
}

/** Satırların değiştiği saatler (Türkiye): gece yarısı (takvim günü), 05:00 (iş günü) ve 20:00 (akşam) */
const REFRESH_HOURS = [0, DAY_TURN_HOUR, CASH_EVENING_HOUR];

/**
 * Ekranın kendiliğinden yenileneceği an (epoch ms): sıradaki 00:00, 05:00 ya da 20:00 (Türkiye; şubenin kasa raporu saati
 * başkaysa o da, `eveningHour`; "Tümü"de kasaların saatleri); `extra` verilirse (ör. karaoke oturumunun başlaması / bitmesi, ikinci paketin kontrol
 * listelerinin saatleri) ondan önceyse o.
 */
export function nextRefreshAt(now: Date, extra: number[] = [], eveningHour: number | readonly number[] = CASH_EVENING_HOUR): number {
  const t = now.getTime();
  const midnight = Math.floor((t + TR_OFFSET_MS) / DAY_MS) * DAY_MS - TR_OFFSET_MS;
  // "Tümü"de kasaların saatleri ayrıysa hepsi (her kasanın akşam satırı kendi saatinde açılır)
  const hours = [...new Set([...REFRESH_HOURS, ...(typeof eveningHour === "number" ? [eveningHour] : eveningHour)])];
  const marks = [0, 1].flatMap((d) => hours.map((h) => midnight + d * DAY_MS + h * HOUR_MS));
  return Math.min(...[...marks, ...extra].filter((x) => Number.isFinite(x) && x > t));
}
