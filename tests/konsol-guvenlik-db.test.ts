// Yönetim konsolunun güvenlik sıkılaştırması, gerçek Postgres'te (saf kısım tests/konsol-guvenlik.test.ts):
// - Kademeli hesap kilidi yalnız asıl yöneticide: 15 dakika, 1 saat, 6 saat, 6 saatte kalır; 24 saat sonra ya da
//   başarılı girişten (kilit alanı boşalır) sonra yeniden 15 dakika. Öteki hesap hep 15 dakika. İşlem geçmişi süreyi yazar.
// - Kilit e-postası: yalnız asıl yönetici, yalnız e-posta anahtarı varken, saatte en çok bir (sınır veritabanında).
// - Konsolda iki adımlı: aç (parola, kod), kapat (parola ve kod ya da kurtarma kodu), konsol oturumu yenilenir, panel
//   çerezi yazılmaz; panelin kapatması da kod ister.
// - Yöneticinin kilidini açmak ve oturumlarını kapatmak konsolda parola ister.
//
// KONSOL_GUVENLIK_TEST_DATABASE_URL verilmezse atlanır (kendi geçici veritabanını açar, sonunda siler).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/konsol-guvenlik-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { STEP_UP_REQUIRED, WRONG_PASSWORD } from "../src/lib/step-up";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.KONSOL_GUVENLIK_TEST_DATABASE_URL;
const DB_NAME = `laffogato_konsol_guvenlik_${process.pid}`;
const SECRET = "konsol-guvenlik-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const ASIL = "asil@ornek.com";
const PASSWORD = "Konsol-Guvenlik-Testi-7315";

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
}

describe("Konsol güvenliği: veritabanında", { skip: !SERVER_URL && "KONSOL_GUVENLIK_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let ss: typeof import("../src/server/auth/session");
  let korumalar: typeof import("../src/server/auth/giris-korumalari");
  let uyari: typeof import("../src/server/auth/kilit-uyarisi");
  let hesap: typeof import("../src/server/actions/yonetim-hesap");
  let auth: typeof import("../src/server/actions/auth");
  let settings: typeof import("../src/server/actions/settings");
  let totp: typeof import("../src/server/auth/totp");
  let jar = new Jar();
  let reqHeaders = new Headers();
  /** after() ile sıraya konan işler (kilit e-postası): sayılır, çalıştırılmaz */
  let sonraya: unknown[] = [];
  const ids = { ana: 0, ali: 0 };
  let ip = 1;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    delete process.env.resend_api_key;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => reqHeaders });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to });
      },
      notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT" || (e as Error)?.message === "NEXT_NOT_FOUND") throw e;
      },
    });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: (fn: unknown) => void sonraya.push(fn) });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    const { hashPassword } = await import("../src/server/auth/password");
    const hash = await hashPassword(PASSWORD);
    const [a] = await db.insert(s.users).values({ name: "Asıl Yönetici", email: ASIL, role: "admin", passwordHash: hash }).returning({ id: s.users.id });
    const [b] = await db.insert(s.users).values({ name: "Ali", email: "ali@ornek.com", role: "admin", passwordHash: hash }).returning({ id: s.users.id });
    ids.ana = a.id;
    ids.ali = b.id;
    dal = await import("../src/server/auth/dal");
    ss = await import("../src/server/auth/session");
    korumalar = await import("../src/server/auth/giris-korumalari");
    uyari = await import("../src/server/auth/kilit-uyarisi");
    hesap = await import("../src/server/actions/yonetim-hesap");
    auth = await import("../src/server/actions/auth");
    settings = await import("../src/server/actions/settings");
    totp = await import("../src/server/auth/totp");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    jar = new Jar();
    sonraya = [];
    reqHeaders = new Headers({ "x-forwarded-for": `10.9.0.${ip++}`, "next-action": "test" });
    delete process.env.RESEND_API_KEY;
    await db
      .update(s.users)
      .set({ failedLogins: 0, lockedUntil: null, lockStreak: 0, lockMailAt: null, totpEnabled: false, totpSecret: null, totpLastStep: null, recoveryCodes: null });
  });

  const user = async (id: number) => (await db.select().from(s.users).where(eq(s.users.id, id)))[0];
  /** 5 hatalı deneme (hesabın kilidi, bilinen cihaz yok); son denemenin sonucu */
  const kilitle = async (id: number, kademeli: boolean) => {
    let r: Awaited<ReturnType<typeof korumalar.charge>> | null = null;
    for (let i = 0; i < korumalar.MAX_FAILED; i++) r = await korumalar.charge(id, null, kademeli);
    assert.ok(r?.ok && r.locked, "beşinci denemede kilit başlar");
    return r as { ok: true; locked: Date; seri?: number };
  };
  /** Kilidin süresi (dakika, yuvarlanmış) */
  const dakika = (r: { locked: Date }) => Math.round((r.locked.getTime() - Date.now()) / 60_000);
  /** Kilidin bitmiş olduğunu (ya da `saat` önce bittiğini) yazar */
  const bitir = async (id: number, saat = 0) =>
    db
      .update(s.users)
      .set({ lockedUntil: sql`now() - interval '1 minute' - ${`${saat} hours`}::interval` })
      .where(eq(s.users.id, id));

  test("kademeli kilit: asıl yöneticide 15 dk, 1 sa, 6 sa, 6 sa; kilitliyken deneme sayılmaz", async () => {
    const birinci = await kilitle(ids.ana, true);
    assert.deepEqual([dakika(birinci), birinci.seri], [15, 1]);
    const kilitli = await korumalar.charge(ids.ana, null, true);
    assert.equal(kilitli.ok, false, "kilitliyken değerlendirilmez");
    await bitir(ids.ana);
    const ikinci = await kilitle(ids.ana, true);
    assert.deepEqual([dakika(ikinci), ikinci.seri], [60, 2]);
    await bitir(ids.ana);
    const ucuncu = await kilitle(ids.ana, true);
    assert.deepEqual([dakika(ucuncu), ucuncu.seri], [360, 3]);
    await bitir(ids.ana);
    const dorduncu = await kilitle(ids.ana, true);
    assert.deepEqual([dakika(dorduncu), dorduncu.seri], [360, 3], "6 saatte kalır");
    assert.equal(korumalar.lockedMessage(dorduncu.locked), "Çok fazla hatalı deneme. 6 saat sonra yeniden deneyin.");
    assert.equal((await user(ids.ana)).lockStreak, 3);
  });

  test("kademeli kilit: önceki kilit 24 saatten eskiyse ya da başarılı giriş kilidi boşalttıysa yeniden 15 dakika", async () => {
    await kilitle(ids.ana, true);
    await bitir(ids.ana);
    assert.equal(dakika(await kilitle(ids.ana, true)), 60);
    await bitir(ids.ana, 25);
    assert.deepEqual(
      [await kilitle(ids.ana, true)].map((r) => [dakika(r), r.seri]),
      [[15, 1]],
      "24 saatten eski kilit seriyi sıfırlar",
    );
    await bitir(ids.ana);
    // Başarılı giriş (yonetim-giris.ts › tamamla, auth.ts › completeLogin) kilit alanını boşaltır
    await db.update(s.users).set({ failedLogins: 0, lockedUntil: null }).where(eq(s.users.id, ids.ana));
    assert.equal(dakika(await kilitle(ids.ana, true)), 15);
  });

  test("kademeli kilit: parolayı bilen biri kod denemeleriyle kademeyi geri saramaz (parolanın kilidi geri verilince seri de geri döner)", async () => {
    const sureler: number[] = [];
    for (let tur = 0; tur < 4; tur++) {
      for (let i = 0; i < korumalar.MAX_FAILED - 1; i++) assert.ok((await korumalar.charge(ids.ana, null, true)).ok, "4 hatalı kod kilitsiz");
      // Parola adımı: beşinci sayım kilidi başlatır, parola doğru, sayım geri verilir (auth.ts, yonetim-giris.ts, acilis.ts)
      assert.ok((await korumalar.charge(ids.ana, null, true)).ok);
      await korumalar.refund(ids.ana, null);
      const sonra = await user(ids.ana);
      assert.ok(!sonra.lockedUntil || sonra.lockedUntil <= new Date(), "doğru parolanın sayımı geri verilince kilit kalmaz");
      // Kod adımı: bir hatalı kod daha
      const r = await korumalar.charge(ids.ana, null, true);
      assert.ok(r.ok && r.locked, "kod sayımı kilidi başlatır");
      sureler.push(dakika(r as { locked: Date }));
      await bitir(ids.ana);
    }
    assert.deepEqual(sureler, [15, 60, 360, 360]);
  });

  test("öteki hesap: kilit hep 15 dakika, seri yazılmaz; işlem geçmişi süreyi söyler", async () => {
    for (let i = 0; i < 3; i++) {
      const r = await kilitle(ids.ali, false);
      assert.deepEqual([dakika(r), r.seri], [15, undefined], `${i + 1}. kilit`);
      await bitir(ids.ali);
    }
    assert.equal((await user(ids.ali)).lockStreak, 0);
    await korumalar.logLock(await user(ids.ali), "parola", null);
    await korumalar.logLock(await user(ids.ana), "parola (yönetim konsolu)", null, 2);
    const satirlar = await db.select({ detail: s.activityLog.detail }).from(s.activityLog).where(eq(s.activityLog.action, "Hesap kilitlendi")).orderBy(desc(s.activityLog.id)).limit(2);
    assert.deepEqual(
      satirlar.map((x) => x.detail),
      [`${ASIL}: parola (yönetim konsolu), 5 hatalı deneme · 1 saat (art arda 2. kilit)`, "ali@ornek.com: parola, 5 hatalı deneme · 15 dakika"],
    );
  });

  test("kilit e-postası: yalnız asıl yönetici, yalnız anahtar varken, saatte en çok bir (veritabanında)", async () => {
    const ana = await user(ids.ana);
    const k = { where: "parola", sure: "15 dakika", seri: 1 };
    await uyari.kilitUyarisi(ana, k);
    assert.deepEqual([sonraya.length, (await user(ids.ana)).lockMailAt], [0, null], "anahtar yoksa sessizce geçer");
    process.env.RESEND_API_KEY = "re_test_yalniz_var_mi";
    await uyari.kilitUyarisi(await user(ids.ali), k);
    assert.deepEqual([sonraya.length, (await user(ids.ali)).lockMailAt], [0, null], "öteki yönetici e-posta almaz");
    await uyari.kilitUyarisi(ana, k);
    const ilk = (await user(ids.ana)).lockMailAt;
    assert.ok(ilk, "zaman yazıldı");
    assert.equal(sonraya.length, 1, "e-posta yanıttan sonra");
    // Aynı saat içinde (eşzamanlı da) ikinci e-posta yok
    await Promise.all([uyari.kilitUyarisi(ana, k), uyari.kilitUyarisi(ana, k)]);
    assert.equal(sonraya.length, 1);
    assert.equal((await user(ids.ana)).lockMailAt?.getTime(), ilk!.getTime());
    // Bir saat geçince yeniden
    await db.update(s.users).set({ lockMailAt: sql`now() - interval '61 minutes'` }).where(eq(s.users.id, ids.ana));
    await uyari.kilitUyarisi(ana, k);
    assert.equal(sonraya.length, 2);
    // logLock da gönderir (asıl yönetici)
    await db.update(s.users).set({ lockMailAt: null }).where(eq(s.users.id, ids.ana));
    await korumalar.logLock(ana, "parola", null, 1);
    assert.equal(sonraya.length, 3);
    const mail = uyari.renderKilitUyarisi({ name: "Asıl Yönetici", where: "parola", sure: "1 saat", seri: 2, at: new Date("2026-12-10T09:00:00Z"), base: "https://ladmin.ornek.test" });
    assert.match(mail.text, /Hesap 1 saat kilitlendi; bu, art arda 2\. kilit\./);
    assert.match(mail.text, /Hesabım: https:\/\/ladmin\.ornek\.test\/panel\/hesap/);
    assert.doesNotMatch(mail.text, /10\.9\.0\./, "IP yazılmaz");
  });

  /** Konsola giriş: konsol çerezi (asıl yönetici) */
  const konsolaGir = async () => {
    await dal.startYonetimSession(await user(ids.ana));
    return jar.get(ss.YONETIM_COOKIE)!.value;
  };

  test("konsolda iki adımlı: aç (parola, kod), konsol oturumu yenilenir, panel çerezi yazılmaz; kapatmak kod ister", async () => {
    const once = await konsolaGir();
    assert.deepEqual(await hesap.konsolIkiAdimBaslat("yanlis-parola"), { ok: false, error: WRONG_PASSWORD });
    const b = await hesap.konsolIkiAdimBaslat(PASSWORD);
    assert.ok(b.ok, b.ok ? "" : b.error);
    const secret = b.data.secret.replace(/\s/g, "");
    const svOnce = (await user(ids.ana)).sessionVersion;
    const acildi = await hesap.konsolIkiAdimOnayla(totp.totpCode(secret, totp.totpStep()));
    assert.ok(acildi.ok, acildi.ok ? "" : acildi.error);
    assert.equal(acildi.data.codes.length, 8);
    const u = await user(ids.ana);
    assert.deepEqual([u.totpEnabled, u.sessionVersion], [true, svOnce + 1]);
    const sonra = jar.get(ss.YONETIM_COOKIE)!.value;
    assert.notEqual(sonra, once, "konsol oturumu yenilendi");
    assert.equal(jar.get(ss.SESSION_COOKIE), undefined, "panel oturumu açılmadı");
    assert.equal((await dal.getYonetimUser())?.id, ids.ana, "konsol açık kalır");
    jar.set(ss.YONETIM_COOKIE, once);
    assert.equal(await dal.getYonetimUser(), null, "eski konsol oturumu geçmez");
    jar.set(ss.YONETIM_COOKIE, sonra);

    // Kurtarma kodlarını yenile: parola
    const yeni = await hesap.konsolKurtarmaKodlari(PASSWORD);
    assert.ok(yeni.ok && yeni.data.codes.length === 8, JSON.stringify(yeni));
    const kodlar = yeni.ok ? yeni.data.codes : [];

    // Kapat: kod yok, yanlış kod, yanlış parola reddedilir; parola ve kurtarma koduyla kapanır
    const iki = await import("../src/server/auth/iki-adim");
    assert.deepEqual(await hesap.konsolIkiAdimKapat(PASSWORD, ""), { ok: false, error: iki.KAPATMA_KODU_YOK });
    const yanlisKod = await hesap.konsolIkiAdimKapat(PASSWORD, "000000");
    assert.equal(yanlisKod.ok, false);
    assert.deepEqual(await hesap.konsolIkiAdimKapat("yanlis-parola", kodlar[0]), { ok: false, error: WRONG_PASSWORD });
    assert.equal((await user(ids.ana)).totpEnabled, true, "hiçbiri kapatmadı");
    assert.deepEqual(await hesap.konsolIkiAdimKapat(PASSWORD, kodlar[0]), { ok: true, data: null });
    assert.equal((await user(ids.ana)).totpEnabled, false);
    assert.equal((await dal.getYonetimUser())?.id, ids.ana, "konsol yine açık");
    assert.equal(jar.get(ss.SESSION_COOKIE), undefined);
  });

  test("konsol oturumu yoksa konsolun iki adımlı eylemleri girişe gönderir; panelin kapatması da kod ister", async () => {
    await assert.rejects(hesap.konsolIkiAdimBaslat(PASSWORD), (e: { to?: string }) => e.to === "/yonetim/giris");
    // Panel oturumuyla (asıl yönetici bile) konsolun eylemi geçmez
    await dal.startSession(await user(ids.ana));
    await assert.rejects(hesap.konsolIkiAdimKapat(PASSWORD, "000000"), (e: { to?: string }) => e.to === "/yonetim/giris");
    // Panelin Hesabım'ı: aç, sonra kodsuz kapatma reddedilir
    const b = await auth.beginTotpSetup(PASSWORD);
    assert.ok(b.ok, b.ok ? "" : b.error);
    const secret = b.data.secret.replace(/\s/g, "");
    const acildi = await auth.confirmTotpSetup(totp.totpCode(secret, totp.totpStep()));
    assert.ok(acildi.ok, acildi.ok ? "" : acildi.error);
    assert.equal(jar.get(ss.YONETIM_COOKIE), undefined, "panel kapısı konsol çerezi yazmaz");
    const iki = await import("../src/server/auth/iki-adim");
    assert.deepEqual(await auth.disableTotp(PASSWORD, ""), { ok: false, error: iki.KAPATMA_KODU_YOK });
    assert.equal((await user(ids.ana)).totpEnabled, true);
    assert.deepEqual(await auth.disableTotp(PASSWORD, acildi.data.codes[3]), { ok: true, data: null });
    assert.equal((await user(ids.ana)).totpEnabled, false);
  });

  test("konsolda yöneticinin kilidini açmak ve oturumlarını kapatmak parola ister", async () => {
    await konsolaGir();
    await kilitle(ids.ali, false);
    assert.deepEqual(await settings.unlockUser(ids.ali), { ok: false, error: STEP_UP_REQUIRED });
    assert.deepEqual(await settings.unlockUser(ids.ali, { password: "yanlis-parola" }), { ok: false, error: WRONG_PASSWORD });
    assert.ok((await user(ids.ali)).lockedUntil, "kilit duruyor");
    assert.deepEqual(await settings.unlockUser(ids.ali, { password: PASSWORD }), { ok: true, data: null });
    assert.equal((await user(ids.ali)).lockedUntil, null);
    const sv = (await user(ids.ali)).sessionVersion;
    assert.deepEqual(await settings.signOutUserEverywhere(ids.ali), { ok: false, error: STEP_UP_REQUIRED });
    assert.equal((await user(ids.ali)).sessionVersion, sv);
    assert.deepEqual(await settings.signOutUserEverywhere(ids.ali, { password: PASSWORD }), { ok: true, data: null });
    assert.equal((await user(ids.ali)).sessionVersion, sv + 1);
  });
});
