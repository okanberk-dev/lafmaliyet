// Fatura kategorileri tablosu gerçek Postgres'te (P6a; docs/PARASUT.md › 4a; göç 0141, src/server/actions/invoice-categories.ts):
// - Göç dolu veritabanında: kayıtların (fatura, Aylık harcamalar bağı, Paraşüt kuralı) tek satırı değişmez, tablo tohumla
//   dolar, göçten önceki şemanın sorguları çalışmaya devam eder, ikinci koşu bir şey değiştirmez.
// - Ekleme, ad değiştirme (A ↔ B dahil), sıralama, pasife alma; işlem geçmişi; yalnız yönetici; bayat liste reddi.
// - Ad değişince faturanın satırı ve gelir-giderin rakamları aynı; kullanılan ve yerleşik kategori silinmez; silinen aynı
//   adla geri gelir. "Kafe dışı" eklenen kategori sorgu koşullarında hemen kafenin dışında.
// - Bayat form (önceden açılmış sekme) başkasının ad, aktiflik ve sıra değişikliğini geri alamaz. Silme ile kategori yazan
//   her işlem sıraya girer (belirli sırayla, tablo kilidiyle). Silinmiş Paraşüt faturasının kopyasındaki değer üstlenilir.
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

import type { InvoiceCategoryInput, InvoiceCategorySeen } from "../src/server/actions/invoice-categories";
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
  /** Eylemlerin istediği sayfa yenilemesi */
  let refreshed = 0;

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
    stub("next/cache", { ...require("next/cache"), refresh: () => void refreshed++, revalidatePath: () => {}, revalidateTag: () => {} });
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
  /** Formun dayandığı liste: sıra, ad, aktiflik */
  const seen = async (): Promise<InvoiceCategorySeen> => (await list()).map(({ key, name, active }) => ({ key, name, active }));
  /** Güncel listeye dayanan formun kaydı */
  const save = async (rows: InvoiceCategoryInput[], base?: InvoiceCategorySeen) => actions.saveInvoiceCategories(rows, base ?? (await seen()));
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
    ok(await save(rows));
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
    ok(await save(swap));
    assert.deepEqual([(await row("Ambalaj"))?.name, (await row(PARTNER_CATEGORY))?.name], ["Ortak hesabı", "Paket malzemesi"]);
    const back = await form();
    for (const r of back) if (r.key === "Ambalaj" || r.key === PARTNER_CATEGORY) r.name = r.key;
    ok(await save(back));
    assert.deepEqual((await list()).map((c) => c.name), SEED_CATEGORIES.map((c) => c.name), "ilk adlarına döner");
    // Değişmeyen liste kayıt düşmez
    const n = (await lastLog()).id;
    ok(await save(await form()));
    assert.equal((await lastLog()).id, n);
  });

  test("ekleme ve sıra: anahtar ilk addır; kafe dışı eklenen kategorinin faturası toplamlara girmez; rol sonradan değişmez", async () => {
    const before = await figures();
    const rows = await form();
    rows.splice(3, 0, { key: null, name: "Karaoke bakım", role: "kafe_disi", active: true });
    [rows[0], rows[1]] = [rows[1], rows[0]];
    ok(await save(rows));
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
    ok(await save(again));
    assert.equal((await row("Karaoke bakım"))?.role, "kafe_disi");
    // Yalnız ekleme: kendi adıyla kayıt
    ok(await save([...(await form()), { key: null, name: "Kırtasiye", role: "gider", active: true }]));
    const log = await lastLog();
    assert.deepEqual([log.action, log.detail], ["Fatura kategorisi eklendi", "Kırtasiye (Gider)"]);
    await refused(save([...(await form()), { key: null, name: "POS kesintisi", role: "komisyon" as never, active: true }]), /yerini seçin/);
    await refused(save([...(await form()), { key: null, name: "Yersiz", role: null, active: true }]), /yerini seçin/);
  });

  test("ad çakışması ve bayat liste: ikinci yazım, başkasının ilk adı, listede olmayan eski değer, eksik ve tanınmayan satır", async () => {
    const add = async (name: string, role_: InvoiceCategoryInput["role"] = "gider") => save([...(await form()), { key: null, name, role: role_, active: true }]);
    await refused(add("KIRTASİYE"), /iki kez yazılmış/);
    await refused(add("Bakım*"), /kullanılamaz/);
    await refused(add(" "), /gerekli/);
    const rows = await form();
    rows.find((r) => r.key === "Hizmet")!.name = "Danışmanlık";
    ok(await save(rows));
    await refused(add("hizmet"), /“Danışmanlık” kategorisinin ilk adı/);
    const taken = await form();
    taken.find((r) => r.key === "Kırtasiye")!.name = "Hizmet";
    await refused(save(taken), /“Danışmanlık” kategorisinin ilk adı/);
    const toOld = await form();
    toOld.find((r) => r.key === "Kırtasiye")!.name = OLD;
    await refused(save(toOld), /kayıtlı eski faturalar var/);
    // Eski değeri yeni kategori üstlenir: gider sayılıyordu, gider kalır
    await refused(add(OLD, "kafe_disi"), /gider sayılıyor/);
    const before = await figures();
    ok(await add(OLD.toLocaleUpperCase("tr-TR")));
    assert.equal((await row(OLD))?.name, OLD.toLocaleUpperCase("tr-TR"), "anahtar kayıtlardaki değer");
    assert.equal(await figures(), before);
    await refused(save((await form()).slice(1)), /siz düzenlerken değişti/);
    await refused(save([...(await form()), { key: "Uydurma", name: "Uydurma", role: null, active: true }]), /siz düzenlerken değişti/);
  });

  test("pasif: kayıt ve rakam aynı, yeni faturada da geçerli değer (geri al); Hammadde, Komisyon ve Diğer pasif olmaz", async () => {
    const before = await figures();
    const rows = await form();
    rows.find((r) => r.key === "Reklam & Tabela")!.active = false;
    ok(await save(rows));
    assert.equal((await row("Reklam & Tabela"))?.active, false);
    assert.equal((await lastLog()).detail, "“Reklam & Tabela” pasif");
    assert.equal(await figures(), before, "faturaları gelir-giderde yerinde");
    for (const key of ["Hammadde & İçecek", "Komisyon", "Diğer"]) {
      const x = await form();
      x.find((r) => r.key === key)!.active = false;
      await refused(save(x), /pasife alınamaz/);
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
    ok(await save([...(await form()), { key: null, name: "Kırtasiye", role: "gider", active: true }]));
    assert.equal((await row("Kırtasiye"))?.key, "Kırtasiye");
  });

  test("bayat form: önceden açılmış sekmenin kaydı başkasının ad, aktiflik ve sıra değişikliğini geri alamaz", async () => {
    const cases: [string, (rows: InvoiceCategoryInput[]) => void][] = [
      ["ad", (rows) => void (rows.find((r) => r.key === "Ambalaj")!.name = "Kutu")],
      ["aktiflik", (rows) => void (rows.find((r) => r.key === "Karaoke box")!.active = false)],
      ["sıra", (rows) => void ([rows[0], rows[1]] = [rows[1], rows[0]])],
    ];
    const plain = () => list().then((l) => JSON.stringify(l.map(({ key, name, active }) => [key, name, active])));
    for (const [what, change] of cases) {
      // Öbür sekme şimdi açıldı
      const [staleForm, staleBase] = [await form(), await seen()];
      const first = await plain();
      const mine = await form();
      change(mine);
      ok(await save(mine));
      const saved = await plain();
      assert.notEqual(saved, first, what);
      // Öbür sekmede yalnız başka bir satır değişir ya da yeni kategori eklenir
      staleForm.find((r) => r.key === "Hizmet")!.active = false;
      const pages = refreshed;
      await refused(save(staleForm, staleBase), /siz düzenlerken değişti/);
      assert.equal(refreshed, pages + 1, `${what}: ret sayfayı yeniler (form yazılanları koruyarak güncel listeyi alır)`);
      staleForm.find((r) => r.key === "Hizmet")!.active = true;
      await refused(save([...staleForm, { key: null, name: `Bayat ${what}`, role: "gider", active: true }], staleBase), /siz düzenlerken değişti/);
      assert.equal(await plain(), saved, `${what}: başkasının değişikliği yerinde`);
      // Sayfa yenilenince aynı düzenleme kaydedilir
      const fresh = await form();
      fresh.find((r) => r.key === "Hizmet")!.active = false;
      ok(await save(fresh));
      assert.equal((await row("Hizmet"))?.active, false);
      const back = await form();
      back.find((r) => r.key === "Hizmet")!.active = true;
      ok(await save(back));
    }
    await refused(actions.saveInvoiceCategories(await form(), undefined as never), /siz düzenlerken değişti/);
    const reset = await form();
    reset.find((r) => r.key === "Ambalaj")!.name = "Ambalaj";
    reset.find((r) => r.key === "Karaoke box")!.active = true;
    ok(await save(reset));
  });

  test("kayıt, kaydedilen listeyi döner: sayfa yenilenmeden ona dayanan ikinci kayıt geçer; fark yoksa da liste döner", async () => {
    const plain = async () => (await list()).map(({ key, name, role, active }) => ({ key, name, role, active }));
    const first = await form();
    first.find((r) => r.key === "Hizmet")!.active = false;
    const saved = ok(await save([...first, { key: null, name: " Ek  satır ", role: "kafe_disi", active: true }]));
    assert.deepEqual(saved, await plain());
    assert.deepEqual(saved.at(-1), { key: "Ek satır", name: "Ek satır", role: "kafe_disi", active: true });
    const second = saved.map((c) => ({ key: c.key, name: c.name, role: null, active: c.key === "Ambalaj" ? false : c.active }));
    const next = ok(await save(second, saved));
    assert.deepEqual(next, await plain());
    assert.deepEqual([(await row("Hizmet"))?.active, (await row("Ambalaj"))?.active], [false, false]);
    const pages = refreshed;
    assert.deepEqual(ok(await save(next.map((c) => ({ ...c, role: null })), next)), await plain(), "fark yok");
    assert.equal(refreshed, pages, "fark yokken sayfa yenilenmez");
    ok(await save(next.map((c) => ({ ...c, role: null, active: true })), next));
    ok(await actions.deleteInvoiceCategory("Ek satır"));
  });

  test("uzun süren yazım: kaydetme ve silme sınırsız beklemez, yaklaşık 5 sn'de anlaşılır iletiyle döner; sonra geçer", async () => {
    ok(await save([...(await form()), { key: null, name: "Bekleyen", role: "gider", active: true }]));
    const other = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    const before = JSON.stringify(await list());
    const renamed = await form();
    renamed.find((r) => r.key === "Bekleyen")!.name = "Bekleyen iki";
    const timed = async (run: () => Promise<{ ok: boolean; error?: string }>) => {
      const t = performance.now();
      const r = await run();
      return { r, ms: performance.now() - t };
    };
    try {
      await other.unsafe("begin; select pg_advisory_xact_lock_shared(hashtext('invoice-categories'))");
      // Sınır kalkarsa test asılı kalmasın: kilit her durumda 9. saniyede bırakılır
      const release = setTimeout(() => void other.unsafe("rollback").catch(() => {}), 9000);
      try {
        const results = await Promise.all([timed(() => save(renamed)), timed(() => actions.deleteInvoiceCategory("Bekleyen"))]);
        for (const { r, ms } of results) {
          assert.equal(r.ok, false, "kilit tutulurken yazılmaz");
          assert.match(r.error ?? "", /Şu an panelde kayıt yazılıyor/);
          assert.ok(ms > 4500 && ms < 8000, `${Math.round(ms)} ms`);
        }
        assert.equal(JSON.stringify(await list()), before);
      } finally {
        clearTimeout(release);
      }
    } finally {
      await other.unsafe("rollback").catch(() => {});
      await other.end();
    }
    ok(await save(renamed));
    ok(await actions.deleteInvoiceCategory("Bekleyen"));
  });

  test("ad temizliği: çift boşluk teke iner, görünmeyen karakter ayıklanır; aynı görünen ikinci ad eklenmez", async () => {
    const add = async (name: string) => save([...(await form()), { key: null, name, role: "gider", active: true }]);
    ok(await add(" Servis \u200b  gideri\u00ad "));
    assert.deepEqual([(await row("Servis gideri"))?.key, (await row("Servis gideri"))?.name], ["Servis gideri", "Servis gideri"]);
    await refused(add("Ser\u2060vis gideri"), /iki kez yazılmış/);
    await refused(add("\u200b \u00ad"), /Kategori adı gerekli/);
    ok(await actions.deleteInvoiceCategory("Servis gideri"));
  });

  test("silinmiş Paraşüt faturasının kopyası: başka yazımla eklenen kategori eski değeri üstlenir, geri alma çalışır, yeri serbest", async () => {
    const [bill] = await db
      .insert(s.invoices)
      .values({ date: "2026-09-21", supplier: "Kalem Evi", category: "Kırtasiye", amount: 100, vat: 20, payable: 120, unpaid: true, source: "parasut", origin: "parasut", externalId: "9001" })
      .returning();
    const { externalId } = ok(await invoices.deleteInvoice(bill.id));
    assert.equal(externalId, "9001");
    ok(await actions.deleteInvoiceCategory("Kırtasiye"));
    await refused(invoices.unignoreParasutBill("9001"), /“Kırtasiye”\) silinmiş/);
    // Kopyadaki ad başka kategoriye verilemez: geri alınan fatura onun altına düşerdi, ad da geri eklenemezdi
    const taken = await form();
    taken.find((r) => r.key === "Hizmet")!.name = "Kırtasiye";
    await refused(save(taken), /geri alınabilir Paraşüt faturaları var/);
    // Hiçbir toplamda olmayan değerin yeri seçilebilir (kayıtlardaki eski değer gider kalmak zorundaydı)
    ok(await save([...(await form()), { key: null, name: "kirtasiye", role: "kafe_disi", active: true }]));
    const saved = (await row("Kırtasiye"))!;
    assert.deepEqual([saved.key, saved.name, saved.role], ["Kırtasiye", "kirtasiye", "kafe_disi"]);
    ok(await invoices.unignoreParasutBill("9001"));
    const [back] = await db.select().from(s.invoices).where(eq(s.invoices.externalId, "9001"));
    assert.equal(back.category, "Kırtasiye");
    await db.delete(s.invoices).where(eq(s.invoices.id, back.id));
    ok(await actions.deleteInvoiceCategory("Kırtasiye"));
    ok(await save([...(await form()), { key: null, name: "Kırtasiye", role: "gider", active: true }]));
  });

  test("aynı adın iki yazımı eski faturalarda: eklenen kategori yazılanı üstlenir; birebir yoksa seçim belirli; yalnız gider olur", async () => {
    const bill = (category: string, i: number) => ({ date: "2026-09-22", supplier: "Sarf Evi", category, amount: 10 + i, payable: 12 + i, unpaid: true });
    const add = async (name: string, role_: InvoiceCategoryInput["role"] = "gider") => save([...(await form()), { key: null, name, role: role_, active: true }]);
    for (const order of [["SARF", "Sarf", "SARF"], ["Sarf", "SARF", "Sarf"]]) {
      await db.insert(s.invoices).values(order.map(bill));
      const before = await figures();
      for (const [typed, key] of [["Sarf", "Sarf"], ["SARF", "SARF"], ["sarf", "SARF"]]) {
        await refused(add(typed, "kafe_disi"), /gider sayılıyor/);
        const saved = ok(await add(typed)).at(-1)!;
        assert.deepEqual([saved.key, saved.name, saved.role], [key, typed, "gider"], `${order.join(", ")}: “${typed}”`);
        assert.equal(await figures(), before);
        await db.delete(s.invoiceCategories).where(eq(s.invoiceCategories.key, key));
      }
      await db.delete(s.invoices).where(eq(s.invoices.supplier, "Sarf Evi"));
    }
  });

  /**
   * Kategori yazan her işlem ile silme, belirli sırayla: tablo yazmaya karşı kısa süre kilitlenir (okuma serbest), önce
   * başlayan yazımında bekler, öbürü sonra başlar. Hangisi önce başlarsa başlasın listede olmayan kategoriyle kayıt kalmaz
   */
  test("yarış: silme ile kategori yazan her işlem sıraya girer; silinmiş kategoriyle kayıt yazılmaz, kullanılan kategori silinmez", async () => {
    const [expenses, parasut] = [await import("../src/server/actions/expenses"), await import("../src/server/actions/parasut")];
    const other = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    const base = { date: "2026-09-22", supplier: "Yarış Ltd", description: null, invoiceNo: null, amount: 100, discount: 0, payable: 120, unpaid: true, note: null };
    const insert = async (category: string, p: Partial<typeof s.invoices.$inferInsert> = {}) =>
      (await db.insert(s.invoices).values({ date: base.date, supplier: base.supplier, category, amount: 100, payable: 120, unpaid: true, ...p }).returning({ id: s.invoices.id }))[0].id;
    type Result = Promise<{ ok: boolean; error?: string }>;
    interface Writer {
      name: string;
      table: "invoices" | "parasut_category_rules" | "expense_categories";
      /** Hazırlık (kategori henüz hiçbir kayıtta yok), sonra yazımın kendisi */
      prepare: (category: string) => Promise<() => Result>;
      refusal: RegExp;
    }
    const writers: Writer[] = [
      { name: "yeni fatura", table: "invoices", prepare: async (category) => () => invoices.saveInvoice({ id: null, ...base, category }), refusal: /az önce silindi/ },
      {
        // Kasadan faturalı alımdan ("Faturalar'a ekle"): kendi işlemi var. Yer ve tutar öbür faturalara eşleşmez, satır bekler
        name: "kasadan çıkanın faturası",
        table: "invoices",
        prepare: async (category) => {
          const [supplier, payable] = [`Kasa ${category}`, category.endsWith("a") ? 731 : 947];
          const [out] = await db.insert(s.cashOuts).values({ date: base.date, kind: "harcama", amount: payable, store: supplier, docType: "e_arsiv", createdByName: "Deneme" }).returning({ id: s.cashOuts.id });
          return () => invoices.saveInvoice({ id: null, ...base, supplier, payable, unpaid: false, paidAt: base.date, category, cashOutId: out.id });
        },
        refusal: /az önce silindi/,
      },
      {
        name: "fatura düzenleme",
        table: "invoices",
        prepare: async (category) => {
          const id = await insert("Diğer");
          return () => invoices.saveInvoice({ id, ...base, category });
        },
        refusal: /az önce silindi/,
      },
      {
        name: "toplu değiştirme",
        table: "invoices",
        prepare: async (category) => {
          const ids = [await insert("Diğer"), await insert("Hizmet")];
          return () => invoices.setInvoiceCategory(ids.map((id) => ({ id, category })));
        },
        refusal: /Kategori seçin/,
      },
      {
        name: "elle girilen faturayı geri alma",
        table: "invoices",
        prepare: async (category) => {
          const r = ok(await invoices.deleteInvoice(await insert(category)));
          return () => invoices.restoreInvoice(r.snapshot!);
        },
        refusal: /silinmiş\. Ayarlar/,
      },
      {
        name: "Paraşüt faturasını geri alma",
        table: "invoices",
        prepare: async (category) => {
          const externalId = String(9100 + Math.abs([...category].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 800, 7)));
          ok(await invoices.deleteInvoice(await insert(category, { source: "parasut", origin: "parasut", externalId })));
          return () => invoices.unignoreParasutBill(externalId);
        },
        refusal: /silinmiş\. Ayarlar/,
      },
      {
        name: "Paraşüt kuralı",
        table: "parasut_category_rules",
        prepare: async (category) => () => parasut.saveCategoryRule({ id: null, matchType: "supplier", pattern: `yaris ${category}`, category, priority: 1 }),
        refusal: /Kategori seçin/,
      },
      {
        name: "Aylık harcamalar bağı",
        table: "expense_categories",
        prepare: async (category) => () => expenses.saveExpenseCategory({ id: null, name: `Bağ ${category}`, section: "genel", panelGroup: "diger", invoiceCategory: category, monthly: false, active: true }),
        refusal: /harcamaya bağlanamaz/,
      },
    ];
    /** Bu kadar oturum kilit bekliyor ya da `done` bitti */
    const waiting = async (n: number, done: () => boolean) => {
      for (let i = 0; i < 200; i++) {
        const [{ c }] = await other<{ c: number }[]>`select count(distinct l.pid)::int as c from pg_locks l join pg_stat_activity a using (pid) where not l.granted and a.datname = current_database()`;
        if (c >= n || done()) return;
        await new Promise((r) => setTimeout(r, 10));
      }
      assert.fail("kilit beklenmedi");
    };
    const track = <T>(p: Promise<T>) => {
      const t = { p, done: false };
      void p.finally(() => (t.done = true)).catch(() => {});
      return t;
    };
    const kept = async (category: string) => {
      const [{ n }] = await db.execute<{ n: number }>(sql`SELECT ((SELECT count(*) FROM invoices WHERE category = ${category}) + (SELECT count(*) FROM parasut_category_rules WHERE category = ${category}) + (SELECT count(*) FROM expense_categories WHERE invoice_category = ${category}))::int AS n`);
      return n;
    };
    try {
      for (const [i, w] of writers.entries()) {
        for (const first of ["yazım", "silme"] as const) {
          const category = `Yarış ${i + 1}${first === "yazım" ? "a" : "b"}`;
          ok(await save([...(await form()), { key: null, name: category, role: "gider", active: true }]));
          const write = await w.prepare(category);
          assert.equal(await kept(category), 0);
          // Yazım önce: hedef tablo yazmaya kapalı; silme önce: kategori tablosu yazmaya kapalı
          await other.unsafe(`begin; lock table ${first === "yazım" ? w.table : "invoice_categories"} in share mode`);
          let writing: { p: Result; done: boolean };
          let deleting: { p: Result; done: boolean };
          try {
            if (first === "yazım") {
              writing = track(write());
              await waiting(1, () => writing.done);
              deleting = track(actions.deleteInvoiceCategory(category));
              await waiting(2, () => deleting.done);
            } else {
              deleting = track(actions.deleteInvoiceCategory(category));
              await waiting(1, () => deleting.done);
              writing = track(write());
              await waiting(2, () => writing.done);
            }
          } finally {
            await other.unsafe("commit");
          }
          const [written, deleted] = [await writing.p, await deleting.p];
          const label = `${w.name}, önce ${first}`;
          if (first === "yazım") {
            assert.equal(written.ok, true, `${label}: ${written.error}`);
            assert.equal(deleted.ok, false, `${label}: kullanılan kategori silinmemeli`);
            assert.match(deleted.error ?? "", /silmek yerine pasif yapın/, label);
            assert.ok(await row(category), label);
            assert.ok((await kept(category)) > 0, label);
          } else {
            assert.equal(deleted.ok, true, `${label}: ${deleted.error}`);
            assert.equal(written.ok, false, `${label}: silinmiş kategoriyle yazılmamalı`);
            assert.match(written.error ?? "", w.refusal, label);
            assert.equal(await row(category), undefined, label);
            assert.equal(await kept(category), 0, label);
          }
        }
      }
    } finally {
      await other.end();
    }
  });

  test("yarış: kategorisi e-faturanın kalemlerinden yeniden seçilen kayıt, seçilen kategori o arada silindiyse eski kategorisinde kalır", async () => {
    ok(await save([...(await form()), { key: null, name: "Kalem yarışı", role: "gider", active: true }]));
    const rule = ok(await (await import("../src/server/actions/parasut")).saveCategoryRule({ id: null, matchType: "keyword", pattern: "espresso", category: "Kalem yarışı", priority: 1 }));
    assert.equal(rule, null);
    const note = "Paraşüt e-faturası (içeri alınmadan) · kategori: eşleşme yok";
    const bill = (eInvoiceId: string) => ({ date: "2026-09-23", supplier: "Örnek Kahve", category: "Diğer", amount: 2000, vat: 200, payable: 2200, unpaid: true, source: "parasut" as const, origin: "parasut" as const, needsReview: true, note, eInvoiceId });
    const xml = `<?xml version="1.0"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"><cbc:ID>ABC2026000000123</cbc:ID><cbc:InvoiceTypeCode>SATIS</cbc:InvoiceTypeCode><cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount currencyID="TRY">2000</cbc:TaxExclusiveAmount><cbc:PayableAmount currencyID="TRY">2200</cbc:PayableAmount></cac:LegalMonetaryTotal><cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="KGM">2.5</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="TRY">2000</cbc:LineExtensionAmount><cac:Item><cbc:Name>Espresso çekirdeği</cbc:Name></cac:Item><cac:Price><cbc:PriceAmount currencyID="TRY">800</cbc:PriceAmount></cac:Price></cac:InvoiceLine></Invoice>`;
    const { readEInvoiceLines } = await import("../src/server/parasut/lines");
    const read = (during: () => Promise<unknown>) =>
      readEInvoiceLines({ account: "tuzla", getBytes: async () => (await during(), { bytes: Buffer.from(xml, "utf8") }) } as never, { until: Date.now() + 60_000 });
    const of = async (eInvoiceId: string) => (await db.select().from(s.invoices).where(eq(s.invoices.eInvoiceId, eInvoiceId)))[0];
    // Kategori dururken kalemlerden seçilir
    await db.insert(s.invoices).values(bill("ub1"));
    await read(async () => {});
    assert.deepEqual([(await of("ub1")).category, (await of("ub1")).note], ["Kalem yarışı", note.replace("eşleşme yok", "kural: “espresso”")]);
    await db.delete(s.invoices).where(eq(s.invoices.eInvoiceId, "ub1"));
    // Liste okunduktan sonra kural ve kategori silinir
    await db.insert(s.invoices).values(bill("ub2"));
    await read(async () => {
      await db.delete(s.parasutCategoryRules).where(eq(s.parasutCategoryRules.category, "Kalem yarışı"));
      ok(await actions.deleteInvoiceCategory("Kalem yarışı"));
    });
    const after = await of("ub2");
    assert.deepEqual([after.category, after.note, after.needsReview], ["Diğer", note, true]);
    assert.ok(after.ublReadAt, "kalemler yine okundu");
    assert.equal((await db.select().from(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, after.id))).length, 1);
  });

  test("yetki: yönetici olmayan hiçbir şey yazamaz; eşzamanlı iki kayıttan ikisi de bütün kalır", async () => {
    const before = JSON.stringify(await list());
    role = "mudur";
    try {
      assert.equal((await save([{ key: null, name: "Sızan", role: "gider", active: true }])).ok, false);
      assert.equal((await actions.deleteInvoiceCategory("Kırtasiye")).ok, false);
    } finally {
      role = "admin";
    }
    assert.equal(JSON.stringify(await list()), before);
    const a = [...(await form()), { key: null, name: "Eşzamanlı A", role: "gider" as const, active: true }];
    const b = [...(await form()), { key: null, name: "Eşzamanlı B", role: "gider" as const, active: true }];
    const base = await seen();
    const res = await Promise.all([save(a, base), save(b, base)]);
    assert.deepEqual(res.map((r) => r.ok).sort(), [false, true], "ikincisi bayat listeyle yazmaz");
    assert.equal((await list()).filter((c) => c.name.startsWith("Eşzamanlı")).length, 1);
  });
});
