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
 * Beklenen miktarı sıfırın altındaki sayılmayan satırın notu:
 * - `simdi`: sayılmadan satılmış, stok hâlâ eksi görünüyor (ya da bugünkü stok bilinmiyor);
 * - `deneme`: belge denemede girilmiş, deneme bitmiş; eksi deneme döneminden. `stok` panelin sakladığı bugünkü stok, bilinmiyorsa null;
 * - `duzeldi`: belge kapanmış, bugünkü stok artık eksi değil
 */
export type EksiNotu = { tur: "simdi" } | { tur: "deneme"; stok: number | null } | { tur: "duzeldi"; stok: number };

/** `stok`: ürünün bu yerdeki bugünkü stoğu; panelde saklı değilse null. Not gerekmiyorsa null */
export function eksiNotu(belge: SatirBelgesi & { gercekOldu: boolean }, x: Satir, stok: number | null): EksiNotu | null {
  if (!x.sayilmadi || (x.beklenen ?? 0) >= 0 || sifirlandi(belge, x)) return null;
  if (belge.gercekOldu) return { tur: "deneme", stok };
  return belge.durum !== "incelemede" && stok !== null && stok >= 0 ? { tur: "duzeldi", stok } : { tur: "simdi" };
}

// ---------------------------------------------------------------- Başka sayımda okutulmuş

/** Satırda en çok bu kadar başka sayım yazılır (yenisi önce) */
export const BASKA_SAYIM_EN_COK = 2;
/** Yerin başka sayımlarından yalnız son bu kadarına bakılır: sorgu mağazanın geçmişiyle büyümez */
export const SAYIM_PENCERESI = 20;

/** Okutmaları stoğa girmeden kapanan sayım */
export const stogaGirmedi = (durum: string): boolean => durum === "iptal" || durum === "geri_cekildi";

/** Ürünün okutulduğu başka sayım: iptal edilmiş, geri çekilmiş, süren ya da sayılmış (bitmiş, onaylı, uygulanmış) */
export interface BaskaSayim {
  id: number;
  tur: "iptal" | "geri_cekildi" | "suruyor" | "sayildi";
  adet: number;
}

export function baskaSayimTuru(durum: BelgeDurumu): BaskaSayim["tur"] {
  return durum === "iptal" || durum === "geri_cekildi" ? durum : durum === "sayiliyor" ? "suruyor" : "sayildi";
}

/** Ürün başına net okutmadan satıra yazılacaklar: adedi artı olan sayımlar, yenisi önce, en çok `BASKA_SAYIM_EN_COK` */
export function baskaSayimlar(okutmalar: readonly { belgeId: number; durum: BelgeDurumu; urunId: number; adet: number }[]): Map<number, BaskaSayim[]> {
  const net = new Map<number, Map<number, BaskaSayim>>();
  for (const o of okutmalar) {
    const m = net.get(o.urunId) ?? new Map<number, BaskaSayim>();
    net.set(o.urunId, m);
    m.set(o.belgeId, { id: o.belgeId, tur: baskaSayimTuru(o.durum), adet: (m.get(o.belgeId)?.adet ?? 0) + o.adet });
  }
  const out = new Map<number, BaskaSayim[]>();
  for (const [urunId, m] of net) {
    const l = [...m.values()].filter((x) => x.adet > 0).sort((a, b) => b.id - a.id).slice(0, BASKA_SAYIM_EN_COK);
    if (l.length) out.set(urunId, l);
  }
  return out;
}
