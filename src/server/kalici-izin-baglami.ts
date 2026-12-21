import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

/*
 * Kalıcı iznin "adına" bağlamı (Asistan 2, AS1-8; docs/ASISTAN-ISLEMLER.md § 1.21). Sabah işinin (cron/gunluk) isteğinde
 * oturum çerezi yoktur; kalıcı izin koşucusu (src/server/kalici-izin.ts) izni verenin adına çalışırken asıl eylemin kendi
 * kapısı (requireCan, requireAdmin) oturumu buradan okur: src/server/auth/dal.ts bu bağlam açıkken çerez yerine iznin
 * sahibini veritabanından, oturumun bütün hesap denetimleriyle (etkin, kaldırılan rol, şubesi, iki adımlı zorunluluğu)
 * okur. Yetki genişlemez: rol ve yetenek denetimi eylemin kendisinde, kişinin bugünkü rolüyle çalışır.
 *
 * Bağlamı YALNIZ koşucu açar (tests/asistan-kalici-izin.test.ts kaynakta tutar: `kaliciIzinAdina` başka hiçbir dosyada
 * çağrılmaz). Bağlam açıkken ekran yenilemesi atlanır (src/server/ekran-yenile.ts: Next'in `refresh()`'i yalnız sunucu
 * eyleminde çalışır, rota işleyicisinde fırlatır; yazım olmuşken eylem "yapılamadı" dönerdi) ve işlem geçmişi "kalıcı
 * izin #…" aracısıyla yazılır (src/server/activity-via.ts).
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
