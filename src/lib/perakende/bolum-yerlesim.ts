/**
 * Depodaki malı bölümlere hızlı ayırmanın saf kuralları (docs/MAGAZA-STOK.md › Hızlı ayırma): birden çok bölüm adını tek seferde
 * yazma, bölümsüz ürünün uygulanmış sayımlarda okutulduğu yerlerden neyin kendiliğinden seçileceği, yarım kalan seçimin cihazdaki
 * kaydı. Taşımanın kendisi ./depo-bolumu.ts'te ve sunucudadır: burada hiçbir şey stok yazmaz.
 *
 * Yer: raf notu (yazım farkları birleşir, `rafAnahtari`) ya da notsuz okutmada sayımın kendisi. Ürün ancak bütün sayımlarda tek
 * yerde okutulduysa ve bu deponun bölüm defteri onu henüz tanımıyorsa kendiliğinden seçilir: aynı süzgeç ikinci kez açılınca,
 * ilk seçilen mal başka yere gitti diye başka mal önermez.
 *
 * Saf: DOM'a, Next'e ve veritabanına bağlı değil; istemci de içe aktarır.
 */

import { z } from "zod";

import { kodsuzAd } from "./bolum-adi";
import { BOLUM_AD_BARKOD, BOLUM_SAYISI_EN_COK, bolumKaydetSemasi, bolumKimligiMi, bolumleriSirala, TASIMA_SATIR_EN_COK } from "./depo-bolumu";
import { magazaHata } from "./hata-metin";
import { depoAdlariAyni } from "./ic-depo";
import { metinYaz } from "./katalog";
import { rafAnahtari, rafYaz } from "./raf-yeri";

// ---------------------------------------------------------------- Birden çok bölüm

const h = magazaHata.tr.depoBolumu;

/** Bir seferde açılacak bölümler: her ad tek bölümün kuralından geçer. Bilinmeyen alan reddedilir */
export const bolumleriEkleSemasi = z
  .object(
    {
      adlar: z
        .array(bolumKaydetSemasi.shape.ad, { message: h.adBos })
        .min(1, { message: h.adBos })
        .max(BOLUM_SAYISI_EN_COK, { message: h.cok(BOLUM_SAYISI_EN_COK) }),
    },
    { message: magazaHata.tr.belge.bilgiGecersiz },
  )
  .strict();
export type BolumleriEkleGirdisi = z.input<typeof bolumleriEkleSemasi>;

/** Aynı ad (büyük-küçük harf ayrımsız) bir kez, ilk yazıldığı gibi */
export function adlariTekle(adlar: readonly string[]): string[] {
  const out: string[] = [];
  for (const ad of adlar) if (!out.some((x) => depoAdlariAyni(x, ad))) out.push(ad);
  return out;
}

export interface YazilanAdlar {
  /** Açılacaklar, yazıldıkları sırada */
  yeni: string[];
  /** Depoda bu adla bölüm var (arşivdeki de): yeniden açılmaz */
  var: string[];
  /** Kurala uymayan ad ve veri katmanının cümlesi */
  hatali: { ad: string; hata: string }[];
}

/** Kutuya yazılanlar: her satır bir ad (adın içinde virgül olabilir); boş ve yinelenen satır atlanır */
export function yazilanAdlar(metin: string, mevcut: readonly string[]): YazilanAdlar {
  const out: YazilanAdlar = { yeni: [], var: [], hatali: [] };
  for (const ad of adlariTekle(metin.split(/[\r\n]+/).map(metinYaz).filter(Boolean))) {
    const p = bolumKaydetSemasi.shape.ad.safeParse(ad);
    if (!p.success) out.hatali.push({ ad, hata: p.error.issues[0]?.message ?? "" });
    else if (mevcut.some((x) => depoAdlariAyni(x, p.data))) out.var.push(p.data);
    else if (kodsuzAd(p.data) !== p.data) out.hatali.push({ ad, hata: BOLUM_AD_BARKOD });
    else out.yeni.push(p.data);
  }
  return out;
}

/** Numaralı adlar: "Raf A" ile 1–10 arası "Raf A1"…"Raf A10" (adın başı yazıldığı gibi, sonundaki boşluk kalır). Geçersiz aralık boş */
export function numaraliAdlar(bas: string, ilk: number, son: number): string[] {
  if (!Number.isInteger(ilk) || !Number.isInteger(son) || ilk < 0 || son < ilk || son - ilk >= BOLUM_SAYISI_EN_COK) return [];
  return Array.from({ length: son - ilk + 1 }, (_, i) => `${bas}${ilk + i}`);
}

// ---------------------------------------------------------------- Sayımda okutulan yerler

/** Uygulanmış bir sayımda bir ürünün bir yerdeki okutması */
export interface SayimOkutmasi {
  belgeId: number;
  urunId: number;
  /** Raf notu; yoksa null */
  raf: string | null;
  adet: number;
  /** Deponun kendi sayımı; değilse satış alanının sayımı (mal sonra bu depoya transfer edildi) */
  depoda: boolean;
  /** Malın bu depoda bilindiği an (ms): deponun sayımı uygulanınca, satış alanınınki transfer uygulanınca */
  an: number;
  /** Rafın yazıldığı an (ms): aynı rafın yazımlarından en yenisi gösterilir */
  zaman: number;
}

/** `tek`: hep aynı yerde okutulmuş; `cok`: birden çok yerde; `kalan`: bölüm defteri ürünü tanıyor, kalanı Bölümsüz'de */
export type YerlesimTuru = "tek" | "cok" | "kalan";

export interface UrunYerlesimi {
  tur: YerlesimTuru;
  /** Okutulduğu yerler ve adetleri; adedi bilinmeyende 0 (kişi yazar) */
  yerler: { yer: string; adet: number }[];
  /** Okutulduğu sayımlar */
  sayimlar: number[];
  /** Yeri süzülünce kendiliğinden seçilecek adet; 0: seçilmez */
  sec: number;
}

/** Bir yerin anahtarı ve yazılışı; `ad` null: notsuz okutmalar, yer sayımın kendisi */
export interface OkutulanYer {
  yer: string;
  ad: string | null;
}

export const notYeri = (raf: string): string | null => {
  const a = rafAnahtari(raf);
  return a === null ? null : `n:${a}`;
};
export const sayimYeri = (belgeId: number): string => `s:${belgeId}`;

/**
 * Bölümsüz'deki ürünlerin okutuldukları yerlere göre durumu.
 *
 * - `konum`: rafı elle, transferle ya da toplu düzeltilmiş ürünün bugünkü rafları. Okutmaların raflarından farklıysa düzeltme
 *   geçer: yer ondan gelir, adet bilinmez, hiçbir şey seçilmez.
 * - Adet: deponun son sayımından önce söylenen adet sayılmaz (o sayım yerine geçmiştir), ama yer yine yerdir. Satış alanından
 *   ayrı transferlerle gelen mal toplanır.
 * - `bilinen`: deponun bölüm defterinin tanıdığı ürünler (taşıma ve geri alınması birbirini götürür).
 */
export function urunYerlesimleri(
  okutmalar: readonly SayimOkutmasi[],
  g: { adet: ReadonlyMap<number, number>; bilinen: ReadonlySet<number>; konum: ReadonlyMap<number, readonly string[]> },
): { yerlesimler: Map<number, UrunYerlesimi>; yerler: OkutulanYer[] } {
  const adlar = new Map<string, { ad: string | null; zaman: number }>();
  const adYaz = (yer: string, ad: string | null, zaman: number) => {
    const eski = adlar.get(yer);
    if (!eski || zaman > eski.zaman || (zaman === eski.zaman && ad !== null && eski.ad !== null && ad < eski.ad)) adlar.set(yer, { ad, zaman });
  };
  const urunler = new Map<number, SayimOkutmasi[]>();
  for (const o of okutmalar) if (g.adet.has(o.urunId)) urunler.set(o.urunId, [...(urunler.get(o.urunId) ?? []), o]);
  const yerlesimler = new Map<number, UrunYerlesimi>();
  for (const [urunId, l] of urunler) {
    const sonSayim = Math.max(...l.filter((o) => o.depoda).map((o) => o.an), Number.NEGATIVE_INFINITY);
    const yerler = new Map<string, number>();
    for (const o of l) {
      const not = o.raf === null ? null : notYeri(o.raf);
      const yer = not ?? sayimYeri(o.belgeId);
      adYaz(yer, not === null ? null : rafYaz(o.raf!), o.zaman);
      yerler.set(yer, (yerler.get(yer) ?? 0) + (o.an >= sonSayim ? o.adet : 0));
    }
    const sayimlar = [...new Set(l.map((o) => o.belgeId))].sort((a, b) => a - b);
    const notlar = [...yerler.keys()].filter((y) => y.startsWith("n:"));
    const konum = g.konum.get(urunId);
    if (konum) {
      const bugun = new Map(konum.flatMap((ad) => (notYeri(ad) === null ? [] : [[notYeri(ad)!, rafYaz(ad)] as const])));
      if (bugun.size !== notlar.length || notlar.some((y) => !bugun.has(y))) {
        yerler.clear();
        for (const [yer, ad] of bugun) {
          adYaz(yer, ad, Number.NEGATIVE_INFINITY);
          yerler.set(yer, 0);
        }
      }
    }
    const tur: YerlesimTuru = g.bilinen.has(urunId) ? "kalan" : yerler.size > 1 ? "cok" : "tek";
    const sirali = [...yerler].map(([yer, adet]) => ({ yer, adet: Math.max(0, adet) }));
    yerlesimler.set(urunId, { tur, yerler: sirali, sayimlar, sec: tur === "tek" ? Math.min(g.adet.get(urunId)!, sirali[0]?.adet ?? 0) : 0 });
  }
  const gecen = new Set([...yerlesimler.values()].flatMap((x) => x.yerler.map((y) => y.yer)));
  return { yerlesimler, yerler: [...adlar].filter(([yer]) => gecen.has(yer)).map(([yer, { ad }]) => ({ yer, ad })) };
}

/** Süzülen yer: raf notu ya da sayım */
export type YerSuzgeci = { not: string } | { sayim: number };

/** Ürün süzgece giriyor mu: o rafta ya da o sayımda okutulmuş */
export function yerdeMi(x: UrunYerlesimi | undefined, s: YerSuzgeci): boolean {
  return !!x && ("not" in s ? x.yerler.some((y) => y.yer === s.not) : x.sayimlar.includes(s.sayim));
}

/** Süzülünce kendiliğinden seçilecek adet: sayım süzgecinde yalnız o sayımın notsuz okutması (notlu olanın yeri kendi rafıdır) */
export function secilecekAdet(x: UrunYerlesimi | undefined, s: YerSuzgeci): number {
  return x && x.yerler[0]?.yer === ("not" in s ? s.not : sayimYeri(s.sayim)) ? x.sec : 0;
}

/** Sayımda yazılmış bir raf ve orada okutulmuş ürün sayısı */
export interface RafNotu {
  yer: string;
  ad: string;
  urun: number;
}

/** Listedeki ürünlerin raf notları, ada göre (R2, R10'dan önce); notsuz okutmalar girmez */
export function rafNotlari(l: { urunler: readonly { yerlesim?: UrunYerlesimi }[]; yerler?: readonly OkutulanYer[] }, dil: string | null | undefined): RafNotu[] {
  const n = new Map<string, number>();
  for (const x of l.urunler) for (const y of x.yerlesim?.yerler ?? []) n.set(y.yer, (n.get(y.yer) ?? 0) + 1);
  const notlar = (l.yerler ?? []).flatMap((y, id) => (y.ad === null || !n.has(y.yer) ? [] : [{ id, yer: y.yer, ad: y.ad }]));
  return bolumleriSirala(notlar, dil).map(({ yer, ad }) => ({ yer, ad, urun: n.get(yer)! }));
}

/** Notun adıyla aynı sayılan etkin bölüm ("A-1" notu "A1" bölümünü bulur); aynı sayılan iki bölüm varsa hiçbiri: kişi seçer */
export function notunBolumu<T extends { ad: string; arsiv: boolean }>(yer: string, bolumler: readonly T[]): T | null {
  const l = bolumler.filter((b) => !b.arsiv && notYeri(b.ad) === yer);
  return l.length === 1 ? l[0] : null;
}

// ---------------------------------------------------------------- Yarım kalan seçim

/** Gönderilmemiş seçim: nereden, nereye ve ürünleri. Adetler yeniden açılınca o anki stoğa kısılır */
export interface SecimTaslagi {
  depoId: number;
  kaynak: number | null;
  /** Hedef henüz seçilmediyse alan yok */
  hedef?: number | null;
  secim: [number, number][];
  /** Seçimin başladığı listenin anı (`bolumTasiSemasi.okundu`) */
  okundu?: string;
  /** Kaydedildiği an (ms) */
  an: number;
}

/** Bundan eski seçim önerilmez */
export const TASLAK_OMRU_MS = 7 * 24 * 60 * 60 * 1000;

const zKimlik = z.custom<number>(bolumKimligiMi);
const taslakSemasi = z.object({
  depoId: zKimlik,
  kaynak: zKimlik.nullable(),
  hedef: zKimlik.nullable().optional(),
  secim: z.array(z.tuple([zKimlik, z.number().int().min(1)])).min(1).max(TASIMA_SATIR_EN_COK),
  okundu: z.iso.datetime().optional(),
  an: z.number().min(0).max(8.64e15),
});

/** Saklanan metni okur: bozuk, eski ya da deposu ve bölümü artık seçilemeyen seçim null */
export function taslakOku(ham: string | null, depolar: readonly { id: number; arsiv: boolean; bolumler: readonly { id: number; arsiv: boolean }[] }[], simdi: number): SecimTaslagi | null {
  if (!ham) return null;
  let v: unknown;
  try {
    v = JSON.parse(ham);
  } catch {
    return null;
  }
  const p = taslakSemasi.safeParse(v);
  if (!p.success || simdi - p.data.an > TASLAK_OMRU_MS) return null;
  const { hedef, ...t } = p.data;
  const depo = depolar.find((d) => d.id === t.depoId);
  const bolum = (id: number) => depo?.bolumler.find((b) => b.id === id);
  if (!depo || (t.kaynak === null ? depo.arsiv : !bolum(t.kaynak))) return null;
  const secilir = hedef !== undefined && hedef !== t.kaynak && (hedef === null || (!depo.arsiv && bolum(hedef)?.arsiv === false));
  return { ...t, ...(secilir ? { hedef } : {}) };
}
