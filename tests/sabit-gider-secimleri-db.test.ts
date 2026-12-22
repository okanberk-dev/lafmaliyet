// Sabit giderin kalem kartında seçilen grubu ve kira stopajı işareti (DP7, 18 Aralık 2026; göç 0143), gerçek Postgres'te:
// - göç 0143 yalnız iki boş sütun ekler: göç 0142'de kalmış dolu tabloda kayıtlar bayt bayt aynı kalır, yeni sütunlar boş;
//   seçimi olmayan kalemlerin grubu ve çift sayım uyarısı addan bulunur (DP7'den önceki kural; tests/sabit-gider-secimleri.test.ts
//   kuralı eski kodla karşılaştırır); ikinci göç bir şey yapmaz;
// - saveFixedExpense seçimi saklar; verilmezse yeni kalemde boş, düzenlemede değişmez; null seçimi kaldırır;
// - seçim değişince "Para nereye gitti?"de yalnız o kalemin tutarı grup değiştirir, Gelir-gider hücreleri ve kâr aynı;
//   kira stopajı işareti uyarıyı açar ya da kapatır, tutar aynı; işlem geçmişi değişen seçimi yazar.
//
// SABIT_SECIM_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: SABIT_SECIM_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/sabit-gider-secimleri-db.test.ts

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES, EXPENSE_SHARED } from "../src/lib/branches";
import { currentMonthTR, stopajKey } from "../src/lib/calc/engine";
import { fixedCostsForMonth } from "../src/lib/calc/insights";
import { panelGroupGuess, rentStopajItemGuess } from "../src/lib/fixed-expense-choices";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.SABIT_SECIM_TEST_DATABASE_URL;
const DB_NAME = `laffogato_sabit_secim_${process.pid}`;
const CUR = currentMonthTR();
const GOC = "drizzle/0143_sabit_gider_secimleri.sql";

describe("sabit gider seçimleri: veritabanında", { skip: !SERVER_URL && "SABIT_SECIM_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let costs: typeof import("../src/server/actions/costs");
  let loadModel: typeof import("../src/server/data/dataset").loadModel;
  let withBranchScope: typeof import("../src/server/branch-scope").withBranchScope;
  let eskiGoc = "";

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "sabit-secim-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    // Göç 0142'de kalmış veritabanı: günlüğün 0143 ve sonraki girdileri çıkarılmış kopya
    eskiGoc = mkdtempSync(join(tmpdir(), "sabit-secim-goc-"));
    cpSync("drizzle", eskiGoc, { recursive: true });
    const gunluk = JSON.parse(readFileSync(join(eskiGoc, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
    const sira = gunluk.entries.findIndex((e) => e.tag === "0143_sabit_gider_secimleri");
    assert.ok(sira >= 0, "göç 0143 günlükte");
    gunluk.entries.splice(sira);
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify(gunluk));
    await migrate(db, { migrationsFolder: eskiGoc });
    // Eski göçteki tabloda sonradan eklenen sütunlar yok: hesap yalnız o günün sütunlarıyla yazılır
    const [u] = [...((await db.execute(sql`insert into users (email, name, password_hash, role) values (${"yonetici@laffogato.net"}, 'Yönetici', 'x', 'admin') returning id, email, name`)) as unknown as { id: number; email: string; name: string }[])];
    const me = async () => ({ ...u, role: "admin" as const, branchId: null, subeKapsami: null, anaIsletme: false });
    stub(require.resolve("../src/server/auth/dal"), { getCurrentUser: me, requireUser: me, requireAdmin: me });
    costs = await import("../src/server/actions/costs");
    loadModel = (await import("../src/server/data/dataset")).loadModel;
    withBranchScope = (await import("../src/server/branch-scope")).withBranchScope;
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
    if (eskiGoc) rmSync(eskiGoc, { recursive: true, force: true });
  });

  /** Sorgunun satırları düz nesne olarak (sürücünün sonuç sınıfı değil) */
  const rows = async <T>(q: ReturnType<typeof sql>) => [...((await db.execute(q)) as unknown as T[])].map((r) => ({ ...r }));
  const ok = <T>(r: { ok: true; data: T } | { ok: false; error: string }, m: string): T => {
    if (!r.ok) assert.fail(`${m}: ${r.error}`);
    return r.data;
  };
  const kalem = async (name: string) => (await db.select().from(s.fixedExpenses).where(eq(s.fixedExpenses.name, name)))[0];
  const sonGunluk = async () => (await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];
  const kaydet = (x: Parameters<typeof costs.saveFixedExpense>[0]) => withBranchScope(ALL_BRANCHES, () => costs.saveFixedExpense(x));

  test("göç 0143: yalnız iki boş sütun; dolu tablonun kayıtları aynı, seçimsiz kalemler addan", async () => {
    // Dosya: yalnız sütun ekler; doldurmaz, daraltmaz, silmez
    const ifadeler = readFileSync(GOC, "utf8")
      .split("--> statement-breakpoint")
      .map((x) => x.replace(/^--.*$/gm, "").trim())
      .filter(Boolean);
    assert.deepEqual(ifadeler, ['ALTER TABLE "fixed_expenses" ADD COLUMN "panel_group" text;', 'ALTER TABLE "fixed_expenses" ADD COLUMN "rent_stopaj_item" boolean;']);

    // Göç 0142 şemasında dolu tablo: her bölümden, addan dört gruba ve stopaj işaretine düşen adlar; resmi kiralı kira
    await db.execute(sql`
      INSERT INTO fixed_expenses (name, section, period, amount, vat_rate, note, active, start_month, end_month, sort_order, tax_withholding, official_amount, official_basis, landlord_type, prorate, branch_id)
      VALUES
        ('Kira', 'kira', 'aylik', 160000, NULL, 'sözleşme', true, NULL, NULL, 1, NULL, 100000, 'brut', 'sahis', false, NULL),
        ('Ortak gider avansı (Opera)', 'kira', 'aylik', 12000, NULL, NULL, true, NULL, NULL, 2, NULL, NULL, NULL, NULL, true, NULL),
        ('KİRA STOPAJI', 'genel', 'aylik', 20000, 0, NULL, true, NULL, NULL, 3, NULL, NULL, NULL, NULL, true, NULL),
        ('Muhasebeci', 'personel', 'aylik', 10000, 0.2, NULL, true, NULL, NULL, 4, 'serbest_meslek', NULL, NULL, NULL, true, NULL),
        ('Part-time çalışan', 'personel', 'haftalik', 3000, NULL, NULL, true, NULL, NULL, 5, NULL, NULL, NULL, NULL, true, NULL),
        ('INSTAGRAM REKLAMI', 'genel', 'aylik', 30000, NULL, NULL, true, NULL, NULL, 6, 'internet_reklam_yurtdisi', NULL, NULL, NULL, true, NULL),
        ('Elektrik', 'faturalar', 'aylik', 9000.5, 0.2, NULL, true, NULL, NULL, 7, NULL, NULL, NULL, NULL, true, NULL),
        ('Eski yazılım', 'genel', 'yillik', 6000, NULL, NULL, false, NULL, '2026-01', 8, 'yok', NULL, NULL, NULL, true, NULL)
    `);
    const anlik = async () => (await rows<{ j: Record<string, unknown> }>(sql`SELECT row_to_json(f) AS j FROM fixed_expenses f ORDER BY id`)).map((r) => r.j);
    const once = await anlik();
    assert.equal(once.length, 8);
    assert.ok(once.every((r) => !("panel_group" in r) && !("rent_stopaj_item" in r)), "göçten önce sütun yok");
    const surumOnce = await rows(sql`SELECT * FROM fixed_expense_versions ORDER BY id`);

    await migrate(db, { migrationsFolder: "drizzle" });
    const sonra = await anlik();
    assert.deepEqual(
      sonra.map(({ panel_group, rent_stopaj_item, ...r }) => (assert.equal(panel_group, null), assert.equal(rent_stopaj_item, null), r)),
      once,
      "öbür sütunlar bayt bayt aynı, yeni sütunlar boş",
    );
    assert.deepEqual(await rows(sql`SELECT * FROM fixed_expense_versions ORDER BY id`), surumOnce);
    const sutunlar = await rows<{ column_name: string; data_type: string; is_nullable: string; column_default: string | null }>(
      sql`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'fixed_expenses' AND column_name IN ('panel_group', 'rent_stopaj_item') ORDER BY column_name`,
    );
    assert.deepEqual(sutunlar, [
      { column_name: "panel_group", data_type: "text", is_nullable: "YES", column_default: null },
      { column_name: "rent_stopaj_item", data_type: "boolean", is_nullable: "YES", column_default: null },
    ]);
    // İkinci göç bir şey yapmaz
    await migrate(db, { migrationsFolder: "drizzle" });
    assert.deepEqual(await anlik(), sonra);

    // Seçimsiz kalemlerin grubu ve stopaj işareti addan (göçten önceki kural)
    const model = await loadModel();
    const satirlar = fixedCostsForMonth(model, CUR).lines.filter((l) => l.key.startsWith("fixed:"));
    const ad = new Map(model.ds.fixedExpenses.map((f) => [`fixed:${f.id}`, f]));
    assert.deepEqual(
      satirlar.map((l) => [ad.get(l.key)!.name, l.group]),
      satirlar.map((l) => [ad.get(l.key)!.name, panelGroupGuess(ad.get(l.key)!.name, ad.get(l.key)!.section)]),
    );
    assert.deepEqual(Object.fromEntries(satirlar.map((l) => [ad.get(l.key)!.name, l.group])), {
      Kira: "kira",
      "Ortak gider avansı (Opera)": "diger",
      "KİRA STOPAJI": "diger",
      Muhasebeci: "diger",
      "Part-time çalışan": "personel",
      "INSTAGRAM REKLAMI": "reklam",
      Elektrik: "diger",
    });
    assert.equal(rentStopajItemGuess("KİRA STOPAJI"), true);
    const kira = await kalem("Kira");
    assert.match(model.pnlMonth(CUR).cells.get(stopajKey(kira.id))!.warn ?? "", /"KİRA STOPAJI" sabit gideri de sayılıyor/, "addan çift sayım uyarısı");
  });

  test("kart seçimi: yeni kalemde saklanır, verilmezse boş; düzenlemede verilmezse değişmez, null kaldırır", async () => {
    ok(await kaydet({ id: null, name: "Tabela bakımı", section: "genel", period: "aylik", amount: 2_000, note: null, branchId: EXPENSE_SHARED, panelGroup: "reklam", rentStopajItem: false }), "seçimle yeni");
    ok(await kaydet({ id: null, name: "Su arıtma", section: "faturalar", period: "aylik", amount: 500, note: null, branchId: EXPENSE_SHARED }), "seçimsiz yeni");
    const tabela = await kalem("Tabela bakımı");
    assert.equal(tabela.panelGroup, "reklam");
    assert.equal(tabela.rentStopajItem, false);
    const su = await kalem("Su arıtma");
    assert.equal(su.panelGroup, null, "verilmezse boş: addan");
    assert.equal(su.rentStopajItem, null);
    // Düzenleme: verilmezse değişmez (ad değişse de)
    ok(await kaydet({ id: tabela.id, name: "Tabela ve vitrin bakımı", section: "genel", period: "aylik", amount: 2_000, note: null }), "seçimsiz düzenleme");
    assert.equal((await kalem("Tabela ve vitrin bakımı")).panelGroup, "reklam");
    assert.equal((await kalem("Tabela ve vitrin bakımı")).rentStopajItem, false);
    // null seçimi kaldırır
    ok(await kaydet({ id: tabela.id, name: "Tabela ve vitrin bakımı", section: "genel", period: "aylik", amount: 2_000, note: null, panelGroup: null, rentStopajItem: null }), "seçimi kaldır");
    assert.equal((await kalem("Tabela ve vitrin bakımı")).panelGroup, null);
    assert.equal((await kalem("Tabela ve vitrin bakımı")).rentStopajItem, null);
    // Geçersiz grup reddedilir, hiçbir şey yazılmaz
    const r = await kaydet({ id: su.id, name: "Su arıtma", section: "faturalar", period: "aylik", amount: 500, note: null, panelGroup: "vergi" as never });
    assert.equal(r.ok, false);
    assert.equal((await kalem("Su arıtma")).panelGroup, null);
  });

  test("grup seçimi değişince Para nereye gitti'de yalnız o kalem grup değiştirir; Gelir-gider ve kâr aynı; günlüğe yazılır", async () => {
    const elektrik = await kalem("Elektrik");
    const m0 = await loadModel();
    const once = fixedCostsForMonth(m0, CUR);
    const tutar = once.lines.find((l) => l.key === `fixed:${elektrik.id}`)!.value;
    assert.ok(tutar > 0, "Elektrik'in bu ay tutarı var");
    const kartla = { id: elektrik.id, name: "Elektrik", section: "faturalar" as const, period: "aylik" as const, amount: elektrik.amount, note: null };
    // Kartın addan önerisini değiştirmeden kaydetmek: seçim saklanır, hiçbir rakam ve günlükte grup değişmez
    ok(await kaydet({ ...kartla, panelGroup: "diger" }), "öneriyle kaydet");
    assert.equal((await kalem("Elektrik")).panelGroup, "diger");
    assert.doesNotMatch((await sonGunluk()).detail ?? "", /Genel bakış grubu/);
    assert.deepEqual(fixedCostsForMonth(await loadModel(), CUR), once);

    ok(await kaydet({ ...kartla, panelGroup: "reklam" }), "grubu değiştir");
    assert.match((await sonGunluk()).detail ?? "", /^Elektrik: .* · Genel bakış grubu: Reklam/);
    const m1 = await loadModel();
    const sonra = fixedCostsForMonth(m1, CUR);
    const f = (b: typeof once) => Object.fromEntries(b.flow.map((l) => [l.key, l.amount]));
    const yakin = (a: number, b: number, m: string) => assert.ok(Math.abs(a - b) < 1e-6, `${m}: ${a} ≠ ${b}`);
    yakin(f(sonra).reklam, f(once).reklam + tutar, "Reklam kalemin tutarı kadar artar");
    yakin(f(sonra).diger, f(once).diger - tutar, "Diğer o kadar azalır");
    assert.equal(f(sonra).kira, f(once).kira);
    assert.equal(f(sonra).personel, f(once).personel);
    assert.equal(sonra.total, once.total);
    assert.deepEqual(
      sonra.lines.filter((l, i) => JSON.stringify(l) !== JSON.stringify(once.lines[i])).map((l) => [l.key, l.group]),
      [[`fixed:${elektrik.id}`, "reklam"]],
      "değişen yalnız Elektrik'in satırı",
    );
    assert.deepEqual([...m1.pnlMonth(CUR).cells], [...m0.pnlMonth(CUR).cells], "Gelir-gider hücreleri aynı");
    assert.equal(m1.pnlMonth(CUR).profit, m0.pnlMonth(CUR).profit);
    // Kayıtlı seçim ad değişince değişmez
    ok(await kaydet({ ...kartla, name: "Elektrik (dükkan)" }), "ad değişti");
    assert.equal(fixedCostsForMonth(await loadModel(), CUR).lines.find((l) => l.key === `fixed:${elektrik.id}`)!.group, "reklam");
  });

  test("kira stopajı kalemi: kartta 'değil' seçilince uyarı kalkar, başka kalem işaretlenince gelir; tutar aynı", async () => {
    const kira = await kalem("Kira");
    const stopaj = await kalem("KİRA STOPAJI");
    const hucre = async () => (await loadModel()).pnlMonth(CUR).cells.get(stopajKey(kira.id))!;
    const once = await hucre();
    assert.match(once.warn ?? "", /KİRA STOPAJI/);
    ok(await kaydet({ id: stopaj.id, name: "KİRA STOPAJI", section: "genel", period: "aylik", amount: 20_000, note: null, rentStopajItem: false }), "değil");
    assert.match((await sonGunluk()).detail ?? "", / · kira stopajı kalemi değil/);
    const kalkti = await hucre();
    assert.equal(kalkti.warn, undefined);
    assert.equal(kalkti.value, once.value, "stopaj tutarı aynı");
    const muhtasar = ok(
      await kaydet({ id: null, name: "Muhtasar - dükkan", section: "kira", period: "aylik", amount: 20_000, note: null, branchId: EXPENSE_SHARED, rentStopajItem: true }),
      "işaretli yeni kalem",
    );
    assert.equal((await db.select().from(s.fixedExpenses).where(eq(s.fixedExpenses.id, muhtasar.id)))[0].rentStopajItem, true);
    assert.match((await sonGunluk()).detail ?? "", / · kira stopajı kalemi/);
    const geldi = await hucre();
    assert.match(geldi.warn ?? "", /"Muhtasar - dükkan" sabit gideri de sayılıyor/);
    assert.equal(geldi.value, once.value);
  });
});
