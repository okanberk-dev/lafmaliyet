// Mağaza stok belgesinin korumaları, gerçek Postgres'te (docs/MAGAZA-STOK.md):
// - yazılmayan okutmalar: belge kapandıktan sonra gelen okutma belgeye girmez, ama barkodu, ürünü, adedi ve cihazıyla kayda
//   geçer; yetkili belgede görür, personelin yanıtında yok; yinelenen gönderim artırmaz; belgenin satırları, toplamı ve
//   sürümü değişmez; kayıt kasaya gitmez; kişi adı tutmaz.
//
// STOK_KORUMA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/stok-belgesi-korumalari-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { BELGE_KAPALI } from "../src/lib/perakende/stok-belgesi";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.STOK_KORUMA_TEST_DATABASE_URL;
const DB_NAME = `lm_stok_koruma_${process.pid}`;

const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const };
const OZELLIKLER = ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"];
const KASA = "KASA-0001-koruma";

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

describe("mağaza stok belgesinin korumaları, veritabanında", { skip: !SERVER_URL && "STOK_KORUMA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let k: typeof import("../src/server/perakende/katalog");
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  const kisi = {} as Record<"ana" | "mudur" | "personel", Kisi>;
  const urun = { bej: 0, gri: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-korumalari-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => new Map(), headers: async () => new Headers() });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA, features: OZELLIKLER },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA, features: OZELLIKLER },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", "asil@ornek.com", "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    k = await import("../src/server/perakende/katalog");
    b = await import("../src/server/perakende/stok-belgesi");
    kasa = await import("../src/server/perakende/stok-kasa");
    urun.bej = await yeniUrun("Duvet Cover Beige", "8680000000013");
    urun.gri = await yeniUrun("Duvet Cover Grey", "8680000000020");
    await db.execute(sql`insert into integration_state (key, value) values ('pos_kasa_stok:nairobi', ${JSON.stringify({ seviye: 4, at: new Date().toISOString() })}::jsonb)`);
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const yeniUrun = async (ad: string, barkod: string) => (await k.urunOlustur(kisi.ana, "nairobi", { ad, barkod, kategoriYolu: "Bedroom", fiyat: 1_000_00 })).urun.id;
  const red = async (p: Promise<unknown>, cumle: string | RegExp) => {
    await assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.message);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  };
  const simdi = () => new Date().toISOString();
  const olay = (x: { barkod?: string; urunId?: number; adet?: number; geriAlinan?: string }) => ({ id: randomUUID(), zaman: simdi(), adet: 1, ...x });
  const gonder = (belgeId: number, olaylar: ReturnType<typeof olay>[], cihaz = "telefon-otieno-1", kim = kisi.personel) =>
    b.okutmalariYaz(kim, belgeId, { cihaz, cihazAdi: "TC21", gonderim: simdi(), olaylar }, db);
  const belgeOku = async (id: number) => (await db.select().from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.id, id)))[0];
  const gecmis = (action: string) => db.select().from(s.activityLog).where(and(eq(s.activityLog.action, action), eq(s.activityLog.branchId, "nairobi"))).orderBy(desc(s.activityLog.id));

  // ---------------------------------------------------------------- Yazılmayan okutmalar

  test("onaydan sonra gelen okutma barkodu, ürünü, adedi ve cihazıyla kayda geçer; belge değişmez, yetkili görür", async () => {
    const mk = await b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Raf" }, db);
    const ilk = olay({ barkod: "8680000000013", adet: 3 });
    await gonder(mk.id, [ilk]);
    await b.belgeyiTamamla(kisi.mudur, mk.id, db);
    const once = await belgeOku(mk.id);
    const onceDetay = JSON.stringify(await b.belgeGetir(kisi.personel, mk.id, db));
    assert.deepEqual(await b.yazilmayanOkutmalar(kisi.mudur, mk.id, "nairobi", db), []);

    const gec = [olay({ barkod: "8680000000013" }), olay({ barkod: "8680000000020", adet: 4 }), olay({ barkod: "8680000000013", adet: 2 }), olay({ barkod: "5550001112223" }), olay({ urunId: urun.gri })];
    await red(gonder(mk.id, gec), BELGE_KAPALI);
    // Yanıtı kaybolan gönderim yeniden gelir: artmaz
    await red(gonder(mk.id, gec), BELGE_KAPALI);
    // Başka telefon ayrı durur; belgeye yazılmış okutmanın geri alınması da kayda geçer (eksi)
    await red(gonder(mk.id, [olay({ barkod: "8680000000013", adet: -3, geriAlinan: ilk.id })], "telefon-baska-2222"), BELGE_KAPALI);

    const liste = await b.yazilmayanOkutmalar(kisi.mudur, mk.id, "nairobi", db);
    assert.deepEqual(
      liste.map((c) => ({ cihaz: c.cihaz, cihazAdi: c.cihazAdi, satirlar: c.satirlar })),
      [
        {
          cihaz: "telefon-otieno-1",
          cihazAdi: "TC21",
          satirlar: [
            { barkod: "8680000000013", ad: "Duvet Cover Beige", adet: 3 },
            { barkod: "8680000000020", ad: "Duvet Cover Grey", adet: 5 },
            { barkod: "5550001112223", ad: null, adet: 1 },
          ],
        },
        { cihaz: "telefon-baska-2222", cihazAdi: "TC21", satirlar: [{ barkod: "8680000000013", ad: "Duvet Cover Beige", adet: -3 }] },
      ],
    );
    // Belge, satırları, toplamı ve sürümü aynı; personelin yanıtı bayt bayt aynı
    const sonra = await belgeOku(mk.id);
    assert.deepEqual({ ...sonra, kasaBildirimleri: null }, { ...once, kasaBildirimleri: null });
    assert.equal(JSON.stringify(await b.belgeGetir(kisi.personel, mk.id, db)).replace(/"sonTemas":"[^"]*"/g, ""), onceDetay.replace(/"sonTemas":"[^"]*"/g, ""));
    // Kayıtta kişi adı yok; işlem geçmişinin satırı bugünkü gibi
    assert.doesNotMatch(JSON.stringify(sonra.kasaBildirimleri), /Otieno|Wanjiru/);
    assert.deepEqual((await gecmis("Kapalı stok belgesine okutma geldi")).map((x) => x.detail), [`Mal kabul #${mk.id} (onaylandı), cihaz TC21: 5 okutma yazılmadı`]);
    // Kasaya giden belgede kayıt yok
    assert.match(JSON.stringify(await kasa.belgeListesi("nairobi", KASA, null, db, 4)), /8680000000013|"belgeler"/);
    assert.doesNotMatch(JSON.stringify(await kasa.belgeListesi("nairobi", KASA, null, db, 4)), /yazilmayan|5550001112223/);

    await red(b.yazilmayanOkutmalar(kisi.personel, mk.id, "nairobi", db), b.STOK_ONAY_YOK);
    await red(b.yazilmayanOkutmalar(kisi.ana, mk.id, "mombasa", db), "Belge bulunamadı");
    // Geri çekilen belgede kayıt durur; birbirini götüren okutma ve geri alması gösterilmez
    await b.belgeyiGeriCek(kisi.mudur, mk.id, "Yanlış girildi", db);
    const yanlis = olay({ barkod: "7770001112223" });
    await red(gonder(mk.id, [yanlis, olay({ barkod: "7770001112223", adet: -1, geriAlinan: yanlis.id })]), BELGE_KAPALI);
    const son = await b.yazilmayanOkutmalar(kisi.mudur, mk.id, "nairobi", db);
    assert.deepEqual(son.map((c) => c.satirlar.length), [3, 1]);
  });

  test("yazılmayan okutma: açık belgede kayıt oluşmaz; kasanın bildirimi kaydı silmez", async () => {
    const c = await b.belgeAc(kisi.personel, "nairobi", { tur: "cikis", neden: "hasar" }, db);
    await gonder(c.id, [olay({ barkod: "8680000000020" })]);
    assert.deepEqual((await belgeOku(c.id)).kasaBildirimleri, {});
    const t = await b.belgeyiTamamla(kisi.mudur, c.id, db);
    await red(gonder(c.id, [olay({ barkod: "8680000000013" })]), BELGE_KAPALI);
    await b.kasaUygulandiYaz("nairobi", { belge: c.id, surum: t.surum, kasa: KASA, egitim: false, an: new Date(), uygulanan: [[urun.gri, 1]], uygulanmayan: [], anahtar: "koruma-uygulandi-1" }, db);
    await red(gonder(c.id, [olay({ barkod: "8680000000013", adet: 2 })]), BELGE_KAPALI);
    assert.deepEqual((await b.yazilmayanOkutmalar(kisi.mudur, c.id, "nairobi", db)).map((x) => x.satirlar), [[{ barkod: "8680000000013", ad: "Duvet Cover Beige", adet: 3 }]]);
    assert.equal((await belgeOku(c.id)).kasaBildirimleri.uygulandi.anahtar, "koruma-uygulandi-1");
  });
});
