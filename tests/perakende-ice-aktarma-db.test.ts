// Perakende kataloğunun toplu içe aktarması (KP-21; docs/PERAKENDE-KATALOG.md §10), gerçek Postgres'te, veri katmanı ve sunucu
// eylemleriyle (oturum çereziyle). Dosyalar testte exceljs ile ve elle CSV olarak üretilir.
//
//  1. 3.500 satırlık XLSX: 1.750 yeni, 1.712 güncelleme, 38 hatalı; önizleme sayıları ve hataları; uygulama tek işlemde yazar
//     (ürün, rev, ürün geçmişi, işlem geçmişi, aktarmanın günlüğü, taslağın durumu)
//  2. aynı dosyanın ikinci önizlemesi 0 işlem; önceki uygulama dolu; uygulama "Uygulanacak satır yok"; hiçbir rev değişmez
//  3. yalnız 100 fiyatı değişen dosya yalnız 100 ürünün rev'ini artırır
//  4. önizlemeden sonra formla değişen hedef: "Katalog değişti", sıfır yazım, taslak durur; yeniden önizlemeyle uygulanır
//  5. önizlemeden sonra çakışan barkodla açılan ürün: "Katalog değişti"
//  6. aynı taslağın aynı anda iki uygulaması: ikisi de başarılı, biri "zaten uygulandı"; ürün bir kez yazılır
//  7. çakışan iki taslağın ikincisi "Katalog değişti"; çakışmayan iki taslağın ikisi de uygulanır
//  8. taslak kuralları: süre, başkasının taslağı, istemcinin özeti, yeni önizleme eskisini siler
//  9. kapılar: başka şube, kafe, Tümü, kapalı şube; personel eylemde yönlendirilir; eylemin dosya ve biçim denetimi
// 10. maliyet: müdürün Cost sütunu not alır ve yazılmaz, yanıtlarda alış maliyeti anahtarı yok; yöneticinin maliyetli aktarımı
//     müdürce geri alınamaz
// 11. geri alma: güncellenenler eski haline döner, eklenenler arşivlenir; stokta, sonradan değişen ve anahtarı başkasına geçen
//     ürün atlanır; geçmiş ve işlem geçmişi satırları
// 12. geri almadan sonra düzeltilmiş dosya arşivlenenleri arşivden alır; onun geri alınması yeniden arşivler; elle arşivlenen
//     ürün "arsivde"
// 13. geri alma kuralları: yalnız son, 7 gün, ikinci kez, taslak, özet farkı
// 14. CSV: BOM'lu ve ";" ayıraçlı, 1252 kodlu dosya önizlenir ve uygulanır
// 15. dosya hataları (.xls, açılınca büyüyen zip, başlıksız): taslak yazılmaz
// 16. şube silme: yalnız taslağı olan şube sayaçta
// 17. indirme: bugünkü katalog yüklenince 0 işlem (yönetici ve müdür; müdürün dosyasında Cost yok); hatalı satırlar dosyası
//     yalnız hatalı satırları taşır; başkasının taslağı, saklanmayan rapor, başka şube; eylem base64 döner, kapısı aynı
// 22. kataloğa yazılan adlar (nitelik, kategori) şubenin dilinde, aktaran kişinin dilinde değil; indirilen dosyanın yazıları
//     kişinin dilinde
// 23. geri alınan aktarmanın arşivde bıraktığı kopya barkodunu aynı stok kodlu satıştaki ürüne bırakır; geri alma ikisini de
//     döndürür
// 24. noktası atılmış stok kodu bilimsel gösterime benzese de panelin kendi kataloğu yüklenince 0 işlem
// 18. kafe: Tuzla ve Marina'nın ürün, fiyat ve işlem geçmişi sayıları ile Tuzla'nın kasaya giden menüsü aynı kalır
//
// PERAKENDE_ICE_AKTARMA_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/perakende-ice-aktarma-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";
import { deflateRawSync } from "node:zlib";

import { and, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import ExcelJS from "exceljs";
import postgres from "postgres";

import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import type { IceOnizlemeSonucu, IceRapor } from "../src/lib/perakende/ice-aktarma";
import { gs1SaglamaHanesi } from "../src/lib/perakende/katalog";
import * as s from "../src/server/db/schema";
import { xlsxOku } from "../src/server/tablo/xlsx-oku";

const SERVER_URL = process.env.PERAKENDE_ICE_AKTARMA_TEST_DATABASE_URL;
const DB_NAME = `lm_ice_aktarma_${process.pid}`;
const ASIL = "asil@ornek.com";
const HOST = "panel.ornek.test";
const BASE = `https://${HOST}`;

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
  delete(name: string) {
    this.values.delete(name);
  }
}

const STOKLU = ["barkod", "varyant", "stok", "malkabul", "sayim"];
const MAGAZA = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: STOKLU };
const U = s.perakendeUrunler;
const A = s.perakendeIceAktarmalar;
const K = s.perakendeIceAktarmaUrunleri;
const G = s.perakendeUrunGecmisi;
const SIFIR_OZET = "0".repeat(64);
const MENU_ANI = new Date("2026-12-01T09:00:00Z");

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };
type Onizleme = Extract<IceOnizlemeSonucu, { tur: "onizleme" }>;

const dort = (i: number) => String(i).padStart(4, "0");
const alti = (i: number) => String(i).padStart(6, "0");
/** Geçerli EAN-13: 12 haneye sağlama hanesi */
const ean = (on2: string) => on2 + gs1SaglamaHanesi(on2);
const P = (i: number) => `P-${dort(i)}`;
const pBarkod = (i: number) => ean(`616400${alti(i)}`);
const nBarkod = (i: number) => ean(`616500${alti(i)}`);

async function kitap(basliklar: string[], satirlar: unknown[][]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Products");
  ws.addRow(basliklar);
  for (const r of satirlar) ws.addRow(r);
  return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

/** Tek girdili elle kurulmuş zip (açılmış boyutu yerel başlıkta yazar) */
function zip(ad: string, veri: Uint8Array, acik: number): Uint8Array {
  const a = Buffer.from(ad);
  const y = Buffer.alloc(30);
  y.writeUInt32LE(0x04034b50, 0);
  y.writeUInt16LE(20, 4);
  y.writeUInt16LE(8, 8);
  y.writeUInt32LE(veri.length, 18);
  y.writeUInt32LE(acik, 22);
  y.writeUInt16LE(a.length, 26);
  const m = Buffer.alloc(46);
  m.writeUInt32LE(0x02014b50, 0);
  m.writeUInt16LE(20, 4);
  m.writeUInt16LE(20, 6);
  m.writeUInt16LE(8, 10);
  m.writeUInt32LE(veri.length, 20);
  m.writeUInt32LE(acik, 24);
  m.writeUInt16LE(a.length, 28);
  const dizin = Buffer.concat([m, a]);
  const son = Buffer.alloc(22);
  son.writeUInt32LE(0x06054b50, 0);
  son.writeUInt16LE(1, 8);
  son.writeUInt16LE(1, 10);
  son.writeUInt32LE(dizin.length, 12);
  son.writeUInt32LE(30 + a.length + veri.length, 16);
  return new Uint8Array(Buffer.concat([y, a, Buffer.from(veri), dizin, son]));
}

describe("perakende içe aktarma, veritabanında", { skip: !SERVER_URL && "PERAKENDE_ICE_AKTARMA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let session: typeof import("../src/server/auth/session");
  let k: typeof import("../src/server/perakende/katalog");
  let ice: typeof import("../src/server/perakende/ice-aktarma");
  let b: typeof import("../src/server/perakende/stok-belgesi");
  let eylem: typeof import("../src/server/actions/magaza-ice-aktarma");
  let menu: typeof import("../src/server/asilpos/menu");
  let subeler: typeof import("../src/server/branches");
  const jar = new Jar();
  /** İsteğin çerez kabı: kişi kap başına bir kez okunur; aynı çerezlerle yeni kap, yeni istek */
  let kap = jar;
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "mombasaMuduru" | "tuzlaMuduru", Kisi>;
  /** Nairobi'nin tohum ürünleri: SKU → kimlik */
  const pId = new Map<string, number>();
  let kafeOnce: unknown;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "ice-aktarma-testi-icin-en-az-otuz-iki-karakterlik-gizli-anahtar", ADMIN_2FA_OPTIONAL: "1", LADMIN_ANA_ADMIN: ASIL });
    delete process.env.RESEND_API_KEY;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => kap, headers: async () => new Headers({ "next-action": "test", host: HOST, origin: BASE }) });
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
      { id: "nakuru", name: "Nakuru", sortOrder: 6, ...MAGAZA },
      { id: "eldoret", name: "Eldoret", sortOrder: 7, ...MAGAZA },
      { id: "silinecek", name: "Silinecek", sortOrder: 8, ...MAGAZA },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", ASIL, "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.mombasaMuduru = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    kisi.tuzlaMuduru = await u("Ayşe", "ayse@ornek.com", "manager", "tuzla");
    session = await import("../src/server/auth/session");
    k = await import("../src/server/perakende/katalog");
    ice = await import("../src/server/perakende/ice-aktarma");
    b = await import("../src/server/perakende/stok-belgesi");
    eylem = await import("../src/server/actions/magaza-ice-aktarma");
    menu = await import("../src/server/asilpos/menu");
    subeler = await import("../src/server/branches");

    // Nairobi: 1.800 ürün (alış maliyeti 500 KES)
    const tohum = Array.from({ length: 1800 }, (_, j) => ({
      branchId: "nairobi",
      ad: `Product ${j + 1}`,
      sku: P(j + 1),
      barkod: pBarkod(j + 1),
      kategoriYolu: "Home > Items",
      fiyat: (1000 + j + 1) * 100,
      alisMaliyeti: 500_00,
      olusturanId: kisi.ana.id,
    }));
    for (let i = 0; i < tohum.length; i += 500) {
      for (const r of await db.insert(U).values(tohum.slice(i, i + 500)).returning({ id: U.id, sku: U.sku })) pId.set(r.sku!, r.id);
    }

    // Kafe: Tuzla'nın ve Marina'nın kasaya giden menüsünde iki kalem (ürün yazımının eşitlemesi)
    const [kat] = await db.insert(s.categories).values({ name: "Kahve" }).returning({ id: s.categories.id });
    const urunler = await db
      .insert(s.products)
      .values([
        { categoryId: kat.id, name: "Latte", size: "M", price: 150 },
        { categoryId: kat.id, name: "Latte", size: "L", price: 170 },
      ])
      .returning({ id: s.products.id });
    await db.insert(s.productPrices).values({ productId: urunler[0].id, price: 150, source: "create", changedBy: "test" });
    const { syncSaleItems } = await import("../src/server/menu/sale-items");
    await db.transaction((tx) => syncSaleItems(tx, urunler.map((x) => x.id), { by: "test" }));
    const kalemler = (await db.select({ id: s.saleItems.id }).from(s.saleItems)).map((r) => r.id);
    await db.insert(s.saleItemBranches).values([
      ...kalemler.map((id) => ({ saleItemId: id, branchId: "tuzla", addedBy: "test", addedAt: MENU_ANI, updatedAt: MENU_ANI })),
      ...kalemler.map((id) => ({ saleItemId: id, branchId: "marina", addedBy: "test", addedAt: MENU_ANI, updatedAt: MENU_ANI })),
    ]);
    await db.transaction((tx) => menu.writeMenuKaynagi(tx, "tuzla", "karma", "test"));
    await db.transaction((tx) => menu.writeMenuKaynagi(tx, "marina", "panel", "test"));
    kafeOnce = await kafe();
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // ---------------------------------------------------------------- Yardımcılar

  async function kafe() {
    const say = async (q: Promise<{ n: number }[]>) => Number((await q)[0].n);
    return {
      urun: await say(db.select({ n: sql<number>`count(*)` }).from(s.products)),
      fiyat: await say(db.select({ n: sql<number>`count(*)` }).from(s.productPrices)),
      tuzlaGecmis: await say(db.select({ n: sql<number>`count(*)` }).from(s.activityLog).where(eq(s.activityLog.branchId, "tuzla"))),
      marinaGecmis: await say(db.select({ n: sql<number>`count(*)` }).from(s.activityLog).where(eq(s.activityLog.branchId, "marina"))),
      tuzlaMenu: await menu.loadPosMenuContent(db, "tuzla", MENU_ANI),
      marinaMenu: await menu.loadPosMenuContent(db, "marina", MENU_ANI),
    };
  }
  const oturum = async (x: Kisi | null) => {
    jar.values.clear();
    if (!x) return;
    const sv = (await db.select().from(s.users).where(eq(s.users.id, x.id)))[0].sessionVersion;
    jar.set(session.SESSION_COOKIE, await session.signSession({ sub: String(x.id), name: x.name, role: x.role, sv }));
  };
  const red = async (p: Promise<unknown>, cumle: string | RegExp) => {
    await assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.message);
      if (typeof cumle === "string") assert.equal(e.message, cumle);
      else assert.match(e.message, cumle);
      return true;
    });
  };
  const yonlendirilir = async (p: Promise<unknown>) => {
    await assert.rejects(p, (e: Error & { to?: string }) => {
      assert.equal(e.message, "NEXT_REDIRECT");
      return true;
    });
  };
  const onizle = async (x: Kisi, sube: string, bayt: Uint8Array, ad = "urunler.xlsx"): Promise<Onizleme> => {
    const r = await ice.iceAktarmaOnizle(x, sube, { ad, bayt }, db);
    assert.ok(r.tur === "onizleme", `önizleme: ${JSON.stringify(r).slice(0, 400)}`);
    return r;
  };
  const uygula = (x: Kisi, sube: string, on: Pick<Onizleme, "aktarmaId" | "planOzeti">) => ice.iceAktarmaUygula(x, sube, on.aktarmaId, on.planOzeti, db);
  const geriAl = async (x: Kisi, sube: string, id: number) => {
    const g = await ice.iceAktarmaGeriAlOnizle(x, sube, id, db);
    return { onizleme: g, sonuc: await ice.iceAktarmaGeriAl(x, sube, id, g.planOzeti, db) };
  };
  const aktarma = async (id: number) => (await db.select().from(A).where(eq(A.id, id)))[0];
  const urun = async (id: number) => (await db.select().from(U).where(eq(U.id, id)))[0];
  const skuIle = async (sube: string, sku: string) => (await db.select().from(U).where(and(eq(U.branchId, sube), eq(U.sku, sku))))[0];
  const revler = async (sube: string) => new Map((await db.select({ id: U.id, rev: U.rev }).from(U).where(eq(U.branchId, sube))).map((r) => [r.id, r.rev]));
  const taslakSayisi = async (sube: string) => (await db.select({ id: A.id }).from(A).where(eq(A.branchId, sube))).length;
  /** Basit dosya: SKU ve fiyat (KES) */
  const fiyatDosyasi = (satirlar: [string, number][]) => kitap(["SKU", "Price (KES)"], satirlar);

  // ---------------------------------------------------------------- 1–3: büyük dosya

  let buyuk: Uint8Array;
  let buyukId = 0;

  test("1. 3.500 satırlık XLSX: önizleme sayıları ve satır hataları; uygulama tek işlemde yazar", async () => {
    const satirlar: unknown[][] = [];
    const beklenen = new Map<number, string>();
    const ekle = (r: unknown[], kod?: string) => {
      satirlar.push(r);
      if (kod) beklenen.set(satirlar.length + 1, kod);
    };
    // 1.712 güncelleme: 800 yalnız fiyat, 700 yalnız ad, 212 fiyat ve kategori
    for (let i = 1; i <= 1712; i++) {
      const fiyat = i <= 800 || i > 1500;
      ekle([null, P(i), pBarkod(i), i > 800 && i <= 1500 ? `Product ${i} v2` : `Product ${i}`, 1000 + i + (fiyat ? 1 : 0), i > 1500 ? "Home > Sale" : "Home > Items"]);
    }
    // 1.750 yeni ürün
    for (let i = 1; i <= 1750; i++) ekle([null, `N-${dort(i)}`, nBarkod(i), `New ${i}`, 500, "Home > New"]);
    // 38 hatalı satır
    for (let i = 1713; i <= 1718; i++) ekle([null, P(i), pBarkod(i), `Product ${i}`, new Date(Date.UTC(2026, 0, i - 1712)), "Home > Items"], "tarih_hucresi");
    for (let i = 1719; i <= 1722; i++) ekle([null, P(i), pBarkod(i), `Product ${i}`, "1990.50", "Home > Items"], "kural");
    for (let j = 0; j < 6; j++) ekle([null, P(1723 + j), pBarkod(1729 + j), `Product ${1723 + j}`, 2000, "Home > Items"], "iki_urun");
    for (const [x, y] of [
      [1735, 1736],
      [1737, 1738],
    ]) {
      ekle([String(pId.get(P(x))), null, pBarkod(y), null, null, null], "anahtar_baska_urunde");
      ekle([String(pId.get(P(y))), null, pBarkod(x), null, null, null], "anahtar_baska_urunde");
    }
    for (let j = 1; j <= 6; j++) ekle([null, `E-B${j}`, "8.68E+12", `Bad ${j}`, 500, "Home > New"], "bilimsel_gosterim");
    for (let j = 1; j <= 6; j++) ekle([null, `E-C${j}`, ean(`616600${alti(Math.ceil(j / 2))}`), `Twin ${j}`, 500, "Home > New"], "dosyada_cift");
    for (let j = 1; j <= 6; j++) ekle([null, null, null, `Nameless ${j}`, 500, "Home > New"], "anahtar_yok");
    assert.equal(satirlar.length, 3500);
    assert.equal(beklenen.size, 38);
    buyuk = await kitap(["Panel ID", "SKU", "Barcode", "Name", "Price (KES)", "Category"], satirlar);

    const revOnce = await revler("nairobi");
    const on = await onizle(kisi.mudur, "nairobi", buyuk, "catalogue.xlsx");
    assert.deepEqual(
      [on.sayilar.satir, on.sayilar.yeni, on.sayilar.guncel, on.sayilar.arsivden, on.sayilar.hatali],
      [3500, 1750, 1712, 0, 38],
      JSON.stringify(on.sayilar),
    );
    assert.equal(on.sayfa, "Products");
    assert.equal(on.oncekiUygulama, null);
    assert.ok(on.hatalar.length > 0 && on.hatalar.every((h) => h.satir != null && h.seviye === "hata" && h.kod), "ekrandaki hatalar satır no ve kodla");
    assert.ok(on.degisiklikler.length === 50, "ekranda ilk 50 değişiklik");
    // Raporda bütün hatalar: tam bu 38 satır, beklenen kodlarla
    const rapor = (await aktarma(on.aktarmaId)).rapor as IceRapor;
    const hatalar = new Map<number, string[]>();
    for (const h of rapor.sorunlar.filter((x) => x.seviye === "hata")) hatalar.set(h.satir!, [...(hatalar.get(h.satir!) ?? []), h.kod]);
    assert.deepEqual([...hatalar.keys()].sort((a, c) => a - c), [...beklenen.keys()].sort((a, c) => a - c));
    for (const [satir, kod] of beklenen) assert.ok(hatalar.get(satir)?.includes(kod), `${satir}. satır ${kod}: ${hatalar.get(satir)}`);
    assert.equal(rapor.hataliSatirlar.length, 38);
    assert.equal(rapor.degisiklikler.length, 3462);
    // Önizleme yazmaz
    assert.deepEqual(await revler("nairobi"), revOnce, "önizlemede rev değişmedi");

    const u = await uygula(kisi.mudur, "nairobi", on);
    assert.deepEqual([u.zatenUygulandi, u.sayilar.yeni, u.sayilar.guncel], [false, 1750, 1712]);
    buyukId = u.aktarmaId;
    const t = await aktarma(u.aktarmaId);
    assert.deepEqual([t.durum, t.girdi, t.hedef, t.maliyetVar], ["uygulandi", null, null, false]);
    assert.ok(t.uygulandiAt instanceof Date, "uygulama anı");
    // Ürünler ve rev'ler
    const revSonra = await revler("nairobi");
    assert.equal(revSonra.size, 1800 + 1750, "1.750 ürün eklendi");
    for (let i = 1; i <= 1800; i++) {
      const id = pId.get(P(i))!;
      assert.equal(revSonra.get(id), revOnce.get(id)! + (i <= 1712 ? 1 : 0), `${P(i)} rev`);
    }
    const p5 = await skuIle("nairobi", P(5));
    assert.deepEqual([p5.ad, p5.fiyat, p5.kategoriYolu, p5.alisMaliyeti], ["Product 5", 1006_00, "Home > Items", 500_00]);
    const p900 = await skuIle("nairobi", P(900));
    assert.deepEqual([p900.ad, p900.fiyat], ["Product 900 v2", 1900_00]);
    const p1600 = await skuIle("nairobi", P(1600));
    assert.deepEqual([p1600.fiyat, p1600.kategoriYolu], [2601_00, "Home > Sale"]);
    const n7 = await skuIle("nairobi", "N-0007");
    assert.deepEqual([n7.ad, n7.barkod, n7.fiyat, n7.kategoriYolu, n7.rev, n7.olusturanId, n7.alisMaliyeti], ["New 7", nBarkod(7), 500_00, "Home > New", 1, kisi.mudur.id, null]);
    // Ürün geçmişi: toplu ve aktarmanın kimliğiyle
    const gecmis = await db.select({ tur: G.tur, toplu: G.toplu, n: sql<number>`count(*)` }).from(G).where(sql`(${G.degisim}->>'aktarim')::int = ${u.aktarmaId}`).groupBy(G.tur, G.toplu);
    assert.deepEqual(
      Object.fromEntries(gecmis.map((r) => [`${r.tur}:${r.toplu}`, Number(r.n)])),
      { "eklendi:true": 1750, "fiyat:true": 1012, "guncellendi:true": 912 },
    );
    // İşlem geçmişi: ürün başına satırlar ve bir özet, hepsi uygulama anında
    const loglar = await db
      .select({ action: s.activityLog.action, n: sql<number>`count(*)` })
      .from(s.activityLog)
      .where(and(eq(s.activityLog.branchId, "nairobi"), eq(s.activityLog.at, t.uygulandiAt!)))
      .groupBy(s.activityLog.action);
    assert.deepEqual(Object.fromEntries(loglar.map((r) => [r.action, Number(r.n)])), {
      "Perakende ürünü eklendi": 1750,
      "Perakende fiyatı değişti": 1012,
      "Perakende ürünü güncellendi": 912,
      "Perakende içe aktarma": 1,
    });
    const [ozet] = await db.select().from(s.activityLog).where(and(eq(s.activityLog.action, "Perakende içe aktarma"), eq(s.activityLog.at, t.uygulandiAt!)));
    assert.equal(ozet.detail, "catalogue.xlsx: 1750 eklendi, 1712 güncellendi, 0 arşivden alındı; 38 satır uygulanmadı");
    assert.equal(ozet.userName, "Wanjiru");
    // Aktarmanın günlüğü: değişen her ürün bir satır
    const kayit = await db.select({ islem: K.islem, n: sql<number>`count(*)` }).from(K).where(eq(K.aktarmaId, u.aktarmaId)).groupBy(K.islem);
    assert.deepEqual(Object.fromEntries(kayit.map((r) => [r.islem, Number(r.n)])), { eklendi: 1750, guncellendi: 1712 });
    // Tek işlem: ürünler, iki günlük, ürün geçmişi, işlem geçmişi ve taslak aynı işlem kimliğiyle yazıldı
    const xid = (await db.execute(sql`
      select count(distinct x)::int as n from (
        select xmin::text as x from perakende_urunler where id in (select urun_id from perakende_ice_aktarma_urunleri where aktarma_id = ${u.aktarmaId})
        union all select xmin::text from perakende_ice_aktarma_urunleri where aktarma_id = ${u.aktarmaId}
        union all select xmin::text from perakende_urun_gecmisi where (degisim->>'aktarim')::int = ${u.aktarmaId}
        union all select xmin::text from activity_log where branch_id = 'nairobi' and at = ${t.uygulandiAt!.toISOString()}::timestamptz
        union all select xmin::text from perakende_ice_aktarmalar where id = ${u.aktarmaId}) t`)) as unknown as { n: number }[];
    assert.equal(xid[0].n, 1, "tek veritabanı işlemi");
  });

  test("2. aynı dosyanın ikinci önizlemesi: 0 işlem, önceki uygulama, uygulanacak satır yok; rev değişmez", async () => {
    const revOnce = await revler("nairobi");
    const on = await onizle(kisi.mudur, "nairobi", buyuk, "catalogue.xlsx");
    assert.deepEqual([on.sayilar.yeni, on.sayilar.guncel, on.sayilar.arsivden, on.sayilar.degismeyen, on.sayilar.hatali], [0, 0, 0, 3462, 38]);
    assert.equal(on.degisiklikler.length, 0);
    assert.ok(on.oncekiUygulama, "önceki uygulama dolu");
    assert.equal(on.oncekiUygulama.kisi, "Wanjiru");
    assert.equal(on.oncekiUygulama.at, (await aktarma(buyukId)).uygulandiAt!.toISOString());
    await red(uygula(kisi.mudur, "nairobi", on), ice.ICE_UYGULANACAK_YOK);
    assert.deepEqual(await revler("nairobi"), revOnce, "hiçbir rev değişmedi");
    assert.equal((await aktarma(on.aktarmaId)).durum, "taslak");
  });

  test("3. yalnız 100 fiyatı değişen dosya yalnız 100 ürünün rev'ini artırır", async () => {
    const urunler = await db.select({ sku: U.sku, fiyat: U.fiyat }).from(U).where(and(eq(U.branchId, "nairobi"), inArray(U.sku, Array.from({ length: 300 }, (_, j) => P(j + 1)))));
    assert.equal(urunler.length, 300);
    const satirlar = urunler.map((r): [string, number] => [r.sku!, r.fiyat / 100 + (Number(r.sku!.slice(2)) <= 100 ? 5 : 0)]);
    const revOnce = await revler("nairobi");
    const on = await onizle(kisi.mudur, "nairobi", await fiyatDosyasi(satirlar));
    assert.deepEqual([on.sayilar.guncel, on.sayilar.degismeyen, on.sayilar.yeni, on.sayilar.hatali], [100, 200, 0, 0]);
    assert.deepEqual(on.sayilar.alanlar, { fiyat: 100 });
    await uygula(kisi.mudur, "nairobi", on);
    const revSonra = await revler("nairobi");
    let artan = 0;
    for (const [id, rev] of revSonra) {
      if (rev !== revOnce.get(id)) {
        artan++;
        assert.equal(rev, revOnce.get(id)! + 1, `${id} bir kez`);
      }
    }
    assert.equal(artan, 100);
    assert.equal((await skuIle("nairobi", P(1))).fiyat, 1007_00);
    assert.equal((await skuIle("nairobi", P(101))).fiyat, 1102_00, "değişmeyen fiyat aynı");
  });

  // ---------------------------------------------------------------- 4–8: önizleme = uygulama ve taslak

  test("4. önizlemeden sonra formla değişen hedef: Katalog değişti, sıfır yazım, taslak durur; yeniden önizlemeyle uygulanır", async () => {
    const id = pId.get(P(401))!;
    const on = await onizle(kisi.mudur, "nairobi", await fiyatDosyasi([[P(401), 3000]]));
    const once = await urun(id);
    await k.urunGuncelle(kisi.mudur, "nairobi", id, { ad: "Changed by form" }, db, { beklenenRev: once.rev });
    const formdan = await urun(id);
    await red(uygula(kisi.mudur, "nairobi", on), ice.ICE_DEGISTI);
    const sonra = await urun(id);
    assert.deepEqual([sonra.rev, sonra.fiyat, sonra.ad], [formdan.rev, once.fiyat, "Changed by form"], "aktarma hiçbir şey yazmadı");
    assert.equal((await aktarma(on.aktarmaId)).durum, "taslak", "taslak durur");
    assert.equal((await db.select().from(K).where(eq(K.aktarmaId, on.aktarmaId))).length, 0);
    // Eylem aynı cümleyi "degisti" koduyla döner (ekran yeniden önizletir)
    await oturum(kisi.mudur);
    assert.deepEqual(await eylem.magazaIceAktarmaUygula("nairobi", on.aktarmaId, on.planOzeti), { ok: false, kod: "degisti", metin: ice.ICE_DEGISTI });
    const yeni = await ice.iceAktarmaYenidenOnizle(kisi.mudur, "nairobi", on.aktarmaId, db);
    assert.ok(yeni.tur === "onizleme" && yeni.aktarmaId === on.aktarmaId && yeni.planOzeti !== on.planOzeti, "aynı taslak, yeni özet");
    const u = await uygula(kisi.mudur, "nairobi", yeni);
    assert.equal(u.sayilar.guncel, 1);
    const son = await urun(id);
    assert.deepEqual([son.rev, son.fiyat, son.ad], [formdan.rev + 1, 3000_00, "Changed by form"]);
  });

  test("5. önizlemeden sonra çakışan barkodla ürün açılır: Katalog değişti", async () => {
    const barkod = ean("616700000001");
    const on = await onizle(kisi.mudur, "nairobi", await kitap(["SKU", "Barcode", "Name", "Price (KES)"], [["Q-1", barkod, "Quilt", 4000]]));
    assert.equal(on.sayilar.yeni, 1);
    await k.urunOlustur(kisi.ana, "nairobi", { ad: "Quilt by form", barkod, fiyat: 3_900_00 }, db);
    await red(uygula(kisi.mudur, "nairobi", on), ice.ICE_DEGISTI);
    assert.equal(await skuIle("nairobi", "Q-1"), undefined, "yeni ürün yazılmadı");
  });

  test("6. aynı taslağın aynı anda iki uygulaması: ikisi de başarılı, biri zaten uygulandı; ürün bir kez yazılır", async () => {
    const id = pId.get(P(402))!;
    const rev = (await urun(id)).rev;
    const on = await onizle(kisi.mudur, "nairobi", await fiyatDosyasi([[P(402), 3100]]));
    const [x, y] = await Promise.all([uygula(kisi.mudur, "nairobi", on), uygula(kisi.mudur, "nairobi", on)]);
    assert.deepEqual([x.aktarmaId, y.aktarmaId], [on.aktarmaId, on.aktarmaId]);
    assert.deepEqual([x.zatenUygulandi, y.zatenUygulandi].sort(), [false, true]);
    assert.deepEqual(x.sayilar.guncel + y.sayilar.guncel, 2, "ikisi de aynı sayıları döner");
    assert.equal((await urun(id)).rev, rev + 1, "bir kez yazıldı");
    assert.equal((await db.select().from(K).where(eq(K.aktarmaId, on.aktarmaId))).length, 1);
    assert.equal((await db.select().from(G).where(sql`(${G.degisim}->>'aktarim')::int = ${on.aktarmaId}`)).length, 1);
  });

  test("7. çakışan iki taslağın ikincisi Katalog değişti; çakışmayan iki taslak ikisi de uygulanır", async () => {
    const a = await onizle(kisi.ana, "nairobi", await fiyatDosyasi([[P(403), 3200]]));
    const m = await onizle(kisi.mudur, "nairobi", await fiyatDosyasi([[P(403), 3300]]));
    await uygula(kisi.ana, "nairobi", a);
    await red(uygula(kisi.mudur, "nairobi", m), ice.ICE_DEGISTI);
    assert.equal((await skuIle("nairobi", P(403))).fiyat, 3200_00);
    const a2 = await onizle(kisi.ana, "nairobi", await fiyatDosyasi([[P(404), 3400]]));
    const m2 = await onizle(kisi.mudur, "nairobi", await fiyatDosyasi([[P(405), 3500]]));
    await uygula(kisi.ana, "nairobi", a2);
    await uygula(kisi.mudur, "nairobi", m2);
    assert.deepEqual([(await skuIle("nairobi", P(404))).fiyat, (await skuIle("nairobi", P(405))).fiyat], [3400_00, 3500_00]);
  });

  test("8. taslak kuralları: süre doldu, başkasının taslağı, istemcinin özeti farklı; yeni önizleme eskisini siler", async () => {
    const dosya = await fiyatDosyasi([[P(406), 3600]]);
    const fiyat = (await skuIle("nairobi", P(406))).fiyat;
    // Yeni önizleme kişinin eski taslağını siler (başkasınınkini silmez)
    const eski = await onizle(kisi.mudur, "nairobi", dosya);
    const yoneticinin = await onizle(kisi.ana, "nairobi", dosya);
    const on = await onizle(kisi.mudur, "nairobi", dosya);
    assert.equal(await aktarma(eski.aktarmaId), undefined, "eski taslak silindi");
    assert.equal((await aktarma(yoneticinin.aktarmaId)).durum, "taslak", "başkasının taslağı durur");
    await red(uygula(kisi.mudur, "nairobi", eski), ice.ICE_TASLAK_YOK);
    // Başkasının taslağı: uygulanmaz, yeniden önizlenmez, ayrıntısı görünmez
    await red(ice.iceAktarmaUygula(kisi.mudur, "nairobi", yoneticinin.aktarmaId, yoneticinin.planOzeti, db), ice.ICE_BASKASININ);
    await red(ice.iceAktarmaYenidenOnizle(kisi.mudur, "nairobi", yoneticinin.aktarmaId, db), ice.ICE_BASKASININ);
    assert.equal(await ice.iceAktarmaGetir(kisi.mudur, "nairobi", yoneticinin.aktarmaId, db), null);
    assert.ok(!(await ice.iceAktarmaGecmisi(kisi.mudur, "nairobi", db)).some((x) => x.id === yoneticinin.aktarmaId), "başkasının taslağı geçmişte yok");
    // İstemcinin özeti farklı
    await red(ice.iceAktarmaUygula(kisi.mudur, "nairobi", on.aktarmaId, SIFIR_OZET, db), ice.ICE_DEGISTI);
    // Süre doldu: 25 saat önce önizlenmiş
    await db.update(A).set({ onizlendiAt: sql`now() - interval '25 hours'` }).where(eq(A.id, on.aktarmaId));
    await red(uygula(kisi.mudur, "nairobi", on), ice.ICE_SURE_DOLDU);
    await red(ice.iceAktarmaYenidenOnizle(kisi.mudur, "nairobi", on.aktarmaId, db), ice.ICE_SURE_DOLDU);
    await oturum(kisi.mudur);
    assert.deepEqual(await eylem.magazaIceAktarmaUygula("nairobi", on.aktarmaId, on.planOzeti), { ok: false, kod: "suresi_doldu", metin: ice.ICE_SURE_DOLDU });
    assert.equal((await skuIle("nairobi", P(406))).fiyat, fiyat, "hiçbiri yazmadı");
    // Süresi dolmuş taslak sonraki önizlemede silinir
    await onizle(kisi.ana, "nairobi", dosya);
    assert.equal(await aktarma(on.aktarmaId), undefined, "bayat taslak silindi");
  });

  // ---------------------------------------------------------------- 9–10: kapı ve maliyet

  test("9. kapılar: başka şube, kafe, Tümü, kapalı şube; personel yönlendirilir; eylemin dosya denetimi", async () => {
    const dosya = await fiyatDosyasi([[P(410), 3700]]);
    const bayt = { ad: "x.xlsx", bayt: dosya };
    await red(ice.iceAktarmaOnizle(kisi.mombasaMuduru, "nairobi", bayt, db), "Bu katalog Nairobi şubesinin; hesabınız Mombasa şubesinde");
    await red(ice.iceAktarmaOnizle(kisi.ana, "tuzla", bayt, db), k.KATALOG_PERAKENDE_DEGIL);
    await red(ice.iceAktarmaOnizle(kisi.tuzlaMuduru, "tuzla", bayt, db), k.KATALOG_PERAKENDE_DEGIL);
    await red(ice.iceAktarmaOnizle(kisi.ana, ALL_BRANCHES, bayt, db), k.KATALOG_TUMU);
    await red(ice.iceAktarmaGecmisi(kisi.ana, "marina", db), k.KATALOG_PERAKENDE_DEGIL);
    await red(ice.iceAktarmaOnizle(kisi.personel, "nairobi", bayt, db), k.KATALOG_YETKI_YOK);
    await red(ice.iceAktarmaGecmisi(kisi.personel, "nairobi", db), k.KATALOG_YETKI_YOK);
    await db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "eldoret"));
    try {
      await red(ice.iceAktarmaOnizle(kisi.ana, "eldoret", bayt, db), k.KATALOG_SUBE_KAPALI);
      assert.deepEqual(await ice.iceAktarmaGecmisi(kisi.ana, "eldoret", db), [], "kapalı şubenin geçmişi okunur");
    } finally {
      await db.update(s.branches).set({ active: true }).where(eq(s.branches.id, "eldoret"));
    }
    // Personel eylemlerde yönlendirilir (requireCan)
    const form = () => {
      const f = new FormData();
      f.set("dosya", new File([Buffer.from(dosya)], "urunler.xlsx"));
      return f;
    };
    await oturum(kisi.personel);
    await yonlendirilir(eylem.magazaIceAktarmaOnizle("nairobi", form()));
    await yonlendirilir(eylem.magazaIceAktarmaYenidenOnizle("nairobi", 1));
    await yonlendirilir(eylem.magazaIceAktarmaUygula("nairobi", 1, SIFIR_OZET));
    await yonlendirilir(eylem.magazaIceAktarmaGeriAlOnizle("nairobi", 1));
    await yonlendirilir(eylem.magazaIceAktarmaGeriAl("nairobi", 1, SIFIR_OZET));
    // Müdür: eylemle önizleme ve uygulama; biçim denetimleri veri katmanına inmez
    await oturum(kisi.mudur);
    const on = await eylem.magazaIceAktarmaOnizle("nairobi", form());
    assert.ok(on.ok && on.deger.tur === "onizleme", JSON.stringify(on).slice(0, 300));
    assert.equal(on.deger.dosyaAdi, "urunler.xlsx");
    assert.deepEqual(await eylem.magazaIceAktarmaUygula("nairobi", on.deger.aktarmaId, "kisa"), { ok: false, kod: "degisti", metin: ice.ICE_DEGISTI });
    assert.deepEqual(await eylem.magazaIceAktarmaUygula("nairobi", -1, on.deger.planOzeti), { ok: false, kod: "suresi_doldu", metin: ice.ICE_TASLAK_YOK });
    assert.deepEqual(await eylem.magazaIceAktarmaOnizle("nairobi", new FormData()), { ok: false, kod: "genel", metin: ice.ICE_DOSYA_SECIN });
    const buyukForm = new FormData();
    buyukForm.set("dosya", new File([new Uint8Array(4 * 1024 * 1024 + 1)], "big.xlsx"));
    const cokBuyuk = await eylem.magazaIceAktarmaOnizle("nairobi", buyukForm);
    assert.ok(cokBuyuk.ok && cokBuyuk.deger.tur === "dosya_hatasi" && cokBuyuk.deger.hatalar[0].kod === "dosya_cok_buyuk", "4 MB'tan büyük dosya");
    const u = await eylem.magazaIceAktarmaUygula("nairobi", on.deger.aktarmaId, on.deger.planOzeti);
    assert.ok(u.ok && !u.deger.zatenUygulandi, JSON.stringify(u));
    assert.equal((await skuIle("nairobi", P(410))).fiyat, 3700_00);
    // Başka şubenin müdürü eylemde genel ret alır
    await oturum(kisi.mombasaMuduru);
    assert.deepEqual(await eylem.magazaIceAktarmaOnizle("nairobi", form()), { ok: false, kod: "genel", metin: "Bu katalog Nairobi şubesinin; hesabınız Mombasa şubesinde" });
  });

  test("10. maliyet: müdürün Cost sütunu not alır ve yazılmaz, yanıtlarda maliyet anahtarı yok; yöneticinin maliyetli aktarımını müdür geri alamaz", async () => {
    const p7 = await skuIle("nairobi", P(407));
    const on = await onizle(kisi.mudur, "nairobi", await kitap(["SKU", "Price (KES)", "Cost (KES)"], [[P(407), p7.fiyat / 100 + 10, 999]]));
    assert.ok(on.dosyaNotlari.some((x) => x.kod === "maliyet_yok_sayildi"), "maliyet notu");
    assert.equal(JSON.stringify(on).includes("alisMaliyeti"), false, "önizlemede maliyet anahtarı yok");
    const mu = await uygula(kisi.mudur, "nairobi", on);
    assert.equal((await aktarma(mu.aktarmaId)).maliyetVar, false);
    assert.deepEqual([(await skuIle("nairobi", P(407))).alisMaliyeti, (await skuIle("nairobi", P(407))).fiyat], [500_00, p7.fiyat + 10_00]);
    // Yöneticinin maliyetli aktarımı
    const yon = await onizle(kisi.ana, "nairobi", await kitap(["SKU", "Cost (KES)"], [[P(408), 750]]));
    assert.equal(yon.sayilar.alanlar.alisMaliyeti, 1);
    assert.deepEqual(yon.degisiklikler[0].alanlar, { alisMaliyeti: [500_00, 750_00] });
    const yu = await uygula(kisi.ana, "nairobi", yon);
    assert.equal((await aktarma(yu.aktarmaId)).maliyetVar, true);
    assert.equal((await skuIle("nairobi", P(408))).alisMaliyeti, 750_00);
    // Müdürün okumalarında anahtar yok; yöneticininkinde var
    const mGecmis = await ice.iceAktarmaGecmisi(kisi.mudur, "nairobi", db);
    assert.equal(JSON.stringify(mGecmis).includes("alisMaliyeti"), false, "müdürün geçmişinde maliyet yok");
    assert.equal(JSON.stringify(await ice.iceAktarmaGetir(kisi.mudur, "nairobi", yu.aktarmaId, db)).includes("alisMaliyeti"), false, "müdürün raporunda maliyet yok");
    assert.equal(JSON.stringify(await ice.iceAktarmaGetir(kisi.mudur, "nairobi", mu.aktarmaId, db)).includes("alisMaliyeti"), false);
    assert.ok(JSON.stringify(await ice.iceAktarmaGetir(kisi.ana, "nairobi", yu.aktarmaId, db)).includes("alisMaliyeti"), "yönetici görür");
    assert.ok(JSON.stringify(await ice.iceAktarmaGecmisi(kisi.ana, "nairobi", db)).includes("alisMaliyeti"), "yöneticinin geçmişi");
    // Geri alma: müdür alamaz (geçmişte de geri alınamaz görünür), yönetici alabilir
    assert.equal(mGecmis.find((x) => x.id === yu.aktarmaId)?.geriAlinabilir, false);
    assert.equal((await ice.iceAktarmaGecmisi(kisi.ana, "nairobi", db)).find((x) => x.id === yu.aktarmaId)?.geriAlinabilir, true);
    await red(ice.iceAktarmaGeriAlOnizle(kisi.mudur, "nairobi", yu.aktarmaId, db), ice.ICE_MALIYET_GERI);
    const yg = await ice.iceAktarmaGeriAlOnizle(kisi.ana, "nairobi", yu.aktarmaId, db);
    await red(ice.iceAktarmaGeriAl(kisi.mudur, "nairobi", yu.aktarmaId, yg.planOzeti, db), ice.ICE_MALIYET_GERI);
    assert.equal((await skuIle("nairobi", P(408))).alisMaliyeti, 750_00, "geri alınmadı");
  });

  // ---------------------------------------------------------------- 11–13: geri alma (Nakuru)

  const nk: Record<string, number> = {};
  const nkBarkod = (i: number) => ean(`616800${alti(i)}`);
  let i1 = 0;

  test("11. geri alma: güncellenenler eski haline, eklenenler arşive; stokta, değişen ve anahtarı başkasına geçen atlanır", async () => {
    for (let i = 1; i <= 5; i++) {
      nk[`G-${i}`] = (await k.urunOlustur(kisi.ana, "nakuru", { ad: `Goods ${i}`, sku: `G-${i}`, barkod: nkBarkod(i), kategoriYolu: "Bath > Towels", fiyat: 1_000_00, alisMaliyeti: 300_00, nitelikler: [{ name: "Colour", value: "Blue" }] }, db)).urun.id;
    }
    const once = new Map(await Promise.all([1, 2, 3, 4].map(async (i) => [i, await urun(nk[`G-${i}`])] as const)));
    const on = await onizle(
      kisi.ana,
      "nakuru",
      await kitap(
        ["SKU", "Barcode", "Name", "Price (KES)", "Category"],
        [
          ["G-1", nkBarkod(1), "Goods 1 new", 1100, "Bath > Towels"],
          ["G-2", nkBarkod(2), "Goods 2", 1000, "Bath > Mats"],
          ["G-3", nkBarkod(3), "Goods 3", 1200, "Bath > Towels"],
          ["G-4", nkBarkod(100), "Goods 4", 1000, "Bath > Towels"],
          ["Y-1", nkBarkod(201), "Added 1", 700, "Bath > New"],
          ["Y-2", nkBarkod(202), "Added 2", 700, "Bath > New"],
          ["Y-3", nkBarkod(203), "Added 3", 700, "Bath > New"],
        ],
      ),
    );
    assert.deepEqual([on.sayilar.yeni, on.sayilar.guncel], [3, 4]);
    assert.ok(on.uyarilar.some((x) => x.kod === "barkod_degisti" && x.satir === 5), "barkod değişti uyarısı");
    const u = await uygula(kisi.ana, "nakuru", on);
    i1 = u.aktarmaId;
    for (const sku of ["Y-1", "Y-2", "Y-3"]) nk[sku] = (await skuIle("nakuru", sku)).id;
    // Sonradan: G-3 formla değişir; G-4'ün eski barkodu yeni ürüne verilir; Y-2 sayımda okutulur
    const g3 = await urun(nk["G-3"]);
    await k.urunGuncelle(kisi.ana, "nakuru", nk["G-3"], { ad: "Goods 3 by form" }, db, { beklenenRev: g3.rev });
    nk.Z = (await k.urunOlustur(kisi.ana, "nakuru", { ad: "Taker", barkod: nkBarkod(4), fiyat: 500_00 }, db)).urun.id;
    const sayim = await b.belgeAc(kisi.ana, "nakuru", { tur: "sayim", kapsam: "tam" }, db);
    const zaman = new Date().toISOString();
    const ok = await b.okutmalariYaz(kisi.ana, sayim.id, { cihaz: "telefon-nakuru-1", cihazAdi: "Zebra 1", gonderim: zaman, olaylar: [{ id: randomUUID(), barkod: nkBarkod(202), adet: 1, zaman }] }, db);
    assert.equal(ok.yazilan, 1, "okutma yazıldı");
    await b.belgeyiIptalEt(kisi.ana, sayim.id, "Deneme sayımı", db);

    const { onizleme: g, sonuc } = await geriAl(kisi.ana, "nakuru", i1);
    assert.deepEqual([g.geriDonen, g.arsivlenen, g.atlanan], [2, 2, { degisti: 1, cakisma: 1, stok: 1 }]);
    assert.deepEqual(
      g.atlananlar.map((x) => `${x.ad}:${x.neden}`).sort(),
      ["Added 2:stok", "Goods 3 by form:degisti", "Goods 4:cakisma"].sort(),
    );
    assert.deepEqual([sonuc.geriDonen, sonuc.arsivlenen, sonuc.atlanan], [2, 2, 3]);
    // Güncellenenler: rev, an ve güncelleyen dışında aktarma öncesiyle aynı
    const sade = (r: typeof s.perakendeUrunler.$inferSelect) => ({ ...r, rev: 0, updatedAt: null, guncelleyenId: null });
    for (const i of [1, 2]) assert.deepEqual(sade(await urun(nk[`G-${i}`])), sade(once.get(i)!), `G-${i} eski haline döndü`);
    assert.equal((await urun(nk["G-1"])).rev, once.get(1)!.rev + 2, "aktarma ve geri alma");
    // Atlananlar olduğu gibi
    assert.deepEqual([(await urun(nk["G-3"])).ad, (await urun(nk["G-3"])).fiyat], ["Goods 3 by form", 1_200_00]);
    assert.equal((await urun(nk["G-4"])).barkod, nkBarkod(100));
    // Eklenenler arşivde; stoktaki arşivlenmez
    assert.ok((await urun(nk["Y-1"])).arsivlendiAt && (await urun(nk["Y-3"])).arsivlendiAt, "eklenenler arşivlendi");
    assert.equal((await urun(nk["Y-2"])).arsivlendiAt, null, "stoktaki ürün arşivlenmedi");
    // Aktarmanın günlüğü: kararlar ve geri almadan sonraki rev
    const kayit = new Map((await db.select().from(K).where(eq(K.aktarmaId, i1))).map((r) => [r.urunId, r]));
    assert.deepEqual(
      [nk["G-1"], nk["G-2"], nk["G-3"], nk["G-4"], nk["Y-1"], nk["Y-2"], nk["Y-3"]].map((id) => kayit.get(id)?.geriAlma),
      ["geri_alindi", "geri_alindi", "atlandi_degisti", "atlandi_cakisma", "arsivlendi", "atlandi_stok", "arsivlendi"],
    );
    assert.equal(kayit.get(nk["Y-1"])?.geriRev, (await urun(nk["Y-1"])).rev);
    assert.equal(kayit.get(nk["G-3"])?.geriRev, null);
    // Ürün geçmişi ve işlem geçmişi: geri almanın kimliğiyle
    const gecmis = await db.select({ urunId: G.urunId, tur: G.tur, toplu: G.toplu }).from(G).where(sql`(${G.degisim}->>'geriAlma')::int = ${i1}`);
    assert.deepEqual(
      gecmis.map((x) => `${x.urunId === nk["G-1"] ? "G-1" : x.urunId === nk["G-2"] ? "G-2" : x.urunId === nk["Y-1"] ? "Y-1" : x.urunId === nk["Y-3"] ? "Y-3" : "?"}:${x.tur}:${x.toplu}`).sort(),
      ["G-1:fiyat:true", "G-1:guncellendi:true", "G-2:guncellendi:true", "Y-1:arsivlendi:true", "Y-3:arsivlendi:true"],
    );
    const t = await aktarma(i1);
    assert.deepEqual([t.durum, t.geriAlanAdi, t.sayilar.geri], ["geri_alindi", "Asıl", { geriDonen: 2, arsivlenen: 2, atlanan: 3 }]);
    const loglar = await db.select().from(s.activityLog).where(and(eq(s.activityLog.branchId, "nakuru"), eq(s.activityLog.at, t.geriAlindiAt!)));
    assert.equal(loglar.filter((l) => l.detail?.endsWith("(içe aktarma geri alındı)")).length, 5);
    assert.deepEqual(
      loglar.filter((l) => l.action === "Perakende içe aktarma geri alındı").map((l) => l.detail),
      ["urunler.xlsx: 2 ürün eski değerine döndü, 2 arşivlendi, 3 atlandı"],
    );
    const ay = await ice.iceAktarmaGetir(kisi.ana, "nakuru", i1, db);
    assert.ok(ay?.geriAlan?.kisi === "Asıl" && ay.durum === "geri_alindi" && !ay.geriAlinabilir, "ayrıntıda geri alan");
  });

  let i2 = 0;

  test("12. geri almadan sonra düzeltilmiş dosya arşivlenenleri arşivden alır; onun geri alınması yeniden arşivler; elle arşivlenen arsivde", async () => {
    nk.M = (await k.urunOlustur(kisi.ana, "nakuru", { ad: "Manual", sku: "M-1", fiyat: 800_00 }, db)).urun.id;
    await k.urunArsivle(kisi.ana, "nakuru", nk.M, true, db);
    const on = await onizle(
      kisi.ana,
      "nakuru",
      await kitap(
        ["SKU", "Barcode", "Name", "Price (KES)", "Category"],
        [
          ["Y-1", nkBarkod(201), "Added 1", 750, "Bath > New"],
          ["Y-3", nkBarkod(203), "Added 3", 700, "Bath > New"],
          ["M-1", null, "Manual", 900, null],
        ],
      ),
      "duzeltilmis.xlsx",
    );
    assert.deepEqual([on.sayilar.arsivden, on.sayilar.yeni, on.sayilar.hatali], [2, 0, 1]);
    assert.deepEqual(
      on.hatalar.map((h) => [h.satir, h.kod]),
      [[4, "arsivde"]],
    );
    const u = await uygula(kisi.ana, "nakuru", on);
    i2 = u.aktarmaId;
    const y1 = await urun(nk["Y-1"]);
    assert.deepEqual([y1.arsivlendiAt, y1.fiyat], [null, 750_00]);
    assert.equal((await urun(nk["Y-3"])).arsivlendiAt, null);
    assert.ok((await urun(nk.M)).arsivlendiAt, "elle arşivlenen arşivde kaldı");
    const kayit = await db.select({ islem: K.islem }).from(K).where(eq(K.aktarmaId, i2));
    assert.deepEqual(kayit.map((x) => x.islem), ["arsivden_alindi", "arsivden_alindi"]);
    // Geri alma yeniden arşivler ve eski fiyatı geri koyar
    const { onizleme: g } = await geriAl(kisi.ana, "nakuru", i2);
    assert.deepEqual([g.geriDonen, g.arsivlenen], [0, 2]);
    const y1g = await urun(nk["Y-1"]);
    assert.ok(y1g.arsivlendiAt, "Y-1 yeniden arşivde");
    assert.equal(y1g.fiyat, 700_00);
    assert.ok((await urun(nk["Y-3"])).arsivlendiAt, "Y-3 yeniden arşivde");
  });

  test("13. geri alma kuralları: yalnız son, 7 gün, ikinci kez, taslak, özet farkı", async () => {
    const i3 = (await uygula(kisi.ana, "nakuru", await onizle(kisi.ana, "nakuru", await fiyatDosyasi([["G-1", 1300]])))).aktarmaId;
    const i4 = (await uygula(kisi.ana, "nakuru", await onizle(kisi.ana, "nakuru", await fiyatDosyasi([["G-2", 1400]])))).aktarmaId;
    await red(ice.iceAktarmaGeriAlOnizle(kisi.ana, "nakuru", i3, db), ice.ICE_YALNIZ_SON);
    const gecmis = await ice.iceAktarmaGecmisi(kisi.ana, "nakuru", db);
    assert.deepEqual(
      gecmis.filter((x) => x.geriAlinabilir).map((x) => x.id),
      [i4],
      "yalnız son geri alınabilir",
    );
    await geriAl(kisi.ana, "nakuru", i4);
    await red(ice.iceAktarmaGeriAlOnizle(kisi.ana, "nakuru", i4, db), ice.ICE_GERI_ALINDI);
    // Yenisi geri alınınca eskisi uygun
    const g3 = await ice.iceAktarmaGeriAlOnizle(kisi.ana, "nakuru", i3, db);
    assert.equal(g3.geriDonen, 1);
    // 8 gün önce uygulanmış: süre geçti
    await db.update(A).set({ uygulandiAt: sql`now() - interval '8 days'` }).where(eq(A.id, i3));
    await red(ice.iceAktarmaGeriAlOnizle(kisi.ana, "nakuru", i3, db), ice.ICE_GERI_SURE);
    await red(ice.iceAktarmaGeriAl(kisi.ana, "nakuru", i3, g3.planOzeti, db), ice.ICE_GERI_SURE);
    assert.equal((await ice.iceAktarmaGecmisi(kisi.ana, "nakuru", db)).find((x) => x.id === i3)?.geriAlinabilir, false);
    await db.update(A).set({ uygulandiAt: sql`now()` }).where(eq(A.id, i3));
    // Taslak geri alınmaz
    const taslak = await onizle(kisi.ana, "nakuru", await fiyatDosyasi([["G-1", 1500]]));
    await red(ice.iceAktarmaGeriAlOnizle(kisi.ana, "nakuru", taslak.aktarmaId, db), ice.ICE_UYGULANMADI);
    // Geri almanın özeti farklı: hiçbir şey yazılmaz
    const g1 = await urun(nk["G-1"]);
    await red(ice.iceAktarmaGeriAl(kisi.ana, "nakuru", i3, SIFIR_OZET, db), ice.ICE_DEGISTI);
    assert.equal((await urun(nk["G-1"])).rev, g1.rev);
    await oturum(kisi.ana);
    assert.deepEqual(await eylem.magazaIceAktarmaGeriAl("nakuru", i3, SIFIR_OZET), { ok: false, kod: "degisti", metin: ice.ICE_DEGISTI });
    const e = await eylem.magazaIceAktarmaGeriAl("nakuru", i3, g3.planOzeti);
    assert.ok(e.ok && e.deger.geriDonen === 1, JSON.stringify(e));
    assert.equal((await urun(nk["G-1"])).fiyat, 1_000_00);
    // Başka şubenin kimliğiyle aktarma bulunmaz
    await red(ice.iceAktarmaGeriAlOnizle(kisi.ana, "nairobi", i3, db), ice.ICE_TASLAK_YOK);
    assert.equal(await ice.iceAktarmaGetir(kisi.ana, "nairobi", i3, db), null);
  });

  // ---------------------------------------------------------------- 14–17

  test("14. CSV: BOM'lu ve ';' ayıraçlı, 1252 kodlu dosya önizlenir ve uygulanır; adlar doğru", async () => {
    const bom = new Uint8Array(Buffer.from("﻿SKU;Name;Price (KES)\r\nC-1;Café Crème;1200\r\nC-2;Ünal Çay;1300\r\n", "utf8"));
    const on = await onizle(kisi.mudur, "nairobi", bom, "urunler.csv");
    assert.deepEqual([on.bicim, on.sayilar.yeni, on.sayilar.hatali], ["csv", 2, 0]);
    await uygula(kisi.mudur, "nairobi", on);
    assert.deepEqual([(await skuIle("nairobi", "C-1")).ad, (await skuIle("nairobi", "C-2")).ad, (await skuIle("nairobi", "C-2")).fiyat], ["Café Crème", "Ünal Çay", 1_300_00]);
    const latin = new Uint8Array(Buffer.from("SKU;Name;Price (KES)\nC-3;Crème brûlée;900\n", "latin1"));
    const on2 = await onizle(kisi.mudur, "nairobi", latin, "eski.csv");
    assert.ok(on2.dosyaNotlari.some((x) => x.kod === "kodlama_1252"), "1252 notu");
    await uygula(kisi.mudur, "nairobi", on2);
    assert.equal((await skuIle("nairobi", "C-3")).ad, "Crème brûlée");
  });

  test("15. dosya hataları: .xls, açılınca büyüyen zip, başlıksız dosya; taslak yazılmaz", async () => {
    const once = await taslakSayisi("nairobi");
    const kod = async (bayt: Uint8Array, ad: string) => {
      const r = await ice.iceAktarmaOnizle(kisi.ana, "nairobi", { ad, bayt }, db);
      assert.ok(r.tur === "dosya_hatasi", `${ad}: ${JSON.stringify(r).slice(0, 200)}`);
      return r.hatalar.map((h) => h.kod);
    };
    const xls = new Uint8Array(512);
    xls.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    assert.deepEqual(await kod(xls, "eski.xls"), ["tur_desteklenmiyor"]);
    assert.deepEqual(await kod(zip("xl/sharedStrings.xml", deflateRawSync(Buffer.alloc(50 * 1024 * 1024)), 50 * 1024 * 1024), "bomba.xlsx"), ["acilmis_cok_buyuk"]);
    assert.deepEqual(await kod(new Uint8Array(Buffer.from("123;456\n789;012\n")), "basliksiz.csv"), ["baslik_yok"]);
    assert.deepEqual(await kod(await kitap(["Foo", "Bar"], [["1", "2"]]), "basliksiz.xlsx"), ["baslik_yok"]);
    assert.equal(await taslakSayisi("nairobi"), once, "taslak yazılmadı");
  });

  test("16. şube silme: yalnız taslağı olan şube sayaçta", async () => {
    const once = await subeler.branchUsageCount(db, "silinecek");
    assert.equal(once, 0);
    await onizle(kisi.ana, "silinecek", await kitap(["SKU", "Name", "Price (KES)"], [["S-1", "Only draft", 100]]));
    assert.equal((await db.select().from(U).where(eq(U.branchId, "silinecek"))).length, 0, "ürün yok, yalnız taslak");
    assert.ok((await subeler.branchUsageCount(db, "silinecek")) > 0, "taslak şube silmeyi durdurur");
  });

  test("17. indirme: katalog gidiş-dönüşü 0 işlem; müdürün dosyasında maliyet yok; hatalı satırlar; taslak, rapor ve kapı kuralları", async () => {
    const tablo = async (bayt: Uint8Array) => {
      const t = await xlsxOku(bayt);
      assert.ok(!("hata" in t), `dosya okunur: ${"hata" in t ? t.hata.kod : ""}`);
      return t;
    };
    const acik = (await db.select({ id: U.id }).from(U).where(and(eq(U.branchId, "nairobi"), sql`${U.arsivlendiAt} is null`))).length;
    assert.ok(acik > 3_000, `Nairobi'nin kataloğu büyük (${acik})`);
    // Yönetici: Cost var; dosya geri yüklenince hiçbir şey değişmez
    const ana = await ice.iceAktarmaDosyasi(kisi.ana, "nairobi", "katalog", null, db);
    assert.match(ana.ad, /^Nairobi-products-\d{4}-\d{2}-\d{2}\.xlsx$/);
    const at = await tablo(ana.bayt);
    assert.equal(at.sayfa, "Products");
    assert.equal(at.basliklar.at(-1), "Cost (KES)", "yöneticide Cost sonda");
    assert.equal(at.satirlar.length, acik, "arşivdekiler dosyada yok");
    for (const b of at.basliklar) assert.ok(!/[çğıöşüÇĞİÖŞÜ]/.test(b), `İngilizce başlık: ${b}`);
    const revOnce = await revler("nairobi");
    const geri = await onizle(kisi.ana, "nairobi", ana.bayt, ana.ad);
    assert.deepEqual([geri.sayilar.yeni, geri.sayilar.guncel, geri.sayilar.arsivden, geri.sayilar.hatali, geri.sayilar.degismeyen], [0, 0, 0, 0, acik], "yönetici: değişecek bir şey yok");
    assert.equal(geri.dosyaNotlari.length, 0, "şablonda dosya notu yok");
    // Müdür: Cost sütunu yok, geri yükleme yine 0 işlem ve maliyet notu yok
    const mud = await ice.iceAktarmaDosyasi(kisi.mudur, "nairobi", "katalog", null, db);
    const mt = await tablo(mud.bayt);
    assert.ok(!mt.basliklar.some((b) => /cost|maliyet/i.test(b)), "müdürün şablonunda Cost yok");
    const mgeri = await onizle(kisi.mudur, "nairobi", mud.bayt, mud.ad);
    assert.deepEqual([mgeri.sayilar.yeni, mgeri.sayilar.guncel, mgeri.sayilar.hatali], [0, 0, 0], "müdür: değişecek bir şey yok");
    assert.equal(mgeri.dosyaNotlari.length, 0, "maliyet notu yok");
    assert.deepEqual(await revler("nairobi"), revOnce, "önizleme yazmaz");
    // Hatalı satırlar: müdürün taslağı; dosya yalnız hatalı satırları ve nedenlerini taşır
    const on = await onizle(kisi.mudur, "nairobi", await kitap(["SKU", "Name", "Price (KES)"], [[P(401), null, "12a"], [P(402), null, 1234], ["D-NEW", null, 50]]));
    assert.equal(on.sayilar.hatali, 2);
    const h = await ice.iceAktarmaDosyasi(kisi.mudur, "nairobi", "hatalar", on.aktarmaId, db);
    assert.equal(h.ad, `Nairobi-import-${on.aktarmaId}-errors.xlsx`);
    const ht = await tablo(h.bayt);
    assert.deepEqual(ht.basliklar, ["Error", "Row", "SKU", "Name", "Price (KES)"]);
    assert.deepEqual(
      ht.satirlar.map(([, x]) => x[2]),
      [P(401), "D-NEW"],
      "yalnız hatalı satırlar",
    );
    // Başkasının taslağı indirilmez; uygulanınca herkes indirir
    await red(ice.iceAktarmaDosyasi(kisi.ana, "nairobi", "hatalar", on.aktarmaId, db), ice.ICE_BASKASININ);
    await uygula(kisi.mudur, "nairobi", on);
    const r = await ice.iceAktarmaDosyasi(kisi.ana, "nairobi", "rapor", on.aktarmaId, db);
    assert.equal(r.ad, `Nairobi-import-${on.aktarmaId}-report.xlsx`);
    const rwb = new ExcelJS.Workbook();
    await rwb.xlsx.load(Buffer.from(r.bayt) as unknown as ArrayBuffer);
    assert.deepEqual(
      rwb.worksheets.map((w) => w.name),
      ["Summary", "Changes", "Not applied", "Warnings", "Groups"],
    );
    assert.equal(rwb.getWorksheet("Changes")!.actualRowCount, 2, "bir değişiklik satırı");
    assert.equal(rwb.getWorksheet("Not applied")!.actualRowCount, 3, "iki uygulanmayan satır");
    // Yöneticinin maliyetli aktarımının raporu müdürde maliyetsiz
    const [maliyetli] = await db.select({ id: A.id }).from(A).where(and(eq(A.branchId, "nairobi"), eq(A.maliyetVar, true)));
    assert.ok(maliyetli, "maliyetli aktarma var (10. senaryo)");
    const mr = await ice.iceAktarmaDosyasi(kisi.mudur, "nairobi", "rapor", maliyetli.id, db);
    const mwb = new ExcelJS.Workbook();
    await mwb.xlsx.load(Buffer.from(mr.bayt) as unknown as ArrayBuffer);
    const metin: string[] = [];
    mwb.eachSheet((ws) => ws.eachRow((row) => row.eachCell((c) => void metin.push(String(c.value)))));
    assert.ok(!metin.some((x) => /Cost|750/.test(x)), `müdürün raporunda maliyet yok: ${metin.filter((x) => /Cost|750/.test(x)).join(" / ")}`);
    const yr = await ice.iceAktarmaDosyasi(kisi.ana, "nairobi", "rapor", maliyetli.id, db);
    const ywb = new ExcelJS.Workbook();
    await ywb.xlsx.load(Buffer.from(yr.bayt) as unknown as ArrayBuffer);
    assert.match(String(ywb.getWorksheet("Changes")!.getCell("G2").value), /^Cost: /, "yöneticinin raporunda maliyet farkı");
    // Saklanmayan rapor, bilinmeyen ya da başka şubenin kimliği, kimliksiz istek
    await db.update(A).set({ rapor: null }).where(eq(A.id, on.aktarmaId));
    await red(ice.iceAktarmaDosyasi(kisi.mudur, "nairobi", "rapor", on.aktarmaId, db), ice.ICE_RAPOR_YOK);
    await red(ice.iceAktarmaDosyasi(kisi.mudur, "nairobi", "hatalar", on.aktarmaId, db), ice.ICE_RAPOR_YOK);
    await red(ice.iceAktarmaDosyasi(kisi.ana, "nakuru", "rapor", maliyetli.id, db), ice.ICE_TASLAK_YOK);
    await red(ice.iceAktarmaDosyasi(kisi.ana, "nairobi", "rapor", null, db), ice.ICE_TASLAK_YOK);
    await red(ice.iceAktarmaDosyasi(kisi.ana, "nairobi", "rapor", 2_147_483_647, db), ice.ICE_TASLAK_YOK);
    // Kapı: başka şubenin müdürü ve kafe
    await red(ice.iceAktarmaDosyasi(kisi.mombasaMuduru, "nairobi", "katalog", null, db), "Bu katalog Nairobi şubesinin; hesabınız Mombasa şubesinde");
    await red(ice.iceAktarmaDosyasi(kisi.ana, "tuzla", "katalog", null, db), k.KATALOG_PERAKENDE_DEGIL);
    // Eylem: base64 .xlsx; tür ve kimlik denetimi; personel yönlendirilir
    await oturum(kisi.mudur);
    const e = await eylem.magazaIceAktarmaDosyasi("nairobi", "katalog", null);
    assert.ok(e.ok, JSON.stringify(e).slice(0, 200));
    const eb = Buffer.from(e.deger.base64, "base64");
    assert.deepEqual([eb[0], eb[1]], [0x50, 0x4b], "zip");
    assert.equal(e.deger.ad, mud.ad);
    assert.ok(e.deger.base64.length < 3 * 1024 * 1024, `base64 3 MB altında (${e.deger.base64.length})`);
    assert.deepEqual(await eylem.magazaIceAktarmaDosyasi("nairobi", "baska" as "katalog", null), { ok: false, kod: "genel", metin: ice.ICE_RAPOR_YOK });
    assert.deepEqual(await eylem.magazaIceAktarmaDosyasi("nairobi", "hatalar", null), { ok: false, kod: "suresi_doldu", metin: ice.ICE_TASLAK_YOK });
    assert.deepEqual(await eylem.magazaIceAktarmaDosyasi("nairobi", "rapor", on.aktarmaId), { ok: false, kod: "genel", metin: ice.ICE_RAPOR_YOK });
    await oturum(kisi.personel);
    await yonlendirilir(eylem.magazaIceAktarmaDosyasi("nairobi", "katalog", null));
    await oturum(null);
  });

  test("19. KRA alanı olmayan şubede (ülkesi sonradan TR olan mağaza) geri alma KRA alanını yazmaz; öbür alanlar eski haline döner", async () => {
    await db.insert(s.branches).values({ id: "thika", name: "Thika", sortOrder: 9, ...MAGAZA });
    const [t1] = await db
      .insert(U)
      .values({ branchId: "thika", ad: "Thika 1", sku: "T-1", kategoriYolu: "Home > Items", fiyat: 1_000_00, menseUlke: "KE", ambalajBirimi: "CT", olusturanId: kisi.ana.id })
      .returning({ id: U.id });
    const on = await onizle(kisi.ana, "thika", await kitap(["SKU", "Price (KES)", "Country of origin (KRA)", "Packaging unit (KRA)"], [["T-1", 1200, "CN", "BX"]]));
    assert.equal(on.sayilar.guncel, 1);
    const u = await uygula(kisi.ana, "thika", on);
    assert.deepEqual([(await urun(t1.id)).fiyat, (await urun(t1.id)).menseUlke, (await urun(t1.id)).ambalajBirimi], [1_200_00, "CN", "BX"], "Kenya'da KRA alanı yazıldı");
    // Mağazanın profili Türkiye'ye döner (KRA alanı yok): geri alma yalnız fiyatı geri yazar, KRA değerlerine dokunmaz
    await db.update(s.branches).set({ country: "TR", currency: "TRY" }).where(eq(s.branches.id, "thika"));
    const { onizleme: g, sonuc } = await geriAl(kisi.ana, "thika", u.aktarmaId);
    assert.deepEqual([g.geriDonen, sonuc.geriDonen, sonuc.atlanan], [1, 1, 0]);
    const son = await urun(t1.id);
    assert.deepEqual([son.fiyat, son.menseUlke, son.ambalajBirimi], [1_000_00, "CN", "BX"]);
    const t = await aktarma(u.aktarmaId);
    const loglar = await db.select().from(s.activityLog).where(and(eq(s.activityLog.branchId, "thika"), eq(s.activityLog.at, t.geriAlindiAt!)));
    assert.deepEqual(loglar.map((l) => l.action).sort(), ["Perakende fiyatı değişti", "Perakende içe aktarma geri alındı"], "KRA alanı için güncelleme satırı yok");
  });

  // ---------------------------------------------------------------- 20–21: tedarikçi dökümü (KP-21b; §10.14)

  /** Sentetik Madame Coco dökümü (uydurma adlar, barkodlar ve fiyatlar): SKU ve KASA formül, barkod sayı, fatura tarihi tarih */
  const DOKUM_BASLIKLARI = ["Fatura\nTarihi", "E-Fatura\nSeri\nNumarası", "Müşteri\nFirma\nAdı", "Madde\nKodu", "Madde\nAçıklaması", "Renk\nKodu", "Renk\nAçıklaması", "Beden", "SKU", "BARKOD", "ETİKET", "KASA"];
  async function dokum(satirlar: [Date, string, string, string, string, string, string, number, number][]): Promise<Uint8Array> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Sayfa1");
    ws.addRow(DOKUM_BASLIKLARI);
    satirlar.forEach(([tarih, madde, ad, renkKodu, renk, beden, barkod, etiket, kasa], i) => {
      const n = i + 2;
      const r = ws.addRow([tarih, "FAT-0001", "Deneme Musteri", madde, ad, renkKodu, renk, beden, null, Number(barkod), etiket, null]);
      r.getCell(9).value = { formula: `CONCATENATE(D${n},F${n},H${n})`, result: `${madde}${renkKodu}${beden}` };
      r.getCell(12).value = { formula: `K${n}*0.5`, result: kasa };
    });
    return new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  }
  const dBarkod = (i: number) => ean(`616900${alti(i)}`);
  const g1 = new Date(Date.UTC(2026, 2, 11));
  const g2 = new Date(Date.UTC(2026, 3, 14));
  const g3 = new Date(Date.UTC(2026, 8, 23));

  test("20. Madame Coco dökümü olduğu gibi: önizleme notları, birleşen satır, en yeni fatura; uygulama; aynı dosya 0 işlem; elle kategori korunur; hata dosyası ve geri alma", async () => {
    await db.insert(s.branches).values({ id: "kisumu", name: "Kisumu", sortOrder: 10, ...MAGAZA });
    // Kisumu'da (boş mağaza) önceden elle açılmış ürün: döküm onun kategorisine dokunmaz
    const [var_] = await db
      .insert(U)
      .values({ branchId: "kisumu", ad: "Deneme Havlu", sku: "1KHVLU0001015.", barkod: dBarkod(1), grupKodu: "1KHVLU0001", kategoriYolu: "Elle > Secildi", fiyat: 250_00, olusturanId: kisi.ana.id })
      .returning({ id: U.id, rev: U.rev });
    const satirlar: [Date, string, string, string, string, string, string, number, number][] = [
      [g1, "1KHVLU0001", "Deneme Havlu", "015", "Krem", ".", dBarkod(1), 600, 300],
      [g1, "1KTABA0001", "Deneme Tabak", "106", "Mavi", ".", dBarkod(2), 1000, 500],
      [g2, "1KTABA0001", "Deneme Tabak", "106", "Mavi", ".", dBarkod(2), 1000, 500],
      [g3, "1KTABA0001", "Deneme Tabak", "106", "Mavi", ".", dBarkod(2), 1000, 500],
      [g1, "1KTERL0001", "Deneme Terlik", "001", "Standart", "38", dBarkod(3), 900, 450],
      [g1, "1KSAAT0001", "Deneme Saat", "200", "Siyah", ".", dBarkod(4), 3000, 1500],
      [g3, "1KSAAT0001", "Deneme Saat", "200", "Siyah", ".", dBarkod(4), 3200, 1600],
      [g1, "1KRYLS9001", "Deneme Royal", "015", "Krem", ".", dBarkod(5), 600, 300],
      [g1, "1KBARD0001", "Deneme Bardak", "001", "Seffaf", ".", dBarkod(6), 300, 400],
    ];
    const bayt = await dokum(satirlar);
    const on = await onizle(kisi.ana, "kisumu", bayt, "madame_coco.xlsx");
    assert.deepEqual(
      [on.sayilar.satir, on.sayilar.yeni, on.sayilar.guncel, on.sayilar.hatali, on.sayilar.uyarili],
      [6, 4, 1, 1, 1],
      "9 satır → 6 (2 birebir aynı + 1 eski fatura); 4 yeni, havlu güncel, bardak hatalı, saat uyarılı",
    );
    assert.deepEqual(
      on.dosyaNotlari.map((n) => n.kod),
      ["formul_sonucu", "dokum_tanindi", "dokum_yinelenen", "dokum_kategori", "sayi_hucresi_kod", "nokta_temizlendi", "nokta_kayitli"],
    );
    assert.deepEqual(on.dosyaNotlari.find((n) => n.kod === "nokta_kayitli")?.param, { sayi: 1 }, "yalnız havlunun kayıtlı kodu noktalı");
    assert.equal(on.gruplar?.birlesen, 3, "6 satır + 3 birleşen = dosyanın 9 satırı");
    assert.deepEqual(on.gruplar?.isaret, { tekrar: 2, barkod: 0, fiyatsiz: 0, kategorisiz: 1 }, "üç faturadaki tabak ve en yeni faturası alınan saat; öneki tabloda olmayan royal");
    assert.deepEqual(on.gruplar?.isaretli.tekrar.map((x) => [x.satir, x.nedenler.map((n) => [n.kod, n.param?.satirlar])]), [
      [3, [["dokum_birlesen", "4, 5"]]],
      [8, [["dokum_eski_fatura", undefined]]],
    ]);
    assert.deepEqual(on.dosyaNotlari.find((n) => n.kod === "dokum_yinelenen")?.param, { sayi: 2 });
    assert.deepEqual(
      on.uyarilar.map((u) => [u.satir, u.kod]),
      [[8, "dokum_eski_fatura"]],
    );
    assert.deepEqual(
      on.hatalar.map((h) => [h.satir, h.kod]),
      [[10, "kural"]],
    );
    const u = await uygula(kisi.ana, "kisumu", on);
    assert.deepEqual([u.sayilar.yeni, u.sayilar.guncel], [4, 1]);
    const havlu = await urun(var_.id);
    assert.deepEqual([havlu.fiyat, havlu.listeFiyati, havlu.kategoriYolu], [300_00, 600_00, "Elle > Secildi"], "var olan ürünün kategorisi değişmez");
    assert.equal(havlu.sku, "1KHVLU0001015.", "kayıtlı kod içe aktarmayla değişmez");
    const tabak = await skuIle("kisumu", "1KTABA0001106");
    assert.deepEqual([tabak.ad, tabak.grupKodu, tabak.fiyat, tabak.listeFiyati, tabak.kategoriYolu], ["Deneme Tabak", "1KTABA0001", 500_00, 1000_00, "Tableware > Plates"]);
    assert.deepEqual(tabak.nitelikler, [{ name: "Colour", value: "Mavi" }]);
    const terlik = await skuIle("kisumu", "1KTERL000100138");
    assert.ok(terlik, "beden SKU'nun sonunda");
    assert.deepEqual(terlik.nitelikler, [{ name: "Size", value: "38" }], '"Standart" renk yazılmaz');
    assert.equal((await skuIle("kisumu", "1KSAAT0001200")).fiyat, 1600_00, "en yeni faturanın fiyatı");
    assert.equal((await skuIle("kisumu", "1KRYLS9001015")).kategoriYolu, null, "tabloda olmayan önek kategorisiz");
    // Kasaya giden liste: mağaza kalemleri dökümün ürünleriyle
    const m = await menu.loadPosMenuContent(db, "kisumu", new Date());
    assert.equal(m.items.length, 5);
    // Elle kategori değiştirilen yeni ürün: aynı dosya yeniden yüklenince 0 işlem, kategori yerinde
    await db.update(U).set({ kategoriYolu: "Elle > Tabak", rev: sql`${U.rev} + 1` }).where(eq(U.id, tabak.id));
    const revOnce = await revler("kisumu");
    const ikinci = await onizle(kisi.ana, "kisumu", bayt, "madame_coco.xlsx");
    assert.deepEqual([ikinci.sayilar.yeni, ikinci.sayilar.guncel, ikinci.sayilar.degismeyen, ikinci.sayilar.hatali], [0, 0, 5, 1], "aynı dosya: 0 işlem");
    assert.ok(ikinci.oncekiUygulama, "aynı dosya daha önce uygulandı");
    await red(uygula(kisi.ana, "kisumu", ikinci), ice.ICE_UYGULANACAK_YOK);
    assert.deepEqual(await revler("kisumu"), revOnce);
    assert.equal((await urun(tabak.id)).kategoriYolu, "Elle > Tabak");
    // Hatalı satır dosyası dökümün özgün başlıklarıyla; düzeltilip yüklenince yine döküm, yalnız o satır
    const h = await ice.iceAktarmaDosyasi(kisi.ana, "kisumu", "hatalar", ikinci.aktarmaId, db);
    const hw = new ExcelJS.Workbook();
    await hw.xlsx.load(Buffer.from(h.bayt) as unknown as ArrayBuffer);
    const ws = hw.getWorksheet("Products")!;
    assert.deepEqual((ws.getRow(1).values as unknown[]).slice(1), ["Error", "Row", "BARKOD", "SKU", "Madde\nKodu", "Madde\nAçıklaması", "Renk\nAçıklaması", "Beden", "KASA", "ETİKET"]);
    ws.getCell("I2").value = "150";
    const duz = await onizle(kisi.ana, "kisumu", new Uint8Array((await hw.xlsx.writeBuffer()) as ArrayBuffer), "hatalar.xlsx");
    assert.deepEqual([duz.sayilar.satir, duz.sayilar.yeni, duz.sayilar.hatali], [1, 1, 0]);
    assert.ok(duz.dosyaNotlari.some((n) => n.kod === "dokum_tanindi"), "yine döküm");
    // Tam rapor iner
    const r = await ice.iceAktarmaDosyasi(kisi.ana, "kisumu", "rapor", u.aktarmaId, db);
    const rw = new ExcelJS.Workbook();
    await rw.xlsx.load(Buffer.from(r.bayt) as unknown as ArrayBuffer);
    assert.ok(rw.getWorksheet("Warnings")!.getCell("D2").value, "uyarı raporda");
    // Geri alma: havlu eski fiyatına, eklenenler arşive; sonradan elle değiştirilen tabak olduğu gibi kalır
    const { sonuc } = await geriAl(kisi.ana, "kisumu", u.aktarmaId);
    assert.deepEqual([sonuc.geriDonen, sonuc.arsivlenen, sonuc.atlanan], [1, 3, 1]);
    assert.deepEqual([(await urun(var_.id)).fiyat, (await urun(var_.id)).kategoriYolu], [250_00, "Elle > Secildi"]);
    assert.equal((await urun(tabak.id)).arsivlendiAt, null, "elle değişen tabak arşivlenmez");
  });

  test("21. Türkiye mağazası (Türkçe): döküm nitelikleri Renk ve Beden, kategori Türkçe, tutar TRY (dönüşüm yok)", async () => {
    await db.insert(s.branches).values({ id: "kadikoy", name: "Kadıköy", sortOrder: 11, ...MAGAZA, country: "TR", currency: "TRY", locale: "tr" });
    const on = await onizle(kisi.ana, "kadikoy", await dokum([[g1, "1KTERL0002", "Deneme Terlik", "001", "Lacivert", "40", dBarkod(11), 899.9, 449.95]]), "dokum.xlsx");
    assert.deepEqual([on.sayilar.yeni, on.sayilar.hatali], [1, 0]);
    await uygula(kisi.ana, "kadikoy", on);
    const t = await skuIle("kadikoy", "1KTERL000200140");
    assert.deepEqual(t.nitelikler, [
      { name: "Renk", value: "Lacivert" },
      { name: "Beden", value: "40" },
    ]);
    assert.deepEqual([t.fiyat, t.listeFiyati, t.kategoriYolu], [449_95, 899_90, "Giyim ve seyahat > Terlik"]);
  });

  test("22. İngilizce mağazada Türkçe seçmiş kişi: dökümün planı dil seçmemiş kişininkiyle aynı; boş şablonun nitelikleri şubenin dilinde", async () => {
    await db.insert(s.branches).values({ id: "machakos", name: "Machakos", sortOrder: 12, ...MAGAZA });
    const dil = async (locale: "tr" | null) => {
      await db.update(s.users).set({ locale }).where(eq(s.users.id, kisi.ana.id));
      kap = Object.assign(new Jar(), { values: jar.values });
    };
    const dokumOnizle = (bayt: Uint8Array) => onizle(kisi.ana, "machakos", bayt, "dokum.xlsx");
    const satir1 = [g1, "1KTERL0003", "Deneme Terlik", "001", "Lacivert", "40", dBarkod(21), 900, 450] as [Date, string, string, string, string, string, string, number, number];
    const satir2 = [g2, "1KHVLU0003", "Deneme Havlu", "015", "Krem", "50", dBarkod(22), 600, 300] as typeof satir1;
    try {
      await oturum(kisi.ana);
      // Boş şablon: başlıkların sözü kişinin, nitelik adı şubenin (doldurulup yüklenince ad kataloğa yazılır)
      await dil("tr");
      const sablon = await ice.iceAktarmaDosyasi(kisi.ana, "machakos", "katalog", null, db);
      assert.match(sablon.ad, /-urunler-/, "dosyanın yazıları kişinin dilinde");
      const sw = new ExcelJS.Workbook();
      await sw.xlsx.load(Buffer.from(sablon.bayt) as unknown as ArrayBuffer);
      const basliklar = (sw.getWorksheet("Ürünler")!.getRow(1).values as unknown[]).map(String);
      assert.deepEqual(basliklar.filter((x) => /^(Nitelik|Attribute)/.test(x)), ["Nitelik: Colour", "Nitelik: Size"]);

      await dil(null);
      await uygula(kisi.ana, "machakos", await dokumOnizle(await dokum([satir1])));
      const ikisi = await dokum([satir1, satir2]);
      const secimsiz = await dokumOnizle(ikisi);
      await dil("tr");
      const turkce = await dokumOnizle(ikisi);
      assert.deepEqual([turkce.sayilar.yeni, turkce.sayilar.guncel, turkce.sayilar.degismeyen], [1, 0, 1], "katalogdaki ürün değişmez");
      assert.equal(turkce.planOzeti, secimsiz.planOzeti);
      await uygula(kisi.ana, "machakos", turkce);
      const havlu = await skuIle("machakos", "1KHVLU000301550");
      assert.deepEqual(havlu.nitelikler, [
        { name: "Colour", value: "Krem" },
        { name: "Size", value: "50" },
      ]);
      assert.ok(havlu.kategoriYolu && !/[çğıöşüÇĞİÖŞÜ]|Banyo|Havlu/.test(havlu.kategoriYolu), `kategori İngilizce: ${havlu.kategoriYolu}`);
    } finally {
      await dil(null);
      kap = jar;
      jar.values.clear();
    }
  });

  test("23. geri alınan aktarmanın arşivdeki kopyası: aynı dosya barkodu satıştaki ürüne geçirir; geri alma ikisini de döndürür; kasaya kod tek üründe gider", async () => {
    await db.insert(s.branches).values({ id: "narok", name: "Narok", sortOrder: 13, ...MAGAZA });
    const barkod = ean("400000000901");
    const [asil] = await db.insert(U).values({ branchId: "narok", ad: "Deneme Havlu", sku: "9XTST0001015.", fiyat: 1_000_00, olusturanId: kisi.ana.id }).returning({ id: U.id });
    // Eski sürümün bıraktığı hal: noktasız kod ikinci ürün olarak açıldı, aktarma geri alınınca barkoduyla arşive kalktı
    const eskiDosya = await onizle(kisi.ana, "narok", await kitap(["SKU", "Barcode", "Name", "Price (KES)"], [["9XGECICI", barkod, "Deneme Havlu", 1200]]), "eski.xlsx");
    const eski = await uygula(kisi.ana, "narok", eskiDosya);
    const kopyaId = (await skuIle("narok", "9XGECICI")).id;
    await db.update(U).set({ sku: "9XTST0001015" }).where(eq(U.id, kopyaId));
    await geriAl(kisi.ana, "narok", eski.aktarmaId);
    const kopyaOnce = await urun(kopyaId);
    assert.deepEqual([!!kopyaOnce.arsivlendiAt, kopyaOnce.barkod, kopyaOnce.sku], [true, barkod, "9XTST0001015"]);

    const dosya = await kitap(["SKU", "Barcode", "Name", "Price (KES)"], [["9XTST0001015", barkod, "Deneme Havlu", 1200], ["9XTST0002015", ean("400000000903"), "Deneme Kupa", 300]]);
    const on = await onizle(kisi.ana, "narok", dosya);
    assert.deepEqual([on.sayilar.yeni, on.sayilar.guncel, on.sayilar.arsivden, on.sayilar.hatali], [1, 1, 0, 0]);
    assert.deepEqual(on.uyarilar.map((x) => [x.satir, x.kod]), [[2, "barkod_devralindi"]]);
    // Önizlemeden sonra kopya değişirse hiçbir şey yazılmaz
    await db.update(U).set({ rev: sql`${U.rev} + 1` }).where(eq(U.id, kopyaId));
    await red(uygula(kisi.ana, "narok", on), ice.ICE_DEGISTI);
    await db.update(U).set({ rev: sql`${U.rev} - 1` }).where(eq(U.id, kopyaId));

    const u = await uygula(kisi.ana, "narok", on);
    assert.deepEqual([u.sayilar.yeni, u.sayilar.guncel], [1, 1]);
    const [a1, k1] = [await urun(asil.id), await urun(kopyaId)];
    assert.deepEqual([a1.barkod, a1.sku, a1.fiyat, a1.arsivlendiAt], [barkod, "9XTST0001015.", 1_200_00, null]);
    assert.deepEqual({ ...k1, rev: 0, updatedAt: null, guncelleyenId: null }, { ...kopyaOnce, barkod: null, rev: 0, updatedAt: null, guncelleyenId: null }, "kopya yalnız barkodunu bırakır, arşivde kalır");
    assert.equal(k1.rev, kopyaOnce.rev + 1);
    const kayit = new Map((await db.select().from(K).where(eq(K.aktarmaId, u.aktarmaId))).map((r) => [r.urunId, r]));
    assert.deepEqual([kayit.get(kopyaId)?.islem, kayit.get(kopyaId)?.once, kayit.get(kopyaId)?.sonra, kayit.get(kopyaId)?.revSonra], ["guncellendi", { barkod }, { barkod: null }, k1.rev]);
    const gecmis = await db.select({ urunId: G.urunId, tur: G.tur }).from(G).where(sql`(${G.degisim}->>'aktarim')::int = ${u.aktarmaId}`);
    assert.deepEqual(gecmis.filter((x) => x.urunId === kopyaId).map((x) => x.tur), ["guncellendi"], "kopyanın geçmişinde de");
    const { geriArsivlenenOku } = await import("../src/server/perakende/geri-arsivlenen");
    assert.deepEqual([...(await geriArsivlenenOku(db, "narok"))], [kopyaId], "barkodsuz kopyanın stok kodu da ürünü tanıtmaz");
    // Kasaya: barkod yalnız satıştaki üründe
    const kasa = (await menu.loadPosMenuContent(db, "narok", new Date())).items.filter((x) => JSON.stringify(x).includes(barkod));
    assert.deepEqual(kasa.map((x) => x.name), ["Deneme Havlu"]);
    assert.equal(kasa[0].onMenu, true);
    // Aynı dosya: 0 işlem
    const ikinci = await onizle(kisi.ana, "narok", dosya);
    assert.deepEqual([ikinci.sayilar.degismeyen, ikinci.sayilar.guncel, ikinci.sayilar.hatali], [2, 0, 0]);

    // Geri alma: ikisi de eski halinde, kopya arşivde; dosya yeniden yüklenince yine çalışır
    const g = await geriAl(kisi.ana, "narok", u.aktarmaId);
    assert.deepEqual([g.onizleme.geriDonen, g.onizleme.arsivlenen, g.onizleme.atlanan], [1, 1, { degisti: 0, cakisma: 0, stok: 0 }]);
    const [a2, k2] = [await urun(asil.id), await urun(kopyaId)];
    assert.deepEqual([a2.barkod, a2.fiyat, a2.arsivlendiAt], [null, 1_000_00, null]);
    assert.deepEqual({ ...k2, rev: 0, updatedAt: null, guncelleyenId: null }, { ...kopyaOnce, rev: 0, updatedAt: null, guncelleyenId: null });
    const ucuncu = await onizle(kisi.ana, "narok", dosya);
    assert.deepEqual([ucuncu.sayilar.guncel, ucuncu.sayilar.arsivden, ucuncu.sayilar.hatali], [1, 1, 0], "kopya hâlâ geri alınan aktarmanın kopyası");

    // Satıştaki ürün aktarmadan sonra elle değiştiyse barkod onda kalır, kopya da olduğu gibi
    const u3 = await uygula(kisi.ana, "narok", ucuncu);
    await k.urunGuncelle(kisi.ana, "narok", asil.id, { ad: "Deneme Havlu Elle" }, db);
    const g3 = await geriAl(kisi.ana, "narok", u3.aktarmaId);
    assert.deepEqual([g3.onizleme.geriDonen, g3.onizleme.atlanan.degisti, g3.onizleme.atlananlar], [0, 1, [{ ad: "Deneme Havlu Elle", neden: "degisti" }]]);
    assert.deepEqual([(await urun(asil.id)).barkod, (await urun(kopyaId)).barkod], [barkod, null]);
    assert.deepEqual([...(await geriArsivlenenOku(db, "narok"))].includes(kopyaId), true);
  });

  test("24. indirilen katalog: noktası atılınca bilimsel gösterime benzeyen stok kodu yeniden yüklenince 0 işlem", async () => {
    await db.insert(s.branches).values({ id: "kericho", name: "Kericho", sortOrder: 14, ...MAGAZA });
    await uygula(kisi.ana, "kericho", await onizle(kisi.ana, "kericho", await kitap(["SKU", "Barcode", "Name", "Price (KES)"], [["9E0001015.", ean("400000000911"), "Deneme Tabak", 300], ["9E0001016.", null, "Deneme Kase", 300]])));
    assert.ok(await skuIle("kericho", "9E0001015"), "noktasız yazılır");
    const indirilen = await ice.iceAktarmaDosyasi(kisi.ana, "kericho", "katalog", null, db);
    const on = await onizle(kisi.ana, "kericho", indirilen.bayt);
    assert.deepEqual([on.sayilar.satir, on.sayilar.degismeyen, on.sayilar.hatali, on.sayilar.guncel], [2, 2, 0, 0]);
    // Katalogda olmayan kod hâlâ durur: tablo programı kısaltmış olabilir
    const baska = await onizle(kisi.ana, "kericho", await kitap(["SKU", "Name", "Price (KES)"], [["9E0001017", "Deneme Kasik", 300]]));
    assert.deepEqual(baska.hatalar.map((h) => h.kod), ["bilimsel_gosterim"]);
  });

  test("25. geri alma: ikizi aktarmadan önce de satışta olan ya da arşivde duran ürün eski koduna döner; ikiz aktarmadan sonra çıktıysa atlanır", async () => {
    await db.insert(s.branches).values({ id: "embu", name: "Embu", sortOrder: 15, ...MAGAZA });
    const b = (n: number) => ean(`40000000092${n}`);
    const upc = "036000291452";
    const kur = (ad: string, o: { sku?: string; barkod?: string; arsiv?: boolean }) =>
      db.insert(U).values({ branchId: "embu", ad, sku: o.sku ?? null, barkod: o.barkod ?? null, fiyat: 1_000_00, olusturanId: kisi.ana.id, arsivlendiAt: o.arsiv ? new Date() : null }).returning({ id: U.id }).then((r) => r[0].id);
    const P = [await kur("Eski ikizli", { sku: "9XTST001.", barkod: b(1) }), await kur("Arşiv ikizli", { sku: "9XTST002.", barkod: b(2) }), await kur("Yeni ikizli", { sku: "9XTST003.", barkod: b(3) }), await kur("Sonradan açılan", { sku: "9XTST004.", barkod: b(4) }), await kur("Kodu sonradan değişen", { sku: "9XTST005.", barkod: b(5) }), await kur("Barkodlu", { sku: "9XTST006", barkod: upc })];
    await kur("Eski ikiz", { sku: "9XTST001" });
    await kur("Arşivdeki ikiz", { sku: "9XTST002", arsiv: true });
    const acilan = await kur("Arşivden açılan ikiz", { sku: "9XTST004", arsiv: true });
    const degisen = await kur("Kodu değişen ikiz", { sku: "9XTST0050" });

    const satirlar = P.slice(0, 5).map((_, i) => [`9XTST10${i}`, b(i + 1)]);
    const on = await onizle(kisi.ana, "embu", await kitap(["SKU", "Barcode"], [...satirlar, ["9XTST006", b(6)]]));
    assert.deepEqual([on.sayilar.guncel, on.sayilar.hatali], [6, 0]);
    const u = await uygula(kisi.ana, "embu", on);
    // Aktarmadan sonra: üç ikiz çıkar, bir barkodun 13 haneli yazımı başka ürüne girer
    await k.urunOlustur(kisi.ana, "embu", { ad: "Yeni ikiz", sku: "9XTST003", fiyat: 100_00 }, db);
    await k.urunArsivle(kisi.ana, "embu", acilan, false, db);
    await k.urunGuncelle(kisi.ana, "embu", degisen, { sku: "9XTST005" }, db);
    await k.urunOlustur(kisi.ana, "embu", { ad: "Barkodun ikizi", barkod: `0${upc}`, fiyat: 100_00 }, db);

    const g = await geriAl(kisi.ana, "embu", u.aktarmaId);
    assert.deepEqual(g.onizleme.atlananlar.map((x) => [x.ad, x.neden]), [["Yeni ikizli", "cakisma"], ["Sonradan açılan", "cakisma"], ["Kodu sonradan değişen", "cakisma"], ["Barkodlu", "cakisma"]]);
    assert.deepEqual([g.onizleme.geriDonen, g.onizleme.atlanan], [2, { degisti: 0, cakisma: 4, stok: 0 }]);
    const sonra = await Promise.all(P.map(urun));
    assert.deepEqual(sonra.map((x) => x.sku), ["9XTST001.", "9XTST002.", "9XTST102", "9XTST103", "9XTST104", "9XTST006"]);
    assert.equal(sonra[5].barkod, b(6));
  });

  test("25b. geri alma: eski denk barkodlu çiftin arşivden dönen ürünü yeniden arşive kalkıyorsa satıştaki ürün çakışma sayılmaz", async () => {
    await db.insert(s.branches).values({ id: "kitui", name: "Kitui", sortOrder: 17, ...MAGAZA });
    const upc = "036000291452";
    const [once, yeni] = [ean("400000000931"), ean("400000000932")];
    const ilk = await uygula(kisi.ana, "kitui", await onizle(kisi.ana, "kitui", await kitap(["SKU", "Barcode", "Name", "Price (KES)"], [["9XTST202", once, "Arşivdeki eş", 300]])));
    await geriAl(kisi.ana, "kitui", ilk.aktarmaId);
    // Denk biçimler tekil sayılmadan önce kaydedilmiş çift
    const [es] = await db.update(U).set({ barkod: `0${upc}` }).where(and(eq(U.branchId, "kitui"), eq(U.sku, "9XTST202"))).returning({ id: U.id });
    const [asil] = await db.insert(U).values({ branchId: "kitui", ad: "Satıştaki", sku: "9XTST201", barkod: upc, fiyat: 1_000_00, olusturanId: kisi.ana.id }).returning({ id: U.id });
    const u = await uygula(kisi.ana, "kitui", await onizle(kisi.ana, "kitui", await kitap(["SKU", "Barcode"], [["9XTST201", yeni], ["9XTST202", null]])));
    assert.deepEqual([u.sayilar.guncel, u.sayilar.arsivden, u.sayilar.hatali], [1, 1, 0]);
    const g = await geriAl(kisi.ana, "kitui", u.aktarmaId);
    assert.deepEqual([g.onizleme.geriDonen, g.onizleme.arsivlenen, g.onizleme.atlanan, g.onizleme.atlananlar], [1, 1, { degisti: 0, cakisma: 0, stok: 0 }, []]);
    assert.deepEqual([(await urun(asil.id)).barkod, (await urun(es.id)).arsivlendiAt !== null], [upc, true]);
  });

  test("26. mağazanın kendi indirdiği katalog: kodların çoğu nokta ile biter, her satırda Panel no var; olduğu gibi de noktaları silinmiş de yüklenince 0 yeni, 0 değişen", async () => {
    await db.insert(s.branches).values({ id: "meru", name: "Meru", sortOrder: 16, ...MAGAZA });
    // 100 ürünün 97'sinin kodu noktalı; barkodların arasında tedarikçinin harfli kodu, kısa numara ve boş olan var
    const N = 100;
    const kodu = (i: number) => (i % 33 === 0 ? `9XTST${dort(i)}` : `9XTST${dort(i)}.`);
    const barkodu = (i: number) => (i % 20 === 7 ? null : i % 20 === 8 ? `K00${alti(i)}` : i === 9 ? "12345" : ean(`400001${alti(i)}`));
    await db.insert(U).values(
      Array.from({ length: N }, (_, j) => j + 1).map((i) => ({
        branchId: "meru",
        ad: `Deneme Havlu ${Math.ceil(i / 2)}`,
        sku: kodu(i),
        barkod: barkodu(i),
        grupKodu: i % 3 ? `9XTST${dort(Math.ceil(i / 2))}` : null,
        nitelikler: i % 4 ? [{ name: "Colour", value: i % 2 ? "Blue" : "White" }] : [],
        kategoriYolu: i % 10 ? "Bath > Towels" : null,
        fiyat: (500 + i) * 100,
        listeFiyati: i % 5 ? null : (900 + i) * 100,
        alisMaliyeti: i % 6 ? null : 250_00,
        olusturanId: kisi.ana.id,
      })),
    );
    // Aynı kodun noktasız yazımı ayrı bir üründe: iki satır da kendi ürününde kalır. Arşivdeki ürün dosyaya girmez
    await db.insert(U).values([
      { branchId: "meru", ad: "Deneme ikiz", sku: "9XTST0001", fiyat: 100_00, olusturanId: kisi.ana.id },
      { branchId: "meru", ad: "Deneme arşiv", sku: "9XTST9999.", fiyat: 100_00, olusturanId: kisi.ana.id, arsivlendiAt: new Date() },
    ]);
    const once = await revler("meru");
    const bekle = async (kim: Kisi, bayt: Uint8Array, ne: string) => {
      const on = await onizle(kim, "meru", bayt);
      assert.deepEqual(
        [on.sayilar.satir, on.sayilar.degismeyen, on.sayilar.yeni, on.sayilar.guncel, on.sayilar.arsivden, on.sayilar.hatali, on.sayilar.dosyadaOlmayan],
        [N + 1, N + 1, 0, 0, 0, 0, 0],
        ne,
      );
      assert.deepEqual(on.hatalar, [], ne);
      assert.equal(on.dosyaNotlari.find((n) => n.kod === "nokta_kayitli")?.param?.sayi, 97, `${ne}: kayıtlı kodu noktalı ürün sayısı`);
    };
    const { bayt } = await ice.iceAktarmaDosyasi(kisi.ana, "meru", "katalog", null, db);
    const t = await xlsxOku(bayt);
    assert.ok(!("hata" in t), "dosya okunur");
    const [no, sku] = [t.basliklar.indexOf("Panel ID"), t.basliklar.findIndex((x) => x.startsWith("SKU"))];
    assert.ok(no >= 0 && sku >= 0);
    assert.ok(t.satirlar.every(([, h]) => h[no]), "her satırda Panel no");
    assert.equal(t.satirlar.filter(([, h]) => String(h[sku]).endsWith(".")).length, 97, "indirilen dosya kodu kayıtlı yazımıyla taşır");
    await bekle(kisi.ana, bayt, "olduğu gibi");
    const noktasiz = t.satirlar.map(([, h]) => h.map((x, i) => (i === sku ? String(x).replace(/\.$/, "") : x && typeof x === "object" && "n" in x ? x.n : x)));
    await bekle(kisi.ana, await kitap(t.basliklar, noktasiz), "noktaları silinmiş");
    assert.deepEqual(await revler("meru"), once, "önizleme yazmaz");
  });

  test("18. kafe: Tuzla ve Marina'nın ürün, fiyat ve işlem geçmişi sayıları ile kasaya giden menüleri aynı", async () => {
    const o = kafeOnce as Awaited<ReturnType<typeof kafe>>;
    assert.ok(o.tuzlaMenu.items.length > 0, "Tuzla'nın menüsünde kalem var (karşılaştırma boş değil)");
    assert.deepEqual(await kafe(), kafeOnce);
    assert.equal((await db.select().from(A).where(inArray(A.branchId, ["tuzla", "marina"]))).length, 0, "kafede aktarma yok");
  });
});
