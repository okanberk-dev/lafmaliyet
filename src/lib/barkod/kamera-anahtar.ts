/**
 * Kamerayla okutmanın (KP-47b) mağaza ekranlarının ilk yükünde gereken sabitleri. Ayrı dosyada: okutma kutusu, kamera
 * düğmesi ve okutmanın geri bildirimi bütün mağaza ekranlarının ilk yüküne girer, kameranın kuralları (kamera.ts) ise
 * yalnız pencere açılınca yüklenir. kamera.ts bunları yeniden verir.
 */

/** Yeniden yüklemeden sonra kameranın kendiliğinden açılması için oturum deposundaki anahtar (değeri: sayfanın yolu) */
export const KAMERA_YENILE_ANAHTARI = "laf:barkod-kamera:ac";

/** "Bu cihazda kamerayla okut" seçeneğinin cihazdaki (localStorage) anahtarı: hesaba bağlı değil */
export const KAMERA_TERCIH_ANAHTARI = "laf:barkod-kamera:tercih";

/** Ekranın aramasını (Ürün bul, Ürünler) kameranın en çok bekleyeceği süre (ms): aşılırsa arama hatası, geç yanıt yok sayılır */
export const KAMERA_ARAMA_EN_UZUN_MS = 10_000;
