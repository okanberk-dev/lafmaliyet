import { hasFeature } from "@/lib/branch-features";

/**
 * Kasanın bağlantı yanıtındaki `ozellikler` alanı (Ş-E6 panel payı; docs/ASILPOS.md › Şube özellikleri): imzadaki kasa
 * anahtarının şubesinin kasada davranış değiştiren özellikleri. Şimdilik yalnız `garson` (masadaki "Garson çağır"): kapalıysa
 * kasa masa çağrısı zilini, şeridini, masa rozetini ve Uzaktan özetindeki çağrıları gizler. Şube okunamadıysa (kütükte yok)
 * null: alan gitmez, kasa bugünkü gibi davranır. Saf: veritabanına ve Next'e bağlı değil
 */
export interface BaglantiOzellikler {
  garson: boolean;
}

export function baglantiOzellikler(branch: Parameters<typeof hasFeature>[0] | null): BaglantiOzellikler | null {
  if (branch === null) return null;
  return { garson: hasFeature(branch, "garson") };
}
