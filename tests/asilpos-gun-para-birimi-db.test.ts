// Gün yükünde para birimi (KP-8'in panel payı; AsilPOS deposu docs/09-KENYA-PERAKENDE.md §5.1 P2; docs/ASILPOS.md › Para
// birimi), gerçek Postgres'te:
// - alansız yük TRY şubesinde 200 alır; yanıt, saklanan gün ve gün özeti bu işten öncekiyle bayt bayt aynı (yanıt metni ve
//   özet sabit: aynı test para-altin-testleri dalının kodunda da geçer); `currency: "TRY"` aynı kaydı üretir (sürüm
//   geçmişindeki gövde yalnız alanı fazladan taşır);
// - kabul kapısı (P12'den beri şube açılabilen birimler): KES şubesine kesirsiz KES yükü 200 ve yazılır; alansız ya da
//   TRY yük 409 currency_mismatch (P12'den önce 503); tanınmayan kod (USD) her şubede 503 currency_not_ready
//   (Retry-After 3600); kesirsiz birimde küsuratlı tutar 400 `{ error: "invalid", field }` (alanın yolu);
// - önceki gün iadelerinin (mağaza kasası) küsuratlı nakdi de KES şubesinde 400; tam şilinli iade iki ondalıklı KDV'siyle
//   geçer; TRY şubesinin kuruşlu iadesi bugünkü gibi 200;
// - TRY şubesine KES yükü 409 currency_mismatch;
// - biçimi bozuk kod ("try", "TRYX") 400 `{ error: "invalid", field: "currency" }`;
// - retlerde hiçbir tabloya satır yazılmaz (gün, sürüm geçmişi, satış satırı, stok, Kasadan çıkanlar, denetim kaydı,
//   bildirim): alım çekirdeği hiçbir şey yazmaz; uçtan 503 de hiçbir şey yazmaz, 409 yalnız durum satırını (Ayarlar › AsilPOS
//   kartı; öteki 409'lar gibi) günceller;
// - mobil ödemeli yük kabul edilir, `kind: "mobil"` saklanır, özet değişmez.
//
// KES şubesi satırı doğrudan yazılır (fikstür; şube açılışı başka testin işi). Test kendi geçici veritabanını açar, sonunda
// siler.
// PARA_BIRIMI_GUN_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://ci:ci@localhost:5432/test npm run test:db -- tests/asilpos-gun-para-birimi-db.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { signedHeaders } from "../src/lib/karaoke/signature";
import { dayHash } from "../src/lib/asilpos/gun-sonu";
import { KESIR_NEDENI, parseAsilposState, rejectionBells, rejectionText } from "../src/lib/asilpos/status";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.PARA_BIRIMI_GUN_TEST_DATABASE_URL;
const DB_NAME = `lm_para_birimi_gun_${process.pid}`;
// Uydurma anahtarlar; gerçek değil
const KEY_M = "marina-kasasi-uydurma-anahtar-0123456789-abcdefgh";
const KEY_N = "nairobi-kasasi-uydurma-anahtar-0123456789-abcde";
const GUN = new URL("https://ladmin.ornek.invalid/api/pos/gun");
/** Altın gövdenin günü 2026-10-26; testin "şimdi"si ondan sonra */
const NOW = new Date("2026-12-09T12:00:00+03:00");
const GOLDEN = readFileSync(join(__dirname, "fixtures/asilpos-gun.golden.json"), "utf8");
const DATE = "2026-10-26";
/**
 * Bu işten ÖNCEKİ kodla (para-altin-testleri dalının ucu, 11a87b4) ölçülen değerler; ilk test o kodda da geçer. Alım
 * çekirdeğinin ve ucun yanıt metni, saklanan günün özeti (dayHash, gün sonu işinin kullandığı: jsonb'nin anahtar sırasıyla)
 * ve saklanan rakam alanlarının SHA-256'sının ilk 16 hanesi
 */
const RECEIVE_TEXT =
  '{"ok":true,"date":"2026-10-26","lines":16,"matched":1,"unmatched":["ALTERNATIF SÜT","LATTE MEDIUM","SYRUP","AMERİCANO LARGE","CAPPUCCİNO MEDIUM","ÇAY MEDIUM","ESPRESSO LARGE","EXTRA SHOT","FİLTRE KAHVE MEDIUM","LATTE LARGE","SAN SEBASTİAN","SU","TİRAMİSU","TÜRK KAHVESİ MEDIUM","YENİLEBİLİR BARDAK"]}';
const ROUTE_TEXT =
  '{"ok":true,"date":"2026-10-26","lines":16,"matched":1,"unmatched":["ALTERNATIF SÜT","LATTE MEDIUM","SYRUP","AMERİCANO LARGE","CAPPUCCİNO MEDIUM","ÇAY MEDIUM","ESPRESSO LARGE","EXTRA SHOT","FİLTRE KAHVE MEDIUM","LATTE LARGE","SAN SEBASTİAN","SU","TİRAMİSU","TÜRK KAHVESİ MEDIUM","YENİLEBİLİR BARDAK"],"counted":false,"switchDay":null,"nextOpening":null}';
const STORED_HASH = "a4db0a30";
const STORED_SHA16 = "514d3f846926bcd7";

describe("gün yükünde para birimi, veritabanında", { skip: !SERVER_URL && "PARA_BIRIMI_GUN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let ingest: typeof import("../src/server/asilpos/ingest");
  let route: typeof import("../src/app/api/pos/gun/route");

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "para-birimi-gun-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const b of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...b, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    // Kenya şubesi: açılış kapısı eylemi reddeder, satır doğrudan (kapı açılınca olacak olan)
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en" });
    ingest = await import("../src/server/asilpos/ingest");
    route = await import("../src/app/api/pos/gun/route");
    const settings = await import("../src/server/branch-settings");
    await db.transaction(async (tx) => {
      await settings.putBranchSetting(tx, ASILPOS_GROUP, "marina", { secret: KEY_M }, "test");
      await settings.putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { secret: KEY_N }, "test");
    });
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Altın gövde, alanlar değiştirilmiş (undefined: alan silinir) */
  const body = (o: Record<string, unknown> = {}) => {
    const b = { ...(JSON.parse(GOLDEN) as Record<string, unknown>), ...o };
    for (const [k, v] of Object.entries(o)) if (v === undefined) delete b[k];
    return JSON.stringify(b);
  };
  /** Kenya kasasının gövdesi: şube kimliği nairobi (altın gövdeninki marina; yoksa wrong_branch) */
  const kb = (o: Record<string, unknown> = {}) => body({ sube: "nairobi", ...o });
  const keyOf = (branchId: string) => (branchId === "nairobi" ? KEY_N : KEY_M);
  /** Alım çekirdeği (uçla aynı denetim; durum satırı yok) */
  const receive = (branchId: string, raw: string, now = NOW) => {
    const h = signedHeaders(keyOf(branchId), "POST", GUN, raw, now.getTime());
    return ingest.receivePosDay(db, { branchId, secret: keyOf(branchId), url: GUN, body: raw, timestamp: h["x-laf-timestamp"], signature: h["x-laf-signature"] }, now);
  };
  /** Uç: imzalı istek, yanıtın metni ve başlıkları */
  const post = async (branchId: string, raw: string) => {
    const h = signedHeaders(keyOf(branchId), "POST", GUN, raw, Date.now());
    const saved = [console.info, console.warn];
    console.info = () => {};
    console.warn = () => {};
    try {
      const res = await route.POST(new Request(GUN.href, { method: "POST", headers: { ...h, "content-type": "application/json", "content-length": String(Buffer.byteLength(raw)) }, body: raw }) as unknown as NextRequest);
      return { status: res.status, text: await res.text(), retryAfter: res.headers.get("retry-after"), cache: res.headers.get("cache-control") };
    } finally {
      [console.info, console.warn] = saved;
    }
  };
  /** Bütün tabloların satır sayısı (retlerde hiçbiri değişmez) */
  const counts = async () => {
    const tables = (await db.execute<{ t: string }>(sql`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`)).map((r) => r.t);
    const out: Record<string, number> = {};
    for (const t of tables) out[t] = Number((await db.execute<{ n: string }>(sql`select count(*)::text as n from ${sql.identifier(t)}`))[0].n);
    return out;
  };
  const stateRows = () => db.select({ key: s.integrationState.key, value: s.integrationState.value }).from(s.integrationState).orderBy(asc(s.integrationState.key));
  const reportOf = async (branchId: string) => (await db.select().from(s.posDayReports).where(and(eq(s.posDayReports.date, DATE), eq(s.posDayReports.branchId, branchId))))[0];
  const salesOf = (branchId: string) =>
    db
      .select()
      .from(s.posDailySales)
      .where(and(eq(s.posDailySales.date, DATE), eq(s.posDailySales.branchId, branchId)))
      .orderBy(asc(s.posDailySales.posName));
  /** Satırın sütunları kimliği (serial) olmadan: yeniden yazılan satır yeni kimlik alır */
  const kimliksiz = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "id"));
  const revisionsOf = (branchId: string) =>
    db
      .select({ body: s.posDayRevisions.body })
      .from(s.posDayRevisions)
      .where(and(eq(s.posDayRevisions.date, DATE), eq(s.posDayRevisions.branchId, branchId)))
      .orderBy(asc(s.posDayRevisions.id));

  test("alansız yük TRY şubesinde 200: yanıt metni, saklanan gün ve gün özeti bugünküyle aynı (sabit)", async () => {
    const r = await receive("marina", GOLDEN);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.headers, undefined, "200'de ek başlık yok");
    assert.equal(JSON.stringify(r.body), RECEIVE_TEXT);
    const rep = await reportOf("marina");
    assert.ok(rep, "gün yazıldı");
    // Gün sonu işi özeti saklanan satırdan alır (src/server/asilpos/gun-sonu.ts): jsonb'nin anahtar sırasıyla
    assert.equal(dayHash(rep), STORED_HASH);
    assert.equal(createHash("sha256").update(JSON.stringify([rep.z, rep.payments, rep.ikram, rep.okc, rep.collections])).digest("hex").slice(0, 16), STORED_SHA16);
    const [rev] = await revisionsOf("marina");
    assert.ok(rev && !("currency" in (rev.body as Record<string, unknown>)), "sürüm geçmişine alan uydurulmaz");
    // Uç: durum satırının eklediği alanlarla yanıtın baytı
    const u = await post("marina", GOLDEN);
    assert.deepEqual([u.status, u.retryAfter, u.cache], [200, null, "no-store"]);
    assert.equal(u.text, ROUTE_TEXT);
  });

  test("currency TRY alansız yükle aynı kaydı üretir: aynı yanıt, aynı gün, aynı satırlar; sürüm geçmişi alanı saklar", async () => {
    // Önce alansız (aynı an): karşılaştırılan kayıt aynı geliş anıyla
    assert.equal((await receive("marina", GOLDEN)).status, 200);
    const rep = await reportOf("marina");
    const satirlar = (await salesOf("marina")).map(kimliksiz);
    const revsOnce = await revisionsOf("marina");
    const tr = await receive("marina", body({ currency: "TRY" }));
    assert.equal(tr.status, 200);
    assert.equal(JSON.stringify(tr.body), RECEIVE_TEXT);
    assert.deepEqual(await reportOf("marina"), rep);
    assert.equal(dayHash(await reportOf("marina")), STORED_HASH);
    assert.deepEqual((await salesOf("marina")).map(kimliksiz), satirlar, "satırlar yeniden yazıldı, kimlik dışında aynı");
    const revs = await revisionsOf("marina");
    assert.equal(revs.length, revsOnce.length + 1);
    const { currency, ...trsiz } = revs.at(-1)!.body as Record<string, unknown>;
    assert.equal(currency, "TRY", "gönderilen alan sürüm geçmişinde saklanır");
    assert.deepEqual(trsiz, revsOnce.at(-1)!.body);
  });

  test("P12 kapı açık: KES şubesine alansız ya da TRY yük 409, USD 503, küsuratlı KES tutarı 400 (hiçbir şey yazılmaz); kesirsiz KES yükü 200", async () => {
    const once = await counts();
    const marina = await reportOf("marina");
    const mismatch = { status: 409, body: { error: "currency_mismatch", currency: "TRY", expected: "KES" } };
    const notReady = (currency: string) => ({ status: 503, body: { error: "currency_not_ready", currency }, headers: { "Retry-After": "3600" } });
    assert.deepEqual(await receive("nairobi", kb()), mismatch, "alansız yük TRY sayılır: 409 (P12'den önce kapı önce gelirdi, 503)");
    assert.deepEqual(await receive("nairobi", kb({ currency: "TRY" })), mismatch);
    assert.deepEqual(await receive("nairobi", kb({ currency: "USD" })), notReady("USD"), "tanınmayan kod her şubede 503");
    assert.deepEqual(await receive("marina", body({ currency: "USD" })), notReady("USD"));
    // Kesirsiz birimde küsurat: altın gövdenin 175,5'lik satır cirosu sessizce yuvarlanmaz
    // Nedeni (kesir) ve şubenin para birimi yalnız durum kaydına gider (`kayit`; kasaya giden gövde aynı, son testte uçtan)
    assert.deepEqual(await receive("nairobi", kb({ currency: "KES" })), { status: 400, body: { error: "invalid", field: "lines.6.revenue" }, kayit: { reason: KESIR_NEDENI, expected: "KES" } });
    assert.deepEqual(await counts(), once, "alım çekirdeği hiçbir tabloya yazmadı");
    // Uç: 503'te Retry-After başlığı ve no-store; durum satırı dahil hiçbir şey yazılmaz
    const durum = await stateRows();
    for (const [sube, raw] of [
      ["nairobi", kb({ currency: "USD" })],
      ["marina", body({ currency: "USD" })],
    ] as const) {
      const r = await post(sube, raw);
      assert.deepEqual([r.status, r.text, r.retryAfter, r.cache], [503, JSON.stringify({ error: "currency_not_ready", currency: "USD" }), "3600", "no-store"], sube);
    }
    assert.deepEqual(await counts(), once, "uçtan 503 hiçbir tabloya yazmadı");
    assert.deepEqual(await stateRows(), durum, "durum satırı da değişmedi");
    assert.equal(await reportOf("nairobi"), undefined);
    // Kesirsiz tutarlı Kenya günü yazılır
    const g = JSON.parse(GOLDEN) as { lines: { revenue: number }[] };
    const ok = await receive("nairobi", kb({ currency: "KES", lines: g.lines.map((l) => ({ ...l, revenue: Math.round(l.revenue) })) }));
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const rep = await reportOf("nairobi");
    assert.ok(rep, "Kenya'nın günü yazıldı");
    assert.equal((rep.z as { zTotal: number }).zTotal, 3544);
    assert.deepEqual(await reportOf("marina"), marina, "Marina'nın günü değişmedi");
  });

  test("TRY şubesine KES yükü 409 currency_mismatch; hiçbir şey yazılmaz (uçta yalnız durum satırı)", async () => {
    const once = await counts();
    const rep = await reportOf("marina");
    const mismatch = { status: 409, body: { error: "currency_mismatch", currency: "KES", expected: "TRY" } };
    assert.deepEqual(await receive("marina", body({ currency: "KES" })), mismatch);
    assert.deepEqual(await counts(), once, "alım çekirdeği hiçbir tabloya yazmadı");
    const r = await post("marina", body({ currency: "KES" }));
    assert.deepEqual([r.status, r.text, r.retryAfter], [409, JSON.stringify(mismatch.body), null]);
    const sonra = await counts();
    for (const t of Object.keys(once)) if (t !== "integration_state") assert.equal(sonra[t], once[t], t);
    assert.deepEqual(await reportOf("marina"), rep, "Marina'nın günü değişmedi");
    // Durum satırı: kartta günün reti para birimleriyle
    const rows = await stateRows();
    const rejection = rows.map((x) => (x.value as { rejections?: Record<string, Record<string, unknown>> }).rejections?.[DATE]).find(Boolean);
    assert.ok(rejection, "kartta günün reti var");
    assert.deepEqual([rejection.status, rejection.error, rejection.currency, rejection.expected], [409, "currency_mismatch", "KES", "TRY"]);
  });

  test("biçimi bozuk kod 400 (alan currency); hiçbir şey yazılmaz", async () => {
    const once = await counts();
    for (const currency of ["try", "TRYX"]) {
      assert.deepEqual(await receive("marina", body({ currency })), { status: 400, body: { error: "invalid", field: "currency" } }, currency);
      assert.deepEqual(await receive("nairobi", kb({ currency })), { status: 400, body: { error: "invalid", field: "currency" } }, `nairobi ${currency}`);
    }
    assert.deepEqual(await counts(), once);
  });

  test("mobil ödemeli yük kabul edilir: kind mobil saklanır, gün özeti değişmez", async () => {
    const b = JSON.parse(GOLDEN) as { payments: Record<string, unknown>[] };
    b.payments = b.payments.map((p, i) => (i === 1 ? { ...p, name: "M-Pesa", kind: "mobil" } : p));
    const sade = JSON.parse(GOLDEN) as { payments: Record<string, unknown>[] };
    sade.payments = sade.payments.map((p, i) => (i === 1 ? { ...p, name: "M-Pesa" } : p));
    const r = await receive("marina", JSON.stringify(b));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const rep = await reportOf("marina");
    assert.equal((rep.payments as { kind?: string }[])[1].kind, "mobil");
    assert.equal((rep.payments as { zField: string }[])[1].zField, "other");
    const mobilHash = dayHash(rep);
    assert.equal((await receive("marina", JSON.stringify(sade))).status, 200);
    assert.equal(dayHash(await reportOf("marina")), mobilHash, "cins özete girmez");
    // Altın gövdeye dönüş: Türkiye'nin özeti
    assert.equal((await receive("marina", GOLDEN)).status, 200);
    assert.equal(dayHash(await reportOf("marina")), STORED_HASH);
  });

  test("önceki gün iadeleri: KES şubesinde küsuratlı nakit iade 400 (alan iadeler.cash), hiçbir şey yazılmaz; tam şilinli iade iki ondalıklı KDV'siyle 200; TRY şubesinin kuruşlu iadesi 200", async () => {
    const g = JSON.parse(GOLDEN) as { lines: { revenue: number }[] };
    const lines = g.lines.map((l) => ({ ...l, revenue: Math.round(l.revenue) }));
    // Kendi içinde tutan blok (Σ yol = toplam, nakit = nakit yol, Σ belge = toplam): tutarsız blok zaten yalnız kendisi düşerdi
    const iade = (nakit: number, kart: number) => ({
      count: 1,
      total: nakit + kart,
      cash: nakit,
      payments: [
        { name: "Nakit", zField: "cash", kind: "nakit", channel: null, count: 1, amount: nakit },
        { name: "Kart", zField: "card", kind: "kart", channel: null, count: 1, amount: kart },
      ],
      vat: [{ rate: 16, base: 862.07, vat: 137.93 }],
      docs: [{ no: "R-000001", at: "2026-10-26T10:15:00.000Z", originalDate: "2026-10-23", originalZNo: 41, reason: "beden", late: false, total: nakit + kart, lines: [{ name: "Yastık", qty: 1, amount: nakit + kart, restock: true }] }],
    });
    const once = await counts();
    const onceki = await reportOf("nairobi");
    assert.deepEqual(await receive("nairobi", kb({ currency: "KES", lines, iadeler: iade(400.5, 599.5) })), { status: 400, body: { error: "invalid", field: "iadeler.cash" }, kayit: { reason: KESIR_NEDENI, expected: "KES" } });
    assert.deepEqual(await counts(), once, "hiçbir tabloya yazılmadı");
    assert.deepEqual(await reportOf("nairobi"), onceki);
    const tam = await receive("nairobi", kb({ currency: "KES", lines, iadeler: iade(400, 600) }));
    assert.equal(tam.status, 200, JSON.stringify(tam.body));
    const { cash, vat } = (await reportOf("nairobi")).iadeler as { cash: number; vat: { base: number }[] };
    assert.deepEqual([cash, vat[0].base], [400, 862.07]);
    const tr = await receive("marina", body({ iadeler: iade(112.3, 137.7) }));
    assert.equal(tr.status, 200, JSON.stringify(tr.body));
    assert.equal(((await reportOf("marina")).iadeler as { cash: number }).cash, 112.3);
    // Marina'nın günü altın gövdeye döner (sonraki testler onu okur)
    assert.equal((await receive("marina", GOLDEN)).status, 200);
    assert.equal(dayHash(await reportOf("marina")), STORED_HASH);
  });

  // Son test: Nairobi'nin durum satırına ret yazar (öncekiler `rejections[DATE]`'i satırlar arasında arar)
  test("küsurat reti (P12 artığı): uçtan kasaya giden gövde aynı; durum kaydı nedeni ve şubenin para birimini taşır, kart ve zil küsuratı söyler", async () => {
    const r = await post("nairobi", kb({ currency: "KES" }));
    assert.deepEqual([r.status, r.text], [400, JSON.stringify({ error: "invalid", field: "lines.6.revenue" })], "kasa sözleşmesi aynı: ek alan yok");
    const row = (await stateRows()).find((x) => (x.value as { rejections?: Record<string, { expected?: string }> }).rejections?.[DATE]?.expected === "KES");
    assert.ok(row, "Nairobi'nin durum satırında günün reti var");
    const e = parseAsilposState(row.value).rejections[DATE];
    assert.deepEqual([e.status, e.error, e.field, e.reason, e.expected], [400, "invalid", "lines.6.revenue", KESIR_NEDENI, "KES"]);
    const metin = rejectionText(e, "2026-12-09");
    assert.match(metin, /^Gün sonunda küsuratlı tutar var \(26\sEkim\): ilk alan lines\.6\.revenue\. Şubenin para birimi \(Kenya şilini\) kesirsiz, tutarlar tam sayı olmalı; hiçbir şey yazılmadı\./);
    assert.doesNotMatch(metin, /sözleşmeye uymadı|sürümü panelle uyumlu/, "sürüm uyuşmazlığı sanılmaz");
    const [zil] = rejectionBells({ rejections: { [DATE]: e }, switchDay: "2026-10-01", received: {}, branchName: "Nairobi", today: "2026-12-09", now: new Date(e.at) });
    assert.equal(zil?.title, "Nairobi gün sonu alınamadı: küsuratlı tutar");
    assert.match(zil?.body ?? "", /lines\.6\.revenue küsuratlı; Kenya şilini kesirsiz/);
  });
});
