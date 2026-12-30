/**
 * Depo bölümlerinin saf kuralları (docs/MAGAZA-STOK.md › Depo bölümleri): bölüm adının kuralı ve kayıt şeması, adların sırası,
 * belgenin okutmalarının hangi depoyu anlattığı, uygulanan belgenin bölümlere etkisi, deponun miktarının bölümlere dağılımı,
 * stok özetinin bölüm süzgecinin adresi ve bölümler arası taşıma (şeması, hareketleri, adresi, cihazda bekleyen kaydı).
 *
 * Deponun toplamının tek kaynağı kasadır; bölümler onu yalnız ayırır. "Bölümsüz" saklanmaz: deponun miktarı − bölümlerin toplamı,
 * eksi de olabilir. Adlı bölüm hiçbir zaman eksiye düşmez. Bu yüzden bölümler + Bölümsüz her an deponun miktarına eşittir.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de içe aktarır. Veri katmanı src/server/perakende/depo-bolumu.ts;
 * metinler src/lib/perakende/depo-bolumu-metin.ts; tests/depo-bolumu.test.ts sınar.
 */

import { z } from "zod";

import { barkodDenkleri } from "../gs1";
import { foldListName } from "../named-list";
import { magazaHata } from "./hata-metin";
import { DEPO_YOK, depoAdlariAyni } from "./ic-depo";
import { aramaMetni, barkodYaz, denetimKarakteriVar, KATEGORI_AYRACI, metinYaz, urunKoduYaz, type UrunNiteligi } from "./katalog";

// ---------------------------------------------------------------- Sınırlar ve cümleler

/** Bir yerde (iç depo ya da Mağaza) en çok bölüm (arşivdekiler dahil) */
export const BOLUM_SAYISI_EN_COK = 200;
export const BOLUM_AD_EN_COK = 40;
/** Bölüme verilemeyen adlar: hiçbir bölümde olmayan stoğun iki dildeki adı */
export const AYRILMIS_BOLUM_ADLARI = ["Bölümsüz", "Bolumsuz", "No section"] as const;
/** Seçicinin üstünde duran son kullanılanlar */
export const SON_BOLUM_EN_COK = 3;
/** Cihazda şube başına saklanan son kullanılanlar (başka depoların bölümleri de girer) */
export const SON_BOLUM_SAKLANAN = 12;

const h = magazaHata.tr.depoBolumu;
export const BOLUM_YOK = h.yok;
export const BOLUM_ARSIVDE = h.arsivde;
export const BOLUM_AD_VAR = h.adVar;
export const BOLUM_AD_VAR_MAGAZA = h.adVarMagaza;
/** Numara bir kez verilir: bölümün adı değişse de onundur (./bolum-numarasi.ts) */
export const BOLUM_NUMARA_VAR = h.numaraVar;
/** Sayım açarken seçilen yeni bölüm form açıkken eklendi */
export const BOLUM_BU_ARADA = h.buArada;
export const BOLUM_AD_BARKOD = h.barkod;
export const BOLUM_AD_AYRILMIS = h.adAyrilmis;
export const BOLUM_AD_BOS = h.adBos;
export const BOLUM_AD_UZUN = h.adUzun(BOLUM_AD_EN_COK);
export const BOLUM_YAZDIRILAMAZ = h.yazdirilamaz;
export const BOLUM_COK = h.cok(BOLUM_SAYISI_EN_COK);
export const BOLUM_COK_MAGAZA = h.cokMagaza(BOLUM_SAYISI_EN_COK);
/** `bolumAdiKarari`'nın (./bolum-adi.ts) nedeni → cümle */
export const BOLUM_ADI_HATASI = { bos: BOLUM_AD_BOS, uzun: BOLUM_AD_UZUN, ayrilmis: BOLUM_AD_AYRILMIS, karakter: BOLUM_YAZDIRILAMAZ, barkod: BOLUM_AD_BARKOD } as const;
export const BOLUM_DOLU = h.dolu;
export const BOLUM_ACIK_BELGE = h.acikBelge;
export const BOLUM_YETKI_YOK = h.yetkiYok;
export const BOLUM_AYNI = h.ayni;
export const BOLUM_SAYIMDA = h.sayimda;
/** Bölüm sayımı açıkken sayılan bir bölüme ya da Bölümsüz'e dokunan taşıma */
export const BOLUM_SAYIMDA_BOLUM = h.bolumSayimda;
export const BOLUM_SAYILDI = h.bolumSayildi;
export const BOLUM_ISLEM_FARKLI = h.islemFarkli;
export const BOLUM_DAGILIM_YOK = h.dagilimYok;
export const bolumYetmiyor = h.yetmiyor;
export const bolumDuzeltmeBitti = h.duzeltmeBitti;
export const bolumDuzeltmeAz = h.duzeltmeAz;
export const bolumKasaBekliyor = h.kasaBekliyor;

// ---------------------------------------------------------------- Ad ve sıra

/** Ad "Bölümsüz" için ayrılmış mı (büyük-küçük harf ayrımsız) */
export function ayrilmisBolumAdiMi(ad: string): boolean {
  return AYRILMIS_BOLUM_ADLARI.some((x) => depoAdlariAyni(x, ad));
}

const siralayicilar = new Map<string, Intl.Collator>();
function siralayici(dil: string | null | undefined): Intl.Collator {
  const d = dil === "en" ? "en" : "tr";
  let c = siralayicilar.get(d);
  if (!c) siralayicilar.set(d, (c = new Intl.Collator(d, { numeric: true, sensitivity: "base" })));
  return c;
}

/** Bölümler ada göre, sayılar sayı olarak (Raf A2, Raf A10'dan önce); şubenin dilinde. Aynı adda kimliğe göre */
export function bolumleriSirala<T extends { id: number; ad: string }>(liste: readonly T[], dil: string | null | undefined): T[] {
  const c = siralayici(dil);
  return [...liste].sort((a, b) => c.compare(a.ad, b.ad) || a.id - b.id);
}

/** Seçicinin sırası: son kullanılanlar (en yenisi önce, en çok üç) üstte, ötekiler verilen sırada */
export function sonBolumlerUste<T extends { id: number }>(liste: readonly T[], sonlar: readonly number[]): { sonlar: T[]; oteki: T[] } {
  const ust: T[] = [];
  for (const id of sonlar) {
    const x = liste.find((b) => b.id === id);
    if (x && !ust.includes(x)) ust.push(x);
    if (ust.length >= SON_BOLUM_EN_COK) break;
  }
  return { sonlar: ust, oteki: liste.filter((b) => !ust.includes(b)) };
}

/** Bölüm sayfasında kaydedilemeyen ad ve nedeni */
export interface EklenemeyenBolum {
  ad: string;
  metin: string;
}

/** Yeniden denenen ya da eklenen ad listeden çıkar, ötekiler kalır: kaybolmaz. Adsız satır (boş kutuyla Enter) her denemede çıkar */
export function eklenemeyenlerdenCikar(liste: readonly EklenemeyenBolum[], ad: string): EklenemeyenBolum[] {
  return liste.filter((x) => x.ad && !depoAdlariAyni(x.ad, metinYaz(ad)));
}

/** Son kullanılanlara ekle: başa gelir */
export function sonBolumEkle(sonlar: readonly number[], id: number): number[] {
  return [id, ...sonlar.filter((x) => x !== id)].slice(0, SON_BOLUM_SAKLANAN);
}

// ---------------------------------------------------------------- Şemalar

export function bolumKimligiMi(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 2_147_483_647;
}

const kimlik = z.custom<number>(bolumKimligiMi, { message: BOLUM_YOK });

/** Bölüm kaydı: `id` yoksa yeni. Bilinmeyen alan reddedilir */
export const bolumKaydetSemasi = z
  .object(
    {
      id: kimlik.optional(),
      ad: z
        .string({ message: BOLUM_AD_BOS })
        .transform(metinYaz)
        .pipe(
          z
            .string()
            .min(1, { message: BOLUM_AD_BOS })
            .max(BOLUM_AD_EN_COK, { message: BOLUM_AD_UZUN })
            .refine((v) => !denetimKarakteriVar(v), { message: BOLUM_YAZDIRILAMAZ })
            .refine((v) => !ayrilmisBolumAdiMi(v), { message: BOLUM_AD_AYRILMIS }),
        ),
    },
    { message: magazaHata.tr.belge.bilgiGecersiz },
  )
  .strict();
export type BolumKaydiGirdisi = z.input<typeof bolumKaydetSemasi>;

/** Bir seferde kimliğiyle bölümü değişen en çok okutma */
export const OKUTMA_KIMLIGI_EN_COK = 10_000;
const okutmaKimligi = z.uuid({ message: BOLUM_YOK }).transform((v) => v.toLowerCase());

/**
 * Belgede hangi okutmaların bölümü değişir: tek okutma, bir bölümde (null: bölümsüz) okutulanlar (istenirse tek ürün) ya da önceki
 * bir değişikliğin döndürdüğü okutmalar (Tamamla'nın yanıtını düzeltmek)
 */
export const okutmaBolumuSemasi = z.union(
  [
    z.object({ okutmaId: okutmaKimligi }).strict(),
    z.object({ okutmaIds: z.array(okutmaKimligi).min(1, { message: BOLUM_YOK }).max(OKUTMA_KIMLIGI_EN_COK, { message: BOLUM_YOK }) }).strict(),
    z.object({ kaynakBolumId: kimlik.nullable(), urunId: kimlik.optional() }).strict(),
  ],
  { message: magazaHata.tr.belge.bilgiGecersiz },
);
export type OkutmaBolumuSecimi = z.input<typeof okutmaBolumuSemasi>;

// ---------------------------------------------------------------- Belge

/**
 * Belgenin okutmalarının anlattığı depo: mal kabul, çıkış ve sayımda belgenin yeri; transferde hedef depo, hedef Mağaza ise
 * kaynak. Null: Mağaza (Mağaza'ya giren ve oradan çıkan mal bölüm söylemez; sayımı için `okutmaYeri`)
 */
export function okutmaDeposu(b: { tur: string; depoId: number | null; hedefDepoId: number | null }): number | null {
  return b.tur === "transfer" ? (b.hedefDepoId ?? b.depoId) : b.depoId;
}

/** Sayımın yeri; `yer` boş: Mağaza. Sayım değilse null */
export function sayimYeri(b: { tur: string; depoId: number | null }): { yer: number | null } | null {
  return b.tur === "sayim" ? { yer: b.depoId } : null;
}

/** Okutmaları bölüm taşıyan belgenin yeri: sayımda sayılan yer (Mağaza da), öbür belgelerde `okutmaDeposu`. Null: bölüm sorulmaz */
export function okutmaYeri(b: { tur: string; depoId: number | null; hedefDepoId: number | null }): { yer: number | null } | null {
  const depo = okutmaDeposu(b);
  return sayimYeri(b) ?? (depo === null ? null : { yer: depo });
}

/** Okuturken yeni bölüm açılabilen belge: sayım (Mağaza da) ve iç depoya mal kabul */
export function yeniBolumAlirMi(b: { tur: string; depoId: number | null }): boolean {
  return b.tur === "sayim" || (b.tur === "mal_kabul" && b.depoId !== null);
}

/** Tamamla'da "Hangi bölümden aldınız?" sorulan belge: depodan stok çıkışı ve depodan Mağaza'ya transfer */
export function bolumdenAliyorMu(b: { tur: string; depoId: number | null; hedefDepoId: number | null }): boolean {
  return b.depoId !== null && (b.tur === "cikis" || (b.tur === "transfer" && b.hedefDepoId === null));
}

/** Belgenin bir canlı okutması (geri alınmamış, geri alma olmayan); bölüm bu deponun bölümü değilse null verilir */
export interface BolumOkutmasi {
  urunId: number;
  adet: number;
  bolumId: number | null;
}

/** Bir bölümün bir üründeki stoğu: şimdi ve ürünün sayım anında (`an` ≤ t). Mal giriş çıkışında `oAn` okunmaz */
export interface BolumStogu {
  bolumId: number;
  urunId: number;
  simdi: number;
  oAn?: number;
  /** Bölümün sonraki hareketlerine göre sayım anında en az kaç adet olduğu (`bitisteKalan`): sonra girip çıkan mal sayılmaz */
  kalan?: number;
}

export interface BolumHareketi {
  bolumId: number;
  urunId: number;
  miktar: number;
  an: Date;
}

export type BolumEtkisi =
  /** Depoya giren: mal kabul, hedef depo */
  | { yon: "giris"; an: Date; urunler: readonly number[]; okutmalar: readonly BolumOkutmasi[] }
  /** Depodan çıkan: stok çıkışı, kaynak depo. `bakiye`: kasanın bildirdiği yeni miktar (bildirmediyse ürün yok) */
  | {
      yon: "cikis";
      an: Date;
      urunler: readonly number[];
      okutmalar: readonly BolumOkutmasi[];
      stok: readonly BolumStogu[];
      bakiye: ReadonlyMap<number, number>;
    }
  /**
   * Depo sayımı: sayılan ürünler (t: satırın ilk okutması) ve "sıfırla" kararıyla sayılmayanlar (t: bitiş anı). `bakiye`: kasanın
   * bildirdiği yeni miktar (bildirmediyse ürün yok). `kalan`: sıfırlanan üründen bitişten sonra belgeyle çıktığı için kasanın düşmediği
   * adet. `dusemeyen`: t'den sonra uygulandığı bildirilmiş çıkışların bu deponun
   * bölümlerinden düşemeyen adedi; bildirimi henüz gelmeyen çıkış girmez, kendi bildirimi düşer
   */
  | {
      yon: "sayim";
      sayilan: readonly { urunId: number; adet: number; t: Date }[];
      sifirlanan: readonly { urunId: number; t: Date; kalan?: number }[];
      okutmalar: readonly BolumOkutmasi[];
      stok: readonly BolumStogu[];
      bakiye?: ReadonlyMap<number, number>;
      dusemeyen?: ReadonlyMap<number, number>;
    };

function urunBolumAdetleri(okutmalar: readonly BolumOkutmasi[]): Map<number, Map<number | null, number>> {
  const out = new Map<number, Map<number | null, number>>();
  for (const o of okutmalar) {
    const m = out.get(o.urunId) ?? new Map<number | null, number>();
    m.set(o.bolumId, (m.get(o.bolumId) ?? 0) + o.adet);
    out.set(o.urunId, m);
  }
  return out;
}

function urunStoklari(stok: readonly BolumStogu[]): Map<number, BolumStogu[]> {
  const out = new Map<number, BolumStogu[]>();
  for (const x of stok) {
    const l = out.get(x.urunId);
    if (l) l.push(x);
    else out.set(x.urunId, [x]);
  }
  return out;
}

/** Bölümün sayımdan sonraki stoğu: sayılan, artı t'den sonraki hareketler; hiçbir zaman eksi değil */
const sayimdanSonra = (x: BolumStogu, sayilan: number): number => Math.max(0, x.simdi + sayilan - (x.oAn ?? 0));

/**
 * Uygulanan belgenin bir depodaki bölümlere etkisi (docs/MAGAZA-STOK.md › Depo bölümleri). Sıfır hareket yazılmaz; hiçbir bölüm
 * eksiye düşmez. Adedi bölüme yazılamayan kısım kendiliğinden Bölümsüz'dedir (deponun miktarı − bölümler)
 */
export function belgeBolumHareketleri(e: BolumEtkisi): BolumHareketi[] {
  const out: BolumHareketi[] = [];
  const yaz = (bolumId: number, urunId: number, miktar: number, an: Date) => {
    if (miktar !== 0) out.push({ bolumId, urunId, miktar, an });
  };
  const adetler = urunBolumAdetleri(e.okutmalar);

  if (e.yon === "giris") {
    for (const urunId of new Set(e.urunler)) {
      for (const [bolumId, n] of adetler.get(urunId) ?? []) if (bolumId !== null && n > 0) yaz(bolumId, urunId, n, e.an);
    }
    return out;
  }

  const stoklar = urunStoklari(e.stok);
  if (e.yon === "cikis") {
    for (const urunId of new Set(e.urunler)) {
      const kalan = new Map((stoklar.get(urunId) ?? []).map((x) => [x.bolumId, x.simdi]));
      const alinan = new Map<number, number>();
      // Bölümü olmayan ve adlı bölümün karşılayamadığı adet
      let acik = 0;
      for (const [bolumId, n] of adetler.get(urunId) ?? []) {
        if (n <= 0) continue;
        const var_ = bolumId === null ? 0 : Math.max(0, kalan.get(bolumId) ?? 0);
        const al = Math.min(n, var_);
        if (bolumId !== null && al > 0) {
          alinan.set(bolumId, al);
          kalan.set(bolumId, var_ - al);
        }
        acik += n - al;
      }
      const bakiye = e.bakiye.get(urunId);
      if (acik > 0 && bakiye !== undefined) {
        const bolumsuz = [...kalan.values()].reduce((m, q) => m - q, bakiye);
        const dolu = [...kalan].filter(([, q]) => q > 0);
        // Bölümsüz yetmiyorsa ve ürün tek bölümdeyse kalan oradan alınmıştır; birden çoksa panel tahmin etmez
        if (bolumsuz < 0 && dolu.length === 1) {
          const [[bolumId, q]] = dolu;
          alinan.set(bolumId, (alinan.get(bolumId) ?? 0) + Math.min(acik, -bolumsuz, q));
        }
      }
      for (const [bolumId, n] of alinan) yaz(bolumId, urunId, -n, e.an);
    }
    return out;
  }

  const islenen = new Set<number>();
  /** Ürünün bölümleri sayımdan sonraki stoklarına (`sonra`; yoksa değişmedi) gelir, ürün başına bölüme tek satır */
  const bitir = (urunId: number, t: Date, bolumler: ReadonlyMap<number, BolumStogu>, sonra: Map<number, number>) => {
    for (const [bolumId, x] of bolumler) if (!sonra.has(bolumId)) sonra.set(bolumId, x.simdi);
    // Sayım sürerken çıkan mal defterde henüz bölümünde değildi: bölümler kasanın miktarını aşıyorsa ve ürün tek bölümdeyse
    // fazlası oradan çıkmıştır; birden çoksa panel tahmin etmez (çıkışın kuralı). En çok çıkışların düşemediği kadar: bildirimi
    // yolda olan çıkış kendi adedini kendisi düşer
    const bakiye = e.bakiye?.get(urunId);
    const dusemeyen = e.dusemeyen?.get(urunId) ?? 0;
    const dolu = [...sonra].filter(([, q]) => q > 0);
    if (bakiye !== undefined && dusemeyen > 0 && dolu.length === 1 && dolu[0][1] > bakiye) {
      const [[bolumId, q]] = dolu;
      sonra.set(bolumId, Math.max(0, bakiye, q - dusemeyen));
    }
    for (const [bolumId, q] of sonra) yaz(bolumId, urunId, q - (bolumler.get(bolumId)?.simdi ?? 0), t);
  };
  for (const { urunId, adet, t } of e.sayilan) {
    if (islenen.has(urunId)) continue;
    islenen.add(urunId);
    const stok = stoklar.get(urunId) ?? [];
    const byId = new Map(stok.map((x) => [x.bolumId, x]));
    const sonra = new Map<number, number>();
    const sayilan = adetler.get(urunId) ?? new Map<number | null, number>();
    if ([...sayilan.keys()].some((k) => k !== null)) {
      // Bölümüyle sayıldı: bölümlerin hepsi sayılanla değişir, t'den sonraki hareketler korunur
      for (const k of sayilan.keys()) if (k !== null && !byId.has(k)) byId.set(k, { bolumId: k, urunId, simdi: 0, oAn: 0 });
      for (const [bolumId, x] of byId) sonra.set(bolumId, sayimdanSonra(x, sayilan.get(bolumId) ?? 0));
      bitir(urunId, t, byId, sonra);
      continue;
    }
    // Bölümsüz sayıldı: bölümler kalır; eksik çıkan yalnız ürün tek bölümdeyse oradan düşer
    const eksik = stok.reduce((m, x) => m + (x.oAn ?? 0), 0) - adet;
    const dolu = stok.filter((x) => x.simdi > 0);
    if (eksik > 0 && dolu.length === 1) sonra.set(dolu[0].bolumId, Math.max(0, dolu[0].simdi - eksik));
    bitir(urunId, t, byId, sonra);
  }
  for (const { urunId, t, kalan = 0 } of e.sifirlanan) {
    if (islenen.has(urunId)) continue;
    islenen.add(urunId);
    const stok = stoklar.get(urunId) ?? [];
    // Bitişten sonra belgeyle çıkan mal bitişte, defterin düştüğü bölümdeydi; düştüğü bölüm yazılı değilse Bölümsüz'de kalır
    let artan = kalan;
    const bolumde = (x: BolumStogu) => {
      const n = Math.max(0, Math.min(artan, x.oAn ?? 0, x.kalan ?? 0));
      artan -= n;
      return n;
    };
    bitir(urunId, t, new Map(stok.map((x) => [x.bolumId, x])), new Map(stok.map((x) => [x.bolumId, sayimdanSonra(x, bolumde(x))])));
  }
  return out;
}

/**
 * Sayım onaylanınca sıfırlanacak bölümler: bölüm adıyla sayılan ürünün kayıtlı stoğu olup o ürünün hiç okutulmadığı bölümler.
 * Bölümler verilen sırada; adet uygulamanın düşeceği kadardır (`belgeBolumHareketleri` ile aynı kural: ürünün ilk okutmasından
 * sonra bölüme giren mal sıfırlanmaz)
 */
export function bosalacakBolumler<T extends { id: number; ad: string }>(
  bolumler: readonly T[],
  sayilanUrunler: readonly number[],
  okutmalar: readonly BolumOkutmasi[],
  stok: readonly BolumStogu[],
): { ad: string; urun: number; adet: number }[] {
  const adetler = urunBolumAdetleri(okutmalar);
  const sayilan = new Set(sayilanUrunler);
  const toplam = new Map<number, { urun: number; adet: number }>();
  for (const x of stok) {
    const kayip = x.simdi - sayimdanSonra(x, 0);
    if (!(kayip > 0) || !sayilan.has(x.urunId)) continue;
    const m = adetler.get(x.urunId);
    if (!m || m.has(x.bolumId) || ![...m.keys()].some((k) => k !== null)) continue;
    const t = toplam.get(x.bolumId) ?? { urun: 0, adet: 0 };
    toplam.set(x.bolumId, { urun: t.urun + 1, adet: t.adet + kayip });
  }
  return bolumler.flatMap((b) => {
    const t = toplam.get(b.id);
    return t ? [{ ad: b.ad, ...t }] : [];
  });
}

// ---------------------------------------------------------------- Denemenin devri

/** Uygulanmış belgenin satırı: deponun yürüyen miktarına giren alanlar */
export interface UygulananSatir {
  urunId: number;
  sayilan: number;
  sayilmadi: boolean;
  kasadaYok: boolean;
  karar: string | null;
  uygulanmadi: string | null;
  fark: number | null;
}

/**
 * Uygulanmış belgenin kendi yerindeki (sayımda sayılan yer, mal kabulde giriş yeri, çıkışta ve transferde kaynak) ürün
 * değişimleri: `[ürün, artış]`. Transferin hedefinde aynı sayılar ters işaretlidir. Yalnız kasanın uyguladığı satırlar: sayımda
 * onaylanan ve kasada karşılığı olanlar, sayılmayanlar yalnız "sıfırla" kararıyla. Farkı sıfır olan satır da listededir
 */
export function uygulananDegisimler(b: { tur: string; sayilmayanlar: string | null }, satirlar: readonly UygulananSatir[]): [number, number][] {
  const out: [number, number][] = [];
  for (const r of satirlar) {
    if (r.uygulanmadi !== null) continue;
    if (b.tur !== "sayim") {
      if (r.sayilan > 0) out.push([r.urunId, b.tur === "mal_kabul" ? r.sayilan : -r.sayilan]);
    } else if (!r.kasadaYok && r.karar !== "ret" && r.fark !== null && (!r.sayilmadi || b.sayilmayanlar === "sifirla")) out.push([r.urunId, r.fark]);
  }
  return out;
}

// ---------------------------------------------------------------- Dağılım ve adres

/** Deponun bir üründeki miktarının bir parçası; `id` null: Bölümsüz */
export interface BolumPayi {
  id: number | null;
  ad: string;
  arsiv: boolean;
  miktar: number;
}

/**
 * Deponun miktarının bölümlere dağılımı: sıfırdan farklı bölümler verilen sırada, sonda (sıfırdan farklıysa) Bölümsüz; hiçbir bölümde
 * olmayan ürün yalnız Bölümsüz. Deponun etkin bölümü yoksa ve ürün arşivdekilerde de durmuyorsa boş (ekran yalnız deponun miktarını
 * yazar). Boş değilse payların toplamı `miktar`'dır
 */
export function depoBolumDagilimi(
  miktar: number,
  bolumler: readonly { id: number; ad: string; arsiv: boolean }[],
  stok: ReadonlyMap<number, number> | undefined,
): BolumPayi[] {
  const out: BolumPayi[] = [];
  let kalan = miktar;
  for (const b of bolumler) {
    const q = stok?.get(b.id) ?? 0;
    if (q === 0) continue;
    out.push({ id: b.id, ad: b.ad, arsiv: b.arsiv, miktar: q });
    kalan -= q;
  }
  if (!out.length && bolumler.every((b) => b.arsiv)) return [];
  if (kalan !== 0) out.push({ id: null, ad: "", arsiv: false, miktar: kalan });
  return out;
}

/** Stok özetinin bölüm süzgeci: hepsi, Bölümsüz (null) ya da bölüm */
export type BolumSuzgeci = "tumu" | number | null;

/** Adresteki `?bolum=`: "yok" Bölümsüz, pozitif tam sayı bölüm, başka her şey hepsi (deponun bölümü olduğunu veri katmanı denetler) */
export function bolumSorgusuOku(v: unknown): BolumSuzgeci {
  if (v === "yok") return null;
  if (typeof v !== "string" || !/^[1-9]\d{0,9}$/.test(v)) return "tumu";
  const n = Number(v);
  return bolumKimligiMi(n) ? n : "tumu";
}

export function bolumSorgusu(b: BolumSuzgeci): string | null {
  return b === "tumu" ? null : b === null ? "yok" : String(b);
}

/**
 * Seçilen deponun ürün miktarları, bölüm defteriyle birlikte: özet sıfır miktarı saklamaz, bu yüzden defterde sıfırdan farklı kaydı
 * olup özette olmayan ürün 0 ile eklenir. Ürüne göre sıralı
 */
export function depoUrunleri(bakiyeler: readonly (readonly [number, number])[], stok: ReadonlyMap<number, ReadonlyMap<number, number>>): [number, number][] {
  const m = new Map(bakiyeler.map(([u, q]) => [u, q]));
  for (const [urunId, x] of stok) if (!m.has(urunId) && [...x.values()].some((q) => q !== 0)) m.set(urunId, 0);
  return [...m].sort((a, b) => a[0] - b[0]);
}

/** Deponun ürün miktarlarının seçilen bölümdeki kısmı; sıfırdan farklı olanlar */
export function bolumBakiyesi(
  bakiyeler: readonly (readonly [number, number])[],
  stok: ReadonlyMap<number, ReadonlyMap<number, number>>,
  bolum: number | null,
): [number, number][] {
  const out: [number, number][] = [];
  for (const [urunId, q] of bakiyeler) {
    const x = stok.get(urunId);
    const n = bolum === null ? [...(x?.values() ?? [])].reduce((m, y) => m - y, q) : (x?.get(bolum) ?? 0);
    if (n !== 0) out.push([urunId, n]);
  }
  return out;
}

// ---------------------------------------------------------------- Bölümler arası taşıma

/** Bir taşımada en çok ürün */
export const TASIMA_SATIR_EN_COK = 2_000;
const TASIMA_ADET_EN_COK = 1_000_000_000;

const zIslemId = z.uuid({ message: magazaHata.tr.belge.bilgiGecersiz }).transform((v) => v.toLowerCase());
const zTasimaDeposu = z.custom<number>(bolumKimligiMi, { message: DEPO_YOK });
const zTasimaUrunu = z.custom<number>(bolumKimligiMi, { message: magazaHata.tr.katalog.urunYok });
const zTasimaAdedi = z.number({ message: h.adetGecersiz }).int({ message: h.adetGecersiz }).min(1, { message: h.adetGecersiz }).max(TASIMA_ADET_EN_COK, { message: h.adetGecersiz });

/**
 * Bölümler arası taşıma: tek kaynak, tek hedef (null: Bölümsüz), her ürün bir kez. `islemId` istemcinin kimliğidir: yanıtı
 * gelmeyen istek aynı kimlik ve aynı listeyle yinelenir, ikinci kez yazılmaz. `duzeltme`: Bölümsüz'ü eksiye düşen ürünün
 * satırında eksiği kapatan adet; sunucu o anki eksik daha azsa reddeder (aynı eksik iki kez düzeltilmez). `okundu`: seçimin
 * başladığı listenin anı (`Bolumdekiler.an`); iki yerden biri ondan sonra sayılıp uygulandıysa sayım malı yeni yerinde bulmuş
 * olabilir, sunucu reddeder
 */
export const bolumTasiSemasi = z
  .object(
    {
      islemId: zIslemId,
      depoId: zTasimaDeposu,
      kaynakBolumId: kimlik.nullable(),
      hedefBolumId: kimlik.nullable(),
      satirlar: z
        .array(z.object({ urunId: zTasimaUrunu, adet: zTasimaAdedi }, { message: magazaHata.tr.belge.bilgiGecersiz }).strict(), {
          message: magazaHata.tr.belge.bilgiGecersiz,
        })
        .min(1, { message: h.satirYok })
        .max(TASIMA_SATIR_EN_COK, { message: h.satirCok(TASIMA_SATIR_EN_COK) })
        .refine((l) => new Set(l.map((x) => x.urunId)).size === l.length, { message: magazaHata.tr.belge.bilgiGecersiz }),
      duzeltme: z.object({ urunId: zTasimaUrunu, adet: zTasimaAdedi }, { message: magazaHata.tr.belge.bilgiGecersiz }).strict().optional(),
      okundu: z.iso.datetime({ message: magazaHata.tr.belge.bilgiGecersiz }).optional(),
    },
    { message: magazaHata.tr.belge.bilgiGecersiz },
  )
  .strict()
  .refine(({ duzeltme: d, kaynakBolumId, hedefBolumId, satirlar }) => !d || (kaynakBolumId !== null && hedefBolumId === null && satirlar.some((x) => x.urunId === d.urunId && x.adet >= d.adet)), {
    message: magazaHata.tr.belge.bilgiGecersiz,
  });
export type BolumTasimaGirdisi = z.input<typeof bolumTasiSemasi>;
export type BolumTasimasi = z.output<typeof bolumTasiSemasi>;

/** Taşıma yalnız eksi Bölümsüz'ü kapatan düzeltme mi: başka ürün ya da eksiğin üstünde adet varsa kalanı sıradan taşımadır */
export function yalnizDuzeltme({ satirlar: [ilk, ...kalan], duzeltme: d }: Pick<BolumTasimaGirdisi, "satirlar" | "duzeltme">): boolean {
  return !!d && !kalan.length && ilk.adet === d.adet;
}

/**
 * Taşımanın deftere yazılacak satırları: ürün başına kaynaktan düşen ve hedefe eklenen; Bölümsüz olan taraf yazılmaz (deponun
 * miktarı − bölümler). Deponun toplamı değişmez
 */
export function tasimaHareketleri(t: Pick<BolumTasimasi, "kaynakBolumId" | "hedefBolumId" | "satirlar">, an: Date): BolumHareketi[] {
  return t.satirlar.flatMap(({ urunId, adet }) => [
    ...(t.kaynakBolumId === null ? [] : [{ bolumId: t.kaynakBolumId, urunId, miktar: -adet, an }]),
    ...(t.hedefBolumId === null ? [] : [{ bolumId: t.hedefBolumId, urunId, miktar: adet, an }]),
  ]);
}

/** İki hareket listesi aynı mı (sıra ve an ayırmaz): yinelenen `islemId` kayıtlı taşımayla aynı listeyi mi taşıyor */
export function hareketlerAyni(a: readonly Omit<BolumHareketi, "an">[], b: readonly Omit<BolumHareketi, "an">[]): boolean {
  const yaz = (l: readonly Omit<BolumHareketi, "an">[]) => l.map((x) => `${x.bolumId}:${x.urunId}:${x.miktar}`).sort().join(",");
  return a.length === b.length && yaz(a) === yaz(b);
}

/** Taşınabilecek adet: bölümün stoğu; Bölümsüz'de deponun miktarı − bölümler, eksiyse sıfır. Defter tam sayı tutar */
export function tasinabilir(miktar: number): number {
  return Math.max(0, Math.floor(miktar));
}

/** Bölümsüz eksiyse bölümlerin toplamının deponun miktarını aştığı adet, değilse sıfır */
export function eksikAdet(bolumsuz: number): number {
  return Math.max(0, Math.ceil(-bolumsuz));
}

/** Taşıma ekranının adresi: `kaynak` ve `hedef` bölüm ya da null (Bölümsüz); alan yoksa seçilmemiş */
export interface TasimaAdresi {
  depo?: number;
  kaynak?: number | null;
  hedef?: number | null;
  urun?: number;
  adet?: number;
  /** Yalnız Bölümsüz'den: sayımda yazılmış raf notunun süzgeci (bolum-yerlesim.ts) */
  not?: string;
}

export function tasimaAdresi(taban: string, a: TasimaAdresi): string {
  const u = new URLSearchParams();
  const yaz = (ad: string, v: number | null | undefined) => {
    if (v !== undefined) u.set(ad, v === null ? "yok" : String(v));
  };
  yaz("depo", a.depo);
  yaz("kaynak", a.kaynak);
  yaz("hedef", a.hedef);
  yaz("urun", a.urun);
  yaz("adet", a.adet);
  if (a.not) u.set("not", a.not);
  const q = u.toString();
  return q ? `${taban}?${q}` : taban;
}

/** Adresteki sayı ya da "yok"; bozuk değer yok sayılır (şubenin olduğunu veri katmanı denetler) */
export function tasimaAdresiOku(q: Readonly<Record<string, unknown>>): TasimaAdresi {
  const out: TasimaAdresi = {};
  for (const ad of ["depo", "kaynak", "hedef", "urun", "adet"] as const) {
    const v = bolumSorgusuOku(q[ad]);
    if (typeof v === "number") out[ad] = v;
    else if (v === null && (ad === "kaynak" || ad === "hedef")) out[ad] = null;
  }
  const not = typeof q.not === "string" ? metinYaz(q.not) : "";
  if (not && not.length <= BOLUM_AD_EN_COK) out.not = not;
  return out;
}

/**
 * Taşıma ekranının adresten başlangıcı. Adresteki depo listede yoksa (`secilemeyen`: başka mağazanın, bölümsüz ya da taşınacak
 * stoğu kalmamış arşivdeki depo) ilk depo hiçbir yer seçilmeden açılır: bir deponun bağlantısı ötekinin malını listelemez. Bölüm
 * seçilen deponun olmalı, seçilemeyen bölüm Bölümsüz'e çevrilmez. Kaynak söylenmediyse yerleştirilmemiş maldan başlanır; hedefi
 * Bölümsüz olan düzeltmede yalnız "Nereden" sorulur, arşivdeki deponun Bölümsüz'ünden taşınacak yer yoktur
 */
export function tasimaBaslangici<D extends { id: number; arsiv: boolean; bolumler: readonly { id: number; arsiv: boolean }[] }>(
  istenen: TasimaAdresi,
  depolar: readonly D[],
): { depo: D | undefined; adres: TasimaAdresi; secilemeyen: boolean } {
  const verilen = depolar.find((d) => d.id === istenen.depo);
  const depo = verilen ?? depolar[0];
  if (istenen.depo !== undefined && !verilen) return { depo, adres: {}, secilemeyen: true };
  const { kaynak, hedef, urun, adet, not } = istenen;
  const bolum = (id: number) => verilen?.bolumler.find((b) => b.id === id);
  const adres: TasimaAdresi = verilen ? { depo: verilen.id } : {};
  if (kaynak === null ? !depo?.arsiv : kaynak !== undefined && bolum(kaynak)) adres.kaynak = kaynak;
  if (hedef !== undefined && hedef !== adres.kaynak && (hedef === null || (!verilen?.arsiv && bolum(hedef)?.arsiv === false))) adres.hedef = hedef;
  if (kaynak === undefined && adres.hedef !== null && depo && !depo.arsiv) adres.kaynak = null;
  if (verilen && urun !== undefined) Object.assign(adres, { urun }, adet === undefined ? {} : { adet });
  if (verilen && adres.kaynak === null && not !== undefined) adres.not = not;
  return { depo, adres, secilemeyen: false };
}

/** Cihazda saklanan, yanıtı gelmemiş taşıma: gönderilen liste aynen, ekranda yazılacak özetiyle */
export interface BekleyenTasima {
  girdi: BolumTasimasi;
  /** "Raf A1 → Bölümsüz" için adlar; Bölümsüz null */
  kaynakAd: string | null;
  hedefAd: string | null;
  /** Seçimden ayrı gönderilen taşıma (başka bölümden buraya alma, birden çok yere yerleştirme): ekrandaki seçim durur */
  ek?: true;
  /** Yapılmış taşımanın geri alınması */
  geri?: true;
  /** Bunun ardından gönderilecekler (birden çok yere yerleştirme): sayfa yenilense de sıra sürer */
  kalan?: BekleyenTasima[];
}

/** Saklanan metni okur; bozuk ya da eksik kayıt null (gönderilemez) */
export function bekleyenTasimaOku(ham: string | null): BekleyenTasima | null {
  if (!ham) return null;
  try {
    const v = JSON.parse(ham) as Partial<BekleyenTasima> | null;
    const p = bolumTasiSemasi.safeParse(v?.girdi);
    if (!p.success) return null;
    const ad = (x: unknown) => (typeof x === "string" ? x : null);
    const kalan = (Array.isArray(v?.kalan) ? v.kalan : []).flatMap((x) => bekleyenTasimaOku(JSON.stringify(x)) ?? []);
    return { girdi: p.data, kaynakAd: ad(v?.kaynakAd), hedefAd: ad(v?.hedefAd), ...(v?.ek === true ? { ek: true as const } : {}), ...(v?.geri === true ? { geri: true as const } : {}), ...(kalan.length ? { kalan } : {}) };
  } catch {
    return null;
  }
}

/**
 * Yapılmış taşımanın geri alınması: aynı liste ters yönde, yeni kimlikle; sunucunun bütün denetimlerinden geçer. Kaynağı arşivdeki
 * bölüm ya da arşivdeki deponun bölümüyse null (oraya taşınmaz); düzeltmede de null (taşınan adet Bölümsüz'ün eksiğini kapattı,
 * orada geri alınacak mal yok)
 */
export function geriAlma(b: BekleyenTasima, depolar: readonly { id: number; arsiv: boolean; bolumler: readonly { id: number; arsiv: boolean }[] }[], islemId: string): BekleyenTasima | null {
  const { kaynakBolumId, hedefBolumId } = b.girdi;
  if (b.girdi.duzeltme) return null;
  const depo = depolar.find((d) => d.id === b.girdi.depoId);
  if (!depo || (kaynakBolumId !== null && (depo.arsiv || depo.bolumler.find((x) => x.id === kaynakBolumId)?.arsiv !== false))) return null;
  return { girdi: { ...b.girdi, islemId, kaynakBolumId: hedefBolumId, hedefBolumId: kaynakBolumId }, kaynakAd: b.hedefAd, hedefAd: b.kaynakAd, ...(b.ek ? { ek: true as const } : {}), geri: true };
}

export const tasimaToplami = (satirlar: readonly { adet: number }[]): number => satirlar.reduce((m, x) => m + x.adet, 0);

/**
 * Kaynaktaki ürünlerde arama (istemcide): yazılan sözcüklerin hepsi adda ya da niteliklerde, ya da barkod (denkleriyle) ya da stok
 * kodunun başı. Boş metin null. Eşanlamlı tablosu (./magaza-arama.ts) istemciye inmez: ekran eşanlamlıyla uyan ürünleri sunucuya
 * sorar (`esanlamliUrunler`) ve sonuca ekler
 */
export function kaynaktaArama(arama: string): ((x: { ad: string; nitelikler: readonly UrunNiteligi[]; barkod: string | null; sku: string | null }) => boolean) | null {
  const q = aramaMetni(arama);
  if (!q) return null;
  const sozcukler = foldListName(q).split(" ").filter(Boolean);
  const barkod = barkodYaz(q);
  const barkodlar = new Set(barkod === null ? [] : barkodDenkleri(barkod));
  const kod = urunKoduYaz(q);
  return (x) => {
    const icerik = foldListName(`${x.ad} ${x.nitelikler.map((n) => n.value).join(" ")}`);
    return (sozcukler.length > 0 && sozcukler.every((w) => icerik.includes(w))) || (x.barkod !== null && barkodlar.has(x.barkod)) || (kod !== null && !!x.sku?.startsWith(kod));
  };
}

/** Kategori süzgecinin seçenekleri: listedeki ürünlerin kategorileri ve üst kategorileri, yolun sırasıyla */
export function kategoriSecenekleri(urunler: readonly { kategoriYolu: string | null }[]): string[] {
  const out = new Set<string>();
  for (const { kategoriYolu } of urunler) {
    const parcalar = kategoriYolu ? kategoriYolu.split(KATEGORI_AYRACI) : [];
    for (let i = 1; i <= parcalar.length; i++) out.add(parcalar.slice(0, i).join(KATEGORI_AYRACI));
  }
  return [...out].sort((a, b) => a.localeCompare(b, "tr"));
}

/** Deponun açık sayımı, taşımayı ne kadar kapattığıyla */
export interface TasimaSayimi {
  /** Belge: ekrandaki "Açık sayıma git" */
  id: number;
  /** Bölüm sayımının bölümleri ("sayılmadı" denenler dahil: geç okutma geri getirir); null: deponun tamamı kapalı (tam ve kategori sayımı, sayan kişi) */
  bolumler: readonly number[] | null;
}

/** Açık sayım bu yeri (null: Bölümsüz) taşımaya kapatıyor mu */
export const yerSayimda = (s: TasimaSayimi | null | undefined, yer: number | null): boolean => !!s && (s.bolumler === null || yer === null || s.bolumler.includes(yer));
