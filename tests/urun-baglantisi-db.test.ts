// M-A3 derin bağlantı, gerçek Postgres'te: `?kalem=` satış kaleminin, `?site=` site kaleminin panel satırlarından ürünün
// kartına çözülür (src/server/urun-baglantisi.ts › urunBaglantisiCoz); kalemin iki boyu varken M boyu açılır.
//
// URUN_BAGLANTISI_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi (veritabanı oluşturabilen
// kullanıcı): test kendi geçici veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: URUN_BAGLANTISI_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/urun-baglantisi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.URUN_BAGLANTISI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_urun_baglantisi_${process.pid}`;

describe("Derin bağlantı (M-A3): kalem ve site kimliğinden ürün kartı", { skip: !SERVER_URL && "URUN_BAGLANTISI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let coz: typeof import("../src/server/urun-baglantisi").urunBaglantisiCoz;
  const ids = { kalem: 0, kalemM: 0, kalemL: 0, siteSiz: 0, yerelKalem: 0, ikiKalem: 0, ikiM: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "urun-baglantisi-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const p = require.resolve("server-only");
    require.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    coz = (await import("../src/server/urun-baglantisi")).urunBaglantisiCoz;

    const [cat] = await db.insert(s.categories).values({ name: "Kahveler", sortOrder: 1 }).returning({ id: s.categories.id });
    // İki boylu, siteye bağlı kalem (L satırı önce açılmış: M yine önce gelir)
    const [kalem] = await db.insert(s.saleItems).values({ name: "Latte", origin: "panel", siteMenuId: "mnu-0100" }).returning({ id: s.saleItems.id });
    ids.kalem = kalem.id;
    const [l] = await db.insert(s.products).values({ categoryId: cat.id, name: "Latte", size: "L", price: 120, sortOrder: 1, saleItemId: kalem.id, siteMenuId: "mnu-0100", siteMenuSlot: "L" }).returning({ id: s.products.id });
    const [m] = await db.insert(s.products).values({ categoryId: cat.id, name: "Latte", size: "M", price: 100, sortOrder: 2, saleItemId: kalem.id, siteMenuId: "mnu-0100", siteMenuSlot: "M" }).returning({ id: s.products.id });
    ids.kalemL = l.id;
    ids.kalemM = m.id;
    // Siteye bağlı olmayan, yalnız panelde açılmış kalem
    const [yerel] = await db.insert(s.saleItems).values({ name: "Börek", origin: "panel" }).returning({ id: s.saleItems.id });
    const [b] = await db.insert(s.products).values({ categoryId: cat.id, name: "Börek", size: "Tek", price: 95, sortOrder: 3, saleItemId: yerel.id }).returning({ id: s.products.id });
    ids.siteSiz = b.id;
    ids.yerelKalem = yerel.id;
    // Siteye bağlı olmayan iki boylu kalem: slot yok, L satırı önce açılmış (kimliği küçük); M boyu yine önce gelir
    const [iki] = await db.insert(s.saleItems).values({ name: "Mocha", origin: "panel" }).returning({ id: s.saleItems.id });
    const [ikiL] = await db.insert(s.products).values({ categoryId: cat.id, name: "Mocha", size: "L", price: 130, sortOrder: 4, saleItemId: iki.id }).returning({ id: s.products.id });
    const [ikiM] = await db.insert(s.products).values({ categoryId: cat.id, name: "Mocha", size: "M", price: 110, sortOrder: 5, saleItemId: iki.id }).returning({ id: s.products.id });
    assert.ok(ikiL.id < ikiM.id);
    ids.ikiKalem = iki.id;
    ids.ikiM = ikiM.id;
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("kalem: ürünün M boyunun kartı, şube kimliği taşınır", async () => {
    assert.deepEqual(await coz({ kalem: String(ids.kalem), sube: "marina" }), { tur: "kart", urunId: ids.kalemM, href: `/panel/urunler/${ids.kalemM}?sube=marina` });
    assert.deepEqual(await coz({ kalem: String(ids.yerelKalem) }), { tur: "kart", urunId: ids.siteSiz, href: `/panel/urunler/${ids.siteSiz}` });
    assert.deepEqual(await coz({ kalem: String(ids.ikiKalem) }), { tur: "kart", urunId: ids.ikiM, href: `/panel/urunler/${ids.ikiM}` }, "siteye bağlı olmayan iki boylu kalemde M boyu");
  });

  test("site: bağlı ürünün kartı; bağlı ürün yoksa Site menüsü sayfası", async () => {
    assert.deepEqual(await coz({ site: "mnu-0100", sube: "tuzla" }), { tur: "kart", urunId: ids.kalemM, href: `/panel/urunler/${ids.kalemM}?sube=tuzla` });
    assert.deepEqual(await coz({ site: "mnu-0999" }), { tur: "site-menusu", href: "/panel/urunler/site" });
  });

  test("olmayan kalem bulunamadı; sorgusuz ya da geçersiz sorgu veritabanına gitmeden yok; kalem kimliği taşmaz", async () => {
    assert.deepEqual(await coz({ kalem: "987654" }), { tur: "bulunamadi" });
    assert.deepEqual(await coz({}), { tur: "yok" });
    assert.deepEqual(await coz({ sube: "marina" }), { tur: "yok" });
    assert.deepEqual(await coz({ kalem: "99999999999" }), { tur: "yok" }, "int4'ü aşan kimlik okunmaz");
    assert.deepEqual(await coz({ kalem: "abc", site: "../x" }), { tur: "yok" });
  });
});
