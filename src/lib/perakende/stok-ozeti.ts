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
 * - Süzgeç (tümü, az kalan, tükenen, eksi), arama ve 50'lik sayfa sunucuda; istemciye yalnız sayfanın satırları gider.
 * - İndirilen liste aynı süzgeç ve aramayla, sayfasız (en çok `STOK_DOSYA_EN_COK` satır; dosya
 *   src/lib/perakende/stok-ozeti-kitap.ts).
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

import { barkodDenkleri } from "../gs1";
import { yerSorgusu, type YerSecimi } from "./ic-depo";
import { aramaMetni, barkodYaz, urunKoduYaz, type UrunNiteligi } from "./katalog";
import { maliyetGirilmis, maliyetTutari } from "./maliyet-tutari";

/** Ekranın süzgeçleri: tümü, az kalan (`azKalan`), tükenen (miktar sıfır), eksiye düşen */
export const STOK_SUZGECLERI = ["tumu", "az", "tukenen", "eksi"] as const;
export type StokSuzgeci = (typeof STOK_SUZGECLERI)[number];

/** Ürünün stok durumu: kalan (sıfırdan büyük), tükenen (sıfır), eksi (sıfırdan küçük) */
export type StokDurumu = "kalan" | "tukenen" | "eksi";

/**
 * Az kalanın sabit eşiği: kasanın Yönetim › Stok ekranının varsayılanı (kasa deposu, shared/stok-listesi.ts
 * STOK_ESIK_VARSAYILAN) ile aynı sayı. Ürüne ya da şubeye özel eşik yok
 */
export const STOK_AZ_ESIGI = 3;

/** Az kalan (kasanın kuralı): sıfırdan büyük, eşikten küçük ya da eşit; tükenen ve eksiye düşen girmez. Durumu yine "kalan" */
export function azKalan(miktar: number): boolean {
  return miktar > 0 && miktar <= STOK_AZ_ESIGI;
}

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
  /** Yalnız değer istenince anahtar var */
  deger?: SatirDegeri;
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
  ozetteOlmayan: number;
  /** Süzgeç ve aramadan sonra kalan satır sayısı ve sayfanın satırları */
  toplam: number;
  sayfa: number;
  sayfaSayisi: number;
  satirlar: StokOzetiSatiri[];
  /** Son onaylı ya da uygulanmış (deneme kipinde değil) sayım: bitiş anı, kapsamı */
  sonSayim: { id: number; an: string; bolum: boolean } | null;
  acilisYapildi: boolean;
  /** Yalnız yöneticinin yanıtında anahtar var */
  deger?: StokDegeri;
  /**
   * İç depolar: gösterilen yer (Tümü, Mağaza ya da depo) ve seçilebilecek yerler (Mağaza `id: null`, sonra depolar). Yer seçimi
   * yalnız İç depolar açık, şubede depo var ve özet depo dağılımını biliyorken; değilse `yerler` boş, `yer` "tumu"
   */
  yer: "tumu" | YerSecimi;
  yerler: { id: number | null; ad: string; arsiv: boolean }[];
}

/** Arama ve sıralama için adın küçük harfli, Türkçe "ı/İ" farkı silinmiş hali */
function katla(s: string): string {
  return s.toLowerCase().replace(/i\u0307/g, "i").replace(/\u0131/g, "i");
}

/**
 * Hesap: özetin her bakiyesi bir satır; satırlar ada göre (yerel sıralama; bilinmeyen ürünler sonda), aynı adda kimliğe göre.
 * `deger` verilmezse hiçbir satırda ve sonuçta değer anahtarı yoktur (müdürün yanıtı)
 */
export function stokOzetiHesapla(bakiyeler: readonly (readonly [number, number])[], katalog: readonly StokKatalogSatiri[], secenek: { deger?: boolean; yerel?: string } = {}): StokOzetiHesabi {
  const urunler = new Map(katalog.map((u) => [u.id, u] as const));
  const sayaclar: StokSayaclari = { urun: 0, kalan: 0, az: 0, tukenen: 0, eksi: 0, bilinmeyen: 0, arsiv: 0 };
  const deger: StokDegeri = { toplam: 0, maliyetsiz: 0, eksi: 0 };
  const ozette = new Set<number>();
  const satirlar: StokOzetiSatiri[] = [];
  for (const [id, miktar] of bakiyeler) {
    if (ozette.has(id)) continue;
    ozette.add(id);
    const u = urunler.get(id);
    const durum = stokDurumu(miktar);
    sayaclar.urun += 1;
    sayaclar[durum] += 1;
    if (azKalan(miktar)) sayaclar.az += 1;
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
    };
    if (secenek.deger) {
      const maliyet = u?.alisMaliyeti;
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
  const sirala = new Intl.Collator(secenek.yerel ?? "tr-TR", { sensitivity: "base", numeric: true });
  satirlar.sort((a, b) => (a.ad === null) !== (b.ad === null) ? (a.ad === null ? 1 : -1) : sirala.compare(a.ad ?? "", b.ad ?? "") || a.id - b.id);
  const ozetteOlmayan = katalog.filter((u) => !u.arsiv && !ozette.has(u.id)).length;
  return secenek.deger ? { satirlar, sayaclar, ozetteOlmayan, deger } : { satirlar, sayaclar, ozetteOlmayan };
}

/**
 * Süzgeç ve arama: süzgeç durumla (tükenen, eksi) ya da miktarla (az kalan); arama Ürünler listesinin kuralıyla: ad içinde (büyük küçük harf
 * duyarsız), barkod tam ya da denk biçimi (`barkodDenkleri`: 12 haneli UPC-A 13 haneli kaydı da bulur), stok kodu başı.
 * Bilinmeyen ürün yalnız kimliğiyle ("#123" ya da "123") bulunur
 */
export function stokOzetiSuz(satirlar: readonly StokOzetiSatiri[], p: { suzgec?: StokSuzgeci; arama?: string | null }): StokOzetiSatiri[] {
  const suzgec = p.suzgec ?? "tumu";
  const q = aramaMetni((p.arama ?? "").slice(0, STOK_ARAMA_EN_COK));
  const durumda = suzgec === "tumu" ? satirlar : satirlar.filter((x) => (suzgec === "az" ? azKalan(x.miktar) : x.durum === suzgec));
  if (!q) return [...durumda];
  const ad = katla(q);
  const barkod = barkodYaz(q);
  const barkodlar = new Set(barkod === null ? [] : barkodDenkleri(barkod));
  const kod = urunKoduYaz(q);
  const kimlik = /^#?\d+$/.test(q) ? Number(q.replace("#", "")) : null;
  return durumda.filter(
    (x) => (x.ad !== null && katla(x.ad).includes(ad)) || (x.barkod !== null && barkodlar.has(x.barkod)) || (kod !== null && x.sku !== null && x.sku.startsWith(kod)) || (x.ad === null && kimlik === x.id),
  );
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

export function stokOzetiAdresi(taban: string, p: { q?: string | null; suzgec?: StokSuzgeci; sayfa?: number; deneme?: boolean; yer?: "tumu" | YerSecimi }): string {
  const u = new URLSearchParams();
  if (p.deneme) u.set("ozet", "deneme");
  if (p.q) u.set("q", p.q);
  if (p.suzgec && p.suzgec !== "tumu") u.set("durum", p.suzgec);
  if (p.sayfa && p.sayfa > 1) u.set("sayfa", String(p.sayfa));
  const yer = p.yer === undefined ? null : yerSorgusu(p.yer);
  if (yer) u.set("yer", yer);
  const s = u.toString();
  return s ? `${taban}?${s}` : taban;
}
