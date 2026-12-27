// Sabit sıralı test veritabanı (tests/helpers/sabit-sira-db.ts): sabit / altın çıktılı testlerin veritabanı, sunucunun
// varsayılanı ne olursa olsun (en_US, C.UTF-8 ya da ICU) libc C.UTF-8 ile açılır; metin bayt sırasıyla sıralanır.
// Postgres 14'te `LOCALE_PROVIDER` seçeneği yoktur: cümle sürüme göre kurulur.
//
// Cümle sınamaları her koşuda; veritabanı bölümü SABIT_SIRA_TEST_DATABASE_URL ister (npm run test:db onu bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/sabit-sira-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import postgres from "postgres";

import { sabitSiraliCumle, sabitSiraliVeritabani } from "./helpers/sabit-sira-db";

test("cümle: Postgres 15 ve sonrasında sağlayıcı açıkça libc, 14'te seçeneksiz", () => {
  assert.equal(sabitSiraliCumle("lm_x", 160015), "CREATE DATABASE lm_x TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER libc LOCALE 'C.UTF-8'");
  assert.equal(sabitSiraliCumle("lm_x", 150000), "CREATE DATABASE lm_x TEMPLATE template0 ENCODING 'UTF8' LOCALE_PROVIDER libc LOCALE 'C.UTF-8'");
  assert.equal(sabitSiraliCumle("lm_x", 140012), "CREATE DATABASE lm_x TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C.UTF-8'");
});

const SERVER_URL = process.env.SABIT_SIRA_TEST_DATABASE_URL;
const DB_NAME = `lm_sabit_sira_${process.pid}`;

/** Bayt sırasıyla (C) dizilmiş; dil duyarlı sıralamada (en_US, ICU) "Ç" C'nin, "ı" i'nin yanına düşer, küçük harf araya girer */
const BAYT_SIRASI = ["CAM", "DAL", "Zeytin", "cam", "zeytin", "Çay", "Ölçü", "İrmik", "ıhlamur"];

describe("sabit sıralı veritabanı sunucuda", { skip: !SERVER_URL && "SABIT_SIRA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let surum = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    surum = Number((await admin.unsafe<{ server_version_num: string }[]>("SHOW server_version_num"))[0].server_version_num);
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await sabitSiraliVeritabani(admin, DB_NAME);
  });

  after(async () => {
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`).catch(() => {});
    await admin?.end();
  });

  test("veritabanı libc C.UTF-8 ile açılır (sunucunun varsayılanı ICU olsa da)", async () => {
    const saglayici = surum >= 150000 ? "datlocprovider::text AS saglayici" : "'c' AS saglayici";
    const [d] = await admin.unsafe<{ saglayici: string; datcollate: string; datctype: string }[]>(
      `SELECT ${saglayici}, datcollate, datctype FROM pg_database WHERE datname = '${DB_NAME}'`,
    );
    // LC_COLLATE'in adını işletim sistemi verir: glibc "C.UTF-8", küçük (Alpine, musl) imaj "C" yazar. İkisi de bayt sırasıdır
    // (sıranın kendisi aşağıdaki testte)
    const { datcollate, ...oteki } = d;
    assert.deepEqual(oteki, { saglayici: "c", datctype: "C.UTF-8" });
    assert.ok(["C.UTF-8", "C"].includes(datcollate), `beklenmeyen sıralama: ${datcollate}`);
  });

  test("metin bayt sırasıyla sıralanır", async () => {
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    const db = postgres(url.href, { max: 1, onnotice: () => {} });
    try {
      const karisik = [...BAYT_SIRASI].reverse();
      const rows = await db.unsafe<{ ad: string }[]>(
        `SELECT ad FROM unnest(ARRAY[${karisik.map((s) => `'${s}'`).join(",")}]::text[]) AS t(ad) ORDER BY ad`,
      );
      assert.deepEqual(
        rows.map((r) => r.ad),
        BAYT_SIRASI,
      );
      // dizi gerçekten bayt sırası (JavaScript'in UTF-16 karşılaştırması bu harflerde bayt sırasıyla aynı)
      assert.deepEqual([...BAYT_SIRASI].sort(), BAYT_SIRASI);
    } finally {
      await db.end();
    }
  });
});
