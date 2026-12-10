"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";

import { rememberDevice, requireYonetim, startYonetimSession } from "@/server/auth/dal";
import { ikiAdimiKapat, ikiAdimKurulumuBaslat, ikiAdimKurulumundanVazgec, ikiAdimKurulumunuOnayla, kurtarmaKodlariniYenile } from "@/server/auth/iki-adim";
import { getDb, schema as s } from "@/server/db";

import { attempt } from "./util";

/*
 * Yönetim konsolu › Yöneticiler › İki adımlı doğrulama kartı (docs/planlar/yonetim-konsolu.md › Güvenlik): asıl
 * yöneticinin kendi iki adımlısı, isteğe bağlı (ADMIN_2FA_REQUIRED tanımsız; zorunluluk kodu değişmedi). Gövdeler panelin
 * Hesabım'ıyla aynı (src/server/auth/iki-adim.ts); kapı konsol oturumu (requireYonetim) ve oturum sürümü artınca
 * yenilenen oturum konsolunki (panelin çerezi yazılmaz). Parola onayı panelin Hesabım'ıyla aynı payı kullanır.
 */

/**
 * Oturum sürümünü artırır (öteki cihazlardaki panel ve konsol oturumları kapanır) ve bu tarayıcının konsol oturumunu
 * yeniler; bu tarayıcı yeni sürümle bilinen cihaz kalır
 */
async function konsolOturumunuYenile(userId: number) {
  const [u] = await getDb()
    .update(s.users)
    .set({ sessionVersion: sql`${s.users.sessionVersion} + 1` })
    .where(eq(s.users.id, userId))
    .returning();
  if (u) {
    await startYonetimSession(u);
    await rememberDevice(u);
  }
}

/** Kurulumu başlatır (parola): QR ve anahtar */
export async function konsolIkiAdimBaslat(password: string) {
  return attempt(async () => {
    const me = await requireYonetim();
    return ikiAdimKurulumuBaslat(me, password);
  });
}

/** Uygulamadaki kodla açar; kurtarma kodları bir kez döner. Konsol oturumu yenilenir */
export async function konsolIkiAdimOnayla(code: string) {
  return attempt(async () => {
    const me = await requireYonetim();
    const r = await ikiAdimKurulumunuOnayla(me, code, konsolOturumunuYenile);
    refresh();
    return r;
  });
}

/** Kurulum penceresi kapandı: onaylanmamış anahtar silinir */
export async function konsolIkiAdimVazgec() {
  return attempt(async () => {
    const me = await requireYonetim();
    return ikiAdimKurulumundanVazgec(me);
  });
}

/** Kapatma: parola ve geçerli kod ya da kurtarma kodu. Konsol oturumu yenilenir */
export async function konsolIkiAdimKapat(password: string, code: string) {
  return attempt(async () => {
    const me = await requireYonetim();
    const r = await ikiAdimiKapat(me, password, code, konsolOturumunuYenile);
    refresh();
    return r;
  });
}

/** Yeni kurtarma kodları (parola); eskiler geçersiz olur */
export async function konsolKurtarmaKodlari(password: string) {
  return attempt(async () => {
    const me = await requireYonetim();
    const r = await kurtarmaKodlariniYenile(me, password);
    refresh();
    return r;
  });
}
