/**
 * Mağazanın Stok özeti ekranının saf hesabı (KP-24a; docs/MAGAZA-STOK.md › Stok özeti ekranı). Girdi kasanın son stok
 * özetinin bakiyeleri (`[perakendeId, miktar]`; şemadaki mağaza stok özetleri tablosu) ve şubenin katalog satırları;
 * çıktı ürün başına satır (ad, stok kodu, barkod, nitelikler, miktar, durum: kalan, tükenen, eksi), sayaçlar ve istenirse
 * stoğun para değeri.
 *
 * - Katalogda olmayan kimlik "bilinmeyen ürün" satırı olur (kasa özeti yazarken şubenin ürünlerine süzer; yine de gelirse
 *   gizlenmez). Arşivdeki ürün işaretli satırdır.
 * - Değer YALNIZ istenince hesaplanır (veri katmanı yalnız yöneticide ister: KP-56 S5): miktarı sıfırdan büyük ve alış
 *   maliyeti girilmiş ürünlerde `miktar × alış maliyeti` (alt birimde, yuvarlanmış; kural src/lib/perakende/maliyet-tutari.ts,
 *   sayım onayının farkın değeriyle ortak). Maliyeti boş üründe değer yok ve toplamda
 *   "maliyeti girilmemiş N ürün" notu. Eksiye düşen ürün değere katılmaz (stoğun değeri eksi olamaz; ayrı sayılır).
 *   Stokta ürün varken hiçbirinin maliyeti girilmemişse değer 0 değil, hesaplanamaz (`StokDegeri.hesaplanamaz`; kural
 *   maliyet-tutari.ts `degerBilinmez`). Girilmiş 0 bilinen değerdir.
 * - Az kalan ürüne geçen eşikle (kendi eşiği, yoksa mağazanın varsayılanı; tek kural ./az-kalan.ts): her satır eşiğini taşır.
 * - Süzgeç (tümü, az kalan, tükenen, eksi) ve arama (./stok-ozeti-suz.ts), 50'lik sayfa sunucuda; istemciye yalnız sayfanın satırları gider.
 * - İndirilen liste aynı süzgeç ve aramayla, sayfasız (en çok `STOK_DOSYA_EN_COK` satır; dosya
 *   src/lib/perakende/stok-ozeti-kitap.ts).
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

import type { BolumAdedi } from "./bolum-sayimi";
import { azKalan, gecerliAzEsigi } from "./az-kalan";
import { bolumSorgusu, type BolumPayi, type BolumSuzgeci } from "./depo-bolumu";
import { yerSorgusu, type YerSecimi } from "./ic-depo";
import type { UrunNiteligi } from "./katalog";
import type { MagazaDagilimi } from "./magaza-bolumleri";
import type { MagazaEksi } from "./magaza-eksi";
import { bosYon, degerBilinmez, maliyetGirilmis, maliyetTutari, yoneEkle } from "./maliyet-tutari";
import { adetleSayilir } from "./stok-belgesi";

/** Ekranın süzgeçleri: tümü, az kalan (./az-kalan.ts), tükenen (miktar sıfır), eksiye düşen */
export const STOK_SUZGECLERI = ["tumu", "az", "tukenen", "eksi"] as const;
export type StokSuzgeci = (typeof STOK_SUZGECLERI)[number];

/** Ürünün stok durumu: kalan (sıfırdan büyük), tükenen (sıfır), eksi (sıfırdan küçük) */
export type StokDurumu = "kalan" | "tukenen" | "eksi";

/** Sayfanın satır sayısı (Ürünler listesiyle aynı) */
export const STOK_SAYFA_BOYU = 50;

/** Aramanın en uzun hali (adresten gelen) */
export const STOK_ARAMA_EN_COK = 200;

/**
 * İndirilen listenin (.xlsx) en çok satırı: süzgeç ve aramadan sonra bundan uzun liste kesilmez, indirme reddedilir
 * ("süzgeçle daraltın"; veri katmanı src/server/perakende/stok-ozeti.ts stokOzetiDosyasi)
 */
export const STOK_DOSYA_EN_COK = 20_000;

export function stokSuzgeciOf(v: unknown): StokSuzgeci {
  return typeof v === "string" && (STOK_SUZGECLERI as readonly string[]).includes(v) ? (v as StokSuzgeci) : "tumu";
}

export function stokDurumu(miktar: number): StokDurumu {
  return miktar > 0 ? "kalan" : miktar < 0 ? "eksi" : "tukenen";
}

/**
 * Özetin `bakiyeler` alanı (jsonb): yalnız `[pozitif tam sayı, sonlu sayı]` çiftleri; bozuk öğe atılır, aynı kimlik tekrar
 * ederse sonuncusu (kasanın yazımı da tekilleştirir). Boş ya da dizi değilse boş liste
 */
export function bakiyeleriOku(raw: unknown): [number, number][] {
  if (!Array.isArray(raw)) return [];
  const m = new Map<number, number>();
  for (const x of raw) {
    if (!Array.isArray(x) || x.length < 2) continue;
    const [id, q] = x as unknown[];
    if (typeof id !== "number" || !Number.isInteger(id) || id < 1 || typeof q !== "number" || !Number.isFinite(q)) continue;
    m.set(id, q);
  }
  return [...m];
}

/** Hesabın katalog satırı (veri katmanı seçer; alış maliyeti yalnız değer istenince gelir) */
export interface StokKatalogSatiri {
  id: number;
  ad: string;
  sku: string | null;
  barkod: string | null;
  nitelikler: readonly UrunNiteligi[];
  satisBirimi: string;
  arsiv: boolean;
  /** Ürünün kendi az kalan eşiği; boşsa mağazanın varsayılanı */
  azEsigi?: number | null;
  alisMaliyeti?: number | null;
}

/** Satırın para değeri (yalnız değer istenince): tutar, maliyeti girilmemiş ya da eksiye düştüğü için değere katılmaz */
export type SatirDegeri = { tur: "tutar"; tutar: number } | { tur: "maliyetsiz" } | { tur: "eksi" };

export interface StokOzetiSatiri {
  id: number;
  /** Ürünün adı; katalogda olmayan kimlikte null ("bilinmeyen ürün") */
  ad: string | null;
  sku: string | null;
  barkod: string | null;
  nitelikler: UrunNiteligi[];
  satisBirimi: string;
  arsiv: boolean;
  miktar: number;
  durum: StokDurumu;
  /** Ürüne geçen az kalan eşiği (kendi eşiği ya da mağazanın varsayılanı); 0: hiç az kalan sayılmaz */
  azEsigi: number;
  /** Yalnız değer istenince anahtar var */
  deger?: SatirDegeri;
  /** Yalnız bölümü olan depo seçiliyken: miktarın bölümlere dağılımı (toplamı `miktar`) */
  bolumler?: BolumPayi[];
  /** Yalnız Mağaza'nın bölümü varken ve Mağaza gösterilirken: miktarın bölümlerin son sayımıyla dağılımı */
  magaza?: MagazaDagilimi;
}

export interface StokSayaclari {
  /** Özetteki ürün sayısı */
  urun: number;
  kalan: number;
  /** Kalanların içinde az kalan (`azKalan`) */
  az: number;
  tukenen: number;
  eksi: number;
  /** Katalogda olmayan kimlik */
  bilinmeyen: number;
  /** Arşivdeki ürün */
  arsiv: number;
}

export interface StokDegeri {
  /** Σ miktar × alış maliyeti (alt birimde), miktarı sıfırdan büyük ve maliyeti girilmiş ürünler */
  toplam: number;
  /** Miktarı sıfırdan büyük ama alış maliyeti girilmemiş ürün sayısı (değere girmedi) */
  maliyetsiz: number;
  /** Eksiye düşen ürün sayısı (değere girmedi) */
  eksi: number;
  /**
   * Yalnız stokta ürün varken hiçbirinin alış maliyeti girilmemişse: değer 0 değil, bilinmiyor. Stoktaki ürün sayısı ve adedi
   * (metre ya da kg'lı ürün varsa null: adetle toplanmaz)
   */
  hesaplanamaz?: { urun: number; adet: number | null };
}

export interface StokOzetiHesabi {
  satirlar: StokOzetiSatiri[];
  sayaclar: StokSayaclari;
  /** Katalogda olup (arşivde değil) özette olmayan ürün sayısı: özetten sonra eklenmiş olabilir */
  ozetteOlmayan: number;
  /** Yalnız değer istenince anahtar var */
  deger?: StokDegeri;
}

/** Stok özeti ekranının verisi (veri katmanı src/server/perakende/stok-ozeti.ts üretir; sayfanın satırları ve sayaçlar) */
export interface StokOzetiEkranVerisi {
  sube: { id: string; name: string; country: string; currency: string };
  /** Gösterilen özet (gerçek ya da deneme); yoksa null */
  ozet: { deneme: boolean; an: string; neden: string; gun: string | null; disarida: number } | null;
  /** Şubenin gerçek ve deneme özeti var mı (sekmeler) */
  gercekVar: boolean;
  denemeVar: boolean;
  sayaclar: StokSayaclari;
  /** Mağazanın varsayılan az kalan eşiği ve mağaza onu kendisi mi seçti (seçmediyse panelin varsayılanı) */
  azVarsayilani: { esik: number; secildi: boolean };
  ozetteOlmayan: number;
  /** Süzgeç ve aramadan sonra kalan satır sayısı ve sayfanın satırları */
  toplam: number;
  sayfa: number;
  sayfaSayisi: number;
  satirlar: StokOzetiSatiri[];
  /** Son onaylı ya da uygulanmış (deneme kipinde değil) sayım: bitiş anı, kapsamı */
  sonSayim: { id: number; an: string; bolum: boolean; /** Bölüm sayımında sayılan bölümler ve adetleri */ bolumler?: BolumAdedi[] } | null;
  acilisYapildi: boolean;
  /** Gösterilen özette Mağaza'da eksiye düşen ürünler, hangi yer seçili olursa olsun (./magaza-eksi.ts); yoksa anahtar yok */
  eksi?: MagazaEksi;
  /** Yalnız yöneticinin yanıtında anahtar var */
  deger?: StokDegeri;
  /**
   * İç depolar: gösterilen yer (Tümü, Mağaza ya da depo) ve seçilebilecek yerler (Mağaza `id: null`, sonra depolar). Yer seçimi
   * yalnız İç depolar açık, şubede depo var ve özet depo dağılımını biliyorken; değilse `yerler` boş, `yer` "tumu"
   */
  yer: "tumu" | YerSecimi;
  yerler: { id: number | null; ad: string; arsiv: boolean }[];
  /**
   * Yalnız bölümü olan yer gösterilirken: gösterilen bölüm (hepsi, Bölümsüz ya da henüz bir bölümde sayılmayan `null`, bölüm) ve seçilebilecek bölümler. Deneme
   * özetinde liste boş ve `deneme` (deneme stoğu bölümlere ayrılmaz)
   */
  bolum?: { secili: BolumSuzgeci; bolumler: { id: number; ad: string; arsiv: boolean }[]; /** Mağaza'nın bölümleri */ magaza?: true; deneme?: true };
}

/**
 * Hesap: özetin her bakiyesi bir satır; satırlar ada göre (yerel sıralama; bilinmeyen ürünler sonda), aynı adda kimliğe göre.
 * `azEsigi`: mağazanın varsayılan az kalan eşiği (verilmezse panelinki).
 * `deger` verilmezse hiçbir satırda ve sonuçta değer anahtarı yoktur (müdürün yanıtı)
 */
export function stokOzetiHesapla(bakiyeler: readonly (readonly [number, number])[], katalog: readonly StokKatalogSatiri[], secenek: { deger?: boolean; yerel?: string; azEsigi?: number } = {}): StokOzetiHesabi {
  const urunler = new Map(katalog.map((u) => [u.id, u] as const));
  const sayaclar: StokSayaclari = { urun: 0, kalan: 0, az: 0, tukenen: 0, eksi: 0, bilinmeyen: 0, arsiv: 0 };
  const deger: StokDegeri = { toplam: 0, maliyetsiz: 0, eksi: 0 };
  const stokta = bosYon();
  let adetli = true;
  const ozette = new Set<number>();
  const satirlar: StokOzetiSatiri[] = [];
  for (const [id, miktar] of bakiyeler) {
    if (ozette.has(id)) continue;
    ozette.add(id);
    const u = urunler.get(id);
    const durum = stokDurumu(miktar);
    sayaclar.urun += 1;
    sayaclar[durum] += 1;
    const azEsigi = gecerliAzEsigi(u?.azEsigi, secenek.azEsigi);
    if (azKalan(miktar, azEsigi)) sayaclar.az += 1;
    if (!u) sayaclar.bilinmeyen += 1;
    else if (u.arsiv) sayaclar.arsiv += 1;
    const satir: StokOzetiSatiri = {
      id,
      ad: u?.ad ?? null,
      sku: u?.sku ?? null,
      barkod: u?.barkod ?? null,
      nitelikler: u ? u.nitelikler.map((n) => ({ name: n.name, value: n.value })) : [],
      satisBirimi: u?.satisBirimi ?? "adet",
      arsiv: u?.arsiv ?? false,
      miktar,
      durum,
      azEsigi,
    };
    if (secenek.deger) {
      const maliyet = u?.alisMaliyeti;
      if (durum === "kalan") {
        yoneEkle(stokta, miktar, maliyetGirilmis(maliyet));
        adetli &&= adetleSayilir(satir.satisBirimi);
      }
      if (durum === "eksi") {
        satir.deger = { tur: "eksi" };
        deger.eksi += 1;
      } else if (durum === "tukenen") satir.deger = { tur: "tutar", tutar: 0 };
      else if (!maliyetGirilmis(maliyet)) {
        satir.deger = { tur: "maliyetsiz" };
        deger.maliyetsiz += 1;
      } else {
        const tutar = maliyetTutari(miktar, maliyet);
        satir.deger = { tur: "tutar", tutar };
        deger.toplam += tutar;
      }
    }
    satirlar.push(satir);
  }
  if (degerBilinmez(stokta)) deger.hesaplanamaz = { urun: stokta.urun, adet: adetli ? stokta.adet : null };
  const sirala = new Intl.Collator(secenek.yerel ?? "tr-TR", { sensitivity: "base", numeric: true });
  satirlar.sort((a, b) => (a.ad === null) !== (b.ad === null) ? (a.ad === null ? 1 : -1) : sirala.compare(a.ad ?? "", b.ad ?? "") || a.id - b.id);
  const ozetteOlmayan = katalog.filter((u) => !u.arsiv && !ozette.has(u.id)).length;
  return secenek.deger ? { satirlar, sayaclar, ozetteOlmayan, deger } : { satirlar, sayaclar, ozetteOlmayan };
}

/** Sayfa: 1'den sayfa sayısına sıkıştırılır (boş listede 1) */
export function stokSayfasi<T>(satirlar: readonly T[], sayfa: number, boy = STOK_SAYFA_BOYU): { satirlar: T[]; sayfa: number; sayfaSayisi: number; toplam: number } {
  const sayfaSayisi = Math.max(1, Math.ceil(satirlar.length / boy));
  const s = Math.min(Math.max(1, Number.isInteger(sayfa) ? sayfa : 1), sayfaSayisi);
  return { satirlar: satirlar.slice((s - 1) * boy, s * boy), sayfa: s, sayfaSayisi, toplam: satirlar.length };
}

/** Ekranın adresi (sorgu: q, durum, sayfa, ozet=deneme; varsayılanlar yazılmaz) */
/**
 * Gösterilecek özet yokken hangi boş durum: deneme sekmesinde deneme özeti yok (gerçek özet gelince kasa deneme bakiyelerini
 * siler), gerçek sekmede yalnız deneme özeti var, ya da kasa hiç özet göndermedi
 */
export type OzetYokDurumu = "ozetYok" | "gercekYok" | "denemeYok";

export function ozetYokDurumu(veri: Pick<StokOzetiEkranVerisi, "gercekVar" | "denemeVar">, deneme: boolean): OzetYokDurumu {
  if (deneme) return veri.gercekVar ? "denemeYok" : "ozetYok";
  return veri.denemeVar ? "gercekYok" : "ozetYok";
}

export function stokOzetiAdresi(taban: string, p: { q?: string | null; suzgec?: StokSuzgeci; sayfa?: number; deneme?: boolean; yer?: "tumu" | YerSecimi; bolum?: BolumSuzgeci }): string {
  const u = new URLSearchParams();
  if (p.deneme) u.set("ozet", "deneme");
  if (p.q) u.set("q", p.q);
  if (p.suzgec && p.suzgec !== "tumu") u.set("durum", p.suzgec);
  if (p.sayfa && p.sayfa > 1) u.set("sayfa", String(p.sayfa));
  const yer = p.yer === undefined ? null : yerSorgusu(p.yer);
  if (yer) u.set("yer", yer);
  // Bölüm gösterilen yerin içindedir; yer seçimi olmayan mağazada Mağaza'nın
  const bolum = p.bolum !== undefined ? bolumSorgusu(p.bolum) : null;
  if (bolum) u.set("bolum", bolum);
  const s = u.toString();
  return s ? `${taban}?${s}` : taban;
}
