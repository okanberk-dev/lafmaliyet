"use server";

import { and, count, eq, ne, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { nameTakenBy, sameName } from "@/lib/activity-person";
import { ASIL_EPOSTA_SABIT, asilAdresRet, isAnaAdmin, isAnaAdminEmail } from "@/lib/asil-yonetici";
import { needsTwoFactorSetup, twoFactorSetupHref } from "@/lib/admin-security";
import { PROFILE_LIST_REFUSAL, PROFILE_OWN_LIST_REFUSAL } from "@/lib/notify-recipients";
import { PERSONEL_SUBESI_KAPALI, personelSubesiKapali } from "@/lib/perakende/magaza-yetkileri";
import { authMetin } from "@/lib/auth-metin";
import type { Role } from "@/lib/constants";
import type { KisiDiliGirdisi } from "@/lib/dil";
import { dilli } from "@/lib/dil/hata";
import { canOpen, homeFor, isRetiredRole } from "@/lib/roles";
import { canOpenFor, KAPSAM_METINLERI, kapsamliHesapMi, kapsamliMi, kapsamliYoneticiSubesiz } from "@/lib/yonetici-kapsami";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { clearPending, endSession, girisDilKisisi, kapsamSatirlari, managerWithoutBranch, oturumDilKisisi, readDevice, readPending, rememberDevice, requireSignedIn, requireUser, startPending, startSession } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { charge, ghostAttempt, knownDeviceId, lockedMessage, logLock, loginIp, padTo, refund, slow, TOO_MANY, WRONG } from "@/server/auth/giris-korumalari";
import { clearDeviceAttempts, consumeRecoveryList, consumeTotpStep } from "@/server/auth/login-locks";
import { clientIp } from "@/server/auth/rate-limit";
import { noteNewDevice } from "@/server/auth/new-device";
import { deviceSeenBefore, verifyPending } from "@/server/auth/session";
import { requirePassword } from "@/server/auth/step-up";
import { consumeRecoveryCode, verifyTotp, wrongLoginCodeMessage } from "@/server/auth/totp";
import { ikiAdimiKapat, ikiAdimKurulumuBaslat, ikiAdimKurulumundanVazgec, ikiAdimKurulumunuOnayla, kurtarmaKodlariniYenile } from "@/server/auth/iki-adim";
import { parolayiDegistir, type PasswordState as ParolaDurumu } from "@/server/auth/parola-degistir";
import { expireUserTokens } from "@/server/auth/user-tokens";
import { getDb, schema as s } from "@/server/db";
import { formIletisi } from "@/server/dil";
import { dilOnerisiniKur } from "@/server/dil-cerez";
import { listsWithEmail } from "@/server/notify/recipients";
import { open } from "@/server/secret-box";

import { logActivity } from "./log";
import { attempt, UserError, zText } from "./util";

/*
 * Girişin korumaları (IP sınırı, hesap kilidi, bilinen cihazın payı, kayıtsız e-postada sahte bekleme, kilidin işlem
 * geçmişi) kasa açılışının girişiyle ortak: src/server/auth/giris-korumalari.ts. Davranış ve sayaçlar aynı.
 */

export type LoginState = { error?: string; email?: string; step?: "password" | "totp" };

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Geçerli bir e-posta girin"),
  password: z.string().min(1, "Parola gerekli"),
  next: z.string().optional(),
});

/**
 * Girişten sonra gidilecek adres: yalnız panel içi ve rolün açabildiği bir ekran ya da Claude bağlantısının onay ekranı
 * (/baglan?istek=…), yoksa rolün ana sayfası
 */
function safeNext(next: string | undefined, role: Role) {
  const fallback = homeFor(role);
  if (!next || !(next.startsWith("/panel") || next.startsWith("/baglan?")) || next.startsWith("//") || next.includes("\\")) return fallback;
  return canOpen(role, next.split(/[?#]/)[0]) ? next : fallback;
}

/**
 * Şubelerle sınırlı yönetici (docs/ROLLER.md › Şubelerle sınırlı yönetici) girişten sonra yalnız ona açık sınıflı ekrana döner
 * (canOpenFor); işletme geneli ekranı burada açık saymayız (kapsamı henüz okunmadı), ana ekranına düşer. Öbür herkes safeNext
 */
function kapsamliHedef(target: string, user: { role: Role; branchScoped: boolean; email: string }) {
  if (!kapsamliHesapMi({ role: user.role, branchScoped: user.branchScoped, asil: isAnaAdmin(user) })) return target;
  return canOpenFor({ role: user.role, subeKapsami: [], anaIsletme: false }, target.split(/[?#]/)[0]) ? target : homeFor(user.role);
}

/** Şubesi olmayan ya da şubesi pasif müdürün girişi */
const MANAGER_NO_BRANCH = "Müdür hesabınızın şubesi seçili değil ya da şube kapalı. Yöneticiden Kullanıcılar & roller'de şubenizi seçmesini isteyin.";

async function completeLogin(user: typeof s.users.$inferSelect, next: string | undefined, dilKisisi?: KisiDiliGirdisi) {
  await getDb().update(s.users).set({ lastLoginAt: new Date(), failedLogins: 0, lockedUntil: null }).where(eq(s.users.id, user.id));
  // Yeni cihaz (src/lib/admin-security.ts): bu tarayıcıdan bu hesapla daha önce giriş yapılmadıysa; hesabın ilk girişi sayılmaz
  const fresh = user.lastLoginAt !== null && !deviceSeenBefore(await readDevice(), user.id);
  const did = await rememberDevice(user);
  await clearDeviceAttempts(getDb(), user.id, did);
  await startSession(user, dilKisisi);
  // Uyarı girişi bozmaz (noteNewDevice hata fırlatmamaya çalışır; yine de)
  if (fresh) await noteNewDevice(user, await headers()).catch((e: unknown) => console.error("[giriş] yeni cihaz uyarısı", e));
  const target = kapsamliHedef(safeNext(next, user.role), user);
  // İki adımlısı kapalı yönetici ya da müdür panel yerine kurulum ekranına (yalnız ADMIN_2FA_REQUIRED=1 iken zorunlu)
  redirect(needsTwoFactorSetup(user) ? twoFactorSetupHref(target) : target);
}

export async function loginAction(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const started = Date.now();
  const ileti = await formIletisi(formData);
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    next: formData.get("next") || undefined,
  });
  if (!parsed.success) return { error: ileti(parsed.error.issues[0].message), email: String(formData.get("email") ?? "") };
  const { email, password, next } = parsed.data;
  const db = getDb();

  let [user] = await db.select().from(s.users).where(eq(s.users.email, email)).limit(1);

  // İlk kurulum: hiç kullanıcı yoksa ortam değişkenindeki yönetici bilgileriyle hesap açılır
  if (!user) {
    const [{ n }] = await db.select({ n: count() }).from(s.users);
    const envEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    if (n === 0 && envEmail && process.env.ADMIN_PASSWORD && email === envEmail && password === process.env.ADMIN_PASSWORD) {
      [user] = await db
        .insert(s.users)
        .values({ email, name: process.env.ADMIN_NAME ?? "Yönetici", passwordHash: await hashPassword(password), role: "admin" })
        .returning();
    }
  }

  // Her başarısız yanıt aynı sürede ve aynı sözlerle döner: kayıtlı / kayıtsız e-posta ayırt edilemesin
  const fail = async (error: string): Promise<LoginState> => {
    await padTo(started);
    return { error: ileti(error), email };
  };
  const deviceId = user?.active ? knownDeviceId(user, await readDevice()) : null;
  const ip = clientIp(await headers());
  // Her deneme IP'nin payından düşer (bilinen cihazınki de); doğru parola geri verir
  if (!loginIp.hit(ip)) return fail(TOO_MANY);

  // Kayıtsız, pasif ya da rolü kaldırılmış (muhasebeci; src/lib/roles.ts › RETIRED_ROLES): parola yine bir özetle denenir,
  // kilit bellekte tutulur (kayıtlı hesapla aynı kural); yanıt kayıtsız e-postanınkiyle aynı
  if (!user || !user.active || isRetiredRole(user.role)) {
    const g = await ghostAttempt(email, password);
    if (g.undoIp) loginIp.undo(ip);
    return fail(g.error);
  }

  const r = await charge(user.id, deviceId, isAnaAdmin(user));
  if (!r.ok) {
    // Kilitliyken deneme değerlendirilmez; IP'nin payından da düşmez
    loginIp.undo(ip);
    return fail(lockedMessage(r.until));
  }
  if (!(await verifyPassword(password, user.passwordHash))) {
    if (r.locked) await logLock(user, "parola", deviceId, r.seri);
    return fail(r.locked ? lockedMessage(r.locked) : WRONG);
  }
  loginIp.undo(ip);

  // Müdür şubesine kilitli olmak zorunda (docs/ROLLER.md): şubesi yoksa ya da pasifse giriş açılmaz (oturum da geçmez,
  // src/server/auth/dal.ts › managerWithoutBranch). Mağaza ya da yurt dışı şubesinin personeli de şubesi pasifken (KP-56
  // kural c, personelSubesiKapali). Parola doğru: nedeni söylenir
  let sube: Parameters<typeof girisDilKisisi>[1];
  if (user.role === "manager" || (user.role === "staff" && user.branchId)) {
    const [b] = user.branchId
      ? await db.select({ active: s.branches.active, country: s.branches.country, businessType: s.branches.businessType, locale: s.branches.locale }).from(s.branches).where(eq(s.branches.id, user.branchId)).limit(1)
      : [];
    const hesap = { role: user.role, branchId: user.branchId, branchActive: b?.active ?? null, branchCountry: b?.country ?? null, branchBusinessType: b?.businessType ?? null };
    if (managerWithoutBranch(hesap)) {
      await refund(user.id, deviceId);
      return fail(MANAGER_NO_BRANCH);
    }
    if (personelSubesiKapali(hesap)) {
      await refund(user.id, deviceId);
      return fail(PERSONEL_SUBESI_KAPALI);
    }
    sube = b;
  }
  // Şubelerle sınırlı yöneticinin açık şubesi yoksa giriş açılmaz (I4; oturum da geçmez, src/server/auth/dal.ts). Parola
  // doğru: nedeni söylenir, deneme iade edilir (müdürdeki gibi)
  const kapsamHesabi = { role: user.role, branchScoped: user.branchScoped, asil: isAnaAdmin(user) };
  if (kapsamliHesapMi(kapsamHesabi) && kapsamliYoneticiSubesiz(kapsamHesabi, await kapsamSatirlari(user.id, db))) {
    await refund(user.id, deviceId);
    return fail(KAPSAM_METINLERI.tr.GIRIS);
  }

  // Giriş sayfasındaki dil düğmesini bu girişte kullanan kişiye bir kez sorulur (docs/DIL.md › Ortak cihaz)
  const dilKisisi = await girisDilKisisi(user, sube);
  await dilOnerisiniKur(formData, dilKisisi);
  if (user.totpEnabled && user.totpSecret) {
    await refund(user.id, deviceId);
    await startPending(user, next ?? "");
    return { step: "totp", email };
  }
  await completeLogin(user, next, dilKisisi);
  return {};
}

export type TotpState = { error?: string; expired?: boolean };

/** Giriş, ikinci adım: doğrulama uygulamasındaki 6 haneli kod ya da tek seferlik kurtarma kodu */
export async function verifyLoginCodeAction(_prev: TotpState, formData: FormData): Promise<TotpState> {
  const ileti = await formIletisi(formData);
  const pending = await verifyPending(await readPending());
  if (!pending) return { error: ileti("Süre doldu, yeniden giriş yapın."), expired: true };
  const code = String(formData.get("code") ?? "").trim();
  if (!code) return { error: ileti("Kodu girin") };

  const db = getDb();
  const [user] = await db.select().from(s.users).where(eq(s.users.id, Number(pending.sub))).limit(1);
  if (!user || !user.active || isRetiredRole(user.role) || !user.totpEnabled || !user.totpSecret || user.sessionVersion !== pending.sv) {
    await clearPending();
    return { error: ileti("Oturum açılamadı, yeniden giriş yapın."), expired: true };
  }
  const deviceId = knownDeviceId(user, await readDevice());
  // Kod da doğrulanmadan önce sayılır: aynı anda gönderilen yüzlerce kod 15 dakikada 5 denemeyi aşamaz
  const r = await charge(user.id, deviceId, isAnaAdmin(user));
  if (!r.ok) {
    await clearPending();
    return { error: ileti(lockedMessage(r.until)), expired: true };
  }

  // Kod ve kurtarma kodu oturum açılmadan önce tek yazımda tüketilir: aynı kod aynı anda iki kez gönderilirse yalnız
  // biri geçer (okuyup sonra yazınca ikisi de geçiyordu); yarışı kaybeden geçersiz kod sayılır
  const secret = open(user.totpSecret, "totp");
  const step = secret ? verifyTotp(secret, code, user.totpLastStep) : null;
  if (step !== null && (await consumeTotpStep(getDb(), user.id, step))) {
    await completeLogin(user, pending.next);
    return {};
  }
  const codes = user.recoveryCodes ?? [];
  const remaining = await consumeRecoveryCode(user.id, codes, code);
  if (remaining && (await consumeRecoveryList(getDb(), user.id, codes, remaining))) {
    await logActivity(user, "Kurtarma koduyla giriş", `${remaining.length} kod kaldı`);
    await completeLogin(user, pending.next);
    return {};
  }

  if (r.locked) await logLock(user, "iki adımlı kod", deviceId, r.seri);
  await slow();
  if (r.locked) {
    await clearPending();
    return { error: ileti(lockedMessage(r.locked)), expired: true };
  }
  // Kurtarma kodu kipinde (form `mode` gönderir) ya da kod 6 haneli değilse metin kurtarma koduna göre
  return { error: ileti(wrongLoginCodeMessage(code, formData.get("mode") === "recovery")) };
}

export async function cancelLoginCodeAction() {
  await clearPending();
}

export async function logoutAction() {
  await endSession();
  redirect("/giris");
}

// ---------------------------------------------------------------- Hesabım

/**
 * Oturum sürümünü artırır (diğer cihazlardaki oturumlar kapanır) ve bu cihazın oturumunu yeniler. Bu tarayıcı yeni
 * sürümle bilinen cihaz kalır (öteki cihazların kaydı eski sürümde kalıp geçersizleşir). Dili açık oturumdan gelir
 */
async function rotateSessions(userId: number) {
  const dilKisisi = await oturumDilKisisi();
  const [u] = await getDb()
    .update(s.users)
    .set({ sessionVersion: sql`${s.users.sessionVersion} + 1` })
    .where(eq(s.users.id, userId))
    .returning();
  if (u) {
    await startSession(u, dilKisisi ?? undefined);
    await rememberDevice(u);
  }
}

/*
 * Hesabım'daki parola onayı src/server/auth/step-up.ts'te (confirmPassword / requirePassword): kişi başına 15
 * dakikada 5 hata, Kullanıcılar'daki yönetici onaylarıyla aynı pay; hatalı deneme işlem geçmişine yazılır. Buradan
 * dışa açılmaz: "use server" dosyasının dışa açtığı her işlev istemciden çağrılabilir.
 */

export type PasswordState = ParolaDurumu;

/**
 * Kendi parolası (mevcut, yeni, tekrar). Gövde src/server/auth/parola-degistir.ts'te: Yönetim konsolu › Yöneticiler ›
 * Parolamı değiştir aynısını konsol oturumuyla çağırır. Bekleyen bağlantılar ve öteki oturumlar kapanır
 */
export async function changePasswordAction(_prev: PasswordState, formData: FormData): Promise<PasswordState> {
  return tutucuyla(async () => {
    const me = await requireUser("kendi");
    return parolayiDegistir(me, formData, rotateSessions);
  });
}

const profileSchema = z.object({
  name: zText(dilli(authMetin, (m) => m.ad), 80),
  email: z.string().trim().toLowerCase().email("Geçerli bir e-posta girin"),
  password: z.string().min(1, "Değişikliği onaylamak için parolanızı girin"),
});

/**
 * Ad ve giriş e-postası; parola ile onaylanır. Ad başka bir hesabın adı olamaz: işlem geçmişinde ve sitenin olay
 * kaydında o kişi gibi görünmesin (İşlem geçmişi hesabın e-postasını da gösterir, src/lib/activity-person.ts). Asıl
 * yöneticinin e-postası değişmez (yetki adrese bağlı) ve hiçbir hesap adresini asıl yöneticinin adresine çeviremez.
 */
export async function updateProfile(input: z.input<typeof profileSchema>) {
  return attempt(async () => {
    const me = await requireUser("kendi");
    const data = profileSchema.parse(input);
    const db = getDb();
    const u = await requirePassword(me, data.password, "Hesabım");
    // Asıl yöneticinin adresi sabit (yetki ona bağlı) ve başka bir hesaba verilemez (docs/ROLLER.md › Asıl yönetici)
    if (data.email !== u.email && isAnaAdminEmail(u.email)) throw new UserError(ASIL_EPOSTA_SABIT);
    const address = asilAdresRet({ next: data.email, before: u.email });
    if (address) throw new UserError(address);
    const [{ n }] = await db
      .select({ n: count() })
      .from(s.users)
      .where(and(eq(s.users.email, data.email), ne(s.users.id, me.id)));
    // Personele "listede" ile "başka hesapta" aynı metin (PROFILE_LIST_REFUSAL): adres deneyerek liste öğrenilmesin
    // yönetici-kapsamı: kendi yalnız metin
    if (n > 0) throw new UserError(me.role === "admin" ? "Bu e-posta başka bir kullanıcıda kayıtlı" : PROFILE_LIST_REFUSAL);
    // Personel ve müdür giriş e-postasını kasa raporu alıcılarındaki ya da sabah e-postasının bildirim adreslerindeki
    // bir adrese çeviremez (E-52): gönderim bu hesabın adresini düşürür, e-posta sahibine uyarısız gitmezdi. Kendi adresi
    // bir listedeyken de değiştiremez (E-53): gönderim adresi hesaba bakarak düşürür, hesabı kalmayan eski adres yeniden
    // kasa ve sabah e-postasını alır, zil susardı. Yönetici listeyi düzeltir
    // yönetici-kapsamı: kendi şubelerle sınırlı yönetici de (firmaya giden e-posta onun adresine gitmez; adres hesapsız kalırsa giderdi)
    const listeyeBakilir = me.role !== "admin" || kapsamliMi(me);
    if (listeyeBakilir && data.email !== u.email) {
      if ((await listsWithEmail(u.email)).length) throw new UserError(PROFILE_OWN_LIST_REFUSAL);
      if ((await listsWithEmail(data.email)).length) throw new UserError(PROFILE_LIST_REFUSAL);
    }
    // Ad değişmediyse (eskiden aynı adla açılmış iki hesap) e-posta yine değiştirilebilir
    if (!sameName(data.name, u.name) && nameTakenBy(data.name, me.id, await db.select({ id: s.users.id, name: s.users.name }).from(s.users))) {
      throw new UserError("Bu ad başka bir kullanıcıda kayıtlı; ayırt edilecek bir ad yazın (ör. soyadının baş harfiyle)");
    }
    await db.update(s.users).set({ name: data.name, email: data.email }).where(eq(s.users.id, me.id));
    // Eski adrese gönderilmiş sıfırlama bağlantısı artık parola belirleyemez
    if (data.email !== u.email) await expireUserTokens(me.id);
    // Ad oturum çerezinde de duruyor
    const [fresh] = await db.select().from(s.users).where(eq(s.users.id, me.id)).limit(1);
    if (fresh) await startSession(fresh, me);
    await logActivity(me, "Hesap bilgileri değişti", data.email !== u.email ? `${u.email} → ${data.email}` : data.name);
    return null;
  });
}

/** Diğer cihazlardaki bütün oturumları kapatır (bu cihaz açık kalır); parola ile onaylanır */
export async function signOutOtherSessions(password: string) {
  return attempt(async () => {
    const me = await requireUser("kendi");
    await requirePassword(me, password, "Hesabım");
    await rotateSessions(me.id);
    await logActivity(me, "Diğer cihazlardaki oturumlar kapatıldı", me.email);
    return null;
  });
}

// ---------------------------------------------------------------- İki adımlı doğrulama

/*
 * Gövdeler src/server/auth/iki-adim.ts'te (Yönetim konsolu da aynılarını konsol oturumuyla çağırır,
 * src/server/actions/yonetim-hesap.ts). Buradaki kapı panelin oturumu; oturumu yenileyen rotateSessions.
 */

/**
 * Kurulumu başlatır: yeni anahtar ve QR kodu. Parola ister: açık kalmış bir oturumla başkası kendi telefonunu bağlayıp
 * sahibini dışarıda bırakamasın.
 */
export async function beginTotpSetup(password: string) {
  return attempt(async () => {
    // Kurulum ekranından da (iki adımlısı olmayan yönetici ya da müdür; src/lib/admin-security.ts) çağrılır
    const me = await requireSignedIn();
    return ikiAdimKurulumuBaslat(me, password);
  });
}

/** Uygulamadaki kodla kurulumu onaylar; kurtarma kodlarını bir kez gösterilmek üzere döndürür (sınırlar iki-adim.ts'te) */
export async function confirmTotpSetup(code: string) {
  return attempt(async () => {
    const me = await requireSignedIn();
    return ikiAdimKurulumunuOnayla(me, code, rotateSessions);
  });
}

/** Kurulum penceresi kapandı: onaylanmamış anahtar silinir (açık iki adımlıya dokunmaz) */
export async function cancelTotpSetup() {
  return attempt(async () => {
    const me = await requireSignedIn();
    return ikiAdimKurulumundanVazgec(me);
  });
}

/** Kapatma parola ve geçerli kod (ya da kurtarma kodu) ister */
export async function disableTotp(password: string, code: string) {
  return attempt(async () => {
    const me = await requireUser("kendi");
    return ikiAdimiKapat(me, password, code, rotateSessions);
  });
}

/** Yeni kurtarma kodları (eskiler geçersiz olur) */
export async function regenerateRecoveryCodes(password: string) {
  return attempt(async () => {
    const me = await requireUser("kendi");
    return kurtarmaKodlariniYenile(me, password);
  });
}
