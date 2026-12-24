// Az kalan eşiği (docs/MAGAZA-STOK.md › Az kalan eşiği) gerçek Postgres'te:
// - göç: sütun boş gelir, sınırı veritabanı da tutar;
// - Stok özeti: sayaç, süzgeç ve indirilen liste karışık eşiklerle, mağazanın varsayılanı değişince de;
// - ürün formu, toplu işlem ve içe aktarma (geri almasıyla): yalnız eşik değişince ürünün sürümü ve anı aynı kalır, menü
//   işareti oynar, kasanın yanıtında yalnız `azEsigi` değişir; ürünün geçmişi ve işlem geçmişi yazılır;
// - toplu işlem yalnız şubenin kendi ürünlerine, tek özet satırıyla;
// - kapı: yazma `katalog.yonet` (personel, başka mağazanın müdürü, kafe ve "Tümü" reddedilir); kafenin menüsü aynı, kafede
//   eşik sorgusu yok.
//
// AZ_KALAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/az-kalan-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import ExcelJS from "exceljs";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { signedHeaders } from "../src/lib/karaoke/signature";
import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { AZ_ESIGI_HATASI, AZ_VARSAYILAN_HATASI } from "../src/lib/perakende/az-kalan";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.AZ_KALAN_TEST_DATABASE_URL;
const DB_NAME = `lm_az_kalan_${process.pid}`;
const MENU = "https://ladmin.ornek.invalid/api/panel/pos/menu";
// Uydurma anahtarlar; gerçek değil
const ANAHTAR: Record<string, string> = {
  tuzla: "tuzla-kasasi-uydurma-anahtar-0123456789-abcdefgh",
  nairobi: "nairobi-kasasi-uydurma-anahtar-0123456789-abcde",
};
const U = s.perakendeUrunler;

type DB = import("../src/server/db").DB;
type Rol = "admin" | "manager" | "staff";
type Kisi = { id: number; name: string; role: Rol; branchId: string | null };

describe("az kalan eşiği, veritabanında", { skip: !SERVER_URL && "AZ_KALAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let k: typeof import("../src/server/perakende/katalog");
  let kasa: typeof import("../src/server/perakende/stok-kasa");
  let so: typeof import("../src/server/perakende/stok-ozeti");
  let az: typeof import("../src/server/perakende/az-kalan");
  let ice: typeof import("../src/server/perakende/ice-aktarma");
  let menu: typeof import("../src/server/asilpos/menu");
  let menuRoute: typeof import("../src/app/api/panel/pos/menu/route");
  const kisi = {} as Record<"ana" | "mudur" | "personel" | "mombasaMuduru" | "tuzlaMuduru", Kisi>;
  const urun = { havlu: 0, perde: 0, yastik: 0, minder: 0, mombasa: 0 };
  const afters: (() => unknown)[] = [];
  const gunluk: string[] = [];
  let gunlukluIstemci: postgres.Sql;
  let gunlukluDb: DB;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "az-kalan-testi-icin-en-az-otuz-iki-karakterlik-gizli-anahtar" });
    for (const x of ["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET", "ASILPOS_SITE_URL", "ASILPOS_SITE_SECRET", "ASILPOS_UZAKTAN_PANEL_SECRET", "RESEND_API_KEY"]) delete process.env[x];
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
    for (const x of DEFAULT_BRANCHES) await db.insert(s.branches).values({ ...x, active: true }).onConflictDoUpdate({ target: s.branches.id, set: { active: true } });
    const magaza = { kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, country: "KE", currency: "KES", businessType: "perakende" as const, sector: "ev_yasam", locale: "en" as const, features: ["barkod", "varyant", "stok", "malkabul", "sayim"] };
    await db.insert(s.branches).values([
      { id: "nairobi", name: "Nairobi", sortOrder: 4, ...magaza },
      { id: "mombasa", name: "Mombasa", sortOrder: 5, ...magaza },
    ]);
    const u = async (name: string, email: string, role: Rol, branchId: string | null): Promise<Kisi> => {
      const id = (await db.insert(s.users).values({ name, email, role, branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
      return { id, name, role, branchId };
    };
    kisi.ana = await u("Asıl", "asil@ornek.com", "admin", null);
    kisi.mudur = await u("Wanjiru", "wanjiru@ornek.com", "manager", "nairobi");
    kisi.personel = await u("Otieno", "otieno@ornek.com", "staff", "nairobi");
    kisi.mombasaMuduru = await u("Achieng", "achieng@ornek.com", "manager", "mombasa");
    kisi.tuzlaMuduru = await u("Ayşe", "ayse@ornek.com", "manager", "tuzla");
    k = await import("../src/server/perakende/katalog");
    kasa = await import("../src/server/perakende/stok-kasa");
    so = await import("../src/server/perakende/stok-ozeti");
    az = await import("../src/server/perakende/az-kalan");
    ice = await import("../src/server/perakende/ice-aktarma");
    menu = await import("../src/server/asilpos/menu");
    menuRoute = await import("../src/app/api/panel/pos/menu/route");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    for (const [id, key] of Object.entries(ANAHTAR)) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { secret: key }, "test"));
    (await import("../src/server/asilpos/branch")).forgetPosKeys();
    for (const id of Object.keys(ANAHTAR)) await db.transaction((tx) => menu.writeMenuKaynagi(tx, id, "panel", "test"));
    const yeni = async (sube: string, ad: string, sku: string, azEsigi?: number) =>
      (await k.urunOlustur(kisi.ana, sube, { ad, sku, fiyat: 1_000_00, alisMaliyeti: 400_00, kategoriYolu: "Home", ...(azEsigi === undefined ? {} : { azEsigi }) }, db)).urun.id;
    urun.havlu = await yeni("nairobi", "Bath Towel", "TW-1");
    urun.perde = await yeni("nairobi", "Curtain", "CU-1", 10);
    urun.yastik = await yeni("nairobi", "Pillow", "PI-1", 0);
    urun.minder = await yeni("nairobi", "Silk Cushion", "SC-1");
    urun.mombasa = await yeni("mombasa", "Mombasa Towel", "TW-1");
    await kasa.kasaOzetiYaz(
      "nairobi",
      { kasa: "KASA-0001-azkalan", anahtar: randomUUID(), egitim: false, an: new Date("2026-12-14T00:01:00Z"), neden: "gun_sonu", gun: "2026-12-13", bakiyeler: [[urun.havlu, 3], [urun.perde, 9], [urun.yastik, 1], [urun.minder, 7]], disarida: 0 },
      db,
    );
    // Katalogda olmayan kimlik (eski özette kalmış): varsayılan eşikle sayılır
    const oz = s.magazaStokOzetleri;
    const [ozet] = await db.select().from(oz).where(eq(oz.branchId, "nairobi"));
    await db.update(oz).set({ bakiyeler: [...(ozet.bakiyeler ?? []), [999_999, 2]] }).where(eq(oz.branchId, "nairobi"));
    gunlukluIstemci = postgres(url.href, { prepare: false, max: 2, onnotice: () => {}, debug: (_b, q) => void gunluk.push(q) });
    gunlukluDb = Object.assign(drizzle(gunlukluIstemci, { schema: s }), { $client: gunlukluIstemci }) as unknown as DB;
  });

  after(async () => {
    await gunlukluIstemci?.end();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const red = async (p: Promise<unknown>, cumle: string) => {
    await assert.rejects(p, (e: Error) => {
      assert.equal(e.constructor.name, "UserError", e.message);
      assert.equal(e.message, cumle);
      return true;
    });
  };
  const satir = async (id: number) => (await db.select().from(U).where(eq(U.id, id)))[0];
  /** Kasanın menü yanıtı: gövde (yanıtın anı dışında) ve ETag */
  const kasaMenusu = async (sube: string, etag?: string) => {
    const u = new URL(MENU);
    u.searchParams.set("sube", sube);
    const headers: Record<string, string> = signedHeaders(ANAHTAR[sube], "GET", u, "", Date.now());
    if (etag) headers["if-none-match"] = etag;
    menu.posMenuLimiter.reset();
    const info = console.info;
    console.info = () => {};
    try {
      const res = await menuRoute.GET(new Request(u.href, { headers }) as unknown as NextRequest);
      const text = await res.text();
      for (const fn of afters.splice(0)) await fn();
      return { status: res.status, etag: res.headers.get("etag"), text: text.replace(/"now":"[^"]*"/, '"now":""') };
    } finally {
      console.info = info;
    }
  };
  const isaret = async (sube: string) => JSON.stringify((await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, `pos_menu:${sube}`)))[0]?.value ?? null);
  /** Yanıtın kalemleri `azEsigi` olmadan, ve kalem başına eşik (alan yoksa yok) */
  const kalemler = (text: string) => {
    const g = JSON.parse(text) as { isaret: string; items: { id: string; azEsigi?: number }[] };
    return { obur: JSON.stringify({ ...g, isaret: "", items: g.items.map((i) => ({ ...i, azEsigi: undefined })) }), esik: new Map(g.items.map((i) => [i.id, i.azEsigi])) };
  };
  /** Yalnız eşik yazıldı: menü işareti oynar, kasa yeniden çeker, yanıtta yalnız `azEsigi` değişir; ürünün sürümü, anı ve yazanı aynı */
  const yalnizEsikGider = async (ne: string, ids: number[], yaz: () => Promise<unknown>) => {
    // İşaretin özeti ilk okumada dolar: önce menü, sonra işaret
    const ilkMenu = await kasaMenusu("nairobi");
    const once = { isaret: await isaret("nairobi"), menu: ilkMenu, satirlar: await Promise.all(ids.map(satir)) };
    assert.equal(once.menu.status, 200);
    await yaz();
    assert.notEqual(await isaret("nairobi"), once.isaret, `${ne}: menü işareti oynar`);
    const sonra = await kasaMenusu("nairobi", once.menu.etag!);
    assert.equal(sonra.status, 200, `${ne}: kasa listeyi yeniden çeker`);
    assert.equal(kalemler(sonra.text).obur, kalemler(once.menu.text).obur, `${ne}: eşikten başka alan aynı`);
    const secilen = (await az.azVarsayilaniOku(db, "nairobi")).secildi ? (await az.azVarsayilaniOku(db, "nairobi")).esik : undefined;
    for (const id of ids) assert.equal(kalemler(sonra.text).esik.get(`r${id}`), (await satir(id)).azEsigi ?? secilen, `${ne}: kalemdeki eşik`);
    assert.equal((await kasaMenusu("nairobi", sonra.etag!)).status, 304, `${ne}: sonra yeniden 304`);
    for (const [i, id] of ids.entries()) {
      assert.deepEqual({ ...(await satir(id)), azEsigi: null }, { ...once.satirlar[i], azEsigi: null }, `${ne}: ürünün öbür alanları, sürümü ve anı aynı`);
    }
  };
  const azlar = async (x: Kisi = kisi.mudur) => {
    const e = await so.stokOzetiEkrani(x, "nairobi", { suzgec: "az" }, db);
    assert.equal(e.sayaclar.az, e.toplam, "sayaç listenin sayısı");
    return e.satirlar.map((r) => r.id).sort((a, b) => a - b);
  };
  const logSon = async () => (await db.select({ id: s.activityLog.id }).from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0]?.id ?? 0;
  const loglar = async (sonra: number) => (await db.select().from(s.activityLog).orderBy(s.activityLog.id)).filter((l) => l.id > sonra);

  test("göç: yazılmayan eşik boş; veritabanı sınırın dışındakini almaz", async () => {
    assert.deepEqual([(await satir(urun.havlu)).azEsigi, (await satir(urun.perde)).azEsigi, (await satir(urun.yastik)).azEsigi], [null, 10, 0]);
    for (const v of [-1, 10_000]) await assert.rejects(db.update(U).set({ azEsigi: v }).where(eq(U.id, urun.havlu)), (e: Error) => /az_esigi_ck/.test(String((e.cause as Error)?.message ?? e.message)));
  });

  test("Stok özeti: karışık eşiklerle sayaç, süzgeç ve indirilen liste; eşik müdürde de görünür, maliyet görünmez", async () => {
    assert.deepEqual(await azlar(), [urun.havlu, urun.perde, 999_999].sort((a, b) => a - b));
    const e = await so.stokOzetiEkrani(kisi.mudur, "nairobi", {}, db);
    assert.deepEqual(e.azVarsayilani, { esik: 3, secildi: false });
    assert.deepEqual(new Map(e.satirlar.map((r) => [r.id, r.azEsigi])), new Map([[urun.havlu, 3], [urun.perde, 10], [urun.yastik, 0], [urun.minder, 3], [999_999, 3]].sort((a, b) => e.satirlar.findIndex((r) => r.id === a[0]) - e.satirlar.findIndex((r) => r.id === b[0])) as [number, number][]));
    assert.doesNotMatch(JSON.stringify(e), /maliyet|"deger"/i);
    const d = await so.stokOzetiDosyasi(kisi.mudur, "nairobi", { suzgec: "az" }, db);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(d.bayt) as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    const hucreler = (n: number) => Array.from((ws.getRow(n).values as unknown[]).slice(1));
    const sutun = hucreler(2).indexOf("Low-stock threshold");
    assert.ok(sutun > 0, "eşik kendi sütununda");
    assert.deepEqual([3, 4, 5].map((n) => [hucreler(n)[0], hucreler(n)[4], hucreler(n)[sutun]]), [["Bath Towel", 3, 3], ["Curtain", 9, 10], ["Unknown product (#999999)", 2, 3]]);
  });

  test("ürün formu: yalnız eşik değişince kasaya yalnız eşik gider; geçmiş ve işlem geçmişi yazılır; arada değişen eşik reddedilir", async () => {
    const log0 = await logSon();
    await yalnizEsikGider("form", [urun.minder], () => k.urunGuncelle(kisi.mudur, "nairobi", urun.minder, { azEsigi: 8 }, db, { beklenenAzEsigi: null }));
    assert.equal((await satir(urun.minder)).azEsigi, 8);
    assert.ok((await azlar()).includes(urun.minder), "7 adet, eşik 8");
    const g = await k.urunGecmisi(kisi.mudur, "nairobi", urun.minder, db);
    assert.deepEqual([g[0].tur, g[0].kisi, g[0].toplu, g[0].degisim], ["guncellendi", "Wanjiru", false, { alanlar: ["azEsigi"] }]);
    const l = await loglar(log0);
    assert.equal(l.length, 1);
    assert.match(String(l[0].detail), /az kalan eşiği/);
    // Eski eşikle açılmış form; aynı eşik yazılmaz
    await red(k.urunGuncelle(kisi.ana, "nairobi", urun.minder, { azEsigi: 4 }, db, { beklenenAzEsigi: null }), k.URUN_DEGISTI);
    await k.urunGuncelle(kisi.mudur, "nairobi", urun.minder, { azEsigi: 8 }, db);
    assert.equal((await loglar(log0)).length, 1);
    await red(k.urunGuncelle(kisi.mudur, "nairobi", urun.minder, { azEsigi: 10_000 }, db), AZ_ESIGI_HATASI);
    // Fiyatla birlikte: bugünkü gibi sürüm artar, işaret oynar
    const once = { rev: (await satir(urun.minder)).rev, isaret: await isaret("nairobi") };
    await k.urunGuncelle(kisi.mudur, "nairobi", urun.minder, { azEsigi: null, fiyat: 1_100_00 }, db);
    assert.deepEqual([(await satir(urun.minder)).rev, (await satir(urun.minder)).azEsigi], [once.rev + 1, null]);
    assert.notEqual(await isaret("nairobi"), once.isaret);
  });

  test("toplu işlem: yalnız şubenin ürünleri, tek özet satırı, ürün başına geçmiş; kasaya yalnız eşik gider", async () => {
    const islem = { tur: "az_esigi", esik: 12 };
    const on = await k.topluOnizle(kisi.mudur, "nairobi", { ids: [urun.havlu, urun.perde, urun.mombasa] }, islem, db);
    assert.deepEqual([on.degisecek, on.satirlar.map((x) => x.id).sort((a, b) => a - b)], [2, [urun.havlu, urun.perde]]);
    const log0 = await logSon();
    let uyg: Awaited<ReturnType<typeof k.topluUygula>> | null = null;
    // Hedefe elle eklenen başka şube ürünü (kimliği, sürümü ve eşiği doğru) bu şubede yok sayılır, yazılmaz
    const baskaSube = await satir(urun.mombasa);
    await yalnizEsikGider("toplu", [urun.havlu, urun.perde], async () => {
      uyg = await k.topluUygula(kisi.mudur, "nairobi", islem, [...on.hedef, [baskaSube.id, baskaSube.rev, baskaSube.azEsigi]], db);
    });
    assert.deepEqual(uyg, { uygulanan: 2, atlanan: { ...on.atlanan, yok: 1 }, degisenler: [] });
    assert.deepEqual([(await satir(urun.havlu)).azEsigi, (await satir(urun.perde)).azEsigi, (await satir(urun.mombasa)).azEsigi], [12, 12, null]);
    assert.deepEqual((await loglar(log0)).map((l) => [l.action, l.detail, l.userName, l.branchId]), [["Perakende toplu işlem", "Toplu az kalan eşiği: 2 ürün, 12", "Wanjiru", "nairobi"]]);
    for (const id of [urun.havlu, urun.perde]) {
      const g = await k.urunGecmisi(kisi.mudur, "nairobi", id, db);
      assert.deepEqual([g[0].tur, g[0].toplu, g[0].degisim], ["guncellendi", true, { alanlar: ["azEsigi"] }]);
    }
    // Süzgeçteki hepsi mağazanın eşiğine döner; eşiği boş olan değişmeyen sayılır
    const bos = await k.topluOnizle(kisi.mudur, "nairobi", { suzgec: { kategori: "Home" } }, { tur: "az_esigi", esik: null }, db);
    assert.deepEqual([bos.toplam, bos.degisecek, bos.atlanan.degismeyen], [4, 3, 1]);
    await k.topluUygula(kisi.mudur, "nairobi", { tur: "az_esigi", esik: null }, bos.hedef, db);
    assert.deepEqual(await Promise.all([urun.havlu, urun.perde, urun.yastik, urun.minder].map(async (id) => (await satir(id)).azEsigi)), [null, null, null, null]);
  });

  test("toplu işlem: önizlemeden sonra eşiği değişen ürün atlanır ve adıyla bildirilir", async () => {
    const islem = { tur: "az_esigi", esik: 12 };
    const on = await k.topluOnizle(kisi.mudur, "nairobi", { ids: [urun.havlu, urun.perde, urun.yastik] }, islem, db);
    assert.equal(on.degisecek, 3);
    // Arada başkası iki ürünün eşiğini yazar (sürümleri artmaz): biri başka sayı, biri 0; boş ile 0 ayrı değerdir
    await k.urunGuncelle(kisi.ana, "nairobi", urun.havlu, { azEsigi: 50 }, db);
    await k.urunGuncelle(kisi.ana, "nairobi", urun.yastik, { azEsigi: 0 }, db);
    const log0 = await logSon();
    const uyg = await k.topluUygula(kisi.mudur, "nairobi", islem, on.hedef, db);
    assert.deepEqual([uyg.uygulanan, uyg.atlanan.degisti, [...uyg.degisenler].sort()], [1, 2, [(await satir(urun.havlu)).ad, (await satir(urun.yastik)).ad].sort()]);
    const esikler = () => Promise.all([urun.havlu, urun.perde, urun.yastik].map(async (id) => (await satir(id)).azEsigi));
    assert.deepEqual(await esikler(), [50, 12, 0]);
    assert.deepEqual((await loglar(log0)).map((l) => l.detail), ["Toplu az kalan eşiği: 1 ürün, 12"]);
    // Önizlemenin gördüğü eşiği taşımayan hedef uygulanmaz
    await red(k.topluUygula(kisi.mudur, "nairobi", { tur: "az_esigi", esik: 5 }, on.hedef.map(([id, rev]) => [id, rev]), db), "Uygulanacak ürün yok: önce önizleyin");
    // Yeniden önizleyen güncel eşiğin üstüne yazar
    const yeniden = await k.topluOnizle(kisi.mudur, "nairobi", { ids: [urun.havlu, urun.perde, urun.yastik] }, { tur: "az_esigi", esik: null }, db);
    assert.equal((await k.topluUygula(kisi.mudur, "nairobi", { tur: "az_esigi", esik: null }, yeniden.hedef, db)).uygulanan, 3);
    assert.deepEqual(await esikler(), [null, null, null]);
  });

  test("içe aktarma sütunu: dolu yazar, boş dokunmaz, hatalı satır yazılmaz; uygulama ve geri almada kasaya yalnız eşik gider", async () => {
    await k.urunGuncelle(kisi.mudur, "nairobi", urun.perde, { azEsigi: 10 }, db);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Products");
    ws.addRow(["SKU", "Low-stock threshold"]);
    for (const r of [["TW-1", 6], ["CU-1", ""], ["PI-1", "few"], ["SC-1", 10_000]]) ws.addRow(r);
    const on = await ice.iceAktarmaOnizle(kisi.mudur, "nairobi", { ad: "esik.xlsx", bayt: new Uint8Array((await wb.xlsx.writeBuffer()) as ArrayBuffer) }, db);
    assert.equal(on.tur, "onizleme");
    if (on.tur !== "onizleme") return;
    await yalnizEsikGider("içe aktarma", [urun.havlu, urun.perde], () => ice.iceAktarmaUygula(kisi.mudur, "nairobi", on.aktarmaId, on.planOzeti, db));
    const esikler = () => Promise.all([urun.havlu, urun.perde, urun.yastik, urun.minder, urun.mombasa].map(async (id) => (await satir(id)).azEsigi));
    assert.deepEqual(await esikler(), [6, 10, null, null, null]);
    assert.deepEqual((await k.urunGecmisi(kisi.mudur, "nairobi", urun.havlu, db))[0].degisim, { alanlar: ["azEsigi"], aktarim: on.aktarmaId });
    const geri = await ice.iceAktarmaGeriAlOnizle(kisi.mudur, "nairobi", on.aktarmaId, db);
    await yalnizEsikGider("geri alma", [urun.havlu, urun.perde], () => ice.iceAktarmaGeriAl(kisi.mudur, "nairobi", on.aktarmaId, geri.planOzeti, db));
    assert.deepEqual(await esikler(), [null, 10, null, null, null]);
  });

  test("mağazanın varsayılanı: kendi eşiği yazılmamışlar yeni sayıyla; aynı değer yazılmaz; kasaya yalnız eşik gider, başka mağaza aynı", async () => {
    const log0 = await logSon();
    await yalnizEsikGider("varsayılan", [urun.havlu], async () => {
      assert.deepEqual(await az.magazaAzVarsayilaniYaz(kisi.mudur, "nairobi", 7, db), { degisti: true, esik: 7 });
    });
    assert.deepEqual(await az.magazaAzVarsayilaniYaz(kisi.ana, "nairobi", 7, db), { degisti: false, esik: 7 });
    assert.deepEqual((await loglar(log0)).map((l) => [l.action, l.detail, l.branchId]), [["Şube ayarı", "Nairobi · Mağazanın az kalan eşiği: 3 → 7", "nairobi"]]);
    assert.deepEqual(await azlar(), [urun.havlu, urun.perde, urun.yastik, urun.minder, 999_999].sort((a, b) => a - b));
    assert.deepEqual(await az.magazaAzVarsayilani(kisi.mombasaMuduru, "mombasa", db), { esik: 3, secildi: false });
    for (const v of [0, 1_000, 2.5, "7", null]) await red(az.magazaAzVarsayilaniYaz(kisi.mudur, "nairobi", v, db), AZ_VARSAYILAN_HATASI);
  });

  test("kapı: personel, başka mağazanın müdürü, kafe hesabı ve Tümü reddedilir; hiçbir şey yazılmaz", async () => {
    const once = await db.select({ id: U.id, azEsigi: U.azEsigi }).from(U).orderBy(U.id);
    const islem = { tur: "az_esigi", esik: 2 };
    for (const [x, sube, cumle] of [
      [kisi.personel, "nairobi", k.KATALOG_YETKI_YOK],
      [kisi.mombasaMuduru, "nairobi", "Bu katalog Nairobi şubesinin; hesabınız Mombasa şubesinde"],
      [kisi.tuzlaMuduru, "tuzla", k.KATALOG_PERAKENDE_DEGIL],
      [kisi.ana, "marina", k.KATALOG_PERAKENDE_DEGIL],
      [kisi.ana, ALL_BRANCHES, k.KATALOG_TUMU],
    ] as [Kisi, string, string][]) {
      await red(az.magazaAzVarsayilaniYaz(x, sube, 5, db), cumle);
      await red(az.magazaAzVarsayilani(x, sube, db), cumle);
      await red(k.urunGuncelle(x, sube, urun.havlu, { azEsigi: 5 }, db), cumle);
      await red(k.topluOnizle(x, sube, { ids: [urun.havlu] }, islem, db), cumle);
      await red(k.topluUygula(x, sube, islem, [[urun.havlu, 1, null]], db), cumle);
    }
    assert.deepEqual(await db.select({ id: U.id, azEsigi: U.azEsigi }).from(U).orderBy(U.id), once);
    // Personelin açtığı Ürün bul'da eşik yok
    assert.equal(Object.hasOwn((await k.koduylaBul(kisi.personel, "nairobi", "TW-1", db))!, "azEsigi"), false);
  });

  test("kafe: menü yanıtı ve işareti aynı; kafenin okuması ne eşiği ne ayarını sorar", async () => {
    const [once, oncekiIsaret] = [await kasaMenusu("tuzla"), await isaret("tuzla")];
    await az.magazaAzVarsayilaniYaz(kisi.mudur, "nairobi", 9, db);
    await k.urunGuncelle(kisi.mudur, "nairobi", urun.havlu, { azEsigi: 2 }, db);
    const g = globalThis as unknown as { __lafDb?: DB };
    const asil = g.__lafDb;
    gunluk.length = 0;
    g.__lafDb = gunlukluDb;
    try {
      assert.deepEqual(await kasaMenusu("tuzla"), once);
    } finally {
      g.__lafDb = asil;
    }
    assert.ok(gunluk.length > 0, "sorgu günlüğü çalışıyor");
    assert.ok(!gunluk.some((q) => /az_esigi|perakende_urunler/.test(q)), "kafede eşik sorgusu yok");
    assert.equal(await isaret("tuzla"), oncekiIsaret);
    assert.equal((await db.select().from(s.branchSettings).where(and(eq(s.branchSettings.grp, "magaza.az-kalan"), eq(s.branchSettings.branchId, "tuzla")))).length, 0);
  });
});
