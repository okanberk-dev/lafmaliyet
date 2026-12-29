// Düşen sorgunun hatası sorgunun değerlerini (e-posta, parola özeti, tutar) taşımaz: ne çalışma günlüğüne (Next'in ve
// console.error'ın yazdığı), ne hata kaydına, ne betiğin çıktısına. Arızayı bulmaya yarayan kalır: sorgunun kendisi, kod,
// tablo ve kısıt adı. src/server/db/degersiz-hata.ts; docs/HATA-KAYDI.md § 3.
//
// Buradaki sınamalar gerçek postgres.js ve drizzle ile, sahte sunucuya karşıdır (tests/helpers/sahte-postgres.ts); gerçek
// Postgres'in iletileri tests/sorgu-hatasi-degersiz-db.test.ts'te.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { inspect } from "node:util";

import { DrizzleQueryError, eq, sql } from "drizzle-orm";
import { build } from "esbuild";

import { actionErrorEntry, jobErrorEntry, requestErrorEntry, sanitizeEntry } from "../src/lib/error-log";
import { kapaliSinifi } from "../src/lib/veritabani-kapali";
import { createDb, type DB } from "../src/server/db";
import { sorguHatasiMi, sorguHatasiniTemizle } from "../src/server/db/degersiz-hata";
import { baglantiSinifi } from "../src/server/db/kapali";
import * as s from "../src/server/db/schema";

import { sahtePostgres, type SahtePostgres } from "./helpers/sahte-postgres";

/** Uydurma değerler: hiçbiri hiçbir çıktıda görünmemeli */
const DEGERLER = ["ayse@ornek.test", "Ayşe Uydurma", "scrypt$uydurma$ozet", "48215.75", "Uydurma Sokak"];
const KULLANICI = { email: DEGERLER[0], name: DEGERLER[1], passwordHash: DEGERLER[2], role: "staff" as const };

/** Günlüğe yazılabilecek her biçim: console.error (Next de bunu kullanır), yığın, ileti, JSON */
const gunluk = (e: unknown) => [inspect(e, { depth: 12 }), String((e as Error).stack), (e as Error).message, String(e), JSON.stringify(e)].join("\n");
const sizmaz = (e: unknown, nerede: string) => {
  for (const d of DEGERLER) assert.ok(!gunluk(e).includes(d), `${nerede}: "${d}" günlüğe düşüyor\n${gunluk(e)}`);
};
const hatasi = async (is: () => PromiseLike<unknown>): Promise<Error & { cause?: Record<string, unknown> }> => {
  try {
    await is();
  } catch (e) {
    return e as Error & { cause?: Record<string, unknown> };
  }
  throw new Error("hata bekleniyordu");
};

let sunucu: SahtePostgres;
let db: DB;
const AYNI_KAYIT = {
  kod: "23505",
  ileti: 'duplicate key value violates unique constraint "users_email_uq"',
  onem: "ERROR" as const,
  islev: "_bt_check_unique",
  ayrinti: `Key (lower(email))=(${DEGERLER[0]}) already exists.`,
  kisit: "users_email_uq",
};

before(async () => {
  sunucu = await sahtePostgres({ kod: "XX000", ileti: "başlangıç" });
  db = createDb(sunucu.url, 1);
});
after(async () => {
  await db.$client.end({ timeout: 1 });
  await sunucu.kapat();
});

test("sorgu: atılan hatada değer yok; sorgu, kod ve kısıt adı var", async () => {
  sunucu.sorguHatasi(AYNI_KAYIT);
  const e = await hatasi(() => db.insert(s.users).values(KULLANICI));
  sizmaz(e, "ekleme");
  assert.ok(e instanceof DrizzleQueryError);
  assert.match(e.message, /^Failed query: insert into "users" \("id", "email"[^]*\nparams: \[gizli\]$/);
  assert.match(String(e.stack), /^Error: Failed query: insert into "users"[^]*\n {4}at /, "yığının başı ve çerçeveleri duruyor");
  assert.deepEqual(e.params, []);
  const neden = e.cause!;
  assert.deepEqual([neden.code, neden.constraint_name, neden.message], ["23505", "users_email_uq", AYNI_KAYIT.ileti]);
  assert.equal(neden.detail, "Key (lower(email))=([gizli]) already exists.", "hangi alan çakıştı belli, değeri değil");
});

test("okuma, ilişkisel okuma, düzeltme, sayım, düz SQL ve değersiz sorgu", async () => {
  sunucu.sorguHatasi({ kod: "57014", ileti: "canceling statement due to statement timeout", onem: "ERROR", islev: "ProcessInterrupts" });
  const isler: Record<string, () => PromiseLike<unknown>> = {
    okuma: () => db.select().from(s.users).where(eq(s.users.email, DEGERLER[0])),
    iliskisel: () => db.query.users.findFirst({ where: eq(s.users.email, DEGERLER[0]) }),
    duzeltme: () => db.update(s.users).set({ passwordHash: DEGERLER[2] }).where(eq(s.users.name, DEGERLER[1])),
    sayim: () => db.$count(s.users, eq(s.users.email, DEGERLER[0])),
    "düz SQL": () => db.execute(sql`select ${DEGERLER[3]}::numeric, ${DEGERLER[4]}::text`),
  };
  for (const [ad, is] of Object.entries(isler)) {
    const e = await hatasi(is);
    sizmaz(e, ad);
    assert.match(e.message, /^Failed query: [^]+\nparams: \[gizli\]$/, ad);
    assert.equal(e.cause!.message, "canceling statement due to statement timeout");
  }
  assert.equal((await hatasi(() => db.execute(sql`select 1`))).message, "Failed query: select 1\nparams: ", "değeri olmayan sorgunun iletisi eskisi gibi");
});

test("işlemin içindeki sorgu: gövdede yakalanan hatada da değer yok", async () => {
  sunucu.sorguHatasi(AYNI_KAYIT);
  let icerideki: unknown = null;
  const e = await hatasi(() =>
    db.transaction(async (tx) => {
      try {
        await tx.insert(s.users).values(KULLANICI);
      } catch (hata) {
        icerideki = hata;
        sizmaz(hata, "gövdede yakalanan");
        throw hata;
      }
    }),
  );
  assert.equal(e, icerideki, "aynı nesne atılır");
  sizmaz(e, "işlemden çıkan");
});

test("Postgres'in iletisindeki değer (22 sınıfı), satırın dökümü ve JSON'un yeri de gitmez; ad ve kısıt kalır", async () => {
  sunucu.sorguHatasi({ kod: "22P02", ileti: `invalid input syntax for type numeric: "${DEGERLER[3]}, "x""`, onem: "ERROR", islev: "set_var_from_str", yer: `unnamed portal parameter $3 = '${DEGERLER[3]}'` });
  const sayi = await hatasi(() => db.execute(sql`select ${DEGERLER[3]}::numeric`));
  sizmaz(sayi, "22P02");
  assert.equal(sayi.cause!.message, 'invalid input syntax for type numeric: "[gizli]"');
  assert.equal(sayi.cause!.where, undefined);
  sunucu.sorguHatasi({ kod: "23514", ileti: 'new row for relation "users" violates check constraint "users_role_ck"', onem: "ERROR", islev: "ExecConstraints", ayrinti: `Failing row contains (7, ${DEGERLER[0]}, ${DEGERLER[2]}, null).`, kisit: "users_role_ck" });
  const kural = await hatasi(() => db.insert(s.users).values(KULLANICI));
  sizmaz(kural, "23514");
  assert.equal(kural.cause!.message, 'new row for relation "users" violates check constraint "users_role_ck"', "tablo ve kısıt adı kalır");
  assert.equal(kural.cause!.detail, undefined);
  // Yabancı anahtar: hangi alan, hangi tablo
  sunucu.sorguHatasi({ kod: "23503", ileti: 'insert or update on table "x" violates foreign key constraint "x_fk"', onem: "ERROR", islev: "ri_ReportViolation", ayrinti: `Key (user_id)=(${DEGERLER[3]}) is not present in table "users".`, kisit: "x_fk" });
  assert.equal((await hatasi(() => db.execute(sql`select ${1}`))).cause!.detail, 'Key (user_id)=([gizli]) is not present in table "users".');
});

test("veritabanı kapalı: sınıf ve hata kodu eskisi gibi, değer yok", async () => {
  sunucu.reddet({ kod: "XX000", ileti: "Your account or project has exceeded the compute time quota. Upgrade your plan to increase limits." });
  const kapali = createDb(sunucu.url, 1);
  try {
    for (const is of [() => kapali.select().from(s.users).where(eq(s.users.email, DEGERLER[0])), () => kapali.transaction((tx) => tx.insert(s.users).values(KULLANICI))]) {
      const e = await hatasi(is);
      sizmaz(e, "kapalı");
      assert.equal(baglantiSinifi(e), "kota");
      assert.equal(kapaliSinifi((e as { digest?: string }).digest), "kota");
    }
  } finally {
    await kapali.$client.end({ timeout: 1 });
  }
});

test("hata kaydı: sunucu, işlem ve sabah işi satırında değer yok, neden önce", async () => {
  sunucu.sorguHatasi({ kod: "22P02", ileti: `invalid input syntax for type integer: "${DEGERLER[1]}"`, onem: "ERROR", islev: "pg_strtoint32_safe" });
  const e = await hatasi(() => db.insert(s.users).values(KULLANICI));
  for (const kayit of [requestErrorEntry(e, { path: "/panel" }, {}), actionErrorEntry(e, "/panel"), jobErrorEntry(e, "sabah işi")]) {
    const satir = sanitizeEntry(kayit!);
    sizmaz(satir, "hata kaydı");
    assert.match(satir.message, /^invalid input syntax for type integer: "\[gizli\]"\nFailed query: insert into "users"/);
    assert.match(satir.name ?? "", /22P02/);
    assert.match(satir.stack ?? "", /^at /);
  }
});

test("başka hatalara dokunulmaz; donmuş nesne düşürmez; ikinci kez temizlemek değiştirmez", () => {
  const baska = Object.assign(new Error('Paraşüt: "Ayşe Uydurma" bulunamadı'), { code: "22P02", detail: "Key (a)=(b) already exists.", params: ["x"] });
  const once = inspect(baska);
  sorguHatasiniTemizle(baska);
  assert.equal(inspect(baska), once);
  for (const e of [null, undefined, "yazı", 5]) assert.doesNotThrow(() => sorguHatasiniTemizle(e));
  assert.doesNotThrow(() => sorguHatasiniTemizle(Object.freeze(new DrizzleQueryError("select $1", ["x"], new Error("neden")))));
  // Değerin içinde "$&" gibi yerine koyma işareti ve satır sonu olabilir
  const e = new DrizzleQueryError("select $1, $2", ["$& $1 $`\n    at Ayşe Uydurma (x.ts:1:1)", DEGERLER[0]], new Error("neden"));
  sorguHatasiniTemizle(e);
  sizmaz(e, "yerine koyma işareti");
  const bir = gunluk(e);
  sorguHatasiniTemizle(e);
  assert.equal(gunluk(e), bir);
});

test("canlı derleme sınıf adlarını kısaltır: küçültülmüş istemcinin hatasında da değer yok", async () => {
  // next build kodu küçültür: PostgresError'ın adı "l" gibi bir harfe döner. Aynı şey burada esbuild ile (tsx küçültmez)
  const klasor = mkdtempSync(path.join("node_modules", ".degersiz-"));
  try {
    const dosya = path.join(klasor, "db.mjs");
    await build({ entryPoints: ["src/server/db/index.ts"], outfile: dosya, bundle: true, minify: true, platform: "node", format: "esm", logLevel: "error", external: ["next", "next/*"], banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' } });
    const kucuk = (await import(pathToFileURL(path.resolve(dosya)).href)) as { createDb: typeof createDb };
    sunucu.sorguHatasi(AYNI_KAYIT);
    const kdb = kucuk.createDb(sunucu.url, 1);
    try {
      const ayni = await hatasi(() => kdb.insert(s.users).values(KULLANICI));
      assert.notEqual(ayni.cause!.name, "PostgresError", "ad gerçekten kısaldı, sınama bir şey gösteriyor");
      sizmaz(ayni, "küçültülmüş, aynı kayıt");
      assert.deepEqual([ayni.cause!.code, ayni.cause!.constraint_name, ayni.cause!.detail], ["23505", "users_email_uq", "Key (lower(email))=([gizli]) already exists."]);
    } finally {
      await kdb.$client.end({ timeout: 1 });
    }
    sunucu.sorguHatasi({ kod: "22P02", ileti: `invalid input syntax for type numeric: "${DEGERLER[1]}"`, onem: "ERROR", islev: "set_var_from_str" });
    const ikinci = kucuk.createDb(sunucu.url, 1);
    try {
      const sayi = await hatasi(() => ikinci.transaction((tx) => tx.execute(sql`select ${DEGERLER[1]}::numeric`)));
      sizmaz(sayi, "küçültülmüş, işlem içinde sayı");
      sizmaz(sanitizeEntry(requestErrorEntry(sayi, { path: "/panel" }, {})!), "küçültülmüş, hata kaydı");
    } finally {
      await ikinci.$client.end({ timeout: 1 });
    }
  } finally {
    rmSync(klasor, { recursive: true, force: true });
  }
});

test("sorgu hatası sınıfının adından değil alanlarından tanınır", () => {
  const pg = (name: string, ek: object) => Object.assign(new Error("x"), { name, ...ek });
  assert.equal(sorguHatasiMi(pg("l", { severity_local: "ERROR", code: "23505" })), true, "canlıda adı kısalmış");
  assert.equal(sorguHatasiMi(new Error("sarmalayan", { cause: pg("l", { severity_local: "ERROR", code: "23503" }) })), true, "sebep zincirinde");
  assert.equal(sorguHatasiMi(new DrizzleQueryError("select 1", [], new Error("neden"))), true);
  for (const e of [new Error("Paraşüt yanıt vermedi"), pg("PostgresError", {}), Object.assign(new Error("x"), { code: "ECONNRESET" }), null, "yazı"]) assert.equal(sorguHatasiMi(e), false);
});

test("panelin ve migration'ın istemcisi değersiz hata atar (kaynak)", () => {
  assert.match(readFileSync("src/server/db/index.ts", "utf8"), /kapaliIsaretli\(degersizHatalar\(db\)\)/);
  assert.match(readFileSync("scripts/migrate.ts", "utf8"), /return degersizHatalar\(drizzle\(client, \{ schema \}\)\)/);
});
