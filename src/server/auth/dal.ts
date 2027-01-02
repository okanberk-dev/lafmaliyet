import "server-only";

import { randomBytes } from "node:crypto";

import { and, eq, lt, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";

import { needsTwoFactorSetup, TWO_FACTOR_SETUP_PATH } from "@/lib/admin-security";
import type { Role } from "@/lib/constants";
import { isAnaAdmin, KONSOLDA_YAPILIR, yalnizAsilYonetici, type AsilYoneticiIsi } from "@/lib/asil-yonetici";
import { evDiliCoz, istekDiliCoz, type Dil, type EvKaynagi, type KisiDiliGirdisi } from "@/lib/dil";
import { subeEkranlariTamam } from "@/lib/dil/ev-ekranlari";
import { personelSubesiKapali } from "@/lib/perakende/magaza-yetkileri";
import { BRANCH_ROLES, can, homeFor, isAdmin, isRetiredRole, managerWithoutBranch, type Capability } from "@/lib/roles";
import { YONETIM_GIRIS, YONETIM_OTURUM_BITTI } from "@/lib/yonetim-host";
import { KAPSAM_METINLERI, kapsamImzasi, kapsamliHesapMi, kapsamliYoneticiSubesiz, oturumKapsami, yuzeyAcik, type OturumKapsamSatiri, type YuzeySinifi } from "@/lib/yonetici-kapsami";
import { getDb, schema as s } from "@/server/db";
import { oturumDiliniSil, oturumDiliniYaz } from "@/server/dil-cerez";
import { istekAni } from "@/server/istek-ani";
import { kaliciIzinBaglami, type StandingActor } from "@/server/kalici-izin-baglami";
import { UserError } from "@/server/user-error";

import { istekTutucusu, KapsamTutucusuYok, kisiDeposu } from "./istek-tutucusu";

import {
  addDeviceUser,
  COOKIE_BASE,
  DEVICE_COOKIE,
  DEVICE_DAYS,
  expiredLoginQuery,
  LEGACY_COOKIES,
  PENDING_COOKIE,
  PENDING_MINUTES,
  readCookie,
  SESSION_COOKIE,
  SESSION_DAYS,
  signDevice,
  signPending,
  signSession,
  signYonetim,
  signYonetimPending,
  verifyDevice,
  verifySession,
  verifyYonetim,
  YONETIM_COOKIE,
  YONETIM_PENDING_COOKIE,
  YONETIM_SAAT,
  type DeviceToken,
  type SessionPayload,
} from "./session";

type Jar = Awaited<ReturnType<typeof cookies>>;

/** Çerezi siler; eski (öneksiz) adı başkaysa onu da kendi yolunda */
function drop(jar: Jar, name: string, legacy: { name: string; path: string }) {
  jar.set(name, "", { ...COOKIE_BASE, maxAge: 0 });
  if (legacy.name !== name) jar.set(legacy.name, "", { path: legacy.path, maxAge: 0 });
}

export interface CurrentUser {
  id: number;
  name: string;
  email: string;
  /** Rol (src/lib/roles.ts): yetki her zaman buradan, `can(role, …)` ile sorulur */
  role: Role;
  /**
   * Personelin ve müdürün şubesi (doluysa panel bu şubede kilitli, src/server/branch-scope.ts); müdürde hep dolu ve
   * etkin (değilse oturum açılmaz), yöneticide hep boş
   */
  branchId?: string | null;
  /**
   * Şubelerle sınırlı yöneticinin şubeleri (`S`: şubesi silinmemiş kapsam satırları, şube sırasıyla; docs/ROLLER.md ›
   * Şubelerle sınırlı yönetici). Kapsamsız hesapta (müdür, personel, bütün şubeleri gören ve asıl yönetici) null. Kurallar
   * önce `kapsamliMi`'ye bakar (src/lib/yonetici-kapsami.ts)
   */
  subeKapsami: readonly string[] | null;
  /** Kapsamlı yöneticinin şubeleri silinmemiş bütün Türk lirası şubelerini kapsıyor mu (işletme geneli); kapsamsızda false */
  anaIsletme: boolean;
  /** Kişinin seçtiği dil (docs/DIL.md); seçmemişse alan yok */
  locale?: Dil;
  /** Şubesinden gelen dil (şubeye kilitli ya da şubeleriyle sınırlı hesap); yalnız kapısı açıkken geçer (src/lib/dil) */
  evDili?: Dil;
  evKaynagi?: EvKaynagi;
}

/** Oturumun kullanıcısı ve iki adımlıyı kurmadan panele giremeyen kişi mi (zorunluluk açıkken yönetici, müdür; src/lib/admin-security.ts) */
type SessionUser = CurrentUser & { needsTwoFactor: boolean; totpEnabled: boolean };

/**
 * Oturumu doğrular ve kullanıcı veritabanında hâlâ aktif mi diye bakar (iki adımlı zorunluluğunu söyler, uygulamaz).
 * Sunucu bileşeni çiziminde bir kez okunur (React cache: düzen, sayfa ve bölümler aynı okumayı paylaşır); eylemde, uçta
 * ve betikte her çağrı yeniden okur. Next'in aynı istekteki ön getirme çiziminde baştan durur: sayfanın okumaları ikinci
 * kez yapılmaz (src/server/istek-ani.ts)
 */
const readSessionUser = cache(async (): Promise<SessionUser | null> => {
  await istekAni();
  const token = readCookie(await cookies(), SESSION_COOKIE, LEGACY_COOKIES.session.name);
  const session = await verifySession(token);
  if (!session) return null;
  const jti = typeof session.jti === "string" ? session.jti : null;
  const [u] = await getDb()
    .select({
      id: s.users.id,
      name: s.users.name,
      email: s.users.email,
      role: s.users.role,
      branchId: s.users.branchId,
      active: s.users.active,
      sessionVersion: s.users.sessionVersion,
      totpEnabled: s.users.totpEnabled,
      revoked: s.revokedSessions.id,
      branchScoped: s.users.branchScoped,
      branchActive: s.branches.active,
      branchCountry: s.branches.country,
      branchBusinessType: s.branches.businessType,
      locale: s.users.locale,
      branchLocale: s.branches.locale,
    })
    .from(s.users)
    .leftJoin(s.revokedSessions, jti ? eq(s.revokedSessions.id, jti) : sql`false`)
    .leftJoin(s.branches, eq(s.branches.id, s.users.branchId))
    .where(eq(s.users.id, Number(session.sub)))
    .limit(1);
  // Parola / iki adımlı doğrulama değiştiyse ya da yönetici oturumları kapattıysa eski çerez geçmez; çıkış yapılmış
  // oturumun çerezi de (kopyası alınmış olsa bile) geçmez. Rol değişince oturum sürümü artar (settings.ts › saveUser)
  if (!u || !u.active || (session.sv ?? 1) !== u.sessionVersion || u.revoked) return null;
  if (managerWithoutBranch(u)) return null;
  // Şubesi pasife alınan mağaza ya da yurt dışı şubesinin personeli müdürün emsaliyle (KP-56 kural c;
  // src/lib/perakende/magaza-yetkileri.ts › personelSubesiKapali): kilidi kalkıp "Tümü"ye düşmez, oturumu yok sayılır
  if (personelSubesiKapali(u)) return null;
  // Kaldırılan rol (muhasebeci; src/lib/roles.ts › RETIRED_ROLES): çerezi zaten tanınmaz, veritabanındaki satır da geçmez
  if (isRetiredRole(u.role)) return null;
  // yönetici-kapsamı: muaf yöneticinin şubesi yok, kapsamı aşağıda ayrıca kurulur
  const branchId = (BRANCH_ROLES as readonly string[]).includes(u.role) ? u.branchId : null;
  const temel = { id: u.id, name: u.name, email: u.email, role: u.role, branchId, needsTwoFactor: needsTwoFactorSetup(u), totpEnabled: u.totpEnabled, ...(u.locale ? { locale: u.locale } : {}) };
  // Şubelerle sınırlı yönetici (bayrak açık, asıl değil): ikinci sorgu yalnız bu hesapta çalışır, öbür hesaplarda maliyet
  // yok ve davranış bugünküyle aynı (K2). Açık şubesi yoksa oturum yok (I4). Kişi isteğin tutucusuna yazılır; tutucusu
  // kurulmamış bağlamda (sarılmamış eylem ya da rota) oturum verilmez, kapsam okunamadan "Tümü"ye düşülmez (K20)
  const hesap = { role: u.role, branchScoped: u.branchScoped, asil: isAnaAdmin(u) };
  const tutucu = istekTutucusu();
  if (!kapsamliHesapMi(hesap)) {
    // Kapsamsız hesap: şube kütüğünün süzgeci oturumu yeniden sormaz (src/server/branches.ts › suzulecekKisi). Aynı tutucuda
    // daha önce sınırlı bir yöneticinin oturumu okunduysa kapsam onda kalmaz: tutucu son okunan oturumundur
    if (tutucu) {
      tutucu.kisi = undefined;
      tutucu.okundu = true;
    }
    return { ...temel, subeKapsami: null, anaIsletme: false, ...evDiliCoz({ branchId, branchLocale: u.branchLocale, ekranlarTamam: subeEkranlariTamam({ businessType: u.branchBusinessType, country: u.branchCountry }), kapsamDilleri: null }) };
  }
  if (!tutucu) throw new KapsamTutucusuYok();
  const satirlar = await kapsamSatirlari(u.id);
  if (kapsamliYoneticiSubesiz(hesap, satirlar)) return null;
  const kapsam = oturumKapsami(hesap, satirlar)!;
  const kisi = { role: u.role, subeKapsami: kapsam.subeKapsami, anaIsletme: kapsam.anaIsletme, ...(u.locale ? { locale: u.locale } : {}) };
  tutucu.kisi = kisi;
  // Ayrı ve geçici tutucuda: yeniden okuma isteğin kişisini değiştirmez, yanıt yalnız evet / hayır
  tutucu.ayniKisi ??= async () => {
    const simdi = await kisiDeposu.run({}, getCurrentUser);
    return simdi?.id === u.id && kapsamImzasi(simdi) === kapsamImzasi(kisi);
  };
  const kapsamDilleri = satirlar.filter((b) => kapsam.subeKapsami.includes(b.id)).map((b) => b.locale);
  return { ...temel, ...kapsam, ...evDiliCoz({ branchId, branchLocale: null, ekranlarTamam: false, kapsamDilleri }) };
});

/**
 * Kalıcı iznin sahibi (src/server/kalici-izin-baglami.ts): sabah işinin isteğinde çerez yoktur, iş izni verenin adına çalışır.
 * Çerezin yerini iznin kimliği tutar; hesap bugünkü satırdan okunur ve yalnız etkin ASIL yöneticiyse geçer (kapsamlı yönetici,
 * müdür, rolü ya da adresi değişen hesap hiç) ve oturum sürümü izin verilirkenki gibiyse: parola değişince ya da oturumlar
 * kapatılınca çerez gibi izin de geçmez. Bellek yok: her çağrı yeniden okur
 */
async function standingUser({ userId, sessionVersion }: Pick<StandingActor, "userId" | "sessionVersion">): Promise<SessionUser | null> {
  const [u] = await getDb()
    .select({ id: s.users.id, name: s.users.name, email: s.users.email, role: s.users.role, active: s.users.active, sessionVersion: s.users.sessionVersion, totpEnabled: s.users.totpEnabled, locale: s.users.locale })
    .from(s.users)
    .where(eq(s.users.id, userId))
    .limit(1);
  // yönetici-kapsamı: muaf izni yalnız asıl yönetici verir ve onun adına çalışır
  if (!u?.active || u.role !== "admin" || !isAnaAdmin(u) || u.sessionVersion !== sessionVersion) return null;
  const tutucu = istekTutucusu();
  if (tutucu && !tutucu.kisi) tutucu.okundu = true;
  return { id: u.id, name: u.name, email: u.email, role: u.role, branchId: null, needsTwoFactor: needsTwoFactorSetup(u), totpEnabled: u.totpEnabled, subeKapsami: null, anaIsletme: false, ...(u.locale ? { locale: u.locale } : {}) };
}

/** Oturumun kullanıcısı: kalıcı iznin bağlamında iznin sahibi, değilse çerezin oturumu */
async function sessionUser(): Promise<SessionUser | null> {
  const izin = kaliciIzinBaglami();
  return izin ? standingUser(izin) : readSessionUser();
}

/**
 * Kapsamlı yöneticinin oturum ve giriş sorgusu: kütüğün her şubesi ve bu hesabın kapsamında mı (src/lib/yonetici-kapsami.ts ›
 * oturumKapsami, kapsamliYoneticiSubesiz)
 */
export async function kapsamSatirlari(userId: number, db: Pick<ReturnType<typeof getDb>, "select"> = getDb()): Promise<(OturumKapsamSatiri & { locale: string })[]> {
  return db
    .select({
      id: s.branches.id,
      name: s.branches.name,
      active: s.branches.active,
      sortOrder: s.branches.sortOrder,
      currency: s.branches.currency,
      deletedAt: s.branches.deletedAt,
      locale: s.branches.locale,
      kapsamda: sql<boolean>`(${s.userBranchScopes.userId} is not null)`,
    })
    .from(s.branches)
    .leftJoin(s.userBranchScopes, and(eq(s.userBranchScopes.branchId, s.branches.id), eq(s.userBranchScopes.userId, userId)));
}

// Şubesi kapalı müdürün kuralı saf dosyada (src/lib/roles.ts): oturum, giriş ve bildirim aynı kuralı okur
export { managerWithoutBranch };

const toCurrent = ({ id, name, email, role, branchId, subeKapsami, anaIsletme, locale, evDili, evKaynagi }: SessionUser): CurrentUser => ({
  id,
  name,
  email,
  role,
  branchId,
  subeKapsami,
  anaIsletme,
  ...(locale ? { locale } : {}),
  ...(evDili ? { evDili, evKaynagi } : {}),
});

/**
 * Oturumdaki kullanıcı. İki adımlıyı kurmamış yönetici ya da müdür (zorunluluk açıkken; docs/DEPLOY.md › 6a) burada oturumsuz
 * sayılır: veri uçları (canlı veri, dışa aktarma, fotoğraflar…) ona hiçbir şey vermez; sayfalar ve eylemler requireUser
 * ile kurulum ekranına gönderir.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const u = await sessionUser();
  return u && !u.needsTwoFactor ? toCurrent(u) : null;
}

/**
 * Oturum geçerli ama kişi iki adımlıyı kurmadan panele giremeyen (zorunlu roldeki) hesap mı. getCurrentUser'ın null'unu kendisi
 * yönlendiren sayfa (Claude bağlantısının onay ekranı) bununla ayırır: bu kişi girişe "oturum bitti" diye gönderilmez
 * (proxy geçerli oturumunu silerdi), kurulum ekranına gider.
 */
export async function awaitingTwoFactorSetup(): Promise<boolean> {
  return (await sessionUser())?.needsTwoFactor === true;
}

/** Oturumdaki kişinin dili için gerekenler (src/server/dil.ts); iki adımlıyı kurmamış kişi de. Oturum yoksa null */
export async function oturumDilKisisi(): Promise<KisiDiliGirdisi | null> {
  const u = await sessionUser();
  return u && { locale: u.locale, evDili: u.evDili, evKaynagi: u.evKaynagi };
}

/**
 * Girişte, oturum kurulmadan, kişinin dili için gerekenler: şubeye kilitli ve dil seçmemiş hesapta şubesinin dili de (oturumla
 * aynı kural), öbür hesapta ek okuma yok. Sınırlı yöneticinin şubeleri okunmaz: ekran kapısı kapalı. Şubeyi zaten okumuş
 * çağıran satırı verir (`sube`), ikinci kez okunmaz
 */
export async function girisDilKisisi(
  user: { role: Role; branchId?: string | null; locale?: Dil | null },
  sube?: Pick<typeof s.branches.$inferSelect, "locale" | "country" | "businessType">,
): Promise<KisiDiliGirdisi> {
  // yönetici-kapsamı: muaf kişinin kendi şubesinin dili (veri değil)
  const branchId = (BRANCH_ROLES as readonly string[]).includes(user.role) ? (user.branchId ?? null) : null;
  if (user.locale || !branchId) return { locale: user.locale };
  const [b] = sube
    ? [sube]
    : await getDb()
        .select({ locale: s.branches.locale, country: s.branches.country, businessType: s.branches.businessType })
        .from(s.branches)
        .where(eq(s.branches.id, branchId))
        .limit(1);
  return { locale: null, ...(b && evDiliCoz({ branchId, branchLocale: b.locale, ekranlarTamam: subeEkranlariTamam(b), kapsamDilleri: null })) };
}

/** Oturum yoksa ya da geçersizse giriş sayfası (requireUser ve requireSignedIn ortak) */
async function toLogin(): Promise<never> {
  // Kalıcı izin: çerez yok; iznin sahibi artık geçmiyor. Eylemin kapısı yazmadan durur
  if (kaliciIzinBaglami()) redirect("/giris");
  const token = readCookie(await cookies(), SESSION_COOKIE, LEGACY_COOKIES.session.name);
  redirect(token ? `/giris?${await expiredLoginQuery(token)}` : "/giris");
}

/**
 * Sayfa ve eylemlerde: giriş yapmamışsa giriş sayfasına yönlendirir. Çerez duruyor ama geçersizse (parola değişti,
 * hesap pasif, çıkış yapıldı) "oturum bitti" ve çerezin özetiyle gider; proxy o zaman yalnız bu çerezi siler (yoksa
 * /giris ↔ /panel arasında döngü olurdu; özetsiz `?oturum=bitti` geçerli oturumu silemez). İki adımlıyı kurmamış
 * yönetici ya da müdür (zorunluluk açıkken) panel yerine kurulum ekranına gider: kurmadan hiçbir ekranı ve eylemi kullanamaz.
 */
export async function requireUser(sinif?: YuzeySinifi): Promise<CurrentUser> {
  const user = await sessionUser();
  if (!user) return toLogin();
  if (user.needsTwoFactor) redirect(TWO_FACTOR_SETUP_PATH);
  return kapsamaUy(toCurrent(user), sinif);
}

/**
 * Kapalı varsayılan (K5): şubelerle sınırlı yönetici sayfaya, eyleme ya da uca ancak kapı bir yüzey sınıfı veriyorsa ve sınıf
 * ona açıksa girer; değilse kapsam dışı sayfasına. Müdür, personel, bütün şubeleri gören ve asıl yönetici için hiçbir şey
 * değişmez (`yuzeyAcik` onlarda hep true)
 */
async function kapsamaUy(user: CurrentUser, sinif: YuzeySinifi | undefined): Promise<CurrentUser> {
  if (!yuzeyAcik(user, sinif)) return kapsamDisi();
  return user;
}

/** Kapsamlı yöneticinin kapalı yüzeyi: sayfada ve sunucu eyleminde kapsam dışı sayfasına yönlendirir */
export async function kapsamDisi(): Promise<never> {
  redirect(KAPSAM_DISI_YOLU);
}

/** Kapsam dışı sayfası (src/app/panel/kapsam-disi/page.tsx) */
export const KAPSAM_DISI_YOLU = "/panel/kapsam-disi";

/**
 * Rota işleyicilerinin kapısı (getCurrentUser ile okuyan uçlar): kişi kapsamlı yöneticiyse ve uç sınıfı ona kapalıysa 403
 * JSON (`{ hata }`), değilse null (uç bugünkü gibi sürer)
 */
export function kapsamKapisi(me: CurrentUser | null, sinif?: YuzeySinifi): Response | null {
  if (!me || yuzeyAcik(me, sinif)) return null;
  return Response.json({ hata: KAPSAM_METINLERI.tr.API }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
}

/**
 * Yalnız iki adımlı kurulum ekranı ve kurulum eylemleri (başlat, onayla, vazgeç): giriş yapmış herkes geçer, iki
 * adımlıyı henüz kurmamış yönetici ya da müdür de. Başka hiçbir yerde kullanılmaz (tests/yonetici-guvenlik.test.ts tutar).
 */
export async function requireSignedIn(): Promise<SessionUser> {
  const user = await sessionUser();
  if (!user) return toLogin();
  return user;
}

/** Yetkisiz istek: kişi kendi ana ekranına yönlendirilir (homeFor) */
async function refuse(user: CurrentUser): Promise<never> {
  redirect(homeFor(user.role));
}

/** Yalnızca yönetici. Başka rol kendi ana ekranına yönlendirilir (homeFor). */
export async function requireAdmin(sinif?: YuzeySinifi): Promise<CurrentUser> {
  const user = await requireUser(sinif);
  // yönetici-kapsamı: muaf rol kapısı; kapsam requireUser(sinif) ile önce sorulur
  if (!isAdmin(user.role)) return refuse(user);
  return user;
}

/**
 * Yalnız verilen roller (src/lib/roles.ts); başka rol kendi ana ekranına yönlendirilir. Yetenek tablosuyla anlatılabilen
 * her yerde requireCan tercih edilir.
 */
export async function requireRole(...roles: readonly Role[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) return refuse(user);
  return user;
}

/** requireRole, yüzey sınıfıyla: kapsamlı yönetici rolü tutuyorsa yalnız sınıf ona açıksa geçer */
export async function requireRoleSinif(sinif: YuzeySinifi, ...roles: readonly Role[]): Promise<CurrentUser> {
  const user = await requireUser(sinif);
  if (!roles.includes(user.role)) return refuse(user);
  return user;
}

/**
 * Yetenek kapısı (src/lib/roles.ts › CAPABILITIES): rol bu yeteneğe sahip değilse kendi ana ekranına yönlendirilir.
 * Her yazan sunucu eylemi en az `requireCan("kayit.yaz")` (ya da requireAdmin) ister (tests/roller.test.ts eylemleri tarar).
 */
export async function requireCan(cap: Capability, sinif?: YuzeySinifi): Promise<CurrentUser> {
  const user = await requireUser(sinif);
  if (!can(user.role, cap)) return refuse(user);
  return user;
}

/**
 * Asıl yöneticinin işleri (docs/ROLLER.md › Asıl yönetici; src/lib/asil-yonetici.ts) YALNIZ Yönetim konsolunun geçerli
 * oturumuyla (getYonetimUser: asıl yönetici, hesap etkin, oturum sürümü aynı; docs/planlar/yonetim-konsolu.md › K-C).
 * Panel (ladmin) oturumu hiçbir zaman geçmez: önce yönetici kapısı (oturumsuz istek girişe, başka rol kendi ana ekranına);
 * asıl yönetici ladmin'den gelirse "Bu iş Yönetim konsolunda yapılır", öteki yönetici "Bu
 * işlemi yalnız asıl yönetici yapar: …" (`is`: hangi işlem). Eylemler bunu ilk yazımdan ve parola sorusundan önce çağırır
 */
export async function requireAnaAdmin(is: AsilYoneticiIsi = "subeAcma"): Promise<CurrentUser> {
  const konsol = await getYonetimUser();
  if (konsol) return konsol;
  const user = await requireAdmin();
  throw new UserError(isAnaAdmin(user) ? KONSOLDA_YAPILIR : yalnizAsilYonetici(is));
}

// ---------------------------------------------------------------- Yönetim konsolu

/**
 * Konsol oturumunun kullanıcısı (docs/planlar/yonetim-konsolu.md; çerez ve belirteç src/server/auth/session.ts): konsol
 * çerezi geçerli, hesap var ve etkin, oturum sürümü aynı, oturum kapatılmamış, rol yönetici ve asıl yönetici
 * (`isAnaAdmin`; LADMIN_ANA_ADMIN değişirse eski asıl yönetici düşer), iki adımlı zorunluyken kurulmuş. Değilse null;
 * yan etkisi yok (çerezi silmez)
 */
export async function getYonetimUser(): Promise<CurrentUser | null> {
  // Panel oturumundaki gibi (readSessionUser): ön getirme çiziminde çerezden, saatten ve veritabanından önce durur
  await istekAni();
  const session = await verifyYonetim((await cookies()).get(YONETIM_COOKIE)?.value);
  if (!session || typeof session.sv !== "number") return null;
  const jti = typeof session.jti === "string" ? session.jti : null;
  const [u] = await getDb()
    .select({
      id: s.users.id,
      name: s.users.name,
      email: s.users.email,
      role: s.users.role,
      active: s.users.active,
      sessionVersion: s.users.sessionVersion,
      totpEnabled: s.users.totpEnabled,
      revoked: s.revokedSessions.id,
      locale: s.users.locale,
    })
    .from(s.users)
    .leftJoin(s.revokedSessions, jti ? eq(s.revokedSessions.id, jti) : sql`false`)
    .where(eq(s.users.id, Number(session.sub)))
    .limit(1);
  if (!u || !u.active || session.sv !== u.sessionVersion || u.revoked) return null;
  // yönetici-kapsamı: muaf konsol yalnız asıl yöneticinin
  if (u.role !== "admin" || !isAnaAdmin(u) || needsTwoFactorSetup(u)) return null;
  // Konsolun isteğinde kişi asıl yöneticidir: şube kütüğü süzülmez (aynı tarayıcıda açık bir panel oturumuna bakılmaz)
  const tutucu = istekTutucusu();
  if (tutucu && !tutucu.kisi) tutucu.okundu = true;
  return { id: u.id, name: u.name, email: u.email, role: u.role, branchId: null, subeKapsami: null, anaIsletme: false, ...(u.locale ? { locale: u.locale } : {}) };
}

/**
 * Konsolun her sayfası ve konsoldan çağrılan her eylem (layout'a güvenilmez: Next sayfa geçişinde layout'u yeniden
 * koşturmaz). Oturum yoksa konsol girişine; çerez duruyor ama geçersizse (LADMIN_ANA_ADMIN değişti, hesap pasif, parola
 * değişti, çıkış yapıldı) çerezi silen yola (/yonetim/oturum-bitti, çerezin özetiyle), oradan girişe: döngü olmaz,
 * giriş sayfası da yalnız geçerli konsol oturumunu /yonetim'e gönderir
 */
export async function requireYonetim(): Promise<CurrentUser> {
  const user = await getYonetimUser();
  if (user) return user;
  const token = (await cookies()).get(YONETIM_COOKIE)?.value;
  redirect(token ? `${YONETIM_OTURUM_BITTI}?${await expiredLoginQuery(token)}` : YONETIM_GIRIS);
}

/**
 * Konsola yeni oturum: bu tarayıcıdaki önceki konsol oturumu kapatılır; panelin çerezine dokunulmaz. Çerez belirteçle
 * aynı anda biter (YONETIM_SAAT): tarayıcıda 30 gün kalmaz
 */
export async function startYonetimSession(user: { id: number; name: string; role: Role; sessionVersion: number; locale?: Dil | null }) {
  const token = await signYonetim({ sub: String(user.id), name: user.name, role: user.role, sv: user.sessionVersion });
  const jar = await cookies();
  await revokeSession(await verifyYonetim(jar.get(YONETIM_COOKIE)?.value));
  jar.set(YONETIM_PENDING_COOKIE, "", { ...COOKIE_BASE, maxAge: 0 });
  jar.set(YONETIM_COOKIE, token, { ...COOKIE_BASE, sameSite: "lax", maxAge: YONETIM_SAAT * 3600 });
  if (user.locale !== undefined) oturumDiliniYaz(jar, istekDiliCoz({ locale: user.locale }));
}

/** Konsoldan çıkış: konsol oturumu sunucuda kapatılır, yalnız konsol çerezleri silinir (panel oturumu açık kalır) */
export async function endYonetimSession() {
  const jar = await cookies();
  await revokeSession(await verifyYonetim(jar.get(YONETIM_COOKIE)?.value));
  jar.set(YONETIM_COOKIE, "", { ...COOKIE_BASE, maxAge: 0 });
  jar.set(YONETIM_PENDING_COOKIE, "", { ...COOKIE_BASE, maxAge: 0 });
  oturumDiliniSil(jar);
}

/** Konsolda parola doğru; iki adımlı kod istenecek */
export async function startYonetimPending(user: { id: number; sessionVersion: number }) {
  const token = await signYonetimPending({ sub: String(user.id), sv: user.sessionVersion });
  (await cookies()).set(YONETIM_PENDING_COOKIE, token, { ...COOKIE_BASE, sameSite: "strict", maxAge: PENDING_MINUTES * 60 });
}

export async function readYonetimPending(): Promise<string | undefined> {
  return (await cookies()).get(YONETIM_PENDING_COOKIE)?.value;
}

export async function clearYonetimPending() {
  (await cookies()).set(YONETIM_PENDING_COOKIE, "", { ...COOKIE_BASE, maxAge: 0 });
}

/**
 * Oturumu sunucuda kapatır: kimliği (jti) kapatılanlara yazılır, çerezin kopyası da artık geçmez. Satır çerezin süresi
 * dolunca gereksizleşir; süresi dolanlar burada silinir (tablo küçük kalır). Kimliksiz eski oturum kapatılamaz, kendi
 * süresiyle düşer.
 */
async function revokeSession(session: SessionPayload | null) {
  if (!session?.jti) return;
  const db = getDb();
  const expiresAt = new Date(session.exp ? session.exp * 1000 : Date.now() + SESSION_DAYS * 86_400_000);
  await db.delete(s.revokedSessions).where(lt(s.revokedSessions.expiresAt, new Date()));
  await db.insert(s.revokedSessions).values({ id: session.jti, userId: Number(session.sub), expiresAt }).onConflictDoNothing();
}

/**
 * Bu tarayıcıya yeni oturum. Tarayıcıda önceki bir oturum varsa (ad değişikliği, oturumların yenilenmesi, ortak
 * tablette sıradaki kişinin girişi) o oturum da kapatılır: yerine yenisi geldi, eski çerezin kopyası geçmesin.
 * `kisi`: şubesinden gelen dili zaten bilen çağıran (giriş, açık oturum) verir, şube yeniden okunmaz.
 */
export async function startSession(user: { id: number; name: string; role: Role; sessionVersion: number; locale?: Dil | null; branchId?: string | null }, kisi?: KisiDiliGirdisi) {
  const token = await signSession({ sub: String(user.id), name: user.name, role: user.role, sv: user.sessionVersion });
  const jar = await cookies();
  await revokeSession(await verifySession(readCookie(jar, SESSION_COOKIE, LEGACY_COOKIES.session.name)));
  drop(jar, PENDING_COOKIE, LEGACY_COOKIES.pending);
  if (LEGACY_COOKIES.session.name !== SESSION_COOKIE) jar.set(LEGACY_COOKIES.session.name, "", { path: "/", maxAge: 0 });
  jar.set(SESSION_COOKIE, token, { ...COOKIE_BASE, sameSite: "lax", maxAge: SESSION_DAYS * 24 * 60 * 60 });
  // Ayna kişinin göreceği dilde: seçimi, yoksa İngilizce şubesinin dili; panel açılınca yeniden doğrulanır (dil-saglayici.tsx)
  if (user.locale !== undefined) oturumDiliniYaz(jar, istekDiliCoz(kisi ? { ...kisi, locale: user.locale } : await girisDilKisisi(user)));
}

/**
 * Çıkış: oturum sunucuda kapatılır (çerezin kopyası alınmışsa o da geçmez; denetim YO-02), sonra çerezler silinir.
 * Kişinin öteki cihazlarındaki oturumlar açık kalır (onlar için Hesabım › Diğer cihazlardaki oturumları kapat).
 */
export async function endSession() {
  const jar = await cookies();
  await revokeSession(await verifySession(readCookie(jar, SESSION_COOKIE, LEGACY_COOKIES.session.name)));
  drop(jar, SESSION_COOKIE, LEGACY_COOKIES.session);
  drop(jar, PENDING_COOKIE, LEGACY_COOKIES.pending);
  oturumDiliniSil(jar);
}

/** Parola doğru; iki adımlı doğrulama kodu istenecek */
export async function startPending(user: { id: number; sessionVersion: number }, next: string) {
  const token = await signPending({ sub: String(user.id), sv: user.sessionVersion, next });
  const jar = await cookies();
  if (LEGACY_COOKIES.pending.name !== PENDING_COOKIE) jar.set(LEGACY_COOKIES.pending.name, "", { path: LEGACY_COOKIES.pending.path, maxAge: 0 });
  jar.set(PENDING_COOKIE, token, { ...COOKIE_BASE, sameSite: "strict", maxAge: PENDING_MINUTES * 60 });
}

export async function clearPending() {
  drop(await cookies(), PENDING_COOKIE, LEGACY_COOKIES.pending);
}

/** İki adım çerezi (parola doğru, kod bekleniyor); yoksa undefined */
export async function readPending(): Promise<string | undefined> {
  return readCookie(await cookies(), PENDING_COOKIE, LEGACY_COOKIES.pending.name);
}

/** Bu tarayıcının bilinen cihaz kaydı (imzalı çerez); yoksa ya da geçersizse null */
export async function readDevice(): Promise<DeviceToken | null> {
  return verifyDevice(readCookie(await cookies(), DEVICE_COOKIE, LEGACY_COOKIES.device.name));
}

/**
 * Başarılı girişten (ya da bu tarayıcıda oturum sürümü yenilenince) bu tarayıcı o kullanıcı için güncel oturum
 * sürümüyle bilinen cihaz olur; cihazın kimliğini döndürür
 */
export async function rememberDevice(user: { id: number; sessionVersion: number }): Promise<string> {
  const jar = await cookies();
  const prev = await verifyDevice(readCookie(jar, DEVICE_COOKIE, LEGACY_COOKIES.device.name));
  const did = prev?.did ?? randomBytes(12).toString("base64url");
  if (LEGACY_COOKIES.device.name !== DEVICE_COOKIE) jar.set(LEGACY_COOKIES.device.name, "", { path: LEGACY_COOKIES.device.path, maxAge: 0 });
  jar.set(DEVICE_COOKIE, await signDevice({ did, users: addDeviceUser(prev?.users ?? [], { id: user.id, sv: user.sessionVersion }) }), {
    ...COOKIE_BASE,
    sameSite: "strict",
    maxAge: DEVICE_DAYS * 24 * 60 * 60,
  });
  return did;
}
