// Sitenin Paraşüt aracı ucu, veritabanında (docs/PARASUT.md › Site (laffogato.net) erişimi panelden alır). Sahte
// Paraşüt'le gerçek Postgres'te, çekirdeğin gerçek bağımlılıklarıyla (hesaplar, ayarlar, şifreli oturum, danışma kilidi):
// - geçerli belirteç (bitişe ≥ 5 dk) yenilenmeden döner;
// - bitişe yakın belirteçte eşzamanlı iki istek tek yenileme yapar, ikisi de yeni belirteci alır; yeni refresh_token
//   veritabanına yazılır, dışarı verilmez;
// - panelin kendi eşitleme istemcisi aracının yenilediği belirteci kullanır (fazladan yenileme yok);
// - oturum yoksa 503 not_connected; Paraşüt reddederse oturum silinir, 503 not_connected; geçici hatada oturum korunur,
//   503 refresh_failed; firma uyuşmazlığı 409;
// - hiçbir günlük satırında belirteç (erişim ya da yenileme) geçmez.
//
// PARASUT_ARACI_TEST_DATABASE_URL verilmezse atlanır (test kendi geçici veritabanını açar ve siler).
// Çalıştırma: PARASUT_ARACI_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/parasut-araci-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { signedRequest, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "../src/lib/karaoke/signature";
import { ARACI_PATH } from "../src/lib/parasut/araci";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.PARASUT_ARACI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_parasut_araci_${process.pid}`;
const BASE = "https://parasut.test";
const COMPANY = "424242";
// Test verisi: gerçek anahtar değil
const SECRET = "araci-db-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const URL_ = new URL(`https://panel.test${ARACI_PATH}`);

/** Sahte kimlik sunucusu ve veri API'si: her yenilemede yeni erişim ve yenileme belirteci (döndürmeli) */
class FakeParasut {
  grants: string[] = [];
  bearers: string[] = [];
  /** Belirteç ucunun yanıtı: normal, kalıcı ret (invalid_grant) ya da geçici hata */
  mode: "ok" | "revoked" | "down" = "ok";
  private n = 0;

  reset() {
    this.grants = [];
    this.bearers = [];
    this.mode = "ok";
    this.n = 0;
  }

  handle = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== BASE) throw new Error(`Beklenmeyen istek: ${url.href}`);
    if (url.pathname === "/oauth/token") {
      const form = new URLSearchParams(String(init?.body ?? ""));
      this.grants.push(`${form.get("grant_type")}:${form.get("refresh_token")}`);
      // Yavaş yanıt: eşzamanlı ikinci istek kilitte beklesin
      await new Promise((r) => setTimeout(r, 150));
      if (this.mode === "revoked") return Response.json({ error: "invalid_grant" }, { status: 400 });
      if (this.mode === "down") return new Response("bad gateway", { status: 502 });
      this.n++;
      return Response.json({ access_token: `ERISIM-YENI-${this.n}`, refresh_token: `YENILEME-YENI-${this.n}`, expires_in: 7200, created_at: Math.floor(Date.now() / 1000) });
    }
    this.bearers.push(String((init?.headers as Record<string, string> | undefined)?.Authorization ?? "").replace(/^Bearer /, ""));
    if (url.pathname === `/v4/${COMPANY}/purchase_bills`) return Response.json({ data: [], meta: { total_pages: 1, total_count: 0 } });
    if (url.pathname === "/v4/me") return Response.json({ data: { id: "1", type: "users", attributes: {} }, included: [] });
    throw new Error(`Sahte Paraşüt bu isteği bilmiyor: ${url.pathname}`);
  };
}

const fake = new FakeParasut();
const realFetch = globalThis.fetch;
const realInfo = console.info;

describe("Paraşüt aracı ucu: veritabanında (sahte Paraşüt)", { skip: !SERVER_URL && "PARASUT_ARACI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let core: typeof import("../src/server/parasut/araci");
  let client: typeof import("../src/server/parasut/client");
  let logs: string[] = [];

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME}`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "parasut-araci-testi-icin-en-az-otuz-iki-karakter",
      PARASUT_CLIENT_ID: "tuzla-istemci",
      PARASUT_CLIENT_SECRET: "tuzla-sir",
      PARASUT_COMPANY_ID: COMPANY,
      PARASUT_BASE_URL: BASE,
      PARASUT_ISSUER: BASE,
      PARASUT_AUTHORIZE_URL: `${BASE}/oauth/authorize`,
      PARASUT_TOKEN_URL: `${BASE}/oauth/token`,
    });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    // Marina "Tuzla ile aynı" (satırı yok): hesap listesinde yalnız Tuzla
    await db.insert(s.branches).values({ id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", sortOrder: 2 }).onConflictDoNothing();
    client = await import("../src/server/parasut/client");
    client.PACING.minGapMs = 0;
    client.PACING.retryBaseMs = 0;
    core = await import("../src/server/parasut/araci");
    globalThis.fetch = fake.handle as typeof fetch;
    console.info = (...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    };
  });

  after(async () => {
    globalThis.fetch = realFetch;
    console.info = realInfo;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    fake.reset();
    logs = [];
    core.araciLimiter.reset();
    await db.execute(sql`TRUNCATE integration_state, activity_log RESTART IDENTITY CASCADE`);
  });

  /** Kayıtlı oturum (Authorization Code + PKCE'nin sonucu); `ms` bitişe kalan süre */
  async function seedToken(ms: number) {
    const { seal } = await import("../src/server/secret-box");
    const value = { sealed: seal(JSON.stringify({ access: "ERISIM-ESKI", refresh: "YENILEME-ESKI", expiresAt: Date.now() + ms, clientId: "tuzla-istemci", issuer: BASE, refreshedAt: Date.now() })) };
    await db.insert(s.integrationState).values({ key: "parasut.token", value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  }

  async function storedToken(): Promise<{ access: string; refresh: string | null } | null> {
    const { open } = await import("../src/server/secret-box");
    const [row] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.token"));
    const sealed = (row?.value as { sealed?: string } | undefined)?.sealed;
    return sealed ? (JSON.parse(open(sealed)!) as { access: string; refresh: string | null }) : null;
  }

  function ask(companyId = COMPANY) {
    const body = JSON.stringify({ companyId });
    const req = signedRequest(SECRET, "POST", URL_, body);
    return core.serveParasutAraci({ secret: SECRET, url: URL_, body, timestamp: req.headers[TIMESTAMP_HEADER], signature: req.headers[SIGNATURE_HEADER] });
  }

  /** Günlükte ve işlem geçmişinde hiçbir belirteç yok */
  async function assertNoSecrets() {
    const rows = await db.select().from(s.activityLog);
    for (const text of [...logs, JSON.stringify(rows)]) assert.doesNotMatch(text, /ERISIM-|YENILEME-/, text);
  }

  test("geçerli belirteç (bitişe 1 saat) yenilenmeden döner", async () => {
    await seedToken(3_600_000);
    const r = await ask();
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((r.body as { accessToken: string }).accessToken, "ERISIM-ESKI");
    assert.equal((r.body as { companyId: string }).companyId, COMPANY);
    assert.deepEqual(fake.grants, []);
    assert.equal(logs.length, 1);
    assert.match(logs[0], /^\[parasut araci\] durum=200 firma=eşleşti kalan=(59|60)$/);
    await assertNoSecrets();
  });

  test("bitişe 3 dk kalan belirteç: eşzamanlı iki istek tek yenileme; ikisi de yeni belirteci alır, yenisi yazılır", async () => {
    await seedToken(3 * 60_000);
    const [a, b] = await Promise.all([ask(), ask()]);
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.equal(b.status, 200, JSON.stringify(b.body));
    assert.deepEqual(fake.grants, ["refresh_token:YENILEME-ESKI"]);
    assert.equal((a.body as { accessToken: string }).accessToken, "ERISIM-YENI-1");
    assert.equal((b.body as { accessToken: string }).accessToken, "ERISIM-YENI-1");
    assert.ok(!("refreshToken" in a.body) && !JSON.stringify(a.body).includes("YENILEME"), "refresh_token dışarı verilmez");
    const t = await storedToken();
    assert.equal(t?.access, "ERISIM-YENI-1");
    assert.equal(t?.refresh, "YENILEME-YENI-1");
    assert.equal(new Date((a.body as { expiresAt: string }).expiresAt).getTime() > Date.now() + 60 * 60_000, true);
    await assertNoSecrets();
  });

  test("panelin eşitleme istemcisi aracının yenilediği belirteci kullanır (fazladan yenileme yok)", async () => {
    await seedToken(3 * 60_000);
    assert.equal((await ask()).status, 200);
    const { readParasutConfig } = await import("../src/server/parasut/config");
    const c = new client.ParasutClient(await readParasutConfig("tuzla"));
    await c.get("purchase_bills", { "page[size]": 1 });
    assert.deepEqual(fake.bearers, ["ERISIM-YENI-1"]);
    assert.equal(fake.grants.length, 1);
  });

  test("oturum yok: 503 not_connected; firma uyuşmazlığı 409 (belirteç ucuna gidilmez)", async () => {
    const r = await ask();
    assert.equal(r.status, 503);
    assert.deepEqual(r.body, { error: "not_connected" });
    await seedToken(3_600_000);
    const m = await ask("999999");
    assert.equal(m.status, 409);
    assert.deepEqual(m.body, { error: "company_mismatch" });
    assert.deepEqual(fake.grants, []);
  });

  test("Paraşüt yenilemeyi reddeder: oturum silinir, 503 not_connected; geçici hata: oturum korunur, 503 refresh_failed", async () => {
    await seedToken(60_000);
    fake.mode = "down";
    const down = await ask();
    assert.equal(down.status, 503);
    assert.deepEqual(down.body, { error: "refresh_failed" });
    assert.equal((await storedToken())?.refresh, "YENILEME-ESKI");
    fake.mode = "revoked";
    const revoked = await ask();
    assert.equal(revoked.status, 503);
    assert.deepEqual(revoked.body, { error: "not_connected" });
    assert.equal(await storedToken(), null);
    await assertNoSecrets();
  });
});
