import { onaySozu } from "./onay-sozu";

/*
 * Sesli asistan sekmesinin iki küçük kararı (saf; src/components/panel/assistant/sesli-asistan.tsx): liste nereye kayar, görüşme kaç kez
 * açılır.
 */

interface ListeSatiri {
  tur: string;
  metin?: string;
  state?: { status: string };
}

/**
 * Yeni satırda liste bekleyen kartın düğmelerinde mi dursun: kart son içerikse evet. Kişi kartın ardından başka bir şey dediyse
 * yanıtı görmek ister, liste sona iner; onay sözü ("evet") yeni konu değildir
 */
export function kartaSabit(satirlar: readonly ListeSatiri[]): boolean {
  const kart = satirlar.findLastIndex((x) => x.tur === "kart" && x.state?.status === "pending");
  return kart >= 0 && !satirlar.slice(kart + 1).some((x) => x.tur === "kisi" && onaySozu(x.metin ?? "") === null);
}

export interface TekAcilis {
  suruyor: () => boolean;
  /** İş sürerken gelen ikinci çağrı hiç başlamaz: null */
  calistir: <T>(is: () => Promise<T>) => Promise<T | null>;
}

/**
 * Görüşme açılışının kilidi: mikrofon izni istenirken ve bağlanırken ikinci açılış başlamaz. Yoksa ikinci görüşme sahipsiz kalır,
 * "Görüşmeyi bitir" onu kapatamaz ve mikrofonu açık durur
 */
export function tekAcilis(): TekAcilis {
  let suruyor = false;
  return {
    suruyor: () => suruyor,
    async calistir(is) {
      if (suruyor) return null;
      suruyor = true;
      try {
        return await is();
      } finally {
        suruyor = false;
      }
    },
  };
}
