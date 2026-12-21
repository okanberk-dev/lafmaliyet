// Asistanın kalıcı izni ve hafızası gerçek Postgres'te (Asistan 2, AS1-8; docs/ASISTAN-ISLEMLER.md § 1.21,
// docs/planlar/asistan-2.md § 4.9–4.10). Sabah işinin adımı (runStandingPermissions) izni verenin adına, ÇEREZSİZ çalışır:
// oturum gerçek src/server/auth/dal.ts'ten okunur (çerez kutusu boş), Next'in refresh()'i rota işleyicisindeki gibi fırlatır.
// Gösterilenler: izin yokken hiçbir şey yazılmaz; sınır içinde kart yoluyla uygulanır (asıl eylem, işlem geçmişinde "kalıcı
// izin #N", Geri al 24 saat, zil); kayıt ya da para sınırı aşılınca yalnız kart bırakılır (24 saat, sahibi onaylar); 90 gün
// (satırda daha uzun yazılmış olsa da) dolunca, izni veren pasifleşince ya da yöneticiliği düşünce izin kapanır; yüksek
// riskli ve stok defterine yazan sözleşmeye izin verilmez (eylem reddeder, satıra elle yazılmışsa koşucu kapatır); kapalı ay
// denetimi ve rol kapısı ASIL EYLEMDEN geçer (kuru çalıştırmadan sonra kapanan ay ve düşen rol yazımı durdurur); aynı gün iki
// kez çalışmaz; acil kapatma; hafızanın kaydı. İnceleme düzeltmeleri: vardiya kopyası elle yazılmış hücreyi ezmez (yalnız boş
// hücreler; sohbetin kartı değişmedi), şubesi pasife alınan izin kapanır, önizlemenin modele yazılmış sorusu zile gitmez,
// süre yetmeyince başlanamayan izin ve yarıda kesilen çalıştırma iz bırakır. Claude'a istek gitmez (model çağrılmaz).
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_asistan_kalici_izin_<pid>)
// açar, migration'ları uygular, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/lm_test npm run test:db -- tests/asistan-kalici-izin-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, mock, test } from "node:test";

import { desc, eq, gte, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { HIGH_RISK_REFUSAL, STANDING_CARD_MS, type StandingGrant, type StandingRun } from "../src/lib/assistant/kalici-izin";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_kalici_izin_${process.pid}`;
/** 21 Aralık 2026 Pazartesi, sabah işi (08:00 İstanbul) */
const NOW = "2026-12-21T08:00:00+03:00";
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Bu hafta (kaynak) ve gelecek hafta (hedef) */
const SRC = (i: number) => `2026-12-${String(21 + i).padStart(2, "0")}`;
const DST = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];

/** Tarayıcının çerez kutusu: dal.ts cookies() ile bunu okur ve yazar */
class Jar {
  values = new Map<string, string>();
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }
  set(name: string, value: string, opts: { maxAge?: number } = {}) {
    if (opts.maxAge === 0 || value === "") this.values.delete(name);
    else this.values.set(name, value);
  }
  getAll() {
    return [...this.values].map(([name, value]) => ({ name, value }));
  }
  has(name: string) {
    return this.values.has(name);
  }
}

type Key = "ali" | "veli" | "mehmet" | "ayse";

describe("asistanın kalıcı izni ve hafızası: veritabanında", { skip: !SERVER_URL && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let url: URL;
  let db: import("../src/server/db").DB;
  let runner: typeof import("../src/server/kalici-izin");
  let kayit: typeof import("../src/server/kalici-izin-kayit");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  let bell: typeof import("../src/server/bell/asistan-izni");
  let hafiza: typeof import("../src/server/asistan-hafiza");
  let actions: typeof import("../src/server/actions/asistan-izinleri");
  let plan: typeof import("../src/server/assistant-ops/plan");
  let dal: typeof import("../src/server/auth/dal");
  let jar = new Jar();
  /** Sabah işinin rota işleyicisi: Next'in refresh()'i sunucu eylemi dışında fırlatır */
  let cron = false;
  const ids = {} as Record<Key, number>;

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "asistan-kalici-izin-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    delete process.env.ASISTAN_KAPALI;
    delete process.env.ADMIN_2FA_REQUIRED;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/headers", { cookies: async () => jar, headers: async () => new Headers() });
    stub("next/navigation", {
      redirect: (to: string) => {
        throw Object.assign(new Error("NEXT_REDIRECT"), { to, digest: `NEXT_REDIRECT;replace;${to};307;` });
      },
      unstable_rethrow: (e: unknown) => {
        if ((e as Error)?.message === "NEXT_REDIRECT") throw e;
      },
    });
    stub("next/cache", {
      ...require("next/cache"),
      refresh: () => {
        if (cron) throw new Error("refresh() yalnız sunucu eyleminde çağrılır");
      },
      revalidatePath: () => {},
      revalidateTag: () => {},
      cacheTag: () => {},
      cacheLife: () => {},
    });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    const base: Record<Key, { name: string; role: "admin" | "manager" | "staff"; branchId: string | null }> = {
      ali: { name: "Ali Yönetici", role: "admin", branchId: null },
      veli: { name: "Veli Yönetici", role: "admin", branchId: null },
      mehmet: { name: "Mehmet Müdür", role: "manager", branchId: "tuzla" },
      ayse: { name: "Ayşe", role: "staff", branchId: "tuzla" },
    };
    for (const k of Object.keys(base) as Key[]) {
      const [u] = await db.insert(s.users).values({ email: `${k}@test.local`, passwordHash: "x", ...base[k] }).returning({ id: s.users.id });
      ids[k] = u.id;
    }
    // Zeynep Vardiya'ya bağlı part-time (günlük 1.500 ₺): kopyalanan bir çalışma günü vardiyanın para etkisi
    await db.insert(s.staff).values({ branchId: "tuzla", name: "Zeynep", kind: "part_time", dailyWage: 1500, personRef: "n:zeynep", startMonth: "2026-01" });
    dal = await import("../src/server/auth/dal");
    runner = await import("../src/server/kalici-izin");
    kayit = await import("../src/server/kalici-izin-kayit");
    confirm = await import("../src/server/assistant-ops/confirm");
    bell = await import("../src/server/bell/asistan-izni");
    hafiza = await import("../src/server/asistan-hafiza");
    actions = await import("../src/server/actions/asistan-izinleri");
    plan = await import("../src/server/assistant-ops/plan");
  });

  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    mock.timers.setTime(new Date(NOW).getTime());
    cron = false;
    jar = new Jar();
    delete process.env.ASISTAN_KAPALI;
    await db.execute(sql`delete from assistant_standing`);
    await db.execute(sql`delete from assistant_ops`);
    await db.execute(sql`delete from activity_log`);
    await db.execute(sql`delete from shifts`);
    await db.execute(sql`delete from integration_state where key = 'donem.kapali'`);
    await db.update(s.users).set({ role: "admin", active: true, branchId: null }).where(eq(s.users.id, ids.ali));
    // Bu hafta (kaynak): Ayşe pazartesi, Zeynep salı
    await db.insert(s.shifts).values([
      { branchId: "tuzla", date: SRC(0), personRef: `u:${ids.ayse}`, userId: ids.ayse, personName: "Ayşe", kind: "work", startMin: 540, endMin: 1080, updatedByName: "Ali" },
      { branchId: "tuzla", date: SRC(1), personRef: "n:zeynep", userId: null, personName: "Zeynep", kind: "work", startMin: 600, endMin: 1080, updatedByName: "Ali" },
    ]);
  });

  // ------------------------------------------------ yardımcılar

  const userRow = async (k: Key) => (await db.select().from(s.users).where(eq(s.users.id, ids[k])))[0];
  /** Bu tarayıcıda (yeni çerez kutusu) oturum: Ayarlar'ın eylemleri ve kartın düğmeleri */
  const signIn = async (k: Key) => {
    jar = new Jar();
    await dal.startSession(await userRow(k));
  };
  const opUser = (k: Key) => ({ id: ids[k], name: k === "ali" ? "Ali Yönetici" : "Veli Yönetici", role: "admin" as const });
  const grant = (o: Partial<StandingGrant> = {}): StandingGrant => ({
    tool: "vardiya_hafta_kopyala",
    template: { hedef: "gelecek_hafta" },
    branch: "tuzla",
    weekdays: [1],
    maxRecords: 5,
    maxMoney: 2000,
    days: 30,
    ...o,
  });
  /** Sabah işinin adımı: çerez yok, refresh() fırlatır */
  async function morning(now = new Date()) {
    jar = new Jar();
    cron = true;
    try {
      return await runner.runStandingPermissions(now);
    } finally {
      cron = false;
    }
  }
  const standing = async (id: number) => (await db.select().from(s.assistantStanding).where(eq(s.assistantStanding.id, id)))[0];
  const lastRun = async (id: number) => (await standing(id)).lastRun as StandingRun | null;
  const target = async () =>
    (await db.select().from(s.shifts).where(gte(s.shifts.date, DST[0])))
      .map((r) => [r.personRef, r.date, r.kind, r.startMin, r.endMin] as const)
      .sort((a, b) => a[1].localeCompare(b[1]));
  const counts = async () => {
    const [r] = (await db.execute(
      sql`select (select count(*) from shifts)::int as shifts, (select count(*) from assistant_ops)::int as ops, (select count(*) from activity_log)::int as logs, (select count(*) from staff)::int as staff`,
    )) as unknown as { shifts: number; ops: number; logs: number; staff: number }[];
    return r;
  };
  const opRow = async (id: string) => (await db.select().from(s.assistantOps).where(eq(s.assistantOps.id, id)))[0];
  /** Gelecek haftaya kopyalanan iki hücre */
  const expected = () => [
    [`u:${ids.ayse}`, DST[0], "work", 540, 1080],
    ["n:zeynep", DST[1], "work", 600, 1080],
  ];

  // ------------------------------------------------ varsayılan: hiç izin yok

  test("izin yokken hiçbir şey yazılmaz: tablo boş başlar, sabah işi hiçbir eylemi çağırmaz; kapalı izin de çalışmaz", async () => {
    assert.equal((await db.select().from(s.assistantStanding)).length, 0, "izin tablosu boş başlar (göç satır eklemez)");
    const before = await counts();
    assert.deepEqual(await morning(), { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 0, skipped: 0 });
    assert.deepEqual(await counts(), before);
    assert.deepEqual(await bell.standingBell({ id: ids.ali, role: "admin" }), []);
    // Kapatılmış izin de çalışmaz
    const row = await kayit.createStanding(ids.ali, grant());
    await kayit.closeStanding(row.id, "Kapatıldı", ids.ali);
    assert.deepEqual(await morning(), { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 0, skipped: 0 });
    assert.deepEqual(await counts(), before);
    assert.equal((await standing(row.id)).lastRunDay, null);
    // Haftanın günü seçili değilse de
    await kayit.createStanding(ids.ali, grant({ weekdays: [2, 3] }));
    assert.equal((await morning()).ran, 0);
    assert.deepEqual(await counts(), before);
  });

  // ------------------------------------------------ sınır içinde

  test("sınır içinde: kuru çalıştırma, asıl eylemle yazım (izni verenin adına, çerezsiz), 'kalıcı izin #N', zil, Geri al 24 saat; aynı gün bir kez", async () => {
    const row = await kayit.createStanding(ids.ali, grant());
    const r = await morning();
    assert.deepEqual(r, { ran: 1, applied: 1, cards: 0, idle: 0, failed: 0, closed: 0, skipped: 0 });
    assert.deepEqual(await target(), expected(), "Ayşe pazartesi, Zeynep salı gelecek haftaya kopyalandı");
    const run = (await lastRun(row.id))!;
    assert.equal(run.status, "yapildi", run.message);
    assert.equal(run.day, "2026-12-21");
    const op = await opRow(run.opId!);
    assert.equal(op.status, "done");
    assert.equal(op.standingId, row.id);
    assert.equal(op.userId, ids.ali);
    assert.equal(op.tool, "vardiya_hafta_kopyala");
    // İşlem geçmişi: izni verenin adına, aracı kalıcı izin
    const logs = await db.select().from(s.activityLog).orderBy(desc(s.activityLog.id));
    const shiftLog = logs.find((l) => /Vardiya planı/.test(l.action));
    assert.ok(shiftLog, JSON.stringify(logs.map((l) => l.action)));
    assert.equal(shiftLog.userId, ids.ali);
    assert.equal(shiftLog.via, `asistan:izin:${row.id}`);
    // Zil: yapıldı (Geri al Ayarlar'da)
    const rows = await bell.standingBell({ id: ids.ali, role: "admin" });
    assert.equal(rows.length, 1);
    assert.match(rows[0].title, /^Asistan yaptı: /);
    assert.equal(rows[0].href, "/panel/ayarlar#asistan-izinleri");
    assert.deepEqual(await bell.standingBell({ id: ids.veli, role: "admin" }), [], "yalnız izni verenin zili");
    // Aynı gün ikinci sabah işi hiçbir şey yapmaz
    const before = await counts();
    assert.equal((await morning()).ran, 0);
    assert.deepEqual(await counts(), before);
    // Kartın sohbete düşen hâli: yalnız sahibine
    const card = await runner.standingCardFor({ id: ids.ali, name: "Ali Yönetici" }, row.id);
    assert.ok(card.ok, JSON.stringify(card));
    assert.equal(card.ok && card.state.status, "done");
    assert.equal(card.ok && card.state.card.izin, row.id);
    assert.equal(card.ok && card.state.undoUntil, new Date(op.doneAt!.getTime() + STANDING_CARD_MS).toISOString(), "Geri al 24 saat");
    assert.equal((await runner.standingCardFor({ id: ids.veli, name: "Veli" }, row.id)).ok, false);
    // Geri al: 25 saat sonra olmaz, 2 saat sonra olur (sahibi oturumuyla, kartın düğmesi)
    await signIn("ali");
    const late = await confirm.undoOp(opUser("ali"), run.opId!, new Date(Date.now() + 25 * HOUR));
    assert.notEqual(late.status, "undone", late.message);
    assert.deepEqual(await target(), expected());
    mock.timers.setTime(Date.now() + 2 * HOUR);
    const undo = await confirm.undoOp(opUser("ali"), run.opId!);
    assert.equal(undo.status, "undone", undo.message);
    assert.deepEqual(await target(), []);
    assert.deepEqual(await bell.standingBell({ id: ids.ali, role: "admin" }), [], "geri alınan iş zilden düşer");
  });

  // ------------------------------------------------ sınır aşımı

  test("kayıt sınırı aşılınca yalnız kart: hiçbir vardiya yazılmaz; kart 24 saat bekler, sahibi onaylarsa yazılır", async () => {
    const row = await kayit.createStanding(ids.ali, grant({ maxRecords: 1 }));
    const before = await counts();
    assert.deepEqual(await morning(), { ran: 1, applied: 0, cards: 1, idle: 0, failed: 0, closed: 0, skipped: 0 });
    assert.deepEqual(await target(), [], "sınır aşıldı: yazılmadı");
    const run = (await lastRun(row.id))!;
    assert.equal(run.status, "kart");
    assert.match(run.message, /2 kayıt değişecekti, izninizin sınırı 1: yazılmadı, kart onayınızı bekliyor/);
    const op = await opRow(run.opId!);
    assert.equal(op.status, "pending");
    assert.equal(op.standingId, row.id);
    assert.equal(op.expiresAt.getTime(), new Date(NOW).getTime() + STANDING_CARD_MS, "kart 24 saat");
    // Yazılan yalnız bekleyen plan satırı; vardiya ve işlem geçmişi aynı
    const after1 = await counts();
    assert.deepEqual({ ...after1, ops: after1.ops - 1 }, before);
    const rows = await bell.standingBell({ id: ids.ali, role: "admin" });
    assert.equal(rows.length, 1);
    assert.match(rows[0].title, /^Asistan onayınızı bekliyor: /);
    // Ayarlar'daki "Kartı aç": bekleyen kart, kalıcı izin etiketiyle
    await signIn("ali");
    const opened = await actions.kaliciIzinKartiniAc(row.id);
    assert.ok(opened.ok && opened.data.state.status === "pending" && opened.data.state.card.izin === row.id, JSON.stringify(opened));
    // Sahibi 3 saat sonra onaylar (olağan kart 10 dakikada düşerdi)
    mock.timers.setTime(Date.now() + 3 * HOUR);
    const out = await confirm.confirmOp(opUser("ali"), run.opId!);
    assert.equal(out.status, "done", out.message);
    assert.deepEqual(await target(), expected());
    assert.deepEqual(await bell.standingBell({ id: ids.ali, role: "admin" }), [], "onaylanan kart zilden düşer");
  });

  test("para sınırı aşılınca yalnız kart; süresi dolan kart hiçbir şey yazmaz", async () => {
    const row = await kayit.createStanding(ids.ali, grant({ maxRecords: 50, maxMoney: 1000 }));
    assert.deepEqual(await morning(), { ran: 1, applied: 0, cards: 1, idle: 0, failed: 0, closed: 0, skipped: 0 });
    const run = (await lastRun(row.id))!;
    assert.equal(run.status, "kart");
    assert.match(run.message, /^Para etkisi .*1\.500.*izninizin sınırı .*1\.000.*: yazılmadı, kart onayınızı bekliyor\.$/);
    assert.deepEqual(await target(), []);
    // 25 saat sonra kart düşer, yazmaz
    mock.timers.setTime(Date.now() + 25 * HOUR);
    const out = await confirm.confirmOp(opUser("ali"), run.opId!);
    assert.equal(out.status, "expired", out.message);
    assert.match(out.message, /24 saat/);
    assert.deepEqual(await target(), []);
  });

  // ------------------------------------------------ kapanış

  test("90 gün: süresi dolan izin kapanır; satırda 90 günden uzun yazılmış olsa da", async () => {
    const created = new Date(new Date(NOW).getTime() - 91 * DAY);
    const [a] = await db
      .insert(s.assistantStanding)
      .values({ userId: ids.ali, tool: "vardiya_hafta_kopyala", template: { hedef: "gelecek_hafta" }, branch: "tuzla", weekdays: [1], maxRecords: 5, maxMoney: 2000, createdAt: created, expiresAt: new Date(created.getTime() + 90 * DAY) })
      .returning();
    const [b] = await db
      .insert(s.assistantStanding)
      .values({ userId: ids.ali, tool: "vardiya_hafta_kopyala", template: { hedef: "gelecek_hafta" }, branch: "tuzla", weekdays: [1], maxRecords: 5, maxMoney: 2000, createdAt: created, expiresAt: new Date(created.getTime() + 400 * DAY) })
      .returning();
    const before = await counts();
    assert.deepEqual(await morning(), { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 2, skipped: 0 });
    assert.deepEqual(await counts(), before, "kapanan izin hiçbir şey yazmaz");
    for (const r of [a, b]) {
      const row = await standing(r.id);
      assert.equal(row.active, false);
      assert.equal(row.closeReason, "Süresi doldu");
      assert.equal((row.lastRun as StandingRun).status, "kapandi");
    }
    const rows = await bell.standingBell({ id: ids.ali, role: "admin" });
    assert.equal(rows.length, 2);
    assert.ok(rows.every((x) => /^Kalıcı izin kapandı: /.test(x.title)));
    // Verilişte en çok 90 gün
    await signIn("ali");
    const r = await actions.kaliciIzinVer({ ...grant(), days: 91 });
    assert.deepEqual(r, { ok: false, error: "Kalıcı izin en çok 90 gün geçerli olur." });
    const ok = await actions.kaliciIzinVer({ ...grant(), days: 90 });
    assert.ok(ok.ok, JSON.stringify(ok));
    const row = await standing(ok.ok ? ok.data.id : 0);
    assert.equal(row.expiresAt.getTime() - row.createdAt.getTime(), 90 * DAY);
  });

  test("izni veren pasifleşir ya da yöneticiliği düşerse izin kapanır, hiçbir şey yazılmaz", async () => {
    const before = await counts();
    const passive = await kayit.createStanding(ids.ali, grant());
    await db.update(s.users).set({ active: false }).where(eq(s.users.id, ids.ali));
    assert.equal((await morning()).closed, 1);
    assert.equal((await standing(passive.id)).closeReason, "İzni veren hesap pasif");
    await db.update(s.users).set({ active: true, role: "manager", branchId: "tuzla" }).where(eq(s.users.id, ids.ali));
    const demoted = await kayit.createStanding(ids.ali, grant());
    assert.equal((await morning(new Date(Date.now() + 7 * DAY))).closed, 1);
    assert.equal((await standing(demoted.id)).closeReason, "İzni verenin rolü değişti (artık yönetici değil)");
    assert.deepEqual(await target(), []);
    const after1 = await counts();
    assert.equal(after1.shifts, before.shifts);
    assert.equal(after1.ops, 0);
  });

  // ------------------------------------------------ verilmeyen izinler

  test("yüksek riskli ve stok defterine yazan sözleşmeye izin verilmez; satıra elle yazılmışsa koşucu kapatır; yalnız yönetici verir", async () => {
    await signIn("ali");
    for (const tool of ["fatura_odendi", "tedarikci_odemesi_ekle", "personel_ucret_degistir"]) {
      const r = await actions.kaliciIzinVer({ ...grant(), tool, template: {} });
      assert.deepEqual(r, { ok: false, error: HIGH_RISK_REFUSAL }, tool);
    }
    for (const tool of ["sayim_miktari", "mal_girisi_ekle", "kasadan_cikan_ekle"]) {
      const r = await actions.kaliciIzinVer({ ...grant(), tool, template: {} });
      assert.equal(r.ok, false, tool);
    }
    assert.equal((await db.select().from(s.assistantStanding)).length, 0, "hiçbir izin yazılmadı");
    // Müdür ve personel izin veremez (yönetici kapısı)
    await signIn("mehmet");
    await assert.rejects(actions.kaliciIzinVer(grant()), /NEXT_REDIRECT/);
    // Veritabanına elle yazılmış yüksek riskli ya da stok izni çalışmaz, kapanır
    const before = await counts();
    for (const tool of ["fatura_odendi", "sayim_miktari"]) {
      await db.insert(s.assistantStanding).values({ userId: ids.ali, tool, template: {}, branch: "tuzla", weekdays: [1], maxRecords: 50, maxMoney: 1e9, expiresAt: new Date(Date.now() + 30 * DAY) });
    }
    assert.deepEqual(await morning(), { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 2, skipped: 0 });
    assert.deepEqual(await counts(), before);
    assert.ok((await db.select().from(s.assistantStanding)).every((r) => !r.active && r.closeReason === "İzin artık geçerli değil"));
  });

  // ------------------------------------------------ asıl eylemin denetimleri

  test("kapalı ay asıl eylemden geçer: kuru çalıştırmadan sonra kapanan ay yazımı durdurur (eylemin kendi kilidi)", async () => {
    const row = await kayit.createStanding(ids.ali, grant());
    // Dönem kapanışı kilidi başka bir bağlantıda: eylem kendi işleminde bu kilidi bekler
    const other = postgres(url.href, { max: 1, onnotice: () => {} });
    let result: Promise<Awaited<ReturnType<typeof morning>>> | null = null;
    try {
      await other.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtext('donem.kapali'))`;
        result = morning();
        // Eylem kilide takılana dek bekle (kuru çalıştırma ve bayatlık denetimi kilitsiz okur, geçti)
        for (let i = 0; ; i++) {
          const [w] = await tx`select count(*)::int as n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock' and wait_event = 'advisory'`;
          if (w.n > 0) break;
          if (i > 400) throw new Error("eylem dönem kilidine hiç gelmedi");
          await new Promise((r) => setTimeout(r, 25));
        }
        // Kilit bekleyen yazım varken ay kapanır
        await tx`insert into integration_state (key, value) values ('donem.kapali', ${tx.json({ months: { "2026-12": { at: new Date().toISOString(), by: "Veli" } } })})`;
      });
      const r = await result!;
      assert.deepEqual(r, { ran: 1, applied: 0, cards: 0, idle: 0, failed: 1, closed: 0, skipped: 0 });
    } finally {
      await other.end();
    }
    const run = (await lastRun(row.id))!;
    assert.equal(run.status, "yapilamadi");
    assert.match(run.message, /dönemi kapalı/);
    assert.doesNotMatch(run.message, /Değer değişti/, "ret bayatlık denetiminden değil, eylemin kendisinden");
    assert.ok(run.opId, "kart açılmıştı (kuru çalıştırma geçti)");
    assert.equal((await opRow(run.opId)).status, "failed");
    assert.deepEqual(await target(), [], "kapalı aya hiçbir şey yazılmadı");
    assert.equal((await db.select().from(s.activityLog).where(eq(s.activityLog.via, `asistan:izin:${row.id}`))).length, 0);
    // Ay kapalıyken ertesi hafta: kuru çalıştırma kart bile açmaz
    const next = await kayit.createStanding(ids.ali, grant({ weekdays: [1] }));
    await morning(new Date(Date.now() + 7 * DAY));
    const run2 = (await lastRun(next.id))!;
    assert.equal(run2.status, "yapilamadi");
    assert.equal(run2.opId, undefined);
  });

  test("rol asıl eylemden geçer: kuru çalıştırmadan sonra rolü düşen kişinin işi eylemin kapısında durur", async () => {
    const row = await kayit.createStanding(ids.ali, grant());
    // Plan onaya alındığı an (kuru çalıştırmadan sonra, eylemden önce) kişi personele düşer
    await db.execute(sql.raw(`create function test_rol() returns trigger language plpgsql as $$ begin if new.status = 'running' then update users set role = 'staff', branch_id = 'tuzla' where id = ${ids.ali}; end if; return new; end $$`));
    await db.execute(sql`create trigger test_rol after update on assistant_ops for each row execute function test_rol()`);
    try {
      const r = await morning();
      assert.equal(r.applied, 0);
      assert.equal(r.failed, 1);
    } finally {
      await db.execute(sql`drop trigger test_rol on assistant_ops`);
      await db.execute(sql`drop function test_rol()`);
    }
    const run = (await lastRun(row.id))!;
    assert.equal(run.status, "yapilamadi");
    assert.equal(run.message, runner.GATE_REFUSED);
    assert.deepEqual(await target(), [], "yetkisi düşen kişinin adına hiçbir şey yazılmadı");
  });

  // ------------------------------------------------ Ayarlar ve acil kapatma

  test("Ayarlar: izin verilir, her yönetici tek dokunuşla kapatır (işlem geçmişine yazılır); en çok 10 açık izin", async () => {
    await signIn("ali");
    const r = await actions.kaliciIzinVer(grant());
    assert.ok(r.ok, JSON.stringify(r));
    const id = r.ok ? r.data.id : 0;
    assert.equal((await standing(id)).userId, ids.ali);
    // Başka yönetici kapatır
    await signIn("veli");
    assert.deepEqual(await actions.kaliciIzniKapat(id), { ok: true, data: { closed: true } });
    assert.deepEqual(await actions.kaliciIzniKapat(id), { ok: true, data: { closed: false } }, "ikinci dokunuş bir şey yapmaz");
    const row = await standing(id);
    assert.equal(row.active, false);
    assert.equal(row.closedBy, ids.veli);
    const logs = (await db.select().from(s.activityLog)).map((l) => l.action);
    assert.ok(logs.includes("Asistana kalıcı izin verildi") && logs.includes("Asistanın kalıcı izni kapatıldı"), JSON.stringify(logs));
    // Kapanan izin çalışmaz
    assert.equal((await morning()).ran, 0);
    // Sınır: aynı yöneticinin en çok 10 açık izni
    await signIn("ali");
    for (let i = 0; i < 10; i++) assert.ok((await actions.kaliciIzinVer(grant())).ok, String(i));
    const over = await actions.kaliciIzinVer(grant());
    assert.equal(over.ok, false);
    assert.match(over.ok ? "" : over.error, /En çok 10/);
    // Liste: açıklar önce
    const list = await kayit.standingViews(await kayit.listStanding(), () => true);
    assert.equal(list.filter((v) => v.active).length, 10);
    assert.equal(list.at(-1)?.active, false);
    assert.equal(list[0].owner, "Ali Yönetici");
    assert.equal(list[0].branch, "Tuzla");
  });

  test("acil kapatma (ASISTAN_KAPALI=1): hiçbir izin çalışmaz ve kapanmaz", async () => {
    const row = await kayit.createStanding(ids.ali, grant());
    process.env.ASISTAN_KAPALI = "1";
    try {
      const before = await counts();
      assert.deepEqual(await morning(), { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 0, skipped: 0 });
      assert.deepEqual(await counts(), before);
      assert.equal((await standing(row.id)).lastRunDay, null);
    } finally {
      delete process.env.ASISTAN_KAPALI;
    }
    assert.equal((await morning()).applied, 1, "kapatma kalkınca aynı gün çalışır");
  });

  test("değişiklik yoksa hiçbir şey yazılmaz ve zil sessiz", async () => {
    const row = await kayit.createStanding(ids.ali, grant());
    assert.equal((await morning()).applied, 1);
    // Ertesi pazartesi: kaynak hafta (28 Aralık) zaten bu haftanın kopyası; hedef hafta boş → kopyalanır. Önce hedefi doldur
    const later = new Date(Date.now() + 7 * DAY);
    mock.timers.setTime(later.getTime());
    await db.insert(s.shifts).values(expected().map(([ref, d, kind, a, b]) => ({ branchId: "tuzla", date: addDays7(d as string), personRef: ref as string, userId: ref === `u:${ids.ayse}` ? ids.ayse : null, personName: ref === "n:zeynep" ? "Zeynep" : "Ayşe", kind: kind as "work", startMin: a as number, endMin: b as number, updatedByName: "Ali" })));
    const before = await counts();
    assert.deepEqual(await morning(later), { ran: 1, applied: 0, cards: 0, idle: 1, failed: 0, closed: 0, skipped: 0 });
    assert.deepEqual(await counts(), before);
    assert.equal((await lastRun(row.id))!.status, "degisiklik-yok");
    assert.deepEqual(await bell.standingBell({ id: ids.ali, role: "admin" }, later), [], "yapılacak iş yoksa zil satırı yok");
  });

  // ------------------------------------------------ inceleme düzeltmeleri

  test("vardiya kopyası elle yazılmış hücreyi ezmez: yalnız boş hücreler dolar; hepsi doluysa hiçbir şey yazılmaz; sohbetin kartı aynı", async () => {
    // Müdür gelecek haftanın pazartesisine Ayşe için 12:00–15:00 yazmış (bu haftaki hücre 09:00–18:00)
    await db.insert(s.shifts).values({ branchId: "tuzla", date: DST[0], personRef: `u:${ids.ayse}`, userId: ids.ayse, personName: "Ayşe", kind: "work", startMin: 720, endMin: 900, updatedByName: "Mehmet" });
    // Sohbetin kartı (insan onaylar) değişmedi: kaynakta dolu hücre hedeftekini değiştirir
    const chat = await plan.planOp({ id: ids.ali, role: "admin" }, "vardiya_hafta_kopyala", { sube: "tuzla", kaynakHafta: SRC(0), hedefHafta: DST[0] }, { scope: "tuzla", now: new Date() });
    assert.equal(chat.subject, "2 kişi · 2 hücre");
    assert.ok(chat.warnings.includes("Kaynakta boş olan günler hedefte olduğu gibi kalır; kaynakta olmayan kişilere dokunulmaz."));
    await db.execute(sql`delete from assistant_ops`);
    // Kalıcı izin: yalnız boş hücre (Zeynep salı) yazılır, Ayşe'nin hücresi kalır
    const row = await kayit.createStanding(ids.ali, grant());
    assert.deepEqual(await morning(), { ran: 1, applied: 1, cards: 0, idle: 0, failed: 0, closed: 0, skipped: 0 });
    assert.deepEqual(await target(), [
      [`u:${ids.ayse}`, DST[0], "work", 720, 900],
      ["n:zeynep", DST[1], "work", 600, 1080],
    ]);
    const run = (await lastRun(row.id))!;
    assert.equal(run.status, "yapildi", run.message);
    const card = (await opRow(run.opId!)).preview as { card: { subject: string; warnings: string[] } };
    assert.equal(card.card.subject, "1 kişi · 1 hücre");
    assert.ok(card.card.warnings.some((w) => /yalnız hedefte boş olan hücrelere yazar/.test(w)), JSON.stringify(card.card.warnings));
    // Ertesi pazartesi: hedefin (4 Ocak haftası) bütün hücreleri elle farklı yazılmış: hiçbir şey yazılmaz
    const later = new Date(Date.now() + 7 * DAY);
    mock.timers.setTime(later.getTime());
    await db.insert(s.shifts).values([
      { branchId: "tuzla", date: addDays7(DST[0]), personRef: `u:${ids.ayse}`, userId: ids.ayse, personName: "Ayşe", kind: "off", startMin: null, endMin: null, updatedByName: "Mehmet" },
      { branchId: "tuzla", date: addDays7(DST[1]), personRef: "n:zeynep", userId: null, personName: "Zeynep", kind: "work", startMin: 780, endMin: 960, updatedByName: "Mehmet" },
    ]);
    const before = await counts();
    assert.deepEqual(await morning(later), { ran: 1, applied: 0, cards: 0, idle: 1, failed: 0, closed: 0, skipped: 0 });
    assert.deepEqual(await counts(), before);
    const run2 = (await lastRun(row.id))!;
    assert.equal(run2.status, "degisiklik-yok");
    assert.match(run2.message, /doldurulacak boş hücre yok/);
  });

  test("şubesi pasife alınan izin kapanır ('Şubesi kapalı'), hiçbir şey yazılmaz; zile modele yazılmış soru gitmez", async () => {
    const row = await kayit.createStanding(ids.ali, grant());
    await db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "tuzla"));
    try {
      const before = await counts();
      assert.deepEqual(await morning(), { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 1, skipped: 0 });
      assert.deepEqual(await counts(), before);
      const st = await standing(row.id);
      assert.equal(st.active, false);
      assert.equal(st.closeReason, "Şubesi kapalı");
      const rows = await bell.standingBell({ id: ids.ali, role: "admin" });
      assert.equal(rows.length, 1);
      assert.match(rows[0].title, /^Kalıcı izin kapandı: /);
      assert.match(rows[0].body, /^Kalıcı izin kapandı: şubesi kapalı\./);
      assert.doesNotMatch(rows[0].body, /Kullanıcıya|Tümü/);
    } finally {
      await db.update(s.branches).set({ active: true }).where(eq(s.branches.id, "tuzla"));
    }
  });

  test("önizlemenin sorusu (birden çok ürün eşleşti) zile sabit metinle düşer: 'yapılamadı', hiçbir şey yazılmaz, izin açık kalır", async () => {
    const secret = process.env.KARAOKE_SYNC_SECRET;
    process.env.KARAOKE_SYNC_SECRET = "kalici-izin-testi-site-baglantisi-anahtari-32+";
    const [c] = await db.insert(s.categories).values({ name: "Kalıcı izin deneme", sortOrder: 99 }).returning({ id: s.categories.id });
    await db.insert(s.products).values([
      { categoryId: c.id, name: "Latte Sıcak", size: "M", price: 100, siteMenuId: "latte-sicak", siteMenuSlot: "M" },
      { categoryId: c.id, name: "Latte Soğuk", size: "M", price: 110, siteMenuId: "latte-soguk", siteMenuSlot: "M" },
    ]);
    try {
      const row = await kayit.createStanding(ids.ali, grant({ tool: "urun_tukendi_yap", template: { urun: "Latte" }, branch: null }));
      const before = await counts();
      assert.deepEqual(await morning(), { ran: 1, applied: 0, cards: 0, idle: 0, failed: 1, closed: 0, skipped: 0 });
      assert.deepEqual(await counts(), before, "kart bile açılmadı");
      const run = (await lastRun(row.id))!;
      assert.equal(run.status, "yapilamadi");
      assert.equal(run.message, runner.STANDING_AMBIGUOUS);
      assert.equal((await standing(row.id)).active, true);
      const rows = await bell.standingBell({ id: ids.ali, role: "admin" });
      assert.equal(rows.length, 1);
      assert.equal(rows[0].body, runner.STANDING_AMBIGUOUS);
      assert.doesNotMatch(rows[0].body, /Kullanıcıya|sor\b/);
    } finally {
      await db.delete(s.products).where(eq(s.products.categoryId, c.id));
      await db.delete(s.categories).where(eq(s.categories.id, c.id));
      if (secret === undefined) delete process.env.KARAOKE_SYNC_SECRET;
      else process.env.KARAOKE_SYNC_SECRET = secret;
    }
  });

  test("süre yetmeyince başlanamayan izin iz bırakır (yapılamadı, zil, sayı); gün üstlenilmez, aynı gün yeniden koşan sabah işi uygular", async () => {
    const a = await kayit.createStanding(ids.ali, grant());
    const b = await kayit.createStanding(ids.ali, grant({ weekdays: [2] }));
    const before = await counts();
    // Sabah işinin son başlama anı geçmiş (Date sahte saatte: Date.now() de sahte)
    cron = true;
    jar = new Jar();
    const r = await runner.runStandingPermissions(new Date(), { deadline: Date.now() - 1 }).finally(() => {
      cron = false;
    });
    assert.deepEqual(r, { ran: 0, applied: 0, cards: 0, idle: 0, failed: 0, closed: 0, skipped: 1 }, "yalnız günü gelen sayılır");
    assert.deepEqual(await counts(), before);
    const late = (await lastRun(a.id))!;
    assert.equal(late.status, "yapilamadi");
    assert.equal(late.message, runner.STANDING_LATE);
    assert.equal((await standing(a.id)).lastRunDay, null, "gün üstlenilmedi");
    assert.equal(await lastRun(b.id), null, "günü gelmeyen izne dokunulmadı");
    const rows = await bell.standingBell({ id: ids.ali, role: "admin" });
    assert.equal(rows.length, 1);
    assert.match(rows[0].title, /^Asistan yapamadı: /);
    const { asistanIzniStep } = await import("../src/lib/job-health");
    assert.deepEqual(asistanIzniStep(r), { code: "ok", note: "1 izin süre yetmediği için çalışmadı" });
    // Aynı gün yeniden koşan sabah işi uygular
    assert.equal((await morning()).applied, 1);
    assert.deepEqual(await target(), expected());
    assert.equal((await lastRun(a.id))!.status, "yapildi");
  });

  test("üstlenilen çalıştırma sonuç gelene dek 'sonucu belirsiz' görünür (yarıda kesilirse zilde); sonuç gelince üzerine yazılır", async () => {
    // Bu haftanın izni: ertesi pazartesi (28 Aralık) bu haftayı (21 Aralık) kopyalar
    const row = await kayit.createStanding(ids.ali, grant({ template: { hedef: "bu_hafta" } }));
    // İşlevin yarıda kesilmesi: gün üstlenildi, sonuç hiç yazılmadı
    const day = "2026-12-21";
    assert.ok(await kayit.claimStanding(row.id, day, { day, at: new Date().toISOString(), status: "belirsiz", message: runner.STANDING_INTERRUPTED }));
    const st = await standing(row.id);
    assert.equal(st.lastRunDay, day);
    assert.equal((st.lastRun as StandingRun).status, "belirsiz");
    const rows = await bell.standingBell({ id: ids.ali, role: "admin" });
    assert.equal(rows.length, 1);
    assert.match(rows[0].title, /^Asistanın işinin sonucu belirsiz: /);
    assert.equal(rows[0].body, runner.STANDING_INTERRUPTED);
    // O gün yeniden çalışmaz (iş yapılmış olabilir); ertesi seçili gün olağan sonucunu yazar
    assert.equal((await morning()).ran, 0);
    const later = new Date(Date.now() + 7 * DAY);
    mock.timers.setTime(later.getTime());
    assert.equal((await morning(later)).applied, 1);
    const run = (await lastRun(row.id))!;
    assert.equal(run.status, "yapildi", run.message);
    assert.ok(run.opId);
    assert.deepEqual(await target(), expected());
  });

  // ------------------------------------------------ hafıza

  test("hafıza: kişi başına anahtar-değer, aynı anahtar güncellenir, en çok 20; yalnız sahibi görür ve siler", async () => {
    assert.equal(await hafiza.memoryBlockFor(ids.ali), null, "kayıt yoksa blok yok");
    assert.ok((await hafiza.rememberMemory(ids.ali, "Varsayılan Şube", "Tuzla")).ok);
    assert.ok((await hafiza.rememberMemory(ids.ali, "varsayılan şube", "Marina")).ok);
    let list = await hafiza.listMemory(ids.ali);
    assert.deepEqual(list.map((m) => [m.key, m.value]), [["varsayılan şube", "Marina"]]);
    assert.match((await hafiza.memoryBlockFor(ids.ali))!, /- varsayılan şube: Marina/);
    assert.equal(await hafiza.memoryBlockFor(ids.veli), null, "başkasının hafızası görünmez");
    for (let i = 0; i < 25; i++) await hafiza.rememberMemory(ids.ali, `k${i}`, "v");
    list = await hafiza.listMemory(ids.ali);
    assert.equal(list.length, 20);
    const full = await hafiza.rememberMemory(ids.ali, "yeni", "x");
    assert.equal(full.ok, false);
    assert.match(full.text, /Hafıza dolu/);
    // Silme yalnız sahibinin
    await signIn("veli");
    assert.deepEqual(await actions.hafizaKaydiniSil(list[0].id), { ok: true, data: { deleted: false } });
    await signIn("ali");
    assert.deepEqual(await actions.hafizaKaydiniSil(list[0].id), { ok: true, data: { deleted: true } });
    assert.equal((await hafiza.listMemory(ids.ali)).length, 19);
    await db.delete(s.assistantPrefs);
  });
});

/** Gelecek haftanın günü */
function addDays7(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10);
}

