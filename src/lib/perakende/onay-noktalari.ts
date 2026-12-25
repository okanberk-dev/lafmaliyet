/**
 * Sayım onaylanmadan önce bakılacaklar (docs/MAGAZA-STOK.md › Onaylamadan önce bakın): hangi nokta belgede var, hangisi
 * onaylayanın işaretini ister. Onay ekranı da sunucunun onayı da bu kurallardan okur.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil; istemci de içe aktarır. Okuyan src/server/perakende/onay-noktalari.ts;
 * metinler ./onay-noktalari-metin.ts.
 */

import { onayaGirer, type OnaySatiri } from "./sayim-onay";

/** Onaylayanın işaretlediği noktalar. İşaret belgenin sürümüne aittir: belge değişince yeniden istenir */
export const ONAY_ISARETLERI = ["azalan", "bilinmeyen", "kasada_yok"] as const;
export type OnayIsareti = (typeof ONAY_ISARETLERI)[number];

/** Ürünün stoğa daha önce girdiği uygulanmış belge: sayıldığı sayım ya da geldiği mal kabul, transfer */
export interface OncekiKayit {
  id: number;
  tur: "sayim" | "mal_kabul" | "transfer";
  adet: number;
  /** Sayımın bittiği, belgenin tamamlandığı an */
  an: string;
  /** Yalnız belge bu sayımınkinden başka bir yerdeyse: deponun adı, Mağaza'da null */
  yer?: string | null;
}

export interface OnayNoktalari {
  /** Stoğu onayla azalacak, daha önce sayılmış ya da belgeyle gelmiş ürün; `adet`: düşecek adet */
  azalan?: { urun: number; adet: number };
  /** Bu yerde daha önce sayılmış, stoğu onayla artacak ürün (bilgi) */
  artan?: { urun: number };
  /** Katalogda olmayan barkodlar: adetleri stoğa girmez */
  bilinmeyen?: { kod: number; adet: number };
  /** Sayılan ama kasanın henüz tanımadığı ürün: adedi yazılmaz. Hiçbiri kasada yoksa onay zaten kapalı (`hicbiriKasadaYok`) */
  kasadaYok?: { urun: number };
}

export interface OnayBulgulari {
  /** Söylenecek nokta yoksa null */
  noktalar: OnayNoktalari | null;
  /** Fark listesinin süzgeçlerindeki ürünler ("Stok azalıyor", "Önce sayılmış, artıyor") */
  azalanlar: number[];
  artanlar: number[];
}

type Satir = OnaySatiri & { urunId: number };

/**
 * Onayla stoğu azalır mı: kasanın bulduğu fark eksi. Sıfırın altındaki stoğu düzelten sayım azaltmaz; kasada olmayan ve
 * reddedilen satır stoğa yazılmaz
 */
export function stokAzalir(x: OnaySatiri): boolean {
  return onayaGirer(x) && (x.fark ?? 0) < 0;
}

/** Önceki kaydına bakılacak ürünler: onayla stoğu değişenler */
export function oncekiKaydiGereken(satirlar: readonly Satir[]): number[] {
  return satirlar.filter((x) => onayaGirer(x) && (x.fark ?? 0) !== 0).map((x) => x.urunId);
}

export interface OnayVerisi {
  satirlar: readonly Satir[];
  /** Ürün → önceki kaydı (`oncekiKaydiGereken` ürünleri için) */
  onceki: ReadonlyMap<number, OncekiKayit>;
  /** Belgenin ürüne bağlanmamış barkodları (fark listesinin süzgeciyle aynı satırlar) */
  bilinmeyenler: readonly { sayilan: number }[];
}

/** Belgenin satırlarından ve okunan kayıtlardan noktalar */
export function onayBulgulari({ satirlar, onceki, bilinmeyenler }: OnayVerisi): OnayBulgulari {
  const azalan = satirlar.filter((x) => stokAzalir(x) && onceki.has(x.urunId));
  // Yeni sayı yalnız aynı yerdeki sayımın yerine geçer: başka yerin stoğu bu onayla değişmez
  const artan = satirlar.filter((x) => onayaGirer(x) && (x.fark ?? 0) > 0 && onceki.get(x.urunId)?.tur === "sayim" && onceki.get(x.urunId)?.yer === undefined);
  // Artı adedi olmayan barkodun (yalnız geri alma) stoğa girmeyen malı yok
  const girmeyen = bilinmeyenler.reduce((n, x) => n + Math.max(0, x.sayilan), 0);
  const kasadaYok = satirlar.filter((x) => x.kasadaYok).length;
  const noktalar: OnayNoktalari = {
    ...(azalan.length ? { azalan: { urun: azalan.length, adet: azalan.reduce((n, x) => n - (x.fark ?? 0), 0) } } : {}),
    ...(artan.length ? { artan: { urun: artan.length } } : {}),
    ...(girmeyen > 0 ? { bilinmeyen: { kod: bilinmeyenler.length, adet: girmeyen } } : {}),
    ...(kasadaYok ? { kasadaYok: { urun: kasadaYok } } : {}),
  };
  return { noktalar: Object.keys(noktalar).length ? noktalar : null, azalanlar: azalan.map((x) => x.urunId), artanlar: artan.map((x) => x.urunId) };
}

/**
 * Noktanın işareti: adı ve onaylayanın gördüğü sayılar ("azalan:2:15"). Sayı arada değiştiyse (başka bir sayım uygulandı) işaret
 * geçmez, yeni sayıyla yeniden istenir. Nokta yoksa null
 */
export function noktaIsareti(n: OnayNoktalari | null | undefined, ad: OnayIsareti): string | null {
  const sayilar = {
    azalan: n?.azalan && [n.azalan.urun, n.azalan.adet],
    bilinmeyen: n?.bilinmeyen && [n.bilinmeyen.kod, n.bilinmeyen.adet],
    kasada_yok: n?.kasadaYok && [n.kasadaYok.urun],
  }[ad];
  return sayilar ? [ad, ...sayilar].join(":") : null;
}

/** Onay için işaretlenmesi gereken noktalar, ekrandaki sırayla; boşsa onay bugünkü gibi */
export function gerekenIsaretler(n: OnayNoktalari | null | undefined): string[] {
  return ONAY_ISARETLERI.map((ad) => noktaIsareti(n, ad)).filter((x) => x !== null);
}

/** Gereken her nokta işaretli mi. `isaretli` istemciden gelir: liste değilse hiçbiri */
export function isaretlerTamam(gereken: readonly string[], isaretli: unknown): boolean {
  return gereken.every((x) => Array.isArray(isaretli) && isaretli.includes(x));
}

/** İşlem geçmişinde onayın ayrıntısına eklenen parça: işaretlenen noktalar. Nokta yoksa boş (kayıt eskisi gibi) */
export function isaretKaydi(n: OnayNoktalari | null | undefined): string {
  const parcalar = [
    n?.azalan ? `stoğu azalan ${n.azalan.urun} ürün (${n.azalan.adet} adet)` : null,
    n?.bilinmeyen ? `${n.bilinmeyen.kod} bilinmeyen barkod (${n.bilinmeyen.adet} adet)` : null,
    n?.kasadaYok ? `kasada olmayan ${n.kasadaYok.urun} ürün` : null,
  ].filter(Boolean);
  return parcalar.length ? `; bakıldı: ${parcalar.join(", ")}` : "";
}
