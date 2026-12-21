import { MONTH_NAMES } from "./constants";
import { kurus } from "./money";
import type { ParaBirimi } from "./sube-tipi";

const nf = (min: number, max: number) =>
  new Intl.NumberFormat("tr-TR", { minimumFractionDigits: min, maximumFractionDigits: max });
const cache = new Map<string, Intl.NumberFormat>();
function fmt(min: number, max: number) {
  const k = `${min}-${max}`;
  let f = cache.get(k);
  if (!f) {
    f = nf(min, max);
    cache.set(k, f);
  }
  return f;
}

export function num(v: number | null | undefined, digits = 0, minDigits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  // En az ondalık en çoktan büyük verilirse Intl hata fırlatır (sayfa çöker); "en çok" olan büyüğü sayılır
  const max = Math.max(digits, minDigits);
  const min = Math.min(digits, minDigits);
  const r = Object.is(Math.round(v * 10 ** max) / 10 ** max, -0) ? 0 : v;
  return fmt(min, max).format(r);
}

// Tutarla ₺ arasında bölünmez boşluk: satır sarılınca "₺" tek başına alt satıra düşmez
const NBSP = "\u00a0";

/** 1.234 ₺ */
export function tl(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  return `${num(v, digits, digits)}${NBSP}₺`;
}

/**
 * Ödeme tutarı ve toplamları: küsuratlıysa iki ondalık (12.500,50 ₺), değilse tam (12.500 ₺). Kartta kuruşlu
 * gösterilen tutarların toplamı da kuruşlu yazılır (özet 12.501 ₺ yerine 12.500,50 ₺).
 */
export function money(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  return tl(v, Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2);
}

/** Küçük tutarlar için 2 ondalık (birim maliyet vb.) */
export function tl2(v: number | null | undefined): string {
  return tl(v, 2);
}

/** Çok küçük birim maliyetler (₺/gr) için 4 ondalığa kadar */
export function tlUnit(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  const abs = Math.abs(v);
  const digits = abs >= 10 ? 2 : abs >= 1 ? 3 : 4;
  return `${num(v, digits, 2)}${NBSP}₺`;
}

// ---------------------------------------------------------------- Para birimine göre biçim (P5)

/**
 * Bir para biriminin biçimleyicileri (P5; docs/PARA-BICIMI.md). Adlar bugünkü dışa aktarılan biçimleyicilerle aynıdır
 * (`tl`, `money`, `tl2`, `tlUnit`): bir ekranı para birimine hazırlamak çağrıları değiştirmez, yalnız biçimleyicinin
 * nereden geldiğini değiştirir (`const { tl, money } = paraBicimi(birim)`, sunucuda `seciliPara()`, istemcide
 * `useParaBicimi()`).
 */
export interface ParaBicimi {
  /** İstenen para birimi (ISO 4217; tanınmayan değer olduğu gibi, boşsa "") */
  birim: string;
  /** Para birimi panelce tanınıyor mu; değilse her biçimleyici "—" yazar */
  bilinen: boolean;
  /** Tutarın yanındaki işaret: TRY "₺", KES "KES" (simge yerine kod); tanınmayan birimde boş */
  simge: string;
  /** ISO kodu (tanınmayan birimde boş) */
  kod: string;
  /** Fiyat ve toplamın ondalık hanesi (TRY 2, KES 0); birim fiyat (`tlUnit`) bundan bağımsız kesirli kalır */
  kesir: number;
  /** Tutar, verilen ondalıkla (varsayılan tam); Türk lirası dışında ondalık para biriminin kesrini aşamaz (KES'te hep tam) */
  tl: (v: number | null | undefined, digits?: number) => string;
  /** Ödeme tutarı: küsuratlıysa kesirli (TRY 12.500,50 ₺), değilse tam; KES'te hep tam */
  money: (v: number | null | undefined) => string;
  /** Küçük tutar (TRY'de 2 ondalık); KES'te tam */
  tl2: (v: number | null | undefined) => string;
  /** Çok küçük birim fiyat ve maliyet: 2-4 ondalık, her para biriminde kesirli */
  tlUnit: (v: number | null | undefined) => string;
}

/** Bilinmeyen para biriminde tutarın yerine yazılan işaret (eksik değerin "–"sinden ayrı: bu "gösterilemiyor" demek) */
export const PARA_BILINMIYOR = "—";

/**
 * Para birimlerinin gösterimi (kod tablosu). Biçim Intl'in para birimi stiline BIRAKILMAZ: ICU sürümüne göre "Ksh" ya da
 * "KES" yazar. Sayı panelin diliyle (tr-TR) ondalık biçimleyiciden, işaret buradan gelir. Kesir ülke tablosundaki
 * (src/lib/sube-tipi.ts ULKELER) ile aynı: TRY 2, KES 0 (tests/para-bicimi.test.ts)
 */
const PARA_GOSTERIMI: Readonly<Record<ParaBirimi, { simge: string; kesir: number }>> = {
  TRY: { simge: "₺", kesir: 2 },
  KES: { simge: "KES", kesir: 0 },
};

/** Türk lirası: bugünkü işlevlerin KENDİSİ (nesne kimliği eşit; var olan çağrılar ve çıktıları değişmez) */
const TRY_BICIMI: ParaBicimi = Object.freeze({ birim: "TRY", bilinen: true, simge: "₺", kod: "TRY", kesir: 2, tl, money, tl2, tlUnit });

const bilinmiyor = () => PARA_BILINMIYOR;
const BILINMEYEN_BICIMLER = new Map<string, ParaBicimi>();

/** Tanınmayan ya da boş para birimi: her tutar "—" (yanlış işaretle tutar gösterilmez; fırlatmaz) */
function bilinmeyenBicim(birim: string): ParaBicimi {
  let b = BILINMEYEN_BICIMLER.get(birim);
  if (!b) {
    b = Object.freeze({ birim, bilinen: false, simge: "", kod: "", kesir: 0, tl: bilinmiyor, money: bilinmiyor, tl2: bilinmiyor, tlUnit: bilinmiyor });
    // Tanınmayan değerler sınırsız olabilir (bozuk kayıt): yalnız ilk birkaçı bellekte tutulur
    if (BILINMEYEN_BICIMLER.size < 16) BILINMEYEN_BICIMLER.set(birim, b);
  }
  return b;
}

/** Türk lirası dışındaki tanınan para birimi: sayı tr-TR ile, işaret sonda bölünmez boşlukla ("5.260 KES") */
function koduSondaBicim(birim: ParaBirimi): ParaBicimi {
  const { simge, kesir } = PARA_GOSTERIMI[birim];
  const bicimTl = (v: number | null | undefined, digits = 0): string => {
    if (v === null || v === undefined || !Number.isFinite(v)) return "–";
    const d = Math.min(Math.max(0, digits), kesir);
    return `${num(v, d, d)}${NBSP}${simge}`;
  };
  return Object.freeze({
    birim,
    bilinen: true,
    simge,
    kod: birim,
    kesir,
    tl: bicimTl,
    money: (v: number | null | undefined) => {
      if (v === null || v === undefined || !Number.isFinite(v)) return "–";
      return bicimTl(v, Number.isInteger(Math.round(v * 10 ** kesir) / 10 ** kesir) ? 0 : kesir);
    },
    tl2: (v: number | null | undefined) => bicimTl(v, 2),
    tlUnit: (v: number | null | undefined) => {
      if (v === null || v === undefined || !Number.isFinite(v)) return "–";
      const abs = Math.abs(v);
      const digits = abs >= 10 ? 2 : abs >= 1 ? 3 : 4;
      return `${num(v, digits, 2)}${NBSP}${simge}`;
    },
  });
}

const BICIMLER = new Map<string, ParaBicimi>([["TRY", TRY_BICIMI]]);

/**
 * Para biriminin biçimleyicileri. TRY'de bugünkü `tl`, `money`, `tl2`, `tlUnit` işlevlerinin kendisi döner. KES'te sayı
 * panelin diliyle gruplanır, kesir yok, kod sonda: "5.260 KES"; birim fiyat (`tlUnit`) kesirli kalır. Boş ya da tanınmayan
 * para birimi fırlatmaz: her tutar "—" (fail-closed; "Tümü" ya da para birimi okunmamış şube için `subeParasi` /
 * `kapsamParasi` ana para birimini verir, burada varsayılan YOK)
 */
export function paraBicimi(birim: string | null | undefined): ParaBicimi {
  const k = typeof birim === "string" ? birim : "";
  const hazir = BICIMLER.get(k);
  if (hazir) return hazir;
  if (!Object.hasOwn(PARA_GOSTERIMI, k)) return bilinmeyenBicim(k);
  const b = koduSondaBicim(k as ParaBirimi);
  BICIMLER.set(k, b);
  return b;
}

/**
 * Bir belgenin kendi para birimindeki tutarı, belgenin koduyla: "250,50 USD" (Paraşüt'ün döviz iadesi). Çevirmez ve
 * para birimi tablosuna bakmaz: kod belgeden gelir, sayı panelin diliyle (tr-TR), küsuratlıysa iki ondalık (`money`
 * gibi). Kod boşsa tutar gösterilmez ("—"); eksik değer "–"
 */
export function belgeParasi(v: number | null | undefined, kod: string | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  const k = (kod ?? "").trim().toUpperCase();
  if (!k) return PARA_BILINMIYOR;
  const d = Number.isInteger(kurus(v)) ? 0 : 2;
  return `${num(v, d, d)}${NBSP}${k}`;
}

/** %25,4 */
export function pct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  if (v < 0 && Math.round(v * 100 * 10 ** digits) !== 0) return `-%${num(-v * 100, digits, digits)}`;
  return `%${num(Math.abs(v) * 100, digits, digits)}`;
}

// Sayının okunuşunun son sözcüğüne göre iyelik eki: bir → 'i, iki → 'si, üç → 'ü, altı → 'sı, on → 'u, kırk → 'ı …
const POSS_ONES = ["ı", "i", "si", "ü", "ü", "i", "sı", "si", "i", "u"];
const POSS_TENS = ["", "u", "si", "u", "ı", "si", "ı", "i", "i", "ı"];

/** Tam sayının okunuşunun son sözcüğüne göre ek: sıfır → ı, yüz → ü, bin → i, milyon → u, milyar → ı */
function possessiveOf(v: number): string {
  if (v % 10 || v === 0) return POSS_ONES[v % 10];
  if (v % 100) return POSS_TENS[(v % 100) / 10];
  if (v % 1000) return "ü";
  if (v % 1_000_000) return "i";
  if (v % 1_000_000_000) return "u";
  return "ı";
}

/**
 * Sayı ve iyelik eki, okunuşun son sözcüğüne göre (denetim UI-06): "12'si", "10'u", "3'ü", "6'sı", "40'ı", "100'ü"
 * ("12'si sitede de", "ayın 30 gününün 13'ü"). Yüzdede başına % gelir, ek değişmez: `%${numPossessive(30)}` → "%30'u".
 * Ondalıkta virgülden sonrası okunur: "2,5'i" (beş), "%20,75'i" (yetmiş beş). `digits` en çok ondalık (num gibi); ek
 * yazılan (yuvarlanmış) sayıya göre
 */
export function numPossessive(n: number, digits = 0): string {
  const text = num(n, digits);
  const [whole, frac] = text.replace(/^[-−]/, "").split(",");
  return `${text}'${possessiveOf(Number(frac ?? whole.replace(/\./g, "")))}`;
}

// Ayrılma ("'dan / 'den / 'tan / 'ten") ve bulunma ("'da / 'de / 'ta / 'te") ekleri: ünlüsü son ünlüye göre (kalın a ı o u
// → a, ince e i ö ü → e), ünsüzü son harfe göre (sert ünsüzden, f s t k ç ş h p, sonra t). Özel adın ekleri kesmeyle
const HARD_CONSONANTS = "fstkçşhp";
function caseSuffix(word: string, ablative: boolean): string {
  const lower = word.trim().toLocaleLowerCase("tr-TR");
  let vowel = "e";
  for (let i = lower.length - 1; i >= 0; i--) {
    if ("aıou".includes(lower[i])) {
      vowel = "a";
      break;
    }
    if ("eiöü".includes(lower[i])) break;
  }
  return `'${HARD_CONSONANTS.includes(lower[lower.length - 1] ?? "") ? "t" : "d"}${vowel}${ablative ? "n" : ""}`;
}

/** Bulunma hâli, son sözcüğe göre: "Marina'da", "Kadıköy'de", "Beşiktaş'ta", "Moda Sahil'de" */
export function locativeTR(name: string): string {
  return `${name}${caseSuffix(name, false)}`;
}

/** Ayrılma hâli, son sözcüğe göre: "Marina'dan", "25 Kasım'dan", "1 Eylül'den", "3 Ağustos'tan" */
export function ablativeTR(word: string): string {
  return `${word}${caseSuffix(word, true)}`;
}

/** Para işaretinin okunuşu (ekin uyumu için): Türk lirasının işareti "te-le" okunur; öbürleri kodun kendisi ("KES": kes) */
const PARA_OKUNUSU: Readonly<Record<string, string>> = { TRY: "tele" };

/**
 * Para işareti ve ayrılma ("den") ya da bulunma ("de") eki, kesmeyle, işaretin okunuşuna göre (P8): Türk lirasında
 * bugünkü metin bayt bayt ("₺'den", "₺'de"), KES'te ünlü uyumu ve sert ünsüzden sonra t ("KES'ten", "KES'te"; işaret
 * yumuşamaz). Tanınmayan para biriminde "—" (yanlış işaret yazılmaz)
 */
export function paraEki(para: Pick<ParaBicimi, "bilinen" | "simge" | "kod">, ek: "den" | "de"): string {
  if (!para.bilinen) return PARA_BILINMIYOR;
  return `${para.simge}${caseSuffix(PARA_OKUNUSU[para.kod] ?? para.kod, ek === "den")}`;
}

/**
 * Belirtme hâli, son sözcüğe göre (şube görünümü çipi: "Yalnız Marina'yı göster"): ünlü dörtlü uyumla (a ı → ı, e i → i,
 * o u → u, ö ü → ü), ünlüyle biten adda kaynaştırma "y": "Marina'yı", "Tuzla'yı", "Kadıköy'ü", "Moda Sahil'i",
 * "laffogato.net'i", "Bostancı'yı"
 */
export function accusativeTR(name: string): string {
  const lower = name.trim().toLocaleLowerCase("tr-TR");
  let vowel = "i";
  for (let i = lower.length - 1; i >= 0; i--) {
    const c = lower[i];
    if ("aı".includes(c)) vowel = "ı";
    else if ("ei".includes(c)) vowel = "i";
    else if ("ou".includes(c)) vowel = "u";
    else if ("öü".includes(c)) vowel = "ü";
    else continue;
    break;
  }
  const last = lower[lower.length - 1] ?? "";
  return `${name}'${"aıoueiöü".includes(last) ? "y" : ""}${vowel}`;
}

const ONES_WORD = ["sıfır", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz"];
const TENS_WORD = ["", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan"];

/** Tam sayının okunuşunun son sözcüğü: 5 → beş, 30 → otuz, 0 → sıfır */
function lastSpokenWord(v: number): string {
  if (v % 10 || v === 0) return ONES_WORD[v % 10];
  if (v % 100) return TENS_WORD[(v % 100) / 10];
  if (v % 1000) return "yüz";
  if (v % 1_000_000) return "bin";
  return v % 1_000_000_000 ? "milyon" : "milyar";
}

/**
 * Saat ve ayrılma eki, okunuşun son sözcüğüne göre (dakika 00 ise saat okunur): "05:00'ten" (beş), "10:00'dan" (on),
 * "06:00'dan" (altı), "09:30'dan" (otuz), "14:40'tan" (kırk)
 */
export function timeAblative(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!m) return ablativeTR(hhmm);
  const minutes = Number(m[2]);
  return `${hhmm}${caseSuffix(lastSpokenWord(minutes || Number(m[1])), true)}`;
}

/** "2026-09" -> "Eylül 2026" */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/** "2026-09" -> "Eyl" */
export function monthShort(month: string): string {
  const m = Number(month.split("-")[1]);
  return MONTH_NAMES[m - 1].slice(0, 3);
}

/** "2026-09-14" -> "14.09.2026" */
export function dateTR(date: string | null | undefined): string {
  if (!date) return "–";
  const [y, m, d] = date.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
}

/**
 * Zaman damgasının İstanbul günü ("YYYY-MM-DD"). ISO metnin ilk on harfi UTC günüdür: 00:00-03:00 arasındaki değişiklik
 * bir gün önceye yazılırdı (denetim E-70). Yalnız gün olan metin ("2026-11-01") aynen döner; çözülemeyen metin ilk on
 * harfiyle.
 */
export function dayTR(at: Date | string): string {
  const d = typeof at === "string" ? new Date(at) : at;
  if (Number.isNaN(d.getTime())) return typeof at === "string" ? at.slice(0, 10) : "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function dateTimeTR(d: Date | string | null | undefined): string {
  if (!d) return "–";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });
}

/** Miktar + birim: "18 gr", "1,5 kg" */
export function qty(v: number | null | undefined, unit?: string | null, digits = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  return unit ? `${num(v, digits)} ${unit}` : num(v, digits);
}

/** İşaretli tutar için CSS tonu (eksi kırmızı) */
export function signTone(v: number | null | undefined): "pos" | "neg" | "zero" {
  if (!v) return "zero";
  return v > 0 ? "pos" : "neg";
}
