// Para birimi kapısı (src/lib/sube-tipi.ts SUBE_ACILABILIR_PARA_BIRIMLERI) testte daraltılır: kapı bugün TRY ve KES'e
// açık (P9). Kapının mekanizmasını (ileride eklenecek para birimi: sihirbazda "Yakında", sunucunun reddi) sınayan testler
// listeden birimi geçici çıkarır ve dönen işlevle geri koyar. Üretim kodunda kanca, ortam değişkeni ya da ayar yok: test
// kendi sürecinde sabitin listesini değiştirir (`npm test` ve `npm run test:db` her dosyayı ayrı süreçte koşar).

import { SUBE_ACILABILIR_PARA_BIRIMLERI, type ParaBirimi } from "../../src/lib/sube-tipi";

/** Kapıyı verilen birimlere (varsayılan: KES) kapatır; dönen işlev listeyi eski hâline (sırasıyla) getirir */
export function kapiyiKapat(...birimler: ParaBirimi[]): () => void {
  const liste = SUBE_ACILABILIR_PARA_BIRIMLERI as ParaBirimi[];
  const once = [...liste];
  const cikan = birimler.length ? birimler : (["KES"] as ParaBirimi[]);
  liste.splice(0, liste.length, ...once.filter((b) => !cikan.includes(b)));
  return () => {
    liste.splice(0, liste.length, ...once);
  };
}

/** Kapı verilen birimlere (varsayılan: KES) kapalıyken çalıştırır, sonunda (hata olsa da) eski hâline getirir */
export async function kapiKapaliyken<T>(fn: () => T | Promise<T>, ...birimler: ParaBirimi[]): Promise<T> {
  const ac = kapiyiKapat(...birimler);
  try {
    return await fn();
  } finally {
    ac();
  }
}
