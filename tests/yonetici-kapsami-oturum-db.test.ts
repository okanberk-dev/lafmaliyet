// Yöneticinin şube kapsamı, oturum ve kapalı varsayılan (docs/ROLLER.md › Şubelerle sınırlı yönetici), gerçek Postgres'te:
// - D3: bayrak açık ve satır yoksa ya da bütün şubeleri kapalıysa oturum yok; bir şube açıksa `subeKapsami` sıralı,
//   `anaIsletme` doğru; asıl yöneticide bayrak açık olsa da kapsamsız; bayraksız yönetici bugünkü gibi;
// - D4: açık şubesi olmayan kapsamlı yöneticinin girişi GIRIS metniyle reddedilir; kapsamlı yöneticinin girişten sonraki
//   adresi yalnız ona açık ekran; bildirim alabilenler (`reachableUsers`) onu dışarıda bırakır, öbürlerinin kapsamını taşır;
// - D12: Claude bağlantısının izni bayraklı hesapta ölü;
// - D15: tutucusu kurulmamış bağlamda kapsamlı yöneticinin oturumu `KapsamTutucusuYok` ile düşer, genel yöneticininki açılır;
// - kişinin dili de tutucuyla okunur: sipariş aşaması ve masa çağrısı kapsamlı yöneticide genel yöneticideki yanıtı verir;
// - Z3 ve kapalı varsayılan: sınıfsız kapı kapsamlı yöneticiyi kapsam dışı sayfasına gönderir (yedek, dönem kapanışı),
//   sınıflı kapı geçirir; rota kapısı 403 JSON; müdür ve genel yönetici aynı.
//
// YONETICI_KAPSAMI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, göçleri uygular, sonunda siler. Parolalar çalışma anında üretilir.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/yonetici-kapsami-oturum-db.test.ts

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { KAPSAM_METINLERI } from "../src/lib/yonetici-kapsami";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.YONETICI_KAPSAMI_TEST_DATABASE_URL;
const DB_NAME = `lm_kapsam_oturum_${process.pid}`;
const ASIL = "asil@ornek.com";
const SECRET = randomBytes(32).toString("hex");
const PAROLA = randomBytes(12).toString("hex");
const KAPSAM_DISI = "/panel/kapsam-disi";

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

type Key = "ana" | "genel" | "n" | "l" | "bos" | "kapali" | "mudur";
const BASE: Record<Key, { name: string; email: string; role: "admin" | "manager"; branchId: string | null; branchScoped: boolean }> = {
  ana: { name: "Asıl", email: ASIL, role: "admin", branchId: null, branchScoped: false },
  genel: { name: "Genel", email: "genel@ornek.com", role: "admin", branchId: null, branchScoped: false },
  n: { name: "Nehir", email: "n@ornek.com", role: "admin", branchId: null, branchScoped: true },
  l: { name: "Lale", email: "l@ornek.com", role: "admin", branchId: null, branchScoped: true },
  bos: { name: "Boş", email: "bos@ornek.com", role: "admin", branchId: null, branchScoped: true },
  kapali: { name: "Kapalı", email: "kapali@ornek.com", role: "admin", branchId: null, branchScoped: true },
  mudur: { name: "Mert", email: "mert@ornek.com", role: "manager", branchId: "tuzla", branchScoped: false },
};

describe("Yöneticinin şube kapsamı: oturum ve kapalı varsayılan", { skip: !SERVER_URL && "YONETICI_KAPSAMI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let tutucu: typeof import("../src/server/auth/istek-tutucusu");
  let auth: typeof import("../src/server/actions/auth");
  let backup: typeof import("../src/server/actions/backup");
  let donem: typeof import("../src/server/actions/closed-period");
  let reachable: typeof import("../src/server/notify/reachable");
  let mcp: typeof import("../src/server/mcp/store");
  let jar = new Jar();
  let reqHeaders = new Headers();
  const ids = {} as Record<Key, number>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    delete process.env.KARAOKE_SYNC_SECRET;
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
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", sortOrder: 4, currency: "KES", country: "KE", businessType: "perakende", active: true });
    // Kapalı şube Kenya'da: Türk lirası şubesi olsaydı açık olmasa da işletme genelini (anaIsletme) bozardı
    await db.insert(s.branches).values({ id: "eski", name: "Eski", kind: "fiziksel", posSource: "asilpos", sortOrder: 5, currency: "KES", country: "KE", businessType: "perakende", active: false });
    const { hashPassword } = await import("../src/server/auth/password");
    const hash = await hashPassword(PAROLA);
    for (const k of Object.keys(BASE) as Key[]) {
      const [row] = await db.insert(s.users).values({ ...BASE[k], passwordHash: hash }).returning({ id: s.users.id });
      ids[k] = row.id;
    }
    const kapsam = (k: Key, subeler: string[]) => db.insert(s.userBranchScopes).values(subeler.map((branchId) => ({ userId: ids[k], branchId })));
    await kapsam("n", ["online", "tuzla", "marina"]);
    await kapsam("l", ["nairobi"]);
    await kapsam("kapali", ["eski"]);
    dal = await import("../src/server/auth/dal");
    tutucu = await import("../src/server/auth/istek-tutucusu");
    auth = await import("../src/server/actions/auth");
    backup = await import("../src/server/actions/backup");
    donem = await import("../src/server/actions/closed-period");
    reachable = await import("../src/server/notify/reachable");
    mcp = await import("../src/server/mcp/store");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Bu tarayıcıda (yeni çerez kutusu) oturum; sunucu eylemi isteği */
  const signIn = async (k: Key) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[k]));
    await dal.startSession(u);
    reqHeaders = new Headers({ "next-action": "test" });
  };
  /** Eylem ya da rota gibi: tutucusu kurulmuş bağlamda */
  const istekte = <T>(fn: () => Promise<T>) => tutucu.kisiDeposu.run({}, fn);
  const yonlenir = (to: string) => (e: { to?: string }) => e.to === to;

  test("D3: oturum kapsamı; boş ve kapalı kapsamda oturum yok; asıl ve genel yönetici kapsamsız", async () => {
    await signIn("n");
    const n = await istekte(() => dal.getCurrentUser());
    assert.deepEqual([n?.subeKapsami, n?.anaIsletme], [["tuzla", "marina", "online"], true], "şube sırasıyla, bütün TL şubeleri");
    await signIn("l");
    const l = await istekte(() => dal.getCurrentUser());
    assert.deepEqual([l?.subeKapsami, l?.anaIsletme], [["nairobi"], false]);
    for (const k of ["bos", "kapali"] as const) {
      await signIn(k);
      assert.equal(await istekte(() => dal.getCurrentUser()), null, `${k}: kapsamsız oturum (boş küme bütün şubeler değil)`);
    }
    await signIn("genel");
    const g = await istekte(() => dal.getCurrentUser());
    assert.deepEqual([g?.subeKapsami, g?.anaIsletme], [null, false]);
    // Asıl yöneticide bayrak açık olsa da kapsamsız (K3)
    await db.update(s.users).set({ branchScoped: true }).where(eq(s.users.id, ids.ana));
    await signIn("ana");
    const a = await istekte(() => dal.getCurrentUser());
    assert.deepEqual([a?.id, a?.subeKapsami, a?.anaIsletme], [ids.ana, null, false]);
    await db.update(s.users).set({ branchScoped: false }).where(eq(s.users.id, ids.ana));
    // Tutucu kişiyi taşır (kıskacın okuması)
    await signIn("n");
    const t = await istekte(async () => {
      await dal.getCurrentUser();
      return tutucu.istekTutucusu()?.kisi;
    });
    assert.deepEqual(t, { role: "admin", subeKapsami: ["tuzla", "marina", "online"], anaIsletme: true });
  });

  test("aynı tutucuda önce sınırlı, sonra sınırsız hesabın oturumu okunursa kapsam ilk kişide kalmaz (ve tersi)", async () => {
    await istekte(async () => {
      const oku = async (k: "n" | "genel" | "l") => {
        await signIn(k);
        await dal.getCurrentUser();
        return tutucu.istekTutucusu()?.kisi?.subeKapsami ?? null;
      };
      assert.deepEqual(await oku("n"), ["tuzla", "marina", "online"]);
      assert.equal(await oku("genel"), null);
      assert.deepEqual(await oku("l"), ["nairobi"]);
    });
  });

  test("D15: tutucusuz bağlamda kapsamlı yöneticinin oturumu düşer, genel yöneticininki açılır", async () => {
    await signIn("n");
    await assert.rejects(dal.getCurrentUser(), (e: Error) => e instanceof tutucu.KapsamTutucusuYok);
    await signIn("genel");
    assert.equal((await dal.getCurrentUser())?.id, ids.genel);
    await signIn("mudur");
    assert.equal((await dal.getCurrentUser())?.branchId, "tuzla", "müdür bugünkü gibi");
  });

  test("sipariş aşaması ve masa çağrısı: kapsamlı yönetici, genel yönetici ve müdür aynı kapılardan geçer, ileti kişinin dilinde", async () => {
    const { advanceSiteOrder } = await import("../src/server/actions/site-orders");
    const { ackTableCall } = await import("../src/server/actions/table-calls");
    const yanitlar = async (k: Key) => {
      await signIn(k);
      return [await advanceSiteOrder({ id: "s1", action: "ready", from: "preparing" }), await ackTableCall({ id: "c1" })];
    };
    // Site bağlantısı kurulmamış: iş kapıları geçer, "bağlantı yok" iletisiyle biter
    const genel = await yanitlar("genel");
    for (const r of genel) assert.equal(r.ok, false);
    assert.deepEqual(await yanitlar("n"), genel);
    assert.equal((await yanitlar("mudur")).every((r) => !r.ok), true);
    const dilSec = (locale: "en" | null) => db.update(s.users).set({ locale }).where(eq(s.users.id, ids.n));
    await dilSec("en");
    try {
      const en = await yanitlar("n");
      en.forEach((r, i) => assert.ok(!r.ok && !genel[i]!.ok && r.error !== (genel[i] as { error: string }).error && !/[çğışöü]/i.test(r.error), JSON.stringify(r)));
    } finally {
      await dilSec(null);
    }
  });

  test("Z3 ve kapalı varsayılan: sınıfsız kapı kapsam dışına, sınıflı kapı geçer; rota kapısı 403", async () => {
    await signIn("n");
    const n = await istekte(() => dal.requireUser("kendi"));
    assert.equal(n.id, ids.n);
    assert.equal((await istekte(() => dal.requireAdmin("sube"))).id, ids.n);
    await assert.rejects(istekte(() => dal.requireUser()), yonlenir(KAPSAM_DISI));
    await assert.rejects(istekte(() => dal.requireAdmin()), yonlenir(KAPSAM_DISI));
    await assert.rejects(istekte(() => dal.requireCan("kayit.yaz")), yonlenir(KAPSAM_DISI));
    await assert.rejects(istekte(() => dal.requireRole("admin")), yonlenir(KAPSAM_DISI));
    assert.equal((await istekte(() => dal.requireRoleSinif("kendi", "admin"))).id, ids.n);
    // C yüzeyleri: yedek ve dönem kapanışı (eylemler attempt ile kendi tutucusunu kurar)
    for (const k of ["n", "l"] as const) {
      await signIn(k);
      await assert.rejects(backup.prepareBackupDownload({} as never), yonlenir(KAPSAM_DISI), `${k}: yedek`);
      await assert.rejects(donem.closePeriod("2026-11"), yonlenir(KAPSAM_DISI), `${k}: dönem kapanışı`);
      const me = await istekte(() => dal.getCurrentUser());
      const red = dal.kapsamKapisi(me);
      assert.equal(red?.status, 403);
      assert.deepEqual(await red?.json(), { hata: KAPSAM_METINLERI.tr.API });
      assert.equal(dal.kapsamKapisi(me, "kendi"), null);
      assert.equal(dal.kapsamKapisi(me, "isletme")?.status, k === "n" ? undefined : 403, "işletme geneli yalnız anaIsletme ile");
    }
    // Öbür herkes aynı: genel yönetici ve müdür sınıfsız kapıdan bugünkü gibi geçer
    await signIn("genel");
    assert.equal((await istekte(() => dal.requireAdmin())).id, ids.genel);
    assert.equal(dal.kapsamKapisi(await dal.getCurrentUser()), null);
    await signIn("mudur");
    assert.equal((await istekte(() => dal.requireUser())).id, ids.mudur);
    await assert.rejects(istekte(() => dal.requireAdmin()), yonlenir("/panel/bugun"), "müdür yönetici kapısında kendi ana ekranına");
  });

  test("D4: açık şubesi olmayan kapsamlı yönetici giremez; giriş sonrası adres yalnız açık ekran; bildirim kitlesi", async () => {
    const giris = async (email: string, next?: string) => {
      jar = new Jar();
      reqHeaders = new Headers({ "next-action": "test", "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 200) + 1}` });
      const fd = new FormData();
      fd.set("email", email);
      fd.set("password", PAROLA);
      if (next) fd.set("next", next);
      return auth.loginAction({}, fd);
    };
    for (const k of ["bos", "kapali"] as const) {
      const r = await giris(BASE[k].email);
      assert.equal(r.error, KAPSAM_METINLERI.tr.GIRIS, k);
    }
    const [{ failedLogins }] = await db.select({ failedLogins: s.users.failedLogins }).from(s.users).where(eq(s.users.id, ids.bos));
    assert.equal(failedLogins, 0, "doğru parolanın denemesi iade edildi");
    await assert.rejects(giris(BASE.n.email, "/panel/hesap"), yonlenir("/panel/hesap"));
    await assert.rejects(giris(BASE.n.email, "/panel/kasa"), yonlenir("/panel/kasa"), "kendi şubelerinin ekranı");
    await assert.rejects(giris(BASE.n.email, "/panel/ayarlar/asistan-gorusmeleri"), yonlenir("/panel"), "kapalı ekrana dönmez, ana ekranına");
    await assert.rejects(giris(BASE.genel.email, "/panel/kasa"), yonlenir("/panel/kasa"), "genel yönetici bugünkü gibi");

    const kitle = await reachable.reachableUsers(db);
    const of = (k: Key) => kitle.find((u) => u.id === ids[k]);
    assert.equal(of("bos"), undefined);
    assert.equal(of("kapali"), undefined);
    assert.deepEqual([of("n")?.subeKapsami, of("n")?.anaIsletme], [["tuzla", "marina", "online"], true]);
    assert.deepEqual([of("l")?.subeKapsami, of("l")?.anaIsletme], [["nairobi"], false]);
    assert.deepEqual([of("genel")?.subeKapsami, of("genel")?.anaIsletme], [null, false]);
    assert.deepEqual([of("mudur")?.subeKapsami, of("mudur")?.anaIsletme], [null, false]);
    await db.update(s.users).set({ branchScoped: true }).where(eq(s.users.id, ids.ana));
    assert.deepEqual((await reachable.reachableUsers(db)).find((u) => u.id === ids.ana)?.subeKapsami, null, "asıl yönetici kapsamsız");
    await db.update(s.users).set({ branchScoped: false }).where(eq(s.users.id, ids.ana));
  });

  test("D12: Claude bağlantısının izni bayraklı hesapta ölü, asıl ve genel yöneticide canlı", async () => {
    const [client] = await db.insert(s.mcpClients).values({ clientId: `mcp_${randomBytes(4).toString("hex")}`, kind: "dcr", name: "Claude", redirectUris: ["https://claude.ai/cb"] }).returning();
    const now = new Date();
    const grant = async (k: Key) => {
      const [u] = await db.select({ sv: s.users.sessionVersion }).from(s.users).where(eq(s.users.id, ids[k]));
      await db.insert(s.mcpGrants).values({ userId: ids[k], clientId: client.id, scope: "panel", resource: "https://ornek/mcp", redirectHost: "claude.ai", sessionVersion: u.sv, expiresAt: new Date(now.getTime() + 86_400_000) });
    };
    for (const k of ["n", "genel", "ana"] as const) await grant(k);
    assert.equal(await mcp.activeGrantCount(db, ids.n, now), 0);
    assert.equal(await mcp.activeGrantCount(db, ids.genel, now), 1);
    await db.update(s.users).set({ branchScoped: true }).where(eq(s.users.id, ids.ana));
    assert.equal(await mcp.activeGrantCount(db, ids.ana, now), 1, "asıl yönetici bayraktan bağımsız");
    await db.update(s.users).set({ branchScoped: false }).where(eq(s.users.id, ids.ana));
  });
});
