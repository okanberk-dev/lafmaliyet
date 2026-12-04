// Muhasebeci rolü kaldırıldı (4 Aralık 2026, sahibin kararı: "Sistemi muhasebeciye vermek istemiyorum"), gerçek
// Postgres'te: göç (drizzle/0120_muhasebeci_kaldir.sql) var olan muhasebeci hesabını SİLMEZ, pasif yapar ve açık
// oturumunu kapatır, bekleyen bağlantısını geçersiz kılar; öteki rollerin hesabına dokunmaz; ikinci kez çalışınca bir
// şey değişmez. Rol değeri satırda okunur kalır. Muhasebeci parolası doğru olsa da giremez (hesap yeniden aktif yapılsa
// bile), eski çerezi oturum sayılmaz; yönetici yeni hesaba ya da rol değişikliğine muhasebeci veremez, eski hesabı
// yeniden aktif yapamaz (önce yeni rol seçer). Saf kurallar: tests/muhasebeci-kaldirildi.test.ts.
//
// MUHASEBECI_TEST_DATABASE_URL (yoksa HESAP_TEST_DATABASE_URL) verilmezse atlanır. Bir Postgres sunucusunun adresi
// (veritabanı oluşturabilen kullanıcı): test kendi geçici veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: MUHASEBECI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/muhasebeci-kaldirildi-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { RETIRED_ROLE_REFUSAL } from "../src/lib/roles";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MUHASEBECI_TEST_DATABASE_URL ?? process.env.HESAP_TEST_DATABASE_URL;
const DB_NAME = `laffogato_muhasebeci_${process.pid}`;
const SECRET = "muhasebeci-kaldirildi-testi-icin-en-az-otuz-iki-karakter";
const PASSWORD = "Muhasebe-Deneme-2026";
const MIGRATION = readFileSync(join(process.cwd(), "drizzle/0120_muhasebeci_kaldir.sql"), "utf8");

/** Tarayıcının çerez kutusu: dal.ts cookies() ile bunu okur ve yazar */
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

type Key = "ali" | "veli" | "ayse" | "zeynep";
const BASE: Record<Key, { name: string; email: string; role: "admin" | "manager" | "staff" | "accountant"; branchId: string | null }> = {
  ali: { name: "Ali", email: "ali@ornek.com", role: "admin", branchId: null },
  veli: { name: "Veli", email: "veli@ornek.com", role: "manager", branchId: "tuzla" },
  ayse: { name: "Ayşe", email: "ayse@ornek.com", role: "staff", branchId: null },
  zeynep: { name: "Zeynep", email: "zeynep@ornek.com", role: "accountant", branchId: null },
};

const form = (fields: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
};

describe("muhasebeci rolü kaldırıldı: veritabanında", { skip: !SERVER_URL && "MUHASEBECI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let session: typeof import("../src/server/auth/session");
  let settings: typeof import("../src/server/actions/settings");
  let auth: typeof import("../src/server/actions/auth");
  let jar = new Jar();
  const ids = {} as Record<Key, number>;
  const row = async (k: Key) => (await db.select().from(s.users).where(eq(s.users.id, ids[k])).limit(1))[0];
  /** Göçün kendisi: dosyadaki deyimler sırayla (drizzle'ın ayracıyla) */
  const runMigration = async () => {
    for (const stmt of MIGRATION.split("--> statement-breakpoint")) await db.execute(sql.raw(stmt));
  };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, LADMIN_ANA_ADMIN: BASE.ali.email });
    delete process.env.RESEND_API_KEY;
    delete process.env.ADMIN_2FA_REQUIRED;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers() });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to });
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT") throw e;
      },
    });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    const { hashPassword } = await import("../src/server/auth/password");
    const hash = await hashPassword(PASSWORD);
    // Göçten SONRA eklenen muhasebeci: canlıdaki eski hesabın yerine (göç aşağıda yeniden çalıştırılır)
    for (const k of Object.keys(BASE) as Key[]) {
      const [r] = await db.insert(s.users).values({ ...BASE[k], passwordHash: hash }).returning({ id: s.users.id });
      ids[k] = r.id;
    }
    dal = await import("../src/server/auth/dal");
    session = await import("../src/server/auth/session");
    settings = await import("../src/server/actions/settings");
    auth = await import("../src/server/actions/auth");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("göç: muhasebeci silinmez, pasif olur, oturumu ve bekleyen bağlantısı kapanır; öteki roller aynen; ikinci kez değişmez", async () => {
    const before = Object.fromEntries(await Promise.all((Object.keys(BASE) as Key[]).map(async (k) => [k, await row(k)])));
    const far = new Date(Date.now() + 86_400_000);
    await db.insert(s.userTokens).values([
      { userId: ids.zeynep, kind: "invite", tokenHash: "muhasebeci-davet", expiresAt: far },
      { userId: ids.ayse, kind: "reset", tokenHash: "personel-sifirlama", expiresAt: far },
    ]);
    await runMigration();
    const z = await row("zeynep");
    assert.ok(z, "muhasebeci hesabı silinmemeli");
    assert.equal(z.role, "accountant", "rol değeri satırda okunur kalır");
    assert.equal(z.active, false, "muhasebeci pasif");
    assert.equal(z.sessionVersion, before.zeynep.sessionVersion + 1, "açık oturumları kapanır");
    const tokens = await db.select().from(s.userTokens);
    assert.ok(tokens.find((t) => t.tokenHash === "muhasebeci-davet")!.expiresAt.getTime() <= Date.now(), "muhasebecinin daveti geçersiz");
    assert.ok(tokens.find((t) => t.tokenHash === "personel-sifirlama")!.expiresAt.getTime() > Date.now(), "personelin bağlantısı dokunulmaz");
    for (const k of ["ali", "veli", "ayse"] as const) {
      const r = await row(k);
      assert.deepEqual([r.role, r.active, r.sessionVersion], [before[k].role, before[k].active, before[k].sessionVersion], `${k} değişmemeli`);
    }
    await runMigration();
    assert.equal((await row("zeynep")).sessionVersion, z.sessionVersion, "ikinci kez çalışınca değişmez");
  });

  test("giriş ve oturum: muhasebeci parolası doğru olsa da giremez (hesap yeniden aktif yapılsa bile); eski çerezi oturum sayılmaz", async () => {
    const login = (k: Key) => auth.loginAction({}, form({ email: BASE[k].email, password: PASSWORD }));
    jar = new Jar();
    const refused = (await login("zeynep")) as { error?: string };
    assert.ok(refused.error, "pasif muhasebeci giremez");
    assert.equal(jar.values.size, 0, "oturum çerezi yazılmaz");
    // Göç geri alınsa da (active = true) rol hiçbir şey açmaz
    await db.update(s.users).set({ active: true }).where(eq(s.users.id, ids.zeynep));
    jar = new Jar();
    const again = (await login("zeynep")) as { error?: string };
    assert.ok(again.error, "aktif muhasebeci de giremez");
    const ghost = (await auth.loginAction({}, form({ email: "yok@ornek.com", password: PASSWORD }))) as { error?: string };
    assert.equal(again.error, ghost.error, "yanıt kayıtsız e-postanınkiyle aynı");
    // Kaldırılmadan önce açılmış oturumun çerezi
    const z = await row("zeynep");
    jar = new Jar();
    jar.set(session.SESSION_COOKIE, await session.signSession({ sub: String(z.id), name: z.name, role: "accountant", sv: z.sessionVersion }));
    assert.equal(await dal.getCurrentUser(), null, "eski muhasebeci çerezi oturum değil");
    await assert.rejects(dal.requireCan("muhasebe.oku"));
    // Bildirim ve e-posta kitlesi (reachableUser): geri alma SQL'i koşsa da (active = true) muhasebeciye ulaşmaz
    const { reachableUsers } = await import("../src/server/notify/reachable");
    const reach = (await reachableUsers()).map((u) => u.id);
    assert.equal(reach.includes(ids.zeynep), false, "aktif muhasebeci bildirim almaz");
    for (const k of ["ali", "veli", "ayse"] as const) assert.ok(reach.includes(ids[k]), `${k} bildirim alır`);
    await db.update(s.users).set({ active: false }).where(eq(s.users.id, ids.zeynep));
    // Personel ve yönetici aynen girer
    jar = new Jar();
    await assert.rejects(login("ayse"), (e: { to?: string }) => e.to === "/panel/bugun");
    jar = new Jar();
    await assert.rejects(login("ali"), (e: { to?: string }) => e.to === "/panel");
  });

  test("Kullanıcılar: muhasebeci rolü verilemez, eski hesap yeniden aktif yapılamaz; yeni rol seçilince hesap o rolle döner", async () => {
    jar = new Jar();
    await dal.startSession(await row("ali"));
    for (const mode of ["invite", "password"] as const) {
      const r = await settings.createUser(
        mode === "invite"
          ? { mode, name: "Yeni Muhasebeci", email: `yeni-${mode}@ornek.com`, role: "accountant" as "staff", active: true, branchId: null }
          : { mode, name: "Yeni Muhasebeci", email: `yeni-${mode}@ornek.com`, role: "accountant" as "staff", active: true, branchId: null, password: "Kasa-Deneme-2026x" },
      );
      assert.deepEqual(r, { ok: false, error: RETIRED_ROLE_REFUSAL }, mode);
    }
    assert.equal((await db.select().from(s.users).where(eq(s.users.email, "yeni-invite@ornek.com"))).length, 0, "hesap açılmadı");
    const a = await row("ayse");
    const seen = { name: a.name, email: a.email, role: a.role, active: a.active, branchId: a.branchId ?? null };
    assert.deepEqual(
      await settings.saveUser({ id: a.id, name: a.name, email: a.email, role: "accountant" as "staff", active: true, branchId: null, seen }),
      { ok: false, error: RETIRED_ROLE_REFUSAL },
      "personel muhasebeciye çevrilemez",
    );
    assert.equal((await row("ayse")).role, "staff");
    assert.deepEqual(await settings.setUserActive(ids.zeynep, true), { ok: false, error: RETIRED_ROLE_REFUSAL }, "eski hesap yeniden aktif olmaz");
    assert.equal((await row("zeynep")).active, false);
    // Sahip isterse eski hesabı başka bir rolle açar (kararı onun)
    const z = await row("zeynep");
    const saved = await settings.saveUser({
      id: z.id,
      name: z.name,
      email: z.email,
      role: "staff",
      active: true,
      branchId: null,
      seen: { name: z.name, email: z.email, role: z.role, active: z.active, branchId: null },
    });
    assert.equal(saved.ok, true, JSON.stringify(saved));
    assert.deepEqual([(await row("zeynep")).role, (await row("zeynep")).active], ["staff", true]);
  });
});
