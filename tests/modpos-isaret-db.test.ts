// ModPOS dönemi işareti ve kasanın son çekimi, gerçek Postgres'te, uçların kendisiyle (route.GET; docs/ASILPOS.md ›
// ModPOS dönemi › Kasanın son çekimi: işaret ve günlük). Sahibin derdi (30 Kasım 2026): Tuzla kasası içe aktarılan
// ModPOS geçmişini kendiliğinden almadı ve panelden kasanın alıp almadığı görülemiyordu.
// - bağlantı yanıtı: geçiş günü olan şubede `modpos.isaret`; olmayan şubede alan yok; eski alanlar ve özet (`surum`) aynı;
// - işaret: yeni içe aktarma, Geri al, penceredeki kasa raporu ve föy değişince değişir; pencere dışındaki rapor ve
//   değişmeyen içerik aynı bırakır; okunamazsa alan gitmez;
// - ModPOS dönemi ucu: 200'den sonra `pos_modpos_kasa:<şube>` = { at, gun, isaret } yazılır, hata yanıtında yazılmaz;
//   her istek tek günlük satırı; yanıtın biçimi aynı;
// - Ayarlar › ModPOS geçmişi kartının şube satırı: henüz almadı → aldı → yeni içe aktarmayı henüz almadı → aldı.
//
// MODPOS_ISARET_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını
// (lm_modpos_isaret_<pid>) açar, sonunda siler.
// Çalıştırma: MODPOS_ISARET_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/modpos-isaret-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import type { NextRequest } from "next/server";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import type { ModposImportDay } from "../src/lib/asilpos/modpos-ice-aktarim";
import { modposKasaSatiri, readModposKasa } from "../src/lib/asilpos/modpos-isaret";
import { signedHeaders } from "../src/lib/karaoke/signature";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MODPOS_ISARET_TEST_DATABASE_URL;
const DB_NAME = `lm_modpos_isaret_${process.pid}`;
// Uydurma anahtarlar; gerçek değil
const KEY_M = "marina-kasasi-uydurma-anahtar-0123456789-abcdef";
const KEY_K = "kadikoy-kasasi-uydurma-anahtar-0123456789-abcde";
const BAGLANTI = "https://ladmin.ornek.invalid/api/panel/pos/baglanti";
const MODPOS = "https://ladmin.ornek.invalid/api/panel/pos/modpos-gunler";
/** Marina'nın geçiş günü; dönem penceresi bundan önceki 400 gün */
const SWITCH = "2026-11-22";

type Body = Record<string, unknown> & { modpos?: { isaret: string }; days?: { kaynak: string }[] };

const gun = (date: string, card: number): ModposImportDay => ({
  date,
  zNo: null,
  receipts: 3,
  cash: 0,
  card,
  mealCard: 0,
  online: 0,
  other: 0,
  discounts: null,
  offRevenue: 0,
  vat: null,
});

describe("Eski kasa dönemi işareti ve kasanın son çekimi: veritabanında", { skip: !SERVER_URL && "MODPOS_ISARET_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let baglantiRoute: typeof import("../src/app/api/panel/pos/baglanti/route");
  let modposRoute: typeof import("../src/app/api/panel/pos/modpos-gunler/route");
  let isaretler: typeof import("../src/server/asilpos/modpos-isaret");
  let gecmis: typeof import("../src/server/asilpos/modpos-gecmis");
  const afters: (() => unknown)[] = [];
  /** Uçların günlük satırları (console.info) */
  const infos: string[] = [];

  const get = async (route: { GET: (r: NextRequest) => Promise<Response> }, base: string, key: string | null, query: Record<string, string> = {}) => {
    const u = new URL(base);
    for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
    const headers: Record<string, string> = key ? signedHeaders(key, "GET", u, "", Date.now()) : {};
    const saved = { info: console.info, error: console.error };
    console.info = (...a: unknown[]) => void infos.push(a.map(String).join(" "));
    console.error = () => {};
    let res: Response;
    try {
      res = await route.GET(new Request(u.href, { headers }) as unknown as NextRequest);
    } finally {
      Object.assign(console, saved);
    }
    const text = await res.text();
    const pending = afters.splice(0);
    for (const fn of pending) await fn();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as Body | null, afters: pending.length };
  };
  const askBaglanti = (key: string | null, query: Record<string, string> = {}) => get(baglantiRoute, BAGLANTI, key, query);
  const askModpos = (key: string | null, query: Record<string, string> = {}) => get(modposRoute, MODPOS, key, query);
  const isaret = async () => (await askBaglanti(KEY_M, { sube: "marina" })).body?.modpos?.isaret;
  const state = async (key: string) => ((await db.select({ value: s.integrationState.value }).from(s.integrationState).where(eq(s.integrationState.key, key)))[0]?.value ?? null) as Record<string, unknown> | null;
  const report = (date: string, card: number) =>
    db.insert(s.cashReports).values({ date, branchId: "marina", zNo: `Z-${date}`, receipts: 2, zTotal: card, card, submittedByName: "Ayşe" });
  const importDays = (days: ModposImportDay[]) => gecmis.writeModposImport(db, { branchId: "marina", days, by: "Yönetici", fileName: "gunler.json" });

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "modpos-isaret-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    for (const k of ["ASILPOS_CLOUD_URL", "ASILPOS_CLOUD_SECRET", "ASILPOS_SITE_URL", "ASILPOS_SITE_SECRET"]) delete process.env[k];
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    stub("next/server", { ...require("next/server"), connection: async () => {}, after: (fn: () => unknown) => void afters.push(fn) });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    // Geçiş günü olmayan AsilPOS şubesi
    await db.insert(s.branches).values({ id: "kadikoy", name: "Kadıköy", kind: "fiziksel", posSource: "asilpos", openedOn: null, sortOrder: 4, features: ["yemek_karti"] }).onConflictDoNothing();
    baglantiRoute = await import("../src/app/api/panel/pos/baglanti/route");
    modposRoute = await import("../src/app/api/panel/pos/modpos-gunler/route");
    isaretler = await import("../src/server/asilpos/modpos-isaret");
    gecmis = await import("../src/server/asilpos/modpos-gecmis");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "marina", { secret: KEY_M, switchDay: SWITCH }, "test"));
    await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "kadikoy", { secret: KEY_K }, "test"));
    const branch = await import("../src/server/asilpos/branch");
    branch.forgetPosBranches();
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE modpos_imports, modpos_import_days, modpos_cash_sheets, cash_reports, sales_lines RESTART IDENTITY CASCADE`);
    await db.execute(sql`DELETE FROM integration_state WHERE key LIKE 'pos_modpos_kasa:%' OR key IN ('sales.coverage', 'sales.coverage.sube')`);
    afters.length = 0;
    infos.length = 0;
  });

  test("bağlantı yanıtı: geçiş günü olan şubede modpos.isaret; olmayan şubede alan yok; eski alanlar ve özet aynı", async () => {
    const { dagitilanBaglantilar } = await import("../src/lib/asilpos/baglanti-dagitim");
    const m = await askBaglanti(KEY_M, { sube: "marina" });
    assert.equal(m.status, 200);
    assert.deepEqual(Object.keys(m.body!).sort(), ["baglanti", "menu", "modpos", "ok", "surum"]);
    assert.match(m.body!.modpos!.isaret, /^[A-Za-z0-9._:-]{1,64}$/);
    assert.deepEqual(Object.keys(m.body!.modpos!), ["isaret"]);
    const beklenen = dagitilanBaglantilar(process.env, { site: true });
    assert.deepEqual([m.body!.ok, m.body!.surum, m.body!.baglanti], [true, beklenen.surum, beklenen.baglanti], "özet ve bağlantı değerleri aynı");
    const k = await askBaglanti(KEY_K, { sube: "kadikoy" });
    assert.equal(k.status, 200);
    assert.ok(!("modpos" in k.body!), "geçiş günü yok: alan gitmez");
    assert.deepEqual(Object.keys(k.body!).sort(), ["baglanti", "menu", "ok", "surum"]);
    // Bağlantı ucunun günlük satırı değişmedi (tek satır, eski kalıp)
    assert.ok(infos.every((l) => l.startsWith("[asilpos baglanti] ")), infos.join("\n"));
  });

  test("işaret: yeni içe aktarma, Geri al, penceredeki kasa raporu ve föy değişince değişir; değişmeyince aynı", async () => {
    const bos = await isaret();
    assert.ok(bos, "boş dönemde de işaret var");
    assert.equal(await isaret(), bos, "hiçbir şey değişmedi");
    // Pencere dışındaki (geçiş günü ve sonrası) rapor işareti oynatmaz
    await report(SWITCH, 500);
    assert.equal(await isaret(), bos, "geçiş günündeki rapor dönemin değil");
    // Başka şubenin içe aktarması da oynatmaz
    await gecmis.writeModposImport(db, { branchId: "tuzla", days: [gun("2026-11-20", 10)], by: "Yönetici", fileName: null });
    assert.equal(await isaret(), bos, "Tuzla'nın içe aktarması Marina'nın işaretini değiştirmez");

    const ice = await importDays([gun("2026-11-18", 100), gun("2026-11-19", 200)]);
    const i1 = await isaret();
    assert.notEqual(i1, bos, "yeni içe aktarma");
    assert.equal(await isaret(), i1);
    await gecmis.undoModposImport(db, ice.batch);
    const i2 = await isaret();
    assert.notEqual(i2, i1, "Geri al");
    assert.notEqual(i2, bos, "geri alınan içe aktarma da işarette (kayıt kalır)");

    await report("2026-11-20", 300);
    const i3 = await isaret();
    assert.notEqual(i3, i2, "penceredeki yeni rapor");
    await db.update(s.cashReports).set({ card: 350, zTotal: 350 }).where(eq(s.cashReports.date, "2026-11-20"));
    const i4 = await isaret();
    assert.notEqual(i4, i3, "düzeltilen rapor (güncellenme anı yazılmasa da)");
    assert.equal(await isaret(), i4);

    await db.insert(s.modposCashSheets).values({ day: "2026-11-15", branchId: "marina", sheet: {} as never, state: "KAPALI", fingerprint: "f1" });
    const i5 = await isaret();
    assert.notEqual(i5, i4, "saklanan föy");
    await db.update(s.modposCashSheets).set({ fingerprint: "f2", revision: 2 }).where(eq(s.modposCashSheets.day, "2026-11-15"));
    const i6 = await isaret();
    assert.notEqual(i6, i5, "föyün içeriği değişti");

    // Dönemin listesi: bağlı ürünün adı ya da boyu değişince (ucun ürün bloğu değişir) işaret de değişir
    const [kategori] = await db.insert(s.categories).values({ name: "İşaret testi" }).returning({ id: s.categories.id });
    const [urun] = await db.insert(s.products).values({ categoryId: kategori.id, name: "Latte", size: "M" }).returning({ id: s.products.id, name: s.products.name, size: s.products.size });
    await db.insert(s.months).values({ month: "2026-11", branchId: "marina" }).onConflictDoNothing();
    await db.insert(s.salesLines).values({ month: "2026-11", branchId: "marina", posName: "LATTE M", qty: 3, revenue: 300, productId: urun.id });
    const i7 = await isaret();
    assert.notEqual(i7, i6, "yeni liste satırı");
    await db.update(s.products).set({ name: `${urun.name} (yeni ad)` }).where(eq(s.products.id, urun.id));
    const i8 = await isaret();
    assert.notEqual(i8, i7, "bağlı ürünün adı");
    await db.update(s.products).set({ size: urun.size === "L" ? "M" : "L" }).where(eq(s.products.id, urun.id));
    const i9 = await isaret();
    assert.notEqual(i9, i8, "bağlı ürünün boyu");
    await db.update(s.products).set({ name: urun.name, size: urun.size }).where(eq(s.products.id, urun.id));

    // Listenin son günü: yalnız Marina'nın kendi kapsamı ve dönemin ayları
    const kapsam = (key: string, value: unknown) =>
      db.insert(s.integrationState).values({ key, value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
    await kapsam("sales.coverage.sube", { marina: { "2026-11": "2026-11-20" } });
    const k1 = await isaret();
    await kapsam("sales.coverage.sube", { marina: { "2026-11": "2026-11-21" } });
    assert.notEqual(await isaret(), k1, "Marina'nın kendi kapsamı");
    await kapsam("sales.coverage.sube", { marina: { "2026-11": "2026-11-20" } });
    assert.equal(await isaret(), k1);
    // Tuzla'nın kaydı, ortak kaydın Aralık'ı (pencere dışı) ve Marina'nın kendi kaydı olan ayda ortak kayıt oynatmaz
    await kapsam("sales.coverage.sube", { marina: { "2026-11": "2026-11-20" }, tuzla: { "2026-11": "2026-11-25", "2026-12": "2026-12-05" } });
    await kapsam("sales.coverage", { "2026-11": "2026-11-25", "2026-12": "2026-12-05" });
    assert.equal(await isaret(), k1, "öteki şubenin ve pencere dışının Satışlar yüklemesi");
  });

  test("ay ay ürün listeleri: ürün satırı (adet, tutar, ad, silme; önceki ayda da) ve ayın kapsamı değişince işaret ve urunlerAylik değişir; Tuzla'nın satırı ikisini de oynatmaz", async () => {
    type Ay = { ay: string; from: string; to: string; tam: boolean; rows: { ad: string; boy: string | null; adet: number; tutar: number }[] };
    const aylik = async () => {
      const r = await askModpos(KEY_M, { sube: "marina" });
      assert.equal(r.status, 200);
      return (r.body as unknown as { urunlerAylik: Ay[] }).urunlerAylik;
    };
    await db.insert(s.months).values([
      { month: "2026-08", branchId: "marina" },
      { month: "2026-11", branchId: "marina" },
      { month: "2026-11", branchId: "tuzla" },
    ]).onConflictDoNothing();
    const [agu] = await db.insert(s.salesLines).values({ month: "2026-08", branchId: "marina", posName: "ESPRESSO", qty: 10, revenue: 900 }).returning({ id: s.salesLines.id });
    await db.insert(s.salesLines).values({ month: "2026-11", branchId: "marina", posName: "LATTE", qty: 3, revenue: 300 });
    const i0 = await isaret();
    assert.deepEqual(
      (await aylik()).map((m) => [m.ay, m.rows]),
      [
        ["2026-08", [{ ad: "ESPRESSO", boy: null, adet: 10, tutar: 900 }]],
        ["2026-11", [{ ad: "LATTE", boy: null, adet: 3, tutar: 300 }]],
      ],
    );
    assert.equal(await isaret(), i0, "okumak işareti oynatmaz");

    const adim = async (neden: string, degistir: () => Promise<unknown>, beklenen: Ay["rows"] | null) => {
      const once = await isaret();
      await degistir();
      const sonra = await isaret();
      assert.notEqual(sonra, once, neden);
      assert.equal(await isaret(), sonra, `${neden}: kararlı`);
      const a = (await aylik()).find((m) => m.ay === "2026-08");
      assert.deepEqual(a?.rows ?? null, beklenen, `${neden}: Ağustos bloğu`);
    };
    await adim("Ağustos satırının adedi", () => db.update(s.salesLines).set({ qty: 12 }).where(eq(s.salesLines.id, agu.id)), [{ ad: "ESPRESSO", boy: null, adet: 12, tutar: 900 }]);
    await adim("Ağustos satırının tutarı", () => db.update(s.salesLines).set({ revenue: 1_080 }).where(eq(s.salesLines.id, agu.id)), [{ ad: "ESPRESSO", boy: null, adet: 12, tutar: 1_080 }]);
    await adim("Ağustos satırının adı", () => db.update(s.salesLines).set({ posName: "DOUBLE ESPRESSO" }).where(eq(s.salesLines.id, agu.id)), [{ ad: "DOUBLE ESPRESSO", boy: null, adet: 12, tutar: 1_080 }]);
    await adim("Ağustos satırı silindi", () => db.delete(s.salesLines).where(eq(s.salesLines.id, agu.id)), null);

    // Tuzla'nın aynı aya satırı Marina'nın işaretini ve bloklarını oynatmaz
    const i1 = await isaret();
    const a1 = await aylik();
    await db.insert(s.salesLines).values({ month: "2026-11", branchId: "tuzla", posName: "TUZLA LATTE", qty: 500, revenue: 100_000 });
    assert.equal(await isaret(), i1, "Tuzla'nın satırı");
    assert.deepEqual(await aylik(), a1, "Tuzla'nın satırı Marina'nın ay bloklarına girmez");

    // Ayın kapsamı (Marina'nın kendi kaydı): işaret ve ayın `to`'su birlikte değişir
    await db.insert(s.integrationState).values({ key: "sales.coverage.sube", value: { marina: { "2026-11": "2026-11-15" } } });
    const i2 = await isaret();
    assert.notEqual(i2, i1, "Marina'nın kapsamı");
    assert.deepEqual((await aylik()).map((m) => [m.ay, m.to]), [["2026-11", "2026-11-15"]]);
  });

  test("işaret okunamazsa bağlantı alanı null (yanıtın gerisi döner); geçiş günü yoksa null", async () => {
    const bozuk = {
      select: db.select.bind(db),
      execute: async () => {
        throw new Error("bağlantı koptu");
      },
    } as unknown as DB;
    const saved = console.error;
    console.error = () => {};
    try {
      assert.equal(await isaretler.baglantiModpos(bozuk, "marina"), null);
    } finally {
      console.error = saved;
    }
    assert.equal(await isaretler.baglantiModpos(db, "kadikoy"), null);
    assert.match((await isaretler.baglantiModpos(db, "marina"))!.isaret, /^[0-9a-f]{16}$/);
  });

  test("Eski kasa dönemi ucu: 200'den sonra kasanın son çekimi yazılır; hata yanıtında yazılmaz; her istek tek günlük satırı", async () => {
    await importDays([gun("2026-11-18", 100), gun("2026-11-19", 200)]);
    await report("2026-11-20", 300);
    const bekleyen = await isaret();
    infos.length = 0;

    for (const [key, q, status] of [
      [null, { sube: "marina" }, 401],
      [KEY_M, { sube: "tuzla" }, 409],
      [KEY_M, {}, 400],
    ] as const) {
      const r = await askModpos(key, q);
      assert.deepEqual([r.status, r.afters], [status, 0], `${status}`);
    }
    assert.equal(await state("pos_modpos_kasa:marina"), null, "hata yanıtında yazılmaz");
    assert.equal(infos.length, 3, infos.join("\n"));
    assert.match(infos[0], /^\[asilpos modpos\] anahtar=- sube=marina durum=401 gun=0 /);
    assert.match(infos[1], /^\[asilpos modpos\] anahtar=marina sube=tuzla durum=409 gun=0 /);
    assert.match(infos[2], /^\[asilpos modpos\] anahtar=marina sube=- durum=400 gun=0 /);

    infos.length = 0;
    const ok = await askModpos(KEY_M, { sube: "marina" });
    assert.deepEqual([ok.status, ok.afters], [200, 1]);
    // Yanıtın biçimi aynı
    assert.deepEqual(Object.keys(ok.body!).sort(), ["days", "now", "sube", "switchDay", "urunler", "urunlerAylik", "version"]);
    assert.deepEqual(ok.body!.days!.map((d) => d.kaynak), ["ice_aktarim", "ice_aktarim", "kasa_raporu"]);
    assert.deepEqual(infos, ["[asilpos modpos] anahtar=marina sube=marina durum=200 gun=3 kaynak=kasa_raporu:1,foy:0,ice_aktarim:2 gecis=2026-11-22 urun=0"]);
    for (const l of infos) assert.ok(!l.includes(KEY_M) && !l.includes("Ayşe") && !l.includes("Yönetici"), "sır ve kişi adı yok");
    const kayit = readModposKasa(await state("pos_modpos_kasa:marina"));
    assert.ok(kayit, "kayıt yazıldı");
    assert.deepEqual([kayit!.gun, kayit!.isaret], [3, bekleyen]);
    assert.ok(Math.abs(Date.parse(kayit!.at) - Date.now()) < 60_000, "anı şimdi");
    assert.equal(await state("pos_modpos_kasa:tuzla"), null, "yalnız anahtarın şubesine");
  });

  test("kart: henüz almadı → aldı → yeni içe aktarmayı henüz almadı → aldı; geçiş günü olmayan şubenin satırı yok", async () => {
    const satir = async () => {
      const [m, k] = await isaretler.loadModposKasaDurumlari(db, ["marina", "kadikoy"]);
      assert.deepEqual([k.branchId, k.switchDay, k.isaret], ["kadikoy", null, null], "geçiş günü yok (kart satır göstermez)");
      assert.equal(m.switchDay, SWITCH);
      return modposKasaSatiri({ name: "Marina", kayit: m.kayit, isaret: m.isaret, zaman: "30.11.2026 10:30" });
    };
    await importDays([gun("2026-11-18", 100)]);
    assert.deepEqual(await satir(), { tone: "mute", text: "Marina: Kasa henüz almadı" });
    await askModpos(KEY_M, { sube: "marina" });
    assert.deepEqual(await satir(), { tone: "ok", text: "Marina kasası bu geçmişi 30.11.2026 10:30'da aldı (1 gün)" });
    await importDays([gun("2026-11-19", 200)]);
    const yeni = await satir();
    assert.equal(yeni.tone, "warn");
    assert.match(yeni.text, /Kasa yeni içe aktarmayı henüz almadı; en geç 10 dakika içinde alır$/);
    await askModpos(KEY_M, { sube: "marina" });
    assert.deepEqual(await satir(), { tone: "ok", text: "Marina kasası bu geçmişi 30.11.2026 10:30'da aldı (2 gün)" });
  });
});
