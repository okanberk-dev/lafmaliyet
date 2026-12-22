/**
 * Sayı, tutar, yüzde ve tarihin dile göre yazımı ve okunuşu (docs/DIL.md; docs/PARA-BICIMI.md). Türkçe biçim
 * `src/lib/format.ts` ile `src/lib/calc`'ın işlevlerinin KENDİSİDİR (aynı nesneler): Türkçe gören kişide hiçbir çıktı
 * değişmez. İngilizcede sayı "1,250.50", yüzde "25.4%", ay "December 2026"; tarih gg.aa.yyyy, saat 24'lük ve para
 * işaretinin yeri iki dilde aynıdır.
 *
 * Bir sayfanın gösterimi ve sayı kutuları AYNI dilden okunur: "1,250.50" gören kişi "1,500" yazınca 1500 kaydedilir. İki
 * türlü okunabilen yazım ("1,5") tahmin edilmez, `belirsiz` döner ve kişiye sorulur. Dosya, yapıştırma ve fotoğraf
 * okuyucuları bunu kullanmaz: girdileri kişinin yazımı değil, belgedir (`parseNumberTR`).
 */

import { countText, parseCount } from "../calc/adet";
import { formatPercentInput, parseNumberTR, parsePercentInput } from "../calc/expr";
import * as f from "../format";
import type { ParaBicimi } from "../format";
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

export interface Bicim {
  num: (v: number | null | undefined, digits?: number, minDigits?: number) => string;
  tl: ParaBicimi["tl"];
  money: ParaBicimi["money"];
  tl2: ParaBicimi["tl2"];
  tlUnit: ParaBicimi["tlUnit"];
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
  /** Yüzde puanı yazılır, oran döner: "10,5" / "10.5" → 0,105 */
  yuzdeOku: (raw: string | number | null | undefined) => OkunanSayi;
  adetOku: (raw: string, unit: string) => OkunanSayi;
  // Kutunun dolu gelen yazımı (binlik ayırıcısız)
  sayiGirdisi: (v: number | null | undefined, enCokHane?: number) => string;
  yuzdeGirdisi: (rate: number | null | undefined, maxDecimals?: number) => string;
  adetGirdisi: (qty: number | null) => string;
}

const NBSP = "\u00a0";
const yok = (v: number | null | undefined): v is null | undefined => v === null || v === undefined || !Number.isFinite(v);

const yuvarla = (v: number, hane: number) => {
  if (hane === 2) return kurus(v);
  const r = Math.round(v * 10 ** hane) / 10 ** hane;
  return Object.is(r, -0) ? 0 : r;
};

const TR_GUNLER = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
const gunSirasi = (date: string) => (new Date(`${date.slice(0, 10)}T00:00:00Z`).getUTCDay() + 6) % 7;

const TR: Bicim = Object.freeze({
  num: f.num,
  tl: f.tl,
  money: f.money,
  tl2: f.tl2,
  tlUnit: f.tlUnit,
  pct: f.pct,
  qty: f.qty,
  paraBicimi: f.paraBicimi,
  belgeParasi: f.belgeParasi,
  monthLabel: f.monthLabel,
  monthShort: f.monthShort,
  gunAdi: (date) => TR_GUNLER[gunSirasi(date)],
  uzunTarih: (date) => `${Number(date.slice(8, 10))} ${f.monthLabel(date.slice(0, 7))}`,
  tarih: f.dateTR,
  tarihSaat: f.dateTimeTR,
  sayiOku: parseNumberTR,
  yuzdeOku: parsePercentInput,
  adetOku: parseCount,
  sayiGirdisi: (v, enCokHane = 2) => (yok(v) ? "" : String(yuvarla(v, enCokHane)).replace(".", ",")),
  yuzdeGirdisi: formatPercentInput,
  adetGirdisi: countText,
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
  const tr = f.paraBicimi(birim);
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

const enLira = enPara("TRY");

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

const EN: Bicim = Object.freeze({
  num: enNum,
  tl: enLira.tl,
  money: enLira.money,
  tl2: enLira.tl2,
  tlUnit: enLira.tlUnit,
  pct: (v, digits = 1) => (yok(v) ? "–" : `${enNum(v * 100, digits, digits)}%`),
  qty: (v, unit, digits = 2) => (yok(v) ? "–" : unit ? `${enNum(v, digits)} ${unit}` : enNum(v, digits)),
  paraBicimi: enPara,
  belgeParasi: (v, kod) => {
    if (yok(v)) return "–";
    const k = (kod ?? "").trim().toUpperCase();
    if (!k) return f.PARA_BILINMIYOR;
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
  tarih: f.dateTR,
  tarihSaat: f.dateTimeTR,
  sayiOku: enSayiOku,
  yuzdeOku: (raw) => {
    const v = typeof raw === "string" ? enSayiOku(raw.replace(/%/g, "")) : enSayiOku(raw);
    return typeof v === "number" ? v / 100 : v;
  },
  // KG ve LT'de tek nokta ondalık (parseCount) İngilizcede her birimde öyledir
  adetOku: (raw) => enSayiOku(raw),
  sayiGirdisi: (v, enCokHane = 2) => (yok(v) ? "" : String(yuvarla(v, enCokHane))),
  yuzdeGirdisi: (rate, maxDecimals = 2) => (yok(rate) ? "" : String(yuvarla(rate * 100, maxDecimals))),
  adetGirdisi: (qty) => (qty === null ? "" : String(yuvarla(qty, 3))),
});

/** Dilin biçimi; tanınmayan dil Türkçe */
export const bicim = (dil: Dil | string | null | undefined): Bicim => (dil === "en" ? EN : TR);
