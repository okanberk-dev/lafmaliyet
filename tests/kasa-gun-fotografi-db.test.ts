// Kasanın gün sonu fotoğrafı ucu (GF1; docs/ASILPOS.md › Kasanın gün sonu fotoğrafı), gerçek Postgres'te, ucun kendisiyle
// (route.POST / route.GET):
// - imzalı JPEG / PNG / WebP yüklenir, günün otomatik raporuna bağlanır (panelin Kasa sayfasının okuduğu
//   cashReportPhotoInfo'da "AsilPOS'tan · Ayşe" etiketiyle), yanıttan sonra kasa-okc okuma hattına girer;
// - güvenlik: imzasız 401, başka şubenin günü 403 / 409, görsel olmayan dosya 400, boyut 413, tür 400;
// - sınırlar: yazarkasa bölümü dolu 429, günde 6 (silinenler de sayılır) 429, hız 429;
// - aynı requestId ikinci kez yeni kayıt açmaz; gün sonu gelmeden 409 gun_yok; rapor yokken fotoğraf bekler;
// - okuma düşse de fotoğraf kalır; GET durumu.
//
// KASA_FOTO_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: KASA_FOTO_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/kasa-gun-fotografi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { parsePosDay } from "../src/lib/asilpos/day";
import { TEL_KART_ALANI } from "../src/lib/asilpos/eski-adlar";
import { isPosFotoKey, POS_FOTO_MAX_BYTES, posFotoKey } from "../src/lib/asilpos/gun-fotografi";
import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { businessDate } from "../src/lib/cash-report";
import { signedHeaders } from "../src/lib/karaoke/signature";
import { photoCaption } from "../src/lib/photo-rules";
import { addDays, longDateTR } from "../src/lib/reminders";
import type { AiClient, AiMessage, CreateParams } from "../src/server/ai/run";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { slipPng } from "./helpers/fis-gorsel";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.KASA_FOTO_TEST_DATABASE_URL;
const DB_NAME = `lm_kasa_foto_${process.pid}`;
// Uydurma anahtarlar; gerçek değil
const KEY_M = "marina-kasasi-foto-uydurma-anahtar-0123456789-abcdef";
const KEY_T = "tuzla-kasasi-foto-uydurma-anahtar-0123456789-abcdefgh";
const KEY_X = "hicbir-kasanin-olmayan-foto-anahtari-0123456789-abcd";
const URL_FOTO = "https://ladmin.ornek.invalid/api/panel/pos/gun-fotografi";
const URL_BAGLANTI = "https://ladmin.ornek.invalid/api/panel/pos/baglanti";
/** Dün (iş günü): kasa gün sonunu göndermiş, fotoğrafı gönderiyor */
const DAY = addDays(businessDate(new Date()), -1);

const kabul = () => JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/kabul-gunu-2026-11-22.json"), "utf8")) as Record<string, unknown> & { bankPos: Record<string, unknown> };
const OKC = { provider: "pavo", zReport: false, docs: 19, cash: 1_055, card: 4_160, mealCard: 0, other: 0, total: 5_215, voided: { count: 0, cash: 0, card: 0 }, vat: [{ rate: 10, total: 5_215, vat: 474.09 }] };
const BATCH = { batchNo: "0001", at: `${DAY}T21:26:00.000Z`, total: 4_160, trigger: "otomatik", dayClosed: true };
const BANK = { ...kabul().bankPos, status: "ok", pavoCard: 4_160, [TEL_KART_ALANI]: 4_160, diff: 0, batches: [BATCH], dayCard: 4_160 };

const PNG = slipPng(["PAVO", "Z RAPORU", "TOPLAM|*5.215,00"]);
const JPEG = (() => {
  // En küçük geçerli JPEG başlığı: SOI, SOF0 (320 × 240), EOI; ölçü başlıktan okunur, görsel çözülmez
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0xf0, 0x01, 0x40, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01];
  return new Uint8Array([0xff, 0xd8, ...sof, 0xff, 0xd9]);
})();
const WEBP = (() => {
  // RIFF....WEBPVP8X, tuval 400 × 300
  const b = new Uint8Array(30);
  b.set([0x52, 0x49, 0x46, 0x46], 0);
  b.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 8);
  const w = 399;
  const h = 299;
  b.set([w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff], 24);
  b.set([h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], 27);
  return b;
})();
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

type Body = Record<string, unknown>;

describe("kasanın gün sonu fotoğrafı ucu: veritabanında", { skip: !SERVER_URL && "KASA_FOTO_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let route: typeof import("../src/app/api/panel/pos/gun-fotografi/route");
  let baglanti: typeof import("../src/app/api/panel/pos/baglanti/route");
  let core: typeof import("../src/server/asilpos/gun-fotografi");
  let ingest: typeof import("../src/server/asilpos/ingest");
  let gun: typeof import("../src/server/asilpos/gun-sonu");
  let photos: typeof import("../src/server/storage/photos");
  let cashPhotos: typeof import("../src/server/data/cash-photos");
  let drivers: typeof import("../src/server/storage/drivers");
  let branch: typeof import("../src/server/asilpos/branch");
  /** Yanıttan sonraya bırakılan işler (`after`): bu testte koşulmaz, okuma ayrı sınanır */
  const afters: (() => unknown)[] = [];
  const logs: string[] = [];

  const body = (o: Partial<Record<string, unknown>> = {}) => JSON.stringify({ version: 1, date: DAY, tur: "kasa-okc", requestId: "01JF0000000000000000000001", gonderen: "Ayşe", gorsel: b64(PNG), ...o });

  const call = async (method: "GET" | "POST", key: string | null, o: { text?: string; query?: Record<string, string>; signUrl?: string; signedAt?: number; length?: string } = {}) => {
    const u = new URL(URL_FOTO);
    for (const [k, v] of Object.entries(o.query ?? {})) u.searchParams.set(k, v);
    const text = method === "POST" ? (o.text ?? body()) : "";
    const headers: Record<string, string> = key ? signedHeaders(key, method, o.signUrl ? new URL(o.signUrl) : u, text, o.signedAt ?? Date.now()) : {};
    if (method === "POST") headers["content-type"] = "application/json";
    if (o.length) headers["content-length"] = o.length;
    const saved = { info: console.info, warn: console.warn, error: console.error };
    console.info = (...a: unknown[]) => void logs.push(a.map(String).join(" "));
    console.error = (...a: unknown[]) => void logs.push(a.map(String).join(" "));
    let res: Response;
    try {
      const req = new Request(u.href, method === "POST" ? { method, headers, body: text } : { method, headers }) as unknown as NextRequest;
      res = method === "POST" ? await route.POST(req) : await route.GET(req);
    } finally {
      Object.assign(console, saved);
    }
    const raw = await res.text();
    return { status: res.status, body: (raw ? JSON.parse(raw) : null) as Body | null, cache: res.headers.get("cache-control"), retryAfter: res.headers.get("retry-after") };
  };
  const post = (key: string | null, o: Parameters<typeof call>[2] = {}) => call("POST", key, o);
  const status = (key: string | null, query: Record<string, string> = { date: DAY }) => call("GET", key, { query });
  /** Çekirdeği uçsuz çağırır (kısa kilit beklemesiyle): imzalı istek, şube anahtardan */
  const postCore = async (key: string, deps: { lockWaitMs?: number; db?: DB }, text = body()) => {
    const u = new URL(URL_FOTO);
    const req = new Request(u.href, { method: "POST", headers: { ...signedHeaders(key, "POST", u, text, Date.now()), "content-type": "application/json" }, body: text });
    const caller = await branch.posRequestCaller(req, text);
    return core.servePosDayPhoto({ ...caller, url: u, body: text, timestamp: req.headers.get("x-laf-timestamp"), signature: req.headers.get("x-laf-signature") }, deps);
  };
  const otherConn = () => {
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    return postgres(url.href, { max: 1, onnotice: () => {} });
  };
  const KASA_ACTION = "Gün sonu fotoğrafı AsilPOS'tan (AsilPOS günü)";

  const push = async (o: { bank?: boolean; date?: string } = {}) => {
    const date = o.date ?? DAY;
    const b: Record<string, unknown> = { ...kabul(), date, okc: OKC };
    if (o.bank === false) delete b.bankPos;
    else b.bankPos = date === DAY ? BANK : { ...BANK, batches: [{ ...BATCH, at: `${date}T21:26:00.000Z` }] };
    delete b.cashMoves;
    const parsed = parsePosDay(JSON.stringify(b), new Date());
    assert.ok(parsed.ok, `gün sonu gövdesi geçerli: ${parsed.ok ? "" : JSON.stringify(parsed)}`);
    const r = await ingest.storePosDay(db, parsed.data, new Date(), "marina");
    assert.ok(r.ok, "gün sonu yazıldı");
  };
  const dayEnd = async () => {
    await push();
    assert.equal(await gun.writeAutoReport(db, DAY, "marina", new Date()), "written", "otomatik rapor yazıldı");
  };
  const reportId = async () => (await db.select({ id: s.cashReports.id }).from(s.cashReports).where(and(eq(s.cashReports.date, DAY), eq(s.cashReports.branchId, "marina"))))[0]?.id ?? null;
  const photoRows = () => db.select().from(s.photos).orderBy(asc(s.photos.id));

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "kasa-foto-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    for (const k of ["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET", "ASILPOS_SITE_URL", "ASILPOS_SITE_SECRET", "ANTHROPIC_API_KEY", "RESEND_API_KEY", "BLOB_READ_WRITE_TOKEN"]) delete process.env[k];
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: (fn: () => unknown) => void afters.push(fn) });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    route = await import("../src/app/api/panel/pos/gun-fotografi/route");
    baglanti = await import("../src/app/api/panel/pos/baglanti/route");
    core = await import("../src/server/asilpos/gun-fotografi");
    ingest = await import("../src/server/asilpos/ingest");
    gun = await import("../src/server/asilpos/gun-sonu");
    photos = await import("../src/server/storage/photos");
    cashPhotos = await import("../src/server/data/cash-photos");
    drivers = await import("../src/server/storage/drivers");
    branch = await import("../src/server/asilpos/branch");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "marina", { secret: KEY_M, switchDay: DAY }, "test"));
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "tuzla", { secret: KEY_T }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
    (await import("../src/server/pos/tills")).forgetPosTills();
  });

  after(async () => {
    photos?.__setPhotoDriverForTests(undefined);
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  let store: ReturnType<typeof import("../src/server/storage/drivers").memoryDriver>;
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE asilpos_day_ends, pos_daily_sales, pos_day_reports, pos_day_revisions, activity_log, staff_requests, cash_report_photos, cash_reports, cash_outs, ai_calls, photos, notification_log RESTART IDENTITY CASCADE`);
    store = drivers.memoryDriver();
    photos.__setPhotoDriverForTests(store);
    core.posFotoLimiter.reset();
    afters.length = 0;
    logs.length = 0;
    delete process.env.ANTHROPIC_API_KEY;
  });

  test("imzalı PNG, JPEG ve WebP: günün otomatik raporuna bağlanır, Kasa sayfasında 'AsilPOS'tan · Ayşe' etiketiyle görünür", async () => {
    await dayEnd();
    const r = await post(KEY_M);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.cache, "no-store");
    const rid = await reportId();
    assert.ok(rid, "rapor var");
    assert.deepEqual(r.body, { ok: true, date: DAY, photoId: 1, yeni: true, durum: "bagli", var: 1, okuma: "sirada" });
    const [p] = await photoRows();
    assert.deepEqual([p.kind, p.createdBy, p.createdByName, p.contentType, isPosFotoKey(p.storageKey)], ["kasa-okc", null, "Ayşe", "image/png", true]);
    assert.ok(p.linkedAt && p.expiresAt && p.expiresAt.getTime() > Date.now() + 300 * 86_400_000, "rapora bağlı, 400 gün saklanır");
    assert.deepEqual(store.keys(), [p.storageKey], "dosya depoda, kaydın yolunda");
    const links = await db.select().from(s.cashReportPhotos);
    assert.deepEqual(
      links.map((l) => [l.reportId, l.photoId, l.kind]),
      [[rid, 1, "kasa-okc"]],
    );
    // Panelin Kasa sayfasının okuduğu bilgi: öbür fotoğraflarla aynı yerde, kaynağı AsilPOS
    const info = (await cashPhotos.cashReportPhotoInfo([{ id: rid, date: DAY, branchId: "marina" }], "admin")).get(rid);
    assert.equal(info?.photos.length, 1, "rapora bağlı fotoğraf görünür");
    const dto = info!.photos[0];
    assert.equal(dto.from, "asilpos");
    assert.match(photoCaption(dto.kind, dto.createdAt, dto.byName, "Pavo gün sonu fişi", dto.from), /^Pavo gün sonu fişi · AsilPOS'tan · Ayşe · \d{2}:\d{2}$/);
    // İşlem geçmişi: ekleyen kasa, kişi yok
    const [log] = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Gün sonu fotoğrafı AsilPOS'tan (AsilPOS günü)"));
    assert.deepEqual([log?.userName, log?.userId, log?.branchId], ["AsilPOS · Ayşe", null, "marina"]);
    // Yanıttan sonra okuma sıraya girdi; günlükte görsel ve ad yok
    assert.equal(afters.length, 1, "okuma yanıttan sonra");
    assert.ok(logs.some((l) => l.includes(`[asilpos foto] POST anahtar=marina gun=${DAY} durum=200 sonuc=ok`)), logs.join("\n"));
    assert.ok(!logs.some((l) => l.includes("Ayşe") || l.includes(b64(PNG).slice(0, 40))), "günlükte kişisel veri ve görsel yok");
    // JPEG ve WebP de (sihirli baytlarından); ad gönderilmeyebilir
    const j = await post(KEY_M, { text: body({ requestId: "kasa-istek-jpeg-0002", gorsel: b64(JPEG), gonderen: null }) });
    assert.equal(j.status, 200, JSON.stringify(j.body));
    const w = await post(KEY_M, { text: body({ requestId: "kasa-istek-webp-0003", gorsel: b64(WEBP), gonderen: undefined }) });
    assert.equal(w.status, 200, JSON.stringify(w.body));
    assert.deepEqual(
      (await photoRows()).map((x) => [x.contentType, x.createdByName, x.storageKey.split(".").pop()]),
      [
        ["image/png", "Ayşe", "png"],
        ["image/jpeg", null, "jpg"],
        ["image/webp", null, "webp"],
      ],
    );
    assert.equal(w.body?.var, 3);
  });

  test("aynı requestId ikinci kez yeni kayıt açmaz: 200, aynı fotoğraf, depoda tek dosya", async () => {
    await dayEnd();
    const a = await post(KEY_M);
    const b = await post(KEY_M);
    assert.equal(b.status, 200);
    assert.deepEqual([b.body?.photoId, b.body?.yeni, b.body?.durum], [a.body?.photoId, false, "bagli"]);
    assert.equal((await photoRows()).length, 1);
    assert.equal(store.keys().length, 1);
    assert.equal((await db.select().from(s.cashReportPhotos)).length, 1);
    assert.equal(afters.length, 1, "tekrar okuma başlatmaz");
    // Aynı istek başka türde gelse de (aynı requestId) aynı kayıt
    const c = await post(KEY_M, { text: body({ gorsel: b64(JPEG) }) });
    assert.deepEqual([c.status, c.body?.photoId, c.body?.yeni], [200, a.body?.photoId, false]);
  });

  test("güvenlik: imzasız, yanlış anahtar, başka ucun imzası, eski zaman 401; hiçbir şey yazılmaz", async () => {
    await dayEnd();
    assert.deepEqual([(await post(null)).status, (await post(null)).body], [401, { error: "unauthorized" }]);
    assert.equal((await post(KEY_X)).status, 401, "hiçbir kasanın anahtarı değil");
    assert.equal((await post(KEY_M, { signUrl: URL_BAGLANTI })).status, 401, "yol imzada");
    assert.equal((await post(KEY_M, { signedAt: Date.now() - 6 * 60_000 })).status, 401, "5 dakikadan eski");
    // Gövde imzada: imzalanandan başka gövde geçmez
    const signed = signedHeaders(KEY_M, "POST", new URL(URL_FOTO), body());
    const info = console.info;
    console.info = () => {};
    const res = await route.POST(new Request(URL_FOTO, { method: "POST", headers: signed, body: body({ gonderen: "Mehmet" }) }) as unknown as NextRequest).finally(() => {
      console.info = info;
    });
    assert.equal(res.status, 401);
    assert.equal((await photoRows()).length, 0);
    assert.equal((await status(null)).status, 401, "GET de imzalı");
  });

  test("başka şubenin günü: gövdedeki ya da sorgudaki şube anahtarınki değilse 403; Tuzla'nın anahtarı Marina'nın gününe yazamaz", async () => {
    await dayEnd();
    const r = await post(KEY_M, { text: body({ sube: "tuzla" }) });
    assert.deepEqual([r.status, r.body], [403, { error: "wrong_branch", sube: "tuzla", expected: "marina" }]);
    assert.deepEqual((await post(KEY_M, { query: { sube: "tuzla" } })).status, 403);
    // Tuzla'nın kasası Marina'yı söylese de 403; söylemese gün Tuzla'nındır (AsilPOS günü yok): 409, Marina'ya yazılmaz
    assert.equal((await post(KEY_T, { text: body({ sube: "marina" }) })).status, 403);
    const t = await post(KEY_T);
    assert.deepEqual([t.status, t.body?.error], [409, "gun_yok"]);
    assert.equal((await photoRows()).length, 0);
    assert.equal((await db.select().from(s.cashReportPhotos)).length, 0);
    assert.equal((await status(KEY_M, { date: DAY, sube: "tuzla" })).status, 403);
  });

  test("bozuk gövde 400 alan adıyla; görsel olmayan dosya 400; büyük görsel ve gövde 413 (gövde okunmadan)", async () => {
    await dayEnd();
    const field = async (text: string) => {
      const r = await post(KEY_M, { text });
      return [r.status, r.body?.error, r.body?.field];
    };
    assert.deepEqual(await field("{bozuk"), [400, "invalid", "body"]);
    assert.deepEqual(await field(body({ version: 2 })), [400, "invalid", "version"]);
    assert.deepEqual(await field(body({ date: "2026-02-30" })), [400, "invalid", "date"]);
    assert.deepEqual(await field(body({ tur: "kasa-z" })), [400, "invalid", "tur"], "yalnız yazarkasa fişi");
    assert.deepEqual(await field(body({ requestId: "kısa" })), [400, "invalid", "requestId"]);
    assert.deepEqual(await field(body({ gonderen: "x".repeat(81) })), [400, "invalid", "gonderen"]);
    assert.deepEqual(await field(body({ gorsel: "data:image/png;base64,AAAA" })), [400, "invalid", "gorsel"]);
    // Görsel olmayan dosya: PDF ve düz metin (sihirli baytlar)
    assert.deepEqual(await field(body({ gorsel: b64(new TextEncoder().encode("%PDF-1.7 sahte belge")) })), [400, "invalid", "gorsel"]);
    assert.deepEqual(await field(body({ gorsel: b64(new TextEncoder().encode("merhaba dünya, bu bir görsel değil")) })), [400, "invalid", "gorsel"]);
    // Ölçüsü sınırın dışında (kısa kenar 200 px'ten küçük): panelin kuralı
    const tiny = new Uint8Array(JPEG);
    tiny.set([0x00, 0x40, 0x00, 0x40], 7);
    assert.deepEqual(await field(body({ gorsel: b64(tiny) })), [400, "invalid", "gorsel"]);
    // 2 MB'tan büyük görsel: 413
    const big = new Uint8Array(2 * 1024 * 1024 + 10);
    big.set(PNG.subarray(0, 32));
    const r = await post(KEY_M, { text: body({ gorsel: b64(big) }) });
    assert.deepEqual([r.status, r.body?.error], [413, "too_large"]);
    // Content-Length sınırı aşıyorsa gövde okunmadan (imzaya bakılmadan) 413
    const huge = await post(KEY_M, { length: String(POS_FOTO_MAX_BYTES + 1) });
    assert.deepEqual([huge.status, huge.body?.error], [413, "too_large"]);
    assert.equal((await photoRows()).length, 0);
    assert.equal(store.keys().length, 0);
  });

  test("gün sonu gelmeden 409 gun_yok; ileri gün ve 14 günden eski gün 409 gun_disi; rapor yokken (sayım yok) fotoğraf bekler, rapor yazılınca bağlanır", async () => {
    const r = await post(KEY_M);
    assert.deepEqual([r.status, r.body?.error], [409, "gun_yok"]);
    assert.equal((await post(KEY_M, { text: body({ date: addDays(DAY, 3) }) })).body?.error, "gun_disi");
    assert.equal((await post(KEY_M, { text: body({ date: addDays(DAY, -20) }) })).body?.error, "gun_disi");
    assert.equal((await photoRows()).length, 0, "reddedilen istek fotoğraf saklamaz");
    // Gün sonu geldi, rapor henüz yazılmadı: fotoğraf günün kaydında bekler
    await push();
    const p = await post(KEY_M);
    assert.deepEqual([p.status, p.body?.durum, p.body?.var], [200, "bekliyor", 1]);
    const [st] = await db.select().from(s.asilposDayEnds).where(and(eq(s.asilposDayEnds.date, DAY), eq(s.asilposDayEnds.branchId, "marina")));
    assert.deepEqual(st?.pendingPhotos, [1]);
    assert.equal(await gun.writeAutoReport(db, DAY, "marina", new Date()), "written");
    assert.deepEqual(
      (await db.select().from(s.cashReportPhotos)).map((l) => l.photoId),
      [1],
      "rapor yazılınca bağlandı",
    );
  });

  test("elle girilmiş rapor: 409 rapor_elle (fotoğraf panelden Düzenle'yle)", async () => {
    await push();
    await db.insert(s.cashReports).values({ date: DAY, branchId: "marina", zNo: "1", zTotal: 100, cash: 100, card: 0, openingCash: 0, countedCash: 100, submittedByName: "Ali" } as typeof s.cashReports.$inferInsert);
    const r = await post(KEY_M);
    assert.deepEqual([r.status, r.body?.error], [409, "rapor_elle"]);
    assert.equal((await status(KEY_M)).body?.durum, "rapor_elle");
  });

  test("sınırlar: yazarkasa bölümü 3 ile dolar (429 bolum_dolu, saklanmaz); günde 6 (silinenler de sayılır) 429 gunluk_sinir", async () => {
    await dayEnd();
    for (let i = 1; i <= 3; i++) assert.equal((await post(KEY_M, { text: body({ requestId: `istek-bolum-000${i}` }) })).status, 200);
    const full = await post(KEY_M, { text: body({ requestId: "istek-bolum-0004" }) });
    assert.deepEqual([full.status, full.body?.error], [429, "bolum_dolu"]);
    assert.equal((await photoRows()).length, 3, "dolu bölüme fotoğraf saklanmaz");
    assert.equal(store.keys().length, 3);
    // Yönetici yanlış fotoğrafları siler (bugünkü kural); kasa yeniden gönderebilir, ama günde en çok 6
    for (const p of await photoRows()) await photos.deletePhoto(p.id);
    for (let i = 5; i <= 7; i++) assert.equal((await post(KEY_M, { text: body({ requestId: `istek-bolum-000${i}` }) })).status, 200, `${i}. istek`);
    for (const p of await photoRows()) await photos.deletePhoto(p.id);
    const day = await post(KEY_M, { text: body({ requestId: "istek-bolum-0008" }) });
    assert.deepEqual([day.status, day.body?.error], [429, "gunluk_sinir"]);
    assert.match(String(day.body?.message), /en çok 6/);
    const st = await status(KEY_M);
    assert.deepEqual(st.body?.sinir, { gunluk: 6, kalan: 0, bolum: 3 });
  });

  test("hız sınırı: şube başına 10 dakikada 10 istek; fazlası 429 + Retry-After; imzasız istek sayılmaz", async () => {
    for (let i = 0; i < 5; i++) assert.equal((await post(null)).status, 401);
    for (let i = 0; i < 10; i++) assert.equal((await post(KEY_M, { text: body({ requestId: `hiz-istek-${String(i).padStart(4, "0")}` }) })).status, 409, `${i}. istek (gün yok)`);
    const r = await post(KEY_M, { text: body({ requestId: "hiz-istek-0011" }) });
    assert.deepEqual([r.status, r.body?.error, r.retryAfter], [429, "rate_limited", "600"]);
    // Öbür şubenin hakkı ayrı
    assert.equal((await post(KEY_T)).status, 409);
  });

  test("GET: günün durumu (istenir, var, etiket, sınır); gün sonu yokken gun_yok; bilinmeyen sorgu 400", async () => {
    const none = await status(KEY_M);
    assert.deepEqual([none.status, none.body?.durum, none.body?.istenir, none.body?.var], [200, "gun_yok", false, 0]);
    await dayEnd();
    const a = await status(KEY_M);
    assert.equal(a.status, 200);
    assert.deepEqual(a.body, { version: 1, date: DAY, tur: "kasa-okc", durum: "acik", istenir: true, var: 0, etiket: "Pavo gün sonu fişi", beko: false, sinir: { gunluk: 6, kalan: 6, bolum: 3 } });
    await post(KEY_M);
    const b = await status(KEY_M);
    assert.deepEqual([b.body?.var, b.body?.sinir], [1, { gunluk: 6, kalan: 5, bolum: 3 }]);
    assert.equal((await status(KEY_M, { date: DAY, x: "1" })).status, 400);
    assert.deepEqual((await status(KEY_M, { date: "dün" })).body?.field, "date");
  });

  test("okuma hattı: yanıttan sonra kasa-okc okunur (yükleyen yok), karşılaştırma yazılır; okuma düşse de fotoğraf kalır", async () => {
    await dayEnd();
    assert.equal((await post(KEY_M)).status, 200);
    process.env.ANTHROPIC_API_KEY = "sk-ant-test-sahte";
    // Okuma düşer (servis hatası): fotoğraf ve bağı kalır, kasaya dönen yanıt zaten 200'dü
    const failing: AiClient = {
      beta: {
        messages: {
          create: async () => {
            throw Object.assign(new Error("overloaded"), { status: 529 });
          },
        },
      },
    };
    const read = async (id: number) => photos.readPhoto(id);
    await core.afterPosDayPhoto(db, DAY, "marina", { client: failing, read });
    assert.equal((await photoRows()).length, 1, "okuma düştü, fotoğraf kaldı");
    assert.equal((await db.select().from(s.cashReportPhotos)).length, 1);
    const failed = await db.select().from(s.aiCalls).where(eq(s.aiCalls.photoId, 1));
    assert.ok(failed.length > 0, "okuma denendi");
    assert.ok(failed.every((c) => c.feature === "kasa-okc" && c.userId === null));
    // Okuyan istemci: Pavo'nun detaylı Z'si
    await db.delete(s.aiCalls);
    const ok: AiClient = {
      beta: {
        messages: {
          create: async (params: CreateParams): Promise<AiMessage> => ({
            model: params.model,
            stop_reason: "end_turn",
            content: [{ type: "text", text: JSON.stringify(detailed()) }],
            usage: { input_tokens: 5_000, output_tokens: 600 },
            _request_id: "req_1",
          }),
        },
      },
    };
    await core.afterPosDayPhoto(db, DAY, "marina", { client: ok, read });
    const calls = await db.select().from(s.aiCalls).where(eq(s.aiCalls.photoId, 1));
    assert.ok(
      calls.some((c) => c.status === "ok" && c.feature === "kasa-okc"),
      JSON.stringify(calls.map((c) => [c.model, c.status, c.errorCode])),
    );
    const [st] = await db.select().from(s.asilposDayEnds).where(and(eq(s.asilposDayEnds.date, DAY), eq(s.asilposDayEnds.branchId, "marina")));
    assert.equal(st?.photoCheck?.state, "uyumlu", JSON.stringify(st?.photoCheck));
    // Aynı istek yeniden gelirse okuma durumu "okundu"
    assert.equal((await post(KEY_M)).body?.okuma, "okundu");
  });

  test("eşzamanlı istekler havuzu kilitlemez: kilidi tutan istek ikinci bağlantı beklemez, ötekiler 409 mesgul alır", async () => {
    await dayEnd();
    // Havuz 5 bağlantı (DB_POOL_MAX): aynı günün 2 farklı ve 4 aynı isteği aynı anda (en çok 3 fotoğraf: bölüm sınırı
    // içinde). Eski kalıpta (kilit işlemi bağlantıyı tutar, işler ikinci bağlantı ister) 5 eşzamanlı istek takılıyordu
    const texts = [...Array.from({ length: 2 }, (_, i) => body({ requestId: `eszaman-istek-000${i}` })), ...Array.from({ length: 4 }, () => body({ requestId: "eszaman-ayni-0001" }))];
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("eşzamanlı istekler 15 saniyede bitmedi (havuz kilitlendi)")), 15_000);
    });
    const all = await Promise.race([Promise.all(texts.map((text) => post(KEY_M, { text }))), timeout]).finally(() => clearTimeout(timer));
    for (const r of all) {
      assert.ok(r.status === 200 || (r.status === 409 && r.body?.error === "mesgul" && r.retryAfter === "5"), JSON.stringify([r.status, r.body]));
    }
    assert.ok(all.some((r) => r.status === 200), "en az biri kaydedildi");
    // Havuz serbest: panelin öbür sorguları çalışır; kaydedilenler kadar fotoğraf, hepsi rapora bağlı, depoda dosyası var
    const rows = await photoRows();
    assert.equal(rows.length, new Set(all.filter((r) => r.status === 200).map((r) => r.body?.photoId)).size);
    assert.equal((await db.select().from(s.cashReportPhotos)).length, rows.length);
    assert.deepEqual(store.keys().sort(), rows.map((r) => r.storageKey).sort(), "mesgul alan istek dosya bırakmaz");
    // Mesgul alanlar aynı requestId ile yeniden dener: aynı istek tek kayıt
    const again = await post(KEY_M, { text: body({ requestId: "eszaman-ayni-0001" }) });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal((await post(KEY_M, { text: body({ requestId: "eszaman-ayni-0001" }) })).body?.photoId, again.body?.photoId);
  });

  test("günün kilidi başka istekteyse beklenmez: 409 mesgul + Retry-After 5, hiçbir şey yazılmaz", async () => {
    await dayEnd();
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    const other = postgres(url.href, { max: 1, onnotice: () => {} });
    try {
      await other`select pg_advisory_lock(hashtext(${`asilpos-foto:marina:${DAY}`}))`;
      const r = await post(KEY_M);
      assert.deepEqual([r.status, r.body?.error, r.retryAfter], [409, "mesgul", "5"]);
      assert.match(String(r.body?.message), /yeniden deneyin/);
      assert.equal((await photoRows()).length, 0);
      assert.equal(store.keys().length, 0);
    } finally {
      await other.end();
    }
    assert.equal((await post(KEY_M)).status, 200, "kilit bırakılınca kaydedilir");
  });

  test("önceki deneme dosyayı yazıp satırı yazamadıysa: aynı requestId'nin yeniden denemesi takılmaz (dosyanın üzerine yazılır)", async () => {
    await dayEnd();
    const key = posFotoKey("marina", DAY, "01JF0000000000000000000001", "image/png");
    await store.put(key, new Uint8Array([1, 2, 3]), "image/png");
    const r = await post(KEY_M);
    assert.deepEqual([r.status, r.body?.yeni, r.body?.durum], [200, true, "bagli"], JSON.stringify(r.body));
    assert.deepEqual(store.keys(), [key]);
    assert.deepEqual(await store.get(key), PNG, "yarım dosyanın yerine gönderilen görsel");
  });

  test("kaldırılan fotoğraf aynı requestId ile yeniden gelince bağlanmaz: 200 'kaldirildi', yeni kayıt, sayım ve okuma yok", async () => {
    await dayEnd();
    const first = await post(KEY_M);
    assert.deepEqual([first.status, first.body?.durum], [200, "bagli"]);
    const id = first.body?.photoId as number;
    // Yönetici fotoğrafı rapordan kaldırdı (kaldırma onayının yaptığı: bağ silinir, fotoğraf 30 gün bırakılır)
    await db.delete(s.cashReportPhotos).where(eq(s.cashReportPhotos.photoId, id));
    await photos.releasePhoto(id, 30);
    // Kasa, yanıtı kaybolmuş isteği giden kutusundan aynı requestId ile yeniden gönderir
    const again = await post(KEY_M);
    assert.deepEqual([again.status, again.body?.ok, again.body?.photoId, again.body?.yeni, again.body?.durum, again.body?.var], [200, true, id, false, "kaldirildi", 0], JSON.stringify(again.body));
    assert.equal((await db.select().from(s.cashReportPhotos)).length, 0, "bağ geri gelmedi");
    assert.equal((await photoRows()).length, 1, "yeni kayıt açılmadı");
    assert.equal((await db.select().from(s.activityLog).where(eq(s.activityLog.action, KASA_ACTION))).length, 1, "İşlem geçmişine ikinci satır yazılmadı");
    assert.equal(afters.length, 1, "yeniden okuma kurulmadı");
    assert.equal(((await status(KEY_M)).body?.sinir as Body).kalan, 5, "günlük sınırdan ikinci kez düşmedi");
    assert.ok(logs.some((l) => /sonuc=same_kaldirildi/.test(l)));
    const [st] = await db.select().from(s.asilposDayEnds).where(and(eq(s.asilposDayEnds.date, DAY), eq(s.asilposDayEnds.branchId, "marina")));
    assert.ok(!st?.pendingPhotos.includes(id), "günün bekleyenlerine de konmadı");
  });

  test("farklı (şube, gün) anahtarlarıyla 6 eşzamanlı istek 5 bağlantılı havuzda kilitlenmeden biter (depo yazarken bağlantı tutulur)", async () => {
    // Marina'nın geçiş gününü 6 gün geri al: DAY-5 … DAY hepsi AsilPOS günü; her güne gün sonu (rapor yok: fotoğraf bekler)
    const days = Array.from({ length: 6 }, (_, i) => addDays(DAY, -i));
    const { putBranchSetting } = await import("../src/server/branch-settings");
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "marina", { secret: KEY_M, switchDay: days[5] }, "test"));
    (await import("../src/server/pos/tills")).forgetPosTills();
    try {
      for (const d of days) await push({ date: d, bank: false });
      // Depo yazması 5 istek aynı anda yazarken (havuzun 5 bağlantısı tutulurken) bırakılır, en geç 3 sn sonra:
      // işlem içinde havuzdan ikinci bağlantı isteyen bir kod (getDb()) bu durumda kalıcı olarak takılır
      let waiting = 0;
      let open!: () => void;
      const gate = new Promise<void>((resolve) => (open = resolve));
      const fallback = setTimeout(() => open(), 3_000);
      const inner = store;
      photos.__setPhotoDriverForTests({
        ...inner,
        async put(key, bytes, type, opts) {
          if (++waiting >= 5) open();
          await gate;
          return inner.put(key, bytes, type, opts);
        },
      });
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("eşzamanlı istekler 20 saniyede bitmedi (havuz kilitlendi)")), 20_000);
      });
      const all = await Promise.race([Promise.all(days.map((d, i) => post(KEY_M, { text: body({ date: d, requestId: `farkli-gun-000${i}` }) }))), timeout]).finally(() => {
        clearTimeout(timer);
        clearTimeout(fallback);
      });
      assert.ok(waiting >= 5, `depo yazmasında aynı anda ${waiting} istek`);
      for (const r of all) assert.deepEqual([r.status, r.body?.durum], [200, "bekliyor"], JSON.stringify(r.body));
      assert.equal((await photoRows()).length, 6);
      assert.equal(store.keys().length, 6);
    } finally {
      photos.__setPhotoDriverForTests(store);
      await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "marina", { secret: KEY_M, switchDay: DAY }, "test"));
      (await import("../src/server/pos/tills")).forgetPosTills();
    }
  });

  test("kilit içindeki bekleme süresi aşılırsa (55P03) 409 mesgul; işlem geri alınır, dosya silinir", async () => {
    await dayEnd();
    const other = otherConn();
    try {
      // Günün geç rapor kilidi başka bir işlemde: bağlama onu bekler, süre aşılır
      await other`select pg_advisory_lock(hashtext(${`kasa-gec:marina:${DAY}`}))`;
      const r = await postCore(KEY_M, { lockWaitMs: 300 });
      assert.deepEqual([r.status, r.body.error, r.headers?.["Retry-After"], r.log], [409, "mesgul", "5", "mesgul"]);
      assert.equal((await photoRows()).length, 0, "satır geri alındı");
      assert.deepEqual(store.keys(), [], "dosya silindi");
    } finally {
      await other.end();
    }
    assert.equal((await post(KEY_M)).status, 200, "kilit bırakılınca aynı requestId kaydedilir");
  });

  test("geri almada dosya, o yolda işlenmiş satır varsa silinmez (COMMIT gitti ama yanıtı kayboldu)", async () => {
    await dayEnd();
    // İşlem sunucuda işlenir, istemci bağlantı hatası alır (COMMIT'in yanıtı kayboldu)
    let first = true;
    const lossy = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "transaction") return Reflect.get(target, prop, receiver);
        return async (...args: Parameters<DB["transaction"]>) => {
          const out = await target.transaction(...args);
          if (first) {
            first = false;
            throw Object.assign(new Error("write CONNECTION_CLOSED"), { code: "CONNECTION_CLOSED" });
          }
          return out;
        };
      },
    });
    await assert.rejects(postCore(KEY_M, { db: lossy }), /CONNECTION_CLOSED/);
    const rows = await photoRows();
    assert.equal(rows.length, 1, "satır işlendi");
    assert.deepEqual(store.keys(), [rows[0].storageKey], "satırı olan dosya silinmedi");
    // Kasanın yeniden denemesi aynı kaydı bulur
    const again = await post(KEY_M);
    assert.deepEqual([again.status, again.body?.photoId, again.body?.yeni, again.body?.durum], [200, rows[0].id, false, "bagli"]);
  });

  test("sabah işi kasanın satırsız kalmış dosyalarını gönderim süresi bitince süpürür; satırı olanlara ve panelin yollarına dokunmaz", async () => {
    const old = addDays(businessDate(new Date()), -20);
    const recent = addDays(businessDate(new Date()), -3);
    const orphanOld = posFotoKey("marina", old, "supurulecek-0001", "image/jpeg");
    const orphanOldPng = posFotoKey("marina", old, "supurulecek-0001", "image/png");
    const ownedOld = posFotoKey("marina", old, "satiri-olan-0001", "image/png");
    const orphanRecent = posFotoKey("tuzla", recent, "henuz-erken-0001", "image/png");
    const panel = `kasa-okc/${old.slice(0, 4)}/${old.slice(5, 7)}/0b8f2c4e-1d2a-4c3b-9e8f-1a2b3c4d5e6f.png`;
    for (const k of [orphanOld, orphanOldPng, orphanRecent, panel]) await store.put(k, PNG, "image/png");
    await photos.savePhoto({ kind: "kasa-okc", bytes: PNG, contentType: "image/png", userId: null, byName: null, storageKey: ownedOld, expiresAt: null });
    const out = await photos.cleanupPhotos();
    assert.deepEqual(out, { deleted: 0, failed: 0, off: false, orphans: 2 });
    assert.deepEqual(store.keys().sort(), [orphanRecent, panel, ownedOld].sort());
  });

  test("günlük sınır başka yılın aynı gününü saymaz", async () => {
    await dayEnd();
    // Bir yıl önceki aynı gün (ayrıntı yılsız: "1 Aralık Salı: …") kasadan 6 fotoğraf
    const lastYear = new Date(Date.now() - 365 * 86_400_000);
    await db.insert(s.activityLog).values(
      Array.from({ length: 6 }, () => ({ at: lastYear, userName: "AsilPOS", action: "Gün sonu fotoğrafı AsilPOS'tan (AsilPOS günü)", detail: `${longDateTR(DAY)}: rapora bağlandı`, branchId: "marina" })),
    );
    assert.deepEqual((await status(KEY_M)).body?.sinir, { gunluk: 6, kalan: 6, bolum: 3 });
    assert.equal((await post(KEY_M)).status, 200);
  });

  test("eski kasa etkilenmez: bağlantı yanıtı fotoğraf alanı taşımaz", async () => {
    const u = new URL(URL_BAGLANTI);
    const res = await baglanti.GET(new Request(u.href, { headers: signedHeaders(KEY_M, "GET", u, "") }) as unknown as NextRequest);
    const b = (await res.json()) as Body;
    assert.equal(res.status, 200);
    assert.ok(!("foto" in b), "bağlantı yanıtına alan eklenmedi");
  });
});

const amt = (v: number | null) => ({ text: v === null ? null : String(v), value: v, confidence: "high" });
/** Pavo'nun detaylı Z'sinin okunuşu (KasaOkcRaw): batch 0001 ve Z rakamları (tests/gun-sonu-foto-db.test.ts ile aynı) */
function detailed() {
  return {
    documentType: "z_report",
    fiscalMarks: { mfLogo: false, ekuNo: false, cumulativeLines: false, vatBlock: false },
    readable: true,
    title: "Z RAPORU",
    date: DAY,
    time: "23:58",
    dateConfidence: "high",
    zNo: { text: "0011", value: 11, confidence: "high" },
    receiptCount: { text: null, value: null, confidence: "high" },
    dailyTotal: amt(5_215),
    dailyTotalLabel: "TOPLAM",
    kdvGroups: [{ rate: 10, total: amt(5_215), vat: amt(474.09), base: null }],
    totalVat: amt(474.09),
    payments: [
      { label: "NAKİT", count: null, amount: amt(1_055), kind: "cash" },
      { label: "KREDİ KARTI", count: null, amount: amt(4_160), kind: "card" },
    ],
    outside: [],
    voids: amt(null),
    discounts: amt(null),
    cumulativeTotal: amt(null),
    cumulativeVat: amt(null),
    batches: [{ bank: "Garanti BBVA", batchNo: "0001", date: DAY, salesTotal: amt(4_160), refundTotal: amt(null), netTotal: amt(4_160), transactionCount: null }],
    issues: [],
  };
}
