// Panel asistanının var olan hatırlatıcı, fatura ve faturası beklenen kasadan alım kartları gerçek Postgres'te ve gerçek
// eylemlerle (T24; docs/ASISTAN-ISLEMLER.md § 1.22, § 2.4): kart eskiyi ve yeniyi gösterir, hiçbir şey yazmaz; onay bir kez
// yazar ve yeniden okununca tutar; kartın gördüğü bir alan değiştiyse hiçbir şey yazılmaz; Geri al bütün sütunları eski
// hâline döndürür, kayıt sonradan değiştiyse, bir saat geçtiyse ve ikinci kez reddedilir; iki uyan kayıt sorulur; müdür,
// personel, şubelerle sınırlı yönetici ve yabancı para birimli şube reddedilir; hiçbir tabloda satır eksilmez; kart İngilizce
// de açılır. Oturum ve next/cache taklit edilir, saat 18 Aralık 2026 Cuma'da durur; Claude'a istek gitmez.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır (ör. postgres://postgres:postgres@localhost:5432/lm_asistan). Test o sunucuda
// kendi geçici veritabanını (lm_asistan_odeme_<pid>) açar, sonunda siler.
// Çalıştırma: ASISTAN_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/lm_asistan npx tsx --test tests/asistan-odeme-kartlari-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, mock, test } from "node:test";

import { and, eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { QuestionError } from "../src/lib/assistant/ask";
import { islemeCevir, OP_GRUPLARI, type OpAracAdi, type OpName } from "../src/lib/assistant/op-specs";
import { lineText, OP_IKINCI_EN_AZ_MS, OP_UNDO_MS, type OpCard, type OpOutcome, type OpVerify } from "../src/lib/assistant/ops";
import { tabloSinifi } from "../src/lib/assistant/sorma-sinifi";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import type { AssistantTurn } from "../src/lib/assistant/protocol";
import type { Dil } from "../src/lib/dil";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { isPanelAssistantVia } from "../src/lib/activity-via";
import * as s from "../src/server/db/schema";
import { ikiOnayli } from "./helpers/asistan-onay";
import { dalCapabilities } from "./helpers/dal-stub";
import { GOODS_CATEGORIES, SEED_CATEGORIES } from "./helpers/fatura-kategorileri";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_odeme_${process.pid}`;
/** 18 Aralık 2026 Cuma, İstanbul 12.00 */
const NOW = "2026-12-18T12:00:00+03:00";
const HANDLED = "cashOuts.invoiceHandled";

type Kisi = { id: number; name: string; role: "admin" | "manager" | "staff"; branchId?: string | null; subeKapsami?: string[]; anaIsletme?: boolean; locale?: Dil };

const GIDER = SEED_CATEGORIES.filter((c) => c.role === "gider");
const KOMISYON = SEED_CATEGORIES.find((c) => c.role === "komisyon")!;
const KAFE_DISI = SEED_CATEGORIES.find((c) => c.role === "kafe_disi")!;
const MAL = SEED_CATEGORIES.find((c) => c.key === GOODS_CATEGORIES[0])!;

describe("asistanın hatırlatıcı, fatura ve kasadan alım kartları: veritabanında", { skip: !SERVER_URL && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  let reminders: typeof import("../src/server/actions/reminders");
  let invoices: typeof import("../src/server/actions/invoices");
  let alimlar: typeof import("../src/server/actions/cash-out-invoices");
  const ali: Kisi = { id: 0, name: "Ali Yönetici", role: "admin" };
  const mert: Kisi = { id: 0, name: "Mert Müdür", role: "manager", branchId: "tuzla" };
  const ayse: Kisi = { id: 0, name: "Ayşe", role: "staff", branchId: "tuzla" };
  /** Oturumdaki kişi (eylemlerin requireAdmin'i bunu döner) */
  let me: Kisi = ali;
  let market = 0;

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "asistan-odeme-kartlari-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
    delete process.env.LAFFOGATO_URL;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    const oturum = async () => ({ ...me, branchId: me.branchId ?? null });
    stub(require.resolve("../src/server/auth/dal"), {
      requireAdmin: async () => {
        if (me.role !== "admin") throw new Error("NEXT_REDIRECT yönetici değil");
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
    await db.insert(s.expenseCategories).values([{ name: "Market", section: "genel" }, { name: "Onarım", section: "genel" }]).onConflictDoNothing();
    market = (await db.select().from(s.expenseCategories).where(eq(s.expenseCategories.name, "Market")))[0].id;
    plan = await import("../src/server/assistant-ops/plan");
    confirm = ikiOnayli(await import("../src/server/assistant-ops/confirm"));
    reminders = await import("../src/server/actions/reminders");
    invoices = await import("../src/server/actions/invoices");
    alimlar = await import("../src/server/actions/cash-out-invoices");
  });

  after(async () => {
    mock.timers.reset();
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

  /** Boş tablolar: her senaryo kendi kaydıyla */
  async function temizle() {
    await db.execute(sql`truncate reminders, invoices, cash_outs, expense_entries, fixed_expenses, fixed_expense_versions, supplier_entries, suppliers, assistant_ops, activity_log, ingredients, parasut_product_links restart identity cascade`);
    await db.delete(s.integrationState).where(inArray(s.integrationState.key, [HANDLED, "donem.kapali", "payments.recent", "invoices.stockOnlyAccepted", "notify.settings", "parasut.prices"]));
    await db.update(s.expenseCategories).set({ active: true });
  }

  const durum = async <T,>(key: string): Promise<T | null> => ((await db.select().from(s.integrationState).where(eq(s.integrationState.key, key)))[0]?.value as T | undefined) ?? null;
  const durumYaz = (key: string, value: unknown) => db.insert(s.integrationState).values({ key, value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  const ayKapat = (...aylar: string[]) => durumYaz("donem.kapali", { months: Object.fromEntries(aylar.map((a) => [a, { at: "2099-01-01T00:00:00.000Z", by: "Ali" }])) });

  /** Kartların dokunabildiği bütün tablolar, bütün sütunlarıyla */
  const tablolar = async () => ({
    hatirlatici: await db.select().from(s.reminders).orderBy(s.reminders.id),
    fatura: await db.select().from(s.invoices).orderBy(s.invoices.id),
    kasa: await db.select().from(s.cashOuts).orderBy(s.cashOuts.id),
    gider: await db.select().from(s.expenseEntries).orderBy(s.expenseEntries.id),
    sabit: await db.select().from(s.fixedExpenses).orderBy(s.fixedExpenses.id),
    cari: await db.select().from(s.supplierEntries).orderBy(s.supplierEntries.id),
    isaret: ((await durum<{ id: number; by: string; invoiceId?: number }[]>(HANDLED)) ?? []).map(({ id, by, invoiceId }) => ({ id, by, ...(invoiceId ? { invoiceId } : {}) })),
    kalsin: (await durum<number[]>("invoices.stockOnlyAccepted")) ?? [],
  });
  type Tablolar = Awaited<ReturnType<typeof tablolar>>;
  const TABLOLAR = ["hatirlatici", "fatura", "kasa", "gider", "sabit", "cari"] as const;
  /** Hiçbir tabloda satır eksilmez: silen yol yok */
  const eksilmedi = (once: Tablolar, sonra: Tablolar, ne: string) => {
    for (const t of TABLOLAR) assert.ok(sonra[t].length >= once[t].length, `${ne}: ${t} ${once[t].length} → ${sonra[t].length}`);
  };

  const ac = (arac: OpAracAdi, girdi: unknown, x: { kim?: Kisi; kapsam?: string; dil?: Dil; turns?: AssistantTurn[] } = {}): Promise<OpCard> => plan.planOp((x.kim ?? ali) as never, arac, girdi, { scope: x.kapsam ?? "tuzla", dil: x.dil, turns: x.turns });
  const onayla = (kart: OpCard, x: { dil?: Dil; now?: Date } = {}): Promise<OpOutcome> => confirm.confirmOp(me as never, kart.id, x.now, [], x.dil);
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
  /** Yazımı veritabanında düşürür: `kosul` tutan satır güncellenemez (yarıda kalan Geri al) */
  async function yazilamazken<T>(tablo: "reminders" | "invoices", kosul: string, is: () => Promise<T>): Promise<T> {
    await db.execute(sql.raw(`create or replace function t24_dur() returns trigger language plpgsql as $$ begin raise exception 'test: yazılamaz'; end $$; create trigger t24_dur before update on ${tablo} for each row when (${kosul}) execute function t24_dur()`));
    const hata = mock.method(console, "error", () => {});
    try {
      return await is();
    } finally {
      hata.mock.restore();
      await db.execute(sql.raw(`drop trigger t24_dur on ${tablo}`));
    }
  }
  const uyarilari = async (arac: OpAracAdi, girdi: unknown, x: Parameters<typeof ac>[2] = {}) => (await ac(arac, girdi, x)).warnings.map(duz);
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
  async function acilmaz(arac: OpAracAdi, girdi: unknown, x: { kim?: Kisi; kapsam?: string; dil?: Dil; turns?: AssistantTurn[] } = {}) {
    const [satir, once] = [await planSayisi(), await tablolar()];
    try {
      await ac(arac, girdi, x);
    } catch (e) {
      assert.ok(e instanceof ToolInputError, String(e));
      assert.equal(await planSayisi(), satir, "plan yazılmaz");
      assert.deepEqual(await tablolar(), once);
      return { message: e.message, secenek: e instanceof QuestionError ? e.question.options.map((o) => o.label) : null, soru: e instanceof QuestionError ? e.question : null };
    }
    return assert.fail(`${arac}: kart açıldı`);
  }
  /** Tutarın bölünmez boşluğu düz boşluk olarak karşılaştırılır */
  const duz = (t: string) => t.replace(/\u00a0/g, " ");

  // ------------------------------------------------ kayıtlar

  const hatirlatici = async (x: Partial<typeof s.reminders.$inferInsert> = {}) => {
    const dueDate = x.dueDate ?? "2027-01-12";
    return (await db.insert(s.reminders).values({ title: "Yazılım ücreti", kind: "odeme", amount: 900, anchorDate: dueDate, repeat: "monthly", branchId: "tuzla", ...x, dueDate }).returning())[0];
  };
  const hatirlaticiSatiri = async (id: number) => (await db.select().from(s.reminders).where(eq(s.reminders.id, id)))[0];
  const fatura = async (x: Partial<typeof s.invoices.$inferInsert> = {}) =>
    (await db.insert(s.invoices).values({ date: "2026-12-02", supplier: "Kuzey Süt", invoiceNo: "KS-104", category: MAL.key, amount: 600, payable: 600, unpaid: true, dueDate: "2027-01-10", ...x }).returning())[0];
  const faturaSatiri = async (id: number) => (await db.select().from(s.invoices).where(eq(s.invoices.id, id)))[0];
  const kasadanAlim = async (x: Partial<typeof s.cashOuts.$inferInsert> = {}) =>
    (await db.insert(s.cashOuts).values({ branchId: "tuzla", date: "2026-12-04", kind: "harcama", amount: 480, store: "Köşe Yapı", description: "Ampul", docType: "e_arsiv", createdByName: "Ayşe", ...x }).returning())[0];
  /** Komisyon kategorisinde, kalemi hammaddeye bağlı fatura: stoğa girer, gelir-gidere girmez (kontrolde kalır) */
  async function stokluFatura(x: Partial<typeof s.invoices.$inferInsert> = {}, bag: Partial<typeof s.parasutProductLinks.$inferInsert> = {}) {
    const f = await fatura({ supplier: "Aracı Pazar", invoiceNo: "AP-7", category: KOMISYON.key, needsReview: true, ...x });
    const [ing] = await db.insert(s.ingredients).values({ name: `Bağlı Süt ${f.id}-${Math.round(performance.now() * 1000)}`, category: "Süt", packageDesc: "1 L", packagePrice: 100, packageSize: 1000, unit: "ml", countUnit: "LT", countGroup: "SÜT", priceSource: "manual", sortOrder: 1 }).returning();
    const productKey = `araci|sut-${ing.id}`;
    await db.insert(s.parasutBillLines).values({ invoiceId: f.id, externalId: `t24-${ing.id}`, productKey, productName: "SÜT 1 L", quantity: 1, unit: "Adet", unitPrice: 600, netTotal: 600 });
    await db.insert(s.parasutProductLinks).values({ productKey, productName: "SÜT 1 L", ingredientId: ing.id, factor: 1000, ...bag });
    return f;
  }

  // ------------------------------------------------ on kart, ortak kurallar

  interface Vaka {
    kur: () => Promise<unknown>;
    girdi: Record<string, unknown>;
    /** Gruplu aracın adı ve işi; tek araçta yok */
    arac?: [OpAracAdi, string];
    baslik: string;
    sube: string;
    /** Kartın satırları, "etiket: eski → yeni" */
    satirlar: string[];
    uyarilar: RegExp[];
    /** Para etkisi (kuruş farkı) */
    para: number[];
    /** Yazılan (yalnız değişen alanlar) */
    yazilan: (t: Tablolar) => unknown;
    beklenen: unknown;
    gecmis: string[];
    /** Geri al'ın işlem geçmişi ve (eski hâlden farklı kalan yer varsa) son hâlin beklenen hâli; geri alınamayan kartta null */
    geri: { gecmis: string[]; son?: (once: Tablolar, sonra: Tablolar) => Tablolar } | null;
    /** Kart açıkken değişirse hiçbir şey yazılmayan alanlar */
    bayat: [ad: string, degistir: () => Promise<unknown>, ileti: RegExp][];
    /** Yazıldıktan sonra değişirse Geri al'ı reddettiren alanlar */
    sonradan: [ad: string, degistir: () => Promise<unknown>][];
    geriRet: RegExp;
    /** Kartın dediği gibi: İngilizce başlık */
    en: string;
    /** Sonuç ve Geri al iletileri, iki dilde (geri alınamayan kartta ikincisi yok) */
    ileti: Record<Dil, [sonuc: string, geri?: string]>;
  }

  const hatirlaticiYaz = (set: Partial<typeof s.reminders.$inferInsert>, id = 1) => () => db.update(s.reminders).set(set).where(eq(s.reminders.id, id));
  const faturaYaz = (set: Partial<typeof s.invoices.$inferInsert>) => () => db.update(s.invoices).set(set).where(eq(s.invoices.id, 1));
  const kasaYaz = (set: Partial<typeof s.cashOuts.$inferInsert>) => () => db.update(s.cashOuts).set(set).where(eq(s.cashOuts.id, 1));

  const DEGISTI = /^Değer değişti, yeniden bakın: Hatırlatıcı bu arada değişti; kartı yeniden isteyin\. Hiçbir şey yazılmadı\.$/;
  /** Hatırlatıcının kartta görünmeyenleri dahil her alanı */
  const HATIRLATICI_BAYAT: Vaka["bayat"] = [
    ["başlık", hatirlaticiYaz({ title: "Başka ad" }), DEGISTI],
    ["tür", hatirlaticiYaz({ kind: "diger" }), DEGISTI],
    ["tutar", hatirlaticiYaz({ amount: 901 }), DEGISTI],
    ["tutar boşaldı", hatirlaticiYaz({ amount: null }), DEGISTI],
    ["gün", hatirlaticiYaz({ dueDate: "2027-01-13" }), DEGISTI],
    ["ayın günü", hatirlaticiYaz({ anchorDate: "2027-01-31" }), DEGISTI],
    ["tekrar", hatirlaticiYaz({ repeat: "yearly" }), DEGISTI],
    ["kaç gün önce", hatirlaticiYaz({ remindDaysBefore: 9 }), DEGISTI],
    ["not", hatirlaticiYaz({ note: "başkası yazdı" }), DEGISTI],
    ["kapandı", hatirlaticiYaz({ active: false }), DEGISTI],
    ["ödendi", hatirlaticiYaz({ lastDoneAt: new Date("2026-12-18T10:00:00Z") }), DEGISTI],
    ["şube", hatirlaticiYaz({ branchId: "marina" }), DEGISTI],
    ["muhtasar rolü", hatirlaticiYaz({ muhtasarRolu: "muhtasar" }), DEGISTI],
    ["silindi", () => db.delete(s.reminders).where(eq(s.reminders.id, 1)), /Hatırlatıcı bulunamadı; silinmiş olabilir/],
  ];
  const HATIRLATICI_SONRADAN: Vaka["sonradan"] = [
    ["tutar", hatirlaticiYaz({ amount: 1_234 })],
    ["gün", hatirlaticiYaz({ dueDate: "2027-06-06" })],
    ["not", hatirlaticiYaz({ note: "elle düzeltildi" })],
    ["ödendi", hatirlaticiYaz({ lastDoneAt: new Date("2026-12-18T10:00:00Z") })],
    ["muhtasar rolü", hatirlaticiYaz({ muhtasarRolu: "muhtasar" })],
    ["silindi", () => db.delete(s.reminders).where(eq(s.reminders.id, 1))],
  ];
  const VADE_DEGISTI = /Faturanın bilgileri, vadesi ya da ödeme durumu bu arada değişti; kartı yeniden isteyin/;
  const VADE_BAYAT: Vaka["bayat"] = [
    ["vade", faturaYaz({ dueDate: "2027-01-11" }), VADE_DEGISTI],
    ["ödendi", faturaYaz({ unpaid: false }), VADE_DEGISTI],
    ["ödenecek", faturaYaz({ payable: 610 }), VADE_DEGISTI],
    ["gün", faturaYaz({ date: "2026-12-03" }), VADE_DEGISTI],
    ["tedarikçi", faturaYaz({ supplier: "Güney Süt" }), VADE_DEGISTI],
    ["numara", faturaYaz({ invoiceNo: "KS-105" }), VADE_DEGISTI],
    ["silindi", () => db.delete(s.invoices).where(eq(s.invoices.id, 1)), /Fatura bulunamadı/],
  ];
  const KATEGORI_DEGISTI = /Faturanın bilgileri, kategorisi ya da kontrolü bu arada değişti; kartı yeniden isteyin/;
  const KATEGORI_BAYAT: Vaka["bayat"] = [
    ["kategori", faturaYaz({ category: GIDER[3].key }), KATEGORI_DEGISTI],
    ["kontrol", faturaYaz({ needsReview: false }), KATEGORI_DEGISTI],
    ["ödenecek", faturaYaz({ payable: 610 }), KATEGORI_DEGISTI],
    ["gün", faturaYaz({ date: "2026-12-03" }), KATEGORI_DEGISTI],
    ["tedarikçi", faturaYaz({ supplier: "Güney Süt" }), KATEGORI_DEGISTI],
    ["numara", faturaYaz({ invoiceNo: "KS-105" }), KATEGORI_DEGISTI],
    ["silindi", () => db.delete(s.invoices).where(eq(s.invoices.id, 1)), /Fatura bulunamadı/],
  ];
  const BEKLEMIYOR = /Bu alım artık beklemiyor/;
  const ALIM_BAYAT: Vaka["bayat"] = [
    ["tutar", kasaYaz({ amount: 481 }), /Kasadan alım bu arada değişti; kartı yeniden isteyin/],
    ["gün", kasaYaz({ date: "2026-12-05" }), /Kasadan alım bu arada değişti/],
    ["yer", kasaYaz({ store: "Başka Yer" }), /Kasadan alım bu arada değişti/],
    ["fişin günü", kasaYaz({ receiptDate: "2026-12-02" }), /Kasadan alım bu arada değişti/],
    ["şube", kasaYaz({ branchId: "marina" }), /Kasadan alım bu arada değişti/],
    ["belgesi fiş oldu", kasaYaz({ docType: "fis" }), BEKLEMIYOR],
    ["faturası geldi", () => fatura({ supplier: "Köşe Yapı", invoiceNo: "KY-9", date: "2026-12-04", amount: 480, payable: 480, unpaid: false, dueDate: null }), BEKLEMIYOR],
    ["listeden çıkarıldı", () => durumYaz(HANDLED, [{ id: 1, by: "Veli", at: NOW }]), BEKLEMIYOR],
    ["silindi", () => db.delete(s.cashOuts).where(eq(s.cashOuts.id, 1)), BEKLEMIYOR],
  ];

  const VAKALAR = {
    hatirlatici_duzenle: {
      kur: () => hatirlatici({ title: "Depo kirası", kind: "kira", dueDate: "2027-01-05", note: "dekontu yükle", muhtasarRolu: "kira_stopaji" }),
      girdi: { hatirlatici: "depo kirası", yeniBaslik: "Depo payı", tur: "odeme", tutar: 950, tarih: "2027-01-08", tekrar: "quarterly", kacGunOnce: 5, aciklama: "dekontu e-postayla gönder" },
      baslik: "“Depo kirası” hatırlatıcısı değişecek",
      sube: "Tuzla",
      satirlar: [
        "Başlık: Depo kirası → Depo payı",
        "Tür: Kira → Ödeme",
        "Tutar: 900,00 ₺ → 950,00 ₺",
        "Sıradaki gün: 5 Ocak Salı 2027 → 8 Ocak Cuma 2027",
        "Tekrar: Her ay → 3 ayda bir",
        "Ondan sonraki gün: 8 Nisan Perşembe 2027",
        "Hatırlatma: 3 gün önce → 5 gün önce",
        "Açıklama: dekontu yükle → dekontu e-postayla gönder",
      ],
      uyarilar: [/^Sonraki dönemlerin günü de yeni tarihe göre kayar; yalnız bu dönem için erteleme kartı isteyin\.$/],
      para: [50],
      yazilan: (t) => t.hatirlatici,
      beklenen: (t: Tablolar) => [{ ...t.hatirlatici[0], title: "Depo payı", kind: "odeme", amount: 950, dueDate: "2027-01-08", anchorDate: "2027-01-08", repeat: "quarterly", remindDaysBefore: 5, note: "dekontu e-postayla gönder" }],
      gecmis: ["Hatırlatıcı düzenlendi"],
      geri: { gecmis: ["Hatırlatıcı düzenlendi"] },
      bayat: HATIRLATICI_BAYAT,
      sonradan: [...HATIRLATICI_SONRADAN, ["kapandı", hatirlaticiYaz({ active: false })], ["şube", hatirlaticiYaz({ branchId: "marina" })], ["ayın günü", hatirlaticiYaz({ anchorDate: "2027-01-31" })]],
      geriRet: /Hatırlatıcı bu arada değişmiş; geri alınmadı/,
      en: "The “Depo kirası” reminder will change",
      ileti: { tr: ["Hatırlatıcı değişti.", "Hatırlatıcının eski değerleri geri yazıldı."], en: ["The reminder changed.", "The reminder’s old values were written back."] },
    },
    hatirlatici_ertele: {
      kur: () => hatirlatici({ note: "dekontu yükle", muhtasarRolu: "degil", remindDaysBefore: 4 }),
      girdi: { hatirlatici: "Yazılım ücreti", sure: "hafta" },
      arac: ["hatirlatici_islemi", "ertele"],
      baslik: "“Yazılım ücreti” bir hafta ertelenecek",
      sube: "Tuzla",
      satirlar: ["Tutar: 900,00 ₺", "Bu dönem: 12 Ocak Salı 2027 → 19 Ocak Salı 2027", "Seri: 12 Şubat Cuma 2027 tarihinden sürer", "Nasıl: Bu dönem tek seferlik ayrı bir hatırlatıcıya taşınır"],
      uyarilar: [],
      para: [],
      yazilan: (t) => t.hatirlatici.map((r) => ({ ...r, createdAt: null })),
      beklenen: (t: Tablolar) => [
        { ...t.hatirlatici[0], createdAt: null, dueDate: "2027-02-12" },
        { ...t.hatirlatici[0], createdAt: null, id: 2, dueDate: "2027-01-19", anchorDate: "2027-01-19", repeat: "none", note: "Ertelendi · asıl tarih 12.01.2027 · dekontu yükle" },
      ],
      gecmis: ["Hatırlatıcı ertelendi"],
      // Kopya silinmez, kapatılır: iki satır da durur, tek açık kayıt seridir
      geri: { gecmis: ["Hatırlatıcı geri alındı", "Asistan: ertelenen kopya kapatıldı"], son: (once, sonra) => ({ ...once, hatirlatici: [once.hatirlatici[0], { ...sonra.hatirlatici[1], active: false }] }) },
      bayat: HATIRLATICI_BAYAT,
      sonradan: [
        ...HATIRLATICI_SONRADAN,
        ["kopya ödendi", hatirlaticiYaz({ active: false, lastDoneAt: new Date("2026-12-18T10:00:00Z") }, 2)],
        ["kopya kapandı", hatirlaticiYaz({ active: false }, 2)],
        ["kopyanın günü", hatirlaticiYaz({ dueDate: "2027-01-20" }, 2)],
        ["kopyanın tutarı", hatirlaticiYaz({ amount: 5 }, 2)],
        ["kopya silindi", () => db.delete(s.reminders).where(eq(s.reminders.id, 2))],
      ],
      geriRet: /Hatırlatıcı bu arada değişmiş; geri alınmadı/,
      en: "“Yazılım ücreti” will be postponed by one week",
      ileti: { tr: ["Bu dönem 19.01.2027 gününe ertelendi; seri 12.02.2027 tarihinden sürer.", "Erteleme geri alındı. Ertelenen kopya kapatıldı; isterseniz Ödemeler › Tüm hatırlatıcılar'dan silin."], en: ["This period was postponed to 19.01.2027; the series continues from 12.02.2027.", "The postponement was undone. The postponed copy was closed; you can delete it in Payments › All reminders."] },
    },
    hatirlatici_kapat: {
      // Gecikmiş tekrarlı: "aç" düğmesi dönemi bugünden sonraya atardı, Geri al olduğu gibi döndürür
      kur: () => hatirlatici({ title: "Eski abonelik", amount: 240, dueDate: "2026-12-10", lastDoneAt: new Date("2026-11-10T09:00:00Z") }),
      girdi: { hatirlatici: "Eski abonelik" },
      arac: ["hatirlatici_islemi", "kapat"],
      baslik: "“Eski abonelik” kapatılacak",
      sube: "Tuzla",
      satirlar: ["Durum: Etkin → Kapalı", "Tutar: 240,00 ₺", "Sıradaki gün: 10 Aralık Perşembe 2026", "Tekrar: Her ay"],
      uyarilar: [/^Bu dönemin ödemesi hâlâ bekliyor \(10\.12\.2026\)\.$/, /^Kapatmak ödemek değildir: Ödemeler'den ve sabah e-postasından çıkar, nakit planındaki satırı kalkar\.$/],
      para: [-240],
      yazilan: (t) => t.hatirlatici,
      beklenen: (t: Tablolar) => [{ ...t.hatirlatici[0], active: false }],
      gecmis: ["Asistan: hatırlatıcı kapatıldı"],
      geri: { gecmis: ["Hatırlatıcı geri alındı"] },
      bayat: HATIRLATICI_BAYAT,
      sonradan: [...HATIRLATICI_SONRADAN, ["yeniden açıldı", hatirlaticiYaz({ active: true })]],
      geriRet: /Hatırlatıcı bu arada değişmiş; geri alınmadı/,
      en: "“Eski abonelik” will be closed",
      ileti: { tr: ["Hatırlatıcı kapatıldı (silinmedi, ödendi sayılmadı).", "Hatırlatıcı kapatılmadan önceki hâliyle yeniden açıldı."], en: ["The reminder was closed (not deleted, not counted as paid).", "The reminder is open again as it was before it was closed."] },
    },
    sabit_giderden_hatirlatici: {
      kur: () => db.insert(s.fixedExpenses).values({ name: "Güvenlik hizmeti", section: "genel", amount: 1_000, vatRate: 0.2, branchId: "tuzla" }),
      girdi: { gider: "güvenlik hizmeti", ilkTarih: "2027-01-15" },
      baslik: "“Güvenlik hizmeti” sabit gideri için hatırlatıcı",
      sube: "Tuzla",
      satirlar: ["Tutar: 1.200,00 ₺", "Tekrar: Her ay", "İlk gün: 15 Ocak Cuma 2027", "Tür: Ödeme", "Şube: Tuzla"],
      uyarilar: [/./],
      para: [],
      yazilan: (t) => t.hatirlatici.map(({ id, title, kind, amount, dueDate, anchorDate, repeat, note, active, lastDoneAt, branchId }) => ({ id, title, kind, amount, dueDate, anchorDate, repeat, note, active, lastDoneAt, branchId })),
      beklenen: () => [{ id: 1, title: "Güvenlik hizmeti", kind: "odeme", amount: 1_200, dueDate: "2027-01-15", anchorDate: "2027-01-15", repeat: "monthly", note: "Sabit giderlerden", active: true, lastDoneAt: null, branchId: "tuzla" }],
      gecmis: ["Hatırlatıcı eklendi"],
      geri: { gecmis: ["Asistan: hatırlatıcı kapatıldı"], son: (once, sonra) => ({ ...once, hatirlatici: [{ ...sonra.hatirlatici[0], active: false }] }) },
      bayat: [
        ["ad", () => db.update(s.fixedExpenses).set({ name: "Güvenlik" }), /Sabit gider bu arada değişti/],
        ["tutar", () => db.update(s.fixedExpenses).set({ amount: 1_100 }), /Sabit gider bu arada değişti/],
        ["KDV", () => db.update(s.fixedExpenses).set({ vatRate: 0.1 }), /Sabit gider bu arada değişti/],
        ["dönem", () => db.update(s.fixedExpenses).set({ period: "yillik" }), /Sabit gider bu arada değişti/],
        ["sonraki aydan yeni tutar", () => db.insert(s.fixedExpenseVersions).values({ fixedExpenseId: 1, fromMonth: "2027-03", period: "aylik", amount: 1_300 }), /Sabit gider bu arada değişti/],
        ["bitiş ayı", () => db.update(s.fixedExpenses).set({ endMonth: "2027-06" }), /Sabit gider bu arada değişti/],
        ["bölüm", () => db.update(s.fixedExpenses).set({ section: "faturalar" }).then(() => db.update(s.fixedExpenses).set({ branchId: "marina" })), /Sabit gider bu arada değişti/],
        ["silindi", () => db.delete(s.fixedExpenses), /Sabit gider bulunamadı/],
        ["başka sekmede hatırlatıcısı açıldı", () => hatirlatici({ title: "GÜVENLİK HİZMETİ", dueDate: "2027-01-20" }), /için açık bir hatırlatıcı zaten var \(sıradaki 20\.01\.2027\)/],
      ],
      sonradan: [
        ["tutar", hatirlaticiYaz({ amount: 5 })],
        ["ödendi", hatirlaticiYaz({ dueDate: "2027-02-15", lastDoneAt: new Date("2026-12-18T10:00:00Z") })],
        ["kapandı", hatirlaticiYaz({ active: false })],
        ["silindi", () => db.delete(s.reminders)],
      ],
      geriRet: /Hatırlatıcı bu arada değişmiş; geri alınmadı/,
      en: "Reminder for the “Güvenlik hizmeti” fixed expense",
      ileti: { tr: ["Hatırlatıcı eklendi (Ödemeler › Hatırlatıcılar).", "Hatırlatıcı kapatıldı (silinmedi)."], en: ["Reminder added (Payments › Reminders).", "The reminder was closed (not deleted)."] },
    },
    fatura_vadesi_ertele: {
      kur: () => fatura(),
      girdi: { tedarikci: "kuzey süt", sure: "hafta" },
      arac: ["fatura_islemi", "vade_ertele"],
      baslik: "Kuzey Süt faturasının vadesi",
      sube: "İşletme geneli",
      satirlar: ["Fatura: KS-104 (02.12.2026)", "Ödenecek: 600,00 ₺", "Vade: 10.01.2027 → 17.01.2027"],
      uyarilar: [/^Yalnız vade değişir: ödeme yapılmaz, talep edilmez\.$/],
      para: [],
      yazilan: (t) => t.fatura,
      beklenen: (t: Tablolar) => [{ ...t.fatura[0], dueDate: "2027-01-17" }],
      gecmis: ["Fatura vadesi ertelendi"],
      geri: { gecmis: ["Fatura vadesi"] },
      bayat: VADE_BAYAT,
      sonradan: [["vade", faturaYaz({ dueDate: "2027-01-18" })], ["ödendi", faturaYaz({ unpaid: false })], ["vade boşaldı", faturaYaz({ dueDate: null })], ["silindi", () => db.delete(s.invoices)]],
      geriRet: /Faturanın vadesi ya da ödeme durumu bu arada değişmiş; geri alınmadı/,
      en: "Due date of the Kuzey Süt invoice",
      ileti: { tr: ["Faturanın vadesi 17.01.2027 oldu.", "Eski vade (10.01.2027) geri yazıldı."], en: ["The invoice’s due date is now 17.01.2027.", "The old due date (10.01.2027) was written back."] },
    },
    fatura_vadesi_ayarla: {
      kur: () => fatura({ source: "parasut" }),
      girdi: { tedarikci: "Kuzey Süt", faturaNo: "ks-104", vade: "2026-12-10" },
      arac: ["fatura_islemi", "vade_ayarla"],
      baslik: "Kuzey Süt faturasının vadesi",
      sube: "İşletme geneli",
      satirlar: ["Fatura: KS-104 (02.12.2026)", "Ödenecek: 600,00 ₺", "Vade: 10.01.2027 → 10.12.2026"],
      uyarilar: [/^Yeni vade geçmişte: fatura gecikmiş görünür\.$/, /^Yalnız vade değişir/, /^Yalnız panelde değişir, Paraşüt'e yazılmaz\./],
      para: [],
      yazilan: (t) => t.fatura,
      beklenen: (t: Tablolar) => [{ ...t.fatura[0], dueDate: "2026-12-10" }],
      gecmis: ["Fatura vadesi"],
      geri: { gecmis: ["Fatura vadesi"] },
      bayat: VADE_BAYAT,
      sonradan: [["vade", faturaYaz({ dueDate: "2027-01-18" })], ["ödendi", faturaYaz({ unpaid: false })], ["silindi", () => db.delete(s.invoices)]],
      geriRet: /Faturanın vadesi ya da ödeme durumu bu arada değişmiş; geri alınmadı/,
      en: "Due date of the Kuzey Süt invoice",
      ileti: { tr: ["Faturanın vadesi 10.12.2026 oldu.", "Eski vade (10.01.2027) geri yazıldı."], en: ["The invoice’s due date is now 10.12.2026.", "The old due date (10.01.2027) was written back."] },
    },
    fatura_kategorisi: {
      // Kontrol bekleyen ve ödenmiş fatura: kategori kartı ödenmişte de açılır
      kur: () => fatura({ needsReview: true, unpaid: false }),
      girdi: { tedarikci: "Kuzey Süt", tutar: 600, kategori: GIDER[0].name },
      arac: ["fatura_islemi", "kategori"],
      baslik: "Kuzey Süt faturasının kategorisi",
      sube: "İşletme geneli",
      satirlar: ["Fatura: KS-104 (02.12.2026)", "Tutar: 600,00 ₺", `Kategori: ${MAL.name} → ${GIDER[0].name}`, "Kontrol: Bekliyor → Kontrol edildi"],
      // Hiçbir aylık harcamaya bağlı olmayan gider kategorisi gelir-giderde sayılmaz
      uyarilar: [new RegExp(`^KDV hariç 600,00 ₺ gelir-giderden çıkar \\(Mal alışı\\): ${GIDER[0].name} faturaları orada sayılmaz\\.$`)],
      para: [],
      yazilan: (t) => t.fatura,
      beklenen: (t: Tablolar) => [{ ...t.fatura[0], category: GIDER[0].key, needsReview: false }],
      gecmis: ["Fatura kategorisi değişti"],
      geri: { gecmis: ["Fatura kategorisi değişti"] },
      bayat: [...KATEGORI_BAYAT, ["yeni kategori pasif yapıldı", () => db.update(s.invoiceCategories).set({ active: false }).where(eq(s.invoiceCategories.key, GIDER[0].key)), /Kategori bu arada pasif yapıldı ya da silindi/]],
      sonradan: [["kategori", faturaYaz({ category: GIDER[3].key })], ["yeniden kontrole alındı", faturaYaz({ needsReview: true })], ["silindi", () => db.delete(s.invoices)]],
      geriRet: /Faturanın kategorisi ya da kontrolü bu arada değişmiş; geri alınmadı/,
      en: "Category of the Kuzey Süt invoice",
      ileti: { tr: ["Faturanın kategorisi değişti.", "Faturanın eski kategorisi geri yazıldı."], en: ["The invoice’s category changed.", "The invoice’s old category was written back."] },
    },
    fatura_kontrol_edildi: {
      kur: () => fatura({ needsReview: true }),
      girdi: { tedarikci: "Kuzey Süt", faturaTarihi: "2026-12-02" },
      arac: ["fatura_islemi", "kontrol_edildi"],
      baslik: "Kuzey Süt faturası kontrol edildi sayılacak",
      sube: "İşletme geneli",
      satirlar: ["Fatura: KS-104 (02.12.2026)", "Tutar: 600,00 ₺", `Kategori: ${MAL.name} (tahmin)`, "Kontrol: Bekliyor → Kontrol edildi"],
      uyarilar: [/^Kategorinin doğru olduğunu söylersiniz/],
      para: [],
      yazilan: (t) => t.fatura,
      beklenen: (t: Tablolar) => [{ ...t.fatura[0], needsReview: false }],
      gecmis: ["Faturalar onaylandı"],
      geri: { gecmis: ["Asistan: fatura yeniden kontrol bekliyor"] },
      bayat: KATEGORI_BAYAT,
      sonradan: [["kategori", faturaYaz({ category: GIDER[3].key })], ["yeniden kontrole alındı", faturaYaz({ needsReview: true })], ["silindi", () => db.delete(s.invoices)]],
      geriRet: /Faturanın kategorisi ya da kontrolü bu arada değişmiş; geri alınmadı/,
      en: "The Kuzey Süt invoice will be marked as checked",
      ileti: { tr: ["Fatura kontrol edildi sayıldı.", "Fatura yeniden kontrol bekliyor."], en: ["The invoice was marked as checked.", "The invoice is waiting for review again."] },
    },
    kasadan_alim_gidere_yaz: {
      kur: () => kasadanAlim(),
      girdi: { gun: "2026-12-04", yer: "köşe", kategori: "market" },
      arac: ["kasa_satiri_islemi", "gidere_yaz"],
      baslik: "Kasadan alım Aylık harcamalar'a yazılacak",
      sube: "Tuzla",
      satirlar: ["Kasa günü: 4 Aralık Cuma 2026", "Yer: Köşe Yapı", "Tutar: 480,00 ₺", "Şube: Tuzla", "Kategori: Market", "Harcama günü: 4 Aralık Cuma 2026", "Ödeme: Nakit"],
      uyarilar: [/^Faturası sonradan gelirse alım iki kez sayılır/],
      para: [480],
      yazilan: (t) => t.gider.map(({ date, amount, categoryId, branchId, paymentMethod, cashOutId }) => ({ date, amount, categoryId, branchId, paymentMethod, cashOutId })),
      beklenen: () => [{ date: "2026-12-04", amount: 480, categoryId: market, branchId: "tuzla", paymentMethod: "nakit", cashOutId: 1 }],
      gecmis: ["Kasadan faturalı alım Aylık harcamalar'a yazıldı"],
      geri: null,
      bayat: [
        ...ALIM_BAYAT,
        ["Aylık harcamalar'a yazıldı", () => db.insert(s.expenseEntries).values({ date: "2026-12-04", categoryId: market, amount: 480, cashOutId: 1, branchId: "tuzla" }), BEKLEMIYOR],
        ["kategori pasif", () => db.update(s.expenseCategories).set({ active: false }).where(eq(s.expenseCategories.id, market)), /kategori/i],
        ["ay kapandı", () => ayKapat("2026-12"), /Aralık 2026 kapalı: yazılan harcama hesaba girmez/],
      ],
      sonradan: [],
      geriRet: /./,
      en: "A purchase from the till will be written to Monthly spending",
      ileti: { tr: ["Kasadan alım Aylık harcamalar'a yazıldı."], en: ["The purchase from the till was written to Monthly spending."] },
    },
    kasadan_alim_listeden_cikar: {
      kur: () => kasadanAlim(),
      girdi: { gun: "2026-12-04", tutar: 480 },
      arac: ["kasa_satiri_islemi", "listeden_cikar"],
      baslik: "Kasadan alım listeden çıkarılacak",
      sube: "Tuzla",
      satirlar: ["Kasa günü: 4 Aralık Cuma 2026", "Yer: Köşe Yapı", "Tutar: 480,00 ₺", "Şube: Tuzla", "Liste: Fatura bekliyor → Çıkarıldı"],
      uyarilar: [/^Gelir-gidere hiçbir şey yazılmaz: faturası girilmediyse bu alım hiçbir hesapta görünmez\.$/, /^Bir saatten sonra ekranda geri almanın yolu yok\.$/],
      para: [],
      yazilan: (t) => t.isaret,
      beklenen: () => [{ id: 1, by: "Ali Yönetici" }],
      gecmis: ["Kasadan faturalı alım listeden çıkarıldı"],
      geri: { gecmis: ["Asistan: kasadan alım yeniden faturasını bekliyor"] },
      bayat: ALIM_BAYAT,
      sonradan: [["faturasına bağlandı", async () => durumYaz(HANDLED, [{ id: 1, by: "Veli", at: NOW, invoiceId: (await fatura({ supplier: "Köşe Yapı", date: "2026-12-04", payable: 480 })).id }])], ["yeniden listeye alındı", () => durumYaz(HANDLED, [])], ["satır silindi", () => db.delete(s.cashOuts)], ["tutar", kasaYaz({ amount: 840 })], ["yer", kasaYaz({ store: "Başka Yer" })], ["Aylık harcamalar'a yazıldı", () => db.insert(s.expenseEntries).values({ date: "2026-12-04", categoryId: market, amount: 480, cashOutId: 1, branchId: "tuzla" })]],
      geriRet: /Kasadan alımın kaydı bu arada değişmiş/,
      en: "A purchase from the till will leave the list",
      ileti: { tr: ["Kasadan alım listeden çıkarıldı; hiçbir hesaba yazılmadı.", "Kasadan alım yeniden faturasını bekliyor."], en: ["The purchase from the till left the list; it wasn’t written to any figure.", "The purchase from the till is waiting for its invoice again."] },
    },
  } satisfies Record<string, Vaka>;
  const ADLAR = Object.keys(VAKALAR) as (keyof typeof VAKALAR)[];
  const vaka = (ad: (typeof ADLAR)[number]): Vaka => VAKALAR[ad];

  for (const ad of ADLAR) {
    const v = vaka(ad);

    test(`${ad}: kart eskiyi ve yeniyi gösterir, hiçbir şey yazmaz; onay bir kez yazar, okununca tutar; Geri al eski hâle döndürür, bir kez`, async () => {
      await v.kur();
      const once = await tablolar();
      const kart = await ac(ad, v.girdi);
      assert.deepEqual(await tablolar(), once, "kart yazmaz");
      assert.equal((await gecmis()).length, 0, "kart işlem geçmişine yazmaz");
      assert.deepEqual([kart.tool, kart.title, kart.branch], [ad, v.baslik, v.sube]);
      assert.deepEqual(kart.lines.map((l) => duz(`${l.label}: ${lineText(l)}`)), v.satirlar);
      assert.equal(kart.warnings.length, v.uyarilar.length, kart.warnings.join(" | "));
      v.uyarilar.forEach((r, i) => assert.match(duz(kart.warnings[i]), r));
      assert.deepEqual((kart.money ?? []).map((x) => x.delta), v.para);
      assert.equal(kart.undoable, v.geri !== null);
      assert.ok(kart.undo, "geri alma yolu yazılı");

      const out = await onayla(kart);
      assert.equal(out.status, "done", out.message);
      assert.equal(out.message, v.ileti.tr[0]);
      assert.deepEqual(((await planSatiri(kart.id)).result as { verify: OpVerify }).verify, { state: "match" }, out.message);
      const sonra = await tablolar();
      assert.deepEqual(v.yazilan(sonra), (v.beklenen as (t: Tablolar) => unknown)(once));
      eksilmedi(once, sonra, ad);
      // Kartın dokunmadığı tablolar olduğu gibi. Gidere yazan eylem kasa satırını kendi değerleriyle yeniden yazar: yalnız `updatedAt`ı değişir
      const yalin = (t: Tablolar) => ({ ...t, kasa: t.kasa.map((r) => ({ ...r, updatedAt: null })) });
      const [o, y] = [yalin(once), yalin(sonra)];
      const degisen = (Object.keys(o) as (keyof Tablolar)[]).filter((k) => JSON.stringify(o[k]) !== JSON.stringify(y[k]));
      assert.equal(degisen.length, 1, degisen.join());
      const satirlar = await gecmis();
      assert.deepEqual(satirlar.map((l) => [l.action, l.via, l.userName]), v.gecmis.map((a) => [a, tabloSinifi(kart.tool) === "ikiKez" ? "asistan:iki-onay" : "asistan:bir-onay", ali.name]));

      // İkinci onay hiçbir şey yazmaz
      assert.equal((await onayla(kart)).status, "refused");
      assert.deepEqual(await tablolar(), sonra);
      assert.equal((await gecmis()).length, satirlar.length);

      if (!v.geri) {
        assert.equal(out.undoUntil, null);
        assert.equal((await geriAl(kart)).status, "refused");
        assert.deepEqual(await tablolar(), sonra);
        return;
      }
      // Geri al süresi işin yapıldığı andan: iki kez sorulan kartta ikinci onaydan
      assert.equal(Date.parse(out.undoUntil!), Date.parse(NOW) + (tabloSinifi(kart.tool) === "ikiKez" ? OP_IKINCI_EN_AZ_MS : 0) + OP_UNDO_MS);
      const geri = await geriAl(kart);
      assert.equal(geri.status, "undone", geri.message);
      assert.equal(geri.message, v.ileti.tr[1]);
      const son = await tablolar();
      // Her sütun kartın açıldığı andaki değerinde
      assert.deepEqual(son, v.geri.son ? v.geri.son(once, sonra) : once);
      eksilmedi(sonra, son, `${ad} geri al`);
      assert.deepEqual((await gecmis(satirlar.length)).map((l) => [l.action, l.via]), v.geri.gecmis.map((a) => [a, "asistan"]));
      // İkinci Geri al hiçbir şey yazmaz
      assert.notEqual((await geriAl(kart)).status, "undone");
      assert.deepEqual(await tablolar(), son);
    });

    test(`${ad}: kartın gördüğü alan değiştiyse onay hiçbir şey yazmaz ve bunu söyler`, async () => {
      for (const [alan, degistir, ileti] of v.bayat) {
        await temizle();
        await db.update(s.invoiceCategories).set({ active: true });
        await v.kur();
        const kart = await ac(ad, v.girdi);
        await degistir();
        const once = await tablolar();
        const out = await onayla(kart);
        assert.equal(out.status, "failed", `${alan}: ${out.message}`);
        assert.match(out.message, ileti, alan);
        assert.equal(out.undoUntil, null, alan);
        assert.deepEqual(await tablolar(), once, alan);
        assert.equal((await gecmis()).length, 0, alan);
        // Tüketilen kart yeniden denenemez
        assert.equal((await onayla(kart)).status, "refused", alan);
      }
      await db.update(s.invoiceCategories).set({ active: true });
    });

    if (v.geri)
      test(`${ad}: kayıt sonradan değiştiyse ya da bir saat geçtiyse Geri al hiçbir şey yazmaz`, async () => {
        for (const [alan, degistir] of v.sonradan) {
          await temizle();
          await v.kur();
          const { kart } = await yap(ad, v.girdi);
          await degistir();
          const [once, satir] = [await tablolar(), (await gecmis()).length];
          const out = await geriAl(kart);
          assert.equal(out.status, "done", `${alan}: ${out.message}`);
          assert.match(out.message, v.geriRet, alan);
          assert.deepEqual(await tablolar(), once, alan);
          assert.equal((await gecmis()).length, satir, alan);
        }
        await temizle();
        await v.kur();
        const { kart } = await yap(ad, v.girdi);
        const once = await tablolar();
        const gec = await geriAl(kart, { now: new Date(Date.parse(NOW) + OP_IKINCI_EN_AZ_MS + OP_UNDO_MS + 1_000) });
        assert.equal(gec.status, "refused", gec.message);
        assert.deepEqual(await tablolar(), once);
      });

    test(`${ad}: İngilizce kart, sonuç ve Geri al Türkçe sözcük taşımaz; kaydın kendisi aynı yazılır`, async () => {
      await v.kur();
      const kart = await ac(ad, v.girdi, { dil: "en" });
      assert.equal(kart.dil, "en");
      assert.equal(kart.title, v.en);
      // Kişinin yazdığı ad, not, tedarikçi, yer ve hizmetin adı çevrilmez
      const kisinin = ["Depo kirası", "Depo payı", "Yazılım ücreti", "Eski abonelik", "Güvenlik hizmeti", "Kuzey Süt", "Köşe Yapı", "Paraşüt", "dekontu yükle", "dekontu e-postayla gönder", ...SEED_CATEGORIES.map((c) => c.name)];
      const temiz = (t: string, ne: string) => assert.doesNotMatch(kisinin.reduce((x, k) => x.replaceAll(k, ""), t), /[ğışçöüİĞŞÇÖÜ]|undefined/, `${ne}: ${t}`);
      for (const t of [kart.title, kart.branch, kart.day, kart.undo, ...kart.warnings, ...kart.lines.flatMap((l) => [l.label, l.from ?? "", l.to]), ...(kart.money ?? []).map((x) => x.label)]) temiz(t ?? "", ad);
      const once = await tablolar();
      const out = await onayla(kart, { dil: "en" });
      assert.equal(out.status, "done", out.message);
      assert.equal(out.message, v.ileti.en[0]);
      temiz(out.message, "sonuç");
      assert.deepEqual(v.yazilan(await tablolar()), (v.beklenen as (t: Tablolar) => unknown)(once), "yazılan değer dile bağlı değil");
      if (v.geri) {
        const geri = await geriAl(kart, { dil: "en" });
        assert.equal(geri.status, "undone", geri.message);
        assert.equal(geri.message, v.ileti.en[1]);
        temiz(geri.message, "geri al");
      }
    });

    test(`${ad}: müdür ve personel kart açamaz, onaylayamaz; şubelerle sınırlı yöneticinin eylemi hiçbir şey yazmaz; şilinli şube seçiliyken kart yok`, async () => {
      await v.kur();
      for (const kim of [mert, ayse]) await acilmaz(ad, v.girdi, { kim });
      if (v.arac) for (const kim of [mert, ayse]) await acilmaz(v.arac[0], { is: v.arac[1], ...v.girdi }, { kim });
      assert.match((await acilmaz(ad, v.girdi, { kapsam: "nairobi" })).message, /para birimi/);
      // Yöneticinin kartını başkası onaylayamaz
      const kart = await ac(ad, v.girdi);
      const once = await tablolar();
      for (const kim of [mert, ayse]) assert.equal((await confirm.confirmOp(kim as never, kart.id)).status, "refused");
      // Kart açıkken rolü müdüre inen kişi
      me = { ...ali, role: "manager", branchId: "tuzla" };
      assert.equal((await onayla(kart)).status, "refused");
      assert.deepEqual(await tablolar(), once);
      // Şubelerle sınırlı yönetici (asistan ona zaten kapalı): eylemin kendi kapısı da reddeder
      me = { ...ali, subeKapsami: ["marina"], anaIsletme: false };
      const ikinci = await ac(ad, v.girdi);
      const out = await onayla(ikinci);
      assert.equal(out.status, "failed", out.message);
      assert.match(out.message, /hesabınızın şubelerinde değil/);
      assert.deepEqual(await tablolar(), once);
      assert.equal((await gecmis()).length, 0);
    });
  }

  test("gruplu araç: modelin gördüğü adla aynı kart açılır; saklanan plan kartın kendi adını ve girdisini taşır; bilinmeyen `is` ve başka işin alanı kart açmaz", async () => {
    for (const ad of ADLAR) {
      const v = vaka(ad);
      if (!v.arac) continue;
      await temizle();
      await v.kur();
      const kart = await ac(v.arac[0], { is: v.arac[1], ...v.girdi });
      assert.equal(kart.title, v.baslik, ad);
      const satir = await planSatiri(kart.id);
      assert.deepEqual([satir.tool, satir.input], [ad, v.girdi]);
      assert.equal(islemeCevir(v.arac[0], { is: v.arac[1], ...v.girdi }).name, ad);
      assert.equal((await onayla(kart)).status, "done", ad);
    }
    await temizle();
    await fatura();
    await hatirlatici();
    assert.match((await acilmaz("fatura_islemi", { is: "sil", tedarikci: "Kuzey Süt" })).message, /“is” gerekli/);
    assert.match((await acilmaz("hatirlatici_islemi", { is: "kapat", hatirlatici: "Yazılım ücreti", sure: "ay" })).message, /“sure” bu işte kullanılmaz/);
    // Bu dosyanın gruplarında kartı denenmeyen iş kalmaz (tedarikçi hesabınınkiler asistan-cari-kartlari-db'de, faturanın
    // şubesi asistan-stok-kartlari-db'de)
    const gruplar = new Set<string>(ADLAR.flatMap((a) => vaka(a).arac?.[0] ?? []));
    const isler = Object.entries(OP_GRUPLARI).flatMap(([ad, g]) => (gruplar.has(ad) ? Object.values(g.isler) : [])).filter((ad) => ad !== "kasa_satiri_ayri_tut" && ad !== "faturanin_geldigi_sube");
    assert.equal(isler.length, ADLAR.filter((a) => vaka(a).arac).length);
  });

  // ------------------------------------------------ çok adımlı plan

  test("plan: gruplu ve kendi adıyla adımlar tek kartta; saklanan adımlar kartların adıyla; tek Geri al hepsini geri alır; aynı kayda iki adım ve sonda olmayan gidere yazma açılmaz", async () => {
    await hatirlatici();
    await fatura();
    await kasadanAlim();
    const once = await tablolar();
    const adim = (islem: string, girdi: unknown) => ({ islem, girdi: JSON.stringify(girdi) });
    const kart = await plan.planSteps(ali as never, { adimlar: [adim("hatirlatici_islemi", { is: "kapat", hatirlatici: "Yazılım ücreti" }), adim("fatura_islemi", { is: "vade_ayarla", tedarikci: "Kuzey Süt", vade: "2027-01-25" }), adim("kasa_satiri_islemi", { is: "listeden_cikar", gun: "2026-12-04" })] }, { scope: "tuzla" });
    assert.deepEqual(((await planSatiri(kart.id)).input as { adimlar: { islem: string }[] }).adimlar.map((a) => a.islem), ["hatirlatici_kapat", "fatura_vadesi_ayarla", "kasadan_alim_listeden_cikar"]);
    assert.deepEqual(await tablolar(), once);
    const out = await onayla(kart);
    assert.equal(out.status, "done", out.message);
    const sonra = await tablolar();
    assert.deepEqual([sonra.hatirlatici[0].active, sonra.fatura[0].dueDate, sonra.isaret.length], [false, "2027-01-25", 1]);
    const geri = await geriAl(kart);
    assert.equal(geri.status, "undone", geri.message);
    assert.deepEqual(await tablolar(), once);

    const ret = async (adimlar: { islem: string; girdi: string }[], metin: RegExp) => assert.rejects(plan.planSteps(ali as never, { adimlar }, { scope: "tuzla" }), (e: unknown) => e instanceof ToolInputError && metin.test(e.message));
    await ret([adim("hatirlatici_duzenle", { hatirlatici: "Yazılım ücreti", tutar: 950 }), adim("hatirlatici_islemi", { is: "ertele", hatirlatici: "Yazılım ücreti", sure: "hafta" })], /aynı kaydı değiştiriyor/);
    await ret([adim("fatura_islemi", { is: "vade_ertele", tedarikci: "Kuzey Süt", sure: "ay" }), adim("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: GIDER[0].name })], /aynı kaydı değiştiriyor/);
    await ret([adim("kasa_satiri_islemi", { is: "gidere_yaz", gun: "2026-12-04", kategori: "Market" }), adim("hatirlatici_kapat", { hatirlatici: "Yazılım ücreti" })], /geri al/i);
    await ret([adim("hatirlatici_kapat", { hatirlatici: "Yazılım ücreti" }), adim("fatura_islemi", { is: "kapat" })], /2\. adımın girdisi geçersiz \(fatura_islemi\): “is” gerekli/);
    assert.deepEqual(await tablolar(), once);
  });

  // ------------------------------------------------ hatırlatıcı: özel kurallar

  test("hatırlatıcı bulma: aynı adlı ikisi şubesi ve günüyle sorulur (tutar yazılmaz), seçilen metin kendi kaydını açar; olmayan ad ve kapalı hatırlatıcı kart açmaz", async () => {
    await hatirlatici({ title: "Aidat", amount: 4_321, dueDate: "2027-01-05" });
    const marina = await hatirlatici({ title: "Aidat", amount: 7_654, dueDate: "2027-01-07", branchId: "marina" });
    await hatirlatici({ title: "Eski aidat payı", active: false });
    for (const [arac, girdi] of [["hatirlatici_duzenle", { tutar: 5 }], ["hatirlatici_ertele", { sure: "hafta" }], ["hatirlatici_kapat", {}]] as const) {
      const r = await acilmaz(arac, { hatirlatici: "aidat", ...girdi });
      assert.deepEqual([r.soru?.field, r.secenek], ["hatirlatici", ["Aidat · Tuzla · 05.01.2027", "Aidat · Marina · 07.01.2027"]], arac);
      assert.doesNotMatch(r.message + JSON.stringify(r.soru), /4\.?321|7\.?654/);
      const kart = await ac(arac, { hatirlatici: r.soru!.options[1].value, ...girdi });
      assert.equal(((await planSatiri(kart.id)).preview as { args: { reminderId: number } }).args.reminderId, marina.id, arac);
      assert.match((await acilmaz(arac, { hatirlatici: "olmayan ödeme", ...girdi })).message, /olmayan ödeme/);
      assert.match((await acilmaz(arac, { hatirlatici: "Eski aidat payı", ...girdi })).message, /kapalı bir hatırlatıcı.*hatirlatici-yeniden-ac/);
    }
    // Değişecek alan yoksa ve değer zaten öyleyse kart açılmaz
    assert.match((await acilmaz("hatirlatici_duzenle", { hatirlatici: "Aidat · Tuzla · 05.01.2027" })).message, /Değişecek alan verilmedi/);
    assert.match((await acilmaz("hatirlatici_duzenle", { hatirlatici: "Aidat · Tuzla · 05.01.2027", tutar: 4_321 })).message, /zaten böyle/);
  });

  test("şilinli şubenin hatırlatıcısı, sabit gideri ve kasadan alımı 'Tümü'den adıyla da kart açmaz", async () => {
    await hatirlatici({ title: "Mombasa yolu kirası", branchId: "nairobi" });
    await db.insert(s.fixedExpenses).values({ name: "Mombasa yolu bekçisi", section: "genel", amount: 9_000, branchId: "nairobi" });
    await kasadanAlim({ branchId: "nairobi" });
    for (const [arac, girdi] of [["hatirlatici_duzenle", { tutar: 5 }], ["hatirlatici_ertele", { sure: "ay" }], ["hatirlatici_kapat", {}]] as const) {
      const { message } = await acilmaz(arac, { hatirlatici: "Mombasa yolu kirası", ...girdi }, { kapsam: ALL_BRANCHES });
      assert.match(message, /Nairobi/, arac);
      assert.doesNotMatch(message, /900/, arac);
    }
    // Yabancı şubenin kalemi "Tümü"nün adayları ve listesi arasında değildir; şubesi söylenince kapı reddeder
    await acilmaz("sabit_giderden_hatirlatici", { gider: "Mombasa yolu bekçisi", ilkTarih: "2027-01-15" }, { kapsam: ALL_BRANCHES });
    assert.match((await acilmaz("sabit_giderden_hatirlatici", { gider: "Mombasa yolu bekçisi", ilkTarih: "2027-01-15", sube: "Nairobi" }, { kapsam: ALL_BRANCHES })).message, /para birimi/);
    for (const [arac, girdi] of [["kasadan_alim_gidere_yaz", { kategori: "Market" }], ["kasadan_alim_listeden_cikar", {}]] as const) {
      await acilmaz(arac, { gun: "2026-12-04", ...girdi }, { kapsam: ALL_BRANCHES });
      assert.match((await acilmaz(arac, { gun: "2026-12-04", sube: "Nairobi", ...girdi }, { kapsam: ALL_BRANCHES })).message, /para birimi/, arac);
    }
  });

  test("düzenleme: her ayın son günü (31) olan hatırlatıcının günü değişip geri alınınca ay sonu günü de geri gelir", async () => {
    const r = await hatirlatici({ title: "SGK primi", dueDate: "2027-02-28", anchorDate: "2027-01-31" });
    const { kart, out } = await yap("hatirlatici_duzenle", { hatirlatici: "SGK primi", tarih: "2027-02-25" });
    assert.equal(out.verify, undefined);
    assert.deepEqual([(await hatirlaticiSatiri(r.id)).dueDate, (await hatirlaticiSatiri(r.id)).anchorDate], ["2027-02-25", "2027-02-25"]);
    const geri = await geriAl(kart);
    assert.equal(geri.status, "undone", geri.message);
    assert.equal(geri.message, "Hatırlatıcının eski değerleri geri yazıldı.");
    assert.deepEqual(await hatirlaticiSatiri(r.id), r, "anchorDate 31'de");
    // Gün değişmeyen düzenleme ay sonu gününe hiç dokunmaz
    await yap("hatirlatici_duzenle", { hatirlatici: "SGK primi", tutar: 910 });
    assert.deepEqual(await hatirlaticiSatiri(r.id), { ...r, amount: 910 });
  });

  test("düzenleme uyarıları: ay sonu günü, geçmiş gün, sabit gideri izlemeyi bırakan değişiklik, vergi adı; panelin yazdığı not başı kalır", async () => {
    await db.insert(s.fixedExpenses).values({ name: "Depo kirası", section: "kira", amount: 1_000, vatRate: 0.2, branchId: "tuzla" });
    const takip = await hatirlatici({ title: "Depo kirası", kind: "kira", amount: 1_200, note: "Sabit giderlerden · dekontu yükle" });
    const uyarilar = async (girdi: Record<string, unknown>) => (await ac("hatirlatici_duzenle", girdi)).warnings;
    const IZLEMEZ = /“Depo kirası” sabit giderini izliyordu; bundan sonra giderin tutarı değişince kendiliğinden değişmez/;
    assert.match((await uyarilar({ hatirlatici: "Depo kirası", tutar: 1_300 })).join(" | "), IZLEMEZ);
    assert.match((await uyarilar({ hatirlatici: "Depo kirası", yeniBaslik: "Arka depo" })).join(" | "), IZLEMEZ);
    // İzlemeyi bozmayan değişiklik uyarmaz
    assert.deepEqual(await uyarilar({ hatirlatici: "Depo kirası", kacGunOnce: 7 }), []);
    // Açıklama değişirken panelin yazdığı baş kalır: hatırlatıcı gideri izlemeyi sürdürür
    const { kart } = await yap("hatirlatici_duzenle", { hatirlatici: "Depo kirası", aciklama: "dekontu e-postayla gönder" });
    assert.deepEqual(kart.lines.map((l) => [l.from, l.to]), [["dekontu yükle", "dekontu e-postayla gönder"]]);
    assert.equal((await hatirlaticiSatiri(takip.id)).note, "Sabit giderlerden · dekontu e-postayla gönder");
    assert.match((await acilmaz("hatirlatici_duzenle", { hatirlatici: "Depo kirası", aciklama: "x".repeat(300), yeniBaslik: "y" })).message, /.+/);

    await hatirlatici({ title: "KDV", kind: "vergi", dueDate: "2027-01-28" });
    assert.match((await uyarilar({ hatirlatici: "KDV", yeniBaslik: "Ocak vergisi" })).join(" | "), /Vergi takvimi bu hatırlatıcıyı başlığından ve türünden tanır; bu değişiklikten sonra tanımaz\./);
    assert.match((await uyarilar({ hatirlatici: "KDV", tur: "maas" })).join(" | "), /Vergi takvimi/, "türü maaş olan tanınmaz");
    assert.doesNotMatch((await uyarilar({ hatirlatici: "KDV", tur: "odeme" })).join(" | "), /Vergi takvimi/, "türü ödeme olan başlığından tanınır");
    assert.doesNotMatch((await uyarilar({ hatirlatici: "KDV", yeniBaslik: "KDV Ocak" })).join(" | "), /Vergi takvimi/, "yeni adı da tanınıyor");
    assert.match((await uyarilar({ hatirlatici: "KDV", tarih: "2027-02-28" })).join(" | "), /Tekrar ayın bu gününde kalır; “Her ayın son günü” için Ödemeler › Düzenle/);
    assert.doesNotMatch((await uyarilar({ hatirlatici: "KDV", tarih: "2027-01-31" })).join(" | "), /Tekrar ayın bu gününde kalır/);
    assert.match((await uyarilar({ hatirlatici: "KDV", tarih: "2026-12-01" })).join(" | "), /Yeni gün geçmişte: gecikmiş görünür/);
  });

  test("düzenleme: kartın okumasıyla yazım arasında başka sekmede değişen hatırlatıcı ezilmez (`gorulen`, yazım işleminde kilitli)", async () => {
    const r = await hatirlatici();
    const alanlar = { title: r.title, kind: r.kind, amount: r.amount, dueDate: r.dueDate, repeat: r.repeat, remindDaysBefore: r.remindDaysBefore, note: r.note, active: r.active };
    // Satırı başka işlem tutarken yazım bekler; o işlem tutarı değiştirip bitince eski görülenle hiçbir şey yazılmaz
    const obur = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    try {
      let birak = () => {};
      const kapi = new Promise<void>((ok) => (birak = ok));
      let kilitli = () => {};
      const kilit = new Promise<void>((ok) => (kilitli = ok));
      const islem = obur.begin(async (tx) => {
        await tx`update reminders set amount = 1234 where id = ${r.id}`;
        kilitli();
        await kapi;
      });
      await kilit;
      const yazim = reminders.saveReminder({ id: r.id, ...alanlar, amount: 950, gorulen: alanlar });
      await new Promise((ok) => setTimeout(ok, 150));
      birak();
      await islem;
      const out = await yazim;
      assert.equal(out.ok, false, JSON.stringify(out));
      assert.match(JSON.stringify(out), /Hatırlatıcı bu arada değişti; hiçbir şey yazılmadı/);
      assert.equal((await hatirlaticiSatiri(r.id)).amount, 1_234);
    } finally {
      await obur.end();
    }
    // Ekranın gövdesinde alan yok: bugünkü gibi yazar
    assert.equal((await reminders.saveReminder({ id: r.id, ...alanlar, amount: 77 })).ok, true);
    assert.deepEqual(await hatirlaticiSatiri(r.id), { ...r, amount: 77 });
  });

  test("erteleme: tek seferlikte gün kayar ve Geri al satırı olduğu gibi döndürür; gecikmiş gün bugünden sayılır; sıradaki döneme binen kart açılmaz", async () => {
    const tek = await hatirlatici({ title: "Tabela boyası", repeat: "none", dueDate: "2026-12-10", note: "usta: Kemal" });
    const { kart } = await yap("hatirlatici_ertele", { hatirlatici: "Tabela boyası", sure: "ay" });
    assert.match(kart.warnings.join(" | "), /Gecikmiş gün bugünden sayılır/);
    assert.deepEqual(kart.lines.map((l) => l.label), ["Tutar", "Bu dönem"]);
    assert.deepEqual([(await tablolar()).hatirlatici.length, (await hatirlaticiSatiri(tek.id)).dueDate, (await hatirlaticiSatiri(tek.id)).note], [1, "2027-01-18", "Ertelendi · asıl tarih 10.12.2026 · usta: Kemal"]);
    assert.equal((await geriAl(kart)).message, "Erteleme geri alındı.");
    assert.deepEqual((await tablolar()).hatirlatici, [tek]);
    // Haftalık ödeme bir hafta ertelenince sıradaki dönemin üstüne binerdi
    await hatirlatici({ title: "Çiçekçi", repeat: "weekly", dueDate: "2027-01-06" });
    assert.match((await acilmaz("hatirlatici_ertele", { hatirlatici: "Çiçekçi", sure: "hafta" })).message, /13\.01\.2027/);
  });

  test("erteleme: vergi tutarı ertelenen dönemde kalır ve Geri al serideki tutarı geri yazar; geri alınca tek açık kayıt seridir", async () => {
    const kdv = await hatirlatici({ title: "KDV", kind: "vergi", amount: 5_400, dueDate: "2027-01-28" });
    const { kart } = await yap("hatirlatici_ertele", { hatirlatici: "KDV", sure: "hafta" });
    assert.match(kart.warnings.join(" | "), /Tutar ertelenen döneme aittir; sonraki dönemin tutarı boşalır/);
    const [seri, kopya] = (await tablolar()).hatirlatici;
    assert.deepEqual([seri.amount, seri.dueDate, kopya.amount, kopya.dueDate], [null, "2027-02-28", 5_400, "2027-02-04"]);
    const geri = await geriAl(kart);
    assert.equal(geri.message, "Erteleme geri alındı. Ertelenen kopya kapatıldı; isterseniz Ödemeler › Tüm hatırlatıcılar'dan silin.");
    const son = (await tablolar()).hatirlatici;
    assert.deepEqual(son[0], kdv);
    assert.deepEqual(son.map((x) => x.active), [true, false], "iki satır durur, tam biri açık");
  });

  test("erteleme: gece yarısını geçen kart (gecikmiş gün bugünden sayılır) başka bir güne ertelemez", async () => {
    await hatirlatici({ title: "Tabela boyası", repeat: "none", dueDate: "2026-12-10" });
    mock.timers.setTime(Date.parse("2026-12-18T23:55:00+03:00"));
    const kart = await ac("hatirlatici_ertele", { hatirlatici: "Tabela boyası", sure: "hafta" });
    const once = await tablolar();
    mock.timers.setTime(Date.parse("2026-12-19T00:01:00+03:00"));
    const out = await onayla(kart);
    assert.equal(out.status, "failed", out.message);
    assert.match(out.message, /Kart açıldıktan sonra gün değişti/);
    assert.deepEqual(await tablolar(), once);
  });

  test("kapatma: tek seferlik ödenmemiş hatırlatıcının Geri al'ı onu ödendi saymaz; gecikmiş dönem bugünden sonraya atılmaz", async () => {
    const tek = await hatirlatici({ title: "Tabela boyası", repeat: "none", dueDate: "2026-12-10" });
    const { kart } = await yap("hatirlatici_kapat", { hatirlatici: "Tabela boyası" });
    assert.deepEqual([(await hatirlaticiSatiri(tek.id)).active, (await hatirlaticiSatiri(tek.id)).lastDoneAt], [false, null]);
    await geriAl(kart);
    assert.deepEqual(await hatirlaticiSatiri(tek.id), tek);
    // Ekrandaki "aç" düğmesi gecikmiş dönemi atlatır: Geri al onu kullanmaz
    const aylik = await hatirlatici({ title: "Eski abonelik", dueDate: "2026-12-10" });
    const ikinci = await yap("hatirlatici_kapat", { hatirlatici: "Eski abonelik" });
    await geriAl(ikinci.kart);
    assert.equal((await hatirlaticiSatiri(aylik.id)).dueDate, "2026-12-10", "ödenmemiş dönem yerinde");
    // Uzaktaki ödeme "bekliyor" uyarısı taşımaz; vergi hatırlatıcısı takvimden düşeceğini söyler
    await hatirlatici({ title: "Geçici vergi", kind: "vergi", dueDate: "2027-05-17" });
    const uyarilar = (await ac("hatirlatici_kapat", { hatirlatici: "Geçici vergi" })).warnings.join(" | ");
    assert.doesNotMatch(uyarilar, /bekliyor/);
    // Kapalı hatırlatıcı takvimin satırını karşılamaz: satır durur, "Ödemeler'de yok" der. Takvimin tanımadığı vergi ödemesinde söylenmez
    assert.match(uyarilar, /Vergi takvimi bu ödemeyi Ödemeler'de yok diye gösterir\./);
    await hatirlatici({ title: "Tabela vergisi", kind: "vergi", dueDate: "2027-05-17" });
    assert.doesNotMatch((await ac("hatirlatici_kapat", { hatirlatici: "Tabela vergisi" })).warnings.join(" | "), /Vergi takvimi/);
  });

  test("sabit giderden: ikinci açık hatırlatıcı açılmaz, kapalısı uyarır; geçmiş gün, bitmiş gider ve günlük gider açılmaz; iki şubedeki aynı ad sorulur", async () => {
    await db.insert(s.fixedExpenses).values([
      { name: "Kira", section: "kira", amount: 10_000, vatRate: 0, branchId: "tuzla" },
      { name: "Kira", section: "kira", amount: 20_000, vatRate: 0, branchId: "marina" },
      { name: "Çöp vergisi", section: "genel", amount: 50, vatRate: 0, period: "gunluk", branchId: "tuzla" },
      { name: "Eski depo", section: "genel", amount: 50, vatRate: 0, endMonth: "2026-10", branchId: "tuzla" },
      { name: "Fuar standı", section: "genel", amount: 50, vatRate: 0, endMonth: "2027-02", branchId: "tuzla" },
      { name: "Muhasebe", section: "genel", amount: 700, vatRate: 0.2, branchId: null },
    ]);
    const girdi = { gider: "Kira", ilkTarih: "2027-01-05" };
    const iki = await acilmaz("sabit_giderden_hatirlatici", girdi, { kapsam: ALL_BRANCHES });
    assert.deepEqual([iki.soru?.field, iki.secenek], ["gider", ["Kira · Tuzla", "Kira · Marina"]]);
    assert.doesNotMatch(iki.message + JSON.stringify(iki.soru), /[12]0\.?000/);
    // Tuzla seçiliyken Tuzla'nınki; ikinci kart aynı giderin ikinci hatırlatıcısını açmaz
    const { kart } = await yap("sabit_giderden_hatirlatici", girdi);
    assert.equal(kart.branch, "Tuzla");
    assert.match((await acilmaz("sabit_giderden_hatirlatici", girdi)).message, /“Kira” için açık bir hatırlatıcı zaten var \(sıradaki 05\.01\.2027\)\. Değiştirmek için düzenleme kartı isteyin/);
    // Marina'nın kirası ayrı ödemedir; iki kart aynı anda açıksa ikincisi onayda durur
    const [a, b] = [await ac("sabit_giderden_hatirlatici", { ...girdi, sube: "Marina" }, { kapsam: ALL_BRANCHES }), await ac("sabit_giderden_hatirlatici", { ...girdi, sube: "Marina" }, { kapsam: ALL_BRANCHES })];
    assert.equal((await onayla(a)).status, "done");
    const tekrar = await onayla(b);
    assert.equal(tekrar.status, "failed");
    assert.match(tekrar.message, /için açık bir hatırlatıcı zaten var/);
    assert.deepEqual((await tablolar()).hatirlatici.map((x) => [x.title, x.branchId, x.amount]), [["Kira", "tuzla", 10_000], ["Kira", "marina", 20_000]]);
    // Geri al kapatır, silmez; ondan sonra yeni kart kapalıyı söyler
    await geriAl(kart);
    assert.match((await ac("sabit_giderden_hatirlatici", girdi)).warnings.join(" | "), /Aynı adla kapalı bir hatırlatıcı var/);
    // İşletme geneli kalem Tuzla seçiliyken de bulunur ve işletme geneli kalır
    await yap("sabit_giderden_hatirlatici", { gider: "Muhasebe", ilkTarih: "2027-01-05" });
    assert.equal((await tablolar()).hatirlatici.at(-1)!.branchId, null);
    assert.match((await acilmaz("sabit_giderden_hatirlatici", { ...girdi, gider: "Çöp vergisi" })).message, /Günlük giderler için hatırlatıcı oluşturulmaz/);
    assert.match((await acilmaz("sabit_giderden_hatirlatici", { ...girdi, gider: "Eski depo" })).message, /Eski depo/);
    assert.match((await acilmaz("sabit_giderden_hatirlatici", { gider: "Fuar standı", ilkTarih: "2027-03-05" })).message, /Fuar standı Şubat 2027 ayında bitiyor/);
    assert.match((await ac("sabit_giderden_hatirlatici", { gider: "Fuar standı", ilkTarih: "2027-01-05" })).warnings.join(" | "), /Gider Şubat 2027 ayında bitiyor: hatırlatıcıyı o zaman kapatın/);
    assert.match((await acilmaz("sabit_giderden_hatirlatici", { ...girdi, ilkTarih: "2026-12-17", sube: "Marina" })).message, /geçmişte olamaz/);
  });

  // ------------------------------------------------ fatura: özel kurallar

  test("fatura bulma: iki tedarikçi ve aynı tedarikçinin iki faturası sorulur; ayırt edilemeyen ikiz ekrana yönlenir; ödenmiş faturanın vadesi değişmez", async () => {
    await fatura({ supplier: "Kuzey Süt", invoiceNo: "KS-1", date: "2026-12-01" });
    await fatura({ supplier: "Kuzey Süt", invoiceNo: "KS-2", date: "2026-12-03", needsReview: true });
    await fatura({ supplier: "Kuzey Süt", invoiceNo: "KS-3", date: "2026-12-05", needsReview: true });
    await fatura({ supplier: "Kuzey Peynir", invoiceNo: "KP-1", needsReview: true });
    await fatura({ supplier: "Kuzey Peynir", invoiceNo: "KP-2", needsReview: true });
    const ISLER = [["fatura_vadesi_ertele", { sure: "ay" }, 3], ["fatura_vadesi_ayarla", { vade: "2027-02-01" }, 3], ["fatura_kategorisi", { kategori: GIDER[0].name }, 3], ["fatura_kontrol_edildi", {}, 2]] as const;
    for (const [arac, ek, n] of ISLER) {
      const iki = await acilmaz(arac, { tedarikci: "kuzey", ...ek });
      assert.deepEqual([iki.soru?.field, [...iki.secenek!].sort()], ["tedarikci", ["Kuzey Peynir", "Kuzey Süt"]], arac);
      const cok = await acilmaz(arac, { tedarikci: "Kuzey Süt", ...ek });
      assert.deepEqual([cok.soru?.field, cok.secenek?.length], ["fatura", n], arac);
      assert.equal((await ac(arac, { tedarikci: "Kuzey Süt", faturaNo: "ks-3", ...ek })).lines[0].to, "KS-3 (05.12.2026)", arac);
      assert.match((await acilmaz(arac, { tedarikci: "Olmayan Gıda", ...ek })).message, /Olmayan Gıda/, arac);
      assert.match((await acilmaz(arac, { tedarikci: "Kuzey Süt", faturaNo: "YOK-1", ...ek })).message, /bulunamadı/, arac);
    }
    await fatura({ supplier: "İkiz Gıda", invoiceNo: "IKZ", needsReview: true });
    await fatura({ supplier: "İkiz Gıda", invoiceNo: "IKZ", needsReview: true });
    for (const [arac, ek] of ISLER) {
      const r = await acilmaz(arac, { tedarikci: "İkiz Gıda", ...ek });
      assert.equal(r.soru, null, arac);
      assert.match(r.message, /asistan ayıramaz.*\/panel\/faturalar/, arac);
    }
    await fatura({ supplier: "Ödenmiş Ambalaj", invoiceNo: "OA-1", unpaid: false });
    for (const [arac, ek] of ISLER.slice(0, 2)) assert.match((await acilmaz(arac, { tedarikci: "Ödenmiş Ambalaj", ...ek })).message, /Bu fatura ödenmiş görünüyor; vadesi değişmez/, arac);
    assert.match((await acilmaz("fatura_kontrol_edildi", { tedarikci: "Ödenmiş Ambalaj" })).message, /kontrol bekleyen fatura bulunamadı/);
    // Kategoride sekizden çok fatura düğme olmaz: numarası ya da günü sorulur
    for (let i = 1; i <= 9; i++) await fatura({ supplier: "Çok Faturalı", invoiceNo: `CF-${i}`, date: `2026-11-0${i}` });
    const cok = await acilmaz("fatura_kategorisi", { tedarikci: "Çok Faturalı", kategori: GIDER[0].name });
    assert.deepEqual([cok.soru?.field, cok.soru?.text, cok.secenek], ["fatura", "Çok Faturalı: 9 fatura var. Numarası ya da günü ne?", []]);
    assert.match((await acilmaz("fatura_kategorisi", { tedarikci: "Çok Faturalı", kategori: GIDER[0].name }, { dil: "en" })).soru!.text, /has 9 invoices/);
  });

  test("vade: yazılı vadesi olmayan fatura tahmini gösterir, Geri al düğmesi çıkmaz ve vade hiçbir yoldan boşalmaz", async () => {
    for (const [arac, girdi, hedef] of [["fatura_vadesi_ertele", { sure: "hafta" }, null], ["fatura_vadesi_ayarla", { vade: "2027-01-20" }, "2027-01-20"]] as const) {
      await temizle();
      const f = await fatura({ dueDate: null });
      const { kart, out } = await yap(arac, { tedarikci: "Kuzey Süt", ...girdi });
      const vade = kart.lines.find((l) => l.label === "Vade")!;
      assert.match(vade.from!, /^\d{2}\.\d{2}\.2027 \(tahmini\)$|^\d{2}\.\d{2}\.2026 \(tahmini\)$/, arac);
      assert.deepEqual([kart.undoable, out.undoUntil], [false, null], arac);
      assert.equal(kart.undo, "Kartla geri alınmaz: faturanın yazılı vadesi yoktu. Değiştirmek için Faturalar › fatura › Vade.");
      const yazilan = (await faturaSatiri(f.id)).dueDate;
      assert.ok(yazilan && (hedef === null || yazilan === hedef), arac);
      assert.equal((await geriAl(kart)).status, "refused", arac);
      assert.equal((await faturaSatiri(f.id)).dueDate, yazilan, arac);
    }
  });

  test("vade ayarla: faturanın gününden önce, iki yıldan sonra ve aynı gün kart açmaz; erteleme kartı vade ayarı değişince yazmaz", async () => {
    await fatura();
    assert.match((await acilmaz("fatura_vadesi_ayarla", { tedarikci: "Kuzey Süt", vade: "2026-12-01" })).message, /faturanın gününden \(02\.12\.2026\) önce olamaz/);
    assert.match((await acilmaz("fatura_vadesi_ayarla", { tedarikci: "Kuzey Süt", vade: "2028-12-19" })).message, /en çok iki yıl sonrası/);
    assert.match((await acilmaz("fatura_vadesi_ayarla", { tedarikci: "Kuzey Süt", vade: "2027-01-10" })).message, /zaten bu gün/);
    await temizle();
    const f = await fatura({ dueDate: null });
    const kart = await ac("fatura_vadesi_ertele", { tedarikci: "Kuzey Süt", sure: "ay" });
    // Tedarikçinin kartına vade günü yazıldı: tahmin ve ertelenen gün değişti
    await db.insert(s.suppliers).values({ name: "Kuzey Süt", key: "kuzey süt", paymentTermDays: 75 });
    const out = await onayla(kart);
    assert.equal(out.status, "failed", out.message);
    assert.match(out.message, /gün ya da vade ayarı değişti/);
    assert.equal((await faturaSatiri(f.id)).dueDate, null);
  });

  test("kategori: kapalı ay ve faturasız alımı bağlı fatura kart açmaz, arada kapanan ay yazdırmaz; kafe dışı kategori stok uyarısı taşır; pasif kategori önerilmez", async () => {
    const f = await fatura({ date: "2026-10-12" });
    await ayKapat("2026-10");
    assert.match((await acilmaz("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: GIDER[0].name })).message, /Ekim 2026/);
    await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
    const kart = await ac("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: KAFE_DISI.name });
    assert.match(kart.warnings.join(" | "), /Stok miktarları bu fatura için yeniden hesaplanır/);
    await ayKapat("2026-10");
    const out = await onayla(kart);
    assert.equal(out.status, "failed", out.message);
    assert.match(out.message, /Ekim 2026/);
    assert.equal((await faturaSatiri(f.id)).category, MAL.key);
    await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
    // Kart yapıldıktan sonra ay kapandıysa Geri al da yazmaz
    const { kart: yapilan } = await yap("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: GIDER[0].name });
    await ayKapat("2026-10");
    const geri = await geriAl(yapilan);
    assert.equal(geri.status, "done", geri.message);
    assert.match(geri.message, /Ekim 2026/);
    assert.equal((await faturaSatiri(f.id)).category, GIDER[0].key);
    await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));

    // Faturasız alımı bağlı fatura komisyona alınamaz (E-45); eylemin kendi sözüyle, yalnız alımın açıklaması yerine günü (o metni model de okur)
    const [kartId] = await db.insert(s.suppliers).values({ name: "Kuzey Süt", key: "kuzey süt" }).returning({ id: s.suppliers.id });
    await db.insert(s.supplierEntries).values({ supplierId: kartId.id, kind: "borc", costMode: "fatura", date: "2026-10-10", amount: 600, description: "Süt, Hasan'ın avansı", invoiceId: f.id, createdByName: "Veli" });
    const ret = await acilmaz("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: KOMISYON.name });
    const eylem = await invoices.setInvoiceCategory([{ id: f.id, category: KOMISYON.key }]);
    assert.equal(eylem.ok, false);
    assert.match(eylem.ok ? "" : eylem.error, /Hasan/);
    assert.ok(ret.message.includes(eylem.ok ? "" : eylem.error.replace("Süt, Hasan'ın avansı", "10.10.2026 alımı")), `${ret.message} ↔ ${JSON.stringify(eylem)}`);
    assert.doesNotMatch(ret.message, /Hasan/);

    // Pasif kategori aday değildir
    await db.update(s.invoiceCategories).set({ active: false }).where(eq(s.invoiceCategories.key, GIDER[1].key));
    try {
      assert.match((await acilmaz("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: GIDER[1].name })).message, /Kategoriler: /);
    } finally {
      await db.update(s.invoiceCategories).set({ active: true });
    }
    // Aynı kategori: bekliyorsa kontrol kartına yönlenir, beklemiyorsa değişiklik yok
    assert.match((await acilmaz("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: GIDER[0].name })).message, /zaten/);
    await db.update(s.invoices).set({ needsReview: true });
    assert.match((await acilmaz("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: GIDER[0].name })).message, /is=kontrol_edildi/);
  });

  test("kategori: faturasız alım kart açıkken bağlanırsa eylem reddeder; İngilizce gören kişi nedeni iki yerde de İngilizce okur", async () => {
    const f = await fatura();
    me = { ...ali, locale: "en" };
    const kart = await ac("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: KOMISYON.name }, { dil: "en" });
    const [kartId] = await db.insert(s.suppliers).values({ name: "Kuzey Süt", key: "kuzey süt" }).returning({ id: s.suppliers.id });
    await db.insert(s.supplierEntries).values({ supplierId: kartId.id, kind: "borc", costMode: "fatura", date: "2026-12-01", amount: 600, description: "Süt, Hasan'ın avansı", invoiceId: f.id, createdByName: "Veli" });
    const neden =
      `Kuzey Süt KS-104: a purchase without an invoice is linked to it (Purchase of 01.12.2026). An invoice in ${KOMISYON.name} isn’t part of the café’s goods purchases, so the linked purchase would drop out of income & expenses. ` +
      "Remove the link in the supplier’s account entries first. The category wasn’t changed.";
    const once = await tablolar();
    const out = await onayla(kart, { dil: "en" });
    assert.equal(out.status, "failed", out.message);
    assert.equal(out.message, neden);
    assert.deepEqual(await tablolar(), once);
    assert.equal((await acilmaz("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: KOMISYON.name }, { dil: "en" })).message, neden);
  });

  test("kategori ve kontrol: kalemi hammaddeye bağlı komisyon faturası kontrolde kalır; kart ve ileti bunu söyler, 'mal alışı sayılmasın' kararı verilmez", async () => {
    const f = await stokluFatura();
    // Kontrol kartı açılmaz
    assert.match((await acilmaz("fatura_kontrol_edildi", { tedarikci: "Aracı Pazar" })).message, /Kalemi hammaddeye bağlı ama kategorisi mal alışı değil: önce kategoriyi değiştirin/);
    // Kart açıkken kalemi bağlandıysa eylem onu kontrolde tutar: kart "yapıldı" demez
    await db.delete(s.parasutProductLinks);
    const kart = await ac("fatura_kontrol_edildi", { tedarikci: "Aracı Pazar" });
    const [line] = await db.select().from(s.parasutBillLines).where(eq(s.parasutBillLines.invoiceId, f.id));
    const [ing] = await db.select().from(s.ingredients).where(sql`name like 'Bağlı Süt%'`);
    await db.insert(s.parasutProductLinks).values({ productKey: line.productKey, productName: "SÜT 1 L", ingredientId: ing.id, factor: 1000 });
    const out = await onayla(kart);
    assert.equal(out.status, "failed", out.message);
    assert.match(out.message, /önce kategoriyi değiştirin/);
    assert.deepEqual([(await faturaSatiri(f.id)).needsReview, (await tablolar()).kalsin], [true, []]);

    // Mal alışından komisyona alınan fatura kontrolde kalır: ileti söyler, doğrulama bunu fark saymaz
    await db.update(s.invoices).set({ category: MAL.key, needsReview: false });
    const { kart: k2, out: o2 } = await yap("fatura_kategorisi", { tedarikci: "Aracı Pazar", kategori: KOMISYON.name });
    assert.deepEqual(k2.lines.at(-1), { label: "Kontrol", from: "Kontrol edildi", to: "Bekliyor" });
    assert.match(k2.warnings.join(" | "), /Fatura kontrol bekler: kalemi hammaddeye bağlı, kategorisi mal alışı değil\./);
    assert.equal(o2.message, "Kategori değişti ama fatura kontrole alındı: kalemi hammaddeye bağlı, kategorisi mal alışı değil.");
    assert.equal((await faturaSatiri(f.id)).needsReview, true);
    await geriAl(k2);
    assert.deepEqual([(await faturaSatiri(f.id)).category, (await faturaSatiri(f.id)).needsReview], [MAL.key, false]);
    // Zaten kontrol bekliyorsa kart "Kontrol edildi" demez
    await db.update(s.invoices).set({ needsReview: true });
    const { kart: bekleyen, out: bekledi } = await yap("fatura_kategorisi", { tedarikci: "Aracı Pazar", kategori: KOMISYON.name });
    assert.deepEqual(bekleyen.lines.at(-1), { label: "Kontrol", to: "Bekliyor" });
    assert.equal(bekledi.message, "Kategori değişti ama fatura kontrolde kaldı: kalemi hammaddeye bağlı, kategorisi mal alışı değil.");
    await geriAl(bekleyen);
    assert.deepEqual([(await faturaSatiri(f.id)).category, (await faturaSatiri(f.id)).needsReview], [MAL.key, true]);
    await db.update(s.invoices).set({ needsReview: false });

    // Karttan sonra "Kalsın" denmişse (kontrol kapandı, karar yeni kategori için verildi) Geri al o kararı silmez
    const { kart: kalan } = await yap("fatura_kategorisi", { tedarikci: "Aracı Pazar", kategori: KOMISYON.name });
    await db.update(s.invoices).set({ needsReview: false });
    await durumYaz("invoices.stockOnlyAccepted", [f.id]);
    const once = await tablolar();
    assert.match((await geriAl(kalan)).message, /Faturanın kategorisi ya da kontrolü bu arada değişmiş; geri alınmadı/);
    assert.deepEqual(await tablolar(), once);

    // Kararı verilmiş fatura: kart kararın düşeceğini söyler; Geri al kategoriyi döndürür, kararın gelmediğini de söyler
    await db.update(s.invoices).set({ category: KOMISYON.key, needsReview: false });
    await durumYaz("invoices.stockOnlyAccepted", [f.id]);
    const { kart: k3 } = await yap("fatura_kategorisi", { tedarikci: "Aracı Pazar", kategori: GIDER[0].name });
    assert.match(k3.warnings.join(" | "), /“mal alışı sayılmasın” kararı düşer; Geri al kararı geri getirmez/);
    const g3 = await geriAl(k3);
    assert.equal(g3.message, "Faturanın eski kategorisi geri yazıldı; “mal alışı sayılmasın” kararınız geri gelmedi, fatura kontrol bekliyor.");
    assert.deepEqual([(await faturaSatiri(f.id)).category, (await faturaSatiri(f.id)).needsReview, (await tablolar()).kalsin], [KOMISYON.key, true, []]);
  });

  // ------------------------------------------------ kasadan alım: özel kurallar

  test("kasadan alım bulma: aynı günün iki satırı yeriyle sorulur, modelin metninde yer yok; başka gün, tutar ve şube bulunmaz", async () => {
    await kasadanAlim();
    await kasadanAlim({ store: "Sahil Kırtasiye", amount: 95 });
    await kasadanAlim({ store: null, amount: 70, branchId: "marina" });
    for (const [arac, ek] of [["kasadan_alim_gidere_yaz", { kategori: "Market" }], ["kasadan_alim_listeden_cikar", {}]] as const) {
      const r = await acilmaz(arac, { gun: "2026-12-04", ...ek });
      assert.deepEqual([r.soru?.field, r.secenek?.map(duz)], ["satir", ["04.12.2026 · Köşe Yapı · 480,00 ₺ · Tuzla", "04.12.2026 · Sahil Kırtasiye · 95,00 ₺ · Tuzla"]], arac);
      // Alışverişin yeri modele gitmez (okuma aracıyla aynı kural)
      assert.doesNotMatch(r.message, /Köşe Yapı|Sahil/, arac);
      assert.match(duz(r.message), /04\.12\.2026 · 480,00 ₺ · Tuzla/);
      const tumu = await acilmaz(arac, { gun: "2026-12-04", ...ek }, { kapsam: ALL_BRANCHES });
      assert.equal(tumu.secenek?.length, 3, arac);
      assert.match(duz(tumu.secenek![2]), /yeri yazılmamış · 70,00 ₺ · Marina/);
      assert.equal((await ac(arac, { gun: "2026-12-04", sube: "Marina", ...ek }, { kapsam: ALL_BRANCHES })).branch, "Marina", arac);
      assert.match((await acilmaz(arac, { gun: "2026-12-05", ...ek })).message, /05\.12\.2026 günü faturası beklenen kasadan alım yok/, arac);
      assert.match((await acilmaz(arac, { gun: "2026-12-04", tutar: 12, ...ek })).message, /bulunamadı/, arac);
      assert.equal((await ac(arac, { gun: "2026-12-04", tutar: 95, ...ek })).lines[1].yalnizKart, true, arac);
    }
    // Aynı gün, yer ve tutar: soruyla ayrılmaz
    await temizle();
    await kasadanAlim();
    await kasadanAlim();
    const ikiz = await acilmaz("kasadan_alim_listeden_cikar", { gun: "2026-12-04" });
    assert.equal(ikiz.soru, null);
    assert.match(ikiz.message, /asistan ayıramaz/);
  });

  test("gidere yazma: gider fişin gününe yazılır; yeni alımda uyarır; kapalı ayda kart açılmaz, onayla yazım arasında kapanan ayda da yazılmaz", async () => {
    await kasadanAlim({ date: "2026-12-17", receiptDate: "2026-12-16" });
    const { kart } = await yap("kasadan_alim_gidere_yaz", { gun: "2026-12-17", kategori: "Onarım" });
    assert.match(kart.warnings.join(" | "), /Fatura birkaç gün içinde gelebilir/);
    assert.equal(kart.undo, "Kartla geri alınmaz: Aylık harcamalar › kayıt › Sil; satır yeniden faturasını bekler.");
    assert.equal((await tablolar()).gider[0].date, "2026-12-16");
    // Kartın dediği yol doğru: gider silinince alım yeniden bekler (ekranın işi; asistanda bu yol yok)
    await temizle();
    await kasadanAlim({ date: "2026-10-20" });
    await ayKapat("2026-10");
    assert.match((await acilmaz("kasadan_alim_gidere_yaz", { gun: "2026-10-20", kategori: "Market" })).message, /Ekim 2026 kapalı: yazılan harcama hesaba girmez, karar bekler/);
    await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
    const kart2 = await ac("kasadan_alim_gidere_yaz", { gun: "2026-10-20", kategori: "Market" });
    // Bayatlık denetiminden sonra, yazımdan önce kapanan ay: uyarlayıcı yazımdan hemen önce yeniden bakar
    const once = await tablolar();
    const out = await aradaBuOlurken("kasadan_alim_gidere_yaz", () => ayKapat("2026-10"), kart2);
    assert.equal(out.status, "failed", out.message);
    assert.match(out.message, /Ekim 2026 kapalı/);
    assert.deepEqual(await tablolar(), once);
  });

  test("harcama ekle: kapalı ayda kart açılmaz, onayla yazım arasında kapanan ayda yazılmaz; açık geçmiş ay uyarıyla yazılır", async () => {
    const girdi = { kategori: "Market", tutar: 40, tarih: "2026-10-20", sube: "Tuzla" };
    await ayKapat("2026-10");
    const ret = (await acilmaz("harcama_ekle", girdi)).message;
    assert.match(ret, /Ekim 2026 kapalı: yazılan harcama hesaba girmez, karar bekler\. Aylık harcamalar'dan yazıp/);
    await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
    const kart = await ac("harcama_ekle", girdi);
    assert.ok(kart.warnings.includes("Geçmiş ayın giderine yazılır: o ayın kârı değişir."), kart.warnings.join(" | "));
    const once = await tablolar();
    const out = await aradaBuOlurken("harcama_ekle", () => ayKapat("2026-10"), kart);
    assert.equal(out.status, "failed", out.message);
    assert.match(out.message, /Ekim 2026 kapalı/);
    assert.deepEqual(await tablolar(), once);
  });

  test("kasadan çıkan, gidere de yazılan: ayın kapanışı kartla yazım arasında değişirse yazılmaz; kapalı ayda sonuç giderin nerede beklediğini söyler", async () => {
    const girdi = { sube: "Tuzla", tur: "harcama", tutar: 80, yer: "Kırtasiye", belge: "fis", kategori: "Market", harcamalaraYaz: true };
    const kapananAy = async (kart: OpCard, olay: () => Promise<unknown>) => {
      const once = await tablolar();
      const out = await aradaBuOlurken("kasadan_cikan_ekle", olay, kart);
      assert.equal(out.status, "failed", out.message);
      assert.match(out.message, /Aralık 2026.* kapatıldı ya da yeniden açıldı; kartı yeniden isteyin/);
      assert.deepEqual(await tablolar(), once, "ne kasa satırı ne gider");
    };
    const ayAc = () => db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
    // Açıkken açılan kart "gider sayılır" der, kapalıyken açılan "karar bekler"; ikisi de öbür hâlde yazmaz
    await kapananAy(await ac("kasadan_cikan_ekle", girdi), () => ayKapat("2026-12"));
    const bayat = await ac("kasadan_cikan_ekle", girdi);
    await kapananAy(bayat, ayAc);
    await ayAc();
    const acikken = await ac("kasadan_cikan_ekle", girdi);
    await ayKapat("2026-12");
    assert.match((await onayla(acikken)).message, /kapatıldı ya da yeniden açıldı/, "bayatlık denetimi de söyler");

    const { out } = await yap("kasadan_cikan_ekle", girdi);
    assert.equal(out.message, "Kasadan çıkan eklendi; gideri Ayarlar › Dönem kapanışı'nda kararınızı bekliyor.");
    assert.equal((await tablolar()).gider.length, 1);
    const [en] = [await ac("kasadan_cikan_ekle", { ...girdi, tutar: 81 }, { dil: "en" })];
    assert.equal((await onayla(en, { dil: "en" })).message, "Cash-out added; its expense is waiting for your decision in Settings › Period closing.");
  });

  test("listeden çıkarma: iki kez sayılan satırda kart açılmaz; Geri al faturasına bağlanmış satırın bağını kesmez", async () => {
    // İki kez sayılan: gideri yazılmış, sonra faturası gelmiş (eylem bunu "Ayrı alım" diye kabul eder, kart etmez)
    const ikiKezSay = async (id: number) => {
      await db.insert(s.expenseEntries).values({ date: "2026-12-04", categoryId: market, amount: 480, cashOutId: id, branchId: "tuzla" });
      await fatura({ supplier: "Köşe Yapı", invoiceNo: "KY-9", date: "2026-12-04", amount: 480, payable: 480, dueDate: null });
    };
    await ikiKezSay((await kasadanAlim()).id);
    const { loadCashOutInvoiceState } = await import("../src/server/data/cash-out-invoices");
    assert.equal((await loadCashOutInvoiceState()).duplicates.length, 1);
    await acilmaz("kasadan_alim_listeden_cikar", { gun: "2026-12-04" });

    // Bayatlık denetiminden sonra, yazımdan önce iki kez sayılana dönen satır da çıkarılmaz
    await temizle();
    const c = await kasadanAlim();
    const arada = await aradaBuOlurken("kasadan_alim_listeden_cikar", () => ikiKezSay(c.id), await ac("kasadan_alim_listeden_cikar", { gun: "2026-12-04" }));
    assert.equal(arada.status, "failed", arada.message);
    assert.match(arada.message, /Bu alım artık beklemiyor/);
    assert.deepEqual((await tablolar()).isaret, []);

    await temizle();
    const d = await kasadanAlim();
    const { kart } = await yap("kasadan_alim_listeden_cikar", { gun: "2026-12-04" });
    // Sonra "Faturalar'a ekle" ile faturasına bağlandı: Geri al işareti silseydi alım iki kez sayılırdı
    const f = await fatura({ supplier: "Başka Unvan", invoiceNo: "BU-1", date: "2026-12-04", amount: 480, payable: 480 });
    await durumYaz(HANDLED, [{ id: d.id, by: "Veli", at: NOW, invoiceId: f.id }]);
    const geri = await geriAl(kart);
    assert.equal(geri.status, "done", geri.message);
    assert.deepEqual((await tablolar()).isaret, [{ id: d.id, by: "Veli", invoiceId: f.id }], "faturanın bağı yerinde");
    // Kartın yanındaki ekran eylemi olduğu gibi çalışır
    assert.equal((await alimlar.dismissCashOutInvoices({ ids: [d.id], undo: true })).ok, true);
    assert.deepEqual((await tablolar()).isaret, []);

    // Çıkarıldıktan sonra faturası geldi: işaret kalkar ama alım listeye dönmez; ileti "yeniden bekliyor" demez
    await temizle();
    await kasadanAlim();
    const { kart: gelen } = await yap("kasadan_alim_listeden_cikar", { gun: "2026-12-04" });
    await fatura({ supplier: "Köşe Yapı", invoiceNo: "KY-9", date: "2026-12-04", amount: 480, payable: 480, dueDate: null });
    const donmedi = await geriAl(gelen);
    assert.equal(donmedi.status, "undone", donmedi.message);
    assert.equal(donmedi.message, "Çıkarma geri alındı ama alım listede görünmez: faturası gelmiş ya da bir tedarikçi ödemesine bağlanmış görünüyor.");
    assert.deepEqual((await tablolar()).isaret, []);
    assert.deepEqual((await gecmis()).at(-1)!.action, "Asistan: kasadan alımın çıkarılması geri alındı");
  });

  // ------------------------------------------------ incelemeden sonra

  test("modele giden özet: hatırlatıcının açıklaması ve maaş kaleminin tutarı yalnız kartta (tek kartta ve planda)", async () => {
    const { cardResult } = await import("../src/server/ai/assistant/op-tools");
    await hatirlatici({ note: "Hasan'ın avansı düşülecek" });
    await db.insert(s.fixedExpenses).values([{ name: "Temizlikçi", section: "personel", amount: 4_321, vatRate: 0, branchId: "tuzla" }, { name: "Güvenlik hizmeti", section: "genel", amount: 1_000, vatRate: 0.2, branchId: "tuzla" }]);
    const duzenle = { hatirlatici: "Yazılım ücreti", aciklama: "Hasan'a elden verilecek" };
    const maas = { gider: "Temizlikçi", ilkTarih: "2027-01-05" };
    const kart = await ac("hatirlatici_duzenle", duzenle);
    // Kişi kartta ikisini de görür
    assert.deepEqual(kart.lines.map((l) => [l.label, l.from, l.to]), [["Açıklama", "Hasan'ın avansı düşülecek", "Hasan'a elden verilecek"]]);
    assert.equal(duz((await ac("sabit_giderden_hatirlatici", maas)).lines[0].to), "4.321,00 ₺");
    const adim = (islem: string, girdi: unknown) => ({ islem, girdi: JSON.stringify(girdi) });
    const planKarti = await plan.planSteps(ali as never, { adimlar: [adim("hatirlatici_duzenle", duzenle), adim("sabit_giderden_hatirlatici", maas)] }, { scope: "tuzla" });
    for (const [ne, k] of [["tek", kart], ["maaş", await ac("sabit_giderden_hatirlatici", maas)], ["plan", planKarti]] as const) {
      const giden = JSON.stringify(cardResult(k));
      assert.doesNotMatch(giden, /Hasan|avans|elden|4\.?321/, `${ne}: ${giden}`);
    }
    // Maaş olmayan giderin tutarı gider
    assert.match(duz(JSON.stringify(cardResult(await ac("sabit_giderden_hatirlatici", { ...maas, gider: "Güvenlik hizmeti" })))), /Tutar: 1\.200,00 ₺/);
  });

  /** Kişiye bağlı sayılan ve sayılmayan hatırlatıcılar; tutarın hiçbir yazımı başka bir sayıyla karışmaz */
  const KISIYE_BAGLI: [string, Partial<typeof s.reminders.$inferInsert> & { title: string }][] = [
    ["türü maaş", { title: "Barista", kind: "maas" }],
    ["türü ödeme, adı ücret", { title: "Elden ödenen", kind: "odeme" }],
    ["türü diğer, adı personelin", { title: "Selin'in payı", kind: "diger" }],
    ["bağlı gider personel bölümünde", { title: "Dış hizmet", kind: "odeme" }],
    ["bağlı gider personel grubunda, türü fatura", { title: "Danışman", kind: "fatura" }],
    ["türü fatura, adı açıkça avans", { title: "Derya avansı", kind: "fatura" }],
  ];
  const KISIYE_BAGLI_DEGIL: typeof KISIYE_BAGLI = [
    ["muhtasar (türü vergi)", { title: "Muhtasar ve SGK", kind: "vergi" }],
    ["muhtasar (türü ödeme)", { title: "Muhtasar ve SGK", kind: "odeme" }],
    ["kira", { title: "Depo kirası", kind: "kira" }],
    ["ödeme", { title: "Güvenlik", kind: "odeme" }],
    // Hizmetin ücreti; "Muhasebe" adlı hesap da kişi adı değildir
    ["hizmetin ücreti", { title: "Ortak muhasebe ücreti", kind: "odeme" }],
    ["hizmetin ücreti (türü fatura)", { title: "Muhasebe ücreti", kind: "fatura" }],
  ];
  async function kisiyeBagliKur() {
    await db.delete(s.staff);
    await db.insert(s.staff).values({ name: "Selin Ak", branchId: "tuzla", netSalary: 28_437 });
    await db.insert(s.fixedExpenses).values([
      { name: "Dış hizmet", section: "personel", amount: 28_437, vatRate: 0, branchId: "tuzla" },
      { name: "Danışman", section: "genel", panelGroup: "personel", amount: 28_437, vatRate: 0, branchId: null },
      // Marina'nın personel kalemi Tuzla'nın aynı adlı hatırlatıcısını kişiye bağlı yapmaz
      { name: "Güvenlik", section: "personel", amount: 5_000, vatRate: 0, branchId: "marina" },
    ]);
  }
  /** Dört kart: hepsi kayıttaki tutarı (28.437) ya da onunla farkını (düzenlemede 30.111 − 28.437 = 1.674) gösterir */
  const HATIRLATICI_KARTLARI: [OpAracAdi, Record<string, unknown>, tutar: string, para: number | null][] = [
    ["hatirlatici_odendi", {}, "28.437,00 ₺", -28_437],
    ["hatirlatici_duzenle", { tutar: 30_111 }, "28.437,00 ₺ → 30.111,00 ₺", 1_674],
    ["hatirlatici_ertele", { sure: "hafta" }, "28.437,00 ₺", null],
    ["hatirlatici_kapat", {}, "28.437,00 ₺", -28_437],
  ];
  const TUTAR_IZI = /28[.,]?437|1[.,]?674/;

  test("kişiye bağlı hatırlatıcı: kart tutarı bugünkü gibi gösterir, modele giden özette ne satırda ne para etkisinde yazar (dört kart, iki dil, plan)", async () => {
    const { cardResult } = await import("../src/server/ai/assistant/op-tools");
    const giden = (k: OpCard) => duz(JSON.stringify(cardResult(k)));
    await kisiyeBagliKur();
    for (const [ne, r] of KISIYE_BAGLI) {
      await db.delete(s.reminders);
      await hatirlatici({ amount: 28_437, ...r });
      for (const [arac, girdi, tutar, para] of HATIRLATICI_KARTLARI) {
        const kart = await ac(arac, { hatirlatici: r.title, ...girdi });
        const satir = kart.lines.find((l) => l.label === "Tutar");
        assert.equal(duz(lineText(satir!)), tutar, `${ne}, ${arac}: kişi kartta tutarı görür`);
        assert.deepEqual((kart.money ?? []).map((x) => x.delta), para === null ? [] : [para], `${ne}, ${arac}: kartın para etkisi`);
        const ozet = giden(kart);
        assert.doesNotMatch(ozet, TUTAR_IZI, `${ne}, ${arac}: ${ozet}`);
        assert.match(ozet, /"Tutar: \(tutar yalnız kartta\)"/, `${ne}, ${arac}: ${ozet}`);
        if (para !== null) assert.match(ozet, /"paraEtkisi":\["Bekleyen ödemeler \(Ocak 2027\): \(tutar yalnız kartta\)"\]/, `${ne}, ${arac}: ${ozet}`);
        assert.doesNotMatch(giden(await ac(arac, { hatirlatici: r.title, ...girdi }, { dil: "en" })), TUTAR_IZI, `${ne}, ${arac} (İngilizce)`);
      }
      const adim = (islem: string, girdi: unknown) => ({ islem, girdi: JSON.stringify(girdi) });
      await hatirlatici({ title: "Yazılım", amount: 900 });
      const planKarti = await plan.planSteps(ali as never, { adimlar: [adim("hatirlatici_odendi", { hatirlatici: r.title }), adim("hatirlatici_kapat", { hatirlatici: "Yazılım" })] }, { scope: "tuzla" });
      const ozet = giden(planKarti);
      assert.doesNotMatch(ozet, TUTAR_IZI, `${ne}, plan: ${ozet}`);
      assert.match(ozet, /−900,00 ₺/, `${ne}, plan: öteki adımın tutarı yazar`);
    }
    // Tutarı girilmemişse saklanacak bir şey yok: model "yalnız kartta" sanmaz
    await db.delete(s.reminders);
    await hatirlatici({ title: "Barista", kind: "maas", amount: null });
    for (const [arac, girdi] of HATIRLATICI_KARTLARI.filter(([a]) => a !== "hatirlatici_duzenle")) assert.match(giden(await ac(arac, { hatirlatici: "Barista", ...girdi })), /"Tutar: Yok"/, arac);
  });

  test("ödemeler okuması (Claude bağlantısı ve panel asistanı): kişiye bağlı hatırlatıcının tutarı ne satırda ne toplamda; ötekilerinki aynen", async () => {
    const { TOOLS } = await import("../src/server/mcp/tools");
    const oku = async () => {
      const arac = TOOLS.find((t) => t.name === "odemeler")!;
      return (await arac.run(arac.inputSchema.parse({ sube: "tuzla", nakitPlani: true }) as never, { base: "https://panel.test", now: new Date(NOW) })) as unknown as { kalemler: { baslik: string; tutar: number | null; tutarPanelde?: true }[]; ozet: Record<string, { adet: number; toplam: number }>; hesap: string[] };
    };
    for (const [ad, x] of KISIYE_BAGLI) {
      await temizle();
      await kisiyeBagliKur();
      await hatirlatici({ amount: 28_437, ...x });
      await hatirlatici({ title: "Depo kirası", kind: "kira", amount: 1_000 });
      const r = await oku();
      assert.doesNotMatch(JSON.stringify([r.kalemler, r.ozet, r.hesap]), /28\.?437|29\.?437/, ad);
      assert.deepEqual(r.kalemler.map((k) => [k.baslik, k.tutar, k.tutarPanelde]).sort(), [["Depo kirası", 1_000, undefined], [x.title, null, true]].sort(), ad);
      assert.deepEqual(r.ozet["45gun"], { adet: 2, toplam: 1_000 }, ad);
    }
    for (const [ad, x] of KISIYE_BAGLI_DEGIL) {
      await temizle();
      await kisiyeBagliKur();
      await hatirlatici({ amount: 28_437, ...x });
      const r = await oku();
      assert.deepEqual(r.kalemler.map((k) => [k.tutar, k.tutarPanelde]), [[28_437, undefined]], ad);
      assert.equal(r.ozet["45gun"].toplam, 28_437, ad);
    }
    // Panelde kaydı olmayan kişi ve hizmeti yapan kişi: kuşkulu ad gizlenir
    for (const title of ["Derya Hanım ücreti", "Muhasebeci ücreti", "Selin yazılım ücreti"]) {
      await temizle();
      await kisiyeBagliKur();
      await hatirlatici({ amount: 28_437, title, kind: "odeme" });
      assert.equal((await oku()).kalemler[0].tutar, null, title);
    }
    // Maaşlar'da ve hesaplarda olmayan, yalnız vardiyaya elle yazılmış çalışan (hangi şubede olursa olsun)
    await temizle();
    await kisiyeBagliKur();
    await db.insert(s.shifts).values({ branchId: "marina", date: "2026-03-02", personRef: "n:cagatay", userId: null, personName: "Çağatay", kind: "work", startMin: 600, endMin: 1080, updatedByName: "Ali" });
    await hatirlatici({ amount: 28_437, title: "Çağatay'a ödenecek", kind: "odeme" });
    const vardiyaci = await oku();
    assert.deepEqual([vardiyaci.kalemler[0].tutar, vardiyaci.kalemler[0].tutarPanelde, vardiyaci.ozet["45gun"].toplam], [null, true, 0]);
    // Vardiyadaki ad serbest metindir: şubenin adı, sayı ve görev ya da düzen sözcüğü kişi değildir; kişinin adı yine sayılır
    await db.insert(s.shifts).values(["Ayşegül (Marina)", "Temizlik", "Kasa", "Yedek", "Yeni eleman", "Kerem 10", "Su", "Ali Gündüz"].map((personName, i) => ({ branchId: "marina", date: "2026-03-03", personRef: `n:deneme-${i}`, userId: null, personName, kind: "work" as const, startMin: 600, endMin: 1080, updatedByName: "Ali" })));
    for (const [title, gorunur] of [["Marina elektrik", true], ["Temizlik malzemesi", true], ["Yazar kasa bakımı", true], ["Yedek parça", true], ["Yeni mağaza taksiti", true], ["Makine 10. taksit", true], ["Su ödemesi", true], ["Ayşegül'e ödenecek", false], ["Kerem'e kalan", false], ["Gündüz Bey'e kalan", false]] as const) {
      await temizle();
      await kisiyeBagliKur();
      await hatirlatici({ amount: 28_437, title, kind: "odeme" });
      assert.equal((await oku()).kalemler[0].tutar, gorunur ? 28_437 : null, title);
    }
    await db.delete(s.shifts);
    // Türü fatura: adı açıkça kişi ödemesiyse gizlenir; personelin adaşı, tedarikçi ve hizmet faturası değil
    const { kisiyeBagliHatirlaticilar } = await import("../src/server/data/kisiye-bagli-hatirlatici");
    const fatura = async (title: string) => (await kisiyeBagliHatirlaticilar([{ title, kind: "fatura" as const, branchId: null }])).length > 0;
    for (const title of ["Zeynep maaşı", "Ekim ücretleri", "Ali telefon avansı", "Ekim bordrosu", "Derya haftalığı", "October wages", "Ekim huzur hakkı", "Yönetim huzur hakları", "Ali tazminatı"]) assert.equal(await fatura(title), true, title);
    for (const title of ["Selin Tekstil", "Avansas", "Elektrik ücreti", "Personel yemeği", "Yazılım ücreti", "Aylık bakım", "Huzur Apartmanı aidatı", "Huzur Hakan Ticaret", "İşyeri sigorta primi"]) assert.equal(await fatura(title), false, title);
  });

  test("kişiye bağlı olmayan hatırlatıcının (muhtasar, kira, başka şubenin personel kaleminin adaşı) tutarı modele yine gider", async () => {
    const { cardResult } = await import("../src/server/ai/assistant/op-tools");
    await kisiyeBagliKur();
    for (const [ne, r] of KISIYE_BAGLI_DEGIL) {
      await db.delete(s.reminders);
      await hatirlatici({ amount: 28_437, ...r });
      for (const [arac, girdi, tutar, para] of HATIRLATICI_KARTLARI) {
        const ozet = duz(JSON.stringify(cardResult(await ac(arac, { hatirlatici: r.title, ...girdi }))));
        assert.ok(ozet.includes(`"Tutar: ${tutar}"`), `${ne}, ${arac}: ${ozet}`);
        if (para !== null) assert.match(ozet, /"paraEtkisi":\["Bekleyen ödemeler \(Ocak 2027\): [+−][\d.]+,00 ₺"\]/, `${ne}, ${arac}: ${ozet}`);
      }
    }
  });

  test("kişiye bağlılığı düzenlemeyle kalkan ya da başlayan hatırlatıcının farkı da modele gitmez; onay ve Geri al iletilerinde tutar yok", async () => {
    const { cardResult } = await import("../src/server/ai/assistant/op-tools");
    await kisiyeBagliKur();
    await hatirlatici({ amount: 28_437, title: "Barista", kind: "maas" });
    const kalkan = await ac("hatirlatici_duzenle", { hatirlatici: "Barista", yeniBaslik: "Güvenlik", tur: "odeme", tutar: 30_111 });
    assert.doesNotMatch(duz(JSON.stringify(cardResult(kalkan))), TUTAR_IZI, "eski hâli kişinin");
    await db.delete(s.reminders);
    await hatirlatici({ amount: 28_437, title: "Güvenlik" });
    const baslayan = await ac("hatirlatici_duzenle", { hatirlatici: "Güvenlik", yeniBaslik: "Barista", tur: "maas", tutar: 30_111 });
    assert.doesNotMatch(duz(JSON.stringify(cardResult(baslayan))), TUTAR_IZI, "yeni hâli kişinin");
    for (const [arac, girdi] of HATIRLATICI_KARTLARI) {
      await temizle();
      await kisiyeBagliKur();
      await hatirlatici({ amount: 28_437, title: "Barista", kind: "maas" });
      const kart = await ac(arac, { hatirlatici: "Barista", ...girdi });
      const yapildi = await onayla(kart);
      assert.equal(yapildi.status, "done", JSON.stringify(yapildi));
      const geri = await geriAl(kart);
      assert.equal(geri.status, "undone", JSON.stringify(geri));
      for (const o of [yapildi, geri]) assert.doesNotMatch(duz(o.message ?? ""), TUTAR_IZI, arac);
    }
  });

  test("sabit giderden: personel bölümünde olmayan ama kişiye ödenen giderin tutarı da yalnız kartta", async () => {
    const { cardResult } = await import("../src/server/ai/assistant/op-tools");
    await kisiyeBagliKur();
    await db.insert(s.fixedExpenses).values({ name: "Selin'e ödenen", section: "genel", amount: 28_437, vatRate: 0, branchId: "tuzla" });
    const kart = await ac("sabit_giderden_hatirlatici", { gider: "Selin'e ödenen", ilkTarih: "2027-01-05" });
    assert.equal(duz(kart.lines[0].to), "28.437,00 ₺");
    assert.doesNotMatch(duz(JSON.stringify(cardResult(kart))), TUTAR_IZI);
  });

  test("sabit giderden: aynı adlı açık hatırlatıcı aynı şubede ya da işletme genelindeyse açılmaz, başka şubedeyse kart uyarır; onayda da bakılır", async () => {
    const kira = (branchId: string | null) => ({ name: "Kira", section: "kira" as const, amount: 10_000, vatRate: 0, branchId });
    const girdi = { gider: "Kira", ilkTarih: "2027-01-05" };
    // Hatırlatıcı şubesiz (işletme geneli), gider Tuzla'nın: aynı ödeme iki kez beklenirdi
    await db.insert(s.fixedExpenses).values(kira("tuzla"));
    const genel = await hatirlatici({ title: "KİRA", kind: "kira", branchId: null, dueDate: "2027-01-03" });
    assert.match((await acilmaz("sabit_giderden_hatirlatici", girdi)).message, /“Kira” için açık bir hatırlatıcı zaten var \(sıradaki 03\.01\.2027\)/);
    // Kapalısı yalnız uyarır
    await hatirlaticiYaz({ active: false }, genel.id)();
    const kart = await ac("sabit_giderden_hatirlatici", girdi);
    assert.match(kart.warnings.join(" | "), /Aynı adla kapalı bir hatırlatıcı var/);
    // Kart açıkken işletme geneli açıldıysa onayda durur
    await hatirlaticiYaz({ active: true }, genel.id)();
    const out = await onayla(kart);
    assert.equal(out.status, "failed", out.message);
    assert.match(out.message, /için açık bir hatırlatıcı zaten var/);
    assert.equal((await tablolar()).hatirlatici.length, 1);

    // Gider işletme geneli, hatırlatıcı Marina'nın
    await temizle();
    await db.insert(s.fixedExpenses).values(kira(null));
    await hatirlatici({ title: "Kira", branchId: "marina", dueDate: "2027-01-04" });
    await acilmaz("sabit_giderden_hatirlatici", girdi);

    // İki şubenin iki kirası ayrı ödemedir: açılır, kart ötekini söyler
    await temizle();
    await db.insert(s.fixedExpenses).values(kira("tuzla"));
    await hatirlatici({ title: "Kira", branchId: "marina", dueDate: "2027-01-04" });
    const iki = await yap("sabit_giderden_hatirlatici", girdi);
    assert.match(iki.kart.warnings.join(" | "), /Aynı adla açık bir hatırlatıcı başka şubede var: Marina \(sıradaki 04\.01\.2027\)\. Aynı ödemeyse iki kez beklenir\./);
    assert.deepEqual((await tablolar()).hatirlatici.map((x) => x.branchId), ["marina", "tuzla"]);
  });

  test("yarış: iki erteleme tek kopya açar, erteleme ile Ödendi'den yalnız biri olur, aynı giderden iki kart tek hatırlatıcı açar; ekranın çağrıları değişmedi", async () => {
    const BU_ARADA = /Hatırlatıcı bu arada değişti; hiçbir şey yazılmadı/;
    // Bayatlık denetiminden sonra, yazımdan önce başka sekmede ertelendi / ödendi
    for (const [arac, girdi, olay] of [
      ["hatirlatici_ertele", { hatirlatici: "Yazılım ücreti", sure: "hafta" }, () => reminders.postponeReminder(1, "week")],
      ["hatirlatici_ertele", { hatirlatici: "Yazılım ücreti", sure: "hafta" }, () => reminders.markReminderDone(1)],
      ["hatirlatici_odendi", { hatirlatici: "Yazılım ücreti" }, () => reminders.postponeReminder(1, "week")],
      ["hatirlatici_odendi", { hatirlatici: "Yazılım ücreti" }, () => reminders.markReminderDone(1)],
    ] as const) {
      await temizle();
      await hatirlatici();
      let ara: Tablolar | null = null;
      const out = await aradaBuOlurken(arac, async () => {
        assert.equal((await olay()).ok, true);
        ara = await tablolar();
      }, await ac(arac, girdi));
      assert.equal(out.status, "failed", `${arac}: ${out.message}`);
      assert.match(out.message, BU_ARADA, arac);
      assert.deepEqual(await tablolar(), ara, arac);
    }
    // İki kişi iki kartı aynı anda onaylar
    await temizle();
    await hatirlatici();
    const ertele = [await ac("hatirlatici_ertele", { hatirlatici: "Yazılım ücreti", sure: "hafta" }), await ac("hatirlatici_ertele", { hatirlatici: "Yazılım ücreti", sure: "hafta" })];
    const out = await Promise.all(ertele.map((k) => onayla(k)));
    assert.deepEqual(out.map((o) => o.status).sort(), ["done", "failed"], out.map((o) => o.message).join(" | "));
    assert.deepEqual((await tablolar()).hatirlatici.map((x) => x.dueDate), ["2027-02-12", "2027-01-19"]);

    // Başka sekmenin yazımı sürerken: kart satırın kilidini bekler, sonra değiştiğini görür
    await temizle();
    await hatirlatici();
    const bekleyen = await ac("hatirlatici_ertele", { hatirlatici: "Yazılım ücreti", sure: "hafta" });
    let bitir = () => {};
    const izin = new Promise<void>((r) => (bitir = r));
    let oteki: Promise<void> = Promise.resolve();
    await new Promise<void>((yazildi, olmadi) => {
      oteki = db.transaction(async (tx) => {
        await tx.update(s.reminders).set({ dueDate: "2027-02-12" });
        yazildi();
        await izin;
      });
      oteki.catch(olmadi);
    });
    const onay = onayla(bekleyen);
    const kilitte = async () => Number((await db.execute<{ n: string }>(sql`select count(*) as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`))[0].n) > 0;
    for (let i = 0; i < 200 && !(await kilitte()); i++) await new Promise((r) => setTimeout(r, 25));
    bitir();
    await oteki;
    const sonuc = await onay;
    assert.equal(sonuc.status, "failed", sonuc.message);
    assert.match(sonuc.message, BU_ARADA);
    assert.deepEqual((await tablolar()).hatirlatici.map((x) => x.dueDate), ["2027-02-12"]);

    await temizle();
    await db.insert(s.fixedExpenses).values({ name: "Güvenlik hizmeti", section: "genel", amount: 1_000, vatRate: 0.2, branchId: "tuzla" });
    const girdi = { gider: "Güvenlik hizmeti", ilkTarih: "2027-01-15" };
    const arada = await aradaBuOlurken("sabit_giderden_hatirlatici", () => reminders.addFixedExpenseReminder(1, "2027-01-20"), await ac("sabit_giderden_hatirlatici", girdi));
    assert.equal(arada.status, "failed", arada.message);
    assert.match(arada.message, /“Güvenlik hizmeti” için açık bir hatırlatıcı zaten var \(sıradaki 20\.01\.2027\)/);
    assert.equal((await tablolar()).hatirlatici.length, 1);
    await db.delete(s.reminders);
    const ikisi = await Promise.all([await ac("sabit_giderden_hatirlatici", girdi), await ac("sabit_giderden_hatirlatici", girdi)].map((k) => onayla(k)));
    assert.deepEqual(ikisi.map((o) => o.status).sort(), ["done", "failed"], ikisi.map((o) => o.message).join(" | "));
    assert.equal((await tablolar()).hatirlatici.length, 1);
    // Ekranın "yine ekle"si ikinci satırı açar; eylem açtığı satırın kimliğini döndürür
    const yine = await reminders.addFixedExpenseReminder(1, "2027-01-15");
    const satirlar = (await tablolar()).hatirlatici;
    assert.deepEqual([yine.ok && yine.data.id, satirlar.length], [satirlar.at(-1)!.id, 2]);
  });

  test("ödendi: ödendikten sonra tutarı ya da notu değişen hatırlatıcıya Geri al yazmaz; alanı olmayan eski kartta dönem ve durum denetimi sürer", async () => {
    for (const [ne, set] of [["tutar", { amount: 1_234 }], ["not", { note: "elle düzeltildi" }], ["ayın günü", { anchorDate: "2027-01-31" }]] as const) {
      await temizle();
      await hatirlatici({ note: "dekontu yükle" });
      const { kart } = await yap("hatirlatici_odendi", { hatirlatici: "Yazılım ücreti" });
      await hatirlaticiYaz(set)();
      const once = await tablolar();
      const geri = await geriAl(kart);
      assert.equal(geri.status, "done", `${ne}: ${geri.message}`);
      assert.match(geri.message, /Hatırlatıcı bu arada değişmiş/, ne);
      assert.deepEqual(await tablolar(), once, ne);
    }
    await temizle();
    const r = await hatirlatici();
    const { kart } = await yap("hatirlatici_odendi", { hatirlatici: "Yazılım ücreti" });
    await db.execute(sql`update assistant_ops set undo = undo - 'after' where id = ${kart.id}`);
    assert.equal((await geriAl(kart)).status, "undone");
    assert.deepEqual(await hatirlaticiSatiri(r.id), r);
  });

  test("düzenleme: tutar kuruşa yuvarlanır; kartta görünen yazılır", async () => {
    const r = await hatirlatici();
    const { kart } = await yap("hatirlatici_duzenle", { hatirlatici: "Yazılım ücreti", tutar: 950.456 });
    assert.equal(duz(kart.lines[0].to), "950,46 ₺");
    assert.equal((await hatirlaticiSatiri(r.id)).amount, 950.46);
  });

  test("düzenleme: başka aya taşınan gün para etkisini o ayların bekleyenine göre söyler, ödenmeden atlanan dönemi yazar; tekrar değişince sonraki gün ve ay sonu uyarısı", async () => {
    const duzenle = (girdi: Record<string, unknown>) => ac("hatirlatici_duzenle", { hatirlatici: "Yazılım ücreti", ...girdi });
    const para = (k: OpCard) => (k.money ?? []).map((x) => [x.month, x.delta]);
    await hatirlatici();
    // Aylık 12 Ocak → 12 Şubat: Ocak'ın ödemesi düşer, Şubat'ınki zaten bekliyordu
    const ay = await duzenle({ tarih: "2027-02-12" });
    assert.deepEqual(para(ay), [["2027-01", -900]]);
    assert.match(ay.warnings.join(" | "), /12\.01\.2027 dönemi ödenmeden atlanır\./);
    const uc = await duzenle({ tarih: "2027-03-15", tutar: 1_000 });
    assert.deepEqual(para(uc), [["2027-01", -900], ["2027-03", 100]]);
    assert.match(uc.warnings.join(" | "), /12\.01\.2027 ile başlayan 2 dönem ödenmeden atlanır\./);
    // Sonraki dönemden önceki gün hiçbir dönemi atlatmaz
    assert.doesNotMatch((await duzenle({ tarih: "2027-01-20" })).warnings.join(" | "), /atlanır/);
    // Yalnız tekrar değişti: sonraki gün, bağlandığı güne göre
    const tekrar = await duzenle({ tekrar: "quarterly" });
    assert.deepEqual(tekrar.lines.map((l) => [l.label, l.to]), [["Tekrar", "3 ayda bir"], ["Ondan sonraki gün", "12 Nisan Pazartesi 2027"]]);
    assert.deepEqual((await duzenle({ tekrar: "none" })).lines.map((l) => l.label), ["Tekrar"]);

    // Haftalık: Ocak'ta dört dönem bekliyor
    await temizle();
    await hatirlatici({ repeat: "weekly", amount: 100, dueDate: "2027-01-04" });
    assert.deepEqual(para(await duzenle({ tutar: 150 })), [["2027-01", 200]]);
    // Tek seferlik: iki ayın satırı
    await temizle();
    await hatirlatici({ repeat: "none" });
    const tek = await duzenle({ tarih: "2027-02-12" });
    assert.deepEqual([para(tek), tek.warnings], [[["2027-01", -900], ["2027-02", 900]], []]);
    // Ay sonu: tekrar sonradan aylık yapıldıysa da ayın o gününde kalır
    await temizle();
    await hatirlatici({ repeat: "none", dueDate: "2027-02-28" });
    assert.match((await duzenle({ tekrar: "monthly" })).warnings.join(" | "), /Tekrar ayın bu gününde kalır/);
    for (const anchorDate of ["2027-01-31", "2027-01-30"]) {
      await hatirlaticiYaz({ anchorDate, repeat: "quarterly" })();
      assert.doesNotMatch((await duzenle({ tekrar: "monthly" })).warnings.join(" | "), /Tekrar ayın bu gününde kalır/, `${anchorDate}: şubatın 28'i bağlandığı gün değil`);
    }
  });

  test("erteleme ve sabit gider: giderin yeni tutarı sonraki dönemde başlıyorsa seri gideri izlemeyi bırakır; yeni hatırlatıcı değişikliği izler", async () => {
    await db.insert(s.fixedExpenses).values({ name: "Depo kirası", section: "kira", amount: 1_000, vatRate: 0.2, branchId: "tuzla" });
    await db.insert(s.fixedExpenseVersions).values({ fixedExpenseId: 1, fromMonth: "2027-02", period: "aylik", amount: 1_500 });
    assert.match((await uyarilari("sabit_giderden_hatirlatici", { gider: "Depo kirası", ilkTarih: "2027-01-12" })).join(" | "), /Tutar Şubat 2027 ayında değişiyor; hatırlatıcı değişikliği izler\./);
    await hatirlatici({ title: "Depo kirası", kind: "kira", amount: 1_200, note: "Sabit giderlerden" });
    assert.match((await uyarilari("hatirlatici_ertele", { hatirlatici: "Depo kirası", sure: "hafta" })).join(" | "), /“Depo kirası” sabit giderini izliyordu/);
    await db.delete(s.fixedExpenseVersions);
    assert.deepEqual(await uyarilari("hatirlatici_ertele", { hatirlatici: "Depo kirası", sure: "hafta" }), []);
    // Kendi şubesinin gideri bitti: süren işletme geneli gideri izler
    await db.update(s.fixedExpenses).set({ amount: 5_000, endMonth: "2026-10" });
    await db.insert(s.fixedExpenses).values({ name: "Depo kirası", section: "kira", amount: 1_000, vatRate: 0.2, branchId: null });
    assert.match((await uyarilari("hatirlatici_duzenle", { hatirlatici: "Depo kirası", tutar: 900 })).join(" | "), /“Depo kirası” sabit giderini izliyordu/);
  });

  test("süre sınırları: kapatılan ödeme yedi gün içindeyse 'bekliyor', kasadan alım bir haftadan yeniyse 'fatura gelebilir' der", async () => {
    for (const [dueDate, bekler] of [["2026-12-24", true], ["2026-12-25", true], ["2026-12-26", false]] as const) {
      await temizle();
      await hatirlatici({ dueDate });
      assert.equal((await uyarilari("hatirlatici_kapat", { hatirlatici: "Yazılım ücreti" })).some((w) => w.startsWith("Bu dönemin ödemesi hâlâ bekliyor")), bekler, dueDate);
    }
    for (const [date, yeni] of [["2026-12-10", false], ["2026-12-11", false], ["2026-12-12", true]] as const) {
      await temizle();
      await kasadanAlim({ date });
      assert.equal((await uyarilari("kasadan_alim_gidere_yaz", { gun: date, kategori: "Market" })).includes("Fatura birkaç gün içinde gelebilir."), yeni, date);
    }
  });

  test("kapatma: nakit planının kendi tahmininden saymayı sürdürdüğü ödeme söylenir (sabit gider, her ay girilen harcama, maaş); ötekilerde söylenmez", async () => {
    const SURER = "Nakit planı bu ödemeyi kendi tahmininden saymayı sürdürür.";
    await db.insert(s.fixedExpenses).values([
      { name: "Depo kirası", section: "kira", amount: 1_000, branchId: "tuzla" },
      { name: "Yıllık sigorta", section: "genel", amount: 1_000, period: "yillik", branchId: "tuzla" },
      { name: "Eski depo", section: "genel", amount: 1_000, endMonth: "2026-10", branchId: "tuzla" },
      // Biten Tuzla'nınkinin yerine süren işletme geneli; ayı gelmemiş; yalnız öbür şubenin
      { name: "Otopark", section: "genel", amount: 1_000, endMonth: "2026-10", branchId: "tuzla" },
      { name: "Otopark", section: "genel", amount: 1_000, branchId: null },
      { name: "Yeni depo", section: "genel", amount: 1_000, startMonth: "2027-06", branchId: "tuzla" },
      { name: "Marina deposu", section: "genel", amount: 1_000, branchId: "marina" },
    ]);
    const [reklam] = await db.insert(s.expenseCategories).values({ name: "Afiş dağıtımı", section: "genel", monthly: true }).returning({ id: s.expenseCategories.id });
    try {
      const surer = async (x: Partial<typeof s.reminders.$inferInsert>) => {
        await db.delete(s.reminders);
        await hatirlatici({ dueDate: "2027-03-12", ...x });
        return (await uyarilari("hatirlatici_kapat", { hatirlatici: x.title })).includes(SURER);
      };
      assert.equal(await surer({ title: "DEPO KİRASI" }), true);
      assert.equal(await surer({ title: "Yıllık sigorta" }), false, "yıllık gider yayılmaz");
      assert.equal(await surer({ title: "Eski depo" }), false, "bitmiş gider");
      assert.equal(await surer({ title: "Otopark", branchId: "tuzla" }), true, "bitenin yerine süren gider");
      assert.equal(await surer({ title: "Yeni depo" }), false, "Haziran'da başlayacak gider planda yok");
      assert.equal(await surer({ title: "Marina deposu", branchId: "tuzla" }), false, "başka şubenin gideri bu ödeme değil");
      assert.equal(await surer({ title: "Afiş dağıtımı" }), false, "bu ay ve geçen ay girilmemiş");
      await db.insert(s.expenseEntries).values({ date: "2026-11-20", categoryId: reklam.id, amount: 300, branchId: "tuzla" });
      assert.equal(await surer({ title: "Afiş dağıtımı" }), true);
      assert.equal(await surer({ title: "Personel maaşları", kind: "maas" }), true);
      assert.equal(await surer({ title: "SGK primi", kind: "vergi" }), true);
      assert.equal(await surer({ title: "Muhasebeci", kind: "maas", note: "Sabit giderlerden" }), false, "bordro değil");
      assert.equal(await surer({ title: "Tabela boyası" }), false);
    } finally {
      await db.execute(sql`truncate expense_entries cascade`);
      await db.delete(s.expenseCategories).where(eq(s.expenseCategories.id, reklam.id));
    }
  });

  test("kategori: kartın para cümlesi gelir-giderin saydığı yerle aynı (KDV hariç, bağlı kalem mal alışında, sayılmayan kategori)", async () => {
    const SARF = GIDER.find((c) => c.name === "Temizlik & Sarf")!;
    const SARF_YERI = "Temizlik & sarf malzemesi";
    const cumle = async (kategori: string, x: Partial<typeof s.invoices.$inferInsert> = {}, dil?: Dil) => {
      await db.execute(sql`truncate invoices restart identity cascade`);
      await fatura(x);
      return uyarilari("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori }, { dil });
    };
    assert.deepEqual(await cumle(SARF.name, { amount: 550, discount: 50 }), [`KDV hariç 500,00 ₺ gelir-giderde yer değiştirir: Mal alışı → ${SARF_YERI}.`]);
    assert.deepEqual(await cumle(KOMISYON.name), ["KDV hariç 600,00 ₺ gelir-giderde yer değiştirir: Mal alışı → Komisyon."]);
    // Aynı rolde de tutar yer değiştirebilir: biri aylık harcamaya bağlı, öteki değil
    assert.deepEqual(await cumle(GIDER[0].name, { category: SARF.key }), [`KDV hariç 600,00 ₺ gelir-giderden çıkar (${SARF_YERI}): ${GIDER[0].name} faturaları orada sayılmaz.`]);
    assert.deepEqual(await cumle(SARF.name, { category: GIDER[0].key }), [`KDV hariç 600,00 ₺ gelir-gidere girer: ${SARF_YERI}.`]);
    const KIMILDAMAZ = "Gelir-giderde hiçbir tutar yer değiştirmez.";
    assert.deepEqual(await cumle(GIDER[1].name, { category: GIDER[0].key }), [KIMILDAMAZ]);
    assert.deepEqual(await cumle(SEED_CATEGORIES.find((c) => c.key === GOODS_CATEGORIES[1])!.name), [KIMILDAMAZ]);
    assert.equal((await cumle(KAFE_DISI.name))[0], `KDV hariç 600,00 ₺ gelir-giderden çıkar (Mal alışı): ${KAFE_DISI.name} faturaları orada sayılmaz.`);
    assert.deepEqual(await cumle(SARF.name, { amount: -80, payable: -96 }), [`KDV hariç -80,00 ₺ gelir-giderde yer değiştirir: Mal alışı → ${SARF_YERI}.`]);
    assert.deepEqual(await cumle(SARF.name, {}, "en"), ["600.00 ₺ (VAT excluded) moves in Income & expenses: Goods purchase → Cleaning & consumables."]);

    // Kalemi hammaddeye bağlı fatura: bağlı kalem kategorisi ne olursa olsun mal alışında
    await temizle();
    const f = await stokluFatura({ category: MAL.key, needsReview: false });
    const BAGLI = "Hammaddeye bağlı kalemler mal alışında kalır.";
    assert.deepEqual(await uyarilari("fatura_kategorisi", { tedarikci: "Aracı Pazar", kategori: SARF.name }), [KIMILDAMAZ, BAGLI]);
    await db.insert(s.parasutBillLines).values({ invoiceId: f.id, externalId: "t24-sarf", productKey: "araci|cop-poseti", productName: "ÇÖP POŞETİ", quantity: 1, unit: "Adet", unitPrice: 200, netTotal: 200 });
    assert.deepEqual(await uyarilari("fatura_kategorisi", { tedarikci: "Aracı Pazar", kategori: SARF.name }), [`KDV hariç 150,00 ₺ gelir-giderde yer değiştirir: Mal alışı → ${SARF_YERI}.`, BAGLI]);
  });

  test("kategori: kafe dışından çıkan faturanın kalemi hammadde fiyatını da yazar; kart ve Geri al bunu söyler", async () => {
    const FIYAT = "Bu faturanın kalemleri hammadde fiyatını da güncelleyebilir; Geri al fiyatı geri getirmez, Hammaddeler'den düzeltin.";
    const kur = async (bag: Partial<typeof s.parasutProductLinks.$inferInsert>, kategori: string) => {
      await temizle();
      await stokluFatura({ category: kategori, needsReview: false }, bag);
      await db.update(s.parasutBillLines).set({ quantity: 5 });
    };
    const girdi = { tedarikci: "Aracı Pazar", kategori: MAL.name };
    const fiyat = async () => (await db.select().from(s.ingredients))[0].packagePrice;
    await kur({ updatePrice: true }, KAFE_DISI.key);
    const { kart } = await yap("fatura_kategorisi", girdi);
    assert.ok(kart.warnings.includes(FIYAT), kart.warnings.join(" | "));
    assert.equal(await fiyat(), 120, "faturadaki fiyat yazıldı");
    const geri = await geriAl(kart);
    assert.equal(geri.status, "undone", geri.message);
    assert.equal(geri.message, "Faturanın eski kategorisi geri yazıldı. Hammadde fiyatı değiştiyse geri gelmedi; Hammaddeler'den düzeltin.");
    assert.equal(await fiyat(), 120, "Geri al fiyata dokunmaz");
    // Aynı faturanın fiyatı bir kez uygulanır: ikinci kart uyarmaz
    assert.ok(!(await uyarilari("fatura_kategorisi", girdi)).includes(FIYAT));
    // Fiyat güncellemesi kapalı bağlantı ve kafenin içinde kalan kategori uyarmaz
    await kur({ updatePrice: false }, KAFE_DISI.key);
    assert.ok(!(await uyarilari("fatura_kategorisi", girdi)).includes(FIYAT));
    await kur({ updatePrice: true }, GIDER[0].key);
    assert.ok(!(await uyarilari("fatura_kategorisi", girdi)).includes(FIYAT));
  });

  test("kontrol edildi: 'mal alışı sayılmasın' kararı verilmiş faturada kart ve Geri al kararın düşeceğini söyler", async () => {
    const f = await stokluFatura();
    await durumYaz("invoices.stockOnlyAccepted", [f.id]);
    const { kart } = await yap("fatura_kontrol_edildi", { tedarikci: "Aracı Pazar" });
    assert.match(kart.warnings.join(" | "), /Bu fatura için “mal alışı sayılmasın” kararınız var; Geri al bu kararı da kaldırır\./);
    assert.deepEqual((await tablolar()).kalsin, [f.id], "onay karara dokunmaz");
    const geri = await geriAl(kart);
    assert.equal(geri.message, "Fatura yeniden kontrol bekliyor; “mal alışı sayılmasın” kararınız da kalktı.");
    assert.deepEqual([(await faturaSatiri(f.id)).needsReview, (await tablolar()).kalsin], [true, []]);
  });

  test("bu arada olan iş: kategorisi başkasınca değişen ve başkasınca kontrol edilen faturada kart 'yapıldı' demez", async () => {
    await fatura({ needsReview: true });
    const kategori = await aradaBuOlurken("fatura_kategorisi", faturaYaz({ category: GIDER[0].key }), await ac("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: GIDER[0].name }));
    assert.deepEqual([kategori.status, kategori.message, kategori.undoUntil], ["failed", "Kategori değişmedi; fatura zaten bu kategoride.", null]);
    await faturaYaz({ needsReview: true })();
    const kontrol = await aradaBuOlurken("fatura_kontrol_edildi", faturaYaz({ needsReview: false }), await ac("fatura_kontrol_edildi", { tedarikci: "Kuzey Süt" }));
    assert.deepEqual([kontrol.status, kontrol.message, kontrol.undoUntil], ["failed", "Fatura zaten kontrol edilmiş; değişiklik olmadı.", null]);
    assert.equal((await gecmis()).filter((l) => isPanelAssistantVia(l.via)).length, 0);
  });

  test("yarım kalan Geri al: ilk yazım olup ikincisi olmazsa ileti neyin kaldığını söyler", async () => {
    const r = await hatirlatici({ title: "SGK primi", dueDate: "2027-02-28", anchorDate: "2027-01-31" });
    const { kart: gun } = await yap("hatirlatici_duzenle", { hatirlatici: "SGK primi", tarih: "2027-02-25" });
    const g1 = await yazilamazken("reminders", "new.anchor_date = '2027-01-31'", () => geriAl(gun));
    assert.equal(g1.status, "undone", g1.message);
    assert.match(g1.message, /^Eski değerler geri yazıldı ama ay sonu günü geri konamadı \(.+\); Ödemeler'den günü kontrol edin\.$/);
    assert.deepEqual([(await hatirlaticiSatiri(r.id)).dueDate, (await hatirlaticiSatiri(r.id)).anchorDate], ["2027-02-28", "2027-02-28"]);

    await temizle();
    await hatirlatici();
    const { kart: ertele } = await yap("hatirlatici_ertele", { hatirlatici: "Yazılım ücreti", sure: "hafta" });
    const g2 = await yazilamazken("reminders", "new.repeat = 'none'", () => geriAl(ertele));
    assert.equal(g2.status, "undone", g2.message);
    assert.match(g2.message, /^Erteleme geri alındı ama 19\.01\.2027 tarihli kopya kapatılamadı \(.+\): aynı ödeme iki kez görünür; Ödemeler'den kapatın\.$/);
    assert.deepEqual((await tablolar()).hatirlatici.map((x) => [x.dueDate, x.active]), [["2027-01-12", true], ["2027-01-19", true]]);

    await fatura({ needsReview: true });
    const { kart: kategori } = await yap("fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: GIDER[0].name });
    const g3 = await yazilamazken("invoices", "new.needs_review and not old.needs_review", () => geriAl(kategori));
    assert.equal(g3.status, "undone", g3.message);
    assert.match(g3.message, /^Eski kategori geri yazıldı ama fatura yeniden kontrol bekleyene alınamadı \(.+\)\.$/);
    assert.deepEqual((await tablolar()).fatura.map((x) => [x.category, x.needsReview]), [[MAL.key, false]]);
  });

  test("vade: kısmen ödenmiş faturada kart kalanı söyler", async () => {
    await fatura({ outstanding: 200 });
    for (const [arac, ek] of [["fatura_vadesi_ertele", { sure: "ay" }], ["fatura_vadesi_ayarla", { vade: "2027-02-01" }]] as const) {
      assert.deepEqual((await ac(arac, { tedarikci: "Kuzey Süt", ...ek })).lines.map((l) => duz(`${l.label}: ${l.to}`))[1], "Ödenecek: 200,00 ₺ (toplam 600,00 ₺)", arac);
    }
  });

  test("gün adı: 'cuma' cuma günü söylenince hatırlatıcının ve vadenin yeni günü sorulur; tarih söylenmişse sorulmaz", async () => {
    await hatirlatici();
    await fatura();
    const dedi = (text: string): AssistantTurn[] => [{ role: "user", text }];
    for (const [arac, girdi, soz] of [
      ["hatirlatici_duzenle", { hatirlatici: "Yazılım ücreti", tarih: "2026-12-18" }, "Yazılım ücreti hatırlatıcısı cuma olsun"],
      ["fatura_vadesi_ayarla", { tedarikci: "Kuzey Süt", vade: "2026-12-18" }, "Kuzey Süt faturasının vadesi cuma olsun"],
    ] as const) {
      const r = await acilmaz(arac, girdi, { turns: dedi(soz) });
      assert.deepEqual([r.soru?.field, r.secenek], ["gun", ["Bugün Cuma (18 Aralık 2026)", "Gelecek hafta Cuma (25 Aralık 2026)"]], arac);
      await ac(arac, girdi, { turns: dedi(soz.replace("cuma", "18 Aralık")) });
    }
    // Günü değişmeyen düzenlemede sorulmaz
    await ac("hatirlatici_duzenle", { hatirlatici: "Yazılım ücreti", tutar: 950 }, { turns: dedi("cuma hatırlat dediğim yazılım ücreti 950 olsun") });
  });

  test("silen yollar: hiçbir kart ve Geri al bir satır eksiltmez (bütün kartlar aynı tablolarda art arda)", async () => {
    await hatirlatici();
    await hatirlatici({ title: "Depo kirası", kind: "kira", dueDate: "2027-01-05" });
    await db.insert(s.fixedExpenses).values({ name: "Güvenlik hizmeti", section: "genel", amount: 1_000, vatRate: 0.2, branchId: "tuzla" });
    await fatura({ needsReview: true });
    await kasadanAlim();
    let once = await tablolar();
    for (const [arac, girdi] of [
      ["hatirlatici_duzenle", { hatirlatici: "Depo kirası", tarih: "2027-01-09" }],
      ["hatirlatici_ertele", { hatirlatici: "Yazılım ücreti", sure: "hafta" }],
      ["hatirlatici_kapat", { hatirlatici: "Depo kirası" }],
      ["sabit_giderden_hatirlatici", { gider: "Güvenlik hizmeti", ilkTarih: "2027-01-15" }],
      ["fatura_vadesi_ertele", { tedarikci: "Kuzey Süt", sure: "ay" }],
      ["fatura_vadesi_ayarla", { tedarikci: "Kuzey Süt", vade: "2027-01-25" }],
      ["fatura_kontrol_edildi", { tedarikci: "Kuzey Süt" }],
      ["fatura_kategorisi", { tedarikci: "Kuzey Süt", kategori: GIDER[0].name }],
      ["kasadan_alim_listeden_cikar", { gun: "2026-12-04" }],
      ["kasadan_alim_gidere_yaz", { gun: "2026-12-04", kategori: "Market" }],
    ] as const) {
      const { kart } = await yap(arac, girdi);
      const sonra = await tablolar();
      eksilmedi(once, sonra, arac);
      assert.ok(sonra.fatura.every((f) => f.dueDate !== null), `${arac}: vade boşalmaz`);
      await geriAl(kart);
      const son = await tablolar();
      eksilmedi(sonra, son, `${arac} geri al`);
      assert.ok(son.fatura.every((f) => f.dueDate !== null), `${arac} geri al: vade boşalmaz`);
      once = son;
    }
    assert.equal((await db.select().from(s.assistantOps).where(and(eq(s.assistantOps.status, "undone")))).length, 9);
  });
});
