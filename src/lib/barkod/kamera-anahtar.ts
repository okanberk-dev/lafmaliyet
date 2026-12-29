/**
 * Kamerayla okutmanın (KP-47b) mağaza ekranlarının ilk yükünde gereken sabitleri. Ayrı dosyada: okutma kutusu, kamera
 * düğmesi ve okutmanın geri bildirimi bütün mağaza ekranlarının ilk yüküne girer, kameranın kuralları (kamera.ts) ise
 * yalnız pencere açılınca yüklenir. kamera.ts bunları yeniden verir.
 */

/** Yeniden yüklemeden sonra kameranın kendiliğinden açılması için oturum deposundaki anahtar (değeri: `kameraYeri`) */
export const KAMERA_YENILE_ANAHTARI = "laf:barkod-kamera:ac";

/**
 * Yeniden yükletecek kameranın yeri: sayfanın yolu; kamera bir pencerenin içindeyse ardından pencerenin adı (`yer`). Yüklenince yalnız
 * o kamera açılır: pencerede okutulacak ürünü ekranın kamerası okuyup belgeye yazmasın
 */
export const kameraYeri = (yol: string, yer?: string): string => (yer ? `${yol}#${yer}` : yol);
/** Saklanan değer bu sayfadaki bir pencerenin kamerasıysa pencerenin adı */
export const kameraYeriOku = (deger: string | null, yol: string): string | null => (deger?.startsWith(`${yol}#`) ? deger.slice(yol.length + 1) : null);

/** "Bu cihazda kamerayla okut" seçeneğinin cihazdaki (localStorage) anahtarı: hesaba bağlı değil */
export const KAMERA_TERCIH_ANAHTARI = "laf:barkod-kamera:tercih";

/** Ekranın aramasını (Ürün bul, Ürünler) kameranın en çok bekleyeceği süre (ms): aşılırsa arama hatası, geç yanıt yok sayılır */
export const KAMERA_ARAMA_EN_UZUN_MS = 10_000;
