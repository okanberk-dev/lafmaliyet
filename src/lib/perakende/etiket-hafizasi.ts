import { etiketBoyuOku, type EtiketBoyu } from "./etiket";

/**
 * Bu tarayıcıda en son basılan etiket boyu, şube başına: yazıcıdaki rulo her gün aynıdır, her açılışta yeniden seçilmesin.
 * Yalnız boy saklanır; kopya, ilk boş etiket ve eski fiyat seçimi saklanmaz. Depolama kapalıysa boy her açılışta varsayılandır
 */
const anahtar = (subeId: string) => `asilpos.etiket.boy:${subeId}`;

export function sonEtiketBoyu(subeId: string): EtiketBoyu | null {
  try {
    return etiketBoyuOku(localStorage.getItem(anahtar(subeId)));
  } catch {
    return null;
  }
}

export function etiketBoyunuSakla(subeId: string, boy: EtiketBoyu): void {
  try {
    localStorage.setItem(anahtar(subeId), boy);
  } catch {
    // depolama dolu ya da kapalı: boy bir dahaki açılışta yeniden seçilir
  }
}
