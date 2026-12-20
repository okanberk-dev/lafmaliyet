/**
 * Vergi takvimi (saf): beyan ve ödemenin kanundaki günü, VUK 18'e göre yasal son günü (hafta sonu, resmî tatil ve bayram
 * izleyen ilk iş gününe geçer; arife kaydırmaz; tatil listesi src/lib/takvim.ts, 2028 sonuna kadar, ötesinde yalnız her yıl
 * aynı gün olan resmî tatiller), önümüzdeki günlerin satırları ve her satırın Ödemeler'deki karşılığı. Eski Vergi
 * bölümünün takvim kuralı (legalDueDate) yeni adlarla ve sade biçimde. Panel Ödemeler'e kendiliğinden tutar yazmaz: satır
 * yalnız "Ödemeler'de var" ya da "Ödemeler'e ekle" (şablonlu bağlantı; her türün şablonu var, KDV-2 ve yıllık gelir
 * vergisininki yalnız bu bağlantıyla açılır: src/lib/reminders.ts TAX_LINK_PRESETS) der. Saf modül;
 * tests/vergi-sade.test.ts.
 */

import {
  addDays,
  dayMonthTR,
  isMuhtasarReminder,
  isProvisionalTaxReminder,
  isRentWithholdingReminder,
  isVatReminder,
  isVatWithholdingReminder,
  longDateTR,
  monthEnd,
  monthTitleTR,
  type ReminderRow,
  shiftMonth,
} from "../reminders";
import { CALENDAR_COVERAGE, calendarDay, fixedHolidayName, weekdayOf } from "../takvim";

import type { VergiKurallari } from "./kurallar-2026";
import type { SirketTipi } from "./sirket";

// ---------------------------------------------------------------- VUK 18

const KAPSAM_NOTU = "tatil listesi 2028'de bitiyor";

export interface YasalGun {
  /** Yasal son gün (iş günü) */
  tarih: string;
  /** Kanundaki gün */
  nominal: string;
  kaydi: boolean;
  /** Kaydırmanın nedeni: nominal günün adı ("26 Aralık Cumartesi", "29 Ekim Cumhuriyet Bayramı"); tablo dışında kapsam notu */
  neden: string | null;
}

/** Tatil listesinde iş günü olmayan gün: resmî tatil ve bayram (arife değil); tablonun ötesinde yalnız sabit resmî tatiller */
function tatilAdi(date: string): string | null {
  if (date > CALENDAR_COVERAGE.holidaysTo) return fixedHolidayName(date);
  const ev = calendarDay(date).event;
  return ev && ev.kind !== "arife" ? ev.name : null;
}

/** Hafta içi ve tatil değil */
export function isGunu(date: string): boolean {
  const wd = weekdayOf(date);
  return wd !== 0 && wd !== 6 && tatilAdi(date) === null;
}

/** VUK 18: son gün hafta sonu, resmî tatil ya da bayramsa izleyen ilk iş günü; arife kaydırmaz */
export function vukSonGun(date: string): YasalGun {
  let d = date;
  for (let i = 0; !isGunu(d) && i < 15; i++) d = addDays(d, 1);
  const kaydi = d !== date;
  let neden: string | null = null;
  if (d > CALENDAR_COVERAGE.holidaysTo) neden = KAPSAM_NOTU;
  else if (kaydi) {
    const t = tatilAdi(date);
    neden = t ? `${dayMonthTR(date)} ${t}` : longDateTR(date);
  }
  return { tarih: d, nominal: date, kaydi, neden };
}

/** Satırın gün metni: "28 Aralık Pazartesi"; kaydırıldıysa "28 Aralık Pazartesi (26 Aralık Cumartesi yerine)" */
export function yasalGunMetni(g: YasalGun): string {
  if (!g.kaydi) return longDateTR(g.tarih);
  const neden = g.neden === KAPSAM_NOTU ? `${longDateTR(g.nominal)} yerine; ${KAPSAM_NOTU}` : `${g.neden ?? longDateTR(g.nominal)} yerine`;
  return `${longDateTR(g.tarih)} (${neden})`;
}

// ---------------------------------------------------------------- Kanundaki günler

const iki = (n: number) => String(n).padStart(2, "0");

/** Aylık beyannamenin günü: dönemi ("YYYY-MM") izleyen ayın `gun`'ü (KDV-1 28, KDV-2 25, muhtasar 26) */
export function aylikGun(donem: string, gun: number): string {
  return `${shiftMonth(donem, 1)}-${iki(gun)}`;
}

/** Geçici vergi günü: dönemi izleyen ikinci ayın `gun`'ü (2026/3 → 17.11.2026; 2026/4 → 17.02.2027) */
export function geciciGun(yil: number, ceyrek: number, gun: number): string {
  return ceyrek === 4 ? `${yil + 1}-02-${iki(gun)}` : `${yil}-${iki(3 * ceyrek + 2)}-${iki(gun)}`;
}

/** İzleyen yılın `ay`ının son günü (kurumlar vergisi Nisan, gelir vergisi Mart ve Temmuz) */
export function yillikGun(yil: number, ay: number): string {
  return monthEnd(`${yil + 1}-${iki(ay)}-01`);
}

/** Ayın çeyreği (1–4) */
export const ceyrekOf = (month: string) => Math.ceil(Number(month.slice(5, 7)) / 3);

/** Bugün itibarıyla son biten çeyrek: Ocak–Mart'ta geçen yılın 4. çeyreği */
export function sonBitenCeyrek(today: string): { yil: number; ceyrek: number } {
  const y = Number(today.slice(0, 4));
  const q = ceyrekOf(today.slice(0, 7)) - 1;
  return q === 0 ? { yil: y - 1, ceyrek: 4 } : { yil: y, ceyrek: q };
}

/** Çeyreğin son ayı: 2026/3 → "2026-09" */
export const ceyrekSonAyi = (yil: number, ceyrek: number) => `${yil}-${iki(3 * ceyrek)}`;

// ---------------------------------------------------------------- Takvim satırları

export type TakvimTuru = "kdv1" | "kdv2" | "muhtasar" | "gecici" | "kurumlar" | "gelir1" | "gelir2";

export interface TakvimSatiri {
  /** "kdv1:2026-11", "gecici:2026-4", "kurumlar:2026" */
  key: string;
  tur: TakvimTuru;
  baslik: string;
  /** Dönemin metni: "Kasım 2026", "2026/4. dönem", "2026 yılı" */
  donem: string;
  gun: YasalGun;
  /** Gün metni (VUK 18 kaydırmasıyla) */
  gunMetni: string;
  /** Kartlardan bilinen tahmini tutar (100 ₺'ye yuvarlanmış); bilinmiyorsa null */
  tutar: number | null;
  /** Ödemeler'de bu dönemi karşılayan hatırlatıcı var */
  odemelerde: boolean;
  /** "Ödemeler'de var" satırında Ödemeler, yoksa şablonla açılan ekleme sayfası */
  href: string;
}

/**
 * Türün Ödemeler şablonu (`?yeni=<şablon>`; src/lib/reminders.ts presetByKey: kartlı şablonlar ve Vergi'nin bağlantı
 * şablonları). Şablonun başlığı türün tanıyıcısına uyar: eklenen hatırlatıcı satırı "Ödemeler'de var" yapar
 */
export const SABLON: Readonly<Record<TakvimTuru, string>> = {
  kdv1: "kdv",
  kdv2: "kdv2",
  muhtasar: "muhtasar",
  gecici: "gecici",
  kurumlar: "kv",
  gelir1: "gelir1",
  gelir2: "gelir2",
};

export const ODEMELER_HREF = "/panel/hatirlaticilar";

/** Satırın "Ödemeler'e ekle" bağlantısı: ekleme formu türün şablonuyla dolu açılır */
export function odemelereEkleHref(tur: TakvimTuru): string {
  return `${ODEMELER_HREF}?yeni=${SABLON[tur]}`;
}

/** Türkçe harfleri ASCII'ye indirip küçültür (başlık tanıma) */
function katla(s: string): string {
  return s
    .toLocaleLowerCase("tr-TR")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "g")
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ş/g, "s")
    .replace(/ü/g, "u");
}

/** Hatırlatıcı bu türün mü (Ödemeler'in tanıyıcılarıyla; kurumlar ve yıllık gelir vergisi başlıktan) */
export function hatirlaticiTuru(r: Pick<ReminderRow, "kind" | "title" | "muhtasarRolu">, tur: TakvimTuru): boolean {
  const t = katla(r.title);
  switch (tur) {
    case "kdv1":
      return isVatReminder(r);
    case "kdv2":
      return isVatWithholdingReminder(r);
    case "muhtasar":
      return isMuhtasarReminder(r) && !isRentWithholdingReminder(r);
    case "gecici":
      return isProvisionalTaxReminder(r);
    case "kurumlar":
      return /kurumlar\s+vergisi/.test(t) && !isProvisionalTaxReminder(r);
    case "gelir1":
    case "gelir2":
      return /gelir\s+vergisi/.test(t) && !/muhtasar|stopaj|gecici/.test(t);
  }
}

/**
 * Hatırlatıcı satırın ayını karşılıyor mu: tekrarlamayan hatırlatıcı aynı ayda; aylık ve haftalık her ay; üç aylık
 * aynı ay döngüsünde; yıllık aynı ayda. Satırın ayı kanundaki günün ayıdır (VUK 18 kaydırması ayı geçirebilir:
 * 31.07.2027 → 02.08.2027; hatırlatıcı Temmuz'a yazılır)
 */
export function ayiKarsilar(r: Pick<ReminderRow, "dueDate" | "repeat">, nominal: string): boolean {
  const ay = Number(nominal.slice(5, 7));
  const rAy = Number(r.dueDate.slice(5, 7));
  switch (r.repeat) {
    case "none":
      return r.dueDate.slice(0, 7) === nominal.slice(0, 7);
    case "weekly":
    case "monthly":
      return true;
    case "quarterly":
      return (ay - rAy) % 3 === 0;
    case "yearly":
      return ay === rAy;
  }
}

/** Satırın Ödemeler'de karşılığı var mı: türü tutan, etkin ve satırın ayını karşılayan hatırlatıcı */
export function odemelerdeVar(tur: TakvimTuru, nominal: string, hatirlaticilar: readonly Pick<ReminderRow, "kind" | "title" | "muhtasarRolu" | "dueDate" | "repeat" | "active">[]): boolean {
  return hatirlaticilar.some((r) => r.active && hatirlaticiTuru(r, tur) && ayiKarsilar(r, nominal));
}

export interface TakvimGirdisi {
  /** Bugün (YYYY-MM-DD) */
  today: string;
  /** Kaç gün ileri (bugün dahil) */
  gun: number;
  sirketTipi: SirketTipi | null;
  /**
   * KDV-2'si olan dönemler ("YYYY-MM"): tevkifatlı alış ya da doğrudan yurt dışına ödenen hizmet olan aylar
   * (src/lib/vergi/kartlar.ts kdv2Aylari). Takvimde yalnız bu ayların KDV-2 satırı çıkar
   */
  kdv2Aylari: readonly string[];
  kurallar: VergiKurallari;
  hatirlaticilar: readonly Pick<ReminderRow, "kind" | "title" | "muhtasarRolu" | "dueDate" | "repeat" | "active">[];
  /** Kartlardan bilinen tutarlar: satırın anahtarı → 100 ₺'ye yuvarlanmış tutar */
  tutarlar?: Readonly<Record<string, number>>;
}

/**
 * Önümüzdeki `gun` günün vergi satırları, yasal son güne göre sıralı: KDV-1, KDV-2 (yalnız `kdv2Aylari`'ndaki dönemler:
 * tevkifat ya da yurt dışı hizmet olan aylar), muhtasar ve prim hizmet; şirket tipi seçiliyse geçici vergi ve yıllık vergi
 * (şahısta gelir vergisi beyanı ve iki taksit, kurumda kurumlar vergisi). SGK prim ödemesinin günü doğrulanamadığı için takvimde yer almaz (maaş kartı söyler)
 */
export function vergiTakvimi(g: TakvimGirdisi): TakvimSatiri[] {
  const son = addDays(g.today, g.gun - 1);
  const { gunler } = g.kurallar;
  const aday: { tur: TakvimTuru; key: string; baslik: string; donem: string; nominal: string }[] = [];
  const buAy = g.today.slice(0, 7);
  const kdv2 = new Set(g.kdv2Aylari);
  // Aylık beyannameler: geçen aydan önceki aydan (bugün gecikmemiş olanlar) ufkun ayına
  for (let m = shiftMonth(buAy, -2); m <= son.slice(0, 7); m = shiftMonth(m, 1)) {
    const donem = monthTitleTR(m);
    aday.push({ tur: "kdv1", key: `kdv1:${m}`, baslik: "KDV beyanı ve ödemesi", donem, nominal: aylikGun(m, gunler.kdv1.deger) });
    if (kdv2.has(m)) aday.push({ tur: "kdv2", key: `kdv2:${m}`, baslik: "KDV-2 beyanı ve ödemesi", donem, nominal: aylikGun(m, gunler.kdv2.deger) });
    aday.push({ tur: "muhtasar", key: `muhtasar:${m}`, baslik: "Muhtasar ve prim hizmet beyannamesi", donem, nominal: aylikGun(m, gunler.muhtasar.deger) });
  }
  if (g.sirketTipi) {
    const y = Number(g.today.slice(0, 4));
    for (const yil of [y - 1, y]) {
      for (let q = 1; q <= 4; q++) {
        aday.push({ tur: "gecici", key: `gecici:${yil}-${q}`, baslik: "Geçici vergi beyanı ve ödemesi", donem: `${yil}/${q}. dönem`, nominal: geciciGun(yil, q, gunler.gecici.deger) });
      }
      if (g.sirketTipi === "sahis") {
        const { beyan, taksitler } = gunler.gelirAylari.deger;
        aday.push({ tur: "gelir1", key: `gelir1:${yil}`, baslik: "Yıllık gelir vergisi beyanı ve 1. taksit", donem: `${yil} yılı`, nominal: yillikGun(yil, Math.max(beyan, taksitler[0])) });
        aday.push({ tur: "gelir2", key: `gelir2:${yil}`, baslik: "Yıllık gelir vergisi 2. taksit", donem: `${yil} yılı`, nominal: yillikGun(yil, taksitler[1]) });
      } else {
        aday.push({ tur: "kurumlar", key: `kurumlar:${yil}`, baslik: "Kurumlar vergisi beyanı ve ödemesi", donem: `${yil} yılı`, nominal: yillikGun(yil, gunler.kurumlarAyi.deger) });
      }
    }
  }
  return aday
    .map((a) => ({ ...a, gun: vukSonGun(a.nominal) }))
    .filter((a) => a.gun.tarih >= g.today && a.gun.tarih <= son)
    .sort((a, b) => a.gun.tarih.localeCompare(b.gun.tarih) || a.key.localeCompare(b.key))
    .map((a) => {
      const odemelerde = odemelerdeVar(a.tur, a.nominal, g.hatirlaticilar);
      return {
        key: a.key,
        tur: a.tur,
        baslik: a.baslik,
        donem: a.donem,
        gun: a.gun,
        gunMetni: yasalGunMetni(a.gun),
        tutar: g.tutarlar?.[a.key] ?? null,
        odemelerde,
        href: odemelerde ? ODEMELER_HREF : odemelereEkleHref(a.tur),
      };
    });
}
