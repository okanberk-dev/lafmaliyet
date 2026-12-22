// Ödemeler'in ödeme listesinin verisi (src/server/data/payment-list.ts loadPaymentListData, suppliers.ts loadPayees),
// gerçek Postgres'te: yalnız listedeki kalemlerin kartları (IBAN, banka, unvan, hesap sahibi) ve sayfası, kartsız
// tedarikçinin sayfası, faturanın günü ve numarası (sayfanın kapsamla okuduğu satırlardan; listede olmayan fatura
// alınmaz), faturasız borcun alım günü ve açıklaması. Metin bu veriyle IBAN'ı ve eksik IBAN'ı doğru yazar.
//
// ODEME_LISTESI_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: ODEME_LISTESI_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/odeme-listesi-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { supplierMatchKey } from "../src/app/panel/faturalar/rules";
import { money } from "../src/lib/format";
import { paymentListText } from "../src/lib/payment-list";
import type { UpcomingItem } from "../src/lib/reminders";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.ODEME_LISTESI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_odeme_listesi_${process.pid}`;

const base = { kind: "fatura", detail: null, daysLeft: 1, status: "soon", remindDaysBefore: 3, repeat: "none" } as const;

describe("ödeme listesi: veritabanında", { skip: !SERVER_URL && "ODEME_LISTESI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let loader: typeof import("../src/server/data/payment-list");

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "odeme-listesi-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    // "server-only" Next'in sunucu derlemesi dışında hata fırlatır: test aynı modülleri doğrudan çalıştırır
    const require = createRequire(import.meta.url);
    const marker = require.resolve("server-only");
    require.cache[marker] = { id: marker, filename: marker, loaded: true, exports: {} } as unknown as NodeJS.Module;
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    loader = await import("../src/server/data/payment-list");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`).catch(() => {});
    await admin?.end();
  });

  test("kartlar, kartsız adın sayfası ve satır alanları; listede olmayan kart ve fatura gelmez", async () => {
    const card = (name: string, extra: Partial<typeof s.suppliers.$inferInsert> = {}) => ({ name, key: supplierMatchKey(name), ...extra });
    const [sutas, kaldi, baska] = await db
      .insert(s.suppliers)
      .values([
        card("Sütaş", { legalName: "SÜTAŞ SÜT ÜRÜNLERİ A.Ş.", iban: "TR070006200006298765432101", accountHolder: null }),
        card("Kaldi"),
        card("Başka Firma", { iban: "TR330006100519786457841326" }),
      ])
      .returning({ id: s.suppliers.id });
    const invoices = await db
      .insert(s.invoices)
      .values([
        { date: "2026-12-01", supplier: "Sütaş", invoiceNo: "SUT1", category: "Gıda", amount: 1000, payable: 1000, unpaid: true, dueDate: "2026-12-24", branchId: "tuzla" },
        { date: "2026-12-02", supplier: "Metro Toptan", invoiceNo: null, category: "Gıda", amount: 500, payable: 500, unpaid: true, dueDate: "2026-12-23", branchId: "tuzla" },
        { date: "2026-12-03", supplier: "Başka Firma", invoiceNo: "B1", category: "Gıda", amount: 700, payable: 700, unpaid: true, dueDate: "2026-12-23", branchId: "tuzla" },
      ])
      .returning({ id: s.invoices.id, date: s.invoices.date, invoiceNo: s.invoices.invoiceNo });
    const [debt] = await db
      .insert(s.supplierEntries)
      .values({ supplierId: kaldi.id, kind: "borc", date: "2026-12-10", amount: 1250, description: "kahve", costMode: "fatura", dueDate: "2026-12-26", createdByName: "Deneme" })
      .returning({ id: s.supplierEntries.id });

    const items: UpcomingItem[] = [
      { ...base, ref: `invoice:${invoices[0].id}`, source: "invoice", sourceId: invoices[0].id, title: "Sütaş", amount: 1000, dueDate: "2026-12-24", supplierId: sutas.id },
      { ...base, ref: `invoice:${invoices[1].id}`, source: "invoice", sourceId: invoices[1].id, title: "Metro Toptan", amount: 500, dueDate: "2026-12-23" },
      { ...base, kind: "odeme", ref: `cari:${debt.id}`, source: "cari", sourceId: debt.id, title: "Kaldi", amount: 1250, dueDate: "2026-12-26", supplierId: kaldi.id },
      { ...base, kind: "kira", ref: "reminder:1", source: "reminder", sourceId: 1, title: "Kira", amount: 45000, dueDate: "2026-12-21", repeat: "monthly" },
    ];
    // Sayfanın kapsamla okuduğu ödenmemiş faturalar: listede olmayan (Başka Firma) da gelir, alınmaz
    const data = await loader.loadPaymentListData(items, invoices);

    assert.deepEqual(data.cards.map((c) => c.id).sort(), [sutas.id, kaldi.id].sort(), "yalnız listedeki kartlar");
    assert.equal(data.cards.some((c) => c.id === baska.id), false);
    const s1 = data.cards.find((c) => c.id === sutas.id)!;
    assert.equal(s1.iban, "TR070006200006298765432101");
    assert.equal(s1.legalName, "SÜTAŞ SÜT ÜRÜNLERİ A.Ş.");
    assert.match(s1.href ?? "", /^\/panel\/tedarikciler\/[a-z0-9-]+$/);
    assert.equal(data.cards.find((c) => c.id === kaldi.id)!.iban, null);
    assert.match(data.nameHrefs["Metro Toptan"] ?? "", /^\/panel\/tedarikciler\/[a-z0-9-]+$/);
    assert.deepEqual(data.refs, {
      [`invoice:${invoices[0].id}`]: { date: "2026-12-01", invoiceNo: "SUT1" },
      [`invoice:${invoices[1].id}`]: { date: "2026-12-02", invoiceNo: null },
      [`cari:${debt.id}`]: { date: "2026-12-10", description: "kahve" },
    });

    const list = paymentListText(items, data, { payer: "L'Affogato", scope: "Bu hafta", today: "2026-12-21", money });
    const text = list.text.replace(/\u00a0/g, " ");
    assert.match(text, /1\. Sütaş\nAlıcı: SÜTAŞ SÜT ÜRÜNLERİ A\.Ş\.\nIBAN: TR07 0006 2000 0629 8765 4321 01\n/);
    assert.match(text, /• 01\.12\.2026 · SUT1 · 1\.000 ₺ · vade 24\.12\.2026/);
    assert.match(text, /• 10\.12\.2026 · Faturasız alım \(kahve\) · 1\.250 ₺/);
    assert.match(text, /Genel toplam: 47\.750 ₺ \(4 ödeme\)/);
    assert.deepEqual(
      list.missingIban.map((m) => m.name),
      ["Metro Toptan", "Kaldi"],
    );
    assert.ok(list.missingIban.every((m) => m.href?.startsWith("/panel/tedarikciler/")), "eksik IBAN'lı tedarikçilerin sayfası");
    assert.doesNotMatch(text, /\/panel/);
  });

  test("boş liste: veritabanına sorgu gerekmez, boş veri döner", async () => {
    const data = await loader.loadPaymentListData([], []);
    assert.deepEqual(data, { cards: [], nameHrefs: {}, refs: {} });
  });
});
