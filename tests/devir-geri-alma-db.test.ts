// Seviye duyurusu 3'e indirilmişken (docs/MAGAZA-STOK.md › Seviye duyurusunu geri almak) denemeyi bitirmiş seviye 4 kasası, gerçek
// Postgres'te: devri henüz ulaşmamış belge "yolda" kalır, denemede uygulanan sayım açılışı kapalı tutar, sonraki sayım açılış
// diye işaretlenmez; bekleyen `gecis` gelince belgeler gerçek olur. Denemesi süren kasada uyarı seviye 3'ünküdür.
//
// Duyurulan seviye bu dosyada 3'tür: sabitin modülü yüklenmeden değiştirilir, gerisi gerçek koddur.
// DEVIR_GERI_ALMA_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/devir-geri-alma-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { magazaHata } from "../src/lib/perakende/hata-metin";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.DEVIR_GERI_ALMA_TEST_DATABASE_URL;
const DB_NAME = `lm_devir_geri_alma_${process.pid}`;
const SUBE = "nairobi";
const KASA = "KASA-nairobi-A1";
const AN = (gun: number, saat = 9) => new Date(Date.UTC(2026, 11, gun, saat));

describe("seviye duyurusu 3'e indirilmişken, veritabanında", { skip: !SERVER_URL && "DEVIR_GERI_ALMA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  let devir: typeof import("../src/server/perakende/stok-devir");
  let uyari: typeof import("../src/server/perakende/deneme-uyarisi");
  let kural: typeof import("../src/lib/perakende/stok-kasa");
  const kisi = {} as Record<"yonetici" | "mudur", import("../src/server/perakende/stok-belgesi").StokKisisi>;
  let urun = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "devir-geri-alma-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/server", { ...(require("next/server") as object), connection: async () => {}, after: () => {} });
    const asil = require("../src/lib/perakende/stok-kasa") as typeof import("../src/lib/perakende/stok-kasa");
    stub("../src/lib/perakende/stok-kasa", {
      ...asil,
      STOK_SOZLESME_SEVIYESI: 3,
      devirSeviyesinde: (seviye: number | null | undefined, panel = 3) => asil.devirSeviyesinde(seviye, panel),
      baglantiStokAlani: (n: number | null | undefined) => ({ ...asil.baglantiStokAlani(n), v: 3 }),
    });
    kural = require("../src/lib/perakende/stok-kasa");
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values({ id: SUBE, name: "Nairobi", sortOrder: 4, kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "perakende", sector: "ev_yasam", locale: "en", features: ["barkod", "varyant", "stok", "malkabul", "sayim"] });
    for (const [ad, role, branchId] of [["yonetici", "admin", null], ["mudur", "manager", SUBE]] as const) {
      const [r] = await db.insert(s.users).values({ name: ad, email: `${ad}@ornek.com`, role, branchId, passwordHash: "x" }).returning({ id: s.users.id });
      kisi[ad] = { id: r.id, name: ad, role, branchId };
    }
    [{ id: urun }] = await db.insert(s.perakendeUrunler).values({ branchId: SUBE, ad: "Tea Towel", barkod: "8680000000105", fiyat: 100_00 }).returning({ id: s.perakendeUrunler.id });
    b = await import("../src/server/perakende/stok-belgesi");
    kasa = await import("../src/server/perakende/stok-kasa");
    devir = await import("../src/server/perakende/stok-devir");
    uyari = await import("../src/server/perakende/deneme-uyarisi");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // Yalnız bu testin geçici veritabanında
  beforeEach(async () => {
    await db.execute(sql`truncate magaza_stok_belgeleri cascade`);
    await db.delete(s.magazaStokOzetleri);
    await kasa.noteKasaStok(db, SUBE, 4);
  });

  let surum = 0;
  const belge = async (ek: Partial<typeof s.magazaStokBelgeleri.$inferInsert> = {}) => {
    const tur = ek.tur ?? "sayim";
    const [r] = await db
      .insert(s.magazaStokBelgeleri)
      .values({
        branchId: SUBE, tur, durum: "uygulandi", surum: ++surum, kasaKimligi: KASA, egitim: true, acanId: kisi.mudur.id, acildiAt: AN(10, 8), onaylandiAt: AN(10, 10), uygulandiAt: AN(10, 11),
        ...(tur === "sayim" ? { kapsam: "tam", sayilmayanlar: "degistirme" as const, bittiAt: AN(10) } : { kaynakTur: "ithalat", kaynakNo: `C-${surum}` }),
        ...ek,
      } as typeof s.magazaStokBelgeleri.$inferInsert)
      .returning({ id: s.magazaStokBelgeleri.id });
    await db.insert(s.magazaStokBelgeSatirlari).values({ belgeId: r.id, urunId: urun, sayilan: 5, ...(tur === "sayim" ? { beklenen: 3, fark: 2 } : {}) });
    return r.id;
  };
  const ozet = (an: Date, egitim: boolean, neden: "gun_sonu" | "deneme_bitti" = "gun_sonu") =>
    kasa.kasaOzetiYaz(SUBE, { kasa: KASA, anahtar: randomUUID(), egitim, an, neden, gun: neden === "gun_sonu" ? "2026-12-20" : null, bakiyeler: [], disarida: 0 }, db);
  const notu = async (id: number) => uyari.denemeNotuOku((await db.select().from(s.branches).where(eq(s.branches.id, SUBE)))[0], id, db);
  const acilisAc = () => b.belgeAc(kisi.mudur, SUBE, { tur: "sayim", kapsam: "tam", acilis: true }, db);

  test("duyuru 3: denemesi süren kasada bekleyin; bağlantı yanıtı 3 der", async () => {
    const kabul = await belge({ tur: "mal_kabul" });
    assert.equal((await kasa.baglantiStok(db, (await db.select().from(s.branches).where(eq(s.branches.id, SUBE)))[0]))?.v, 3);
    assert.equal(kural.STOK_SOZLESME_SEVIYESI, 3);
    assert.equal(await notu(kabul), "bekle");
  });

  test("denemeyi bitirmiş kasanın devri beklerken: yeniden girmeyin, ikinci açılış sayımı açılmaz, sonraki sayım işaretlenmez; devir gelince belgeler gerçek", async () => {
    const sayim = await belge({ acilis: true });
    const kabul = await belge({ tur: "mal_kabul" });
    await ozet(AN(12), false);
    for (const id of [sayim, kabul]) assert.equal(await notu(id), "yolda");
    assert.equal(await b.acilisSecilebilir(kisi.mudur, SUBE, db), false);
    await assert.rejects(acilisAc(), { message: b.ACILIS_UYGULANMIS });
    const { stokOzetiEkrani } = await import("../src/server/perakende/stok-ozeti");
    assert.equal((await stokOzetiEkrani({ ...kisi.yonetici }, SUBE, {}, db)).acilisYapildi, true);
    const sonraki = await belge({ egitim: false, uygulandiAt: AN(13) });
    await assert.rejects(b.acilisOlarakIsaretle(kisi.yonetici, sonraki, db), { message: magazaHata.tr.belge.acilis.isaretVar });
    await db.update(s.magazaStokBelgeleri).set({ acilis: false }).where(eq(s.magazaStokBelgeleri.id, sayim));
    await assert.rejects(b.acilisOlarakIsaretle(kisi.yonetici, sonraki, db), { message: magazaHata.tr.belge.acilis.isaretIlk });

    await devir.gecisiIsle(SUBE, { v: 4, sube: SUBE, kasa: KASA, anahtar: `gecis-${randomUUID()}`, an: AN(12), neden: "deneme_bitti", belgeler: [[sayim, AN(10, 11), []], [kabul, AN(10, 11), []]], duzeltmeler: [] }, db);
    for (const id of [sayim, kabul]) assert.equal(await notu(id), null);
    assert.deepEqual((await db.select({ egitim: s.magazaStokBelgeleri.egitim }).from(s.magazaStokBelgeleri)).map((x) => x.egitim), [false, false, false]);
  });

  test("temiz başlangıç duyuru 3'te de geçer: belge kalmaz, yeni açılış sayımı açılır", async () => {
    const sayim = await belge({ acilis: true });
    await ozet(AN(12), false, "deneme_bitti");
    assert.equal(await notu(sayim), null);
    await acilisAc();
  });
});
