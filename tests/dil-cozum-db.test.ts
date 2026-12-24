// Kişinin dili oturumda (docs/DIL.md; göç 0152), gerçek Postgres'te: `users.locale` yalnız "tr", "en" ya da boş; oturum
// kişinin seçimini, şubesine kilitli hesapta İngilizce şubesinin, sınırlı yöneticide hepsi İngilizce şubelerinin dilini
// taşır. Seçmemiş ve Türkçe şubeli hesabın oturumuna hiç alan eklenmez; konsol oturumu yalnız kişinin seçimini okur.
//
// DIL_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Kendi geçici veritabanını
// açar, sonunda siler.

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { OTURUM_DILI_CEREZI } from "../src/lib/dil/cerez";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.DIL_TEST_DATABASE_URL;
const DB_NAME = `lm_dil_cozum_${process.pid}`;
const ASIL = "asil@ornek.com";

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

type Key = "asil" | "genel" | "kenya" | "karisik" | "mudurTuzla" | "mudurKenya" | "personel";
const BASE: Record<Key, { name: string; email: string; role: "admin" | "manager" | "staff"; branchId: string | null; branchScoped: boolean }> = {
  asil: { name: "Asıl", email: ASIL, role: "admin", branchId: null, branchScoped: false },
  genel: { name: "Genel", email: "genel@ornek.com", role: "admin", branchId: null, branchScoped: false },
  kenya: { name: "Kenya yöneticisi", email: "kenya@ornek.com", role: "admin", branchId: null, branchScoped: true },
  karisik: { name: "Karışık", email: "karisik@ornek.com", role: "admin", branchId: null, branchScoped: true },
  mudurTuzla: { name: "Mert", email: "mert@ornek.com", role: "manager", branchId: "tuzla", branchScoped: false },
  mudurKenya: { name: "Mary", email: "mary@ornek.com", role: "manager", branchId: "nairobi", branchScoped: false },
  personel: { name: "Pınar", email: "pinar@ornek.com", role: "staff", branchId: null, branchScoped: false },
};

describe("Kişinin dili oturumda", { skip: !SERVER_URL && "DIL_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let dal: typeof import("../src/server/auth/dal");
  let tutucu: typeof import("../src/server/auth/istek-tutucusu");
  let jar = new Jar();
  const ids = {} as Record<Key, number>;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: randomBytes(32).toString("hex"), ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers({ "next-action": "test" }) });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoNothing();
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", sortOrder: 4, currency: "KES", country: "KE", businessType: "perakende", locale: "en", active: true });
    for (const k of Object.keys(BASE) as Key[]) {
      const [row] = await db.insert(s.users).values({ ...BASE[k], passwordHash: "davet-bekliyor" }).returning({ id: s.users.id });
      ids[k] = row.id;
    }
    await db.insert(s.userBranchScopes).values([
      { userId: ids.kenya, branchId: "nairobi" },
      { userId: ids.karisik, branchId: "tuzla" },
      { userId: ids.karisik, branchId: "nairobi" },
    ]);
    dal = await import("../src/server/auth/dal");
    tutucu = await import("../src/server/auth/istek-tutucusu");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const oturum = async (k: Key, konsol = false) => {
    jar = new Jar();
    const [u] = await db.select().from(s.users).where(eq(s.users.id, ids[k]));
    if (konsol) await dal.startYonetimSession(u);
    else await dal.startSession(u);
    return tutucu.kisiDeposu.run({}, async () => (konsol ? dal.getYonetimUser() : dal.getCurrentUser()));
  };
  const dilYaz = (k: Key, locale: Dil | null) => db.update(s.users).set({ locale }).where(eq(s.users.id, ids[k]));

  test("göç: sütun boş gelir; yalnız tr ve en yazılır", async () => {
    assert.ok((await db.select({ l: s.users.locale }).from(s.users)).every((r) => r.l === null), "kimsenin dili seçilmiş değil");
    await assert.rejects(db.$client.unsafe(`UPDATE users SET locale = 'de' WHERE id = ${ids.genel}`), /users_locale_ck/);
  });

  test("seçmemiş ve Türkçe şubeli hesabın oturumunda dil alanı yok", async () => {
    for (const k of ["asil", "genel", "karisik", "mudurTuzla", "personel"] as const) {
      const u = await oturum(k);
      assert.ok(u, k);
      assert.deepEqual(Object.keys(u).sort(), ["anaIsletme", "branchId", "email", "id", "name", "role", "subeKapsami"], k);
    }
  });

  test("ev dili: İngilizce şubeye kilitli müdür ve yalnız o şubeyle sınırlı yönetici", async () => {
    const mudur = await oturum("mudurKenya");
    assert.deepEqual([mudur?.locale, mudur?.evDili, mudur?.evKaynagi], [undefined, "en", "sube"]);
    // Ekranı eksik şube: Türk lirası kafesinin dili İngilizce ise Reçete defteri henüz Türkçe
    await db.update(s.branches).set({ locale: "en" }).where(eq(s.branches.id, "tuzla"));
    const kafe = await oturum("mudurTuzla");
    assert.deepEqual([kafe?.evDili, kafe?.evKaynagi], ["en", "eksikSube"]);
    await db.update(s.branches).set({ locale: "tr" }).where(eq(s.branches.id, "tuzla"));
    const yonetici = await oturum("kenya");
    assert.deepEqual([yonetici?.locale, yonetici?.evDili, yonetici?.evKaynagi], [undefined, "en", "kapsam"]);
  });

  test("girişte ayna çerezi kişinin göreceği dilde: İngilizce mağazanın müdüründe en, Türkçe seçince ve kafede yok", async () => {
    const ayna = async (k: Key) => {
      await oturum(k);
      return jar.get(OTURUM_DILI_CEREZI)?.value;
    };
    assert.equal(await ayna("mudurKenya"), "en");
    await dilYaz("mudurKenya", "tr");
    assert.equal(await ayna("mudurKenya"), undefined, "Türkçe seçti");
    await dilYaz("mudurKenya", null);
    for (const k of ["asil", "genel", "kenya", "karisik", "mudurTuzla", "personel"] as const) assert.equal(await ayna(k), undefined, k);
  });

  test("kişinin seçimi panelde ve konsolda okunur, oturum sürümü aynı kalır", async () => {
    await dilYaz("asil", "en");
    assert.equal((await oturum("asil"))?.locale, "en");
    assert.equal((await oturum("asil", true))?.locale, "en");
    await dilYaz("asil", null);
    const konsol = await oturum("asil", true);
    assert.ok(konsol && !("locale" in konsol), "konsolda seçmemişse alan yok");
    await dilYaz("mudurKenya", "tr");
    const u = await oturum("mudurKenya");
    assert.deepEqual([u?.locale, u?.evDili], ["tr", "en"], "seçim ev dilinin yanında durur, çözüm seçimi öne alır");
    await dilYaz("mudurKenya", null);
  });
});
