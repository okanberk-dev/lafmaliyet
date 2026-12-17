// Asıl yöneticinin parola kurtarması ve e-postayla sıfırlama, gerçek Postgres'te (saf kısım tests/parola-kurtarma.test.ts;
// docs/DEPLOY.md › Asıl yönetici kilitlenirse, › E-posta gönderimini açmak):
// - Parola kurtarma kodları: konsolda mevcut parolayla oluşturulur (sekiz, özetle saklanır, yenileyince eskiler geçersiz);
//   doğru kod + yeni parola: kod düşer, parola yazılır, kilit kalkar, oturum sürümü artar, bağlantılar biter, işlem
//   geçmişine yazılır, e-posta açıksa bildirim gider; aynı kod ikinci kez tutmaz; iki adımlı açıkken uygulamanın kodu ya
//   da iki adımlı kurtarma kodu şart (yanlışsa parola kodu yanmaz); iki adımlının kurtarma kodu parola kodu yerine
//   geçmez; asıl olmayan ve pasif hesap, kayıtsız adres aynı tek sözü alır; 5 hatada kilit, kilitliyken doğru kod da
//   değerlendirilmez; IP sınırı.
// - Konsolda Parolamı değiştir: mevcut parola şart; başarıda konsol oturumu yenilenir, panel oturumu kapanır.
// - E-postayla sıfırlama uçtan uca (Resend'e giden istek sahte fetch): istek → bağlantı oluşur, e-posta EMAIL_FROM'dan
//   APP_URL/davet bağlantısıyla gider; bağlantıyla yeni parola → eski parola girmez, yeni girer, eski oturumlar kapanır;
//   kayıtsız adres aynı yanıtı alır, e-posta gitmez; saatlik sınır; anahtar yokken "kapalı" yanıtı.
//
// PAROLA_KURTARMA_TEST_DATABASE_URL verilmezse atlanır (kendi geçici veritabanını açar, sonunda siler).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/parola-kurtarma-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { desc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.PAROLA_KURTARMA_TEST_DATABASE_URL;
const DB_NAME = `laffogato_parola_kurtarma_${process.pid}`;
const SECRET = "parola-kurtarma-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const ASIL = "asil@ornek.com";
const PASSWORD = "Parola-Kurtarma-Testi-7315";
const YENI = "Yepyeni-Guclu-Parola-4829";
const APP = "https://panel.ornek.test";
const FROM = "Test Paneli <bildirim@ornek.test>";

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
  delete(name: string) {
    this.values.delete(name);
  }
}

type Mail = { url: string; body: { from: string; to: string[]; subject: string; html: string; text: string } };

describe("Parola kurtarma ve e-postayla sıfırlama: veritabanında", { skip: !SERVER_URL && "PAROLA_KURTARMA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let ss: typeof import("../src/server/auth/session");
  let hesap: typeof import("../src/server/actions/yonetim-hesap");
  let kurtar: typeof import("../src/server/actions/yonetim-parola");
  let invites: typeof import("../src/server/actions/invites");
  let auth: typeof import("../src/server/actions/auth");
  let totp: typeof import("../src/server/auth/totp");
  let box: typeof import("../src/server/secret-box");
  let pw: typeof import("../src/server/auth/password");
  let kodlar: typeof import("../src/server/auth/parola-kurtarma-kodu");
  let host: typeof import("../src/lib/yonetim-host");
  let jar = new Jar();
  let reqHeaders = new Headers();
  /** after() ile sıraya konan işler (e-posta): testin istediği yerde çalıştırılır */
  let sonraya: (() => Promise<void>)[] = [];
  let mails: Mail[] = [];
  const realFetch = globalThis.fetch;
  const ids = { ana: 0, ali: 0, ayse: 0 };
  let ip = 1;
  let n = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL, APP_URL: APP });
    delete process.env.RESEND_API_KEY;
    delete process.env.resend_api_key;
    delete process.env.EMAIL_FROM;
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
    stub("next/server", { ...nextServer, connection: async () => {}, after: (fn: () => Promise<void>) => void sonraya.push(fn) });
    // Resend'e giden istek: yakalanır, başarılı yanıt döner (gerçek ağa çıkılmaz)
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith("https://api.resend.com/")) throw new Error(`beklenmeyen istek: ${url}`);
      mails.push({ url, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ id: `mail-${mails.length}` }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    pw = await import("../src/server/auth/password");
    const hash = await pw.hashPassword(PASSWORD);
    const [a] = await db.insert(s.users).values({ name: "Asıl Yönetici", email: ASIL, role: "admin", passwordHash: hash }).returning({ id: s.users.id });
    const [b] = await db.insert(s.users).values({ name: "Ali", email: "ali@ornek.com", role: "admin", passwordHash: hash }).returning({ id: s.users.id });
    const [c] = await db.insert(s.users).values({ name: "Ayşe", email: "ayse@ornek.com", role: "staff", passwordHash: hash }).returning({ id: s.users.id });
    ids.ana = a.id;
    ids.ali = b.id;
    ids.ayse = c.id;
    dal = await import("../src/server/auth/dal");
    ss = await import("../src/server/auth/session");
    hesap = await import("../src/server/actions/yonetim-hesap");
    kurtar = await import("../src/server/actions/yonetim-parola");
    invites = await import("../src/server/actions/invites");
    auth = await import("../src/server/actions/auth");
    totp = await import("../src/server/auth/totp");
    box = await import("../src/server/secret-box");
    kodlar = await import("../src/server/auth/parola-kurtarma-kodu");
    host = await import("../src/lib/yonetim-host");
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    jar = new Jar();
    sonraya = [];
    mails = [];
    reqHeaders = new Headers({ "x-forwarded-for": `10.7.0.${ip++}`, "next-action": "test" });
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    const hash = await pw.hashPassword(PASSWORD);
    await db
      .update(s.users)
      .set({
        passwordHash: hash,
        active: true,
        failedLogins: 0,
        lockedUntil: null,
        lockStreak: 0,
        lockMailAt: null,
        totpEnabled: false,
        totpSecret: null,
        totpLastStep: null,
        recoveryCodes: null,
        passwordRecoveryCodes: null,
      });
    await db.delete(s.loginDeviceLocks);
    await db.delete(s.userTokens);
  });

  const user = async (id: number) => (await db.select().from(s.users).where(eq(s.users.id, id)))[0];
  const logs = async () => db.select().from(s.activityLog).orderBy(desc(s.activityLog.id));
  const tokens = async (id: number) => db.select().from(s.userTokens).where(eq(s.userTokens.userId, id)).orderBy(s.userTokens.id);
  const form = (o: Record<string, string>) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(o)) fd.set(k, v);
    return fd;
  };
  /** Bu tarayıcıda konsol oturumu açar (asıl yönetici); çerezin değeri */
  const konsolAc = async () => {
    await dal.startYonetimSession(await user(ids.ana));
    return jar.get(ss.YONETIM_COOKIE)!.value;
  };
  /** Konsolda sekiz kod oluşturur (mevcut parolayla); kodlar */
  const kodOlustur = async () => {
    await konsolAc();
    const r = await hesap.konsolParolaKodlariniOlustur(PASSWORD);
    assert.ok(r.ok, r.ok ? "" : r.error);
    jar = new Jar();
    return r.data.codes;
  };
  /** Kurtarma eylemi; yönlendirmeyse hedefi döner */
  const dene = async (o: { email?: string; kod: string; ikinci?: string; password?: string; repeat?: string }) => {
    try {
      const r = await kurtar.yonetimParolaKurtarAction({}, form({ email: o.email ?? ASIL, kod: o.kod, ikinci: o.ikinci ?? "", password: o.password ?? YENI, repeat: o.repeat ?? o.password ?? YENI }));
      return { error: r.error, to: null as string | null };
    } catch (e) {
      if ((e as Error).message === "NEXT_REDIRECT") return { error: undefined, to: (e as { to: string }).to };
      throw e;
    }
  };
  const yeniIp = () => reqHeaders.set("x-forwarded-for", `10.8.${Math.floor(ip / 250)}.${ip++ % 250}`);
  const parolaTutar = async (id: number, p: string) => pw.verifyPassword(p, (await user(id)).passwordHash);
  const kayitsiz = () => `kayitsiz-${n++}@ornek.com`;

  // ---------------------------------------------------------------- Parola kurtarma kodları

  test("kodlar konsolda mevcut parolayla oluşur: sekiz, yalnız özet saklanır; yanlış parolada oluşmaz; yenileyince eskiler geçersiz", async () => {
    await konsolAc();
    const yanlis = await hesap.konsolParolaKodlariniOlustur("yanlis-parola-123");
    assert.equal(yanlis.ok, false);
    assert.equal((await user(ids.ana)).passwordRecoveryCodes, null, "yanlış parolada kod yok");
    const r = await hesap.konsolParolaKodlariniOlustur(PASSWORD);
    assert.ok(r.ok);
    assert.equal(r.data.codes.length, 8);
    assert.equal(r.data.email, ASIL);
    const saklanan = (await user(ids.ana)).passwordRecoveryCodes!;
    assert.equal(saklanan.length, 8);
    for (const c of r.data.codes) assert.ok(!JSON.stringify(saklanan).includes(c.replace("-", "")) && !JSON.stringify(saklanan).includes(c), "kod açık saklanmaz");
    const [log] = await logs();
    assert.deepEqual([log.action, log.userId], ["Parola kurtarma kodları oluşturuldu", ids.ana]);
    for (const c of r.data.codes) assert.ok(!log.detail?.includes(c), "işlem geçmişine kod yazılmaz");
    // Yenile: eskiler geçersiz
    const r2 = await hesap.konsolParolaKodlariniOlustur(PASSWORD);
    assert.ok(r2.ok);
    assert.equal((await logs())[0].action, "Parola kurtarma kodları yenilendi");
    jar = new Jar();
    assert.equal((await dene({ kod: r.data.codes[0] })).error, kodlar.KURTARMA_RET, "eski kod geçmez");
    assert.ok(await parolaTutar(ids.ana, PASSWORD));
    // Konsol oturumu yoksa kod oluşturulamaz
    await assert.rejects(hesap.konsolParolaKodlariniOlustur(PASSWORD), (e: Error) => e.message === "NEXT_REDIRECT");
  });

  test("doğru kod + yeni parola: kod düşer, parola yazılır, kilit kalkar, oturum sürümü artar, bağlantılar biter; aynı kod ikinci kez geçmez", async () => {
    const codes = await kodOlustur();
    const konsol = await konsolAc();
    await db.update(s.users).set({ failedLogins: 3 }).where(eq(s.users.id, ids.ana));
    await db.insert(s.userTokens).values({ userId: ids.ana, kind: "reset", tokenHash: "bekleyen-baglanti", expiresAt: new Date(Date.now() + 3_600_000) });
    const sv = (await user(ids.ana)).sessionVersion;
    jar = new Jar();
    const r = await dene({ kod: ` ${codes[3].toUpperCase()} ` });
    assert.equal(r.to, `${host.YONETIM_GIRIS}?parola=${host.PAROLA_YENILENDI}`);
    const u = await user(ids.ana);
    assert.equal(u.passwordRecoveryCodes!.length, 7, "kod düştü");
    assert.ok(await parolaTutar(ids.ana, YENI), "yeni parola yazıldı");
    assert.ok(!(await parolaTutar(ids.ana, PASSWORD)), "eski parola geçmez");
    assert.deepEqual([u.failedLogins, u.lockedUntil, u.sessionVersion], [0, null, sv + 1]);
    assert.ok((await tokens(ids.ana)).every((t) => t.expiresAt.getTime() <= Date.now()), "bekleyen bağlantılar bitti");
    const [log] = await logs();
    assert.equal(log.action, "Parola kurtarma koduyla yenilendi");
    assert.match(log.detail ?? "", /7 parola kurtarma kodu kaldı/);
    assert.ok(!log.detail?.includes(codes[3]));
    assert.equal(sonraya.length, 0, "e-posta kapalıyken bildirim sıraya girmez");
    // Eski konsol oturumu kapandı
    jar.set(ss.YONETIM_COOKIE, konsol);
    assert.equal(await dal.getYonetimUser(), null, "eski konsol oturumu geçmez");
    jar = new Jar();
    // Aynı kod ikinci kez: tek söz, parola değişmez, işlem geçmişinde hatalı deneme
    const ikinci = await dene({ kod: codes[3], password: "Baska-Guclu-Parola-1155" });
    assert.equal(ikinci.error, kodlar.KURTARMA_RET);
    assert.ok(await parolaTutar(ids.ana, YENI));
    assert.equal((await user(ids.ana)).passwordRecoveryCodes!.length, 7);
    const [hata] = await logs();
    assert.deepEqual([hata.action, hata.userId], ["Hatalı parola kurtarma denemesi", ids.ana]);
    assert.match(hata.detail ?? "", /parola kurtarma kodu tutmadı/);
    assert.equal((await user(ids.ana)).failedLogins, 1, "hatalı deneme hesabın kilidine sayıldı");
  });

  test("e-posta açıkken başarıda asıl yöneticiye bildirim gider (EMAIL_FROM'dan); parola ve kod yazılmaz", async () => {
    const codes = await kodOlustur();
    process.env.RESEND_API_KEY = "re_test_sahte_anahtar";
    process.env.EMAIL_FROM = FROM;
    const r = await dene({ kod: codes[0] });
    assert.ok(r.to);
    assert.equal(sonraya.length, 1);
    await sonraya[0]();
    assert.equal(mails.length, 1);
    const m = mails[0].body;
    assert.deepEqual([m.from, m.to, m.subject], [FROM, [ASIL], "Parolanız kurtarma koduyla değiştirildi"]);
    assert.match(m.text, /7 parola kurtarma kodunuz kaldı/);
    for (const secret of [YENI, codes[0]]) assert.ok(!m.html.includes(secret) && !m.text.includes(secret));
  });

  test("iki adımlı açıkken: kod tek başına yetmez; yanlış ikinci adım parola kodunu yakmaz; iki adımlının kurtarma kodu parola kodu yerine geçmez", async () => {
    const codes = await kodOlustur();
    const secret = totp.generateTotpSecret();
    const ikiKodlar = totp.generateRecoveryCodes(3);
    const ikiOzet = await Promise.all(ikiKodlar.map((c) => totp.hashRecoveryCode(ids.ana, c)));
    await db.update(s.users).set({ totpEnabled: true, totpSecret: box.seal(secret, "totp"), recoveryCodes: ikiOzet }).where(eq(s.users.id, ids.ana));
    const step = Math.floor(Date.now() / 30_000);

    assert.equal((await dene({ kod: codes[0] })).error, kodlar.KURTARMA_RET, "ikinci adım girilmedi");
    assert.equal((await dene({ kod: codes[0], ikinci: "000000" === totp.totpCode(secret, step) ? "111111" : "000000" })).error, kodlar.KURTARMA_RET, "yanlış uygulama kodu");
    assert.equal((await dene({ kod: codes[0], ikinci: "abcde-fghjk" })).error, kodlar.KURTARMA_RET, "yanlış iki adımlı kurtarma kodu");
    assert.equal((await user(ids.ana)).passwordRecoveryCodes!.length, 8, "parola kodu yanmadı");
    // İki adımlının kurtarma kodu parola kodu yerine (uygulama kodu da doğru olsa bile) geçmez
    assert.equal((await dene({ kod: ikiKodlar[0], ikinci: totp.totpCode(secret, step) })).error, kodlar.KURTARMA_RET);
    assert.equal((await user(ids.ana)).recoveryCodes!.length, 3, "iki adımlının kodu da yanmadı");
    assert.ok(await parolaTutar(ids.ana, PASSWORD));
    await db.update(s.users).set({ failedLogins: 0 }).where(eq(s.users.id, ids.ana));

    // Uygulama koduyla geçer; aynı adım ikinci kez kullanılamaz
    assert.ok((await dene({ kod: codes[0], ikinci: totp.totpCode(secret, step) })).to);
    assert.ok(await parolaTutar(ids.ana, YENI));
    assert.equal((await user(ids.ana)).passwordRecoveryCodes!.length, 7);
    // İki adımlının kurtarma koduyla da geçer; o kod da düşer
    assert.ok((await dene({ kod: codes[1], ikinci: ikiKodlar[1], password: "Ucuncu-Guclu-Parola-6620" })).to);
    const u = await user(ids.ana);
    assert.deepEqual([u.passwordRecoveryCodes!.length, u.recoveryCodes!.length], [6, 2]);
    assert.match((await logs())[0].detail ?? "", /iki adımlı kurtarma koduyla \(2 kod kaldı\)/);
  });

  test("asıl olmayan, pasif hesap ve kayıtsız adres: aynı tek söz, hiçbir şey değişmez", async () => {
    const codes = await kodOlustur();
    // Öteki yöneticinin kendi kimliğiyle özetlenmiş kodları olsa bile (asıl yönetici değil) geçmez
    const aliKod = kodlar.parolaKodlariUret(1);
    await db.update(s.users).set({ passwordRecoveryCodes: [await kodlar.parolaKoduOzeti(ids.ali, aliKod[0])] }).where(eq(s.users.id, ids.ali));
    const aliOnce = await user(ids.ali);
    const r1 = await dene({ email: "ali@ornek.com", kod: aliKod[0] });
    assert.deepEqual(await user(ids.ali), aliOnce, "öteki yönetici değişmedi");
    const r2 = await dene({ email: kayitsiz(), kod: codes[0] });
    await db.update(s.users).set({ active: false }).where(eq(s.users.id, ids.ana));
    const r3 = await dene({ kod: codes[0] });
    assert.equal((await user(ids.ana)).passwordRecoveryCodes!.length, 8, "pasif hesapta kod yanmadı");
    assert.ok(await parolaTutar(ids.ana, PASSWORD));
    for (const r of [r1, r2, r3]) assert.deepEqual(r, { error: kodlar.KURTARMA_RET, to: null });
    // Yazım hataları sayılmaz, hesaba bakılmadan söylenir
    await db.update(s.users).set({ active: true }).where(eq(s.users.id, ids.ana));
    assert.equal((await dene({ kod: codes[0], password: "kisa" })).error?.includes("karakter"), true);
    assert.equal((await dene({ kod: codes[0], repeat: "farkli-Guclu-Parola-1" })).error, "İki parola aynı değil");
    assert.equal((await user(ids.ana)).failedLogins, 0);
  });

  test("kilit: 5 hatalı denemede hesap kilitlenir (kademeli, işlem geçmişinde); kilitliyken doğru kod değerlendirilmez", async () => {
    const codes = await kodOlustur();
    let son: { error?: string } = {};
    for (let i = 0; i < 5; i++) son = await dene({ kod: "aaaaa-bbbbb" });
    assert.match(son.error ?? "", /kilit|dakika/i);
    const u = await user(ids.ana);
    assert.ok(u.lockedUntil && u.lockedUntil.getTime() > Date.now(), "hesap kilitli");
    assert.ok((await logs()).some((l) => /kilit/i.test(l.action)), "kilit işlem geçmişinde");
    const r = await dene({ kod: codes[0] });
    assert.match(r.error ?? "", /kilit|dakika/i);
    assert.equal(r.to, null);
    assert.equal((await user(ids.ana)).passwordRecoveryCodes!.length, 8, "kilitliyken kod yanmadı");
    assert.ok(await parolaTutar(ids.ana, PASSWORD));
    // Kayıtsız adreste de aynı kural (bellekte): 5. denemede kilit sözü
    const hayalet = kayitsiz();
    let h: { error?: string } = {};
    for (let i = 0; i < 5; i++) {
      yeniIp();
      h = await dene({ email: hayalet, kod: "aaaaa-bbbbb" });
    }
    assert.match(h.error ?? "", /kilit|dakika/i);
  });

  test("hayalet kilit girişle ortak: 5 kurtarma denemesinden sonra girişte gerçek hesap da öteki adres de aynı kilit sözünü alır", async () => {
    await kodOlustur();
    const hayalet = kayitsiz();
    for (const email of [ASIL, hayalet]) {
      for (let i = 0; i < 4; i++) {
        yeniIp();
        assert.equal((await dene({ email, kod: "aaaaa-bbbbb" })).error, kodlar.KURTARMA_RET, `${email} ${i + 1}. deneme`);
      }
      yeniIp();
      assert.match((await dene({ email, kod: "aaaaa-bbbbb" })).error ?? "", /^Çok fazla hatalı deneme\./, `${email}: 5. denemede kilit`);
    }
    yeniIp();
    const gercek = await auth.loginAction({}, form({ email: ASIL, password: PASSWORD }));
    yeniIp();
    const oteki = await auth.loginAction({}, form({ email: hayalet, password: PASSWORD }));
    assert.match(gercek.error ?? "", /^Çok fazla hatalı deneme\./, "gerçek hesap girişte kilitli");
    assert.match(oteki.error ?? "", /^Çok fazla hatalı deneme\./, "öteki adres de girişte kilitli (ayrışmaz)");
  });

  test("aynı kodun eşzamanlı iki kullanımında yalnız biri geçer", async () => {
    const codes = await kodOlustur();
    const sonuc = await Promise.all([dene({ kod: codes[2], password: "Birinci-Guclu-Parola-3141" }), dene({ kod: codes[2], password: "Ikinci-Guclu-Parola-2718" })]);
    assert.equal(sonuc.filter((r) => r.to).length, 1, "biri geçti");
    assert.deepEqual(sonuc.filter((r) => !r.to).map((r) => r.error), [kodlar.KURTARMA_RET], "öbürü tek sözü aldı");
    assert.equal((await user(ids.ana)).passwordRecoveryCodes!.length, 7, "kod bir kez düştü");
    const kazanan = sonuc[0].to ? "Birinci-Guclu-Parola-3141" : "Ikinci-Guclu-Parola-2718";
    assert.ok(await parolaTutar(ids.ana, kazanan), "yazılan parola geçenin");
  });

  test("IP sınırı: aynı IP'den 15 dakikada 10 deneme", async () => {
    for (let i = 0; i < 10; i++) assert.equal((await dene({ email: kayitsiz(), kod: "aaaaa-bbbbb" })).error, kodlar.KURTARMA_RET);
    assert.match((await dene({ email: kayitsiz(), kod: "aaaaa-bbbbb" })).error ?? "", /Çok fazla/);
  });

  // ---------------------------------------------------------------- Konsolda Parolamı değiştir

  test("konsolda Parolamı değiştir: mevcut parola şart; başarıda konsol oturumu yenilenir, panel oturumu ve eski konsol çerezi kapanır", async () => {
    // Oturumsuz: konsol girişine
    await assert.rejects(hesap.konsolParolaDegistir({}, form({ current: PASSWORD, next: YENI, repeat: YENI })), (e: Error) => e.message === "NEXT_REDIRECT");
    await dal.startSession(await user(ids.ana));
    const panel = jar.get(ss.SESSION_COOKIE)!.value;
    const eski = await konsolAc();
    assert.deepEqual(await hesap.konsolParolaDegistir({}, form({ current: "yanlis-parola-1", next: YENI, repeat: YENI })), { error: "Mevcut parola hatalı" });
    assert.equal((await logs())[0].action, "Hatalı parola onayı (Yönetim konsolu)", "yanlış mevcut parola konsolun adıyla");
    assert.ok(await parolaTutar(ids.ana, PASSWORD));
    const sv = (await user(ids.ana)).sessionVersion;
    const r = await hesap.konsolParolaDegistir({}, form({ current: PASSWORD, next: YENI, repeat: YENI }));
    assert.deepEqual(r, { ok: true });
    assert.ok(await parolaTutar(ids.ana, YENI));
    assert.equal((await user(ids.ana)).sessionVersion, sv + 1);
    const yeni = jar.get(ss.YONETIM_COOKIE)!.value;
    assert.notEqual(yeni, eski);
    assert.equal((await dal.getYonetimUser())?.id, ids.ana, "bu konsol açık kalır");
    jar.set(ss.YONETIM_COOKIE, eski);
    assert.equal(await dal.getYonetimUser(), null, "eski konsol çerezi geçmez");
    jar.delete(ss.YONETIM_COOKIE);
    jar.set(ss.SESSION_COOKIE, panel);
    assert.equal(await dal.getCurrentUser(), null, "panel oturumu kapandı");
    assert.equal((await logs())[0].action, "Parola değiştirildi");
  });

  // ---------------------------------------------------------------- E-postayla sıfırlama, uçtan uca

  test("e-postayla sıfırlama: istek → bağlantı ve EMAIL_FROM'dan e-posta (APP_URL/davet); bağlantıyla yeni parola → eski girmez, yeni girer, oturumlar kapanır", async () => {
    process.env.RESEND_API_KEY = "re_test_sahte_anahtar";
    process.env.EMAIL_FROM = FROM;
    await dal.startSession(await user(ids.ana));
    const eskiOturum = jar.get(ss.SESSION_COOKIE)!.value;
    const sv = (await user(ids.ana)).sessionVersion;

    const r = await invites.requestPasswordReset({}, form({ email: ` ${ASIL.toUpperCase()} ` }));
    assert.equal(r.tone, "ok");
    assert.match(r.message ?? "", /Bu e-posta kayıtlıysa/);
    assert.equal(mails.length, 0, "gönderim yanıttan sonra");
    assert.equal(sonraya.length, 1);
    await sonraya[0]();
    const tt = await tokens(ids.ana);
    assert.equal(tt.length, 1, "bir bağlantı oluştu");
    const [t] = tt;
    assert.equal(t.kind, "reset");
    assert.ok(Math.abs(t.expiresAt.getTime() - Date.now() - 2 * 3_600_000) < 60_000, "2 saat");
    assert.equal(mails.length, 1);
    const m = mails[0];
    assert.equal(m.url, "https://api.resend.com/emails");
    assert.deepEqual([m.body.from, m.body.to], [FROM, [ASIL]]);
    const link = m.body.text.match(/https:\/\/panel\.ornek\.test\/davet\?t=[A-Za-z0-9_%-]+/)?.[0];
    assert.ok(link, "bağlantı APP_URL/davet");
    assert.ok(m.body.html.includes(link!.replace(/&/g, "&amp;")));
    const raw = decodeURIComponent(link!.split("t=")[1]);
    assert.equal((await logs())[0].action, "Parola sıfırlama istendi");

    const set = await invites.setPasswordWithToken({}, form({ t: raw, password: YENI, repeat: YENI }));
    assert.deepEqual(set, { done: true });
    const u = await user(ids.ana);
    assert.equal(u.sessionVersion, sv + 1);
    jar = new Jar();
    jar.set(ss.SESSION_COOKIE, eskiOturum);
    assert.equal(await dal.getCurrentUser(), null, "eski oturum kapandı");
    jar = new Jar();
    // Eski parola girmez, yeni girer
    const eski = await auth.loginAction({}, form({ email: ASIL, password: PASSWORD }));
    assert.match(eski.error ?? "", /hatalı|yanlış/i);
    yeniIp();
    await assert.rejects(auth.loginAction({}, form({ email: ASIL, password: YENI })), (e: Error) => e.message === "NEXT_REDIRECT", "yeni parolayla giriş");
    assert.equal((await dal.getCurrentUser())?.id, ids.ana);
    // Bağlantı ikinci kez kullanılamaz
    assert.equal((await invites.setPasswordWithToken({}, form({ t: raw, password: "Baska-Guclu-Parola-9911", repeat: "Baska-Guclu-Parola-9911" }))).status, "used");
  });

  test("e-postayla sıfırlama: kayıtsız adres aynı yanıtı alır, e-posta gitmez; saatlik sınır; anahtar yokken kapalı yanıtı", async () => {
    process.env.RESEND_API_KEY = "re_test_sahte_anahtar";
    process.env.EMAIL_FROM = FROM;
    const kayitli = await invites.requestPasswordReset({}, form({ email: "ayse@ornek.com" }));
    const yok = await invites.requestPasswordReset({}, form({ email: kayitsiz() }));
    assert.deepEqual(yok, kayitli, "aynı yanıt");
    for (const job of sonraya) await job();
    assert.equal(mails.length, 1, "yalnız kayıtlı adrese gitti");
    assert.deepEqual(mails[0].body.to, ["ayse@ornek.com"]);

    // Aynı adrese saatte 3 istek: dördüncüsü reddedilir
    sonraya = [];
    for (let i = 0; i < 2; i++) {
      yeniIp();
      assert.equal((await invites.requestPasswordReset({}, form({ email: "ayse@ornek.com" }))).tone, "ok");
    }
    yeniIp();
    assert.match((await invites.requestPasswordReset({}, form({ email: "ayse@ornek.com" }))).error ?? "", /Çok fazla istek/);
    for (const job of sonraya) await job();
    assert.equal((await tokens(ids.ayse)).length, 3, "kişi başına saatte en fazla 3 bağlantı");

    // Anahtar yok: kapalı yanıtı, iki yol; hiçbir iş sıraya girmez, e-posta gitmez
    delete process.env.RESEND_API_KEY;
    sonraya = [];
    mails = [];
    yeniIp();
    const kapali = await invites.requestPasswordReset({}, form({ email: ASIL }));
    assert.equal(kapali.tone, "info");
    assert.match(kapali.message ?? "", /e-posta gönderimi kapalı/);
    assert.match(kapali.message ?? "", /Asıl yöneticiyseniz/);
    assert.match(kapali.message ?? "", /Kullanıcılar › Giriş bağlantısı/);
    assert.deepEqual([sonraya.length, mails.length], [0, 0]);
  });
});
