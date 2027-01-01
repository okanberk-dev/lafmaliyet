// Panel asistanının tedarikçi hesabı kartları gerçek Postgres'te ve gerçek eylemlerle (T24 2. bölüm; docs/ASISTAN-ISLEMLER.md
// § 2.5): borç ekleme, faturasız alımın ödenmesi, ertelenmesi, vadesi ve fatura uyarısı, aday faturanın ayrılması, kasa satırının
// ayrı tutulması; tedarikçi ödemesi kartı kapatacağı kalemleri söyler. Kart hiçbir şey yazmaz; onay bir kez yazar ve yeniden
// okununca tutar; kartın gördüğü değiştiyse hiçbir şey yazılmaz; Geri al eski hâli döndürür, hiçbir satır eksilmez. Oturum ve
// next/cache taklit edilir, saat 18 Aralık 2026 Cuma'da durur; Claude'a istek gitmez.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Çalıştırma: npm run test:db -- tests/asistan-cari-kartlari-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, mock, test } from "node:test";

import { eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { QuestionError } from "../src/lib/assistant/ask";
import type { OpAracAdi, OpName } from "../src/lib/assistant/op-specs";
import { lineText, OP_UNDO_MS, type OpCard, type OpOutcome, type OpVerify } from "../src/lib/assistant/ops";
import type { AssistantTurn } from "../src/lib/assistant/protocol";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import * as s from "../src/server/db/schema";
import { ikiOnayli } from "./helpers/asistan-onay";
import { dalCapabilities } from "./helpers/dal-stub";
import { GOODS_CATEGORIES } from "./helpers/fatura-kategorileri";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_cari_${process.pid}`;
/** 18 Aralık 2026 Cuma, İstanbul 12.00 */
const NOW = "2026-12-18T12:00:00+03:00";
const AYRI = "cari.kasa-ayri";

type Kisi = { id: number; name: string; role: "admin" | "manager" | "staff"; branchId?: string | null; subeKapsami?: string[]; anaIsletme?: boolean; locale?: Dil };

describe("asistanın tedarikçi hesabı kartları: veritabanında", { skip: !SERVER_URL && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  let cari: typeof import("../src/server/actions/cari");
  const ali: Kisi = { id: 0, name: "Ali Yönetici", role: "admin" };
  const mert: Kisi = { id: 0, name: "Mert Müdür", role: "manager", branchId: "tuzla" };
  const ayse: Kisi = { id: 0, name: "Ayşe", role: "staff", branchId: "tuzla" };
  let me: Kisi = ali;
  let market = 0;

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "asistan-cari-kartlari-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
      // Gerçek kapının iki koşulu: rol ve işletme geneli yüzey (tedarikçi hesabı bir şubenin değildir)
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
    await db.insert(s.expenseCategories).values([{ name: "Market", section: "genel" }, { name: "Onarım", section: "genel" }]).onConflictDoNothing();
    market = (await db.select().from(s.expenseCategories).where(eq(s.expenseCategories.name, "Market")))[0].id;
    plan = await import("../src/server/assistant-ops/plan");
    confirm = ikiOnayli(await import("../src/server/assistant-ops/confirm"));
    cari = await import("../src/server/actions/cari");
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
    await db.execute(sql`truncate invoices, cash_outs, expense_entries, supplier_allocations, supplier_entries, suppliers, assistant_ops, activity_log restart identity cascade`);
    await db.delete(s.integrationState).where(inArray(s.integrationState.key, [AYRI, "donem.kapali", "payments.recent", "notify.settings"]));
    await db.update(s.expenseCategories).set({ active: true });
  }

  const durum = async <T,>(key: string): Promise<T | null> => ((await db.select().from(s.integrationState).where(eq(s.integrationState.key, key)))[0]?.value as T | undefined) ?? null;
  const durumYaz = (key: string, value: unknown) => db.insert(s.integrationState).values({ key, value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  /** Kartların dokunabildiği bütün tablolar, bütün sütunlarıyla (`updatedAt` dışında) */
  const saatsiz = <T extends object>(rows: T[]) => rows.map((r): Omit<T, "updatedAt"> => ({ ...r, updatedAt: null }));
  const tablolar = async () => ({
    cari: saatsiz(await db.select().from(s.supplierEntries).orderBy(s.supplierEntries.id)),
    dagitim: await db.select().from(s.supplierAllocations).orderBy(s.supplierAllocations.id),
    fatura: saatsiz(await db.select().from(s.invoices).orderBy(s.invoices.id)),
    kasa: saatsiz(await db.select().from(s.cashOuts).orderBy(s.cashOuts.id)),
    gider: saatsiz(await db.select().from(s.expenseEntries).orderBy(s.expenseEntries.id)),
    ayri: (await durum<number[]>(AYRI)) ?? [],
  });
  type Tablolar = Awaited<ReturnType<typeof tablolar>>;
  const TABLOLAR = ["cari", "dagitim", "fatura", "kasa", "gider"] as const;
  /** Hiçbir tabloda satır eksilmez: silen yol yok */
  const eksilmedi = (once: Tablolar, sonra: Tablolar, ne: string) => {
    for (const t of TABLOLAR) assert.ok(sonra[t].length >= once[t].length, `${ne}: ${t} ${once[t].length} → ${sonra[t].length}`);
  };

  const ac = (arac: OpAracAdi, girdi: unknown, x: { kim?: Kisi; kapsam?: string; dil?: Dil; turns?: AssistantTurn[] } = {}): Promise<OpCard> => plan.planOp((x.kim ?? ali) as never, arac, girdi, { scope: x.kapsam ?? "tuzla", dil: x.dil, turns: x.turns });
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
  const uyarilari = async (arac: OpAracAdi, girdi: unknown) => (await ac(arac, girdi)).warnings.map(duz);
  /** Tutarın bölünmez boşluğu düz boşluk olarak karşılaştırılır */
  const duz = (t: string) => t.replace(/\u00a0/g, " ");

  // ------------------------------------------------ kayıtlar

  const kart = async (x: Partial<typeof s.suppliers.$inferInsert> = {}) => (await db.insert(s.suppliers).values({ key: "kuzey-sut", name: "Kuzey Süt", paymentTermDays: 30, paymentMethod: "havale", ...x }).returning())[0];
  const alim = async (x: Partial<typeof s.supplierEntries.$inferInsert> = {}) =>
    (await db.insert(s.supplierEntries).values({ supplierId: 1, kind: "borc", date: "2026-12-01", amount: 1_250, description: "süt alımı", costMode: "fatura", dueDate: "2026-12-20", createdByName: "Ali", ...x }).returning())[0];
  const odeme = (amount: number, x: Partial<typeof s.supplierEntries.$inferInsert> = {}) => alim({ kind: "odeme", amount, description: null, costMode: null, dueDate: null, method: "havale", ...x });
  const fatura = async (x: Partial<typeof s.invoices.$inferInsert> = {}) =>
    (await db.insert(s.invoices).values({ date: "2026-12-05", supplier: "Kuzey Süt", invoiceNo: "KS-104", category: GOODS_CATEGORIES[0], amount: 1_250, payable: 1_250, unpaid: true, dueDate: "2026-12-28", ...x }).returning())[0];
  const teslim = async (x: Partial<typeof s.cashOuts.$inferInsert> = {}) =>
    (await db.insert(s.cashOuts).values({ branchId: "tuzla", date: "2026-12-10", kind: "teslim", amount: 480, store: "Kuzey Süt", description: "ödeme", createdByName: "Ayşe", ...x }).returning())[0];
  const alimYaz = (set: Partial<typeof s.supplierEntries.$inferInsert>) => () => db.update(s.supplierEntries).set(set).where(eq(s.supplierEntries.id, 1));
  const satirlari = (k: OpCard) => k.lines.map((l) => duz(`${l.label}: ${lineText(l)}`));
  const BUL = { tedarikci: "kuzey süt" };
  const BORC = { ...BUL, tutar: 900, alimGunu: "2026-12-16", neAlindi: "peynir", gider: "faturasi_gelecek" };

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
    /** İşaret ekrandan kalkmış: kayıt zaten eski hâlinde, Geri al yazmadan "geri alındı" der */
    zatenEski?: () => Promise<unknown>;
    gecmis: RegExp;
    en: RegExp;
  }
  const ALIM_BAYAT: Vaka["bayat"] = [
    ["tutar", alimYaz({ amount: 1_251 })],
    ["gün", alimYaz({ date: "2026-12-02" })],
    ["ne alındı", alimYaz({ description: "krema" })],
    ["silindi", () => db.delete(s.supplierEntries).where(eq(s.supplierEntries.id, 1))],
  ];
  const baglandi = async () => alimYaz({ invoiceId: (await fatura({ invoiceNo: "KS-900", date: "2026-08-01", amount: 5_000, payable: 5_000 })).id })();
  const odendi = async () => {
    const p = await odeme(1_250);
    await db.insert(s.supplierAllocations).values({ paymentId: p.id, debtId: 1, amount: 1_250, createdByName: "Ali" });
  };
  const VAKALAR = {
    tedarikci_borcu_ekle: {
      kur: () => kart(),
      arac: "tedarikci_borcu_ekle",
      girdi: { ...BORC, gider: "gidere_yaz", kategori: "Market", sube: "Marina", vade: "2027-01-10", aciklama: "elden irsaliye" },
      baslik: "Kuzey Süt hesabına borç: 900,00 ₺",
      satirlar: ["Alım günü: 16 Aralık Çarşamba 2026", "Ne alındı: peynir", "Tutar: 900,00 ₺", "Vade: 10.01.2027", "Gider: Aylık harcamalar'a yazılır: Market · Marina", "Not: elden irsaliye"],
      bayat: [
        ["aynı alım girildi", () => alim({ date: "2026-12-16", amount: 900 })],
        ["kasada satır çıktı", () => teslim({ date: "2026-12-15" })],
        ["kategori pasif", () => db.update(s.expenseCategories).set({ active: false }).where(eq(s.expenseCategories.id, market))],
        ["tedarikçi silindi", () => db.delete(s.suppliers).where(eq(s.suppliers.id, 1))],
      ],
      sonradan: null,
      gecmis: /Cari borç eklendi/,
      en: /^Debt on the Kuzey Süt account:/,
    },
    faturasiz_alim_odendi: {
      kur: async () => (await kart(), await alim(), await odeme(300)),
      arac: "faturasiz_alim_odendi",
      girdi: BUL,
      baslik: "Kuzey Süt · faturasız alım ödendi: 1.250,00 ₺",
      satirlar: ["Alım: süt alımı · 01.12.2026", "Kalan: 1.250,00 ₺", "Hesaptan sayılacak: 300,00 ₺", "Kayda geçecek ödeme: 950,00 ₺ · Havale / EFT · bugün"],
      bayat: [
        ...ALIM_BAYAT,
        ["faturaya bağlandı", baglandi],
        ["ödendi", odendi],
        ["hesaba para geldi", () => odeme(200)],
        ["ödeme şekli", () => db.update(s.suppliers).set({ paymentMethod: "kart" })],
      ],
      sonradan: null,
      gecmis: /Faturasız alım ödendi/,
      en: /^Kuzey Süt · purchase without an invoice paid:/,
    },
    faturasiz_alim_ertele: {
      kur: async () => (await kart(), await alim()),
      arac: "faturasiz_alim_islemi",
      girdi: { is: "ertele", ...BUL, sure: "hafta" },
      baslik: "Kuzey Süt · faturasız alımın vadesi",
      satirlar: ["Alım: süt alımı · 01.12.2026", "Kalan: 1.250,00 ₺", "Vade: 20.12.2026 → 27.12.2026"],
      bayat: [...ALIM_BAYAT, ["vade", alimYaz({ dueDate: "2026-12-21" })], ["faturaya bağlandı", baglandi], ["ödendi", odendi]],
      sonradan: [["vade", alimYaz({ dueDate: "2027-02-01" })], ["tutar", alimYaz({ amount: 1_300 })], ["ödendi", odendi], ["silindi", () => db.delete(s.supplierEntries).where(eq(s.supplierEntries.id, 1))]],
      gecmis: /Faturasız alım ertelendi/,
      en: /^Kuzey Süt · due date of the purchase without an invoice$/,
    },
    faturasiz_alim_vadesi: {
      kur: async () => (await kart(), await alim()),
      arac: "faturasiz_alim_islemi",
      girdi: { is: "vade", ...BUL, vade: "2027-01-15" },
      baslik: "Kuzey Süt · faturasız alımın vadesi",
      satirlar: ["Alım: süt alımı · 01.12.2026", "Kalan: 1.250,00 ₺", "Vade: 20.12.2026 → 15.01.2027"],
      bayat: [...ALIM_BAYAT, ["vade", alimYaz({ dueDate: "2026-12-21" })], ["faturaya bağlandı", baglandi], ["ödendi", odendi]],
      sonradan: [["vade", alimYaz({ dueDate: "2027-02-01" })], ["ödendi", odendi]],
      gecmis: /Faturasız alımın vadesi değişti/,
      en: /^Kuzey Süt · due date of the purchase without an invoice$/,
    },
    faturasiz_alim_bekle: {
      kur: async () => (await kart(), await alim({ date: "2026-10-20" })),
      arac: "faturasiz_alim_islemi",
      girdi: { is: "bekle", ...BUL },
      baslik: "Kuzey Süt · gelmeyen fatura uyarısı 45 gün ertelenecek",
      satirlar: ["Alım: süt alımı · 20.10.2026", "Tutar: 1.250,00 ₺", "Yeniden uyarır: 01.02.2027"],
      bayat: [...ALIM_BAYAT, ["ertelendi", alimYaz({ remindAfter: "2027-01-20" })], ["faturaya bağlandı", baglandi]],
      sonradan: null,
      gecmis: /Faturası gelmeyen alım beklemeye alındı/,
      en: /^Kuzey Süt · missing invoice alert put off for 45 days$/,
    },
    aday_fatura_ayri_alim: {
      kur: async () => (await kart(), await alim(), await fatura()),
      arac: "faturasiz_alim_islemi",
      girdi: { is: "ayri_alim", ...BUL, faturaNo: "ks-104" },
      baslik: "Kuzey Süt · KS-104 bu alımın faturası sayılmayacak",
      satirlar: ["Alım: süt alımı · 01.12.2026", "Tutar: 1.250,00 ₺", "Aday fatura: KS-104 · 05.12.2026 · 1.250,00 ₺", "Öneri: Gösteriliyor → Gösterilmez"],
      bayat: [...ALIM_BAYAT, ["fatura silindi", () => db.delete(s.invoices)], ["fatura tutarı", () => db.update(s.invoices).set({ payable: 1_255 })], ["bağlandı", alimYaz({ invoiceId: 1 })], ["zaten ayrı", alimYaz({ dismissedInvoiceIds: [1] })]],
      zatenEski: alimYaz({ dismissedInvoiceIds: [] }),
      sonradan: [["bağlandı", alimYaz({ invoiceId: 1 })]],
      gecmis: /Ayrı alım işaretlendi/,
      en: /^Kuzey Süt · KS-104 will not count as the invoice of this purchase$/,
    },
    kasa_satiri_ayri_tut: {
      kur: async () => (await kart(), await teslim()),
      arac: "kasa_satiri_islemi",
      girdi: { is: "ayri_tut", gun: "2026-12-10" },
      baslik: "Kasa satırı tedarikçi hesabına işlenmeyecek",
      satirlar: ["Kasa günü: 10 Aralık Perşembe 2026", "Yer: Kuzey Süt", "Tutar: 480,00 ₺", "Şube: Tuzla", "Tedarikçi: Kuzey Süt", "Tedarikçi hesabı: İşlenmedi → Ayrı tutuldu"],
      bayat: [
        ["tutar", () => db.update(s.cashOuts).set({ amount: 481 })],
        ["yer", () => db.update(s.cashOuts).set({ store: "Başka" })],
        ["silindi", () => db.delete(s.cashOuts)],
        ["ayrıldı", () => durumYaz(AYRI, [1])],
        ["ödemeye bağlandı", () => odeme(480, { method: "kasa", cashOutId: 1 })],
      ],
      zatenEski: () => durumYaz(AYRI, []),
      sonradan: [["ödemeye bağlandı", () => odeme(480, { method: "kasa", cashOutId: 1 })], ["tutar", () => db.update(s.cashOuts).set({ amount: 481 })]],
      gecmis: /Kasa satırı ayrı tutuldu/,
      en: /^The till line won.t be added to the supplier.s account$/,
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
      eksilmedi(once, sonra, ad);
      assert.ok((await gecmis()).some((g) => v.gecmis.test(g.action)), JSON.stringify(await gecmis()));
      await onayla(k);
      assert.deepEqual(await tablolar(), sonra, "ikinci onay yazmaz");
    });

    test(`${ad}: kart açıkken değişen kayda hiçbir şey yazılmaz`, async () => {
      for (const [ne, olay] of v.bayat) {
        await temizle();
        await v.kur();
        const k = await ac(v.arac, v.girdi);
        await olay();
        const once = await tablolar();
        const out = await onayla(k);
        assert.notEqual(out.status, "done", `${ne}: ${out.message}`);
        assert.match(out.message, /Hiçbir şey yazılmadı/, `${ne}: ${out.message}`);
        assert.deepEqual(await tablolar(), once, ne);
      }
    });

    test(`${ad}: müdür, personel, şubeyle sınırlı yönetici ve yabancı para birimli şube reddedilir`, async () => {
      await v.kur();
      for (const kim of [mert, ayse]) await assert.rejects(ac(v.arac, v.girdi, { kim }), () => true, kim.role);
      const k = await ac(v.arac, v.girdi);
      const once = await tablolar();
      for (const kim of [mert, ayse, { ...ali, subeKapsami: ["tuzla"], anaIsletme: false }]) {
        me = kim;
        assert.notEqual((await onayla(k)).status, "done", kim.role);
        assert.deepEqual(await tablolar(), once, kim.role);
      }
      me = ali;
      await acilmaz(v.arac, v.girdi, { kapsam: "nairobi" });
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
      if (v.zatenEski) {
        await temizle();
        mock.timers.setTime(Date.parse(NOW));
        await v.kur();
        const { kart: k3 } = await yap(v.arac, v.girdi);
        await v.zatenEski();
        const simdi = await tablolar();
        assert.equal((await geriAl(k3)).status, "undone");
        assert.deepEqual(await tablolar(), simdi, "zaten eski hâlinde: yazılmaz");
      }
    });
  }

  // ------------------------------------------------ borç ekleme

  test("borç: faturası gelecek alım gider yazmaz, vade tahminlidir; gidere yazılan gider seçilen şubeye bir kez yazılır", async () => {
    await kart();
    const { kart: k } = await yap("tedarikci_borcu_ekle", BORC);
    assert.ok(satirlari(k).includes("Vade: 15.01.2027 (tahmini)"));
    assert.ok(satirlari(k).includes("Gider: Faturası gelince yazılır"));
    let t = await tablolar();
    assert.deepEqual([t.cari.length, t.cari[0].dueDate, t.cari[0].costMode, t.gider.length], [1, null, "fatura", 0]);
    await yap("tedarikci_borcu_ekle", { ...BORC, tutar: 700, gider: "gidere_yaz", kategori: "Market", sube: "işletme geneli" });
    t = await tablolar();
    assert.deepEqual(t.gider.map((g) => [g.amount, g.branchId, g.supplierEntryId, g.date]), [[700, null, 2, "2026-12-16"]]);
    const { kart: iki } = await yap("tedarikci_borcu_ekle", { ...BORC, tutar: 701, gider: "gidere_yaz", kategori: "Market" });
    assert.ok(satirlari(iki).some((l) => l.endsWith("Market · Tuzla")));
    assert.equal(iki.confirmAmounts?.length, 1);
  });

  test("borç: geçmiş ay, ileri gün, erken vade, eksik ya da fazla kategori, kartı olmayan tedarikçi ve yakın gündeki kasa satırı kart açmaz", async () => {
    await kart();
    const ret = async (x: Record<string, unknown>, metin: RegExp) => assert.match(duz((await acilmaz("tedarikci_borcu_ekle", { ...BORC, ...x })).message), metin);
    await ret({ alimGunu: "2026-11-30" }, /geçmiş ay/i);
    await ret({ alimGunu: "2026-12-19" }, /ileri/i);
    await ret({ vade: "2026-12-15" }, /önce olamaz/);
    await ret({ gider: "gidere_yaz" }, /kategori/i);
    await ret({ kategori: "Market" }, /yalnız gidere_yaz/);
    await ret({ tedarikci: "Olmayan" }, /tedarikçi kartı yok/);
    await teslim({ date: "2026-12-14" });
    await ret({}, /Kasada bu tedarikçinin adıyla yakın günde bir satır var \(14\.12\.2026, 480,00 ₺\)/);
  });

  test("borç uyarıları: aynı alım, faturası gelmiş görünen alım, hesapta bekleyen para", async () => {
    await kart();
    await alim({ date: "2026-12-16", amount: 900 });
    await odeme(300);
    await fatura({ invoiceNo: "KS-77", amount: 700, payable: 700 });
    assert.ok((await uyarilari("tedarikci_borcu_ekle", BORC)).some((u) => /aynı gün ve aynı tutarda/.test(u)));
    const u = await uyarilari("tedarikci_borcu_ekle", { ...BORC, tutar: 700 });
    assert.ok(u.some((x) => /faturası gelmiş olabilir: KS-77, 700,00 ₺/.test(x)), u.join("|"));
    assert.ok(u.some((x) => /Hesaptaki 300,00 ₺ bu borca sayılmaz/.test(x)), u.join("|"));
  });

  test("borç: bayatlık denetiminden sonra kasaya satır düşerse başarı denmez, hiçbir şey yazılmaz", async () => {
    await kart();
    const k = await ac("tedarikci_borcu_ekle", BORC);
    const out = await aradaBuOlurken("tedarikci_borcu_ekle", () => teslim({ date: "2026-12-16" }), k);
    assert.notEqual(out.status, "done");
    assert.match(duz(out.message), /Kasada bu tedarikçinin adıyla/);
    assert.equal((await tablolar()).cari.length, 0);
  });

  // ------------------------------------------------ alımın ödenmesi

  test("ödendi: para etkisi, elle geri alma yolu ve kayıt hesaptaki paraya göre: ödeme, karışık, yalnız hesaptan", async () => {
    await kart();
    await alim();
    let { kart: k } = await yap("faturasiz_alim_odendi", BUL);
    assert.match(k.undo, /Son ödenenler/);
    assert.deepEqual(k.confirmAmounts?.map((x) => x.amount), [1_250]);
    let t = await tablolar();
    assert.deepEqual(t.cari.filter((x) => x.kind === "odeme").map((x) => [x.amount, x.method, x.date]), [[1_250, "havale", "2026-12-18"]]);
    await temizle();
    await kart();
    await alim();
    await odeme(2_000);
    ({ kart: k } = await yap("faturasiz_alim_odendi", BUL));
    assert.match(k.undo, /Neye sayıldı/);
    assert.ok(satirlari(k).some((l) => /^Kayda geçecek ödeme: Yok/.test(l)));
    t = await tablolar();
    assert.deepEqual([t.cari.filter((x) => x.kind === "odeme").length, t.dagitim.map((d) => [d.debtId, d.amount])], [1, [[1, 1_250]]]);
  });

  test("ödendi: aynı hesaptaki parayı iki kart aynı anda kullanamaz; kilit altındaki karşılaştırma ikincisini durdurur", async () => {
    await kart();
    await alim();
    await odeme(300);
    const k = await ac("faturasiz_alim_odendi", BUL);
    const out = await aradaBuOlurken("faturasiz_alim_odendi", () => odeme(150), k);
    assert.notEqual(out.status, "done");
    assert.match(out.message, /Tedarikçinin hesabı bu arada değişti; kartı yeniden isteyin/);
    assert.equal((await tablolar()).dagitim.length, 0);
    // Ekranın çağrısı (karşılaştırmasız) aynı
    const r = await cari.payDebt(1);
    assert.ok(r.ok && r.data.credited === 450 && r.data.amount === 1_250, JSON.stringify(r));
  });

  test("ödendi: faturası gelmiş görünen alım ve kasada bekleyen satır uyarır; iki alım sorulur, ayırt edilemeyen ikiz ekrana yönlenir", async () => {
    await kart();
    await alim();
    await fatura();
    await teslim();
    const u = await uyarilari("faturasiz_alim_odendi", BUL);
    assert.ok(u.some((x) => /faturası gelmiş görünüyor \(KS-104\)/.test(x)), u.join("|"));
    assert.ok(u.some((x) => /kasadan ödenmiş olabilir/.test(x)), u.join("|"));
    await alim({ date: "2026-12-08", amount: 640, description: "krema" });
    const soru = await acilmaz("faturasiz_alim_odendi", BUL);
    assert.deepEqual(soru.secenek?.map(duz), ["süt alımı · 01.12.2026 · 1.250,00 ₺", "krema · 08.12.2026 · 640,00 ₺"]);
    assert.doesNotMatch(soru.message, /süt alımı|krema/, "ne alındığı modele gitmez");
    assert.equal((await ac("faturasiz_alim_odendi", { ...BUL, alim: "krema" })).confirmAmounts?.[0].amount, 640);
    assert.equal((await ac("faturasiz_alim_odendi", { ...BUL, tutar: 640 })).confirmAmounts?.[0].amount, 640);
    await alim({ date: "2026-12-08", amount: 640, description: "krema" });
    assert.match((await acilmaz("faturasiz_alim_odendi", { ...BUL, alim: "krema" })).message, /asistan ayıramaz/);
    assert.match((await acilmaz("faturasiz_alim_odendi", { ...BUL, alim: "yumurta" })).message, /bulunamadı/);
  });

  // ------------------------------------------------ vade, bekleme, aday

  test("vade: yazılı vadesi olmayan alımda Geri al düğmesi çıkmaz; alımdan önce, iki yıldan sonra ve aynı gün kart açmaz", async () => {
    await kart();
    await alim({ dueDate: null });
    const k = await ac("faturasiz_alim_islemi", { is: "ertele", ...BUL, sure: "ay" });
    assert.equal(k.undoable, false);
    assert.ok(satirlari(k).includes("Vade: 31.12.2026 (tahmini) → 31.01.2027"), satirlari(k).join("|"));
    const vade = (gun: string) => acilmaz("faturasiz_alim_islemi", { is: "vade", ...BUL, vade: gun });
    assert.match((await vade("2026-11-30")).message, /önce olamaz/);
    assert.match((await vade("2029-01-01")).message, /iki yıl/);
    await alimYaz({ dueDate: "2027-01-10" })();
    assert.match((await vade("2027-01-10")).message, /zaten/);
  });

  test("bekle: uyarısı olmayan alımda kart açılmaz", async () => {
    await kart();
    await alim();
    assert.match((await acilmaz("faturasiz_alim_islemi", { is: "bekle", ...BUL })).message, /gelmeyen fatura uyarısı yok/);
  });

  test("ayrı alım: aday olmayan fatura ve iki alımı karşılayan aday kart açmaz; güçlü aday uyarır", async () => {
    await kart();
    await alim({ amount: 600 });
    await alim({ amount: 650, date: "2026-12-02", description: "krema" });
    await fatura();
    assert.match((await acilmaz("faturasiz_alim_islemi", { is: "ayri_alim", ...BUL, tutar: 600, faturaNo: "KS-104" })).message, /birden çok alımı karşılıyor/);
    assert.match((await acilmaz("faturasiz_alim_islemi", { is: "ayri_alim", ...BUL, tutar: 600, faturaNo: "XX-1" })).message, /aday/);
    await temizle();
    await kart();
    await alim();
    await fatura();
    assert.ok((await uyarilari("faturasiz_alim_islemi", { is: "ayri_alim", ...BUL, faturaNo: "KS-104" })).some((x) => /yeniden ödenecek görünür/.test(x)));
  });

  // ------------------------------------------------ kasa satırı

  test("ayrı tut: aynı günün iki satırı yeriyle sorulur, yer modelin metninde yok; başka şube ve işlenmiş satır bulunmaz", async () => {
    await kart();
    await teslim();
    await teslim({ amount: 90 });
    const soru = await acilmaz("kasa_satiri_islemi", { is: "ayri_tut", gun: "2026-12-10" });
    assert.equal(soru.secenek?.length, 2);
    assert.doesNotMatch(soru.message, /Kuzey/);
    await acilmaz("kasa_satiri_islemi", { is: "ayri_tut", gun: "2026-12-10", sube: "Marina" });
    await yap("kasa_satiri_islemi", { is: "ayri_tut", gun: "2026-12-10", tutar: 90 });
    assert.match((await acilmaz("kasa_satiri_islemi", { is: "ayri_tut", gun: "2026-12-10", tutar: 90 })).message, /bulunamadı|yok/);
  });

  // ------------------------------------------------ tedarikçi ödemesinin kapatacağı kalemler

  const ODE = { ...BUL, tarih: "2026-12-18", odemeSekli: "havale", dagitim: "otomatik" };

  test("tedarikçi ödemesi: kapanacak kalemler yazımın gerçekten saydığıyla aynı: tam, kısmi, artan, atlanan aday, vade sırası", async () => {
    for (const [ne, tutar, kur] of [
      ["tam", 1_250, async () => alim()],
      ["kısmi", 1_500, async () => (await alim(), await alim({ date: "2026-12-03", amount: 800, dueDate: "2027-01-03", description: "krema" }))],
      ["artan", 5_000, async () => (await alim(), await fatura({ invoiceNo: "KS-9", amount: 90, payable: 90 }))],
      ["aday atlanır", 2_000, async () => (await alim(), await fatura())],
      ["hiç kalem yok", 100, async () => undefined],
    ] as const) {
      await temizle();
      await kart();
      await kur();
      const { kart: k } = await yap("tedarikci_odemesi_ekle", { ...ODE, tutar });
      const beklenen = (((await planSatiri(k.id)).preview as { before: unknown }).before as { beklenen: { satirlar: { tur: string; id: number; tutar: number }[]; hesapta: number } }).beklenen;
      const t = await tablolar();
      assert.deepEqual(t.dagitim.map((d) => ({ tur: d.debtId ? "debt" : "invoice", id: d.debtId ?? d.invoiceId, tutar: d.amount })), beklenen.satirlar, ne);
      assert.equal(Math.round((tutar - t.dagitim.reduce((a, d) => a + d.amount, 0)) * 100) / 100, beklenen.hesapta, ne);
      if (ne === "kısmi") assert.deepEqual(satirlari(k).filter((l) => /beklenen/.test(l)), ["Kapanacak (beklenen): süt alımı 1.250,00 ₺", "Kısmen (beklenen): krema 250,00 ₺ / 800,00 ₺", "Hesapta kalacak (beklenen): 0,00 ₺"]);
      if (ne === "aday atlanır") assert.ok(k.warnings.some((u) => /KS-104 atlandı/.test(u)), k.warnings.join("|"));
    }
  });

  test("tedarikçi ödemesi: açık kalemler arada değiştiyse yazılmaz; tahminsiz eski kart ve 'hesapta beklesin' önceki gibi onaylanır", async () => {
    await kart();
    await alim();
    const k = await ac("tedarikci_odemesi_ekle", { ...ODE, tutar: 1_000 });
    await alim({ date: "2026-11-20", amount: 200, dueDate: "2026-12-01" });
    const once = await tablolar();
    const out = await onayla(k);
    assert.match(out.message, /açık kalemleri bu arada değişti; kartı yeniden isteyin/);
    assert.deepEqual(await tablolar(), once);
    const eski = await ac("tedarikci_odemesi_ekle", { ...ODE, tutar: 1_000 });
    await db.update(s.assistantOps).set({ preview: { ...((await planSatiri(eski.id)).preview as object), before: {} } }).where(eq(s.assistantOps.id, eski.id));
    await alimYaz({ amount: 1_300 })();
    assert.equal((await onayla(eski)).status, "done");
    const bekleyen = await ac("tedarikci_odemesi_ekle", { ...ODE, tutar: 50, dagitim: "hesapta_beklesin" });
    assert.ok(!satirlari(bekleyen).some((l) => /beklenen/.test(l)));
    assert.equal((await onayla(bekleyen)).status, "done");
  });

  test("tedarikçi ödemesi ve borç: aynı kartı iki kişi aynı anda onaylarsa kilit altındaki karşılaştırma ikincisini durdurur", async () => {
    await kart();
    await alim();
    const k = await ac("tedarikci_odemesi_ekle", { ...ODE, tutar: 1_250 });
    const out = await aradaBuOlurken("tedarikci_odemesi_ekle", () => odeme(1_250).then((o) => db.insert(s.supplierAllocations).values({ paymentId: o.id, debtId: 1, amount: 1_250, createdByName: "Ali" })), k);
    assert.notEqual(out.status, "done");
    assert.match(out.message, /Tedarikçinin hesabı bu arada değişti; kartı yeniden isteyin/);
    assert.equal((await tablolar()).cari.filter((c) => c.kind === "odeme").length, 1);
    await temizle();
    await kart();
    const b = await ac("tedarikci_borcu_ekle", BORC);
    const ikinci = await aradaBuOlurken("tedarikci_borcu_ekle", () => alim({ date: "2026-12-16", amount: 900, description: "peynir" }), b);
    assert.notEqual(ikinci.status, "done");
    assert.equal((await tablolar()).cari.length, 1);
  });

  test("tedarikçi ödemesi: takibi başlamamış faturanın kalanı yazımın sayacağı kadardır", async () => {
    await kart();
    await fatura({ amount: 1_000, payable: 1_000, outstanding: 1_250 });
    const { kart: k } = await yap("tedarikci_odemesi_ekle", { ...ODE, tutar: 1_250 });
    assert.deepEqual(satirlari(k).filter((l) => /beklenen/.test(l)), ["Kapanacak (beklenen): KS-104 1.000,00 ₺", "Hesapta kalacak (beklenen): 250,00 ₺"]);
  });

  test("ödendi: gün döndüyse ya da kart açıkken faturası geldiyse yazılmaz", async () => {
    await kart();
    await alim();
    mock.timers.setTime(Date.parse("2026-12-31T23:56:00+03:00"));
    const gece = await ac("faturasiz_alim_odendi", BUL);
    mock.timers.setTime(Date.parse("2027-01-01T00:03:00+03:00"));
    assert.match((await onayla(gece)).message, /Gün döndü; ödeme bugünün tarihiyle yazılır/);
    mock.timers.setTime(Date.parse(NOW));
    const k = await ac("faturasiz_alim_odendi", BUL);
    await fatura();
    assert.match((await onayla(k)).message, /kartı yeniden isteyin/);
    assert.equal((await tablolar()).cari.length, 1);
    assert.equal((await onayla(await ac("faturasiz_alim_odendi", BUL))).status, "done");
  });

  test("ayrı alım: fatura ödenmişse ya da başka bir alımın da adayıysa 'yeniden ödenecek görünür' denmez", async () => {
    const girdi = { is: "ayri_alim", ...BUL, faturaNo: "KS-104" };
    const uyarir = async (x: object = {}) => (await uyarilari("faturasiz_alim_islemi", { ...girdi, ...x })).some((u) => /yeniden ödenecek görünür/.test(u));
    await kart();
    await alim();
    await fatura({ unpaid: false, paidAt: "2026-12-10" });
    assert.equal(await uyarir(), false);
    await temizle();
    await kart();
    await alim();
    await alim({ date: "2026-12-03", description: "krema" });
    await fatura();
    assert.equal(await uyarir({ alim: "krema" }), false);
  });

  test("plan: tedarikçinin hesabını değiştiren adım, o hesaptan sayan adımla tek kartta olmaz; iki fatura adımı olur", async () => {
    await kart();
    await alim();
    await alim({ date: "2026-12-08", amount: 640, description: "krema" });
    await fatura({ invoiceNo: "KS-1", amount: 100, payable: 100 });
    await fatura({ invoiceNo: "KS-2", amount: 700, payable: 700 });
    const adim = (islem: string, girdi: unknown) => ({ islem, girdi: JSON.stringify(girdi) });
    const dene = (...adimlar: { islem: string; girdi: string }[]) => plan.planSteps(ali as never, { adimlar }, { scope: "tuzla" });
    const ode = adim("tedarikci_odemesi_ekle", { ...ODE, tutar: 500 });
    const odendi = (faturaNo: string) => adim("fatura_odendi", { ...BUL, faturaNo, durum: "odendi" });
    const ret = (e: unknown) => (assert.match((e as Error).message, /aynı tedarikçinin hesab/), true);
    for (const baska of [odendi("KS-1"), adim("fatura_islemi", { is: "vade_ertele", ...BUL, faturaNo: "KS-1", sure: "hafta" }), adim("faturasiz_alim_islemi", { is: "ertele", ...BUL, alim: "krema", sure: "hafta" })]) {
      await assert.rejects(dene(baska, ode), ret, baska.girdi);
      await assert.rejects(dene(ode, baska), ToolInputError, baska.girdi);
    }
    await assert.rejects(dene(adim("faturasiz_alim_islemi", { is: "ertele", ...BUL, alim: "krema", sure: "hafta" }), adim("faturasiz_alim_odendi", { ...BUL, alim: "süt" })), ret);
    assert.equal(await planSayisi(), 0);
    await dene(odendi("KS-1"), odendi("KS-2"));
    assert.equal(await planSayisi(), 3, "plan ve iki adımı");
  });

  test("plan: aynı alıma ya da aynı hesaba iki adım tek kartta olmaz", async () => {
    await kart();
    await alim();
    const adim = (islem: string, girdi: unknown) => ({ islem, girdi: JSON.stringify(girdi) });
    const ret = (adimlar: { islem: string; girdi: string }[], metin: RegExp) => assert.rejects(plan.planSteps(ali as never, { adimlar }, { scope: "tuzla" }), (e: unknown) => e instanceof ToolInputError && metin.test(e.message));
    await ret([adim("faturasiz_alim_islemi", { is: "vade", ...BUL, vade: "2027-01-15" }), adim("faturasiz_alim_odendi", BUL)], /aynı kaydı değiştiriyor/);
    await ret([adim("tedarikci_odemesi_ekle", { ...ODE, tutar: 100 }), adim("faturasiz_alim_odendi", BUL)], /./);
    assert.equal(await planSayisi(), 0);
  });
});
