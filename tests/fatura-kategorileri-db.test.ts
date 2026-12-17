// Fatura kategorileri tablosu gerçek Postgres'te (P6a; docs/PARASUT.md › 4a; göç 0141, src/server/actions/invoice-categories.ts):
// - Göç dolu veritabanında: kayıtların (fatura, Aylık harcamalar bağı, Paraşüt kuralı) tek satırı değişmez, tablo tohumla
//   dolar, göçten önceki şemanın sorguları çalışmaya devam eder, ikinci koşu bir şey değiştirmez.
// - Ekleme, ad değiştirme (A ↔ B dahil), sıralama, pasife alma; işlem geçmişi; yalnız yönetici; bayat liste reddi.
// - Ad değişince faturanın satırı ve gelir-giderin rakamları aynı; kullanılan ve yerleşik kategori silinmez; silinen aynı
//   adla geri gelir. "Kafe dışı" eklenen kategori sorgu koşullarında hemen kafenin dışında.
//
// FATURA_KATEGORI_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi (veritabanı oluşturabilen
// kullanıcı): test kendi geçici veritabanını açar, göçleri uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/fatura-kategorileri-db.test.ts

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { asc, desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { InvoiceCategoryInput } from "../src/server/actions/invoice-categories";
import * as s from "../src/server/db/schema";
import { PARTNER_CATEGORY, SEED_CATEGORIES } from "./helpers/fatura-kategorileri";

const SERVER_URL = process.env.FATURA_KATEGORI_TEST_DATABASE_URL;
const DB_NAME = `laffogato_fatura_kategori_${process.pid}`;
const OLD = "Eski kategori";

describe("fatura kategorileri: veritabanında", { skip: !SERVER_URL && "FATURA_KATEGORI_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let actions: typeof import("../src/server/actions/invoice-categories");
  let invoices: typeof import("../src/server/actions/invoices");
  let conditions: typeof import("../src/server/invoice-category-where");
  let dataset: typeof import("../src/server/data/dataset");
  let engine: typeof import("../src/lib/calc/engine");
  let tmp = "";
  let role: "admin" | "mudur" = "admin";

  const recordDump = async () =>
    JSON.stringify([
      await db.execute(sql`SELECT * FROM invoices ORDER BY id`),
      await db.execute(sql`SELECT * FROM expense_categories ORDER BY id`),
      await db.execute(sql`SELECT * FROM parasut_category_rules ORDER BY id`),
    ]);

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "fatura-kategori-testi-icin-en-az-otuz-iki-karakter" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    db = (await import("../src/server/db")).getDb();
    // Göçün öncesi: 0140'a kadar
    tmp = mkdtempSync(join(tmpdir(), "fatura-kategori-goc-"));
    cpSync("drizzle", join(tmp, "drizzle"), { recursive: true });
    const journalPath = join(tmp, "drizzle", "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
    const cut = journal.entries.findIndex((e) => e.tag === "0141_fatura_kategorileri");
    assert.ok(cut > 0, "0141_fatura_kategorileri günlükte yok");
    journal.entries = journal.entries.slice(0, cut);
    writeFileSync(journalPath, JSON.stringify(journal));
    await migrate(db, { migrationsFolder: join(tmp, "drizzle") });
  });

  after(async () => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const list = () => db.select().from(s.invoiceCategories).orderBy(asc(s.invoiceCategories.sortOrder));
  const form = async (): Promise<InvoiceCategoryInput[]> => (await list()).map((c) => ({ key: c.key, name: c.name, role: null, active: c.active }));
  const row = async (key: string) => (await list()).find((c) => c.key === key);
  const ok = <T>(r: { ok: true; data: T } | { ok: false; error: string }): T => {
    if (!r.ok) assert.fail(r.error);
    return r.data;
  };
  const refused = async (r: Promise<{ ok: boolean; error?: string }>, re: RegExp) => {
    const x = await r;
    assert.equal(x.ok, false, "reddedilmeliydi");
    assert.match(x.error ?? "", re);
  };
  const lastLog = async () => (await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];
  /** Panelin hesabı: ayın gelir-gider hücreleri ve mal alışı */
  const figures = async () => {
    const m = engine.createModel(await dataset.loadDataset());
    return JSON.stringify([[...m.pnlMonth("2026-09").cells].map(([k, c]) => [k, c.value]), m.goodsPurchases("2026-09")]);
  };

  test("göç dolu veritabanında: kayıtlar bayt bayt aynı, liste tohumdan, eski sorgular çalışır, ikinci koşu bir şey değiştirmez", async () => {
    const value = (category: string, amount: number) => ({ date: "2026-09-14", supplier: `${category} firması`, category, amount, vat: amount * 0.1, payable: amount * 1.1, unpaid: true });
    // Göçten önceki şemada fatura kategorileri tablosu yok
    assert.equal((await db.execute(sql`SELECT to_regclass('invoice_categories') AS t`))[0].t, null);
    await db.insert(s.invoices).values([...SEED_CATEGORIES.map((c, i) => value(c.key, 1_000 * (i + 1))), value(OLD, 777)]);
    // Göçler "Temizlik & Sarf" harcama satırını açmış olabilir: bağlı bir kategori daha
    await db.insert(s.expenseCategories).values({ name: "Reklam giderleri (test)", section: "genel", invoiceCategory: "Reklam & Tabela" });
    await db.insert(s.parasutCategoryRules).values({ matchType: "supplier", pattern: "pruva", category: PARTNER_CATEGORY });
    const before = await recordDump();

    await migrate(db, { migrationsFolder: "drizzle" });
    assert.equal(await recordDump(), before, "göç kayıtlara dokunmaz");
    const seeded = (await list()).map(({ key, name, role: r, active }) => ({ key, name, role: r, active }));
    assert.deepEqual(seeded, SEED_CATEGORIES);
    // Eski kod tabloyu bilmez: kategoriyi sabit listeyle süzen sorgusu aynı satırları bulur
    const separate = sql.join(SEED_CATEGORIES.filter((c) => c.role === "kafe_disi" || c.role === "ortak_hesabi").map((c) => sql`${c.key}`), sql`, `);
    const old = await db.execute(sql`SELECT id FROM invoices WHERE category NOT IN (${separate}) ORDER BY id`);
    const require = createRequire(import.meta.url);
    conditions = await import("../src/server/invoice-category-where");
    const now = await db.select({ id: s.invoices.id }).from(s.invoices).where(conditions.cafeCategory(s.invoices.category)).orderBy(asc(s.invoices.id));
    assert.deepEqual(now.map((r) => r.id), old.map((r) => r.id));
    assert.equal(now.length, SEED_CATEGORIES.length + 1 - 2, "listede olmayan eski değer kafenin faturası");

    await migrate(db, { migrationsFolder: "drizzle" });
    assert.equal((await list()).length, SEED_CATEGORIES.length);

    // Eylemler göçten sonra yüklenir; oturum taklit
    const [u] = await db.insert(s.users).values({ email: "test@laffogato.net", name: "Test", passwordHash: "x", role: "admin" }).returning();
    const p = require.resolve("../src/server/auth/dal");
    const gate = async () => {
      if (role !== "admin") throw new Error("yetki yok");
      return { ...u, role: "admin" };
    };
    require.cache[p] = { id: p, filename: p, loaded: true, exports: { requireAdmin: gate, requireUser: gate, getUser: gate } } as unknown as NodeJS.Module;
    actions = await import("../src/server/actions/invoice-categories");
    invoices = await import("../src/server/actions/invoices");
    dataset = await import("../src/server/data/dataset");
    engine = await import("../src/lib/calc/engine");
  });

  test("ad değiştirme: kayıt ve rakam aynı, yalnız görünen ad değişir; iki ad yer değiştirebilir; işlem geçmişi", async () => {
    const records = await recordDump();
    const before = await figures();
    const rows = await form();
    rows.find((r) => r.key === "Ambalaj")!.name = "  Paket malzemesi ";
    rows.find((r) => r.key === PARTNER_CATEGORY)!.name = "Ortak hesabı";
    ok(await actions.saveInvoiceCategories(rows));
    assert.equal((await row("Ambalaj"))?.name, "Paket malzemesi");
    assert.equal((await row(PARTNER_CATEGORY))?.name, "Ortak hesabı");
    assert.equal(await recordDump(), records, "faturalara dokunulmaz");
    assert.equal(await figures(), before, "gelir-gider aynı");
    const log = await lastLog();
    assert.equal(log.action, "Fatura kategorileri güncellendi");
    assert.equal(log.detail, `“Ambalaj” → “Paket malzemesi” · “${PARTNER_CATEGORY}” → “Ortak hesabı”`);
    assert.deepEqual([log.userName, log.branchId], ["Test", null]);
    // Yer değiştirme tekil ad kısıtına takılmaz
    const swap = await form();
    swap.find((r) => r.key === "Ambalaj")!.name = "Ortak hesabı";
    swap.find((r) => r.key === PARTNER_CATEGORY)!.name = "Paket malzemesi";
    ok(await actions.saveInvoiceCategories(swap));
    assert.deepEqual([(await row("Ambalaj"))?.name, (await row(PARTNER_CATEGORY))?.name], ["Ortak hesabı", "Paket malzemesi"]);
    const back = await form();
    for (const r of back) if (r.key === "Ambalaj" || r.key === PARTNER_CATEGORY) r.name = r.key;
    ok(await actions.saveInvoiceCategories(back));
    assert.deepEqual((await list()).map((c) => c.name), SEED_CATEGORIES.map((c) => c.name), "ilk adlarına döner");
    // Değişmeyen liste kayıt düşmez
    const n = (await lastLog()).id;
    ok(await actions.saveInvoiceCategories(await form()));
    assert.equal((await lastLog()).id, n);
  });

  test("ekleme ve sıra: anahtar ilk addır; kafe dışı eklenen kategorinin faturası toplamlara girmez; rol sonradan değişmez", async () => {
    const before = await figures();
    const rows = await form();
    rows.splice(3, 0, { key: null, name: "Karaoke bakım", role: "kafe_disi", active: true });
    [rows[0], rows[1]] = [rows[1], rows[0]];
    ok(await actions.saveInvoiceCategories(rows));
    const saved = await list();
    assert.deepEqual(saved.slice(0, 4).map((c) => c.key), ["Tatlı & Hazır Ürün", "Hammadde & İçecek", "Ambalaj", "Karaoke bakım"]);
    assert.deepEqual(saved.map((c) => c.sortOrder), saved.map((_, i) => i + 1));
    assert.deepEqual([saved[3].name, saved[3].role], ["Karaoke bakım", "kafe_disi"]);
    assert.equal((await lastLog()).detail, "sıra değişti · eklendi: Karaoke bakım (Kafe dışı)");
    const [inv] = await db.insert(s.invoices).values({ date: "2026-09-20", supplier: "Ses Sistemi", category: "Karaoke bakım", amount: 50_000, payable: 60_000, unpaid: true }).returning();
    assert.equal(await figures(), before, "kafe dışı fatura gelir-gidere girmez");
    const cafe = await db.select({ id: s.invoices.id }).from(s.invoices).where(conditions.cafeCategory(s.invoices.category));
    assert.ok(!cafe.some((r) => r.id === inv.id), "sorgu koşulu yeni kategoriyi de bilir");
    // Formdan gelen rol yok sayılır
    const again = await form();
    again.find((r) => r.key === "Karaoke bakım")!.role = "gider";
    ok(await actions.saveInvoiceCategories(again));
    assert.equal((await row("Karaoke bakım"))?.role, "kafe_disi");
    // Yalnız ekleme: kendi adıyla kayıt
    ok(await actions.saveInvoiceCategories([...(await form()), { key: null, name: "Kırtasiye", role: "gider", active: true }]));
    const log = await lastLog();
    assert.deepEqual([log.action, log.detail], ["Fatura kategorisi eklendi", "Kırtasiye (Gider)"]);
    await refused(actions.saveInvoiceCategories([...(await form()), { key: null, name: "POS kesintisi", role: "komisyon" as never, active: true }]), /yerini seçin/);
    await refused(actions.saveInvoiceCategories([...(await form()), { key: null, name: "Yersiz", role: null, active: true }]), /yerini seçin/);
  });

  test("ad çakışması ve bayat liste: ikinci yazım, başkasının ilk adı, listede olmayan eski değer, eksik ve tanınmayan satır", async () => {
    const add = async (name: string, role_: InvoiceCategoryInput["role"] = "gider") => actions.saveInvoiceCategories([...(await form()), { key: null, name, role: role_, active: true }]);
    await refused(add("KIRTASİYE"), /iki kez yazılmış/);
    await refused(add("Bakım*"), /kullanılamaz/);
    await refused(add(" "), /gerekli/);
    const rows = await form();
    rows.find((r) => r.key === "Hizmet")!.name = "Danışmanlık";
    ok(await actions.saveInvoiceCategories(rows));
    await refused(add("hizmet"), /“Danışmanlık” kategorisinin ilk adı/);
    const taken = await form();
    taken.find((r) => r.key === "Kırtasiye")!.name = "Hizmet";
    await refused(actions.saveInvoiceCategories(taken), /“Danışmanlık” kategorisinin ilk adı/);
    const toOld = await form();
    toOld.find((r) => r.key === "Kırtasiye")!.name = OLD;
    await refused(actions.saveInvoiceCategories(toOld), /kayıtlı eski faturalar var/);
    // Eski değeri yeni kategori üstlenir: gider sayılıyordu, gider kalır
    await refused(add(OLD, "kafe_disi"), /gider sayılıyor/);
    const before = await figures();
    ok(await add(OLD.toLocaleUpperCase("tr-TR")));
    assert.equal((await row(OLD))?.name, OLD.toLocaleUpperCase("tr-TR"), "anahtar kayıtlardaki değer");
    assert.equal(await figures(), before);
    await refused(actions.saveInvoiceCategories((await form()).slice(1)), /siz düzenlerken değişti/);
    await refused(actions.saveInvoiceCategories([...(await form()), { key: "Uydurma", name: "Uydurma", role: null, active: true }]), /siz düzenlerken değişti/);
  });

  test("pasif: kayıt ve rakam aynı, yeni faturada da geçerli değer (geri al); Hammadde, Komisyon ve Diğer pasif olmaz", async () => {
    const before = await figures();
    const rows = await form();
    rows.find((r) => r.key === "Reklam & Tabela")!.active = false;
    ok(await actions.saveInvoiceCategories(rows));
    assert.equal((await row("Reklam & Tabela"))?.active, false);
    assert.equal((await lastLog()).detail, "“Reklam & Tabela” pasif");
    assert.equal(await figures(), before, "faturaları gelir-giderde yerinde");
    for (const key of ["Hammadde & İçecek", "Komisyon", "Diğer"]) {
      const x = await form();
      x.find((r) => r.key === key)!.active = false;
      await refused(actions.saveInvoiceCategories(x), /pasife alınamaz/);
    }
    const [inv] = await db.select().from(s.invoices).where(eq(s.invoices.category, "Reklam & Tabela"));
    ok(await invoices.setInvoiceCategory([{ id: inv.id, category: "Diğer" }]));
    ok(await invoices.setInvoiceCategory([{ id: inv.id, category: "Reklam & Tabela" }]));
    await refused(invoices.setInvoiceCategory([{ id: inv.id, category: "Uydurma" }]), /Kategori/);
  });

  test("silme: kullanılan (fatura, harcama bağı, kural) ve yerleşik silinmez; kullanılmayan silinir, aynı adla geri gelir", async () => {
    await refused(actions.deleteInvoiceCategory("Karaoke bakım"), /1 fatura var; silmek yerine pasif yapın/);
    await refused(actions.deleteInvoiceCategory("Reklam & Tabela"), /yerleşik/);
    await refused(actions.deleteInvoiceCategory("Komisyon"), /silinemez$/);
    await db.delete(s.invoices).where(eq(s.invoices.category, PARTNER_CATEGORY));
    await refused(actions.deleteInvoiceCategory(PARTNER_CATEGORY), /1 Paraşüt kuralı/);
    await db.update(s.expenseCategories).set({ invoiceCategory: "Kırtasiye" }).where(eq(s.expenseCategories.name, "Reklam giderleri (test)"));
    await refused(actions.deleteInvoiceCategory("Kırtasiye"), /Aylık harcamalar/);
    await db.update(s.expenseCategories).set({ invoiceCategory: null }).where(eq(s.expenseCategories.name, "Reklam giderleri (test)"));
    ok(await actions.deleteInvoiceCategory("Kırtasiye"));
    assert.equal(await row("Kırtasiye"), undefined);
    assert.deepEqual([(await lastLog()).action, (await lastLog()).detail], ["Fatura kategorisi silindi", "Kırtasiye"]);
    await refused(actions.deleteInvoiceCategory("Kırtasiye"), /bulunamadı/);
    ok(await actions.saveInvoiceCategories([...(await form()), { key: null, name: "Kırtasiye", role: "gider", active: true }]));
    assert.equal((await row("Kırtasiye"))?.key, "Kırtasiye");
  });

  test("yetki: yönetici olmayan hiçbir şey yazamaz; eşzamanlı iki kayıttan ikisi de bütün kalır", async () => {
    const before = JSON.stringify(await list());
    role = "mudur";
    try {
      assert.equal((await actions.saveInvoiceCategories([{ key: null, name: "Sızan", role: "gider", active: true }])).ok, false);
      assert.equal((await actions.deleteInvoiceCategory("Kırtasiye")).ok, false);
    } finally {
      role = "admin";
    }
    assert.equal(JSON.stringify(await list()), before);
    const a = [...(await form()), { key: null, name: "Eşzamanlı A", role: "gider" as const, active: true }];
    const b = [...(await form()), { key: null, name: "Eşzamanlı B", role: "gider" as const, active: true }];
    const res = await Promise.all([actions.saveInvoiceCategories(a), actions.saveInvoiceCategories(b)]);
    assert.deepEqual(res.map((r) => r.ok).sort(), [false, true], "ikincisi bayat listeyle yazmaz");
    assert.equal((await list()).filter((c) => c.name.startsWith("Eşzamanlı")).length, 1);
  });
});
