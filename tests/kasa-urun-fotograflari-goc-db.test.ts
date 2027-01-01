// Yalnız kasada satılan ürünlerin fotoğrafları (göç `*_kasa_urun_fotograflari.sql`; kural src/server/menu/sale-items.ts ›
// setSaleItemImage), gerçek Postgres'te:
// - kimliği ve adı tutan ürünün satış kalemi adresi alır; kalemin `rev`'i, şubelerinin menü sayacı ve İşlem geçmişi aynı işlemde;
// - adı başka olan kimlik, elle görsel verilmiş, siteye bağlı ya da arşivli kalem ve listede olmayan ürün aynı kalır;
// - her adres panelin kendi denetiminden geçer (gorselAdresiSorunu);
// - ikinci göç bir şey yapmaz; kaldırılan görsel geri gelmez. Boş veritabanında hiçbir şey yazılmaz.
//
// KASA_FOTO_GOC_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler. Göç dosyası numarayla değil son ekiyle bulunur.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/kasa-urun-fotograflari-goc-db.test.ts

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { gorselAdresiSorunu } from "../src/lib/menu/urun-gorseli";

const SERVER_URL = process.env.KASA_FOTO_GOC_TEST_DATABASE_URL;
const DB_NAME = `lm_kasa_foto_goc_${process.pid}`;
const DOSYA = readdirSync("drizzle").find((f) => f.endsWith("_kasa_urun_fotograflari.sql"));
const ETIKET = DOSYA?.replace(/\.sql$/, "");
const adres = (dosya: string) => `https://laffogato.net/menu/studio/${dosya}.webp`;

/** Bağlanacak ürünler: kimlik, panelde yazılabilecek ad, dosya, kalemin şubeleri */
const BAGLANIR: [number, string, string, string[]][] = [
  [211, "L'Affogato Lotus", "laffogato-lotus", ["tuzla"]],
  [208, "Kış Çayı", "winter-tea", ["tuzla", "marina"]],
  [209, "PAPATYA ÇAYI", "chamomile-tea", ["tuzla"]],
  [210, "Yasemin  Çayı", "jasmine-tea", ["tuzla"]],
  [103, "Yenilebilir Bardak", "edible-cup", ["tuzla"]],
  [183, "L’af Casata", "laf-casata", ["tuzla"]],
  [100, "Su (PET)", "water-bottle", ["tuzla"]],
];

describe("kasa ürünlerinin fotoğrafları, veritabanında", { skip: !SERVER_URL && "KASA_FOTO_GOC_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let pg: postgres.Sql;
  let db: ReturnType<typeof drizzle>;
  let klasor = "";
  let tumGunluk = "";
  let sira = 0;
  let kategori = 0;

  const gunluguYaz = (son: number) => {
    const g = JSON.parse(tumGunluk) as { entries: unknown[] };
    writeFileSync(join(klasor, "meta/_journal.json"), JSON.stringify({ ...g, entries: g.entries.slice(0, son) }));
  };
  const kalem = async (urun: number) =>
    (await pg`select si.image_url, si.rev, si.updated_by from sale_items si join products p on p.sale_item_id = si.id where p.id = ${urun}`)[0]!;
  const sayac = async (sube: string) => (await pg`select value from integration_state where key = ${`pos_menu:${sube}`}`)[0]?.value as { n: number; at: string } | undefined;
  const urunAc = async (id: number, ad: string, subeler: string[], ek: { gorsel?: string; arsiv?: boolean; site?: string } = {}) => {
    const [si] = await pg`insert into sale_items (name, origin, image_url, archived_at, site_menu_id) values (${ad}, 'panel', ${ek.gorsel ?? null}, ${ek.arsiv ? new Date().toISOString() : null}, ${ek.site ?? null}) returning id`;
    await pg`insert into products (id, category_id, name, size, price, sale_item_id) values (${id}, ${kategori}, ${ad}, 'Tek', 90, ${si!.id})`;
    for (const s of subeler) await pg`insert into sale_item_branches (sale_item_id, branch_id) values (${si!.id}, ${s})`;
  };

  before(async () => {
    assert.ok(DOSYA && ETIKET, "göç dosyası (_kasa_urun_fotograflari.sql) var");
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    pg = postgres(url.href, { max: 1, onnotice: () => {} });
    db = drizzle(pg);
    // Bir önceki göçte kalmış veritabanı: günlüğün bu göç ve sonraki girdileri çıkarılmış kopya
    klasor = mkdtempSync(join(tmpdir(), "kasa-foto-goc-"));
    cpSync("drizzle", klasor, { recursive: true });
    tumGunluk = readFileSync(join(klasor, "meta/_journal.json"), "utf8");
    sira = (JSON.parse(tumGunluk) as { entries: { tag: string }[] }).entries.findIndex((e) => e.tag === ETIKET);
    assert.ok(sira > 0, "göç günlükte");
    gunluguYaz(sira);
    await migrate(db, { migrationsFolder: klasor });
  });

  after(async () => {
    await pg?.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
    if (klasor) rmSync(klasor, { recursive: true, force: true });
  });

  test("dosya: her adres panelin denetiminden geçer, 11 ürün", () => {
    const sql = readFileSync(join("drizzle", DOSYA!), "utf8");
    const satirlar = [...sql.matchAll(/^\s+\((\d+), '[^']+', '([a-z-]+)'\)/gm)].map((m) => [Number(m[1]), m[2]!] as const);
    assert.equal(satirlar.length, 11);
    assert.equal(new Set(satirlar.map((x) => x[0])).size, 11);
    for (const [, dosya] of satirlar) assert.equal(gorselAdresiSorunu(adres(dosya), "https://laffogato.net"), null);
  });

  test("tutan ürünler fotoğrafını alır; ötekiler aynı kalır; ikinci göç bir şey yapmaz", async () => {
    await pg`insert into branches (id, name, kind, pos_source) values ('tuzla', 'Tuzla', 'fiziksel', 'asilpos'), ('marina', 'Marina', 'fiziksel', 'asilpos') on conflict do nothing`;
    kategori = (await pg`insert into categories (name) values ('Kasa') returning id`)[0]!.id as number;
    for (const [id, ad, , subeler] of BAGLANIR) await urunAc(id, ad, subeler);
    await urunAc(182, "Supangle", ["tuzla"]); // kimlik tutar, ad tutmaz
    await urunAc(102, "Damla Soda", ["tuzla"], { gorsel: adres("elle-verilen") });
    await urunAc(139, "Cookie Pie", ["tuzla"], { site: "mnu-0071" }); // siteye bağlı: görseli siteden gelir
    await urunAc(133, "Beypazarı Soda", ["tuzla"], { arsiv: true });
    await urunAc(500, "Papatya Demeti", ["marina"]); // ad benzer, listede değil
    await pg`insert into integration_state (key, value) values ('pos_menu:tuzla', '{"n":41,"at":"2026-12-31T00:00:00.000Z","digest":"eski"}'::jsonb)
             on conflict (key) do update set value = excluded.value`;
    const marinaOnce = (await sayac("marina"))?.n ?? 0;
    const kayitOnce = (await pg`select count(*)::int as n from activity_log`)[0]!.n as number;

    gunluguYaz(sira + 1);
    await migrate(db, { migrationsFolder: klasor });

    for (const [id, ad, dosya] of BAGLANIR) {
      assert.deepEqual({ ...(await kalem(id)) }, { image_url: adres(dosya), rev: 2, updated_by: "Sistem" }, ad);
    }
    assert.deepEqual({ ...(await kalem(182)) }, { image_url: null, rev: 1, updated_by: null }, "adı başka");
    assert.deepEqual({ ...(await kalem(102)) }, { image_url: adres("elle-verilen"), rev: 1, updated_by: null }, "elle verilen ezilmez");
    assert.deepEqual({ ...(await kalem(139)) }, { image_url: null, rev: 1, updated_by: null }, "siteye bağlı");
    assert.deepEqual({ ...(await kalem(133)) }, { image_url: null, rev: 1, updated_by: null }, "arşivli");
    assert.deepEqual({ ...(await kalem(500)) }, { image_url: null, rev: 1, updated_by: null }, "listede değil");

    const tuzla = (await sayac("tuzla"))!;
    assert.equal(tuzla.n, 42, "sayaç bir kez artar");
    assert.deepEqual(Object.keys(tuzla).sort(), ["at", "n"], "içerik özeti boşalır");
    assert.match(tuzla.at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.equal((await sayac("marina"))!.n, marinaOnce + 1);

    const kayitlar = await pg`select user_name, action, detail, branch_id from activity_log order by id offset ${kayitOnce}`;
    assert.equal(kayitlar.length, BAGLANIR.length);
    assert.ok(kayitlar.every((k) => k.user_name === "Sistem" && k.action === "Ürünün kasadaki görseli verildi"));
    const kaydi = (ad: string) => kayitlar.find((k) => String(k.detail).startsWith(`${ad} · `));
    assert.equal(kaydi("Kış Çayı")?.detail, `Kış Çayı · ${adres("winter-tea")}`);
    assert.equal(kaydi("Kış Çayı")?.branch_id, null, "iki şubenin ürünü: işletme geneli");
    assert.equal(kaydi("Yenilebilir Bardak")?.branch_id, "tuzla", "tek şubenin ürünü: o şubenin kaydı");

    // Yönetici görseli kaldırır: sonraki yayın geri koymaz
    await pg`update sale_items set image_url = null where name = 'Kış Çayı'`;
    await migrate(db, { migrationsFolder: klasor });
    assert.equal((await kalem(208)).image_url, null);
    assert.equal((await sayac("tuzla"))!.n, 42);
  });
});
