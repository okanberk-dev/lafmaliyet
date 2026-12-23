import "server-only";

import { and, eq } from "drizzle-orm";
import QRCode from "qrcode";

import { openPendingSecret, pendingSecret, SETUP_EXPIRED, SETUP_MAX, SETUP_STOPPED } from "@/lib/two-factor-setup";
import { logActivity } from "@/server/actions/log";
import { UserError } from "@/server/actions/util";
import { getDb, schema as s } from "@/server/db";
import { open, seal } from "@/server/secret-box";

import type { CurrentUser } from "./dal";
import { LOCK_MS, secondFactorOk } from "./giris-korumalari";
import { hesapMarkasi } from "../notify/hesap-markasi";
import { createLimiter } from "./rate-limit";
import { requirePassword, type StepUpWhere } from "./step-up";
import { formatSecret, generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, otpauthUri, TOTP_ISSUER, TOTP_ISSUER_ASIL, verifyTotp, wrongLoginCodeMessage } from "./totp";

/*
 * İki adımlı doğrulamanın kurulumu, kapatılması ve kurtarma kodları: tek gövde, iki kapı (docs/planlar/yonetim-konsolu.md
 * › Güvenlik). Panel (Hesabım ve kurulum ekranı; src/server/actions/auth.ts) panel oturumuyla, Yönetim konsolu
 * (Yöneticiler; src/server/actions/yonetim-hesap.ts) konsol oturumuyla çağırır. Kapı kişiyi (`me`) bulur; oturum
 * sürümünü artırıp o kapının oturumunu yenileyen işlevi (`rotate`) verir. Bu dosya bilerek "use server" değil:
 * buradaki işlevler istemciden çağrılamaz.
 */

/** Oturum sürümünü artırır (öteki cihazlardaki oturumlar kapanır) ve çağıran kapının bu cihazdaki oturumunu yeniler */
export type OturumYenile = (userId: number) => Promise<void>;

/**
 * Kurulum onayının hatalı kodları, bekleyen anahtar başına (anahtar her kurulumda yeniden şifrelenir: yeni kurulum
 * yeni sayaç). Bellekte, örnek başına: ilk savunma; sınıra ulaşan hata anahtarı veritabanından siler, bu bütün örneklere
 * geçer (src/lib/two-factor-setup.ts, denetim YO-05).
 */
const setupFails = createLimiter({ limit: SETUP_MAX, windowMs: LOCK_MS });

/**
 * Kapatmanın hatalı kodları, kişi başına 15 dakikada 5 (bellekte, örnek başına: ilk savunma). Parolası doğru, oturumu
 * açık biri kodu tahminle deneyemesin; deneme doğrulamadan önce sayılır, doğru kod geri verir
 */
const kodHatalari = createLimiter({ limit: SETUP_MAX, windowMs: LOCK_MS });
export const KAPATMA_KODU_YOK = "Doğrulama uygulamasındaki kodu ya da bir kurtarma kodunu girin";
export const KAPATMA_COK_DENEME = "Çok fazla hatalı kod. 15 dakika sonra yeniden deneyin.";

/** Onaylanmamış anahtarı siler (açık iki adımlıya ve bu arada başlamış yeni kuruluma dokunmaz) */
async function dropPendingSecret(userId: number, sealed?: string) {
  await getDb()
    .update(s.users)
    .set({ totpSecret: null, totpLastStep: null })
    .where(and(eq(s.users.id, userId), eq(s.users.totpEnabled, false), sealed ? eq(s.users.totpSecret, sealed) : undefined));
}

/** Kurtarma kodlarının saklanan özetleri (kişiye özel, yavaş özet; totp.ts) */
const hashCodes = (userId: number, codes: string[]) => Promise.all(codes.map((c) => hashRecoveryCode(userId, c)));

/**
 * Kurulumu başlatır: yeni anahtar (henüz açık değil, SETUP_MINUTES dakika geçerli) ve QR kodu. Parola ister: açık kalmış
 * bir oturumla başkası kendi telefonunu bağlayıp sahibini dışarıda bırakamasın.
 */
export async function ikiAdimKurulumuBaslat(me: CurrentUser, password: string, where: StepUpWhere = "Hesabım") {
  const u = await requirePassword(me, password, where);
  if (u.totpEnabled) throw new UserError("İki adımlı doğrulama zaten açık");
  const secret = generateTotpSecret();
  await getDb().update(s.users).set({ totpSecret: seal(pendingSecret(secret), "totp"), totpLastStep: null }).where(eq(s.users.id, me.id));
  const uri = otpauthUri(u.email, secret, (await hesapMarkasi(me.id)) === "asil" ? TOTP_ISSUER_ASIL : TOTP_ISSUER);
  const qr = await QRCode.toDataURL(uri, { margin: 1, width: 232, errorCorrectionLevel: "M", color: { dark: "#18181b", light: "#ffffff" } });
  return { qr, secret: formatSecret(secret), uri };
}

/**
 * Uygulamadaki kodla kurulumu onaylar; kurtarma kodlarını bir kez gösterilmek üzere döndürür. Parola istemez (kurulumu
 * başlatmak istedi), bu yüzden sınırlıdır: bekleyen anahtar SETUP_MINUTES dakika geçerli, onunla en çok SETUP_MAX hatalı
 * kod; süresi geçen ya da sınıra ulaşan anahtar silinir, kurulum parolayla yeniden başlar ve işlem geçmişine yazılır
 * (denetim YO-05).
 */
export async function ikiAdimKurulumunuOnayla(me: CurrentUser, code: string, rotate: OturumYenile) {
  const db = getDb();
  const [u] = await db.select().from(s.users).where(eq(s.users.id, me.id)).limit(1);
  if (!u?.totpSecret || u.totpEnabled) throw new UserError("Önce kurulumu başlatın");
  const sealed = u.totpSecret;
  const secret = openPendingSecret(open(sealed, "totp"));
  if (!secret) {
    await dropPendingSecret(me.id, sealed);
    throw new UserError(SETUP_EXPIRED);
  }
  // Deneme doğrulamadan ÖNCE sayılır: aynı anda gönderilen kodlar da sınırı aşamaz
  const key = `${me.id}:${sealed}`;
  if (!setupFails.hit(key)) {
    await dropPendingSecret(me.id, sealed);
    throw new UserError(SETUP_STOPPED);
  }
  const step = verifyTotp(secret, String(code), null);
  if (step === null) {
    if (!setupFails.blocked(key)) throw new UserError("Kod tutmadı. Telefonun saati doğru mu? Uygulamadaki güncel kodu girin.");
    await dropPendingSecret(me.id, sealed);
    await logActivity(me, "İki adımlı kurulum durduruldu", `${me.email}: ${SETUP_MAX} hatalı kod`);
    throw new UserError(SETUP_STOPPED);
  }
  const codes = generateRecoveryCodes();
  // Anahtar onaylanmış biçimde yeniden yazılır; okunan bekleyen anahtar bu arada değiştiyse (yeni kurulum, silindi) açılmaz
  const [done] = await db
    .update(s.users)
    .set({ totpSecret: seal(secret, "totp"), totpEnabled: true, totpLastStep: step, recoveryCodes: await hashCodes(me.id, codes) })
    .where(and(eq(s.users.id, me.id), eq(s.users.totpSecret, sealed), eq(s.users.totpEnabled, false)))
    .returning({ id: s.users.id });
  if (!done) throw new UserError("Önce kurulumu başlatın");
  await rotate(me.id);
  await logActivity(me, "İki adımlı doğrulama açıldı", me.email);
  return { codes };
}

/**
 * Kurulum penceresi kapandı: onaylanmamış anahtar silinir (açık iki adımlıya dokunmaz). Yarım bırakılan kurulumun
 * anahtarı veritabanında beklemesin; pencere kapanmadan bırakıldıysa süresi (SETUP_MINUTES) dolunca onaylanamaz.
 */
export async function ikiAdimKurulumundanVazgec(me: CurrentUser) {
  await dropPendingSecret(me.id);
  return null;
}

/**
 * Kapatma: parola VE geçerli ikinci adım (uygulamanın 6 haneli kodu ya da tek seferlik kurtarma kodu; girişteki kural,
 * giris-korumalari.ts › secondFactorOk, kod tek yazımda tüketilir). Açık kalmış bir oturumla ve öğrenilmiş bir parolayla
 * iki adımlı kapatılamasın. Önce parola (Hesabım'ın payı), sonra kod (kodHatalari)
 */
export async function ikiAdimiKapat(me: CurrentUser, password: string, code: string, rotate: OturumYenile, where: StepUpWhere = "Hesabım") {
  const u = await requirePassword(me, password, where);
  if (!u.totpEnabled) throw new UserError("İki adımlı doğrulama kapalı");
  const kod = String(code ?? "").trim();
  if (!kod) throw new UserError(KAPATMA_KODU_YOK);
  const key = String(me.id);
  if (!kodHatalari.hit(key)) throw new UserError(KAPATMA_COK_DENEME);
  if (!(await secondFactorOk(u, kod, "iki adımlıyı kapatma"))) {
    await logActivity(me, "Hatalı kod (iki adımlıyı kapatma)", me.email);
    throw new UserError(wrongLoginCodeMessage(kod, false));
  }
  kodHatalari.undo(key);
  await getDb().update(s.users).set({ totpEnabled: false, totpSecret: null, totpLastStep: null, recoveryCodes: null }).where(eq(s.users.id, me.id));
  await rotate(me.id);
  await logActivity(me, "İki adımlı doğrulama kapatıldı", me.email);
  return null;
}

/** Yeni kurtarma kodları (eskiler geçersiz olur); parola ister */
export async function kurtarmaKodlariniYenile(me: CurrentUser, password: string, where: StepUpWhere = "Hesabım") {
  const u = await requirePassword(me, password, where);
  if (!u.totpEnabled) throw new UserError("İki adımlı doğrulama kapalı");
  const codes = generateRecoveryCodes();
  await getDb().update(s.users).set({ recoveryCodes: await hashCodes(me.id, codes) }).where(eq(s.users.id, me.id));
  await logActivity(me, "Kurtarma kodları yenilendi", me.email);
  return { codes };
}
