/**
 * Raf ve ürün etiketinin saf kuralları (KP-52; docs/PERAKENDE-KATALOG.md › Etiket): etiket kâğıtlarının ölçüleri (A4 ve rulo), barkodun
 * hangi simgeyle çizileceği ve çizgileri, mağaza içi kod, etiketin içindeki yerleşim ve sayfalara dağılımı. PDF'i
 * src/server/perakende/etiket-pdf.ts bu yerleşimden çizer; ekran (src/components/magaza/etiket-penceresi.tsx) aynı kuralla
 * sayfa sayısını ve çizilemeyen barkodları önceden söyler.
 *
 * Barkod kuralı: çizilen simge okutulunca kaydedilen kodun kendisi ya da panelin ve kasanın denk saydığı yazımı
 * (src/lib/gs1.ts barkodDenkleri) okunur. Sağlaması tutmayan 8, 12 ve 13 haneli sayı hiçbir simgeyle çizilmez: okuyucu onu
 * reddeder ya da başka kod sanır. Çizilemeyen kodun etiketi çizgisiz basılır ve ekran hangi ürünler olduğunu yazar.
 *
 * Saf: DOM'a, Next'e ve dosyaya bağlı değil.
 */

import { gs1SaglamaHanesi, gs1Tutar, upcEKarsiligi } from "../gs1";

// ---------------------------------------------------------------- Kâğıtlar

/** A4 etiket kâğıtları */
export const ETIKET_BOYLARI = ["kucuk", "orta", "raf"] as const;
export type A4Boyu = (typeof ETIKET_BOYLARI)[number];
/** Etiket yazıcısının rulosu, genişlik x yükseklik (mm): hazır boylardan biri ya da mağazanın yazdığı ("70x50"); `ruloOlcusu` denetler */
export type RuloBoyu = `${number}x${number}`;
export type EtiketBoyu = A4Boyu | RuloBoyu;

/** Hazır rulo boyları ve kendi yazılan boyun sınırları (mm, tam sayı): kasanın etiket yazıcısınınkilerle aynı */
export const RULO_BOYLARI = ["40x30", "50x30", "58x40", "60x40"] as const satisfies readonly RuloBoyu[];
export const RULO_SINIRI = { enEnAz: 30, enEnCok: 104, boyEnAz: 25, boyEnCok: 100 } as const;

/** Rulo boyunun ölçüsü (mm); A4 boyuysa, okunamıyorsa ya da sınırın dışındaysa null */
export function ruloOlcusu(boy: unknown): { en: number; boy: number } | null {
  const m = typeof boy === "string" ? /^([1-9]\d{1,2})x([1-9]\d{1,2})$/.exec(boy) : null;
  if (!m) return null;
  const [en, yukseklik] = [Number(m[1]), Number(m[2])];
  const { enEnAz, enEnCok, boyEnAz, boyEnCok } = RULO_SINIRI;
  return en >= enEnAz && en <= enEnCok && yukseklik >= boyEnAz && yukseklik <= boyEnCok ? { en, boy: yukseklik } : null;
}

/** İki kutuya yazılan ölçü: uygunsa boy, değilse hangi kutunun hatalı olduğu */
export function ruloYazimi(yazilan: { en: string; boy: string }): { boy: RuloBoyu | null; hatali: { en: boolean; boy: boolean } } {
  const [en, boy] = [yazilan.en.trim(), yazilan.boy.trim()];
  return { boy: ruloOlcusu(`${en}x${boy}`) ? (`${en}x${boy}` as RuloBoyu) : null, hatali: { en: !ruloOlcusu(`${en}x50`), boy: !ruloOlcusu(`50x${boy}`) } };
}

export const a4Mu = (boy: EtiketBoyu): boy is A4Boyu => (ETIKET_BOYLARI as readonly string[]).includes(boy);

/** İstemciden ya da tarayıcının hafızasından gelen boy; tanınmıyorsa null */
export function etiketBoyuOku(v: unknown): EtiketBoyu | null {
  return ETIKET_BOYLARI.find((b) => b === v) ?? (ruloOlcusu(v) ? (v as RuloBoyu) : null);
}

/** Etiket kâğıdı (mm): A4'te sütun × satır, ilk etiketin sol üst köşesi ve iki etiket arası adım */
export interface EtiketKagidi {
  en: number;
  boy: number;
  sutun: number;
  satir: number;
  sol: number;
  ust: number;
  adimX: number;
  adimY: number;
}

/** Yaygın üç A4 kâğıdı: 65'li (ürün), 21'li (ürün ve küçük raf), 14'lü (raf) */
export const ETIKET_KAGITLARI: Readonly<Record<A4Boyu, EtiketKagidi>> = {
  kucuk: { en: 38.1, boy: 21.2, sutun: 5, satir: 13, sol: 4.72, ust: 10.7, adimX: 40.64, adimY: 21.2 },
  orta: { en: 63.5, boy: 38.1, sutun: 3, satir: 7, sol: 7.21, ust: 15.15, adimX: 66.04, adimY: 38.1 },
  raf: { en: 99.1, boy: 38.1, sutun: 2, satir: 7, sol: 4.65, ust: 15.15, adimX: 101.6, adimY: 38.1 },
};

export const A4_MM = { en: 210, boy: 297 } as const;

/** Boyun kâğıdı; ruloda her etiket kendi sayfasıdır */
export function etiketKagidi(boy: EtiketBoyu): EtiketKagidi {
  if (a4Mu(boy)) return ETIKET_KAGITLARI[boy];
  const o = ruloOlcusu(boy);
  // dil-sabit: iç denetim; ekrana çıkmaz (boy `etiketBoyuOku`dan geçer)
  if (!o) throw new Error("Etiket boyu geçersiz");
  return { ...o, sutun: 1, satir: 1, sol: 0, ust: 0, adimX: o.en, adimY: o.boy };
}

/** PDF sayfasının ölçüsü (mm): A4 ya da rulodaki etiketin kendisi */
export function sayfaOlcusu(boy: EtiketBoyu): { en: number; boy: number } {
  return a4Mu(boy) ? A4_MM : { en: etiketKagidi(boy).en, boy: etiketKagidi(boy).boy };
}

/** Milimetreden puntoya */
export const mm = (v: number) => (v * 72) / 25.4;

/** Bir istekte en çok bu kadar ürüne mağaza içi kod verilir: ekran çok ürünü parça parça gönderir, istek uzamaz */
export const KOD_PARTISI = 25;
/** Bir dosyada en çok etiket: 1.400 ürünün üçer kopyası sığar, dosya tek yanıtta iner */
export const ETIKET_EN_COK = 5000;
/** Ürün başına en çok kopya */
export const KOPYA_EN_COK = 100;

export function sayfadaEtiket(boy: EtiketBoyu): number {
  const k = etiketKagidi(boy);
  return k.sutun * k.satir;
}

/** Etiketlerin kapladığı sayfa: `baslangic` (1'den) ilk sayfada boş kalan ilk etiketin sırası */
export function sayfaSayisi(etiket: number, boy: EtiketBoyu, baslangic = 1): number {
  return etiket <= 0 ? 0 : Math.ceil((etiket + baslangic - 1) / sayfadaEtiket(boy));
}

/** Sıradaki etiketin sayfası ve sol üst köşesi (punto; y sayfanın üstünden) */
export function etiketinYeri(sira: number, boy: EtiketBoyu, baslangic = 1): { sayfa: number; x: number; y: number } {
  const k = etiketKagidi(boy);
  const n = sira + baslangic - 1;
  const goz = n % (k.sutun * k.satir);
  return { sayfa: Math.floor(n / (k.sutun * k.satir)), x: mm(k.sol + (goz % k.sutun) * k.adimX), y: mm(k.ust + Math.floor(goz / k.sutun) * k.adimY) };
}

// ---------------------------------------------------------------- İstek

export type EtiketHedefi = { ids: number[] } | { suzgec: { arama?: string; kategori?: string; durum?: string } } | { belge: number } | { kalemler: EtiketKalemi[] };
/** Etiketler sayfasının listesindeki ürün ve kopyası */
export interface EtiketKalemi {
  id: number;
  kopya: number;
}
/** Etiketler sayfasının listesinde en çok bu kadar ürün: fazlası Ürünler'den süzülerek basılır */
export const KALEM_EN_COK = 200;

export interface EtiketIstegi {
  hedef: EtiketHedefi;
  boy: EtiketBoyu;
  /** Ürün başına kopya; `adet`: hedefin kendi adedi kadar (mal kabuldeki adet, listede ürünün yanına yazılan kopya) */
  kopya: number | "adet";
  /** İlk etiketin sayfadaki sırası (yarım kalan kâğıt) */
  baslangic: number;
  /** İndirimdeki ürünün eski fiyatı üstü çizili yazılır; kapalıyken alan hiç yok */
  indirim?: true;
}

const tamSayi = (v: unknown, enCok: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= enCok;

/** İstemciden gelen hedef; biçimi tutmazsa null */
export function etiketHedefiOku(v: unknown): EtiketHedefi | null {
  if (!v || typeof v !== "object") return null;
  const x = v as { ids?: unknown; suzgec?: unknown; belge?: unknown; kalemler?: unknown };
  if (Array.isArray(x.ids)) {
    const ids = x.ids.filter((n): n is number => tamSayi(n, 2_147_483_647));
    return ids.length ? { ids } : null;
  }
  if (x.kalemler !== undefined) {
    if (!Array.isArray(x.kalemler) || !x.kalemler.length || x.kalemler.length > KALEM_EN_COK) return null;
    const kalemler = new Map<number, number>();
    for (const k of x.kalemler as ({ id?: unknown; kopya?: unknown } | null)[]) {
      if (!tamSayi(k?.id, 2_147_483_647) || !tamSayi(k?.kopya, KOPYA_EN_COK) || kalemler.has(k.id as number)) return null;
      kalemler.set(k.id as number, k.kopya as number);
    }
    return { kalemler: [...kalemler].map(([id, kopya]) => ({ id, kopya })) };
  }
  if (x.belge !== undefined) return tamSayi(x.belge, 2_147_483_647) ? { belge: x.belge } : null;
  if (!x.suzgec || typeof x.suzgec !== "object") return null;
  const f = x.suzgec as Record<string, unknown>;
  const metin = (k: string) => (typeof f[k] === "string" ? { [k]: f[k] } : {});
  return { suzgec: { ...metin("arama"), ...metin("kategori"), ...metin("durum") } };
}

/** İstemciden gelen istek; biçimi ya da sınırı tutmazsa null */
export function etiketIstegiOku(v: unknown): EtiketIstegi | null {
  if (!v || typeof v !== "object") return null;
  const x = v as { hedef?: unknown; boy?: unknown; kopya?: unknown; baslangic?: unknown; indirim?: unknown };
  const hedef = etiketHedefiOku(x.hedef);
  const boy = etiketBoyuOku(x.boy);
  if (!hedef || !boy) return null;
  if (x.kopya === "adet" ? !("belge" in hedef || "kalemler" in hedef) : "kalemler" in hedef || !tamSayi(x.kopya, KOPYA_EN_COK)) return null;
  if (!tamSayi(x.baslangic, sayfadaEtiket(boy))) return null;
  if (x.indirim !== undefined && typeof x.indirim !== "boolean") return null;
  return { hedef, boy, kopya: x.kopya as number | "adet", baslangic: x.baslangic, ...(x.indirim ? { indirim: true as const } : {}) };
}

// ---------------------------------------------------------------- İndirim

/** Ürün indirimde mi: liste fiyatı satış fiyatından büyük (alt birim). Fiyatı 0 olan ürünün etiketi zaten basılmaz */
export function indirimdeMi(u: { fiyat: number; listeFiyati: number | null }): u is { fiyat: number; listeFiyati: number } {
  return u.listeFiyati !== null && u.fiyat > 0 && u.listeFiyati > u.fiyat;
}

/**
 * Etikette yazan indirim yüzdesi: aşağı yuvarlanır (etiket indirimi olduğundan büyük göstermez); %1'in altı yazmaz (null).
 * Tek ayrık durum: fiyat, bir üst yüzdenin şubenin adımına (`fiyatAdimi`) yuvarlanmışıysa o yüzde yazar (12.990 KES'e %15 =
 * 11.041,50 → 11.042); yoksa toplu %15 indirimin etiketi "-14%" derdi. En çok çeyrek puan: ucuz üründe yuvarlama yüzdeyi değiştirir
 */
export function etiketYuzdesi(eski: number, yeni: number, adim = 1): number | null {
  const pay = (eski - yeni) * 100;
  const tam = (pay - (pay % eski)) / eski;
  // Fiyatın, bir üst yüzdenin yuvarlanmamış fiyatından fazlası (yüz katı; hep sıfırdan büyük): yuvarlama en çok yarım adım ekler
  const fazla = (tam + 1) * eski - pay;
  const yuzde = yeni % adim === 0 && fazla <= 50 * adim && fazla * 4 <= eski ? tam + 1 : tam;
  return yuzde >= 1 ? yuzde : null;
}

// ---------------------------------------------------------------- Mağaza içi kod

/**
 * Mağaza içi EAN-13 (GS1'in dükkâna ayırdığı 20-29 öneki): önek, `00`, sekiz haneli sıra ve sağlama hanesi. Blok (ilk dört
 * hane) dolarsa sonraki önek. İkinci çiftin `00` olması panelin sırasını, dosyayla gelmiş başka mağaza içi kodlardan ayırır
 */
export const MAGAZA_ICI_BLOKLARI = ["2000", "2100", "2200", "2300", "2400", "2500", "2600", "2700", "2800", "2900"] as const;
const BLOKTA_EN_COK = 99_999_999;

/** Blok → o blokta kullanılmış en büyük sıra */
export type KullanilanSiralar = Readonly<Record<string, number>>;

/** Sağlama hanesi eklenmiş 13 hane */
export function ean13Yap(oniki: string): string {
  // dil-sabit: iç denetim; ekrana çıkmaz
  if (!/^\d{12}$/.test(oniki)) throw new Error("EAN-13 gövdesi 12 hane olmalı");
  return `${oniki}${gs1SaglamaHanesi(oniki)}`;
}

/** Kullanılmış sıralardan sonraki mağaza içi kod; bütün bloklar doluysa null */
export function sonrakiMagazaIci(kullanilan: KullanilanSiralar): string | null {
  for (const blok of MAGAZA_ICI_BLOKLARI) {
    const sira = (kullanilan[blok] ?? 0) + 1;
    if (sira <= BLOKTA_EN_COK) return ean13Yap(`${blok}${String(sira).padStart(8, "0")}`);
  }
  return null;
}

// ---------------------------------------------------------------- Simge ve çizgiler

export type EtiketSimgesi = "ean_13" | "upc_a" | "ean_8" | "code_128";

export interface BarkodCizimi {
  simge: EtiketSimgesi;
  /** Modüller soldan sağa: "1" çizgi, "0" boşluk (sessiz alan hariç) */
  moduller: string;
  /** Sessiz alan (modül): solda ve sağda en az bu kadar boşluk */
  sessiz: readonly [number, number];
  kod: string;
}

/** `yok`: ürünün barkodu yok; `saglama`: 8, 12, 13 hane ama sağlaması tutmuyor; `karakter`: barkoda yazılamayan karakter; `uzun`: etikete sığmıyor */
export type CizilmemeNedeni = "yok" | "saglama" | "karakter" | "uzun";

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map((x) => [...x].map((c) => (c === "1" ? "0" : "1")).join(""));
const G = R.map((x) => [...x].reverse().join(""));
/** EAN-13'ün ilk hanesi: sol altı hanenin L/G dizilişi */
const ILK_HANE = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

function ean13Modulleri(kod: string): string {
  const d = [...kod].map(Number);
  const dizilis = ILK_HANE[d[0]];
  const sol = d.slice(1, 7).map((x, i) => (dizilis[i] === "L" ? L : G)[x]);
  return `101${sol.join("")}01010${d.slice(7).map((x) => R[x]).join("")}101`;
}

function ean8Modulleri(kod: string): string {
  const d = [...kod].map(Number);
  return `101${d.slice(0, 4).map((x) => L[x]).join("")}01010${d.slice(4).map((x) => R[x]).join("")}101`;
}

/** Code 128'in çizgi ve boşluk genişlikleri (0-105; 103-105 başlangıç A, B, C) */
const C128 =
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232".split(
    " ",
  );
const C128_BITIS = "2331112";
const B_BASLA = 104;
const C_BASLA = 105;
const B_GEC = 100;
const C_GEC = 99;

/** Code 128 değerleri: rakam dizileri çift çift (C kümesi) kısalır, gerisi B kümesinde */
function code128Degerleri(kod: string): number[] {
  const out: number[] = [];
  let kume: "B" | "C" | null = null;
  let i = 0;
  while (i < kod.length) {
    const rakam = /^\d*/.exec(kod.slice(i))![0].length;
    const ucta = i === 0 || i + rakam === kod.length;
    // C kümesi yalnız kısalttığında: uçta 4, ortada 6 rakam; tek sayıda rakamın ilki B'de kalır
    if (rakam % 2 === 0 && (rakam >= (ucta ? 4 : 6) || (kod.length === 2 && rakam === 2))) {
      if (kume !== "C") out.push(kume === null ? C_BASLA : C_GEC);
      kume = "C";
      for (const son = i + rakam; i < son; i += 2) out.push(Number(kod.slice(i, i + 2)));
      continue;
    }
    if (kume !== "B") out.push(kume === null ? B_BASLA : B_GEC);
    kume = "B";
    out.push(kod.charCodeAt(i) - 32);
    i++;
  }
  return out;
}

function code128Modulleri(kod: string): string {
  const v = code128Degerleri(kod);
  const saglama = v.reduce((t, x, i) => t + x * Math.max(1, i), 0) % 103;
  return [...v.map((x) => C128[x]), C128[saglama], C128_BITIS].map((g) => [...g].map((n, i) => (i % 2 === 0 ? "1" : "0").repeat(Number(n))).join("")).join("");
}

/**
 * Kaydedilen barkodun çizimi ya da çizilmeme nedeni. 13 hane EAN-13, 12 hane UPC-A, 8 hane EAN-8 (GS1 sağlaması tutarsa);
 * EAN-8 sağlaması tutmayan ama UPC-E olan 8 hane ve başka her kod Code 128 (okuyucu metnin kendisini verir). Sağlaması tutmayan
 * 12 ve 13 hane ile hiçbir okunuşu tutmayan 8 hane çizilmez. `]` ile başlayan metni okuyucu katmanı simge kimliği sayabilir
 */
export function barkodCizimi(kod: string | null | undefined): BarkodCizimi | { simge: null; neden: Exclude<CizilmemeNedeni, "uzun"> } {
  if (!kod) return { simge: null, neden: "yok" };
  if (/^(\d{8}|\d{12}|\d{13})$/.test(kod)) {
    if (!gs1Tutar(kod)) return upcEMi(kod) ? { simge: "code_128", moduller: code128Modulleri(kod), sessiz: [10, 10], kod } : { simge: null, neden: "saglama" };
    if (kod.length === 13) return { simge: "ean_13", moduller: ean13Modulleri(kod), sessiz: [11, 7], kod };
    // UPC-A'nın çizgileri başına sıfır eklenmiş EAN-13'ünkiyle aynıdır
    if (kod.length === 12) return { simge: "upc_a", moduller: ean13Modulleri(`0${kod}`), sessiz: [9, 9], kod };
    return { simge: "ean_8", moduller: ean8Modulleri(kod), sessiz: [7, 7], kod };
  }
  if (!/^[\x21-\x7e]+$/.test(kod) || kod.startsWith("]")) return { simge: null, neden: "karakter" };
  return { simge: "code_128", moduller: code128Modulleri(kod), sessiz: [10, 10], kod };
}

const upcEMi = (kod: string) => kod.length === 8 && upcEKarsiligi(kod) !== null;

/** Çizginin (modülün) genişlikleri, punto: 600 nokta/inç yazıcının tam noktaları (0,34, 0,30 ve 0,25 mm); sığanın en büyüğü seçilir */
const MODUL_GENISLIKLERI = [0.96, 0.84, 0.72] as const;
/** Etiket yazıcısında (203 nokta/inç, milimetrede 8 nokta) tam 3 ve 2 nokta: 0,375 ve 0,25 mm. 300 nokta/inçte 0,25 mm 3 noktadır */
const RULO_MODULLERI = [mm(0.375), mm(0.25)] as const;

/** Barkodun etiketteki modül genişliği (sessiz alanlarıyla sığan en büyük); en ince çizgiyle de sığmıyorsa null */
export function modulGenisligi(c: BarkodCizimi, boy: EtiketBoyu): number | null {
  const n = c.moduller.length + c.sessiz[0] + c.sessiz[1];
  return (a4Mu(boy) ? MODUL_GENISLIKLERI : RULO_MODULLERI).find((g) => n * g <= duzenOf(boy).barkod.en + 1e-6) ?? null;
}

/** Barkodun bu etikette çizilmeme nedeni; çiziliyorsa null */
export function cizilmemeNedeni(kod: string | null | undefined, boy: EtiketBoyu): CizilmemeNedeni | null {
  const c = barkodCizimi(kod);
  if (c.simge === null) return c.neden;
  return modulGenisligi(c, boy) === null ? "uzun" : null;
}

// ---------------------------------------------------------------- Yazı

/**
 * PDF'in yazı tipinde (Inter'in Türkçe alt kümesi; src/server/vardiya/fonts/README.md) bulunan karakterler. Dışında kalanın
 * yerine benzeri yazılır (`BENZER`), o da yoksa "?": ekran hangi ürünler olduğunu söyler
 */
const YAZILIR = /[\u0020-\u007e\u00a0-\u00ac\u00ae-\u0148\u014a-\u017f\u2013\u2014\u2018-\u201d\u2022\u2026\u203a\u20ba\u2192\u2212]/;
const BENZER: Readonly<Record<string, string>> = { "\u2032": "'", "\u2033": '"', "\u2010": "-", "\u2011": "-", "\u2009": " ", "\u202f": " ", "\u2007": " ", "\u2002": " ", "\u2003": " ", "\u0219": "\u015f", "\u0218": "\u015e", "\u021b": "\u0163", "\u021a": "\u0162" };

const karsilik = (ch: string): string | null => (YAZILIR.test(ch) && ch.length === 1 ? ch : (BENZER[ch] ?? null));

/** Etikete yazılacak metin: ayrık yazılmış harf birleşik olur ("s" + kuyruk = "ş"), yazı tipinde olmayan karakter "?" */
export function etiketMetni(metin: string): string {
  return [...metin.normalize("NFC")].map((ch) => karsilik(ch) ?? "?").join("");
}

/** Metnin bütün karakterleri yazılabiliyor mu */
export function yazilabilir(metin: string): boolean {
  return [...metin.normalize("NFC")].every((ch) => karsilik(ch) !== null);
}

/** Metnin genişliği (punto) */
export type Olcer = (metin: string, kalin: boolean, boy: number) => number;

/** Genişliğe sığmayan metin sonunda "…" ile kısalır */
export function kisalt(metin: string, enCok: number, en: (m: string) => number): string {
  if (en(metin) <= enCok) return metin;
  const harfler = [...metin];
  while (harfler.length > 1 && en(`${harfler.join("").trimEnd()}…`) > enCok) harfler.pop();
  return `${harfler.join("").trimEnd()}…`;
}

const NITELIK_AYRACI = " · ";

/**
 * Sığmayan nitelik ("Kırık Beyaz Desenli · 200x220"): sondan kesilmez, her adımda en uzun değer bir harf kısalır. Kısa kalan
 * değer (ebat) bütün durur; yalnız ebadı farklı çeşitlerin etiketi ayrılsın
 */
export function nitelikKisalt(metin: string, enCok: number, en: (m: string) => number): string {
  if (en(metin) <= enCok) return metin;
  const degerler = metin.split(NITELIK_AYRACI).map((m) => ({ harfler: [...m], yazi: m, en: en(m) }));
  const birlesik = () => degerler.map((d) => d.yazi).join(NITELIK_AYRACI);
  while (en(birlesik()) > enCok) {
    const uzun = degerler.filter((d) => d.harfler.length > 1).sort((a, b) => b.en - a.en)[0];
    if (!uzun) return kisalt(birlesik(), enCok, en);
    uzun.harfler.pop();
    uzun.yazi = `${uzun.harfler.join("").trimEnd()}…`;
    uzun.en = en(uzun.yazi);
  }
  return birlesik();
}

/**
 * Genişliğe sığmayan metin ortasından "…" ile kısalır: ürün adlarını çoğu zaman sonları ayırır ("… Tek Kişilik",
 * "… Çift Kişilik"), başı ve sonu kalır
 */
export function ortadanKisalt(metin: string, enCok: number, en: (m: string) => number): string {
  if (en(metin) <= enCok) return metin;
  const harfler = [...metin];
  const kalani = (n: number) => `${harfler.slice(0, Math.ceil(n / 2)).join("").trimEnd()}…${harfler.slice(harfler.length - Math.floor(n / 2)).join("").trimStart()}`;
  let n = harfler.length - 1;
  while (n > 1 && en(kalani(n)) > enCok) n--;
  return kalani(n);
}

/** Metni sözcüklerden satırlara böler (satıra sığmayan sözcük harften bölünür); `satir`ı aşan metnin son satırı ortasından kısalır */
export function satirlaraBol(metin: string, enCok: number, satir: number, en: (m: string) => number): string[] {
  const out: string[] = [];
  let kalan = metin.trim();
  while (kalan) {
    if (en(kalan) <= enCok) return [...out, kalan];
    if (out.length === satir - 1) return [...out, ortadanKisalt(kalan, enCok, en)];
    const harfler = [...kalan];
    // Satıra sığan en uzun baş (en az bir harf). Uzadıkça genişler: ikiye bölerek aranır (özet binlerce ürünü her boyda böler)
    let n = 1;
    for (let ust = harfler.length - 1; n < ust; ) {
      const orta = Math.ceil((n + ust) / 2);
      if (en(harfler.slice(0, orta).join("")) <= enCok) n = orta;
      else ust = orta - 1;
    }
    // Satırın sonu sözcüğün ortasındaysa önceki boşluğa dön; satırda boşluk yoksa harften böl
    let kes = n;
    if (harfler[n] !== " ") {
      const bosluk = harfler.lastIndexOf(" ", n - 1);
      if (bosluk > 0) kes = bosluk;
    }
    out.push(harfler.slice(0, kes).join("").trimEnd());
    kalan = harfler.slice(kes).join("").trimStart();
  }
  return out;
}

// ---------------------------------------------------------------- Etiketin içi

export interface Etiket {
  ad: string;
  /** Renk ve ebat, dosyadaki gibi ("Beige · 200x220") */
  nitelik: string;
  /** Biçimlenmiş satış fiyatı ("1,250 KES", "1.250,00 ₺") */
  fiyat: string;
  /** Fiyatın birimi, fiyatın hemen yanında ("/ metre"); fiyat ürünün kendisininse boş */
  birim: string;
  barkod: string | null;
  /** İndirimdeki ürünün biçimlenmiş eski fiyatı: üstü çizili yazar; yoksa etiket olağan */
  eskiFiyat?: string;
  /** Eski fiyatın yanındaki indirim yüzdesi (`etiketYuzdesi`); yer varsa yazar */
  yuzde?: number;
}

/** `ters`: siyah zemine beyaz yazı (indirim yüzdesi) */
type Yazi = { tur: "yazi"; x: number; y: number; metin: string; boy: number; kalin: boolean; ters?: true };
/** Barkodun dışındaki dolu dikdörtgen: eski fiyatın üstündeki çizgi ve yüzdenin zemini. Barkodun çizgisi (`cubuk`) değildir */
type Dolgu = { tur: "cizgi"; ne: "ustu" | "zemin"; x: number; y: number; en: number; boy: number };
export type Cizgi = Yazi | { tur: "cubuk"; x: number; y: number; en: number; boy: number } | Dolgu;

/** Etiketin içindeki ölçüler (punto); y'ler etiketin üstünden, yazıda taban çizgisi */
interface Duzen {
  kenar: number;
  /** Sığmayan adın yazısı `enAz`a kadar küçülür */
  ad: { boy: number; enAz: number; aralik: number; satir: number };
  nitelik: { boy: number; y: number };
  /** Nitelik adın son satırına geçince kalan satıra sığmayan ad için sık düzen: iki satır ad, altında nitelik (`ilk`: ilk satırın tabanı) */
  sik: { boy: number; ilk: number; aralik: number; satir: number } | null;
  /** Fiyatın taban çizgisi; `sag`: sağa yaslı (küçük etikette niteliğin yanında); `birimliEn`: birim yazan fiyatın yeri */
  fiyat: { boy: number; y: number; en: number; birimliEn: number; sag: boolean };
  /**
   * Eski fiyat: `y` kendi satırının taban çizgisi, null ise satış fiyatının satırında (sağa yaslı etikette solunda, öbüründe
   * sağında). Yer dar kalırsa yazısı `enAz`a kadar, ondan sonra satış fiyatı küçülür. `yuzde`: indirim yüzdesinin yazısı
   */
  eski: { boy: number; enAz: number; y: number | null; ara: number; yuzde: number };
  /** Barkodun alanı (sessiz alanlar dahil) ve çizgi yüksekliği; altında hane yazısı */
  barkod: { x: number; y: number; en: number; boy: number; yazi: number };
}

const DUZEN: Readonly<Record<A4Boyu, Duzen>> = {
  kucuk: {
    kenar: 4,
    ad: { boy: 6, enAz: 5, aralik: 6.8, satir: 2 },
    nitelik: { boy: 5.5, y: 24.6 },
    sik: { boy: 5, ilk: 7.6, aralik: 4.9, satir: 2 },
    fiyat: { boy: 9, y: 25, en: 52, birimliEn: 74, sag: true },
    eski: { boy: 6, enAz: 5, y: null, ara: 3.5, yuzde: 5.5 },
    barkod: { x: 4, y: 28.4, en: 100, boy: 21, yazi: 6 },
  },
  orta: {
    kenar: 7,
    ad: { boy: 9, enAz: 7, aralik: 10.6, satir: 3 },
    nitelik: { boy: 8, y: 47 },
    sik: null,
    fiyat: { boy: 15, y: 62, en: 166, birimliEn: 166, sag: false },
    eski: { boy: 9, enAz: 7, y: null, ara: 6, yuzde: 8 },
    barkod: { x: 4, y: 67, en: 172, boy: 28, yazi: 7 },
  },
  raf: {
    kenar: 9,
    ad: { boy: 12.5, enAz: 9, aralik: 14.5, satir: 2 },
    nitelik: { boy: 9.5, y: 49 },
    sik: null,
    fiyat: { boy: 27, y: 90, en: 134, birimliEn: 134, sag: false },
    eski: { boy: 12, enAz: 8, y: 64, ara: 7, yuzde: 10 },
    barkod: { x: 149, y: 55, en: 128, boy: 36, yazi: 8 },
  },
};

const arasinda = (v: number, enAz: number, enCok: number) => Math.min(enCok, Math.max(enAz, v));

/**
 * Rulodaki etiketin düzeni ölçüsünden: üstte ad, altında nitelik, sonra büyük fiyat, en altta barkod ve haneleri. Yazılar etiketin
 * ölçüsüyle büyür ve 6 puntonun altına inmez (etiket yazıcısı küçüğünü okunaksız basar); barkodun alanı iki yandan yarım
 * milimetre dışında etiketin tamamıdır (30 mm'lik ruloya EAN-13 sessiz alanıyla sığsın)
 */
function ruloDuzeni(boy: RuloBoyu): Duzen {
  const k = etiketKagidi(boy);
  const [en, yukseklik] = [mm(k.en), mm(k.boy)];
  const kenar = mm(1.5);
  const ic = en - 2 * kenar;
  const hane = arasinda(Math.min(yukseklik * 0.065, en * 0.06), 6, 9);
  const cubuk = arasinda(yukseklik * 0.26, mm(6.5), mm(20));
  const cubukY = yukseklik - mm(1.2) - hane * 0.95 - cubuk;
  const fiyat = arasinda(yukseklik * 0.165, 11, 40);
  // Virgülün kuyruğu (yazının 0,21'i) çubuklara değmez
  const fiyatY = cubukY - fiyat * 0.21 - mm(0.4);
  const nitelik = arasinda(Math.min(yukseklik * 0.075, en * 0.055), 6, 12);
  const nitelikY = fiyatY - fiyat * HARF_BOYU - nitelik * 0.21 - mm(0.7);
  const ad = arasinda(Math.min(yukseklik * 0.095, en * 0.085), 7, 16);
  const aralik = ad * 1.17;
  // Adın satırları niteliğin üstünde kalan yere: ilk satırın tabanı kenar + 0,9 yazı, son satırın kuyruğu 0,21 yazı
  const yer = nitelikY - nitelik * 0.95 - kenar - ad * 1.11;
  return {
    kenar,
    ad: { boy: ad, enAz: Math.max(6, ad * 0.7), aralik, satir: arasinda(1 + Math.floor(yer / aralik), 1, 4) },
    nitelik: { boy: nitelik, y: nitelikY },
    sik: null,
    fiyat: { boy: fiyat, y: fiyatY, en: ic, birimliEn: ic, sag: false },
    eski: { boy: fiyat * 0.6, enAz: 6, y: null, ara: mm(1.5), yuzde: Math.max(6, fiyat * 0.5) },
    barkod: { x: mm(0.5), y: cubukY, en: en - mm(1), boy: cubuk, yazi: hane },
  };
}

const duzenOf = (boy: EtiketBoyu): Duzen => (a4Mu(boy) ? DUZEN[boy] : ruloDuzeni(boy));

/** Birimin yazısı fiyatınkinin bu kadarı; araları fiyatın yazısının dörtte biri */
const BIRIM_ORANI = 0.65;
const BIRIM_ARASI = 0.25;

/** 600 nokta/inç yazıcının noktası (punto): çubuklar tam noktadan başlar */
const NOKTA = 0.12;
/** 203 nokta/inç etiket yazıcısının noktası (punto) */
const RULO_NOKTASI = mm(0.125);
const noktaya = (v: number, nokta: number) => Math.round(v / nokta) * nokta;

/** Adın yazısı sığana dek bu adımla küçülür (punto) */
const AD_ADIMI = 0.5;

/** Büyük harfin ve rakamın yüksekliği, yazının bu kadarı */
const HARF_BOYU = 0.73;
/** Eski fiyatın üstündeki çizginin kalınlığı (yazının bu kadarı) ve iki yandan taşması (punto) */
const USTU_KALINLIGI = 0.09;
const USTU_TASMASI = 1;
/** Eski fiyatın yazısı satış fiyatınınkinin en çok bu kadarı: rafta ilk okunan satış fiyatı olsun */
const ESKI_ORANI = 0.7;

/** Barkodun üstündeki yazılar (fiyat, birim, eski fiyat, ad, nitelik) ve adın ya da niteliğin "…" ile kısalıp kısalmadığı */
function ustYazilar(e: Etiket, boy: EtiketBoyu, olc: Olcer): { yazilar: (Yazi | Dolgu)[]; kisaldi: boolean } {
  const d = duzenOf(boy);
  const enTam = mm(etiketKagidi(boy).en);
  const yazilar: (Yazi | Dolgu)[] = [];
  const adEni = enTam - 2 * d.kenar;
  const yaz = (metin: string, x: number, y: number, buyukluk: number, kalin = false) => {
    if (metin) yazilar.push({ tur: "yazi", x, y, metin, boy: buyukluk, kalin });
  };
  // Fiyat ve birimi kısalmaz: sığmazsa yazıları birlikte küçülür
  const fiyat = etiketMetni(e.fiyat);
  const birim = etiketMetni(e.birim);
  const birimEni = (b: number) => (birim ? b * BIRIM_ARASI + olc(birim, false, b * BIRIM_ORANI) : 0);
  const fiyatEniOf = (b: number) => olc(fiyat, true, b) + birimEni(b);
  // Eski fiyat aynı satırdaysa en küçük yazısının yeri satış fiyatından ayrılır
  const eskiYazisi = e.eskiFiyat ? etiketMetni(e.eskiFiyat) : "";
  // Dar ruloda ikisine yer yoksa yalnız satış fiyatı yazar: eskisi onu kendinden küçük bırakmaz
  const eskiSigar = a4Mu(boy) || (d.fiyat.boy * (adEni - d.eski.ara - olc(eskiYazisi, false, d.eski.enAz))) / Math.max(1, fiyatEniOf(d.fiyat.boy)) >= d.eski.enAz / ESKI_ORANI;
  const eski = eskiSigar ? eskiYazisi : "";
  const yanda = !!eski && d.eski.y === null;
  const fiyatYeri = birim ? d.fiyat.birimliEn : d.fiyat.en;
  const fiyatEnCok = yanda ? Math.min(fiyatYeri, adEni - d.eski.ara - olc(eski, false, d.eski.enAz)) : fiyatYeri;
  const fiyatBoyu = Math.min(d.fiyat.boy, (d.fiyat.boy * fiyatEnCok) / Math.max(1, fiyatEniOf(d.fiyat.boy)));
  const fiyatEni = fiyatEniOf(fiyatBoyu);
  const fiyatX = d.fiyat.sag ? enTam - d.kenar - fiyatEni : d.kenar;
  yaz(fiyat, fiyatX, d.fiyat.y, fiyatBoyu, true);
  yaz(birim, fiyatX + fiyatEni - olc(birim, false, fiyatBoyu * BIRIM_ORANI), d.fiyat.y, fiyatBoyu * BIRIM_ORANI);

  // Fiyatın yanına sığmayan renk ve ebat adın son satırına geçer: aynı adın ebatları birbirinden ayrılsın
  const nitelik = etiketMetni(e.nitelik);
  const nitelikEni = olc(nitelik, false, d.nitelik.boy);
  const eskiYeri = yanda ? adEni - fiyatEni - d.eski.ara : d.fiyat.en;
  const eskiBoyu = eski ? Math.min(d.eski.boy, Math.max(d.eski.enAz, fiyatBoyu * ESKI_ORANI), (d.eski.boy * eskiYeri) / Math.max(1, olc(eski, false, d.eski.boy))) : 0;
  const eskiEni = eski ? olc(eski, false, eskiBoyu) : 0;
  const tasan = d.fiyat.sag && nitelikEni > adEni - fiyatEni - (yanda ? d.eski.ara + eskiEni : 0) - 3;
  if (eski) {
    const y = d.eski.y ?? d.fiyat.y;
    const x = !yanda ? d.kenar : d.fiyat.sag ? fiyatX - d.eski.ara - eskiEni : fiyatX + fiyatEni + d.eski.ara;
    yaz(eski, x, y, eskiBoyu);
    const kalinlik = Math.max(0.6, eskiBoyu * USTU_KALINLIGI);
    yazilar.push({ tur: "cizgi", ne: "ustu", x: x - USTU_TASMASI, y: y - (eskiBoyu * HARF_BOYU + kalinlik) / 2, en: eskiEni + 2 * USTU_TASMASI, boy: kalinlik });
    // Yüzde yalnız boş kalan yere yazar: yer yoksa fiyat, ad ve nitelik kalır, o düşer
    const yuzde = e.yuzde ? `-${e.yuzde}%` : "";
    const [payX, payY] = [d.eski.yuzde * 0.3, d.eski.yuzde * 0.17];
    const zeminEni = olc(yuzde, true, d.eski.yuzde) + 2 * payX;
    const nitelikYeri = d.fiyat.sag && nitelik && !tasan ? nitelikEni + 3 : 0;
    if (yuzde && zeminEni <= eskiYeri - eskiEni - d.eski.ara - nitelikYeri) {
      const zeminX = yanda && d.fiyat.sag ? x - d.eski.ara - zeminEni : x + eskiEni + d.eski.ara;
      yazilar.push({ tur: "cizgi", ne: "zemin", x: zeminX, y: y - d.eski.yuzde * HARF_BOYU - payY, en: zeminEni, boy: d.eski.yuzde * HARF_BOYU + 2 * payY });
      yazilar.push({ tur: "yazi", x: zeminX + payX, y, metin: yuzde, boy: d.eski.yuzde, kalin: true, ters: true });
    }
  }

  // Adın bütün sığdığı en büyük yazı; en küçüğüne de sığmayan ad ortasından kısalır
  const ad = etiketMetni(e.ad);
  const adiBol = (b: number, enCokSatir: number) => satirlaraBol(ad, adEni, enCokSatir, (m) => olc(m, true, b));
  const sigar = (x: { boy: number; satir: number }) => adiBol(x.boy, Infinity).length <= x.satir;
  const satir = d.ad.satir - (tasan ? 1 : 0);
  const duzenler = [];
  for (let b = d.ad.boy; b >= d.ad.enAz; b -= AD_ADIMI) {
    const aralik = (d.ad.aralik * b) / d.ad.boy;
    const ilk = d.kenar + b * 0.9;
    duzenler.push({ boy: b, ilk, aralik, satir, nitelik: tasan ? { boy: d.nitelik.boy, y: d.kenar + d.ad.boy * 0.9 + satir * d.ad.aralik } : d.nitelik });
  }
  if (tasan && d.sik) duzenler.push({ ...d.sik, nitelik: { boy: d.sik.boy, y: d.sik.ilk + d.sik.satir * d.sik.aralik } });
  const s = duzenler.find(sigar) ?? duzenler[duzenler.length - 1];
  adiBol(s.boy, s.satir).forEach((m, i) => yaz(m, d.kenar, s.ilk + i * s.aralik, s.boy, true));
  const kisaNitelik = nitelikKisalt(nitelik, adEni, (m) => olc(m, false, s.nitelik.boy));
  yaz(kisaNitelik, d.kenar, s.nitelik.y, s.nitelik.boy);
  return { yazilar, kisaldi: !sigar(s) || kisaNitelik !== nitelik };
}

/** Ürünün adı ya da niteliği bu boyda "…" ile kısalıyor mu: benzer adlı iki ürünün etiketi karışabilir, pencere ürünü yazar */
export function etiketKisalir(e: Etiket, boy: EtiketBoyu, olc: Olcer): boolean {
  return ustYazilar(e, boy, olc).kisaldi;
}

/**
 * Etiketin çizimi: yazılar ve çubuklar (sol üst köşeye göre, punto). `kose` etiketin sayfadaki solu: çubuklar yazıcının tam
 * noktasına oturur. Çizilemeyen barkodun yerinde kod yalnız yazıyla durur
 */
export function etiketYerlesimi(e: Etiket, boy: EtiketBoyu, olc: Olcer, kose = 0): Cizgi[] {
  const d = duzenOf(boy);
  const out: Cizgi[] = ustYazilar(e, boy, olc).yazilar;
  if (!e.barkod) return out;
  const b = d.barkod;
  const c = barkodCizimi(e.barkod);
  const modul = c.simge === null ? null : modulGenisligi(c, boy);
  const haneY = b.y + b.boy + b.yazi * 0.95;
  const yaz = (metin: string, x: number, y: number, buyukluk: number) => out.push({ tur: "yazi", x, y, metin, boy: buyukluk, kalin: false });
  const ortala = (metin: string, sol: number, en: number) => yaz(metin, sol + (en - olc(metin, false, b.yazi)) / 2, haneY, b.yazi);
  if (c.simge === null || modul === null) {
    ortala(kisalt(etiketMetni(e.barkod), b.en, (m) => olc(m, false, b.yazi)), b.x, b.en);
    return out;
  }
  const toplam = (c.moduller.length + c.sessiz[0] + c.sessiz[1]) * modul;
  const x0 = noktaya(kose + b.x + (b.en - toplam) / 2 + c.sessiz[0] * modul, a4Mu(boy) ? NOKTA : RULO_NOKTASI) - kose;
  const eanMi = c.simge === "ean_13" || c.simge === "ean_8";
  const orta = c.moduller.length / 2;
  for (const m of c.moduller.matchAll(/1+/g)) {
    // EAN'da baştaki, ortadaki ve sondaki kılavuz çubuklar hanelerin arasına iner
    const i = m.index;
    const kilavuz = eanMi && (i < 3 || i >= c.moduller.length - 3 || Math.abs(i + 0.5 - orta) < 2.5);
    out.push({ tur: "cubuk", x: x0 + i * modul, y: b.y, en: m[0].length * modul, boy: b.boy + (kilavuz ? b.yazi * 0.55 : 0) });
  }
  const yarim = 7 * modul;
  if (c.simge === "ean_13") {
    yaz(c.kod[0], x0 - 9 * modul, haneY, b.yazi);
    ortala(c.kod.slice(1, 7), x0 + 3 * modul, 6 * yarim);
    ortala(c.kod.slice(7), x0 + 50 * modul, 6 * yarim);
  } else if (c.simge === "ean_8") {
    ortala(c.kod.slice(0, 4), x0 + 3 * modul, 4 * yarim);
    ortala(c.kod.slice(4), x0 + 36 * modul, 4 * yarim);
  } else ortala(kisalt(c.kod, b.en, (m) => olc(m, false, b.yazi)), x0, c.moduller.length * modul);
  return out;
}
