/**
 * Biçimin Türk lirasına bağlı olmayan bölümü: ortak parçalar (sayfalama, ay seçici, grafik) ve para birimine hazır
 * ekranlar bunu kullanır; `tl` ailesi yalnız `bicim.ts`'tedir (docs/PARA-BICIMI.md)
 */

import { countText, parseCount } from "../calc/adet";
import { formatPercentInput, parseNumberTR, parsePercentInput } from "../calc/expr";
import { belgeParasi, dateTimeTR, dateTR, monthLabel, monthShort, num, PARA_BILINMIYOR, paraBicimi, pct, qty, type ParaBicimi } from "../format";
import { kurus } from "../money";

import type { Dil } from "./index";

/** Yazılan sayı iki türlü okunabiliyor ("1,5" İngilizcede): kişiye sorulur, tahmin edilmez */
export interface BelirsizSayi {
  hata: "belirsiz";
}
export type OkunanSayi = number | null | BelirsizSayi;
export const belirsizMi = (v: OkunanSayi): v is BelirsizSayi => typeof v === "object" && v !== null;
/** Belirsiz yazım boş sayılır (sayının olduğu yerde ayrıca uyarı gösterilir) */
export const sayiYa = (v: OkunanSayi): number | null => (belirsizMi(v) ? null : v);

/**
 * Yanıt bekleyen yazımın işareti: İngilizcede iki türlü okunan "1.250" Türkçe forma "1.250?" gelir (taslak-sayi.ts). Yazılan
 * kaybolmaz, sayı da sayılmaz; kutu sorar
 */
export const SORU_ISARETI = "?";
export const soruluYazim = (raw: string | number | null | undefined): boolean => typeof raw === "string" && /^[^.]*\d\.\d{3}[^.\d]*\?\s*$/.test(raw);

export interface OrtakBicim {
  num: (v: number | null | undefined, digits?: number, minDigits?: number) => string;
  pct: (v: number | null | undefined, digits?: number) => string;
  /** Miktar ve birim: "18 gr" */
  qty: (v: number | null | undefined, unit?: string | null, digits?: number) => string;
  paraBicimi: (birim: string | null | undefined) => ParaBicimi;
  belgeParasi: (v: number | null | undefined, kod: string | null | undefined) => string;
  /** "2026-12" → "Aralık 2026" / "December 2026" */
  monthLabel: (month: string) => string;
  monthShort: (month: string) => string;
  /** "2026-12-24" → "Perşembe" / "Thursday" */
  gunAdi: (date: string) => string;
  /** "2026-12-24" → "24 Aralık 2026" / "24 December 2026" */
  uzunTarih: (date: string) => string;
  /** gg.aa.yyyy, iki dilde aynı */
  tarih: (date: string | null | undefined) => string;
  /** gg.aa.yyyy ss:dd (İstanbul), iki dilde aynı */
  tarihSaat: (d: Date | string | null | undefined) => string;

  // Kişinin yazdığı sayı
  sayiOku: (raw: string | number | null | undefined) => OkunanSayi;
  /** Para tutarı: İngilizcede "1.250" (noktadan sonra tam üç hane) belirsizdir */
  tutarOku: (raw: string | number | null | undefined) => OkunanSayi;
  /** Yüzde puanı yazılır, oran döner: "10,5" / "10.5" → 0,105 */
  yuzdeOku: (raw: string | number | null | undefined) => OkunanSayi;
  /** Sayım kutusu: KG ve LT'de tek nokta iki dilde de ondalık */
  adetOku: (raw: string, unit: string) => OkunanSayi;
  /** Sayım kutusu olmayan miktar (ek kalem, mal girişi, paket, eşik); Türkçede birim okunuşu değiştirmez */
  miktarOku: (raw: string, unit: string) => OkunanSayi;
  // Kutunun dolu gelen yazımı (binlik ayırıcısız)
  sayiGirdisi: (v: number | null | undefined, enCokHane?: number) => string;
  yuzdeGirdisi: (rate: number | null | undefined, maxDecimals?: number) => string;
  adetGirdisi: (qty: number | null, unit?: string) => string;
  /** miktarOku'nun aynı sayıya geri okuduğu yazım */
  miktarGirdisi: (v: number | null | undefined, unit: string, enCokHane?: number) => string;
}

const NBSP = "\u00a0";
const yok = (v: number | null | undefined): v is null | undefined => v === null || v === undefined || !Number.isFinite(v);

const yuvarla = (v: number, hane: number) => {
  if (hane === 2) return kurus(v);
  const r = Math.round(v * 10 ** hane) / 10 ** hane;
  return Object.is(r, -0) ? 0 : r;
};

const trGirdi = (v: number | null | undefined, enCokHane = 2) => (yok(v) ? "" : String(yuvarla(v, enCokHane)).replace(".", ","));

const TR_GUNLER = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
const gunSirasi = (date: string) => (new Date(`${date.slice(0, 10)}T00:00:00Z`).getUTCDay() + 6) % 7;

export const ORTAK_TR: OrtakBicim = Object.freeze<OrtakBicim>({
  num,
  pct,
  qty,
  paraBicimi,
  belgeParasi,
  monthLabel,
  monthShort,
  gunAdi: (date) => TR_GUNLER[gunSirasi(date)],
  uzunTarih: (date) => `${Number(date.slice(8, 10))} ${monthLabel(date.slice(0, 7))}`,
  tarih: dateTR,
  tarihSaat: dateTimeTR,
  sayiOku: parseNumberTR,
  tutarOku: (raw) => (soruluYazim(raw) ? { hata: "belirsiz" } : parseNumberTR(raw)),
  yuzdeOku: parsePercentInput,
  adetOku: (raw, unit) => (soruluYazim(raw) ? { hata: "belirsiz" } : parseCount(raw, unit)),
  miktarOku: (raw) => (soruluYazim(raw) ? { hata: "belirsiz" } : parseNumberTR(raw)),
  sayiGirdisi: trGirdi,
  yuzdeGirdisi: formatPercentInput,
  adetGirdisi: countText,
  miktarGirdisi: (v, _unit, enCokHane = 3) => trGirdi(v, enCokHane),
});

// ---------------------------------------------------------------- İngilizce

const EN_AYLAR = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const EN_GUNLER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const enSayilar = new Map<string, Intl.NumberFormat>();
function enNum(v: number | null | undefined, digits = 0, minDigits = 0): string {
  if (yok(v)) return "–";
  const max = Math.max(digits, minDigits);
  const min = Math.min(digits, minDigits);
  const k = `${min}-${max}`;
  let nf = enSayilar.get(k);
  if (!nf) enSayilar.set(k, (nf = new Intl.NumberFormat("en-GB", { minimumFractionDigits: min, maximumFractionDigits: max })));
  return nf.format(yuvarla(v, max) === 0 ? 0 : v);
}

const enBicimler = new Map<string, ParaBicimi>();
/** Para biriminin İngilizce yazımı: işaret ve kesir Türkçesiyle aynı, sayı "1,250.50" */
function enPara(birim: string | null | undefined): ParaBicimi {
  const tr = paraBicimi(birim);
  if (!tr.bilinen) return tr;
  const hazir = enBicimler.get(tr.birim);
  if (hazir) return hazir;
  const ek = `${NBSP}${tr.simge}`;
  // Türk lirasında `tl`'nin hanesi serbesttir, öbür birimlerde kesri aşamaz (format.ts)
  const hane = (d: number) => (tr.birim === "TRY" ? d : Math.min(Math.max(0, d), tr.kesir));
  const tl = (v: number | null | undefined, digits = 0) => (yok(v) ? "–" : `${enNum(v, hane(digits), hane(digits))}${ek}`);
  const b: ParaBicimi = Object.freeze({
    ...tr,
    tl,
    money: (v: number | null | undefined) => (yok(v) ? "–" : tl(v, Number.isInteger(yuvarla(v, tr.kesir)) ? 0 : tr.kesir)),
    tl2: (v: number | null | undefined) => tl(v, 2),
    tlUnit: (v: number | null | undefined) => {
      if (yok(v)) return "–";
      const abs = Math.abs(v);
      return `${enNum(v, abs >= 10 ? 2 : abs >= 1 ? 3 : 4, 2)}${ek}`;
    },
  });
  enBicimler.set(tr.birim, b);
  return b;
}

/**
 * İngilizce yazılmış sayı: nokta ondalık, virgül yalnız üçer haneli binlik ayırıcı ("1,500", "1,250.50"). Başka her
 * ayraçlı yazım ("1,5", "1,50", "1.234,5", "1.234.567") belirsizdir; harf içeren yazım okunamaz (null)
 */
function enSayiOku(raw: string | number | null | undefined): OkunanSayi {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const yazi = raw.trim().replace(/\s|₺|TL/gi, "");
  const yuzde = yazi.startsWith("%") || yazi.endsWith("%");
  const s = yazi.replace(/%/g, "");
  const m = /^([+-]?)([\d.,]+)$/.exec(s);
  if (!m || !/\d/.test(m[2])) return null;
  let govde = m[2];
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(govde)) govde = govde.replace(/,/g, "");
  else if (!/^(\d+\.?\d*|\.\d+)$/.test(govde)) return { hata: "belirsiz" };
  const v = Number(`${m[1]}${govde}`);
  return yuzde ? v / 100 : v;
}

/** Türkçede binlik, İngilizcede ondalık okunan yazım: "1.250" */
const NOKTADAN_SONRA_UC = /^[+-]?[1-9]\d{0,2}\.\d{3}$/;
const ondalikliBirim = (unit: string) => /^(KG|LT)$/i.test(unit.trim());

/** Tutar ve adet: "1.250" bin iki yüz elli de olabilir 1,25 de; kişiye sorulur */
function enTutarOku(raw: string | number | null | undefined): OkunanSayi {
  if (typeof raw === "string" && NOKTADAN_SONRA_UC.test(raw.trim().replace(/\s|₺|TL/gi, ""))) return { hata: "belirsiz" };
  return enSayiOku(raw);
}

/** Üç ondalık KG ve LT'de olağandır (tartı); öbür birimlerde tutarın kuralı */
const enMiktarOku = (raw: string, unit: string): OkunanSayi => (ondalikliBirim(unit) ? enSayiOku(raw) : enTutarOku(raw));

/** Kayıtlı 1,333 adet "1.3330" yazılır: kutu kendi yazdığı sayıyı belirsiz bulmaz */
function enMiktarGirdisi(v: number | null | undefined, unit: string, enCokHane = 3): string {
  if (yok(v)) return "";
  const t = String(yuvarla(v, enCokHane));
  return !ondalikliBirim(unit) && NOKTADAN_SONRA_UC.test(t) ? `${t}0` : t;
}

export const ORTAK_EN: OrtakBicim = Object.freeze<OrtakBicim>({
  num: enNum,
  pct: (v, digits = 1) => (yok(v) ? "–" : `${enNum(v * 100, digits, digits)}%`),
  qty: (v, unit, digits = 2) => (yok(v) ? "–" : unit ? `${enNum(v, digits)} ${unit}` : enNum(v, digits)),
  paraBicimi: enPara,
  belgeParasi: (v, kod) => {
    if (yok(v)) return "–";
    const k = (kod ?? "").trim().toUpperCase();
    if (!k) return PARA_BILINMIYOR;
    const d = Number.isInteger(yuvarla(v, 2)) ? 0 : 2;
    return `${enNum(v, d, d)}${NBSP}${k}`;
  },
  monthLabel: (month) => {
    const [y, m] = month.split("-").map(Number);
    return `${EN_AYLAR[m - 1]} ${y}`;
  },
  monthShort: (month) => EN_AYLAR[Number(month.split("-")[1]) - 1].slice(0, 3),
  gunAdi: (date) => EN_GUNLER[gunSirasi(date)],
  uzunTarih: (date) => `${Number(date.slice(8, 10))} ${EN_AYLAR[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`,
  tarih: dateTR,
  tarihSaat: dateTimeTR,
  sayiOku: enSayiOku,
  tutarOku: enTutarOku,
  yuzdeOku: (raw) => {
    const v = typeof raw === "string" ? enSayiOku(raw.replace(/%/g, "")) : enSayiOku(raw);
    return typeof v === "number" ? v / 100 : v;
  },
  adetOku: enMiktarOku,
  miktarOku: enMiktarOku,
  sayiGirdisi: (v, enCokHane = 2) => (yok(v) ? "" : String(yuvarla(v, enCokHane))),
  yuzdeGirdisi: (rate, maxDecimals = 2) => (yok(rate) ? "" : String(yuvarla(rate * 100, maxDecimals))),
  adetGirdisi: (qty, unit = "KG") => enMiktarGirdisi(qty, unit),
  miktarGirdisi: enMiktarGirdisi,
});

/** Türk lirası ailesi olmadan (para birimine hazır ekranların kullandığı parçalar); tanınmayan dil Türkçe */
export const ortakBicim = (dil: Dil | string | null | undefined): OrtakBicim => (dil === "en" ? ORTAK_EN : ORTAK_TR);

/** Aynı para biriminin yazımı dilin sayı biçimiyle; Türkçede verilen biçimin kendisi (e-posta ve metinler) */
export const paraDilde = (para: ParaBicimi, dil: Dil): ParaBicimi => (dil === "tr" ? para : ortakBicim(dil).paraBicimi(para.birim));
