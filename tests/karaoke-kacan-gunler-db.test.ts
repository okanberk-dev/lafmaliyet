// Panel günlerce kapalı kaldıktan sonra karaoke eşitlemesi (docs/KARAOKE.md › Çekilen günler), gerçek Postgres'te ve sitenin
// sahte ucuyla: kaçan günlerin rezervasyonları gelir (geçmiştekiler zil çalmadan, gelecekteki her yeni rezervasyon gibi),
// kesintide sitede silinen kalkar, iptal ve iade işlenir, "Gelmedi" işareti ve sayaç durur; pencerenin dışındaki satıra
// dokunulmaz. Olağan günde siteye giden istek bugünkünün aynısıdır.
//
// SUBE_TEST_DATABASE_URL verilmezse atlanır. Test kendi geçici veritabanını açar, göçleri uygular, sonunda siler.
// Çalıştırma: SUBE_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/karaoke-kacan-gunler-db.test.ts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { SiteReservation } from "../src/lib/karaoke/session";
import { addDays, todayTR } from "../src/lib/reminders";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.SUBE_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const DB_NAME = `laffogato_karaoke_kacan_${process.pid}`;
const SITE = "http://site.test";

describe("karaoke: kesintide kaçan günler", { skip: !SERVER_URL && "SUBE_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let sync: typeof import("../src/server/karaoke/sync");
  let history: typeof import("../src/server/karaoke/history");
  const realFetch = globalThis.fetch;
  /** Site: bütün rezervasyonları; uç istenen aralıktakileri verir */
  let sitede: SiteReservation[] = [];
  let durum = 200;
  let enErken: string | null = null;
  /** Site bu kadar istekten sonra düşer */
  let enCok = Infinity;
  const istekler: { from: string; to: string }[] = [];
  let bildirim = 0;

  const bugun = () => todayTR();
  const gun = (n: number) => addDays(bugun(), n);
  /** `n` gün sonrasında (eksi: önce) 14:00–16:00 rezervasyon */
  const rez = (id: string, n: number, over: Partial<SiteReservation> = {}): SiteReservation => ({
    id,
    date: gun(n),
    startHour: 14,
    hours: 2,
    startsAt: `${gun(n)}T11:00:00.000Z`,
    endsAt: `${gun(n)}T13:00:00.000Z`,
    guests: 4,
    status: "confirmed",
    paymentStatus: "none",
    firstName: "Deniz",
    note: "",
    totalMinor: 120_000,
    channel: "web",
    createdAt: `${gun(n - 1)}T09:00:00.000Z`,
    updatedAt: `${gun(n - 1)}T09:00:00.000Z`,
    ...over,
  });
  const sonBasarili = (gunOnce: number | null) =>
    db
      .insert(s.integrationState)
      .values({ key: "karaoke_sync", value: gunOnce === null ? {} : { lastOkAt: `${gun(-gunOnce)}T09:00:00.000Z`, lastTryAt: null, lastError: null, lastPingAt: null, lastSiteNow: null, count: 0 } })
      .onConflictDoUpdate({ target: s.integrationState.key, set: { value: { lastOkAt: gunOnce === null ? null : `${gun(-gunOnce)}T09:00:00.000Z` } } });
  const satirlar = async () => (await db.select().from(s.karaokeSessions).orderBy(s.karaokeSessions.date, s.karaokeSessions.externalId)).map((r) => r.externalId);
  const satir = async (id: string) => (await db.select().from(s.karaokeSessions).where(eq(s.karaokeSessions.externalId, id)))[0];

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "karaoke-kacan-testi-icin-en-az-otuz-iki-karakterlik-anahtar", KARAOKE_SYNC_SECRET: "karaoke-kacan-test-anahtari-gercek-degil-01", LAFFOGATO_URL: SITE });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (u.origin !== SITE) return realFetch(input, init);
      const from = u.searchParams.get("from")!;
      const to = u.searchParams.get("to")!;
      istekler.push({ from, to });
      if (durum !== 200 || istekler.length > enCok) return new Response(JSON.stringify({ error: "unavailable" }), { status: durum === 200 ? 503 : durum });
      const bas = enErken && enErken > from ? enErken : from;
      const body = { now: new Date().toISOString(), from: bas, to, complete: true, reservations: sitede.filter((r) => r.date >= bas && r.date <= to) };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub(require.resolve("../src/server/push/send"), {
      sendPush: async () => {
        bildirim++;
        return { sent: 1, failed: 0, removed: 0 };
      },
    });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    sync = await import("../src/server/karaoke/sync");
    history = await import("../src/server/karaoke/history");
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.delete(s.karaokeSessions);
    await db.delete(s.integrationState);
    sitede = [];
    istekler.length = 0;
    durum = 200;
    enErken = null;
    enCok = Infinity;
    bildirim = 0;
  });

  test("beş gün kapalı kaldı: kaçan günlerin rezervasyonları gelir, geçmiştekiler zil çalmaz; sitede silinen kalkar", async () => {
    // Kesintiden önce bilinenler
    sitede = [rez("eski-a", -5), rez("eski-b", -4), rez("ileri-c", 3), rez("cok-eski", -9)];
    await sonBasarili(null);
    await db.insert(s.karaokeSessions).values(
      sitede.map((r) => ({ externalId: r.id, source: "site" as const, date: r.date, startsAt: new Date(r.startsAt), endsAt: new Date(r.endsAt), guests: 4, customerName: "Deniz", status: "confirmed" as const, paymentStatus: "none" as const, totalMinor: 120_000, channel: "web" })),
    );
    await sonBasarili(5);
    // Kesintide: iki gün önceki ve ileri günün yeni rezervasyonu; dört gün önceki silindi; pencereden eski kayıt sitede yok
    sitede = [rez("eski-a", -5), rez("yeni-d", -2), rez("ileri-c", 3), rez("yeni-e", 6)];
    const r = await sync.syncKaraoke("screen");
    assert.deepEqual(istekler, [{ from: gun(-6), to: gun(89) }]);
    assert.deepEqual({ ...r, updated: 0 }, { status: "ok", created: 2, updated: 0, removed: 1, events: 1, skipped: 0 });
    assert.deepEqual(await satirlar(), ["cok-eski", "eski-a", "yeni-d", "ileri-c", "yeni-e"], "sitede silinen kalktı; pencereden eskisi durur");
    assert.equal((await satir("yeni-d")).lastEvent, null, "geçmişteki sessiz");
    assert.equal((await satir("yeni-e")).lastEvent, "created", "gelecekteki her yeni rezervasyon gibi");
    assert.equal(bildirim, 1);
    // İkinci çekme: pencere olağan, hiçbir şey değişmez
    const ikinci = await sync.syncKaraoke("screen");
    assert.deepEqual(istekler[1], { from: gun(-1), to: gun(89) });
    assert.deepEqual(ikinci, { status: "ok", created: 0, updated: 0, removed: 0, events: 0, skipped: 0 });
    assert.equal(bildirim, 1);
  });

  test("'Gelmedi' ve sayaç: kesinti günündeki işaret durur; sitede iptal edilmişse iptal işlenir, zil çalmaz; saati değişende işaret kalkar", async () => {
    const satirOf = (r: SiteReservation) => ({
      externalId: r.id, source: "site" as const, date: r.date, startsAt: new Date(r.startsAt), endsAt: new Date(r.endsAt), guests: 4, customerName: "Deniz", status: "confirmed" as const, paymentStatus: "none" as const, totalMinor: 120_000, channel: "web",
      bookedAt: new Date(r.createdAt!), extraMinutes: 15, noShowAt: new Date(`${r.date}T11:20:00.000Z`), noShowBy: null,
    });
    const [a, b, c] = [rez("gelmedi-a", -4), rez("gelmedi-b", -4), rez("gelmedi-c", -4)];
    await db.insert(s.karaokeSessions).values([satirOf(a), satirOf(b), satirOf(c)]);
    await sonBasarili(4);
    sitede = [a, { ...b, status: "cancelled", updatedAt: `${gun(-3)}T09:00:00.000Z` }, { ...c, startsAt: `${gun(-4)}T12:00:00.000Z`, endsAt: `${gun(-4)}T14:00:00.000Z`, startHour: 15 }];
    await sync.syncKaraoke("screen");
    const [sa, sb, sc] = [await satir("gelmedi-a"), await satir("gelmedi-b"), await satir("gelmedi-c")];
    assert.deepEqual([sa.noShowAt?.toISOString(), sa.extraMinutes, sa.status], [`${gun(-4)}T11:20:00.000Z`, 15, "confirmed"]);
    assert.deepEqual([sb.noShowAt?.toISOString(), sb.status], [`${gun(-4)}T11:20:00.000Z`, "cancelled"]);
    assert.equal(sc.noShowAt, null, "eski saatin işareti");
    assert.equal(bildirim, 0);
  });

  test("site istenenden dar aralık yanıtlarsa aralığın dışındaki satır silinmez", async () => {
    const eski = rez("dar-a", -4);
    await db.insert(s.karaokeSessions).values({ externalId: eski.id, source: "site", date: eski.date, startsAt: new Date(eski.startsAt), endsAt: new Date(eski.endsAt), status: "confirmed", paymentStatus: "none" });
    await sonBasarili(5);
    enErken = gun(-2);
    const r = await sync.syncKaraoke("screen");
    assert.equal(r.status === "ok" && r.removed, 0);
    assert.deepEqual(await satirlar(), ["dar-a"]);
  });

  test("başarısız çekme son başarılı eşitlemeyi değiştirmez: sonraki çekme yine kaçan günlerden başlar", async () => {
    await sonBasarili(5);
    durum = 503;
    assert.equal((await sync.syncKaraoke("screen")).status, "error");
    durum = 200;
    sitede = [rez("sonra-a", -3)];
    await sync.syncKaraoke("screen");
    assert.deepEqual(istekler.map((i) => i.from), [gun(-6), gun(-6)]);
    assert.deepEqual(await satirlar(), ["sonra-a"]);
  });

  test("altmış günü aşan kesinti: eksik günler kaydedilir ve durur; geçmiş siteden alınınca kalkar, yarım kalan almada kalkmaz", async () => {
    const eksik = async () => (await sync.readSyncState()).eksikGunler;
    await sonBasarili(5);
    await sync.syncKaraoke("screen");
    assert.equal(await eksik(), null, "beş günlük kesintinin bütün günleri çekildi");
    await sonBasarili(100);
    sitede = [rez("kacan", -80), rez("yeni", -10)];
    await sync.syncKaraoke("screen");
    assert.deepEqual(await satirlar(), ["yeni"]);
    assert.deepEqual(await eksik(), { from: gun(-101), to: gun(-61) });
    await sync.syncKaraoke("screen");
    assert.deepEqual(await eksik(), { from: gun(-101), to: gun(-61) }, "sonraki eşitleme satırı silmez");
    // Site yarıda düştü: eksik durur
    durum = 503;
    assert.equal((await history.importKaraokeHistory({ deadline: Date.now() + 45_000 })).status, "error");
    assert.deepEqual(await eksik(), { from: gun(-101), to: gun(-61) });
    durum = 200;
    // Kesintiden önce yarım kalmış alma ("Devam et") eski son güne kadar okur: eksik günler hâlâ alınmadı
    const eskiAy = gun(-150).slice(0, 7);
    await db.insert(s.integrationState).values({ key: "karaoke_history", value: { months: { [eskiAy]: { count: 0, at: `${gun(-140)}T09:00:00.000Z` } }, through: gun(-142), lastRunAt: null, lastError: null } }).onConflictDoUpdate({ target: s.integrationState.key, set: { value: { months: { [eskiAy]: { count: 0, at: `${gun(-140)}T09:00:00.000Z` } }, through: gun(-142), lastRunAt: null, lastError: null } } });
    assert.equal((await history.importKaraokeHistory({ deadline: Date.now() + 45_000 })).status, "ok");
    assert.deepEqual(await eksik(), { from: gun(-101), to: gun(-61) });
    assert.deepEqual(await satirlar(), ["yeni"]);
    // "Yeniden al": bugünden iki gün öncesine kadar bütün aylar
    assert.equal((await history.importKaraokeHistory({ deadline: Date.now() + 45_000 })).status, "ok");
    assert.deepEqual(await satirlar(), ["kacan", "yeni"]);
    assert.equal(await eksik(), null);
  });

  test("geçmiş kesintiden önce alınmışsa: eksik günlerin ayları yeniden okunur; yarıda kalıp sürdürülen alma onları atlayıp uyarıyı kaldırmaz", async () => {
    const eksik = async () => (await sync.readSyncState()).eksikGunler;
    // Kesinti 130 gün önce başladı; o güne kadarki bütün aylar alınmıştı (kesintinin başladığı ay o günkü hâliyle)
    const aylar: Record<string, { count: number; at: string }> = {};
    for (let n = 131; gun(-n).slice(0, 7) >= "2026-01"; n++) aylar[gun(-n).slice(0, 7)] = { count: 0, at: `${gun(-130)}T09:00:00.000Z` };
    await db.insert(s.integrationState).values({ key: "karaoke_history", value: { months: aylar, through: gun(-131), lastRunAt: null, lastError: null } });
    await sonBasarili(130);
    sitede = [rez("ilk-gun", -131), rez("orta", -90)];
    await sync.syncKaraoke("screen");
    assert.deepEqual([await eksik(), await satirlar()], [{ from: gun(-131), to: gun(-61) }, []]);
    // İlk almada site bir aydan sonra düştü, sonra "Devam et"
    enCok = istekler.length + 1;
    assert.equal((await history.importKaraokeHistory({ deadline: Date.now() + 45_000 })).status, "error");
    assert.ok(await eksik());
    enCok = Infinity;
    assert.equal((await history.importKaraokeHistory({ deadline: Date.now() + 45_000 })).status, "ok");
    assert.deepEqual(await satirlar(), ["ilk-gun", "orta"]);
    assert.equal(await eksik(), null);
  });

  test("alma sürerken eşitleme yeni eksik günler yazarsa: önceden okunmuş aylar yüzünden uyarı kalkmaz", async () => {
    const eksik = { from: gun(-131), to: gun(-61) };
    await db.insert(s.integrationState).values({ key: "karaoke_sync", value: { eksikGunler: eksik } });
    await sync.eksikGunleriKapat(gun(-2), [gun(-61).slice(0, 7)]);
    assert.deepEqual((await sync.readSyncState()).eksikGunler, eksik, "aradaki aylar okunmadı");
    const hepsi: string[] = [];
    for (let n = 131; n >= 61; n--) if (!hepsi.includes(gun(-n).slice(0, 7))) hepsi.push(gun(-n).slice(0, 7));
    await sync.eksikGunleriKapat(gun(-2), hepsi);
    assert.equal((await sync.readSyncState()).eksikGunler, null);
  });

  test("olağan gün: istek ve yazılan bugünkü gibi (dünden 90 gün); hiç eşitlenmemiş panelde de", async () => {
    sitede = [rez("olagan-a", -1), rez("olagan-b", 2), rez("onceki", -3)];
    await sync.syncKaraoke("screen");
    assert.deepEqual(istekler, [{ from: gun(-1), to: gun(89) }]);
    assert.deepEqual(await satirlar(), ["olagan-a", "olagan-b"]);
    assert.equal(bildirim, 0, "ilk eşitleme sessiz");
    await sync.syncKaraoke("screen");
    assert.deepEqual(istekler[1], istekler[0]);
  });
});
