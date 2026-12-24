import { anaParaSubesi, type BranchRow } from "@/lib/branches";

/**
 * Şubenin AsilPOS kartının (durum, retler, gün silme) adresi: Türk lirası şubesinde Ayarlar › AsilPOS (kasa), şube seçili
 * (`?sube=`; başka şube seçiliyken kart "kullanılmıyor" der). Ayarlar başka para birimindeki şubede kapalıdır: orada kart
 * şubenin kendi sayfasındadır (src/app/panel/subeler/[id]/kasa-durumu.tsx). Yalnız kimlik verilirse Türk lirası sayılır. Saf
 */
export function asilposSettingsHref(sube: string | Pick<BranchRow, "id" | "currency">): string {
  if (typeof sube !== "string" && !anaParaSubesi(sube)) return `/panel/subeler/${encodeURIComponent(sube.id)}#asilpos`;
  return `/panel/ayarlar?sube=${encodeURIComponent(typeof sube === "string" ? sube : sube.id)}#asilpos`;
}
