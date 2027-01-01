// Asistanın sayım satırı, ay bazlı ayar ve müdür kartları gerçek Postgres'te (docs/ASISTAN-ISLEMLER.md § 1.19;
// docs/planlar/asistan-2.md § 9 madde 6, AS1-6). Kart → asıl eylemin kendi yetki, kapalı ay ve mühür denetimleri →
// doğrulama → Geri al. Ayarın para etkisi motorun kendi kâr hesabıyla (yazımdan sonra Gelir-gider'in okuduğu kâr kartınkine
// eşit). Müdür yalnız kendi şubesinde ve yalnız müdüre açık işlemlerde; kartında ücret yok. Claude'a istek gitmez; oturum
// ve next/cache taklit edilir.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_asistan_sayim_ayar_<pid>)
// açar, migration'ları uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/lm_test npm run test:db -- tests/asistan-sayim-ayar-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, mock, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { QuestionError } from "../src/lib/assistant/ask";
import type { OpCard } from "../src/lib/assistant/ops";
import type { OpName } from "../src/lib/assistant/op-specs";
import type { AssistantTurn } from "../src/lib/assistant/protocol";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";
import { ikiOnayli } from "./helpers/asistan-onay";
import { dalCapabilities } from "./helpers/dal-stub";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_sayim_ayar_${process.pid}`;
/** 18 Aralık 2026 Cuma öğlen (İstanbul): bu ay Aralık 2026, geçen ay Kasım 2026 (personelin geç düzeltme süresi geçti) */
const NOW = "2026-12-18T12:00:00+03:00";

type Who = { id: number; name: string; role: "admin" | "manager" | "staff"; branchId: string | null };

describe("asistanın sayım, ay bazlı ayar ve müdür kartları: veritabanında", { skip: !SERVER_URL && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  let opTools: typeof import("../src/server/ai/assistant/op-tools");
  let profit: (month: string) => Promise<number>;
  const users: Record<"ali" | "mehmet" | "ayse", Who> = {
    ali: { id: 0, name: "Ali Yönetici", role: "admin", branchId: null },
    mehmet: { id: 0, name: "Mehmet Müdür", role: "manager", branchId: "tuzla" },
    ayse: { id: 0, name: "Ayşe", role: "staff", branchId: "tuzla" },
  };
  /** Oturumdaki kişi (eylemlerin kapıları ve şube kilidi bunu okur) */
  let me: Who = users.ali;

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "asistan-sayim-ayar-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const session = async () => ({ ...me });
    stub(require.resolve("../src/server/auth/dal"), {
      requireUser: session,
      getCurrentUser: session,
      ...dalCapabilities(session),
      requireAdmin: async () => {
        if (me.role !== "admin") throw new Error("NEXT_REDIRECT yönetici değil");
        return session();
      },
    });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    for (const k of Object.keys(users) as (keyof typeof users)[]) {
      const [u] = await db.insert(s.users).values({ email: `${k}@test.local`, name: users[k].name, passwordHash: "x", role: users[k].role, branchId: users[k].branchId }).returning({ id: s.users.id });
      users[k].id = u.id;
    }
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    plan = await import("../src/server/assistant-ops/plan");
    confirm = ikiOnayli(await import("../src/server/assistant-ops/confirm"));
    opTools = await import("../src/server/ai/assistant/op-tools");
    // Gelir-gider'in kârı: motorun kendisi, işletme geneli ("Tümü")
    const { loadModel } = await import("../src/server/data/dataset");
    profit = async (month) => (await loadModel({ scope: ALL_BRANCHES })).pnlMonth(month).profit;
  });

  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(() => {
    me = users.ali;
  });

  // ------------------------------------------------ yardımcılar

  const open = (name: OpName, input: unknown, o: { scope?: string; turns?: AssistantTurn[]; who?: Who } = {}): Promise<OpCard> =>
    plan.planOp(o.who ?? users.ali, name, input, { scope: o.scope ?? "tuzla", turns: o.turns });
  const said = (...texts: string[]): AssistantTurn[] => texts.map((text, i) => ({ role: i % 2 ? "assistant" : "user", text }));
  let seq = 0;
  async function ingredient(name: string) {
    const [r] = await db
      .insert(s.ingredients)
      .values({ name, category: "Süt", packageDesc: "1 L", packagePrice: 100, packageSize: 1000, unit: "ml", countUnit: "LT", countGroup: "SÜT", priceSource: "manual", sortOrder: ++seq })
      .returning();
    return r;
  }
  const countOf = async (ingredientId: number, month = "2026-12", branchId = "tuzla") =>
    (await db.select().from(s.stockCounts).where(and(eq(s.stockCounts.ingredientId, ingredientId), eq(s.stockCounts.month, month), eq(s.stockCounts.branchId, branchId))))[0] ?? null;
  const closeMonth = (month: string) => db.insert(s.integrationState).values({ key: "donem.kapali", value: { months: { [month]: { at: new Date().toISOString(), by: "Ali" } } } });
  const reopen = () => db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
  const versionsOf = async (key: string) =>
    (await db.select().from(s.settingVersions).where(and(eq(s.settingVersions.key, key), eq(s.settingVersions.branchId, "")))).map((v) => [v.fromMonth, v.value]).sort();
  /** Saklı doğrulamanın durumu (match / mismatch / unread) */
  const verifyState = async (id: string) => ((await db.select().from(s.assistantOps).where(eq(s.assistantOps.id, id)))[0]?.result as { verify?: { state?: string } } | null)?.verify?.state;
  const planRows = async () => (await db.select({ n: sql<number>`count(*)::int` }).from(s.assistantOps))[0].n;
  /** Modele giden kart özeti */
  const modelSees = (card: OpCard) => JSON.stringify(opTools.cardResult(card));

  // ------------------------------------------------ Sayım satırı

  test("sayım: ilk sayım kartla geri alınmaz; sonraki sayım onay → doğrulama → Geri al (eski miktar); aynı miktar kart açmaz", async () => {
    const milk = await ingredient("Tam Yağlı Süt");
    const first = await open("sayim_miktari", { sube: "Tuzla", hammadde: "tam yağlı süt", miktar: 12 });
    assert.equal(first.branch, "Tuzla");
    assert.equal(first.undoable, false, "ilk sayımın kartla geri alması yok");
    assert.deepEqual(first.money ?? [], [], "sayım tutar yazmaz");
    assert.ok(first.lines.some((l) => l.label === "Sayılan miktar" && l.from === "Sayılmadı" && /^12 LT$/.test(l.to)), JSON.stringify(first.lines));
    assert.equal(await countOf(milk.id), null, "kart yazmaz");
    const out1 = await confirm.confirmOp(users.ali, first.id);
    assert.equal(out1.status, "done", out1.message);
    assert.equal(out1.undoUntil, null);
    assert.equal(out1.verify, undefined, "doğrulama tuttu (fark yok)");
    assert.equal(await verifyState(first.id), "match");
    const row = await countOf(milk.id);
    assert.equal(row?.qty, 12);
    assert.equal(row?.factor, 1000);

    await assert.rejects(open("sayim_miktari", { sube: "Tuzla", hammadde: "Tam Yağlı Süt", miktar: 12 }), /değişiklik yok/);
    const second = await open("sayim_miktari", { sube: "Tuzla", hammadde: "Tam Yağlı Süt", miktar: 9.5 });
    assert.equal(second.undoable, true);
    const out2 = await confirm.confirmOp(users.ali, second.id);
    assert.equal(out2.status, "done", out2.message);
    assert.ok(out2.undoUntil);
    assert.equal((await countOf(milk.id))?.qty, 9.5);
    const undo = await confirm.undoOp(users.ali, second.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.equal((await countOf(milk.id))?.qty, 12, "Geri al eski miktarı yazar");
    assert.equal((await countOf(milk.id, "2026-12", "marina")), null, "öteki şubenin sayımına dokunulmaz");
  });

  test("sayım: ileri ay ve iki ay önce kart açmaz; kapalı ayda kart açılmaz, onayda kapanan ay da yazılmaz", async () => {
    await ingredient("Laktozsuz Süt");
    await assert.rejects(open("sayim_miktari", { sube: "Tuzla", hammadde: "Laktozsuz Süt", miktar: 3, ay: "2027-01" }), /İleri bir ayın sayımı girilmez/);
    await assert.rejects(open("sayim_miktari", { sube: "Tuzla", hammadde: "Laktozsuz Süt", miktar: 3, ay: "2026-10" }), /Kart açılmadı|en erken/);
    await closeMonth("2026-11");
    try {
      await assert.rejects(open("sayim_miktari", { sube: "Tuzla", hammadde: "Laktozsuz Süt", miktar: 3, ay: "2026-11" }), /kapalı/);
    } finally {
      await reopen();
    }
    // Kart açıkken ay kapanırsa onay yazmaz (bayatlık: kapalı ay yeniden denetlenir)
    const card = await open("sayim_miktari", { sube: "Tuzla", hammadde: "Laktozsuz Süt", miktar: 3, ay: "2026-11" });
    await closeMonth("2026-11");
    try {
      const out = await confirm.confirmOp(users.ali, card.id);
      assert.equal(out.status, "failed", out.message);
      assert.match(out.message, /kapalı/);
    } finally {
      await reopen();
    }
  });

  test("sayım: 'Tümü' seçiliyken yöneticiye şube sorulur; müdürde sorulmaz, kendi şubesi", async () => {
    const ing = await ingredient("Yulaf Sütü");
    await assert.rejects(open("sayim_miktari", { hammadde: "Yulaf Sütü", miktar: 4 }, { scope: ALL_BRANCHES }), (e: unknown) => e instanceof QuestionError && /şube/i.test(e.message));
    const card = await open("sayim_miktari", { hammadde: "Yulaf Sütü", miktar: 4 }, { scope: ALL_BRANCHES, who: users.mehmet });
    assert.equal(card.branch, "Tuzla");
    me = users.mehmet;
    const out = await confirm.confirmOp(users.mehmet, card.id);
    assert.equal(out.status, "done", out.message);
    assert.equal((await countOf(ing.id))?.qty, 4);
    assert.equal((await countOf(ing.id))?.countedBy, users.mehmet.name);
  });

  // ------------------------------------------------ Ay bazlı ayar

  test("ayar: kapsam söylenmediyse sorulur; 'bu aydan itibaren' sonraki ayları da, 'yalnız bu ay' yalnız o ayı değiştirir; Geri al eski hâli", async () => {
    // Kapsamsız istek: model kapsamı seçmiş olsa da kart açılmaz, soru gelir (hiçbir zaman bütün aylar)
    await assert.rejects(
      open("aylik_ayar_degistir", { ayar: "fire_payi", deger: 4, kapsam: "bu_aydan_itibaren" }, { turns: said("Fire payını %4 yap") }),
      (e: unknown) => e instanceof QuestionError && e.question.text === "Yeni değer hangi aylarda geçerli?" && e.question.options.length === 2,
    );
    const before = await versionsOf("fire");
    const from = await open("aylik_ayar_degistir", { ayar: "fire_payi", deger: 4, kapsam: "bu_aydan_itibaren" }, { turns: said("Fire payını bu aydan itibaren %4 yap") });
    assert.equal(from.branch, "İşletme geneli (ayar ortak)");
    assert.equal(from.undoable, true);
    assert.ok(from.lines.some((l) => l.label === "Aralık 2026" && l.to === "%4"), JSON.stringify(from.lines));
    const out = await confirm.confirmOp(users.ali, from.id);
    assert.equal(out.status, "done", out.message);
    assert.equal(await verifyState(from.id), "match");
    assert.deepEqual((await versionsOf("fire")).find(([m]) => m === "2026-12"), ["2026-12", 0.04]);
    const undo = await confirm.undoOp(users.ali, from.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.deepEqual(await versionsOf("fire"), before, "Geri al ayarı eski hâline getirir");

    const only = await open("aylik_ayar_degistir", { ayar: "fire_payi", deger: 6, kapsam: "yalniz_bu_ay" }, { turns: said("Fire payı yalnız bu ay %6 olsun") });
    assert.ok(only.lines.some((l) => l.label === "Ocak 2027" && /\(değişmez\)$/.test(l.to)), JSON.stringify(only.lines));
    assert.equal((await confirm.confirmOp(users.ali, only.id)).status, "done");
    const rows = await versionsOf("fire");
    assert.deepEqual(rows.find(([m]) => m === "2026-12"), ["2026-12", 0.06]);
    assert.ok(rows.some(([m]) => m === "2027-01"), "sonraki ay eski değerine döner (sürüm satırı)");
    assert.equal((await confirm.undoOp(users.ali, only.id)).status, "undone");
    assert.deepEqual(await versionsOf("fire"), before);
  });

  test("ayar: para etkisi motorun kendi kâr hesabı (yazımdan sonra Gelir-gider'in kârı kartınkine eşit)", async () => {
    // Ayın satırı sayım kartlarından kalmış olabilir (eylem açar): ciro üstüne yazılır
    await db
      .insert(s.months)
      .values({ month: "2026-12", branchId: "tuzla", posRevenue: 120_000, openDays: 18 })
      .onConflictDoUpdate({ target: [s.months.month, s.months.branchId], set: { posRevenue: 120_000, openDays: 18 } });
    const before = await profit("2026-12");
    const card = await open("aylik_ayar_degistir", { ayar: "satis_kdv", deger: 20, kapsam: "bu_aydan_itibaren" }, { turns: said("Satış KDV'si bu aydan itibaren %20") });
    assert.equal(card.money?.length, 1, JSON.stringify(card.money));
    const [m] = card.money!;
    assert.equal(m.label, "Aralık 2026 net kâr (Gelir-gider, Tümü)");
    assert.ok(m.delta < 0, `KDV artınca net kâr düşer: ${m.delta} (kâr ${before})`);
    assert.equal((await confirm.confirmOp(users.ali, card.id)).status, "done");
    const after = await profit("2026-12");
    assert.ok(Math.abs(after - before - m.delta) < 0.01, `kart ${m.delta}, motor ${after - before}`);
    assert.equal((await confirm.undoOp(users.ali, card.id)).status, "undone");
    assert.ok(Math.abs((await profit("2026-12")) - before) < 0.01);
  });

  test("ayar: kapalı aya düşen değişiklik kart açmaz; yüzde yerine oran yazılırsa reddedilir", async () => {
    await closeMonth("2026-12");
    try {
      await assert.rejects(open("aylik_ayar_degistir", { ayar: "fire_payi", deger: 9, kapsam: "yalniz_bu_ay" }, { turns: said("fire payı yalnız bu ay %9") }), /kapalı/);
    } finally {
      await reopen();
    }
    await assert.rejects(open("aylik_ayar_degistir", { ayar: "satis_kdv", deger: 0.2, kapsam: "bu_aydan_itibaren" }, { turns: said("KDV bu aydan itibaren 0.2") }), /yüzde olarak/);
  });

  // ------------------------------------------------ Yetki

  test("yetki: personel kart açamaz ve onaylayamaz; müdür yöneticinin işlemini açamaz; başka şubede kart açılmaz, plan satırı yazılmaz", async () => {
    await ingredient("Badem Sütü");
    const rows = await planRows();
    await assert.rejects(open("sayim_miktari", { sube: "Tuzla", hammadde: "Badem Sütü", miktar: 1 }, { who: users.ayse }), /yalnız yönetici/);
    await assert.rejects(open("aylik_ayar_degistir", { ayar: "fire_payi", deger: 4, kapsam: "bu_aydan_itibaren" }, { who: users.mehmet, turns: said("fire bu aydan itibaren %4") }), /bu rol açamaz/);
    await assert.rejects(open("urun_tukendi_yap", { urun: "Latte" }, { who: users.mehmet }), /bu rol açamaz/);
    await assert.rejects(open("sayim_miktari", { sube: "Marina", hammadde: "Badem Sütü", miktar: 1 }, { who: users.mehmet }), /bulunamadı|şube/i);
    // Seçili kapsam Marina olsa da müdürün kapsamı kendi şubesi
    const card = await open("sayim_miktari", { hammadde: "Badem Sütü", miktar: 1 }, { who: users.mehmet, scope: "marina" });
    assert.equal(card.branch, "Tuzla");
    assert.equal(await planRows(), rows + 1, "yalnız açılan kartın satırı");
    // Personel onaylayamaz (kart kendisinin olsa da; burada müdürün kartı)
    const staff = await confirm.confirmOp(users.ayse, card.id);
    assert.equal(staff.status, "refused");
    assert.match(staff.message, /yalnız yönetici/);
    await confirm.cancelOp(users.mehmet, card.id);
  });

  test("yetki: müdürün kartı yalnız kendi şubesinde onaylanır; rolü yöneticiden müdüre inen kişi yöneticinin kartını onaylayamaz", async () => {
    const ing = await ingredient("Krema");
    const card = await open("sayim_miktari", { hammadde: "Krema", miktar: 2 }, { who: users.mehmet });
    // Müdürün şubesi arada Marina olduysa (oturumdan) Tuzla'nın kartı yazılmaz
    const moved = { ...users.mehmet, branchId: "marina" };
    me = moved;
    const out = await confirm.confirmOp(moved, card.id);
    assert.equal(out.status, "refused", out.message);
    assert.match(out.message, /kendi şubesinin/);
    assert.equal(await countOf(ing.id), null);
    // Yöneticinin açtığı ayar kartı; kişi arada müdür oldu
    const setting = await open("aylik_ayar_degistir", { ayar: "fire_payi", deger: 7, kapsam: "yalniz_bu_ay" }, { turns: said("fire yalnız bu ay %7") });
    const demoted = { ...users.ali, role: "manager" as const, branchId: "tuzla" };
    me = demoted;
    const r = await confirm.confirmOp(demoted, setting.id);
    assert.equal(r.status, "refused", r.message);
    assert.match(r.message, /yalnız yönetici/);
    assert.equal((await versionsOf("fire")).some(([, v]) => v === 0.07), false);
  });

  // ------------------------------------------------ Müdür

  test("müdür: vardiya kartında ücret yok (part-time olsa da) ve modele tutar gitmez; onay asıl eylemin kilidinden geçer; Geri al", async () => {
    await db.insert(s.staff).values({ branchId: "tuzla", name: "Zeynep", kind: "part_time", dailyWage: 1500, personRef: "n:zeynep", startMonth: "2026-01" });
    await db.insert(s.shifts).values({ branchId: "tuzla", date: "2026-12-21", personRef: "n:zeynep", userId: null, personName: "Zeynep", kind: "work", startMin: 600, endMin: 1080, updatedByName: "Ali" });
    const input = { kisi: "Zeynep", gunler: [{ gun: "2026-12-23", metin: "10-18" }] };
    // Yöneticinin kartı ücret farkını gösterir (karşılaştırma)
    const adminCard = await open("vardiya_hucre_yaz", input);
    assert.ok((adminCard.money ?? []).length > 0, "yöneticide part-time ücret farkı var");
    await confirm.cancelOp(users.ali, adminCard.id);

    const card = await open("vardiya_hucre_yaz", input, { who: users.mehmet });
    assert.deepEqual(card.money ?? [], [], "müdürün kartında tutar yok");
    assert.ok(!card.lines.some((l) => l.personal), "kişiye bağlı satır yok");
    assert.ok(!card.warnings.some((w) => /ücret|part-time|maaş|bordro/i.test(w)), JSON.stringify(card.warnings));
    const seen = modelSees(card);
    assert.doesNotMatch(seen, /paraEtkisi|₺|ücret/i, seen);
    me = users.mehmet;
    const out = await confirm.confirmOp(users.mehmet, card.id);
    assert.equal(out.status, "done", out.message);
    const cell = async () => (await db.select().from(s.shifts).where(and(eq(s.shifts.personRef, "n:zeynep"), eq(s.shifts.date, "2026-12-23"))))[0];
    assert.equal((await cell())?.startMin, 600);
    const undo = await confirm.undoOp(users.mehmet, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.equal(await cell(), undefined, "Geri al hücreyi boşaltır");
  });

  test("müdür: zayi / ikram kartı kendi şubesine yazılır; toplu vardiya kartında da ücret yok", async () => {
    await ingredient("Süt Köpüğü");
    const card = await open("zayi_ikram_ekle", { tur: "zayi", hammadde: "Süt Köpüğü", miktar: 0.5, neden: "döküldü" }, { who: users.mehmet, scope: ALL_BRANCHES });
    assert.equal(card.branch, "Tuzla");
    me = users.mehmet;
    const out = await confirm.confirmOp(users.mehmet, card.id);
    assert.equal(out.status, "done", out.message);
    const [w] = await db.select().from(s.wasteEntries).orderBy(sql`id desc`).limit(1);
    assert.equal(w.branchId, "tuzla");

    const batch = await open("vardiya_hafta_yaz", { kisiler: [{ kisi: "Zeynep", gunler: [{ gun: "2026-12-24", metin: "12-20" }] }] }, { who: users.mehmet });
    assert.deepEqual(batch.money ?? [], []);
    assert.ok(!batch.warnings.some((x) => /ücret|part-time|maaş|bordro/i.test(x)), JSON.stringify(batch.warnings));
    await confirm.cancelOp(users.mehmet, batch.id);
  });

  test("müdür: sayımda personelin ay kuralı (18 Aralık'ta geçen ay yok); yönetici aynı ayı açar", async () => {
    await ingredient("Hindistan Cevizi Sütü");
    const rows = await planRows();
    await assert.rejects(
      open("sayim_miktari", { hammadde: "Hindistan Cevizi Sütü", miktar: 2, ay: "2026-11" }, { who: users.mehmet }),
      /Geçen ayın sayımı ayın 10'undan sonra yalnız yönetici tarafından düzeltilebilir.*Kart açılmadı/,
    );
    assert.equal(await planRows(), rows, "kart satırı yazılmadı");
    const card = await open("sayim_miktari", { sube: "Tuzla", hammadde: "Hindistan Cevizi Sütü", miktar: 2, ay: "2026-11" });
    assert.equal(card.day, "Kasım 2026");
    await confirm.cancelOp(users.ali, card.id);
  });

  test("müdür: Geri al rolü ve şubeyi oturumdan yeniden denetler (şubesi değişen müdürün Geri al'ı reddedilir, sayım değişmez)", async () => {
    const ing = await ingredient("Pirinç Sütü");
    const first = await open("sayim_miktari", { sube: "Tuzla", hammadde: "Pirinç Sütü", miktar: 5 });
    assert.equal((await confirm.confirmOp(users.ali, first.id)).status, "done");
    const card = await open("sayim_miktari", { hammadde: "Pirinç Sütü", miktar: 6 }, { who: users.mehmet });
    assert.equal(card.undoable, true);
    me = users.mehmet;
    assert.equal((await confirm.confirmOp(users.mehmet, card.id)).status, "done");
    assert.equal((await countOf(ing.id))?.qty, 6);
    const moved = { ...users.mehmet, branchId: "marina" };
    me = moved;
    const no = await confirm.undoOp(moved, card.id);
    assert.equal(no.status, "refused", no.message);
    assert.match(no.message, /kendi şubesinin/);
    assert.equal((await countOf(ing.id))?.qty, 6, "Geri al yazmadı");
    // Ret kalıcı değil: şubesindeki müdür geri alabilir
    me = users.mehmet;
    const yes = await confirm.undoOp(users.mehmet, card.id);
    assert.equal(yes.status, "undone", yes.message);
    assert.equal((await countOf(ing.id))?.qty, 5);
  });

  // Tuzla'nın Aralık sayımını mühürler (mühürlü dönem silinmez): dosyanın son testi kalmalı
  test("mühürlü ay: müdürde kart açılmaz ve açık kartın onayı yazmaz; yöneticide mühür uyarısıyla açılır ve yazılır", async () => {
    const ing = await ingredient("Soya Sütü");
    const before = await open("sayim_miktari", { hammadde: "Soya Sütü", miktar: 3 }, { who: users.mehmet });
    await db.insert(s.stockLedgerPeriods).values({
      branchId: "tuzla",
      openingCountMonth: "2026-11",
      startsOn: "2026-12-01",
      closingCountMonth: "2026-12",
      status: "muhurlu",
      sealInputs: { version: 1, walk: [], sheet: [], movedUntracked: [] } as never,
      sealedAt: new Date(),
      sealedBy: "test",
      createdBy: "test",
    });
    await assert.rejects(open("sayim_miktari", { hammadde: "Soya Sütü", miktar: 4 }, { who: users.mehmet }), /mühürlendi.*Kart açılmadı/);
    // Kart mühürden önce açıldı: onayda eylem mührü kilidin içinde yeniden denetler, yazmaz
    me = users.mehmet;
    const out = await confirm.confirmOp(users.mehmet, before.id);
    assert.equal(out.status, "failed", out.message);
    assert.match(out.message, /mühürlendi/);
    assert.equal(await countOf(ing.id), null, "mühürlü aya yazılmadı");
    // Yönetici mühürlü ayı değiştirebilir (eylemin kuralı): kart ekranın uyarısını gösterir
    me = users.ali;
    const card = await open("sayim_miktari", { sube: "Tuzla", hammadde: "Soya Sütü", miktar: 4 });
    assert.ok(card.warnings.some((w) => /mühürlenmiş stok dönemini/.test(w) && /kendiliğinden geçmez/.test(w)), JSON.stringify(card.warnings));
    assert.equal((await confirm.confirmOp(users.ali, card.id)).status, "done");
    assert.equal((await countOf(ing.id))?.qty, 4);
  });
});
