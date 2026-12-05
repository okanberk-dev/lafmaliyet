// Sürekli stok defteri: mührün veritabanı düzeyindeki ikinci güvencesi, gerçek Postgres'te (docs/STOK-DEFTERI.md §10d, migration 0123).
//
// Kanıtlananlar (Tuzla ve Marina ayrı senaryo, aynı adımlar):
// 1. Geri yükleme istisnası satırın kendisine dayanır (`created_txid`, elle verilemez, sonra değişmez): aynı işlemde elle
//    set_config('stok_defteri.eklenen_donem_<id>', txid_current()) verilse de mühürlü döneme hareket eklenmez.
// 2. Aynı işlemde eklenen dönem (geri yükleme biçimi) fotoğrafsız mühürlü yazılır; ona hareket ve yeniden mühür kaydı eklenir.
//    Gerçek geri yükleme (yedek → boş veritabanı) son olmayan dönemin eski yeniden mühür kaydıyla ve fotoğrafsız eski mühürle de
//    geçer; satırlar aynı, istisna işlem bitince kalmaz.
// 3. Mühür (açık → mühürlü) girdi fotoğrafsız yazılmaz; fotoğraflı olağan mühür geçer. Fotoğrafsız eski mühürlü satır bozulmaz
//    (aynı değeri yazmak serbest) ama yeniden mühürlenmez.
// 4. Yalnız aynı işlemde eklenen dönem silinir: açık dönemi silip doğrudan mühürlü (fotoğrafsız) yeniden eklemek reddedilir.
// 5. Yalnız son mühürlü dönem yeniden mühürlenir: sonra mühürlenmiş dönem varsa yeniden mühür kaydı da (kayıttan sonra aynı işlemde
//    sonraki dönem mühürlense) özet değişikliği de reddedilir. Olağan yeniden mühür (kayıt + geçiş + sayım farkı + özet + sonraki
//    dönemin açılışı) geçer.
//
// Kendi geçici veritabanlarını açar (STOK_MUHUR_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_MUHUR_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/stok-defteri-muhur-guvence-db.test.ts

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_MUHUR_TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_guvence_${process.pid}`;
const RESTORE_DB = `laffogato_stok_guvence_geri_${process.pid}`;

/** Postgres hatasının iletisi (sürücü sarmalasa da) */
const dbError = (re: RegExp) => (e: unknown) => {
  const msg = `${(e as Error)?.message ?? ""} ${((e as { cause?: Error })?.cause?.message as string | undefined) ?? ""}`;
  assert.match(msg, re);
  return true;
};
const INSERT_DENIED = /mühürlü döneme yalnız yeniden mühürde sayım farkı satırı eklenir/;
const NO_PHOTO_SEAL = /mühür girdi fotoğrafı olmadan yazılmaz/;
const NO_PHOTO_RESEAL = /girdi fotoğrafı olmayan mühür yeniden mühürlenmez/;
const NOT_LAST = /yalnız şubenin son mühürlü dönemi yeniden mühürlenir/;
const DELETE_DENIED = /dönem silinmez \(yalnız aynı işlemde eklenen dönem silinir\)/;
// postgres.js jsonb parametresini kendisi JSON'a çevirir: nesne verilir (metin verilirse JSON metni olarak yazılır)
const PHOTO = { version: 1, walk: [], sheet: [], movedUntracked: [] };
const OPENING = { value: 10, items: [] };

describe("sürekli stok: mührün veritabanı güvencesi (0123)", { skip: !SERVER_URL && "STOK_MUHUR_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let q: postgres.Sql;
  let coffee = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    for (const name of [DB_NAME, RESTORE_DB]) {
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.unsafe(`CREATE DATABASE ${name}`);
    }
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-muhur-guvence-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Yönetici", passwordHash: "x", role: "admin" });
    [{ id: coffee }] = await db
      .insert(s.ingredients)
      .values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 400, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 })
      .returning({ id: s.ingredients.id });
    q = postgres(url.href, { max: 1, onnotice: () => {} });
  });

  after(async () => {
    await q?.end();
    await db?.$client.end();
    for (const name of [DB_NAME, RESTORE_DB]) await admin?.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin?.end();
  });

  const ROLLBACK = new Error("geri al");
  /** İşlemde `fn`, sonra geri al (hata `fn`'den geldiyse yukarı iletilir) */
  const rolled = (fn: (tx: postgres.TransactionSql) => Promise<unknown>) =>
    q
      .begin(async (tx) => {
        await fn(tx);
        throw ROLLBACK;
      })
      .catch((e) => {
        if (e !== ROLLBACK) throw e;
      });
  const addPeriod = async (sql: postgres.Sql | postgres.TransactionSql, branch: string, opening: string, extra: { status?: string; closing?: string; photo?: postgres.JSONValue; txid?: number } = {}) => {
    const [y, m] = opening.split("-").map(Number);
    const starts = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
    const status = extra.status ?? "acik";
    const [row] = await sql<{ id: number; created_txid: string; now: string }[]>`
      insert into stock_ledger_periods (branch_id, opening_count_month, starts_on, status, closing_count_month, opening_layers, summary, seal_inputs, sealed_at, created_by, created_txid)
      values (${branch}, ${opening}, ${starts}, ${status}, ${extra.closing ?? null}, ${q.json(OPENING)},
        ${status === "muhurlu" ? q.json({ eski: true }) : null}, ${extra.photo ? q.json(extra.photo) : null}, ${status === "muhurlu" ? new Date() : null}, 'test', ${extra.txid ?? 0})
      returning id, created_txid::text, txid_current()::text as now`;
    return row;
  };
  const seal = (id: number, closing: string, photo: postgres.JSONValue | null = PHOTO) =>
    q`update stock_ledger_periods set status = 'muhurlu', closing_count_month = ${closing}, summary = '{"ilk":true}'::jsonb, seal_inputs = ${photo === null ? null : q.json(photo)}, sealed_at = now(), sealed_by = 'test' where id = ${id}`;
  const move = (sql: postgres.Sql | postgres.TransactionSql, periodId: number, branch: string, kind = "sayim_farki") =>
    sql`insert into stock_ledger_moves (period_id, branch_id, ingredient_id, date, kind, qty, value, ref) values (${periodId}, ${branch}, ${coffee}, '2026-10-01', ${kind}, 1, 0.4, 'sayim:x#2')`;
  const resealRow = (sql: postgres.Sql | postgres.TransactionSql, periodId: number, nextId: number, branch: string) =>
    sql`insert into stock_ledger_reseals (period_id, next_period_id, branch_id, seal_no, previous_summary, previous_next_opening, changed_items, created_by)
      select ${periodId}, ${nextId}, ${branch}, coalesce((select max(seal_no) from stock_ledger_reseals where period_id = ${periodId}), 1) + 1, p.summary, n.opening_layers, 1, 'test'
      from stock_ledger_periods p, stock_ledger_periods n where p.id = ${periodId} and n.id = ${nextId}`;
  /** Olağan yeniden mührün yazımı (uygulamanın sırası): kayıt, aynı işlemde geçiş, sayım farkı, özet, sonraki dönemin açılışı */
  const reseal = async (tx: postgres.TransactionSql, periodId: number, nextId: number, branch: string, n: number) => {
    await resealRow(tx, periodId, nextId, branch);
    await tx`select set_config('stok_defteri.yeniden_muhur', ${String(periodId)}, true)`;
    await move(tx, periodId, branch);
    await tx`update stock_ledger_periods set summary = ${q.json({ yeniden: n })} where id = ${periodId}`;
    await tx`update stock_ledger_periods set opening_layers = ${q.json({ value: 10 + n, items: [] })} where id = ${nextId}`;
  };
  const sealedOf = async (branch: string) => {
    const rows = await q<{ id: number; summary: unknown; seal_inputs: unknown; created_txid: string }[]>`select id, summary, seal_inputs, created_txid::text from stock_ledger_periods where branch_id = ${branch} order by starts_on`;
    return rows;
  };

  for (const branch of ["tuzla", "marina"]) {
    test(`${branch}: elle set_config ile mühürlü döneme yazım reddedilir; fotoğrafsız mühür ve son olmayan dönemin yeniden mührü veritabanında reddedilir; olağan akış geçer`, async () => {
      // a. Fotoğrafsız eski mühürlü dönem (0122 öncesi biçim; geri yükleme gibi doğrudan eklenir). Satır bozulmaz: aynı değeri yazmak
      //    serbest; yeniden mühürlenmez
      const p0 = await addPeriod(q, branch, "2026-07", { status: "muhurlu", closing: "2026-08" });
      assert.equal(p0.created_txid, p0.now, "eski biçimli satır da eklendiği işlemin kimliğini alır");
      await q`update stock_ledger_periods set summary = summary, sealed_by = sealed_by where id = ${p0.id}`;

      // b. Açık dönem; elle verilen işlem kimliği geçmez (tetik eklendiği işleminkini yazar)
      const p1 = await addPeriod(q, branch, "2026-08", { txid: 12345 });
      assert.equal(p1.created_txid, p1.now, "created_txid = eklendiği işlem");
      await assert.rejects(resealRow(q, p0.id, p1.id, branch), dbError(NO_PHOTO_RESEAL), "fotoğrafsız eski mühür yeniden mühürlenmez");

      // c. Fotoğrafsız mühür reddedilir (SQL NULL; nesne olmayan JSON); fotoğraflı olağan mühür geçer
      await assert.rejects(seal(p1.id, "2026-09", null), dbError(NO_PHOTO_SEAL), "fotoğrafsız");
      await assert.rejects(seal(p1.id, "2026-09", "x"), dbError(NO_PHOTO_SEAL), "nesne olmayan fotoğraf");
      await seal(p1.id, "2026-09");
      const p2 = await addPeriod(q, branch, "2026-09");

      // d. Ekleyen işlemin kimliği değişmez (mühürlü ve açık dönemde)
      for (const id of [p1.id, p2.id]) {
        await assert.rejects(q`update stock_ledger_periods set created_txid = txid_current() where id = ${id}`, dbError(/dönemi ekleyen işlemin kimliği değişmez/));
      }

      // e. Elle set_config ile "aynı işlemde eklenen dönem" işareti artık geçmez (mühürlü yeni ve eski dönemde)
      for (const id of [p1.id, p0.id]) {
        await assert.rejects(
          rolled(async (tx) => {
            await tx`select set_config(${`stok_defteri.eklenen_donem_${id}`}, txid_current()::text, true)`;
            await move(tx, id, branch, "satis");
          }),
          dbError(INSERT_DENIED),
          `eklenen_donem işareti (${id})`,
        );
      }
      await assert.rejects(move(q, p1.id, branch), dbError(INSERT_DENIED), "izinsiz");

      // f. Olağan yeniden mühür (p1 son mühürlü) geçer: iki kez (#2, #3)
      await q.begin((tx) => reseal(tx, p1.id, p2.id, branch, 2));
      await q.begin((tx) => reseal(tx, p1.id, p2.id, branch, 3));
      assert.deepEqual((await sealedOf(branch)).find((r) => r.id === p1.id)?.summary, { yeniden: 3 });

      // g. Kayıttan sonra aynı işlemde sonraki dönem mühürlenirse özet değişmez (dönem tetiği de bakar)
      await assert.rejects(
        rolled(async (tx) => {
          await resealRow(tx, p1.id, p2.id, branch);
          await tx`select set_config('stok_defteri.yeniden_muhur', ${String(p1.id)}, true)`;
          await tx`update stock_ledger_periods set status = 'muhurlu', closing_count_month = '2026-10', summary = '{"ilk":true}'::jsonb, seal_inputs = ${q.json(PHOTO)} where id = ${p2.id}`;
          await tx`update stock_ledger_periods set summary = '{"yeniden":9}'::jsonb where id = ${p1.id}`;
        }),
        dbError(NOT_LAST),
        "kayıttan sonra sonraki dönem mühürlendi",
      );

      // h. Sonraki dönem mühürlenir; p1 artık son değil: kaydı reddedilir. p2 (son) yeniden mühürlenir (geri alınır)
      await seal(p2.id, "2026-10");
      const p3 = await addPeriod(q, branch, "2026-10");
      await assert.rejects(resealRow(q, p1.id, p2.id, branch), dbError(NOT_LAST), "son olmayan dönem");
      await assert.rejects(
        rolled((tx) => reseal(tx, p1.id, p2.id, branch, 4)),
        dbError(NOT_LAST),
        "son olmayan dönemin yeniden mührü (geçişle)",
      );
      await rolled((tx) => reseal(tx, p2.id, p3.id, branch, 2));

      // i. Geri yükleme biçimi: AYNI işlemde eklenen fotoğrafsız mühürlü döneme hareket ve yeniden mühür kaydı eklenir; aynı işlemde
      //    eski dönemin (p1) kaydı yine reddedilir; işlem bitince istisna kalmaz
      await assert.rejects(
        rolled(async (tx) => {
          const p4 = await addPeriod(tx, branch, "2026-11", { status: "muhurlu", closing: "2026-12" });
          await move(tx, p4.id, branch, "satis");
          await resealRow(tx, p4.id, p3.id, branch);
          await resealRow(tx, p1.id, p2.id, branch);
        }),
        dbError(NOT_LAST),
        "aynı işlemdeki yeni dönem eski dönemi açmaz",
      );
      await rolled(async (tx) => {
        const p4 = await addPeriod(tx, branch, "2026-11", { status: "muhurlu", closing: "2026-12" });
        await move(tx, p4.id, branch, "satis");
        await resealRow(tx, p4.id, p3.id, branch);
      });
      const [{ n }] = await q<{ n: number }[]>`select count(*)::int as n from stock_ledger_reseals where branch_id = ${branch}`;
      assert.equal(n, 2, "yalnız iki olağan yeniden mühür kaldı");

      // j. Açık dönem silinip aynı işlemde doğrudan mühürlü (fotoğrafsız, uydurma açılışla) yeniden eklenemez: aynı işlemde eklenmemiş
      //    dönem silinmez. Tek başına silmek de reddedilir; aynı işlemde eklenen dönem silinebilir
      await assert.rejects(
        rolled(async (tx) => {
          await tx`delete from stock_ledger_periods where id = ${p3.id}`;
          const fake = await addPeriod(tx, branch, "2026-10", { status: "muhurlu", closing: "2026-11" });
          await move(tx, fake.id, branch, "satis");
        }),
        dbError(DELETE_DENIED),
        "açık dönemi silip mühürlü yeniden eklemek",
      );
      await assert.rejects(q`delete from stock_ledger_periods where id = ${p3.id}`, dbError(DELETE_DENIED), "açık dönem silinmez");
      await rolled(async (tx) => {
        // Şubede açık dönem (p3) var; mühürlü dönem aynı işlemde de silinmez: durdurulmuş biçimde eklenir
        const p5 = await addPeriod(tx, branch, "2026-11", { status: "durduruldu" });
        const gone = await tx`delete from stock_ledger_periods where id = ${p5.id} returning id`;
        assert.equal(gone.length, 1, "aynı işlemde eklenen dönem silinir");
      });
      assert.equal((await sealedOf(branch)).length, 4, "dönemler yerinde");
    });
  }

  test("geri yükleme: son olmayan dönemin eski yeniden mühür kaydı ve fotoğrafsız eski mühürle yedek boş veritabanına yüklenir; satırlar aynı, istisna kalmaz", async () => {
    const { writeBackupFile, ident } = await import("../src/server/backup/core");
    const { readBackupFile, restoreBackup } = await import("../src/server/backup/restore");
    const TABLES = ["stock_ledger_periods", "stock_ledger_moves", "stock_ledger_reseals"];
    const fingerprint = async (sql: postgres.Sql, table: string) => {
      const [r] = await sql.unsafe<{ n: number; md5: string }[]>(
        // created_txid: eklendiği işlemin kimliği; geri yüklemede yenilenir
        `SELECT count(*)::int AS n, md5(coalesce(string_agg((to_jsonb(t) - 'created_txid')::text, '|' ORDER BY t.id), '')) AS md5 FROM public.${ident(table)} t`,
      );
      return `${r.n}:${r.md5}`;
    };
    const want = await Promise.all(TABLES.map((t) => fingerprint(q, t)));
    const [{ old }] = await q<{ old: number }[]>`select count(*)::int as old from stock_ledger_periods where status = 'muhurlu' and seal_inputs is null`;
    assert.equal(old, 2, "iki şubede fotoğrafsız eski mühür");
    const dir = mkdtempSync(join(tmpdir(), "laf-muhur-guvence-"));
    const targetUrl = new URL(SERVER_URL!);
    targetUrl.pathname = `/${RESTORE_DB}`;
    const target = (await import("../src/server/db")).createDb(targetUrl.href, 1).$client;
    const log = console.log;
    try {
      const file = join(dir, "yedek.jsonl.gz");
      await writeBackupFile(q, file, { documents: true, createdBy: "test", app: "test" });
      const backup = await readBackupFile(file);
      console.log = () => {};
      await restoreBackup(target, backup, { wipe: false });
      console.log = log;
      assert.deepEqual(await Promise.all(TABLES.map((t) => fingerprint(target, t))), want, "satırlar aynı");
      for (const branch of ["tuzla", "marina"]) {
        const [p1, p2] = await target<{ id: number }[]>`select id from stock_ledger_periods where branch_id = ${branch} and opening_count_month in ('2026-08', '2026-09') order by starts_on`;
        await assert.rejects(
          target.begin(async (tx) => {
            await tx`select set_config(${`stok_defteri.eklenen_donem_${p1.id}`}, txid_current()::text, true)`;
            await move(tx, p1.id, branch, "satis");
          }),
          dbError(INSERT_DENIED),
          `${branch}: geri yüklemeden sonra istisna yok`,
        );
        await assert.rejects(resealRow(target, p1.id, p2.id, branch), dbError(NOT_LAST), `${branch}: son olmayan dönem`);
      }
    } finally {
      console.log = log;
      await target.end();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
