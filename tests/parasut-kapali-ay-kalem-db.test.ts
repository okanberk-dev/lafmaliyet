// Paraşüt eşitlemesinin kapalı aya hâlâ yazabildiği iki yolun kilidi gerçek Postgres'te (docs/DONEM-KAPANISI.md §2; sahibin
// kararı "kapalı ay kilitlenir, değişiklik onaya düşer"):
// - E-fatura belgesinden kalem okuması (src/server/parasut/lines.ts › readEInvoiceLines): kaydın sayıldığı ay kapalıysa ve
//   belge kalemleri ya da tevkifatlı tutarı değiştirecekse hiçbiri yazılmaz, kayıt okunmamış kalır, not ve kontrol düşer,
//   işlem geçmişine bir kez yazılır, belge ay açılana dek yeniden istenmez; ay açılınca yazılır, not "yazıldı" der.
//   Kapanıştan sonra düşmüş, karar bekleyen kayıt kilitli değildir. Açık ayda (Tuzla ve Marina hesabı) çıktı bayt bayt aynı.
// - Alınan miktar (src/server/parasut/sync.ts › recomputePurchaseQuantities): kalem faturanın hesap gününün ayında sayılır;
//   bekleyen kayıt hiçbir aya girmez, "Bu aya al" denen karar gününün ayına, "Kapalı aya işle" denen kapalı aya girer;
//   kapalı ayın satırları donar. Kapalı ay yokken sonuç eski kuralla (belgenin tarihi) bayt bayt aynı. Bu kurala geçişte
//   (eski kuralla yazılmış kapalı ay satırı) aylar bir kez hesap günüyle yeniden hesaplanır, fatura iki kez sayılmaz.
//
// Kendi geçici veritabanını açar (PARASUT_KAPALI_AY_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/postgres npm run test:db -- tests/parasut-kapali-ay-kalem-db.test.ts
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import * as s from "../src/server/db/schema";
import { dalCapabilities } from "./helpers/dal-stub";
import { GOODS_CATEGORIES } from "./helpers/fatura-kategorileri";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.PARASUT_KAPALI_AY_TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL;
const DB_NAME = `laffogato_parasut_kapali_ay_${process.pid}`;
const CLOSED = "2026-10";
const OPEN = "2026-11";
const CLOSED_AT = "2026-11-20T09:00:00Z";
/** Kapanıştan önce açılmış kayıt (ayın rakamında) ve sonra açılmış kayıt (kapalı döneme düştü, karar bekliyor) */
const BEFORE_CLOSE = new Date("2026-11-05T10:00:00Z");
const AFTER_CLOSE = new Date("2026-11-25T10:00:00Z");
const GOODS = GOODS_CATEGORIES[0];

type Line = { name: string; qty: number; unit: string; ext: number; price: number };

/** Gelen e-faturanın imzalı UBL belgesi (tevkifat verilirse WithholdingTaxTotal) */
function ubl(o: { lines: Line[]; vat: number; payable: number; withholding?: number }): string {
  const taxExclusive = o.lines.reduce((a, l) => a + l.ext, 0);
  const lines = o.lines
    .map(
      (l, i) =>
        `<cac:InvoiceLine><cbc:ID>${i + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="${l.unit}">${l.qty}</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="TRY">${l.ext}</cbc:LineExtensionAmount><cac:Item><cbc:Name>${l.name}</cbc:Name></cac:Item><cac:Price><cbc:PriceAmount currencyID="TRY">${l.price}</cbc:PriceAmount></cac:Price></cac:InvoiceLine>`,
    )
    .join("");
  const withholding = o.withholding ? `<cac:WithholdingTaxTotal><cbc:TaxAmount currencyID="TRY">${o.withholding}</cbc:TaxAmount></cac:WithholdingTaxTotal>` : "";
  return `<?xml version="1.0"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"><cbc:ID>ABC2026000000123</cbc:ID><cbc:InvoiceTypeCode>SATIS</cbc:InvoiceTypeCode><cac:TaxTotal><cbc:TaxAmount currencyID="TRY">${o.vat}</cbc:TaxAmount></cac:TaxTotal>${withholding}<cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount currencyID="TRY">${taxExclusive}</cbc:TaxExclusiveAmount><cbc:PayableAmount currencyID="TRY">${o.payable}</cbc:PayableAmount></cac:LegalMonetaryTotal>${lines}</Invoice>`;
}

const COFFEE: Line = { name: "Espresso çekirdeği", qty: 2.5, unit: "KGM", ext: 2000, price: 800 };
const MILK: Line = { name: "Süt 1 L", qty: 12, unit: "C62", ext: 600, price: 50 };

describe("Paraşüt eşitlemesi: kapalı aya kalem okuması ve alınan miktar", { skip: !SERVER_URL && "PARASUT_KAPALI_AY_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let lines: typeof import("../src/server/parasut/lines");
  let sync: typeof import("../src/server/parasut/sync");
  let periods: typeof import("../src/server/actions/closed-period");
  let holds: typeof import("../src/server/actions/price-holds");
  let invoices: typeof import("../src/server/actions/invoices");
  let ingredientId = 0;
  /** İstenen belgeler (e-fatura kimliği) ve verilecek XML'leri */
  let asked: string[] = [];
  const docs = new Map<string, string>();

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "parasut-kapali-ay-testi-icin-en-az-otuz-iki-karakter" });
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
    const [a] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Okan", passwordHash: "x", role: "admin" }).returning();
    const user = async () => ({ ...a, role: "admin" as const });
    stub(require.resolve("../src/server/auth/dal"), { requireUser: user, requireAdmin: user, getCurrentUser: user, ...dalCapabilities(user) });
    [{ id: ingredientId }] = await db.insert(s.ingredients).values({ name: "Kahve", category: "Kahve", unit: "gr", packagePrice: 800, packageSize: 1000, countUnit: "KG" }).returning({ id: s.ingredients.id });
    lines = await import("../src/server/parasut/lines");
    sync = await import("../src/server/parasut/sync");
    periods = await import("../src/server/actions/closed-period");
    holds = await import("../src/server/actions/price-holds");
    invoices = await import("../src/server/actions/invoices");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    await db.execute(sql`TRUNCATE invoices, parasut_bill_lines, parasut_product_links, purchase_quantities, activity_log, integration_state RESTART IDENTITY CASCADE`);
    asked = [];
    docs.clear();
  });

  const closeOctober = () => db.insert(s.integrationState).values({ key: "donem.kapali", value: { months: { [CLOSED]: { at: CLOSED_AT, by: "Okan" } } } });
  const reopenOctober = () => db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
  const client = (account = "tuzla") =>
    ({
      account,
      getBytes: async (path: string) => {
        const id = decodeURIComponent(/e_invoices\/([^/]+)\//.exec(path)![1]);
        asked.push(id);
        return { bytes: Buffer.from(docs.get(id)!, "utf8") };
      },
    }) as never;
  const read = (account = "tuzla") => lines.readEInvoiceLines(client(account), { until: Date.now() + 60_000 });
  /** İçe aktarılmış (kalemsiz) kayıt, e-faturaya bağlı, kalemleri henüz okunmamış */
  const record = async (o: { eInvoiceId: string; date: string; createdAt?: Date; amount?: number; vat?: number; payable?: number; account?: string | null; periodDate?: string | null }) => {
    const [r] = await db
      .insert(s.invoices)
      .values({
        date: o.date,
        supplier: "Örnek Kahve",
        invoiceNo: `GIB-${o.eInvoiceId}`,
        category: GOODS,
        amount: o.amount ?? 2600,
        vat: o.vat ?? 260,
        payable: o.payable ?? 2860,
        unpaid: true,
        source: "parasut",
        origin: "excel",
        eInvoiceId: o.eInvoiceId,
        parasutAccount: o.account ?? null,
        periodDate: o.periodDate ?? null,
        createdAt: o.createdAt ?? BEFORE_CLOSE,
      })
      .returning();
    return r;
  };
  const of = async (id: number) => (await db.select().from(s.invoices).where(eq(s.invoices.id, id)))[0];
  const linesOf = async (id: number) => db.select().from(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, id)).orderBy(asc(s.parasutBillLines.id));
  const guards = async () => (await db.select().from(s.activityLog)).filter((l) => l.action === "Sistem · Kapalı aydaki fatura korundu");

  test("kapalı ay: belgedeki kalemler yazılmaz, kayıt okunmamış kalır, not ve kontrol düşer; ikinci okumada belge istenmez, not yinelenmez", async () => {
    await closeOctober();
    const r = await record({ eInvoiceId: "e-kapali", date: `${CLOSED}-15` });
    docs.set("e-kapali", ubl({ lines: [COFFEE, MILK], vat: 260, payable: 2860 }));
    const stats = await read();
    assert.deepEqual([stats.read, stats.held, stats.lines, stats.failed, stats.remaining, stats.months], [0, 1, 0, 0, 0, []]);
    const after = await of(r.id);
    assert.equal(after.ublReadAt, null, "kayıt okunmamış kalır (ay açılınca okunur)");
    assert.equal((await linesOf(r.id)).length, 0, "kapalı ayın kalemleri (FIFO partileri) yazılmadı");
    assert.equal(after.needsReview, true);
    assert.match(after.note ?? "", /^E-fatura belgesindeki kalemler kayıttan farklı \(kalemler: giren Espresso çekirdeği .*ve 1 kalem daha\); Ekim 2026 dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor, kayıt ve ayın rakamı değişmedi/);
    assert.deepEqual([after.amount, after.vat, after.payable, after.category], [2600, 260, 2860, GOODS], "ayın rakamı aynı");
    const log = await guards();
    assert.equal(log.length, 1, "işlem geçmişine bir kez");
    assert.match(log[0].detail ?? "", /^Örnek Kahve · GIB-e-kapali · E-fatura belgesindeki kalemler kayıttan farklı; Ekim 2026 dönemi kapalı .*kalemler: giren Espresso çekirdeği/);

    const again = await read();
    assert.deepEqual([again.read, again.held, again.remaining], [0, 0, 0]);
    assert.deepEqual(asked, ["e-kapali"], "ay açılana dek belge yeniden istenmez");
    assert.equal((await of(r.id)).note, after.note, "not yinelenmez");
    assert.equal((await guards()).length, 1);
    assert.equal(await lines.pendingLineReads("tuzla"), 0, "kapalı ayda bekleyen okuma 'sırada' sayılmaz");
  });

  test("kapalı ay: tevkifatlı belgenin düzelttiği KDV hariç tutar da yazılmaz; ay açılınca kalemler ve tutar yazılır, not 'yazıldı' der", async () => {
    await closeOctober();
    // Liste tutarı "ödenecek − KDV" (28.200); belge tevkifatı söyler, doğrusu 30.000
    const r = await record({ eInvoiceId: "e-tevkifat", date: `${CLOSED}-20`, amount: 28_200, vat: 6_000, payable: 34_200 });
    docs.set("e-tevkifat", ubl({ lines: [{ ...COFFEE, ext: 30_000, qty: 37.5 }], vat: 6_000, payable: 34_200, withholding: 1_800 }));
    const held = await read();
    assert.equal(held.held, 1);
    const kept = await of(r.id);
    assert.equal(kept.amount, 28_200, "kapalı ayın tutarı değişmedi");
    assert.match(kept.note ?? "", /\(KDV hariç 28\.200,00.₺ → 30\.000,00.₺, kalemler: giren Espresso çekirdeği/);

    await reopenOctober();
    const written = await read();
    assert.deepEqual([written.read, written.held, written.corrected, written.months], [1, 0, 1, [CLOSED]]);
    const after = await of(r.id);
    assert.equal(after.amount, 30_000);
    assert.ok(after.ublReadAt, "okundu");
    assert.equal((await linesOf(r.id)).length, 1);
    assert.match(after.note ?? "", /^E-fatura belgesindeki kalemler kayıttan farklı; Ekim 2026 dönemi kapalı olduğu için Paraşüt'teki değişiklik bekliyor · tevkifatlı: KDV hariç tutar e-fatura belgesinden \(önce 28\.200.₺\) · Paraşüt'te bekleyen değişiklik yazıldı$/);
    assert.equal((await guards()).length, 1, "yazılınca yeni 'korundu' satırı yok");
  });

  test("kapalı ay: belge kayıttaki kalemlerle aynıysa okunur (ayın rakamı değişmez); karar bekleyen kayıt kilitli değildir, kapalı ay 'değişen aylar'a girmez", async () => {
    // Kalemler ay açıkken okunmuş; sonra Ekim kapandı, e-fatura bağı yenilendi, belge yeniden okunacak
    const same = await record({ eInvoiceId: "e-ayni", date: `${CLOSED}-10`, amount: 2000, vat: 200, payable: 2200 });
    docs.set("e-ayni", ubl({ lines: [COFFEE], vat: 200, payable: 2200 }));
    assert.equal((await read()).read, 1);
    await closeOctober();
    await db.update(s.invoices).set({ ublReadAt: null }).where(eq(s.invoices.id, same.id));
    // Ekim kapandıktan sonra açılmış, karar bekleyen kayıt
    const late = await record({ eInvoiceId: "e-gec", date: `${CLOSED}-28`, createdAt: AFTER_CLOSE });
    docs.set("e-gec", ubl({ lines: [COFFEE, MILK], vat: 260, payable: 2860 }));
    const stats = await read();
    assert.deepEqual([stats.read, stats.held, stats.months], [2, 0, []]);
    assert.ok((await of(same.id)).ublReadAt);
    assert.equal((await of(same.id)).note, null);
    assert.equal((await linesOf(late.id)).length, 2, "bekleyen kayıt hiçbir hesapta değil: yazılır");
    assert.equal((await guards()).length, 0);
  });

  /** Açık ayın okuması: kayıtlar ve kalemleri, kimlikler ve anlar dışında (kayıt e-fatura kimliğiyle) */
  const openMonthRun = async () => {
    const recs = [
      await record({ eInvoiceId: "t-1", date: `${OPEN}-03` }),
      await record({ eInvoiceId: "t-2", date: `${OPEN}-09`, amount: 28_200, vat: 6_000, payable: 34_200 }),
      await record({ eInvoiceId: "m-1", date: `${OPEN}-12`, account: "marina" }),
    ];
    docs.set("t-1", ubl({ lines: [COFFEE, MILK], vat: 260, payable: 2860 }));
    docs.set("t-2", ubl({ lines: [{ ...COFFEE, ext: 30_000, qty: 37.5 }], vat: 6_000, payable: 34_200, withholding: 1_800 }));
    docs.set("m-1", ubl({ lines: [MILK, COFFEE], vat: 260, payable: 2860 }));
    /** Kimlik ve an sütunları çıkar (iki koşuda farklı olur) */
    const without = <T extends object>(o: T, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
    const stats = [await read("tuzla"), await read("marina")].map((x) => without(x, ["stoppedBy"]));
    const dump = [];
    for (const r of recs) {
      const inv = await of(r.id);
      assert.ok(inv.ublReadAt, `${r.eInvoiceId} okundu`);
      dump.push({ inv: without(inv, ["id", "ublReadAt"]), lines: (await linesOf(r.id)).map((l) => without(l, ["id", "invoiceId"])) });
    }
    return JSON.stringify({ stats, dump });
  };

  test("açık ay (Tuzla ve Marina hesabı): başka bir ay kapalıyken çıktı bayt bayt aynı", async () => {
    const plain = await openMonthRun();
    assert.match(plain, /"read":2,"lines":3,"failed":0,"corrected":1,"taxFilled":0,"held":0,"remaining":0,"months":\["2026-11"\]/);
    await db.execute(sql`TRUNCATE invoices, parasut_bill_lines, activity_log, integration_state RESTART IDENTITY CASCADE`);
    await closeOctober();
    assert.equal(await openMonthRun(), plain);
  });

  // ---- alınan miktar

  const KEY = "kahve-key";
  /** Hammaddeye bağlı kalemli fatura (kg kahve; bağlantı 1 kg = 1000 gr) */
  const bill = async (o: { date: string; kg: number; createdAt?: Date; periodDate?: string | null; ext?: string; key?: string }) => {
    const [r] = await db
      .insert(s.invoices)
      .values({ date: o.date, supplier: "Örnek Kahve", category: GOODS, amount: o.kg * 800, vat: 0, payable: o.kg * 800, unpaid: false, source: "parasut", origin: "parasut", createdAt: o.createdAt ?? BEFORE_CLOSE, periodDate: o.periodDate ?? null })
      .returning();
    await db.insert(s.parasutBillLines).values({ invoiceId: r.id, externalId: o.ext ?? `l-${r.id}`, productKey: o.key ?? KEY, productName: "Espresso çekirdeği", quantity: o.kg, unit: "kg", unitPrice: 800, netTotal: o.kg * 800 });
    return r;
  };
  const link = (factor = 1000, key = KEY) =>
    db
      .insert(s.parasutProductLinks)
      .values({ productKey: key, productName: "Espresso çekirdeği", ingredientId, factor, updatePrice: false })
      .onConflictDoUpdate({ target: s.parasutProductLinks.productKey, set: { factor } });
  const quantities = async () =>
    Object.fromEntries((await db.select().from(s.purchaseQuantities).orderBy(asc(s.purchaseQuantities.month))).map((r) => [r.month, [r.qty, r.note]]));
  /** Eski kural: belgenin tarihiyle, bütün aylar (kapalı ay yokken bugünkü sonuçla aynı olmalı) */
  const oldRule = async () => {
    const rows = await db.execute<{ date: string; quantity: number; factor: number }>(
      sql`select i.date, l.quantity, k.factor from parasut_bill_lines l join invoices i on i.id = l.invoice_id join parasut_product_links k on k.product_key = l.product_key`,
    );
    const out: Record<string, [number, string]> = {};
    for (const r of rows) {
      const m = r.date.slice(0, 7);
      out[m] = [Math.round(((out[m]?.[0] ?? 0) + r.quantity * r.factor) * 1000) / 1000, "Paraşüt faturalarından"];
    }
    return Object.fromEntries(Object.entries(out).sort());
  };

  test("alınan miktar: kapalı ay yokken eski kuralla (belgenin tarihi) bayt bayt aynı", async () => {
    await link();
    await bill({ date: `${CLOSED}-05`, kg: 2 });
    await bill({ date: `${CLOSED}-28`, kg: 1.5, createdAt: AFTER_CLOSE });
    await bill({ date: `${OPEN}-02`, kg: 3 });
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), await oldRule());
    assert.deepEqual(await quantities(), { [CLOSED]: [3500, "Paraşüt faturalarından"], [OPEN]: [3000, "Paraşüt faturalarından"] });
  });

  test("alınan miktar: kapalı ayınki donar, bekleyen kayıt hiçbir aya girmez; 'Bu aya al' karar gününün ayına, 'Kapalı aya işle' kapalı aya girer; ay açılınca yeniden hesaplanır", async () => {
    await link();
    await bill({ date: `${CLOSED}-05`, kg: 2 });
    await bill({ date: `${OPEN}-02`, kg: 3 });
    await sync.recomputePurchaseQuantities();
    await closeOctober();
    // Kapanıştan sonra Ekim'e düşen iki fatura; çarpan da değişti (ör. bağlantı düzeltildi)
    const moved = await bill({ date: `${CLOSED}-28`, kg: 1.5, createdAt: AFTER_CLOSE });
    const accepted = await bill({ date: `${CLOSED}-29`, kg: 0.5, createdAt: AFTER_CLOSE });
    await link(1001);
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, "Paraşüt faturalarından"], [OPEN]: [3003, "Paraşüt faturalarından"] }, "Ekim donmuş, bekleyenler yok");
    await sync.recomputePurchaseQuantities([CLOSED, OPEN]);
    assert.deepEqual((await quantities())[CLOSED], [2000, "Paraşüt faturalarından"], "aylı çağrıda da kapalı ay yazılmaz");

    const m = await periods.decideHeldRecord({ kind: "invoice", id: moved.id, decision: "move" });
    assert.ok(m.ok, JSON.stringify(m));
    const decided = (m as { data: { periodDate: string } }).data.periodDate.slice(0, 7);
    const q = await quantities();
    assert.deepEqual(q[CLOSED], [2000, "Paraşüt faturalarından"]);
    assert.equal(q[decided]?.[0], decided === OPEN ? 3003 + 1501.5 : 1501.5, "bu aya alınan karar gününün ayında");

    const a = await periods.decideHeldRecord({ kind: "invoice", id: accepted.id, decision: "accept" });
    assert.ok(a.ok, JSON.stringify(a));
    assert.deepEqual((await quantities())[CLOSED], [2500.5, "Paraşüt faturalarından"], "kapalı aya yalnız işlenen faturanın kalemi eklendi");

    const r = await periods.reopenPeriod(CLOSED, "Muhasebeci düzeltme istedi");
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual((await quantities())[CLOSED], [2502.5, "Paraşüt faturalarından"], "ay açılınca bugünkü çarpanla yeniden");
  });

  // ---- hesap günü kuralına geçiş: bu kuraldan önce kapalı ayın satırı da belgenin tarihiyle yazılıyordu

  const MANAGED = "Paraşüt faturalarından";
  /**
   * Kuraldan önceki durum (geçiş işareti yok): Ekim kapalı, satırı eski kuralla yazılmış; kapanıştan sonra düşmüş, karar
   * bekleyen faturanın 1,5 kg'ı da içinde (2 kg + 1,5 kg). Bekleyen faturayı döndürür
   */
  const legacy = async () => {
    await link();
    await bill({ date: `${CLOSED}-05`, kg: 2 });
    const late = await bill({ date: `${CLOSED}-28`, kg: 1.5, createdAt: AFTER_CLOSE });
    await bill({ date: `${OPEN}-02`, kg: 3 });
    await db.insert(s.purchaseQuantities).values([
      { month: CLOSED, ingredientId, qty: 3500, note: MANAGED },
      { month: OPEN, ingredientId, qty: 3000, note: MANAGED },
    ]);
    await closeOctober();
    return late;
  };
  const ruleTaken = async () => (await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.purchaseQuantityRule"))).length;

  test("geçiş: eski kuralla yazılmış kapalı ay bir kez hesap günüyle yeniden hesaplanır (karar bekleyen fatura çıkar), sonra donar", async () => {
    await legacy();
    assert.equal(await ruleTaken(), 0);
    await sync.recomputePurchaseQuantities([OPEN]);
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED], [OPEN]: [3000, MANAGED] }, "geçiş bütün ayları yeniden hesaplar, yalnız istenen ayı değil");
    assert.equal(await ruleTaken(), 1);
    await link(1001);
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED], [OPEN]: [3003, MANAGED] }, "geçiş bir kez: kapalı ay artık donmuş");
  });

  test("geçiş: ilk iş 'Kapalı aya işle' kararıysa fatura kapalı ayda iki kez sayılmaz; sonraki karar yalnız kendi kalemini ekler", async () => {
    const late = await legacy();
    const a = await periods.decideHeldRecord({ kind: "invoice", id: late.id, decision: "accept" });
    assert.ok(a.ok, JSON.stringify(a));
    assert.deepEqual(await quantities(), { [CLOSED]: [3500, MANAGED], [OPEN]: [3000, MANAGED] }, "2 kg + 1,5 kg; 5000 değil");
    assert.equal(await ruleTaken(), 1);
    const next = await bill({ date: `${CLOSED}-29`, kg: 0.5, createdAt: AFTER_CLOSE });
    const b = await periods.decideHeldRecord({ kind: "invoice", id: next.id, decision: "accept" });
    assert.ok(b.ok, JSON.stringify(b));
    assert.deepEqual((await quantities())[CLOSED], [4000, MANAGED]);
  });

  test("geçiş: ilk iş 'Bu aya al' kararıysa fatura yalnız karar gününün ayında sayılır, kapalı aydan çıkar", async () => {
    const late = await legacy();
    const m = await periods.decideHeldRecord({ kind: "invoice", id: late.id, decision: "move" });
    assert.ok(m.ok, JSON.stringify(m));
    const decided = (m as { data: { periodDate: string } }).data.periodDate.slice(0, 7);
    const q = await quantities();
    assert.deepEqual(q[CLOSED], [2000, MANAGED]);
    assert.equal(q[decided]?.[0], decided === OPEN ? 4500 : 1500);
    assert.equal(Object.values(q).reduce((a, [v]) => a + (v as number), 0), 6500, "her kalem bir kez sayıldı (2 + 1,5 + 3 kg)");
  });

  // ---- fiyat onayı bekleyen bağlantı: kalemleri hiçbir ayda sayılmaz (suspectFactorLine); kapalı ayda da karar onları getirir

  /** Faturada onay bekleyen fiyat önerisi (bağlantının fiyat güncellemesi açık) */
  const pendingHold = async (invoiceId: number) => {
    await db.update(s.parasutProductLinks).set({ updatePrice: true });
    const [h] = await db
      .insert(s.ingredientPriceHolds)
      .values({ ingredientId, invoiceId, productKey: KEY, productName: "Espresso çekirdeği", factor: 1000, quantity: 3, unit: "kg", netTotal: 2400, invoiceDate: `${OPEN}-02`, supplier: "Örnek Kahve", packagePrice: 800, packageSize: 1000, prevPackagePrice: 500, prevPackageSize: 1000 })
      .returning();
    return h;
  };
  const openBill = async () => (await db.select().from(s.invoices).where(eq(s.invoices.date, `${OPEN}-02`)))[0];

  test("geçiş: fiyat onayı bekleyen bağlantının kalemleri kapalı aydan çıkar; onaylanınca kapalı aya da geri gelir", async () => {
    await legacy();
    const h = await pendingHold((await openBill()).id);
    await sync.recomputePurchaseQuantities();
    assert.equal(await ruleTaken(), 1);
    assert.deepEqual(await quantities(), {}, "onay bekleyen bağlantının kalemleri hiçbir ayda sayılmaz");
    const a = await holds.approvePriceHold(h.id);
    assert.ok(a.ok, JSON.stringify(a));
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED], [OPEN]: [3000, MANAGED] }, "kapalı ayın alınanı geri geldi (karar bekleyen fatura yine dışarıda)");
  });

  test("geçiş: fiyat onayı bekleyen bağlantının kalemleri kapalı aydan çıkar; önerinin faturası Faturalar'dan silinince kapalı aya geri gelir", async () => {
    await legacy();
    const o = await openBill();
    await pendingHold(o.id);
    await sync.recomputePurchaseQuantities();
    assert.equal(await ruleTaken(), 1);
    assert.deepEqual(await quantities(), {});
    const d = await invoices.deleteInvoice(o.id);
    assert.ok(d.ok, JSON.stringify(d));
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED] }, "karar bekleyen fatura yine dışarıda, silinen Kasım faturası yok");
  });

  test("öneri beklerken ay kapanır: onay kapalı ayın alınanını geri getirir; geri alma kapalı aydan çıkarmaz; red yalnız kendi faturasını dışarıda bırakır", async () => {
    await link();
    await bill({ date: `${CLOSED}-05`, kg: 2 });
    const o = await bill({ date: `${OPEN}-02`, kg: 3 });
    await sync.recomputePurchaseQuantities();
    const h = await pendingHold(o.id);
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), {});
    await closeOctober();
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), {}, "eşitleme kapalı ayı yazmaz");
    assert.ok((await holds.approvePriceHold(h.id)).ok);
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED], [OPEN]: [3000, MANAGED] });
    assert.ok((await holds.undoPriceHold(h.id)).ok);
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED] }, "yeniden bekleyen öneri donmuş kapalı ayı değiştirmez");
    assert.ok((await holds.rejectPriceHold({ id: h.id, stopUpdates: false, note: "" })).ok);
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED] }, "reddedilen fiyatın faturası (Kasım) sayılmaz");
  });

  /** Öneri beklerken Ekim kapanır: Ekim 2 kg, Kasım 3 kg (önerinin faturası); ikisi de alınanın dışında. Öneriyi döndürür */
  const heldThenClosed = async () => {
    await link();
    await bill({ date: `${CLOSED}-05`, kg: 2 });
    const o = await bill({ date: `${OPEN}-02`, kg: 3 });
    const h = await pendingHold(o.id);
    await sync.recomputePurchaseQuantities();
    await closeOctober();
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), {}, "öneri beklerken kapanan Ekim'de kahve yok");
    return { h, o };
  };

  test("öneri beklerken ay kapanır, önerinin faturası Faturalar'dan silinir: kapalı ayın alınanı geri gelir", async () => {
    const { o } = await heldThenClosed();
    const d = await invoices.deleteInvoice(o.id);
    assert.ok(d.ok, JSON.stringify(d));
    assert.equal((await db.select().from(s.ingredientPriceHolds)).length, 0, "öneri faturasıyla silindi");
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED] });
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED] }, "sonraki hesap da aynı");
  });

  test("öneri beklerken ay kapanır, faturası silinir, iki hesap aynı anda koşar: kapalı ay bir kez geri gelir, liste boşalır", async () => {
    const { o } = await heldThenClosed();
    await db.delete(s.invoices).where(eq(s.invoices.id, o.id));
    await Promise.all([sync.recomputePurchaseQuantities(), sync.recomputePurchaseQuantities()]);
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED] });
    const [held] = await db.select().from(s.integrationState).where(eq(s.integrationState.key, "parasut.purchaseHeld"));
    assert.deepEqual(held.value, {}, "bekleyen öneri kalmadı");
  });

  test("öneri beklerken ay kapanır, karardan sonraki yeniden hesap düşer: sonraki hesap kapalı ayın alınanını geri getirir", async () => {
    const { h } = await heldThenClosed();
    // Onay yazıldı ama ardından alınan miktar yeniden hesaplanamadı (hata yutulur)
    await db.update(s.ingredientPriceHolds).set({ status: "approved", decidedAt: new Date() }).where(eq(s.ingredientPriceHolds.id, h.id));
    await sync.recomputePurchaseQuantities([OPEN]);
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED], [OPEN]: [3000, MANAGED] });
  });

  test("öneri beklerken ay kapanır, bağlantının 'Fiyatı güncelle'si kapatılır: eşitleme öneriyi geçersiz sayar, kapalı ayın alınanı geri gelir", async () => {
    const { h } = await heldThenClosed();
    await db.update(s.parasutProductLinks).set({ updatePrice: false });
    await sync.applyProductLinks();
    assert.equal((await db.select().from(s.ingredientPriceHolds).where(eq(s.ingredientPriceHolds.id, h.id)))[0].status, "superseded");
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED], [OPEN]: [3000, MANAGED] });
  });

  test("öneri beklerken ay kapanır, reddedilen fiyatın faturası kapalı ayda: red sonrası kapalı ay yalnız öbür faturaları sayar", async () => {
    await link();
    const x = await bill({ date: `${CLOSED}-05`, kg: 2 });
    await bill({ date: `${CLOSED}-09`, kg: 1 });
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), { [CLOSED]: [3000, MANAGED] });
    const h = await pendingHold(x.id);
    await sync.recomputePurchaseQuantities();
    await closeOctober();
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), {});
    assert.ok((await holds.rejectPriceHold({ id: h.id, stopUpdates: false, note: "" })).ok);
    assert.deepEqual(await quantities(), { [CLOSED]: [1000, MANAGED] }, "reddedilen faturanın 2 kg'ı kapalı aya girmez");
  });

  test("öneri kapanıştan sonra açılır, ürün başka hammaddeye taşınır: önerinin kalkması kapalı ayı değiştirmez", async () => {
    await link();
    await bill({ date: `${CLOSED}-05`, kg: 2 });
    const o = await bill({ date: `${OPEN}-02`, kg: 3 });
    await sync.recomputePurchaseQuantities();
    await closeOctober();
    await pendingHold(o.id);
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED] });
    const [{ id: other }] = await db.insert(s.ingredients).values({ name: "Kahve (yeni)", category: "Kahve", unit: "gr", packagePrice: 800, packageSize: 1000, countUnit: "KG" }).returning({ id: s.ingredients.id });
    try {
      await db.update(s.parasutProductLinks).set({ ingredientId: other });
      await sync.applyProductLinks();
      assert.equal((await db.select().from(s.ingredientPriceHolds))[0].status, "superseded");
      const coffee = await db.select().from(s.purchaseQuantities).where(eq(s.purchaseQuantities.ingredientId, ingredientId));
      assert.deepEqual(
        coffee.map((r) => [r.month, r.qty]),
        [[CLOSED, 2000]],
        "kapalı ayın kahvesi donmuş kalır",
      );
    } finally {
      await db.delete(s.purchaseQuantities);
      await db.delete(s.parasutProductLinks);
      await db.delete(s.ingredients).where(eq(s.ingredients.id, other));
    }
  });

  test("öneri kapanıştan sonra açılır, önerinin ürününün bağlantısı silinir: hammaddenin öbür bağlantısı dursa da kapalı ay donmuş kalır", async () => {
    const KEY2 = "kahve-ikinci";
    await link();
    await link(1000, KEY2);
    await bill({ date: `${CLOSED}-05`, kg: 2 });
    await bill({ date: `${CLOSED}-07`, kg: 1, key: KEY2 });
    const o = await bill({ date: `${OPEN}-02`, kg: 3 });
    await sync.recomputePurchaseQuantities();
    await closeOctober();
    await pendingHold(o.id);
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), { [CLOSED]: [3000, MANAGED] });
    await db.delete(s.parasutProductLinks).where(eq(s.parasutProductLinks.productKey, KEY));
    await sync.applyProductLinks();
    assert.equal((await db.select().from(s.ingredientPriceHolds))[0].status, "superseded");
    assert.deepEqual(await quantities(), { [CLOSED]: [3000, MANAGED] }, "önerinin ürünü kahveye bağlı değil: kapalı ay yeniden yazılmaz");
  });

  test("fiyat kararı o hammadde için kapalı ayı yeniden açmaya eştir: kapanıştan sonra silinen bağlantının kalemleri de kapalı aydan çıkar", async () => {
    const KEY2 = "kahve-ikinci";
    await link();
    await link(1000, KEY2);
    await bill({ date: `${CLOSED}-05`, kg: 2 });
    await bill({ date: `${CLOSED}-07`, kg: 1, key: KEY2 });
    const o = await bill({ date: `${OPEN}-02`, kg: 3 });
    await sync.recomputePurchaseQuantities();
    await closeOctober();
    await db.delete(s.parasutProductLinks).where(eq(s.parasutProductLinks.productKey, KEY2));
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), { [CLOSED]: [3000, MANAGED], [OPEN]: [3000, MANAGED] }, "bağlantının silinmesi kapalı ayı değiştirmez");
    const h = await pendingHold(o.id);
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), { [CLOSED]: [3000, MANAGED] });
    assert.ok((await holds.approvePriceHold(h.id)).ok);
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED], [OPEN]: [3000, MANAGED] }, "karar kahvenin kapalı ayını bugünkü bağlantılarla yeniden yazdı");
  });

  test("bağlantı kalmayınca yönetilen satırlar kalkar, kapalı ayınki kalır", async () => {
    await link();
    await bill({ date: `${CLOSED}-05`, kg: 2 });
    await bill({ date: `${OPEN}-02`, kg: 3 });
    await sync.recomputePurchaseQuantities();
    await closeOctober();
    await db.delete(s.parasutProductLinks);
    await sync.applyProductLinks();
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, "Paraşüt faturalarından"] });
  });

  // #570'in son doğrulamasında testlerden kaçan üç dal (kod üçünde de doğruydu; bu testler onları sabitler)

  test("öneri kalkınca yalnız o hammaddenin kapalı ayı yazılır: kapanıştan sonra çarpanı değişen öbür hammadde donmuş kalır", async () => {
    await link();
    await bill({ date: `${CLOSED}-05`, kg: 2 });
    const o = await bill({ date: `${OPEN}-02`, kg: 3 });
    const h = await pendingHold(o.id);
    const [{ id: milk }] = await db.insert(s.ingredients).values({ name: "Süt", category: "Süt", unit: "ml", packagePrice: 50, packageSize: 1000, countUnit: "LT" }).returning({ id: s.ingredients.id });
    try {
      await db.insert(s.parasutProductLinks).values({ productKey: "sut-key", productName: "Süt 1 L", ingredientId: milk, factor: 1000, updatePrice: false });
      await bill({ date: `${CLOSED}-06`, kg: 4, key: "sut-key" });
      const all = async () =>
        (await db.select().from(s.purchaseQuantities).orderBy(asc(s.purchaseQuantities.month), asc(s.purchaseQuantities.ingredientId))).map((r) => [
          r.month,
          r.ingredientId === milk ? "süt" : "kahve",
          r.qty,
        ]);
      await sync.recomputePurchaseQuantities();
      await closeOctober();
      // Kapanıştan sonra sütün çarpanı değişir: kapalı ayın süt satırı donmuş kalmalı
      await db.update(s.parasutProductLinks).set({ factor: 500 }).where(eq(s.parasutProductLinks.productKey, "sut-key"));
      await sync.recomputePurchaseQuantities();
      assert.deepEqual(await all(), [[CLOSED, "süt", 4000]], "öneri beklerken kahve hiçbir ayda yok; süt donmuş");
      const a = await holds.approvePriceHold(h.id);
      assert.ok(a.ok, JSON.stringify(a));
      assert.deepEqual(
        await all(),
        [
          [CLOSED, "kahve", 2000],
          [CLOSED, "süt", 4000],
          [OPEN, "kahve", 3000],
        ],
        "kahvenin kapalı ayı geldi, sütünki (yeni çarpanla 2000 olurdu) değişmedi",
      );
    } finally {
      await db.delete(s.purchaseQuantities);
      await db.delete(s.parasutProductLinks);
      await db.delete(s.parasutBillLines);
      await db.delete(s.ingredientPriceHolds);
      await db.delete(s.ingredients).where(eq(s.ingredients.id, milk));
    }
  });

  test("geçiş 'Kapalı aya işle' kararıyla yapılır, öneri bekliyor: bekleyenler listesi yine yazılır, hemen ardından gelen onay kapalı ayı doldurur", async () => {
    const late = await legacy();
    const h = await pendingHold((await openBill()).id);
    const a = await periods.decideHeldRecord({ kind: "invoice", id: late.id, decision: "accept" });
    assert.ok(a.ok, JSON.stringify(a));
    assert.equal(await ruleTaken(), 1, "geçişi bu karar yaptı");
    const b = await holds.approvePriceHold(h.id);
    assert.ok(b.ok, JSON.stringify(b));
    assert.deepEqual(await quantities(), { [CLOSED]: [3500, MANAGED], [OPEN]: [3000, MANAGED] }, "2 kg + kabul edilen 1,5 kg; açık ayda 3 kg");
  });

  test("öneri beklerken ay kapanır, aynı hammaddenin yeni önerisi eskisinin yerini alır, yeninin bağlantısı silinir: eski önerinin kalemleri kapalı aya döner", async () => {
    const KEY2 = "kahve-ikinci";
    const { h } = await heldThenClosed();
    await link(1000, KEY2);
    const y = await bill({ date: `${OPEN}-10`, kg: 1, key: KEY2 });
    // Daha yeni faturanın önerisi eskisinin yerini alır (hammadde başına tek bekleyen öneri)
    await db.update(s.ingredientPriceHolds).set({ status: "superseded" }).where(eq(s.ingredientPriceHolds.id, h.id));
    await db
      .insert(s.ingredientPriceHolds)
      .values({ ingredientId, invoiceId: y.id, productKey: KEY2, productName: "Espresso çekirdeği", factor: 1000, quantity: 1, unit: "kg", netTotal: 800, invoiceDate: `${OPEN}-10`, supplier: "Örnek Kahve", packagePrice: 800, packageSize: 1000, prevPackagePrice: 500, prevPackageSize: 1000 });
    await sync.recomputePurchaseQuantities();
    assert.deepEqual(await quantities(), { [OPEN]: [3000, MANAGED] }, "yeni öneri yalnız kendi ürününü dışarıda bırakır; kapalı ay donmuş, boş");
    await db.delete(s.parasutProductLinks).where(eq(s.parasutProductLinks.productKey, KEY2));
    await sync.applyProductLinks();
    assert.equal((await db.select().from(s.ingredientPriceHolds).where(eq(s.ingredientPriceHolds.status, "pending"))).length, 0, "bekleyen öneri kalmadı");
    assert.deepEqual(await quantities(), { [CLOSED]: [2000, MANAGED], [OPEN]: [3000, MANAGED] }, "ilk önerinin ürünü hâlâ kahveye bağlı: kapalı ay geri geldi");
  });
});
