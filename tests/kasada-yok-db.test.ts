// Ürünü kasaya inmemiş belge (docs/MAGAZA-STOK.md › Ürünü kasaya inmemiş belge), gerçek Postgres'te:
// - kasanın `urun_yok` ile beklettiği mal kabul, stok çıkışı ve transferde hangi ürünlerin kasada olmadığı (son stok
//   bildiriminden) belgede ve listede; kasaya hiç gönderilmeyen ürün nedeniyle; stok bildirimi yokken ad yok;
// - Tamamla önizlemesi aynısını önceden söyler ama engellemez; kasa menüyü ürünler kaydedildikten sonra aldıysa söylemez;
// - belge uygulanınca kalkar; yanıtta miktar yok (kör sayım); sırada bekleyen sayım, beklettiği belgeyi gösterir (yalnız yetkili);
// - öyle belge yokken listede stok bildirimine sorgu yok.
// Saf kural ve metinler: tests/kasada-yok.test.ts.
//
// KASADA_YOK_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/kasada-yok-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.KASADA_YOK_TEST_DATABASE_URL;
const DB_NAME = `lm_kasada_yok_${process.pid}`;
const KASA = "KASA-0001-kasadayok";
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"] };

type DB = import("../src/server/db").DB;
type Tur = "mal_kabul" | "cikis" | "transfer";

describe("ürünü kasaya inmemiş belge, veritabanında", { skip: !SERVER_URL && "KASADA_YOK_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let k: typeof import("../src/server/perakende/katalog");
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  let noteMenuRaporu: typeof import("../src/server/asilpos/menu").noteMenuRaporu;
  const mudur = { id: 0, name: "Wanjiru", role: "manager" as const, branchId: "nairobi" };
  const personel = { id: 0, name: "Otieno", role: "staff" as const, branchId: "nairobi" };
  const urun = {} as Record<"tepsi" | "kase" | "vazo" | "fiyatsiz", number>;
  const BARKOD = { tepsi: "8680000000013", kase: "8680000000020", vazo: "8680000000037", fiyatsiz: "8680000000044" };
  let depo = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "kasada-yok-testi-icin-en-az-otuz-iki-karakterlik-gizli-anahtar", ADMIN_2FA_OPTIONAL: "1" });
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
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA });
    const kisi = async (ad: string, role: "admin" | "manager" | "staff", branchId: string | null) =>
      (await db.insert(s.users).values({ name: ad, email: `${ad.toLowerCase()}@ornek.com`, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    mudur.id = await kisi("Wanjiru", "manager", "nairobi");
    personel.id = await kisi("Otieno", "staff", "nairobi");
    const ana = { id: await kisi("Asil", "admin", null), name: "Asil", role: "admin" as const, branchId: null };
    b = await import("../src/server/perakende/stok-belgesi");
    k = await import("../src/server/perakende/katalog");
    kasa = await import("../src/server/perakende/stok-kasa");
    ({ noteMenuRaporu } = await import("../src/server/asilpos/menu"));
    const yeni = async (ad: string, barkod: string, fiyat = 900_00) => (await k.urunOlustur(ana, "nairobi", { ad, barkod, fiyat }, db)).urun.id;
    urun.tepsi = await yeni("Tray", BARKOD.tepsi);
    urun.kase = await yeni("Bowl", BARKOD.kase);
    urun.vazo = await yeni("Vase", BARKOD.vazo);
    urun.fiyatsiz = await yeni("Candle", BARKOD.fiyatsiz, 0);
    [{ id: depo }] = await db.insert(s.magazaDepolari).values({ branchId: "nairobi", ad: "Back store" }).returning({ id: s.magazaDepolari.id });
    await kasa.noteKasaStok(db, "nairobi", 4);
  });

  after(async () => {
    await (db as unknown as { $client: postgres.Sql }).$client.end();
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.end();
  });

  const taslak = async (tur: Tur, urunler: (keyof typeof BARKOD)[]) => {
    const girdi = tur === "mal_kabul" ? { tur, kaynakTur: "ithalat", kaynakNo: `2026-${randomUUID().slice(0, 6)}` } : tur === "cikis" ? { tur, neden: "hasar" } : { tur, depo: null, hedefDepo: depo };
    const { id } = await b.belgeAc(mudur, "nairobi", girdi as Parameters<typeof b.belgeAc>[2], db);
    const zaman = new Date().toISOString();
    await b.okutmalariYaz(mudur, id, { cihaz: "telefon-kasadayok-1", gonderim: zaman, olaylar: urunler.map((u) => ({ id: randomUUID(), barkod: BARKOD[u], adet: 2, zaman })) }, db);
    return id;
  };
  const beklet = async (id: number, sayi: number) => {
    const { surum } = await b.belgeyiTamamla(mudur, id, db);
    await b.kasaDurumuYaz("nairobi", { belge: id, surum, kasa: KASA, neden: "urun_yok", sayi }, db);
    return surum;
  };
  let an = Date.now() - 3_600_000;
  const stokBildirimi = (idler: number[]) =>
    kasa.kasaOzetiYaz("nairobi", { kasa: KASA, anahtar: randomUUID(), egitim: false, an: new Date((an += 1000)), neden: "gun_sonu", gun: "2026-12-28", bakiyeler: idler.map((id) => [id, 4] as [number, number]), disarida: 0 }, db);

  test("stok bildirimi yokken: kasanın sayısı yazar, ad uydurulmaz; Tamamla penceresi bir şey söylemez", async () => {
    const id = await taslak("mal_kabul", ["tepsi", "kase"]);
    assert.equal((await b.tamamlamaOnizlemesi(personel, id, "nairobi", db)).kasadaYok, undefined);
    await beklet(id, 1);
    assert.deepEqual((await b.fisBasligi(personel, id, "nairobi", "mal_kabul", db)).kasadaYok, { sayi: 1, kesin: false, an: null, urunler: [] });
  });

  for (const tur of ["mal_kabul", "cikis", "transfer"] as const) {
    test(`${tur}: hangi ürünlerin kasada olmadığı pencerede, belgede ve listede; uygulanınca kalkar`, async () => {
      await stokBildirimi([urun.tepsi]);
      const id = await taslak(tur, ["tepsi", "kase", "vazo"]);
      for (const kim of [mudur, personel]) {
        const pencere = await b.tamamlamaOnizlemesi(kim, id, "nairobi", db);
        assert.deepEqual(pencere.kasadaYok?.urunler.map((x) => x.ad), ["Bowl", "Vase"]);
        assert.deepEqual(pencere.engeller, [], "engellemez");
      }
      assert.equal((await b.fisBasligi(mudur, id, "nairobi", tur, db)).kasadaYok, undefined, "taslakta kasa henüz bilmiyor");
      const surum = await beklet(id, 2);
      const beklenen = { sayi: 2, kesin: true, urunler: [{ urunId: urun.kase, ad: "Bowl" }, { urunId: urun.vazo, ad: "Vase" }] };
      const { an: bildirim, ...belge } = (await b.fisBasligi(personel, id, "nairobi", tur, db)).kasadaYok!;
      assert.deepEqual(belge, beklenen);
      assert.equal(bildirim, new Date(an).toISOString());
      const satir = (await b.belgeleriListele(personel, "nairobi", { tur }, db)).belgeler.find((x) => x.id === id)!;
      assert.deepEqual({ ...satir.kasadaYok, an: undefined }, { ...beklenen, an: undefined });
      assert.doesNotMatch(JSON.stringify([satir.kasadaYok, belge]), /miktar|beklenen|adet/);
      await b.kasaUygulandiYaz("nairobi", { belge: id, surum, kasa: KASA, egitim: false, an: new Date(), uygulanan: [], uygulanmayan: [] }, db);
      assert.equal((await b.fisBasligi(mudur, id, "nairobi", tur, db)).kasadaYok, undefined);
      assert.equal((await b.belgeleriListele(mudur, "nairobi", { tur }, db)).belgeler.find((x) => x.id === id)!.kasadaYok, undefined);
    });
  }

  test("kasa menüyü ürünlerden sonra aldıysa pencere uyarmaz; kasaya hiç gönderilmeyen ürün nedeniyle söylenir", async () => {
    await stokBildirimi([urun.tepsi]);
    const id = await taslak("mal_kabul", ["kase", "fiyatsiz"]);
    const adlar = async () => (await b.tamamlamaOnizlemesi(mudur, id, "nairobi", db)).kasadaYok?.urunler;
    await noteMenuRaporu(db, "nairobi", { uygulanan: "x", kip: "panel" } as never, new Date(Date.now() - 86_400_000));
    assert.deepEqual((await adlar())?.map((x) => [x.ad, x.neden]), [["Candle", "fiyat_sifir"], ["Bowl", undefined]]);
    await noteMenuRaporu(db, "nairobi", { uygulanan: "x", kip: "panel" } as never, new Date(Date.now() + 60_000));
    assert.deepEqual((await adlar())?.map((x) => [x.ad, x.neden]), [["Candle", "fiyat_sifir"]]);
    await beklet(id, 1);
    assert.deepEqual((await b.fisBasligi(mudur, id, "nairobi", "mal_kabul", db)).kasadaYok?.urunler, [{ urunId: urun.fiyatsiz, ad: "Candle", neden: "fiyat_sifir" }]);
  });

  test("ürünlerin bir kısmı inince kasanın yeni sayısı yazılır: kart yalnız kalanı söyler, geçmişe satır eklenmez", async () => {
    await stokBildirimi([urun.tepsi]);
    await noteMenuRaporu(db, "nairobi", { uygulanan: "x", kip: "panel" } as never, new Date(Date.now() - 86_400_000));
    const id = await taslak("mal_kabul", ["kase", "vazo", "fiyatsiz"]);
    const surum = await beklet(id, 3);
    const kart = async () => {
      const k = (await b.fisBasligi(mudur, id, "nairobi", "mal_kabul", db)).kasadaYok!;
      return [k.sayi, k.kesin, k.urunler.map((x) => x.ad)];
    };
    assert.deepEqual(await kart(), [3, true, ["Candle", "Bowl", "Vase"]]);
    await noteMenuRaporu(db, "nairobi", { uygulanan: "y", kip: "panel" } as never, new Date(Date.now() + 60_000));
    const gecmis = async () => (await db.select({ id: s.activityLog.id }).from(s.activityLog)).length;
    const once = await gecmis();
    const bildir = (sayi: number, anahtar: string) => b.kasaDurumuYaz("nairobi", { belge: id, surum, kasa: KASA, neden: "urun_yok", sayi, anahtar }, db);
    assert.deepEqual(await bildir(1, "kalan-bir-1"), { tekrar: false });
    assert.deepEqual(await kart(), [1, true, ["Candle"]]);
    assert.deepEqual(await bildir(1, "kalan-bir-1"), { tekrar: true });
    assert.deepEqual(await bildir(1, "kalan-bir-2"), { tekrar: true });
    assert.equal(await gecmis(), once);
    await b.kasaUygulandiYaz("nairobi", { belge: id, surum, kasa: KASA, egitim: false, an: new Date(), uygulanan: [], uygulanmayan: [] }, db);
    assert.deepEqual(await bildir(2, "gec-kalan-1"), { tekrar: true }, "uygulanmış belgeye geç gelen sayı yazılmaz");
  });

  test("sırada bekleyen sayım, onu bekleten belgeleri yalnız yetkiliye gösterir", async () => {
    const { id } = await b.belgeAc(mudur, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    const zaman = new Date().toISOString();
    await b.okutmalariYaz(mudur, id, { cihaz: "telefon-kasadayok-1", gonderim: zaman, olaylar: [{ id: randomUUID(), barkod: BARKOD.tepsi, adet: 1, zaman }] }, db);
    const { surum } = await b.sayimiBitir(mudur, id, db);
    assert.equal((await b.sayimSonrasi(mudur, id, "nairobi", db)).yetkili?.oncekiler, undefined);
    await b.kasaDurumuYaz("nairobi", { belge: id, surum, kasa: KASA, neden: "onceki_belge", sayi: 2 }, db);
    const bekleyen = await db.select({ id: s.magazaStokBelgeleri.id }).from(s.magazaStokBelgeleri).where(eq(s.magazaStokBelgeleri.kasaDurumNeden, "urun_yok"));
    assert.equal(bekleyen.length, 2);
    assert.deepEqual((await b.sayimSonrasi(mudur, id, "nairobi", db)).yetkili?.oncekiler, bekleyen.map((x) => ({ id: x.id, tur: "mal_kabul" })));
    assert.equal((await b.sayimSonrasi(personel, id, "nairobi", db)).yetkili, undefined);
  });

  test("bekleyen belge yokken listede stok bildirimi okunmaz", async () => {
    const gunluk: string[] = [];
    const istemci = postgres(process.env.DATABASE_URL!, { max: 1 });
    const gunluklu = drizzle(istemci, { schema: s, logger: { logQuery: (q) => void gunluk.push(q) } }) as unknown as DB;
    try {
      await b.belgeleriListele(mudur, "nairobi", { tur: "cikis" }, gunluklu);
      assert.ok(gunluk.length > 0, "günlük boş");
      assert.equal(gunluk.filter((q) => q.includes("magaza_stok_ozetleri")).length, 0);
    } finally {
      await istemci.end();
    }
  });
});
