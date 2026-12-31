// Neon'un "Authentication timed out" hatası gerçek postgres.js ve drizzle'la (src/server/db/retry.ts, denetim E-50):
// araya giren sahte bir Neon (yerel TCP vekili) bağlantının açılışına 08P01 "Authentication timed out" ile cevap verir
// (uyuyan bilgisayar kimlik doğrulama süresinde uyanmadı), sonraki bağlantıları gerçek Postgres'e geçirir. Okuma ve yazım
// bir kez yeniden gönderilir ve yazım bir kez yazılır; BEGIN'i açılamayan işlem bir kez daha açılır (gövdesi bir kez
// çalışır); başka mesajlı 08P01 yeniden denenmez; günlük işin çalışma kaydı (startJobRun) Neon uyanırken de yazılır,
// ertesi sabah sahte "çalışmadı" uyarısı çıkmaz; sorgular isteğin ömrüne eklenince (canli-tut.ts) ömür bittiğinde havuzun
// boştaki bağlantıları kapanmıştır. Vekil bağlantıyı alıp sözsüz kapatırken (arkasındaki veritabanı kapalı) kısa kesintide
// hiçbir iş düşmez, hiçbir satır iki kez yazılmaz ya da kaybolmaz; ortada kopan yedek hemen düşer (sürücünün düzeltmesi:
// scripts/surucu-yamasi.mjs, tests/surucu-kopma.test.ts).
// Kendi geçici veritabanını açar (migration'larla), sonunda siler.
//
// BAGLANTI_TEST_DATABASE_URL verilmezse atlanır (veritabanı oluşturabilen bir kullanıcıyla herhangi bir veritabanı).
// Çalıştırma: BAGLANTI_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/veritabani-baglanti-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import net from "node:net";
import { after, before, describe, test } from "node:test";

import { count, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { createDb, type DB } from "../src/server/db";
import { AUTH_TIMEOUT, connectionErrorCode, sureliSorgular } from "../src/server/db/retry";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.BAGLANTI_TEST_DATABASE_URL;
const CLOSED = new Set(["CONNECTION_CLOSED", "ECONNRESET"]);
const DB_NAME = `laffogato_neon_test_${process.pid}`;

/** Postgres'in ErrorResponse iletisi ('E'): FATAL, kod ve mesaj (Neon'un vekili açılışta böyle cevap verir) */
function errorResponse(code: string, message: string): Buffer {
  const fields = Buffer.concat([
    ...[
      ["S", "FATAL"],
      ["V", "FATAL"],
      ["C", code],
      ["M", message],
    ].map(([k, v]) => Buffer.from(`${k}${v}\0`, "utf8")),
    Buffer.from([0]),
  ]);
  const head = Buffer.alloc(5);
  head.write("E", 0, "ascii");
  head.writeInt32BE(fields.length + 4, 1);
  return Buffer.concat([head, fields]);
}

/** Havuzun soketi kapatışı: "end" PgBouncer'ın olağan kapatması (TLS close_notify + FIN), "reset" RST */
type CloseMode = "end" | "reset";

/**
 * Sahte Neon: `fail(n, mesaj)` sonraki n bağlantının açılış iletisine (StartupMessage) 08P01 ile cevap verip soketi
 * kapatır; öteki bağlantılar gerçek sunucuya olduğu gibi geçer. `closeOn(işaret, kip)` istemcinin metni işarete uyan ilk
 * iletisini sunucuya geçirmez ve o soketi bir sonraki turda kapatır (işlem gövdesinin sorgusu uçuştayken havuz
 * bağlantıyı kapattı); `closeAll(kip)` açık bütün istemci soketlerini kapatır; `kapali(true)` gelen bağlantıyı alıp tek söz
 * söylemeden kapatır (arkasındaki veritabanı kapalı geçit). Sunucu tarafı da kapanır: Postgres
 * kopan bağlantının işlemini geri alır.
 */
async function neonProxy(target: URL) {
  const stats = { connections: 0, refused: 0 };
  let pending: string[] = [];
  let closeOn: { match: string; mode: CloseMode } | null = null;
  let sozsuz = false;
  let akan = { sinir: Infinity, soyle: () => {} };
  const sockets = new Set<net.Socket>();
  const pairs = new Set<{ client: net.Socket; upstream: net.Socket }>();
  const track = (sock: net.Socket) => {
    sockets.add(sock);
    sock.on("close", () => sockets.delete(sock));
  };
  const shut = (pair: { client: net.Socket; upstream: net.Socket }, mode: CloseMode) => {
    pairs.delete(pair);
    pair.upstream.destroy();
    if (mode === "reset") pair.client.resetAndDestroy();
    else pair.client.end();
  };
  const server = net.createServer((client) => {
    track(client);
    stats.connections++;
    if (sozsuz) {
      client.on("error", () => {});
      client.resume();
      client.end();
      return;
    }
    const message = pending.shift();
    if (message !== undefined) {
      let buf = Buffer.alloc(0);
      client.on("data", (d) => {
        buf = Buffer.concat([buf, d]);
        // Açılış iletisi: uzunluk (4 bayt, kendisi dahil) + sürüm + parametreler; tamamı gelince cevap
        if (buf.length >= 4 && buf.length >= buf.readInt32BE(0)) {
          stats.refused++;
          client.end(errorResponse("08P01", message));
        }
      });
      client.on("error", () => {});
      return;
    }
    const upstream = net.connect(Number(target.port || 5432), target.hostname);
    track(upstream);
    const pair = { client, upstream };
    pairs.add(pair);
    client.on("close", () => pairs.delete(pair));
    client.on("error", () => upstream.destroy());
    upstream.on("error", () => client.destroy());
    client.on("data", (d) => {
      if (closeOn && d.toString("latin1").includes(closeOn.match)) {
        const { mode } = closeOn;
        closeOn = null;
        setImmediate(() => shut(pair, mode));
        return;
      }
      upstream.write(d);
    });
    client.on("end", () => upstream.end());
    upstream.on("data", (d: Buffer) => {
      akan.sinir -= d.length;
      if (akan.sinir <= 0) akan.soyle();
    });
    upstream.pipe(client);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as net.AddressInfo;
  const url = new URL(target.href);
  url.hostname = "127.0.0.1";
  url.port = String(port);
  return {
    url: url.href,
    stats,
    fail(n: number, message = "Authentication timed out") {
      pending = Array.from({ length: n }, () => message);
      stats.connections = 0;
      stats.refused = 0;
    },
    closeOn(match: string, mode: CloseMode) {
      closeOn = { match, mode };
    },
    closeAll(mode: CloseMode) {
      for (const pair of [...pairs]) shut(pair, mode);
    },
    /** Sunucudan istemciye bu kadar bayt daha geçince sonuçlanır */
    akinca(bayt: number) {
      return new Promise<void>((resolve) => {
        akan = {
          sinir: bayt,
          soyle() {
            akan = { sinir: Infinity, soyle: () => {} };
            resolve();
          },
        };
      });
    },
    kapali(v: boolean) {
      sozsuz = v;
    },
    /** Açık istemci–sunucu çiftleri (havuzun açık bağlantıları) */
    acik: () => pairs.size,
    async close() {
      for (const sock of sockets) sock.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

describe("Neon'un kimlik doğrulama zaman aşımı: gerçek postgres.js, drizzle ve createDb", { skip: !SERVER_URL && "BAGLANTI_TEST_DATABASE_URL yok", timeout: 120_000 }, () => {
  let admin: postgres.Sql;
  let direct: DB;
  let proxy: Awaited<ReturnType<typeof neonProxy>>;
  /** Paylaşılan bağlantı (getDb), son testte açılır */
  let shared: DB | undefined;
  const warnings: string[] = [];
  const realWarn = console.warn;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    direct = createDb(url.href, 2);
    await migrate(direct, { migrationsFolder: "drizzle" });
    proxy = await neonProxy(url);
    // createDb'nin yeniden deneme satırı (onRetry → console.warn) yakalanır
    console.warn = (...args: unknown[]) => void warnings.push(args.map(String).join(" "));
  });

  after(async () => {
    console.warn = realWarn;
    // Düşen bir testin yarıda bıraktığı sorgu kapanışı bekletmesin
    await shared?.$client.end({ timeout: 5 });
    await direct?.$client.end({ timeout: 5 });
    await proxy?.close();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Vekilden geçen yeni bir havuz (her test kendi bağlantısını açar: açılış ilk sorguda olur) */
  async function viaNeon<T>(fn: (db: DB) => Promise<T>): Promise<T> {
    const db = createDb(proxy.url, 1);
    try {
      return await fn(db);
    } finally {
      await db.$client.end({ timeout: 5 });
    }
  }

  test("okuma: ilk bağlantı 08P01 'Authentication timed out' ile düşer, sorgu bir kez daha gönderilir ve sonucu döner", async () => {
    await direct.insert(s.jobRuns).values({ job: "gunluk", status: "ok" });
    const [{ n: expected }] = await direct.select({ n: count() }).from(s.jobRuns);
    warnings.length = 0;
    proxy.fail(1);
    const rows = await viaNeon((db) => db.select({ n: count() }).from(s.jobRuns));
    assert.deepEqual(rows, [{ n: expected }]);
    assert.deepEqual(proxy.stats, { connections: 2, refused: 1 }, "ikinci bağlantı gerçek sunucuya");
    assert.equal(warnings.length, 1, warnings.join("\n"));
    assert.match(warnings[0], /^\[db\] bağlantı yenilendi \(AUTH_TIMEOUT\), sorgu yeniden gönderildi: select count\(\*\) from "job_runs"/);
  });

  test("yazım: bağlantı kurulmadığı için gönderilmemiş sayılır; yeniden denenir ve bir kez yazılır", async () => {
    const [{ n: before }] = await direct.select({ n: count() }).from(s.jobRuns);
    warnings.length = 0;
    proxy.fail(1);
    const [row] = await viaNeon((db) => db.insert(s.jobRuns).values({ job: "parasut", message: "neon-yazim" }).returning({ id: s.jobRuns.id }));
    assert.equal(typeof row.id, "number");
    const [{ n: afterCount }] = await direct.select({ n: count() }).from(s.jobRuns);
    assert.equal(afterCount, before + 1, "bir satır");
    assert.equal((await direct.select().from(s.jobRuns).where(eq(s.jobRuns.message, "neon-yazim"))).length, 1);
    assert.deepEqual(proxy.stats, { connections: 2, refused: 1 });
    assert.match(warnings.join("\n"), /\(AUTH_TIMEOUT\), sorgu yeniden gönderildi: insert into "job_runs"/);
  });

  test("işlem (drizzle transaction): BEGIN'in bağlantısı açılamayınca işlem bir kez daha açılır, gövde bir kez çalışır", async () => {
    const [{ n: before }] = await direct.select({ n: count() }).from(s.jobRuns);
    warnings.length = 0;
    proxy.fail(1);
    let bodies = 0;
    const id = await viaNeon((db) =>
      db.transaction(async (tx) => {
        bodies++;
        const [row] = await tx.insert(s.jobRuns).values({ job: "gunluk", message: "neon-islem" }).returning({ id: s.jobRuns.id });
        await tx.update(s.jobRuns).set({ status: "ok" }).where(eq(s.jobRuns.id, row.id));
        return row.id;
      }),
    );
    assert.equal(bodies, 1);
    const [{ n: afterCount }] = await direct.select({ n: count() }).from(s.jobRuns);
    assert.equal(afterCount, before + 1);
    const [row] = await direct.select().from(s.jobRuns).where(eq(s.jobRuns.id, id));
    assert.deepEqual([row.message, row.status], ["neon-islem", "ok"], "işlem tamamlandı");
    assert.deepEqual(proxy.stats, { connections: 2, refused: 1 });
    assert.deepEqual(warnings, ["[db] bağlantı yenilendi (AUTH_TIMEOUT), sorgu yeniden gönderildi: begin"]);
  });

  test("başka mesajlı 08P01 yeniden denenmez: hata çağırana gider, havuz sonraki sorguda yeni bağlantı açar", async () => {
    warnings.length = 0;
    proxy.fail(1, "invalid frontend message type 0");
    await viaNeon(async (db) => {
      await assert.rejects(db.select({ n: count() }).from(s.jobRuns), (e: unknown) => {
        const cause = (e as { cause?: { code?: string; message?: string } }).cause;
        assert.equal(cause?.code, "08P01");
        assert.equal(cause?.message, "invalid frontend message type 0");
        assert.equal(connectionErrorCode(e), null);
        return true;
      });
      assert.deepEqual(proxy.stats, { connections: 1, refused: 1 }, "ikinci deneme yok");
      const [{ n }] = await db.select({ n: count() }).from(s.jobRuns);
      assert.ok(n >= 1);
    });
    assert.deepEqual(warnings, []);
  });

  test("Neon'un gerçek hatası postgres.js'te kod 08P01 ve bu mesajla gelir; drizzle sarar, kod AUTH_TIMEOUT okunur", async () => {
    // Sarılmamış istemci (komut satırının $client'ı): hatanın biçimi
    proxy.fail(1);
    const raw = postgres(proxy.url, { max: 1, onnotice: () => {} });
    try {
      await assert.rejects(raw.unsafe("select 1"), (e: unknown) => {
        const err = e as { code?: string; message?: string; severity?: string };
        assert.deepEqual([err.code, err.message, err.severity], ["08P01", "Authentication timed out", "FATAL"]);
        assert.equal(connectionErrorCode(e), AUTH_TIMEOUT);
        return true;
      });
    } finally {
      await raw.end();
    }
  });

  test("createDb: düşen denemenin süresi ayrı bilgi satırında (ömür tutuluyor muydu); $client sarılmaz, yeniden denemez", async () => {
    // Uyarı satırı birebir aynı kalır (DEPLOY.md testi de bakar), süre ondan sonra ayrı bir bilgi satırında (P4: eski
    // tests/veritabani-baglanti.test.ts'in kaynak denetimi yerine)
    const bilgiler: string[] = [];
    const realInfo = console.info;
    console.info = (...args: unknown[]) => void bilgiler.push(args.map(String).join(" "));
    const deneme = () => bilgiler.filter((b) => b.startsWith("[db] düşen deneme"));
    const g = globalThis as unknown as Record<symbol, unknown>;
    const sembol = Symbol.for("@vercel/request-context");
    try {
      for (const omur of [false, true]) {
        warnings.length = 0;
        bilgiler.length = 0;
        const kayitlar: Promise<unknown>[] = [];
        // Son an yakın: bekleme 100 ms'de biter
        if (omur) g[sembol] = { get: () => ({ waitUntil: (p: Promise<unknown>) => void kayitlar.push(p), deadline: Date.now() + 1_200 }) };
        proxy.fail(1);
        const rows = await viaNeon((db) => db.select({ n: count() }).from(s.jobRuns));
        delete g[sembol];
        await Promise.all(kayitlar);
        assert.equal(rows.length, 1);
        assert.equal(warnings.length, 1, warnings.join("\n"));
        assert.match(warnings[0], /^\[db\] bağlantı yenilendi \(AUTH_TIMEOUT\), sorgu yeniden gönderildi: select count\(\*\) from "job_runs"$/);
        assert.equal(deneme().length, 1, bilgiler.join("\n"));
        assert.match(deneme()[0], new RegExp(`^\\[db\\] düşen deneme \\d+ ms sürdü; işlevin ömrü ${omur ? "tutuluyordu" : "tutulmuyordu"}$`));
        // Sorgu gönderildiği anda bir kez eklenir; söz yeniden denemenin sonucuyla sonuçlanır
        assert.equal(kayitlar.length, omur ? 1 : 0);
      }
      // Komut satırının doğrudan kullandığı istemci (yedek reserve(), işlemler) sarılmamış: düşen açılış çağırana gider
      warnings.length = 0;
      bilgiler.length = 0;
      proxy.fail(1);
      await viaNeon(async (db) => {
        await assert.rejects(db.$client.unsafe("select 1"), (e: unknown) => connectionErrorCode(e) === AUTH_TIMEOUT);
        assert.deepEqual(proxy.stats, { connections: 1, refused: 1 }, "ikinci deneme yok");
      });
      assert.deepEqual(warnings, []);
      assert.deepEqual(deneme(), []);
    } finally {
      delete g[sembol];
      console.info = realInfo;
    }
  });

  /** Süreç düzeyinde yakalanmamış hatalar (Next'in sunucusu da yalnız günlüğe yazar, süreç düşmez) */
  function catchUncaught() {
    const seen: unknown[] = [];
    const onError = (e: unknown) => void seen.push(e);
    process.on("uncaughtException", onError);
    process.on("unhandledRejection", onError);
    return {
      seen,
      stop() {
        process.off("uncaughtException", onError);
        process.off("unhandledRejection", onError);
      },
    };
  }

  /** Söz `ms` içinde sonuçlanmazsa düşer (düzeltmeden önce sonraki işlem sonsuza dek bekleyebiliyordu) */
  async function within<T>(ms: number, label: string, p: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([p, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`${label}: ${ms} ms içinde bitmedi`)), ms)))]);
    } finally {
      clearTimeout(timer);
    }
  }

  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  /** Kopan işlemden sonra aynı havuz (tek bağlantı) hemen okur ve yeni bir işlemi bitirir */
  async function poolStillServes(db: DB, label: string) {
    const t0 = Date.now();
    await within(5_000, `${label}: sonraki okuma`, db.select({ n: count() }).from(s.jobRuns));
    const readMs = Date.now() - t0;
    assert.ok(readMs < 2_000, `${label}: sonraki okuma ${readMs} ms (bozuk yuva connect_timeout'u bekler)`);
    const [row] = await within(
      5_000,
      `${label}: sonraki işlem`,
      db.transaction((tx) => tx.insert(s.jobRuns).values({ job: "gunluk", message: `${label}-sonra` }).returning({ id: s.jobRuns.id })),
    );
    assert.equal(typeof row.id, "number");
  }

  const isRawClosed = (e: unknown) => {
    assert.equal(connectionErrorCode(e), "CONNECTION_CLOSED");
    assert.match((e as Error).message, /^write CONNECTION_CLOSED 127\.0\.0\.1/, "canlıdaki ham hata: drizzle'ın 'Failed query'si yok");
    return true;
  };

  for (const mode of ["end", "reset"] as const) {
    test(`işlemin bağlantısı gövdenin sorgusunda kapanınca (${mode === "end" ? "FIN, canlıdaki sıra" : "RST"}): bir kez CONNECTION_CLOSED, TypeError yok, satır yazılmaz, havuz bozulmaz`, async () => {
      // Canlıda 20 ve 28 Ekim 2026: "write CONNECTION_CLOSED …-pooler…:5432" ve hemen ardından "TypeError: Cannot read
      // properties of null (reading 'write') at Immediate" (postgres.js ölü bağlantıya ROLLBACK yazdı); sonra o yuvanın
      // her bağlantısı connect_timeout'u bekleyip düşer. RST'de TypeError yok ama yuvada hayalet ROLLBACK kalır, sonraki
      // işlem hiç bitmez.
      const label = `islem-kopan-${mode}`;
      const uncaught = catchUncaught();
      warnings.length = 0;
      try {
        await viaNeon(async (db) => {
          await db.select({ n: count() }).from(s.jobRuns); // sayfanın okuması: havuzun tek bağlantısı açık
          proxy.closeOn(`${label}-isaret`, mode);
          let bodies = 0;
          await assert.rejects(
            db.transaction(async (tx) => {
              bodies++;
              await tx.execute(sql.raw(`select '${label}-isaret' as m`));
              await tx.insert(s.jobRuns).values({ job: "gunluk", message: label });
            }),
            isRawClosed,
          );
          assert.equal(bodies, 1, "gövde yeniden çalışmaz");
          await pause(400);
          assert.deepEqual(uncaught.seen.map(String), [], "yakalanmamış hata yok");
          await poolStillServes(db, label);
        });
      } finally {
        uncaught.stop();
      }
      assert.deepEqual(uncaught.seen.map(String), []);
      assert.equal((await direct.select().from(s.jobRuns).where(eq(s.jobRuns.message, label))).length, 0, "yarıda kalan işlem yazılmadı");
      assert.equal((await direct.select().from(s.jobRuns).where(eq(s.jobRuns.message, `${label}-sonra`))).length, 1);
      assert.deepEqual(warnings, [], "işlem yeniden denenmedi");
    });
  }

  for (const then of ["sorgu", "dön"] as const) {
    test(`gövde dışarıyı beklerken bağlantı kapanınca (sonra ${then === "sorgu" ? "bir sorgu daha" : "COMMIT"}): çağıran hemen düşer, ölü bağlantıya yazılmaz`, async () => {
      const label = `islem-bekleyen-${then}`;
      const uncaught = catchUncaught();
      try {
        await viaNeon(async (db) => {
          let finished = false;
          const tx = db.transaction(async (t) => {
            await t.insert(s.jobRuns).values({ job: "gunluk", message: label });
            proxy.closeAll("end");
            await pause(200); // Paraşüt'e istek gibi: bu sırada havuz bağlantıyı kapattı
            try {
              if (then === "sorgu") await t.update(s.jobRuns).set({ status: "ok" }).where(eq(s.jobRuns.message, label));
              return "bitti";
            } finally {
              finished = true;
            }
          });
          await assert.rejects(tx, isRawClosed);
          assert.equal(finished, false, "begin gövdeyi beklemeden reddedildi");
          await pause(600);
          assert.equal(finished, true);
          assert.deepEqual(uncaught.seen.map(String), [], "yakalanmamış hata yok");
          await poolStillServes(db, label);
        });
      } finally {
        uncaught.stop();
      }
      assert.equal((await direct.select().from(s.jobRuns).where(eq(s.jobRuns.message, label))).length, 0, "sunucu işlemi geri aldı");
    });
  }

  test("veritabanı 0,8 saniye yok (geçit sözsüz kapatır): hiçbir iş düşmez, her satır bir kez yazılır", async () => {
    const db = createDb(proxy.url, 5);
    try {
      await Promise.all(Array.from({ length: 5 }, () => db.execute(sql`select 1`)));
      proxy.kapali(true);
      proxy.closeAll("end");
      await pause(20);
      const once = proxy.stats.connections;
      const isler = Array.from({ length: 12 }, (_, i) => [
        db.select({ n: count() }).from(s.jobRuns).then(() => {}),
        db.insert(s.jobRuns).values({ job: "gunluk", message: `kesinti-yazim-${i}` }).then(() => {}),
        db.transaction(async (tx) => {
          await tx.insert(s.jobRuns).values({ job: "gunluk", message: `kesinti-islem-${i}` });
        }),
      ]).flat();
      const hepsi = Promise.all(isler);
      hepsi.catch(() => {});
      await pause(800);
      const deneme = proxy.stats.connections - once;
      assert.ok(deneme <= 5 * 10, `${deneme} bağlantı: denemeler arasında beklenir`);
      proxy.kapali(false);
      await within(5_000, "bütün işler", hepsi);
      const satirlar = await direct.select({ m: s.jobRuns.message }).from(s.jobRuns).where(sql`${s.jobRuns.message} like 'kesinti-%'`);
      const beklenen = Array.from({ length: 12 }, (_, i) => [`kesinti-yazim-${i}`, `kesinti-islem-${i}`]).flat();
      assert.deepEqual(satirlar.map((x) => x.m).sort(), beklenen.sort());
    } finally {
      proxy.kapali(false);
      await db.$client.end({ timeout: 5 });
    }
  });

  test("satırlar akarken kopan sorgunun yarım sonucu sonraki sorguya karışmaz", async () => {
    const db = createDb(proxy.url, 1);
    try {
      for (const kip of ["end", "reset"] as const) {
        await db.execute(sql`select 1`);
        const uzun = db.$client.unsafe("select i as n, repeat('x', 200) as y from generate_series(1, 200000) i, pg_sleep(0)").then(() => "bitti", (e: unknown) => connectionErrorCode(e));
        await proxy.akinca(200_000);
        proxy.closeAll(kip);
        assert.ok(CLOSED.has((await within(3_000, `kopan okuma (${kip})`, uzun)) ?? ""), kip);
        const rows = await within(3_000, `sonraki okuma (${kip})`, db.execute<{ x: number }>(sql`select 1 as x`));
        assert.deepEqual([...rows], [{ x: 1 }]);
      }
    } finally {
      await db.$client.end({ timeout: 5 });
    }
  });

  for (const kip of ["end", "reset"] as const) {
    test(`yedek ortada kopar (${kip === "end" ? "FIN" : "RST"}) ve veritabanı bir süre yok: yedek hemen düşer, sunucuda açık işlem kalmaz, sonraki yedek tamamlanır`, async () => {
      const { backupLines } = await import("../src/server/backup/core");
      const uncaught = catchUncaught();
      const db = createDb(proxy.url, 1);
      const secenek = { documents: false, createdBy: "test", app: "test" };
      try {
        const it = backupLines(db.$client, secenek);
        assert.match((await it.next()).value as string, /"format"/);
        await it.next();
        proxy.kapali(true);
        proxy.closeAll(kip);
        const t0 = Date.now();
        await assert.rejects(
          within(2_000, "kopan yedek", (async () => {
            while (!(await it.next()).done);
          })()),
          (e: unknown) => connectionErrorCode(e) !== null,
        );
        assert.ok(Date.now() - t0 < 1_000);
        proxy.kapali(false);
        await pause(100);
        const [{ n }] = await direct.execute<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and state like 'idle in transaction%'`);
        assert.equal(n, 0);
        const yeni = backupLines(db.$client, secenek);
        const oku = async () => {
          for (;;) {
            const r = await yeni.next();
            if (r.done) return r.value;
          }
        };
        assert.ok((await within(10_000, "sonraki yedek", oku())).rows > 0);
        assert.deepEqual(uncaught.seen.map(String), [], "yakalanmamış hata yok");
      } finally {
        proxy.kapali(false);
        uncaught.stop();
        await db.$client.end({ timeout: 5 });
      }
    });
  }

  test("yedeğin yazıldığı yer kopar (ECONNRESET), veritabanı bağlantısı sağlam: işlem geri alınır, bağlantı havuza döner", async () => {
    const { backupLines } = await import("../src/server/backup/core");
    const db = createDb(proxy.url, 1);
    try {
      const it = backupLines(db.$client, { documents: false, createdBy: "test", app: "test" });
      await it.next();
      // Akış okuyanın hatasını yedeğe böyle geçirir (Readable.from › generator.throw)
      const kopan = Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" });
      await assert.rejects(within(2_000, "yedek", it.throw(kopan)), (e: unknown) => e === kopan);
      const rows = await within(2_000, "aynı bağlantı", db.execute<{ x: string }>(sql`select current_setting('transaction_isolation') as x`));
      assert.deepEqual([...rows], [{ x: "read committed" }], "yedeğin işlemi açık kalmadı");
    } finally {
      await db.$client.end({ timeout: 0 });
    }
  });

  test("işlevin ömrü: ömür bitince boştaki bağlantılar kapanmış", async () => {
    // Canlıda 15–17 Aralık 2026: askıya alınan işlevde kalan bağlantı uyanışta CONNECT_TIMEOUT / AUTH_TIMEOUT / ETIMEDOUT
    // ile düşüyordu. Her sorgu isteğin waitUntil'ine idle_timeout + pay kadar eklenir: o bitince açık bağlantı yoktur
    for (let i = 0; i < 20 && proxy.acik() > 0; i++) await pause(100);
    assert.equal(proxy.acik(), 0, "önceki testlerden açık bağlantı yok");
    const kayitlar: Promise<unknown>[] = [];
    const g = globalThis as unknown as Record<symbol, unknown>;
    const sembol = Symbol.for("@vercel/request-context");
    g[sembol] = {
      get: () => ({
        waitUntil(p: Promise<unknown>) {
          kayitlar.push(p);
        },
      }),
    };
    const db = createDb(proxy.url, 2);
    try {
      await Promise.all([
        db.select({ n: count() }).from(s.jobRuns),
        db.select({ n: count() }).from(s.jobRuns),
        db.select({ id: s.jobRuns.id }).from(s.jobRuns).limit(1),
        db.transaction((tx) => tx.select({ n: count() }).from(s.jobRuns)),
      ]);
      assert.equal(kayitlar.length, 4, "üç sorgu ve bir işlem (işlemin sorguları begin'in kaydında)");
      assert.ok(proxy.acik() > 0, "sorgulardan sonra bağlantılar boşta açık");
      const t0 = Date.now();
      await Promise.all([...kayitlar]);
      assert.equal(proxy.acik(), 0, `ömür bitince (${Date.now() - t0} ms) boştaki bağlantılar kapanmış`);
      // Son okuma bağlamsız: arkasında kimsenin beklemediği 5,5 sn'lik bir kayıt kalmasın
      delete g[sembol];
      const [{ n }] = await db.select({ n: count() }).from(s.jobRuns);
      assert.ok(n >= 1, "havuz yeni bağlantıyla okumayı sürdürür");
    } finally {
      delete g[sembol];
      await db.$client.end({ timeout: 5 });
    }
  });

  test("günlük işin çalışma kaydı: Neon uyanırken bütün açılışlar düşse de startJobRun kaydı yazar (sahte 'çalışmadı' yok)", async () => {
    // startJobRun paylaşılan bağlantıyı (getDb, DATABASE_URL) kullanır: vekilin adresi verilir. "server-only" Next'in
    // sunucu derlemesi dışında hata fırlatır; test aynı modülü doğrudan çalıştırır.
    process.env.DATABASE_URL = proxy.url;
    const require = createRequire(import.meta.url);
    const marker = require.resolve("server-only");
    require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;
    const { getDb } = await import("../src/server/db");
    const { startJobRun } = await import("../src/server/jobs/runs");
    shared = getDb();
    warnings.length = 0;
    // İlk adımdaki üç paralel sorgunun üç açılışı da düşer (Neon o anda uyanıyor)
    proxy.fail(3);
    const errors: unknown[] = [];
    const realError = console.error;
    console.error = (...args: unknown[]) => void errors.push(args);
    let id: number | null;
    try {
      id = await startJobRun("parasut");
    } finally {
      console.error = realError;
    }
    assert.deepEqual(errors, [], "kayıt açılamadı hatası yok");
    assert.equal(typeof id, "number", "çalışma kaydı açıldı");
    const [run] = await direct.select().from(s.jobRuns).where(eq(s.jobRuns.id, id!));
    assert.deepEqual([run.job, run.status], ["parasut", "running"]);
    assert.equal(proxy.stats.refused, 3);
    assert.equal(warnings.filter((w) => w.includes("(AUTH_TIMEOUT)")).length, 3, warnings.join("\n"));
  });

  test("süreli okuma: süresi dolunca takılan ve sırada bekleyen sorgular kesilir, havuz boşalır; dışarıdaki sorguya dokunulmaz", async () => {
    const adres = Object.assign(new URL(SERVER_URL!), { pathname: `/${DB_NAME}` }).href;
    const havuz = createDb(adres, 3);
    const kilit = postgres(adres, { max: 1 });
    let birak = () => {};
    let tut!: () => void;
    const tutuldu = new Promise<void>((r) => (tut = r));
    const kilitli = kilit.begin(async (t) => {
      await t.unsafe("LOCK TABLE integration_state IN ACCESS EXCLUSIVE MODE");
      tut();
      await new Promise<void>((r) => (birak = r));
    });
    try {
      await tutuldu;
      const kod = (e: unknown) => ((e as { cause?: { code?: string } }).cause ?? (e as { code?: string })).code;
      let gec: Promise<unknown> = Promise.resolve();
      const basi = Date.now();
      const sonuclar = await sureliSorgular(400, async () => {
        // Süre dolduktan sonra başlatılan sorgu hiç gönderilmez
        gec = new Promise((r) => setTimeout(r, 600)).then(() => havuz.select().from(s.branches));
        gec.catch(() => {});
        return Promise.allSettled(Array.from({ length: 7 }, () => havuz.select().from(s.integrationState)));
      });
      assert.ok(Date.now() - basi < 2_000, `${Date.now() - basi} ms`);
      assert.deepEqual(sonuclar.map((r) => (r.status === "rejected" ? kod(r.reason) : r.status)), Array(7).fill("57014"));
      await assert.rejects(gec, (e) => kod(e) === "57014");
      const disarida = havuz.select({ n: count() }).from(s.integrationState);
      const oku = disarida.then((r) => r[0].n);
      assert.equal(await sureliSorgular(5_000, async () => (await havuz.execute<{ bir: number }>(sql`select 1 as bir`))[0].bir), 1, "havuzda yer var");
      await sureliSorgular(100, () => havuz.select().from(s.integrationState)).catch(() => {});
      birak();
      await kilitli;
      assert.equal(typeof (await oku), "number", "süresi olmayan sorgu kilidin bitmesini bekler");
    } finally {
      birak();
      await kilitli.catch(() => {});
      await Promise.all([kilit.end(), (havuz as unknown as { $client: { end(): Promise<void> } }).$client.end()]);
    }
  });
});
