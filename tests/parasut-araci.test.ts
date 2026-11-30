// Sitenin Paraşüt aracı ucu (docs/PARASUT.md › Site (laffogato.net) erişimi panelden alır): saf kurallar
// (src/lib/parasut/araci.ts), çekirdek (src/server/parasut/araci.ts) sahte hesaplar ve sahte belirteçle, ve kaynaktan
// sabitlenen kurallar (yalnız POST, önbelleksiz, işlem geçmişine yazmaz, yenileme eşitlemeyle aynı kilitte).
// Veritabanında gerçek yenileme ve eşzamanlı istekler: tests/parasut-araci-db.test.ts.
// Çalıştırma: npx tsx --test tests/parasut-araci.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, test } from "node:test";

import { signedRequest, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "../src/lib/karaoke/signature";
import {
  ARACI_MIN_VALID_MS,
  ARACI_PATH,
  ARACI_RATE,
  araciLogLine,
  parseAraciBody,
  pickParasutAccount,
  remainingMinutes,
} from "../src/lib/parasut/araci";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

// Test verisi: gerçek anahtar değil
const SECRET = "araci-testi-icin-en-az-otuz-iki-karakterlik-anahtar";
const URL_ = new URL(`https://panel.test${ARACI_PATH}`);
const TOKEN = "ACCESS-TOKEN-SAHTE-0123456789";
const NOW = Date.UTC(2026, 11, 1, 9, 0, 0);

type Core = typeof import("../src/server/parasut/araci");
let core: Core;

before(async () => {
  const require = createRequire(import.meta.url);
  const p = require.resolve("server-only");
  require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  core = await import("../src/server/parasut/araci");
});

/** İmzalı istek (varsayılan: doğru anahtar, şimdi, bu yol) */
function signed(body: string, opts: { secret?: string; at?: number; url?: URL } = {}) {
  const req = signedRequest(opts.secret ?? SECRET, "POST", opts.url ?? URL_, body, opts.at ?? NOW);
  return { secret: SECRET, url: URL_, body, timestamp: req.headers[TIMESTAMP_HEADER], signature: req.headers[SIGNATURE_HEADER], now: NOW };
}

const body = (companyId: unknown) => JSON.stringify({ companyId });

/** Sahte bağımlılıklar: Tuzla 424242 (Marina "Tuzla ile aynı": listede tek hesap), ayrı Marina 535353 */
function deps(over: Partial<import("../src/server/parasut/araci").AraciDeps> = {}) {
  const lines: string[] = [];
  const calls: string[] = [];
  let hits = 0;
  const d = {
    limiter: { hit: () => ++hits <= ARACI_RATE.limit },
    accounts: async () => [
      { id: "tuzla", companyId: "424242" },
      { id: "marina", companyId: "535353" },
    ],
    access: async (account: string) => {
      calls.push(account);
      return { kind: "ok" as const, access: `${TOKEN}-${account}`, expiresAt: NOW + 90 * 60_000 };
    },
    log: (line: string) => lines.push(line),
    ...over,
  };
  return { d, lines, calls };
}

describe("aracı ucu: imza", () => {
  test("imzasız istek 401; belirteç istenmez, günlükte tek satır", async () => {
    const { d, lines, calls } = deps();
    const r = await core.serveParasutAraci({ secret: SECRET, url: URL_, body: body("424242"), timestamp: null, signature: null, now: NOW }, d);
    assert.equal(r.status, 401);
    assert.deepEqual(r.body, { error: "unauthorized" });
    assert.equal(r.headers["Cache-Control"], "no-store");
    assert.deepEqual(calls, []);
    assert.deepEqual(lines, ["[parasut araci] durum=401 firma=- kalan=- neden=unauthorized"]);
  });

  test("yanlış anahtarla imza 401", async () => {
    const { d, calls } = deps();
    const r = await core.serveParasutAraci(signed(body("424242"), { secret: "baska-bir-anahtar-en-az-otuz-iki-karakter-uzun" }), d);
    assert.equal(r.status, 401);
    assert.deepEqual(calls, []);
  });

  test("eski zaman damgası (6 dk) 401; ileri zaman da 401; 4 dk önce imzalı geçer", async () => {
    const { d } = deps();
    assert.equal((await core.serveParasutAraci(signed(body("424242"), { at: NOW - 6 * 60_000 }), d)).status, 401);
    assert.equal((await core.serveParasutAraci(signed(body("424242"), { at: NOW + 6 * 60_000 }), d)).status, 401);
    assert.equal((await core.serveParasutAraci(signed(body("424242"), { at: NOW - 4 * 60_000 }), d)).status, 200);
  });

  test("başka yolun imzası (menü pingi) burada geçmez; imzalanmamış gövde de", async () => {
    const { d } = deps();
    const other = signed(body("424242"), { url: new URL("https://panel.test/api/menu/ping") });
    assert.equal((await core.serveParasutAraci(other, d)).status, 401);
    const tampered = { ...signed(body("424242")), body: body("535353") };
    assert.equal((await core.serveParasutAraci(tampered, d)).status, 401);
  });

  test("bağlantı anahtarı yoksa 503 not_configured; 4 KB'tan büyük gövde 413", async () => {
    const { d } = deps();
    const r = await core.serveParasutAraci({ ...signed(body("424242")), secret: null }, d);
    assert.equal(r.status, 503);
    assert.deepEqual(r.body, { error: "not_configured" });
    const big = JSON.stringify({ companyId: "424242", pad: "x".repeat(5000) });
    assert.equal((await core.serveParasutAraci(signed(big), d)).status, 413);
  });
});

describe("aracı ucu: yanıt", () => {
  test("geçerli istek: 200 { accessToken, expiresAt (ISO), companyId }, no-store; günlükte belirteç yok", async () => {
    const { d, lines, calls } = deps();
    const r = await core.serveParasutAraci(signed(body("424242")), d);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { accessToken: `${TOKEN}-tuzla`, expiresAt: new Date(NOW + 90 * 60_000).toISOString(), companyId: "424242" });
    assert.equal(r.headers["Cache-Control"], "no-store");
    assert.deepEqual(calls, ["tuzla"]);
    assert.deepEqual(lines, ["[parasut araci] durum=200 firma=eşleşti kalan=90"]);
  });

  test("ayrı hesabın firması o hesabın belirtecini alır; firma numarası sayı olarak da kabul", async () => {
    const { d, calls } = deps();
    const r = await core.serveParasutAraci(signed(JSON.stringify({ companyId: 535353 })), d);
    assert.equal(r.status, 200);
    assert.equal((r.body as { accessToken: string }).accessToken, `${TOKEN}-marina`);
    assert.deepEqual(calls, ["marina"]);
  });

  test("firma panelin hesaplarından biri değilse 409 company_mismatch; belirteç istenmez", async () => {
    const { d, lines, calls } = deps();
    const r = await core.serveParasutAraci(signed(body("999999")), d);
    assert.equal(r.status, 409);
    assert.deepEqual(r.body, { error: "company_mismatch" });
    assert.deepEqual(calls, []);
    assert.deepEqual(lines, ["[parasut araci] durum=409 firma=eşleşmedi kalan=- neden=company_mismatch"]);
  });

  test("bağlı değil 503 not_connected; yenileme düştü 503 refresh_failed (gövdede sır yok)", async () => {
    for (const kind of ["not_connected", "refresh_failed"] as const) {
      const { d, lines } = deps({ access: async () => ({ kind }) });
      const r = await core.serveParasutAraci(signed(body("424242")), d);
      assert.equal(r.status, 503);
      assert.deepEqual(r.body, { error: kind });
      assert.equal(r.headers["Cache-Control"], "no-store");
      assert.deepEqual(lines, [`[parasut araci] durum=503 firma=eşleşti kalan=- neden=${kind}`]);
    }
  });

  test("bozuk gövde 400 invalid (JSON değil, firma yok, sayısal değil)", async () => {
    const { d } = deps();
    for (const b of ["", "{", "[]", "{}", body(""), body("abc"), body(-5), body("12 34")]) {
      const r = await core.serveParasutAraci(signed(b), d);
      assert.equal(r.status, 400, b);
      assert.deepEqual(r.body, { error: "invalid" });
    }
  });

  test("hız sınırı: dakikada 30; 31. istek 429 + Retry-After 60; imzasız istek hakkı tüketmez", async () => {
    const limiter = (await import("../src/server/auth/rate-limit")).createLimiter(ARACI_RATE);
    const { d } = deps({ limiter });
    for (let i = 0; i < 40; i++) await core.serveParasutAraci({ ...signed(body("424242")), signature: null }, d);
    for (let i = 0; i < ARACI_RATE.limit; i++) assert.equal((await core.serveParasutAraci(signed(body("424242")), d)).status, 200, `istek ${i + 1}`);
    const r = await core.serveParasutAraci(signed(body("424242")), d);
    assert.equal(r.status, 429);
    assert.deepEqual(r.body, { error: "rate_limited" });
    assert.equal(r.headers["Retry-After"], "60");
    assert.equal(r.headers["Cache-Control"], "no-store");
  });

  test("belirteç hiçbir günlük satırında ve hata gövdesinde geçmez", async () => {
    const all: string[] = [];
    const bodies: string[] = [];
    const run = async (input: Parameters<Core["serveParasutAraci"]>[0], over: Parameters<typeof deps>[0] = {}) => {
      const { d, lines } = deps(over);
      const r = await core.serveParasutAraci(input, d);
      all.push(...lines);
      if (r.status !== 200) bodies.push(JSON.stringify(r.body));
    };
    await run(signed(body("424242")));
    await run(signed(body("535353")));
    await run(signed(body("999999")));
    await run({ ...signed(body("424242")), signature: null });
    await run(signed(body("424242")), { access: async () => ({ kind: "refresh_failed" }) });
    assert.equal(all.length, 5);
    for (const line of [...all, ...bodies]) {
      assert.ok(!line.includes(TOKEN), line);
      assert.ok(!line.includes("424242") && !line.includes("535353"), `firma numarası da yazılmaz: ${line}`);
      assert.ok(!line.includes(SECRET), line);
    }
  });
});

describe("aracı: saf kurallar", () => {
  test("gövde: firma numarası dize ya da pozitif tam sayı; boşluk kırpılır", () => {
    assert.deepEqual(parseAraciBody(body(" 424242 ")), { ok: true, companyId: "424242" });
    assert.deepEqual(parseAraciBody(body(424242)), { ok: true, companyId: "424242" });
    assert.deepEqual(parseAraciBody(body(1.5)), { ok: false });
    assert.deepEqual(parseAraciBody("null"), { ok: false });
  });

  test("hesap seçimi: firma numarası aynı olan hesap; 'ile aynı' şube listede ayrı hesap olarak yok", () => {
    const list = [
      { id: "tuzla", companyId: "424242" },
      { id: "kadikoy", companyId: null },
    ];
    assert.equal(pickParasutAccount(list, "424242"), "tuzla");
    assert.equal(pickParasutAccount(list, "535353"), null);
    assert.equal(pickParasutAccount([{ id: "tuzla", companyId: " 424242" }], "424242"), "tuzla");
  });

  test("kalan dakika ve günlük satırı", () => {
    assert.equal(remainingMinutes(NOW + 5 * 60_000 + 59_000, NOW), 5);
    assert.equal(remainingMinutes(NOW - 1000, NOW), 0);
    assert.equal(araciLogLine({ status: 200, matched: true, remainingMin: 12 }), "[parasut araci] durum=200 firma=eşleşti kalan=12");
    assert.equal(ARACI_MIN_VALID_MS, 300_000);
  });
});

describe("aracı: kaynak", () => {
  const route = read("src/app/api/panel/parasut/anahtar/route.ts");
  const server = read("src/server/parasut/araci.ts");
  const client = read("src/server/parasut/client.ts");

  test("uç yalnız POST verir (öbür yöntemler 405), her yanıt no-store, imza panel ↔ site anahtarıyla", () => {
    const methods = [...route.matchAll(/export (?:async )?function (\w+)/g)].map((m) => m[1]);
    assert.deepEqual(methods, ["POST"]);
    assert.match(route, /siteLinkSecret\(\)/);
    assert.match(route, /"Cache-Control": "no-store"/);
    assert.match(server, /checkSitePing\(/);
  });

  test("ne uç ne çekirdek işlem geçmişine yazar ya da hata iletisini günlüğe döker", () => {
    for (const src of [route, server]) {
      assert.doesNotMatch(src, /logActivity|activityLog|activity_log/);
      assert.doesNotMatch(src, /e\.message|\.message\b/);
    }
  });

  test("yenileme eşitlemeyle aynı kilitte (refreshUnderLock) ve refresh_token dışarı verilmez", () => {
    assert.match(client, /export async function brokerAccessToken/);
    const broker = client.slice(client.indexOf("export async function brokerAccessToken"), client.indexOf("export class ParasutClient"));
    assert.match(broker, /refreshUnderLock\(/);
    assert.doesNotMatch(broker, /refresh:\s/);
    const cls = client.slice(client.indexOf("export class ParasutClient"));
    assert.match(cls, /refreshUnderLock\(/);
    assert.match(client, /await tx\.execute\(tokenLock\(cfg\.account\)\)/);
  });
});
