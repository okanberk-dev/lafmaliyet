/**
 * Fark listesinde sayılmayan ürünün satırı (docs/MAGAZA-STOK.md › Sayılmayan ürünün satırı): hangi fark gösterilir. Yalnız
 * gösterim: satırda saklanan beklenen ve fark, özetler, süzgeçlerin sayıları ve kasaya giden belge buradan geçmez.
 *
 * Saf: veritabanına, sunucuya ve Next'e bağlı değil.
 */

import { sifirlamayaGirer, type OnaySatiri } from "./sayim-onay";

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
