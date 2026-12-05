// Paraşüt aktarımının bir faturayı tek işlemde yazması ve stok defteri mührünün fatura girişlerini kilidin içinde yeniden
// okuması, gerçek Postgres'te (src/server/parasut/sync.ts applyDraft, src/server/stok-defteri-muhur.ts sealLedgerPeriod).
//
// Kanıtlananlar (Tuzla ve Marina ayrı ayrı):
// - Yarış: aktarım bir faturanın kalemlerini yeniden yazarken (eskiler silinmiş, yenileri yazılmamış) mühür okursa, mühür o
//   faturanın girişi eksik yazılmaz: fatura girişiyle mühürlenir (ya da bekler). Düzeltmeden önce giriş mühürden düşüyordu.
// - Mühür hesaptan sonra (kilitten önce) bir faturanın girişi değişirse (kalem miktarı, şubesi, ürünün çarpanı) yazmaz:
//   "Dönem okunurken değişti (bu arada bir faturanın stok girişi değişti)"; hiçbir şey yazılmaz.
// - Aktarımın normal yolu: yeni fatura, güncellenen fatura, kalem sayısı değişen fatura ve Paraşüt'te silinen faturanın
//   kaldırılması eskisi gibi.
// - Aktarım bir faturanın kalemlerini yazarken hata alırsa fatura satırı da eski hâlinde kalır (tutar, kalemler).
//
// Kendi geçici veritabanını açar (FATURA_ISLEM_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Paraşüt sahtedir (istek dışarı çıkmaz).
// Çalıştırma: FATURA_ISLEM_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/fatura-tek-islem-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, mock, test } from "node:test";

import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.FATURA_ISLEM_TEST_DATABASE_URL;
const DB_NAME = `lm_fatura_islem_${process.pid}`;
const BASE = "https://parasut.test";
const COMPANY = "424242";
const GATE = 4242;

interface FakeLine {
  id: string;
  productId: string;
  name: string;
  qty: number;
  price: number;
}
interface FakeBill {
  id: string;
  date: string;
  amount: number;
  lines: FakeLine[];
}

/** Sahte Paraşüt: yalnız gider faturaları (liste, tek fatura); e-fatura ve kişi listesi boş */
class FakeParasut {
  bills = new Map<string, FakeBill>();

  private json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }

  private resource(b: FakeBill) {
    const vat = b.amount / 10;
    return {
      data: {
        id: b.id,
        type: "purchase_bills",
        attributes: {
          item_type: "purchase_bill",
          issue_date: b.date,
          due_date: null,
          invoice_no: `KAV${b.id}`,
          currency: "TRL",
          gross_total: String(b.amount),
          total_vat: String(vat),
          net_total: String(b.amount + vat),
          total_discount: "0",
          total_invoice_discount: "0",
          remaining: String(b.amount + vat),
          payment_status: "unpaid",
          archived: false,
        },
        relationships: {
          supplier: { data: { id: "c1", type: "contacts" } },
          category: { data: null },
          details: { data: b.lines.map((l) => ({ id: l.id, type: "purchase_bill_details" })) },
          active_e_document: { data: null },
        },
      },
      included: [
        { id: "c1", type: "contacts", attributes: { name: "Kavurucu", account_type: "supplier", tax_number: null } },
        ...b.lines.flatMap((l) => [
          {
            id: l.id,
            type: "purchase_bill_details",
            attributes: { quantity: String(l.qty), unit_price: String(l.price), vat_rate: "10", net_total: String(l.qty * l.price) },
            relationships: { product: { data: { id: l.productId, type: "products" } } },
          },
          { id: l.productId, type: "products", attributes: { name: l.name, code: null, unit: "Adet" } },
        ]),
      ],
    };
  }

  handle = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== BASE) throw new Error(`Beklenmeyen istek: ${url.href}`);
    if (url.pathname === "/oauth/token") {
      void init;
      return this.json({ access_token: "t1", refresh_token: "r1", expires_in: 7200, created_at: Math.floor(Date.now() / 1000) });
    }
    const path = url.pathname.slice(`/v4/${COMPANY}/`.length);
    if (path === "purchase_bills") {
      let list = [...this.bills.values()].sort((a, b) => a.date.localeCompare(b.date) || Number(a.id) - Number(b.id));
      if ((url.searchParams.get("sort") ?? "").startsWith("-")) list = list.reverse();
      const size = Number(url.searchParams.get("page[size]") ?? 25);
      const n = Number(url.searchParams.get("page[number]") ?? 1);
      const res = list.slice((n - 1) * size, n * size).map((b) => this.resource(b));
      return this.json({ data: res.map((r) => r.data), included: res.flatMap((r) => r.included), meta: { current_page: n, total_pages: Math.max(1, Math.ceil(list.length / size)), total_count: list.length } });
    }
    const show = /^purchase_bills\/(\w+)$/.exec(path);
    if (show) {
      const b = this.bills.get(show[1]);
      return b ? this.json(this.resource(b)) : this.json({ errors: [{ title: "Not found" }] }, 404);
    }
    if (path === "e_invoices" || path === "contacts") return this.json({ data: [], meta: { current_page: 1, total_pages: 1, total_count: 0 } });
    if (/^contacts\/\w+$/.test(path)) return this.json({ data: { id: "c1", type: "contacts", attributes: { name: "Kavurucu", account_type: "supplier", tax_number: null } } });
    throw new Error(`Sahte Paraşüt bu isteği bilmiyor: ${path}`);
  };
}

const coffeeLine = (id: string, kg: number, price: number): FakeLine => ({ id: `l${id}`, productId: "pk1", name: "Espresso çekirdeği 1 KG", qty: kg, price });

describe("Paraşüt aktarımı: fatura tek işlemde; mühür fatura girişini kilidin içinde yeniden okur", { skip: !SERVER_URL && "FATURA_ISLEM_TEST_DATABASE_URL yok" }, () => {
  const fake = new FakeParasut();
  const realFetch = globalThis.fetch;
  let admin: postgres.Sql;
  let db: DB;
  let dbUrl = "";
  let sync: typeof import("../src/server/parasut/sync");
  let core: typeof import("../src/server/stok-defteri-muhur");
  let coffee = 0;
  /** Şubenin Aralık faturası (panel kimliği) ve Paraşüt kimliği */
  const bills: Record<"tuzla" | "marina", { id: number; ext: string; kg: number; price: number }> = {
    tuzla: { id: 0, ext: "501", kg: 2, price: 320 },
    marina: { id: 0, ext: "502", kg: 3, price: 300 },
  };
  const NOW = "2027-01-01T12:00:00+03:00";

  const at = (iso: string) => {
    mock.timers.reset();
    mock.timers.enable({ apis: ["Date"], now: new Date(iso) });
  };

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    dbUrl = url.href;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "fatura-tek-islem-testi-icin-en-az-otuz-iki-karakter",
      PARASUT_CLIENT_ID: "test-istemci",
      PARASUT_CLIENT_SECRET: "test-sir",
      PARASUT_COMPANY_ID: COMPANY,
      PARASUT_BASE_URL: BASE,
      PARASUT_ISSUER: BASE,
      PARASUT_AUTHORIZE_URL: `${BASE}/oauth/authorize`,
      PARASUT_TOKEN_URL: `${BASE}/oauth/token`,
    });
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
    const [u] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    const me = async () => ({ ...u, role: "admin" as const });
    stub(require.resolve("../src/server/auth/dal"), { requireUser: me, ...dalCapabilities(me), requireAdmin: me });

    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    await db.insert(s.branchSettings).values([
      { branchId: "tuzla", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-29" }, updatedBy: "test" },
      { branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "test" },
    ]);
    (await import("../src/server/pos/tills")).forgetPosTills();
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    const [c] = await db
      .insert(s.ingredients)
      .values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 400, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 })
      .returning({ id: s.ingredients.id });
    coffee = c.id;
    await db.insert(s.parasutProductLinks).values({ productKey: "p:pk1", productName: "Espresso çekirdeği 1 KG", ingredientId: coffee, factor: 1000 });
    for (const month of ["2026-11", "2026-12"]) await db.insert(s.months).values([{ month, branchId: "tuzla" }, { month, branchId: "marina" }]);
    // Kasım sayımı: Tuzla 6 KG, Marina 2 KG (dönemlerin açılışı)
    await counts("2026-11", 6, 2);

    const actions = await import("../src/server/actions/stok-defteri");
    at("2026-12-01T12:00:00+03:00");
    for (const branchId of ["tuzla", "marina"]) {
      const r = await actions.startStockLedger({ branchId, month: "2026-11" });
      assert.equal(r.ok, true, !r.ok ? r.error : "");
    }
    // Aralık: Paraşüt'ten gelmiş faturalar (Tuzla 2 KG @320, Marina 3 KG @300); Aralık sayımı faturayla birebir (satış yok)
    for (const branchId of ["tuzla", "marina"] as const) {
      const b = bills[branchId];
      const net = b.kg * b.price;
      const [row] = await db
        .insert(s.invoices)
        .values({ date: "2026-12-10", invoiceNo: `KAV${b.ext}`, supplier: "Kavurucu", category: "Hammadde & İçecek", amount: net, vat: net / 10, payable: net * 1.1, outstanding: net * 1.1, source: "parasut", origin: "parasut", externalId: b.ext, branchId, companyWide: false })
        .returning({ id: s.invoices.id });
      b.id = row.id;
      await db.insert(s.parasutBillLines).values({ invoiceId: row.id, externalId: `l${b.ext}`, productKey: "p:pk1", productName: "Espresso çekirdeği 1 KG", quantity: b.kg, unitPrice: b.price, vatRate: 10, netTotal: net, unit: "Adet" });
      fake.bills.set(b.ext, { id: b.ext, date: "2026-12-10", amount: net, lines: [coffeeLine(b.ext, b.kg, b.price)] });
    }
    await counts("2026-12", 6 + bills.tuzla.kg, 2 + bills.marina.kg);

    const { seal } = await import("../src/server/secret-box");
    at(NOW);
    const token = { access: "t0", refresh: "r0", expiresAt: Date.now() + 3_600_000, clientId: "test-istemci", issuer: BASE, refreshedAt: Date.now() };
    await db.insert(s.integrationState).values({ key: "parasut.token", value: { sealed: seal(JSON.stringify(token)) } });
    const client = await import("../src/server/parasut/client");
    client.PACING.minGapMs = 0;
    client.PACING.retryBaseMs = 0;
    sync = await import("../src/server/parasut/sync");
    core = await import("../src/server/stok-defteri-muhur");
    globalThis.fetch = fake.handle as typeof fetch;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  async function counts(month: string, tuzlaKg: number, marinaKg: number) {
    await db.insert(s.stockCounts).values([
      { month, branchId: "tuzla", ingredientId: coffee, qty: tuzlaKg, factor: 1000, countedBy: "Ayşe" },
      { month, branchId: "marina", ingredientId: coffee, qty: marinaKg, factor: 1000, countedBy: "Ayşe" },
    ]);
  }
  const runSync = () => sync.syncParasut("manual", { from: "2026-12-01" });
  const invoice = async (id: number) => (await db.select().from(s.invoices).where(eq(s.invoices.id, id)))[0];
  const linesOf = (id: number) => db.select().from(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, id)).orderBy(asc(s.parasutBillLines.externalId));
  const periods = (branchId: string) => db.select().from(s.stockLedgerPeriods).where(eq(s.stockLedgerPeriods.branchId, branchId)).orderBy(asc(s.stockLedgerPeriods.id));
  const sealOf = (branchId: string, database: DB = db) => core.sealLedgerPeriod(branchId, { by: "Yönetici", manual: true, now: new Date(NOW), db: database });
  /** Mührün kilidinden hemen önce (hesap yapıldı, kilit alınmadı) `between`'i çalıştıran veritabanı */
  const beforeLock = (between: () => Promise<unknown>) =>
    new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "transaction") return Reflect.get(target, prop, receiver);
        return async (fn: Parameters<DB["transaction"]>[0]) => {
          await between();
          return db.transaction(fn);
        };
      },
    });
  /** Bu faturanın kalemi yazılmak üzereyken çalışan tetik (deneme): kapı (danışma kilidi) ya da hata */
  async function lineTrigger(invoiceId: number, body: "gate" | "fail") {
    const action = body === "gate" ? `PERFORM pg_advisory_lock(${GATE}); PERFORM pg_advisory_unlock(${GATE});` : `RAISE EXCEPTION 'deneme: kalem yazılamadı';`;
    await db.execute(
      sql.raw(`CREATE OR REPLACE FUNCTION deneme_kalem() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.invoice_id = ${invoiceId} THEN ${action} END IF; RETURN NEW; END $$`),
    );
    await db.execute(sql.raw(`DROP TRIGGER IF EXISTS deneme_kalem ON parasut_bill_lines`));
    await db.execute(sql.raw(`CREATE TRIGGER deneme_kalem BEFORE INSERT ON parasut_bill_lines FOR EACH ROW EXECUTE FUNCTION deneme_kalem()`));
  }
  const dropTrigger = () => db.execute(sql.raw(`DROP TRIGGER IF EXISTS deneme_kalem ON parasut_bill_lines`));

  // ------------------------------------------------------------------ 3. Aktarımın normal yolu

  test("aktarımın normal yolu: yeni fatura, güncellenen fatura, kalem sayısı değişen fatura, Paraşüt'te silinen fatura", async () => {
    at(NOW);
    // Şubesiz faturalar (deftere girmez): bağlanmamış ürün
    const other = (id: string, n: number): FakeBill => ({
      id,
      date: "2026-12-20",
      amount: 100 * n,
      lines: Array.from({ length: n }, (_, i) => ({ id: `l${id}-${i}`, productId: "pk9", name: "Peçete", qty: 1, price: 100 })),
    });
    fake.bills.set("601", other("601", 1));
    fake.bills.set("602", other("602", 1));
    fake.bills.set("603", other("603", 2));
    let r = await runSync();
    assert.ok(r.ok, JSON.stringify(r));
    const byExt = async (ext: string) => (await db.select().from(s.invoices).where(eq(s.invoices.externalId, ext)))[0];
    const [i601, i602, i603] = [await byExt("601"), await byExt("602"), await byExt("603")];
    assert.ok(i601 && i602 && i603, "üç yeni fatura açıldı");
    assert.equal(i601.amount, 100);
    assert.deepEqual((await linesOf(i603.id)).map((l) => l.externalId), ["l603-0", "l603-1"], "yeni faturanın kalemleri");
    // 601: tutar ve kalem aynı sayıda değişir; 602: kalem sayısı 1 → 3; 603: 2 → 1; Tuzla'nın faturası aynı kalır
    fake.bills.set("601", { ...other("601", 1), amount: 150, lines: [{ id: "l601-0", productId: "pk9", name: "Peçete", qty: 1.5, price: 100 }] });
    fake.bills.set("602", other("602", 3));
    fake.bills.set("603", other("603", 1));
    r = await runSync();
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal((await invoice(i601.id)).amount, 150, "güncellenen faturanın tutarı");
    assert.deepEqual((await linesOf(i601.id)).map((l) => [l.externalId, l.quantity]), [["l601-0", 1.5]]);
    assert.deepEqual((await linesOf(i602.id)).map((l) => l.externalId), ["l602-0", "l602-1", "l602-2"], "kalem sayısı artan fatura");
    assert.deepEqual((await linesOf(i603.id)).map((l) => l.externalId), ["l603-0"], "kalem sayısı azalan fatura");
    assert.equal((await linesOf(bills.tuzla.id)).length, 1, "Tuzla'nın faturası aynı");
    assert.equal((await invoice(bills.marina.id)).amount, 900, "Marina'nın faturası aynı");
    // Paraşüt'te silinen fatura (elle girilmemiş, e-faturasız): panelden kalkar, kalemleriyle
    fake.bills.delete("603");
    r = await runSync();
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(await invoice(i603.id), undefined, "silinen fatura kalktı");
    assert.equal((await linesOf(i603.id)).length, 0, "kalemleri de");
    // Temizlik: öbür testlerin aktarımında yer almasın
    for (const ext of ["601", "602"]) fake.bills.delete(ext);
    for (const row of [i601, i602]) {
      await db.delete(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, row.id));
      await db.delete(s.invoices).where(eq(s.invoices.id, row.id));
    }
  });

  // ------------------------------------------------------------------ 4. Aktarım ortasında hata

  for (const branchId of ["tuzla", "marina"] as const) {
    test(`aktarım kalemleri yazarken hata alırsa fatura ve kalemleri birlikte eski hâlinde kalır (${branchId})`, async () => {
      at(NOW);
      const b = bills[branchId];
      const before = await invoice(b.id);
      const beforeLines = await linesOf(b.id);
      const saved = fake.bills.get(b.ext)!;
      // Paraşüt'te tutar ve kalemler değişti (iki kalem); kalem yazımı düşer
      fake.bills.set(b.ext, { ...saved, amount: 5000, lines: [coffeeLine(b.ext, 10, 400), { ...coffeeLine(b.ext, 2.5, 400), id: `l${b.ext}-2` }] });
      await lineTrigger(b.id, "fail");
      try {
        const r = await runSync();
        assert.equal(r.ok, false, "aktarım hatayla biter");
      } finally {
        await dropTrigger();
        fake.bills.set(b.ext, saved);
      }
      const now = await invoice(b.id);
      assert.equal(now.amount, before.amount, "fatura tutarı eski");
      assert.equal(now.payable, before.payable, "ödenecek tutar eski");
      assert.equal(String(now.syncedAt), String(before.syncedAt), "fatura satırı yazılmadı");
      assert.deepEqual(
        (await linesOf(b.id)).map((l) => [l.id, l.externalId, l.quantity]),
        beforeLines.map((l) => [l.id, l.externalId, l.quantity]),
        "kalemler eski (silinmedi, yenisi yazılmadı)",
      );
    });
  }

  // ------------------------------------------------------------------ 2. Kilit ile okuma arasında fatura girişi değişir

  const changes: Record<"tuzla" | "marina", { what: string; apply: () => Promise<unknown>; undo: () => Promise<unknown> }[]> = {
    tuzla: [
      {
        what: "kalem miktarı (eşitleme)",
        apply: () => db.update(s.parasutBillLines).set({ quantity: 2.5 }).where(eq(s.parasutBillLines.invoiceId, bills.tuzla.id)),
        undo: () => db.update(s.parasutBillLines).set({ quantity: bills.tuzla.kg }).where(eq(s.parasutBillLines.invoiceId, bills.tuzla.id)),
      },
      {
        what: "faturanın şubesi",
        apply: () => db.update(s.invoices).set({ branchId: "marina" }).where(eq(s.invoices.id, bills.tuzla.id)),
        undo: () => db.update(s.invoices).set({ branchId: "tuzla" }).where(eq(s.invoices.id, bills.tuzla.id)),
      },
    ],
    marina: [
      {
        what: "kalem miktarı (eşitleme)",
        apply: () => db.update(s.parasutBillLines).set({ quantity: 3.5 }).where(eq(s.parasutBillLines.invoiceId, bills.marina.id)),
        undo: () => db.update(s.parasutBillLines).set({ quantity: bills.marina.kg }).where(eq(s.parasutBillLines.invoiceId, bills.marina.id)),
      },
      {
        what: "ürünün çarpanı",
        apply: () => db.update(s.parasutProductLinks).set({ factor: 900 }).where(eq(s.parasutProductLinks.productKey, "p:pk1")),
        undo: () => db.update(s.parasutProductLinks).set({ factor: 1000 }).where(eq(s.parasutProductLinks.productKey, "p:pk1")),
      },
    ],
  };
  for (const branchId of ["tuzla", "marina"] as const) {
    test(`mühür hesaptan sonra fatura girişi değişirse yazmaz: bekliyor (${branchId})`, async () => {
      at(NOW);
      for (const c of changes[branchId]) {
        const beforeRows = JSON.stringify(await periods(branchId));
        let res: Awaited<ReturnType<typeof sealOf>>;
        try {
          res = await sealOf(branchId, beforeLock(c.apply));
        } finally {
          await c.undo();
        }
        assert.equal(res.status, "bekliyor", `${c.what}: ${JSON.stringify(res)}`);
        assert.equal(res.status === "bekliyor" ? res.reason : "", core.INVOICES_CHANGED_TEXT, c.what);
        assert.equal(res.status === "bekliyor" ? res.wait : "", "gecici", c.what);
        assert.equal(JSON.stringify(await periods(branchId)), beforeRows, `${c.what}: hiçbir şey yazılmadı`);
        assert.equal((await db.select().from(s.stockLedgerMoves).where(eq(s.stockLedgerMoves.branchId, branchId))).length, 0, `${c.what}: hareket yazılmadı`);
      }
    });
  }

  // ------------------------------------------------------------------ 1. Yarış: kalemler yeniden yazılırken mühür okur

  for (const branchId of ["tuzla", "marina"] as const) {
    test(`yarış: aktarım faturanın kalemlerini yeniden yazarken mühür okursa giriş mühürden düşmez (${branchId})`, async () => {
      at(NOW);
      const b = bills[branchId];
      const holder = postgres(dbUrl, { max: 1, onnotice: () => {} });
      let syncing: ReturnType<typeof runSync> | null = null;
      try {
        await lineTrigger(b.id, "gate");
        await holder`select pg_advisory_lock(${GATE})`;
        // Aktarım bu faturanın kalemini yazmak üzere bekler (eski kalemler silindi, yenisi yazılmadı)
        syncing = runSync();
        // Date sahte (donuk): süre performance.now ile
        const waitUntil = performance.now() + 15_000;
        for (;;) {
          const [w] = await holder`select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted`;
          if (w.n > 0) break;
          if (performance.now() > waitUntil) throw new Error("aktarım kapıya gelmedi");
          await new Promise((r) => setTimeout(r, 50));
        }
        // Mühür bu anda okur; kilidi almadan önce aktarım tamamlanır
        const res = await sealOf(
          branchId,
          beforeLock(async () => {
            await holder`select pg_advisory_unlock(${GATE})`;
            const r = await syncing!;
            assert.ok(r.ok, JSON.stringify(r));
          }),
        );
        if (res.status === "muhurlendi") {
          const moves = await db
            .select({ kind: s.stockLedgerMoves.kind, qty: s.stockLedgerMoves.qty, ref: s.stockLedgerMoves.ref })
            .from(s.stockLedgerMoves)
            .where(and(eq(s.stockLedgerMoves.periodId, res.periodId), eq(s.stockLedgerMoves.kind, "fatura")));
          assert.deepEqual(
            moves.map((m) => [m.ref, m.qty]),
            [[`fatura:${b.id}`, b.kg * 1000]],
            "faturanın girişi mühürde (eksik faturayla mühürlenmedi)",
          );
        } else {
          assert.equal(res.status, "bekliyor", JSON.stringify(res));
          assert.equal((await periods(branchId)).filter((p) => p.status === "muhurlu").length, 0, "yazılmadı");
        }
      } finally {
        await holder`select pg_advisory_unlock_all()`.catch(() => {});
        await syncing?.catch(() => {});
        await dropTrigger();
        await holder.end();
      }
      // Aktarım tamamlandı: fatura ve kalemi yerinde
      assert.deepEqual((await linesOf(b.id)).map((l) => [l.externalId, l.quantity]), [[`l${b.ext}`, b.kg]]);
    });
  }
});
