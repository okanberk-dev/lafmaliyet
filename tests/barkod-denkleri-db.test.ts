// Okutulan barkodun denk biçimleriyle bulunması (docs/BARKOD.md › Biçim ve sağlama hanesi), gerçek Postgres'te, veri
// katmanının kendisiyle. Kenya mağazası Nairobi'de 13 haneli (baştaki 0'lı EAN-13 = UPC-A), 12 haneli ve UPC-A karşılığı
// UPC-E olan ürünler; okuyucu (ZEBRA TC21 DataWedge) UPC-A'yı 12 hane, koli kodunu 14 hane, UPC-E'yi 8 hane gönderir:
// - Ürün bul, Ürünler'in kutusu ve barkodla bulma: 12 haneyle okutulan 13 haneli kayıt bulunur (14 hane ve UPC-E de); GTIN
//   boyu olmayan kod (11 hane) bulunmaz; tam eşitlik (barkod, sonra stok kodu) önce gelir; iki ürün denk çıkınca bulunamadı;
//   başka şubenin ürünü bulunmaz; kafe (Tuzla) bugünkü gibi reddedilir;
// - Ürünler listesinin araması denk biçimi de listeler (çakışmada ikisini birden);
// - tekillik (ürün formu): denk biçim de aynı barkoddur (kasanın kuralı), cümle öbür ürünün saklanan barkodunu söyler; tam
//   eşitliğin cümlesi değişmedi; ürün kendi barkodunu denk biçimine çevirebilir; başka mağazada serbest;
// - sayım ve mal kabul okutmaları (telefon): denk biçimle okutulan ürüne yazılır, çakışmada ve 11 hanede bilinmeyen; telefonun
//   sözlüğü aynı eşlemeyi yapar; dosyadan açılış sayımı da aynı kuralla eşler;
// - EAN-8 sağlaması da tutan UPC-E (01234558): UPC-A karşılığının kaydı bulunur; EAN-8 okunuşu da başka üründeyse bulunamadı.
// Saf kural ve kasanın kuralıyla aynı sonuç tests/barkod-denkleri.test.ts'te; kafenin çıktısının bayt bayt aynı kaldığı
// tests/perakende-katalog-sabit-db.test.ts ve tests/stok-belgesi-sabit-db.test.ts'te (değişmedi).
//
// BARKOD_DENK_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/barkod-denkleri-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { SayimSozlugu } from "../src/lib/perakende/sayim-sozluk";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.BARKOD_DENK_TEST_DATABASE_URL;
const DB_NAME = `lm_barkod_denk_${process.pid}`;
const ASIL = "asil@ornek.com";

class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
}

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type Kisi = import("../src/server/perakende/stok-belgesi").StokKisisi;

/** Kodlar: UPC-A 13 hane yazılmış; EAN-13 baştaki 0'lı; UPC-E 04252614'ün UPC-A karşılığı 042100005264, 13 hane yazılmış */
const KOD = { upc13: "0036000291452", ean13: "0012345678905", nevresim: "8680000000013", upcE13: "0042100005264", mombasa: "0076543210983" };

describe("barkodun denk biçimleri, veritabanında", { skip: !SERVER_URL && "BARKOD_DENK_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let k: typeof import("../src/server/perakende/katalog");
  let bul: typeof import("../src/server/perakende/urun-bul");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let dosya: typeof import("../src/server/perakende/sayim-dosya");
  const jar = new Jar();
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "tuzlaMuduru", Kisi>;
  const urun = { upc: 0, ean: 0, nevresim: 0, upcE: 0, mombasa: 0, skulu: 0 };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "barkod-denkleri-testi-icin-en-az-otuz-iki-karakterlik-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers({ "next-action": "test" }) });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to });
      },
      notFound: () => {
        throw new Error("NEXT_NOT_FOUND");
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT" || (e as Error)?.message === "NEXT_NOT_FOUND") throw e;
      },
    });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const nextServer = require("next/server") as typeof import("next/server");
    stub("next/server", { ...nextServer, connection: async () => {}, after: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...MAGAZA },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...MAGAZA },
    ]);
    const u = async (name: string, email: string, role: "admin" | "manager" | "staff", branchId: string | null) =>
      (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    kisi.ana = { id: await u("Asıl", ASIL, "admin", null), name: "Asıl", role: "admin", branchId: null };
    kisi.mudur = { id: await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi"), name: "Wanjiru", role: "manager", branchId: "nairobi" };
    kisi.personel = { id: await u("Otieno", "otieno@ornek.com", "staff", "nairobi"), name: "Otieno", role: "staff", branchId: "nairobi" };
    kisi.tuzlaMuduru = { id: await u("Tuzla Müdür", "tzmudur@ornek.com", "manager", "tuzla"), name: "Tuzla Müdür", role: "manager", branchId: "tuzla" };
    k = await import("../src/server/perakende/katalog");
    bul = await import("../src/server/perakende/urun-bul");
    b = await import("../src/server/perakende/stok-belgesi");
    dosya = await import("../src/server/perakende/sayim-dosya");
    const yeni = async (sube: string, girdi: Parameters<typeof k.urunOlustur>[2]) => (await k.urunOlustur(kisi.ana, sube, girdi)).urun.id;
    urun.upc = await yeni("nairobi", { ad: "Imported UPC Item", barkod: KOD.upc13, kategoriYolu: "Kitchen", fiyat: 500_00 });
    urun.ean = await yeni("nairobi", { ad: "Zero Led EAN Item", barkod: KOD.ean13, kategoriYolu: "Kitchen", fiyat: 600_00 });
    urun.nevresim = await yeni("nairobi", { ad: "Duvet Cover Beige", barkod: KOD.nevresim, sku: "mc-dcs-bej-200", kategoriYolu: "Bedroom", fiyat: 1_990_00 });
    urun.upcE = await yeni("nairobi", { ad: "Imported UPC-E Item", barkod: KOD.upcE13, kategoriYolu: "Kitchen", fiyat: 300_00 });
    // Stok kodu 12 haneli bir rakam dizisi olan ürün: tam eşitlik (stok kodu) denk barkoddan önce gelir
    urun.skulu = await yeni("nairobi", { ad: "Numeric SKU Item", sku: "076543210983", kategoriYolu: "Kitchen", fiyat: 100_00 });
    urun.mombasa = await yeni("mombasa", { ad: "Mombasa Only", barkod: KOD.mombasa, fiyat: 700_00 });
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const red = async (p: Promise<unknown>, cumle: string | RegExp) => {
    await assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.message);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  };
  const kodla = async (kod: string, sube = "nairobi", kim: Kisi = kisi.personel) => (await k.koduylaBul(kim, sube, kod, db))?.id ?? null;
  const kutudan = async (kod: string) => (await k.koduylaBul(kisi.mudur, "nairobi", kod, db, ["katalog.yonet"], { yalnizBarkod: true }))?.id ?? null;
  const barkodla = async (kod: string, sube = "nairobi") => (await k.barkodlaBul(kisi.ana, sube, kod, db))?.id ?? null;

  test("Ürün bul, Ürünler'in kutusu ve barkodla bulma: 12, 13, 14 hane ve UPC-E aynı ürünü bulur; 11 hane bulmaz", async () => {
    for (const kod of ["036000291452", "0036000291452", "00036000291452", " 0036 0002 91452 "]) {
      assert.equal(await kodla(kod), urun.upc, `Ürün bul ${kod}`);
      assert.equal(await kutudan(kod), urun.upc, `Ürünler'in kutusu ${kod}`);
      assert.equal(await barkodla(kod), urun.upc, `barkodla ${kod}`);
    }
    for (const kod of ["012345678905", "00012345678905"]) assert.equal(await kodla(kod), urun.ean, kod);
    assert.equal(await kodla("08680000000013"), urun.nevresim, "koli kodu (GTIN-14)");
    // UPC-E 8 hane (okuyucunun varsayılanı) ve 12 haneli UPC-A ("Convert UPCE0 To UPCA") 13 haneli kaydı bulur
    for (const kod of ["04252614", "042100005264"]) assert.equal(await kodla(kod), urun.upcE, kod);
    // GTIN boyu olmayan kod denk aramaz
    assert.equal(await kodla("36000291452"), null);
    assert.equal(await barkodla("36000291452"), null);
    // Ürün bul'un kartı da (urunBul)
    const kart = await bul.urunBul(kisi.personel, "nairobi", "036000291452", db);
    assert.equal(kart?.urun.id, urun.upc);
    assert.equal(JSON.stringify(kart).includes("alisMaliyeti"), false, "personel maliyet görmez");
    // Stok kodu araması değişmedi: tam stok kodu bulur, stok kodunun "denk biçimi" bulmaz
    assert.equal(await kodla("MC-DCS-BEJ-200"), urun.nevresim);
    assert.equal(await kodla("0076543210983"), null, "stok kodu 076543210983; 13 haneli biçimi stok kodu olarak aranmaz");
  });

  test("başka şubenin ürünü bulunmaz; kafe (Tuzla) ve 'Tümü' bugünkü gibi reddedilir", async () => {
    // Mombasa'nın 0076543210983'ü Nairobi'den hiçbir biçimle bulunmaz (yalnız Nairobi'nin stok kodu tutar)
    assert.equal(await barkodla("076543210983"), null);
    assert.equal(await barkodla("00076543210983"), null);
    // Nairobi'nin ürünü Mombasa'dan bulunmaz; Mombasa kendi ürününü denk biçimle bulur
    assert.equal(await barkodla("036000291452", "mombasa"), null);
    assert.equal(await barkodla("076543210983", "mombasa"), urun.mombasa);
    for (const kod of ["0036000291452", "036000291452"]) {
      await red(k.koduylaBul(kisi.tuzlaMuduru, "tuzla", kod, db), k.KATALOG_PERAKENDE_DEGIL);
      await red(k.barkodlaBul(kisi.ana, "tuzla", kod, db), k.KATALOG_PERAKENDE_DEGIL);
      await red(k.koduylaBul(kisi.ana, ALL_BRANCHES, kod, db), k.KATALOG_TUMU);
    }
  });

  test("tam eşitlik önce: barkod tam, sonra stok kodu tam, en son denk barkod", async () => {
    // 076543210983 Nairobi'de bir ürünün stok kodu; Mombasa'daki ürünün barkodunun denki (başka şube) ama Nairobi'de denk barkod yok
    assert.equal(await kodla("076543210983"), urun.skulu);
    // Nairobi'ye 0076543210983'ün 14 haneli biçimiyle barkodlu ürün: 12 haneli kod yine stok kodu tam eşitliğiyle ürününü bulur
    const koli = (await k.urunOlustur(kisi.ana, "nairobi", { ad: "Carton Coded Item", barkod: "00076543210983", kategoriYolu: "Kitchen", fiyat: 100_00 })).urun.id;
    assert.equal(await kodla("076543210983"), urun.skulu, "stok kodunun tam eşitliği denk barkoddan önce");
    // Ürünler'in kutusu stok koduna bakmaz: denk barkod ürünü açar
    assert.equal(await kutudan("076543210983"), koli);
    assert.equal(await barkodla("076543210983"), koli);
    assert.equal(await kodla("0076543210983"), koli);
  });

  test("tekillik (ürün formu): denk biçim de aynı barkod; cümle öbür ürünün barkodunu söyler; tam eşitliğin cümlesi aynı", async () => {
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Copy", barkod: KOD.upc13, fiyat: 100_00 }), "Bu barkod bu şubede başka bir üründe: Imported UPC Item");
    for (const kod of ["036000291452", "00036000291452"]) {
      await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Copy", barkod: kod, fiyat: 100_00 }), "Bu barkod bu şubede başka bir üründe: Imported UPC Item (0036000291452)");
    }
    await red(k.urunGuncelle(kisi.ana, "nairobi", urun.nevresim, { barkod: "012345678905" }), "Bu barkod bu şubede başka bir üründe: Zero Led EAN Item (0012345678905)");
    // UPC-E ile UPC-A karşılığı aynı barkod
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Copy", barkod: "04252614", fiyat: 100_00 }), "Bu barkod bu şubede başka bir üründe: Imported UPC-E Item (0042100005264)");
    // Ürün kendi barkodunu denk biçimine çevirebilir (kendisiyle çakışmaz), geri de
    assert.equal((await k.urunGuncelle(kisi.ana, "nairobi", urun.upc, { barkod: "036000291452" })).urun.barkod, "036000291452");
    assert.equal((await k.urunGuncelle(kisi.ana, "nairobi", urun.upc, { barkod: KOD.upc13 })).urun.barkod, KOD.upc13);
    // Başka mağazada serbest
    const m = await k.urunOlustur(kisi.ana, "mombasa", { ad: "Imported UPC Item", barkod: "036000291452", fiyat: 500_00 });
    assert.equal(m.urun.barkod, "036000291452");
    // Ürünler listesinin araması denk biçimi de listeler
    const liste = await k.katalogListele(kisi.mudur, "nairobi", { arama: "036000291452" }, db);
    assert.deepEqual(liste.urunler.map((x) => x.id), [urun.upc]);
    const upcE = await k.katalogListele(kisi.mudur, "nairobi", { arama: "04252614" }, db);
    assert.deepEqual(upcE.urunler.map((x) => x.id), [urun.upcE]);
  });

  test("sayım ve mal kabul okutmaları: denk biçimle okutulan ürüne yazılır; 11 hane bilinmeyen; sözlük aynı eşlemeyi yapar", async () => {
    const sayim = await b.belgeAc(kisi.mudur, "nairobi", { tur: "sayim", kapsam: "tam", acilis: true }, db);
    const olay = (barkod: string) => ({ id: randomUUID(), zaman: new Date().toISOString(), adet: 1, barkod });
    const kodlar = ["036000291452", "00036000291452", "012345678905", "08680000000013", "04252614", "36000291452", KOD.upc13];
    const olaylar = kodlar.map(olay);
    const r = await b.okutmalariYaz(kisi.personel, sayim.id, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar }, db);
    assert.deepEqual(
      r.sonuclar.map((x) => x.urunId),
      [urun.upc, urun.upc, urun.ean, urun.nevresim, urun.upcE, null, urun.upc],
    );
    const yazilan = await db.select({ id: s.magazaStokOkutmalari.id, urunId: s.magazaStokOkutmalari.urunId, barkod: s.magazaStokOkutmalari.barkod }).from(s.magazaStokOkutmalari).where(eq(s.magazaStokOkutmalari.belgeId, sayim.id));
    const byId = new Map(yazilan.map((x) => [x.id, x]));
    assert.deepEqual(olaylar.map((o) => byId.get(o.id)?.urunId ?? null), [urun.upc, urun.upc, urun.ean, urun.nevresim, urun.upcE, null, urun.upc]);
    // Okunan ham kod olduğu gibi saklanır (12 hane 12 hane)
    assert.equal(byId.get(olaylar[0].id)?.barkod, "036000291452");
    // Telefonun sözlüğü sunucunun eşlemesiyle aynı: "bilinmeyen" çizip sözlüğü yeniden istemez
    const sozluk = new SayimSozlugu(await b.sayimSozlugu(kisi.personel, "nairobi", db));
    assert.deepEqual(kodlar.map((x) => sozluk.bul(x)?.id ?? null), [urun.upc, urun.upc, urun.ean, urun.nevresim, urun.upcE, null, urun.upc]);
    // Mal kabul fişi (taslak): 14 haneli koli kodu ürüne yazılır
    const mk = await b.belgeAc(kisi.personel, "nairobi", { tur: "mal_kabul", kaynakTur: "ithalat", kaynakNo: "C-2026-201", tedarikciAdi: "Acme Imports" }, db);
    const m = await b.okutmalariYaz(kisi.personel, mk.id, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar: [olay("08680000000013"), olay("042100005264")] }, db);
    assert.deepEqual(m.sonuclar.map((x) => x.urunId), [urun.nevresim, urun.upcE]);
  });

  test("dosyadan açılış sayımı aynı kuralla eşler: 12 hane ve UPC-E ürüne, 11 hane bilinmeyen", async () => {
    const [acik] = await db.select({ id: s.magazaStokBelgeleri.id }).from(s.magazaStokBelgeleri).where(and(eq(s.magazaStokBelgeleri.branchId, "nairobi"), eq(s.magazaStokBelgeleri.tur, "sayim")));
    assert.ok(acik, "açılış sayımı açık");
    const an = new Date(Date.now() - 60_000).toISOString();
    const govde = ["Barcode,SKU,Quantity,Counted at,Section", `"036000291452",,2,"${an}",`, `"04252614",,1,"${an}",`, `"36000291452",,1,"${an}",`].join("\r\n") + "\r\n";
    const bayt = new TextEncoder().encode(govde);
    const o = await dosya.sayimDosyasiOnizle(kisi.mudur, "nairobi", acik.id, { ad: "stock.csv", bayt }, db);
    assert.equal(o.tur, "onizleme", JSON.stringify(o));
    if (o.tur !== "onizleme") return;
    const satirlar = new Map(o.satirlar.map((x) => [x.kod, x]));
    assert.equal(satirlar.get("036000291452")?.ad, "Imported UPC Item");
    assert.equal(satirlar.get("04252614")?.ad, "Imported UPC-E Item");
    assert.equal(satirlar.get("36000291452")?.ad, null);
    assert.ok(satirlar.get("36000291452")?.sorunlar.some((x) => x.kod === "bilinmeyen_barkod"), "11 hane bilinmeyen barkod");
    const y = await dosya.sayimDosyasiUygula(kisi.mudur, "nairobi", acik.id, { ad: "stock.csv", bayt }, { ozet: o.ozet, atla: true }, db);
    assert.ok(y, "yüklendi");
    const yazilan = await db
      .select({ urunId: s.magazaStokOkutmalari.urunId, barkod: s.magazaStokOkutmalari.barkod, adet: s.magazaStokOkutmalari.adet })
      .from(s.magazaStokOkutmalari)
      .where(and(eq(s.magazaStokOkutmalari.belgeId, acik.id), eq(s.magazaStokOkutmalari.cihazAdi, "stock.csv")));
    assert.deepEqual(
      yazilan.map((x) => [x.barkod, x.urunId, x.adet]).sort(),
      [
        ["036000291452", urun.upc, 2],
        ["04252614", urun.upcE, 1],
      ].sort(),
    );
  });

  test("iki ürün denk çıkınca bulunamadı (yanlış ürüne yazılmaz); tam tutan yine bulunur", async () => {
    // Kafe döneminden ya da eski içe aktarmadan kalmış, aynı GTIN'i 12 hane taşıyan ikinci ürün (tekillik bugün bunu reddeder)
    const [eski] = await db.insert(s.perakendeUrunler).values({ branchId: "nairobi", ad: "Old UPC Copy", barkod: "036000291452", fiyat: 500_00 }).returning({ id: s.perakendeUrunler.id });
    assert.equal(await kodla("036000291452"), eski.id, "12 hane tam tutar");
    assert.equal(await kodla(KOD.upc13), urun.upc, "13 hane tam tutar");
    assert.equal(await kodla("00036000291452"), null, "14 hane iki ürüne denk: bulunamadı");
    assert.equal(await barkodla("00036000291452"), null);
    assert.equal(await kutudan("00036000291452"), null);
    // Liste ikisini de gösterir (kişi seçer)
    const liste = await k.katalogListele(kisi.mudur, "nairobi", { arama: "00036000291452" }, db);
    assert.deepEqual(liste.urunler.map((x) => x.id).sort((x, y) => x - y), [urun.upc, eski.id].sort((x, y) => x - y));
    // Sayım: denk çakışmada ürünsüz (bilinmeyen) yazılır; sözlük de bilinmeyen der
    const [sayim] = await db.select({ id: s.magazaStokBelgeleri.id }).from(s.magazaStokBelgeleri).where(and(eq(s.magazaStokBelgeleri.branchId, "nairobi"), eq(s.magazaStokBelgeleri.tur, "sayim")));
    const r = await b.okutmalariYaz(
      kisi.personel,
      sayim.id,
      { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), zaman: new Date().toISOString(), adet: 1, barkod: "00036000291452" }] },
      db,
    );
    assert.deepEqual(r.sonuclar.map((x) => x.urunId), [null]);
    const sozluk = new SayimSozlugu(await b.sayimSozlugu(kisi.personel, "nairobi", db));
    assert.equal(sozluk.bul("00036000291452"), null);
    assert.equal(sozluk.bul("036000291452")?.id, eski.id);
  });

  test("EAN-8 sağlaması da tutan UPC-E (son hanesi 5–9): UPC-A karşılığının kaydını bulur; iki okunuş iki ürüne çıkarsa bulunamadı", async () => {
    // 01234558: UPC-E olarak 012345000058'e açılır, EAN-8 sağlaması da tutar; ürün 13 hane yazılmış
    const kisa = (await k.urunOlustur(kisi.ana, "nairobi", { ad: "Imported Short UPC Item", barkod: "0012345000058", kategoriYolu: "Kitchen", fiyat: 200_00 })).urun.id;
    for (const kod of ["01234558", "012345000058", "00012345000058"]) {
      assert.equal(await kodla(kod), kisa, `Ürün bul ${kod}`);
      assert.equal(await kutudan(kod), kisa, `Ürünler'in kutusu ${kod}`);
      assert.equal(await barkodla(kod), kisa, `barkodla ${kod}`);
    }
    const liste = await k.katalogListele(kisi.mudur, "nairobi", { arama: "01234558" }, db);
    assert.deepEqual(liste.urunler.map((x) => x.id), [kisa]);
    // Tekillik: UPC-E yazımı aynı barkod
    await red(k.urunOlustur(kisi.ana, "nairobi", { ad: "Copy", barkod: "01234558", fiyat: 100_00 }), "Bu barkod bu şubede başka bir üründe: Imported Short UPC Item (0012345000058)");
    // Sayım okutması ve telefonun sözlüğü aynı ürüne eşler
    const [sayim] = await db.select({ id: s.magazaStokBelgeleri.id }).from(s.magazaStokBelgeleri).where(and(eq(s.magazaStokBelgeleri.branchId, "nairobi"), eq(s.magazaStokBelgeleri.tur, "sayim")));
    const okut = async (barkod: string) =>
      (await b.okutmalariYaz(kisi.personel, sayim.id, { cihaz: "telefon-otieno-1", cihazAdi: "Zebra 1", gonderim: new Date().toISOString(), olaylar: [{ id: randomUUID(), zaman: new Date().toISOString(), adet: 1, barkod }] }, db)).sonuclar.map((x) => x.urunId);
    assert.deepEqual(await okut("01234558"), [kisa]);
    assert.equal(new SayimSozlugu(await b.sayimSozlugu(kisi.personel, "nairobi", db)).bul("01234558")?.id, kisa);
    // EAN-8 okunuşunun 12 hanesi başka GTIN (UPC-A karşılığının denki değil): yazılabilir; 8 hane artık iki ürüne denk, bulunamadı
    const ean8 = (await k.urunOlustur(kisi.ana, "nairobi", { ad: "Short EAN-8 Item", barkod: "000001234558", kategoriYolu: "Kitchen", fiyat: 100_00 })).urun.id;
    assert.equal(await kodla("01234558"), null, "iki okunuş iki ürün: bulunamadı");
    assert.equal(await barkodla("01234558"), null);
    assert.deepEqual(await okut("01234558"), [null]);
    assert.equal(new SayimSozlugu(await b.sayimSozlugu(kisi.personel, "nairobi", db)).bul("01234558"), null);
    // Her ürün kendi yazımıyla ve kendi GTIN biçimleriyle bulunur
    assert.equal(await kodla("000001234558"), ean8);
    assert.equal(await kodla("0000001234558"), ean8);
    assert.equal(await kodla("012345000058"), kisa);
  });
});
