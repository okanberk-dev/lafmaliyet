// Para birimi kapısı (src/lib/sube-tipi.ts SUBE_ACILABILIR_PARA_BIRIMLERI) testte açılır: yabancı para birimli şubenin
// kurallarını (kimlik zorunluluğu, online kanal kuralı, kasa profili, profilin damgası) sınayan testler şubeyi eylemle
// açar. Üretim kodunda kanca, ortam değişkeni ya da ayar yok: test kendi sürecinde sabitin listesine birimi ekler ve
// dönen işlevle geri alır (`npm test` ve `npm run test:db` her dosyayı ayrı süreçte koşar).

import { SUBE_ACILABILIR_PARA_BIRIMLERI, type ParaBirimi } from "../../src/lib/sube-tipi";

/** Kapıyı verilen birimlere (varsayılan: KES) açar; dönen işlev kapıyı eski hâline kapatır */
export function kapiyiAc(...birimler: ParaBirimi[]): () => void {
  const liste = SUBE_ACILABILIR_PARA_BIRIMLERI as ParaBirimi[];
  const eklenen = (birimler.length ? birimler : (["KES"] as ParaBirimi[])).filter((b) => !liste.includes(b));
  liste.push(...eklenen);
  return () => {
    for (const b of eklenen) {
      const i = liste.indexOf(b);
      if (i >= 0) liste.splice(i, 1);
    }
  };
}

/** Kapı açıkken çalıştırır, sonunda (hata olsa da) kapatır */
export async function kapiAcikken<T>(fn: () => T | Promise<T>): Promise<T> {
  const kapat = kapiyiAc();
  try {
    return await fn();
  } finally {
    kapat();
  }
}
