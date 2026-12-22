// Hatırlatıcının muhtasar rolü (19 Aralık 2026; göç 0145), gerçek Postgres'te:
// - göç 0145 yalnız bir boş sütun ekler: bir önceki göçte kalmış dolu tabloda kayıtlar bayt bayt aynı kalır, yeni sütun boş;
//   ikinci göç bir şey yapmaz;
// - saveReminder rolü saklar; verilmezse yeni hatırlatıcıda boş, düzenlemede değişmez; null seçimi kaldırır; işlem geçmişi
//   yalnız değişen seçimi yazar; ertelenen dönemin kopyası rolü taşır;
// - Ödemeler'in ve Vergi'nin veri yolu alanı taşır: nakit planının okuduğu hatırlatıcılar ve vergi takviminin
//   "Ödemeler'de var" işareti seçilen rolle.
//
// MUHTASAR_ROLU_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: MUHTASAR_ROLU_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/hatirlatici-muhtasar-rolu-db.test.ts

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
import { isMuhtasarTotalReminder, isRentWithholdingReminder } from "../src/lib/reminders";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.MUHTASAR_ROLU_TEST_DATABASE_URL;
const DB_NAME = `laffogato_muhtasar_rolu_${process.pid}`;
const GOC = "drizzle/0145_hatirlatici_muhtasar_rolu.sql";
const BUGUN = "2026-12-19";

describe("hatırlatıcının muhtasar rolü: veritabanında", { skip: !SERVER_URL && "MUHTASAR_ROLU_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let actions: typeof import("../src/server/actions/reminders");
  let withBranchScope: typeof import("../src/server/branch-scope").withBranchScope;
  let eskiGoc = "";

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "muhtasar-rolu-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    // Bir önceki göçte kalmış veritabanı: günlük 0145'ten itibaren kesilmiş kopya (sonraki göçler de sonradan uygulanır)
    eskiGoc = mkdtempSync(join(tmpdir(), "muhtasar-rolu-goc-"));
    cpSync("drizzle", eskiGoc, { recursive: true });
    const gunluk = JSON.parse(readFileSync(join(eskiGoc, "meta/_journal.json"), "utf8")) as { entries: { tag: string }[] };
    const sira = gunluk.entries.findIndex((e) => e.tag === "0145_hatirlatici_muhtasar_rolu");
    assert.ok(sira > 0, "göç 0145 günlükte");
    gunluk.entries = gunluk.entries.slice(0, sira);
    writeFileSync(join(eskiGoc, "meta/_journal.json"), JSON.stringify(gunluk));
    await migrate(db, { migrationsFolder: eskiGoc });
    // Eski göçteki tabloda sonradan eklenen sütunlar yok: hesap yalnız o günün sütunlarıyla yazılır
    const [u] = [...((await db.execute(sql`insert into users (email, name, password_hash, role) values (${"yonetici@laffogato.net"}, 'Yönetici', 'x', 'admin') returning id, email, name`)) as unknown as { id: number; email: string; name: string }[])];
    const me = async () => ({ ...u, role: "admin" as const, branchId: null, subeKapsami: null, anaIsletme: false });
    stub(require.resolve("../src/server/auth/dal"), { getCurrentUser: me, requireUser: me, requireAdmin: me });
    actions = await import("../src/server/actions/reminders");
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
  const hat = async (title: string) => (await db.select().from(s.reminders).where(eq(s.reminders.title, title)))[0];
  const sonGunluk = async () => (await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id)).limit(1))[0];
  const kaydet = (x: Parameters<typeof actions.saveReminder>[0]) => withBranchScope(ALL_BRANCHES, () => actions.saveReminder(x));
  const taslak = (title: string, over: Partial<Parameters<typeof actions.saveReminder>[0]> = {}): Parameters<typeof actions.saveReminder>[0] => ({
    id: null,
    title,
    kind: "vergi",
    amount: 30_000,
    dueDate: "2026-12-26",
    repeat: "monthly",
    remindDaysBefore: 5,
    note: null,
    active: true,
    branchId: EXPENSE_SHARED,
    ...over,
  });

  test("göç 0145: yalnız bir boş sütun; dolu tablonun kayıtları aynı", async () => {
    // Dosya: yalnız sütun ekler; doldurmaz, daraltmaz, silmez
    const ifadeler = readFileSync(GOC, "utf8")
      .split("--> statement-breakpoint")
      .map((x) => x.replace(/^--.*$/gm, "").trim())
      .filter(Boolean);
    assert.deepEqual(ifadeler, ['ALTER TABLE "reminders" ADD COLUMN "muhtasar_rolu" text;']);

    // Bir önceki göçün şemasında dolu tablo: muhtasar, kira stopajı, KDV, SGK, sıradan ödeme
    await db.execute(sql`
      INSERT INTO reminders (title, kind, amount, due_date, anchor_date, repeat, remind_days_before, note, active, branch_id)
      VALUES
        ('Muhtasar ve prim hizmet beyannamesi', 'vergi', 30000, '2026-12-26', '2026-10-26', 'monthly', 5, 'Önceki ayın stopajı', true, NULL),
        ('Kira stopajı', 'kira', 8000, '2026-12-26', '2026-12-26', 'monthly', 3, NULL, true, NULL),
        ('KDV beyannamesi ve ödemesi', 'vergi', NULL, '2026-12-28', '2026-12-28', 'monthly', 5, NULL, true, NULL),
        ('SGK prim ödemesi', 'vergi', 23118.5, '2026-12-31', '2026-01-31', 'monthly', 5, NULL, false, NULL),
        ('Elektrik', 'fatura', 1500, '2027-01-05', '2027-01-05', 'none', 3, NULL, true, NULL)
    `);
    const anlik = async () => (await rows<{ j: Record<string, unknown> }>(sql`SELECT row_to_json(r) AS j FROM reminders r ORDER BY id`)).map((r) => r.j);
    const once = await anlik();
    assert.equal(once.length, 5);
    assert.ok(once.every((r) => !("muhtasar_rolu" in r)), "göçten önce sütun yok");

    await migrate(db, { migrationsFolder: "drizzle" });
    const sonra = await anlik();
    assert.deepEqual(
      sonra.map(({ muhtasar_rolu, ...r }) => (assert.equal(muhtasar_rolu, null), r)),
      once,
      "öbür sütunlar bayt bayt aynı, yeni sütun boş",
    );
    const sutun = await rows(sql`SELECT data_type, is_nullable, column_default FROM information_schema.columns WHERE table_name = 'reminders' AND column_name = 'muhtasar_rolu'`);
    assert.deepEqual(sutun, [{ data_type: "text", is_nullable: "YES", column_default: null }]);
    // İkinci göç bir şey yapmaz
    await migrate(db, { migrationsFolder: "drizzle" });
    assert.deepEqual(await anlik(), sonra);
    // Rolsüz eski kayıtlar başlıktan tanınır (bugünkü kural)
    assert.equal(isMuhtasarTotalReminder(await hat("Muhtasar ve prim hizmet beyannamesi")), true);
    assert.equal(isRentWithholdingReminder(await hat("Kira stopajı")), true);
  });

  test("saveReminder: seçilince saklar, verilmezse değişmez, null kaldırır; işlem geçmişi yalnız değişen seçimi yazar", async () => {
    // Yeni, rol verilmedi: boş (başlıktan)
    ok(await kaydet(taslak("Stopaj ödemesi")), "rolsüz yeni");
    const a = await hat("Stopaj ödemesi");
    assert.equal(a.muhtasarRolu, null);
    assert.equal((await sonGunluk()).detail, "Stopaj ödemesi · 26.12.2026");
    // Yeni, rol seçildi
    ok(await kaydet(taslak("İşyeri kirası ödemesi", { kind: "kira", amount: 8_000, muhtasarRolu: "kira_stopaji" })), "rollü yeni");
    const b = await hat("İşyeri kirası ödemesi");
    assert.equal(b.muhtasarRolu, "kira_stopaji");
    assert.equal((await sonGunluk()).detail, "İşyeri kirası ödemesi · 26.12.2026 · muhtasar rolü: Kira stopajı");
    // Düzenleme, rol seçildi
    ok(await kaydet(taslak("Stopaj ödemesi", { id: a.id, muhtasarRolu: "muhtasar" })), "rol seçildi");
    assert.equal((await hat("Stopaj ödemesi")).muhtasarRolu, "muhtasar");
    assert.equal((await sonGunluk()).detail, "Stopaj ödemesi · 26.12.2026 · muhtasar rolü: Muhtasar");
    // Düzenleme, rol verilmedi (başlık değişti): değişmez, geçmişe yazılmaz
    ok(await kaydet(taslak("Aylık stopaj", { id: a.id })), "rol verilmedi");
    assert.equal((await hat("Aylık stopaj")).muhtasarRolu, "muhtasar");
    assert.equal((await sonGunluk()).detail, "Aylık stopaj · 26.12.2026");
    // Aynı rol yeniden gönderildi: geçmişe yazılmaz
    ok(await kaydet(taslak("Aylık stopaj", { id: a.id, muhtasarRolu: "muhtasar" })), "aynı rol");
    assert.equal((await sonGunluk()).detail, "Aylık stopaj · 26.12.2026");
    // "Hiçbiri"
    ok(await kaydet(taslak("Aylık stopaj", { id: a.id, muhtasarRolu: "degil" })), "hiçbiri");
    assert.equal((await hat("Aylık stopaj")).muhtasarRolu, "degil");
    assert.equal((await sonGunluk()).detail, "Aylık stopaj · 26.12.2026 · muhtasar değil");
    // null: seçim kalkar, başlıktan
    ok(await kaydet(taslak("Aylık stopaj", { id: a.id, muhtasarRolu: null })), "kaldırıldı");
    assert.equal((await hat("Aylık stopaj")).muhtasarRolu, null);
    assert.equal((await sonGunluk()).detail, "Aylık stopaj · 26.12.2026 · muhtasar rolü başlıktan");
    // Geçersiz değer reddedilir
    const red = await kaydet({ ...taslak("Aylık stopaj", { id: a.id }), muhtasarRolu: "kdv" as never });
    assert.equal(red.ok, false);
    assert.equal((await hat("Aylık stopaj")).muhtasarRolu, null);
  });

  test("erteleme: tekrar edenin bu dönemi tek seferlik kopyaya taşınır, kopya rolü taşır", async () => {
    const b = await hat("İşyeri kirası ödemesi");
    ok(await withBranchScope(ALL_BRANCHES, () => actions.postponeReminder(b.id, "week")), "ertele");
    const kopyalar = (await db.select().from(s.reminders).where(eq(s.reminders.title, "İşyeri kirası ödemesi"))).filter((r) => r.id !== b.id);
    assert.equal(kopyalar.length, 1, "kopya var");
    assert.equal(kopyalar[0].repeat, "none");
    assert.equal(kopyalar[0].muhtasarRolu, "kira_stopaji");
    // Rolsüz serinin kopyası da rolsüz
    const m = await hat("Muhtasar ve prim hizmet beyannamesi");
    ok(await withBranchScope(ALL_BRANCHES, () => actions.postponeReminder(m.id, "week")), "rolsüz ertele");
    const mk = (await db.select().from(s.reminders).where(eq(s.reminders.title, "Muhtasar ve prim hizmet beyannamesi"))).filter((r) => r.id !== m.id);
    assert.equal(mk.length, 1);
    assert.equal(mk[0].muhtasarRolu, null);
  });

  test("veri yolu: Ödemeler'in okuduğu hatırlatıcılar ve vergi takviminin \"Ödemeler'de var\" işareti rolü taşır", async () => {
    const { loadUpcoming } = await import("../src/server/notify/digest");
    const up = await loadUpcoming(BUGUN, { branch: ALL_BRANCHES });
    const rol = new Map(up.reminders.map((r) => [r.title, r.muhtasarRolu]));
    assert.equal(rol.get("İşyeri kirası ödemesi"), "kira_stopaji");
    assert.equal(rol.get("KDV beyannamesi ve ödemesi"), null);

    // Vergi takvimi: Kasım muhtasarı (26 Aralık). Bütün muhtasarları kapatıp "Beyanname" yazılır: rolsüzken karşılamaz,
    // Muhtasar seçilince karşılar
    const { loadVergiEkrani } = await import("../src/server/data/vergi");
    await db.update(s.reminders).set({ active: false });
    ok(await kaydet(taslak("Beyanname")), "beyanname");
    const muhtasarSatiri = async () => (await loadVergiEkrani(new Date(`${BUGUN}T09:00:00Z`))).takvim.satirlar.find((x) => x.tur === "muhtasar" && x.key.endsWith("2026-11"));
    const once = await muhtasarSatiri();
    assert.ok(once, "Kasım muhtasarı takvimde");
    assert.equal(once.odemelerde, false);
    ok(await kaydet(taslak("Beyanname", { id: (await hat("Beyanname")).id, muhtasarRolu: "muhtasar" })), "beyanname muhtasar");
    assert.equal((await muhtasarSatiri())?.odemelerde, true);
  });
});
