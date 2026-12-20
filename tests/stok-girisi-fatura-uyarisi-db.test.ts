// Mal girişi formunun aynı gün uyarısının okuması (ST1-4c (6); docs/STOK-DEFTERI.md § 10b) gerçek Postgres'te:
// `invoiceLineDays` şubenin deftere girmiş fatura kalemlerinin gün + malzeme anahtarlarını döndürür. Defterin fatura
// girişiyle aynı süzgeç: öbür şubenin, şubesi seçilmemiş ve işletme geneli fatura, kafe dışı kategori, hammaddeye bağlı
// olmayan kalem, çarpanı onay bekleyen kalem, iade (eksi kalem) ve aralığın dışındaki gün girmez. Okuma hiçbir satır yazmaz.
//
// Kendi geçici veritabanını açar (STOK_DEFTERI_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: STOK_DEFTERI_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/stok-girisi-fatura-uyarisi-db.test.ts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { count, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { invoiceLineKey } from "../src/lib/stok-defteri/mal-girisi";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.STOK_DEFTERI_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const DB_NAME = `laffogato_stok_fatura_uyari_${process.pid}`;

describe("mal girişi: aynı gün fatura kalemi okuması", { skip: !SERVER_URL && "STOK_DEFTERI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let denetim: typeof import("../src/server/stok-girisi-denetim");
  let coffee = 0;
  let milk = 0;
  let line = 0;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "stok-fatura-uyari-testi-icin-en-az-otuz-iki-karakter" });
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
    await seedBranches(db);
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    [{ id: coffee }] = await db
      .insert(s.ingredients)
      .values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 500, packageSize: 1000, priceSource: "manual", countUnit: "KG" })
      .returning({ id: s.ingredients.id });
    [{ id: milk }] = await db.insert(s.ingredients).values({ name: "Süt", category: "Süt", unit: "ml", packagePrice: 40, packageSize: 1000, priceSource: "manual" }).returning({ id: s.ingredients.id });
    await db.insert(s.parasutProductLinks).values([
      { productKey: "p:kahve", productName: "ESPRESSO 1 KG", ingredientId: coffee, factor: 1000 },
      { productKey: "p:sut", productName: "SÜT 1 LT", ingredientId: milk, factor: 1000 },
      { productKey: "p:sut-bekleyen", productName: "SÜT 1 LT (yeni çarpan)", ingredientId: milk, factor: 500 },
    ]);
    denetim = await import("../src/server/stok-girisi-denetim");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  /** Paraşüt'ten gelmiş fatura ve kalemleri */
  async function bill(p: { date: string; branchId?: string | null; companyWide?: boolean; category?: string; lines: { productKey: string; quantity: number; netTotal: number }[] }) {
    const total = p.lines.reduce((a, l) => a + l.netTotal, 0);
    const [inv] = await db
      .insert(s.invoices)
      .values({
        date: p.date,
        supplier: "Toptancı",
        category: p.category ?? "Hammadde & İçecek",
        amount: total,
        payable: total * 1.2,
        source: "parasut",
        origin: "parasut",
        branchId: p.branchId === undefined ? "tuzla" : p.branchId,
        companyWide: p.companyWide ?? false,
      })
      .returning({ id: s.invoices.id });
    for (const l of p.lines) {
      await db.insert(s.parasutBillLines).values({ invoiceId: inv.id, externalId: `l-${++line}`, productKey: l.productKey, productName: l.productKey, unit: "Adet", quantity: l.quantity, unitPrice: l.quantity ? l.netTotal / l.quantity : 0, netTotal: l.netTotal });
    }
    return inv.id;
  }

  test("şubenin deftere girmiş fatura kalemleri gün + malzeme; süzgeçten geçmeyen kalem ve fatura girmez", async () => {
    // Girer: Tuzla, 5 Aralık, kahve ve süt (iki kalem, tek fatura); 7 Aralık kahve
    await bill({ date: "2026-12-05", lines: [{ productKey: "p:kahve", quantity: 2, netTotal: 1000 }, { productKey: "p:sut", quantity: 6, netTotal: 240 }] });
    await bill({ date: "2026-12-07", lines: [{ productKey: "p:kahve", quantity: 1, netTotal: 500 }] });
    // Girmez: Marina'nın faturası, şubesi seçilmemiş ve işletme geneli fatura, kafe dışı kategori, bağlı olmayan ürün,
    // çarpanı onay bekleyen kalem, iade (eksi kalem), aralığın dışındaki gün
    await bill({ date: "2026-12-06", branchId: "marina", lines: [{ productKey: "p:kahve", quantity: 1, netTotal: 500 }] });
    await bill({ date: "2026-12-06", branchId: null, lines: [{ productKey: "p:kahve", quantity: 1, netTotal: 500 }] });
    await bill({ date: "2026-12-06", branchId: null, companyWide: true, lines: [{ productKey: "p:kahve", quantity: 1, netTotal: 500 }] });
    await bill({ date: "2026-12-06", category: "Karaoke box", lines: [{ productKey: "p:kahve", quantity: 1, netTotal: 500 }] });
    await bill({ date: "2026-12-06", lines: [{ productKey: "p:bagsiz", quantity: 1, netTotal: 500 }] });
    const held = await bill({ date: "2026-12-06", lines: [{ productKey: "p:sut-bekleyen", quantity: 4, netTotal: 200 }] });
    // "p:sut-bekleyen"in bağlantısı bugünkü çarpanıyla onay bekleyen fiyat taşıyor: kalemi şüpheli, deftere girmez
    await db.insert(s.ingredientPriceHolds).values({
      ingredientId: milk,
      invoiceId: held,
      productKey: "p:sut-bekleyen",
      productName: "SÜT 1 LT (yeni çarpan)",
      factor: 500,
      quantity: 4,
      netTotal: 200,
      invoiceDate: "2026-12-06",
      supplier: "Toptancı",
      packagePrice: 100,
      packageSize: 1000,
      prevPackagePrice: 40,
      prevPackageSize: 1000,
    });
    await bill({ date: "2026-12-08", lines: [{ productKey: "p:kahve", quantity: -1, netTotal: -500 }] });
    await bill({ date: "2026-11-30", lines: [{ productKey: "p:kahve", quantity: 1, netTotal: 500 }] });

    const writes = async () => (await db.select({ n: count() }).from(s.stockEntries))[0].n;
    const before = await writes();
    const keys = await denetim.invoiceLineDays(db, "tuzla", "2026-12-01", "2026-12-08");
    assert.deepEqual(keys, [invoiceLineKey("2026-12-05", coffee), invoiceLineKey("2026-12-05", milk), invoiceLineKey("2026-12-07", coffee)].sort());
    // Marina'nın kendi faturası yalnız Marina'da
    assert.deepEqual(await denetim.invoiceLineDays(db, "marina", "2026-12-01", "2026-12-08"), [invoiceLineKey("2026-12-06", coffee)]);
    // Personelin formu yalnız bugünü sorar: 7 Aralık'ın kahvesi
    assert.deepEqual(await denetim.invoiceLineDays(db, "tuzla", "2026-12-07", "2026-12-07"), [invoiceLineKey("2026-12-07", coffee)]);
    // Aralığın içinde fatura yoksa boş (form ve kart bugünkü gibi)
    assert.deepEqual(await denetim.invoiceLineDays(db, "tuzla", "2026-12-08", "2026-12-08"), []);
    assert.equal(await writes(), before, "okuma yazmaz");
  });

  test("\"Faturayla stok girişi\" kapalıyken kabul bekleyen fatura deftere girmez, uyarı da çıkmaz", async () => {
    const { STOCK_LEDGER_GROUP } = await import("../src/lib/branch-settings/groups");
    // Marina'da ayar 1 Aralık'tan kapalı: 6 Aralık'ın faturası "Stoğa ekle" bekler (defterin okumasıyla aynı)
    await db.insert(s.branchSettings).values({ branchId: "marina", grp: STOCK_LEDGER_GROUP.id, value: { invoiceToStock: [{ from: "2026-12-01", on: false }] }, updatedBy: "test" });
    assert.deepEqual(await denetim.invoiceLineDays(db, "marina", "2026-12-01", "2026-12-08"), []);
    // Tuzla'nın ayarı değişmedi
    assert.equal((await denetim.invoiceLineDays(db, "tuzla", "2026-12-01", "2026-12-08")).length, 3);
  });

  test("kabul edilen eski tarihli fatura kabul gününde girer: anahtar kabul günü, faturalar defter gibi açık dönemin başından okunur", async () => {
    // Marina'nın 6 Aralık'taki bekleyen faturası 10 Aralık'ta "Stoğa ekle" ile kabul edilir: defter kalemi 10 Aralık'a yazar
    const [held] = await db.select({ id: s.invoices.id }).from(s.invoices).where(sql`${s.invoices.branchId} = 'marina' AND ${s.invoices.date} = '2026-12-06'`);
    await db.insert(s.stockInvoiceAccepts).values({ invoiceId: held.id, branchId: "marina", acceptedOn: "2026-12-10", acceptedBy: "test" });
    const accepted = [invoiceLineKey("2026-12-10", coffee)];
    // Panelin penceresi (62 gün geriden bugüne) faturanın tarihini kapsar
    assert.deepEqual(await denetim.invoiceLineDays(db, "marina", "2026-10-09", "2026-12-10"), accepted);
    // Kabul günü `to`'dan sonraysa fatura o güne dek girmemişti
    assert.deepEqual(await denetim.invoiceLineDays(db, "marina", "2026-10-09", "2026-12-09"), []);
    // Defter 1 Aralık'tan açık: tek günlük okuma da (faturanın tarihi aralığın dışında) kabul gününü görür
    await db.insert(s.stockLedgerPeriods).values({ branchId: "marina", openingCountMonth: "2026-11", startsOn: "2026-12-01", status: "acik", createdBy: "test" });
    assert.deepEqual(await denetim.invoiceLineDays(db, "marina", "2026-12-10", "2026-12-10"), accepted);
    // Anahtarlar `from`–`to`'ya süzülür: başka gün yok
    assert.deepEqual(await denetim.invoiceLineDays(db, "marina", "2026-12-11", "2026-12-12"), []);
    assert.deepEqual(await denetim.invoiceLineDays(db, "marina", "2026-12-06", "2026-12-06"), []);
  });
});
