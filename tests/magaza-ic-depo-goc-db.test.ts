// Mağazanın iç depoları ve depo transferi (docs/MAGAZA-STOK.md › İç depolar ve depo transferi; göç `*_magaza_ic_depo.sql`),
// gerçek Postgres'te:
// - göç yalnız ekleme: her deyim izinli biçimlerden biri (yeni tablo, boş bırakılabilir sütun, kısıt, dizin ve tür ile kasa
//   bekleme nedeninin denetimini genişletmek için tam iki DROP CONSTRAINT); yasak sözcük yok;
// - göçten önce yazılmış sayım, mal kabul ve çıkış kayıtları göçten sonra bayt bayt aynı (yeni sütunlar boş);
// - göçten sonra geçerli transfer yazılır; aynı yerden aynı yere transfer (ikisi Mağaza dahil), transfer olmayan belgede
//   hedef, açılış sayımında depo ve bilinmeyen kasa nedeni reddedilir, `depo_yok` kabul edilir; deponun adı şubede büyük-küçük
//   harf ayrımsız tekil, kodu tekil ve biçimli; belgesi olan depo silinmez;
// - ikinci göç bir şey yapmaz.
//
// IC_DEPO_GOC_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler. Göç dosyası numarayla değil son ekiyle bulunur (numara zincire
// girdiği andaki ilk boş numaradır).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-ic-depo-goc-db.test.ts

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const SERVER_URL = process.env.IC_DEPO_GOC_TEST_DATABASE_URL;
const DB_NAME = `lm_ic_depo_goc_${process.pid}`;
const DOSYA = readdirSync("drizzle").find((f) => f.endsWith("_magaza_ic_depo.sql"));
const ETIKET = DOSYA?.replace(/\.sql$/, "");

/** Göçün izinli deyim biçimleri (spec 2.4): her deyim bunlardan birine tam uyar */
const IZINLI: RegExp[] = [
  /^CREATE TABLE "magaza_depolari" \(/,
  /^ALTER TABLE "magaza_stok_belgeleri" ADD COLUMN "(depo_id|hedef_depo_id)" integer;$/,
  /^ALTER TABLE "magaza_stok_ozetleri" ADD COLUMN "depo_bakiyeleri" jsonb;$/,
  /^ALTER TABLE "(magaza_depolari|magaza_stok_belgeleri|magaza_stok_ozetleri)" ADD CONSTRAINT "[a-z0-9_]+" (FOREIGN KEY|CHECK) /,
  /^CREATE (UNIQUE )?INDEX "[a-z0-9_]+" ON "(magaza_depolari|magaza_stok_belgeleri)" USING btree /,
  /^ALTER TABLE "magaza_stok_belgeleri" DROP CONSTRAINT "magaza_stok_belgeleri_(tur|kasa_durum)_ck";$/,
];

describe("iç depoların göçü, veritabanında", { skip: !SERVER_URL && "IC_DEPO_GOC_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let pg: postgres.Sql;
  let db: ReturnType<typeof drizzle>;
  let eskiGoc = "";
  /** Bu göç dahil, sonrakiler hariç: karşılaştırılan yalnız bu göçün etkisi */
  let buGoc = "";

  before(async () => {
    assert.ok(DOSYA && ETIKET, "göç dosyası (_magaza_ic_depo.sql) var");
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    pg = postgres(url.href, { max: 1, onnotice: () => {} });
    db = drizzle(pg);
    // Bir önceki göçte kalmış veritabanı: günlüğün bu göç ve sonraki girdileri çıkarılmış kopya
    eskiGoc = mkdtempSync(join(tmpdir(), "ic-depo-goc-"));
    cpSync("drizzle", eskiGoc, { recursive: true });
    const gunluk = JSON.parse(readFileSync(join(eskiGoc, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
    const sira = gunluk.entries.findIndex((e) => e.tag === ETIKET);
    assert.ok(sira > 0, "göç günlükte");
    buGoc = mkdtempSync(join(tmpdir(), "ic-depo-goc-bu-"));
    cpSync("drizzle", buGoc, { recursive: true });
    writeFileSync(join(buGoc, "meta/_journal.json"), JSON.stringify({ ...gunluk, entries: gunluk.entries.slice(0, sira + 1) }));
    gunluk.entries.splice(sira);
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify(gunluk));
    await migrate(db, { migrationsFolder: eskiGoc });
  });

  after(async () => {
    await pg?.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
    for (const klasor of [eskiGoc, buGoc]) if (klasor) rmSync(klasor, { recursive: true, force: true });
  });

  test("dosya: yalnız ekleme; her deyim izinli biçimde; tam iki DROP CONSTRAINT ve ikisi de aynı dosyada yeniden kurulur", () => {
    const ifadeler = readFileSync(join("drizzle", DOSYA!), "utf8")
      .split("--> statement-breakpoint")
      .map((x) => x.replace(/^--.*$/gm, "").trim())
      .filter(Boolean);
    assert.ok(ifadeler.length > 10);
    for (const x of ifadeler) assert.ok(IZINLI.some((r) => r.test(x)), `izinli olmayan deyim: ${x.slice(0, 160)}`);
    const hepsi = ifadeler.join("\n");
    // Yabancı anahtarın "ON DELETE" ve "ON UPDATE" yan tümceleri veri yazmaz; yasak olan veri deyimleri ve yıkıcı şema deyimleri
    assert.doesNotMatch(hepsi, /\b(UPDATE\s+"?\w+"?\s+SET|DELETE\s+FROM|INSERT\s+INTO|TRUNCATE|DROP TABLE|DROP COLUMN|DROP INDEX|RENAME|ALTER COLUMN|SET NOT NULL|SET DEFAULT)\b/i);
    const dusen = ifadeler.filter((x) => /DROP CONSTRAINT/.test(x)).map((x) => x.match(/DROP CONSTRAINT "([a-z_]+)"/)![1]);
    assert.deepEqual(dusen.sort(), ["magaza_stok_belgeleri_kasa_durum_ck", "magaza_stok_belgeleri_tur_ck"]);
    for (const ad of dusen) assert.ok(ifadeler.some((x) => x.includes(`ADD CONSTRAINT "${ad}" CHECK`)), `${ad} yeniden kurulur`);
    // Yeni sütunlar boş bırakılabilir ve varsayılansız (eski kayıtlar Mağaza'da kalır)
    assert.doesNotMatch(hepsi, /ADD COLUMN "(depo_id|hedef_depo_id|depo_bakiyeleri)" [a-z]+ (NOT NULL|DEFAULT)/i);
  });

  test("dolu tablonun kayıtları bayt bayt aynı; transfer ve depo kuralları göçten sonra veritabanında", async () => {
    // Bir önceki göçün şemasında dolu tablo: Kenya mağazası; sayım, mal kabul ve her durumda çıkış; özet
    await pg.unsafe(`
      INSERT INTO branches (id, name, sort_order, kind, pos_source, active, country, currency, business_type, sector, locale, features)
      VALUES ('nairobi', 'Nairobi', 4, 'fiziksel', 'asilpos', true, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ARRAY['barkod','stok','malkabul','sayim']),
             ('mombasa', 'Mombasa', 5, 'fiziksel', 'asilpos', true, 'KE', 'KES', 'perakende', 'ev_yasam', 'en', ARRAY['barkod','stok'])`);
    const ekle = (tur: string, durum: string, surum: number, ek: Record<string, string | boolean | number | null> = {}, sube = "nairobi") => {
      const alanlar: Record<string, string | boolean | number | null> = { branch_id: sube, tur, durum, surum, ...(tur === "sayim" ? { kapsam: "tam" } : {}), ...ek };
      const deger = (v: string | boolean | number | null) => (v === null ? "NULL" : typeof v === "string" ? `'${v}'` : String(v));
      return pg.unsafe(`INSERT INTO magaza_stok_belgeleri (${Object.keys(alanlar).map((k) => `"${k}"`).join(", ")}) VALUES (${Object.values(alanlar).map(deger).join(", ")}) RETURNING id`);
    };
    let surum = 0;
    await ekle("sayim", "uygulandi", ++surum, { acilis: true });
    await ekle("sayim", "sayiliyor", ++surum);
    await ekle("mal_kabul", "taslak", ++surum, { kaynak_tur: "duzeltme", not: "Raf" });
    await ekle("mal_kabul", "onaylandi", ++surum, { kaynak_tur: "tedarikci", kaynak_no: "INV-1", kasa_durum_neden: "urun_yok", kasa_durum_sayi: 2 });
    for (const neden of ["hasar", "numune"]) await ekle("cikis", "onaylandi", ++surum, { neden });
    await ekle("cikis", "taslak", ++surum);
    // Göçten önce transfer yazılamaz
    await assert.rejects(ekle("transfer", "taslak", ++surum), /magaza_stok_belgeleri_tur_ck/);
    await pg.unsafe(`
      INSERT INTO magaza_stok_ozetleri (branch_id, egitim, an, neden, bakiyeler, kasa_kimligi, anahtar)
      VALUES ('nairobi', false, now(), 'belge', '[[1, 4], [2, -1]]'::jsonb, 'kasa_0001', 'a1')`);
    const anlik = async () => ({
      belgeler: (await pg.unsafe(`SELECT row_to_json(b)::text AS j FROM magaza_stok_belgeleri b ORDER BY id`)).map((r) => r.j as string),
      ozetler: (await pg.unsafe(`SELECT row_to_json(o)::text AS j FROM magaza_stok_ozetleri o ORDER BY branch_id, egitim`)).map((r) => r.j as string),
    });
    const once = await anlik();
    assert.equal(once.belgeler.length, 7);

    await migrate(db, { migrationsFolder: buGoc });
    // Yeni sütunlar kaydın sonuna boş eklenir; eski alanlar ve sıraları aynı
    const sonra = await anlik();
    assert.deepEqual(
      sonra.belgeler.map((j) => j.replace(/,"depo_id":null,"hedef_depo_id":null\}$/, "}")),
      once.belgeler,
      "göç belgelere dokunmaz (yeni sütunlar boş)",
    );
    assert.deepEqual(
      sonra.ozetler.map((j) => j.replace(/,"depo_bakiyeleri":null\}$/, "}")),
      once.ozetler,
      "göç özete dokunmaz (depo dağılımı boş)",
    );
    // Sonraki göçler: kurallar bugünkü şemada denetlenir
    await migrate(db, { migrationsFolder: "drizzle" });
    assert.deepEqual(
      (await pg.unsafe(`SELECT count(*)::int AS n FROM magaza_stok_belgeleri WHERE depo_id IS NOT NULL OR hedef_depo_id IS NOT NULL`)).map((r) => r.n),
      [0],
    );

    // Depolar: ad şubede büyük-küçük harf ayrımsız tekil; kod biçimli ve şubede tekil; başka şube aynı adı alır
    const depo = async (ad: string, kod: string | null = null, sube = "nairobi") =>
      Number((await pg.unsafe(`INSERT INTO magaza_depolari (branch_id, ad, kod) VALUES ('${sube}', '${ad}', ${kod === null ? "NULL" : `'${kod}'`}) RETURNING id`))[0].id);
    const arka = await depo("Arka depo", "WH-1");
    const raf = await depo("Üst raf");
    await assert.rejects(depo("ARKA DEPO"), /magaza_depolari_ad_uq/);
    await assert.rejects(depo("Yan depo", "WH-1"), /magaza_depolari_kod_uq/);
    await assert.rejects(depo("Kötü kod", "wh-2"), /magaza_depolari_kod_ck/);
    await assert.rejects(depo(" Boşluklu"), /magaza_depolari_ad_ck/);
    await depo("Arka depo", "WH-1", "mombasa");

    // Transfer: Mağaza → depo, depo → depo, depo → Mağaza yazılır
    await ekle("transfer", "taslak", ++surum, { hedef_depo_id: arka });
    await ekle("transfer", "taslak", ++surum, { depo_id: arka, hedef_depo_id: raf });
    await ekle("transfer", "onaylandi", ++surum, { depo_id: raf });
    // Aynı yerden aynı yere (ikisi Mağaza dahil) yazılmaz
    await assert.rejects(ekle("transfer", "taslak", ++surum), /magaza_stok_belgeleri_depo_ck/);
    await assert.rejects(ekle("transfer", "taslak", ++surum, { depo_id: arka, hedef_depo_id: arka }), /magaza_stok_belgeleri_depo_ck/);
    // Transfer olmayan belgede hedef yok; depolu mal kabul, çıkış ve sayım yazılır; açılış sayımı depoda yazılmaz
    await assert.rejects(ekle("mal_kabul", "taslak", ++surum, { kaynak_tur: "duzeltme", hedef_depo_id: arka }), /magaza_stok_belgeleri_depo_ck/);
    await ekle("mal_kabul", "taslak", ++surum, { kaynak_tur: "duzeltme", depo_id: arka });
    await ekle("cikis", "taslak", ++surum, { depo_id: raf });
    await ekle("sayim", "iptal", ++surum, { depo_id: raf });
    await assert.rejects(ekle("sayim", "iptal", ++surum, { depo_id: raf, acilis: true }), /magaza_stok_belgeleri_depo_ck/);
    // Kasanın bekleme nedeni: depo_yok kabul, bilinmeyen neden red
    await ekle("transfer", "onaylandi", ++surum, { depo_id: arka, kasa_durum_neden: "depo_yok" });
    await assert.rejects(ekle("transfer", "onaylandi", ++surum, { depo_id: arka, kasa_durum_neden: "x" }), /magaza_stok_belgeleri_kasa_durum_ck/);
    await assert.rejects(ekle("cikis", "taslak", ++surum, { tur: "zayi" }), /magaza_stok_belgeleri_tur_ck/);
    // Var olmayan depo yazılmaz; belgesi olan depo silinmez (restrict); belgesiz depo silinebilir
    await assert.rejects(ekle("cikis", "taslak", ++surum, { depo_id: 999_999 }), /magaza_stok_belgeleri_depo_id_magaza_depolari_id_fk/);
    await assert.rejects(pg.unsafe(`DELETE FROM magaza_depolari WHERE id = ${arka}`), /magaza_stok_belgeleri_(hedef_)?depo_id_magaza_depolari_id_fk/);
    // Depo dağılımı: dizi ya da boş
    await pg.unsafe(`UPDATE magaza_stok_ozetleri SET depo_bakiyeleri = '[[${arka}, 1, 2]]'::jsonb WHERE branch_id = 'nairobi'`);
    await assert.rejects(pg.unsafe(`UPDATE magaza_stok_ozetleri SET depo_bakiyeleri = '{}'::jsonb WHERE branch_id = 'nairobi'`), /magaza_stok_ozetleri_depo_bakiyeleri_ck/);

    // İkinci göç bir şey yapmaz
    const son = await anlik();
    await migrate(db, { migrationsFolder: "drizzle" });
    assert.deepEqual(await anlik(), son);
  });
});
