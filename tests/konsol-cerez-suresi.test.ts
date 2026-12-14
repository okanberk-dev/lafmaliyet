// Yönetim konsolunun çerezi belirteçle aynı ömürde (13 Aralık 2026): konsol oturumu girişten 12 saat sonra biter
// (YONETIM_SAAT, tests/konsol-guvenlik.test.ts › F2); tarayıcıdaki çerez de 12 saat sonra silinir, 30 gün kalmaz.
// Panelin kendi oturum çerezi 30 gün (SESSION_DAYS) kalır. Davranışla: çerez kavanozu taklit edilir, girişin yazdığı
// çerezin `maxAge`'ine bakılır. Veritabanına gidilmez (tarayıcıda önceki oturum yok, kapatılacak bir şey yok).
// Çalıştırma: npx tsx --test tests/konsol-cerez-suresi.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, beforeEach, test } from "node:test";

import { decodeJwt } from "jose";

type CookieOpts = { maxAge?: number; sameSite?: string; httpOnly?: boolean; secure?: boolean; path?: string };

/** Çerez kavanozu: her yazımı seçenekleriyle tutar */
class Jar {
  values = new Map<string, string>();
  writes: { name: string; value: string; opts: CookieOpts }[] = [];
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: CookieOpts = {}) {
    this.writes.push({ name, value, opts });
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
  /** Bu adla yazılan son dolu çerez */
  last(name: string) {
    return this.writes.filter((w) => w.name === name && w.value !== "").at(-1);
  }
}

let jar = new Jar();
let dal: typeof import("../src/server/auth/dal");
let ss: typeof import("../src/server/auth/session");
const kisi = { id: 7, name: "Asıl", role: "admin" as const, sessionVersion: 1 };

before(async () => {
  // Veritabanına gidilmediği kesin olsun: bağlantı adresi yok, gidilirse test düşer
  delete process.env.DATABASE_URL;
  delete process.env.POSTGRES_URL;
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/headers", { cookies: async () => jar, headers: async () => new Headers() });
  stub("next/server", { ...require("next/server"), connection: async () => {}, after: () => {} });
  dal = await import("../src/server/auth/dal");
  ss = await import("../src/server/auth/session");
});

beforeEach(() => {
  jar = new Jar();
});

test("konsol girişi: çerez belirteçle aynı anda biter (12 saat), 30 gün kalmaz", async () => {
  await dal.startYonetimSession(kisi);
  const w = jar.last(ss.YONETIM_COOKIE);
  assert.ok(w, "konsol çerezi yazıldı");
  assert.equal(ss.YONETIM_SAAT, 12);
  assert.equal(w.opts.maxAge, 12 * 3600, "konsol çerezinin ömrü 12 saat");
  const { iat, exp } = decodeJwt(w.value);
  assert.equal(w.opts.maxAge, exp! - iat!, "çerez ve belirteç aynı anda biter");
  assert.equal(w.opts.sameSite, "lax");
  assert.equal(w.opts.httpOnly, true);
  assert.equal(jar.last(ss.SESSION_COOKIE), undefined, "panelin çerezine dokunulmaz");
});

test("panel girişi: panelin oturum çerezi 30 gün kalır, konsol çerezi yazılmaz", async () => {
  await dal.startSession(kisi);
  const w = jar.last(ss.SESSION_COOKIE);
  assert.ok(w, "panel çerezi yazıldı");
  assert.equal(ss.SESSION_DAYS, 30);
  assert.equal(w.opts.maxAge, 30 * 24 * 60 * 60, "panel çerezinin ömrü 30 gün");
  assert.equal(jar.last(ss.YONETIM_COOKIE), undefined);
});

test("konsolda iki adım bekleyen çerez dakikalarla sınırlı; girişte silinir", async () => {
  await dal.startYonetimPending(kisi);
  assert.equal(jar.last(ss.YONETIM_PENDING_COOKIE)?.opts.maxAge, ss.PENDING_MINUTES * 60);
  await dal.startYonetimSession(kisi);
  assert.equal(jar.get(ss.YONETIM_PENDING_COOKIE), undefined, "konsol oturumu açılınca bekleme çerezi silinir");
});
