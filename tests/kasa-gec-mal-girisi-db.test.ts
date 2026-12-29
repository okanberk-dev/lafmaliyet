// Kasadan geç gelen mal girişi (docs/ASILPOS.md › Kasadan mal girişi): panel kapalıyken kasada bekleyen giriş, panel açılınca
// ait olduğu iş gününe yazılır, en çok 14 gün geriye. Gerçek Postgres'te: gün sınırı (ileri gün ve takvimde olmayan gün
// yok), yönetici aynı malı panelden eski tarihle yazsaydı çıkacak stokla aynı miktar ve değer, açık dönemin başından önceki
// gün, sayımdan sonraki yeniden gönderim, aynı mal bu arada panelden yazıldıysa işlem geçmişindeki uyarı; bugünün ve dünün
// girişinde hiçbir şey değişmez. Mühürlü dönem: tests/stok-defteri-muhur-yazim-db.test.ts.
//
// Kendi geçici veritabanını açar (STOK_DEFTERI_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_DEFTERI_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/kasa-gec-mal-girisi-db.test.ts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { signedHeaders } from "../src/lib/karaoke/signature";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_DEFTERI_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const DB_NAME = `laffogato_kasa_gec_giris_${process.pid}`;
const SECRET = "test-secret-0123456789-abcdefghijklmnop";
/** 5 Ocak 2027 öğlen (İstanbul): Marina'nın defteri 1 Ocak'tan açık (Aralık sayımı); 14 gün öncesi 22 Aralık */
const NOW = new Date("2027-01-05T12:00:00+03:00");

describe("kasadan geç gelen mal girişi", { skip: !SERVER_URL && "STOK_DEFTERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let ep: typeof import("../src/server/asilpos/stok-girisi");
  let panel: typeof import("../src/server/actions/stok-girisi");
  let reader: typeof import("../src/server/data/stok-defteri");
  let kahve = 0;
  let sut = 0;

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: NOW });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "gec-giris-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    const [a] = await db.insert(s.users).values({ email: "yonetici@ornek.test", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    const me = async () => ({ ...a, branchId: null });
    stub(require.resolve("../src/server/auth/dal"), { requireUser: me, getCurrentUser: me, ...dalCapabilities(me), requireAdmin: me });
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    const malzeme = (name: string, unit: "gr" | "ml", countUnit: "KG" | "LT", sortOrder: number) =>
      ({ name, category: "Kahve", unit, packagePrice: 500, packageSize: 1000, priceSource: "manual" as const, countUnit, countGroup: "KAHVE & ÇAY" as const, sortOrder });
    [{ id: kahve }, { id: sut }] = await db.insert(s.ingredients).values([malzeme("Espresso çekirdeği", "gr", "KG", 1), malzeme("Süt", "ml", "LT", 2)]).returning({ id: s.ingredients.id });
    await db.insert(s.months).values({ month: "2026-12", branchId: "marina" });
    await db.insert(s.stockCounts).values([
      { month: "2026-12", branchId: "marina", ingredientId: kahve, qty: 2, factor: 1000, countedBy: "Ayşe" },
      { month: "2026-12", branchId: "marina", ingredientId: sut, qty: 4, factor: 1000, countedBy: "Ayşe" },
    ]);
    await db.insert(s.stockLedgerPeriods).values({ branchId: "marina", openingCountMonth: "2026-12", startsOn: "2027-01-01", status: "acik", createdBy: "test" });
    ep = await import("../src/server/asilpos/stok-girisi");
    panel = await import("../src/server/actions/stok-girisi");
    reader = await import("../src/server/data/stok-defteri");
  });

  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });
  afterEach(async () => {
    mock.timers.setTime(NOW.getTime());
    await db.delete(s.stockEntries);
    await db.delete(s.activityLog);
  });

  const kasa = async (gun: string, anahtar: string, o: { sube?: string; not?: string; kalemler?: [number, number, string, number][] } = {}) => {
    const sube = o.sube ?? "marina";
    const url = new URL(`https://panel.ornek.test/api/panel/pos/stok/giris?sube=${sube}`);
    const kalemler = (o.kalemler ?? [[kahve, 2, "KG", 1000]]).map(([malzeme, miktar, birim, carpan]) => ({ malzeme, miktar, birim, carpan }));
    const body = JSON.stringify({ sube, gun, anahtar, kisi: "Ayşe", not: o.not, kalemler });
    const now = new Date();
    const h = signedHeaders(SECRET, "POST", url, body, now.getTime());
    const r = await ep.receivePosStockEntry({ branchId: sube, secret: SECRET, url, body, timestamp: h["x-laf-timestamp"], signature: h["x-laf-signature"], now }, { db, limiter: { hit: () => true } });
    return [r.status, r.body] as const;
  };
  const YAZILDI = [200, { ok: true, kayit: 1, tekrar: false }];
  const GUN = [400, { error: "invalid", field: "gun" }];
  const DONEM = [400, { error: "invalid", field: "donem" }];
  const gunler = async () => (await db.select({ date: s.stockEntries.date }).from(s.stockEntries).orderBy(s.stockEntries.date)).map((r) => r.date);
  const gecmis = async () => (await db.select({ detail: s.activityLog.detail }).from(s.activityLog).orderBy(s.activityLog.id)).map((r) => r.detail);
  const eldeki = async (id: number) => {
    const l = (await reader.loadLedgerView("marina")).lines.find((x) => x.ingredientId === id)!;
    return { qty: l.qty, value: Math.round(l.value * 1e6) / 1e6 };
  };

  test("gün sınırı: 14 gün geriye kadar kabul, daha eskisi, ileri gün ve takvimde olmayan gün bugünkü yanıtla reddedilir", async () => {
    // Tuzla'da sürekli stok dönemi yok: yalnız gün kuralı konuşur
    const tuzla = (gun: string, anahtar: string) => kasa(gun, anahtar, { sube: "tuzla" });
    assert.deepEqual(await tuzla("2027-01-05", "gec-sinir-0"), YAZILDI, "bugün");
    assert.deepEqual(await tuzla("2027-01-04", "gec-sinir-1"), YAZILDI, "dün");
    assert.deepEqual(await tuzla("2027-01-03", "gec-sinir-2"), YAZILDI, "önceki gün");
    assert.deepEqual(await tuzla("2026-12-22", "gec-sinir-14"), YAZILDI, "14 gün önce");
    assert.deepEqual(await tuzla("2026-12-21", "gec-sinir-15"), GUN, "15 gün önce");
    assert.deepEqual(await tuzla("2027-01-06", "gec-ileri-1"), GUN, "yarın");
    assert.deepEqual(await tuzla("2026-12-32", "gec-bozuk-1"), GUN, "takvimde yok");
    assert.deepEqual(await tuzla("2026-12-00", "gec-bozuk-2"), GUN, "takvimde yok");
    assert.deepEqual(await gunler(), ["2026-12-22", "2027-01-03", "2027-01-04", "2027-01-05"], "her giriş kendi gününe");
  });

  test("iş günü 05:00'te değişir: gece yarısından sonra takvimin günü henüz ileri gündür", async () => {
    mock.timers.setTime(new Date("2027-01-05T02:00:00+03:00").getTime());
    assert.deepEqual(await kasa("2027-01-05", "gec-gece-1", { sube: "tuzla" }), GUN);
    assert.deepEqual(await kasa("2026-12-21", "gec-gece-2", { sube: "tuzla" }), YAZILDI, "iş günü 4 Ocak: 14 gün önce 21 Aralık");
  });

  test("stok: geç gelen giriş, yöneticinin panelden aynı günle yazdığı girişle aynı miktarı ve değeri verir; sonraki sayım ve maliyet aynı", async () => {
    const once = await eldeki(kahve);
    assert.equal(once.qty, 2000, "başlangıç 2 KG");
    // Araya tutarlı bir alış: geç giriş kendisinden önceki son alış fiyatıyla değerlenir, sonrakiyle değil
    const tutarli = { kind: "giris" as const, date: "2027-01-03", supplier: null, note: null, branchId: "marina", clientKey: "tutarli-alis-0001", lines: [{ ingredientId: kahve, qty: 1, unit: "KG", factor: 1000, amount: 900 }] };
    assert.equal((await panel.addStockEntries(tutarli)).ok, true);
    assert.deepEqual(await kasa("2027-01-02", "gec-stok-0001"), YAZILDI);
    const kasadan = await eldeki(kahve);
    assert.equal(kasadan.qty, 5000);
    await db.delete(s.stockEntries).where(eq(s.stockEntries.source, "kasa"));
    const elle = await panel.addStockEntries({ ...tutarli, date: "2027-01-02", clientKey: "elle-giris-0001", lines: [{ ...tutarli.lines[0], qty: 2, amount: null }] });
    assert.equal(elle.ok, true);
    assert.deepEqual(await eldeki(kahve), kasadan);
  });

  test("sayılmış gün: açık dönemin başından önceki gün yazılmaz (mal o sayımda sayıldı), stok değişmez; panel de aynısını yapar", async () => {
    const once = await eldeki(kahve);
    // `gun` değil: kasa `gun`a "panelden girin" der, panel de o güne yazmaz; bugünün tarihiyle girilen mal iki kez sayılırdı
    assert.deepEqual(await kasa("2026-12-31", "gec-sayim-0001"), DONEM);
    assert.deepEqual(await kasa("2026-12-20", "gec-sayim-0002"), DONEM, "14 günden eski sayılmış gün de");
    assert.deepEqual(await kasa("2027-01-06", "gec-sayim-0003"), GUN, "ileri gün");
    const elle = await panel.addStockEntries({ kind: "giris", date: "2026-12-31", supplier: null, note: null, branchId: "marina", clientKey: "elle-sayim-0001", lines: [{ ingredientId: kahve, qty: 2, unit: "KG", factor: 1000, amount: null }] });
    assert.equal(elle.ok, false);
    assert.deepEqual(await gunler(), []);
    assert.deepEqual(await eldeki(kahve), once);
  });

  test("tekrar: kabul edilen girişin yanıtı yolda kaldıysa 20 gün sonra da 'tekrar'; ikinci kayıt ve ikinci geçmiş satırı yok", async () => {
    assert.deepEqual(await kasa("2027-01-02", "gec-tekrar-0001"), YAZILDI);
    mock.timers.setTime(new Date("2027-01-25T12:00:00+03:00").getTime());
    assert.deepEqual(await kasa("2027-01-02", "gec-tekrar-0001"), [200, { ok: true, kayit: 1, tekrar: true }]);
    assert.deepEqual(await gunler(), ["2027-01-02"]);
    assert.equal((await gecmis()).length, 1);
  });

  test("aynı mal bu arada panelden yazıldıysa: giriş yine yazılır, işlem geçmişi hangi malın iki kez girilmiş olabileceğini söyler", async () => {
    const elle = (date: string, ingredientId: number, qty: number, unit: string, clientKey: string) =>
      panel.addStockEntries({ kind: "giris", date, supplier: null, note: null, branchId: "marina", clientKey, lines: [{ ingredientId, qty, unit, factor: unit === "gr" ? 1 : 1000, amount: null }] });
    // Personel kesintiden sonra bugünün tarihiyle yazdı; miktar aynı, birim başka (2 KG = 2000 gr)
    assert.equal((await elle("2027-01-05", kahve, 2000, "gr", "elle-ayni-0001")).ok, true);
    assert.equal((await elle("2027-01-04", sut, 3, "LT", "elle-baska-001")).ok, true);
    await db.delete(s.activityLog);
    assert.deepEqual(await kasa("2027-01-02", "gec-cift-0001", { kalemler: [[kahve, 2, "KG", 1000], [sut, 5, "LT", 1000]] }), [200, { ok: true, kayit: 2, tekrar: false }]);
    assert.deepEqual(await gecmis(), ["2027-01-02: Espresso çekirdeği 2 KG, Süt 5 LT · kasadan 3 gün geç geldi · aynı miktar panelden de girilmiş, iki kez sayılmış olabilir: Espresso çekirdeği 2 KG"]);
  });

  test("uzun notlu geç giriş: çift sayılma uyarısı işlem geçmişinin sınırında kesilmez, not sonda kalır", async () => {
    await db.insert(s.stockEntries).values({ branchId: "marina", kind: "giris", ingredientId: kahve, qty: 2000, enteredQty: 2, enteredUnit: "KG", factor: 1000, createdByName: "Mehmet", date: "2027-01-02", source: "panel" });
    assert.deepEqual(await kasa("2027-01-02", "gec-uzun-0001", { not: "Tedarikçi notu ".repeat(20).trim(), kalemler: [2, 3, 4, 5, 6, 7].map((n) => [kahve, n, "KG", 1000]) }), [200, { ok: true, kayit: 6, tekrar: false }]);
    const [satir] = await gecmis();
    assert.match(satir!, / · kasadan 3 gün geç geldi · aynı miktar panelden de girilmiş, iki kez sayılmış olabilir: Espresso çekirdeği 2 KG · Tedarikçi notu/);
  });

  test("geç giriş: iptal edilmiş, daha eski ya da kasanın kendi kaydı çift sayılmaz; satır yalnız geç geldiğini söyler", async () => {
    const satir = { branchId: "marina", kind: "giris" as const, ingredientId: kahve, qty: 2000, enteredQty: 2, enteredUnit: "KG", factor: 1000, createdByName: "Mehmet" };
    await db.insert(s.stockEntries).values([
      { ...satir, date: "2027-01-02", source: "panel", voidedAt: new Date(), voidedBy: "Yönetici", voidReason: "Yanlış girildi" },
      { ...satir, date: "2027-01-01", source: "panel" },
      { ...satir, date: "2027-01-02", source: "kasa" },
      { ...satir, date: "2027-01-02", source: "panel", kind: "duzeltme", qty: -2000, enteredQty: -2 },
    ]);
    assert.deepEqual(await kasa("2027-01-02", "gec-tek-00001"), YAZILDI);
    assert.deepEqual(await gecmis(), ["2027-01-02: Espresso çekirdeği 2 KG · kasadan 3 gün geç geldi"]);
  });

  /** Yazılan satırların anı sunucunun saatinden gelir; testin saatine çekilir (geç mi geldi oradan anlaşılır) */
  const saatle = () => db.update(s.stockEntries).set({ createdAt: new Date() });
  const uyari = (gun: string, gec: number, kalem = "") => `${gun}: Espresso çekirdeği 2 KG · kasadan ${gec} gün geç geldi${kalem ? ` · aynı miktar panelden de girilmiş, iki kez sayılmış olabilir: ${kalem}` : ""}`;

  test("panelin bir kaydı bir kez eşleşir: 2 KG'lik tek panel girişi üç ayrı geç girişten yalnız ilkini işaretler", async () => {
    const satir = { branchId: "marina", kind: "giris" as const, ingredientId: kahve, qty: 2000, enteredQty: 2, enteredUnit: "KG", factor: 1000, createdByName: "Mehmet" };
    // Zamanında gelmiş kasa girişi panelin kaydını kapmaz
    await db.insert(s.stockEntries).values({ ...satir, date: "2027-01-05", source: "kasa" });
    await db.insert(s.stockEntries).values({ ...satir, date: "2027-01-05", source: "panel" });
    await saatle();
    for (const [i, gun] of (["2027-01-01", "2027-01-02", "2027-01-03"] as const).entries()) {
      mock.timers.setTime(NOW.getTime() + (i + 1) * 60_000);
      assert.deepEqual(await kasa(gun, `gec-birkez-000${i}`), YAZILDI);
      await db.update(s.stockEntries).set({ createdAt: new Date() }).where(eq(s.stockEntries.date, gun));
    }
    assert.deepEqual(await gecmis(), [uyari("2027-01-01", 4, "Espresso çekirdeği 2 KG"), uyari("2027-01-02", 3), uyari("2027-01-03", 2)]);
    // Yönetici fazlalığı (kasanınkini) iptal etti: panelin kaydı o malındır, yeni geç giriş yine işaretlenmez
    await db.update(s.stockEntries).set({ voidedAt: new Date(), voidedBy: "Yönetici", voidReason: "İki kez" }).where(eq(s.stockEntries.date, "2027-01-01"));
    mock.timers.setTime(NOW.getTime() + 5 * 60_000);
    assert.deepEqual(await kasa("2027-01-03", "gec-birkez-0009"), YAZILDI);
    assert.equal((await gecmis()).at(-1), uyari("2027-01-03", 2));
  });

  test("aynı girişin iki kalemi panelin iki ayrı kaydıyla eşleşir; kaydı kalmayan kalem işaretlenmez", async () => {
    const satir = { branchId: "marina", kind: "giris" as const, ingredientId: kahve, qty: 2000, enteredQty: 2, enteredUnit: "KG", factor: 1000, createdByName: "Mehmet", source: "panel" as const };
    await db.insert(s.stockEntries).values([{ ...satir, date: "2027-01-04" }, { ...satir, date: "2027-01-05" }]);
    await saatle();
    assert.deepEqual(await kasa("2027-01-02", "gec-uckalem-001", { kalemler: Array.from({ length: 3 }, () => [kahve, 2, "KG", 1000] as [number, number, string, number]) }), [200, { ok: true, kayit: 3, tekrar: false }]);
    assert.match((await gecmis())[0] ?? "", / · aynı miktar panelden de girilmiş, iki kez sayılmış olabilir: Espresso çekirdeği 2 KG, Espresso çekirdeği 2 KG$/);
  });

  test("açık artı düzeltmeyle kapatıldıysa da işaretlenir; eksi düzeltme sayılmaz", async () => {
    const duzelt = (qty: number, clientKey: string) =>
      panel.addStockEntries({ kind: "duzeltme", date: "2027-01-05", supplier: null, note: "kasa girişi gelmedi", branchId: "marina", clientKey, lines: [{ ingredientId: kahve, qty, unit: "KG", factor: 1000, amount: null }] });
    assert.equal((await duzelt(-2, "eksi-duzelt-001")).ok, true);
    await db.delete(s.activityLog);
    assert.deepEqual(await kasa("2027-01-02", "gec-duzelt-0001"), YAZILDI);
    assert.equal((await duzelt(2, "arti-duzelt-001")).ok, true);
    await db.delete(s.activityLog).where(eq(s.activityLog.action, "Stok düzeltmesi"));
    assert.deepEqual(await kasa("2027-01-03", "gec-duzelt-0002"), YAZILDI);
    assert.deepEqual((await gecmis()).filter((d) => d?.includes("geç geldi")), [uyari("2027-01-02", 3), uyari("2027-01-03", 2, "Espresso çekirdeği 2 KG")]);
  });

  test("bugünün ve dünün girişi: işlem geçmişi satırı bugünkü gibi, panelde aynı mal yazılı olsa da", async () => {
    await db.insert(s.stockEntries).values({ branchId: "marina", date: "2027-01-04", kind: "giris", ingredientId: kahve, qty: 2000, enteredQty: 2, enteredUnit: "KG", factor: 1000, source: "panel", createdByName: "Mehmet" });
    assert.deepEqual(await kasa("2027-01-04", "gec-dun-00001"), YAZILDI);
    assert.deepEqual(await kasa("2027-01-05", "gec-bugun-0001"), YAZILDI);
    assert.deepEqual(await gecmis(), ["2027-01-04: Espresso çekirdeği 2 KG", "2027-01-05: Espresso çekirdeği 2 KG"]);
  });
});
