// Veritabanı bağlantısı (src/server/db/index.ts, src/server/db/retry.ts): uyuyan bağlantının ilk sorgusu bir kez
// yeniden denenir (okuma her bağlantı hatasında, yazım yalnız bağlantı hiç kurulmadıysa: CONNECT_TIMEOUT ya da Neon'un
// "Authentication timed out"u; işlem içi sarılmaz), işlemin bağlantısı gövdede kapanınca ölü bağlantıya ne sorgu ne
// ROLLBACK / COMMIT gider, drizzle sorguları gerçekten bu yoldan gönderir, TLS sertifikası doğrulanır, canlı derleme
// havuzlu adresi de açar. Gerçek postgres.js ile Neon'un hataları: veritabani-baglanti-db.test.ts.
// Çalıştırma: npx tsx --test tests/veritabani-baglanti.test.ts

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { sql } from "drizzle-orm";
import { integer, pgTable, text } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";

import { KNOWN_ORPHANS, migrationReport, type JournalEntry } from "../scripts/migration-check";
import { createDb, sslOption } from "../src/server/db";
import { AUTH_TIMEOUT, connectionErrorCode, hataOzeti, isReadOnlyStatement, okumayiYinele, shouldRetry, withConnectionRetry, type DenemeSuresi, type RetryClient } from "../src/server/db/retry";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

/** postgres.js'in bağlantı hatası biçimi (src/errors.js › connection) */
const connErr = (code: string) => Object.assign(new Error(`write ${code} ep-ornek-pooler.c-7.eu-central-1.aws.neon.tech:5432`), { code, errno: code });

/**
 * Neon'un uyanırken verdiği hata (postgres.js PostgresError biçimi: sunucunun alanları nesneye kopyalanır). Canlıda 24
 * Ekim 2026: `[bugun] Failed query: select count(*) from "ingredients"` → cause "Authentication timed out", code 08P01.
 */
const authTimeout = (message = "Authentication timed out") =>
  Object.assign(new Error(message), { name: "PostgresError", severity_local: "FATAL", severity: "FATAL", code: "08P01" });

/**
 * Sahte istemci: unsafe() postgres.js gibi tembel bir yanıt döner (beklenince gönderilir, values() satır biçimini
 * seçer). `answer` her gönderimde çağrılır; Error dönerse sorgu o hatayla düşer.
 */
function fakeClient(answer: (query: string, n: number) => unknown) {
  const sent: { query: string; values: boolean; params: unknown }[] = [];
  const client = {
    options: { parsers: {} as Record<string, unknown>, serializers: {} as Record<string, unknown> },
    begin: (fn: () => string) => fn(),
    end: async () => "kapandı",
    unsafe(query: string, params?: unknown[]) {
      const send = (values: boolean) => {
        sent.push({ query, values, params });
        const r = answer(query, sent.length);
        return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
      };
      const lazy = (values: boolean): PromiseLike<unknown> => ({ then: (a, b) => send(values).then(a, b) });
      return { ...lazy(false), values: () => lazy(true) };
    },
  } satisfies RetryClient & Record<string, unknown>;
  return { client, sent };
}

test("bağlantı hatası: postgres.js'in kodları ve soket hataları; drizzle'ın sardığı hatada cause'a bakılır", () => {
  for (const code of ["CONNECTION_CLOSED", "CONNECTION_ENDED", "CONNECTION_DESTROYED", "CONNECT_TIMEOUT", "ECONNRESET", "ETIMEDOUT", "EPIPE"]) {
    assert.equal(connectionErrorCode(connErr(code)), code);
  }
  // DrizzleQueryError: "Failed query: …", asıl hata cause'ta (canlıdaki 22 Ekim hatası)
  const wrapped = Object.assign(new Error('Failed query: select "value" from "integration_state"'), { cause: connErr("CONNECT_TIMEOUT") });
  assert.equal(connectionErrorCode(wrapped), "CONNECT_TIMEOUT");
  // Veritabanının kendi hatası (tekil kayıt, tablo yok) bağlantı hatası değildir
  assert.equal(connectionErrorCode(Object.assign(new Error("duplicate key"), { code: "23505" })), null);
  assert.equal(connectionErrorCode(new Error("fetch failed")), null);
  assert.equal(connectionErrorCode(null), null);
  assert.equal(connectionErrorCode("CONNECTION_CLOSED"), null);
});

test("Neon'un kimlik doğrulama zaman aşımı (08P01 + mesaj) bağlantı hatasıdır; çıplak 08P01 değildir", () => {
  assert.equal(AUTH_TIMEOUT, "AUTH_TIMEOUT");
  assert.equal(connectionErrorCode(authTimeout()), AUTH_TIMEOUT);
  assert.equal(connectionErrorCode(authTimeout("authentication timed out")), AUTH_TIMEOUT, "büyük küçük harf");
  // Drizzle'ın sardığı hâli (canlıdaki biçim) ve düz nesne
  const wrapped = Object.assign(new Error('Failed query: select count(*) from "ingredients"'), { cause: authTimeout() });
  assert.equal(connectionErrorCode(wrapped), AUTH_TIMEOUT);
  assert.equal(connectionErrorCode({ cause: { code: "08P01", message: "Authentication timed out" } }), AUTH_TIMEOUT);
  // 08P01 genel protokol hatası kodudur: başka mesajla bağlantı hatası sayılmaz
  assert.equal(connectionErrorCode(authTimeout("invalid frontend message type 0")), null);
  assert.equal(connectionErrorCode({ cause: { code: "08P01", message: "expected password response, got message type 88" } }), null);
  assert.equal(connectionErrorCode({ code: "08P01" }), null, "mesajsız");
  // Aynı mesaj başka kodla da sayılmaz; 57P01 (yönetici kapattı) görülmedikçe dışarıda
  assert.equal(connectionErrorCode({ code: "28P01", message: "Authentication timed out" }), null);
  assert.equal(connectionErrorCode(Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01" })), null);
});

test("yalnız okuyan sorgu: SELECT / WITH; yazan, kilitleyen ya da sayaç ilerleten her şey yazım sayılır", () => {
  for (const q of [
    'select "id", "name" from "users" where "users"."id" = $1 limit $2',
    "SELECT 1",
    "  select 1",
    "/* sağlık */ select 1",
    "-- not\nselect 1",
    'with "x" as (select 1) select * from "x"',
    "(select 1) union (select 2)",
    'select "value" from "integration_state" where "integration_state"."key" = $1 limit $2',
    'select "updated_at", "updated_by" from "products"',
  ]) {
    assert.equal(isReadOnlyStatement(q), true, q);
  }
  for (const q of [
    'insert into "activity_log" ("user_name") values ($1)',
    'update "users" set "failed_logins" = 0',
    'delete from "photos" where "id" = $1',
    "with d as (delete from t returning *) select * from d",
    "with u as (update t set a = 1 returning *) select * from u",
    "select * from t for update",
    "select * from t for no key update",
    "select * from t for share",
    "select nextval('x')",
    "select setval(pg_get_serial_sequence('t', 'id'), 1)",
    "select pg_advisory_xact_lock(hashtext('karaoke-sync'))",
    "select set_config('a', 'b', false)",
    "select * into yeni from eski",
    "truncate t",
    "begin",
    "",
  ]) {
    assert.equal(isReadOnlyStatement(q), false, q);
  }
});

test("yeniden deneme kuralı: okuma her bağlantı hatasında; yazım yalnız bağlantı hiç kurulmadıysa (gönderilmedi)", () => {
  assert.equal(shouldRetry("select 1", connErr("CONNECTION_CLOSED")), true);
  assert.equal(shouldRetry("select 1", connErr("ETIMEDOUT")), true);
  assert.equal(shouldRetry("insert into t values (1)", connErr("CONNECTION_CLOSED")), false, "yazım sunucuya ulaşmış olabilir");
  assert.equal(shouldRetry("insert into t values (1)", connErr("ECONNRESET")), false);
  assert.equal(shouldRetry("insert into t values (1)", connErr("CONNECT_TIMEOUT")), true, "bağlantı kurulmadı: gönderilmedi");
  assert.equal(shouldRetry("select 1", Object.assign(new Error("relation does not exist"), { code: "42P01" })), false);
  // Neon'un kimlik doğrulama zaman aşımı: sorgu gönderilmedi, okuma da yazım da yeniden
  const neon = { cause: { code: "08P01", message: "Authentication timed out" } };
  assert.equal(shouldRetry('insert into "job_runs" ("job") values ($1)', neon), true, "bağlantı kurulmadı: yazım da");
  assert.equal(shouldRetry('select count(*) from "ingredients"', neon), true);
  assert.equal(shouldRetry('update "settings" set "value" = $1', authTimeout()), true);
  const other = { cause: { code: "08P01", message: "invalid frontend message type 0" } };
  assert.equal(shouldRetry("select 1", other), false, "başka mesajlı 08P01");
  assert.equal(shouldRetry("insert into t values (1)", other), false);
});

test("sarılı istemci: uyuyan bağlantının okuması bir kez daha gönderilir, values() korunur, başarısı döner", async () => {
  const { client, sent } = fakeClient((_q, n) => (n === 1 ? connErr("CONNECTION_CLOSED") : [{ ok: 1 }]));
  const retried: string[] = [];
  const db = withConnectionRetry(client, { delayMs: 0, onRetry: (code) => retried.push(code) });
  assert.deepEqual(await db.unsafe("select 1"), [{ ok: 1 }]);
  assert.equal(sent.length, 2);
  assert.deepEqual(retried, ["CONNECTION_CLOSED"]);

  const v = fakeClient((_q, n) => (n === 1 ? connErr("ECONNRESET") : [[1]]));
  assert.deepEqual(await withConnectionRetry(v.client, { delayMs: 0 }).unsafe("select 1").values(), [[1]]);
  assert.deepEqual(
    v.sent.map((x) => x.values),
    [true, true],
    "ikinci gönderim de satır dizisi ister",
  );
});

test("sarılı istemci: yazım yolda kopan bağlantıda yeniden gönderilmez; iki kez düşen okuma hatayı verir; tembel", async () => {
  const w = fakeClient(() => connErr("CONNECTION_CLOSED"));
  await assert.rejects(async () => await withConnectionRetry(w.client, { delayMs: 0 }).unsafe('insert into "t" values ($1)', [1]), /CONNECTION_CLOSED/);
  assert.equal(w.sent.length, 1, "yazım bir kez");

  const t = fakeClient((_q, n) => (n === 1 ? connErr("CONNECT_TIMEOUT") : []));
  assert.deepEqual(await withConnectionRetry(t.client, { delayMs: 0 }).unsafe('insert into "t" values ($1)', [1]), []);
  assert.equal(t.sent.length, 2, "bağlantı hiç kurulmadıysa yazım da yeniden");

  const r = fakeClient(() => connErr("CONNECTION_CLOSED"));
  await assert.rejects(async () => await withConnectionRetry(r.client, { delayMs: 0 }).unsafe("select 1"), /CONNECTION_CLOSED/);
  assert.equal(r.sent.length, 2, "en çok bir yeniden deneme");

  const pg = fakeClient(() => Object.assign(new Error("duplicate key"), { code: "23505" }));
  await assert.rejects(async () => await withConnectionRetry(pg.client, { delayMs: 0 }).unsafe("select 1"), /duplicate key/);
  assert.equal(pg.sent.length, 1, "veritabanının kendi hatası yeniden denenmez");

  // Yanıt beklenmeden gönderilmez; iki kez beklenen yanıt tek gönderimdir
  const lazy = fakeClient(() => [1]);
  const pending = withConnectionRetry(lazy.client, { delayMs: 0 }).unsafe("select 1");
  assert.equal(lazy.sent.length, 0);
  await pending;
  await pending;
  assert.equal(lazy.sent.length, 1);
});

test("sarılı istemci: Neon kimlik doğrulamada zaman aşımına düşünce okuma ve yazım bir kez daha gönderilir", async () => {
  const retried: string[] = [];
  const w = fakeClient((_q, n) => (n === 1 ? authTimeout() : [{ id: 1 }]));
  const db = withConnectionRetry(w.client, { delayMs: 0, onRetry: (code) => retried.push(code) });
  assert.deepEqual(await db.unsafe('insert into "job_runs" ("job") values ($1) returning "id"', ["parasut"]), [{ id: 1 }]);
  assert.equal(w.sent.length, 2, "yazım ikinci kez gönderildi");
  assert.deepEqual(w.sent[1].params, ["parasut"]);
  assert.deepEqual(retried, [AUTH_TIMEOUT], "günlükteki kod");

  const r = fakeClient((_q, n) => (n === 1 ? Object.assign(new Error("Failed query"), { cause: authTimeout() }) : [[3]]));
  assert.deepEqual(await withConnectionRetry(r.client, { delayMs: 0 }).unsafe('select count(*) from "ingredients"').values(), [[3]]);
  assert.equal(r.sent.length, 2);

  // İki kez düşerse hata çağırana gider; başka mesajlı 08P01 hiç yeniden denenmez
  const twice = fakeClient(() => authTimeout());
  await assert.rejects(async () => await withConnectionRetry(twice.client, { delayMs: 0 }).unsafe("select 1"), /Authentication timed out/);
  assert.equal(twice.sent.length, 2);
  const proto = fakeClient(() => authTimeout("invalid frontend message type 0"));
  await assert.rejects(async () => await withConnectionRetry(proto.client, { delayMs: 0 }).unsafe("select 1"), /invalid frontend message/);
  assert.equal(proto.sent.length, 1);
});

test("okumanın tamamı (okumayiYinele): bağlantı hatasında beklemeden sonra bir kez daha; öteki hata ve ikinci düşüş olduğu gibi", async () => {
  // Canlıda 15–16 Aralık 2026: şube kütüğünün sorgusu kendi yeniden denemesiyle birlikte CONNECT_TIMEOUT'a düşüyordu
  let n = 0;
  const kodlar: string[] = [];
  const iki = await okumayiYinele(async () => (++n === 1 ? Promise.reject(connErr("CONNECT_TIMEOUT")) : ["tuzla"]), { delayMs: 0, onRetry: (c) => kodlar.push(c) });
  assert.deepEqual([iki, n, kodlar], [["tuzla"], 2, ["CONNECT_TIMEOUT"]]);
  // drizzle'ın sardığı hata (cause) da bağlantı hatası sayılır
  n = 0;
  const sarili = Object.assign(new Error("Failed query: select 1"), { cause: connErr("ECONNRESET") });
  assert.deepEqual(await okumayiYinele(async () => (++n === 1 ? Promise.reject(sarili) : 7), { delayMs: 0 }), 7);
  // Bağlantı hatası olmayan hata yeniden denenmez
  n = 0;
  await assert.rejects(okumayiYinele(async () => (++n, Promise.reject(new Error("duplicate key"))), { delayMs: 0 }), /duplicate key/);
  assert.equal(n, 1);
  // İkinci deneme de düşerse onun hatası gider; üçüncü yok
  n = 0;
  await assert.rejects(okumayiYinele(async () => (++n, Promise.reject(connErr("CONNECT_TIMEOUT"))), { delayMs: 0 }), /CONNECT_TIMEOUT/);
  assert.equal(n, 2);
  // Beklemesiz başarı tek okumadır
  n = 0;
  assert.equal(await okumayiYinele(async () => (++n, "ok")), "ok");
  assert.equal(n, 1);
});

test("sarılı istemci: öteki her şey (seçenekler, kapatma) istemcinin kendisi; işlem istemcinin begin'ine gider", async () => {
  const { client } = fakeClient(() => []);
  const db = withConnectionRetry(client, { delayMs: 0 });
  assert.equal(db.options, client.options);
  assert.equal(await db.begin(() => "işlem"), "işlem");
  assert.equal(await db.end(), "kapandı");
});

/**
 * Sahte işlem: postgres.js'in begin([seçenekler], gövde) biçimi. `answer` her açılışta çağrılır; Error dönerse BEGIN o
 * hatayla düşer (gövde çağrılmaz), "gövdede" dönerse gövde çağrılır ve ardından o hatayla düşülür (COMMIT kopmuş gibi).
 */
function fakeBegin(answer: (n: number) => Error | "gövdede" | null) {
  const calls: unknown[][] = [];
  let bodies = 0;
  const client = {
    unsafe: fakeClient(() => []).client.unsafe,
    async begin(...args: unknown[]) {
      calls.push(args.slice(0, -1));
      const fn = args[args.length - 1] as (sql: string) => unknown;
      const a = answer(calls.length);
      if (a instanceof Error) throw a;
      bodies++;
      const result = await fn("işlem-sql");
      if (a === "gövdede") throw connErr("CONNECTION_CLOSED");
      return result;
    },
  } satisfies RetryClient & Record<string, unknown>;
  return { client, calls, bodies: () => bodies };
}

test("işlem: BEGIN bağlantı hatasıyla düşer ve gövde çalışmadıysa bir kez daha açılır; gövde bir kez çalışır", async () => {
  for (const err of [authTimeout(), connErr("CONNECT_TIMEOUT"), connErr("CONNECTION_CLOSED"), connErr("ECONNRESET")]) {
    const retried: string[] = [];
    const f = fakeBegin((n) => (n === 1 ? err : null));
    const db = withConnectionRetry(f.client, { delayMs: 0, onRetry: (code, q) => retried.push(`${code} ${q}`) });
    assert.equal(await db.begin("isolation level serializable", (sql: unknown) => `gövde ${String(sql)}`), "gövde işlem-sql");
    assert.equal(f.bodies(), 1, err.message);
    assert.deepEqual(f.calls, [["isolation level serializable"], ["isolation level serializable"]], "seçenekler ikinci açılışta da");
    assert.equal(retried.length, 1);
    assert.match(retried[0], /^(AUTH_TIMEOUT|CONNECT_TIMEOUT|CONNECTION_CLOSED|ECONNRESET) begin$/);
  }
  // Seçeneksiz biçim
  const plain = fakeBegin((n) => (n === 1 ? authTimeout() : null));
  assert.equal(await withConnectionRetry(plain.client, { delayMs: 0 }).begin(() => 7), 7);
  assert.deepEqual(plain.calls, [[], []]);
});

test("işlem: gövde çalıştıysa, hata bağlantı hatası değilse ya da ikinci açılış da düşerse yeniden denenmez", async () => {
  // Gövde çalıştı, sonra bağlantı koptu (COMMIT gitmiş olabilir): ikinci kez çalıştırılmaz
  const ran = fakeBegin(() => "gövdede");
  await assert.rejects(async () => await withConnectionRetry(ran.client, { delayMs: 0 }).begin(() => "x"), /CONNECTION_CLOSED/);
  assert.deepEqual([ran.calls.length, ran.bodies()], [1, 1]);
  // Gövdenin kendi hatası (bağlantı hatası da olsa) gövde çalıştığı için gider
  const inner = fakeBegin(() => null);
  await assert.rejects(
    async () =>
      await withConnectionRetry(inner.client, { delayMs: 0 }).begin(() => {
        throw authTimeout();
      }),
    /Authentication timed out/,
  );
  assert.equal(inner.calls.length, 1);
  // Veritabanının kendi hatası ve başka mesajlı 08P01
  for (const err of [Object.assign(new Error("deadlock detected"), { code: "40P01" }), authTimeout("invalid frontend message type 0")]) {
    const f = fakeBegin(() => err);
    await assert.rejects(async () => await withConnectionRetry(f.client, { delayMs: 0 }).begin(() => "x"), (e: unknown) => e === err);
    assert.deepEqual([f.calls.length, f.bodies()], [1, 0]);
  }
  // En çok bir yeniden açılış
  const twice = fakeBegin(() => authTimeout());
  await assert.rejects(async () => await withConnectionRetry(twice.client, { delayMs: 0 }).begin(() => "x"), /Authentication timed out/);
  assert.deepEqual([twice.calls.length, twice.bodies()], [2, 0]);
});

/** Sorgu cevapsız kalır: bağlantı kapanınca bağlantı hatasıyla düşer */
const HOLD = Symbol("cevapsız");
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Gövdenin işlem istemcisi (postgres.js'in kapsamdaki sql'i; drizzle'ın kullandığı iki yöntem) */
type TxSql = { unsafe(q: string): PromiseLike<unknown> & { values(): PromiseLike<unknown> }; savepoint(fn: (sql: TxSql) => unknown): Promise<unknown> };

/**
 * Sahte postgres.js işlemi (node_modules/postgres/cjs/src/index.js › begin/scope): BEGIN gönderilir, gövde kapsamın
 * `sql`'iyle çalışır; gövde düşerse ROLLBACK, biterse COMMIT gönderilir; begin kapsamla bağlantının kapanışı (onclose)
 * arasında yarışır. savepoint(gövde) "savepoint sN" gönderir, iç gövde düşerse "rollback to sN". `close("fin")`
 * uçuştaki sorguları ve begin'i aynı anda CONNECTION_CLOSED'la reddeder (connection.js › closed()); `close("rst")`
 * sorguları önce ECONNRESET'le, begin'i 20 ms sonra (soketin "close"u ayrı turda gelir). Kapandıktan sonra bağlantıya
 * giden her ifade `afterClose`'a yazılır ve hiç sonuçlanmaz: postgres.js'te ölü sokete yazımdır (canlıdaki TypeError
 * ve bozulan havuz yuvası).
 */
function fakeTxClient(answer: (query: string, asValues: boolean) => unknown = () => []) {
  const wire: string[] = [];
  const afterClose: string[] = [];
  let closed = false;
  let inflight: ((e: unknown) => void)[] = [];
  let onclose: ((e: unknown) => void) | null = null;
  const send = (query: string, asValues = false): Promise<unknown> => {
    if (closed) {
      afterClose.push(query);
      return new Promise(() => {});
    }
    wire.push(query);
    const r = answer(query, asValues);
    if (r === HOLD) return new Promise((_, reject) => inflight.push(reject));
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
  };
  const lazy = (query: string) => {
    let asValues = false;
    const pending = {
      values() {
        asValues = true;
        return pending;
      },
      then: <A, B>(a?: ((v: unknown) => A | PromiseLike<A>) | null, b?: ((e: unknown) => B | PromiseLike<B>) | null) => send(query, asValues).then(a, b),
    };
    return pending;
  };
  const scopeSql = (depth: number): TxSql => ({
    unsafe: (q: string) => lazy(q),
    async savepoint(fn: (sql: TxSql) => unknown) {
      await send(`savepoint s${depth}`);
      try {
        return await fn(scopeSql(depth + 1));
      } catch (e) {
        await send(`rollback to s${depth}`);
        throw e;
      }
    },
  });
  const conn = {
    wire,
    afterClose,
    close(mode: "fin" | "rst") {
      closed = true;
      const rejects = inflight;
      inflight = [];
      for (const reject of rejects) reject(connErr(mode === "fin" ? "CONNECTION_CLOSED" : "ECONNRESET"));
      if (mode === "fin") onclose?.(connErr("CONNECTION_CLOSED"));
      else setTimeout(() => onclose?.(connErr("CONNECTION_CLOSED")), 20);
    },
    client: {
      options: { parsers: {} as Record<string, unknown>, serializers: {} as Record<string, unknown> },
      unsafe: (q: string) => lazy(q),
      async begin(...args: unknown[]) {
        const fn = args[args.length - 1] as (sql: TxSql) => unknown;
        await send("begin");
        const scope = async () => {
          let result: unknown;
          try {
            result = await fn(scopeSql(0));
          } catch (e) {
            await send("rollback");
            throw e;
          }
          await send("commit");
          return result;
        };
        return await Promise.race([scope(), new Promise((_, reject) => (onclose = reject))]);
      },
    } satisfies RetryClient & Record<string, unknown>,
  };
  return conn;
}

/** Sorgu gönderilince cevapsız kalır, bağlantı bir sonraki turda kapanır */
function closeOn(match: string, mode: "fin" | "rst") {
  const conn: ReturnType<typeof fakeTxClient> = fakeTxClient((q) => {
    if (q !== match) return [];
    setImmediate(() => conn.close(mode));
    return HOLD;
  });
  return conn;
}

const isClosed = (e: unknown) => connectionErrorCode(e) === "CONNECTION_CLOSED";

test("işlem: bağlantı gövdenin sorgusunda kapanınca (FIN) begin düşer; ölü bağlantıya ROLLBACK ya da sonraki sorgu gitmez", async () => {
  // Canlıdaki sıra (20 ve 28 Ekim 2026): BEGIN geçti, gövdenin sorgusu uçuşta, havuz soketi kapattı
  const conn = closeOn("select ilk", "fin");
  let bodies = 0;
  await assert.rejects(
    withConnectionRetry(conn.client, { delayMs: 0 }).begin(async (sql: TxSql) => {
      bodies++;
      await sql.unsafe("select ilk");
      await sql.unsafe("insert sonra");
    }),
    isClosed,
  );
  await pause(400);
  assert.equal(bodies, 1, "gövde çalıştı: yeniden denenmez");
  assert.deepEqual(conn.wire, ["begin", "select ilk"]);
  assert.deepEqual(conn.afterClose, [], "ölü bağlantıya ROLLBACK yazılmadı");

  // Gövde hatayı yakalayıp devam ederse sonraki sorgusu gönderilmez, bağlantı hatasıyla reddedilir; gövde başarıyla
  // bitse de COMMIT yazılmaz
  const caught = closeOn("select ilk", "fin");
  const seen: unknown[] = [];
  await assert.rejects(
    withConnectionRetry(caught.client, { delayMs: 0 }).begin(async (sql: TxSql) => {
      await sql.unsafe("select ilk").then(undefined, (e: unknown) => seen.push(e));
      await sql.unsafe("insert sonra").then(undefined, (e: unknown) => seen.push(e));
      return "bitti";
    }),
    isClosed,
  );
  await pause(400);
  assert.deepEqual(caught.wire, ["begin", "select ilk"]);
  assert.deepEqual(caught.afterClose, [], "ne sorgu ne COMMIT");
  assert.deepEqual(seen.map(connectionErrorCode), ["CONNECTION_CLOSED", "CONNECTION_CLOSED"]);
});

test("işlem: gövde dışarıyı beklerken bağlantı kapanırsa çağıran hemen hatayı alır; sonraki sorgu ve COMMIT gitmez", async () => {
  for (const then of ["sorgu", "dön", "hata"] as const) {
    const conn = fakeTxClient();
    let release!: () => void;
    const outside = new Promise<void>((resolve) => (release = resolve));
    let finished = false;
    const tx = withConnectionRetry(conn.client, { delayMs: 0 }).begin(async (sql: TxSql) => {
      await sql.unsafe("select ilk");
      await outside; // Paraşüt'e istek gibi
      try {
        if (then === "sorgu") await sql.unsafe("insert sonra");
        if (then === "hata") throw new Error("gövdenin kendi hatası");
        return "bitti";
      } finally {
        finished = true;
      }
    });
    await pause(10);
    conn.close("fin");
    await assert.rejects(tx, isClosed);
    assert.equal(finished, false, "begin gövdeyi beklemeden reddedildi");
    release();
    await pause(400);
    assert.equal(finished, true);
    assert.deepEqual(conn.wire, ["begin", "select ilk"], then);
    assert.deepEqual(conn.afterClose, [], `${then}: ölü bağlantıya yazım yok`);
  }
});

test("işlem: RST'de sorgu önce ECONNRESET'le düşer, kapanış sonra gelir; o arada ROLLBACK ya da yeni sorgu gönderilmez", async () => {
  // Gövde hatayı geçirir / yakalayıp başka hatayla düşer (waste/core.ts: resolveWasteTarget(...).catch(() => null)) /
  // yakalayıp yeni sorgu gönderir
  for (const how of ["geçir", "başka hata", "yeni sorgu"] as const) {
    const conn = closeOn("select ilk", "rst");
    const seen: unknown[] = [];
    await assert.rejects(
      withConnectionRetry(conn.client, { delayMs: 0 }).begin(async (sql: TxSql) => {
        if (how === "geçir") return await sql.unsafe("select ilk");
        const first = await sql.unsafe("select ilk").then(undefined, (e: unknown) => (seen.push(e), null));
        if (how === "başka hata" && first === null) throw new Error("Kalem silinmiş");
        await sql.unsafe("insert sonra").then(undefined, (e: unknown) => seen.push(e));
        return "bitti";
      }),
      isClosed,
    );
    await pause(400);
    assert.deepEqual(conn.wire, ["begin", "select ilk"], how);
    assert.deepEqual(conn.afterClose, [], `${how}: ROLLBACK / COMMIT yok`);
    if (how === "yeni sorgu") assert.deepEqual(seen.map(connectionErrorCode), ["ECONNRESET", "ECONNRESET"], "ikinci sorgu ilk hatayla reddedildi");
  }
});

test("işlem: bağlantı canlıyken gövdenin hatası ROLLBACK'le, sonucu COMMIT'le döner; values() korunur", async () => {
  const ok = fakeTxClient((q, asValues) => (q === "select ilk" ? (asValues ? [[1]] : [{ n: 1 }]) : []));
  const db = withConnectionRetry(ok.client, { delayMs: 0 });
  assert.deepEqual(await db.begin(async (sql: TxSql) => [await sql.unsafe("select ilk"), await sql.unsafe("select ilk").values()]), [[{ n: 1 }], [[1]]]);
  assert.deepEqual(ok.wire, ["begin", "select ilk", "select ilk", "commit"]);

  const own = new Error("deadlock detected");
  const failed = fakeTxClient((q) => (q === "update" ? own : []));
  await assert.rejects(
    withConnectionRetry(failed.client, { delayMs: 0 }).begin(async (sql: TxSql) => {
      await sql.unsafe("update");
    }),
    (e: unknown) => e === own,
  );
  assert.deepEqual(failed.wire, ["begin", "update", "rollback"]);

  // Başka bir yerden gelen bağlantı hatası (işlemin bağlantısı canlı): kapanış kısa süre beklenir, gelmeyince ROLLBACK
  // canlı bağlantıya gider ve hata olduğu gibi çağırana döner
  const other = connErr("CONNECT_TIMEOUT");
  const live = fakeTxClient();
  const t0 = Date.now();
  await assert.rejects(
    withConnectionRetry(live.client, { delayMs: 0 }).begin(async (sql: TxSql) => {
      await sql.unsafe("select ilk");
      throw other;
    }),
    (e: unknown) => e === other,
  );
  assert.ok(Date.now() - t0 >= 200, "kapanış beklendi");
  assert.deepEqual(live.wire, ["begin", "select ilk", "rollback"]);
  assert.deepEqual(live.afterClose, []);
});

test("işlem: iç içe işlem (savepoint) de korumalı; bağlantı kapandıktan sonra savepoint gönderilmez", async () => {
  const inner = closeOn("select içte", "fin");
  await assert.rejects(
    withConnectionRetry(inner.client, { delayMs: 0 }).begin(async (sql: TxSql) => {
      await sql.unsafe("select ilk");
      await sql.savepoint(async (sp) => {
        await sp.unsafe("select içte");
        await sp.unsafe("insert içte");
      });
    }),
    isClosed,
  );
  await pause(400);
  assert.deepEqual(inner.wire, ["begin", "select ilk", "savepoint s0", "select içte"]);
  assert.deepEqual(inner.afterClose, [], "ne ROLLBACK TO ne ROLLBACK");

  const late = fakeTxClient();
  let release!: () => void;
  const outside = new Promise<void>((resolve) => (release = resolve));
  const seen: unknown[] = [];
  const tx = withConnectionRetry(late.client, { delayMs: 0 }).begin(async (sql: TxSql) => {
    await outside;
    await sql.savepoint(async (sp) => sp.unsafe("select içte")).catch((e: unknown) => seen.push(e));
  });
  await pause(10);
  late.close("fin");
  await assert.rejects(tx, isClosed);
  release();
  await pause(400);
  assert.deepEqual(late.wire, ["begin"]);
  assert.deepEqual(late.afterClose, []);
  assert.deepEqual(seen.map(connectionErrorCode), ["CONNECTION_CLOSED"]);
});

test("drizzle'ın işlemi: bağlantı gövdede kapanınca hata canlıdaki gibi sarılmamış CONNECTION_CLOSED; değerler values()'la okunur", async () => {
  const t = pgTable("t", { id: integer("id").primaryKey(), name: text("name") });
  const conn: ReturnType<typeof fakeTxClient> = fakeTxClient((q, asValues) => {
    if (q.startsWith("insert")) {
      setImmediate(() => conn.close("fin"));
      return HOLD;
    }
    return q.startsWith("select") && asValues ? [[7, "Latte"]] : [];
  });
  const db = drizzle(withConnectionRetry(conn.client as never, { delayMs: 0 }));
  const rows: unknown[] = [];
  await assert.rejects(
    db.transaction(async (tx) => {
      rows.push(...(await tx.select().from(t)));
      await tx.insert(t).values({ id: 8, name: "Mocha" });
      await tx.update(t).set({ name: "x" });
    }),
    (e: unknown) => {
      assert.ok(isClosed(e));
      assert.match((e as Error).message, /^write CONNECTION_CLOSED /, "drizzle'ın 'Failed query'si yok: begin'in yarışı");
      return true;
    },
  );
  await pause(400);
  assert.deepEqual(rows, [{ id: 7, name: "Latte" }]);
  assert.equal(conn.wire.length, 3, conn.wire.join(" | "));
  assert.match(conn.wire[2], /^insert into "t"/);
  assert.deepEqual(conn.afterClose, []);
});

test("drizzle bütün sorguları sarılı unsafe()'ten gönderir: execute ve select bir kez yeniden denenir", async () => {
  const t = pgTable("t", { id: integer("id").primaryKey(), name: text("name") });
  const { client, sent } = fakeClient((q, n) => (n % 2 === 1 ? connErr("CONNECTION_CLOSED") : q.startsWith("select 1") ? [{ "?column?": 1 }] : [[7, "Latte"]]));
  const db = drizzle(withConnectionRetry(client as never, { delayMs: 0 }));
  assert.deepEqual(await db.execute(sql`select 1`), [{ "?column?": 1 }]);
  assert.deepEqual(await db.select().from(t), [{ id: 7, name: "Latte" }]);
  assert.equal(sent.length, 4);
  assert.deepEqual(
    sent.map((x) => x.values),
    [false, false, true, true],
  );
  // Yazım yeniden gönderilmez (drizzle hatayı sarar, asıl hata cause'ta)
  const w = fakeClient(() => connErr("CONNECTION_CLOSED"));
  const wdb = drizzle(withConnectionRetry(w.client as never, { delayMs: 0 }));
  await assert.rejects(wdb.insert(t).values({ id: 1, name: "x" }), (e: unknown) => connectionErrorCode(e) === "CONNECTION_CLOSED");
  assert.equal(w.sent.length, 1);
});

test("TLS: Neon'da sertifika doğrulanır; yerelde ve sslmode=disable'da yok; acil geri dönüş DATABASE_SSL=require", () => {
  const neon = "postgres://u:p@ep-ornek-pooler.c-7.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require";
  assert.equal(sslOption(neon, {}), "verify-full", "adresteki sslmode=require doğrulamayı kapatmaz");
  assert.equal(sslOption(neon, { DATABASE_SSL: "require" }), "require");
  assert.equal(sslOption(neon, { DATABASE_SSL: "verify-full" }), "verify-full");
  assert.equal(sslOption("postgres://postgres:postgres@localhost:5432/laffogato", {}), false);
  assert.equal(sslOption("postgres://u@127.0.0.1/x", {}), false);
  assert.equal(sslOption("postgres://u@db.example.com/x?sslmode=disable", {}), false);
});

test("havuzun ayarları: boşta 5 sn, en çok 5 dk, açılış 10 sn; TLS adrese göre (createDb, bağlantı açmadan)", () => {
  const ayar = (db: ReturnType<typeof createDb>) => {
    const o = db.$client.options as unknown as Record<string, unknown>;
    return { idle_timeout: o.idle_timeout, max_lifetime: o.max_lifetime, connect_timeout: o.connect_timeout, ssl: o.ssl, prepare: o.prepare, max: o.max };
  };
  const havuz = { idle_timeout: 5, max_lifetime: 5 * 60, connect_timeout: 10, prepare: false, max: 2 };
  const neon = "postgres://u:p@ep-ornek-pooler.c-7.eu-central-1.aws.neon.tech/neondb?sslmode=require";
  // postgres.js ilk sorguya kadar bağlanmaz: ayarlar okunur, ağa çıkılmaz
  assert.deepEqual(ayar(createDb(neon, 2)), { ...havuz, ssl: "verify-full" });
  assert.deepEqual(ayar(createDb("postgres://postgres:postgres@localhost:5432/laffogato", 2)), { ...havuz, ssl: false });
  const onceki = process.env.DATABASE_SSL;
  process.env.DATABASE_SSL = "require";
  try {
    assert.equal(ayar(createDb(neon, 2)).ssl, "require", "acil geri dönüş");
  } finally {
    if (onceki === undefined) delete process.env.DATABASE_SSL;
    else process.env.DATABASE_SSL = onceki;
  }
  // Drizzle'ın sorgularının sarılı istemciden gittiği, $client'ın sarılmadığı, sorguların isteğin ömrüne eklendiği ve
  // denemenin süresinin ayrı bilgi satırında yazıldığı gerçek postgres.js'le: tests/veritabani-baglanti-db.test.ts
});

test("canlı derlemenin bağlantı denetimi", () => {
  const pre = read("scripts/predeploy.ts");
  // Havuzlu bağlantı migration'dan önce: açılmazsa derleme şemayı değiştirmeden durur (eski sürüm yeni şemayla kalmasın)
  assert.match(pre, /await checkRuntimeConnection\(url\);\s*await runMigrations\(url, \{ hedef: yer \}\);[\s\S]{0,400}?await runSeed\(\{ url, hedef: yer, emptySkip: /);
  assert.ok(pre.indexOf("await checkRuntimeConnection(url);") < pre.indexOf("await runMigrations(url, {"));
  assert.match(pre, /if \(!url \|\| url === migrated\) return;/);
});

test("derleme günlüğü: bilinen eski önizleme kaydı uyarı yazmaz, yeni bir kayıt yazar", () => {
  const J: JournalEntry[] = [{ idx: 0, when: 1000, tag: "0000_ilk" }];
  assert.deepEqual([...KNOWN_ORPHANS], [1792621679613]);
  assert.equal(migrationReport(J, [1000, 1792621679613]).warning, null);
  const fresh = migrationReport(J, [1000, 1792621679613, 1792700000000]).warning ?? "";
  assert.match(fresh, /depoda olmayan 1 migration kaydı var \(created_at 1792700000000 = /);
  assert.equal(migrationReport(J, [1000]).ok, "✓ Veritabanı şeması güncel (1 migration)", "canlı derleme günlüğünün satırı aynı");
});

test("DEPLOY.md: gizli değerler yalnız Production (önizleme canlının veritabanını kullanır), TLS acil geri dönüşü yazılı", () => {
  const doc = read("docs/DEPLOY.md");
  assert.doesNotMatch(doc, /Environment Variables\*\* \(Production ve Preview\)/);
  const env = doc.slice(doc.indexOf("## 4. Ortam değişkenleri"), doc.indexOf("## 5."));
  assert.match(env, /gizli değerler\s+\*\*yalnız Production\*\*'a eklenir/);
  for (const name of ["AUTH_SECRET", "ADMIN_PASSWORD", "CRON_SECRET", "KARAOKE_SYNC_SECRET", "PARASUT_*"]) assert.ok(env.includes(`\`${name}\``), name);
  assert.match(env, /`MIGRATE_ON_PREVIEW=1` ile birlikte/);
  assert.match(env, /\| `DATABASE_SSL` \|/);
  assert.match(doc, /npm run db:reset -- --onay=<sunucu adı>/);
});

test("DEPLOY.md: Neon'un uyanışında yeniden deneme; günlükteki satır createDb'nin yazdığıyla aynı", () => {
  const doc = read("docs/DEPLOY.md").replace(/\s*\n\s*/g, " ");
  const s3 = doc.slice(doc.indexOf("## 3. Veritabanı (Neon)"), doc.indexOf("## 4."));
  assert.match(s3, /\*\*Uyuyan bağlantı ve Neon'un uyanışı\.\*\*/);
  assert.match(s3, /`08P01` "Authentication timed out"/);
  assert.match(s3, /`src\/server\/db\/retry\.ts`/);
  // createDb'nin onRetry satırı: belgede AUTH_TIMEOUT'la yazılan biçim
  assert.match(read("src/server/db/index.ts"), /console\.warn\(`\[db\] bağlantı yenilendi \(\$\{code\}\), sorgu yeniden gönderildi: \$\{query\.slice\(0, 80\)\}`\)/);
  assert.ok(s3.includes(`\`[db] bağlantı yenilendi (${AUTH_TIMEOUT}), sorgu yeniden gönderildi: …\``));
  // İşlemin ortasında kopan bağlantı: canlıdaki iki hata ve korumanın yeri
  assert.match(s3, /\*\*İşlemin ortasında kopan bağlantı \(28 Eki 2026\)\.\*\*/);
  assert.ok(s3.includes("`TypeError: Cannot read properties of null (reading 'write')`"));
  assert.ok(s3.includes("`write CONNECTION_CLOSED …-pooler…:5432`"));
});

test("DEPLOY.md § 8: Vercel Pro planı, Pro'nun doğrulanmış sınırları (bir günlük günlük, 7 günlük hata kümesi, dakikalık cron, günde 6000 dağıtım), kullanım şartı", async () => {
  const doc = read("docs/DEPLOY.md").replace(/\s*\n\s*/g, " ");
  const s8 = doc.slice(doc.indexOf("## 8. Plan ve günlükler (Vercel Pro)"));
  assert.ok(s8.startsWith("## 8."), "bölüm yok");
  for (const s of [
    "ücretli **Pro** planında (5 Aralık 2026'da Vercel'in faturalama kaydından okundu",
    "kişisel ve ticari olmayan kullanım",
    "Pro'daki değerler 17 Aralık 2026'da Vercel'in belgelerinden",
    "**Çalışma günlüğü bir gün.**",
    "Pro'da son bir günü tutar (Hobby'de bir saatti",
    "son 7 gün",
    "**Log drain kurulu değil.**",
    "Ayarlar › Günlük işler",
    "**Cron dakikasında.**",
    "`/api/cron/parasut` 07:30, `/api/cron/gunluk` 08:00",
    "**Günde en çok 6000 dağıtım** (saatte 450; Hobby'de günde 100'dü",
    "Instant Rollback Pro'da canlı alana bağlanmış her dağıtıma döner",
  ]) {
    assert.ok(s8.includes(s), `§ 8'de yok: ${s}`);
  }
  // Hobby döneminin "doğrulanmadı" ve "bir saat" iddiaları kalktı
  for (const s of ["tek tek doğrulanmadı", "Pro'daki süre doğrulanmadı", "Günde en çok 100 dağıtım", "**Cron günde bir ve saat esnek.**"]) {
    assert.ok(!s8.includes(s), `§ 8'de eski iddia kaldı: ${s}`);
  }
  // Andığı kurallar kodla aynı: cron saatleri vercel.json'da, "çalışmadı" beklemesi job-health'te
  const crons = (JSON.parse(read("vercel.json")) as { crons: { path: string; schedule: string }[] }).crons;
  assert.deepEqual(
    crons.map((c) => [c.path, c.schedule]),
    [
      ["/api/cron/parasut", "30 4 * * *"],
      ["/api/cron/gunluk", "0 5 * * *"],
    ],
  );
  const { GRACE_MIN } = await import("../src/lib/job-health");
  assert.match(s8, new RegExp(`pencerenin sonundan ${GRACE_MIN} dakika sonra \\(\`src/lib/job-health\\.ts\` › \`GRACE_MIN\`\\)`));
  for (const f of ["src/lib/job-health.ts", "src/server/jobs/capped.ts", "docs/planlar/KALAN-ISLER.md"]) assert.ok(s8.includes(`\`${f}\``) && read(f).length > 0, f);
  // Hata kancası var: belge onu söyler; kancanın istek gövdesi, çerez ve başlık taşımadığı tests/hata-kaydi.test.ts'te
  assert.ok(existsSync(join(process.cwd(), "src/instrumentation.ts")), "hata kancası");
  assert.match(s8, /\*\*Hata kancası var \(27 Kasım 2026\)\.\*\* `src\/instrumentation\.ts`/);
  assert.ok(s8.includes("Ayarlar › Hata kaydı") && existsSync(join(process.cwd(), "docs/HATA-KAYDI.md")), "Hata kaydı belgesi");
  // Sahibe soru 10 yanıtlandı: plan Pro
  assert.match(read("docs/planlar/KALAN-ISLER.md"), /10\. \*\*Vercel planı\*\* \(E-67, B05\): yanıtlandı; ekip Pro planında/);
});

test("işlevin ömrü (izle): gönderildiği anda bir kez; yeniden denemenin sonucuyla sonuçlanır; işlemde tek kayıt; fırlatan izle bozmaz", async () => {
  // Beklenmeden kayıt yok; ilk then'de eşzamanlı bir kez; aynı yanıt yeniden beklenince yeni kayıt yok
  const kayitlar: Promise<unknown>[] = [];
  const izle = (p: Promise<unknown>) => {
    kayitlar.push(p);
    return true;
  };
  const lazy = fakeClient(() => [1]);
  const db = withConnectionRetry(lazy.client, { delayMs: 0, izle });
  const pending = db.unsafe("select 1");
  assert.equal(kayitlar.length, 0, "beklenmeden kayıt yok");
  const ilk = pending.then((x) => x);
  assert.equal(kayitlar.length, 1, "ilk then'de, eşzamanlı");
  assert.deepEqual(await ilk, [1]);
  await pending;
  await pending;
  assert.equal(kayitlar.length, 1, "aynı yanıt tek kayıt");
  assert.equal(lazy.sent.length, 1);
  // values() yolu da bir kez
  assert.deepEqual(await db.unsafe("select 2").values(), [1]);
  assert.equal(kayitlar.length, 2);

  // Kayıtlı söz yeniden denemenin ikinci gönderiminden sonra sonuçlanır
  const r = fakeClient((_q, n) => (n === 1 ? connErr("CONNECTION_CLOSED") : [{ ok: 1 }]));
  const rk: Promise<unknown>[] = [];
  const rdb = withConnectionRetry(r.client, { delayMs: 0, izle: (p) => void rk.push(p) });
  const sonuc = rdb.unsafe("select 1").then((x) => x);
  assert.equal(rk.length, 1);
  const gorulen = rk[0].then(() => r.sent.length);
  assert.deepEqual(await sonuc, [{ ok: 1 }]);
  assert.equal(await gorulen, 2, "kayıtlı söz ikinci gönderimden sonra sonuçlandı");

  // İşlem: ilk BEGIN CONNECT_TIMEOUT'la düşer, ikincisi açılır; tek kayıt, begin'in sonucuyla sonuçlanır
  const f = fakeBegin((n) => (n === 1 ? connErr("CONNECT_TIMEOUT") : null));
  const bk: Promise<unknown>[] = [];
  const bdb = withConnectionRetry(f.client, {
    delayMs: 0,
    izle: (p) => {
      bk.push(p);
      return true;
    },
  });
  const bsonuc = await bdb.begin((sql: unknown) => `gövde ${String(sql)}`);
  assert.equal(bsonuc, "gövde işlem-sql");
  assert.equal(bk.length, 1, "işlemin tek kaydı");
  assert.equal(await bk[0], bsonuc);
  assert.equal(f.calls.length, 2);

  // Düşen sorgu: kayıt yine bir kez, kayıtlı söz de reddedilir
  const w = fakeClient(() => connErr("CONNECTION_CLOSED"));
  const wk: Promise<unknown>[] = [];
  const wdb = withConnectionRetry(w.client, { delayMs: 0, izle: (p) => void wk.push(p) });
  await assert.rejects(async () => await wdb.unsafe('insert into "t" values ($1)', [1]), /CONNECTION_CLOSED/);
  assert.equal(wk.length, 1);
  wk[0].catch(() => {});
  await assert.rejects(wk[0], /CONNECTION_CLOSED/);

  // Fırlatan izle ne sorguyu ne işlemi bozar
  const firlatan = () => {
    throw new Error("izle düştü");
  };
  const t = fakeClient((_q, n) => (n === 1 ? connErr("CONNECTION_CLOSED") : [{ ok: 2 }]));
  assert.deepEqual(await withConnectionRetry(t.client, { delayMs: 0, izle: firlatan }).unsafe("select 1"), [{ ok: 2 }]);
  assert.equal(t.sent.length, 2);
  const tb = fakeBegin((n) => (n === 1 ? authTimeout() : null));
  assert.equal(await withConnectionRetry(tb.client, { delayMs: 0, izle: firlatan }).begin(() => 7), 7);
  const tw = fakeClient(() => connErr("CONNECTION_CLOSED"));
  await assert.rejects(async () => await withConnectionRetry(tw.client, { delayMs: 0, izle: firlatan }).unsafe("select 1"), /CONNECTION_CLOSED/);
});

test("onRetry'nin süre bilgisi: düşen denemenin süresi (performance.now), ömür tutuluyor muydu; tek bağımsız değişkenli onRetry de çalışır", async () => {
  // İlk gönderim 40 ms sonra CONNECT_TIMEOUT'la düşer
  const yavas = () =>
    fakeClient((_q, n) => (n === 1 ? new Promise((_r, reject) => setTimeout(() => reject(connErr("CONNECT_TIMEOUT")), 40)) : [{ ok: 1 }]));
  const s1: (DenemeSuresi | undefined)[] = [];
  const a = yavas();
  assert.deepEqual(await withConnectionRetry(a.client, { delayMs: 0, onRetry: (_c, _q, sure) => void s1.push(sure) }).unsafe("select 1"), [{ ok: 1 }]);
  assert.equal(s1.length, 1);
  assert.ok(s1[0] !== undefined && s1[0].denemeMs >= 30, JSON.stringify(s1));
  assert.equal(s1[0].omur, false, "izle yok");

  const s2: (DenemeSuresi | undefined)[] = [];
  const b = yavas();
  await withConnectionRetry(b.client, { delayMs: 0, izle: () => true, onRetry: (_c, _q, sure) => void s2.push(sure) }).unsafe("select 1");
  assert.equal(s2[0]?.omur, true, "izle true döndü");
  assert.ok(s2[0].denemeMs >= 30, JSON.stringify(s2));

  // İşlemin onRetry'si de süreyi alır
  const s3: (DenemeSuresi | undefined)[] = [];
  const f = fakeBegin((n) => (n === 1 ? connErr("CONNECT_TIMEOUT") : null));
  assert.equal(await withConnectionRetry(f.client, { delayMs: 0, onRetry: (_c, q, sure) => void s3.push(q === "begin" ? sure : undefined) }).begin(() => 1), 1);
  assert.equal(s3.length, 1);
  assert.equal(typeof s3[0]?.denemeMs, "number");
  assert.equal(s3[0]?.omur, false);
  const s4: (DenemeSuresi | undefined)[] = [];
  const fi = fakeBegin((n) => (n === 1 ? connErr("CONNECT_TIMEOUT") : null));
  await withConnectionRetry(fi.client, { delayMs: 0, izle: () => true, onRetry: (_c, _q, sure) => void s4.push(sure) }).begin(() => 1);
  assert.equal(s4[0]?.omur, true);

  // Tek bağımsız değişkenli onRetry (branches.ts ve eski testler gibi)
  const kodlar: string[] = [];
  const c = yavas();
  assert.deepEqual(await withConnectionRetry(c.client, { delayMs: 0, onRetry: (code) => kodlar.push(code) }).unsafe("select 1"), [{ ok: 1 }]);
  assert.deepEqual(kodlar, ["CONNECT_TIMEOUT"]);
});

test("hataOzeti: bağlantı kodu, sebep zincirindeki digest, en içteki sebebin adı / kodu / ilk satırı; hiç fırlatmaz", () => {
  const drizzleHatasi = new Error('Failed query: select "id" from "branches"\nparams: ', { cause: connErr("CONNECT_TIMEOUT") });
  const o = hataOzeti(drizzleHatasi);
  assert.ok(o.includes("CONNECT_TIMEOUT"), o);
  assert.ok(o.includes("write CONNECT_TIMEOUT"), o);
  assert.ok(!o.includes("[CONNECT_TIMEOUT]"), `kod aynıysa yinelenmez: ${o}`);

  const ag = hataOzeti(Object.assign(new Error("x"), { code: "ENETUNREACH" }));
  assert.ok(ag.includes("[ENETUNREACH]"), ag);

  const asili = hataOzeti(Object.assign(new Error("şube kütüğü okunamadı; seçim Tümü'ye düştü"), { digest: "HANGING_PROMISE_REJECTION" }));
  assert.ok(asili.includes("digest HANGING_PROMISE_REJECTION"), asili);

  const uzun = hataOzeti(new Error(`${"a".repeat(300)}\nikinci satır`));
  assert.ok(!uzun.includes("ikinci"), "yalnız ilk satır");
  assert.ok(uzun.includes("a".repeat(160)) && !uzun.includes("a".repeat(161)), `en çok 160 karakter: ${uzun.length}`);
  const iki = hataOzeti(new Error("ilk satır\nikinci satır"));
  assert.ok(iki.includes("ilk satır") && !iki.includes("ikinci"), iki);

  for (const girdi of ["düz metin", null, undefined, 42, { message: 7 }]) {
    assert.doesNotThrow(() => hataOzeti(girdi));
    assert.equal(typeof hataOzeti(girdi), "string");
  }
});

// createDb'nin sorguları isteğin ömrüne eklediği (izle: canliTut), düşen denemenin süresini uyarıdan ayrı bir bilgi
// satırında yazdığı ve tek uyarı satırı: tests/veritabani-baglanti-db.test.ts (createDb, işlevin ömrü). Şubenin para
// birimi okunamayınca '[para] …' satırının sebebi (hataOzeti) ve asıl hatası: tests/para-bicimi-db.test.ts.
