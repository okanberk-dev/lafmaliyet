/**
 * Kamerayla okutmanın (KP-47b) okutma kutusunun ilk yükünde gereken tek sabiti. Ayrı dosyada: okutma kutusu bütün
 * mağaza ekranlarının ilk yüküne girer, kameranın kuralları (kamera.ts) ise yalnız pencere açılınca yüklenir.
 */

/** Yeniden yüklemeden sonra kameranın kendiliğinden açılması için oturum deposundaki anahtar (değeri: sayfanın yolu) */
export const KAMERA_YENILE_ANAHTARI = "laf:barkod-kamera:ac";
