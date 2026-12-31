import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

/*
 * Kalıcı iznin "adına" bağlamı (docs/ASISTAN-ISLEMLER.md § 1.24). Sabah işinin (cron/gunluk) isteğinde oturum çerezi yoktur;
 * kalıcı izin koşucusu (src/server/kalici-izin.ts) izni verenin adına çalışırken asıl eylemin kendi kapısı (requireCan,
 * requireAdmin) oturumu buradan okur: src/server/auth/dal.ts bu bağlam açıkken çerez yerine iznin sahibini veritabanından
 * okur ve yalnız hâlâ etkin ASIL yöneticiyse verir. Yetki genişlemez: rol ve yetenek denetimi eylemin kendisinde çalışır.
 *
 * Bağlam açıkken: onay yolu (confirm.ts) yalnız bu iznin kartını ve yalnız izne açık üç işi uygular, ekran yenilemesi atlanır
 * (src/server/ekran-yenile.ts), işlem geçmişi "kalıcı izin #…" aracısıyla yazılır (src/server/activity-via.ts).
 *
 * Bağlamı YALNIZ koşucu açar (tests/asistan-kalici-izin.test.ts kaynakta tutar: `kaliciIzinAdina` başka dosyada çağrılmaz)
 */

export interface StandingActor {
  /** İzni veren yönetici (`assistant_standing.user_id`) */
  userId: number;
  /** İznin satırı (`assistant_standing.id`) */
  standingId: number;
}

const store = new AsyncLocalStorage<Readonly<StandingActor>>();

/** `fn` izni verenin adına çalışır (yalnız kalıcı izin koşucusu) */
export function kaliciIzinAdina<T>(actor: StandingActor, fn: () => Promise<T>): Promise<T> {
  return store.run(Object.freeze({ userId: actor.userId, standingId: actor.standingId }), fn);
}

/** Açık kalıcı izin bağlamı; yoksa null (olağan istek: oturum çerezden) */
export function kaliciIzinBaglami(): Readonly<StandingActor> | null {
  return store.getStore() ?? null;
}
