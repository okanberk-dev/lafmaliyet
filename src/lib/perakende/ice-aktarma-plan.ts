/**
 * Toplu içe aktarmanın planı (KP-21; docs/PERAKENDE-KATALOG.md §10.4, §10.6, §10.7): okunan satırları şubenin bütün
 * kataloğuyla (arşiv dahil) eşler ve ürün başına işlemi kurar. Önizleme ve uygulama aynı `planKur`'u çalıştırır; uygulama
 * kilit altında güncel katalogla yeniden kurar ve `planOzu`'nün karması önizlenenle aynı değilse hiçbir şey yazmaz. Geri
 * almanın ürün başına kararı da buradadır (`geriAlmaPlani`).
 *
 * Eşleme: Panel no; yoksa barkod ve SKU birlikte (iki farklı ürünü gösterirse hata). Rakamdan oluşan barkod ve SKU'da tam
 * eşleşme yoksa baştaki sıfırları atılmış eşdeğerine bakılır (tablo programının düşürdüğü sıfır yeni ürün açtırmaz); saklı değer
 * değişmez, satır uyarı alır. Stok kodunun sonundaki nokta sayılmaz (`noktasizStokKodu`): iki yazım aynı ürünü bulur, saklı kod
 * yerinde kalır; katalogda iki yazım iki ayrı üründeyse satır sessizce birine yazılmaz. Kodlar tek dosyada yer değiştiremez
 * (takas yok); tek istisna geri alınan aktarmanın arşivde bıraktığı kopyanın barkodudur (`KopyaDevri`). Satırlar birbirinden
 * bağımsızdır: hatalı satır uygulanmaz, öbürleri uygulanır.
 *
 * Saf: DOM'a, sunucuya ve veritabanına bağlı değil.
 */

import {
  KategoriYazimi,
  niteliklerHatasi,
  nitelikAnahtari,
  noktasizStokKodu,
  semaHatasi,
  urunDuzenlemeSemasi,
  urunKuraliHatasi,
  urunOlusturmaSemasi,
  type UrunNiteligi,
} from "./katalog";
import { barkodDenkleri } from "../gs1";
import { ICE_SATIR_SORUN_EN_COK } from "./ice-aktarma-dosya";
import { KRA_ALANLARI } from "./vergi";
import {
  ARSIVDE_IZI,
  dosyaBarkoduSorunu,
  iceSorun,
  rakamAnahtari,
  type BarkodSonucu,
  type DegisiklikSatiri,
  type IceSayilar,
  type IceSorun,
  type IceSorunKodu,
  type IsaretliSatir,
  type OkunanSatir,
  type SatirDurumu,
  type SatirIsareti,
} from "./ice-aktarma";

// ---------------------------------------------------------------- Türler

/** Ürünün içe aktarmanın yazdığı alanları (katalog satırının düzenlenebilir alanları) */
export interface UrunAlanlari {
  ad: string;
  barkod: string | null;
  sku: string | null;
  grupKodu: string | null;
  nitelikler: UrunNiteligi[];
  kategoriYolu: string | null;
  satisBirimi: string;
  fiyat: number;
  listeFiyati: number | null;
  vergiKodu: string | null;
  alisMaliyeti: number | null;
  menseUlke: string | null;
  ambalajBirimi: string | null;
  miktarBirimi: string | null;
  siniflandirmaKodu: string | null;
  aktif: boolean;
  /** Ürünün kendi az kalan eşiği; boş (ya da anahtarsız eski günlük) mağazanın varsayılanıdır */
  azEsigi?: number | null;
}

/** Alanların sabit sırası (plan, rapor ve fark bu sırayla) */
export const URUN_ALAN_ADLARI = [
  "ad",
  "barkod",
  "sku",
  "grupKodu",
  "nitelikler",
  "kategoriYolu",
  "satisBirimi",
  "fiyat",
  "listeFiyati",
  "vergiKodu",
  "alisMaliyeti",
  "menseUlke",
  "ambalajBirimi",
  "miktarBirimi",
  "siniflandirmaKodu",
  "aktif",
  "azEsigi",
] as const satisfies readonly (keyof UrunAlanlari)[];

/** Şubenin katalog satırı: arşiv dahil, bütün düzenlenebilir alanlarıyla */
export interface KatalogSatiri extends UrunAlanlari {
  id: number;
  rev: number;
  arsivlendiAt: Date | string | null;
}

/** Yeni ürünün tam normalleştirilmiş alanları (maliyet görmeyen kişide `alisMaliyeti` anahtarı yok) */
export type YeniUrunAlanlari = Omit<UrunAlanlari, "alisMaliyeti"> & { alisMaliyeti?: number | null };

/**
 * Geri alınan içe aktarmanın arşivde bıraktığı kopya (§10.15): eski sürüm "X" kodunu "X." satıştayken yeni ürün saymıştı.
 * Barkodu aynı stok kodlu satıştaki ürüne geçer; kopya arşivde kalır, yalnız barkodunu bırakır. Yazım önce kopyayı yazar
 * (barkod şubede tekil)
 */
export interface KopyaDevri {
  id: number;
  rev: number;
  barkod: string;
}

export type Islem =
  | { tur: "ekle"; satir: number; sonra: YeniUrunAlanlari }
  | { tur: "guncelle" | "arsivden_al"; satir: number; id: number; rev: number; once: Partial<UrunAlanlari>; sonra: Partial<UrunAlanlari>; veren?: KopyaDevri };

export interface Plan {
  /** Satır sırasıyla */
  islemler: Islem[];
  /** Satır sırasıyla; satırın hataları, ardından (uygulanan satırda) uyarıları */
  sorunlar: IceSorun[];
  sayilar: IceSayilar;
  /** Yazılacak ürünlerin kimlikleri (güncellenen, arşivden alınan, barkodunu bırakan kopya), artan */
  hedef: number[];
}

/** Planın önizlemede gösterilen ekleri: karmaya, uygulamaya ve sayılara girmez */
export interface PlanVeIsaretler {
  plan: Plan;
  /** Tekrar eden, geçersiz barkodlu, fiyatsız ya da kategorisiz satırlar, satır sırasıyla */
  isaretliler: IsaretliSatir[];
  /** Kayıtlı kodu nokta ile biten ve dosyada aynı kodla geçen ürün sayısı (saklı kod değişmez) */
  noktaliKayit: number;
}

export interface PlanGirdisi {
  satirlar: readonly OkunanSatir[];
  /** Şubenin bütün ürünleri (arşiv dahil) */
  katalog: readonly KatalogSatiri[];
  /** Geri almayla arşivlenmiş ve o günden beri dokunulmamış ürünler: dosyada geçerse arşivden alınır */
  geriArsivlenen: ReadonlySet<number>;
  /** Şubenin ülkesi, para birimi ve mağazanın seçtiği varsayılan KDV kodu (şube ayarı `magaza.kdv`; seçilmemişse null) */
  sube: { country: string | null; currency: string | null; vergiVarsayilani?: string | null };
  /** Kişi alış maliyetini görür ve yazar mı (yönetici); değilse maliyet plana hiç girmez */
  maliyet: boolean;
}

// ---------------------------------------------------------------- Karşılaştırma ve birleştirme

/**
 * İki değer aynı mı: nitelikler `[nitelikAnahtari(ad), değer]` çiftlerinin kümesi (sıra farkı değişiklik değil); öbürü,
 * vergi kodu da, katı eşitlik. Vergi kodunda boş ile mağazanın bugünkü oranına eşit kod AYRIDIR (sahibin kararı, 14 Aralık
 * 2026; docs/PERAKENDE-KATALOG.md §7.1, §10.6): boş kod mağazanın oranını izler, yazılmış kod ürünün kendi oranıdır ve
 * mağaza oranını değiştirince ayrışırlar. Dosyadaki "20" boş koda yazılır, "-" kodu temizler (ürün formu ve toplu işlem
 * gibi). İndirilen dosyada kendi oranı olmayan ürünün hücresi boştur (boş hücre değiştirmez): gidiş-dönüş yine 0 işlem
 */
export function ayniDeger(alan: string, a: unknown, b: unknown): boolean {
  if (alan === "nitelikler") {
    const ka = nitelikKumesi(a);
    const kb = nitelikKumesi(b);
    return ka.size === kb.size && [...ka].every((x) => kb.has(x));
  }
  if (alan === "azEsigi") return (a ?? null) === (b ?? null);
  return a === b;
}

function nitelikKumesi(v: unknown): Set<string> {
  const liste = Array.isArray(v) ? (v as UrunNiteligi[]) : [];
  return new Set(liste.map((n) => JSON.stringify([nitelikAnahtari(n.name), n.value])));
}

/**
 * Katalogdaki niteliklerle dosyanınkini birleştirir: aynı adlı (büyük/küçük harf duyarsız) nitelik yerinde değişir (katalogdaki
 * ad korunur), yeni nitelik sona eklenir, `deger: null` ("-") niteliği kaldırır; sütunu olmayan nitelik kalır
 */
export function nitelikBirlestir(katalog: readonly UrunNiteligi[], dosya: readonly { ad: string; deger: string | null }[]): UrunNiteligi[] {
  const sonuc = katalog.map((n) => ({ name: n.name, value: n.value }));
  for (const d of dosya) {
    const k = nitelikAnahtari(d.ad);
    const i = sonuc.findIndex((n) => nitelikAnahtari(n.name) === k);
    if (d.deger === null) {
      if (i >= 0) sonuc.splice(i, 1);
    } else if (i >= 0) sonuc[i] = { name: sonuc[i].name, value: d.deger };
    else sonuc.push({ name: d.ad, value: d.deger });
  }
  return sonuc;
}

/** İki ürünlü cümlede arşivdeki ürün: sözcüğü metin kurulurken dile göre yazılır (`iceSorunMetni`) */
const arsivIzi = (u: Pick<KatalogSatiri, "arsivlendiAt">) => (u.arsivlendiAt == null ? "" : `, ${ARSIVDE_IZI}`);

/** Aynı stok kodunun iki yazımını taşıyan ürünler sorunda saklanan kodlarıyla: "Ad (KOD.) / Ad (KOD)" */
const ikiYazim = (liste: readonly KatalogSatiri[]) =>
  liste
    .slice(0, 3)
    .map((u) => `${u.ad} (${u.sku}${arsivIzi(u)})`)
    .join(" / ");

/** Ürünün sorunlarda geçen adı: "Ad (barkod)" ya da "Ad (SKU)" */
function etiket(u: { ad: string; barkod: string | null; sku: string | null }): string {
  const kod = u.barkod ?? u.sku;
  return kod ? `${u.ad} (${kod})` : u.ad;
}

/** `etiket`, arşivdeki ürünü söyleyerek: "Ad (barkod, arşivde)" */
function etiketArsivli(u: KatalogSatiri): string {
  if (u.arsivlendiAt == null) return etiket(u);
  const kod = u.barkod ?? u.sku;
  return `${u.ad} (${kod ? kod + arsivIzi(u) : ARSIVDE_IZI})`;
}

function alanlariAl(u: UrunAlanlari): UrunAlanlari {
  const o = {} as Record<string, unknown>;
  for (const k of URUN_ALAN_ADLARI) o[k] = k === "nitelikler" ? u.nitelikler.map((n) => ({ name: n.name, value: n.value })) : u[k];
  return o as unknown as UrunAlanlari;
}

/** Nesnenin anahtarları sıralı kopyası (karma için; dizi sırası korunur) */
function anahtarSirali(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(anahtarSirali);
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const o = v as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(o)
        .filter((k) => o[k] !== undefined)
        .sort()
        .map((k) => [k, anahtarSirali(o[k])]),
    );
  }
  return v;
}

// ---------------------------------------------------------------- Plan

interface Durum {
  s: OkunanSatir;
  hatalar: IceSorun[];
  uyarilar: IceSorun[];
  hedef: KatalogSatiri | null;
  /** Hedef belirlendi (yeni ürün ya da bulunan ürün); belirlenemeyen satır sonraki adımlara girmez */
  belirli: boolean;
  arsivdenAl: boolean;
  /** Barkodunu bu satırın ürününe bırakan arşivdeki kopya */
  veren: KatalogSatiri | null;
  islem: Islem | null;
  degismez: boolean;
  temizlenen: number;
}

const ANAHTARLAR = ["barkod", "sku"] as const;
/** Satırın dosyadan gelen ve planın yazdığı alanları (Panel no, barkod, SKU ve nitelikler hariç) */
const DUZ_ALANLAR = [
  "ad",
  "grupKodu",
  "kategoriYolu",
  "satisBirimi",
  "fiyat",
  "listeFiyati",
  "vergiKodu",
  "alisMaliyeti",
  "menseUlke",
  "ambalajBirimi",
  "miktarBirimi",
  "siniflandirmaKodu",
  "aktif",
  "azEsigi",
] as const;

/**
 * Okunan satırlardan plan: ürün başına ekle, güncelle ya da arşivden al. Adımlar: dosya içi çift anahtar (iki satır da
 * hata); hedef (Panel no ya da barkod ve SKU, sıfırsız eşdeğer yedekli); arşiv (yalnız geri almayla arşivlenen geri gelir);
 * ürün başına tek satır; sonraki hal (boş hücre değişmez, "-" temizler, nitelik birleşir); anahtar değişimi (takas yok);
 * yeni ürün (ad ve fiyat zorunlu); değişmeyen satır işlem değildir; son kapı katalog şemaları ve ürün kuralı; uyarılar.
 * Hatası olan satır uygulanmaz
 */
export function planKur(g: PlanGirdisi): Plan {
  return planla(g).plan;
}

/** `planKur`'un planı ve önizlemenin satır işaretleri (aynı hesap, tek geçiş) */
export function planla(g: PlanGirdisi): PlanVeIsaretler {
  const { katalog, geriArsivlenen, sube, maliyet } = g;
  const byId = new Map<number, KatalogSatiri>();
  /** Kodun karşılaştırılan hali: stok kodunda sondaki nokta sayılmaz */
  const kodOf = (a: (typeof ANAHTARLAR)[number], v: string) => (a === "sku" ? noktasizStokKodu(v) : v);
  const tam = { barkod: new Map<string, KatalogSatiri[]>(), sku: new Map<string, KatalogSatiri[]>() };
  const rakam = { barkod: new Map<string, KatalogSatiri[]>(), sku: new Map<string, KatalogSatiri[]>() };
  const ekle = (m: Map<string, KatalogSatiri[]>, k: string, u: KatalogSatiri) => {
    const liste = m.get(k);
    if (liste) liste.push(u);
    else m.set(k, [u]);
  };
  for (const u of katalog) {
    byId.set(u.id, u);
    for (const a of ANAHTARLAR) {
      if (!u[a]) continue;
      const v = kodOf(a, u[a]);
      ekle(tam[a], v, u);
      const r = rakamAnahtari(v);
      if (r !== null) ekle(rakam[a], r, u);
    }
  }
  /**
   * Kodun ürünleri: aynı kod; yoksa sıfırsız eşdeğer tek kodu gösteriyorsa o. Birden çok ürün yalnız stok kodunun iki yazımı
   * ("X" ve "X.") iki ayrı üründeyse döner; biri dışında hepsi arşivdeyse satışta olandır
   */
  const bul = (a: (typeof ANAHTARLAR)[number], v: string): readonly KatalogSatiri[] => {
    let liste = tam[a].get(kodOf(a, v));
    if (!liste) {
      const r = rakamAnahtari(kodOf(a, v));
      liste = r === null ? undefined : rakam[a].get(r);
      if (!liste || new Set(liste.map((u) => kodOf(a, u[a]!))).size > 1) return [];
    }
    const acik = liste.length > 1 ? liste.filter((u) => u.arsivlendiAt == null) : liste;
    return acik.length === 1 ? acik : liste;
  };
  /** Kod P'den başka bir ürünün mü: o ürün, değilse null (P kodun yazımlarından birini taşıyorsa kendi kodudur) */
  const baskasinda = (a: (typeof ANAHTARLAR)[number], v: string, P: KatalogSatiri): KatalogSatiri | null => {
    if (P[a] && kodOf(a, P[a]) === kodOf(a, v)) return null;
    const liste = bul(a, v);
    return liste.some((u) => u.id === P.id) ? null : (liste[0] ?? null);
  };

  /** İki yazım aynı stok kodu mu: sondaki nokta ve rakamlı kodda baştaki sıfır sayılmaz */
  const ayniKod = (x: string, y: string): boolean => {
    const [a, b] = [kodOf("sku", x), kodOf("sku", y)];
    return a === b || (rakamAnahtari(a) !== null && rakamAnahtari(a) === rakamAnahtari(b));
  };
  /** Ürünün stok kodunu (sondaki nokta sayılmadan) taşıyan, satıştan kalkmamış öbür ürünler */
  const acikIkizler = (Q: KatalogSatiri): KatalogSatiri[] =>
    Q.sku ? (tam.sku.get(kodOf("sku", Q.sku)) ?? []).filter((u) => u.id !== Q.id && u.arsivlendiAt == null) : [];
  /** Geri alınan içe aktarmanın arşivde bıraktığı ve o günden beri dokunulmamış ürün */
  const geriKopya = (u: KatalogSatiri | null): u is KatalogSatiri => !!u && u.arsivlendiAt != null && geriArsivlenen.has(u.id);
  /** Kopyanın barkodu satıştaki ürüne geçer; kendi barkodu olan ürününki değişmez, satır ne yapılacağını söyler */
  const devret = (d: Durum, kopya: KatalogSatiri, P: KatalogSatiri): boolean => {
    if (P.barkod === null) {
      d.veren = kopya;
      return true;
    }
    hataEkle(d, "arsiv_kopyasinda", { sutun: "barkod", param: { kopya: etiketArsivli(kopya), urun: etiket(P) }, deger: kopya.barkod! });
    return false;
  };
  const ikizHatasi = (d: Durum, kopya: KatalogSatiri, ikizler: readonly KatalogSatiri[]) =>
    hataEkle(d, "arsivde_ikiz", { param: { kopya: etiketArsivli(kopya), urun: ikizler.slice(0, 3).map(etiket).join(" / ") } });

  const durumlar: Durum[] = g.satirlar.map((s) => ({
    s,
    hatalar: s.sorunlar.filter((x) => x.seviye === "hata"),
    // Okumanın uyarıları (yalnız tedarikçi dökümünün ön geçişi yazar; şablon dosyasında hiç yok)
    uyarilar: s.sorunlar.filter((x) => x.seviye === "uyari"),
    hedef: null,
    belirli: false,
    arsivdenAl: false,
    veren: null,
    islem: null,
    degismez: false,
    temizlenen: 0,
  }));
  const hataEkle = (d: Durum, kod: IceSorunKodu, o: { sutun?: string | null; param?: Record<string, string | number>; deger?: string; metin?: string } = {}) => {
    if (d.hatalar.some((x) => x.kod === kod && x.sutun === (o.sutun ?? null))) return;
    if (d.hatalar.length >= ICE_SATIR_SORUN_EN_COK) return;
    d.hatalar.push(iceSorun(kod, { satir: d.s.satir, ...o }));
  };
  const uyariEkle = (d: Durum, kod: IceSorunKodu, o: { sutun?: string | null; param?: Record<string, string | number>; deger?: string } = {}) => {
    d.uyarilar.push(iceSorun(kod, { satir: d.s.satir, ...o }));
  };

  /**
   * Satırlar katalogdaki iki yazımın ("X" ve "X.") kendi satırları mı: her satır ürününü Panel no ya da barkoduyla söylüyor,
   * ürün bu kodu zaten taşıyor ve ürünler ayrı. Tekrar değildir; indirilen dosya olduğu gibi yüklenebilir
   */
  const ikiYazimSatirlari = (grup: readonly Durum[]): boolean => {
    const kod = grup[0].s.alanlar.sku;
    const idler = new Set<number>();
    for (const d of grup) {
      const { panelNo, barkod, sku } = d.s.alanlar;
      const u = typeof panelNo === "number" ? byId.get(panelNo) : typeof barkod === "string" ? tam.barkod.get(barkod)?.[0] : undefined;
      if (!u?.sku || sku !== kod || kodOf("sku", u.sku) !== kod) return false;
      idler.add(u.id);
    }
    return idler.size === grup.length;
  };

  // 1. Dosya içi çiftler: Panel no, barkod ve SKU (rakamsa sıfırsız anahtarla)
  const ciftler = (alan: "panelNo" | "barkod" | "sku", anahtar: (d: Durum) => string | null) => {
    const gruplar = new Map<string, Durum[]>();
    for (const d of durumlar) {
      const k = anahtar(d);
      if (k !== null) gruplar.set(k, [...(gruplar.get(k) ?? []), d]);
    }
    for (const grup of gruplar.values()) {
      if (grup.length < 2 || (alan === "sku" && ikiYazimSatirlari(grup))) continue;
      for (const d of grup) {
        const digerleri = grup.filter((x) => x !== d).slice(0, 3).map((x) => x.s.satir);
        hataEkle(d, "dosyada_cift", { sutun: alan, param: { alan, satirlar: digerleri.join(", ") }, deger: String(d.s.alanlar[alan]) });
      }
    }
  };
  ciftler("panelNo", (d) => (typeof d.s.alanlar.panelNo === "number" ? String(d.s.alanlar.panelNo) : null));
  for (const a of ANAHTARLAR) {
    ciftler(a, (d) => {
      const v = d.s.alanlar[a];
      return typeof v === "string" ? (rakamAnahtari(v) ?? v) : null;
    });
  }

  // 2. Hedef; 3. arşiv
  for (const d of durumlar) {
    const a = d.s.alanlar;
    if (d.s.sorunlar.some((x) => x.sutun === "panelNo" || x.sutun === "barkod" || x.sutun === "sku")) continue;
    const pn = typeof a.panelNo === "number" ? a.panelNo : null;
    const bk = typeof a.barkod === "string" ? a.barkod : null;
    const sk = typeof a.sku === "string" ? a.sku : null;
    if (pn === null && bk === null && sk === null) {
      hataEkle(d, "anahtar_yok");
      continue;
    }
    let P: KatalogSatiri | null;
    if (pn !== null) {
      P = byId.get(pn) ?? null;
      if (!P) {
        hataEkle(d, "panel_no_yok", { sutun: "panelNo", param: { panelNo: pn }, deger: String(pn) });
        continue;
      }
      for (const [alan, v] of [["barkod", bk], ["sku", sk]] as const) {
        if (v === null) continue;
        const x = baskasinda(alan, v, P);
        if (!x) continue;
        if (alan === "barkod" && geriKopya(x) && acikIkizler(x).some((u) => u.id === P!.id)) devret(d, x, P);
        else hataEkle(d, "anahtar_baska_urunde", { sutun: alan, param: { alan, urun: etiketArsivli(x) }, deger: v });
      }
    } else {
      let pb = bk === null ? null : (bul("barkod", bk)[0] ?? null);
      const ps = sk === null ? [] : bul("sku", sk);
      if (geriKopya(pb)) {
        // Aynı stok kodlu ürün satıştaysa satır onundur; kopyanın barkodu ona geçer
        const ikizler = acikIkizler(pb);
        if (ikizler.length && (sk === null || ps.some((u) => ikizler.includes(u)))) {
          if (ikizler.length > 1) {
            ikizHatasi(d, pb, ikizler);
            continue;
          }
          if (!devret(d, pb, ikizler[0])) continue;
          pb = ikizler[0];
        }
      }
      if (pb && ps.length && !ps.some((u) => u.id === pb.id)) {
        hataEkle(d, "iki_urun", { param: { barkodUrun: etiketArsivli(pb), skuUrun: etiketArsivli(ps[0]) } });
        continue;
      }
      if (!pb && ps.length > 1) {
        hataEkle(d, "stok_kodu_iki_urunde", { sutun: "sku", param: { urunler: ikiYazim(ps) }, deger: sk! });
        continue;
      }
      P = pb ?? ps[0] ?? null;
    }
    d.hedef = P;
    d.belirli = true;
    if (P && P.arsivlendiAt != null) {
      // Satır kopyaya yeni bir kod vermiyorsa kodu satıştaki ürününkiyle aynı kalır: ikisi birden satışa açılmaz
      const ikizler = geriKopya(P) && (sk === null || !P.sku || ayniKod(sk, P.sku)) ? acikIkizler(P) : [];
      if (ikizler.length) ikizHatasi(d, P, ikizler);
      else if (geriKopya(P)) d.arsivdenAl = true;
      else hataEkle(d, "arsivde", { param: { urun: etiket(P) } });
    }
  }

  // 4. Ürün başına tek satır
  const urunSatirlari = new Map<number, Durum[]>();
  for (const d of durumlar) for (const u of [d.hedef, d.veren]) if (u) urunSatirlari.set(u.id, [...(urunSatirlari.get(u.id) ?? []), d]);
  for (const grup of urunSatirlari.values()) {
    if (grup.length < 2) continue;
    const satirlar = grup.slice(0, 5).map((x) => x.s.satir).join(", ");
    for (const d of grup) if (!d.hatalar.some((x) => x.kod === "dosyada_cift")) hataEkle(d, "ayni_urun", { param: { satirlar } });
  }

  // Kategori mağazadaki yazımıyla yazılır; dosyanın açtığı yeni kategorinin yazımını ilk satırı belirler
  const yazim = new KategoriYazimi(katalog.map((u) => ({ yol: u.kategoriYolu })), sube.country);
  const kategori = (yol: unknown): unknown => {
    if (typeof yol !== "string") return yol;
    const kayitli = yazim.uydur(yol);
    yazim.ekle(kayitli);
    return kayitli;
  };

  // 5–10. Sonraki hal, yeni ürün, değişiklik, son kapı, uyarılar
  for (const d of durumlar) {
    if (!d.belirli) continue;
    if (d.hedef) guncellemeKur(d);
    else yeniKur(d);
  }

  function guncellemeKur(d: Durum) {
    const P = d.hedef!;
    const a = d.s.alanlar as Record<string, unknown>;
    const sonra = alanlariAl(P);
    const s = sonra as unknown as Record<string, unknown>;
    for (const k of DUZ_ALANLAR) {
      if (k === "alisMaliyeti" && !maliyet) continue;
      if (k in a) s[k] = k === "kategoriYolu" ? kategori(a[k]) : a[k];
    }
    if (d.s.nitelikler.length) {
      const n = nitelikBirlestir(P.nitelikler, d.s.nitelikler);
      const e = niteliklerHatasi(n);
      if (e) hataEkle(d, "sema", { metin: e });
      sonra.nitelikler = n;
    }
    for (const k of ANAHTARLAR) {
      const v = a[k];
      if (typeof v !== "string" || v === P[k]) continue;
      if (k === "barkod" && d.veren) {
        const saklanan = d.veren.barkod!;
        s[k] = saklanan;
        if (v !== saklanan) uyariEkle(d, "sifir_farki", { sutun: k, param: { alan: k, saklanan }, deger: v });
        uyariEkle(d, "barkod_devralindi", { sutun: k, param: { barkod: saklanan }, deger: v });
        continue;
      }
      const eski = P[k];
      const eskiKod = eski ? kodOf(k, eski) : null;
      // Yalnız sondaki noktası farklı stok kodu aynı koddur: saklı kod yerinde kalır, değişiklik sayılmaz
      if (eskiKod === kodOf(k, v)) continue;
      if (eskiKod && rakamAnahtari(kodOf(k, v)) !== null && rakamAnahtari(kodOf(k, v)) === rakamAnahtari(eskiKod)) {
        uyariEkle(d, "sifir_farki", { sutun: k, param: { alan: k, saklanan: eski! }, deger: v });
        continue;
      }
      const x = baskasinda(k, v, P);
      if (x) {
        // Panel no'lu satırda kopyanın cümlesi yazıldıysa ikincisi yazılmaz
        if (d.hatalar.some((h) => h.kod === "arsiv_kopyasinda" && h.sutun === k)) continue;
        hataEkle(d, "anahtar_baska_urunde", { sutun: k, param: { alan: k, urun: etiketArsivli(x) }, deger: v });
        continue;
      }
      // Barkod yerine kod (harf ya da işaret) kayıtlı geçerli barkodun üstüne yazılmaz: eski etiket okutulunca ürün yine bulunur
      if (k === "barkod" && eski && dosyaBarkoduSorunu(v)?.kod === "barkod_rakam_degil" && gecerliBarkodu(P)) {
        uyariEkle(d, "barkod_korundu", { sutun: k, param: { saklanan: eski }, deger: v });
        continue;
      }
      s[k] = v;
      if (k === "barkod" && eski) uyariEkle(d, "barkod_degisti", { sutun: k, param: { eski, yeni: v }, deger: v });
    }
    const once: Record<string, unknown> = {};
    const yeni: Record<string, unknown> = {};
    for (const k of URUN_ALAN_ADLARI) {
      if (k === "alisMaliyeti" && !maliyet) continue;
      if (ayniDeger(k, s[k], P[k])) continue;
      once[k] = P[k] ?? null;
      yeni[k] = s[k];
      if (k === "nitelikler") d.temizlenen += P.nitelikler.filter((n) => !sonra.nitelikler.some((m) => nitelikAnahtari(m.name) === nitelikAnahtari(n.name))).length;
      else if (s[k] === null && P[k] !== null) d.temizlenen++;
    }
    const degisen = Object.keys(yeni);
    if (!degisen.length && !d.arsivdenAl) {
      d.degismez = true;
      return;
    }
    if (degisen.length) {
      const r = urunDuzenlemeSemasi.safeParse(yeni);
      if (!r.success) hataEkle(d, "sema", { metin: semaHatasi(r.error) });
    }
    const kural = urunKuraliHatasi({ fiyat: sonra.fiyat, listeFiyati: sonra.listeFiyati, vergiKodu: sonra.vergiKodu }, sube);
    if (kural) hataEkle(d, "kural", { metin: kural });
    if ("barkod" in yeni && typeof yeni.barkod === "string") barkodUyarisi(d, yeni.barkod);
    if ("fiyat" in yeni) fiyatUyarisi(d, P.fiyat, sonra.fiyat);
    d.islem = {
      tur: d.arsivdenAl ? "arsivden_al" : "guncelle",
      satir: d.s.satir,
      id: P.id,
      rev: P.rev,
      once: once as Partial<UrunAlanlari>,
      sonra: yeni as Partial<UrunAlanlari>,
      ...(d.veren ? { veren: { id: d.veren.id, rev: d.veren.rev, barkod: d.veren.barkod! } } : {}),
    };
  }

  function yeniKur(d: Durum) {
    const a = d.s.alanlar as Record<string, unknown>;
    // Hücresi zaten hatalı olan alan eksik diye ikinci kez yazılmaz
    const eksik = (["ad", "fiyat"] as const).filter((k) => (a[k] === undefined || a[k] === null) && !d.hatalar.some((h) => h.sutun === k));
    if (eksik.length) {
      hataEkle(d, "yeni_urun_eksik", { param: { alanlar: eksik.join(", ") } });
      return;
    }
    if (a.ad == null || a.fiyat == null) return;
    const girdi: Record<string, unknown> = {
      satisBirimi: "adet",
      aktif: true,
      nitelikler: d.s.nitelikler.filter((n) => n.deger !== null).map((n) => ({ name: n.ad, value: n.deger! })),
    };
    for (const k of [...ANAHTARLAR, ...DUZ_ALANLAR]) {
      if (k === "alisMaliyeti" && !maliyet) continue;
      if (k in a) girdi[k] = k === "kategoriYolu" ? kategori(a[k]) : a[k];
    }
    // Tedarikçi dökümünün önerdiği kategori yalnız yeni üründe ve dosyada kategori sütunu yoksa
    if (!("kategoriYolu" in a) && d.s.yeniKategori !== undefined) girdi.kategoriYolu = kategori(d.s.yeniKategori);
    const r = urunOlusturmaSemasi.safeParse(girdi);
    if (!r.success) {
      hataEkle(d, "sema", { metin: semaHatasi(r.error) });
      return;
    }
    const sonra: YeniUrunAlanlari = {
      ad: r.data.ad,
      barkod: r.data.barkod ?? null,
      sku: r.data.sku ?? null,
      grupKodu: r.data.grupKodu ?? null,
      nitelikler: r.data.nitelikler ?? [],
      kategoriYolu: r.data.kategoriYolu ?? null,
      satisBirimi: r.data.satisBirimi ?? "adet",
      fiyat: r.data.fiyat,
      listeFiyati: r.data.listeFiyati ?? null,
      vergiKodu: r.data.vergiKodu ?? null,
      ...(maliyet ? { alisMaliyeti: r.data.alisMaliyeti ?? null } : {}),
      menseUlke: r.data.menseUlke ?? null,
      ambalajBirimi: r.data.ambalajBirimi ?? null,
      miktarBirimi: r.data.miktarBirimi ?? null,
      siniflandirmaKodu: r.data.siniflandirmaKodu ?? null,
      aktif: r.data.aktif ?? true,
      ...(r.data.azEsigi != null ? { azEsigi: r.data.azEsigi } : {}),
    };
    const kural = urunKuraliHatasi(sonra, sube);
    if (kural) hataEkle(d, "kural", { metin: kural });
    if (sonra.barkod) barkodUyarisi(d, sonra.barkod);
    if (sonra.fiyat === 0) uyariEkle(d, "fiyat_sifir", { sutun: "fiyat" });
    d.islem = { tur: "ekle", satir: d.s.satir, sonra };
  }

  function barkodUyarisi(d: Durum, b: string) {
    const x = dosyaBarkoduSorunu(b);
    if (x) uyariEkle(d, x.kod, { sutun: "barkod", param: gecerliBarkodu(d.hedef) ? { ...x.param, sonuc: "degistirir" satisfies BarkodSonucu } : x.param, deger: b });
  }

  function fiyatUyarisi(d: Durum, eski: number, yeni: number) {
    if (yeni === 0) uyariEkle(d, "fiyat_sifir", { sutun: "fiyat" });
    else if (eski > 0 && Math.abs(yeni - eski) > eski / 2) uyariEkle(d, "fiyat_sicrama", { sutun: "fiyat", param: { eski, yeni, para: sube.currency ?? "" } });
  }

  // Aynı dosya bir stok kodunun iki yazımını da arşivden alıyor: ikisi de döner (hangisinin fazla olduğu bilinmez), satırları söyler
  const donen = new Map<string, Durum[]>();
  for (const d of durumlar) {
    if (d.hatalar.length || d.islem?.tur !== "arsivden_al") continue;
    const sku = d.islem.sonra.sku ?? d.hedef!.sku;
    if (sku) donen.set(noktasizStokKodu(sku), [...(donen.get(noktasizStokKodu(sku)) ?? []), d]);
  }
  for (const grup of donen.values()) {
    if (grup.length < 2) continue;
    for (const d of grup) {
      const oburleri = grup.filter((x) => x !== d).slice(0, 3).map((x) => {
        const i = x.islem as Exclude<Islem, { tur: "ekle" }>;
        return `${i.sonra.ad ?? x.hedef!.ad} (${i.sonra.sku ?? x.hedef!.sku})`;
      });
      uyariEkle(d, "arsivden_ikiz", { sutun: "sku", param: { urun: oburleri.join(" / ") } });
    }
  }

  // 11. Sonuç: hatası olan satır uygulanmaz
  const islemler: Islem[] = [];
  const sorunlar: IceSorun[] = [];
  const sayilar: IceSayilar = {
    satir: durumlar.length,
    yeni: 0,
    guncel: 0,
    arsivden: 0,
    degismeyen: 0,
    hatali: 0,
    uyarili: 0,
    dosyadaOlmayan: 0,
    temizlenen: 0,
    alanlar: {},
    uyariKodlari: {},
  };
  for (const d of durumlar) {
    sorunlar.push(...d.hatalar);
    if (d.hatalar.length) {
      sayilar.hatali++;
      continue;
    }
    sorunlar.push(...d.uyarilar);
    if (d.uyarilar.length) sayilar.uyarili++;
    for (const u of new Set(d.uyarilar.map((x) => x.kod))) sayilar.uyariKodlari[u] = (sayilar.uyariKodlari[u] ?? 0) + 1;
    if (d.degismez) {
      sayilar.degismeyen++;
      continue;
    }
    if (!d.islem) continue;
    islemler.push(d.islem);
    if (d.islem.tur === "ekle") sayilar.yeni++;
    else {
      if (d.islem.tur === "arsivden_al") sayilar.arsivden++;
      else sayilar.guncel++;
      for (const k of Object.keys(d.islem.sonra)) sayilar.alanlar[k] = (sayilar.alanlar[k] ?? 0) + 1;
      sayilar.temizlenen += d.temizlenen;
    }
  }
  // Satırı uygulanmayan ürün de dosyadadır: hedefi belirlenemeyen satırın okunan Panel no, barkod ve SKU'sunun gösterdiği ürünler
  const bagli = new Set(
    durumlar.flatMap((d) => {
      if (d.hedef) return [d.hedef.id];
      const { panelNo, barkod, sku } = d.s.alanlar;
      const bulunan = [...(typeof barkod === "string" ? bul("barkod", barkod) : []), ...(typeof sku === "string" ? bul("sku", sku) : [])];
      return [...(typeof panelNo === "number" ? [panelNo] : []), ...bulunan.flatMap((u) => [u.id, ...(geriKopya(u) ? acikIkizler(u).map((x) => x.id) : [])])];
    }),
  );
  sayilar.dosyadaOlmayan = katalog.filter((u) => u.arsivlendiAt == null && !bagli.has(u.id)).length;
  const hedef = islemler.flatMap((i) => (i.tur === "ekle" ? [] : [i.id, ...(i.veren ? [i.veren.id] : [])])).sort((x, y) => x - y);
  return {
    plan: { islemler, sorunlar, sayilar, hedef },
    isaretliler: durumlar.flatMap((d) => isaretliSatir(d) ?? []),
    noktaliKayit: new Set(
      durumlar.flatMap((d) => {
        const kayitli = d.hedef?.sku;
        return kayitli && noktasizStokKodu(kayitli) !== kayitli && noktasizStokKodu(kayitli) === d.s.alanlar.sku ? [d.hedef!.id] : [];
      }),
    ).size,
  };
}

// ---------------------------------------------------------------- Satır işaretleri

const TEKRAR_KODLARI: ReadonlySet<IceSorunKodu> = new Set(["dosyada_cift", "ayni_urun", "dokum_eski_fatura"]);
const FIYAT_KODLARI: ReadonlySet<IceSorunKodu> = new Set(["yeni_urun_eksik", "fiyat_sifir"]);

/** Birleşen satırların numaralarından cümlede yazılanlar (sayısı hep tam) */
const BIRLESEN_NO_EN_COK = 20;

/**
 * Satırın işaretleri ya da null (işaretsiz): dosyada tekrar eden (tedarikçi dökümünde öbür satırları kendisiyle birleşen satır
 * dahil), barkodu geçersiz, aktarmadan sonra fiyatı ya da kategorisi olmayan satır. Fiyat ve kategori ürünün aktarmadan sonraki
 * halidir: boş hücre var olan ürünün değerini değiştirmez, o yüzden fiyatı olan ürünün boş fiyat hücresi fiyatsız sayılmaz;
 * uygulanmayan satırda kayıtlı ürün olduğu gibi kalır; ürünü belirlenemeyen satır ikisinde de sayılmaz. Bir satır birden çok işaret alabilir; `nedenler` işaretlerin
 * cümleleri (kategorisizin nedeni işaretin kendisidir)
 */
function isaretliSatir(d: Durum): IsaretliSatir | null {
  const a = d.s.alanlar;
  const P = d.hedef;
  const hepsi = [...d.hatalar, ...d.uyarilar];
  const isaretler: SatirIsareti[] = [];
  const nedenler: IceSorun[] = [];
  const durum = satirDurumu(d);

  const tekrar = hepsi.filter((x) => TEKRAR_KODLARI.has(x.kod));
  const birlesen = d.s.birlesen ?? [];
  if (birlesen.length) {
    const satirlar = birlesen.slice(0, BIRLESEN_NO_EN_COK).join(", ") + (birlesen.length > BIRLESEN_NO_EN_COK ? ", …" : "");
    tekrar.push(iceSorun("dokum_birlesen", { satir: d.s.satir, param: { sayi: birlesen.length, satirlar } }));
  }
  if (tekrar.length) {
    isaretler.push("tekrar");
    nedenler.push(...tekrar);
  }

  // Hücresi okunamayan barkod (tarih, bilimsel gösterim, bozuk sayı) ya da okunan ama barkod numarası olmayan kod
  const okunmayan = d.s.sorunlar.filter((x) => x.seviye === "hata" && x.sutun === "barkod");
  // Baştaki sıfırı düşmüş kod yazılmaz, kayıtlı barkod kalır: geçersiz sayılmaz
  const kayitliKaldi = d.uyarilar.some((x) => x.kod === "sifir_farki" && x.sutun === "barkod");
  const b = typeof a.barkod === "string" && !kayitliKaldi ? dosyaBarkoduSorunu(a.barkod) : null;
  if (okunmayan.length || b) {
    isaretler.push("barkod");
    nedenler.push(...okunmayan);
    const korunan = durum === "uygulanmayan" ? undefined : d.uyarilar.find((x) => x.kod === "barkod_korundu");
    // Kod yazılmıyorsa cümle "yazılır" demez: satır uygulanmıyor ya da ürünün kayıtlı barkodu zaten bu
    const yazilir = durum !== "uygulanmayan" && !!d.islem && "barkod" in d.islem.sonra;
    const sonuc: BarkodSonucu = durum === "uygulanmayan" ? "uygulanmaz" : !yazilir ? "kayitli" : gecerliBarkodu(P) ? "degistirir" : "yazilir";
    if (korunan) nedenler.push(korunan);
    else if (b) nedenler.push(iceSorun(b.kod, { satir: d.s.satir, sutun: "barkod", param: { ...b.param, sonuc }, deger: a.barkod! }));
    // Kayıtlı barkod gidiyor: eskisi ve yenisi bu grupta da görünür
    if (yazilir) nedenler.push(...d.uyarilar.filter((x) => x.kod === "barkod_degisti"));
  }

  const yazilmaz = durum === "uygulanmayan" && P !== null;
  const fiyat = (yazilmaz ? null : a.fiyat) ?? P?.fiyat ?? null;
  if (d.belirli && !fiyat) {
    isaretler.push("fiyatsiz");
    nedenler.push(...hepsi.filter((x) => FIYAT_KODLARI.has(x.kod) || (x.seviye === "hata" && x.sutun === "fiyat")));
  }

  const kategori = a.kategoriYolu !== undefined && !yazilmaz ? a.kategoriYolu : P ? P.kategoriYolu : (d.s.yeniKategori ?? null);
  if (d.belirli && !kategori) isaretler.push("kategorisiz");

  if (!isaretler.length) return null;
  return {
    satir: d.s.satir,
    durum,
    isaretler,
    ad: a.ad ?? P?.ad ?? null,
    barkod: a.barkod ?? okunmayan[0]?.deger ?? P?.barkod ?? null,
    sku: a.sku ?? P?.sku ?? null,
    nedenler,
  };
}

/** Satırın ürününün kayıtlı barkodu geçerli bir barkod numarası mı: harfli kod onun üstüne yazılmaz, sorunlu numara yazılınca yitirilir */
const gecerliBarkodu = (P: KatalogSatiri | null): boolean => !!P?.barkod && dosyaBarkoduSorunu(P.barkod) === null;

function satirDurumu(d: Durum): SatirDurumu {
  if (d.hatalar.length) return "uygulanmayan";
  if (!d.islem) return "degismeyen";
  return d.islem.tur === "ekle" ? "yeni" : d.islem.tur === "arsivden_al" ? "arsivden" : "degisen";
}

/**
 * Planın kararlı özü (sunucu sha256'sını alır): işlem türü, satır, ürün, rev ve sonraki alanlar; satır sırasından ve nesne
 * anahtarlarının sırasından bağımsız. Önizleme ile uygulama arasında bu öz değişirse uygulama hiçbir şey yazmaz. Az kalan
 * eşiği yazan satırda eski eşik de özdedir: yalnız eşik değişince `rev` artmaz, aradaki değişikliği bu yakalar. Barkodunu
 * bırakan kopya da özdedir (yalnız devri olan satırda: öbür planların karması değişmez)
 */
export function planOzu(plan: Pick<Plan, "islemler">): string {
  const satirlar = plan.islemler.map((i) => [i.tur, i.satir, i.tur === "ekle" ? null : i.id, i.tur === "ekle" ? null : i.rev, anahtarSirali(i.sonra), ...(i.tur !== "ekle" && Object.hasOwn(i.sonra, "azEsigi") ? [i.once.azEsigi ?? null] : []), ...(i.tur !== "ekle" && i.veren ? [{ veren: [i.veren.id, i.veren.rev] }] : [])] as const);
  satirlar.sort((x, y) => x[1] - y[1] || String(x[0]).localeCompare(String(y[0])) || (x[2] ?? 0) - (y[2] ?? 0));
  return JSON.stringify(satirlar);
}

/**
 * Planın değişiklik satırları (ekranda ilk 50, raporda hepsi): yeni üründe alan farkı yok; güncellemede [eski, yeni].
 * Maliyet görmeyen kişide alış maliyeti hiç geçmez
 */
export function degisiklikSatirlari(plan: Pick<Plan, "islemler">, katalog: readonly KatalogSatiri[], maliyet: boolean): DegisiklikSatiri[] {
  const byId = new Map(katalog.map((u) => [u.id, u]));
  return plan.islemler.map((i) => {
    if (i.tur === "ekle") return { satir: i.satir, islem: "ekle", urunId: null, ad: i.sonra.ad, barkod: i.sonra.barkod, sku: i.sonra.sku, alanlar: {} };
    const u = byId.get(i.id);
    const alanlar: Record<string, [unknown, unknown]> = {};
    for (const k of URUN_ALAN_ADLARI) {
      if (!(k in i.sonra) || (k === "alisMaliyeti" && !maliyet)) continue;
      alanlar[k] = [i.once[k] ?? null, i.sonra[k] ?? null];
    }
    return {
      satir: i.satir,
      islem: i.tur,
      urunId: i.id,
      ad: i.sonra.ad ?? u?.ad ?? "",
      barkod: i.sonra.barkod !== undefined ? i.sonra.barkod : (u?.barkod ?? null),
      sku: i.sonra.sku !== undefined ? i.sonra.sku : (u?.sku ?? null),
      alanlar,
    };
  });
}

/**
 * Ekranda gösterilen satırların (ilk `enCok`; `turBasina` verilirse her işlem türünün ilk `turBasina`'sı da) fiyatı ve
 * varyantı: aynı adlı renk ve bedenler adından ayırt edilmez. Değer ürünün aktarmadan sonraki hâlidir; alış maliyeti hiç geçmez
 */
export function urunBilgisiEkle(
  satirlar: readonly DegisiklikSatiri[],
  plan: Pick<Plan, "islemler">,
  katalog: readonly KatalogSatiri[],
  enCok: number,
  turBasina = 0,
): DegisiklikSatiri[] {
  const byId = new Map(katalog.map((u) => [u.id, u]));
  const sira = new Map<DegisiklikSatiri["islem"], number>();
  return satirlar.map((d, n) => {
    const k = sira.get(d.islem) ?? 0;
    sira.set(d.islem, k + 1);
    if (n >= enCok && k >= turBasina) return d;
    const i = plan.islemler[n];
    const u = i.tur === "ekle" ? undefined : byId.get(i.id);
    return { ...d, urun: { fiyat: i.sonra.fiyat ?? u?.fiyat ?? null, nitelikler: i.sonra.nitelikler ?? u?.nitelikler ?? [] } };
  });
}

// ---------------------------------------------------------------- Geri alma

/** Aktarmanın ürün başına günlük kaydı (geri almanın tek doğru kaynağı) */
export interface AktarmaKaydi {
  urunId: number;
  satirNo: number;
  islem: "eklendi" | "guncellendi" | "arsivden_alindi";
  /** Yalnız değişen alanların eski değeri (eklendi'de null) */
  once: Partial<UrunAlanlari> | null;
  sonra: Partial<UrunAlanlari>;
  revSonra: number;
}

export type GeriAlmaKarari = "geri_alindi" | "arsivlendi" | "atlandi_degisti" | "atlandi_cakisma" | "atlandi_stok";

export interface GeriAlmaAdimi {
  urunId: number;
  satirNo: number;
  karar: GeriAlmaKarari;
  /** Ürünün güncel rev'i (yazımın koşulu); ürün yoksa null */
  rev: number | null;
  /** Geri yazılacak alanlar (geri_alindi ve arsivden_alindi'nin arşivlenmesi); yoksa null */
  once: Partial<UrunAlanlari> | null;
  /** Ürün arşive kalkar mı */
  arsivle: boolean;
  /** Ürünün güncel adı (atlananlar listesi) */
  ad: string;
  /** Barkodunu bırakmış arşivdeki kopya: sayılarda ve atlananlarda ayrıca geçmez, satıştaki ürünle birlikte anlatılır */
  veren?: true;
}

export interface GeriAlmaPlani {
  adimlar: GeriAlmaAdimi[];
  geriDonen: number;
  arsivlenen: number;
  atlanan: { degisti: number; cakisma: number; stok: number };
}

/** Geri almanın baktığı kod sahibi; `arsivlendiAt` yoksa satışta sayılır */
type KodSahibi = Pick<KatalogSatiri, "id" | "barkod" | "sku"> & { arsivlendiAt?: KatalogSatiri["arsivlendiAt"] };

/** Alan başına ürün kimlikleri */
export type KodlariAyniKalan = Readonly<Record<(typeof ANAHTARLAR)[number], ReadonlySet<number>>>;

/** Kodun sahipleri: aynen aynı kodunki (arşiv dahil tekil) ve öbür yazımlarınkiler (stok kodunda sondaki nokta, barkodda denk hane sayıları) */
function kodSahipleri(urunler: readonly KodSahibi[]) {
  const tam = { barkod: new Map<string, KodSahibi>(), sku: new Map<string, KodSahibi>() };
  const noktasiz = new Map<string, KodSahibi[]>();
  for (const u of urunler) {
    if (u.barkod) tam.barkod.set(u.barkod, u);
    if (!u.sku) continue;
    tam.sku.set(u.sku, u);
    const v = noktasizStokKodu(u.sku);
    const liste = noktasiz.get(v);
    if (liste) liste.push(u);
    else noktasiz.set(v, [u]);
  }
  const obur = (alan: (typeof ANAHTARLAR)[number], kod: string): KodSahibi[] =>
    alan === "sku"
      ? (noktasiz.get(noktasizStokKodu(kod)) ?? []).filter((u) => u.sku !== kod)
      : barkodDenkleri(kod).flatMap((x) => (x === kod ? [] : (tam.barkod.get(x) ?? [])));
  return { tam: (alan: (typeof ANAHTARLAR)[number], kod: string) => tam[alan].get(kod), obur };
}

/**
 * Geri alınacak kodun öbür yazımını bugün satışta taşıyan ürünler: sunucu bunların kodu aktarmadan önce de böyle miydi diye ürün
 * geçmişine bakar (`geriAlmaPlani`'nın `oncedenDe`'si). Çoğu geri almada boş
 */
export function oburYazimSahipleri(kayitlar: readonly AktarmaKaydi[], katalog: readonly KatalogSatiri[]): number[] {
  const { obur } = kodSahipleri(katalog);
  const out = new Set<number>();
  for (const k of kayitlar)
    for (const alan of ANAHTARLAR) {
      const eski = k.once?.[alan];
      if (typeof eski === "string") for (const u of obur(alan, eski)) if (u.id !== k.urunId && u.arsivlendiAt == null) out.add(u.id);
    }
  return [...out].sort((x, y) => x - y);
}

/**
 * Geri almanın ürün başına kararı. Sonradan değişmiş ürün (rev farklı, ya da aktarmanın yazdığı az kalan eşiği artık başka) atlanır; eski barkodu ya da SKU'su şimdi başka bir
 * üründe olan ürün atlanır (çakışma): aynen aynı kod arşivdeki üründe de olsa (şubede tekil), öbür yazımı ("X" ve "X.", 12 ve 13
 * hane) yalnız geri almadan sonra ikisi de satışta kalacaksa ve öbür ürün bu kodu aktarmadan önce taşımıyorsa (`oncedenDe`:
 * satıştaki ikizlik aktarmadan eskiyse geri alma onu olduğu gibi bırakır; bilinmiyorsa çakışma sayılır); öbür ürünü bu geri alma
 * arşive kaldırıyorsa da ikisi satışta kalmaz; stok belgesine ya da okutmaya girmiş eklenen ya da arşivden alınan ürün atlanır. Güncellenen ürünün yalnız
 * aktarımın değiştirdiği alanları eski değerine döner; eklenen ürün arşivlenir (silinmez); arşivden alınan ürün eski
 * alanlarıyla yeniden arşivlenir. `kraVar` şubenin bugünkü ülkesinde KRA alanları var mı (vergi.ts `kraAlanlariVar`): yoksa
 * (Türkiye) günlükteki KRA alanları geri yazılmaz (ülkesi sonradan değişen mağaza, kural öncesi günlük); öbür alanlar aynı.
 *
 * Barkodunu satıştaki ürüne bırakmış kopya (`KopyaDevri`) ile o ürün birlikte geri alınır: biri atlanırsa öbürü de aynı
 * nedenle atlanır, barkod ortada kalmaz. Yazım önce satıştaki ürünü yazar
 */
export function geriAlmaPlani(
  kayitlar: readonly AktarmaKaydi[],
  guncel: readonly KatalogSatiri[],
  anahtarSahipleri: readonly KodSahibi[],
  stoktaKullanilan: ReadonlySet<number>,
  kraVar = true,
  oncedenDe?: KodlariAyniKalan,
): GeriAlmaPlani {
  const geriYazilan = (once: Partial<UrunAlanlari> | null): Partial<UrunAlanlari> => {
    const out: Partial<UrunAlanlari> = { ...(once ?? {}) };
    if (!kraVar) for (const k of KRA_ALANLARI) delete out[k];
    return out;
  };
  const byId = new Map(guncel.map((u) => [u.id, u]));
  const sahipler = kodSahipleri(anahtarSahipleri);
  // İçe aktarma barkodu yalnız devirde boşaltır (hücreden silinemez): kopyanın kaydı bundan, alanı barkodundan tanınır
  const alanlar = new Map<string, number>();
  for (const k of kayitlar) if (k.islem === "guncellendi" && k.once?.barkod === null && typeof k.sonra.barkod === "string") alanlar.set(k.sonra.barkod, k.urunId);
  /** Kopyanın kaydı → barkodunu alan ürün */
  const alici = new Map<number, number>();
  for (const k of kayitlar) {
    const a = k.islem === "guncellendi" && k.sonra.barkod === null && typeof k.once?.barkod === "string" ? alanlar.get(k.once.barkod) : undefined;
    if (a !== undefined) alici.set(k.urunId, a);
  }
  /** Bu geri almanın arşive kaldırdığı ürünler: satışta kalmazlar, öbür yazımları kimseyi durdurmaz */
  const arsiveKalkan = new Set<number>();
  const cakisir = (k: AktarmaKaydi) =>
    ANAHTARLAR.some((alan) => {
      const eski = k.once?.[alan];
      if (typeof eski !== "string") return false;
      const tam = sahipler.tam(alan, eski);
      if (tam && tam.id !== k.urunId && !(alan === "barkod" && tam.id === alici.get(k.urunId))) return true;
      // Geri almadan sonra arşivde kalan ya da arşive dönen ürünün öbür yazımı satışta tek üründe kalır
      if (k.islem === "arsivden_alindi" || byId.get(k.urunId)?.arsivlendiAt != null) return false;
      return sahipler.obur(alan, eski).some((u) => u.id !== k.urunId && u.arsivlendiAt == null && !arsiveKalkan.has(u.id) && !oncedenDe?.[alan].has(u.id));
    });
  const plan: GeriAlmaPlani = { adimlar: [], geriDonen: 0, arsivlenen: 0, atlanan: { degisti: 0, cakisma: 0, stok: 0 } };
  // Arşive kalkacaklar önce: güncellenen ürünün çakışması onların kararına bakar, tersi yok
  const guncellenen = (k: AktarmaKaydi) => Number(k.islem === "guncellendi");
  for (const k of [...kayitlar].sort((x, y) => guncellenen(x) - guncellenen(y))) {
    const u = byId.get(k.urunId);
    const adim = (karar: GeriAlmaKarari, once: Partial<UrunAlanlari> | null, arsivle: boolean): GeriAlmaAdimi => ({
      urunId: k.urunId,
      satirNo: k.satirNo,
      karar,
      rev: u?.rev ?? null,
      once,
      arsivle,
      ad: u?.ad ?? k.sonra.ad ?? "",
    });
    let a: GeriAlmaAdimi;
    const esikDegisti = (k.islem === "eklendi" || Object.hasOwn(k.sonra, "azEsigi")) && (u?.azEsigi ?? null) !== (k.sonra.azEsigi ?? null);
    if (!u || u.rev !== k.revSonra || esikDegisti) a = adim("atlandi_degisti", null, false);
    else if (k.islem !== "guncellendi" && stoktaKullanilan.has(k.urunId)) a = adim("atlandi_stok", null, false);
    else if (k.islem === "eklendi") a = adim("arsivlendi", null, true);
    else if (cakisir(k)) a = adim("atlandi_cakisma", null, false);
    else if (k.islem === "guncellendi") a = adim("geri_alindi", geriYazilan(k.once), false);
    else a = adim("arsivlendi", geriYazilan(k.once), true);
    if (alici.has(k.urunId)) a.veren = true;
    if (a.arsivle) arsiveKalkan.add(k.urunId);
    plan.adimlar.push(a);
  }
  plan.adimlar.sort((x, y) => x.urunId - y.urunId);
  const adimOf = new Map(plan.adimlar.map((a) => [a.urunId, a]));
  for (const [kopya, urun] of alici) {
    const [v, a] = [adimOf.get(kopya)!, adimOf.get(urun)!];
    const atlanan = [a, v].find((x) => x.karar !== "geri_alindi");
    if (atlanan) for (const x of [a, v]) Object.assign(x, { karar: atlanan.karar, once: null });
  }
  for (const a of plan.adimlar) {
    if (a.veren) continue;
    if (a.karar === "geri_alindi") plan.geriDonen++;
    else if (a.karar === "arsivlendi") plan.arsivlenen++;
    else if (a.karar === "atlandi_degisti") plan.atlanan.degisti++;
    else if (a.karar === "atlandi_cakisma") plan.atlanan.cakisma++;
    else plan.atlanan.stok++;
  }
  return plan;
}

/** Geri alma planının kararlı özü (sunucu sha256'sını alır): ürün, karar, rev ve geri yazılacak alanlar */
export function geriAlmaOzu(plan: Pick<GeriAlmaPlani, "adimlar">): string {
  const satirlar = plan.adimlar.map((a) => [a.urunId, a.karar, a.rev, a.arsivle, anahtarSirali(a.once)] as const);
  satirlar.sort((x, y) => x[0] - y[0]);
  return JSON.stringify(satirlar);
}
