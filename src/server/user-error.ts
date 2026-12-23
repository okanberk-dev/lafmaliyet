import { cozHata, type DilliMetin } from "@/lib/dil/hata";
import type { Dil } from "@/lib/dil";

/**
 * Kullanıcıya olduğu gibi gösterilecek hata (attempt() metnini döndürür; src/server/actions/util.ts buradan dışa
 * açar). Ayrı dosyada ve "server-only" yok: veritabanıyla gidip gelen testlerin doğrudan çalıştırdığı çekirdekler
 * (src/server/staff-requests/core.ts) aynı sınıfı fırlatır, eylemler ayrıca çevirmez.
 *
 * İki dilli hata: `new UserError(dilli(kasaMetin, (m) => m.hata.kapali(ad)))` (src/lib/dil/hata.ts). `message` hep
 * Türkçesidir (günlük, testler); `attempt` iletiyi kişinin dilinde yazar.
 */
export class UserError extends Error {
  // `declare`: tek dilli hatada alan hiç oluşmaz
  declare readonly dilli?: DilliMetin;
  constructor(metin?: string | DilliMetin, options?: ErrorOptions) {
    super(typeof metin === "object" ? metin.tr : metin, options);
    if (typeof metin === "object") this.dilli = metin;
  }
}

/** Hatanın dildeki metni: iki dilliyse o dildeki yarısı, değilse kayıt defterindeki karşılığı ya da metnin kendisi */
export const userErrorMetni = (e: UserError, dil: Dil): string => (e.dilli ? e.dilli[dil] : cozHata(e.message, dil));

/**
 * Kalem artık yok (silinmiş, menüden kaldırılmış ya da sitenin listesinden düşmüş): yeniden denemek işe yaramaz. Toplu
 * işler (sabitlemenin geri alması, src/server/prices/pin.ts) bu kalemi yeniden denenecekler listesinde tutmaz
 */
export class GoneError extends UserError {}
