// Bağsız iki boylu üründe yalnız bir boyun adı değişince o boy yeni satış kalemine geçer (src/server/menu/sale-items.ts ›
// syncSaleItems, "new"); KALANLAR §4 11b'nin kapsam dışı maddesi (DP3), gerçek Postgres'te.
//
// Hata: yeni kalem açılırken şube fiyatları taşınıyordu (11b N3) ama şube üyeliği taşınmıyordu: kalemin hiçbir şubede
// satırı olmadığı için o boy Tuzla'nın ve Marina'nın kasa menüsünden düşüyordu (şube fiyatı da yazılamıyordu: üye değil).
// Düzeltme: yeni kalem eski kalemin şube satırlarını (menüde mi, müşteri menüsünde mi, sıra) ve "menüden kaldırıldı"
// durumunu devralır; fiyat satırları ve öbür boy aynı kalır. Tek boylu ürünün adı değişince kalem aynı kalır (bugünkü
// gibi); iki boyun ikisi de değişince boylar yeni adın kaleminde birleşir ve o kalem şubelerde satar.
//
// Ad değişikliği Ürünler › ürün kartının kaydından (saveRecipe) yapılır; laffogato.net'e hiç gidilmez (bağsız ürün).
//
// BOY_SUBE_TEST_DATABASE_URL verilmezse atlanır (CI'da npm run test:db verir). Bir Postgres sunucusunun adresi
// (veritabanı oluşturabilen kullanıcı): test kendi geçici veritabanını (lm_boy_sube_<pid>) açar, migration'ları uygular,
// sonunda siler. Çalıştırma: BOY_SUBE_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/boy-sube-uyeligi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.BOY_SUBE_TEST_DATABASE_URL;
const DB_NAME = `lm_boy_sube_${process.pid}`;

describe("Bağsız iki boylu üründe tek boyun adı değişince şube üyeliği", { skip: !SERVER_URL && "BOY_SUBE_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let productActions: typeof import("../src/server/actions/products");
  let branchActions: typeof import("../src/server/actions/sale-item-branches");
  let saleItems: typeof import("../src/server/menu/sale-items");
  let category = 0;
  const realFetch = globalThis.fetch;
  const me = { id: 0, name: "Deneme Yönetici", role: "admin" as const };
  /** Siteye ya da başka bir yere giden istek (bağsız ürünün kaydı hiçbir yere gitmemeli) */
  const outbound: string[] = [];

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "boy-sube-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    globalThis.fetch = (async (input: string | URL | Request) => {
      outbound.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      throw new TypeError("fetch failed (test: dışarı istek yok)");
    }) as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    const [a] = await db.insert(s.users).values({ email: "yonetici@ornek.test", name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me.id = a.id;
    stub(require.resolve("../src/server/auth/dal"), { requireUser: async () => me, requireAdmin: async () => me });
    productActions = await import("../src/server/actions/products");
    branchActions = await import("../src/server/actions/sale-item-branches");
    saleItems = await import("../src/server/menu/sale-items");
    // Adlar uydurma: Tuzla (ana şube) ve Marina site şubeleri, Kadıköy sitesiz ve bu ürünlerin üyesi değil
    await db
      .insert(s.branches)
      .values([
        { id: "tuzla", name: "Ana Köşk", kind: "fiziksel", posSource: "modpos", sortOrder: 1, features: ["karaoke", "site"] },
        { id: "marina", name: "Yan Şube", kind: "fiziksel", posSource: "asilpos", sortOrder: 2, features: ["site"] },
        { id: "kadikoy", name: "Sitesiz Şube", kind: "fiziksel", posSource: "asilpos", sortOrder: 3, features: [] },
      ])
      .onConflictDoUpdate({ target: s.branches.id, set: { name: sql`excluded.name`, features: sql`excluded.features` } });
    const [c] = await db.insert(s.categories).values({ name: "Kahveler", sortOrder: 1 }).returning({ id: s.categories.id });
    category = c.id;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(() => {
    outbound.length = 0;
  });

  // ------------------------------------------------------------------ Yardımcılar

  const tomorrow = () => new Date(Math.floor((Date.now() + 86_400_000) / 1000) * 1000).toISOString();

  /** Kasanın menü ucunun okuduğu kalem (yoksa undefined) */
  const menuItem = async (branch: string, saleItemId: number, at?: Date) => (await saleItems.loadBranchMenu(branch, at)).items.find((x) => x.id === saleItemId);
  /** Kasanın menü ucunun okuduğu fiyat (kuruş) ve menüde mi: [M ya da tek, L, onMenu] */
  const kasa = async (branch: string, saleItemId: number, at?: Date) => {
    const i = await menuItem(branch, saleItemId, at);
    assert.ok(i, `${branch} menüsünde kalem ${saleItemId} var`);
    return [i.priceMinor, i.priceMinorL, i.onMenu] as const;
  };
  /** Kalemin şube satırları: [şube, menüde, müşteri menüsünde, sıra] şube sırasıyla */
  const membership = async (saleItemId: number) =>
    (
      await db
        .select({ branchId: s.saleItemBranches.branchId, onMenu: s.saleItemBranches.onMenu, customerMenu: s.saleItemBranches.customerMenu, sortOrder: s.saleItemBranches.sortOrder })
        .from(s.saleItemBranches)
        .where(eq(s.saleItemBranches.saleItemId, saleItemId))
    )
      .map((r) => [r.branchId, r.onMenu, r.customerMenu, r.sortOrder] as const)
      .sort((a, b) => a[0].localeCompare(b[0]));
  /** Kalemin şube fiyatı satırları: [şube, M, L, kaynak, an] */
  const priceRows = async (saleItemId: number) =>
    (
      await db
        .select({ branchId: s.saleItemBranchPrices.branchId, priceMinor: s.saleItemBranchPrices.priceMinor, priceMinorL: s.saleItemBranchPrices.priceMinorL, source: s.saleItemBranchPrices.source, effectiveFrom: s.saleItemBranchPrices.effectiveFrom })
        .from(s.saleItemBranchPrices)
        .where(eq(s.saleItemBranchPrices.saleItemId, saleItemId))
    )
      .map((r) => [r.branchId, r.priceMinor, r.priceMinorL, r.source, r.effectiveFrom.toISOString()] as const)
      .sort((a, b) => a[0].localeCompare(b[0]) || a[4].localeCompare(b[4]));
  const productOf = async (id: number) =>
    (await db.select({ saleItemId: s.products.saleItemId, name: s.products.name, size: s.products.size, price: s.products.price }).from(s.products).where(eq(s.products.id, id)))[0];
  const itemOf = async (id: number) =>
    (await db.select({ archivedAt: s.saleItems.archivedAt, menuRemovedAt: s.saleItems.menuRemovedAt, name: s.saleItems.name }).from(s.saleItems).where(eq(s.saleItems.id, id)))[0];
  /** Şubenin kasaya giden menü işareti (integration_state › pos_menu:<şube>.n) */
  const marker = async (branch: string) =>
    Number(((await db.execute(sql`select coalesce((value ->> 'n')::int, 0) as n from integration_state where key = ${`pos_menu:${branch}`}`)) as unknown as { n: number }[])[0]?.n ?? 0);

  /** Panelde (bağsız) ürün; M taban 95 ₺, L taban 110 ₺ (L verilmezse tek boy), verilen şubelerin menüsünde */
  async function panelProduct(name: string, opts: { L?: boolean; branches?: string[] } = {}) {
    const branches = opts.branches ?? ["tuzla", "marina"];
    const made = await productActions.createProduct({ name, size: opts.L === false ? "Tek" : "M", categoryId: category, price: 95, branches });
    assert.equal(made.ok, true, JSON.stringify(made));
    if (opts.L !== false) {
      const madeL = await productActions.createProduct({ name, size: "L", categoryId: category, price: 110, branches });
      assert.equal(madeL.ok, true, JSON.stringify(madeL));
    }
    const rows = await db.select({ id: s.products.id, size: s.products.size, saleItemId: s.products.saleItemId }).from(s.products).where(eq(s.products.name, name));
    const main = rows.find((r) => r.size !== "L")!;
    assert.ok(rows.every((r) => r.saleItemId === main.saleItemId), "boylar aynı satış kaleminde");
    return { id: main.id, idL: rows.find((r) => r.size === "L")?.id ?? null, saleItemId: main.saleItemId! };
  }

  /** Şubenin kendi fiyatı (Fiyatlar › Şube fiyatı): Hemen ya da verilen anda */
  async function own(saleItemId: number, branchId: string, M: number, L?: number, effectiveFrom?: string) {
    const w = await branchActions.setPanelBranchPrice({ saleItemId, branchId, effectiveFrom: effectiveFrom ?? new Date().toISOString(), M, ...(L ? { L } : {}), ...(effectiveFrom ? {} : { immediate: true }) });
    assert.equal(w.ok, true, JSON.stringify(w));
  }

  /** Ürün kartının kaydı (Ürünler › ürün › Kaydet): yalnız ad değişir */
  async function rename(productId: number, name: string) {
    const p = await productOf(productId);
    const r = await productActions.saveRecipe({
      productId,
      name,
      size: p.size as "M" | "L" | "Tek",
      categoryId: category,
      price: p.price,
      fireOverride: null,
      note: null,
      active: true,
      showOnMenu: true,
      seenPrice: p.price,
      items: [],
    });
    assert.equal(r.ok, true, JSON.stringify(r));
  }

  /** İki boylu örnek: Marina M 120 / L 140 (yarın 125 / 145), Tuzla elle 100 / 105 */
  async function priced(name: string) {
    const p = await panelProduct(name);
    await own(p.saleItemId, "marina", 120, 140);
    await own(p.saleItemId, "tuzla", 100, 105);
    const when = tomorrow();
    await own(p.saleItemId, "marina", 125, 145, when);
    return { ...p, when: new Date(Date.parse(when) + 3_600_000) };
  }

  // ------------------------------------------------------------------ Tek boyun adı değişir

  for (const leaving of ["M", "L"] as const) {
    test(`yalnız ${leaving}'nin adı değişir: yeni kalem Tuzla ve Marina'nın menüsünde kalır, fiyatı aynı; öbür boy eski kalemde aynı fiyatla; Kadıköy'e girmez`, async () => {
      const name = `Tek Ad ${leaving} Mocha`;
      const p = await priced(name);
      const before = await membership(p.saleItemId);
      assert.deepEqual(
        before.map((b) => b[0]),
        ["marina", "tuzla"],
      );
      const markers = { tuzla: await marker("tuzla"), marina: await marker("marina"), kadikoy: await marker("kadikoy") };
      const [moving, staying] = leaving === "M" ? [p.id, p.idL!] : [p.idL!, p.id];
      await rename(moving, `${name} Yeni`);
      const si = (await productOf(moving)).saleItemId!;
      assert.notEqual(si, p.saleItemId, `${leaving} yeni kaleme geçti`);
      assert.equal((await productOf(staying)).saleItemId, p.saleItemId, "öbür boy eski kalemde");

      // Şube üyeliği devralındı: aynı şubeler, aynı menü ve müşteri menüsü durumu
      assert.deepEqual(await membership(si), before, "yeni kalem eski kalemin şube satırlarını devralır");
      assert.deepEqual(await membership(p.saleItemId), before, "eski kalemin şube satırları değişmez");

      // Kasa menüsünden düşmez; giden boy şube fiyatlarını götürür (11b N3), tek boylu kalemde fiyat M yuvasında
      const [mNow, lNow] = leaving === "M" ? [12_000, 14_000] : [14_000, 12_000];
      const [mTomorrow, lTomorrow] = leaving === "M" ? [12_500, 14_500] : [14_500, 12_500];
      const [tNew, tOld] = leaving === "M" ? [10_000, 10_500] : [10_500, 10_000];
      assert.deepEqual(await kasa("marina", si), [mNow, 0, true], `Yan Şube: ${leaving} kendi fiyatında, menüde`);
      assert.deepEqual(await kasa("marina", si, p.when), [mTomorrow, 0, true], `Yan Şube yarın ${leaving} planlı fiyatında`);
      assert.deepEqual(await kasa("tuzla", si), [tNew, 0, true], `Tuzla: ${leaving} elle fiyatında, menüde`);
      assert.equal(await menuItem("kadikoy", si), undefined, "Kadıköy'ün menüsüne girmez");

      // Öbür boy eski kalemde aynı fiyatla
      assert.deepEqual(await kasa("marina", p.saleItemId), [lNow, 0, true], "Yan Şube: kalan boy aynı fiyatta");
      assert.deepEqual(await kasa("marina", p.saleItemId, p.when), [lTomorrow, 0, true], "Yan Şube yarın kalan boy aynı planda");
      assert.deepEqual(await kasa("tuzla", p.saleItemId), [tOld, 0, true], "Tuzla: kalan boy aynı fiyatta");

      // Kasaya haber gider: yalnız üyesi olduğu şubelerin işareti oynar
      assert.ok((await marker("tuzla")) > markers.tuzla, "Tuzla'nın menü işareti arttı");
      assert.ok((await marker("marina")) > markers.marina, "Marina'nın menü işareti arttı");
      assert.equal(await marker("kadikoy"), markers.kadikoy, "Kadıköy'ün menü işareti oynamaz");
      assert.deepEqual(outbound, [], "bağsız ürünün kaydı dışarı istek atmaz");

      // Yeni kalemde şube fiyatı yazılabilir (üye). "Hemen"in anı saniyeye yuvarlanır: taşınan satırla aynı saniyeye düşmesin
      await new Promise((r) => setTimeout(r, 1_100));
      await own(si, "marina", 130);
      assert.deepEqual(await kasa("marina", si), [13_000, 0, true], "yeni kalemde Yan Şube fiyatı yazıldı");
    });
  }

  test("Marina'nın menüsünden çıkarılmış, müşteri menüsü kapalı kalem: yeni kalem de Marina'da menü dışında, Tuzla'da menüde; satırlar aynı", async () => {
    const name = "Çıkarılmış Marina Latte";
    const p = await priced(name);
    const off = await branchActions.setProductBranch({ productId: p.id, branchId: "marina", onMenu: false });
    assert.equal(off.ok, true, JSON.stringify(off));
    await db.execute(sql`update sale_item_branches set customer_menu = false, sort_order = 7 where sale_item_id = ${p.saleItemId} and branch_id = 'tuzla'`);
    const before = await membership(p.saleItemId);
    assert.deepEqual(
      before.map((b) => [b[0], b[1], b[0] === "tuzla" ? b[2] : "-", b[3]]),
      [
        ["marina", false, "-", null],
        ["tuzla", true, false, 7],
      ],
    );
    await rename(p.id, `${name} Yeni`);
    const si = (await productOf(p.id)).saleItemId!;
    assert.notEqual(si, p.saleItemId);
    assert.deepEqual(await membership(si), before, "menü dışı şube menü dışı kalır; sıra ve müşteri menüsü aynı");
    assert.deepEqual(await kasa("marina", si), [12_000, 0, false], "Yan Şube: menüde değil (eskisi gibi)");
    assert.deepEqual(await kasa("tuzla", si), [10_000, 0, true], "Tuzla: menüde");
  });

  test("menüden kaldırılmış kalem (her şube): yeni kalem de kaldırılmış kalır, kasaya menüde diye gitmez", async () => {
    const name = "Kaldırılmış Mocha";
    const p = await priced(name);
    await db.transaction((tx) => saleItems.setSaleItemMenuRemoved(tx, { saleItemId: p.saleItemId, removed: true, by: me.name }));
    await rename(p.idL!, `${name} Yeni`);
    const si = (await productOf(p.idL!)).saleItemId!;
    assert.notEqual(si, p.saleItemId);
    assert.ok((await itemOf(si)).menuRemovedAt, "yeni kalem de menüden kaldırılmış");
    assert.deepEqual(await kasa("marina", si), [14_000, 0, false]);
    assert.deepEqual(await kasa("tuzla", si), [10_500, 0, false]);
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 0, false], "kalan M de kaldırılmış (eskisi gibi)");
  });

  test("kalemin elle verilmiş kasa görseli ve KDV oranı yeni kaleme geçer; eski kalemde kalır", async () => {
    const name = "Görselli Mocha";
    const p = await panelProduct(name);
    const url = "https://gorsel.ornek.test/mocha.webp";
    await db.update(s.saleItems).set({ imageUrl: url, kdvRate: 20 }).where(eq(s.saleItems.id, p.saleItemId));
    await rename(p.id, `${name} Yeni`);
    const si = (await productOf(p.id)).saleItemId!;
    assert.notEqual(si, p.saleItemId);
    const fresh = await menuItem("marina", si);
    assert.ok(fresh, "yeni kalem Yan Şube'nin menüsünde");
    assert.equal(fresh.imageUrl, url, "görsel geçti");
    assert.equal(fresh.kdvRate, 20, "KDV oranı geçti");
    const old = await menuItem("tuzla", p.saleItemId);
    assert.ok(old, "eski kalem Tuzla'nın menüsünde");
    assert.equal(old.imageUrl, url, "eski kalemin görseli kalır");
    assert.equal(old.kdvRate, 20);
  });

  test("yalnız Marina'da satılan iki boylu ürün: yeni kalem yalnız Marina'da; Tuzla'ya girmez", async () => {
    const name = "Yalnız Marina Mocha";
    const p = await panelProduct(name, { branches: ["marina"] });
    await rename(p.id, `${name} Yeni`);
    const si = (await productOf(p.id)).saleItemId!;
    assert.deepEqual(
      (await membership(si)).map((b) => b[0]),
      ["marina"],
    );
    assert.deepEqual(await kasa("marina", si), [9_500, 0, true], "Yan Şube: M tabanda, menüde");
    assert.equal(await menuItem("tuzla", si), undefined, "Tuzla'nın menüsüne girmez");
    assert.deepEqual(await kasa("marina", p.saleItemId), [11_000, 0, true], "kalan L tabanda");
  });

  // ------------------------------------------------------------------ Bugünkü gibi kalanlar

  for (const first of ["M", "L"] as const) {
    test(`iki boyun da adı değişir, önce ${first}: boylar yeni adın kaleminde birleşir, kalem Tuzla ve Marina'da menüde; M 120 / L 140, yarın 125 / 145; Tuzla 100 / 105; eski kalem arşivlenir`, async () => {
      const name = `İki Ad ${first} Latte`;
      const p = await priced(name);
      const before = await membership(p.saleItemId);
      const [a, b] = first === "M" ? [p.id, p.idL!] : [p.idL!, p.id];
      await rename(a, `${name} Yeni`);
      const si = (await productOf(a)).saleItemId!;
      await rename(b, `${name} Yeni`);
      assert.equal((await productOf(b)).saleItemId, si, "öbür boy aynı kaleme katıldı");
      assert.ok((await itemOf(p.saleItemId)).archivedAt, "eski kalem arşivlendi");
      assert.deepEqual(await membership(si), before, "birleşen kalem eski kalemin şubelerinde");
      assert.deepEqual(await kasa("marina", si), [12_000, 14_000, true], "Yan Şube: M 120, L 140");
      assert.deepEqual(await kasa("marina", si, p.when), [12_500, 14_500, true], "Yan Şube yarın 125 / 145");
      assert.deepEqual(await kasa("tuzla", si), [10_000, 10_500, true], "Tuzla: elle 100 / 105");
      assert.equal(await menuItem("kadikoy", si), undefined);
    });
  }

  test("adı geri dönen boy eski kaleme katılır: ara kalem arşivlenir, eski kalemin şubeleri ve fiyatları aynı", async () => {
    const name = "Geri Dönen Mocha";
    const p = await priced(name);
    const before = await membership(p.saleItemId);
    const rows = await priceRows(p.saleItemId);
    await rename(p.id, `${name} Yeni`);
    const si = (await productOf(p.id)).saleItemId!;
    await rename(p.id, name);
    assert.equal((await productOf(p.id)).saleItemId, p.saleItemId, "M geri katıldı");
    assert.ok((await itemOf(si)).archivedAt, "ara kalem arşivlendi");
    assert.deepEqual(await membership(p.saleItemId), before, "eski kalemin şubeleri aynı");
    assert.deepEqual(await kasa("marina", p.saleItemId), [12_000, 14_000, true]);
    assert.deepEqual(await kasa("marina", p.saleItemId, p.when), [12_500, 14_500, true]);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [10_000, 10_500, true]);
    // Ara kalem (arşivli) kasada menüde değil
    const gone = await menuItem("marina", si);
    assert.ok(!gone || !gone.onMenu, "arşivlenen ara kalem kasada menüde değil");
    // Eski kalemin bugünkü ve yarınki satırları aynı değerleri taşır (boylar birleşirken yazılan satırlar dışında)
    const now = Date.now();
    const valueAt = (rs: readonly (readonly [string, number | null, number, string, string])[], b: string, t: number) =>
      rs.filter((r) => r[0] === b && Date.parse(r[4]) <= t).at(-1)?.slice(1, 3);
    for (const b of ["marina", "tuzla"]) {
      assert.deepEqual(valueAt(await priceRows(p.saleItemId), b, now), valueAt(rows, b, now), `${b}: bugünkü satır aynı`);
    }
  });

  test("tek boylu ürünün adı değişir: kalem aynı kalır (yeni kalem açılmaz), şubeleri ve fiyatı aynı", async () => {
    const name = "Tek Boy Çay";
    const p = await panelProduct(name, { L: false });
    await own(p.saleItemId, "marina", 30);
    const before = await membership(p.saleItemId);
    const count = Number(((await db.execute(sql`select count(*)::int as n from sale_items`)) as unknown as { n: number }[])[0].n);
    await rename(p.id, `${name} Yeni`);
    assert.equal((await productOf(p.id)).saleItemId, p.saleItemId, "kalem aynı");
    assert.equal((await itemOf(p.saleItemId)).name, `${name} Yeni`, "kalemin adı yeni ad");
    assert.equal(Number(((await db.execute(sql`select count(*)::int as n from sale_items`)) as unknown as { n: number }[])[0].n), count, "yeni kalem açılmadı");
    assert.deepEqual(await membership(p.saleItemId), before);
    assert.deepEqual(await kasa("marina", p.saleItemId), [3_000, 0, true]);
    assert.deepEqual(await kasa("tuzla", p.saleItemId), [9_500, 0, true]);
  });

  test("yeni ürün (aynı adın öbür boyu yok) yalnız seçilen şubelerde açılır: devralma yalnız ad değişikliğinde", async () => {
    const p = await panelProduct("Yalnız Tuzla Yeni", { L: false, branches: ["tuzla"] });
    assert.deepEqual(
      (await membership(p.saleItemId)).map((b) => b[0]),
      ["tuzla"],
    );
  });
});
