// Ürünler › "Kasada var, panelde yok" (HER-ÜRÜN panel payı; kasa K7), gerçek Postgres'te:
// - kasanın listesi şubenin satırına yazılır; daha eski anlı liste yenisini ezmez;
// - panelle karşılaştırma: POS adı hafızasıyla bağlı ürün listede yok, aynı adlı panel ürünü "Bağla", ikizli eylemsiz;
// - "Panele al": kasası menüyü siteden alan şubede ürün o şubenin menüsünde, menüyü panelden de alan (geçiş dönemi)
//   şubede şubesiz açılır; fiyat kasanın listesinden; satır adı hafızaya yazılır, ürünsüz geçmiş satırlar bağlanır;
//   İşlem geçmişi; ikizli ve panelde aynı adla olan ürün alınmaz;
// - "Bağla": satır adları aynı adlı panel ürününe (M → M, L → L).
//
// KASADA_VAR_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını açar, sonunda siler.
// Çalıştırma: KASADA_VAR_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/kasada-var-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, desc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { YerelUrun, YerelUrunListesi } from "../src/lib/asilpos/yerel-urunler";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.KASADA_VAR_TEST_DATABASE_URL;
const DB_NAME = `lm_kasada_var_${process.pid}`;

const urun = (id: string, name: string, over: Partial<YerelUrun> = {}): YerelUrun => ({
  id,
  name,
  category: "Sıcak içecekler",
  posNames: [name.toLocaleUpperCase("tr-TR")],
  price: 90,
  priceL: null,
  kdv: 10,
  active: true,
  hidden: false,
  twin: null,
  ...over,
});
const liste = (at: string, items: YerelUrun[]): YerelUrunListesi => ({ version: 1, at, total: items.length, truncated: 0, twins: 0, items });

describe("Kasada var, panelde yok: veritabanında", { skip: !SERVER_URL && "KASADA_VAR_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let kayit: typeof import("../src/server/asilpos/yerel-urunler-kayit");
  let core: typeof import("../src/server/asilpos/yerel-urunler");
  let actions: typeof import("../src/server/actions/kasada-var");
  let category = 0;
  const me = { id: 0, name: "Deneme Yönetici", email: "yonetici@ornek.test", role: "admin" as const, branchId: null };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "kasada-var-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    const [a] = await db.insert(s.users).values({ email: me.email, name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me.id = a.id;
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin: async () => me, getCurrentUser: async () => me });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    kayit = await import("../src/server/asilpos/yerel-urunler-kayit");
    core = await import("../src/server/asilpos/yerel-urunler");
    actions = await import("../src/server/actions/kasada-var");
    // Marina menüsünü panelden de alıyor (geçiş dönemi); Tuzla siteden (varsayılan)
    const { writeMenuKaynagi } = await import("../src/server/asilpos/menu");
    await db.transaction((tx) => writeMenuKaynagi(tx, "marina", "karma", "test"));
    const [c] = await db.insert(s.categories).values({ name: "Sıcak içecekler", sortOrder: 1 }).returning({ id: s.categories.id });
    category = c.id;
    await db.insert(s.products).values([
      { categoryId: category, name: "Latte", size: "M", price: 150, sortOrder: 1 },
      { categoryId: category, name: "Latte", size: "L", price: 170, sortOrder: 2 },
      { categoryId: category, name: "Ihlamur", size: "Tek", price: 80, sortOrder: 3 },
    ]);
    const [ihlamur] = await db.select({ id: s.products.id }).from(s.products).where(eq(s.products.name, "Ihlamur"));
    await db.insert(s.posMappings).values({ posName: "IHLAMUR", productId: ihlamur.id, isService: false });
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const items = [
    urun("01PAPATYA", "PAPATYA ÇAYI", { posNames: ["PAPATYA ÇAYI M", "PAPATYA ÇAYI L"], price: 90, priceL: 110 }),
    urun("01IHLAMUR", "Ihlamur", { posNames: ["IHLAMUR"] }),
    urun("01LATTE", "Latte", { posNames: ["LATTE KASA M", "LATTE KASA L"], price: 150, priceL: 170 }),
    urun("01LOTUS", "LOTUS MAGNOLYA", { twin: { source: "laffogato", name: "Lotus Magnolia", siteMenuId: "mnu-0123", panelId: null, count: 1, hidden: false } }),
  ];

  test("liste şubenin satırına yazılır; daha eski anlı liste yenisini ezmez", async () => {
    assert.equal(await kayit.saveYerelUrunler(db, "tuzla", liste("2026-12-03T21:00:00.000Z", items)), true);
    assert.equal(await kayit.saveYerelUrunler(db, "tuzla", liste("2026-12-02T21:00:00.000Z", [])), false, "eski liste yazılmaz");
    assert.equal(await kayit.saveYerelUrunler(db, "marina", liste("2026-12-03T21:05:00.000Z", [urun("01KENYA", "Kenya Granola", { price: 139 })])), true);
    const all = await kayit.readYerelUrunler(db);
    assert.deepEqual([...all.keys()].sort(), ["marina", "tuzla"]);
    assert.equal(all.get("tuzla")?.items.length, 4);
    assert.equal(all.get("tuzla")?.at, "2026-12-03T21:00:00.000Z");
  });

  test("karşılaştırma: hafızada bağlı ad listede yok; aynı adlı ürün Bağla; ikiz eylemsiz; sayaç ikizleri saymaz", async () => {
    const [tuzla] = await core.loadKasadaVar(["tuzla"], db);
    assert.equal(tuzla.bagli, 1);
    assert.deepEqual(
      tuzla.satirlar.map((r) => [r.urun.id, r.durum]),
      [
        ["01PAPATYA", "yok"],
        ["01LATTE", "ayni-ad"],
        ["01LOTUS", "ikiz"],
      ],
    );
    assert.equal(await core.kasadaVarSayisi(["tuzla", "marina"], db), 3);
  });

  test("Panele al: siteden alan şubede menüye girer; fiyat kasanın; satır adı hafızaya, ürünsüz geçmiş satır ürüne", async () => {
    await db.insert(s.posDailySales).values({ date: "2026-12-02", posName: "PAPATYA ÇAYI L", qty: 2, revenue: 220, branchId: "tuzla" });
    const res = await actions.takeLocalProduct({
      branchId: "tuzla",
      kasaId: "01PAPATYA",
      name: "Papatya Çayı",
      categoryId: category,
      rows: [
        { posName: "PAPATYA ÇAYI M", size: "M" },
        { posName: "PAPATYA ÇAYI L", size: "L" },
      ],
    });
    assert.equal(res.ok, true, JSON.stringify(res));
    const data = res.ok ? res.data : null;
    assert.equal(data?.onMenu, true);
    assert.equal(data?.lines, 1);
    const rows = await db.select({ id: s.products.id, size: s.products.size, price: s.products.price, saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, "Papatya Çayı")).orderBy(s.products.size);
    assert.deepEqual(
      rows.map((r) => [r.size, r.price]),
      [
        ["L", 110],
        ["M", 90],
      ],
    );
    const [member] = await db.select({ branchId: s.saleItemBranches.branchId, onMenu: s.saleItemBranches.onMenu }).from(s.saleItemBranches).where(eq(s.saleItemBranches.saleItemId, rows[0].saleItemId!));
    assert.deepEqual(member, { branchId: "tuzla", onMenu: true });
    const maps = await db.select({ posName: s.posMappings.posName, productId: s.posMappings.productId }).from(s.posMappings);
    assert.ok(maps.some((m) => m.posName === "PAPATYA ÇAYI L" && m.productId === rows[0].id), JSON.stringify(maps));
    const [line] = await db.select({ productId: s.posDailySales.productId }).from(s.posDailySales).where(eq(s.posDailySales.posName, "PAPATYA ÇAYI L"));
    assert.equal(line.productId, rows[0].id);
    const [log] = await db.select({ detail: s.activityLog.detail, branchId: s.activityLog.branchId }).from(s.activityLog).where(eq(s.activityLog.action, "Yeni ürün (kasadan)"));
    assert.match(log.detail ?? "", /^Papatya Çayı M 90.*Tuzla kasasından; Tuzla menüsünde; 1 geçmiş satır bağlandı; reçete boş$/);
    // Artık listede yok
    const [tuzla] = await core.loadKasadaVar(["tuzla"], db);
    assert.ok(!tuzla.satirlar.some((r) => r.urun.id === "01PAPATYA"), "panele alınan listeden düştü");
  });

  test("Panele al: menüyü panelden de alan şubede şubesiz açılır (kasada ikizi açılmasın)", async () => {
    const res = await actions.takeLocalProduct({ branchId: "marina", kasaId: "01KENYA", name: "Kenya Granola", categoryId: category, rows: [{ posName: "KENYA GRANOLA", size: "Tek" }] });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.ok && res.data.onMenu, false);
    const [p] = await db.select({ price: s.products.price, saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, "Kenya Granola"));
    assert.equal(p.price, 139);
    const members = await db.select().from(s.saleItemBranches).where(and(eq(s.saleItemBranches.saleItemId, p.saleItemId!), eq(s.saleItemBranches.onMenu, true)));
    assert.deepEqual(members, []);
  });

  test("alınmayanlar: ikizli ürün, panelde aynı adla olan ürün, listede olmayan ürün, değişmiş satır adı", async () => {
    const before = (await db.select({ id: s.products.id }).from(s.products)).length;
    const refused = async (input: Parameters<typeof actions.takeLocalProduct>[0], text: RegExp) => {
      const res = await actions.takeLocalProduct(input);
      assert.equal(res.ok, false, JSON.stringify(res));
      assert.match(!res.ok ? res.error : "", text);
    };
    await refused({ branchId: "tuzla", kasaId: "01LOTUS", name: "Lotus Magnolya", categoryId: category, rows: [{ posName: "LOTUS MAGNOLYA", size: "Tek" }] }, /ikiz: panele alınırsa çift ürün olur/);
    await refused({ branchId: "tuzla", kasaId: "01LATTE", name: "latte", categoryId: category, rows: [{ posName: "LATTE KASA M", size: "Tek" }] }, /“Latte · M” panelde zaten var/);
    await refused({ branchId: "tuzla", kasaId: "01YOK", name: "Yok", categoryId: category, rows: [{ posName: "YOK", size: "Tek" }] }, /kasanın son listesinde yok/);
    await refused({ branchId: "tuzla", kasaId: "01IHLAMUR", name: "Ihlamur 2", categoryId: category, rows: [{ posName: "BAŞKA AD", size: "Tek" }] }, /satır adı değişmiş/);
    // Satır adı zaten bir ürüne bağlı: adı değiştirilmiş istek de reddedilir (hafızası yeni ürüne taşınır, ürün ikiye bölünürdü)
    await refused({ branchId: "tuzla", kasaId: "01IHLAMUR", name: "Ihlamur 2", categoryId: category, rows: [{ posName: "IHLAMUR", size: "Tek" }] }, /“IHLAMUR” satırı panelde zaten “Ihlamur · Tek” ürününe bağlı/);
    assert.equal((await db.select({ id: s.products.id }).from(s.products)).length, before, "hiçbir ürün açılmadı");
  });

  test("Bağla: kasanın M ve L adları aynı adlı panel ürününün M ve L'sine", async () => {
    const res = await actions.bindLocalProduct({ branchId: "tuzla", kasaId: "01LATTE" });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(res.ok ? res.data.names : [], [
      { posName: "LATTE KASA M", product: "Latte · M" },
      { posName: "LATTE KASA L", product: "Latte · L" },
    ]);
    const [tuzla] = await core.loadKasadaVar(["tuzla"], db);
    assert.deepEqual(
      tuzla.satirlar.map((r) => r.urun.id),
      ["01LOTUS"],
    );
    const again = await actions.bindLocalProduct({ branchId: "tuzla", kasaId: "01LATTE" });
    assert.equal(again.ok, false);
  });

  test("Panele al: bağlı satır adı yeni ürüne taşınmaz; öbür şubenin aynı adlı satırı sayılır; kasada gizli ürün müşteri menüsünde gösterilmez", async () => {
    const [ihlamur] = await db.select({ id: s.products.id }).from(s.products).where(eq(s.products.name, "Ihlamur"));
    // İki boylu üründe M adı başka adlı panel ürününe bağlı, L bağsız: ürün "yok" görünür; M yeniden istenirse reddedilir
    await db.insert(s.posMappings).values({ posName: "NANE LİMON M", productId: ihlamur.id, isService: false });
    const nane = urun("01NANE", "Nane Limon", { posNames: ["NANE LİMON M", "NANE LİMON L"], price: 95, priceL: 115 });
    const adacayi = urun("01ADACAYI", "ADAÇAYI", { posNames: ["ADAÇAYI"], price: 85, hidden: true });
    assert.equal(await kayit.saveYerelUrunler(db, "tuzla", liste("2026-12-04T21:00:00.000Z", [...items, nane, adacayi])), true);
    const [tuzla] = await core.loadKasadaVar(["tuzla"], db);
    assert.deepEqual(tuzla.satirlar.find((r) => r.urun.id === "01NANE")?.acik, ["NANE LİMON L"]);
    const both = await actions.takeLocalProduct({
      branchId: "tuzla",
      kasaId: "01NANE",
      name: "Nane Limon",
      categoryId: category,
      rows: [
        { posName: "NANE LİMON M", size: "M" },
        { posName: "NANE LİMON L", size: "L" },
      ],
    });
    assert.equal(both.ok, false, JSON.stringify(both));
    assert.match(!both.ok ? both.error : "", /“NANE LİMON M” satırı panelde zaten “Ihlamur · Tek” ürününe bağlı/);
    const [kept] = await db.select({ productId: s.posMappings.productId }).from(s.posMappings).where(eq(s.posMappings.posName, "NANE LİMON M"));
    assert.equal(kept.productId, ihlamur.id, "eşleşme yerinde");
    assert.deepEqual(await db.select({ id: s.products.id }).from(s.products).where(eq(s.products.name, "Nane Limon")), []);

    // POS adı hafızası tek: Marina'nın aynı adlı ürünsüz satırı da bağlanır, bildirim söyler
    await db.insert(s.posDailySales).values([
      { date: "2026-12-02", posName: "ADAÇAYI", qty: 1, revenue: 85, branchId: "tuzla" },
      { date: "2026-12-02", posName: "ADAÇAYI", qty: 3, revenue: 255, branchId: "marina" },
    ]);
    const res = await actions.takeLocalProduct({ branchId: "tuzla", kasaId: "01ADACAYI", name: "Adaçayı", categoryId: category, rows: [{ posName: "ADAÇAYI", size: "Tek" }] });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.deepEqual(res.ok ? [res.data.lines, res.data.digerSube, res.data.menudeGizli] : null, [2, 1, true]);
    const [p] = await db.select({ active: s.products.active, showOnMenu: s.products.showOnMenu }).from(s.products).where(eq(s.products.name, "Adaçayı"));
    assert.deepEqual(p, { active: true, showOnMenu: false });
    const [log] = await db.select({ detail: s.activityLog.detail }).from(s.activityLog).where(and(eq(s.activityLog.action, "Yeni ürün (kasadan)"), eq(s.activityLog.branchId, "tuzla"))).orderBy(desc(s.activityLog.id)).limit(1);
    assert.match(log.detail ?? "", /müşteri menüsünde gösterilmiyor; 2 geçmiş satır bağlandı \(1 tanesi başka şubenin\)/);
  });
});
