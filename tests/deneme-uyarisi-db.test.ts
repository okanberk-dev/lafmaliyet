// Deneme sürerken stok uyarısının okuması (docs/MAGAZA-STOK.md › Deneme sürerken uyarı), gerçek Postgres'te ve kasanın kendi
// bildirimleriyle: denemede sayım sonucu, uygulama ve özet uyarıyı açar; gerçek özet ve `deneme_bitti` kapatır; seviye son
// bağlantı sorusundan (bilinmiyorsa uyarı); başka şubenin denemesi karışmaz; stoğu kapalı mağaza ve kafe sorgusuz null.
//
// DENEME_UYARISI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/deneme-uyarisi-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import { kasaStokKey } from "../src/lib/perakende/stok-kasa";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.DENEME_UYARISI_TEST_DATABASE_URL;
const DB_NAME = `lm_deneme_uyarisi_${process.pid}`;
const KASA = "KASA-0001-deneme";
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim"] };

type DB = import("../src/server/db").DB;

describe("deneme sürerken stok uyarısı, veritabanında", { skip: !SERVER_URL && "DENEME_UYARISI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let gunlukluDb: DB;
  let gunlukluIstemci: postgres.Sql;
  const gunluk: string[] = [];
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let oku: typeof import("../src/server/perakende/deneme-uyarisi").denemeUyarisiOku;
  let mudur: { id: number; name: string; role: "manager"; branchId: string };
  let urunId = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "deneme-uyarisi-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1" });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
      { id: "kisumu", name: "Kisumu", sortOrder: 6, ...MAGAZA, features: ["barkod", "varyant"] },
    ]);
    const [m] = await db.insert(s.users).values({ name: "Wanjiru", email: "wanjiru@ornek.com", role: "manager", branchId: "nairobi", passwordHash: "x" }).returning({ id: s.users.id });
    mudur = { id: m.id, name: "Wanjiru", role: "manager", branchId: "nairobi" };
    [{ id: urunId }] = await db.insert(s.perakendeUrunler).values({ branchId: "nairobi", ad: "Tea Towel", barkod: "8680000000105", fiyat: 450_00 }).returning({ id: s.perakendeUrunler.id });
    kasa = await import("../src/server/perakende/stok-kasa");
    b = await import("../src/server/perakende/stok-belgesi");
    oku = (await import("../src/server/perakende/deneme-uyarisi")).denemeUyarisiOku;
    gunlukluIstemci = postgres(url.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_b, q) => void gunluk.push(q) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
  });

  after(async () => {
    await gunlukluIstemci?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const uyari = async (id: string, d: DB = db) => {
    const [sube] = await db.select().from(s.branches).where(eq(s.branches.id, id));
    return oku(sube, d);
  };
  let an = Date.now() - 3_600_000;
  const ozet = (egitim: boolean, neden: "gun_sonu" | "deneme_bitti" = "gun_sonu", sube = "nairobi") =>
    kasa.kasaOzetiYaz(sube, { kasa: KASA, anahtar: randomUUID(), egitim, an: new Date((an += 1000)), neden, gun: neden === "gun_sonu" ? "2026-12-20" : null, bakiyeler: neden === "gun_sonu" && sube === "nairobi" ? [[urunId, 4]] : [], disarida: 0 }, db);

  test("denemede sayılan, incelenen ve uygulanan sayım uyarıyı açar; onay bugünkü gibi", async () => {
    assert.equal(await uyari("nairobi"), null, "kasa henüz bir şey bildirmedi");
    const { id } = await b.belgeAc(mudur, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    await b.okutmalariYaz(mudur, id, { cihaz: "telefon-deneme-0001", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), barkod: "8680000000105", adet: 2, zaman: new Date().toISOString() }] }, db);
    const { surum } = await b.sayimiBitir(mudur, id, db);
    assert.equal(await uyari("nairobi"), null, "sonuç gelmeden kip bilinmez");
    await b.kasaSonucuYaz("nairobi", { belge: id, surum, kasa: KASA, egitim: true, satirlar: [[urunId, 5, -3, 0]], sayilmayanlar: [], kasadaYok: [], disarida: 0 }, db);
    assert.equal(await uyari("nairobi"), "bekle", "onay adımı; seviye bilinmiyor");
    await kasa.noteKasaStok(db, "nairobi", 3);
    assert.equal(await uyari("nairobi"), "bekle", "seviye 3");
    const onay = await b.sayimiOnayla(mudur, id, { sayilmayanlar: "degistirme", surum }, db);
    await b.kasaUygulandiYaz("nairobi", { belge: id, surum: onay.surum, kasa: KASA, egitim: true, an: new Date(), uygulanan: [[urunId, 2]], uygulanmayan: [] }, db);
    assert.equal(await uyari("nairobi"), "bekle", "uygulanmış sayım, özet henüz yok");
    assert.equal(await uyari("mombasa"), null, "başka şubenin denemesi karışmaz");
  });

  test("seviye: eski kasa ve kapalı defter uyarır, stoğu koruyan seviye uyarmaz; kasa geri dönerse yeniden uyarır", async () => {
    for (const [seviye, beklenen] of [[null, "bekle"], [0, "bekle"], [4, null], [3, "bekle"]] as const) {
      await kasa.noteKasaStok(db, "nairobi", seviye);
      assert.equal(await uyari("nairobi"), beklenen, `seviye ${seviye}`);
    }
    await db.delete(s.integrationState).where(eq(s.integrationState.key, kasaStokKey("nairobi")));
    assert.equal(await uyari("nairobi"), "bekle", "seviye kaydı yok");
  });

  test("gerçek özet ve deneme_bitti kapatır; sonraki deneme bildirimi (yeni kasa) yeniden açar", async () => {
    await ozet(true);
    assert.equal(await uyari("nairobi"), "bekle", "deneme özeti");
    await ozet(false);
    assert.equal(await uyari("nairobi"), null, "gerçek kullanımın ilk özeti");
    await ozet(true);
    assert.equal(await uyari("nairobi"), "bekle", "yeni kasa denemede");
    await ozet(true, "deneme_bitti");
    assert.equal(await uyari("nairobi"), null, "deneme bitti");
    await ozet(true, "deneme_bitti", "mombasa");
    assert.equal(await uyari("mombasa"), null, "yalnız bitiş bildirimi");
  });

  test("stoğu kapalı mağaza ve kafe: sorgusuz null", async () => {
    gunluk.length = 0;
    for (const id of ["kisumu", "tuzla", "marina"]) assert.equal(await uyari(id, gunlukluDb), null, id);
    assert.deepEqual(gunluk, []);
    await uyari("nairobi", gunlukluDb);
    assert.ok(gunluk.length > 0, "günlük sorguyu görüyor");
  });
});
