/**
 * Düzeltme penceresinin konusu (docs/MAGAZA-STOK.md › Barkodu düzeltme): bilinmeyen bir kod ya da katalogda olan ama yanlış okutulmuş
 * ürün; üründe istenirse geçecek adet ve bölüm (null: bölümsüz). Pencerenin kamerası sayfayı yeniden yükleyebilir (kamera-anahtar.ts):
 * ekran pencereyi kameranın yerine yazılmış konuyla yeniden açar.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

export type DuzeltmeKonusu = { kod: string } | { urunId: number; adet?: number; bolumId?: number | null };

export const DUZELTME_KAMERASI = "barkod-duzelt:";
const URUN_KAMERASI = "urun-duzelt:";
const URUN_YERI = /^([1-9]\d{0,9}):([1-9]\d{0,9})?:([1-9]\d{0,9}|yok)?$/;

/** Konunun kameranın yerine yazılan hali */
export function konununYeri(k: DuzeltmeKonusu): string {
  return "kod" in k ? DUZELTME_KAMERASI + k.kod : `${URUN_KAMERASI}${k.urunId}:${k.adet ?? ""}:${k.bolumId === null ? "yok" : (k.bolumId ?? "")}`;
}

/** Yerin konusu; düzeltme penceresinin değilse ya da okunamıyorsa null */
export function yerinKonusu(yer: string): DuzeltmeKonusu | null {
  if (yer.startsWith(DUZELTME_KAMERASI)) return { kod: yer.slice(DUZELTME_KAMERASI.length) };
  const p = yer.startsWith(URUN_KAMERASI) ? URUN_YERI.exec(yer.slice(URUN_KAMERASI.length)) : null;
  if (!p) return null;
  return { urunId: Number(p[1]), ...(p[2] ? { adet: Number(p[2]) } : {}), ...(p[3] ? { bolumId: p[3] === "yok" ? null : Number(p[3]) } : {}) };
}
