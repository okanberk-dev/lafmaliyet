// Mağazanın Stok özeti ekranının veri katmanı (KP-24a; src/server/perakende/stok-ozeti.ts) gerçek Postgres'te:
// - özet yokken boş (son sayım ve açılış yine okunur);
// - kasanın gerçek özetinden kalan, tükenen, eksi; bilinmeyen ürün ve arşiv; süzgeç, arama ve sayfa;
// - stoğun para değeri yalnız yöneticide: müdürün yanıtında değer ve maliyet anahtarı yok, sorgusu alis_maliyeti'ni okumaz;
// - deneme özeti ayrı istenir, gerçeğe karışmaz; gerçek özet gelince silinir;
// - son onaylı ya da uygulanmış sayım (deneme kipinde uygulanan ve süren sayım sayılmaz), açılış sayımı yapıldı mı;
// - kapı: personel, şubesiz personel, başka mağazanın müdürü, "Tümü", kafe (Tuzla: mağaza tablolarına sorgu yok), stoğu kapalı;
// - ölçüm: 10.000 ürünlü özet sunucuda süzülür ve sayfalanır (süre yazılır);
// - Listeyi indir (stokOzetiDosyasi): ekranla aynı kapı (personel, şubesiz, başka mağaza, "Tümü", kafe, stoğu kapalı), aynı
//   süzgeç ve arama (ekranın bütün sayfalarının satırları), değer ve alış maliyeti yalnız yöneticinin dosyasında (müdürün
//   sorgusu alış maliyetini okumaz), özet yokken ret, deneme özetinde dosya adı ve ilk satır, 20.000 satır sınırında ret.
//
// MAGAZA_STOK_OZETI_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-stok-ozeti-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import ExcelJS from "exceljs";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { ozetYokDurumu, STOK_DOSYA_EN_COK, type StokSuzgeci } from "../src/lib/perakende/stok-ozeti";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MAGAZA_STOK_OZETI_TEST_DATABASE_URL;
const DB_NAME = `lm_kp24_stok_${process.pid}`;
const KASA = "KASA-0001-stokozeti";

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

describe("mağazanın stok özeti, veritabanında", { skip: !SERVER_URL && "MAGAZA_STOK_OZETI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let k: typeof import("../src/server/perakende/katalog");
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  let so: typeof import("../src/server/perakende/stok-ozeti");
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "subesiz" | "mombasaMuduru", Kisi>;
  const urun = { bej: 0, havlu: 0, perde: 0, eski: 0, ipek: 0, mombasa: 0 };
  const gunluk: string[] = [];
  let gunlukluDb: DB;
  let gunlukluIstemci: postgres.Sql;
  let surum = 1000;
  // Özetin anı her gönderimde ilerler (kasaOzetiYaz saklanandan yeni olmayan özeti yok sayar; makinenin saatinden bağımsız)
  let anSayac = Date.parse("2026-12-14T00:00:00Z");

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-ozeti-testi-icin-en-az-otuz-iki-karakterlik-gizli-anahtar", ADMIN_2FA_OPTIONAL: "1" });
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
      { id: "nakuru", name: "Nakuru", sortOrder: 7, ...MAGAZA },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", "asil@ornek.com", "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.subesiz = await u("Baraka", "baraka@ornek.com", "staff", null);
    kisi.mombasaMuduru = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    k = await import("../src/server/perakende/katalog");
    kasa = await import("../src/server/perakende/stok-kasa");
    so = await import("../src/server/perakende/stok-ozeti");
    const yeni = async (girdi: Parameters<typeof k.urunOlustur>[2], sube = "nairobi") => (await k.urunOlustur(kisi.ana, sube, girdi, db)).urun.id;
    urun.bej = await yeni({ ad: "Duvet Cover", barkod: "8680000000013", sku: "DC-200-BEJ", nitelikler: [{ name: "Colour", value: "Beige" }], fiyat: 4_990_00, alisMaliyeti: 2_100_00 });
    urun.havlu = await yeni({ ad: "Bath Towel", barkod: "8680000000044", sku: "TW-70", fiyat: 1_250_00, alisMaliyeti: 400_00 });
    urun.perde = await yeni({ ad: "Linen Curtain", sku: "CU-140", fiyat: 6_500_00, alisMaliyeti: 3_000_00 });
    urun.eski = await yeni({ ad: "Old Pillow", barkod: "8680000000051", fiyat: 900_00, alisMaliyeti: 300_00 });
    urun.ipek = await yeni({ ad: "Silk Cushion", sku: "SC-1", fiyat: 2_000_00 });
    await k.urunArsivle(kisi.ana, "nairobi", urun.eski, true, db);
    urun.mombasa = await yeni({ ad: "Mombasa Towel", fiyat: 1_000_00 }, "mombasa");
    const url2 = new URL(process.env.DATABASE_URL!);
    gunlukluIstemci = postgres(url2.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_b, q) => void gunluk.push(q) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
  });

  after(async () => {
    await gunlukluIstemci?.end();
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
  /** İndirilen dosyanın ilk sayfası: satırlar (1'den; boş hücre undefined) */
  const dosyaOku = async (d: { ad: string; bayt: Uint8Array }) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(d.bayt) as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    const satir = (n: number) => Array.from((ws.getRow(n).values as unknown[]).slice(1));
    return { ad: d.ad, ws, satir, veri: Array.from({ length: Math.max(0, ws.rowCount - 2) }, (_, i) => satir(i + 3)) };
  };
  /** Ekranın bütün sayfalarının satır kimlikleri (dosyayla kıyas) */
  const ekranKimlikleri = async (kisiX: Kisi, sube: string, secenek: { suzgec?: StokSuzgeci; arama?: string; deneme?: boolean }) => {
    const ilk = await so.stokOzetiEkrani(kisiX, sube, secenek, db);
    const ids = ilk.satirlar.map((x) => x.id);
    for (let p = 2; p <= ilk.sayfaSayisi; p++) ids.push(...(await so.stokOzetiEkrani(kisiX, sube, { ...secenek, sayfa: p }, db)).satirlar.map((x) => x.id));
    return ids;
  };
  const GUN = new Date("2026-12-21T09:00:00Z");
  const ozetGonder = (bakiyeler: [number, number][], o: { egitim?: boolean; an?: Date; sube?: string; disarida?: number } = {}) =>
    kasa.kasaOzetiYaz(o.sube ?? "nairobi", { kasa: KASA, anahtar: randomUUID(), egitim: o.egitim ?? false, an: o.an ?? new Date((anSayac += 60_000)), neden: "gun_sonu", gun: "2026-12-13", bakiyeler, disarida: o.disarida ?? 0 }, db);
  const sayim = async (o: { durum: string; bitti: Date; acilis?: boolean; kapsam?: "tam" | "bolum"; egitim?: boolean | null; sube?: string }) =>
    (
      await db
        .insert(s.magazaStokBelgeleri)
        .values({
          branchId: o.sube ?? "nairobi",
          tur: "sayim",
          durum: o.durum,
          surum: ++surum,
          kapsam: o.kapsam ?? "tam",
          kapsamKategoriler: o.kapsam === "bolum" ? ["Bath"] : null,
          acilis: o.acilis ?? false,
          egitim: o.egitim ?? null,
          bittiAt: o.bitti,
          onaylandiAt: o.durum === "onaylandi" || o.durum === "uygulandi" ? o.bitti : null,
          uygulandiAt: o.durum === "uygulandi" ? o.bitti : null,
          acildiAt: new Date(o.bitti.getTime() - 3_600_000),
        })
        .returning({ id: s.magazaStokBelgeleri.id })
    )[0].id;

  test("özet yokken boş: satır yok, son sayım yok, açılış yapılmadı; yöneticinin değeri sıfır", async () => {
    const r = await so.stokOzetiEkrani(kisi.ana, "nairobi", {}, db);
    assert.equal(r.ozet, null);
    assert.deepEqual([r.gercekVar, r.denemeVar, r.toplam, r.satirlar.length, r.ozetteOlmayan], [false, false, 0, 0, 0]);
    assert.equal(ozetYokDurumu(r, false), "ozetYok");
    assert.deepEqual([r.sonSayim, r.acilisYapildi], [null, false]);
    assert.deepEqual(r.sube, { id: "nairobi", name: "Nairobi", country: "KE", currency: "KES" });
    const m = await so.stokOzetiEkrani(kisi.mudur, "nairobi", {}, db);
    assert.equal("deger" in m, false);
  });

  test("kapı: personel ve şubesiz yetkisiz; başka mağaza, Tümü, kafe ve stoğu kapalı mağaza reddedilir; kafede mağaza tablosuna sorgu yok", async () => {
    await red(so.stokOzetiEkrani(kisi.personel, "nairobi", {}, db), so.STOK_OZETI_YETKI_YOK);
    await red(so.stokOzetiEkrani(kisi.subesiz, "nairobi", {}, db), so.STOK_OZETI_YETKI_YOK);
    await red(so.stokOzetiEkrani(kisi.mombasaMuduru, "nairobi", {}, db), "Bu katalog Nairobi şubesinin; hesabınız Mombasa şubesinde");
    await red(so.stokOzetiEkrani(kisi.ana, ALL_BRANCHES, {}, db), k.KATALOG_TUMU);
    await red(so.stokOzetiEkrani(kisi.ana, "kisumu", {}, db), so.STOK_OZETI_STOK_KAPALI);
    // Listeyi indir: aynı kapı
    await red(so.stokOzetiDosyasi(kisi.personel, "nairobi", {}, db), so.STOK_OZETI_YETKI_YOK);
    await red(so.stokOzetiDosyasi(kisi.subesiz, "nairobi", {}, db), so.STOK_OZETI_YETKI_YOK);
    await red(so.stokOzetiDosyasi(kisi.mombasaMuduru, "nairobi", {}, db), "Bu katalog Nairobi şubesinin; hesabınız Mombasa şubesinde");
    await red(so.stokOzetiDosyasi(kisi.ana, ALL_BRANCHES, {}, db), k.KATALOG_TUMU);
    await red(so.stokOzetiDosyasi(kisi.mudur, ALL_BRANCHES, {}, db), k.KATALOG_TUMU);
    await red(so.stokOzetiDosyasi(kisi.ana, "kisumu", {}, db), so.STOK_OZETI_STOK_KAPALI);
    gunluk.length = 0;
    await red(so.stokOzetiEkrani(kisi.ana, "tuzla", {}, gunlukluDb), k.KATALOG_PERAKENDE_DEGIL);
    await red(so.stokOzetiEkrani(kisi.ana, "marina", {}, gunlukluDb), k.KATALOG_PERAKENDE_DEGIL);
    await red(so.stokOzetiDosyasi(kisi.ana, "tuzla", {}, gunlukluDb), k.KATALOG_PERAKENDE_DEGIL);
    await red(so.stokOzetiDosyasi(kisi.ana, "marina", { suzgec: "eksi" }, gunlukluDb), k.KATALOG_PERAKENDE_DEGIL);
    assert.ok(gunluk.some((q) => /"branches"/.test(q)), "günlüklü bağlantı kullanıldı");
    assert.deepEqual(
      gunluk.filter((q) => /magaza_stok_|perakende_/.test(q)),
      [],
      "kafe şubesinde mağaza tablolarına sorgu yok",
    );
  });

  test("gerçek özet: kalan, tükenen, eksi; bilinmeyen ve arşiv; süzgeç, arama ve sayfa; özette olmayan ürün", async () => {
    const an = new Date("2026-12-13T19:05:00Z");
    assert.ok(an.getTime() < anSayac, "sonraki özetler daha yeni");
    // 424242 katalogda yok: kasaOzetiYaz atar (yalnız şubenin ürünleri); Mombasa'nın ürünü de atılır
    await ozetGonder(
      [
        [urun.bej, 12],
        [urun.havlu, 0],
        [urun.perde, -2],
        [urun.eski, 5],
        [424242, 9],
        [urun.mombasa, 3],
      ],
      { an, disarida: 2 },
    );
    const r = await so.stokOzetiEkrani(kisi.mudur, "nairobi", {}, db);
    assert.deepEqual(r.ozet, { deneme: false, an: an.toISOString(), neden: "gun_sonu", gun: "2026-12-13", disarida: 2 });
    assert.deepEqual(r.sayaclar, { urun: 4, kalan: 2, az: 0, tukenen: 1, eksi: 1, bilinmeyen: 0, arsiv: 1 });
    assert.deepEqual(
      r.satirlar.map((x) => [x.ad, x.miktar, x.durum, x.arsiv]),
      [
        ["Bath Towel", 0, "tukenen", false],
        ["Duvet Cover", 12, "kalan", false],
        ["Linen Curtain", -2, "eksi", false],
        ["Old Pillow", 5, "kalan", true],
      ],
    );
    assert.equal(r.ozetteOlmayan, 1, "Silk Cushion özette yok");
    assert.deepEqual((await so.stokOzetiEkrani(kisi.mudur, "nairobi", { suzgec: "eksi" }, db)).satirlar.map((x) => x.id), [urun.perde]);
    assert.deepEqual((await so.stokOzetiEkrani(kisi.mudur, "nairobi", { suzgec: "tukenen" }, db)).satirlar.map((x) => x.id), [urun.havlu]);
    assert.deepEqual((await so.stokOzetiEkrani(kisi.mudur, "nairobi", { arama: "8680000000013" }, db)).satirlar.map((x) => x.id), [urun.bej]);
    assert.deepEqual((await so.stokOzetiEkrani(kisi.mudur, "nairobi", { arama: "cu-1" }, db)).satirlar.map((x) => x.id), [urun.perde]);
    const bos = await so.stokOzetiEkrani(kisi.mudur, "nairobi", { arama: "nothing", sayfa: 4 }, db);
    assert.deepEqual([bos.toplam, bos.sayfa, bos.sayfaSayisi, bos.satirlar.length], [0, 1, 1, 0]);
  });

  test("bilinmeyen ürün: özette olup katalogda olmayan kimlik satır olur (kimliğiyle aranır)", async () => {
    // kasaOzetiYaz yalnız şubenin ürünlerini yazar; eski ya da elle yazılmış özette gelen yabancı kimlik gizlenmez
    const [eski] = await db.select().from(s.magazaStokOzetleri).where(and(eq(s.magazaStokOzetleri.branchId, "nairobi"), eq(s.magazaStokOzetleri.egitim, false)));
    try {
      await db
        .update(s.magazaStokOzetleri)
        .set({ bakiyeler: [...(eski.bakiyeler ?? []), [777777, 1]] })
        .where(and(eq(s.magazaStokOzetleri.branchId, "nairobi"), eq(s.magazaStokOzetleri.egitim, false)));
      const r = await so.stokOzetiEkrani(kisi.mudur, "nairobi", { arama: "#777777" }, db);
      assert.deepEqual(
        r.satirlar.map((x) => [x.id, x.ad, x.durum]),
        [[777777, null, "kalan"]],
      );
      assert.equal(r.sayaclar.bilinmeyen, 1);
    } finally {
      await db.update(s.magazaStokOzetleri).set({ bakiyeler: eski.bakiyeler }).where(and(eq(s.magazaStokOzetleri.branchId, "nairobi"), eq(s.magazaStokOzetleri.egitim, false)));
    }
  });

  test("Listeyi indir: ekranın süzgeci ve aramasıyla bütün satırlar; değer ve alış maliyeti yalnız yöneticide; özet yokken ret", async () => {
    // Durum: gerçek özet Bath Towel 0, Duvet Cover 12, Linen Curtain -2, Old Pillow 5 (arşivde); Nairobi'nin dili İngilizce
    gunluk.length = 0;
    const yon = await dosyaOku(await so.stokOzetiDosyasi(kisi.ana, "nairobi", {}, gunlukluDb, GUN));
    assert.ok(
      gunluk.some((q) => /"alis_maliyeti"/.test(q)),
      "yöneticinin sorgusu alış maliyetini okur",
    );
    assert.equal(yon.ad, "Nairobi-stock-summary-2026-12-21.xlsx");
    assert.deepEqual(yon.satir(1), ["Stock summary: Nairobi · All · 4 products"]);
    assert.deepEqual(yon.satir(2), ["Product", "Attributes", "Barcode", "SKU", "Quantity", "Unit", "Status", "Low-stock threshold", "Summary time", "Value (KES)", "Purchase cost (KES)"]);
    const an = "2026-12-13 22:05";
    assert.deepEqual(yon.veri, [
      ["Bath Towel", undefined, "8680000000044", "TW-70", 0, "pcs", "Sold out", 3, an, 0, 400],
      ["Duvet Cover", "Beige", "8680000000013", "DC-200-BEJ", 12, "pcs", "In stock", 3, an, 12 * 2_100, 2_100],
      ["Linen Curtain", undefined, undefined, "CU-140", -2, "pcs", "Below zero", 3, an, "Not in value", 3_000],
      ["Old Pillow", undefined, "8680000000051", undefined, 5, "pcs", "In stock", 3, an, 5 * 300, 300],
    ]);
    // Müdür: aynı satırlar, değer ve maliyet sütunu yok; sorgusu alış maliyetini okumaz
    gunluk.length = 0;
    const mud = await dosyaOku(await so.stokOzetiDosyasi(kisi.mudur, "nairobi", {}, gunlukluDb, GUN));
    assert.ok(
      gunluk.some((q) => /"perakende_urunler"/.test(q)),
      "müdürün sorgusu kataloğu okur",
    );
    assert.deepEqual(
      gunluk.filter((q) => /alis_maliyeti/.test(q)),
      [],
      "müdürün dosyasının sorgusu alış maliyetini okumaz",
    );
    assert.deepEqual(mud.satir(2), ["Product", "Attributes", "Barcode", "SKU", "Quantity", "Unit", "Status", "Low-stock threshold", "Summary time"]);
    assert.equal(mud.ws.columnCount, 9);
    assert.deepEqual(
      mud.veri,
      yon.veri.map((r) => r.slice(0, 9)),
    );
    assert.doesNotMatch(JSON.stringify([mud.satir(1), mud.satir(2), ...mud.veri]), /Value|Purchase|cost|2100|3000/, "müdürün dosyasında değer ya da maliyet izi yok");
    // Süzgeç ve arama: dosyanın satırları ekranın bütün sayfalarının satırları (aynı sıra)
    const urunAdi = new Map([
      [urun.havlu, "Bath Towel"],
      [urun.bej, "Duvet Cover"],
      [urun.perde, "Linen Curtain"],
      [urun.eski, "Old Pillow"],
    ]);
    for (const secenek of [{ suzgec: "eksi" }, { suzgec: "tukenen" }, { arama: "8680000000013" }, { arama: "cu-1" }, { arama: "o", suzgec: "tukenen" }, { arama: "nothing" }] as const) {
      const d = await dosyaOku(await so.stokOzetiDosyasi(kisi.mudur, "nairobi", secenek, db, GUN));
      assert.deepEqual(
        d.veri.map((r) => r[0]),
        (await ekranKimlikleri(kisi.mudur, "nairobi", secenek)).map((id) => urunAdi.get(id)),
        JSON.stringify(secenek),
      );
    }
    assert.deepEqual((await dosyaOku(await so.stokOzetiDosyasi(kisi.mudur, "nairobi", { suzgec: "eksi" }, db, GUN))).satir(1), ["Stock summary: Nairobi · Below zero · 1 product"]);
    // Özet yok: Nakuru'ya kasa özet göndermedi; Nairobi'nin deneme özeti yok
    await red(so.stokOzetiDosyasi(kisi.ana, "nakuru", {}, db), so.STOK_DOSYA_OZET_YOK);
    await red(so.stokOzetiDosyasi(kisi.mudur, "nairobi", { deneme: true }, db), so.STOK_DOSYA_OZET_YOK);
  });

  test("değer: yalnız yöneticide; müdürün yanıtında değer ve maliyet yok, sorgusu alış maliyetini okumaz", async () => {
    gunluk.length = 0;
    const yon = await so.stokOzetiEkrani(kisi.ana, "nairobi", {}, gunlukluDb);
    assert.ok(
      gunluk.some((q) => /"alis_maliyeti"/.test(q)),
      "yöneticinin sorgusu alış maliyetini okur",
    );
    // Duvet 12 × 2.100 + Old Pillow (arşivde) 5 × 300; Bath Towel tükendi (0); Linen Curtain eksi, değere girmez
    assert.deepEqual(yon.deger, { toplam: 12 * 2_100_00 + 5 * 300_00, maliyetsiz: 0, eksi: 1 });
    const d = new Map(yon.satirlar.map((x) => [x.id, x.deger]));
    assert.deepEqual(d.get(urun.bej), { tur: "tutar", tutar: 12 * 2_100_00 });
    assert.deepEqual(d.get(urun.havlu), { tur: "tutar", tutar: 0 });
    assert.deepEqual(d.get(urun.perde), { tur: "eksi" });
    assert.doesNotMatch(JSON.stringify(yon), /alisMaliyeti/, "yöneticide de maliyetin kendisi yanıtta yok");
    gunluk.length = 0;
    const mudur = await so.stokOzetiEkrani(kisi.mudur, "nairobi", {}, gunlukluDb);
    assert.ok(
      gunluk.some((q) => /"perakende_urunler"/.test(q)),
      "müdürün sorgusu kataloğu okur",
    );
    assert.deepEqual(
      gunluk.filter((q) => /alis_maliyeti/.test(q)),
      [],
      "müdürün sorgusu alış maliyetini okumaz",
    );
    assert.equal("deger" in mudur, false);
    for (const x of mudur.satirlar) assert.equal("deger" in x, false, `${x.id}`);
    assert.doesNotMatch(JSON.stringify(mudur), /deger|tutar|maliyet/i, "müdürün yanıtında değer ya da maliyet izi yok");
    // Maliyeti girilmemiş ürün
    await ozetGonder([
      [urun.bej, 1],
      [urun.ipek, 4],
    ]);
    const y2 = await so.stokOzetiEkrani(kisi.ana, "nairobi", {}, db);
    assert.deepEqual(y2.deger, { toplam: 2_100_00, maliyetsiz: 1, eksi: 0 });
    assert.equal(y2.ozetteOlmayan, 2, "Bath Towel ve Linen Curtain yeni özette yok (Old Pillow arşivde)");
    // Stokta yalnız maliyeti girilmemiş ürün kalınca değer hesaplanamaz; müdüre bu da söylenmez
    await ozetGonder([
      [urun.bej, 0],
      [urun.ipek, 4],
    ]);
    assert.deepEqual((await so.stokOzetiEkrani(kisi.ana, "nairobi", {}, db)).deger, { toplam: 0, maliyetsiz: 1, eksi: 0, hesaplanamaz: { urun: 1, adet: 4 } });
    assert.doesNotMatch(JSON.stringify(await so.stokOzetiEkrani(kisi.mudur, "nairobi", {}, db)), /deger|tutar|maliyet|hesaplanamaz/i);
  });

  test("deneme özeti: ayrı istenir, gerçeğe karışmaz; gerçek özet gelince silinir", async () => {
    await ozetGonder([[urun.havlu, 99]], { egitim: true });
    const gercek = await so.stokOzetiEkrani(kisi.mudur, "nairobi", {}, db);
    assert.deepEqual([gercek.ozet?.deneme, gercek.gercekVar, gercek.denemeVar], [false, true, true]);
    assert.equal(
      gercek.satirlar.some((x) => x.id === urun.havlu),
      false,
      "deneme özetinin ürünü gerçek özette yok",
    );
    const deneme = await so.stokOzetiEkrani(kisi.mudur, "nairobi", { deneme: true }, db);
    assert.equal(deneme.ozet?.deneme, true);
    assert.deepEqual(
      deneme.satirlar.map((x) => [x.id, x.miktar]),
      [[urun.havlu, 99]],
    );
    // Listeyi indir: deneme sekmesinin dosyası adında ve ilk satırında deneme (İngilizce mağazada "training") der
    const dd = await dosyaOku(await so.stokOzetiDosyasi(kisi.mudur, "nairobi", { deneme: true }, db, GUN));
    assert.equal(dd.ad, "Nairobi-stock-summary-training-2026-12-21.xlsx");
    assert.match(String(dd.satir(1)[0]), /^TRAINING MODE: summary from the till's training mode, not live stock · Stock summary: Nairobi · All · 1 product$/);
    assert.deepEqual(
      dd.veri.map((r) => [r[0], r[4]]),
      [["Bath Towel", 99]],
    );
    const gd = await dosyaOku(await so.stokOzetiDosyasi(kisi.mudur, "nairobi", {}, db, GUN));
    assert.equal(gd.ad, "Nairobi-stock-summary-2026-12-21.xlsx");
    assert.doesNotMatch(String(gd.satir(1)[0]), /training/i, "gerçek özetin dosyası deneme demez");
    assert.equal(
      gd.veri.some((r) => r[0] === "Bath Towel"),
      false,
      "deneme özetinin ürünü gerçek dosyada yok",
    );
    // Gerçek özet deneme özetinin bakiyelerini siler
    await ozetGonder([[urun.bej, 3]]);
    const sonra = await so.stokOzetiEkrani(kisi.mudur, "nairobi", { deneme: true }, db);
    assert.deepEqual([sonra.ozet, sonra.denemeVar, sonra.gercekVar, sonra.satirlar.length], [null, false, true, 0]);
    assert.equal(ozetYokDurumu(sonra, true), "denemeYok", "deneme sekmesi genel 'özet yok' demez: gerçek özet var");
  });

  test("son sayım ve açılış: onaylı ya da uygulanmış, deneme kipinde değil; süren sayım sayılmaz", async () => {
    const acilis = await sayim({ durum: "uygulandi", bitti: new Date("2026-12-01T10:00:00Z"), acilis: true, egitim: false });
    let r = await so.stokOzetiEkrani(kisi.mudur, "nairobi", {}, db);
    assert.deepEqual([r.sonSayim, r.acilisYapildi], [{ id: acilis, an: "2026-12-01T10:00:00.000Z", bolum: false }, true]);
    // Deneme kipinde uygulanan kategori sayımı ve iptal edilen sayım sayılmaz
    await sayim({ durum: "uygulandi", bitti: new Date("2026-12-10T10:00:00Z"), kapsam: "bolum", egitim: true });
    await sayim({ durum: "iptal", bitti: new Date("2026-12-11T10:00:00Z") });
    r = await so.stokOzetiEkrani(kisi.mudur, "nairobi", {}, db);
    assert.equal(r.sonSayim?.id, acilis);
    // Onaylı (kasa henüz uygulamadı) kategori sayımı en son
    const bolum = await sayim({ durum: "onaylandi", bitti: new Date("2026-12-12T08:30:00Z"), kapsam: "bolum" });
    r = await so.stokOzetiEkrani(kisi.mudur, "nairobi", {}, db);
    assert.deepEqual(r.sonSayim, { id: bolum, an: "2026-12-12T08:30:00.000Z", bolum: true });
    // Mombasa'nın sayımı Nairobi'ye karışmaz; deneme kipinde uygulanan açılış sayımı açılış sayılmaz
    await sayim({ durum: "uygulandi", bitti: new Date("2026-12-13T08:30:00Z"), sube: "mombasa" });
    await sayim({ durum: "uygulandi", bitti: new Date("2026-12-13T09:00:00Z"), sube: "nakuru", acilis: true, egitim: true });
    assert.equal((await so.stokOzetiEkrani(kisi.mudur, "nairobi", {}, db)).sonSayim?.id, bolum);
    const nakuru = await so.stokOzetiEkrani(kisi.ana, "nakuru", {}, db);
    assert.deepEqual([nakuru.sonSayim, nakuru.acilisYapildi], [null, false]);
  });

  test("ölçüm: 10.000 ürünlü özet sunucuda süzülür ve sayfalanır; yanıtta yalnız sayfanın 50 satırı", async () => {
    const satirlar = Array.from({ length: 10_000 }, (_, i) => ({ branchId: "nakuru", ad: `Product ${String(i).padStart(5, "0")}`, sku: `NK-${i}`, barkod: String(8_690_000_000_000 + i), fiyat: 1_000_00, alisMaliyeti: i % 9 ? 500_00 + i : null }));
    const ids: number[] = [];
    for (let i = 0; i < satirlar.length; i += 1000) ids.push(...(await db.insert(s.perakendeUrunler).values(satirlar.slice(i, i + 1000)).returning({ id: s.perakendeUrunler.id })).map((x) => x.id));
    await ozetGonder(
      ids.map((id, i) => [id, (i % 13) - 3] as [number, number]),
      { sube: "nakuru" },
    );
    const olc = async (ad: string, kisiX: Kisi, secenek: Parameters<typeof so.stokOzetiEkrani>[2]) => {
      const t0 = performance.now();
      const r = await so.stokOzetiEkrani(kisiX, "nakuru", secenek, db);
      const ms = performance.now() - t0;
      console.log(`# ölçüm: ${ad} ${ms.toFixed(0)} ms, ${r.toplam} satır süzgeçte, yanıt ${Buffer.byteLength(JSON.stringify(r))} bayt`);
      return { r, ms };
    };
    await olc("ısınma", kisi.ana, {});
    const tumu = await olc("tümü, sayfa 1 (yönetici, değerle)", kisi.ana, {});
    const eksi = await olc("eksi, sayfa 3 (yönetici)", kisi.ana, { suzgec: "eksi", sayfa: 3 });
    const ara = await olc("arama 'product 0999' (yönetici)", kisi.ana, { arama: "product 0999" });
    assert.equal(tumu.r.sayaclar.urun, 10_000);
    assert.equal(tumu.r.satirlar.length, 50);
    assert.equal(tumu.r.sayfaSayisi, 200);
    assert.equal(eksi.r.toplam, tumu.r.sayaclar.eksi);
    assert.equal(eksi.r.satirlar.length, 50);
    assert.ok(
      eksi.r.satirlar.every((x) => x.durum === "eksi"),
      "yalnız eksiler",
    );
    assert.equal(ara.r.toplam, 11, "Product 09990–09999 ve 00999");
    assert.ok(Buffer.byteLength(JSON.stringify(tumu.r)) < 30_000, "yanıt yalnız sayfanın satırları");
    for (const x of [tumu, eksi, ara]) assert.ok(x.ms < 5_000, `10.000 ürünlü özet ${x.ms} ms`);
  });

  test("Listeyi indir: 20.000 satır sınırı; aşan liste kesilmez, reddedilir; süzgeçle daraltılmış liste iner (süre yazılır)", async () => {
    // Nakuru'da 10.000 ürün var (ölçüm); 10.001 ürün daha: özet 20.001 satır
    const ekle = Array.from({ length: STOK_DOSYA_EN_COK + 1 - 10_000 }, (_, i) => ({ branchId: "nakuru", ad: `Extra ${String(i).padStart(5, "0")}`, sku: `EX-${i}`, fiyat: 1_000_00, alisMaliyeti: 200_00 }));
    for (let i = 0; i < ekle.length; i += 1000) await db.insert(s.perakendeUrunler).values(ekle.slice(i, i + 1000));
    const ids = (await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, "nakuru"))).map((x) => x.id);
    assert.equal(ids.length, STOK_DOSYA_EN_COK + 1);
    await ozetGonder(
      ids.map((id, i) => [id, (i % 13) - 3] as [number, number]),
      { sube: "nakuru" },
    );
    const ekran = await so.stokOzetiEkrani(kisi.ana, "nakuru", {}, db);
    assert.equal(ekran.toplam, STOK_DOSYA_EN_COK + 1, "ekran bütün satırları sayfalar");
    await red(so.stokOzetiDosyasi(kisi.ana, "nakuru", {}, db), so.STOK_DOSYA_COK_BUYUK);
    assert.equal(so.STOK_DOSYA_COK_BUYUK, "Liste 20.000 satırdan uzun: indirmek için süzgeçle ya da aramayla daraltın");
    // Süzgeçle daraltılınca iner: eksi süzgecinin bütün satırları, yöneticide değer ve maliyetle
    const eksiSayisi = (await so.stokOzetiEkrani(kisi.ana, "nakuru", { suzgec: "eksi" }, db)).toplam;
    const t0 = performance.now();
    const d = await so.stokOzetiDosyasi(kisi.ana, "nakuru", { suzgec: "eksi" }, db, GUN);
    const ms = performance.now() - t0;
    const dosya = await dosyaOku(d);
    console.log(`# ölçüm: dosya ${eksiSayisi} satır (yönetici, eksi) ${ms.toFixed(0)} ms, ${d.bayt.byteLength} bayt`);
    assert.equal(dosya.veri.length, eksiSayisi);
    assert.ok(
      dosya.veri.every((r) => typeof r[4] === "number" && r[4] < 0 && r[9] === "Not in value"),
      "yalnız eksiler; eksi değere katılmaz",
    );
    assert.equal(dosya.satir(2).length, 11);
    assert.ok(ms < 20_000, `${eksiSayisi} satırlık dosya ${ms} ms`);
  });

});
