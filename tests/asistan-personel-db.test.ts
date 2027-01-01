// Asistanın personel ve reçete kartları gerçek Postgres'te (docs/ASISTAN-ISLEMLER.md § 1.18; docs/planlar/asistan-2.md
// § 9 madde 5, AS1-5): işe giriş, son çalıştığı ay, ücret değişikliği ve reçete satırı önerisi. Kart → çift onay
// (yüksek riskte tutar yeniden yazılır) → asıl eylemin kendi yetki, kapalı ay ve para denetimleri → doğrulama → Geri al.
// Kişiye bağlı tutar yalnız kartta: modele giden özette yok. Para etkisi motorun kendi bordrosuyla (yazımdan sonra
// bordronun okuduğu maliyet kartınkine eşit). Claude'a istek gitmez; oturum ve next/cache taklit edilir.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_asistan_personel_<pid>)
// açar, migration'ları uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/lm_test npm run test:db -- tests/asistan-personel-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, mock, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { AssistantTurn } from "../src/lib/assistant/protocol";
import { QuestionError } from "../src/lib/assistant/ask";
import type { OpCard } from "../src/lib/assistant/ops";
import type { OpName } from "../src/lib/assistant/op-specs";
import { isQuestion } from "../src/lib/assistant/question";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { payAt } from "../src/lib/staff-pay";
import * as s from "../src/server/db/schema";
import { ikiOnayli } from "./helpers/asistan-onay";
import { retype } from "./helpers/cift-onay";
import { dalCapabilities } from "./helpers/dal-stub";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_personel_${process.pid}`;
/** 18 Aralık 2026 Cuma öğlen (İstanbul): bu ay Aralık 2026, geçen ay Kasım 2026 */
const NOW = "2026-12-18T12:00:00+03:00";
const KENYA = { id: "nairobi", name: "Nairobi", kind: "fiziksel" as const, posSource: "asilpos" as const, active: true, sortOrder: 4, country: "KE", currency: "KES", businessType: "perakende" as const, locale: "en" as const, features: [] as string[] };

type Who = { id: number; name: string; role: "admin" | "staff" };

describe("asistanın personel ve reçete kartları: veritabanında", { skip: !SERVER_URL && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  let opTools: typeof import("../src/server/ai/assistant/op-tools");
  let payroll: () => Promise<Map<string, { people: { staffId: number; cost: number }[] }>>;
  const users: Record<"ali" | "ayse", Who> = {
    ali: { id: 0, name: "Ali Yönetici", role: "admin" },
    ayse: { id: 0, name: "Ayşe", role: "staff" },
  };
  /** Oturumdaki kişi (eylemlerin requireAdmin'i bunu döner) */
  let me: Who = users.ali;

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "asistan-personel-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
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
    await db.insert(s.branches).values([...DEFAULT_BRANCHES.map((b) => ({ ...b })), KENYA]).onConflictDoNothing();
    for (const k of Object.keys(users) as (keyof typeof users)[]) {
      const [u] = await db
        .insert(s.users)
        .values({ email: `${k}@test.local`, name: users[k].name, passwordHash: "x", role: users[k].role, branchId: k === "ayse" ? "tuzla" : null })
        .returning({ id: s.users.id });
      users[k].id = u.id;
    }
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    plan = await import("../src/server/assistant-ops/plan");
    confirm = ikiOnayli(await import("../src/server/assistant-ops/confirm"));
    opTools = await import("../src/server/ai/assistant/op-tools");
    // Bordronun kendisi (Maaşlar ve Bordro ekranlarının hesabı): kartın para etkisi bununla karşılaştırılır
    const { loadModel } = await import("../src/server/data/dataset");
    const { loadPayrollSettings } = await import("../src/server/data/bordro");
    const { payrollFromModel } = await import("../src/lib/bordro/payroll");
    payroll = async () => payrollFromModel(await loadModel({ scope: "tuzla" }), 2026, await loadPayrollSettings()) as unknown as Map<string, { people: { staffId: number; cost: number }[] }>;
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
  const opRow = async (id: string) => (await db.select().from(s.assistantOps).where(eq(s.assistantOps.id, id)))[0];
  const staffNamed = async (name: string) => (await db.select().from(s.staff).where(eq(s.staff.name, name)))[0];
  const versionsOf = async (id: number) => (await db.select().from(s.staffVersions).where(eq(s.staffVersions.staffId, id))).map((v) => [v.fromMonth, v.netSalary, v.dailyWage, v.extras]).sort();
  const costIn = async (month: string, staffId: number) => (await payroll()).get(month)?.people.find((p) => p.staffId === staffId)?.cost ?? 0;
  /** Modele giden kart özeti: kişiye bağlı tutar yok */
  const modelSees = (card: OpCard) => JSON.stringify(opTools.cardResult(card));
  const lastLog = async () => (await db.select().from(s.activityLog).orderBy(sql`id desc`).limit(1))[0];
  let seq = 0;
  async function hire(name: string, branchId = "tuzla", extra: Partial<typeof s.staff.$inferInsert> = {}) {
    const [r] = await db.insert(s.staff).values({ branchId, name, netSalary: 28_000, startMonth: "2026-01", sortOrder: ++seq, ...extra }).returning();
    return r;
  }
  const closeMonth = (month: string) => db.insert(s.integrationState).values({ key: "donem.kapali", value: { months: { [month]: { at: new Date().toISOString(), by: "Ali" } } } });
  const reopen = () => db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));

  // ------------------------------------------------ İşe giriş

  test("işe giriş: kart ücreti yalnız kendinde gösterir; çift onay tutarı yeniden ister; yazım tek satır, bordro maliyeti kartınki", async () => {
    const before = (await db.select().from(s.staff)).length;
    const card = await open("personel_ise_giris", { kisi: "Selin Ak", tur: "tam_zamanli", netMaas: 31_250, ekOdeme: 1_750 });
    assert.equal(card.undoable, false);
    assert.equal(card.branch, "Tuzla");
    assert.deepEqual(card.confirmAmounts, [{ label: "Net maaş (aylık)", amount: 31_250 }]);
    assert.ok(card.lines.some((l) => l.label === "Net maaş (aylık)" && l.personal && /^31\.250,00\s₺$/.test(l.to)), JSON.stringify(card.lines));
    assert.ok(card.lines.some((l) => l.label === "Başladığı ay" && l.to === "Aralık 2026"), JSON.stringify(card.lines));
    // Modele giden özet: tutar, ₺ ve para etkisinin rakamı yok
    assert.doesNotMatch(modelSees(card), /31[.,]?250|1[.,]?750|₺|\d{1,3}\.\d{3}|\d{5,}/);
    assert.match(modelSees(card), /kartta/);

    // Çift onay: tutar yazılmadan, eksik ya da yanlış yazılınca hiçbir şey değişmez; kart beklemede kalır
    for (const typed of [[], [""], ["31.25"], ["3125"], ["31.250,01"]]) {
      const no = await confirm.confirmOp(users.ali, card.id, undefined, typed);
      assert.equal(no.status, "refused", `${JSON.stringify(typed)}: ${no.message}`);
      assert.match(no.message, /hiçbir şey değişmedi/);
    }
    assert.equal((await opRow(card.id)).status, "pending");
    assert.equal((await db.select().from(s.staff)).length, before);
    // Yazımın biçimi serbest (31250, ₺31.250, 31.250 TL): değer aynıysa onaylanır
    const out = await confirm.confirmOp(users.ali, card.id, undefined, ["₺31.250"]);
    assert.equal(out.status, "done", out.message);
    assert.equal(out.undoUntil, null);
    assert.equal(out.verify, undefined, "doğrulama tuttu");
    const row = await staffNamed("Selin Ak");
    assert.deepEqual([row.branchId, row.kind, row.netSalary, row.extras, row.mealCard, row.startMonth, row.endMonth, row.userId, row.personRef], ["tuzla", "full_time", 31_250, 1_750, false, "2026-12", null, null, null]);
    assert.equal((await db.select().from(s.staff)).length, before + 1);
    const log = await lastLog();
    assert.deepEqual([log.action, log.via], ["Personel eklendi", "asistan:iki-onay"]);
    // Para etkisi: yazımdan sonra bordronun okuduğu Aralık maliyeti kartınkine eşit
    assert.equal(card.money!.length, 1, JSON.stringify(card.money));
    assert.equal(card.money![0].label, "Aralık 2026 bordro maliyeti (işveren)");
    const cost = await costIn("2026-12", row.id);
    assert.ok(cost > 31_250, `işveren maliyeti netten büyük: ${cost}`);
    assert.ok(Math.abs((card.money![0].delta ?? 0) - cost) < 0.01, `${card.money![0].delta} ≠ ${cost}`);

    // Part-time: günlük ücret; eksik tutar sorulur (kendin yazma)
    await assert.rejects(open("personel_ise_giris", { kisi: "Mert", tur: "part_time" }), (e: unknown) => e instanceof QuestionError && isQuestion(e.question) && e.question.field === "gunlukUcret");
    const pt = await open("personel_ise_giris", { kisi: "Mert", tur: "part_time", gunlukUcret: 1_500, baslangicAyi: "2027-01" });
    assert.deepEqual(pt.confirmAmounts, [{ label: "Günlük ücret", amount: 1_500 }]);
    await confirm.cancelOp(users.ali, pt.id);
    // Aynı ad: kart uyarır; aralık dışı ay ve kapalı ay kart açmaz
    const again = await open("personel_ise_giris", { kisi: "selin ak", tur: "tam_zamanli", netMaas: 30_000 });
    assert.match(again.warnings[0], /bu adla bir kişi zaten var/);
    await confirm.cancelOp(users.ali, again.id);
    await assert.rejects(open("personel_ise_giris", { kisi: "Eski", tur: "tam_zamanli", netMaas: 30_000, baslangicAyi: "2026-10" }), /en erken Kasım 2026/);
    await assert.rejects(open("personel_ise_giris", { kisi: "Uzak", tur: "tam_zamanli", netMaas: 30_000, baslangicAyi: "2028-01" }), /12 ay sonrası/);
    await closeMonth("2026-11");
    try {
      await assert.rejects(open("personel_ise_giris", { kisi: "Kasımcı", tur: "tam_zamanli", netMaas: 30_000, baslangicAyi: "2026-11" }), /dönemi kapalı/);
    } finally {
      await reopen();
    }
  });

  test("işe giriş: personel açamaz; Kenya şubesinde kart hazırlanmaz; bayat kart (aynı ad arada eklendi) yazmaz", async () => {
    await assert.rejects(open("personel_ise_giris", { kisi: "Kaan", tur: "tam_zamanli", netMaas: 30_000 }, { who: users.ayse }), ToolInputError);
    await assert.rejects(open("personel_ise_giris", { kisi: "Wanjiru", tur: "tam_zamanli", netMaas: 30_000 }, { scope: "nairobi" }), (e: unknown) => e instanceof ToolInputError && /hazırlanamıyor/.test(e.message) && !/\d{3}/.test(e.message));
    await assert.rejects(open("personel_ise_giris", { sube: "Nairobi", kisi: "Wanjiru", tur: "tam_zamanli", netMaas: 30_000 }), /hazırlanamıyor/);
    const card = await open("personel_ise_giris", { kisi: "Kaan Er", tur: "tam_zamanli", netMaas: 30_000 });
    await hire("Kaan Er");
    const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
    assert.notEqual(out.status, "done", out.message);
    assert.match(out.message, /bu adla bir kişi bu arada eklendi/);
    assert.equal((await db.select().from(s.staff).where(eq(s.staff.name, "Kaan Er"))).length, 1);
  });

  // ------------------------------------------------ Ücret değişikliği

  test("ücret: kapsam söylenmediyse sorulur; 'yalnız bu ay' sonraki ayı eski tutarda tutar; çift onay; Geri al eski çizelgeyi yazar; bordro maliyeti kartınki", async () => {
    const deniz = await hire("Deniz Kaya");
    const input = { kisi: "Deniz Kaya", netMaas: 32_000, kapsam: "yalniz_bu_ay" };
    // Sade istekte kullanıcı kapsamı söylemedi: model seçse de kart açılmaz, soru gelir (sade olmayan istekte kart kapsamı gösterir)
    const q = await open("personel_ucret_degistir", input, { turns: said("Tuzla Deniz Kaya maaş 32000") }).then(
      () => assert.fail("soru yerine kart"),
      (e: unknown) => (e instanceof QuestionError ? e.question : assert.fail(String(e))),
    );
    assert.deepEqual([q.field, q.text, q.options.map((o) => o.label)], ["kapsam", "Yeni ücret hangi aylarda geçerli?", ["Aralık 2026 ve sonraki her ay", "Yalnız Aralık 2026"]]);
    assert.doesNotMatch(JSON.stringify(q), /32[.,]?000|28[.,]?000/);

    const costBefore = await costIn("2026-12", deniz.id);
    const card = await open("personel_ucret_degistir", input, { turns: said("Deniz Kaya'nın maaşı yalnız bu ay 32.000 olsun") });
    assert.deepEqual(card.confirmAmounts, [{ label: "Yeni net maaş (aylık)", amount: 32_000 }]);
    const pay = card.lines.find((l) => l.label === "Net maaş (aylık)");
    assert.ok(pay?.personal && /^28\.000,00\s₺$/.test(pay.from ?? "") && /^32\.000,00\s₺$/.test(pay.to), JSON.stringify(card.lines));
    assert.ok(card.lines.some((l) => l.label === "Geçerli olduğu aylar" && l.to === "Yalnız Aralık 2026; Ocak 2027 ve sonrası eski tutarla"), JSON.stringify(card.lines));
    assert.doesNotMatch(modelSees(card), /32[.,]?000|28[.,]?000|₺|\d{1,3}\.\d{3}|\d{5,}/);
    assert.equal(card.money![0]?.label, "Yalnız Aralık 2026 bordro maliyeti (işveren)");

    assert.equal((await confirm.confirmOp(users.ali, card.id, undefined, ["28.000"])).status, "refused");
    assert.deepEqual(await versionsOf(deniz.id), []);
    const out = await confirm.confirmOp(users.ali, card.id, undefined, ["32000"]);
    assert.equal(out.status, "done", out.message);
    assert.equal(out.verify, undefined, "doğrulama tuttu");
    assert.match(out.message, /yalnız Aralık 2026 için değişti; Ocak 2027 ve sonrası eski tutarla kaldı/);
    // Taban ve Ocak'tan sonrası eski tutar: Aralık sürümü ve Ocak'ta eskiye dönüş
    assert.equal((await staffNamed("Deniz Kaya")).netSalary, 28_000);
    assert.deepEqual(await versionsOf(deniz.id), [["2026-12", 32_000, 0, 0], ["2027-01", 28_000, 0, 0]]);
    assert.deepEqual((await lastLog()).via, "asistan:iki-onay");
    // Para etkisi: bordronun Aralık maliyetindeki fark kartınki
    const costAfter = await costIn("2026-12", deniz.id);
    assert.ok(costAfter > costBefore, `${costAfter} > ${costBefore}`);
    assert.ok(Math.abs((card.money![0].delta ?? 0) - (costAfter - costBefore)) < 0.01, `${card.money![0].delta} ≠ ${costAfter - costBefore}`);

    // Geri al: çizelge eski hâline (sürüm yok)
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.deepEqual(await versionsOf(deniz.id), []);
    assert.equal(await costIn("2026-12", deniz.id), costBefore);
  });

  test("ücret: son çalıştığı ayda 'yalnız bu ay' da sonraki ayı eski tutarda tutar; son ay sonradan uzayınca sonraki ay eski tutarla", async () => {
    const sonay = await hire("Sonay Er", "tuzla", { endMonth: "2026-12" });
    const card = await open("personel_ucret_degistir", { kisi: "Sonay Er", netMaas: 35_000, kapsam: "yalniz_bu_ay" }, { turns: said("Sonay Er'in maaşı yalnız bu ay 35.000 olsun") });
    assert.ok(card.lines.some((l) => l.label === "Geçerli olduğu aylar" && l.to === "Yalnız Aralık 2026 (son çalıştığı ay)"), JSON.stringify(card.lines));
    const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
    assert.equal(out.status, "done", out.message);
    assert.equal(out.verify, undefined, "doğrulama tuttu");
    // Ocak'ın eski tutarı kayıtta: iletinin "Ocak 2027 ve sonrası eski tutarla kaldı"sı doğru
    assert.match(out.message, /yalnız Aralık 2026 için değişti; Ocak 2027 ve sonrası eski tutarla kaldı/);
    assert.deepEqual(await versionsOf(sonay.id), [["2026-12", 35_000, 0, 0], ["2027-01", 28_000, 0, 0]]);
    // Son ay sonradan uzadı (asistanın kartıyla): Ocak ve sonrası "yalnız Aralık" denen tutarı almaz
    const longer = await open("personel_bitis_ayi", { kisi: "Sonay Er", sonAy: "2027-02" });
    assert.equal((await confirm.confirmOp(users.ali, longer.id, undefined, retype(longer))).status, "done");
    const { staffPayOf } = await import("../src/server/assistant-ops/staff");
    const t = (await staffPayOf(sonay.id))!.timeline;
    assert.deepEqual(["2026-11", "2026-12", "2027-01", "2027-02"].map((m) => payAt(t, m).netSalary), [28_000, 35_000, 28_000, 28_000]);
    // Geri al (ücret kartı): bu arada son ay değişti ama çizelge kartın yazdığı; eski çizelge geri gelir
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.deepEqual(await versionsOf(sonay.id), []);
  });

  test("ay sınırı: ayın 1'inde gece yarısından sonra kartların 'bu ay'ı takvim ayı (Maaşlar ve eylemle aynı); geçen ay uyarılır", async () => {
    // 1 Aralık 2026 00:30 (İstanbul): iş günü hâlâ 30 Kasım, takvim ayı Aralık
    mock.timers.setTime(new Date("2026-12-01T00:30:00+03:00").getTime());
    try {
      const deniz = await hire("Gece Deniz");
      const pay = await open("personel_ucret_degistir", { kisi: "Gece Deniz", netMaas: 33_000, kapsam: "bu_aydan_itibaren" });
      assert.equal(pay.day, "Aralık 2026");
      assert.match(pay.title, /Aralık 2026 itibarıyla/);
      assert.ok(!pay.warnings.some((w) => /Geçen ayın ücreti/.test(w)), JSON.stringify(pay.warnings));
      assert.equal((await confirm.confirmOp(users.ali, pay.id, undefined, retype(pay))).status, "done");
      // Eylem kartın ayına yazar: bitmiş Kasım değişmez
      assert.deepEqual(await versionsOf(deniz.id), [["2026-12", 33_000, 0, 0]]);
      // Geçen ay açıkça istenirse kart geçmiş ayı söyler
      const late = await open("personel_ucret_degistir", { kisi: "Gece Deniz", netMaas: 30_000, kapsam: "yalniz_bu_ay", ay: "2026-11" });
      assert.ok(late.warnings.some((w) => /Geçen ayın ücreti değişiyor: Kasım 2026/.test(w)), JSON.stringify(late.warnings));
      await confirm.cancelOp(users.ali, late.id);
      // İşe giriş: başladığı ay verilmediyse Aralık; Kasım verilirse geçmiş ay uyarısı
      const hireCard = await open("personel_ise_giris", { kisi: "Gece Selin", tur: "tam_zamanli", netMaas: 30_000 });
      assert.ok(hireCard.lines.some((l) => l.label === "Başladığı ay" && l.to === "Aralık 2026"), JSON.stringify(hireCard.lines));
      assert.ok(!hireCard.warnings.some((w) => /geçmiş bir ay/.test(w)), JSON.stringify(hireCard.warnings));
      await confirm.cancelOp(users.ali, hireCard.id);
      const past = await open("personel_ise_giris", { kisi: "Gece Selin", tur: "tam_zamanli", netMaas: 30_000, baslangicAyi: "2026-11" });
      assert.ok(past.warnings.some((w) => /Başladığı ay geçmiş bir ay \(Kasım 2026\)/.test(w)), JSON.stringify(past.warnings));
      await confirm.cancelOp(users.ali, past.id);
      // Son ay: en erken geçen ay (Kasım), Ekim değil
      await assert.rejects(open("personel_bitis_ayi", { kisi: "Gece Deniz", sonAy: "2026-10" }), /en erken Kasım 2026/);
    } finally {
      mock.timers.setTime(new Date(NOW).getTime());
    }
  });

  test("ücret: 'bu aydan itibaren' sonraki aylara da geçer; bayat kart ve kapalı ay yazmaz; aralık dışı ay ve tür uyuşmazlığı kart açmaz", async () => {
    const ece = await hire("Ece Tan");
    const card = await open("personel_ucret_degistir", { kisi: "Ece Tan", netMaas: 33_000, ekOdeme: 2_000, kapsam: "bu_aydan_itibaren" });
    assert.deepEqual(card.confirmAmounts, [
      { label: "Yeni net maaş (aylık)", amount: 33_000 },
      { label: "Yeni ek ödeme (aylık)", amount: 2_000 },
    ]);
    // İki tutarın ikisi de doğru yazılmalı
    assert.equal((await confirm.confirmOp(users.ali, card.id, undefined, ["33.000"])).status, "refused");
    assert.equal((await confirm.confirmOp(users.ali, card.id, undefined, ["2.000", "33.000"])).status, "refused");
    // Arada ekrandan değişti: bayat kart yazmaz
    await db.update(s.staff).set({ netSalary: 29_000 }).where(eq(s.staff.id, ece.id));
    const stale = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
    assert.notEqual(stale.status, "done", stale.message);
    assert.match(stale.message, /ücreti bu arada değişti/);
    assert.deepEqual(await versionsOf(ece.id), []);

    const fresh = await open("personel_ucret_degistir", { kisi: "Ece Tan", netMaas: 33_000, kapsam: "bu_aydan_itibaren", ay: "2027-01" });
    const done = await confirm.confirmOp(users.ali, fresh.id, undefined, retype(fresh));
    assert.equal(done.status, "done", done.message);
    assert.deepEqual(await versionsOf(ece.id), [["2027-01", 33_000, 0, 0]]);
    const { staffPayOf } = await import("../src/server/assistant-ops/staff");
    const t = (await staffPayOf(ece.id))!.timeline;
    assert.deepEqual([payAt(t, "2026-12").netSalary, payAt(t, "2027-01").netSalary, payAt(t, "2027-06").netSalary], [29_000, 33_000, 33_000]);

    // Kapalı ay: geçen ayın ücreti değişmez, kart açılmaz; açıkken kurulan kart onayda yazmaz
    const late = await open("personel_ucret_degistir", { kisi: "Ece Tan", netMaas: 30_000, kapsam: "yalniz_bu_ay", ay: "2026-11" });
    await closeMonth("2026-11");
    try {
      await assert.rejects(open("personel_ucret_degistir", { kisi: "Ece Tan", netMaas: 30_000, kapsam: "yalniz_bu_ay", ay: "2026-11" }), /dönemi kapalı/);
      const out = await confirm.confirmOp(users.ali, late.id, undefined, retype(late));
      assert.notEqual(out.status, "done", out.message);
      assert.match(out.message, /dönemi kapalı/);
      assert.equal(payAt((await staffPayOf(ece.id))!.timeline, "2026-11").netSalary, 29_000);
    } finally {
      await reopen();
    }
    await assert.rejects(open("personel_ucret_degistir", { kisi: "Ece Tan", netMaas: 30_000, kapsam: "yalniz_bu_ay", ay: "2026-10" }), /en erken Kasım 2026/);
    await assert.rejects(open("personel_ucret_degistir", { kisi: "Ece Tan", gunlukUcret: 1_000, kapsam: "yalniz_bu_ay" }), /tam zamanlı çalışıyor/);
    await assert.rejects(open("personel_ucret_degistir", { kisi: "Ece Tan", netMaas: 33_000, kapsam: "bu_aydan_itibaren", ay: "2027-01" }), /zaten bu/);
    // Personel açamaz; çift onaysız açılmış (eski) kart onaylanmaz
    await assert.rejects(open("personel_ucret_degistir", { kisi: "Ece Tan", netMaas: 30_000, kapsam: "yalniz_bu_ay" }, { who: users.ayse }), ToolInputError);
    const old = await open("personel_ucret_degistir", { kisi: "Ece Tan", netMaas: 31_000, kapsam: "yalniz_bu_ay" });
    await db.execute(sql`update assistant_ops set preview = jsonb_set(preview, '{card}', (preview->'card') - 'confirmAmounts') where id = ${old.id}`);
    const refused = await confirm.confirmOp(users.ali, old.id, undefined, ["31.000"]);
    assert.equal(refused.status, "refused");
    assert.match(refused.message, /çift onaydan önce açılmış/);
    assert.equal((await opRow(old.id)).status, "pending");
  });

  test("ücret ve son ay: 'Tümü'de kişi adıyla bulunur; iki şubede aynı ad şubesiyle sorulur, seçenekte tutar yok", async () => {
    await hire("Oya Su", "marina", { netSalary: 41_237 });
    const card = await open("personel_ucret_degistir", { kisi: "oya su", netMaas: 42_000, kapsam: "bu_aydan_itibaren" }, { scope: ALL_BRANCHES });
    assert.equal(card.branch, "Marina");
    await confirm.cancelOp(users.ali, card.id);
    await hire("Oya Su", "tuzla", { netSalary: 52_348 });
    const q = await open("personel_bitis_ayi", { kisi: "Oya Su", sonAy: "2026-12" }, { scope: ALL_BRANCHES }).then(
      () => assert.fail("soru yerine kart"),
      (e: unknown) => (e instanceof QuestionError ? e.question : assert.fail(String(e))),
    );
    assert.equal(q.field, "kisi");
    assert.equal(q.options.length, 2);
    assert.ok(q.options.every((o) => /^Oya Su/.test(o.label)), JSON.stringify(q.options));
    assert.match(JSON.stringify(q.options), /Marina/);
    assert.match(JSON.stringify(q.options), /Tuzla/);
    assert.doesNotMatch(JSON.stringify(q), /41[.,]?237|52[.,]?348/);
    // Şube seçiliyken yalnız o şubenin kişisi
    const tuzla = await open("personel_bitis_ayi", { kisi: "Oya Su", sonAy: "2026-12" });
    assert.equal(tuzla.branch, "Tuzla");
    await confirm.cancelOp(users.ali, tuzla.id);
  });

  // ------------------------------------------------ Son çalıştığı ay

  test("son ay: çift onaysız (orta risk) yazılır, kişi silinmez; Geri al eski hâline; kaldırmak da kartla; aralık dışı ay kart açmaz", async () => {
    const umut = await hire("Umut Ay");
    const card = await open("personel_bitis_ayi", { kisi: "Umut Ay", sonAy: "2026-12" });
    assert.equal(card.confirmAmounts, undefined);
    assert.ok(card.lines.some((l) => l.label === "Son çalıştığı ay" && l.from === "Yok (çalışıyor)" && l.to === "Aralık 2026"), JSON.stringify(card.lines));
    assert.ok(card.lines.some((l) => l.label === "Maaş hesabı" && l.to === "Ocak 2027 ve sonrasında girmez"), JSON.stringify(card.lines));
    assert.equal(card.money![0]?.label, "Ocak 2027 ve sonrası bordro maliyeti (işveren, aylık)");
    assert.ok((card.money![0].delta ?? 0) < 0, JSON.stringify(card.money));
    assert.doesNotMatch(modelSees(card), /₺|\d{1,3}\.\d{3}|\d{5,}/);
    const out = await confirm.confirmOp(users.ali, card.id);
    assert.equal(out.status, "done", out.message);
    assert.equal(out.verify, undefined, "doğrulama tuttu");
    assert.deepEqual([(await staffNamed("Umut Ay")).endMonth, (await staffNamed("Umut Ay")).id], ["2026-12", umut.id]);
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.equal((await staffNamed("Umut Ay")).endMonth, null);
    // Son ay başlangıçtan önce ya da geçen aydan önce olamaz; aynı ay değişiklik değil
    await assert.rejects(open("personel_bitis_ayi", { kisi: "Umut Ay", sonAy: "2026-10" }), /en erken Kasım 2026/);
    await db.update(s.staff).set({ endMonth: "2027-02" }).where(eq(s.staff.id, umut.id));
    await assert.rejects(open("personel_bitis_ayi", { kisi: "Umut Ay", sonAy: "2027-02" }), /zaten Şubat 2027/);
    const back = await open("personel_bitis_ayi", { kisi: "Umut Ay", sonAy: null });
    assert.ok(back.lines.some((l) => l.label === "Maaş hesabı" && l.to === "Mart 2027 ve sonrasında yeniden girer"), JSON.stringify(back.lines));
    assert.equal((await confirm.confirmOp(users.ali, back.id)).status, "done");
    assert.equal((await staffNamed("Umut Ay")).endMonth, null);
  });

  // ------------------------------------------------ Reçete satırı önerisi

  test("reçete önerisi: reçete değişmez, Onaylar'a bekleyen öneri düşer; bekleyen varken ikinci kart açılmaz; Geri al öneriyi çeker", async () => {
    const [cat] = await db.insert(s.categories).values({ name: "Öneri Kahveleri" }).returning();
    const [milk] = await db.insert(s.ingredients).values({ name: "Öneri Sütü", category: "Süt", packageDesc: "1 L", packagePrice: 50, packageSize: 1000, unit: "ml", countUnit: "LT", countGroup: "SÜT", priceSource: "manual", sortOrder: 1 }).returning();
    const [cocoa] = await db.insert(s.ingredients).values({ name: "Öneri Kakaosu", category: "Kuru", packageDesc: "1 kg", packagePrice: 400, packageSize: 1000, unit: "gr", countUnit: "KG", countGroup: "KURU", priceSource: "manual", sortOrder: 2 }).returning();
    const [mocha] = await db.insert(s.products).values({ categoryId: cat.id, name: "Öneri Mocha", size: "Tek", price: 150 }).returning();
    await db.insert(s.recipeItems).values({ productId: mocha.id, ingredientId: milk.id, qty: 200 });
    const card = await open("recete_degisikligi_oner", { urun: "öneri mocha", hammadde: "Öneri Kakaosu", miktar: 15, aciklama: "Kakao eklensin" });
    assert.equal(card.confirmAmounts, undefined, "orta risk: çift onay yok");
    assert.ok(card.lines.some((l) => l.label === "Öneri Kakaosu" && /15/.test(l.to)), JSON.stringify(card.lines));
    assert.equal(card.money![0]?.label, "Birim maliyet (adet başına, onaylanırsa)");
    assert.ok((card.money![0].delta ?? 0) > 0, JSON.stringify(card.money));
    const out = await confirm.confirmOp(users.ali, card.id);
    assert.equal(out.status, "done", out.message);
    assert.equal(out.verify, undefined, "doğrulama tuttu");
    assert.ok(out.undoUntil);
    // Reçete aynı: öneri bekliyor
    assert.deepEqual((await db.select().from(s.recipeItems).where(eq(s.recipeItems.productId, mocha.id))).map((r) => [r.ingredientId, r.qty]), [[milk.id, 200]]);
    const [req] = await db.select().from(s.recipeChangeRequests).where(and(eq(s.recipeChangeRequests.productId, mocha.id), eq(s.recipeChangeRequests.status, "pending")));
    assert.ok(req, "bekleyen öneri");
    assert.deepEqual(req.after.items.map((i) => [i.ingredientId, i.qty]).sort(), [[milk.id, 200], [cocoa.id, 15]].sort());
    assert.equal(req.message, "Kakao eklensin");
    assert.equal(req.requestedBy, users.ali.id);
    // Bekleyen öneri varken yenisi kart açmaz (Onaylar'da güncellenir)
    await assert.rejects(open("recete_degisikligi_oner", { urun: "Öneri Mocha", hammadde: "Öneri Sütü", miktar: 180 }), /bekleyen/);
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.equal((await db.select().from(s.recipeChangeRequests).where(eq(s.recipeChangeRequests.id, req.id)))[0].status, "withdrawn");
    // Değişmeyen miktar kart açmaz
    await assert.rejects(open("recete_degisikligi_oner", { urun: "Öneri Mocha", hammadde: "Öneri Sütü", miktar: 200 }), /zaten/);

    // Para etkisi motorun kendi hesabı: öneri Onaylar'da onaylanınca ürünün birim maliyeti kartın dediği kadar değişir
    const { loadModel } = await import("../src/server/data/dataset");
    const { reviewRecipeChange } = await import("../src/server/actions/recipe-requests");
    const costOf = async () => (await loadModel()).products.find((x) => x.product.id === mocha.id)!.cost;
    const was = await costOf();
    const second = await open("recete_degisikligi_oner", { urun: "Öneri Mocha", hammadde: "Öneri Kakaosu", miktar: 15 });
    assert.deepEqual(second.money, card.money);
    assert.equal((await confirm.confirmOp(users.ali, second.id)).status, "done");
    const [pending] = await db.select().from(s.recipeChangeRequests).where(and(eq(s.recipeChangeRequests.productId, mocha.id), eq(s.recipeChangeRequests.status, "pending")));
    const review = await reviewRecipeChange({ id: pending.id, seenVersion: pending.version, decision: "approve" });
    assert.equal(review.ok, true, JSON.stringify(review));
    assert.ok(Math.abs((await costOf()) - was - (second.money![0].delta ?? 0)) < 0.005, `${(await costOf()) - was} ≠ ${second.money![0].delta}`);
    // Onaylanmış öneri kartla geri çekilmez
    const late = await confirm.undoOp(users.ali, second.id);
    assert.notEqual(late.status, "undone", late.message);
    assert.match(late.message, /beklemede değil/);
  });
});
