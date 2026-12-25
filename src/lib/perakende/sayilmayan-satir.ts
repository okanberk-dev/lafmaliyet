/**
 * Fark listesinde sayılmayan ürünün satırı (docs/MAGAZA-STOK.md › Sayılmayan ürünün satırı): hangi fark gösterilir. Yalnız
 * gösterim: satırda saklanan beklenen ve fark, özetler, süzgeçlerin sayıları ve kasaya giden belge buradan geçmez.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil.
 */

import { sifirlamayaGirer, type OnaySatiri } from "./sayim-onay";
import type { BelgeDurumu } from "./stok-belgesi";

/** Satırın gösterim kuralının baktığı belge alanları */
export interface SatirBelgesi {
  durum: string;
  sayilmayanlar: string | null;
}

type Satir = Pick<OnaySatiri, "sayilmadi" | "karar" | "fark" | "beklenen"> & { uygulanmadi: string | null };

/** Sayılmayan satır bu belgede sıfırlandı mı (ya da kasa uygulayınca sıfırlanacak mı): Sıfırla ile onaylanmış, kasanın atlamadığı satır */
function sifirlandi(belge: SatirBelgesi, x: Omit<Satir, "fark" | "beklenen">): boolean {
  return (belge.durum === "onaylandi" || belge.durum === "uygulandi") && belge.sayilmayanlar === "sifirla" && sifirlamayaGirer(x) && !x.uygulanmadi;
}

/**
 * Satırda yazılacak fark; null: "—". Sayılan satırda kasanın farkı. Sayılmayan satırda yalnız uygulanan fark: karar beklerken ve
 * "Değiştirme" ile onaylanınca stok değişmez, kasanın hesabındaki fark yazılmaz
 */
export function satirdakiFark(belge: SatirBelgesi, x: Satir): number | null {
  return !x.sayilmadi || sifirlandi(belge, x) ? x.fark : null;
}

// ---------------------------------------------------------------- Sıfırın altındaki stok

/**
 * Beklenen miktarı sıfırın altındaki sayılmayan satırın notu. `stok` panelin sakladığı bugünkü stok, bilinmiyorsa null; `say`:
 * ürünün sayılması da söylenir (ilk iki türde hep söylenir):
 * - `simdi`: sayılmadan satılmış, stok eksi görünüyor: bugünkü stok eksi, ya da belge incelemede ve sonuçtan yeni stok yok;
 * - `sayilmisti`: aynısı, ama ürün önceki bir sayımda sayılmış: nedeni bilinmez, yazılmaz;
 * - `deneme`: belge denemede girilmiş, deneme bitmiş; eksi deneme döneminden;
 * - `denemeydi`: aynısı, ama bugünkü stok da eksi: denemenin satışı silindiğinden bugünkü eksi denemeden değildir;
 * - `duzeldi`: bugünkü stok artık eksi değil, kapanmış belgede bilinmiyor (null) ya da ürün sonra sayıldı (bugünkü eksi o sayımdan
 *   sonraki satıştandır): cümle geçmiş zamanla. Değiştirme stoğu düzeltmez: yeni stok bilinmiyorsa sayılması yine söylenir
 */
export type EksiNotu = { tur: "simdi" | "sayilmisti" } | { tur: "deneme"; stok: number | null } | { tur: "denemeydi" | "duzeldi"; stok: number | null; say: boolean };

/** Kasanın sonucundan sonra bilinenler ve ürünün önceki sayımları */
export interface SonrakiStok {
  /** Ürünün bu yerdeki bugünkü stoğu; panelde saklı değilse ya da saklanan, sonuçtan eskiyse null */
  stok: number | null;
  /** Ürün aynı yerde, sonuçtan sonra uygulanan bir sayımda sayıldı */
  sonraSayildi: boolean;
  /** Ürün aynı yerde, bu belgeden önceki uygulanmış bir sayımda sayıldı */
  onceSayildi: boolean;
  /** Belge denemede kaldı (gerçek olmadı), kasa ise artık denemede değil: denemenin stoğu bugünkü stok değildir */
  denemeGecti: boolean;
}

/** Not gerekmiyorsa null */
export function eksiNotu(belge: SatirBelgesi & { gercekOldu: boolean }, x: Satir, { stok, sonraSayildi, onceSayildi, denemeGecti }: SonrakiStok): EksiNotu | null {
  if (!x.sayilmadi || (x.beklenen ?? 0) >= 0 || sifirlandi(belge, x)) return null;
  if (belge.gercekOldu) return stok !== null && stok < 0 ? { tur: "denemeydi", stok, say: !sonraSayildi } : { tur: "deneme", stok };
  if (denemeGecti) return { tur: "duzeldi", stok: null, say: false };
  const eksi = stok === null ? belge.durum === "incelemede" : stok < 0;
  if (eksi && !sonraSayildi) return { tur: onceSayildi ? "sayilmisti" : "simdi" };
  return { tur: "duzeldi", stok, say: stok === null && !sonraSayildi };
}

// ---------------------------------------------------------------- Başka sayımda okutulmuş

/** Satırda en çok bu kadar başka sayım yazılır (yenisi önce) */
export const BASKA_SAYIM_EN_COK = 2;
/** Yerin (ve satırın notunda öbür yerlerin toplamının) yalnız son bu kadar sayımına bakılır: sorgu mağazanın geçmişiyle büyümez */
export const SAYIM_PENCERESI = 20;

/** Okutmaları stoğa girmeden kapanan sayım */
export const stogaGirmedi = (durum: string): boolean => durum === "iptal" || durum === "geri_cekildi";

/**
 * Tanınmadan okutulmuş kod bugünkü ürününden sayılır mı. Onaylanan sayımda kalan kod ürüne bağlanmaz, adedi stoğa girmez: o sayım
 * ürünü saymış olmaz. Açık sayımın kodu bağlanabilir; iptal edilenin ve geri çekilenin okutması zaten stoğa girmemiştir
 */
export const kodSonradanTaninir = (durum: BelgeDurumu): boolean => durum !== "onaylandi" && durum !== "uygulandi";

/** Ürünün okutulduğu başka sayım: iptal edilmiş, geri çekilmiş, süren ya da sayılmış (bitmiş, onaylı, uygulanmış) */
export interface BaskaSayim {
  id: number;
  tur: "iptal" | "geri_cekildi" | "suruyor" | "sayildi";
  adet: number;
  /** Yalnız sayım bu belgeninkinden başka bir yerdeyse: deponun adı, Mağaza'da null */
  yer?: string | null;
}

export function baskaSayimTuru(durum: BelgeDurumu): BaskaSayim["tur"] {
  return durum === "iptal" || durum === "geri_cekildi" ? durum : durum === "sayiliyor" ? "suruyor" : "sayildi";
}

/** Ürün başına net okutmadan satıra yazılacaklar: adedi artı olan sayımlar, yenisi önce, en çok `BASKA_SAYIM_EN_COK` */
export function baskaSayimlar(okutmalar: readonly { belgeId: number; durum: BelgeDurumu; urunId: number; adet: number; yer?: string | null }[]): Map<number, BaskaSayim[]> {
  const net = new Map<number, Map<number, BaskaSayim>>();
  for (const o of okutmalar) {
    const m = net.get(o.urunId) ?? new Map<number, BaskaSayim>();
    net.set(o.urunId, m);
    m.set(o.belgeId, { id: o.belgeId, tur: baskaSayimTuru(o.durum), adet: (m.get(o.belgeId)?.adet ?? 0) + o.adet, ...(o.yer === undefined ? {} : { yer: o.yer }) });
  }
  const out = new Map<number, BaskaSayim[]>();
  for (const [urunId, m] of net) {
    const l = [...m.values()].filter((x) => x.adet > 0).sort((a, b) => b.id - a.id).slice(0, BASKA_SAYIM_EN_COK);
    if (l.length) out.set(urunId, l);
  }
  return out;
}

/** Sayılmayan satırın açıklaması */
export interface SatirNotu {
  eksi: EksiNotu | null;
  /** Ürünün okutulduğu başka sayımlar */
  baska: BaskaSayim[];
  /** Mağazanın deposu var: stok belgenin yerinin payıdır, eksinin cümlesi "burada" der */
  burada: boolean;
}

// ---------------------------------------------------------------- İptal penceresi

/** Sayımda okutulanlar: ürün, adet (yalnız ürünlerin) ve ürünü olmayan kod sayısı; geri alınanlar girmez */
export interface OkutmaOzeti {
  urun: number;
  adet: number;
  bilinmeyen: number;
}

// ---------------------------------------------------------------- Unutulan okutma

/** İptal edilen (ya da geri çekilen) sayımda okutulup sonra aynı yerde hiç sayılmayan ürünler */
export interface UnutulanOkutma {
  urun: number;
  adet: number;
  /** Aynı durumdaki, ürünü olmayan kod sayısı */
  bilinmeyen: number;
  /** Ada göre, en çok `UNUTULAN_SATIR_EN_COK` ürün */
  satirlar: { urunId: number; ad: string; nitelik: string; barkod: string | null; adet: number }[];
  /** Okutuldukları sayımlar, yenisi önce */
  kaynaklar: { id: number; geriCekildi: boolean }[];
  /** Yalnız mağazanın deposu varsa, sayımın yeri: deponun adı, Mağaza'da null. Ürün öbür yerde sayılmış olabilir */
  yer?: string | null;
}

/** Listede en çok bu kadar ürün yazılır (sayfanın boyu için); kalanı sayısıyla */
export const UNUTULAN_SATIR_EN_COK = 2000;

/**
 * Unutulan okutma aranırken bakılacak sayımlar (`sayimlar`: yerin sayımları, yenisi önce). `kaynak`: okutmaları stoğa girmeyen
 * sayımlar; iptal edilen ya da geri çekilen sayımın kendi sayfasında yalnız o, incelemedeki tam sayımda ondan önce kapananların
 * hepsi. `sayan`: kaynaklardan sonra açılıp kapanmamış ya da uygulanmış sayımlar; ürün bunlardan birinde okutulduysa unutulmamıştır.
 * Öbür belgelerde ve kaynak yokken null
 */
export function unutulanAramasi(belge: { id: number; durum: BelgeDurumu; tam: boolean }, sayimlar: readonly { id: number; durum: BelgeDurumu }[]): { kaynak: number[]; sayan: number[] } | null {
  const kendi = stogaGirmedi(belge.durum);
  if (!kendi && !(belge.durum === "incelemede" && belge.tam)) return null;
  const kaynak = sayimlar.filter((x) => stogaGirmedi(x.durum) && (kendi ? x.id === belge.id : x.id < belge.id)).map((x) => x.id);
  if (!kaynak.length) return null;
  const ilk = Math.min(...kaynak);
  return { kaynak, sayan: sayimlar.filter((x) => !stogaGirmedi(x.durum) && x.id > ilk).map((x) => x.id) };
}
