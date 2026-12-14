// Menü ucunda mağaza kalemi (KP-22; docs/ASILPOS.md › Kasanın menü ucu › Mağaza kalemi), gerçek Postgres'te, uçların
// kendisiyle (imzalı route.GET → servePosMenu):
// - kafe şubesi (Tuzla): yanıt bugünkü gibi, `r` biçimli `after` 400 (yanlış şube 409'undan ve hız sınırından önce: hız
//   hakkı tüketilmez, içerik okunmaz), rakamlı `after` geçer; menü sorusu süresince perakende_ tablolarına hiç sorgu gitmez
//   (sorgu günlüğü);
// - Kenya mağazası (Nairobi, kip panel): katalogdaki ürün `r<id>` kalemi olarak iner (KDV ve vergi kodu, kategori, mağaza
//   alanları); veri katmanının her yazım yolu (oluşturma, düzenleme, arşiv ve geri alma, toplu fiyat, içe aktarma ve geri
//   alması) aynı işlemde şubenin işaretini oynatır, değişmeyen yazım oynatmaz; arşivlenen ürün `onMenu: false`, arşivden
//   dönen `true`; kendini onarma uyarısı hiç düşmez (hiçbir yol işareti unutmadı);
// - Kenya mağazası (Mombasa): 3.500 ürün iki sayfada eksiksiz (2.000 + 1.500), `nextAfter` rakam, `after=r<n>` de aynı
//   sayfayı verir; alış maliyeti hiçbir yanıtta yok;
// - Türkiye mağazası (TRY, kip panel): oran seçilmemişken tahmin edilmez: kendi oranı olmayan ürün kasaya gitmez, günlüğe
//   `kdv_yok` düşer; `r` biçimli `after` mağazada geçer. Mağaza %20 seçince (sahibin kararı, 14 Aralık 2026) yalnız onun
//   işareti oynar, kodsuz ürün `kdv: 20` ile, kendi oranı olan kendi oranıyla iner, `taxCode` hiç gitmez; aynı seçim
//   yazılmaz; Tuzla ve Marina'nın yanıtı ve ETag'i bayt bayt aynı, onların sorusu ayarı okumaz. Yazımın yetkisi: yönetici ve
//   mağazanın müdürü; başka şubenin müdürü, personel ve kafe şubesi reddedilir.
// Tuzla ve Marina'nın menü ve bağlantı yanıtının bayt bayt aynılığı tests/perakende-katalog-sabit-db.test.ts'te.
//
// PERAKENDE_KASA_MENU_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/perakende-kasa-menu-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, desc, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { SIGNATURE_HEADER, signedHeaders, TIMESTAMP_HEADER } from "../src/lib/karaoke/signature";
import type { PosMenuContent, PosMenuItem } from "../src/lib/menu/pos-menu";
import { perakendeKategoriAnahtari } from "../src/lib/perakende/kasa-menu";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.PERAKENDE_KASA_MENU_TEST_DATABASE_URL;
const DB_NAME = `lm_perakende_kasa_menu_${process.pid}`;
const MENU = "https://ladmin.ornek.invalid/api/panel/pos/menu";
// Uydurma anahtarlar; gerçek değil
const ANAHTAR: Record<string, string> = {
  tuzla: "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh",
  nairobi: "nairobi-kasasi-uydurma-anahtar-0123456789-abcde",
  magaza: "magaza-kasasi-uydurma-anahtar-0123456789-abcdefg",
  mombasa: "mombasa-kasasi-uydurma-anahtar-0123456789-abcde",
};
/** Marina'nın kasası: yalnız mağazanın KDV testinde bağlanır (öbür testler Marina'yı kasasız bilir); uydurma */
const MARINA_ANAHTARI = "marina-kasasi-uydurma-anahtar-0123456789-abcdef";
/** 3.500 ürünün alış maliyeti (yanıtta aranır) */
const MALIYET = 987_651;

type Govde = Record<string, unknown> & { items: PosMenuItem[]; categories: PosMenuContent["categories"]; isaret: string; complete: boolean; nextAfter?: string };

describe("menü ucunda mağaza kalemi: veritabanında", { skip: !SERVER_URL && "PERAKENDE_KASA_MENU_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let menuRoute: typeof import("../src/app/api/panel/pos/menu/route");
  let menu: typeof import("../src/server/asilpos/menu");
  let k: typeof import("../src/server/perakende/katalog");
  let ice: typeof import("../src/server/perakende/ice-aktarma");
  let kisi: import("../src/server/perakende/katalog").KatalogKisisi;
  /** Yanıttan sonraya bırakılan işler (`after`) */
  const afters: (() => unknown)[] = [];
  /** Uçların ve veri katmanının uyarı satırları */
  const uyarilar: string[] = [];
  /** Sorgu günlüğü (günlüklü bağlantı açıkken) */
  const gunluk: string[] = [];
  let gunlukluIstemci: postgres.Sql;
  let gunlukluDb: DB;
  const globalDb = globalThis as unknown as { __lafDb?: DB };

  /** İmzalı GET; yanıttan sonra `after` işleri koşulur. `gunlukle`: istek süresince günlüklü bağlantı */
  const sor = async (sube: string, sorgu: Record<string, string> = {}, o: { etag?: string; gunlukle?: boolean } = {}) => {
    const u = new URL(MENU);
    for (const [kk, v] of Object.entries({ sube, ...sorgu })) u.searchParams.set(kk, v);
    const headers: Record<string, string> = signedHeaders(sube === "marina" ? MARINA_ANAHTARI : ANAHTAR[sube], "GET", u, "", Date.now());
    if (o.etag) headers["if-none-match"] = o.etag;
    menu.posMenuLimiter.reset();
    const sakli = { info: console.info, warn: console.warn, asil: globalDb.__lafDb };
    console.info = () => {};
    console.warn = (...a: unknown[]) => void uyarilar.push(a.map(String).join(" "));
    if (o.gunlukle) globalDb.__lafDb = gunlukluDb;
    let res: Response;
    try {
      res = await menuRoute.GET(new Request(u.href, { headers }) as unknown as NextRequest);
    } finally {
      console.info = sakli.info;
      console.warn = sakli.warn;
      globalDb.__lafDb = sakli.asil;
    }
    const text = await res.text();
    for (const fn of afters.splice(0)) await fn();
    return { status: res.status, etag: res.headers.get("etag"), text, body: (text ? JSON.parse(text) : null) as Govde | null };
  };
  /** Şubenin yazım sayacı */
  const sayac = async (sube: string) =>
    Number(((await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, `pos_menu:${sube}`)))[0]?.value as { n?: number } | undefined)?.n ?? 0);
  /** Uyarıları susturarak çalıştırır (veri katmanının ve taşıyıcının uyarıları da toplanır) */
  const sessiz = async <T>(fn: () => Promise<T>): Promise<T> => {
    const w = console.warn;
    console.warn = (...a: unknown[]) => void uyarilar.push(a.map(String).join(" "));
    try {
      return await fn();
    } finally {
      console.warn = w;
    }
  };
  const kalem = (g: Govde, id: number) => g.items.find((i) => i.id === `r${id}`);

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "perakende-kasa-menu-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    for (const kk of ["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET", "ASILPOS_SITE_URL", "ASILPOS_SITE_SECRET", "ASILPOS_UZAKTAN_PANEL_SECRET"]) delete process.env[kk];
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => ({ get: () => undefined, set: () => {} }), headers: async () => new Headers() });
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: (fn: () => unknown) => void afters.push(fn) });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b, active: true }))).onConflictDoNothing();
    const magaza = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, businessType: "perakende" as const, sector: "ev_yasam", features: [] as string[] };
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, country: "KE", currency: "KES", locale: "en" as const, ...magaza },
      { id: "magaza", name: "Mağaza", sortOrder: 5, country: "TR", currency: "TRY", locale: "tr" as const, ...magaza },
      { id: "mombasa", name: "Mombasa", sortOrder: 6, country: "KE", currency: "KES", locale: "en" as const, ...magaza },
    ]);
    const [u] = await db.insert(s.users).values({ name: "Ali", email: "ali@ornek.com", role: "admin", branchId: null, passwordHash: "x" }).returning({ id: s.users.id });
    kisi = { id: u.id, name: "Ali", role: "admin", branchId: null };
    menuRoute = await import("../src/app/api/panel/pos/menu/route");
    menu = await import("../src/server/asilpos/menu");
    k = await import("../src/server/perakende/katalog");
    ice = await import("../src/server/perakende/ice-aktarma");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [id, key] of Object.entries(ANAHTAR)) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret: key }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
    for (const id of Object.keys(ANAHTAR)) await db.transaction((tx) => menu.writeMenuKaynagi(tx, id, "panel", "test"));
    // Sorgu günlüklü ikinci bağlantı (aynı veritabanı)
    gunlukluIstemci = postgres(url.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_b, sorgu) => void gunluk.push(sorgu) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
  });

  after(async () => {
    await gunlukluIstemci?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  test("kafe şubesi: yanıt bugünkü gibi; r biçimli after 400, rakamlı geçer; perakende tablosu okunmaz (sorgu günlüğü)", async () => {
    // Nairobi'nin kataloğu doluyken (kafe dalının okuması değişmesin)
    await sessiz(() => k.urunOlustur(kisi, "nairobi", { ad: "Sabit Towel", fiyat: 500_00, kategoriYolu: "Bathroom" }, db));
    gunluk.length = 0;
    const r = await sor("tuzla", {}, { gunlukle: true });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body!.kaynak, r.body!.complete, r.body!.items, r.body!.categories], ["panel", true, [], []]);
    assert.equal("nextAfter" in r.body!, false);
    const bozuk = await sor("tuzla", { after: "r5" }, { gunlukle: true });
    assert.deepEqual([bozuk.status, bozuk.body], [400, { error: "invalid", field: "after" }]);
    // r biçimli after kafe şubesinde 409 ve 429'dan önce 400: hız hakkı tüketilmez, içerik okunmaz
    const imzali = (sorgu: Record<string, string>) => {
      const u = new URL(MENU);
      for (const [kk, v] of Object.entries(sorgu)) u.searchParams.set(kk, v);
      const h = signedHeaders(ANAHTAR.tuzla, "GET", u, "", Date.now());
      return { secret: ANAHTAR.tuzla, branchId: "tuzla", url: u, timestamp: h[TIMESTAMP_HEADER], signature: h[SIGNATURE_HEADER] };
    };
    let hiz = 0;
    let okuma = 0;
    const deps = {
      db,
      limiter: { hit: () => (hiz++, true) },
      load: async () => {
        okuma++;
        return { categories: [], items: [] };
      },
    };
    const yanlisSube = await menu.servePosMenu(imzali({ sube: "marina", after: "r5" }), deps);
    assert.deepEqual([yanlisSube.status, yanlisSube.body], [400, { error: "invalid", field: "after" }], "yanlış şube 409'undan önce 400");
    const dogruSube = await menu.servePosMenu(imzali({ sube: "tuzla", after: "r5" }), deps);
    assert.deepEqual([dogruSube.status, dogruSube.body], [400, { error: "invalid", field: "after" }]);
    assert.deepEqual([hiz, okuma], [0, 0], "r biçimli after kafe şubesinin hız hakkını tüketmez, içeriği okumaz");
    // Aynı istek rakamlı after ile bugünkü sırayı izler: yanlış şube 409, doğru şube hız sayılır ve içerik okunur
    assert.equal((await menu.servePosMenu(imzali({ sube: "marina", after: "5" }), deps)).status, 409);
    assert.equal((await menu.servePosMenu(imzali({ sube: "tuzla", after: "5" }), deps)).status, 200);
    assert.deepEqual([hiz, okuma], [1, 1]);
    assert.equal((await sor("tuzla", { after: "5" }, { gunlukle: true })).status, 200);
    assert.ok(gunluk.length > 0, "sorgu günlüğü boş: günlüklü bağlantı kullanılmadı");
    assert.ok(gunluk.some((q) => /"branches"/.test(q)), "günlükte şubenin iş türü okuması yok");
    assert.deepEqual(gunluk.filter((q) => /perakende_/i.test(q)), [], "kafe dalında perakende tablosu okundu");
    // Mağazanın sorusu kataloğu okur (günlüğün çalıştığını da gösterir)
    gunluk.length = 0;
    assert.equal((await sor("nairobi", {}, { gunlukle: true })).status, 200);
    assert.ok(gunluk.some((q) => /"perakende_urunler"/.test(q)), "mağazanın sorusu kataloğu okumadı");
    assert.ok(!gunluk.some((q) => /alis_maliyeti/.test(q)), "alış maliyeti sorguya girmez");
  });

  test("Kenya mağazası: ürün r<id> kalemi; her yazım yolu işareti aynı işlemde oynatır; arşiv onMenu false, dönüş true", async () => {
    uyarilar.length = 0;
    let n = await sayac("nairobi");
    const oynadi = async (ne: string, beklenen = 1) => {
      const yeni = await sayac("nairobi");
      assert.equal(yeni - n, beklenen, `${ne}: sayaç ${n} → ${yeni}`);
      n = yeni;
    };
    // Oluşturma
    const bej = (
      await sessiz(() =>
        k.urunOlustur(
          kisi,
          "nairobi",
          {
            ad: "Duvet Cover Set",
            barkod: "8680000000013",
            sku: "mc-dcs-bej-200",
            grupKodu: "mc-dcs",
            nitelikler: [
              { name: "Colour", value: "Beige" },
              { name: "Size", value: "200x220" },
            ],
            kategoriYolu: "Bedroom > Bed Linen > Duvet Covers",
            satisBirimi: "takim",
            fiyat: 1_990_00,
            listeFiyati: 2_840_00,
            vergiKodu: "C",
            alisMaliyeti: MALIYET,
          },
          db,
        ),
      )
    ).urun;
    await oynadi("oluşturma");
    let r = await sor("nairobi");
    assert.equal(r.status, 200);
    assert.equal(r.body!.isaret.split(".")[0], String(n), "yanıtın işareti sayacın kendisi");
    assert.deepEqual(kalem(r.body!, bej.id), {
      id: `r${bej.id}`,
      rev: 1,
      name: "Duvet Cover Set",
      category: perakendeKategoriAnahtari("Bedroom > Bed Linen > Duvet Covers"),
      kdv: 0,
      priceMinor: 1_990_00,
      priceMinorL: 0,
      onMenu: true,
      sort: 0,
      image: null,
      siteMenuId: null,
      updatedAt: bej.guncellendi,
      barcode: "8680000000013",
      sku: "MC-DCS-BEJ-200",
      grup: "MC-DCS",
      nitelikler: [
        { name: "Colour", value: "Beige" },
        { name: "Size", value: "200x220" },
      ],
      birim: "takim",
      taxCode: "C",
      listPriceMinor: 2_840_00,
    });
    assert.ok(r.body!.categories.some((c) => c.key === perakendeKategoriAnahtari("Bedroom > Bed Linen > Duvet Covers") && c.name === "Bedroom > Bed Linen > Duvet Covers"));
    assert.doesNotMatch(r.text, new RegExp(`alis|maliyet|cost|${MALIYET}`, "i"), "alış maliyeti yanıtta yok");
    const ilkEtag = r.etag!;
    assert.equal((await sor("nairobi", {}, { etag: ilkEtag })).status, 304, "işaret aynıyken 304");

    // Düzenleme: değişiklik yoksa işaret oynamaz; fiyat değişince oynar, fiyat ve rev kasaya iner
    await sessiz(() => k.urunGuncelle(kisi, "nairobi", bej.id, { fiyat: 1_990_00 }, db));
    await oynadi("değişmeyen düzenleme", 0);
    await sessiz(() => k.urunGuncelle(kisi, "nairobi", bej.id, { fiyat: 2_100_00 }, db));
    await oynadi("fiyat");
    r = await sor("nairobi", {}, { etag: ilkEtag });
    assert.equal(r.status, 200, "fiyat değişince eski işaretle 304 değil");
    assert.deepEqual([kalem(r.body!, bej.id)!.priceMinor, kalem(r.body!, bej.id)!.rev], [2_100_00, 2]);

    // Arşiv: onMenu false; zaten arşivdeyse yazım ve işaret yok; arşivden dönüş true
    await sessiz(() => k.urunArsivle(kisi, "nairobi", bej.id, true, db));
    await oynadi("arşiv");
    r = await sor("nairobi");
    assert.equal(kalem(r.body!, bej.id)!.onMenu, false, "arşivdeki ürün onMenu false ile iner");
    await sessiz(() => k.urunArsivle(kisi, "nairobi", bej.id, true, db));
    await oynadi("zaten arşivde", 0);
    await sessiz(() => k.urunArsivle(kisi, "nairobi", bej.id, false, db));
    await oynadi("arşivden alma");
    r = await sor("nairobi");
    assert.equal(kalem(r.body!, bej.id)!.onMenu, true, "arşivden dönen yeniden true");
    // Satış dışı: onMenu false
    await sessiz(() => k.urunGuncelle(kisi, "nairobi", bej.id, { aktif: false }, db));
    await oynadi("satış dışı");
    assert.equal(kalem((await sor("nairobi")).body!, bej.id)!.onMenu, false);
    await sessiz(() => k.urunGuncelle(kisi, "nairobi", bej.id, { aktif: true }, db));
    await oynadi("satışa dönüş");

    // Toplu fiyat (%10 artış): tek işlemde bir kez; değişmeyen ürün yoksa işaret yok
    const on = await sessiz(() => k.topluOnizle(kisi, "nairobi", { ids: [bej.id] }, { tur: "yuzde", yuzde: 10 }, db));
    assert.equal(on.degisecek, 1);
    await sessiz(() => k.topluUygula(kisi, "nairobi", { tur: "yuzde", yuzde: 10 }, on.hedef, db));
    await oynadi("toplu fiyat");
    r = await sor("nairobi");
    assert.equal(kalem(r.body!, bej.id)!.priceMinor, 2_310_00);
    // Aynı hedef yeniden: rev değişti, ürün atlanır, yazım ve işaret yok
    await sessiz(() => k.topluUygula(kisi, "nairobi", { tur: "yuzde", yuzde: 10 }, on.hedef, db));
    await oynadi("atlanan toplu", 0);

    // İçe aktarma: uygulama ve geri alma işareti oynatır; geri almayla arşivlenen ürün onMenu false
    const csv = new Uint8Array(Buffer.from("SKU;Name;Price (KES);Category\nQ-1;Quilt;4000;Bedroom > Quilts\n", "utf8"));
    const io = await sessiz(() => ice.iceAktarmaOnizle(kisi, "nairobi", { ad: "urunler.csv", bayt: csv }, db));
    assert.ok(io.tur === "onizleme", `önizleme: ${JSON.stringify(io).slice(0, 300)}`);
    const uy = await sessiz(() => ice.iceAktarmaUygula(kisi, "nairobi", io.aktarmaId, io.planOzeti, db));
    await oynadi("içe aktarma");
    const [quilt] = await db.select().from(s.perakendeUrunler).where(eq(s.perakendeUrunler.sku, "Q-1"));
    r = await sor("nairobi");
    assert.deepEqual(
      [kalem(r.body!, quilt.id)?.priceMinor, kalem(r.body!, quilt.id)?.onMenu, kalem(r.body!, quilt.id)?.kdv, kalem(r.body!, quilt.id)?.taxCode],
      [4_000_00, true, 16, "B"],
      "içe aktarılan ürün kasaya iner (vergi kodu boş: varsayılan B)",
    );
    const go = await sessiz(() => ice.iceAktarmaGeriAlOnizle(kisi, "nairobi", uy.aktarmaId, db));
    await sessiz(() => ice.iceAktarmaGeriAl(kisi, "nairobi", uy.aktarmaId, go.planOzeti, db));
    await oynadi("içe aktarmanın geri alması");
    assert.equal(kalem((await sor("nairobi")).body!, quilt.id)!.onMenu, false, "geri almayla arşivlenen ürün onMenu false");

    // Hiçbir yazım yolu işareti unutmadı: kendini onarma uyarısı yok
    assert.deepEqual(
      uyarilar.filter((w) => /işaret oynamadan/.test(w)),
      [],
    );
    // Kafe şubelerinin sayacı mağazanın yazımlarından etkilenmez
    assert.equal(await sayac("marina"), 0);
  });

  test("Kenya mağazası: 3.500 ürün iki sayfada eksiksiz; nextAfter rakam, after=r<n> aynı; maliyet yok", async () => {
    const satirlar = Array.from({ length: 3500 }, (_, i) => ({
      branchId: "mombasa",
      ad: `Duvet ${i + 1}`,
      barkod: `869${String(i + 1).padStart(10, "0")}`,
      sku: `DV-${i + 1}`,
      kategoriYolu: i % 2 ? "Bedroom > Duvet" : "Bathroom > Towel",
      fiyat: 1_000_00 + i,
      alisMaliyeti: MALIYET,
    }));
    for (let i = 0; i < satirlar.length; i += 500) await db.insert(s.perakendeUrunler).values(satirlar.slice(i, i + 500));
    // Fiyatı 0 olan ürün gönderilmez (kasa sıfır fiyatlı kalemi atlar), günlüğe düşer
    const [sifir] = await db.insert(s.perakendeUrunler).values({ branchId: "mombasa", ad: "Unpriced", fiyat: 0 }).returning({ id: s.perakendeUrunler.id });
    uyarilar.length = 0;
    const s1 = await sor("mombasa");
    assert.equal(s1.status, 200);
    assert.deepEqual([s1.body!.items.length, s1.body!.complete, typeof s1.body!.nextAfter], [2000, false, "string"]);
    assert.match(s1.body!.nextAfter!, /^[1-9]\d{0,9}$/, "nextAfter rakam (kurulu kasa yalnız rakamı izler)");
    assert.equal(`r${s1.body!.nextAfter}`, s1.body!.items.at(-1)!.id, "nextAfter son kalemin kimliğinin sayı kısmı");
    const s2 = await sor("mombasa", { after: s1.body!.nextAfter! });
    assert.deepEqual([s2.status, s2.body!.items.length, s2.body!.complete, "nextAfter" in s2.body!], [200, 1500, true, false]);
    const s2r = await sor("mombasa", { after: `r${s1.body!.nextAfter}` });
    assert.deepEqual(s2r.body!.items, s2.body!.items, "after=r<n> aynı sayfayı verir");
    const hepsi = [...s1.body!.items, ...s2.body!.items];
    assert.equal(new Set(hepsi.map((i) => i.id)).size, 3500, "her ürün bir kez");
    assert.ok(!hepsi.some((i) => i.id === `r${sifir.id}`), "fiyatı 0 olan ürün gönderilmez");
    assert.ok(uyarilar.some((w) => w.includes(`${sifir.id}:fiyat_sifir`)), "fiyatı 0 olan ürün günlüğe düşer");
    assert.deepEqual([...new Set(hepsi.map((i) => `${i.kdv}/${i.taxCode}`))], ["16/B"], "vergi kodu boş: şubenin varsayılanı");
    // İki sayfanın kategorileri aynı (her sayfada bütün kategoriler)
    assert.deepEqual(s1.body!.categories, s2.body!.categories);
    assert.deepEqual(
      s1.body!.categories.map((c) => c.name),
      ["Bathroom > Towel", "Bedroom > Duvet"],
    );
    for (const tx of [s1.text, s2.text]) assert.doesNotMatch(tx, new RegExp(`alis|maliyet|cost|${MALIYET}`, "i"), "alış maliyeti yanıtta yok");
    // Rakamsız ya da bozuk after yine 400
    assert.deepEqual((await sor("mombasa", { after: "r0" })).body, { error: "invalid", field: "after" });
  });

  test("Türkiye mağazası oran seçmemişken: oran tahmin edilmez; kendi oranı olmayan ürün gitmez (kdv_yok), Kenya harfi gitmez (vergi_kodu)", async () => {
    const urunler = await db
      .insert(s.perakendeUrunler)
      .values([
        { branchId: "magaza", ad: "Nevresim Takımı", kategoriYolu: "Yatak Odası > Nevresim", fiyat: 1_500_00, alisMaliyeti: MALIYET },
        { branchId: "magaza", ad: "Banyo Havlusu", kategoriYolu: "Banyo > Havlu", fiyat: 350_00, vergiKodu: "B" },
      ])
      .returning({ id: s.perakendeUrunler.id });
    uyarilar.length = 0;
    const r = await sor("magaza");
    assert.equal(r.status, 200);
    assert.deepEqual([r.body!.kaynak, r.body!.complete, r.body!.items, r.body!.categories], ["panel", true, [], []]);
    assert.ok(uyarilar.some((w) => w.includes(`${urunler[0].id}:kdv_yok`)), "oransız ürün günlüğe kdv_yok ile düşer");
    assert.ok(uyarilar.some((w) => w.includes(`${urunler[1].id}:vergi_kodu`)), "Kenya harfi Türkiye'de vergi_kodu ile düşer");
    assert.doesNotMatch(r.text, new RegExp(`alis|maliyet|cost|${MALIYET}`, "i"), "alış maliyeti yanıtta yok");
    // r biçimli after mağaza şubesinde geçer (400 değil)
    assert.equal((await sor("magaza", { after: `r${urunler[0].id}` })).status, 200);
  });

  test("Türkiye mağazası %20 seçince: yalnız onun işareti oynar; kodsuz ürün kdv 20, ürünün oranı önce, taxCode yok; Tuzla ve Marina'nın yanıtı ve ETag'i aynı", async () => {
    const [nevresim, havlu] = await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(eq(s.perakendeUrunler.branchId, "magaza")).orderBy(s.perakendeUrunler.id);
    const [tabak] = await db.insert(s.perakendeUrunler).values({ branchId: "magaza", ad: "Ekmek Tabağı", kategoriYolu: "Mutfak", fiyat: 120_00, vergiKodu: "10" }).returning({ id: s.perakendeUrunler.id });
    // Marina'nın kasası da sorsun (anahtar yalnız burada; menü kipi bugünkü gibi)
    const { putBranchSetting } = await import("../src/server/branch-settings");
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "marina", { secret: MARINA_ANAHTARI }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
    // Kafe şubelerinin bugünkü yanıtı ve sayacı
    const kafeOnce = { tuzla: await sor("tuzla"), marina: await sor("marina") };
    const sayaclar = async () => ({ tuzla: await sayac("tuzla"), marina: await sayac("marina"), nairobi: await sayac("nairobi"), mombasa: await sayac("mombasa"), magaza: await sayac("magaza") });
    // Tabak doğrudan tabloya yazıldı (işaretsiz): mağazanın ilk sorusu işareti kendisi onarır; sayaçlar ondan sonra alınır
    const ilk = await sor("magaza");
    const once = await sayaclar();
    uyarilar.length = 0;

    // Seçim: ayar, işlem geçmişi ve işaret tek işlemde; yalnız mağazanın işareti
    assert.deepEqual(await sessiz(() => k.magazaKdvYaz(kisi, "magaza", "20", db)), { degisti: true, varsayilan: "20" });
    assert.deepEqual(await sayaclar(), { ...once, magaza: once.magaza + 1 }, "yalnız mağazanın sayacı bir arttı");
    const [ayar] = await db.select().from(s.branchSettings).where(and(eq(s.branchSettings.branchId, "magaza"), eq(s.branchSettings.grp, "magaza.kdv")));
    assert.deepEqual([ayar.value, ayar.sameAs, ayar.updatedBy], [{ varsayilan: "20" }, null, "Ali"]);
    const [gecmis] = await db.select().from(s.activityLog).where(eq(s.activityLog.action, "Şube ayarı")).orderBy(desc(s.activityLog.id)).limit(1);
    assert.equal(gecmis.detail, "Mağaza · Mağazanın KDV'si: seçilmedi → %20 genel oran");

    let r = await sor("magaza", {}, { etag: ilk.etag! });
    assert.equal(r.status, 200, "işaret oynadı: eski ETag'le 304 değil");
    assert.notEqual(r.etag, ilk.etag);
    assert.deepEqual(
      r.body!.items.map((i) => [i.id, i.kdv]),
      [
        [`r${nevresim.id}`, 20],
        [`r${tabak.id}`, 10],
      ],
    );
    for (const i of r.body!.items) assert.ok(!("taxCode" in i), `${i.id}: Türkiye kaleminde taxCode yok`);
    assert.ok(!r.body!.items.some((i) => i.id === `r${havlu.id}`), "Kenya harfi yine gitmez");
    assert.doesNotMatch(r.text, /"taxCode"/);

    // Aynı seçim: hiçbir şey yazılmaz, işaret oynamaz
    assert.deepEqual(await sessiz(() => k.magazaKdvYaz(kisi, "magaza", "20", db)), { degisti: false, varsayilan: "20" });
    assert.equal(await sayac("magaza"), once.magaza + 1);
    // Ürün kendi oranını seçince (düzenleme yolu) kodsuz ürün mağazanınkini, kendi oranı olan kendisininkini taşır
    await sessiz(() => k.urunGuncelle(kisi, "magaza", nevresim.id, { vergiKodu: "1" }, db));
    r = await sor("magaza");
    assert.deepEqual(r.body!.items.find((i) => i.id === `r${nevresim.id}`)?.kdv, 1);
    await sessiz(() => k.urunGuncelle(kisi, "magaza", nevresim.id, { vergiKodu: null }, db));
    assert.deepEqual((await sor("magaza")).body!.items.find((i) => i.id === `r${nevresim.id}`)?.kdv, 20);
    // Tabloda olmayan oran reddedilir (Kenya harfi, eski %18); ayar ve işaret yerinde
    const n = await sayac("magaza");
    for (const kod of ["B", "18", "%20", 20 as unknown as string]) await assert.rejects(sessiz(() => k.magazaKdvYaz(kisi, "magaza", kod, db)), (e: Error) => e.message === k.KDV_GECERSIZ, String(kod));
    assert.equal(await sayac("magaza"), n);

    // Kafe şubelerinin yanıtı bayt bayt ve ETag'i aynı; mağazanın sorusu ayarı okur, kafeninki okumaz (sorgu günlüğü)
    gunluk.length = 0;
    const kafeSonra = { tuzla: await sor("tuzla", {}, { gunlukle: true }), marina: await sor("marina", {}, { gunlukle: true }) };
    for (const kk of ["tuzla", "marina"] as const) {
      assert.equal(kafeOnce[kk].status, 200, `${kk}: kasa yanıt aldı`);
      assert.ok(kafeOnce[kk].etag, `${kk}: ETag var`);
      // Yanıtın anı (`now`) dışındaki her bayt aynı (donuk saatle bayt bayt aynılık tests/perakende-katalog-sabit-db.test.ts'te)
      const ansiz = (t: string) => t.replace(/"now":"[^"]*"/, '"now":""');
      assert.deepEqual([kafeSonra[kk].status, kafeSonra[kk].etag, ansiz(kafeSonra[kk].text)], [kafeOnce[kk].status, kafeOnce[kk].etag, ansiz(kafeOnce[kk].text)], `${kk}: yanıt ve ETag aynı`);
    }
    assert.ok(gunluk.length > 0, "sorgu günlüğü boş");
    assert.deepEqual(gunluk.filter((q) => /magaza\.kdv|perakende_/.test(q)), [], "kafe dalı mağazanın KDV'sini okumaz");
    gunluk.length = 0;
    await sor("magaza", {}, { gunlukle: true });
    assert.ok(gunluk.some((q) => /'magaza\.kdv'/.test(q)), "mağazanın sorusu KDV ayarını okur");

    // Seçim kaldırılınca kodsuz ürün yine gitmez; işaret oynar
    assert.deepEqual(await sessiz(() => k.magazaKdvYaz(kisi, "magaza", null, db)), { degisti: true, varsayilan: null });
    assert.equal(await sayac("magaza"), n + 1);
    r = await sor("magaza");
    assert.deepEqual(
      r.body!.items.map((i) => [i.id, i.kdv]),
      [[`r${tabak.id}`, 10]],
    );
    // Hiçbir yol işareti unutmadı: kendini onarma uyarısı yok
    assert.deepEqual(
      uyarilar.filter((w) => /işaret oynamadan/.test(w)),
      [],
    );
    assert.deepEqual([await sayac("tuzla"), await sayac("marina")], [once.tuzla, once.marina], "kafe sayaçları hiç oynamadı");
  });

  test("Mağazanın KDV'si yetkisi: yönetici ve mağazanın kendi müdürü yazar; başka şubenin müdürü, personel ve kafe şubesi reddedilir", async () => {
    const kullanici = async (ad: string, role: "manager" | "staff", branchId: string) => {
      const [u] = await db.insert(s.users).values({ name: ad, email: `${ad.toLowerCase()}@ornek.com`, role, branchId, passwordHash: "x" }).returning({ id: s.users.id });
      return { id: u.id, name: ad, role, branchId };
    };
    const mudur = await kullanici("Ayse", "manager", "magaza");
    const baskaMudur = await kullanici("Wanjiru", "manager", "nairobi");
    const personel = await kullanici("Can", "staff", "magaza");
    const kafeMuduru = await kullanici("Deniz", "manager", "tuzla");
    const n = await sayac("magaza");
    assert.deepEqual(await sessiz(() => k.magazaKdvYaz(mudur, "magaza", "10", db)), { degisti: true, varsayilan: "10" }, "mağazanın müdürü");
    assert.deepEqual(await sessiz(() => k.magazaKdvYaz(kisi, "magaza", "20", db)), { degisti: true, varsayilan: "20" }, "yönetici");
    assert.equal(await sayac("magaza"), n + 2);
    const ret = async (x: typeof kisi, sube: string, cumle: string | RegExp, ad: string) =>
      assert.rejects(
        sessiz(() => k.magazaKdvYaz(x, sube, "0", db)),
        (e: Error) => (typeof cumle === "string" ? e.message === cumle : cumle.test(e.message)),
        ad,
      );
    await ret(baskaMudur, "magaza", /^Bu katalog Mağaza şubesinin; hesabınız Nairobi şubesinde$/, "başka şubenin müdürü");
    await ret(personel, "magaza", k.KATALOG_YETKI_YOK, "personel");
    await ret(kisi, "tuzla", k.KATALOG_PERAKENDE_DEGIL, "kafe şubesi (yönetici)");
    await ret(kafeMuduru, "tuzla", k.KATALOG_PERAKENDE_DEGIL, "kafe şubesinin müdürü");
    await ret(kisi, ALL_BRANCHES, k.KATALOG_TUMU, "Tümü");
    // Okuma da aynı kapıdan: personel ürün ekranının kapısıyla okuyamaz, kafe şubesinde ayar okunmaz
    await assert.rejects(k.magazaKdvOku(personel, "magaza", db), (e: Error) => e.message === k.KATALOG_YETKI_YOK);
    await assert.rejects(k.magazaKdvOku(kisi, "tuzla", db), (e: Error) => e.message === k.KATALOG_PERAKENDE_DEGIL);
    assert.deepEqual(await k.magazaKdvOku(mudur, "magaza", db), { country: "TR", kayitli: "20", gitmeyen: 0 });
    assert.equal(await sayac("magaza"), n + 2, "reddedilen yazım işareti oynatmaz");
    // Kafe şubelerinde ayar satırı hiç yok
    assert.deepEqual(await db.select({ b: s.branchSettings.branchId }).from(s.branchSettings).where(eq(s.branchSettings.grp, "magaza.kdv")), [{ b: "magaza" }]);
    // Seçilmemişken oransız ürün sayısı (arşivdekiler sayılmaz)
    await sessiz(() => k.magazaKdvYaz(kisi, "magaza", null, db));
    const durum = await k.magazaKdvOku(kisi, "magaza", db);
    const oransiz = await db.select({ id: s.perakendeUrunler.id }).from(s.perakendeUrunler).where(and(eq(s.perakendeUrunler.branchId, "magaza"), isNull(s.perakendeUrunler.vergiKodu), isNull(s.perakendeUrunler.arsivlendiAt)));
    assert.deepEqual(durum, { country: "TR", kayitli: null, gitmeyen: oransiz.length });
    assert.ok(oransiz.length > 0);
  });
});
