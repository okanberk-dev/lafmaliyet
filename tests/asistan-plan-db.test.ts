// Asistanın çok adımlı planı gerçek Postgres'te (AS1-4; docs/ASISTAN-ISLEMLER.md § 1.17; tasarım docs/planlar/asistan-2.md
// § 4.3, § 4.6, § 7): plan → tek kart (adım adım fark ve para etkisi) → tek onay → her adımın doğrulaması → tek Geri al
// (ters sırayla) → bayatlık; telafi (ikinci adım ok:false döner ya da fırlatır: ilki geri alınır; telafi de düşerse
// "sonucu belirsiz" ve hâlâ uygulanmış adım); yetkisiz rol, başkasının planı, adım satırının kendi başına onaylanamaması;
// kapalı ay; "Tümü"de soru; geri alması olmayan adımın yalnız sonda olabilmesi; iki adımın aynı kayda dokunamaması; işlem
// geçmişinde "plan #… · adım k/n". Para etkisi adımın kendi önizlemesinden (tek kartınkiyle bayt bayt aynı: çıpa). Claude'a
// istek gitmez; oturum ve next/cache taklit edilir.
//
// ASISTAN_PLAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_asistan_plan_<pid>)
// açar, migration'ları uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/lm_x npm run test:db -- tests/asistan-plan-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, eq, isNotNull } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { QuestionError } from "../src/lib/assistant/ask";
import type { OpCard } from "../src/lib/assistant/ops";
import type { OpName } from "../src/lib/assistant/op-specs";
import { planShortId } from "../src/lib/assistant/plan-card";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { businessDate } from "../src/lib/cash-report";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { addDays, todayTR } from "../src/lib/reminders";
import { weekStart } from "../src/lib/vardiya";
import * as s from "../src/server/db/schema";
import { ikiOnayli } from "./helpers/asistan-onay";
import { retype } from "./helpers/cift-onay";
import { dalCapabilities } from "./helpers/dal-stub";
import { GOODS_CATEGORIES } from "./helpers/fatura-kategorileri";

const SERVER_URL = process.env.ASISTAN_PLAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_plan_${process.pid}`;

type Who = { id: number; name: string; role: "admin" | "staff" };
type Step = { islem: OpName; girdi: unknown };

describe("asistanın çok adımlı planı: veritabanında", { skip: !SERVER_URL && "ASISTAN_PLAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  let apply: typeof import("../src/server/assistant-ops/apply");
  const users: Record<"ali" | "veli" | "ayse", Who> = {
    ali: { id: 0, name: "Ali Yönetici", role: "admin" },
    veli: { id: 0, name: "Veli Yönetici", role: "admin" },
    ayse: { id: 0, name: "Ayşe", role: "staff" },
  };
  let me: Who = users.ali;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "asistan-plan-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    stub(require.resolve("../src/server/auth/dal"), {
      requireAdmin: async () => {
        if (me.role !== "admin") throw new Error("NEXT_REDIRECT yönetici değil");
        return { ...me, branchId: null };
      },
      requireUser: async () => ({ ...me, branchId: null }),
      ...dalCapabilities(async () => ({ ...me, branchId: null })),
      getCurrentUser: async () => ({ ...me, branchId: null }),
    });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    for (const k of Object.keys(users) as (keyof typeof users)[]) {
      const [u] = await db
        .insert(s.users)
        .values({ email: `${k}@test.local`, name: users[k].name, passwordHash: "x", role: users[k].role, branchId: k === "ayse" ? "tuzla" : null })
        .returning({ id: s.users.id });
      users[k].id = u.id;
    }
    plan = await import("../src/server/assistant-ops/plan");
    confirm = ikiOnayli(await import("../src/server/assistant-ops/confirm"));
    apply = await import("../src/server/assistant-ops/apply");
  });

  after(async () => {
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    me = users.ali;
    await db.delete(s.activityLog);
  });

  // ------------------------------------------------ yardımcılar

  const steps = (...xs: Step[]) => ({ adimlar: xs.map((x) => ({ islem: x.islem, girdi: JSON.stringify(x.girdi) })) });
  const openPlan = (input: unknown, opts: { who?: Who; scope?: string; now?: Date } = {}): Promise<OpCard> =>
    plan.planSteps(opts.who ?? users.ali, input, { scope: opts.scope ?? "tuzla", now: opts.now });
  const opRow = async (id: string) => (await db.select().from(s.assistantOps).where(eq(s.assistantOps.id, id)))[0];
  const stepRows = (id: string) => db.select().from(s.assistantOps).where(eq(s.assistantOps.planId, id)).orderBy(s.assistantOps.step);
  const logs = () => db.select().from(s.activityLog).orderBy(s.activityLog.id);
  let seq = 0;
  async function ingredient(name: string, packagePrice: number) {
    const [r] = await db
      .insert(s.ingredients)
      .values({ name, category: "Süt", packageDesc: "1 L", packagePrice, packageSize: 1000, unit: "ml", sortOrder: ++seq })
      .returning();
    return r;
  }
  const priceOf = async (id: number) => (await db.select().from(s.ingredients).where(eq(s.ingredients.id, id)))[0].packagePrice;
  async function expenseCategory(name: string) {
    const [c] = await db.insert(s.expenseCategories).values({ name, section: "genel" }).onConflictDoNothing().returning();
    return c ?? (await db.select().from(s.expenseCategories).where(eq(s.expenseCategories.name, name)))[0];
  }
  const price = (hammadde: string, paketFiyati: number): Step => ({ islem: "hammadde_fiyati_degistir", girdi: { hammadde, paketFiyati } });
  const reminder = (baslik: string): Step => ({ islem: "hatirlatici_ekle", girdi: { baslik, tur: "odeme", ilkTarih: addDays(todayTR(), 10), tekrar: "none", sube: "Tuzla" } });
  const reminderRow = async (title: string) => (await db.select().from(s.reminders).where(eq(s.reminders.title, title)))[0];

  /** Uygulayıcının bir adımını test süresince değiştirir (telafinin yolları); sonunda eskisi */
  async function patched<T>(name: OpName, part: "apply" | "undo", fn: (orig: (...a: never[]) => Promise<unknown>, call: number) => Promise<unknown>, body: () => Promise<T>): Promise<T> {
    const target = apply.APPLIERS[name] as unknown as Record<string, (...a: never[]) => Promise<unknown>>;
    const orig = target[part];
    let call = 0;
    target[part] = async (...a: never[]) => fn(() => orig.apply(target, a), ++call);
    try {
      return await body();
    } finally {
      target[part] = orig;
    }
  }

  // ------------------------------------------------ uçtan uca

  test("plan → tek kart → tek onay → her adım doğrulanır → işlem geçmişinde 'plan #… · adım k/n' → tek Geri al ters sırayla; ikinci onay ve ikinci Geri al hiçbir şey yapmaz", async () => {
    const a = await ingredient("Plan Sütü", 40);
    const b = await ingredient("Plan Kahvesi", 300);
    const card = await openPlan({ ...steps(price("Plan Sütü", 48), price("Plan Kahvesi", 320), reminder("Plan hatırlatıcısı")), not: "Faturalar geldi" });
    // Kart: planın özeti ve adımlar; hiçbir şey yazılmadı
    assert.equal(card.tool, "cok_adimli_plan");
    assert.equal(card.steps?.length, 3);
    assert.match(card.title, /^3 adımlı plan: /);
    assert.match(card.subject, new RegExp(`^3 adım · plan #${planShortId(card.id)}$`));
    assert.equal(card.note, "Faturalar geldi");
    assert.equal(card.undoable, true);
    assert.match(card.undo, /tek Geri al bütün adımları ters sırayla/);
    assert.match(card.steps![0].lines[0].from ?? "", /^40,00\s₺$/);
    assert.match(card.steps![0].lines[0].to, /^48,00\s₺$/);
    // Para etkisi adımın kendi önizlemesinden: tek kartınkiyle aynı (motorun işlevi, yeniden hesap yok)
    const single = await plan.planOp(users.ali, "hammadde_fiyati_degistir", { hammadde: "Plan Sütü", paketFiyati: 48 }, { scope: "tuzla" });
    assert.deepEqual(card.steps![0].money, single.money);
    assert.deepEqual(card.steps![0].lines, single.lines);
    await confirm.cancelOp(users.ali, single.id);
    assert.equal(await priceOf(a.id), 40);
    assert.equal((await opRow(card.id)).status, "pending");
    assert.deepEqual((await stepRows(card.id)).map((r) => [r.step, r.tool, r.status]), [
      [0, "hammadde_fiyati_degistir", "pending"],
      [1, "hammadde_fiyati_degistir", "pending"],
      [2, "hatirlatici_ekle", "pending"],
    ]);
    assert.equal((await logs()).length, 0);
    // Adım satırı kendi başına onaylanamaz, vazgeçilemez, okunamaz
    const firstStep = (await stepRows(card.id))[0];
    assert.match((await confirm.confirmOp(users.ali, firstStep.id)).message, /bulunamadı/);
    assert.match((await confirm.cancelOp(users.ali, firstStep.id)).message, /bulunamadı/);
    assert.match((await confirm.readOp(users.ali, firstStep.id)).message, /bulunamadı/);
    assert.equal((await opRow(firstStep.id)).status, "pending");

    const out = await confirm.confirmOp(users.ali, card.id);
    assert.equal(out.status, "done", out.message);
    assert.equal(out.message, "3 adımın hepsi yapıldı.");
    assert.equal(out.verify, undefined, "her adımın doğrulaması tuttu");
    assert.ok(out.undoUntil);
    assert.deepEqual(out.steps?.map((x) => x.status), ["done", "done", "done"]);
    assert.equal(await priceOf(a.id), 48);
    assert.equal(await priceOf(b.id), 320);
    assert.equal((await reminderRow("Plan hatırlatıcısı"))?.active, true);
    const rows = await stepRows(card.id);
    assert.deepEqual(rows.map((r) => (r.result as { verify?: { state: string } }).verify?.state), ["match", "match", "match"]);
    assert.equal(((await opRow(card.id)).result as { verify?: { state: string } }).verify?.state, "match");
    // İşlem geçmişi: onaylayanın adına, asistan aracılığıyla, planın kısa kimliği ve adım
    const short = planShortId(card.id);
    const done = await logs();
    assert.ok(done.length >= 3, "her adım işlem geçmişine yazdı");
    for (const l of done) {
      assert.match(l.via ?? "", new RegExp(`^asistan:plan:${short}:[123]/3$`), l.action);
      assert.equal(l.userName, users.ali.name);
    }
    assert.deepEqual([...new Set(done.map((l) => l.via))], [`asistan:plan:${short}:1/3`, `asistan:plan:${short}:2/3`, `asistan:plan:${short}:3/3`]);

    // İkinci onay: hiçbir şey yazılmaz, adımların durumu gelir
    const again = await confirm.confirmOp(users.ali, card.id);
    assert.equal(again.status, "refused");
    assert.match(again.message, /zaten yapıldı/);
    assert.deepEqual(again.steps?.map((x) => x.status), ["done", "done", "done"]);
    assert.equal((await logs()).length, done.length);
    // Kartın durumu okunur (sekmeden geri yüklenen kart)
    const read = await confirm.readOp(users.ali, card.id);
    assert.equal(read.current?.status, "done");
    assert.equal(read.steps?.length, 3);

    // Tek Geri al: ters sırayla, işlem geçmişine yine adımın iziyle
    await db.delete(s.activityLog);
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.match(undo.message, /Plan geri alındı \(3 adım\)/);
    assert.deepEqual(undo.steps?.map((x) => x.status), ["undone", "undone", "undone"]);
    assert.equal(await priceOf(a.id), 40);
    assert.equal(await priceOf(b.id), 300);
    assert.equal((await reminderRow("Plan hatırlatıcısı"))?.active, false);
    const undoLogs = await logs();
    assert.ok(undoLogs.length >= 2);
    // Ters sıra: önce 3. adım, en son 1. adım
    const order = undoLogs.map((l) => l.via);
    assert.equal(order[0], `asistan:plan:${short}:3/3`);
    assert.equal(order[order.length - 1], `asistan:plan:${short}:1/3`);
    assert.equal((await confirm.undoOp(users.ali, card.id)).status, "refused");
    assert.equal((await opRow(card.id)).status, "undone");
  });

  test("bayatlık: karttan sonra değişen değer → hiçbir adım yazılmaz; Geri al'da değişen adımda durur, plan yapılmış kalır", async () => {
    const a = await ingredient("Bayat Süt", 40);
    const b = await ingredient("Bayat Kakao", 200);
    const card = await openPlan(steps(price("Bayat Süt", 45), price("Bayat Kakao", 210)));
    await db.update(s.ingredients).set({ packagePrice: 220 }).where(eq(s.ingredients.id, b.id));
    const out = await confirm.confirmOp(users.ali, card.id);
    assert.equal(out.status, "failed");
    assert.match(out.message, /Değer değişti, yeniden bakın \(2\. adım\)/);
    assert.equal(await priceOf(a.id), 40, "1. adım da yazılmadı");
    assert.equal(await priceOf(b.id), 220);
    assert.deepEqual(out.steps?.map((x) => x.status), ["cancelled", "failed"]);
    assert.equal((await logs()).length, 0);

    // Geri al'da bayatlık: 1. adımın değeri başkasınca değişti → 2. adım geri alınır, 1. adımda durur
    const c2 = await openPlan(steps(price("Bayat Süt", 46), price("Bayat Kakao", 230)));
    assert.equal((await confirm.confirmOp(users.ali, c2.id)).status, "done");
    await db.update(s.ingredients).set({ packagePrice: 47 }).where(eq(s.ingredients.id, a.id));
    const u = await confirm.undoOp(users.ali, c2.id);
    assert.equal(u.status, "done", u.message);
    assert.match(u.message, /^Geri alınamadı: 1\. adım geri alınamadı: .*1 adım geri alındı\. Hâlâ uygulanmış: 1\. adım\./);
    assert.deepEqual(u.steps?.map((x) => x.status), ["done", "undone"]);
    assert.equal(await priceOf(a.id), 47, "başkasının yazdığı değere dokunulmaz");
    assert.equal(await priceOf(b.id), 220);
    assert.equal((await opRow(c2.id)).status, "done");
  });

  test("telafi: ikinci adım ok:false dönerse ilki geri alınır, plan 'yapılamadı', sırası gelmeyen adım yapılmaz", async () => {
    const a = await ingredient("Telafi Sütü", 40);
    const b = await ingredient("Telafi Kahvesi", 300);
    const card = await openPlan(steps(price("Telafi Sütü", 50), price("Telafi Kahvesi", 310), reminder("Telafi hatırlatıcısı")));
    const out = await patched(
      "hammadde_fiyati_degistir",
      "apply",
      async (orig, call) => (call === 2 ? { ok: false, error: "Fiyat yazılamadı" } : orig()),
      () => confirm.confirmOp(users.ali, card.id),
    );
    assert.equal(out.status, "failed", out.message);
    assert.equal(out.message, "2. adım yapılamadı: Fiyat yazılamadı. Önceki adım geri alındı; hiçbir şey değişmedi.");
    assert.deepEqual(out.steps?.map((x) => x.status), ["undone", "failed", "cancelled"]);
    assert.equal(await priceOf(a.id), 40);
    assert.equal(await priceOf(b.id), 300);
    assert.equal(await reminderRow("Telafi hatırlatıcısı"), undefined);
    assert.equal((await opRow(card.id)).status, "failed");
    assert.equal((await confirm.undoOp(users.ali, card.id)).status, "refused");
  });

  test("telafi: ikinci adım fırlatırsa ilki geri alınır ama plan 'sonucu belirsiz'; telafi de düşerse hâlâ uygulanmış adım kartta", async () => {
    const a = await ingredient("Hata Sütü", 40);
    const b = await ingredient("Hata Kahvesi", 300);
    const errors = console.error;
    console.error = () => {};
    try {
      const card = await openPlan(steps(price("Hata Sütü", 50), price("Hata Kahvesi", 310)));
      const out = await patched(
        "hammadde_fiyati_degistir",
        "apply",
        async (orig, call) => {
          if (call === 2) throw new Error("bağlantı koptu: iç ayrıntı");
          return orig();
        },
        () => confirm.confirmOp(users.ali, card.id),
      );
      assert.equal(out.status, "unknown", out.message);
      assert.match(out.message, /^2\. adımda sorun çıktı: beklenmeyen bir hata oldu\. 2\. adım da yazmış olabilir\./);
      assert.doesNotMatch(out.message, /iç ayrıntı/);
      assert.deepEqual(out.steps?.map((x) => x.status), ["undone", "unknown"]);
      assert.equal(await priceOf(a.id), 40);
      assert.equal(await priceOf(b.id), 300);

      // Telafi de düşer: 1. adım uygulanmış kalır ve kart bunu söyler
      const c2 = await openPlan(steps(price("Hata Sütü", 55), price("Hata Kahvesi", 315)));
      const out2 = await patched(
        "hammadde_fiyati_degistir",
        "undo",
        async () => ({ ok: false, error: "geri yazılamadı" }),
        () =>
          patched(
            "hammadde_fiyati_degistir",
            "apply",
            async (orig, call) => (call === 2 ? { ok: false, error: "Fiyat yazılamadı" } : orig()),
            () => confirm.confirmOp(users.ali, c2.id),
          ),
      );
      assert.equal(out2.status, "unknown", out2.message);
      assert.match(out2.message, /^2\. adımda sorun çıktı: Fiyat yazılamadı \(geri alma da tamamlanamadı: geri yazılamadı\)\. Hâlâ uygulanmış: 1\. adım\./);
      assert.deepEqual(out2.steps?.map((x) => x.status), ["done", "failed"]);
      assert.equal(await priceOf(a.id), 55);
      assert.equal((await opRow(c2.id)).status, "unknown");
    } finally {
      console.error = errors;
    }
  });

  test("geri alması olmayan adım yalnız sonda: Geri al öncekileri alır, sonuncuyu ekrana bırakır; ortadaysa plan açılmaz", async () => {
    await expenseCategory("Plan Kırtasiye");
    const a = await ingredient("Son Adım Sütü", 40);
    const harcama: Step = { islem: "harcama_ekle", girdi: { kategori: "Plan Kırtasiye", tutar: 60, tarih: todayTR(), sube: "Tuzla" } };
    await assert.rejects(openPlan(steps(harcama, price("Son Adım Sütü", 41))), /1\. adımın geri alması yok; böyle bir adım yalnız planın sonunda olabilir/);
    const card = await openPlan(steps(price("Son Adım Sütü", 42), harcama));
    assert.equal(card.undoable, true);
    assert.match(card.undo, /1\. adımı geri alır .*2\. adım .* kartla geri alınmaz/);
    // Harcamanın para etkisi tek kartınkiyle aynı
    const single = await plan.planOp(users.ali, "harcama_ekle", harcama.girdi, { scope: "tuzla" });
    assert.deepEqual(card.steps![1].money, single.money);
    await confirm.cancelOp(users.ali, single.id);
    const out = await confirm.confirmOp(users.ali, card.id);
    assert.equal(out.status, "done", out.message);
    const expenses = await db.select().from(s.expenseEntries).where(and(eq(s.expenseEntries.amount, 60), isNotNull(s.expenseEntries.id)));
    assert.equal(expenses.length, 1);
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.match(undo.message, /Plan geri alındı \(1 adım\)\. 2\. adım kartla geri alınmaz/);
    assert.deepEqual(undo.steps?.map((x) => x.status), ["undone", "done"]);
    assert.equal(await priceOf(a.id), 40);
    assert.equal((await db.select().from(s.expenseEntries).where(eq(s.expenseEntries.amount, 60))).length, 1, "gider yerinde (ekrandan geri alınır)");
  });

  test("plan açılmaz: aynı kayda iki adım, değişikliği olmayan adım, bozuk girdi, tek adım, 8'den çok adım; personel; 'Tümü'de soru", async () => {
    await ingredient("Çakışma Sütü", 40);
    await assert.rejects(openPlan(steps(price("Çakışma Sütü", 41), price("Çakışma Sütü", 42))), /1\. ve 2\. adım aynı kaydı değiştiriyor/);
    // Değişikliği olmayan adım: tek kartınki gibi açılmaz, plan da açılmaz
    await assert.rejects(openPlan(steps(reminder("Değişmeyen"), price("Çakışma Sütü", 40))), /2\. adım \(hammadde_fiyati_degistir\): Çakışma Sütü paket fiyatı zaten 40,00\s₺; değişiklik yok\. Plan kartı açılmadı\.$/);
    await assert.rejects(openPlan({ adimlar: [{ islem: "hammadde_fiyati_degistir", girdi: "{bozuk" }, { islem: "hatirlatici_ekle", girdi: "{}" }] }), /1\. adımın girdisi \(hammadde_fiyati_degistir\) tek bir JSON nesnesi olmalı/);
    await assert.rejects(openPlan(steps(price("Çakışma Sütü", 41), { islem: "hatirlatici_ekle", girdi: { baslik: "x" } })), /2\. adımın girdisi geçersiz \(hatirlatici_ekle\)/);
    await assert.rejects(openPlan(steps(price("Çakışma Sütü", 41))), /en az 2 adım/);
    await assert.rejects(openPlan(steps(...Array.from({ length: 9 }, (_, i) => reminder(`Fazla ${i}`)))), /en çok 8 adım/);
    // Personel plan açamaz
    await assert.rejects(openPlan(steps(price("Çakışma Sütü", 41), reminder("Personel")), { who: users.ayse }), ToolInputError);
    // "Tümü"de şubeye özgü adım: soru (seçenekleriyle), plan satırı yazılmaz
    const before = (await db.select().from(s.assistantOps)).length;
    const zayi: Step = { islem: "zayi_ikram_ekle", girdi: { tur: "zayi", urun: "Çakışma Sütü", miktar: 1 } };
    await assert.rejects(openPlan(steps(price("Çakışma Sütü", 41), zayi), { scope: ALL_BRANCHES }), (e: unknown) => {
      assert.ok(e instanceof QuestionError, String(e));
      assert.match(e.message, /^2\. adım \(zayi_ikram_ekle\): .*hangi şube/i);
      assert.ok(e.question.options.some((o) => o.label === "Tuzla"));
      return true;
    });
    assert.equal((await db.select().from(s.assistantOps)).length, before);
  });

  test("yetki ve kapsam: başkasının planı bulunmaz, personel onaylayamaz; süresi dolan ve vazgeçilen planın adımları kapanır", async () => {
    const a = await ingredient("Yetki Sütü", 40);
    const card = await openPlan(steps(price("Yetki Sütü", 44), reminder("Yetki hatırlatıcısı")));
    me = users.veli;
    assert.match((await confirm.confirmOp(users.veli, card.id)).message, /bulunamadı/);
    me = users.ayse;
    assert.match((await confirm.confirmOp(users.ayse, card.id)).message, /yalnız yönetici/);
    me = users.ali;
    assert.equal((await opRow(card.id)).status, "pending");
    assert.equal((await confirm.cancelOp(users.ali, card.id)).status, "cancelled");
    assert.deepEqual((await stepRows(card.id)).map((r) => r.status), ["cancelled", "cancelled"]);
    assert.equal((await confirm.confirmOp(users.ali, card.id)).status, "refused");
    const old = await openPlan(steps(price("Yetki Sütü", 45), reminder("Eski hatırlatıcı")), { now: new Date(Date.now() - 11 * 60_000) });
    assert.equal((await confirm.confirmOp(users.ali, old.id)).status, "expired");
    assert.deepEqual((await stepRows(old.id)).map((r) => r.status), ["expired", "expired"]);
    assert.equal(await priceOf(a.id), 40);
    // Bozulan adım satırı: plan eyleme gitmez
    const bad = await openPlan(steps(price("Yetki Sütü", 46), reminder("Bozuk hatırlatıcı")));
    await db
      .update(s.assistantOps)
      .set({ input: { hammadde: "Yetki Sütü", paketFiyati: -5 } })
      .where(and(eq(s.assistantOps.planId, bad.id), eq(s.assistantOps.step, 0)));
    const outBad = await confirm.confirmOp(users.ali, bad.id);
    assert.equal(outBad.status, "failed");
    assert.match(outBad.message, /verisi geçersiz/);
    assert.equal(await priceOf(a.id), 40);
  });

  test("aynı tedarikçinin hesabındaki para iki fatura adımında: plan açılmaz; biri ayrıca ödendiyse açılır, ilki hesaptaki parayla, ikincisi kartın günü ve şekliyle kapanır", async () => {
    const { saveSupplierPayment } = await import("../src/server/actions/cari");
    const [sut] = await db.insert(s.suppliers).values({ name: "Plan Sütçüsü", key: "plan-sutcusu" }).returning();
    const payDay = addDays(todayTR(), -5);
    const pay = await saveSupplierPayment({ target: { cardId: sut.id }, id: null, date: payDay, amount: 400, method: "elden", cashOut: null, allocation: { mode: "none", lines: [] }, note: null, photoId: null });
    assert.equal(pay.ok, true, JSON.stringify(pay));
    const bill = async (invoiceNo: string, back: number) =>
      (
        await db
          .insert(s.invoices)
          .values({ date: addDays(todayTR(), -back), supplier: "Plan Sütçüsü", invoiceNo, category: GOODS_CATEGORIES[0], amount: 400, payable: 400, unpaid: true })
          .returning()
      )[0];
    const i1 = await bill("PSUT1", 3);
    const i2 = await bill("PSUT2", 2);
    const paid = (faturaNo: string, extra: Record<string, unknown> = {}): Step => ({ islem: "fatura_odendi", girdi: { tedarikci: "Plan Sütçüsü", faturaNo, durum: "odendi", ...extra } });
    // İkisi de hesaptaki 400 ₺'yi sayardı (ikinci kart birincinin harcayacağı parayı yeniden): plan satırı yazılmaz
    const rows = (await db.select().from(s.assistantOps)).length;
    await assert.rejects(openPlan(steps(paid("PSUT1"), paid("PSUT2"))), /1\. ve 2\. adım aynı tedarikçinin hesabındaki sayılmamış ödemeden sayılacak; 2\. adımın kartı 1\. adımın harcayacağı parayı yeniden sayardı\. Plan kartı açılmadı/);
    assert.equal((await db.select().from(s.assistantOps)).length, rows);

    // İkincisi ayrıca ödendi: hesaptaki para yalnız birinciye sayılır, plan açılır
    const card = await openPlan(steps(paid("PSUT1"), paid("PSUT2", { ayricaOdendi: true, odemeSekli: "havale" })));
    assert.ok(card.steps![0].lines.some((l) => l.label === "Hesaptan sayılacak" && /^400,00\s₺ \(faturanın tamamı\)$/.test(l.to)), JSON.stringify(card.steps![0].lines));
    assert.equal(card.steps![1].lines.some((l) => l.label === "Hesaptan sayılacak"), false);
    // Adımın kartı tek kartınkiyle aynı (çıpa)
    const single = await plan.planOp(users.ali, "fatura_odendi", paid("PSUT1").girdi, { scope: "tuzla" });
    assert.deepEqual(card.steps![0].lines, single.lines);
    assert.deepEqual(card.steps![0].money, single.money);
    assert.deepEqual(card.steps![0].warnings, single.warnings);
    await confirm.cancelOp(users.ali, single.id);
    // Çift onay planda da: yüksek riskli adımların tutarları "k. adım: …" diye kartın sonunda, sırayla yeniden yazılır
    assert.deepEqual(card.confirmAmounts, [
      { label: "1. adım: Faturanın tutarı", amount: 400 },
      { label: "2. adım: Faturanın tutarı", amount: 400 },
    ]);
    const half = await confirm.confirmOp(users.ali, card.id, undefined, ["400"]);
    assert.equal(half.status, "refused", half.message);
    assert.equal((await opRow(card.id)).status, "pending");
    const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
    assert.equal(out.status, "done", out.message);
    assert.equal(out.verify, undefined, "iki adımın doğrulaması da tuttu");
    // Yapılan adımın iletisi kartta (tek kartın sonucundaki bilgi: hesaptaki ödemeyle kapandı)
    assert.match(out.steps?.[0].message ?? "", /hesaptaki ödemeyle kapandı: ödeme günü/);
    const inv = async (id: number) => (await db.select().from(s.invoices).where(eq(s.invoices.id, id)))[0];
    const [a, b] = [await inv(i1.id), await inv(i2.id)];
    assert.deepEqual([a.unpaid, a.paidAt, a.paidByLedger, a.allocated], [false, payDay, true, 400]);
    assert.deepEqual([b.unpaid, b.paidAt, b.paidVia, b.paidByLedger, b.allocated], [false, businessDate(), "havale", false, 0]);
    // Tek Geri al: ikisi de ödenmemişe döner, para hesaba
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.deepEqual([(await inv(i1.id)).unpaid, (await inv(i1.id)).allocated, (await inv(i2.id)).unpaid], [true, 0, true]);
  });

  test("plan açıkken hesaptaki para başka faturaya sayılınca hiçbir adım yazılmaz; ayrıca ödendi adımı sonraki adımın tahminini bayatlatmaz", async () => {
    const { saveSupplierPayment } = await import("../src/server/actions/cari");
    const { setInvoicePayment } = await import("../src/server/actions/invoices");
    const milk = await ingredient("Hesap Sütü", 40);
    const [sup] = await db.insert(s.suppliers).values({ name: "Plan Peynircisi", key: "plan-peynircisi" }).returning();
    const pay = async () => {
      const r = await saveSupplierPayment({ target: { cardId: sup.id }, id: null, date: addDays(todayTR(), -5), amount: 400, method: "elden", cashOut: null, allocation: { mode: "none", lines: [] }, note: null, photoId: null });
      assert.equal(r.ok, true, JSON.stringify(r));
    };
    await pay();
    const bills = await db
      .insert(s.invoices)
      .values(["PPEY1", "PPEY2", "PPEY3"].map((invoiceNo) => ({ date: addDays(todayTR(), -3), supplier: "Plan Peynircisi", invoiceNo, category: GOODS_CATEGORIES[0], amount: 400, payable: 400, unpaid: true })))
      .returning();
    const paid = (faturaNo: string, extra: Record<string, unknown> = {}): Step => ({ islem: "fatura_odendi", girdi: { tedarikci: "Plan Peynircisi", faturaNo, durum: "odendi", ...extra } });
    const inv = async (i: number) => (await db.select().from(s.invoices).where(eq(s.invoices.id, bills[i].id)))[0];

    const card = await openPlan(steps(price("Hesap Sütü", 45), paid("PPEY1")));
    const used = await setInvoicePayment([bills[1].id], { status: "paid", date: todayTR() }, { onlyOpen: true });
    assert.equal(used.ok, true, JSON.stringify(used));
    const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
    assert.equal(out.status, "failed", out.message);
    assert.equal(out.message, "Değer değişti, yeniden bakın (2. adım): Tedarikçinin hesabından bu faturaya sayılacak ödeme bu arada değişti; kartı yeniden isteyin. Hiçbir şey yazılmadı.");
    assert.deepEqual((await stepRows(card.id)).map((r) => r.status), ["cancelled", "failed"]);
    assert.equal(await priceOf(milk.id), 40);
    assert.equal((await inv(0)).unpaid, true);

    await pay();
    const both = await openPlan(steps(paid("PPEY3", { ayricaOdendi: true, odemeSekli: "havale" }), paid("PPEY1")));
    const done = await confirm.confirmOp(users.ali, both.id, undefined, retype(both));
    assert.equal(done.status, "done", done.message);
    assert.deepEqual([(await inv(2)).paidByLedger, (await inv(0)).paidByLedger], [false, true]);
  });

  test("ürünün fiyatı ve reçetesindeki hammaddenin fiyatı aynı planda: plan açılır, ürün adımının kartı maliyetin şimdiki fiyatla hesaplandığını uyarır; satırları ve para etkisi tek kartınki", async () => {
    const milk = await ingredient("Reçete Sütü", 40);
    await ingredient("Reçetesiz Kakao", 200);
    const [c] = await db.insert(s.categories).values({ name: "Plan Kahveleri" }).returning();
    const [latte] = await db.insert(s.products).values({ categoryId: c.id, name: "Plan Lattesi", size: "Tek", price: 100 }).returning();
    await db.insert(s.recipeItems).values({ productId: latte.id, ingredientId: milk.id, qty: 200 });
    const zam: Step = { islem: "urun_fiyati_degistir", girdi: { urun: "Plan Lattesi", yeniFiyat: 110 } };
    const single = await plan.planOp(users.ali, "urun_fiyati_degistir", zam.girdi, { scope: "tuzla" });
    await confirm.cancelOp(users.ali, single.id);
    assert.ok(single.lines.some((l) => l.label === "Birim maliyet" && l.to !== "Reçete yok"), JSON.stringify(single.lines));
    const warn = "Birim maliyet ve marj hammaddelerin şimdiki fiyatıyla hesaplandı; bu plandaki 1. adım bu ürünün reçetesindeki bir hammaddenin fiyatını değiştiriyor: plandan sonra maliyet ve marj buradakinden farklı olur.";
    const card = await openPlan(steps(price("Reçete Sütü", 80), zam));
    assert.deepEqual(card.steps![1].warnings, [warn, ...single.warnings]);
    assert.deepEqual(card.steps![1].lines, single.lines);
    assert.deepEqual(card.steps![1].money, single.money);
    assert.equal(card.steps![0].warnings.some((w) => w.includes("bu plandaki")), false);
    await confirm.cancelOp(users.ali, card.id);
    // Sıra ters: yine ürünün kartında (planın sonunda maliyet kartınkinden farklı)
    const rev = await openPlan(steps(zam, price("Reçete Sütü", 80)));
    assert.match(rev.steps![0].warnings[0], /^Birim maliyet ve marj .* bu plandaki 2\. adım bu ürünün/);
    await confirm.cancelOp(users.ali, rev.id);
    // Reçetede olmayan hammadde: uyarı yok, kart tek kartınkiyle aynı
    const other = await openPlan(steps(price("Reçetesiz Kakao", 210), zam));
    assert.deepEqual(other.steps![1].warnings, single.warnings);
    await confirm.cancelOp(users.ali, other.id);
    assert.equal(await priceOf(milk.id), 40);
  });

  test("kapalı ay: kapalı aya düşen adım planı açmaz; açıkken kurulan plan onayda hiçbir adımı yazmaz", async () => {
    const a = await ingredient("Kapalı Ay Sütü", 40);
    const monday = weekStart(addDays(todayTR(), 14));
    const day = addDays(monday, 6);
    await db.insert(s.shifts).values({ branchId: "tuzla", date: addDays(monday, 1), personRef: "n:selin", userId: null, personName: "Selin", kind: "work", startMin: 600, endMin: 900, updatedByName: "Ali" });
    const shift: Step = { islem: "vardiya_hucre_yaz", girdi: { sube: "Tuzla", kisi: "Selin", gunler: [{ gun: day, metin: "10-18" }] } };
    const late = await openPlan(steps(price("Kapalı Ay Sütü", 41), shift));
    await db.insert(s.integrationState).values({ key: "donem.kapali", value: { months: { [day.slice(0, 7)]: { at: new Date().toISOString(), by: "Ali" } } } });
    try {
      await assert.rejects(openPlan(steps(price("Kapalı Ay Sütü", 42), shift)), /2\. adım \(vardiya_hucre_yaz\): .*dönemi kapalı/);
      const out = await confirm.confirmOp(users.ali, late.id);
      assert.equal(out.status, "failed", out.message);
      assert.match(out.message, /2\. adım.*dönemi kapalı/);
      assert.equal(await priceOf(a.id), 40, "1. adım da yazılmadı");
      assert.equal((await db.select().from(s.shifts).where(and(eq(s.shifts.personRef, "n:selin"), eq(s.shifts.date, day)))).length, 0);
    } finally {
      await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
    }
  });
});
