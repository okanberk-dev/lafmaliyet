// Açılış öncesi kayıtları ilk şubeye toplu atama (şube ayrımı 1, 2 Aralık 2026; docs/SUBE.md › Açılış öncesi kayıtlar), gerçek
// Postgres'te:
// - önizleme: ilk açılan şube hedef, sonradan açılan şubenin açılış gününden ÖNCEki şubesiz sabit gider (başladığı ay),
//   yatırım, harcama (kasadan çıkanlar hariç) ve hatırlatıcı kayıt kayıt listelenir; şubesi olan, açılıştan sonraki ve kasadan
//   çıkan satır aday değil; kapalı döneme düşen harcama nedeniyle atlanır;
// - uygula: işareti kaldırılan kayıt dokunulmaz, seçilenler tek işlemde hedef şubeye yazılır, her kayıt işlem geçmişine eski → yeni
//   şube ile düşer; Tümü'nün Gelir-gider kârı (taşımadan önce ve sonra) aynı;
// - Geri al toplu kimlikle: hepsi eski haline döner, bir kez; bu arada değişen kayıt bırakılır;
// - yalnız yönetici; dayanak yoksa (tek şube, açılış günü yazılı değil) araç yazmaz.
//
// TOPLU_ATAMA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test kendi geçici
// veritabanını açar, migration'ları uygular, sonunda siler.
// Çalıştırma: TOPLU_ATAMA_TEST_DATABASE_URL=postgres://localhost:5432/postgres npx tsx --test tests/sube-toplu-atama-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { eq, like, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.TOPLU_ATAMA_TEST_DATABASE_URL;
const DB_NAME = `laffogato_toplu_atama_${process.pid}`;
const close = (a: number, b: number, msg: string, eps = 0.01) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} ≠ ${b}`);
const MONTHS = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];

describe("açılış öncesi kayıtların toplu ataması: veritabanında", { skip: !SERVER_URL && "TOPLU_ATAMA_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let actions: typeof import("../src/server/actions/branch-backfill");
  let dataset: typeof import("../src/server/data/dataset");
  let closedPeriod: typeof import("../src/server/closed-period");
  let asAdmin = true;
  const ids: Record<string, number> = {};
  /** Uygula testinin toplu kimliği (Geri al testi onu kullanır) */
  let batchId = "";

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "toplu-atama-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
    // Marina 13 Kasım'da açıldı (sahibin kararı); Tuzla başından beri
    await db.update(s.branches).set({ openedOn: "2026-11-13" }).where(eq(s.branches.id, "marina"));
    const [u] = await db.insert(s.users).values({ email: "yonetici@laffogato.net", name: "Yönetici", passwordHash: "x", role: "admin" }).returning();
    const { UserError } = await import("../src/server/user-error");
    const admin_ = async () => {
      if (!asAdmin) throw new UserError("Bu işlem yalnız yönetici içindir.");
      return u;
    };
    stub(require.resolve("../src/server/auth/dal"), { getCurrentUser: admin_, requireUser: admin_, requireAdmin: admin_ });
    actions = await import("../src/server/actions/branch-backfill");
    dataset = await import("../src/server/data/dataset");
    closedPeriod = await import("../src/server/closed-period");

    // Açık günler: Tuzla her ay tam; Marina Kasım'ın 13'ünden (18 gün). Tümü'nün oranlaması iki kalem için aynı gün sayısını görür
    await db.insert(s.months).values([
      ...MONTHS.slice(0, 4).map((month, i) => ({ month, branchId: "tuzla", openDays: [31, 31, 30, 31][i], posRevenue: 200_000 })),
      { month: "2026-11", branchId: "tuzla", openDays: 30, posRevenue: 200_000 },
      { month: "2026-11", branchId: "marina", openDays: 18, posRevenue: 100_000 },
    ]);
    const [cat] = await db.insert(s.expenseCategories).values({ name: "Reklam (test)", section: "genel", panelGroup: "reklam", invoiceCategory: "Reklam & Tabela" }).returning();
    const fx = async (name: string, startMonth: string | null, branchId: string | null = null, amount = 1000) => {
      const [r] = await db.insert(s.fixedExpenses).values({ name, section: "genel", period: "aylik", amount, startMonth, branchId }).returning();
      ids[name] = r.id;
    };
    await fx("Elektrik", "2026-07", null, 12_000);
    await fx("Muhasebeci", "2026-07", null, 10_000);
    await fx("Başından beri", null, null, 840);
    await fx("Kasım kalemi", "2026-11", null, 3_000);
    await fx("Aralık kalemi", "2026-12", null, 500);
    await fx("Marina alarm", "2026-11", "marina", 2_500);
    await fx("Tuzla kira", "2026-07", "tuzla", 60_000);
    const iv = async (name: string, date: string | null, branchId: string | null = null, amount = 100) => {
      const [r] = await db.insert(s.investments).values({ name, amount, date, branchId }).returning();
      ids[name] = r.id;
    };
    await iv("Dekorasyon", "2026-07", null, 948_680);
    await iv("Tabela (tarihsiz)", null, null, 15_300);
    await iv("Aralık yatırımı", "2026-12-01", null, 4_000);
    await iv("Marina klima", "2026-10-01", "marina", 9_000);
    // Kapalı ay: Eylül
    await closedPeriod.saveClosedPeriods(db, { months: { "2026-09": { at: "2026-10-05T09:00:00.000Z", by: "Yönetici" } } });
    const ex = async (key: string, date: string, v: Partial<typeof s.expenseEntries.$inferInsert> = {}) => {
      const [r] = await db.insert(s.expenseEntries).values({ date, categoryId: cat.id, amount: 1_000, createdBy: "t", description: key, branchId: null, ...v }).returning();
      ids[key] = r.id;
    };
    const [out] = await db.insert(s.cashOuts).values({ date: "2026-10-24", kind: "harcama", amount: 689.8, branchId: "tuzla", createdByName: "A" }).returning();
    await ex("Ağustos reklamı", "2026-08-01", { amount: 31_000 });
    // Kapanıştan önce açılmış (kapanıştan sonra açılan "bekleyen" kayıt kilitli değildir, hesaba da girmez)
    await ex("Eylül (kapalı ay)", "2026-09-10", { amount: 5_000, createdAt: new Date("2026-09-12T09:00:00Z") });
    await ex("Kasadan çıkan", "2026-10-24", { amount: 689.8, cashOutId: out.id });
    await ex("Tuzla harcaması", "2026-10-29", { amount: 5_000, branchId: "tuzla" });
    await ex("Kasım 12", "2026-11-12", { amount: 2_000 });
    await ex("Açılış günü", "2026-11-13", { amount: 700 });
    await ex("Aralık harcaması", "2026-12-01", { amount: 800 });
    const rm = async (title: string, created: string, anchor: string, branchId: string | null = null) => {
      const [r] = await db.insert(s.reminders).values({ title, dueDate: anchor, anchorDate: anchor, repeat: "monthly", amount: 60_000, branchId, createdAt: new Date(created) }).returning();
      ids[title] = r.id;
    };
    await rm("Maaş ödemesi", "2026-10-20T09:00:00Z", "2026-10-25");
    await rm("Yeni ödeme", "2026-11-20T09:00:00Z", "2026-11-25");
    await rm("Marina ödemesi", "2026-10-21T09:00:00Z", "2026-10-26", "marina");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  const ok = <T>(r: { ok: true; data: T } | { ok: false; error: string }): T => {
    if (!r.ok) assert.fail(r.error);
    return r.data;
  };
  const branchOf = async (kind: "sabit" | "yatirim" | "harcama" | "hatirlatici", key: string) => {
    const id = ids[key];
    const rows =
      kind === "sabit"
        ? await db.select({ b: s.fixedExpenses.branchId }).from(s.fixedExpenses).where(eq(s.fixedExpenses.id, id))
        : kind === "yatirim"
          ? await db.select({ b: s.investments.branchId }).from(s.investments).where(eq(s.investments.id, id))
          : kind === "harcama"
            ? await db.select({ b: s.expenseEntries.branchId }).from(s.expenseEntries).where(eq(s.expenseEntries.id, id))
            : await db.select({ b: s.reminders.branchId }).from(s.reminders).where(eq(s.reminders.id, id));
    return rows[0].b;
  };
  /** Tümü'nün aylık kârı (Gelir-gider, işletme geneli bir kez) */
  const profits = async () => {
    const model = await dataset.loadModel({ scope: ALL_BRANCHES });
    return MONTHS.map((m) => model.pnlMonth(m).profit);
  };
  const keys = (items: { kind: string; id: number }[]) => items.map((i) => `${i.kind}:${i.id}`).sort();
  const want = (...pairs: [string, string][]) => pairs.map(([kind, key]) => `${kind}:${ids[key]}`).sort();

  test("önizleme: ilk açılan şube hedef, açılıştan önceki şubesiz kayıtlar kayıt kayıt; şubesi olan, sonrası ve kasadan çıkan aday değil", async () => {
    const p = ok(await actions.previewBranchBackfill());
    assert.ok(p.ok);
    if (!p.ok) return;
    assert.deepEqual(p.target, { id: "tuzla", name: "Tuzla" });
    assert.equal(p.cutoff, "2026-11-13");
    assert.equal(p.laterName, "Marina");
    assert.deepEqual(p.targets.map((t) => t.id), ["tuzla", "marina"], "hedef seçilebilir");
    assert.deepEqual(
      keys(p.items),
      want(
        ["sabit", "Elektrik"],
        ["sabit", "Muhasebeci"],
        ["sabit", "Başından beri"],
        ["sabit", "Kasım kalemi"],
        ["yatirim", "Dekorasyon"],
        ["yatirim", "Tabela (tarihsiz)"],
        ["harcama", "Ağustos reklamı"],
        ["harcama", "Eylül (kapalı ay)"],
        ["harcama", "Kasım 12"],
        ["hatirlatici", "Maaş ödemesi"],
      ),
    );
    // Kapalı döneme düşen harcama atlanır ve nedeni yazılır; işaret kutusu çıkmaz
    const closedItem = p.items.find((i) => i.id === ids["Eylül (kapalı ay)"] && i.kind === "harcama")!;
    assert.match(closedItem.skip ?? "", /Eylül 2026 dönemi kapalı/);
    assert.equal(p.items.filter((i) => i.skip).length, 1);
    assert.equal(p.items.find((i) => i.kind === "yatirim" && i.id === ids["Tabela (tarihsiz)"])!.when, "Tarihsiz");
    // Açılış ayında başlayan sabit gider ve tarihsiz yatırım listelenir ama işaretsiz gelir (nedeniyle); öteki işaretli
    const review = (kind: string, key: string) => p.items.find((i) => i.kind === kind && i.id === ids[key])!.review;
    assert.match(review("sabit", "Kasım kalemi") ?? "", /Açılış ayında/);
    assert.match(review("yatirim", "Tabela (tarihsiz)") ?? "", /Tarihi yok/);
    assert.equal(review("sabit", "Elektrik"), null);
    assert.equal(review("yatirim", "Dekorasyon"), null);
    // Yazmaz
    assert.equal(await branchOf("sabit", "Elektrik"), null);
  });

  test("uygula: işareti kaldırılan dokunulmaz, seçilenler tek işlemde hedef şubeye, her kayıt işlem geçmişine; Tümü'nün kârı değişmez; yalnız yönetici", async () => {
    const before = await profits();
    const tuzlaAugust = async () => (await dataset.loadModel({ scope: "tuzla" })).pnlMonth("2026-08").profit;
    const tuzlaBefore = await tuzlaAugust();
    const p = ok(await actions.previewBranchBackfill());
    assert.ok(p.ok);
    if (!p.ok) return;
    const picks = p.items.filter((i) => i.id !== ids["Muhasebeci"] || i.kind !== "sabit").map((i) => ({ kind: i.kind, id: i.id }));
    // Aday olmayan bir kayıt da gönderilse (Aralık harcaması; ya da şubesi olan Marina alarm) yazılmaz, nedeniyle döner
    picks.push({ kind: "harcama", id: ids["Aralık harcaması"] }, { kind: "sabit", id: ids["Marina alarm"] });

    // Yönetici değilse hiçbir şey yazılmaz
    asAdmin = false;
    const refused = await actions.applyBranchBackfill({ target: "tuzla", picks });
    assert.equal(refused.ok, false);
    assert.equal((await actions.previewBranchBackfill()).ok, false);
    assert.equal((await actions.undoBranchBackfill("00000000-0000-0000-0000-000000000000")).ok, false);
    asAdmin = true;
    assert.equal(await branchOf("sabit", "Elektrik"), null);
    assert.equal((await db.select().from(s.activityLog).where(like(s.activityLog.action, "Kaydın şubesi%"))).length, 0);

    const r = ok(await actions.applyBranchBackfill({ target: "tuzla", picks }));
    assert.equal(r.applied, 8, "10 aday − Muhasebeci (işaret kaldırıldı) − kapalı ay harcaması");
    assert.deepEqual(r.skipped.map((x) => x.title).sort(), [`Aylık harcamalar #${ids["Aralık harcaması"]}`, "Reklam (test) · Eylül (kapalı ay)", `Sabit giderler #${ids["Marina alarm"]}`].sort());
    assert.match(r.skipped.find((x) => x.title.includes("Eylül"))!.reason, /dönemi kapalı/);

    // Yazılanlar Tuzla'da; öbürleri olduğu gibi
    for (const [kind, key] of [["sabit", "Elektrik"], ["sabit", "Başından beri"], ["sabit", "Kasım kalemi"], ["yatirim", "Dekorasyon"], ["yatirim", "Tabela (tarihsiz)"], ["harcama", "Ağustos reklamı"], ["harcama", "Kasım 12"], ["hatirlatici", "Maaş ödemesi"]] as const) {
      assert.equal(await branchOf(kind, key), "tuzla", key);
    }
    assert.equal(await branchOf("sabit", "Muhasebeci"), null, "işareti kaldırılan ortak kaldı");
    assert.equal(await branchOf("harcama", "Eylül (kapalı ay)"), null, "kapalı ay harcaması atlandı");
    assert.equal(await branchOf("harcama", "Kasadan çıkan"), null, "kasadan çıkan araca girmez (göç 0111 kasa satırının şubesine eşitler)");
    assert.equal(await branchOf("harcama", "Aralık harcaması"), null);
    assert.equal(await branchOf("sabit", "Aralık kalemi"), null);
    assert.equal(await branchOf("sabit", "Marina alarm"), "marina");
    assert.equal(await branchOf("sabit", "Tuzla kira"), "tuzla");
    assert.equal(await branchOf("hatirlatici", "Yeni ödeme"), null);
    assert.equal(await branchOf("hatirlatici", "Marina ödemesi"), "marina");

    // İşlem geçmişi: her yazılan kayıt eski → yeni şube, toplu kimlikle, hedef şubenin kaydı
    const log = await db.select().from(s.activityLog).where(like(s.activityLog.action, "Kaydın şubesi%")).orderBy(s.activityLog.id);
    assert.equal(log.length, 8);
    assert.ok(log.every((l) => l.branchId === "tuzla" && l.userName === "Yönetici" && l.detail?.includes(`toplu atama ${r.shortId}`)));
    assert.ok(log.some((l) => l.detail?.startsWith("Sabit giderler · Elektrik: İşletme geneli → Tuzla")));
    assert.ok(log.some((l) => l.detail?.startsWith("Ödeme hatırlatıcıları · Maaş ödemesi: İşletme geneli → Tuzla")));

    // Tümü'nün rakamı aynı (açık günler iki kalem için aynı)
    const after = await profits();
    after.forEach((v, i) => close(v, before[i], `Tümü ${MONTHS[i]}`));
    // Tuzla'nın Ağustos kârı düştü: taşınan sabit gider (Elektrik, başlangıç Temmuz) ve harcama artık onun
    close(tuzlaBefore - (await tuzlaAugust()), 12_000 + 840 + 31_000, "Tuzla'nın Ağustos kârı taşınan gider kadar düştü", 1);

    // Toplu kimlik saklandı; önizleme artık aynı kayıtları aday göstermez
    const p2 = ok(await actions.previewBranchBackfill());
    assert.ok(p2.ok && p2.items.length === 2, "kalanlar: Muhasebeci ve kapalı ayın harcaması");
    assert.ok(p2.recent.some((b) => b.id === r.batchId && !b.undone && b.count === 8));
    batchId = r.batchId;
  });

  test("Geri al: toplu kimlikle hepsi işletme geneline döner; bu arada değişen bırakılır; bir kez", async () => {
        const before = await profits();
    // Bu arada Maaş ödemesi Marina'ya alındı: Geri al ona dokunmaz
    await db.update(s.reminders).set({ branchId: "marina" }).where(eq(s.reminders.id, ids["Maaş ödemesi"]));
    const r = ok(await actions.undoBranchBackfill(batchId));
    assert.equal(r.restored, 7, "8 yazılan − bu arada Marina'ya alınan hatırlatıcı");
    assert.equal(r.skipped.length, 1);
    assert.match(r.skipped[0].reason, /Şubesi bu arada değişti/);
    assert.equal(await branchOf("hatirlatici", "Maaş ödemesi"), "marina");
    for (const [kind, key] of [["sabit", "Elektrik"], ["sabit", "Başından beri"], ["sabit", "Kasım kalemi"], ["yatirim", "Dekorasyon"], ["yatirim", "Tabela (tarihsiz)"], ["harcama", "Ağustos reklamı"], ["harcama", "Kasım 12"]] as const) {
      assert.equal(await branchOf(kind, key), null, key);
    }
    // Şubesi olan satırlar yine olduğu gibi
    assert.equal(await branchOf("sabit", "Tuzla kira"), "tuzla");
    assert.equal(await branchOf("sabit", "Marina alarm"), "marina");
    assert.equal(await branchOf("harcama", "Kasadan çıkan"), null);
    // İşlem geçmişi: yeni → eski
    const back = await db.select().from(s.activityLog).where(like(s.activityLog.detail, "%geri alındı%"));
    assert.equal(back.length, 7);
    assert.ok(back.some((l) => l.detail?.startsWith("Sabit giderler · Elektrik: Tuzla → İşletme geneli")));
    // Tümü'nün rakamı geri almada da aynı
    (await profits()).forEach((v, i) => close(v, before[i], `Tümü ${MONTHS[i]} (geri alma)`));
    // Bir kez
    const again = await actions.undoBranchBackfill(batchId);
    assert.deepEqual(again, { ok: false, error: "Bu toplu atama zaten geri alındı" });
    const unknown = await actions.undoBranchBackfill("11111111-1111-4111-8111-111111111111");
    assert.equal(unknown.ok, false);
    const recent = ok(await actions.previewBranchBackfill());
    assert.ok(recent.ok && recent.recent.find((b) => b.id === batchId)?.undone === true);
  });

  test("hedef şube seçilebilir; seçilen hedefe yazılır", async () => {
    const p = ok(await actions.previewBranchBackfill("marina"));
    assert.ok(p.ok && p.target.id === "marina");
    const r = ok(await actions.applyBranchBackfill({ target: "marina", picks: [{ kind: "sabit", id: ids["Elektrik"] }] }));
    assert.equal(r.applied, 1);
    assert.equal(await branchOf("sabit", "Elektrik"), "marina");
    const bad = await actions.applyBranchBackfill({ target: "yok", picks: [{ kind: "sabit", id: ids["Muhasebeci"] }] });
    assert.equal(bad.ok, false);
    assert.equal(await branchOf("sabit", "Muhasebeci"), null);
    // Çevrimiçi kanal hedef olamaz (şubesiz kayıt kanala atanmaz)
    assert.equal((await actions.applyBranchBackfill({ target: "online", picks: [{ kind: "sabit", id: ids["Muhasebeci"] }] })).ok, false);
  });

  test("dayanak yok: sonradan açılan şubenin açılış günü yazılı değil ya da tek şube: araç yazmaz, nedenini söyler", async () => {
    await db.update(s.branches).set({ openedOn: null }).where(eq(s.branches.id, "marina"));
    const none = ok(await actions.previewBranchBackfill());
    assert.equal(none.ok, false);
    assert.match(!none.ok ? none.reason : "", /açılış günü yazılı değil/);
    const refused = await actions.applyBranchBackfill({ target: "tuzla", picks: [{ kind: "sabit", id: ids["Muhasebeci"] }] });
    assert.equal(refused.ok, false);
    assert.equal(await branchOf("sabit", "Muhasebeci"), null);
    await db.update(s.branches).set({ openedOn: "2026-11-13", active: false }).where(eq(s.branches.id, "marina"));
    const single = ok(await actions.previewBranchBackfill());
    assert.equal(single.ok, false);
    assert.match(!single.ok ? single.reason : "", /Tek şube/);
    await db.update(s.branches).set({ active: true }).where(eq(s.branches.id, "marina"));
  });

  test("kasadan çıkan şubesiz harcama araca girmez; göç 0111 onu kasa satırının şubesine eşitler", async () => {
    const nullCash = sql`select count(*)::int as n from expense_entries where branch_id is null and cash_out_id is not null`;
    assert.equal((await db.execute(nullCash))[0].n, 1);
    await db.execute(sql.raw(readFileSync("drizzle/0111_kasa_gider_sube.sql", "utf8")));
    assert.equal((await db.execute(nullCash))[0].n, 0, "şubesiz kasa harcaması kalmadı");
    assert.equal(await branchOf("harcama", "Kasadan çıkan"), "tuzla");
  });
});
