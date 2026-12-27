// Karaoke "Gelmedi" işareti, gerçek Postgres'te ve eylemlerle (docs/KARAOKE.md › Gelmedi): kim ve ne zaman yazılır,
// yöneticilere bir bildirim gider (işaretleyene gitmez), ikinci ve aynı anda basış bir şey değiştirmez, geri alma izi,
// sayacı kullanılmış rezervasyon, işaretli rezervasyonun uzatılamaması, başka şubenin personeli, yetkisiz rol, sitenin
// eşitlemesi ve doluluk. Bildirim gönderilmez, yakalanır; siteye gidilmez, yanıtı test verir.
//
// SUBE_TEST_DATABASE_URL verilmezse atlanır. Test kendi geçici veritabanını açar, göçleri uygular, sonunda siler.
// Çalıştırma: SUBE_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/karaoke-gelmedi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { desc, eq, like, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES, KARAOKE_ELSEWHERE } from "../src/lib/branches";
import { NO_SHOW_TEXT } from "../src/lib/karaoke/no-show";
import type { SiteReservation } from "../src/lib/karaoke/session";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";

const SERVER_URL = process.env.SUBE_TEST_DATABASE_URL;
const DB_NAME = `laffogato_karaoke_gelmedi_${process.pid}`;
const MIN = 60_000;

describe("Karaoke: Gelmedi işareti (veritabanında)", { skip: !SERVER_URL && "SUBE_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let actions: typeof import("../src/server/actions/karaoke");
  let core: typeof import("../src/server/karaoke/timer");
  type Who = { id: number; name: string; email: string; role: "admin" | "staff" | "accountant"; branchId: string | null; subeKapsami?: string[]; anaIsletme?: boolean };
  const users: Record<"ali" | "veli" | "tuzla" | "marina" | "muhasebe", Who> = {
    ali: { id: 0, name: "Ali", email: "ali@ornek.com", role: "admin", branchId: null },
    veli: { id: 0, name: "Veli", email: "veli@ornek.com", role: "admin", branchId: null },
    tuzla: { id: 0, name: "Tuna", email: "tuna@ornek.com", role: "staff", branchId: "tuzla" },
    marina: { id: 0, name: "Mert", email: "mert@ornek.com", role: "staff", branchId: "marina" },
    muhasebe: { id: 0, name: "Mine", email: "mine@ornek.com", role: "accountant", branchId: null },
  };
  let me: Who = users.tuzla;
  const pushes: { topic: string; kind: string; title: string; body: string; url: string; userIds: number[] }[] = [];
  let background: Promise<unknown>[] = [];
  const settled = async () => {
    await Promise.all(background);
    background = [];
  };
  const realFetch = globalThis.fetch;
  let siteRows: SiteReservation[] = [];
  let siteComplete = false;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "karaoke-gelmedi-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      KARAOKE_SYNC_SECRET: "karaoke-gelmedi-test-anahtari-gercek-degil-01",
      LAFFOGATO_URL: "http://site.test",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const to = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (to.origin !== "http://site.test") return realFetch(input, init);
      const body = { now: new Date().toISOString(), from: to.searchParams.get("from"), to: to.searchParams.get("to"), complete: siteComplete, reservations: siteRows };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    // Yanıttan sonraki iş testte hemen başlar, test bitmesini bekler
    stub("next/server", { ...require("next/server"), after: (fn: () => Promise<unknown>) => void background.push(fn()) });
    const session = async () => ({ ...me });
    stub(require.resolve("../src/server/auth/dal"), {
      getCurrentUser: session,
      requireUser: session,
      ...dalCapabilities(session),
      requireAdmin: session,
    });
    stub(require.resolve("../src/server/push/send"), {
      sendPush: async (topic: string, metin: (dil: "tr" | "en") => { kind: string; title: string; body: string; url: string }, opts: { userIds?: number[] } = {}) => {
        const m = metin("tr");
        pushes.push({ topic, kind: m.kind, title: m.title, body: m.body, url: m.url, userIds: [...(opts.userIds ?? [])].sort((a, b) => a - b) });
        return { sent: 1, failed: 0, removed: 0 };
      },
    });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db
      .insert(s.branches)
      .values(DEFAULT_BRANCHES.map((b) => ({ ...b, active: true })))
      .onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    for (const k of Object.keys(users) as (keyof typeof users)[]) {
      const u = users[k];
      const [row] = await db.insert(s.users).values({ email: u.email, name: u.name, passwordHash: "x", role: u.role, branchId: u.branchId }).returning({ id: s.users.id });
      u.id = row.id;
    }
    actions = await import("../src/server/actions/karaoke");
    core = await import("../src/server/karaoke/timer");
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    me = users.tuzla;
    await settled();
    pushes.length = 0;
    await db.delete(s.karaokeSessions);
  });

  let n = 0;
  /** `minutesAgo` dakika önce başlamış, iki saatlik rezervasyon */
  async function booking(minutesAgo: number, over: Partial<typeof s.karaokeSessions.$inferInsert> = {}): Promise<number> {
    const start = Date.now() - minutesAgo * MIN;
    const [row] = await db
      .insert(s.karaokeSessions)
      .values({
        externalId: `kr-gelmedi-${++n}`,
        source: "site",
        date: new Date(start + 3 * 3_600_000).toISOString().slice(0, 10),
        startsAt: new Date(start),
        endsAt: new Date(start + 120 * MIN),
        guests: 4,
        customerName: "Deniz",
        status: "confirmed",
        paymentStatus: "none",
        totalMinor: 120_000,
        channel: "web",
        ...over,
      })
      .returning({ id: s.karaokeSessions.id });
    return row.id;
  }
  const rowOf = async (id: number) => (await db.select().from(s.karaokeSessions).where(eq(s.karaokeSessions.id, id)))[0];
  const logs = async () => db.select({ action: s.activityLog.action, detail: s.activityLog.detail, userId: s.activityLog.userId, branchId: s.activityLog.branchId }).from(s.activityLog).where(like(s.activityLog.action, "Karaoke%")).orderBy(desc(s.activityLog.id));
  const version = async () => {
    const [row] = await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, "karaoke_version"));
    return Number((row?.value as { v?: number } | undefined)?.v ?? 0);
  };
  const error = (r: { ok: boolean; error?: string }) => (r.ok ? null : r.error);

  test("işaret: kim ve ne zaman yazılır, iz düşer, yöneticilere bir bildirim gider; ikinci basış hiçbir şey yapmaz", async () => {
    const id = await booking(10);
    const v = await version();
    assert.equal(error(await actions.markKaraokeNoShow(id)), null);
    await settled();
    const row = await rowOf(id);
    assert.ok(row.noShowAt && Math.abs(Date.now() - row.noShowAt.getTime()) < 60_000, "sunucunun saati");
    assert.equal(row.noShowBy, "Tuna");
    assert.deepEqual([row.status, row.paymentStatus, row.totalMinor, row.endedAt, row.extraMinutes], ["confirmed", "none", 120_000, null, 0], "ödeme, durum ve sayaç aynı");
    assert.equal(await version(), v + 1);
    const [log, ...rest] = await logs();
    assert.deepEqual([log.action, log.userId, log.branchId], ["Karaoke rezervasyonu gelmedi işaretlendi", users.tuzla.id, "tuzla"]);
    assert.match(log.detail ?? "", new RegExp(`^Oturum #${id} · `));
    assert.doesNotMatch(log.detail ?? "", /Deniz/, "misafirin adı yazılmaz");
    assert.equal(pushes.length, 1);
    assert.deepEqual([pushes[0].topic, pushes[0].url, pushes[0].userIds], ["karaoke", "/panel/karaoke", [users.ali.id, users.veli.id]]);
    assert.match(pushes[0].body, /4 kişi · Tuna işaretledi$/);
    assert.doesNotMatch(`${pushes[0].title} ${pushes[0].body}`, /Deniz|₺/);

    me = users.ali;
    assert.equal(error(await actions.markKaraokeNoShow(id)), null);
    await settled();
    const again = await rowOf(id);
    assert.deepEqual([again.noShowAt?.getTime(), again.noShowBy], [row.noShowAt!.getTime(), "Tuna"], "ilk işaret kalır");
    assert.equal(pushes.length, 1, "ikinci bildirim yok");
    assert.equal((await logs()).length, rest.length + 1);
    assert.equal(await version(), v + 1);
  });

  test("aynı anda iki kişi basar: tek iz, tek bildirim; işaretleyen yöneticiye bildirim gitmez", async () => {
    const id = await booking(3);
    const before = (await logs()).length;
    me = users.ali;
    // Havuzun bağlantıları önceden açılır (yoksa basışlar tek bağlantıda sıraya girer), satır dışarıdan kilitlenir: üç basış
    // da satırda beklerken bırakılır. Kilitsiz okuma (lockSession'ın FOR UPDATE'i) üçünü de "işaretsiz" okur ve yazardı
    await Promise.all([1, 2, 3, 4].map(() => db.execute(sql`select pg_sleep(0.05)`)));
    const holder = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    let release = () => {};
    const released = new Promise<void>((r) => (release = r));
    let held: Promise<unknown> = Promise.resolve();
    await new Promise<void>((locked, fail) => {
      held = holder.begin(async (tx) => {
        await tx`select id from karaoke_sessions where id = ${id} for update`;
        locked();
        await released;
      });
      held.catch(fail);
    });
    const presses = Promise.all([actions.markKaraokeNoShow(id), actions.markKaraokeNoShow(id), actions.markKaraokeNoShow(id)]);
    let waiting = 0;
    for (let i = 0; i < 200 && waiting < 3; i++) {
      await new Promise((r) => setTimeout(r, 20));
      [{ waiting }] = await admin<{ waiting: number }[]>`select count(*)::int as waiting from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock'`;
    }
    release();
    await held;
    await holder.end();
    assert.equal(waiting, 3, "üç basış da aynı anda satırda bekledi");
    const both = await presses;
    await settled();
    assert.deepEqual(both.map(error), [null, null, null]);
    assert.equal((await logs()).length, before + 1);
    assert.deepEqual(pushes.map((p) => p.userIds), [[users.veli.id]]);
  });

  test("süre sunucunun saatiyle: 0. ve 30. dakika olur, 31. dakika ve başlamadan önce olmaz; geri alma da öyle", async () => {
    const id = await booking(0);
    const start = (await rowOf(id)).startsAt.getTime();
    const actor = { id: users.tuzla.id, name: "Tuna", role: "staff" as const };
    const when = (m: number) => new Date(start + m * MIN);
    const refused = (p: Promise<unknown>, text: string) => assert.rejects(p, (e: Error) => e.message === text);
    await refused(core.markNoShowCore(db, actor, id, when(-1)), NO_SHOW_TEXT.window);
    await refused(core.markNoShowCore(db, actor, id, when(31)), NO_SHOW_TEXT.window);
    assert.ok(await core.markNoShowCore(db, actor, id, when(0)), "0. dakika");
    await refused(core.undoNoShowCore(db, actor, id, when(31)), NO_SHOW_TEXT.undoStaff);
    assert.equal((await core.undoNoShowCore(db, actor, id, when(30))).status, "undone", "30. dakikada geri alınır");
    assert.ok(await core.markNoShowCore(db, actor, id, when(30)), "30. dakika");
    // Eylem de aynı saate bakar
    assert.equal(error(await actions.markKaraokeNoShow(await booking(32))), NO_SHOW_TEXT.window);
    assert.equal(error(await actions.markKaraokeNoShow(await booking(-5))), NO_SHOW_TEXT.window);
    assert.equal(error(await actions.markKaraokeNoShow(2_000_000_000)), "Oturum bulunamadı");
  });

  test("geri alma: işaret silinir, kimin işaretlediği ize yazılır; işaretsizde bir şey yapmaz", async () => {
    const id = await booking(10);
    assert.equal(error(await actions.undoKaraokeNoShow(id)), null);
    const before = (await logs()).length;
    await actions.markKaraokeNoShow(id);
    me = users.ali;
    assert.equal(error(await actions.undoKaraokeNoShow(id)), null);
    assert.equal(error(await actions.undoKaraokeNoShow(id)), null);
    const row = await rowOf(id);
    assert.deepEqual([row.noShowAt, row.noShowBy], [null, null]);
    const all = await logs();
    assert.equal(all.length, before + 2, "bir işaret, bir geri alma");
    assert.deepEqual([all[0].action, all[0].userId], ["Karaoke gelmedi işareti geri alındı", users.ali.id]);
    assert.match(all[0].detail ?? "", /Tuna işaretlemişti \(\d\d:\d\d\)$/);
  });

  test("30. dakikadan sonra: personel geri alamaz, yönetici rezervasyonun bitişine kadar alır; başka şubenin yöneticisi alamaz", async () => {
    const mark = (minutesAgo: number) => booking(minutesAgo, { noShowAt: new Date(Date.now() - (minutesAgo - 10) * MIN), noShowBy: "Tuna" });
    const id = await mark(31);
    assert.equal(error(await actions.undoKaraokeNoShow(id)), NO_SHOW_TEXT.undoStaff);
    me = { ...users.ali, subeKapsami: ["marina"], anaIsletme: false };
    assert.equal(error(await actions.undoKaraokeNoShow(id)), KARAOKE_ELSEWHERE);
    assert.ok((await rowOf(id)).noShowAt, "işaret durur");
    me = { ...users.ali, subeKapsami: ["tuzla"], anaIsletme: false };
    assert.equal(error(await actions.undoKaraokeNoShow(id)), null);
    assert.equal((await rowOf(id)).noShowAt, null);
    const late = await mark(119);
    me = users.ali;
    assert.equal(error(await actions.undoKaraokeNoShow(late)), null, "bitişe kadar");
    const over = await mark(121);
    assert.equal(error(await actions.undoKaraokeNoShow(over)), NO_SHOW_TEXT.undoEnded);
    assert.ok((await rowOf(over)).noShowAt, "bitmiş rezervasyonun işareti durur");
  });

  test("odada başka oturum sürerken geri alma: sunucu sorar ve yazmaz, onaylanınca alır; oturum bitince sormaz", async () => {
    const id = await booking(10);
    await actions.markKaraokeNoShow(id);
    const [timer] = await db
      .insert(s.karaokeSessions)
      .values({ source: "panel", date: "2026-10-24", startsAt: new Date(Date.now() - 2 * MIN), endsAt: new Date(Date.now() + 58 * MIN), createdBy: "Tuna" })
      .returning();
    const before = (await logs()).length;
    const asked = await actions.undoKaraokeNoShow(id);
    assert.ok(asked.ok && asked.data.conflict, "soru döner");
    assert.match(asked.data.conflict.message, /Rezervasyonsuz oturum \(bitişi \d\d:\d\d\)/);
    assert.ok((await rowOf(id)).noShowAt, "onaysız geri alınmaz");
    assert.equal((await logs()).length, before);
    const forced = await actions.undoKaraokeNoShow(id, { force: true });
    assert.ok(forced.ok && !forced.data.conflict, "onaylandı");
    assert.equal((await rowOf(id)).noShowAt, null);
    await actions.markKaraokeNoShow(id);
    await actions.endKaraokeSession(timer.id);
    const free = await actions.undoKaraokeNoShow(id);
    assert.ok(free.ok && !free.data.conflict, "oda boşaldı, sorulmaz");
    assert.equal((await rowOf(id)).noShowAt, null);
  });

  test("bildirim gitmeden geri alındıysa gönderilmez", async () => {
    const id = await booking(5);
    const { sendNoShowPush } = await import("../src/server/karaoke/no-show-push");
    assert.equal(await sendNoShowPush(db, id, users.tuzla.id), null);
    assert.equal(pushes.length, 0);
  });

  test("sayaç: uzatılmış, bitirilmiş, panelden açılmış ve iptal edilmiş oturum işaretlenmez; işaretli rezervasyon uzatılmaz, bitirilmez", async () => {
    for (const [over, text] of [
      [{ extraMinutes: 15 }, NO_SHOW_TEXT.extended],
      [{ endedAt: new Date(), endedBy: "Tuna" }, NO_SHOW_TEXT.ended],
      [{ source: "panel", externalId: null, channel: null }, NO_SHOW_TEXT.bookingOnly],
      [{ channel: "desk-block" }, NO_SHOW_TEXT.bookingOnly],
      [{ status: "cancelled" }, NO_SHOW_TEXT.cancelled],
    ] as [Partial<typeof s.karaokeSessions.$inferInsert>, string][]) {
      const id = await booking(10, over);
      assert.equal(error(await actions.markKaraokeNoShow(id)), text);
      assert.equal((await rowOf(id)).noShowAt, null);
    }
    await settled();
    assert.equal(pushes.length, 0);
    // Yukarıdaki oturumlar odada sürüyor sayılmasın (geri alma sorardı)
    await db.delete(s.karaokeSessions);

    const id = await booking(10);
    await actions.markKaraokeNoShow(id);
    assert.equal(error(await actions.extendKaraokeSession(id, 15, { force: true })), NO_SHOW_TEXT.undoFirst);
    const { addExtraMinutes } = await import("../src/server/karaoke/extend");
    assert.equal(await addExtraMinutes(db, id, 15), null, "yarışta da: aynı yazımda denetlenir");
    assert.equal(error(await actions.endKaraokeSession(id)), null);
    const row = await rowOf(id);
    assert.deepEqual([row.extraMinutes, row.endedAt], [0, null]);
    // Geri alınınca sayaç yeniden kullanılır
    await actions.undoKaraokeNoShow(id);
    assert.equal(error(await actions.extendKaraokeSession(id, 15, { force: true })), null);
    assert.equal((await rowOf(id)).extraMinutes, 15);
  });

  test("yetki: başka şubenin personeli ve kaydı yazamayan rol işaretleyemez, geri alamaz", async () => {
    const id = await booking(10);
    me = users.marina;
    assert.equal(error(await actions.markKaraokeNoShow(id)), KARAOKE_ELSEWHERE);
    me = users.muhasebe;
    await assert.rejects(async () => {
      const r = await actions.markKaraokeNoShow(id);
      if (!r.ok) throw new Error(r.error);
    });
    assert.equal((await rowOf(id)).noShowAt, null);
    me = users.tuzla;
    await actions.markKaraokeNoShow(id);
    me = users.marina;
    assert.equal(error(await actions.undoKaraokeNoShow(id)), KARAOKE_ELSEWHERE);
    assert.ok((await rowOf(id)).noShowAt, "işaret durur");
  });

  test("site eşitlemesi işareti silmez; başlangıcı değişince siler ve eski saate dönse de geri gelmez", async () => {
    const id = await booking(10);
    await actions.markKaraokeNoShow(id);
    const row = await rowOf(id);
    const site = (over: Partial<SiteReservation> = {}): SiteReservation => ({
      id: row.externalId!,
      date: row.date,
      startHour: 20,
      hours: 2,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      guests: 6,
      status: "confirmed",
      paymentStatus: "paid",
      firstName: "Deniz",
      note: "Pasta getirilecek",
      totalMinor: 120_000,
      channel: "web",
      createdAt: row.startsAt.toISOString(),
      updatedAt: new Date().toISOString(),
      ...over,
    });
    const { syncKaraoke } = await import("../src/server/karaoke/sync");
    const { toSessionDTO } = await import("../src/server/karaoke/board");
    siteRows = [site()];
    assert.equal((await syncKaraoke("manual")).status, "ok");
    const synced = await rowOf(id);
    assert.deepEqual([synced.guests, synced.paymentStatus, synced.noShowAt?.getTime(), synced.noShowBy], [6, "paid", row.noShowAt!.getTime(), "Tuna"]);
    assert.equal(toSessionDTO(synced, { admin: false }).noShowBy, "Tuna");
    // Sitede iki saat sonraya taşındı
    siteRows = [site({ startsAt: new Date(row.startsAt.getTime() + 120 * MIN).toISOString(), endsAt: new Date(row.endsAt.getTime() + 120 * MIN).toISOString() })];
    assert.equal((await syncKaraoke("manual")).status, "ok");
    const moved = await rowOf(id);
    assert.deepEqual([moved.noShowAt, moved.noShowBy], [null, null], "iki sütun da boşalır");
    // Eski saatine döndü: eski işaret geri gelmez
    siteRows = [site()];
    assert.equal((await syncKaraoke("manual")).status, "ok");
    const back = await rowOf(id);
    assert.deepEqual([back.startsAt.getTime(), back.noShowAt, back.noShowBy], [row.startsAt.getTime(), null, null]);
  });

  test("geçmişi siteden almak da işareti korur, başlangıç değişince siler", async () => {
    const day = 24 * 60;
    const id = await booking(20 * day, { noShowAt: new Date(Date.now() - (20 * day - 10) * MIN), noShowBy: "Tuna" });
    const row = await rowOf(id);
    const { importKaraokeHistory } = await import("../src/server/karaoke/history");
    const site = (shiftMin: number) => ({
      id: row.externalId!,
      date: row.date,
      startHour: 20,
      hours: 2,
      startsAt: new Date(row.startsAt.getTime() + shiftMin * MIN).toISOString(),
      endsAt: new Date(row.endsAt.getTime() + shiftMin * MIN).toISOString(),
      guests: 6,
      status: "confirmed" as const,
      paymentStatus: "paid" as const,
      firstName: "Deniz",
      note: null,
      totalMinor: 120_000,
      channel: "web",
      createdAt: row.startsAt.toISOString(),
      updatedAt: row.startsAt.toISOString(),
    });
    const read = async (shiftMin: number) => {
      siteRows = [site(shiftMin) as unknown as SiteReservation];
      siteComplete = true;
      assert.equal((await importKaraokeHistory({ deadline: Date.now() + 60_000 })).status, "ok");
      siteComplete = false;
      const r = await rowOf(id);
      return [r.guests, r.startsAt.getTime() - row.startsAt.getTime(), r.noShowBy, r.noShowAt === null];
    };
    assert.deepEqual(await read(0), [6, 0, "Tuna", false]);
    assert.deepEqual(await read(60), [6, 60 * MIN, null, true]);
  });

  test("doluluğun okuması işareti getirir: dolu süreye girmez, ayrı sayılır", async () => {
    const id = await booking(20);
    await actions.markKaraokeNoShow(id);
    const { loadOccupancySessions } = await import("../src/server/karaoke/occupancy");
    const { occupiedInterval } = await import("../src/lib/karaoke/occupancy");
    const [o] = await loadOccupancySessions(new Date(Date.now() - 24 * 60 * MIN), new Date(Date.now() + 24 * 60 * MIN));
    assert.equal(o.id, id);
    assert.equal(o.noShow, true);
    assert.equal(occupiedInterval(o), null);
  });
});
