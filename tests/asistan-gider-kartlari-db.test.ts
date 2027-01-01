// Panel asistanının nakit planı, ay kaydı, sabit gider, yatırım ve kasa e-postası kartları gerçek Postgres'te ve gerçek
// eylemlerle (T25 2. bölüm; docs/ASISTAN-ISLEMLER.md § 2.6): bakiye, tahmin kalemi, hakediş ayı, Gelir-gider hücresi, ay notu,
// sabit gider (aç, düzelt, bitir), yatırım, kasa raporunun e-postası. Kart hiçbir şey yazmaz; onay bir kez yazar ve yeniden
// okununca tutar; kartın gördüğü değiştiyse ya da ay kapandıysa hiçbir şey yazılmaz; Geri al eski hâli döndürür, sonradan
// değişmişi ezmez. Oturum, next/cache ve e-posta sağlayıcısı taklit edilir; saat 18 Aralık 2026 Cuma'da durur.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Çalıştırma: npm run test:db -- tests/asistan-gider-kartlari-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, mock, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { QuestionError } from "../src/lib/assistant/ask";
import type { OpAracAdi, OpName } from "../src/lib/assistant/op-specs";
import { lineText, OP_UNDO_MS, type OpCard, type OpOutcome, type OpVerify } from "../src/lib/assistant/ops";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { FIXED_REMINDER_NOTE } from "../src/lib/reminders";
import * as s from "../src/server/db/schema";
import { ikiOnayli } from "./helpers/asistan-onay";
import { dalCapabilities } from "./helpers/dal-stub";
import { raceOnRequest } from "./helpers/lock-race";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_gider_${process.pid}`;
/** 18 Aralık 2026 Cuma, İstanbul 12.00 */
const NOW = "2026-12-18T12:00:00+03:00";

type Kisi = { id: number; name: string; role: "admin" | "manager" | "staff"; branchId?: string | null; subeKapsami?: string[]; anaIsletme?: boolean; locale?: Dil };

describe("asistanın nakit planı, ay kaydı, sabit gider ve kasa e-postası kartları: veritabanında", { skip: !SERVER_URL && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  const ali: Kisi = { id: 0, name: "Ali Yönetici", role: "admin" };
  const mert: Kisi = { id: 0, name: "Mert Müdür", role: "manager", branchId: "tuzla" };
  const ayse: Kisi = { id: 0, name: "Ayşe", role: "staff", branchId: "tuzla" };
  let me: Kisi = ali;
  const realFetch = globalThis.fetch;

  // ------------------------------------------------ E-posta sağlayıcısı
  let anahtarlar: string[] = [];
  let epostaDuser = false;
  async function sahteAg(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname !== "api.resend.com") throw new Error(`beklenmeyen istek: ${url.host}`);
    anahtarlar.push(String(new Headers(init?.headers).get("Idempotency-Key")));
    if (epostaDuser) return Response.json({ name: "validation_error", message: "Invalid `to` field: gizli@ornek.test" }, { status: 422 });
    return Response.json({ id: `ileti-${anahtarlar.length}` });
  }

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "asistan-gider-kartlari-testi-icin-en-az-otuz-iki-karakterlik-anahtar", RESEND_API_KEY: "re_test" });
    delete process.env.LAFFOGATO_URL;
    globalThis.fetch = sahteAg as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    const oturum = async () => ({ ...me, branchId: me.branchId ?? null });
    stub(require.resolve("../src/server/auth/dal"), {
      requireAdmin: async (sinif?: string) => {
        if (me.role !== "admin") throw new Error("NEXT_REDIRECT yönetici değil");
        if (sinif === "isletme" && me.subeKapsami && !me.anaIsletme) throw new Error("NEXT_REDIRECT işletme geneli değil");
        return oturum();
      },
      requireUser: oturum,
      getCurrentUser: oturum,
      ...dalCapabilities(oturum),
    });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    await db.insert(s.branches).values({ id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", active: true, country: "KE", currency: "KES", businessType: "kafe", sortOrder: 9 });
    for (const [eposta, k] of [["ali", ali], ["mert", mert], ["ayse", ayse]] as const) {
      const [u] = await db.insert(s.users).values({ email: `${eposta}@test.local`, name: k.name, passwordHash: "x", role: k.role, branchId: k.branchId ?? null }).returning({ id: s.users.id });
      k.id = u.id;
    }
    plan = await import("../src/server/assistant-ops/plan");
    confirm = ikiOnayli(await import("../src/server/assistant-ops/confirm"));
  });

  after(async () => {
    mock.timers.reset();
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(async () => {
    me = ali;
    mock.timers.setTime(Date.parse(NOW));
    await temizle();
  });

  // ------------------------------------------------ yardımcılar

  async function temizle() {
    await db.execute(sql`truncate expense_entries, expense_categories, fixed_expenses, fixed_expense_versions, investments, pnl_entries, months, commission_months, reminders, cash_reports, assistant_ops, activity_log, integration_state restart identity cascade`);
    anahtarlar = [];
    epostaDuser = false;
  }
  const durumYaz = (key: string, value: unknown) => db.insert(s.integrationState).values({ key, value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  const NAKIT = "cashflow.plan";
  /** Kartların dokunabildiği bütün kayıtlar (yazım anları dışında) */
  const tablolar = async () => ({
    gider: await db.select().from(s.fixedExpenses).orderBy(s.fixedExpenses.id),
    surum: (await db.select().from(s.fixedExpenseVersions).orderBy(s.fixedExpenseVersions.fixedExpenseId, s.fixedExpenseVersions.fromMonth)).map((v) => [v.fixedExpenseId, v.fromMonth, v.period, v.amount]),
    yatirim: await db.select().from(s.investments).orderBy(s.investments.id),
    hucre: (await db.select().from(s.pnlEntries).orderBy(s.pnlEntries.month, s.pnlEntries.rowKey)).map((h) => [h.month, h.rowKey, h.amount, h.note]),
    ay: (await db.select().from(s.months).orderBy(s.months.month, s.months.branchId)).map((a) => [a.month, a.branchId, a.note]),
    hakedis: (await db.select().from(s.commissionMonths).orderBy(s.commissionMonths.id)).map((h) => [h.channel, h.month, h.receivedOn, h.received, h.sales, h.note]),
    hatirlatici: (await db.select().from(s.reminders).orderBy(s.reminders.id)).map((h) => [h.title, h.amount, h.active]),
    nakit: (await db.select().from(s.integrationState).where(eq(s.integrationState.key, NAKIT)))[0]?.value ?? null,
    rapor: (await db.select().from(s.cashReports).orderBy(s.cashReports.id)).map((r) => [r.date, r.emailStatus, r.revision]),
  });

  const ac = (arac: OpAracAdi, girdi: unknown, x: { kim?: Kisi; kapsam?: string; dil?: Dil } = {}): Promise<OpCard> => plan.planOp((x.kim ?? ali) as never, arac, girdi, { scope: x.kapsam ?? "tuzla", dil: x.dil });
  const onayla = (kart: OpCard, x: { dil?: Dil; now?: Date } = {}): Promise<OpOutcome> => confirm.confirmOp(me as never, kart.id, x.now, (kart.confirmAmounts ?? []).map((a) => String(a.amount).replace(".", ",")), x.dil);
  const geriAl = (kart: OpCard, x: { dil?: Dil; now?: Date } = {}): Promise<OpOutcome> => confirm.undoOp(me as never, kart.id, x.now, true, x.dil);
  /** Onayın bayatlık denetiminden sonra, yazımdan önce `olay` olur (başka sekme, başka kişi) */
  async function aradaBuOlurken(ad: OpName, olay: () => Promise<unknown>, kart: OpCard): Promise<OpOutcome> {
    const { PREVIEWS } = await import("../src/server/assistant-ops/preview");
    const kapi = PREVIEWS[ad] as unknown as { stale: (...a: unknown[]) => Promise<string | null> };
    const { stale } = kapi;
    kapi.stale = async (...a) => {
      const r = await stale(...a);
      await olay();
      return r;
    };
    try {
      return await onayla(kart);
    } finally {
      kapi.stale = stale;
    }
  }
  const planSatiri = async (id: string) => (await db.select().from(s.assistantOps).where(eq(s.assistantOps.id, id)))[0];
  const planSayisi = async () => (await db.select({ id: s.assistantOps.id }).from(s.assistantOps)).length;
  const gecmis = async (bas = 0) => (await db.select().from(s.activityLog).orderBy(s.activityLog.id)).slice(bas);
  /** Kart açılıp onaylanır; yazılan yeniden okununca tutmalı */
  async function yap(arac: OpAracAdi, girdi: unknown, x: { kapsam?: string; dil?: Dil } = {}) {
    const kart = await ac(arac, girdi, x);
    const out = await onayla(kart, x);
    assert.equal(out.status, "done", out.message);
    assert.deepEqual(((await planSatiri(kart.id)).result as { verify: OpVerify }).verify, { state: "match" }, JSON.stringify((await planSatiri(kart.id)).result));
    return { kart, out };
  }
  /** Kart açılmaz: modele dönen metin (soruysa seçenekleriyle); plan satırı ve kayıt yazılmaz */
  async function acilmaz(arac: OpAracAdi, girdi: unknown, x: { kim?: Kisi; kapsam?: string; dil?: Dil } = {}) {
    const [satir, once] = [await planSayisi(), await tablolar()];
    try {
      await ac(arac, girdi, x);
    } catch (e) {
      assert.ok(e instanceof ToolInputError, String(e));
      assert.equal(await planSayisi(), satir, "plan yazılmaz");
      assert.deepEqual(await tablolar(), once);
      return { message: e.message, secenek: e instanceof QuestionError ? e.question.options : null };
    }
    return assert.fail(`${arac}: kart açıldı`);
  }
  /** Tutarın bölünmez boşluğu düz boşluk olarak karşılaştırılır */
  const duz = (t: string) => t.replace(/\u00a0/g, " ");
  const satirlari = (k: OpCard) => k.lines.map((l) => duz(`${l.label}: ${lineText(l)}`));

  // ------------------------------------------------ kayıtlar

  const gider = async (x: Partial<typeof s.fixedExpenses.$inferInsert> = {}) => (await db.insert(s.fixedExpenses).values({ name: "İnternet", section: "faturalar", period: "aylik", amount: 500, startMonth: "2026-01", branchId: "tuzla", ...x }).returning())[0];
  const giderYaz = (set: Partial<typeof s.fixedExpenses.$inferInsert>) => () => db.update(s.fixedExpenses).set(set).where(eq(s.fixedExpenses.id, 1));
  const surum = (fromMonth: string, amount: number) => () => db.insert(s.fixedExpenseVersions).values({ fixedExpenseId: 1, fromMonth, period: "aylik", amount });
  const yatirim = async (x: Partial<typeof s.investments.$inferInsert> = {}) => (await db.insert(s.investments).values({ name: "Espresso makinesi", amount: 90_000, date: "2026-07", note: "ikinci el", branchId: "tuzla", ...x }).returning())[0];
  const yatirimYaz = (set: Partial<typeof s.investments.$inferInsert>) => () => db.update(s.investments).set(set).where(eq(s.investments.id, 1));
  const hucre = (amount: number, note: string | null = null, month = "2026-12") => () => db.insert(s.pnlEntries).values({ month, rowKey: "manual:su", amount, note }).onConflictDoUpdate({ target: [s.pnlEntries.month, s.pnlEntries.rowKey], set: { amount, note } });
  const ayNotu = (note: string, branchId = "tuzla") => () => db.insert(s.months).values({ month: "2026-12", branchId, note }).onConflictDoUpdate({ target: [s.months.month, s.months.branchId], set: { note } });
  const hakedis = (x: Partial<typeof s.commissionMonths.$inferInsert> = {}) => () =>
    db.insert(s.commissionMonths).values({ channel: "trendyol", month: "2026-11", receivedOn: "2026-12-04", received: 8_000, sales: 10_000, note: "ilk dilim", ...x }).onConflictDoUpdate({ target: [s.commissionMonths.channel, s.commissionMonths.month], set: { receivedOn: "2026-12-04", received: 8_000, sales: 10_000, note: "ilk dilim", ...x } });
  const bakiye = (balance: number, x: { balanceDate?: string; balanceBy?: string; excluded?: string[] } = {}) => () => durumYaz(NAKIT, { balance, balanceDate: "2026-12-10", balanceBy: "Ayşe", excluded: [], vatCarry: null, ...x });
  const ayKapat = (...aylar: string[]) => async () => {
    const { CLOSED_PERIODS_KEY } = await import("../src/lib/closed-period");
    await durumYaz(CLOSED_PERIODS_KEY, { months: Object.fromEntries(aylar.map((a) => [a, { at: NOW, by: "Ali" }])) });
  };
  const rapor = (emailStatus: "sent" | "failed" | null = "failed") => async () => {
    await db.insert(s.cashReports).values({ date: "2026-12-17", branchId: "tuzla", zNo: "0421", receipts: 80, zTotal: 12_000, cash: 4_000, card: 8_000, openingCash: 1_000, countedCash: 5_000, submittedByName: "Ayşe", emailStatus, emailError: emailStatus === "failed" ? "zaman aşımı" : null });
    await alicilar("muhasebe@ornek.test", "ortak@ornek.test");
  };
  const hatirlatici = (x: Partial<typeof s.reminders.$inferInsert> = {}) => db.insert(s.reminders).values({ title: "İnternet", kind: "fatura", amount: 600, dueDate: "2026-12-25", anchorDate: "2026-12-25", repeat: "monthly", note: FIXED_REMINDER_NOTE, ...x });
  const hatirlaticiTutari = async () => (await tablolar()).hatirlatici.map((h) => [h[0], h[1]]);
  /** Her ay girilen harcama kategorisi, bu ayın kaydıyla (nakit planının `expense:<id>` tahmini) */
  const harcama = async (name: string, section: "personel" | "genel", amount: number) => {
    const [k] = await db.insert(s.expenseCategories).values({ name, section, monthly: true }).returning({ id: s.expenseCategories.id });
    await db.insert(s.expenseEntries).values({ categoryId: k.id, date: "2026-12-05", amount, branchId: "tuzla" });
  };
  const sabitHucre = (month: string, amount: number) => db.insert(s.pnlEntries).values({ month, rowKey: "fixed:1", amount });
  /** Modele dönen kart özeti */
  const modeleGiden = async (k: OpCard) => duz(JSON.stringify((await import("../src/server/ai/assistant/op-tools")).cardResult(k)));
  const alicilar = async (...recipients: string[]) => (await import("../src/server/data/cash-reports")).saveCashSettings({ emailEnabled: recipients.length > 0, recipients }, "tuzla");

  // ------------------------------------------------ ortak kurallar

  interface Vaka {
    kur: () => Promise<unknown>;
    arac: OpAracAdi;
    girdi: Record<string, unknown>;
    baslik: string;
    satirlar: string[];
    /** Kart açıkken olursa hiçbir şey yazılmaz */
    bayat: [ad: string, olay: () => Promise<unknown>][];
    /** Geri al'ı reddettiren sonraki değişiklikler; geri alınamayan kartta null */
    sonradan: [ad: string, olay: () => Promise<unknown>][] | null;
    gecmis: RegExp;
    en: RegExp;
    /** Türk lirası olmayan şubede de açık (para dışı kart) */
    yabancidaAcik?: boolean;
  }
  const VAKALAR = {
    nakit_bakiye: {
      kur: bakiye(20_000),
      arac: "nakit_plani_islemi",
      girdi: { is: "bakiye", tutar: 35_000 },
      baslik: "Nakit planının bakiyesi 35.000,00 ₺ olacak",
      satirlar: ["Bakiye: 20.000,00 ₺ → 35.000,00 ₺", "Bakiyenin günü: 10 Aralık Perşembe 2026 → 18 Aralık Cuma 2026"],
      bayat: [["tutar", bakiye(21_000)], ["gün", bakiye(20_000, { balanceDate: "2026-12-18" })], ["silindi", () => db.delete(s.integrationState)]],
      sonradan: [["başkası güncelledi", bakiye(36_000, { balanceDate: "2026-12-18" })], ["aynı tutarı başkası girdi", bakiye(35_000, { balanceDate: "2026-12-18", balanceBy: "Mert" })]],
      gecmis: /bakiye/i,
      en: /^The cash plan balance will be/,
    },
    nakit_tahmin_kalemi: {
      kur: async () => {
        await gider();
        await bakiye(20_000, { excluded: ["sales"] })();
      },
      arac: "nakit_plani_islemi",
      girdi: { is: "tahmin_kalemi", kalem: "internet", katilsin: false },
      baslik: "İnternet · nakit planından çıkacak",
      satirlar: ["Nakit planı tahmini: Plana katılır → Plana katılmaz", "Aylık tahmin: 600,00 ₺"],
      bayat: [["liste değişti", bakiye(20_000)], ["kalem çıkarıldı", bakiye(20_000, { excluded: ["sales", "fixed:1"] })]],
      sonradan: [["listeye başka kalem girdi", bakiye(20_000, { excluded: ["sales", "fixed:1", "goods"] })]],
      gecmis: /nakit plan/i,
      en: /will be left out of the cash plan$/,
    },
    hakedis_ay_kaydi: {
      kur: hakedis(),
      arac: "ay_islemi",
      girdi: { is: "hakedis", kanal: "trendyol", ay: "2026-11", tutar: 8_450.5 },
      baslik: "Trendyol Go · Kasım 2026 hakedişi kaydedilecek",
      satirlar: ["Kanal: Trendyol Go", "Ay: Kasım 2026", "Hakedişin geldiği gün: 4 Aralık Cuma 2026", "Gelen hakediş: 8.000,00 ₺ → 8.450,50 ₺", "Ekstredeki satış: 10.000,00 ₺", "Not: ilk dilim"],
      bayat: [["tutar", hakedis({ received: 8_100 })], ["not", hakedis({ note: "x" })], ["satır silindi", () => db.delete(s.commissionMonths)]],
      sonradan: [["ekstre satışı", hakedis({ received: 8_450.5, sales: 11_000 })]],
      gecmis: /hakediş/i,
      en: /payout will be recorded$/,
    },
    gelir_gider_hucresi: {
      kur: hucre(700, "eski fatura"),
      arac: "ay_islemi",
      girdi: { is: "hucre", ay: "2026-12", satir: "su", tutar: 820, aciklama: "yeni fatura" },
      baslik: "Gelir-gider · Su gideri, Aralık 2026",
      satirlar: ["Satır: Su gideri", "Ay: Aralık 2026", "Tutar (KDV hariç): 700,00 ₺ → 820,00 ₺", "Not: eski fatura → yeni fatura"],
      bayat: [["tutar", hucre(710, "eski fatura")], ["not", hucre(700)], ["silindi", () => db.delete(s.pnlEntries)], ["ay kapandı", ayKapat("2026-12")]],
      sonradan: [["tutar", hucre(900, "yeni fatura")], ["ay kapandı", ayKapat("2026-12")]],
      gecmis: /Gelir-gider/i,
      en: /^Income & expenses · Water, December 2026$/,
    },
    ay_notu: {
      kur: ayNotu("fırın bozuktu"),
      arac: "ay_islemi",
      girdi: { is: "not", ay: "2026-12", aciklama: "üç gün kapalıydık" },
      baslik: "Tuzla · Aralık 2026 notu yazılacak",
      satirlar: ["Şube: Tuzla", "Ay: Aralık 2026", "Not: fırın bozuktu → fırın bozuktu · üç gün kapalıydık"],
      bayat: [["not", ayNotu("başka")], ["ay kapandı", ayKapat("2026-12")]],
      sonradan: [["not", ayNotu("sonradan")], ["ay kapandı", ayKapat("2026-12")]],
      gecmis: /not/i,
      en: /^Tuzla · the December 2026 note will be written$/,
      yabancidaAcik: true,
    },
    sabit_gider_kaydet: {
      kur: async () => {
        await gider({ note: "fiber" });
        await db.insert(s.months).values({ month: "2026-01", branchId: "tuzla" });
        await db.insert(s.reminders).values({ title: "İnternet", kind: "fatura", amount: 600, dueDate: "2026-12-25", anchorDate: "2026-12-25", repeat: "monthly", note: FIXED_REMINDER_NOTE });
      },
      arac: "giderler_islemi",
      girdi: { is: "sabit_gider", kayit: "internet", tutar: 650 },
      baslik: "İnternet · sabit gider değişecek",
      satirlar: ["Ad: İnternet", "Bölüm: Faturalar", "Tutar (KDV hariç): 500,00 ₺ → 650,00 ₺", "Dönem: Aylık", "Geçerli olduğu ay: Aralık 2026 ve sonrası", "Şube: Tuzla", "Not: fiber", "Ödemeler'deki hatırlatıcı: İnternet: 600,00 ₺ → 780,00 ₺"],
      bayat: [["tutar", giderYaz({ amount: 510 })], ["ad", giderYaz({ name: "İnternet 2" })], ["başka aydan değişiklik", surum("2027-02", 700)], ["bitti", giderYaz({ endMonth: "2026-12" })], ["silindi", () => db.delete(s.fixedExpenses)]],
      sonradan: [["not", giderYaz({ note: "x" })], ["başka aydan değişiklik", surum("2027-02", 700)]],
      gecmis: /Sabit gider/,
      en: /the fixed expense will change$/,
    },
    sabit_gider_bitir: {
      kur: () => gider(),
      arac: "giderler_islemi",
      girdi: { is: "sabit_gider_bitir", kayit: "internet", ay: "2026-12" },
      baslik: "İnternet · Aralık 2026 sonunda bitecek",
      satirlar: ["Ad: İnternet", "Sayıldığı son ay: Bitişi yok → Aralık 2026", "Şube: Tuzla"],
      bayat: [["bitişi", giderYaz({ endMonth: "2026-11" })], ["başlangıcı", giderYaz({ startMonth: "2026-03" })], ["silindi", () => db.delete(s.fixedExpenses)]],
      sonradan: [["bitişi", giderYaz({ endMonth: "2027-03" })]],
      gecmis: /Sabit gider/,
      en: /will end after December 2026$/,
    },
    yatirim_kaydi: {
      kur: () => yatirim(),
      arac: "giderler_islemi",
      girdi: { is: "yatirim", kayit: "espresso makinesi", tutar: 95_000, tarih: "2026-08" },
      baslik: "Espresso makinesi · yatırım kaydı değişecek",
      satirlar: ["Ad: Espresso makinesi", "Tutar: 90.000,00 ₺ → 95.000,00 ₺", "Tarih: Temmuz 2026 → Ağustos 2026", "Şube: Tuzla", "Not: ikinci el"],
      bayat: [["tutar", yatirimYaz({ amount: 91_000 })], ["not", yatirimYaz({ note: null })], ["silindi", () => db.delete(s.investments)]],
      sonradan: [["ad", yatirimYaz({ name: "Makine" })], ["silindi", () => db.delete(s.investments)]],
      gecmis: /Yatırım/,
      en: /the investment will change$/,
    },
    kasa_epostasini_yeniden_gonder: {
      kur: rapor(),
      arac: "kasa_epostasini_yeniden_gonder",
      girdi: { gun: "2026-12-17" },
      baslik: "Tuzla · 17 Aralık Perşembe 2026 kasa raporu yeniden e-postalanacak",
      satirlar: ["Kasa günü: 17 Aralık Perşembe 2026", "Şube: Tuzla", "Alıcı: 2 kişi", "E-posta: Gönderilemedi → E-posta gidecek"],
      bayat: [["gönderildi", () => db.update(s.cashReports).set({ emailStatus: "sent" })], ["rapor düzeltildi", () => db.update(s.cashReports).set({ revision: 2 })], ["alıcılar", () => alicilar("baska@ornek.test", "ortak@ornek.test")], ["rapor silindi", () => db.delete(s.cashReports)]],
      sonradan: null,
      gecmis: /./,
      en: /till report will be emailed again$/,
      yabancidaAcik: true,
    },
  } satisfies Partial<Record<OpName, Vaka>>;

  for (const [ad, v] of Object.entries(VAKALAR) as [keyof typeof VAKALAR, Vaka][]) {
    test(`${ad}: kart eskiyi ve yeniyi gösterir, yazmaz; onay bir kez yazar ve tutar; plan kartın kendi adıyla`, async () => {
      await v.kur();
      const once = await tablolar();
      const k = await ac(v.arac, v.girdi);
      assert.equal(duz(k.title), v.baslik);
      assert.deepEqual(satirlari(k), v.satirlar);
      assert.deepEqual(await tablolar(), once, "kart yazmaz");
      assert.equal((await planSatiri(k.id)).tool, ad);
      assert.equal(k.undoable, v.sonradan !== null);
      assert.match(duz((await ac(v.arac, v.girdi, { dil: "en" })).title), v.en);
      const out = await onayla(k);
      assert.equal(out.status, "done", out.message);
      assert.deepEqual(((await planSatiri(k.id)).result as { verify: OpVerify }).verify, { state: "match" }, JSON.stringify((await planSatiri(k.id)).result));
      const sonra = await tablolar();
      assert.notDeepEqual(sonra, once);
      // E-postanın kendisi kasa raporunun satırında yazar, işlem geçmişinde satırı yoktur
      if (ad !== "kasa_epostasini_yeniden_gonder") assert.ok((await gecmis()).some((g) => v.gecmis.test(g.action)), JSON.stringify(await gecmis()));
      await onayla(k);
      assert.deepEqual(await tablolar(), sonra, "ikinci onay yazmaz");
    });

    test(`${ad}: kart açıkken değişen kayda hiçbir şey yazılmaz; onayla yazım arasında değişirse de`, async () => {
      for (const arada of [false, true]) {
        for (const [ne, olay] of v.bayat) {
          // E-posta eyleminin kilidi yoktur: aynı sürüm sağlayıcının anahtarıyla bir kez gider (aşağıdaki test)
          if (arada && ad === "kasa_epostasini_yeniden_gonder") continue;
          await temizle();
          await v.kur();
          const k = await ac(v.arac, v.girdi);
          let once: unknown;
          const degis = async () => {
            await olay();
            once = await tablolar();
          };
          const out = arada ? await aradaBuOlurken(ad, degis, k) : (await degis(), await onayla(k));
          assert.notEqual(out.status, "done", `${ne}: ${out.message}`);
          // Yazım anındaki reddin sözü eylemindir ("Aralık 2026 dönemi kapalı…")
          if (!arada) assert.match(out.message, /Hiçbir şey yazılmadı/i, `${ne}: ${out.message}`);
          assert.deepEqual(await tablolar(), once, ne);
        }
      }
    });

    test(`${ad}: müdür, personel, şubeyle sınırlı yönetici ve yabancı para birimli şube reddedilir`, async () => {
      await v.kur();
      for (const kim of [mert, ayse]) await assert.rejects(ac(v.arac, v.girdi, { kim }), () => true, kim.role);
      const k = await ac(v.arac, v.girdi);
      const once = await tablolar();
      for (const kim of [mert, ayse, { ...ali, subeKapsami: ["marina"], anaIsletme: false }]) {
        me = kim;
        assert.notEqual((await onayla(k)).status, "done", kim.role);
        assert.deepEqual(await tablolar(), once, kim.role);
      }
      me = ali;
      if (!v.yabancidaAcik) await acilmaz(v.arac, v.girdi, { kapsam: "nairobi" });
    });

    test(`${ad}: Geri al eski hâli döndürür; sonradan değiştiyse, bir saat geçtiyse ve ikinci kez yazmaz`, async () => {
      await v.kur();
      const once = await tablolar();
      const { kart: k } = await yap(v.arac, v.girdi);
      if (!v.sonradan) {
        const yazili = await tablolar();
        assert.notEqual((await geriAl(k)).status, "undone");
        assert.deepEqual(await tablolar(), yazili);
        return;
      }
      const n = (await gecmis()).length;
      const g = await geriAl(k);
      assert.equal(g.status, "undone", g.message);
      assert.deepEqual(await tablolar(), once);
      assert.ok((await gecmis(n)).length >= 1, "geri alma işlem geçmişinde");
      assert.notEqual((await geriAl(k)).status, "undone");
      for (const [ne, olay] of [...v.sonradan, ["bir saat geçti", async () => mock.timers.setTime(Date.parse(NOW) + OP_UNDO_MS + 60_000)] as [string, () => Promise<unknown>]]) {
        await temizle();
        mock.timers.setTime(Date.parse(NOW));
        await v.kur();
        const { kart: k2 } = await yap(v.arac, v.girdi);
        await olay();
        const simdi = await tablolar();
        assert.notEqual((await geriAl(k2)).status, "undone", ne);
        assert.deepEqual(await tablolar(), simdi, ne);
      }
    });

    test(`${ad}: iki kişi aynı anda onaylarsa bir kez yazılır`, async () => {
      await v.kur();
      const [a, b] = [await ac(v.arac, v.girdi), await ac(v.arac, v.girdi)];
      const sonuc = await Promise.all([onayla(a), onayla(b)]);
      if (ad === "kasa_epostasini_yeniden_gonder") {
        // Aynı raporun aynı sürümü aynı anahtarla gider: sağlayıcı ikincisini göndermez
        assert.equal(new Set(anahtarlar).size, 1, anahtarlar.join());
        return;
      }
      assert.equal(sonuc.filter((x) => x.status === "done").length, 1, JSON.stringify(sonuc.map((x) => x.message)));
    });
  }

  // ------------------------------------------------ karta özel: yeni kayıtlar (Geri al yok)

  /** Kaydı olmayan yere yazan kart: yazar, geri alınmaz ve ekrandaki yolu söyler; iki kişi aynı anda onaylarsa bir kez yazılır */
  const ILKLER: [ad: string, arac: OpAracAdi, girdi: Record<string, unknown>, yol: RegExp, satir: string][] = [
    ["bakiye", "nakit_plani_islemi", { is: "bakiye", tutar: -1_200.5 }, /Bakiyeyi kaldır/, "Bakiye: Yok → -1.200,50 ₺"],
    ["hakediş", "ay_islemi", { is: "hakedis", kanal: "trendyol", ay: "2026-12", satis: 4_000 }, /Düzenle/, "Ekstredeki satış: Yok → 4.000,00 ₺"],
    ["hücre", "ay_islemi", { is: "hucre", ay: "2026-12", satir: "dogalgaz", tutar: 300 }, /tutarı silin/, "Tutar (KDV hariç): Boş → 300,00 ₺"],
    ["sabit gider", "giderler_islemi", { is: "sabit_gider", ad: "Güvenlik", bolum: "genel", donem: "aylik", tutar: 750, sube: "Tuzla" }, /Durdur/, "Geçerli olduğu ay: Aralık 2026 ve sonrası"],
    ["yatırım", "giderler_islemi", { is: "yatirim", ad: "Tabela", tutar: 12_000, tarih: "2026-12-05", sube: "Tuzla" }, /Sil\.$/, "Tarih: 5 Aralık Cumartesi 2026"],
  ];
  for (const [ad, arac, girdi, yol, satir] of ILKLER) {
    test(`${ad}, ilk kayıt: Geri al yok, kart ekrandaki yolu söyler; iki kişi aynı anda onaylarsa bir kez yazılır`, async () => {
      const { kart } = await yap(arac, girdi);
      assert.equal(kart.undoable, false);
      assert.match(kart.undo, yol);
      assert.ok(satirlari(kart).includes(satir), satirlari(kart).join(" | "));
      const yazili = await tablolar();
      assert.notEqual((await geriAl(kart)).status, "undone");
      assert.deepEqual(await tablolar(), yazili);
      assert.match((await acilmaz(arac, girdi)).message, /zaten/);
      await temizle();
      const [a, b] = [await ac(arac, girdi), await ac(arac, girdi)];
      const sonuc = await Promise.all([onayla(a), onayla(b)]);
      assert.equal(sonuc.filter((x) => x.status === "done").length, 1, JSON.stringify(sonuc.map((x) => x.message)));
      assert.deepEqual({ ...(await tablolar()), nakit: null }, { ...yazili, nakit: null });
    });
  }

  test("ay notu: ilk not kartla geri alınır; dolu nota eklenir, istenince yerine yazılır; iki kişi aynı anda onaylarsa bir kez yazılır", async () => {
    const not = async () => (await db.select({ note: s.months.note }).from(s.months).where(eq(s.months.month, "2026-12")))[0]?.note ?? null;
    const girdi = { is: "not", ay: "2026-12", aciklama: "kapalıydık" };
    const { kart } = await yap("ay_islemi", girdi);
    assert.equal(kart.undoable, true);
    assert.ok(satirlari(kart).includes("Not: Yok → kapalıydık"), satirlari(kart).join(" | "));
    assert.match((await acilmaz("ay_islemi", girdi)).message, /zaten/);
    assert.equal((await geriAl(kart)).status, "undone");
    assert.equal(await not(), null);
    const [a, b] = [await ac("ay_islemi", girdi), await ac("ay_islemi", girdi)];
    const sonuc = await Promise.all([onayla(a), onayla(b)]);
    assert.equal(sonuc.filter((x) => x.status === "done").length, 1, JSON.stringify(sonuc.map((x) => x.message)));
    assert.equal(await not(), "kapalıydık");
    await yap("ay_islemi", { ...girdi, aciklama: "fırın bozuktu" });
    assert.equal(await not(), "kapalıydık · fırın bozuktu");
    const { kart: yeni } = await yap("ay_islemi", { ...girdi, aciklama: "yenilendi", yerine: true });
    assert.equal(await not(), "yenilendi");
    assert.equal((await geriAl(yeni)).status, "undone");
    assert.equal(await not(), "kapalıydık · fırın bozuktu");
  });

  // ------------------------------------------------ nakit planı

  test("bakiye: bugün aynı tutar yazılıysa kart açılmaz; eski gündeyse günü yenilenir; Geri al eski günü ve yazanı döndürür", async () => {
    await bakiye(20_000)();
    const { kart } = await yap("nakit_plani_islemi", { is: "bakiye", tutar: 20_000 });
    const yazili = (await tablolar()).nakit as { balanceDate: string; balanceBy: string };
    assert.deepEqual([yazili.balanceDate, yazili.balanceBy], ["2026-12-18", "Ali Yönetici"]);
    assert.match((await acilmaz("nakit_plani_islemi", { is: "bakiye", tutar: 20_000 })).message, /bugün zaten/);
    assert.equal((await geriAl(kart)).status, "undone");
    const eski = (await tablolar()).nakit as { balanceDate: string; balanceBy: string };
    assert.deepEqual([eski.balanceDate, eski.balanceBy], ["2026-12-10", "Ayşe"]);
  });

  test("tahmin kalemi: maaş ve personel giderinin tutarı yalnız kartta; bilinmeyen ve belirsiz kalem uydurulmaz", async () => {
    await gider({ name: "Yemek kartı", section: "personel", amount: 9_000 });
    await gider({ name: "Yemek tüpü", amount: 100 });
    const { kart } = await yap("nakit_plani_islemi", { is: "tahmin_kalemi", kalem: "yemek kartı", katilsin: false });
    assert.equal(kart.lines[1].personal, true);
    assert.equal((await acilmaz("nakit_plani_islemi", { is: "tahmin_kalemi", kalem: "yemek", katilsin: true })).secenek?.length, 2);
    const yok = await acilmaz("nakit_plani_islemi", { is: "tahmin_kalemi", kalem: "olmayan kalem", katilsin: true });
    assert.doesNotMatch(yok.message, /₺|9\.?000/);
    assert.match((await acilmaz("nakit_plani_islemi", { is: "tahmin_kalemi", kalem: "yemek tüpü", katilsin: true })).message, /zaten nakit planına katılıyor/);
  });

  test("tahmin kalemi: yıllık gider ve Ödemeler'de karşılığı olan gider kartla açılıp kapanmaz", async () => {
    await gider({ name: "Sigorta poliçesi", section: "genel", period: "yillik", amount: 12_000 });
    await gider();
    await db.insert(s.reminders).values({ title: "İnternet", kind: "fatura", amount: 600, dueDate: "2026-12-25", anchorDate: "2026-12-25", repeat: "monthly", note: FIXED_REMINDER_NOTE });
    assert.match((await acilmaz("nakit_plani_islemi", { is: "tahmin_kalemi", kalem: "sigorta poliçesi", katilsin: false })).message, /yıllık gider/);
    assert.match((await acilmaz("nakit_plani_islemi", { is: "tahmin_kalemi", kalem: "internet", katilsin: false })).message, /karşılığı var/);
  });

  test("bakiye: gece yarısını geçen kart bayattır; gün onayla yazım arasında dönerse doğrulama farkı söyler, Geri al yine çalışır", async () => {
    const g = { is: "bakiye", tutar: 35_000 };
    mock.timers.setTime(Date.parse("2026-12-18T23:56:00+03:00"));
    await bakiye(20_000)();
    const k = await ac("nakit_plani_islemi", g);
    assert.ok(satirlari(k).includes("Bakiyenin günü: 10 Aralık Perşembe 2026 → 18 Aralık Cuma 2026"), satirlari(k).join(" | "));
    const once = await tablolar();
    mock.timers.setTime(Date.parse("2026-12-19T00:03:00+03:00"));
    const out = await onayla(k);
    assert.equal(out.status, "failed", out.message);
    assert.match(out.message, /Hiçbir şey yazılmadı/i);
    assert.deepEqual(await tablolar(), once);
    mock.timers.setTime(Date.parse("2026-12-18T23:59:00+03:00"));
    const k2 = await ac("nakit_plani_islemi", g);
    const arada = await aradaBuOlurken("nakit_bakiye", async () => mock.timers.setTime(Date.parse("2026-12-19T00:00:30+03:00")), k2);
    assert.deepEqual([arada.status, arada.verify], ["done", "mismatch"], arada.message);
    assert.match(duz(JSON.stringify((await planSatiri(k2.id)).result)), /Bakiyenin günü: okunan 19\.12\.2026, beklenen 18\.12\.2026/);
    assert.equal((await geriAl(k2)).status, "undone");
    assert.deepEqual(await tablolar(), once);
  });

  test("bakiye: Geri al'ın yazdığı gün bugünden ileri olamaz", async () => {
    await bakiye(20_000)();
    const { saveCashBalance } = await import("../src/server/actions/cash-plan");
    const r = await saveCashBalance(99_000, { gorulen: { balance: 20_000, balanceDate: "2026-12-10", balanceBy: "Ayşe" }, eski: { balanceDate: "2027-06-01", balanceBy: "Ayşe" } });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(((await tablolar()).nakit as { balanceDate: string }).balanceDate, "2026-12-18");
  });

  test("tahmin kalemi: personel bölümündeki aylık harcama kategorisinin tutarı da yalnız kartta", async () => {
    await harcama("Mehmet prim ve mesai", "personel", 7_654);
    await harcama("Çiçek", "genel", 1_234);
    const k = await ac("nakit_plani_islemi", { is: "tahmin_kalemi", kalem: "mehmet prim ve mesai", katilsin: false });
    assert.ok(satirlari(k).includes("Aylık tahmin: 7.654,00 ₺"), satirlari(k).join(" | "));
    assert.doesNotMatch(await modeleGiden(k), /7\.654/);
    assert.match(await modeleGiden(await ac("nakit_plani_islemi", { is: "tahmin_kalemi", kalem: "çiçek", katilsin: false })), /1\.234,00 ₺/);
  });

  test("tahmin kalemi: aynı ad birden çoksa seçenekte ve kartta şubesi yazar, seçenekte tutar yazmaz", async () => {
    await gider({ name: "Kira", section: "kira", amount: 40_000 });
    await gider({ name: "Kira", section: "kira", amount: 60_000, branchId: "marina" });
    await harcama("kira", "genel", 5_000);
    const g = { is: "tahmin_kalemi", kalem: "kira", katilsin: false };
    for (const [dil, secenekler, satir] of [
      ["tr", ["Kira · Tuzla", "Kira · Marina", "kira · İşletme geneli, Aylık harcamalar"], ["Kalemin şubesi: Marina", "Kalemin şubesi: İşletme geneli, Aylık harcamalar"]],
      ["en", ["Kira · Tuzla", "Kira · Marina", "kira · Whole business, Monthly spending"], ["Branch of the item: Marina", "Branch of the item: Whole business, Monthly spending"]],
    ] as const) {
      const soru = await acilmaz("nakit_plani_islemi", g, { dil });
      assert.deepEqual(soru.secenek?.map((x) => x.label), secenekler, soru.message);
      assert.doesNotMatch(duz(`${soru.message} ${JSON.stringify(soru.secenek)}`), /₺|\d\.\d{3}/);
      const marina = await ac("nakit_plani_islemi", { ...g, kalem: secenekler[1] }, { dil });
      assert.equal(((await planSatiri(marina.id)).preview as { args: { key: string } }).args.key, "fixed:2");
      assert.ok(satirlari(marina).includes(satir[0]), satirlari(marina).join(" | "));
      const aylik = await ac("nakit_plani_islemi", { ...g, kalem: secenekler[2] }, { dil });
      assert.ok(satirlari(aylik).includes(satir[1]), satirlari(aylik).join(" | "));
    }
  });

  // ------------------------------------------------ ay kayıtları

  test("hakediş: eylemin yazmayacağı kadar büyük ekstre satışında kart açılmaz", async () => {
    const g = { is: "hakedis", kanal: "trendyol", ay: "2026-12" };
    assert.match((await acilmaz("ay_islemi", { ...g, satis: 12_500_000 })).message, /Satış çok büyük/);
    await yap("ay_islemi", { ...g, satis: 10_000_000 });
  });

  test("hakediş: verilmeyen alan korunur; gelecek ay, aralık dışı gün, eksik gün ve boş istek reddedilir", async () => {
    await hakedis()();
    await yap("ay_islemi", { is: "hakedis", kanal: "trendyol", ay: "2026-11", satis: 10_500 });
    assert.deepEqual((await tablolar()).hakedis, [["trendyol", "2026-11", "2026-12-04", 8_000, 10_500, "ilk dilim"]]);
    const g = { is: "hakedis", kanal: "trendyol", ay: "2026-12" };
    assert.match((await acilmaz("ay_islemi", { ...g, ay: "2027-01", satis: 1 })).message, /Gelecek ayın/);
    assert.match((await acilmaz("ay_islemi", { ...g, tutar: 500 })).message, /geldiği gün/);
    assert.match((await acilmaz("ay_islemi", { ...g, gun: "2026-12-05" })).message, /tutarı/);
    assert.match((await acilmaz("ay_islemi", { ...g, tutar: 500, gun: "2026-11-30" })).message, /arasında olmalı/);
    assert.match((await acilmaz("ay_islemi", { ...g, tutar: 500, gun: "2026-12-25" })).message, /arasında olmalı/);
    assert.match((await acilmaz("ay_islemi", g)).message, /Yazılacak bir şey yok/);
  });

  test("hücre: biten ayda kâr uyarısı, kapalı ve gelecek ayda kart yok; verilmeyen not korunur; prim ve mesainin tutarı yalnız kartta", async () => {
    await hucre(700, "eski fatura", "2026-11")();
    const { kart } = await yap("ay_islemi", { is: "hucre", ay: "2026-11", satir: "su", tutar: 650 });
    assert.match(kart.warnings.join(), /Kapanmış ayın kârı değişir: Kasım 2026/);
    assert.deepEqual(kart.money?.map((x) => [x.delta, x.month]), [[-50, "2026-11"]]);
    assert.deepEqual((await tablolar()).hucre, [["2026-11", "manual:su", 650, "eski fatura"]]);
    const kisisel = await ac("ay_islemi", { is: "hucre", ay: "2026-12", satir: "personel_extra", tutar: 4_321 });
    assert.deepEqual(kisisel.money ?? [], []);
    assert.ok(kisisel.lines.filter((l) => /4\.321/.test(l.to)).every((l) => l.personal));
    assert.doesNotMatch(`${kisisel.title} ${kisisel.warnings.join()}`, /4\.321/);
    await ayKapat("2026-11")();
    assert.match((await acilmaz("ay_islemi", { is: "hucre", ay: "2026-11", satir: "su", tutar: 1 })).message, /Kasım 2026 kapalı/);
    assert.match((await acilmaz("ay_islemi", { is: "not", ay: "2026-11", aciklama: "x not" })).message, /Kasım 2026 kapalı/);
    assert.match((await acilmaz("ay_islemi", { is: "hucre", ay: "2027-01", satir: "su", tutar: 1 })).message, /Gelecek ayın/);
    assert.match((await acilmaz("ay_islemi", { is: "not", ay: "2027-01", aciklama: "x not" })).message, /Gelecek ayın/);
  });

  test("ay notu yalnız söylenen şubeye yazılır; panelde Tümü seçiliyse şube sorulur", async () => {
    await ayNotu("marina notu", "marina")();
    await yap("ay_islemi", { is: "not", ay: "2026-12", aciklama: "tuzla notu", sube: "Tuzla" }, { kapsam: "marina" });
    assert.deepEqual((await tablolar()).ay, [["2026-12", "marina", "marina notu"], ["2026-12", "tuzla", "tuzla notu"]]);
    await acilmaz("ay_islemi", { is: "not", ay: "2026-12", aciklama: "hangi şube" }, { kapsam: ALL_BRANCHES });
  });

  // ------------------------------------------------ sabit gider

  test("sabit gider: önceki ayların tutarı durur; KDV, stopaj, resmi kira ve oran seçimi değişmez", async () => {
    await gider({ name: "Dükkân kirası", section: "kira", amount: 40_000, vatRate: 0.2, officialAmount: 20_000, officialBasis: "brut", landlordType: "sahis", taxWithholding: "kira", prorate: false, panelGroup: "kira", note: "mart zammı" });
    await db.insert(s.months).values({ month: "2026-01", branchId: "tuzla" });
    const [once] = (await tablolar()).gider;
    await yap("giderler_islemi", { is: "sabit_gider", kayit: "dükkân kirası", tutar: 48_000, ay: "2027-01" });
    const sonra = await tablolar();
    assert.deepEqual(sonra.gider[0], once, "tabandaki kayıt aynı");
    assert.deepEqual(sonra.surum, [[1, "2027-01", "aylik", 48_000]]);
  });

  test("sabit gider: dönem tutarsız değişmez, geçmiş aydan yazılmaz, biten gider ve var olan ad reddedilir, eksik alan sorulur", async () => {
    await gider();
    await gider({ name: "Telefon" });
    await gider({ name: "Eski abonelik", endMonth: "2026-10" });
    const g = { is: "sabit_gider", kayit: "internet" };
    assert.match((await acilmaz("giderler_islemi", { ...g, donem: "yillik" })).message, /Dönem değişince tutar/);
    assert.match((await acilmaz("giderler_islemi", { ...g, tutar: 1, ay: "2026-11" })).message, /Geçmiş aydan/);
    assert.match((await acilmaz("giderler_islemi", { ...g, ad: "telefon" })).message, /zaten var/);
    assert.match((await acilmaz("giderler_islemi", g)).message, /zaten böyle/);
    assert.ok((await acilmaz("giderler_islemi", { ...g, kayit: "eski abonelik", tutar: 1 })).message);
    assert.match((await acilmaz("giderler_islemi", { is: "sabit_gider", ad: "Alarm" })).message, /bölümü, dönemi, tutarı/);
    assert.match((await acilmaz("giderler_islemi", { is: "sabit_gider", ad: "İnternet", bolum: "genel", donem: "aylik", tutar: 5 })).message, /zaten var/);
  });

  test("sabit gider: aynı ad iki şubedeyse sorulur, seçenekte tutar yazmaz; başka şubenin gideri seçili şubeden değişmez", async () => {
    await gider();
    await gider({ branchId: "marina", amount: 777 });
    const { secenek } = await acilmaz("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 1 }, { kapsam: ALL_BRANCHES });
    assert.equal(secenek?.length, 2);
    assert.doesNotMatch(JSON.stringify(secenek), /777|500/);
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 600 });
    assert.ok(satirlari(kart).includes("Şube: Tuzla"));
    await gider({ name: "Tente", branchId: "marina" });
    await acilmaz("giderler_islemi", { is: "sabit_gider", kayit: "tente", tutar: 1 });
    await gider({ name: "Nairobi kirası", branchId: "nairobi" });
    await acilmaz("giderler_islemi", { is: "sabit_gider", kayit: "nairobi kirası", tutar: 1 }, { kapsam: ALL_BRANCHES });
  });

  test("sabit gider: personel bölümünün tutarı modele gitmez; kiranın bölümü kartla değişmez; bölüm kapalı ayı değiştirecekse kart açılmaz", async () => {
    await gider({ name: "Yemek kartı", section: "personel", amount: 9_000 });
    await gider({ name: "Kira", section: "kira", amount: 40_000 });
    await gider({ name: "Temizlik", section: "genel" });
    const k = await ac("giderler_islemi", { is: "sabit_gider", kayit: "yemek kartı", tutar: 9_876 });
    assert.deepEqual(k.money ?? [], []);
    assert.ok(k.lines.filter((l) => /9\.(000|876)/.test(lineText(l))).every((l) => l.personal));
    assert.doesNotMatch([k.title, ...k.warnings, k.undo].join(), /9\.(000|876)/);
    assert.match((await acilmaz("giderler_islemi", { is: "sabit_gider", kayit: "kira", bolum: "genel" })).message, /kartla değişmez/);
    await ayKapat("2026-10")();
    assert.match((await acilmaz("giderler_islemi", { is: "sabit_gider", kayit: "temizlik", bolum: "faturalar" })).message, /Ekim 2026/);
    await yap("giderler_islemi", { is: "sabit_gider", kayit: "temizlik", tutar: 505 });
  });

  test("sabit gider: bölüm değişikliği kart açıkken kapanan ayda reddedilir, Geri al'ı da", async () => {
    await gider({ section: "genel" });
    const g = { is: "sabit_gider", kayit: "internet", bolum: "faturalar" };
    const k = await ac("giderler_islemi", g);
    assert.match((await aradaBuOlurken("sabit_gider_kaydet", ayKapat("2026-11"), k)).message, /kapalı ayın/);
    await ayKapat()();
    const { kart } = await yap("giderler_islemi", g);
    await ayKapat("2026-11")();
    assert.match((await geriAl(kart)).message, /kapalı ayın/);
    assert.equal((await tablolar()).gider[0].section, "faturalar");
  });

  test("sabit gider: adı değişince hatırlatıcının adı da değişir, Geri al döndürür; elle yazılmış tutar değişmez", async () => {
    await gider();
    await db.insert(s.reminders).values({ title: "İnternet", kind: "fatura", amount: 555, dueDate: "2026-12-25", anchorDate: "2026-12-25", repeat: "monthly", note: FIXED_REMINDER_NOTE });
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", ad: "Fiber internet", tutar: 700 });
    assert.ok(satirlari(kart).includes("Ödemeler'deki hatırlatıcı: İnternet → Fiber internet"), satirlari(kart).join(" | "));
    assert.match(kart.warnings.join(" "), /tutarı elle yazılmış/);
    assert.deepEqual((await tablolar()).hatirlatici, [["Fiber internet", 555, true]]);
    const g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.match(g.message, /“Fiber internet” hatırlatıcısının adı da eski hâline döndü: “İnternet”/);
    assert.deepEqual((await tablolar()).gider.map((x) => [x.name, x.amount]), [["İnternet", 500]]);
    assert.deepEqual((await tablolar()).hatirlatici, [["İnternet", 555, true]]);
  });

  test("sabit gider: Geri al kartın dokunmadığı, elle yazılmış hatırlatıcıyı ezmez", async () => {
    await gider();
    // Kişi zammı önce hatırlatıcıya yazmış: kartın yeni tutarıyla (650 + KDV) aynı
    await hatirlatici({ amount: 780 });
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650 });
    assert.deepEqual(await hatirlaticiTutari(), [["İnternet", 780]]);
    const g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.deepEqual(await hatirlaticiTutari(), [["İnternet", 780]]);
    assert.doesNotMatch(g.message, /hatırlatıcı/);
  });

  test("sabit gider: dönem değişince boşalan hatırlatıcı tutarı Geri al ile döner, ileti söyler", async () => {
    await gider();
    await hatirlatici();
    const once = await tablolar();
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", donem: "yillik", tutar: 6_000 });
    assert.deepEqual(await hatirlaticiTutari(), [["İnternet", null]]);
    const g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.deepEqual(await tablolar(), once);
    assert.match(duz(g.message), /“İnternet” hatırlatıcısı da eski tutarına döndü: 600 ₺/);
    const { restoredReminderMessage } = await import("../src/server/data/fixed-follow");
    const en = restoredReminderMessage({ donen: [{ id: 1, title: "İnternet", branchId: null, eski: 600, yazilan: null }], kalan: [{ id: 1, title: "Rent", branchId: null }] }, "en");
    assert.match(duz(en.join(" ")), /“İnternet” reminder in Payments went back to its old amount too: .*600.*“Rent” reminder in Payments changed in the meantime/);
  });

  test("sabit gider: kartın onayı ile Giderler'in kaydı aynı kalemde aynı anda: ölü kilit yok, sonraki öncekini ezmez", async () => {
    await gider();
    await surum("2026-12", 550)();
    const { saveFixedExpense } = await import("../src/server/actions/costs");
    const kart = await ac("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650 });
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    // İkisi de sürüm satırını bekler; önce ekranın kaydı, sonra kartın onayı
    const [ekran, onay] = await raceOnRequest(
      url.href,
      1,
      () => saveFixedExpense({ id: 1, name: "İnternet", section: "faturalar", period: "aylik", amount: 700, note: null, effectiveFrom: "2026-12" }),
      () => onayla(kart),
      { tablo: "fixed_expense_versions" },
    );
    assert.ok(ekran.status === "fulfilled" && (ekran.value as { ok: boolean }).ok, JSON.stringify(ekran));
    assert.ok(onay.status === "fulfilled", JSON.stringify(onay));
    const out = onay.value as OpOutcome;
    assert.equal(out.status, "failed", out.message);
    assert.match(out.message, /Sabit gider bu arada değişti/);
    assert.deepEqual((await tablolar()).surum, [[1, "2026-12", "aylik", 700]]);
  });

  test("sabit gider: hatırlatıcının tutarı karttan sonra değiştiyse ya da boşaltıldıysa Geri al ona dokunmaz ve söyler; silindiyse geçer", async () => {
    for (const amount of [900, null]) {
      await temizle();
      await gider();
      await hatirlatici();
      await hatirlatici({ dueDate: "2027-01-05", anchorDate: "2027-01-05" });
      const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650 });
      assert.deepEqual(await hatirlaticiTutari(), [["İnternet", 780], ["İnternet", 780]]);
      await db.update(s.reminders).set({ amount }).where(eq(s.reminders.id, 1));
      const g = await geriAl(kart);
      assert.equal(g.status, "undone", g.message);
      assert.deepEqual(await hatirlaticiTutari(), [["İnternet", amount], ["İnternet", 600]]);
      assert.match(duz(g.message), /“İnternet · İşletme geneli” hatırlatıcısı da eski tutarına döndü: 600 ₺/);
      assert.match(g.message, /“İnternet · İşletme geneli” hatırlatıcısının tutarı bu arada değişmiş; ona dokunulmadı/);
    }
    await temizle();
    await gider();
    await hatirlatici();
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650 });
    await db.delete(s.reminders);
    assert.equal((await geriAl(kart)).status, "undone");
  });

  test("sabit gider: hatırlatıcı listesi olmayan eski Geri al kaydı hata vermez; tutmayan doğrulama listeyi düşürmez", async () => {
    await gider();
    await hatirlatici();
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650 });
    const undo = (await planSatiri(kart.id)).undo as { yazilan: unknown; hatirlaticilar: unknown };
    assert.deepEqual(undo.hatirlaticilar, [{ id: 1, eski: 600, yazilan: 780, vade: "2026-12-25" }]);
    const { VERIFIERS } = await import("../src/server/assistant-ops/verify");
    const { args, before } = (await planSatiri(kart.id)).preview as { args: unknown; before: unknown };
    await db.update(s.fixedExpenses).set({ note: "sonradan" });
    const v = await (VERIFIERS.sabit_gider_kaydet as unknown as (...a: unknown[]) => Promise<{ diffs: string[]; undo: typeof undo }>)(args, before, { opId: kart.id, branch: "tuzla", made: null, undo });
    assert.equal(v.diffs.length, 1, v.diffs.join());
    assert.deepEqual(v.undo.hatirlaticilar, undo.hatirlaticilar);
    await db.update(s.fixedExpenses).set({ note: null });
    await db.update(s.assistantOps).set({ undo: { yazilan: undo.yazilan } }).where(eq(s.assistantOps.id, kart.id));
    const g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.deepEqual((await tablolar()).gider.map((x) => x.amount), [500]);
    assert.deepEqual(await hatirlaticiTutari(), [["İnternet", 780]]);
  });

  test("sabit gider: ayın Gelir-gider hücresi elle yazılmışsa para farkı gösterilmez, uyarılır; sonraki aylarınki sayılır", async () => {
    await gider();
    const g = { is: "sabit_gider", kayit: "internet", tutar: 650 };
    await sabitHucre("2026-11", 470);
    const temiz = await ac("giderler_islemi", g);
    assert.deepEqual(temiz.money?.map((x) => [x.delta, x.month]), [[150, "2026-12"]]);
    assert.doesNotMatch(temiz.warnings.join(" "), /elle/);
    await sabitHucre("2027-01", 490);
    const sonraki = await ac("giderler_islemi", g);
    assert.deepEqual(sonraki.money?.map((x) => x.delta), [150]);
    assert.match(sonraki.warnings.join(" "), /Sonraki aylarda Gelir-gider'e elle yazılmış 1 tutar yine sayılır/);
    await sabitHucre("2026-12", 480);
    const k = await ac("giderler_islemi", g);
    assert.deepEqual(k.money ?? [], []);
    assert.match(k.warnings.join(" "), /Aralık 2026 için Gelir-gider'e elle tutar yazılmış; o ayın gideri değişmez/);
    assert.match((await ac("giderler_islemi", g, { dil: "en" })).warnings.join(" "), /December 2026 was entered by hand in Income & expenses; that month’s expense doesn’t change/);
    // Tutar değişmiyorsa hücrenin sözü edilmez
    assert.doesNotMatch((await ac("giderler_islemi", { is: "sabit_gider", kayit: "internet", aciklama: "fiber" })).warnings.join(" "), /elle/);
  });

  test("sabit gider: ileride başlayan giderde kart hatırlatıcının değişeceğini söyler; yazılan kartın gösterdiğidir", async () => {
    await gider({ name: "Depo kirası", startMonth: "2027-01" });
    await hatirlatici({ title: "Depo kirası", dueDate: "2026-12-31", anchorDate: "2026-12-31" });
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "depo kirası", tutar: 650 });
    assert.ok(satirlari(kart).includes("Ödemeler'deki hatırlatıcı: Depo kirası: 600,00 ₺ → 780,00 ₺"), satirlari(kart).join(" | "));
    assert.deepEqual(await hatirlaticiTutari(), [["Depo kirası", 780]]);
    assert.deepEqual((await tablolar()).surum, []);
    // Hesabı olan aydan sonra başlayan değişiklik sürüm yazar: önceki ayın hatırlatıcısı eski tutarda kalır
    await temizle();
    await gider();
    await db.insert(s.months).values({ month: "2026-01", branchId: "tuzla" });
    await sabitHucre("2026-01", 500);
    await hatirlatici();
    const { kart: ileri } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650, ay: "2027-01" });
    assert.doesNotMatch(satirlari(ileri).join(" | "), /hatırlatıcı/);
    assert.deepEqual(await hatirlaticiTutari(), [["İnternet", 600]]);
    assert.deepEqual((await tablolar()).surum, [[1, "2027-01", "aylik", 650]]);
  });

  test("sabit gider: başka şubenin aynı adlı hatırlatıcısı için uyarı çıkmaz", async () => {
    await gider({ name: "Kira", section: "genel", amount: 40_000 });
    await gider({ name: "Kira", section: "genel", amount: 60_000, branchId: "marina" });
    await hatirlatici({ title: "Kira", amount: 48_000, branchId: "tuzla" });
    await hatirlatici({ title: "Kira", amount: 72_000, branchId: "marina" });
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "kira", tutar: 50_000, ad: "Dükkân" });
    assert.ok(satirlari(kart).includes("Ödemeler'deki hatırlatıcı: Kira: 48.000,00 ₺ → 60.000,00 ₺"), satirlari(kart).join(" | "));
    assert.doesNotMatch(kart.warnings.join(" "), /elle yazılmış/);
    assert.ok(satirlari(kart).includes("Ödemeler'deki hatırlatıcı: Kira → Dükkân"), satirlari(kart).join(" | "));
    assert.deepEqual(await hatirlaticiTutari(), [["Dükkân", 60_000], ["Kira", 72_000]]);
  });

  // ------------------------------------------------ hatırlatıcının gideri ve kişiye bağlı kalem

  /** Hatırlatıcılar, kimlik sırasıyla: şube, tutar ve sıradaki gün */
  const hatirlaticilar = async () => (await db.select().from(s.reminders).orderBy(s.reminders.id)).map((h) => [h.branchId, h.amount, h.dueDate]);
  /** Aynı adlı, aynı tutarlı gider iki şubede, her birinin kendi hatırlatıcısıyla */
  const ikiSube = async () => {
    for (const branchId of ["tuzla", "marina"]) {
      await gider({ branchId });
      await hatirlatici({ branchId });
    }
  };
  const ekrandan = async (id: number, amount: number, x: object = {}) => {
    const r = await (await import("../src/server/actions/costs")).saveFixedExpense({ id, name: "İnternet", section: "faturalar", period: "aylik", amount, note: null, effectiveFrom: "2026-12", ...x });
    return r.ok ? duz(r.data.message ?? "") : assert.fail(r.error);
  };
  /** Nakit planının ve "Ödendi"nin gördüğü: hatırlatıcıların verilen (boşsa sıradaki ödeme) aydaki gideri */
  const giderleri = async (ay?: string) => {
    const { eslesmeKayitlari } = await import("../src/server/data/hatirlatici-giderleri");
    const { hatirlaticiGiderleri } = await import("../src/lib/cash-plan");
    const { hatirlaticilar, giderler } = await eslesmeKayitlari(db, [], 2026);
    return hatirlaticilar.map((r) => hatirlaticiGiderleri(hatirlaticilar, giderler)(r, ay ?? r.dueDate.slice(0, 7))?.id ?? null);
  };

  test("sabit gider: ödenen hatırlatıcının günü ekrandan değişince biten gider o ay yine karşılanmış sayılır", async () => {
    await gider({ name: "Kira", section: "genel", amount: 310_000, endMonth: "2026-12" });
    await gider({ name: "Kira", section: "genel", amount: 400_000, startMonth: "2027-01" });
    await hatirlatici({ title: "Kira", amount: 372_000, dueDate: "2026-12-05", anchorDate: "2026-12-05", createdAt: new Date("2026-12-02T09:00:00Z") });
    await odendi(1);
    const [r] = await db.select().from(s.reminders);
    assert.deepEqual([r.dueDate, r.amount], ["2027-01-05", 480_000]);
    const kayit = await (await import("../src/server/actions/reminders")).saveReminder({ id: 1, title: r.title, kind: r.kind, amount: r.amount, dueDate: "2027-01-01", repeat: "monthly", remindDaysBefore: r.remindDaysBefore, note: r.note, active: true });
    assert.ok(kayit.ok, JSON.stringify(kayit));
    assert.equal((await db.select().from(s.reminders))[0].anchorDate, "2027-01-01");
    assert.deepEqual([await giderleri("2026-12"), await giderleri("2027-01")], [[1], [2]]);
  });

  test("sabit gider: Giderler ekranında adı değişen giderin hatırlatıcıları da yeni adı alır, aynı ödeme iki kez sayılmaz", async () => {
    await gider();
    await gider({ branchId: "marina", amount: 800 });
    // Elle açılmış (notsuz), ertelenmiş kopyası, Marina'nın aynı adlısı ve başka adlısı
    await hatirlatici({ note: null, amount: 610 });
    await hatirlatici({ title: "internet", repeat: "none", dueDate: "2026-12-28", anchorDate: "2026-12-28", note: "Ertelendi · asıl tarih 25.11.2026", amount: 610 });
    await hatirlatici({ branchId: "marina", amount: 960 });
    await hatirlatici({ title: "Telefon" });
    const once = await giderleri();
    assert.deepEqual(once, [1, 1, 2, null]);
    const ileti = await ekrandan(1, 500, { name: "Fiber internet" });
    assert.match(ileti, /“İnternet · İşletme geneli” hatırlatıcısının adı da “Fiber internet” oldu/);
    assert.deepEqual((await hatirlaticiTutari()), [["Fiber internet", 610], ["Fiber internet", 610], ["İnternet", 960], ["Telefon", 600]]);
    assert.deepEqual(await giderleri(), once);
    // Yalnız harfleri büyüyen ad eşleşmeyi bozmaz: dokunulmaz
    await ekrandan(2, 800, { name: "INTERNET" });
    assert.deepEqual((await hatirlaticiTutari())[2], ["İnternet", 960]);
  });

  test("sabit gider: Geri al hatırlatıcının adını da döndürür; arada elle değişen ada dokunmaz, sonradan ertelenen kopya da döner", async () => {
    const kur = async () => {
      await temizle();
      await gider();
      await hatirlatici();
      return (await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", ad: "Fiber", tutar: 650 })).kart;
    };
    let kart = await kur();
    assert.deepEqual(await hatirlaticiTutari(), [["Fiber", 780]]);
    const ertelendi = await (await import("../src/server/actions/reminders")).postponeReminder(1, "week");
    assert.ok(ertelendi.ok, JSON.stringify(ertelendi));
    let g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.deepEqual(await hatirlaticiTutari(), [["İnternet", 600], ["İnternet", 600]]);
    assert.deepEqual(await giderleri(), [1, 1]);

    kart = await kur();
    await db.update(s.reminders).set({ title: "Ev interneti" }).where(eq(s.reminders.id, 1));
    g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.deepEqual((await hatirlaticiTutari()).map((h) => h[0]), ["Ev interneti"]);
    assert.match(g.message, /“Ev interneti” hatırlatıcısının adı bu arada değişmiş; ona dokunulmadı/);
  });

  test("sabit gider: arka arkaya gelen aynı adlı iki giderden birinin adı değişince hatırlatıcının öbürüyle bağı sessizce kopmaz", async () => {
    const kira = { name: "Kira", section: "genel" as const };
    const kur = async (x: Partial<typeof s.reminders.$inferInsert> = {}, baslangic = "2027-01") => {
      await temizle();
      await gider({ ...kira, amount: 310_000, endMonth: "2026-12" });
      await gider({ ...kira, amount: 400_000, startMonth: baslangic });
      await hatirlatici({ title: "Kira", amount: 372_000, dueDate: "2026-12-25", anchorDate: "2026-06-25", ...x });
    };
    const adlari = async () => (await hatirlaticiTutari()).map((h) => h[0]);
    const KALDI = /“Kira” hatırlatıcısının adı değişmedi: aynı adlı öbür gideri de karşılıyor\. Nakit planı “Eski kira” giderini ayrıca sayar/;
    // Biten kiranın adı değişiyor: hatırlatıcı sıradaki kiranındır, adı taşınmaz (devir aynı ay içindeyken de)
    await kur();
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "Kira · Tuzla · Aralık 2026 sonunda bitti", ad: "Eski kira" });
    assert.match(kart.warnings.join(" "), KALDI);
    assert.doesNotMatch(satirlari(kart).join(" | "), /hatırlatıcı/);
    assert.deepEqual([await adlari(), await giderleri("2027-01")], [["Kira"], [2]]);
    assert.equal((await geriAl(kart)).status, "undone");
    for (const baslangic of ["2027-01", "2026-12"]) {
      await kur({}, baslangic);
      assert.match(await ekrandan(1, 310_000, { ...kira, name: "Eski kira" }), KALDI);
      assert.deepEqual([await adlari(), await giderleri("2027-01")], [["Kira"], [2]]);
    }
    // Aralık ödenmiş, hatırlatıcı yeni kiraya geçmiş: bu ayın kirası yine onunla karşılanıyordu
    await kur();
    await odendi(1);
    assert.match(await ekrandan(1, 310_000, { ...kira, name: "Eski kira" }), KALDI);
    assert.deepEqual(await adlari(), ["Kira"]);

    // Yeni kiranın adı değişiyor: hatırlatıcı onunla gider, bu ayın ödenmiş kirasının ayrıca sayılacağı söylenir
    await kur();
    await odendi(1);
    const ileti = await ekrandan(2, 400_000, { ...kira, name: "Dükkân kirası", effectiveFrom: "2027-01" });
    assert.match(ileti, /hatırlatıcısının adı da “Dükkân kirası” oldu\. .*“Kira” adlı bir gider daha var; nakit planı onu ayrıca sayar/);
    assert.deepEqual([await adlari(), await giderleri("2027-01")], [["Dükkân kirası"], [2]]);
    // O gidere de yeni ad verilince bağ tamamlanır, uyarı çıkmaz
    assert.doesNotMatch(await ekrandan(1, 310_000, { ...kira, name: "Dükkân kirası" }), /ayrıca sayar/);
    assert.deepEqual([await giderleri("2026-12"), await giderleri("2027-01")], [[1], [2]]);

    // Önceki kira çoktan bittiyse söylenecek bir şey yok
    await kur({ amount: 480_000 }, "2026-10");
    await db.update(s.fixedExpenses).set({ endMonth: "2026-09" }).where(eq(s.fixedExpenses.id, 1));
    assert.doesNotMatch(await ekrandan(2, 400_000, { ...kira, name: "Dükkân kirası" }), /ayrıca sayar|değişmedi/);
    assert.deepEqual(await adlari(), ["Dükkân kirası"]);
  });

  test("sabit gider: Geri al, aynı adlı başka hatırlatıcının sonradan ertelenen ödemesinin adını değiştirmez", async () => {
    await gider();
    await hatirlatici({ branchId: "tuzla" });
    await hatirlatici({ title: "Fiber", branchId: "tuzla", amount: 1_080, note: null });
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", ad: "Fiber" });
    assert.deepEqual(await hatirlaticiTutari(), [["Fiber", 600], ["Fiber", 1_080]]);
    const ertelendi = await (await import("../src/server/actions/reminders")).postponeReminder(2, "week");
    assert.ok(ertelendi.ok, JSON.stringify(ertelendi));
    const g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.deepEqual(await hatirlaticiTutari(), [["İnternet", 600], ["Fiber", 1_080], ["Fiber", 1_080]]);
    assert.doesNotMatch(g.message, /ertelenen/);
  });

  const odendi = async (id: number) => {
    const r = await (await import("../src/server/actions/reminders")).markReminderDone(id);
    assert.ok(r.ok, JSON.stringify(r));
  };

  test("kişiye bağlı kalem: bölümü genel, grubu personel olan giderin ve kategorinin tutarı modele gitmez, Geri al iletisinde de yazılmaz", async () => {
    const [k] = await db.insert(s.expenseCategories).values({ name: "Mehmet ek ödeme", section: "genel", panelGroup: "personel", monthly: true }).returning({ id: s.expenseCategories.id });
    await db.insert(s.expenseEntries).values({ categoryId: k.id, date: "2026-12-05", amount: 7_654, branchId: "tuzla" });
    await gider({ name: "Ayla ücreti", section: "genel", panelGroup: "personel", amount: 4_321 });
    const tutar = /7\.654|4\.321|5\.185|5\.000|6\.000|679|815/;
    for (const kalem of ["mehmet ek ödeme", "ayla ücreti"]) {
      const kart = await ac("nakit_plani_islemi", { is: "tahmin_kalemi", kalem, katilsin: false });
      assert.match(satirlari(kart).join(" | "), tutar);
      assert.match(await modeleGiden(kart), /tutar yalnız kartta/);
      assert.doesNotMatch(await modeleGiden(kart), tutar);
    }
    const hatirlat = await ac("sabit_giderden_hatirlatici", { gider: "ayla ücreti", ilkTarih: "2026-12-25" });
    assert.match(satirlari(hatirlat).join(" | "), /5\.185,20/);
    assert.doesNotMatch(await modeleGiden(hatirlat), tutar);
    await hatirlatici({ title: "Ayla ücreti", amount: 5_185.2 });
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "ayla ücreti", tutar: 5_000 });
    assert.match(satirlari(kart).join(" | "), /hatırlatıcı: Ayla ücreti: 5\.185,20 ₺ → 6\.000,00 ₺/);
    assert.doesNotMatch(await modeleGiden(kart), tutar);
    const g = await geriAl(kart);
    assert.equal(g.message, "Sabit gider değişikliği geri alındı; önceki tutarlar geçerli. Ödemeler'deki “Ayla ücreti” hatırlatıcısı da eski tutarına döndü.");
    assert.deepEqual(await hatirlaticiTutari(), [["Ayla ücreti", 5_185.2]]);
  });

  test("sabit gider: başka şubenin aynı adlı, aynı tutarlı hatırlatıcısı değişmez (kart, Giderler ve Ödendi); şubesiz olan izler", async () => {
    await ikiSube();
    const once = await tablolar();
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650 });
    assert.deepEqual(satirlari(kart).filter((x) => /hatırlatıcı/.test(x)), ["Ödemeler'deki hatırlatıcı: İnternet: 600,00 ₺ → 780,00 ₺"]);
    assert.deepEqual((await hatirlaticilar()).map((h) => h[1]), [780, 600]);
    assert.equal((await geriAl(kart)).status, "undone");
    assert.deepEqual(await tablolar(), once);
    // Ekranın kaydı da öyle: Marina'nınki değişince Tuzla'nınki kalır
    assert.equal(await ekrandan(2, 700).then((m) => m.match(/hatırlatıcısı da güncellendi/g)?.length), 1);
    assert.deepEqual((await hatirlaticilar()).map((h) => h[1]), [600, 840]);
    // Ödendi de kendi şubesinin giderini izler
    await ekrandan(2, 750, { effectiveFrom: "2027-01" });
    await odendi(2);
    await odendi(1);
    assert.deepEqual(await hatirlaticilar(), [["tuzla", 600, "2027-01-25"], ["marina", 900, "2027-01-25"]]);
    await temizle();
    await gider();
    await hatirlatici();
    await ekrandan(1, 650);
    assert.deepEqual(await hatirlaticilar(), [[null, 780, "2026-12-25"]]);
  });

  test("sabit gider: iki şubenin aynı adlı gideri tek planda değişir, Geri al ikisini de döndürür", async () => {
    await ikiSube();
    const once = await tablolar();
    const adim = (sube: string) => ({ islem: "sabit_gider_kaydet", girdi: JSON.stringify({ kayit: "internet", tutar: 650, sube }) });
    const kart = await plan.planSteps(ali as never, { adimlar: [adim("Tuzla"), adim("Marina")] }, { scope: ALL_BRANCHES });
    const out = await onayla(kart);
    assert.equal(out.status, "done", out.message);
    assert.deepEqual((await hatirlaticilar()).map((h) => h[1]), [780, 780]);
    const g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.deepEqual(await tablolar(), once);
  });

  test("sabit gider: birden çok hatırlatıcı değişince kart ve iletiler şubelerini yazar", async () => {
    await gider({ branchId: null });
    await hatirlatici({ branchId: "tuzla" });
    await hatirlatici({ branchId: "marina" });
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650, ad: "Fiber" }, { kapsam: ALL_BRANCHES });
    assert.deepEqual(satirlari(kart).filter((x) => /hatırlatıcı/.test(x)), [
      "Ödemeler'deki hatırlatıcı: İnternet · Tuzla → Fiber",
      "Ödemeler'deki hatırlatıcı: İnternet · Marina → Fiber",
      "Ödemeler'deki hatırlatıcı: İnternet · Tuzla: 600,00 ₺ → 780,00 ₺",
      "Ödemeler'deki hatırlatıcı: İnternet · Marina: 600,00 ₺ → 780,00 ₺",
    ]);
    const g = await geriAl(kart);
    assert.match(duz(g.message), /“İnternet · Tuzla” hatırlatıcısı da eski tutarına döndü: 600 ₺\. .*“İnternet · Marina” hatırlatıcısı da eski/);
    await hatirlatici();
    const ileti = await ekrandan(1, 700);
    for (const sube of ["Tuzla", "Marina", "İşletme geneli"]) assert.ok(ileti.includes(`“İnternet · ${sube}” hatırlatıcısı da güncellendi: 600 ₺ → 840 ₺`), ileti);
  });

  test("sabit gider: ileriki aydan değişen tutarı kart hatırlatıcı için de söyler; arada Ödendi denirse Geri al hatırlatıcıyı döndürür", async () => {
    const kur = async () => {
      await temizle();
      await gider();
      await sabitHucre("2026-01", 500);
      await hatirlatici();
      return (await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650, ay: "2027-01" })).kart;
    };
    let kart = await kur();
    assert.match(duz(kart.warnings.join(" ")), /“İnternet” hatırlatıcısı Ocak 2027 itibarıyla 780,00 ₺ \(KDV dahil\) sayılır/);
    assert.deepEqual(await hatirlaticilar(), [[null, 600, "2026-12-25"]]);
    // Hatırlatıcıya hiç dokunulmadıysa iletide sözü edilmez
    assert.doesNotMatch((await geriAl(kart)).message, /hatırlatıcı/);

    kart = await kur();
    await odendi(1);
    assert.deepEqual(await hatirlaticilar(), [[null, 780, "2027-01-25"]]);
    let g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.match(duz(g.message), /“İnternet” hatırlatıcısı da eski tutarına döndü: 600 ₺/);
    assert.deepEqual(await hatirlaticilar(), [[null, 600, "2027-01-25"]]);

    kart = await kur();
    await odendi(1);
    await db.update(s.reminders).set({ amount: 900 });
    g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.match(g.message, /“İnternet” hatırlatıcısının tutarı bu arada değişmiş; ona dokunulmadı/);
    assert.deepEqual(await hatirlaticilar(), [[null, 900, "2027-01-25"]]);
  });

  test("sabit gider: onayın değiştirdiği hatırlatıcı arada ödendiyse Geri al o ayın eski tutarını yazar", async () => {
    await gider();
    await sabitHucre("2026-01", 500);
    await surum("2027-01", 700)();
    await hatirlatici();
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650 });
    assert.deepEqual(await hatirlaticilar(), [[null, 780, "2026-12-25"]]);
    await odendi(1);
    // Ocak'ın tutarı karttan önce de 700'dü (KDV dahil 840): Geri al onu 600'e çekmez
    assert.deepEqual(await hatirlaticilar(), [[null, 840, "2027-01-25"]]);
    const g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.deepEqual(await hatirlaticilar(), [[null, 840, "2027-01-25"]]);
    assert.doesNotMatch(g.message, /hatırlatıcı/);
  });

  test("sabit gider: Geri al ile başka giderin kaydı aynı hatırlatıcılarda aynı anda: ölü kilit yok", async () => {
    await gider();
    await gider({ branchId: "marina" });
    await hatirlatici();
    await hatirlatici();
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650 });
    await ekrandan(2, 650);
    // Hatırlatıcılar Marina'ya taşındı: artık öbür giderin
    await db.update(s.reminders).set({ branchId: "marina" });
    // Satır yeniden yazılınca tablodaki sırası kimlik sırası olmaktan çıkar
    await db.update(s.reminders).set({ dueDate: "2026-12-26" }).where(eq(s.reminders.id, 1));
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    const [ekran, geri] = await raceOnRequest(url.href, 2, () => ekrandan(2, 700), () => geriAl(kart), { tablo: "reminders" });
    assert.ok(ekran.status === "fulfilled", JSON.stringify(ekran));
    assert.ok(geri.status === "fulfilled" && (geri.value as OpOutcome).status === "undone", JSON.stringify(geri));
  });

  test("sabit gider: işletme genelinin kendi gideri varken onun hatırlatıcısı şubenin kartında anılmaz ve değişmez", async () => {
    await gider({ name: "Kira", section: "genel", amount: 40_000 });
    await gider({ name: "Kira", section: "genel", amount: 60_000, branchId: null });
    await hatirlatici({ title: "Kira", amount: 48_000, branchId: "tuzla" });
    await hatirlatici({ title: "Kira", amount: 72_000 });
    const g = { is: "sabit_gider", kayit: "Kira · Tuzla", tutar: 50_000 };
    const kart = await ac("giderler_islemi", { ...g, ad: "Dükkân" });
    assert.doesNotMatch(kart.warnings.join(" "), /elle yazılmış/);
    assert.equal(satirlari(kart).filter((x) => /hatırlatıcı: Kira( · \S+)? → Dükkân/.test(x)).length, 1, satirlari(kart).join(" | "));
    // Ekranın iletisi de uyarmaz
    assert.doesNotMatch(await ekrandan(1, 45_000, { name: "Kira", section: "genel" }), /kontrol edin/);
    // İşletme genelininki biter: hatırlatıcısı, kendi hatırlatıcısı olan Tuzla'nın giderine geçmez
    await db.update(s.fixedExpenses).set({ endMonth: "2026-10" }).where(eq(s.fixedExpenses.id, 2));
    assert.doesNotMatch((await ac("giderler_islemi", { ...g, kayit: "kira" })).warnings.join(" "), /elle yazılmış/);
    // Elle yazılmış tutar kendi giderinde yine uyarılır
    await db.update(s.reminders).set({ amount: 55_000 }).where(eq(s.reminders.id, 1));
    assert.match((await ac("giderler_islemi", { ...g, kayit: "kira" })).warnings.join(" "), /elle yazılmış/);
  });

  test("sabit gider: şubesiz hatırlatıcı yalnız sahibi olan giderin kartında anılır ve değişir", async () => {
    await gider();
    await gider({ branchId: "marina" });
    await hatirlatici();
    // Sahibi Tuzla'nınki (küçük kimlik); nakit planı 600 ödemeyi sürdürür
    const marina = { is: "sabit_gider", kayit: "internet", tutar: 650 };
    for (const ay of ["2027-01", "2026-12"]) {
      const { kart } = await yap("giderler_islemi", { ...marina, ay }, { kapsam: "marina" });
      assert.doesNotMatch([...satirlari(kart), ...kart.warnings].join(" | "), /hatırlatıcı/i);
      assert.deepEqual(await hatirlaticilar(), [[null, 600, "2026-12-25"]]);
    }
    await odendi(1);
    assert.deepEqual(await hatirlaticilar(), [[null, 600, "2027-01-25"]]);
    await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 700, ay: "2026-12" });
    assert.deepEqual(await hatirlaticilar(), [[null, 840, "2027-01-25"]]);
  });

  test("sabit gider: biten ya da başlayacak gider hatırlatıcının sahibi sayılmaz (kart ve Ödendi); biten giderin yerini başlayan alır", async () => {
    // Haziran'da başlayacak Tuzla kirası: hatırlatıcı bugün süren işletme geneli kiranın
    await gider({ name: "Kira", section: "genel", amount: 60_000, startMonth: "2027-06" });
    await gider({ name: "Kira", section: "genel", amount: 40_000, branchId: null });
    await hatirlatici({ title: "Kira", amount: 48_000, branchId: "tuzla" });
    await ekrandan(2, 45_000, { name: "Kira", section: "genel", effectiveFrom: "2026-12" });
    assert.deepEqual((await hatirlaticilar()).map((h) => h[1]), [54_000]);
    assert.doesNotMatch(await ekrandan(1, 70_000, { name: "Kira", section: "genel", effectiveFrom: "2027-06" }), /hatırlatıcı/);
    await ekrandan(2, 50_000, { name: "Kira", section: "genel", effectiveFrom: "2027-01" });
    await odendi(1);
    assert.deepEqual(await hatirlaticilar(), [["tuzla", 60_000, "2027-01-25"]]);

    // Aralık'ta biten işletme geneli internet, Ocak'ta başlayan Tuzla'nınki: Ödendi yenisinin tutarına geçer
    await temizle();
    await gider({ branchId: null, endMonth: "2026-12" });
    await gider({ amount: 700, startMonth: "2027-01" });
    await hatirlatici();
    assert.doesNotMatch(await ekrandan(1, 550, { effectiveFrom: "2027-02" }), /hatırlatıcı/);
    await odendi(1);
    assert.deepEqual(await hatirlaticilar(), [[null, 840, "2027-01-25"]]);
  });

  test("sabit gider: biten giderin hatırlatıcısı, kendi hatırlatıcısı olan gidere geçmez (Ödendi, kart ve Giderler)", async () => {
    for (const [biten, suren] of [[null, "tuzla"], ["marina", null]] as const) {
      await temizle();
      await gider({ branchId: biten, endMonth: "2026-12" });
      await gider({ branchId: suren, amount: 1_600 });
      await hatirlatici({ branchId: biten });
      await hatirlatici({ branchId: suren, amount: 1_920 });
      await odendi(1);
      assert.deepEqual(await hatirlaticilar(), [[biten, 600, "2027-01-25"], [suren, 1_920, "2026-12-25"]]);
      // Ocak'taki biten giderin hatırlatıcısı süren giderin değişikliğinden etkilenmez
      const ileti = await ekrandan(2, 1_700, { effectiveFrom: "2026-12" });
      assert.deepEqual(await hatirlaticilar(), [[biten, 600, "2027-01-25"], [suren, 2_040, "2026-12-25"]]);
      assert.equal(ileti.match(/hatırlatıcısı/g)?.length, 1, ileti);
      // Yerine başlayan gider de kendi hatırlatıcısıyla sürüyorsa aynı
      await temizle();
      await gider({ branchId: biten, endMonth: "2026-12" });
      await gider({ branchId: suren, amount: 1_600, startMonth: "2027-01" });
      await hatirlatici({ branchId: biten });
      await hatirlatici({ branchId: suren, amount: 1_920, dueDate: "2027-01-05", anchorDate: "2027-01-05", note: null });
      await odendi(1);
      assert.deepEqual((await hatirlaticilar())[0], [biten, 600, "2027-01-25"]);
    }
  });

  test("sabit gider: dönem ilerlediyse Geri al yalnız o ayın tutarını döndürür; elle yazılan eski tutar ve başka gidere geçen hatırlatıcı kalır", async () => {
    await gider();
    await surum("2027-01", 700)();
    await hatirlatici();
    let { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 900, ay: "2027-02" });
    await odendi(1);
    assert.deepEqual(await hatirlaticilar(), [[null, 840, "2027-01-25"]]);
    await db.update(s.reminders).set({ amount: 600 });
    let g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.deepEqual(await hatirlaticilar(), [[null, 600, "2027-01-25"]]);

    // Kartın değiştirdiği ayda da: Ocak'ın tutarı 1.080, kişi 840 yazmış
    await temizle();
    await gider();
    await surum("2027-01", 700)();
    await hatirlatici();
    ({ kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 900, ay: "2027-02" }));
    await odendi(1);
    await odendi(1);
    assert.deepEqual(await hatirlaticilar(), [[null, 1_080, "2027-02-25"]]);
    await db.update(s.reminders).set({ amount: 840 });
    g = await geriAl(kart);
    assert.deepEqual(await hatirlaticilar(), [[null, 840, "2027-02-25"]]);

    // Aralık'ta biten giderin yerine Ocak'ta başlayan: Ocak'ın hatırlatıcısı artık onun, Geri al dokunmaz
    await temizle();
    await gider({ branchId: null, endMonth: "2026-12" });
    await gider({ amount: 650, startMonth: "2027-01" });
    await hatirlatici();
    ({ kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650, sube: "İşletme geneli" }));
    assert.deepEqual(await hatirlaticilar(), [[null, 780, "2026-12-25"]]);
    await odendi(1);
    g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.deepEqual(await hatirlaticilar(), [[null, 780, "2027-01-25"]]);
    assert.doesNotMatch(g.message, /hatırlatıcı/);
  });

  test("sabit gider: arada Ödendi denmiş hatırlatıcı, tutarı boşalmış ya da dönemi ileride değişmiş olsa da Geri al'da o ayın eski tutarını alır", async () => {
    const kur = async (...surumler: [string, number][]) => {
      await temizle();
      await gider();
      await sabitHucre("2026-01", 500);
      for (const [ay, tutar] of surumler) await surum(ay, tutar)();
      await hatirlatici();
    };
    const durum = async (kart: OpCard, beklenen: unknown[]) => {
      const g = await geriAl(kart);
      assert.equal(g.status, "undone", g.message);
      assert.deepEqual(await hatirlaticilar(), [beklenen]);
      return duz(g.message);
    };
    // Aralık'tan yıllık: tutar boşalır; Ocak'ta eski gider 700'dü (KDV dahil 840)
    await kur(["2027-01", 700]);
    let { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", donem: "yillik", tutar: 6_000 });
    assert.deepEqual(await hatirlaticilar(), [[null, null, "2026-12-25"]]);
    await odendi(1);
    assert.match(await durum(kart, [null, 840, "2027-01-25"]), /“İnternet” hatırlatıcısı da eski tutarına döndü: 840 ₺/);

    // Ocak'ın zammı karttan kaldırıldı (Ocak'tan 500), Ödendi: Ocak'ın eski tutarı 840'tı
    await kur(["2027-01", 700]);
    ({ kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 500, ay: "2027-01" }));
    await odendi(1);
    assert.deepEqual(await hatirlaticilar(), [[null, 600, "2027-01-25"]]);
    await durum(kart, [null, 840, "2027-01-25"]);

    // Dönem ileriki aydan değişti (Ocak'tan yıllık): Ödendi tutarı taşıyamaz; Şubat'ın eski tutarı 1.080'di
    await kur(["2027-02", 900]);
    ({ kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", donem: "yillik", tutar: 6_000, ay: "2027-01" }));
    await odendi(1);
    await odendi(1);
    assert.deepEqual(await hatirlaticilar(), [[null, 600, "2027-02-25"]]);
    assert.match(await durum(kart, [null, 1_080, "2027-02-25"]), /“İnternet” hatırlatıcısı da eski tutarına döndü: 1\.080 ₺/);

    // Hiçbir şey ödenmediyse hatırlatıcının sözü edilmez
    await kur();
    ({ kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", donem: "yillik", tutar: 6_000, ay: "2027-01" }));
    assert.doesNotMatch(await durum(kart, [null, 600, "2026-12-25"]), /hatırlatıcı/);
  });

  test("sabit gider: Geri al, onaydan sonra ertelenmiş ödemenin tek seferlik kopyasını da döndürür; elle değişmişine ve eskisine dokunmaz", async () => {
    const ertele = async (id: number) => {
      const r = await (await import("../src/server/actions/reminders")).postponeReminder(id, "week");
      assert.ok(r.ok, JSON.stringify(r));
    };
    const kur = async () => {
      await temizle();
      await gider();
      await hatirlatici();
    };
    const kartYap = async () => (await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650 })).kart;
    await kur();
    let kart = await kartYap();
    await ertele(1);
    assert.deepEqual(await hatirlaticilar(), [[null, 780, "2027-01-25"], [null, 780, "2027-01-01"]]);
    let g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.deepEqual(await hatirlaticilar(), [[null, 600, "2027-01-25"], [null, 600, "2027-01-01"]]);
    assert.match(duz(g.message), /“İnternet” hatırlatıcısı da eski tutarına döndü: 600 ₺\. .*“İnternet \(ertelenen, 1 Ocak 2027\)” hatırlatıcısı da eski tutarına döndü: 600 ₺/);

    // Ertelenenin tutarı elle değişti: dokunulmaz, ileti söyler
    await kur();
    kart = await kartYap();
    await ertele(1);
    await db.update(s.reminders).set({ amount: 700 }).where(eq(s.reminders.id, 2));
    g = await geriAl(kart);
    assert.deepEqual(await hatirlaticilar(), [[null, 600, "2027-01-25"], [null, 700, "2027-01-01"]]);
    assert.match(g.message, /“İnternet \(ertelenen, 1 Ocak 2027\)” hatırlatıcısının tutarı bu arada değişmiş; ona dokunulmadı/);

    // Onaydan önce ertelenmiş ödeme kartın değil: ne değişir ne anılır
    await kur();
    await ertele(1);
    kart = await kartYap();
    assert.deepEqual(await hatirlaticilar(), [[null, 780, "2027-01-25"], [null, 600, "2027-01-01"]]);
    await db.update(s.reminders).set({ amount: 610 }).where(eq(s.reminders.id, 2));
    g = await geriAl(kart);
    assert.deepEqual(await hatirlaticilar(), [[null, 600, "2027-01-25"], [null, 610, "2027-01-01"]]);
    assert.doesNotMatch(g.message, /ertelenen/);
  });

  test("sabit gider: Geri al, kartın yazdığından bir liradan az farkla elle değişmiş hatırlatıcıyı ezmez", async () => {
    await gider();
    await hatirlatici();
    const { kart } = await yap("giderler_islemi", { is: "sabit_gider", kayit: "internet", tutar: 650.5 });
    assert.deepEqual((await hatirlaticilar()).map((h) => h[1]), [780.6]);
    await db.update(s.reminders).set({ amount: 780 });
    const g = await geriAl(kart);
    assert.equal(g.status, "undone", g.message);
    assert.deepEqual((await hatirlaticilar()).map((h) => h[1]), [780]);
    assert.match(g.message, /“İnternet” hatırlatıcısının tutarı bu arada değişmiş; ona dokunulmadı/);
  });

  test("sabit gideri bitir: bitiş kalkınca yeniden giren aylar yazılır; kapalı ayı değiştiren, çok eski ve başlangıçtan önceki ay reddedilir", async () => {
    await gider({ endMonth: "2026-10", active: false });
    const g = { is: "sabit_gider_bitir", kayit: "internet" };
    const { kart } = await yap("giderler_islemi", { ...g, ay: null });
    assert.match(kart.warnings.join(" "), /Kasım 2026 – Aralık 2026 yeniden hesaba girer/);
    assert.deepEqual((await tablolar()).gider.map((x) => [x.endMonth, x.active]), [[null, true]]);
    assert.equal((await geriAl(kart)).status, "undone");
    assert.deepEqual((await tablolar()).gider.map((x) => [x.endMonth, x.active]), [["2026-10", false]]);
    await ayKapat("2026-11")();
    assert.match((await acilmaz("giderler_islemi", { ...g, ay: null })).message, /Kasım 2026/);
    assert.match((await acilmaz("giderler_islemi", { ...g, ay: "2026-09" })).message, /en erken Kasım 2026/);
    await gider({ name: "Yeni hat", startMonth: "2026-12" });
    assert.match((await acilmaz("giderler_islemi", { is: "sabit_gider_bitir", kayit: "yeni hat", ay: "2026-11" })).message, /başladığı aydan/);
    await acilmaz("giderler_islemi", { is: "sabit_gider_bitir", kayit: "yeni hat" });
  });

  test("sabit gideri bitir: kart açıkken kapanan ayın hesabı değişecekse yazılmaz", async () => {
    await gider({ endMonth: "2026-10", active: false });
    for (const arada of [false, true]) {
      await ayKapat()();
      const k = await ac("giderler_islemi", { is: "sabit_gider_bitir", kayit: "internet", ay: null });
      const out = arada ? await aradaBuOlurken("sabit_gider_bitir", ayKapat("2026-11"), k) : (await ayKapat("2026-11")(), await onayla(k));
      assert.notEqual(out.status, "done");
      assert.equal((await tablolar()).gider[0].endMonth, "2026-10");
    }
  });

  // ------------------------------------------------ yatırım

  test("yatırım: işletme geneli açıkça seçilir, ileri tarih ve eksik alan reddedilir; serbest metinli eski dönem korunur", async () => {
    const g = { is: "yatirim", ad: "Tabela", tutar: 12_000, tarih: "2026-12" };
    const { kart } = await yap("giderler_islemi", { ...g, sube: "İşletme geneli" });
    assert.ok(satirlari(kart).includes("Şube: İşletme geneli"), satirlari(kart).join());
    assert.deepEqual((await tablolar()).yatirim.map((y) => [y.date, y.branchId]), [["2026-12", null]]);
    await acilmaz("giderler_islemi", { ...g, ad: "Tente" }, { kapsam: ALL_BRANCHES });
    assert.match((await acilmaz("giderler_islemi", { ...g, ad: "Tente", tarih: "2027-01" })).message, /ileri olamaz/);
    assert.match((await acilmaz("giderler_islemi", { ...g, ad: "Tente", tarih: "2026-12-19" })).message, /ileri olamaz/);
    assert.match((await acilmaz("giderler_islemi", { is: "yatirim", ad: "Tente" })).message, /tutarı, tarihi/);
    await yatirim({ name: "Koltuklar", date: "yaz 2025" });
    await yap("giderler_islemi", { is: "yatirim", kayit: "koltuklar", tutar: 91_000 });
    assert.equal((await tablolar()).yatirim[1].date, "yaz 2025");
  });

  // ------------------------------------------------ kasa e-postası

  test("kasa e-postası: gönderilmiş, hiç denenmemiş, alıcısız ve olmayan raporda kart açılmaz; adres karta yazılmaz", async () => {
    const g = { gun: "2026-12-17" };
    await rapor("sent")();
    assert.match((await acilmaz("kasa_epostasini_yeniden_gonder", g)).message, /zaten gönderildi/);
    await db.update(s.cashReports).set({ emailStatus: null });
    assert.match((await acilmaz("kasa_epostasini_yeniden_gonder", g)).message, /gönderilemeyen bir e-postası yok/);
    await db.update(s.cashReports).set({ emailStatus: "failed" });
    const k = await ac("kasa_epostasini_yeniden_gonder", g);
    assert.doesNotMatch(JSON.stringify([k, await planSatiri(k.id)]), /ornek\.test/);
    await alicilar("ayse@test.local");
    assert.match((await acilmaz("kasa_epostasini_yeniden_gonder", g)).message, /hiçbirine/);
    await alicilar();
    assert.match((await acilmaz("kasa_epostasini_yeniden_gonder", g)).message, /kapalı ya da alıcısı yok/);
    assert.match((await acilmaz("kasa_epostasini_yeniden_gonder", { gun: "2026-12-16" })).message, /kasa raporu yok/);
    await acilmaz("kasa_epostasini_yeniden_gonder", { ...g, sube: "Marina" });
  });

  test("kasa e-postası: sağlayıcı reddederse başarı sayılmaz ve ileti adres taşımaz", async () => {
    await rapor()();
    const k = await ac("kasa_epostasini_yeniden_gonder", { gun: "2026-12-17" });
    epostaDuser = true;
    const out = await onayla(k);
    assert.equal(out.status, "failed", out.message);
    assert.match(out.message, /gönderilemedi/);
    assert.doesNotMatch(out.message, /@/);
    assert.deepEqual((await tablolar()).rapor, [["2026-12-17", "failed", 1]]);
    epostaDuser = false;
    const tekrar = await onayla(await ac("kasa_epostasini_yeniden_gonder", { gun: "2026-12-17" }));
    assert.deepEqual([tekrar.status, tekrar.message], ["done", "Kasa raporu 2 kişiye gönderildi."]);
  });
});
