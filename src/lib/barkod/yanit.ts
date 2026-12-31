/**
 * Ekranın okutmaya yanıtı (telefonla okutma; docs/BARKOD.md › Kamerayla okutma). Okutma kutusu ve kamera düğmesi okutmayı
 * ekrana verir (`onOkut`); ekran ne yaptığını döndürür. Ses her okutmada (el terminali, okuyucu, elle, kamera) buna göre
 * seçilir, cümleyi ve eylemleri kamera penceresi gösterir (öbürlerinde ekranın kendi uyarısı görünür):
 *
 * - `kabul`: yazıldı ya da bulundu; başarı sesi. `ad` ve `ayrinti` pencerenin sonuç satırında.
 * - `uyari`: yazıldı ama dikkat ister (ör. katalogda olmayan barkod sayıldı); hata sesi ve ekranın cümlesi.
 * - `ret`: yazılmadı ya da bulunamadı; hata sesi, ekranın cümlesi ve isteğe bağlı eylemler ("Yeniden okut", "Ürün ekle").
 *
 * Bugünkü sözleşme sürer: metin döndüren ekran reddetmiştir, `null` ya da hiçbir şey döndüren kabul etmiştir. Ekran söz de
 * döndürebilir (ürünü sunucuda arayan Ürün bul ve Ürünler): kamera penceresi yanıt gelene kadar bekler, el
 * terminalinin ve okuyucunun sesi yanıtla çalar (geri-bildirim.ts › sonucuBildir).
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

/** Pencerede sonucun altında görünen düğme ("Yeniden okut", "Ürün ekle", "Listede ara") */
export interface OkutmaEylemi {
  ad: string;
  onSec: () => void;
}

export type OkutmaYaniti =
  | { tur: "kabul"; ad?: string; ayrinti?: string }
  | { tur: "uyari"; metin: string; ad?: string }
  | { tur: "ret"; metin: string; eylemler?: readonly OkutmaEylemi[] };

/** Ekranın `onOkut`unun dönüşü: yanıt, ret cümlesi (bugünkü sözleşme) ya da hiçbir şey (kabul) */
export type OkutDonusu = OkutmaYaniti | string | null | void;

/** Dönüşün yanıtı: dolu metin ret, boş metin, `null` ve dönüşsüz kabul; yanıt olduğu gibi */
export function yanitCoz(d: OkutDonusu): OkutmaYaniti {
  if (typeof d === "string") return d ? { tur: "ret", metin: d } : { tur: "kabul" };
  if (d && typeof d === "object" && (d.tur === "kabul" || d.tur === "uyari" || d.tur === "ret")) return d;
  return { tur: "kabul" };
}
