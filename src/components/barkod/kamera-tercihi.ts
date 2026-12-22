import { KAMERA_TERCIH_ANAHTARI } from "@/lib/barkod/kamera-anahtar";

/*
 * "Bu cihazda kamerayla okut" seçeneği (docs/BARKOD.md › Kamerayla okutma › Bu cihazda kamerayla okut): açıkken okutma
 * ekranlarında (okutulan belgeler: sayım ve fişler; Ürün bul) kamera penceresi sayfa açılınca kendiliğinden açılır
 * (kamera-dugmesi.tsx). Seçenek bu cihazın tarayıcısında (localStorage) durur, hesaba bağlı değildir: aynı kişinin el
 * terminalinde ve masaüstünde açılmaz. Depo kapalıysa (çerez engeli, dolu depo) seçenek kapalı sayılır; hiçbir şey
 * durmaz, düğme elle açar. Bu dosya mağaza ekranlarının ilk yüküne girer: küçük kalır.
 */

/** Seçenek açıkken saklanan değer; kapatınca anahtar silinir */
const ACIK = "1";

/** Seçenek bu cihazda açık mı (depo yoksa ya da hata verirse kapalı) */
export function kameraTercihi(): boolean {
  try {
    return globalThis.localStorage?.getItem(KAMERA_TERCIH_ANAHTARI) === ACIK;
  } catch {
    return false;
  }
}

/** Seçeneği yazar; depo yoksa ya da yazmayı reddederse false (pencerenin kutusu depodaki değeri gösterir) */
export function kameraTercihiniYaz(acik: boolean): boolean {
  try {
    const depo = globalThis.localStorage;
    if (!depo) return false;
    if (acik) depo.setItem(KAMERA_TERCIH_ANAHTARI, ACIK);
    else depo.removeItem(KAMERA_TERCIH_ANAHTARI);
    return true;
  } catch {
    return false;
  }
}
