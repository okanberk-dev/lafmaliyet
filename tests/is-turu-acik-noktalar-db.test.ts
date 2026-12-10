// Şube tipine göre ekranlar (KP-10), incelemeden kalan açıkların sunucu payı, gerçek Postgres'te:
// - banka POS: yabancı şube (Nairobi, KE) cihazını "Başka bir cihaz" olarak kaydeder; Türkiye'nin yazarkasası (Pavo,
//   TokenX, Beko) yeni seçilemez, kayıtlıysa aynen kalabilir; Tuzla'da bugünkü gibi her cihaz;
// - WhatsApp: kasa raporu alıcıları numarasız kaydedilince (yabancı şubenin kartı numarayı göndermez) kayıtlı numara
//   silinmez; Tuzla'nın kartı numarayı bugünkü gibi gönderir ve boşaltabilir.
// (Yeni şubenin yemek kartı kuralı saf: tests/is-turu-acik-noktalar.test.ts; şube açma eylemi aynı yardımcılarla doğrular.)
//
// IS_TURU_ACIK_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/is-turu-acik-noktalar-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { CASH_REPORT_GROUP, TILL_DEVICE_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.IS_TURU_ACIK_TEST_DATABASE_URL;
const DB_NAME = `lm_is_turu_acik_${process.pid}`;
const SECRET = "is-turu-acik-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const PASSWORD = "Is-Turu-Acik-Testi-4821";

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

const NAIROBI = { id: "nairobi", name: "Nairobi", sortOrder: 5, features: ["barkod"], country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en" } as const;

describe("şube tipine göre ekranlar: kalan açıklar, veritabanında", { skip: !SERVER_URL && "IS_TURU_ACIK_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let settingsDb: typeof import("../src/server/branch-settings");
  let actions: typeof import("../src/server/actions/branch-settings");
  let cash: typeof import("../src/server/actions/cash-report");
  let jar = new Jar();
  let adminId = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: SECRET, ADMIN_2FA_OPTIONAL: "1" });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers({ "next-action": "test" }) });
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
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values({ ...NAIROBI, features: [...NAIROBI.features], kind: "fiziksel", posSource: "asilpos", active: true });
    const { hashPassword } = await import("../src/server/auth/password");
    const [a] = await db.insert(s.users).values({ name: "Yönetici", email: "yonetici@ornek.com", role: "admin", passwordHash: await hashPassword(PASSWORD) }).returning({ id: s.users.id });
    adminId = a.id;
    dal = await import("../src/server/auth/dal");
    settingsDb = await import("../src/server/branch-settings");
    actions = await import("../src/server/actions/branch-settings");
    cash = await import("../src/server/actions/cash-report");
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, adminId));
    await dal.startSession(u);
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const cihaz = async (branchId: string) => (await settingsDb.resolveBranchSetting(TILL_DEVICE_GROUP, branchId)).value.device;

  test("banka POS: yabancı şube 'Başka bir cihaz' kaydeder, Türkiye'nin yazarkasasını yeni seçemez; Tuzla bugünkü gibi", async () => {
    const tz = await actions.saveTillDevice({ branchId: "tuzla", device: "tokenkablo", registerNo: "AB123", bank: null });
    assert.equal(tz.ok, true, JSON.stringify(tz));
    assert.equal(await cihaz("tuzla"), "tokenkablo");
    const ok = await actions.saveTillDevice({ branchId: "nairobi", device: "diger", registerNo: "KE-77", bank: "Equity Bank" });
    assert.equal(ok.ok, true, JSON.stringify(ok));
    assert.equal(await cihaz("nairobi"), "diger");
    for (const device of ["pavo", "tokenx", "tokenkablo"] as const) {
      const r = await actions.saveTillDevice({ branchId: "nairobi", device, registerNo: null, bank: null });
      assert.equal(r.ok, false, device);
      assert.match(r.ok ? "" : r.error, /Türkiye'deki şubelerin yazarkasası/);
    }
    assert.equal(await cihaz("nairobi"), "diger", "reddedilen kayıt yazılmadı");
    // Kural gelmeden kaydedilmiş Türkiye cihazı aynen yeniden kaydedilebilir (sicil değişirken düşmesin)
    await db.transaction((tx) => settingsDb.putBranchSetting(tx, TILL_DEVICE_GROUP, "nairobi", { device: "pavo" }, "test"));
    const ayni = await actions.saveTillDevice({ branchId: "nairobi", device: "pavo", registerNo: "KE-78", bank: null });
    assert.equal(ayni.ok, true, JSON.stringify(ayni));
    assert.equal((await settingsDb.resolveBranchSetting(TILL_DEVICE_GROUP, "nairobi")).value.registerNo, "KE-78");
  });

  test("WhatsApp: numarasız kayıt kayıtlı numarayı silmez; Tuzla'nın kartı numarayı bugünkü gibi yazar ve boşaltır", async () => {
    const wp = async (branchId: string) => (await settingsDb.resolveBranchSetting(CASH_REPORT_GROUP, branchId)).value.whatsapp;
    // Nairobi'nin önceden kayıtlı numarası (kural gelmeden)
    await db.transaction((tx) => settingsDb.putBranchSetting(tx, CASH_REPORT_GROUP, "nairobi", { recipients: ["a@ornek.com"], emailEnabled: true, whatsapp: "905321112233" }, "test"));
    const r = await cash.updateCashSettings({ branchId: "nairobi", recipients: "b@ornek.com", emailEnabled: true });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(await wp("nairobi"), "905321112233", "gönderilmeyen numara kaldı");
    assert.deepEqual((await settingsDb.resolveBranchSetting(CASH_REPORT_GROUP, "nairobi")).value.recipients, ["b@ornek.com"]);
    // Tuzla bugünkü gibi: numara yazılır, boş gönderilince silinir
    assert.equal((await cash.updateCashSettings({ branchId: "tuzla", recipients: "t@ornek.com", emailEnabled: true, whatsapp: "0532 111 22 33" })).ok, true);
    assert.ok(await wp("tuzla"));
    assert.equal((await cash.updateCashSettings({ branchId: "tuzla", recipients: "t@ornek.com", emailEnabled: true, whatsapp: "" })).ok, true);
    assert.equal(await wp("tuzla"), null);
  });
});
