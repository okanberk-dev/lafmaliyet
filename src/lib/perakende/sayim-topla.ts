/**
 * Önceki sayımların toplanması (docs/MAGAZA-STOK.md › Önceki sayımları toplama): aynı yerin seçilen eski sayımlarının her biri bir
 * bölüm olur, stok bölümlerin toplamına getirilir. Hangi sayım seçilebilir, adlar hangi bölüme gider, kişiye ne sorulur, bir ürünün
 * eski satırlarından hesabın olayları nasıl kurulur ve önizleme neyi listeler, hepsi burada; adedin hesabı ./yer-toplami.ts'te.
 *
 * Eski sayımlar yalnız okunur. Yazılan fark bugünkü stoktan bağımsızdır: yeni toplam = kasanın o anki stoğu + fark. Hareketin hangi
 * bölümden olduğu bilinmiyorsa olabilecek en azı yazılır, ürün en çoğuyla listelenir.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de içe aktarır. Veri katmanı src/server/perakende/sayim-topla.ts
 */

import { z } from "zod";

import { bolumAdiKarari, type BolumAdiKarari } from "./bolum-adi";
import { numaraliBolum, numarasiylaBul, siradakiNumaralar, taninanNumaralar, type NumaraliBolum } from "./bolum-numarasi";
import { bolumSonucu, type BolumHesabi, type HesapBolumu, type ToplamaCevaplari } from "./bolum-sayimi";
import { bolumleriSirala } from "./depo-bolumu";
import { adAnahtari, depoAdlariAyni } from "./ic-depo";
import { metinYaz } from "./katalog";
import { BELGE_SATIR_EN_COK } from "./stok-belgesi";
import { satirinBulunani, toplamaHesabi, type ArsivOlayi, type Bulunan, type SayimOlayi, type YerDurumu } from "./yer-toplami";

// ---------------------------------------------------------------- Kişinin seçimi

const kimlik = z.number().int().positive().max(2_147_483_647);
const LISTE_EN_COK = 200;
/** Benzeyen her çift sorulur: 20'den çok sayımda çift sayısı sayımları çok aşar */
const CIFT_EN_COK = 5000;
/** `sorulanUrun` */
const sorulanSemasi = z.array(z.number().int().min(0).max(2_147_483_647)).min(3).max(LISTE_EN_COK + 2);

export const toplamaSemasi = z
  .object({
    /** Toplanan sayımlar ve bölümleri: kayıtlısı kimliğiyle, toplanırken açılacak olanı adıyla */
    secilen: z.array(z.union([z.object({ belge: kimlik, ad: z.string().max(200) }).strict(), z.object({ belge: kimlik, bolum: kimlik }).strict()])).max(LISTE_EN_COK),
    /** "Aynı yer iki kez mi sayıldı?" */
    ayni: z.array(z.tuple([kimlik, kimlik, z.enum(["ayni", "ayri"])])).max(CIFT_EN_COK).default([]),
    /**
     * Sayımdan sonraki mal: sayımda eksik kalanın yerine girilmiş ya da gelen mal; ardından yanıtı belgesininkinin tersi olan ürünler
     * ve yanıt verilirken sorulan ürünler (yoksa yanıt bütün belgenindir)
     */
    fisler: z.array(z.tuple([kimlik, z.enum(["yerine", "gelen"]), z.array(kimlik).max(BELGE_SATIR_EN_COK).optional(), z.array(sorulanSemasi).max(BELGE_SATIR_EN_COK).optional()])).max(1000).default([]),
    /** Seçilmeyen, sonraki sayımlar */
    secilmeyen: z.array(z.tuple([kimlik, z.enum(["gecerli", "yoksay"])])).max(LISTE_EN_COK).default([]),
  })
  .strict();
export type ToplamaGirdisi = z.output<typeof toplamaSemasi>;

// ---------------------------------------------------------------- Hangi sayım seçilebilir

export interface AdaySayim {
  id: number;
  durum: string;
  kapsam: string | null;
  egitim: boolean | null;
  /** Kasa sayımın farkını yanıtladı ve yanıt duruyor */
  yanit: boolean;
  bolumSayimi: boolean;
  /** Önceki bir toplama */
  toplama: boolean;
  /** Tam ya da kategori sayımı ama okutmaları bölümlü: bölümleri zaten var */
  bolumlu: boolean;
  /** Asıl yönetici sildi: listede görünmez, seçilmez. Kasada uygulandıysa stoktaki etkisi hesapta kalır */
  silindi?: boolean;
}

export type SecilmezNedeni = "sayiliyor" | "kasada" | "incelemede" | "onaylandi" | "deneme" | "yanitsiz" | "bolum" | "toplama" | "bolumlu" | "silindi";
export type SayimSecimi = { secilir: true; stoksuz: boolean; kategori: boolean } | { secilir: false; neden: SecilmezNedeni };

/** Açık sayım önce kendi yolunda biter; kasanın yanıtı olmayan sayımın o anki stoğu bilinmez */
export function sayimSecilir(x: Omit<AdaySayim, "id">): SayimSecimi {
  if (x.silindi) return { secilir: false, neden: "silindi" };
  if (x.durum === "sayiliyor" || x.durum === "kasada" || x.durum === "incelemede" || x.durum === "onaylandi") return { secilir: false, neden: x.durum };
  if (x.toplama) return { secilir: false, neden: "toplama" };
  if (x.bolumSayimi) return { secilir: false, neden: "bolum" };
  if (x.egitim === true) return { secilir: false, neden: "deneme" };
  if (!x.yanit) return { secilir: false, neden: "yanitsiz" };
  if (x.bolumlu) return { secilir: false, neden: "bolumlu" };
  return { secilir: true, stoksuz: x.durum !== "uygulandi", kategori: x.kapsam !== "tam" };
}

/** Başta işaretli gelen sayımın yaşı */
export const ISARETLI_GUN = 60;
export function bastaIsaretli(x: AdaySayim, an: number, simdi: number): boolean {
  const s = sayimSecilir(x);
  return s.secilir && !s.stoksuz && !s.kategori && simdi - an <= ISARETLI_GUN * 86_400_000;
}

// ---------------------------------------------------------------- Adlar

/**
 * Satırların başlangıç adları: önceki toplamada bölüm olan sayım o bölümün bugünkü adıyla, öbürleri sırasının adıyla ("1. bölüm").
 * Kullanılan ad verilmez: iki sayım kendiliğinden aynı bölüme düşmez
 */
export function varsayilanAdlar(l: readonly number[], o: { once: ReadonlyMap<number, string>; dolu: readonly string[]; ad: (n: number) => string }): Map<number, string> {
  const dolu = [...o.dolu, ...o.once.values()];
  return new Map(
    l.map((id, i) => {
      const once = o.once.get(id);
      if (once !== undefined) return [id, once];
      let n = i + 1;
      while (dolu.some((x) => depoAdlariAyni(x, o.ad(n)))) n++;
      dolu.push(o.ad(n));
      return [id, o.ad(n)];
    }),
  );
}

export type AdHatasi = "bos" | "uzun" | "ayrilmis" | "karakter" | "barkod";
export interface CozulenAdlar {
  /** Sayım → bölümü: kayıtlı bölümün kimliği ya da toplarken açılacak yeni bölümün eksi sırası */
  bolumler: Map<number, number>;
  yeni: { id: number; ad: string }[];
  hatalar: Map<number, AdHatasi>;
}

/**
 * Adın bölümü: numara, adı sonradan değişse de o bölümündür. Benzer ad sorulmaz: ekranda yazan ad geçerlidir. Eskiden ayrı açılmış iki ad
 * ("Alti", "Altı") bugün aynı sayılıyorsa tam yazılanı, arşivde de olsa: önceki toplamanın bölümü adıyla gelir, öbürüne geçmez
 */
function adinBolumu(ad: string, bolumler: readonly NumaraliBolum[]): BolumAdiKarari<NumaraliBolum> {
  const tam = bolumler.find((x) => metinYaz(x.ad) === metinYaz(ad));
  if (tam) return { durum: tam.arsiv ? "arsiv" : "var", bolum: tam };
  return numarasiylaBul(ad, bolumler) ?? bolumAdiKarari(ad, bolumler, { ayri: true });
}

/** Aynı ad aynı bölümdür; arşivdeki geri alınır. Kimliğiyle gelen (`bolum`) olduğu gibi geçer: bu yerin bölümü olduğuna sunucu bakar */
export function adlariCoz(secilen: ToplamaGirdisi["secilen"], kayitli: readonly NumaraliBolum[]): CozulenAdlar {
  const out: CozulenAdlar = { bolumler: new Map(), yeni: [], hatalar: new Map() };
  for (const x of secilen) {
    if ("bolum" in x) {
      out.bolumler.set(x.belge, x.bolum);
      continue;
    }
    const k = adinBolumu(x.ad, [...kayitli, ...out.yeni]);
    if (k.durum === "hata") out.hatalar.set(x.belge, k.neden);
    else if (k.durum === "yeni") {
      const id = -1 - out.yeni.length;
      out.yeni.push({ id, ad: k.ad });
      out.bolumler.set(x.belge, id);
    } else out.bolumler.set(x.belge, k.bolum.id);
  }
  return out;
}

// ---------------------------------------------------------------- Aynı yer iki kez mi sayıldı

export const AYNI_YER_EN_AZ = 10;
export const AYNI_YER_ORANI = 0.6;
/** Küçük sayımlarda: küçüğünün neredeyse hepsi öbüründe; ortakların adetleri de aynıysa yarısı yeter */
const AYNI_YER_KUCUK_ORANI = 0.75;
const AYNI_ADET_ORANI = 0.5;

export interface AyniYer {
  eski: number;
  yeni: number;
  /** İkisinde de bulunan ürün */
  ortak: number;
}

/**
 * Ayrı adla seçilen ama büyük ölçüde aynı ürünleri bulan sayımlar: küçüğünün en az %60'ı ve en az 10 ürün; daha azında en az iki
 * ortak üründe küçüğünün dörtte üçü ya da adetleri de aynıysa yarısı. Tek ortak ürün (havlu 5, sonra 4) sorulmaz: ürün iki bölümde
 * durabilir. Benzeyen her çift sorulur (en benzeri önce): yalnız en benzeri sorulsaydı asıl tekrar gözden kaçabilirdi. `l` eskiden yeniye, `urunler`: ürün → adet
 */
export function ayniYerler(l: readonly { id: number; bolum: number | undefined; urunler: ReadonlyMap<number, number> }[]): AyniYer[] {
  return l.flatMap((x, i) => {
    const adaylar = l.slice(i + 1).flatMap((y) => {
      if (x.bolum !== undefined && x.bolum === y.bolum) return [];
      let [ortak, ayniAdet] = [0, 0];
      for (const [u, n] of x.urunler) {
        const m = y.urunler.get(u);
        if (m === undefined) continue;
        ortak++;
        if (m === n) ayniAdet++;
      }
      const oran = ortak / Math.max(1, Math.min(x.urunler.size, y.urunler.size));
      return ortak > 1 && oran >= (ayniAdet === ortak ? AYNI_ADET_ORANI : ortak >= AYNI_YER_EN_AZ ? AYNI_YER_ORANI : AYNI_YER_KUCUK_ORANI) ? [{ eski: x.id, yeni: y.id, ortak, oran }] : [];
    });
    adaylar.sort((a, b) => b.oran - a.oran || b.ortak - a.ortak || a.yeni - b.yeni);
    return adaylar.map(({ oran: _oran, ...y }) => (void _oran, y));
  });
}

/** "Aynı yer" çiftleriyle (doğrudan ya da başka bir sayım üzerinden) `belge`ye bağlananlar, kendisiyle */
function ayniYerinSayimlari(belge: number, ciftler: readonly (readonly [number, number])[]): Set<number> {
  const kume = new Set([belge]);
  for (let once = 0; once !== kume.size; ) {
    once = kume.size;
    for (const [a, b] of ciftler) if (kume.has(a) || kume.has(b)) kume.add(a).add(b);
  }
  return kume;
}
const ayniYerinSonu = (belge: number, ciftler: readonly (readonly [number, number])[]) => Math.max(...ayniYerinSayimlari(belge, ciftler));

/** Aynı adı (bölümü) taşıyan sayımlar sorulmadan aynı yerdir: birine verilen "aynı yer" yanıtı öbürlerini de bağlar */
function adiAyniCiftler(l: readonly (readonly [number, unknown])[]): [number, number][] {
  const ilk = new Map<unknown, number>();
  return l.flatMap(([id, ad]): [number, number][] => {
    if (ilk.has(ad)) return [[ilk.get(ad)!, id]];
    ilk.set(ad, id);
    return [];
  });
}

/** "Aynı yer" denen sayımlar en yenisinin bölümünü alır; üç sayım zincirlenirse hepsi */
export function ayniYerleriBirlestir(bolumler: ReadonlyMap<number, number>, sorular: readonly AyniYer[], ayni: ToplamaGirdisi["ayni"]): Map<number, number> {
  const ciftler = sorular.filter((x) => bolumler.has(x.yeni) && ayni.some(([e, y, cevap]) => e === x.eski && y === x.yeni && cevap === "ayni")).map((x) => [x.eski, x.yeni] as const);
  const hepsi = [...ciftler, ...adiAyniCiftler([...bolumler])];
  return new Map([...bolumler].map(([id, bolum]) => [id, bolumler.get(ayniYerinSonu(id, hepsi)) ?? bolum]));
}

// ---------------------------------------------------------------- Bir ürünün hesabı

/** Yerin bir sayımı, hesabın gözüyle */
export interface ToplamaSayimi {
  id: number;
  tur: "duz" | "bolumlu" | "bolum" | "toplama";
  kapsam: "tam" | "kategori";
  /** Kategori sayımının ürünleri */
  kapsamUrunler?: ReadonlySet<number>;
  /** Sayılmayanlar sıfırlandı */
  sifirla: boolean;
  uygulandi: number | null;
  /** Kasanın farkı yanıtladığı an */
  yanit: number;
  /** İlk okutma ve bitiş */
  bas: number;
  bitti: number;
  /** Seçildi: bu bölüm oldu */
  secilen?: number;
  /** Bölüm sayımının hesaba giren bölümleri */
  giren?: readonly number[];
}

/** Ürünün bir sayımdaki satırı */
export interface ToplamaSatiri {
  sayilan: number;
  ilk: number | null;
  sayilmadi: boolean;
  kasadaYok: boolean;
  ret: boolean;
  uygulanmadi: string | null;
  /** Kasanın o anda beklediği */
  beklenen: number | null;
  fark: number | null;
  hareket: boolean;
  hesap?: BolumHesabi | null;
  /** Onaylayanın bu sayımdan önce saydığı, sayımdan sonra tamamlanmış belgeler: kasanın beklediğine katılmışlardır */
  once?: readonly number[];
  /** Kasanın tanımadığı ürünün bu sayımdan önce çıktığı varsayılan malı (eksi): kasanın defterinde o kadar eksiktir */
  cikmisti?: number;
  /** Bölümlü okutmaları */
  adli?: readonly (readonly [bolumId: number, adet: number])[];
}

/** Yere giren (artı) ya da yerden çıkan mal belgesi */
export interface ToplamaMali {
  belge: number;
  an: number;
  uygulandi: number;
  n: number;
  /** Düzeltme fişi: sayımda eksik kalanın yerine girilmiş olabilir, kişiye sorulur */
  duzeltme: boolean;
}

export type ToplanmamaNedeni = "barkod" | "kasada_yok" | "karisti" | "adetsiz" | "ortak" | "gecerli" | "sira" | "depo_bolumu" | "eksi" | "onceki";
export type SupheNedeni = "satis" | "cikis" | "mal" | "sayarken" | "sayimda_mal" | "ayni_yer";

export interface ToplananUrun {
  urunId: number;
  durum: YerDurumu;
  /** Stoğa yazılacak değişim ve olabilecek en çoğu */
  fark: number;
  enCok: number;
  emin: boolean;
  /** Emin değilse nedenleri */
  nedenler: SupheNedeni[];
  /** Son sayımın anı: ondan sonraki mal belgeleri satırın penceresidir */
  son: number;
  /** Bölümlerdeki adedi veren seçilen sayımlar */
  kaynak: number[];
  /** Aynı yerin yeni sayımında bulunmadı, eskisindeki adedi kaldı */
  ayniYer?: { yeni: number; eski: number };
}

const yazildi = (r: ToplamaSatiri) => !r.kasadaYok && !r.ret && r.uygulanmadi === null && r.fark !== null;

function bolumSayimininBuldugu(h: BolumHesabi): Bulunan | null {
  if (h.yer) return satirinBulunani({ ...h, yer: h.yer });
  const r = bolumSonucu(h, h.cevap ?? {});
  return r.durum === "tamam" ? { sayilan: r.sonra, ...(h.icinde ? { icinde: h.icinde } : {}) } : null;
}

const YOK: ReadonlySet<number> = new Set();
/** Verilen pencerede (bas, son] yere giren ve çıkan mal; `yerine`: sayımın yerine girildiği söylenen fişler, giriş sayılmaz */
export function malPenceresi(mallar: readonly ToplamaMali[], bas: number, son: number, yerine: ReadonlySet<number>): { giris: number; cikis: number; duzeltme: number } {
  const p = { giris: 0, cikis: 0, duzeltme: 0 };
  for (const m of mallar) {
    if (m.an <= bas || m.an > son) continue;
    if (m.n < 0) p.cikis -= m.n;
    else if (yerine.has(m.belge)) p.duzeltme += m.n;
    else p.giris += m.n;
  }
  return p;
}

/** Seçilmeyen sayım bu ürünün toplamını yazdı: geçerli mi yoksa yanlış mıydı, kişi söyler. Bölümlerini kendi söyleyen sayım sorulmaz */
export function secilmeyenTutar(x: ToplamaSayimi, r: ToplamaSatiri): boolean {
  if (x.uygulandi === null || x.secilen !== undefined || (x.tur !== "duz" && x.tur !== "bolumlu") || r.beklenen === null) return false;
  if (r.sayilmadi) return x.tur === "duz" && x.sifirla && !r.kasadaYok && !r.ret && r.uygulanmadi === null;
  return yazildi(r) && !(x.tur === "bolumlu" && r.adli?.length);
}

/**
 * Ürünün yerdeki bütün sayımlarından toplaması. `sayimlar` belge sırasıyla; `ilk`: seçilenlerin ilki. Hiçbir seçilen sayımda
 * bulunmadıysa null: stoğu değişmez.
 *
 * Seçilen sayımın kapsamında olup okutulmayan ürünün o bölümdeki adedi 0'dır: yer gezildi, ürün orada yoktu. Kasa beklediği her
 * okutulmayanı bildirir; satırı yoksa beklediği 0'dı
 */
export function urunuTopla(
  urunId: number,
  g: {
    sayimlar: readonly ToplamaSayimi[];
    satirlar: ReadonlyMap<number, ToplamaSatiri>;
    mallar: readonly ToplamaMali[];
    yerine: ReadonlySet<number>;
    yoksay: ReadonlySet<number>;
    ilk: number;
    /** Ürünün malı varken arşivlenen bölümler, an sırasıyla */
    arsivler?: readonly ArsivOlayi[];
  },
): ToplananUrun | { neden: ToplanmamaNedeni; belge?: number } | null {
  type Olay = Pick<SayimOlayi, "an" | "beklenen" | "fark" | "bulunan" | "secili" | "supheli" | "yerlesim"> & { kasadaYok?: true };
  const olaylar: Olay[] = [];
  /** Seçilen sayımların bölümde bulduğu, hâlâ geçerli adet: bölüm → sayım */
  const tutan = new Map<number, number>();
  const nedenler = new Set<SupheNedeni>();
  let ayniYer: (NonNullable<ToplananUrun["ayniYer"]> & { bolum: number }) | undefined;
  /** Kasa önceki toplamada bu ürünü tanımadı ve sonra da tanıdığı görülmedi */
  let taninmadi = false;
  const arsivler = g.arsivler ?? [];
  let arsiv = 0;

  for (const x of g.sayimlar) {
    const r = g.satirlar.get(x.id);
    // Arşivlenen bölüm boşalmıştır; "aynı yer" kuşkusu yine de sürer
    for (; arsivler[arsiv]?.[1] < ((!r?.sayilmadi && r?.ilk) || x.bitti); arsiv++) if (ayniYer?.bolum !== arsivler[arsiv][0]) tutan.delete(arsivler[arsiv][0]);
    if (r) taninmadi = r.kasadaYok ? taninmadi || x.tur === "toplama" : taninmadi && r.beklenen === null;
    if (x.secilen !== undefined) {
      const bolum = x.secilen;
      const mallar = r?.once ? g.mallar.filter((m) => !r.once!.includes(m.belge)) : g.mallar;
      if (r && !r.sayilmadi) {
        if (r.ret || r.uygulanmadi === "hizmet" || (!r.kasadaYok && r.beklenen === null)) return { neden: "kasada_yok" };
        if (!r.kasadaYok && r.fark === null) return { neden: "karisti" };
        const an = r.ilk ?? x.bitti;
        const sayimda = mallar.some((m) => m.an > x.bas && m.an <= x.bitti);
        // Kasanın yanıtı, sayımdan önceki bu belgeyi henüz bilmiyordu
        const gec = mallar.some((m) => m.an <= an && m.uygulandi > (x.uygulandi ?? x.yanit));
        if (r.hareket) nedenler.add("sayarken");
        if (sayimda || gec) nedenler.add("sayimda_mal");
        olaylar.push({
          an,
          beklenen: r.kasadaYok ? (r.cikmisti ?? 0) : r.beklenen!,
          fark: x.uygulandi !== null && yazildi(r) ? r.fark! : 0,
          bulunan: { sayilan: [[bolum, r.sayilan]] },
          secili: true,
          ...(r.hareket || sayimda || gec ? { supheli: true as const } : {}),
          ...(r.kasadaYok ? { kasadaYok: true as const } : {}),
        });
        if (r.sayilan > 0) tutan.set(bolum, x.id);
        else tutan.delete(bolum);
        continue;
      }
      if (!r && x.kapsam === "kategori" && !x.kapsamUrunler?.has(urunId)) continue;
      const sifirlandi = !!r && x.uygulandi !== null && x.sifirla && r.uygulanmadi === null && !r.kasadaYok && !r.ret;
      const eski = tutan.get(bolum);
      const kalir = eski !== undefined && !sifirlandi;
      if (kalir) ayniYer = { yeni: x.id, eski, bolum };
      const sayimda = mallar.some((m) => m.an > x.bas && m.an <= x.bitti);
      if (sayimda) nedenler.add("sayimda_mal");
      const beklenen = r?.beklenen ?? 0;
      olaylar.push({ an: x.bitti, beklenen, fark: sifirlandi ? (r!.fark ?? 0 - beklenen) : 0, bulunan: kalir ? null : { sayilan: [[bolum, 0]] }, secili: true, ...(sayimda ? { supheli: true as const } : {}) });
      if (!kalir) tutan.delete(bolum);
      continue;
    }
    if (x.uygulandi === null) continue;
    if (x.tur === "bolum") {
      // Aynı bölüm sonradan sayıldı, ürün orada bulunmadı; satırı ürünü o bölümde aramadı
      const bolum = x.giren?.find((id) => tutan.has(id) && !r?.hesap?.bolumler.some((y) => y.id === id));
      if (bolum !== undefined) ayniYer = { yeni: x.id, eski: tutan.get(bolum)!, bolum };
    }
    if (!r) continue;
    if (x.id > g.ilk && !g.yoksay.has(x.id) && secilmeyenTutar(x, r)) return { neden: "gecerli", belge: x.id };
    if (x.tur === "bolumlu" && (r.sayilmadi ? x.sifirla : r.adli?.length)) tutan.clear();
    if (r.sayilmadi) {
      if (!x.sifirla || r.kasadaYok || r.ret || r.uygulanmadi !== null || r.beklenen === null) continue;
      olaylar.push({ an: x.bitti, beklenen: r.beklenen, fark: r.fark ?? 0 - r.beklenen, bulunan: null, ...(x.tur === "bolumlu" ? { yerlesim: [] } : {}) });
      continue;
    }
    if (!yazildi(r) || r.beklenen === null) continue;
    const an = r.ilk ?? x.bitti;
    const olay = { an, beklenen: r.beklenen, fark: r.fark! };
    if (x.tur === "toplama") olaylar.push({ ...olay, bulunan: null });
    else if (x.tur === "bolum") {
      const bulunan = r.hesap ? bolumSayimininBuldugu(r.hesap) : null;
      olaylar.push({ ...olay, bulunan });
      for (const [id] of bulunan?.sayilan ?? []) tutan.delete(id);
    } else if (x.tur === "bolumlu" && r.adli?.length) olaylar.push({ ...olay, bulunan: null, yerlesim: r.adli.map(([id, n]) => [id, n]) });
    else olaylar.push({ ...olay, bulunan: null });
  }

  if (!olaylar.some((o) => o.secili)) return null;
  if (taninmadi) return { neden: "kasada_yok" };
  if (olaylar.some((o, i) => i > 0 && o.an < olaylar[i - 1].an)) return olaylar.some((o) => o.bulunan?.sayilan.some((x) => x[1] > 0)) ? { neden: "sira" } : null;

  const ilkSecili = olaylar.findIndex((o) => o.secili);
  const tam = olaylar.map((o, i): SayimOlayi => {
    const p = i ? malPenceresi(g.mallar, olaylar[i - 1].an, o.an, i > ilkSecili ? g.yerine : YOK) : { giris: 0, cikis: 0, duzeltme: 0 };
    const { duzeltme } = malPenceresi(g.mallar, o.an, Infinity, g.yerine);
    return { ...o, ...p, ...(duzeltme ? { sonradan: duzeltme } : {}) };
  });
  for (const [i, o] of olaylar.entries()) {
    if (!o.kasadaYok) continue;
    const sonra = tam[i + 1];
    // Ürün sonradan kasaya geldiyse o günkü stoğu 0'dı; arada başka hareketi varsa ya da hiç gelmediyse bilinmez
    if (!sonra || (!olaylar[i + 1].kasadaYok && sonra.beklenen - sonra.duzeltme - sonra.giris + sonra.cikis !== o.beklenen)) return { neden: "kasada_yok" };
  }
  const son = olaylar.at(-1)!.an;
  const h = toplamaHesabi(tam, malPenceresi(g.mallar, son, Infinity, g.yerine).duzeltme, arsivler);
  if (!h) return null;
  // O bölüm sonradan yeniden bulunduysa eski adet artık geçerli değildir
  if (ayniYer && tutan.get(ayniYer.bolum) !== ayniYer.eski) ayniYer = undefined;
  if (ayniYer) nedenler.add("ayni_yer");
  const emin = h.emin && !ayniYer;
  if (h.fark !== h.enCok) {
    for (let i = ilkSecili + 1; i < tam.length; i++) {
      const [once, o] = [tam[i - 1], tam[i]];
      const kasa = o.beklenen - o.duzeltme - once.beklenen - once.fark - o.giris + o.cikis;
      if (kasa < 0) nedenler.add("satis");
      if (o.cikis > 0) nedenler.add("cikis");
      if (kasa > 0 || o.giris > 0) nedenler.add("mal");
    }
    // Arada kasanın gördüğü hareket yoksa artış, sonradan belgelenen mal olabilir
    if (!nedenler.size) nedenler.add("mal");
  }
  return { urunId, durum: h.durum, fark: h.fark, enCok: enCogu(h.fark, h.enCok, nedenler), emin, nedenler: emin ? [] : [...nedenler], son, kaynak: [...tutan].flatMap(([bolum, belge]) => (h.durum.bolumler.some((y) => y[0] === bolum) ? [belge] : [])), ...(ayniYer ? { ayniYer: { yeni: ayniYer.yeni, eski: ayniYer.eski } } : {}) };
}

/** Sayım sürerken giren ya da çıkan malın sayılıp sayılmadığı bilinmez: üst sınır hesaplanamaz, aralık yazılmaz */
const enCogu = (fark: number, enCok: number, nedenler: ReadonlySet<SupheNedeni>) => (nedenler.has("sayimda_mal") ? fark : enCok);

/**
 * Aynı sayım iki türlü hesaplandıysa (hangisinin doğru olduğu bilinmez) azı yazılır, çoğu en çoktur; ürün kesin değildir.
 * `ikinci`: yazılacak olan ikinci hesap
 */
export function azOlani(x: ToplananUrun, y: ToplananUrun, neden: SupheNedeni): { r: ToplananUrun; ikinci: boolean } {
  if (x.fark === y.fark && x.enCok === y.enCok) return { r: x, ikinci: false };
  const ikinci = y.fark < x.fark;
  const az = ikinci ? y : x;
  const nedenler = new Set([...x.nedenler, ...y.nedenler, neden]);
  return { r: { ...az, enCok: enCogu(az.fark, Math.max(x.enCok, y.enCok), nedenler), emin: false, nedenler: [...nedenler] }, ikinci };
}

// ---------------------------------------------------------------- Yazılacak satırlar

/** Yazılacak bir şey var mı: stok ya da bölümlerin kaydı değişiyor */
export function toplamaDegistirir(x: Pick<ToplananUrun, "fark" | "durum">, kayitli: ReadonlyMap<number, number>): boolean {
  if (x.fark !== 0) return true;
  const yeni = new Map(x.durum.bolumler.map(([id, n]) => [id, n]));
  return [...new Set([...yeni.keys(), ...kayitli.keys()])].some((id) => (yeni.get(id) ?? 0) !== (kayitli.get(id) ?? 0));
}

/** Belge sınırına sığanlar: önce stoğu değişenler. `kalan` için bir kez daha toplanır */
export function sigdir<T extends Pick<ToplananUrun, "urunId" | "fark">>(l: readonly T[], enCok = BELGE_SATIR_EN_COK): { giren: T[]; kalan: number } {
  const sirali = [...l].sort((a, b) => Number(a.fark === 0) - Number(b.fark === 0) || a.urunId - b.urunId);
  return { giren: sirali.slice(0, enCok), kalan: Math.max(0, sirali.length - enCok) };
}

/** O günden bu yana arşivlenen bölümlerin malı "henüz bir bölümde sayılmadı" olur; toplam değişmez */
export function arsivdenCikar<T extends Pick<ToplananUrun, "durum">>(x: T, arsiv: ReadonlySet<number>, an: number): T {
  const cikan = x.durum.bolumler.filter(([id]) => arsiv.has(id));
  if (!cikan.length) return x;
  return { ...x, durum: { ...x.durum, bolumler: x.durum.bolumler.filter(([id]) => !arsiv.has(id)), acik: [...x.durum.acik, ...cikan.map(([, n]): [number, number] => [an, n])] } };
}

/**
 * Belgenin satırı: bölümlerin hepsi eski sayımlardan, kasanın T'de beklediği adet yanıtıyla gelir. `kayitli`: bölümlerin bugünkü
 * kaydı; `kimlik`: yeni açılan bölümler
 */
export function belgeSatiri(
  x: Pick<ToplananUrun, "urunId" | "durum" | "enCok">,
  g: { an: number; kayitli: ReadonlyMap<number, number>; giris: number; cikis: number; kimlik: ReadonlyMap<number, number> },
): { urunId: number; sayilan: number; hesap: BolumHesabi } {
  const bolumler = x.durum.bolumler.map(([id, n, an]): [number, number, number] => [g.kimlik.get(id) ?? id, n, an]);
  bolumler.sort((a, b) => a[0] - b[0]);
  const yeni = new Map(bolumler.map(([id, n]) => [id, n]));
  const hesapta: HesapBolumu[] = [...new Set([...yeni.keys(), ...g.kayitli.keys()])]
    .sort((a, b) => a - b)
    .flatMap((id) => {
      const n = yeni.get(id);
      const kayitli = Math.max(0, g.kayitli.get(id) ?? 0);
      return n === undefined && !kayitli ? [] : [{ id, sayilan: n ?? null, ilk: g.an, kayitli, mal: n ?? 0 }];
    });
  return {
    urunId: x.urunId,
    sayilan: bolumler.reduce((a, y) => a + y[1], 0),
    hesap: {
      an: g.an,
      beklenen: null,
      adli: [...g.kayitli.values()].reduce((a, n) => a + n, 0),
      adsiz: false,
      adsizBastan: false,
      belgeToplami: 0,
      bolumler: hesapta,
      oteki: [],
      yer: { durum: { kitap: x.durum.kitap, bolumler, acik: x.durum.acik }, giris: g.giris, cikis: g.cikis, toplama: { enCok: x.enCok } },
    },
  };
}

// ---------------------------------------------------------------- Önizleme

export interface OnizlemeSayilari {
  urun: number;
  artan: number;
  artanAdet: number;
  azalan: number;
  azalanAdet: number;
  ayni: number;
}
export function onizlemeSayilari(l: readonly Pick<ToplananUrun, "fark">[]): OnizlemeSayilari {
  const t: OnizlemeSayilari = { urun: l.length, artan: 0, artanAdet: 0, azalan: 0, azalanAdet: 0, ayni: 0 };
  for (const { fark } of l) {
    if (fark > 0) {
      t.artan++;
      t.artanAdet += fark;
    } else if (fark < 0) {
      t.azalan++;
      t.azalanAdet -= fark;
    } else t.ayni++;
  }
  return t;
}

export type SupheGrubu = "cok" | "tek" | "sayarken" | "ayni_yer";
/**
 * Emin olunmayan ürünün önizlemedeki grubu: birden çok bölümde bulunan açık durur, tek bölümdeki büyük olasılıkla doğrudur. Aralığı
 * hesaplanamayan (sayılırken satılan, taşınan, malı gelen) ürünün en azı ve en çoğu yoktur
 */
export function supheGrubu(x: Pick<ToplananUrun, "emin" | "durum" | "ayniYer" | "fark" | "enCok">): SupheGrubu | null {
  if (x.emin) return null;
  if (x.ayniYer) return "ayni_yer";
  if (x.fark === x.enCok) return "sayarken";
  return x.durum.bolumler.length > 1 ? "cok" : "tek";
}

/** Ekrandaki bir ürünün satırı: bölümler + sonradan çıkan ve gelen = toplam; toplam = bugünkü stok + fark */
export function onizlemeRakamlari(x: Pick<ToplananUrun, "fark" | "enCok" | "durum">, bugun: number | null): { bolumde: number; sonra: number | null; toplam: number | null; enCok: number | null } {
  const bolumde = x.durum.bolumler.reduce((a, y) => a + y[1], 0);
  const toplam = bugun === null ? null : bugun + x.fark;
  return { bolumde, toplam, sonra: toplam === null ? null : toplam - bolumde, enCok: bugun === null ? null : bugun + x.enCok };
}

/**
 * Önizlenen planın özü: seçimler, yanıtlar, okunan belgelerin sürümleri ve yazılacak her rakam. Onayda kilit altında yeniden kurulur;
 * özet tutmazsa hiçbir şey yazılmaz. Bugünkü stok girmez: satış önizlemeyi eskitmez. Yeni bölüm adıyla, kayıtlısı kimliğiyle
 */
export function toplamaOzu(p: {
  yer: number | null;
  secilen: readonly (readonly [belge: number, bolum: number])[];
  yeni: readonly { id: number; ad: string }[];
  cevaplar: ToplamaCevaplari;
  surumler: readonly (readonly [belge: number, surum: number])[];
  urunler: readonly Pick<ToplananUrun, "urunId" | "fark" | "enCok" | "durum">[];
}): string {
  const ad = new Map(p.yeni.map((x) => [x.id, adAnahtari(x.ad)]));
  const bolum = (id: number) => ad.get(id) ?? id;
  const sayi = (l: readonly number[] | undefined) => [...(l ?? [])].sort((a, b) => a - b);
  return JSON.stringify([
    p.yer,
    [...p.secilen].sort((a, b) => a[0] - b[0]).map(([b, x]) => [b, bolum(x)]),
    [sayi(p.cevaplar.yerine), sayi(p.cevaplar.gelen), sayi(p.cevaplar.gecerli), sayi(p.cevaplar.yoksay), [...(p.cevaplar.istisna ?? [])].sort((a, b) => a[0] - b[0] || a[1] - b[1])],
    [...p.surumler].sort((a, b) => a[0] - b[0]),
    [...p.urunler].sort((a, b) => a.urunId - b.urunId).map((x) => [x.urunId, x.fark, x.enCok, x.durum.bolumler.map(([id, n]) => [bolum(id), n]), x.durum.acik.map((y) => y[1])]),
  ]);
}

type FisYaniti = ToplamaGirdisi["fisler"][number];

/** Belgenin sorusundaki ürün: `sayimlar`, sorunun baktığı sayımlar; `sayilan`, onlarda bulunan */
export type SorulanUrun = { urunId: number; sayilan: number; sayimlar: readonly number[] };
/** Yanıtla saklanan hali. "Mal sayılırken burada mıydı" sorusunun yanıtı seçilen sayımlara bağlıdır: onlar değişirse yanıt eskidir */
const sorulanUrun = (x: SorulanUrun): number[] => [x.urunId, x.sayilan, ...x.sayimlar];
const ayniSoru = (x: readonly number[] | undefined, y: readonly number[]) => !!x && x.length === y.length && x.every((n, i) => n === y[i]);
export const sorulanlariKat = (eski: readonly number[][] = [], yeni: readonly SorulanUrun[]): number[][] =>
  [...new Map([...eski, ...yeni.map(sorulanUrun)].map((x) => [x[0], x])).values()].sort((x, y) => x[0] - y[0]);

/** Belgenin yanıtı verilirken böyle sorulmamış ürünler: biri bile varsa belge yeniden sorulur, yanıt ona sessizce geçmez */
export function yeniSorulanlar<T extends SorulanUrun>(y: FisYaniti | undefined, urunler: readonly T[]): T[] {
  if (!y?.[3]) return [];
  const sorulan = new Map(y[3].map((x) => [x[0], x]));
  return urunler.filter((x) => !ayniSoru(sorulan.get(x.urunId), sorulanUrun(x)));
}

/** Belgede kayıtlı yanıtlar, girdi olarak: sonraki toplama onlarla başlar, onay planı onlarla yeniden kurar */
export function cevaplarinGirdisi(c: ToplamaCevaplari = {}): Pick<ToplamaGirdisi, "ayni" | "fisler" | "secilmeyen"> {
  const fis = (yanit: "yerine" | "gelen") => (belge: number): FisYaniti => [
    belge,
    yanit,
    (c.istisna ?? []).flatMap(([b, urunId]) => (b === belge ? [urunId] : [])),
    (c.sorulan?.find(([b]) => b === belge)?.slice(1) ?? []) as number[][],
  ];
  return {
    ayni: (c.ayri ?? []).map(([x, y]) => [x, y, "ayri"]),
    fisler: [...(c.yerine ?? []).map(fis("yerine")), ...(c.gelen ?? []).map(fis("gelen"))],
    secilmeyen: [...(c.gecerli ?? []).map((x): [number, "gecerli"] => [x, "gecerli"]), ...(c.yoksay ?? []).map((x): [number, "yoksay"] => [x, "yoksay"])],
  };
}

// ---------------------------------------------------------------- Ekranın seçimi

/** Sayımın listeden seçilen bölümü: kayıtlıysa kimliği (adı sonradan değişse de odur), toplanırken açılacaksa adı */
export type SecilenBolum = number | string;
const bolumAnahtari = (b: SecilenBolum) => (typeof b === "number" ? b : adAnahtari(b));

/** Ekranda seçili olan: işaretler, bölümler ve verilmiş yanıtlar. İşareti kalkan sayımın bölümü ve yanıtı durur, yeniden işaretlenince geri gelir */
export interface EkranSecimi {
  secilen: readonly number[];
  bolumler: Readonly<Record<number, SecilenBolum>>;
  ayni: ToplamaGirdisi["ayni"];
  fisler: ToplamaGirdisi["fisler"];
  secilmeyen: ToplamaGirdisi["secilmeyen"];
}

/** `sonSayim`: bölümün son bölüm sayımı. Eski sayıma o bölüm seçilirse ikisi aynı yerdir, hesapta yenisi geçerlidir */
export interface ToplamaBolumu extends NumaraliBolum {
  sonSayim?: number;
}

/** Seçim listesinin okuduğu: sayımların hazır gelen adları (seçilemeyende boş) ve yerin bölümleri */
interface BolumEkrani {
  sayimlar: readonly { id: number; ad: string }[];
  adlar: readonly ToplamaBolumu[];
}

/** Sıradaki numara: yerin verilmiş numaralarını, sayımların hazır gelenlerini (işaretsizler de) ve bu ekranda eklenenleri atlar */
function siradakiBolum(s: Pick<EkranSecimi, "bolumler">, e: BolumEkrani, dil: string): string {
  const adlar = [...e.sayimlar.map((x) => x.ad), ...Object.values(s.bolumler)].flatMap((ad) => (typeof ad === "string" ? [{ ad }] : []));
  return numaraliBolum(dil, siradakiNumaralar(1, taninanNumaralar([...e.adlar, ...adlar]))[0]);
}

/**
 * Seçim, sayfanın bugünkü verisiyle. Adıyla duran bölüm bu arada kaydedildiyse: sunucu onu bu sayıma hazır getiriyorsa (aynı sayımlar
 * başka ekrandan toplandı) kimliğini alır; öbür ekran sayımların bölümlerini değiştirdiyse sayım orada verileni alır, ikinci takım
 * açılmaz. Yoksa bölüm başka yerindir ve sayım sıradaki numaraya geçer (aynı yer denen sayımlar birlikte): o bölümde sayılanla
 * birbirinin yerine geçmez. Yeni gelen sayım hazır adını, onu bu ekranda başka sayım aldıysa sıradaki numarayı alır
 */
export function bolumleriTazele(s: EkranSecimi, e: BolumEkrani, dil: string): EkranSecimi {
  const coz = (b: SecilenBolum): SecilenBolum => {
    const k = typeof b === "string" ? adinBolumu(b, e.adlar) : null;
    return k?.durum === "var" || k?.durum === "arsiv" ? k.bolum.id : b;
  };
  const hazir = new Map(e.sayimlar.flatMap((x) => (x.ad ? [[x.id, coz(x.ad)] as const] : [])));
  const secilenler = Object.entries(s.bolumler).map(([id, b]) => ({ id: Number(id), b, simdi: coz(b) }));
  const bolumler: Record<number, SecilenBolum> = Object.fromEntries(secilenler.flatMap((x) => (x.simdi === x.b ? [[x.id, x.b]] : [])));
  const kaydedilen = secilenler.filter((x) => x.simdi !== x.b);
  for (const simdi of new Set(kaydedilen.map((x) => x.simdi))) {
    const l = kaydedilen.filter((x) => x.simdi === simdi);
    const oradaki = l.length === 1 && [...hazir.values()].includes(simdi) ? hazir.get(l[0].id) : undefined;
    const yeni = l.some((x) => hazir.get(x.id) === simdi) ? simdi : typeof oradaki === "number" ? oradaki : siradakiBolum({ bolumler }, e, dil);
    for (const x of l) bolumler[x.id] = yeni;
  }
  for (const [id, b] of hazir) {
    if (id in bolumler) continue;
    const alindi = typeof b === "string" && Object.values(bolumler).some((y) => bolumAnahtari(y) === bolumAnahtari(b));
    bolumler[id] = alindi ? siradakiBolum({ bolumler }, e, dil) : b;
  }
  return { ...s, bolumler };
}

export const ilkSecim = (e: { sayimlar: readonly { id: number; isaretli: boolean; ad: string }[]; adlar: BolumEkrani["adlar"]; baslangic: Pick<ToplamaGirdisi, "ayni" | "fisler" | "secilmeyen"> }, dil: string): EkranSecimi =>
  bolumleriTazele({ secilen: e.sayimlar.filter((x) => x.isaretli).map((x) => x.id), bolumler: {}, ...e.baslangic }, e, dil);

/** Sayımın yeni bölümünün, bu arada başka yer için açıldığından bırakılan numarası (`bolumleriTazele`); seçime dokununca biter */
export function birakilanNumara(onceki: EkranSecimi, simdi: EkranSecimi, belge: number): string | null {
  const [a, b] = [onceki.bolumler[belge], simdi.bolumler[belge]];
  return typeof a === "string" && typeof b === "string" && a !== b ? a : null;
}

export interface BolumSecenegi {
  /** Kayıtlı bölümün kimliği; toplanırken açılacaksa eksi sırası */
  id: number;
  ad: string;
  /** Bu bölümün sayımları, eskiden yeniye: seçmiş işaretli sayımlar ve son bölüm sayımı */
  sayimlar: number[];
}
/**
 * Sayımın bölüm listesi, ada göre: yerin bölümleri, işaretli sayımların hazır gelen ve seçilmiş bölümleri (arşivdeki yalnız öyleyse) ve
 * sıradaki numarayla `yeni`
 */
export function bolumSecenekleri(s: EkranSecimi, e: BolumEkrani, dil: string): { bolumler: BolumSecenegi[]; yeni: string } {
  const adOf = new Map(e.adlar.map((x) => [x.id, x.ad]));
  const out = new Map<SecilenBolum, BolumSecenegi>();
  let sira = 0;
  const ekle = (b: SecilenBolum | undefined, belge?: number) => {
    if (b === undefined) return;
    const k = bolumAnahtari(b);
    const x = out.get(k) ?? { ...(typeof b === "number" ? { id: b, ad: adOf.get(b) ?? "" } : { id: --sira, ad: b }), sayimlar: [] };
    if (belge !== undefined) x.sayimlar.push(belge);
    out.set(k, x);
  };
  const hazir = bolumleriTazele({ ...s, bolumler: {} }, e, dil).bolumler;
  for (const x of e.adlar) if (!x.arsiv) ekle(x.id, x.sonSayim);
  for (const id of s.secilen) {
    ekle(hazir[id]);
    ekle(s.bolumler[id]);
    ekle(s.bolumler[yerininSayimlari(s, id).at(-1)!], id);
  }
  for (const x of out.values()) x.sayimlar.sort((a, b) => a - b);
  return { bolumler: bolumleriSirala([...out.values()], dil), yeni: siradakiBolum(s, e, dil) };
}

export const ekranGirdisi = (s: EkranSecimi): ToplamaGirdisi => ({
  secilen: [...s.secilen]
    .sort((a, b) => a - b)
    .map((belge) => {
      const b = s.bolumler[belge] ?? "";
      return typeof b === "number" ? { belge, bolum: b } : { belge, ad: b };
    }),
  ayni: s.ayni,
  fisler: s.fisler,
  secilmeyen: s.secilmeyen,
});

export type EkranYaniti =
  | { soru: "ayni"; eski: number; yeni: number; yanit: "ayni" | "ayri" }
  /** `urunler`: sorulanlar */
  | { soru: "fis"; belge: number; yanit: "yerine" | "gelen"; urunler: readonly SorulanUrun[] }
  /** Yanıtlanmış belgede ürünün yanıtı belgeninkinden ayrılır ya da ona döner */
  | { soru: "fisUrunu"; belge: number; urun: number }
  | { soru: "secilmeyen"; belge: number; yanit: "gecerli" | "yoksay" };

export function yanitla(s: EkranSecimi, y: EkranYaniti): EkranSecimi {
  if (y.soru === "ayni") return { ...s, ayni: [...s.ayni.filter((x) => x[0] !== y.eski || x[1] !== y.yeni), [y.eski, y.yeni, y.yanit]] };
  if (y.soru === "fis") {
    // Aynı yanıt yeniden verildiyse (listeye ürün girdi) işaretler durur; sorusu değişen ürününki kalkar
    const eski = s.fisler.find((x) => x[0] === y.belge && x[1] === y.yanit);
    const degisen = new Set(yeniSorulanlar(eski, y.urunler).map((x) => x.urunId));
    return { ...s, fisler: [...s.fisler.filter((x) => x[0] !== y.belge), [y.belge, y.yanit, (eski?.[2] ?? []).filter((u) => !degisen.has(u)), sorulanlariKat(eski?.[3], y.urunler)]] };
  }
  if (y.soru === "fisUrunu") {
    const degistir = (l: readonly number[]) => (l.includes(y.urun) ? l.filter((u) => u !== y.urun) : [...l, y.urun].sort((a, b) => a - b));
    return { ...s, fisler: s.fisler.map((x): FisYaniti => (x[0] !== y.belge ? x : x[3] ? [x[0], x[1], degistir(x[2] ?? []), x[3]] : [x[0], x[1], degistir(x[2] ?? [])])) };
  }
  return { ...s, secilmeyen: [...s.secilmeyen.filter((x) => x[0] !== y.belge), [y.belge, y.yanit]] };
}

/**
 * Bölümü listeden seçilince. Bölümü aynı olan ya da onu daha yeni bir sayıma bağlayan "aynı yer" yanıtı kalkar, yoksa seçim o sayımın
 * bölümüne geri dönerdi; gerekirse yeniden sorulur. Bölümü ayrı duran eskisi yenisini izlemeyi sürdürür. Seçilen bölüm başka bir
 * kapalı satırın altında saklıysa o satır göründüğü bölümde kalır: saklı bölüm iki yeri birbirine bağlamaz
 */
export function bolumSec(s: EkranSecimi, belge: number, b: SecilenBolum): EkranSecimi {
  const kalan = s.secilen.filter((x) => x !== belge);
  /** Bu sayım olmasa `id`nin yerinin en yenisi (işaretsizse işaretlenince) */
  const sonu = (id: number) => yerininSayimlari({ ...s, secilen: kalan.includes(id) ? kalan : [...kalan, id] }, id).at(-1)!;
  const sakli = Object.keys(s.bolumler).map(Number).filter((id) => id !== belge && yerAnahtari(s, id) === bolumAnahtari(b));
  const kalir = ([eski, yeni, yanit]: EkranSecimi["ayni"][number]) => yanit === "ayri" || (eski !== belge && (yeni !== belge || (yerAnahtari(s, eski) !== yerAnahtari(s, belge) && sonu(eski) < belge)));
  return { ...s, ayni: s.ayni.filter(kalir), bolumler: { ...s.bolumler, ...Object.fromEntries(sakli.map((id) => [id, s.bolumler[sonu(id)]])), [belge]: b } };
}

const yerAnahtari = (s: EkranSecimi, id: number) => bolumAnahtari(s.bolumler[id] ?? "") || `#${id}`;
/** Sayımla aynı yer denen (aynı bölüm seçilen ya da soruya öyle yanıtlanan) işaretli sayımlar, kendisiyle, eskiden yeniye */
function yerininSayimlari(s: EkranSecimi, belge: number): number[] {
  const ciftler = s.ayni.flatMap(([a, b, yanit]) => (yanit === "ayni" && s.secilen.includes(a) && s.secilen.includes(b) ? [[a, b] as const] : []));
  return [...ayniYerinSayimlari(belge, [...ciftler, ...adiAyniCiftler(s.secilen.map((id) => [id, yerAnahtari(s, id)] as const))])].sort((a, b) => a - b);
}

export interface AyniYerdekiler {
  /** Eskiden yeniye, kendisiyle; bölümün son bölüm sayımı da */
  sayimlar: number[];
  /** En yenisi: bulduğu adetler geçerlidir */
  gecerli: number;
  /** Sorunun yanıtıyla bağlandı, bölümü işaretlilerin en yenisininkidir: kendi seçimi kapalıdır, yanıt değişince geri gelir */
  kilitli: boolean;
}
/** Aynı yer iki kez sayıldıysa (iki sayıma aynı bölüm seçildi, soruya öyle yanıtlandı ya da bölüm ayrıca sayıldı) o sayımlar; yoksa null */
export function ayniYer(s: EkranSecimi, belge: number, bolumler: readonly ToplamaBolumu[]): AyniYerdekiler | null {
  const isaretliler = yerininSayimlari(s, belge);
  const yenisi = isaretliler.at(-1)!;
  const bolum = s.bolumler[yenisi];
  const sonSayim = typeof bolum === "number" ? bolumler.find((x) => x.id === bolum)?.sonSayim : undefined;
  const sayimlar = sonSayim === undefined ? isaretliler : [...isaretliler, sonSayim].sort((a, b) => a - b);
  return sayimlar.length > 1 ? { sayimlar, gecerli: sayimlar.at(-1)!, kilitli: yerAnahtari(s, yenisi) !== yerAnahtari(s, belge) } : null;
}
