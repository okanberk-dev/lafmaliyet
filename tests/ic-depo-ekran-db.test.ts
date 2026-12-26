// Mağazanın iç depoları, Stok özeti ve Ürün bul ekranlarının veri katmanı (docs/MAGAZA-STOK.md › İç depolar ve depo transferi;
// src/server/perakende/stok-ozeti.ts, src/server/perakende/urun-bul.ts), gerçek Postgres'te:
// - Stok özeti'nin yer süzgeci: Tümü (toplam), Mağaza (toplam − Σ depolar), depo (yalnız o deponun kaydı); sayaçlar, süzgeç,
//   arama ve yöneticinin değeri seçilen yerin miktarıyla; müdürün yanıtında değer yok;
// - seçim yalnız İç depolar açık, şubede depo var ve gösterilen özet depo dağılımını biliyorken (NULL değil); değilse yerler boş,
//   yer Tümü; başka şubenin deposu ya da bilinmeyen kimlik Tümü'ye düşer; boş arşiv deposu listede yok, stoklusu "arşivde";
// - Listeyi indir seçili yerin satırlarını yazar, yerin adı dosyanın ilk satırında;
// - Ürün bul: adedi görebilen kişiye yerlere dağılım (yalnız depo kaydı olan üründe); kör sayımda personelin yanıtında adet de
//   dağılım da yok; İç depolar kapalıyken ya da dağılım bilinmezken anahtar yok; Ürünler listesinin görünümünde dağılım yok.
//
// IC_DEPO_EKRAN_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/ic-depo-ekran-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import ExcelJS from "exceljs";
import postgres from "postgres";

import { DEFAULT_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.IC_DEPO_EKRAN_TEST_DATABASE_URL;
const DB_NAME = `lm_ic_depo_ekran_${process.pid}`;

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim", "icdepo"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

describe("iç depolar, Stok özeti ve Ürün bul, veritabanında", { skip: !SERVER_URL && "IC_DEPO_EKRAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let d: typeof import("../src/server/perakende/ic-depo");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let so: typeof import("../src/server/perakende/stok-ozeti");
  let bul: typeof import("../src/server/perakende/urun-bul");
  const kisi = {} as Record<"ana" | "mudur" | "personel", Kisi>;
  const urun = { bej: 0, gri: 0, havlu: 0, perde: 0 };
  const depo = { arka: 0, ust: 0, bos: 0, stoklu: 0, mombasa: 0 };
  const AN = new Date("2026-12-20T09:00:00Z");

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "ic-depo-ekran-testi-icin-en-az-otuz-iki-karakterlik-gizli-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => new Map(), headers: async () => new Headers() });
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
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", "asil@ornek.com", "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    const k = await import("../src/server/perakende/katalog");
    const yeni = async (girdi: Parameters<typeof k.urunOlustur>[2]) => (await k.urunOlustur(kisi.ana, "nairobi", girdi, db)).urun.id;
    urun.bej = await yeni({ ad: "Duvet Cover", barkod: "8680000000013", grupKodu: "DC-200", nitelikler: [{ name: "Colour", value: "Beige" }], kategoriYolu: "Bedroom > Bed Linen", fiyat: 4_990_00, alisMaliyeti: 2_000_00 });
    urun.gri = await yeni({ ad: "Duvet Cover", barkod: "8680000000020", grupKodu: "DC-200", nitelikler: [{ name: "Colour", value: "Grey" }], kategoriYolu: "Bedroom > Bed Linen", fiyat: 4_990_00, alisMaliyeti: 2_000_00 });
    urun.havlu = await yeni({ ad: "Bath Towel", barkod: "8680000000044", kategoriYolu: "Bath > Towels", fiyat: 1_250_00, alisMaliyeti: 400_00 });
    urun.perde = await yeni({ ad: "Linen Curtain", sku: "CU-140", kategoriYolu: "Living > Curtains", fiyat: 6_500_00, alisMaliyeti: 3_000_00 });
    d = await import("../src/server/perakende/ic-depo");
    b = await import("../src/server/perakende/stok-belgesi");
    so = await import("../src/server/perakende/stok-ozeti");
    bul = await import("../src/server/perakende/urun-bul");
    depo.arka = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Back room" }, db)).id;
    depo.ust = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Upstairs" }, db)).id;
    depo.bos = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Old shed" }, db)).id;
    depo.stoklu = (await d.depoKaydet(kisi.ana, "nairobi", { ad: "Annex" }, db)).id;
    depo.mombasa = (await d.depoKaydet(kisi.ana, "mombasa", { ad: "Mombasa store" }, db)).id;
    // Özet yokken ikisi de arşivlenir; "Annex" sonra (bayat özette) stoklu görünecek
    await d.depoArsivle(kisi.ana, "nairobi", depo.bos, db);
    await d.depoArsivle(kisi.ana, "nairobi", depo.stoklu, db);
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const ozet = async (bakiyeler: [number, number][], depoBakiyeleri: [number, number, number][] | null, egitim = false) => {
    await db
      .insert(s.magazaStokOzetleri)
      .values({ branchId: "nairobi", egitim, an: AN, neden: "belge", bakiyeler, depoBakiyeleri, kasaKimligi: "kasa_depo_01", anahtar: randomUUID() })
      .onConflictDoUpdate({ target: [s.magazaStokOzetleri.branchId, s.magazaStokOzetleri.egitim], set: { bakiyeler, depoBakiyeleri } });
  };
  const ozellik = async (features: string[]) => db.update(s.branches).set({ features }).where(eq(s.branches.id, "nairobi"));
  const miktarlar = (r: { satirlar: { id: number; miktar: number }[] }) => Object.fromEntries(r.satirlar.map((x) => [x.id, x.miktar]));
  const TOPLAM: [number, number][] = [];
  const DAGILIM: [number, number, number][] = [];

  test("Stok özeti: dağılım bilinmezken yer seçimi yok (yerler boş, istenen yer Tümü'ye düşer)", async () => {
    TOPLAM.push([urun.bej, 10], [urun.gri, 2], [urun.havlu, 5], [urun.perde, 0]);
    await ozet(TOPLAM, null);
    const r = await so.stokOzetiEkrani(kisi.ana, "nairobi", { yer: depo.arka }, db);
    assert.equal(r.yer, "tumu");
    assert.deepEqual(r.yerler, []);
    assert.deepEqual(miktarlar(r), { [urun.bej]: 10, [urun.gri]: 2, [urun.havlu]: 5, [urun.perde]: 0 });
  });

  test("Stok özeti: Tümü, Mağaza ve depo; sayaçlar, süzgeç, arama ve değer seçilen yerle; yerlerin listesi", async () => {
    DAGILIM.push([depo.arka, urun.bej, 6], [depo.ust, urun.bej, 1], [depo.arka, urun.havlu, 5], [depo.ust, urun.gri, 3], [depo.stoklu, urun.perde, 2]);
    await ozet(TOPLAM, DAGILIM);

    const tumu = await so.stokOzetiEkrani(kisi.ana, "nairobi", {}, db);
    assert.equal(tumu.yer, "tumu");
    // Mağaza, sonra depolar ada göre; boş arşiv deposu yok, stoklu arşiv deposu işaretli
    assert.deepEqual(tumu.yerler, [
      { id: null, ad: "Mağaza", arsiv: false },
      { id: depo.stoklu, ad: "Annex", arsiv: true },
      { id: depo.arka, ad: "Back room", arsiv: false },
      { id: depo.ust, ad: "Upstairs", arsiv: false },
    ]);
    assert.deepEqual(miktarlar(tumu), { [urun.bej]: 10, [urun.gri]: 2, [urun.havlu]: 5, [urun.perde]: 0 });
    assert.equal(tumu.deger?.toplam, 10 * 2_000_00 + 2 * 2_000_00 + 5 * 400_00);

    // Mağaza = toplam − Σ depolar
    const magaza = await so.stokOzetiEkrani(kisi.ana, "nairobi", { yer: null }, db);
    assert.equal(magaza.yer, null);
    assert.deepEqual(miktarlar(magaza), { [urun.bej]: 3, [urun.gri]: -1, [urun.havlu]: 0, [urun.perde]: -2 });
    assert.deepEqual(magaza.sayaclar, { urun: 4, kalan: 1, az: 1, tukenen: 1, eksi: 2, bilinmeyen: 0, arsiv: 0 });
    assert.equal(magaza.deger?.toplam, 3 * 2_000_00);
    assert.equal(magaza.ozetteOlmayan, tumu.ozetteOlmayan);

    // Depo: yalnız o deponun kayıtları
    const arka = await so.stokOzetiEkrani(kisi.ana, "nairobi", { yer: depo.arka }, db);
    assert.equal(arka.yer, depo.arka);
    assert.deepEqual(miktarlar(arka), { [urun.bej]: 6, [urun.havlu]: 5 });
    assert.deepEqual(arka.sayaclar, { urun: 2, kalan: 2, az: 0, tukenen: 0, eksi: 0, bilinmeyen: 0, arsiv: 0 });
    assert.equal(arka.deger?.toplam, 6 * 2_000_00 + 5 * 400_00);
    assert.equal(arka.ozetteOlmayan, 0, "depoda olmayan ürün 'özette yok' sayılmaz");
    // Süzgeç ve arama seçilen yerde
    assert.deepEqual(miktarlar(await so.stokOzetiEkrani(kisi.ana, "nairobi", { yer: depo.arka, arama: "towel" }, db)), { [urun.havlu]: 5 });
    assert.deepEqual(miktarlar(await so.stokOzetiEkrani(kisi.ana, "nairobi", { yer: null, suzgec: "eksi" }, db)), { [urun.gri]: -1, [urun.perde]: -2 });
    // Az kalan (3 ve altı) seçilen yerin miktarıyla: toplamda 10 olan ürün Mağaza'da 3, depoda 1 kaldıysa orada az kalandır
    assert.deepEqual([tumu.sayaclar.az, miktarlar(await so.stokOzetiEkrani(kisi.ana, "nairobi", { suzgec: "az" }, db))], [1, { [urun.gri]: 2 }]);
    assert.deepEqual(miktarlar(await so.stokOzetiEkrani(kisi.ana, "nairobi", { yer: null, suzgec: "az" }, db)), { [urun.bej]: 3 });
    assert.deepEqual(miktarlar(await so.stokOzetiEkrani(kisi.mudur, "nairobi", { yer: depo.ust, suzgec: "az" }, db)), { [urun.bej]: 1, [urun.gri]: 3 });
    assert.deepEqual(miktarlar(await so.stokOzetiEkrani(kisi.ana, "nairobi", { yer: depo.arka, suzgec: "az" }, db)), {});
    // Arşivdeki stoklu depo seçilir
    assert.deepEqual(miktarlar(await so.stokOzetiEkrani(kisi.ana, "nairobi", { yer: depo.stoklu }, db)), { [urun.perde]: 2 });

    // Müdür: aynı miktarlar, değer anahtarı yok
    const mudur = await so.stokOzetiEkrani(kisi.mudur, "nairobi", { yer: depo.ust }, db);
    assert.deepEqual(miktarlar(mudur), { [urun.bej]: 1, [urun.gri]: 3 });
    assert.equal("deger" in mudur, false);
    assert.equal(/"deger"|alisMaliyeti/.test(JSON.stringify(mudur)), false, "müdürün yanıtında değer yok");

    // Başka şubenin deposu, boş arşiv deposu ve bilinmeyen kimlik: Tümü
    for (const yer of [depo.mombasa, depo.bos, 2_000_000]) {
      const r = await so.stokOzetiEkrani(kisi.ana, "nairobi", { yer }, db);
      assert.equal(r.yer, "tumu", String(yer));
      assert.deepEqual(miktarlar(r), miktarlar(tumu));
    }
  });

  test("Stok özeti: deneme sekmesi kendi dağılımıyla; İç depolar kapalıyken seçim yok", async () => {
    // Deneme özeti dağılımsız: deneme sekmesinde seçim yok, gerçek sekmede var
    await ozet([[urun.bej, 99]], null, true);
    const deneme = await so.stokOzetiEkrani(kisi.ana, "nairobi", { deneme: true, yer: depo.arka }, db);
    assert.deepEqual([deneme.yer, deneme.yerler, miktarlar(deneme)], ["tumu", [], { [urun.bej]: 99 }]);
    await ozet([[urun.bej, 99]], [[depo.arka, urun.bej, 40]], true);
    const denemeDepo = await so.stokOzetiEkrani(kisi.ana, "nairobi", { deneme: true, yer: depo.arka }, db);
    assert.deepEqual([denemeDepo.yer, miktarlar(denemeDepo)], [depo.arka, { [urun.bej]: 40 }]);
    assert.equal((await so.stokOzetiEkrani(kisi.ana, "nairobi", { yer: depo.arka }, db)).yerler.length, 4);

    await ozellik(STOKLU.filter((x) => x !== "icdepo"));
    try {
      const r = await so.stokOzetiEkrani(kisi.ana, "nairobi", { yer: depo.arka }, db);
      assert.deepEqual([r.yer, r.yerler], ["tumu", []]);
      assert.deepEqual(miktarlar(r), { [urun.bej]: 10, [urun.gri]: 2, [urun.havlu]: 5, [urun.perde]: 0 });
    } finally {
      await ozellik(STOKLU);
    }
  });

  test("Listeyi indir: seçili yerin miktarları, yerin adı ilk satırda; tanınmayan yer Tümü; müdürün dosyasında değer yok", async () => {
    const oku = async (k: Kisi, secenek: Parameters<typeof so.stokOzetiDosyasi>[2]) => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load((await so.stokOzetiDosyasi(k, "nairobi", secenek, db, AN)).bayt as unknown as ArrayBuffer);
      const ws = wb.worksheets[0];
      const satirlar = Array.from({ length: ws.rowCount - 2 }, (_, i) => [ws.getCell(i + 3, 1).value, ws.getCell(i + 3, 2).value, ws.getCell(i + 3, 5).value]);
      return { ilk: ws.getCell(1, 1).value, satirlar, sutun: ws.columnCount };
    };
    const arka = await oku(kisi.ana, { yer: depo.arka });
    assert.equal(arka.ilk, "Stock summary: Nairobi · Back room · All · 2 products");
    assert.deepEqual(arka.satirlar, [["Bath Towel", null, 5], ["Duvet Cover", "Beige", 6]]);
    // Mağaza (şubenin dilinde adı) = toplam − Σ depolar; süzgeç bu yerin miktarıyla, ekrandakiyle aynı ürünler
    const magaza = await oku(kisi.mudur, { yer: null, suzgec: "eksi" });
    assert.equal(magaza.ilk, "Stock summary: Nairobi · Shop floor · Below zero · 2 products");
    assert.deepEqual(magaza.satirlar.map((x) => x[2]), [-1, -2]);
    assert.equal(magaza.sutun, 9, "müdürün dosyasında değer ve maliyet sütunu yok");
    // Az kalan süzgeci de seçilen yerin miktarıyla iner
    const az = await oku(kisi.mudur, { yer: depo.ust, suzgec: "az" });
    assert.equal(az.ilk, "Stock summary: Nairobi · Upstairs · Low stock · 2 products");
    assert.deepEqual(az.satirlar.map((x) => x[2]), [1, 3]);
    // Tümü, başka şubenin deposu ve bilinmeyen kimlik: bütün yerlerin toplamı, ilk satırda yer yazmaz
    for (const secenek of [{}, { yer: "tumu" as const }, { yer: depo.mombasa }, { yer: 2_000_000 }]) {
      const r = await oku(kisi.ana, secenek);
      assert.equal(r.ilk, "Stock summary: Nairobi · All · 4 products");
      assert.deepEqual(r.satirlar.map((x) => x[2]), [5, 10, 2, 0]);
    }
  });

  test("Ürün bul: yerlere dağılım; kör sayımda personelde gizli; İç depolar kapalıyken ve Ürünler listesinde yok", async () => {
    const an = AN.toISOString();
    const kart = await bul.urunBul(kisi.personel, "nairobi", "8680000000013", db);
    assert.deepEqual(kart?.stok, {
      durum: "adet",
      miktar: 10,
      an,
      dagilim: {
        magaza: 3,
        depolar: [
          { id: depo.arka, ad: "Back room", miktar: 6 },
          { id: depo.ust, ad: "Upstairs", miktar: 1 },
        ],
      },
    });
    // Çeşit de dağılımıyla
    assert.deepEqual(kart?.cesitler.find((c) => c.urun.id === urun.gri)?.stok, { durum: "adet", miktar: 2, an, dagilim: { magaza: -1, depolar: [{ id: depo.ust, ad: "Upstairs", miktar: 3 }] } });
    // Arşivdeki depoda kalan stok da adıyla
    assert.deepEqual((await bul.urunBul(kisi.mudur, "nairobi", "CU-140", db))?.stok, { durum: "adet", miktar: 0, an, dagilim: { magaza: -2, depolar: [{ id: depo.stoklu, ad: "Annex", miktar: 2 }] } });
    // Hiçbir depoda olmayan ürünün hepsi Mağaza'dadır
    await ozet(TOPLAM, DAGILIM.filter(([, u]) => u !== urun.havlu));
    assert.deepEqual((await bul.urunBul(kisi.personel, "nairobi", "8680000000044", db))?.stok, { durum: "adet", miktar: 5, an, dagilim: { magaza: 5, depolar: [] } });
    // Ürünler listesinin görünümü (stokGorunumleri) dağılım taşımaz
    const liste = await bul.stokGorunumleri(kisi.ana, "nairobi", [{ id: urun.bej, kategoriYolu: "Bedroom > Bed Linen" }], db);
    assert.deepEqual(liste.get(urun.bej), { durum: "adet", miktar: 10, an });

    // Kör sayım: personelin yanıtında ne adet ne dağılım; müdür görür
    const sayim = await b.belgeAc(kisi.personel, "nairobi", { tur: "sayim", kapsam: "tam" }, db);
    try {
      const gizli = await bul.urunBul(kisi.personel, "nairobi", "8680000000013", db);
      assert.deepEqual(gizli?.stok, { durum: "gizli" });
      assert.equal(/"miktar"|"dagilim"|Back room/.test(JSON.stringify(gizli)), false, "yanıtta adet ve dağılım yok");
      assert.equal((await bul.urunBul(kisi.mudur, "nairobi", "8680000000013", db))?.stok.durum, "adet");
      assert.ok(JSON.stringify((await bul.urunBul(kisi.mudur, "nairobi", "8680000000013", db))?.stok).includes("dagilim"), "müdür dağılımı görür");
    } finally {
      await b.belgeyiIptalEt(kisi.mudur, sayim.id, "Deneme sayımı", db);
    }

    // İç depolar kapalı ya da dağılım bilinmiyor: yalnız adet
    await ozellik(STOKLU.filter((x) => x !== "icdepo"));
    try {
      assert.deepEqual((await bul.urunBul(kisi.personel, "nairobi", "8680000000013", db))?.stok, { durum: "adet", miktar: 10, an });
    } finally {
      await ozellik(STOKLU);
    }
    await ozet(TOPLAM, null);
    assert.deepEqual((await bul.urunBul(kisi.personel, "nairobi", "8680000000013", db))?.stok, { durum: "adet", miktar: 10, an });
  });

  test("Ürün bul, deneme stoğu: gerçek özet yokken yerlere dağılımı, bölümsüz; gerçek özet gelince deneme okunmaz", async () => {
    const an = AN.toISOString();
    const y = await import("../src/server/perakende/depo-bolumu");
    const raf = (await y.bolumKaydet(kisi.ana, "nairobi", depo.arka, { ad: "Shelf A" }, db)).id;
    // Bölüm defterinde gerçek stok kaydı: deneme sayısının yanında okunmaz
    await db.insert(s.magazaStokBolumHareketleri).values({ branchId: "nairobi", bolumId: raf, urunId: urun.bej, miktar: 4, islemId: randomUUID(), an: AN });
    const kart = async (k: Kisi, kod: string) => (await bul.urunBul(k, "nairobi", kod, db))?.stok;
    const gercek = await kart(kisi.ana, "8680000000013");
    await db.delete(s.magazaStokOzetleri);
    assert.deepEqual(await kart(kisi.ana, "8680000000013"), { durum: "bildirilmedi" });
    await ozet([[urun.bej, 30], [urun.havlu, 8]], [[depo.arka, urun.bej, 12]], true);
    assert.deepEqual(await kart(kisi.personel, "8680000000013"), { durum: "adet", miktar: 30, an, dagilim: { magaza: 18, depolar: [{ id: depo.arka, ad: "Back room", miktar: 12 }] }, deneme: true });
    assert.deepEqual(await kart(kisi.personel, "8680000000044"), { durum: "adet", miktar: 8, an, dagilim: { magaza: 8, depolar: [] }, deneme: true });
    // Bölümde görünen stok denemede toplam yerine geçmez
    await ozet([[urun.havlu, 8]], [], true);
    assert.deepEqual(await kart(kisi.personel, "8680000000013"), { durum: "ozette_yok", an, deneme: true });
    await ozellik(STOKLU.filter((x) => x !== "icdepo"));
    try {
      assert.deepEqual(await kart(kisi.personel, "8680000000044"), { durum: "adet", miktar: 8, an, deneme: true });
    } finally {
      await ozellik(STOKLU);
    }
    await ozet(TOPLAM, null);
    assert.deepEqual(await kart(kisi.ana, "8680000000013"), gercek);
  });
});
