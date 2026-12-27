"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";

import { isAnaAdmin, yalnizAsilYonetici } from "@/lib/asil-yonetici";
import { rememberDevice, requireYonetim, startYonetimSession, type CurrentUser } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { ikiAdimiKapat, ikiAdimKurulumuBaslat, ikiAdimKurulumundanVazgec, ikiAdimKurulumunuOnayla, kurtarmaKodlariniYenile } from "@/server/auth/iki-adim";
import { dilimiYaz, dilSorusunuYanitla } from "@/server/auth/kisi-dili";
import { parolayiDegistir, type PasswordState } from "@/server/auth/parola-degistir";
import { parolaKodlariUret, parolaKoduListesi, parolaKoduOzeti } from "@/server/auth/parola-kurtarma-kodu";
import { requirePassword } from "@/server/auth/step-up";
import { getDb, schema as s } from "@/server/db";
import { iletiCevir } from "@/server/dil";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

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

// ---------------------------------------------------------------- Kendi parolası ve parola kurtarma kodları

/**
 * Konsolun kapısı ve asıl yönetici şartı: requireYonetim zaten yalnız asıl yöneticiyi geçirir; LADMIN_ANA_ADMIN arada
 * değişirse de bu iş açılmasın diye ayrıca bakılır
 */
async function asilYonetici(): Promise<CurrentUser> {
  const me = await requireYonetim();
  if (!isAnaAdmin(me)) throw new UserError(yalnizAsilYonetici("hesapDuzenleme"));
  return me;
}

/**
 * Konsol › Yöneticiler › Parolamı değiştir: panelin Hesabım'ıyla aynı gövde (src/server/auth/parola-degistir.ts; mevcut
 * parola Hesabım'ın onay payıyla). Başarıda bu tarayıcının konsol oturumu yenilenir; panel ve öteki cihazlardaki
 * oturumlar kapanır, bekleyen bağlantıların süresi biter
 */
export async function konsolParolaDegistir(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  return tutucuyla(async () => {
    const me = await requireYonetim();
    if (!isAnaAdmin(me)) return iletiCevir({ error: yalnizAsilYonetici("hesapDuzenleme") });
    const r = await parolayiDegistir(me, formData, konsolOturumunuYenile, "Yönetim konsolu"); // dil-sabit: işlem geçmişi
    if (r.ok) refresh();
    return iletiCevir(r);
  });
}

/**
 * Konsol › Yöneticiler › Parola kurtarma kodları: mevcut parolayla onaylanır (Hesabım'ın payı), sekiz yeni kod bir kez
 * döner; eskilerin hepsi geçersiz olur. Saklanan yalnız kişiye özel tuzlu özet (src/server/auth/parola-kurtarma-kodu.ts).
 * İşlem geçmişine yazılır, kod yazılmaz. Oturumlar kapanmaz (parola değişmedi)
 */
export async function konsolParolaKodlariniOlustur(password: string) {
  return attempt(async () => {
    const me = await asilYonetici();
    const u = await requirePassword(me, password, "Yönetim konsolu", "parola kurtarma kodları"); // dil-sabit: işlem geçmişi
    const codes = parolaKodlariUret();
    const hashes = await Promise.all(codes.map((c) => parolaKoduOzeti(me.id, c)));
    await getDb().update(s.users).set({ passwordRecoveryCodes: hashes }).where(eq(s.users.id, me.id));
    const once = parolaKoduListesi(u.passwordRecoveryCodes).length;
    await logActivity(me, once ? "Parola kurtarma kodları yenilendi" : "Parola kurtarma kodları oluşturuldu", `${me.email} · ${codes.length} kod${once ? ` (önceki ${once} kod geçersiz)` : ""}`);
    refresh();
    return { codes, email: me.email };
  });
}

/** Konsolun kişi menüsü › Dil: kişinin kendi dili (panelde de geçer; docs/DIL.md). Konsol yeni dilde yeniden çizilir */
export async function konsolDiliniKaydet(dil: "tr" | "en" | null) {
  return attempt(async () => {
    const r = await dilimiYaz(await requireYonetim(), dil);
    refresh();
    return r;
  });
}

/** Konsolun girişindeki "Bu hesapta … kullanılsın mı?" sorusunun yanıtı */
export async function konsolDilOnerisiniYanitla(evet: boolean) {
  return attempt(async () => {
    await dilSorusunuYanitla(await requireYonetim(), evet);
    refresh();
    return null;
  });
}
