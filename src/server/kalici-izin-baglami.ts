import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

/*
 * Kalıcı iznin "adına" bağlamı (docs/ASISTAN-ISLEMLER.md § 1.24). Sabah işinin (cron/gunluk) isteğinde oturum çerezi yoktur;
 * kalıcı izin koşucusu (src/server/kalici-izin.ts) izni verenin adına çalışırken asıl eylemin kendi kapısı (requireCan,
 * requireAdmin) oturumu buradan okur: src/server/auth/dal.ts bu bağlam açıkken çerez yerine iznin sahibini veritabanından
 * okur ve yalnız hâlâ etkin ASIL yöneticiyse ve oturum sürümü iznin verildiği günkü gibiyse verir (parola değişti ya da
 * oturumlar kapatıldıysa vermez). Yetki genişlemez: rol ve yetenek denetimi eylemin kendisinde çalışır.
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
  /** İzin verilirken hesabın oturum sürümü (`assistant_standing.session_version`) */
  sessionVersion: number;
}

/** `iz`: çalıştırmanın kendi izi; oturum bilgisi değildir, yalnız bu çalıştırma okur */
const store = new AsyncLocalStorage<{ actor: Readonly<StandingActor>; iz: { siteBelirsiz: boolean } }>();

/** `fn` izni verenin adına çalışır (yalnız kalıcı izin koşucusu) */
export function kaliciIzinAdina<T>(actor: StandingActor, fn: () => Promise<T>): Promise<T> {
  const { userId, standingId, sessionVersion } = actor;
  return store.run({ actor: Object.freeze({ userId, standingId, sessionVersion }), iz: { siteBelirsiz: false } }, fn);
}

/** Açık kalıcı izin bağlamı; yoksa null (olağan istek: oturum çerezden) */
export function kaliciIzinBaglami(): Readonly<StandingActor> | null {
  return store.getStore()?.actor ?? null;
}

/**
 * Siteye giden yazımın sonucu öğrenilemedi (zaman aşımı, kopan bağlantı, okunmayan yanıt): site yazmış olabilir. Ekranda
 * kişi hatayı okuyup bakar; sabah kimse yoktur, kart ve izin "yapılamadı" yerine "sonucu belirsiz" olur (confirm.ts,
 * kalici-izin.ts). Bağlam kapalıyken hiçbir şey yapmaz
 */
export function siteYazimiBelirsiz(): void {
  const acik = store.getStore();
  if (acik) acik.iz.siteBelirsiz = true;
}

/** Bu çalıştırmada siteye giden yazımın sonucu öğrenilemedi mi */
export const siteYazimiBelirsizMi = (): boolean => store.getStore()?.iz.siteBelirsiz === true;
