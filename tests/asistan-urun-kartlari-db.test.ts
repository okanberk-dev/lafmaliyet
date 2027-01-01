// Panel asistanının ürün, hammadde ve fiyat önerisi kartları gerçek Postgres'te ve gerçek eylemlerle (T25;
// docs/ASISTAN-ISLEMLER.md § 2.1–2.2): kapalı tut, zam uyarısını kapat, ürün aç, hammaddenin işareti ve bilgileri, hammadde aç,
// fiyat önerisini onayla, reddet, geri al, faturasını okut, Paraşüt ürününü hammadde değil işaretle. Kart hiçbir şey yazmaz; onay
// bir kez yazar ve yeniden okununca tutar; kartın gördüğü değiştiyse hiçbir şey yazılmaz; Geri al eski hâli döndürür, hiçbir satır
// eksilmez. Oturum, next/cache, sitenin ucu ve faturayı okuyan model taklit edilir; saat 18 Aralık 2026 Cuma'da durur.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Çalıştırma: npm run test:db -- tests/asistan-urun-kartlari-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, mock, test } from "node:test";

import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { QuestionError } from "../src/lib/assistant/ask";
import type { OpAracAdi, OpName } from "../src/lib/assistant/op-specs";
import { lineText, OP_UNDO_MS, type OpCard, type OpOutcome, type OpVerify } from "../src/lib/assistant/ops";
import { DEFAULT_BRANCHES } from "../src/lib/branches";
import type { Dil } from "../src/lib/dil";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import type { SiteMenuItem } from "../src/lib/site-menu/schema";
import * as s from "../src/server/db/schema";
import { supplierMatchKey } from "../src/app/panel/faturalar/rules";
import { ikiOnayli } from "./helpers/asistan-onay";
import { dalCapabilities } from "./helpers/dal-stub";
import { GOODS_CATEGORIES } from "./helpers/fatura-kategorileri";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_urun_${process.pid}`;
/** 18 Aralık 2026 Cuma, İstanbul 12.00 */
const NOW = "2026-12-18T12:00:00+03:00";
const SITE = "http://site.test";

type Kisi = { id: number; name: string; role: "admin" | "manager" | "staff"; branchId?: string | null; subeKapsami?: string[]; anaIsletme?: boolean; locale?: Dil };

describe("asistanın ürün, hammadde ve fiyat önerisi kartları: veritabanında", { skip: !SERVER_URL && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  const ali: Kisi = { id: 0, name: "Ali Yönetici", role: "admin" };
  const mert: Kisi = { id: 0, name: "Mert Müdür", role: "manager", branchId: "tuzla" };
  const ayse: Kisi = { id: 0, name: "Ayşe", role: "staff", branchId: "tuzla" };
  let me: Kisi = ali;
  const realFetch = globalThis.fetch;

  // ------------------------------------------------ Sitenin ucu ve faturayı okuyan model
  const site = new Map<string, SiteMenuItem>();
  let posts = 0;
  let yanitBozuk = false;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  async function fakeSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== SITE) return realFetch(input, init);
    if (url.pathname !== "/api/panel/menu") return json(404, { error: "not_found" });
    if ((init?.method ?? "GET") === "GET") return json(200, { version: 1, now: new Date().toISOString(), items: [...site.values()] });
    posts++;
    const req = JSON.parse(String(init?.body)) as { id: string; isActive?: boolean };
    const cur = site.get(req.id);
    if (!cur) return json(404, { error: "not_found" });
    if (req.isActive === undefined || req.isActive === cur.isActive) return json(200, { item: cur });
    const item = { ...cur, isActive: req.isActive, updatedAt: new Date(Date.now() + posts).toISOString() };
    site.set(req.id, item);
    // Site yazdı ama yanıtı okunamadı: panelin kopyası eski kalır
    if (yanitBozuk) return json(200, {});
    return json(200, { item });
  }
  /** Okumanın sonucu ve okunuş kipleri: model yerine geçer, kaydı gerçek tabloya yazar */
  let okuma: { status: "ok" } | { status: "error"; message: string } | { status: "busy" } = { status: "ok" };
  let okunan: string[] = [];
  const readHold = async (_kim: unknown, id: number, mode: string) => {
    okunan.push(mode);
    if (okuma.status === "ok") {
      const [h] = await db.select().from(s.ingredientPriceHolds).where(eq(s.ingredientPriceHolds.id, id));
      await db.insert(s.invoiceReadings).values({ invoiceId: h.invoiceId, productKey: h.productKey, status: "ok" }).onConflictDoUpdate({ target: [s.invoiceReadings.invoiceId, s.invoiceReadings.productKey], set: { status: "ok" } });
    }
    return okuma;
  };

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "asistan-urun-kartlari-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      KARAOKE_SYNC_SECRET: "asistan-urun-testi-site-anahtari-0123456789",
      LAFFOGATO_URL: SITE,
    });
    globalThis.fetch = fakeSite as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    const oturum = async () => ({ ...me, branchId: me.branchId ?? null });
    stub(require.resolve("../src/server/auth/dal"), {
      // Gerçek kapının iki koşulu: rol ve işletme geneli yüzey (ürün ve hammadde kataloğu bir şubenin değildir)
      requireAdmin: async (sinif?: string) => {
        if (me.role !== "admin") throw new Error("NEXT_REDIRECT yönetici değil");
        if (sinif === "isletme" && me.subeKapsami && !me.anaIsletme) throw new Error("NEXT_REDIRECT işletme geneli değil");
        return oturum();
      },
      requireUser: oturum,
      getCurrentUser: oturum,
      ...dalCapabilities(oturum),
    });
    stub(require.resolve("../src/server/invoice-reading/hold"), { readHold });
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

  /** Boş tablolar: her senaryo kendi kaydıyla */
  async function temizle() {
    await db.execute(sql`truncate products, recipe_items, product_prices, ingredients, ingredient_prices, ingredient_price_holds, parasut_product_links, parasut_bill_lines, invoice_readings, invoices, categories, assistant_ops, activity_log, integration_state restart identity cascade`);
    site.clear();
    okuma = { status: "ok" };
    okunan = [];
    yanitBozuk = false;
    await db.insert(s.categories).values([{ name: "Kahveler", sortOrder: 1 }, { name: "Tatlılar", sortOrder: 2 }]);
  }

  const durum = async <T,>(key: string): Promise<T | null> => ((await db.select().from(s.integrationState).where(eq(s.integrationState.key, key)))[0]?.value as T | undefined) ?? null;
  const durumYaz = (key: string, value: unknown) => db.insert(s.integrationState).values({ key, value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  const saatsiz = <T extends object>(rows: T[]) => rows.map((r): Omit<T, "updatedAt"> => ({ ...r, updatedAt: null }));
  /** Kartların dokunabildiği bütün kayıtlar (`updatedAt` ve hammaddenin fiyat geçmişi dışında; geçmiş yalnız uzar) */
  const tablolar = async () => ({
    urun: saatsiz(await db.select().from(s.products).orderBy(s.products.id)),
    recete: await db.select().from(s.recipeItems).orderBy(s.recipeItems.id),
    hammadde: saatsiz(await db.select().from(s.ingredients).orderBy(s.ingredients.id)),
    oneri: await db.select().from(s.ingredientPriceHolds).orderBy(s.ingredientPriceHolds.id),
    bag: await db.select().from(s.parasutProductLinks).orderBy(s.parasutProductLinks.id),
    okuma: await db.select({ i: s.invoiceReadings.invoiceId, durum: s.invoiceReadings.status }).from(s.invoiceReadings).orderBy(s.invoiceReadings.id),
    zam: (await durum<Record<string, unknown>>("prices.ack")) ?? {},
    degil: (await durum<unknown[]>("parasut.productIgnore")) ?? [],
    tukendi: Object.keys((await durum<{ items: object }>("menu_sold_out"))?.items ?? {}),
    site: [...site.values()].map((i) => [i.id, i.isActive]),
  });
  type Tablolar = Awaited<ReturnType<typeof tablolar>>;
  const fiyatGecmisi = () => db.select().from(s.ingredientPrices).orderBy(s.ingredientPrices.id);
  /** Hiçbir tabloda satır eksilmez: silen yol yok */
  const eksilmedi = (once: Tablolar, sonra: Tablolar, ne: string) => {
    for (const k of ["urun", "recete", "hammadde", "oneri", "bag"] as const) assert.ok(sonra[k].length >= once[k].length, `${ne}: ${k} ${once[k].length} → ${sonra[k].length}`);
  };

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
      return { message: e.message, secenek: e instanceof QuestionError ? e.question.options.map((o) => o.label) : null, soru: e instanceof QuestionError ? e.question : null };
    }
    return assert.fail(`${arac}: kart açıldı`);
  }
  /** Tutarın bölünmez boşluğu düz boşluk olarak karşılaştırılır */
  const duz = (t: string) => t.replace(/\u00a0/g, " ");

  // ------------------------------------------------ kayıtlar

  const gunOnce = (n: number) => new Date(Date.parse(NOW) - n * 86_400_000);
  const urun = async (x: Partial<typeof s.products.$inferInsert> = {}) => (await db.insert(s.products).values({ name: "Latte", size: "M", categoryId: 1, price: 120, ...x }).returning())[0];
  /** Tahminsiz, sayımda olmayan 1 litrelik süt; fiyat geçmişinde ilk kaydı 40 gün önce */
  const hammadde = async (x: Partial<typeof s.ingredients.$inferInsert> = {}) => {
    const [r] = await db.insert(s.ingredients).values({ name: "Süt", category: "Süt", unit: "ml", packagePrice: 40, packageSize: 1_000, updatedAt: gunOnce(40), ...x }).returning();
    await db.insert(s.ingredientPrices).values({ ingredientId: r.id, packagePrice: r.packagePrice, packageSize: r.packageSize, changedBy: "Ali", note: "İlk kayıt", changedAt: gunOnce(40) });
    return r;
  };
  const hammaddeYaz = (set: Partial<typeof s.ingredients.$inferInsert>) => () => db.update(s.ingredients).set({ updatedAt: gunOnce(1), ...set }).where(eq(s.ingredients.id, 1));
  /** Siteye bağlı Ice Latte (M ve L), satışta ya da kapalı */
  const siteUrunu = (acik: boolean, isaret = false) => async () => {
    site.set("ice-latte", { id: "ice-latte", name: "Ice Latte", categoryKey: "soguk", categoryLabel: "Soğuk", priceMinor: 18_000, priceMinorL: 21_000, isActive: acik, sortOrder: 0, updatedAt: gunOnce(1).toISOString() } as SiteMenuItem);
    await urun({ name: "Ice Latte", size: "M", price: 180, siteMenuId: "ice-latte", siteMenuSlot: "M", showOnMenu: acik });
    await urun({ name: "Ice Latte", size: "L", price: 210, siteMenuId: "ice-latte", siteMenuSlot: "L", showOnMenu: acik });
    await siteKopyasi();
    if (isaret) await personelKapatti();
  };
  /** Ürünü personel kapattı: yeniden personel de açabilir */
  const personelKapatti = () => durumYaz("menu_sold_out", { items: { "ice-latte": { byId: null, by: "Ayşe", byRole: "staff", at: gunOnce(0.1).toISOString(), siteUpdatedAt: site.get("ice-latte")!.updatedAt } }, toggles: {} });
  const siteKopyasi = () => durumYaz("menu_site_items", { now: new Date().toISOString(), at: new Date().toISOString(), items: [...site.values()] });
  const siteyeYaz = (isActive: boolean) => async () => {
    site.set("ice-latte", { ...site.get("ice-latte")!, isActive, updatedAt: new Date(Date.now() + 5_000).toISOString() });
    await siteKopyasi();
    await db.update(s.products).set({ showOnMenu: isActive }).where(eq(s.products.siteMenuId, "ice-latte"));
  };
  /** Süt üç gün önce 40'tan 80'e çıktı: litrelik Latte'nin maliyeti iki katı, fiyatı önerilenin altında */
  const zamli = async () => {
    await hammadde();
    await urun();
    await db.insert(s.recipeItems).values({ productId: 1, ingredientId: 1, qty: 1_000 });
    await db.insert(s.ingredientPrices).values({ ingredientId: 1, packagePrice: 80, packageSize: 1_000, changedBy: "Paraşüt", changedAt: gunOnce(3) });
    await db.update(s.ingredients).set({ packagePrice: 80 }).where(eq(s.ingredients.id, 1));
  };
  /** Süt için bekleyen öneri: 12'lik koli 720 ₺ → litresi 60 ₺ (bugünkü 40 ₺) */
  const oneri = async (x: Partial<typeof s.ingredientPriceHolds.$inferInsert> = {}) => {
    if (!(await db.select().from(s.ingredients)).length) await hammadde({ isEstimate: true });
    const [f] = await db.insert(s.invoices).values({ date: "2026-12-15", supplier: "Kuzey Süt", invoiceNo: x.invoiceNo ?? "KS-104", category: GOODS_CATEGORIES[0], amount: 1_440, payable: 1_440, unpaid: true }).returning();
    const productKey = x.productKey ?? "p:sut-koli";
    await db.insert(s.parasutBillLines).values({ invoiceId: f.id, externalId: `kalem-${f.id}`, productKey, productName: "Süt 12'li koli", quantity: 2, netTotal: 1_440, unitPrice: 720 });
    await db.insert(s.parasutProductLinks).values({ productKey, productName: "Süt 12'li koli", ingredientId: x.ingredientId ?? 1, factor: 12_000 }).onConflictDoNothing();
    return (
      await db.insert(s.ingredientPriceHolds).values({ ingredientId: 1, invoiceId: f.id, productKey, productName: "Süt 12'li koli", factor: 12_000, quantity: 2, unit: "Adet", netTotal: 1_440, invoiceDate: "2026-12-15", supplier: "Kuzey Süt", invoiceNo: "KS-104", packagePrice: 720, packageSize: 12_000, prevPackagePrice: 40, prevPackageSize: 1_000, prevIsEstimate: true, createdAt: gunOnce(2), ...x }).returning()
    )[0];
  };
  const oneriYaz = (set: Partial<typeof s.ingredientPriceHolds.$inferInsert>) => () => db.update(s.ingredientPriceHolds).set(set).where(eq(s.ingredientPriceHolds.id, 1));
  const baglantiYaz = (set: Partial<typeof s.parasutProductLinks.$inferInsert>) => () => db.update(s.parasutProductLinks).set(set).where(eq(s.parasutProductLinks.id, 1));
  /** Dün onaylanmış öneri: hammaddede yeni fiyat yazılı */
  const onaylanmis = async () => {
    await oneri({ status: "approved", decidedByName: "Ali", decidedAt: gunOnce(1) });
    await db.update(s.ingredients).set({ packagePrice: 720, packageSize: 12_000, isEstimate: false }).where(eq(s.ingredients.id, 1));
  };
  /** Eşitleme faturanın fiyatını yazdı: kayıtta yalnız fiyat ve işaret değişir, satırın anı aynı kalır */
  const faturaFiyati = () => db.update(s.ingredients).set({ packagePrice: 55, isEstimate: false }).where(eq(s.ingredients.id, 1));
  /** Hammaddeye bağlı olmayan fatura kalemi */
  const bekleyenKalem = async () => {
    const [f] = await db.insert(s.invoices).values({ date: "2026-12-15", supplier: "Kuzey Temizlik", invoiceNo: "KT-7", category: GOODS_CATEGORIES[0], amount: 300, payable: 300, unpaid: true }).returning();
    await db.insert(s.parasutBillLines).values({ invoiceId: f.id, externalId: "kalem-t", productKey: "p:deterjan", productName: "Bulaşık Deterjanı", quantity: 2, netTotal: 300, unitPrice: 150 });
  };
  /** "Bu tedarikçiden gelen hep hammadde değil" kuralı: kalemi ekranda beklemez */
  const tedarikciKurali = (ad: string) => durumYaz("parasut.supplierIgnore", [{ supplierKey: supplierMatchKey(ad), supplierName: ad, reason: "sarf", at: gunOnce(3).toISOString(), by: "Ali" }]);
  const satirlari = (k: OpCard) => k.lines.map((l) => duz(`${l.label}: ${lineText(l)}`));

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
    /** Kayıt ekrandan eski hâline dönmüş: Geri al yazmadan "geri alındı" der */
    zatenEski?: () => Promise<unknown>;
    gecmis: RegExp;
    en: RegExp;
    /** Türk lirası olmayan şubede de açık (para dışı kart) */
    yabancidaAcik?: boolean;
  }
  const HAMMADDE_BAYAT: Vaka["bayat"] = [
    ["fiyat", hammaddeYaz({ packagePrice: 41 })],
    ["ad", hammaddeYaz({ name: "Süt (günlük)" })],
    ["silindi", () => db.delete(s.ingredients).where(eq(s.ingredients.id, 1))],
  ];
  const ONERI_BAYAT: Vaka["bayat"] = [
    ["karara bağlandı", oneriYaz({ status: "rejected", decidedAt: gunOnce(0) })],
    ["hammaddenin fiyatı", hammaddeYaz({ packagePrice: 55 })],
    ["hammaddenin birimi", () => db.update(s.ingredients).set({ unit: "adet" }).where(eq(s.ingredients.id, 1))],
    ["çarpan değişti", baglantiYaz({ factor: 1_000 })],
    ["bağlantı kalktı", () => db.delete(s.parasutProductLinks)],
  ];
  const ONERI = { hammadde: "süt" };
  const VAKALAR = {
    urun_kapali_tut: {
      kur: siteUrunu(true),
      arac: "urun_islemi",
      girdi: { is: "kapali_tut", urun: "ice latte" },
      baslik: "Ice Latte kapalı tutulacak",
      satirlar: ["Durum: Satışta → Kapalı; satışa yalnız yönetici açar", "Boylar: M, L"],
      bayat: [["kapandı", siteyeYaz(false)]],
      sonradan: [["yeniden açılıp personelce kapatıldı", () => personelKapatti()], ["başka yönetici açıp yeniden kapattı", siteyeYaz(false)]],
      zatenEski: siteyeYaz(true),
      gecmis: /kapalı tut/i,
      en: /^Ice Latte will be kept off sale$/,
      yabancidaAcik: true,
    },
    zam_uyarisini_kapat: {
      kur: zamli,
      arac: "urun_islemi",
      girdi: { is: "zam_uyarisini_kapat", urun: "latte" },
      baslik: "Latte M · zam uyarısı kapanacak",
      satirlar: ["Satış fiyatı: 120,00 ₺", "Birim maliyet: 42,00 ₺ → 84,00 ₺", "Zam uyarısı: Açık → Kapalı"],
      bayat: [["fiyat", () => db.update(s.products).set({ price: 130 }).where(eq(s.products.id, 1))], ["maliyet", hammaddeYaz({ packagePrice: 85 })], ["kapandı", () => durumYaz("prices.ack", { "1": { cost: 84, at: gunOnce(0).toISOString() } })]],
      sonradan: [["yeniden kapatıldı", () => durumYaz("prices.ack", { "1": { cost: 80, at: "2026-12-18T09:30:00.000Z" } })]],
      zatenEski: () => durumYaz("prices.ack", {}),
      gecmis: /Zam uyarısı: fiyat korunuyor/,
      en: /Latte M/,
    },
    urun_ac: {
      kur: async () => {
        await zamli();
      },
      arac: "urun_ac",
      girdi: { ad: "Flat White", boy: "Tek", kategori: "kahveler", fiyat: 140, kopyalanacakUrun: "latte" },
      baslik: "Yeni ürün: Flat White, 140,00 ₺",
      satirlar: ["Kategori: Kahveler", "Satış fiyatı: 140,00 ₺", "Satıldığı şube: Tuzla", "Reçete: Latte M reçetesi kopyalanır (1 malzeme)"],
      bayat: [
        ["aynı ad ve boy açıldı", () => urun({ name: "Flat White", size: "Tek" })],
        ["öbür boyu açıldı", () => urun({ name: "Flat White", size: "L" })],
        ["kategorinin adı", () => db.update(s.categories).set({ name: "Sıcaklar" }).where(eq(s.categories.id, 1))],
        ["kopyalanan ürün silindi", () => db.delete(s.products).where(eq(s.products.id, 1))],
      ],
      sonradan: null,
      gecmis: /Yeni ürün/,
      en: /Flat White/,
    },
    hammadde_tahmini: {
      kur: () => hammadde({ isEstimate: true }),
      arac: "hammadde_islemi",
      girdi: { is: "tahmini", hammadde: "süt", tahmini: false },
      baslik: "Süt · tahmini işareti kalkacak",
      satirlar: ["Tahmini: Evet → Hayır", "Paket fiyatı: 40,00 ₺"],
      bayat: HAMMADDE_BAYAT,
      sonradan: [["fiyat", hammaddeYaz({ packagePrice: 44 })], ["faturanın fiyatı", faturaFiyati], ["işaret", hammaddeYaz({ isEstimate: true, note: "x" })]],
      gecmis: /Hammadde tahmini işareti kaldırıldı/,
      en: /^Süt/,
    },
    hammadde_aktiflik: {
      kur: () => hammadde(),
      arac: "hammadde_islemi",
      girdi: { is: "aktiflik", hammadde: "süt", aktif: false },
      baslik: "Süt pasif olacak",
      satirlar: ["Aktif: Evet → Hayır"],
      bayat: [
        ...HAMMADDE_BAYAT,
        [
          "aktif ürünün reçetesine girdi",
          async () => {
            await urun();
            await db.insert(s.recipeItems).values({ productId: 1, ingredientId: 1, qty: 200 });
          },
        ],
      ],
      sonradan: [["ad", hammaddeYaz({ name: "Süt 2" })]],
      gecmis: /Hammadde pasif/,
      en: /^Süt/,
    },
    hammadde_bilgisi_duzenle: {
      kur: () => hammadde({ note: "günlük", supplier: "Kuzey Süt" }),
      arac: "hammadde_islemi",
      girdi: { is: "bilgi", hammadde: "süt", ad: "Yarım Yağlı Süt", tedarikci: "Güney Süt", aciklama: "günlük" },
      baslik: "Süt · bilgileri değişecek",
      satirlar: ["Ad: Süt → Yarım Yağlı Süt", "Tedarikçi: Kuzey Süt → Güney Süt"],
      bayat: HAMMADDE_BAYAT,
      sonradan: [["fiyat", hammaddeYaz({ packagePrice: 44 })], ["not", hammaddeYaz({ note: "yeni" })]],
      gecmis: /Hammadde güncellendi/,
      en: /^Süt/,
    },
    hammadde_ac: {
      kur: async () => {},
      arac: "hammadde_ac",
      girdi: { ad: "Yulaf Sütü", kategori: "süt", birim: "ml", paketIcerigi: 1_000, paketFiyati: 90, tahmini: false, sayimda: true, tedarikci: "Kuzey Süt" },
      baslik: "Yeni hammadde: Yulaf Sütü",
      satirlar: ["Kategori: Süt", "Paket: 1.000 ml", "Paket fiyatı: 90,00 ₺", "Birim fiyat: 0,09 ₺ / ml", "Tahmini: Hayır", "KDV: %1", "Aylık sayımda: LT", "Tedarikçi: Kuzey Süt"],
      bayat: [["aynı ad açıldı", () => hammadde({ name: "Yulaf Sütü" })]],
      sonradan: null,
      gecmis: /Yeni hammadde/,
      en: /Yulaf Sütü/,
    },
    fiyat_onerisini_onayla: {
      kur: () => oneri(),
      arac: "fiyat_onerisi_islemi",
      girdi: { is: "onayla", ...ONERI },
      baslik: "Süt · yeni fiyat 60,00 ₺/L",
      satirlar: ["Birim fiyat: 40,00 ₺/L → 60,00 ₺/L", "Fark: %50,0", "Fatura: Kuzey Süt · KS-104 · 15.12.2026", "Fatura kalemi: Süt 12'li koli", "Tahmini: Evet → Hayır"],
      bayat: ONERI_BAYAT,
      sonradan: [["hammaddenin fiyatı", hammaddeYaz({ packagePrice: 800 })], ["başka karar", oneriYaz({ decidedAt: new Date("2026-12-18T09:30:00Z") })]],
      zatenEski: async () => {
        await oneriYaz({ status: "pending", decidedAt: null, decidedBy: null, decidedByName: null })();
        await hammaddeYaz({ packagePrice: 40, packageSize: 1_000, isEstimate: true })();
      },
      gecmis: /Fiyat onaylandı/,
      en: /^Süt/,
    },
    fiyat_onerisini_reddet: {
      kur: () => oneri(),
      arac: "fiyat_onerisi_islemi",
      girdi: { is: "reddet", ...ONERI, guncellemeKapansin: true, neden: "koli fiyatı" },
      baslik: "Süt · fiyat önerisi reddedilecek",
      satirlar: ["Birim fiyat: 40,00 ₺/L", "Önerilen birim fiyat: 60,00 ₺/L (yazılmaz)", "Fatura: Kuzey Süt · KS-104 · 15.12.2026", "Fatura kalemi: Süt 12'li koli", "Bu üründen fiyat güncellemesi: Kapanır", "Neden: koli fiyatı"],
      bayat: ONERI_BAYAT,
      sonradan: [["başka karar", oneriYaz({ decidedAt: new Date("2026-12-18T09:30:00Z") })]],
      gecmis: /Fiyat reddedildi/,
      en: /^Süt/,
    },
    fiyat_kararini_geri_al: {
      kur: onaylanmis,
      arac: "fiyat_onerisi_islemi",
      girdi: { is: "karari_geri_al", ...ONERI },
      baslik: "Süt · fiyat kararı geri alınacak",
      satirlar: ["Karar: Onaylandı → Yeniden onay bekler", "Birim fiyat: 60,00 ₺/L → 40,00 ₺/L", "Tahmini: Hayır → Evet", "Fatura: Kuzey Süt · KS-104 · 15.12.2026"],
      bayat: [["yeniden karara bağlandı", oneriYaz({ decidedAt: gunOnce(0) })], ["hammaddenin fiyatı", hammaddeYaz({ packagePrice: 800 })]],
      sonradan: null,
      gecmis: /Fiyat kararı geri alındı/,
      en: /^Süt/,
    },
    fatura_okut: {
      kur: () => oneri(),
      arac: "fiyat_onerisi_islemi",
      girdi: { is: "faturayi_okut", ...ONERI },
      baslik: "Süt · önerinin faturası okunacak",
      satirlar: ["Fatura: Kuzey Süt · KS-104 · 15.12.2026", "Fatura kalemi: Süt 12'li koli"],
      bayat: ONERI_BAYAT,
      sonradan: null,
      gecmis: /./,
      en: /^Süt/,
    },
    parasut_hammadde_degil: {
      kur: bekleyenKalem,
      arac: "parasut_hammadde_degil",
      girdi: { urun: "bulaşık deterjanı" },
      baslik: "Bulaşık Deterjanı · hammadde değil",
      satirlar: ["Bekleyenler: Bekliyor → Çıkar"],
      bayat: [["bağlandı", async () => {
        await hammadde();
        await db.insert(s.parasutProductLinks).values({ productKey: "p:deterjan", productName: "Bulaşık Deterjanı", ingredientId: 1, factor: 1 });
      }], ["tedarikçisi hammadde değil denildi", () => tedarikciKurali("Kuzey Temizlik")]],
      sonradan: [["yeniden işaretlendi", () => durumYaz("parasut.productIgnore", [{ productKey: "p:deterjan", productName: "Bulaşık Deterjanı", at: "2026-12-18T09:30:00.000Z", by: "Ayşe" }])]],
      zatenEski: () => durumYaz("parasut.productIgnore", []),
      gecmis: /Paraşüt ürünü hammadde değil/,
      en: /Bulaşık Deterjanı/,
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
      if (ad !== "fatura_okut") assert.ok((await gecmis()).some((g) => v.gecmis.test(g.action)), JSON.stringify(await gecmis()));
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
      if (v.yabancidaAcik) assert.equal((await ac(v.arac, v.girdi, { kapsam: "nairobi" })).title, v.baslik);
      else await acilmaz(v.arac, v.girdi, { kapsam: "nairobi" });
    });

    test(`${ad}: Geri al eski hâli döndürür; sonradan değiştiyse, bir saat geçtiyse ve ikinci kez yazmaz`, async () => {
      await v.kur();
      const once = await tablolar();
      const gecmisi = await fiyatGecmisi();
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
      assert.deepEqual((await fiyatGecmisi()).slice(0, gecmisi.length), gecmisi, "fiyat geçmişinin eski satırları durur");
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

  // ------------------------------------------------ karta özel

  test("kapalı tut: personelin kapattığı ürün yönetici kapalısına döner, Geri al'ı yoktur; zaten öyleyse kart açılmaz", async () => {
    await siteUrunu(false, true)();
    const { kart: k } = await yap("urun_islemi", { is: "kapali_tut", urun: "Ice Latte" });
    assert.equal(k.undoable, false);
    assert.match(k.undo, /Siparişler › Tükenenler › Tükendi işaretle/);
    assert.deepEqual(k.effects, ["site", "asilpos"]);
    assert.deepEqual((await tablolar()).tukendi, []);
    assert.notEqual((await geriAl(k)).status, "undone", "ürün zaten kapalıydı: sunucu da geri almaz");
    assert.deepEqual((await tablolar()).site, [["ice-latte", false]]);
    assert.match((await acilmaz("urun_islemi", { is: "kapali_tut", urun: "Ice Latte" })).message, /zaten kapalı tutuluyor/);
  });

  test("hammadde bilgisi: onayla yazım arasında başkasının değiştirdiği alan ezilmez", async () => {
    await hammadde();
    const k = await ac("hammadde_islemi", { is: "bilgi", hammadde: "süt", ad: "Yarım Yağlı Süt" });
    const out = await aradaBuOlurken("hammadde_bilgisi_duzenle", hammaddeYaz({ packagePrice: 47, updatedAt: new Date("2026-12-18T09:10:00Z") }), k);
    assert.notEqual(out.status, "done");
    const [r] = (await tablolar()).hammadde;
    assert.deepEqual([r.name, r.packagePrice], ["Süt", 47]);
  });

  test("hammadde bilgisi: fiyat, birim, sayım ve notu aynı kalır; başka hammaddenin adı verilmez", async () => {
    await hammadde({ note: "günlük", countUnit: "LT", isEstimate: true, vatRate: 0.01 });
    await hammadde({ name: "Krema" });
    const [once] = (await tablolar()).hammadde;
    await yap("hammadde_islemi", { is: "bilgi", hammadde: "süt", paketAciklamasi: "1 lt kutu" });
    assert.deepEqual((await tablolar()).hammadde[0], { ...once, packageDesc: "1 lt kutu" });
    assert.match((await acilmaz("hammadde_islemi", { is: "bilgi", hammadde: "süt", ad: "krema" })).message, /zaten var/);
    assert.match((await acilmaz("hammadde_islemi", { is: "bilgi", hammadde: "süt" })).message, /Değişecek alan verilmedi/);
  });

  test("yeniden aktif olan sayım kalemi bu aydan listeye girer; reçetede kullanılan hammadde pasif yapılmaz", async () => {
    await hammadde({ active: false, countUnit: "LT", countFrom: "2026-01" });
    await yap("hammadde_islemi", { is: "aktiflik", hammadde: "süt", aktif: true });
    assert.deepEqual((await db.select().from(s.ingredients)).map((r) => [r.active, r.countFrom]), [[true, "2026-12"]]);
    await urun();
    await db.insert(s.recipeItems).values({ productId: 1, ingredientId: 1, qty: 200 });
    await acilmaz("hammadde_islemi", { is: "aktiflik", hammadde: "süt", aktif: false });
  });

  test("yeni ürün: reçetesiz, seçili şubede, siteye bağlı olmadan açılır; aynı ad ve boy ikinci kez açılmaz", async () => {
    await yap("urun_ac", { ad: "Cortado", boy: "Tek", kategori: "Kahveler", fiyat: 95 });
    const [p] = (await tablolar()).urun;
    assert.deepEqual([p.name, p.size, p.price, p.siteMenuId, p.active], ["Cortado", "Tek", 95, null, true]);
    assert.match((await acilmaz("urun_ac", { ad: "cortado", boy: "Tek", kategori: "Kahveler", fiyat: 99 })).message, /zaten var/);
    assert.ok((await acilmaz("urun_ac", { ad: "Mocha", boy: "Tek", kategori: "Olmayan", fiyat: 99 })).message);
  });

  test("yeni ürün: öbür boy varsa tek kalem mi ayrı kalem mi olacağını kart doğru söyler; doğrulama şubenin menüsüne de bakar", async () => {
    const kalemleri = async () => new Set((await db.select({ k: s.products.saleItemId }).from(s.products)).map((r) => r.k)).size;
    const uyari = (k: OpCard) => k.warnings.filter((w) => /Aynı ad/.test(w)).join();
    await yap("urun_ac", { ad: "Cortado", boy: "M", kategori: "Kahveler", fiyat: 95 });
    const { kart: l } = await yap("urun_ac", { ad: "Cortado", boy: "L", kategori: "Kahveler", fiyat: 110 });
    assert.match(uyari(l), /M boyu var: ikisi tek kalem olur/);
    assert.equal(await kalemleri(), 1);
    const { kart: tek } = await yap("urun_ac", { ad: "Cortado", boy: "Tek", kategori: "Kahveler", fiyat: 90 });
    assert.match(uyari(tek), /L, M boyu var; bu ürün ondan ayrı bir kalem/);
    assert.doesNotMatch(uyari(tek), /tek kalem olur/);
    assert.equal(await kalemleri(), 2);
    await temizle();
    await yap("urun_ac", { ad: "Cortado", boy: "L", kategori: "Kahveler", fiyat: 110 });
    await yap("urun_ac", { ad: "Cortado", boy: "Tek", kategori: "Kahveler", fiyat: 90 });
    const { kart: m } = await yap("urun_ac", { ad: "Cortado", boy: "M", kategori: "Kahveler", fiyat: 95 });
    assert.match(uyari(m), /Aynı adın L boyu var: ikisi tek kalem olur/);
    assert.match(uyari(m), /Aynı adın Tek boyu var; bu ürün ondan ayrı/);
    assert.equal(await kalemleri(), 2);
    await temizle();
    await siteUrunu(true)();
    await db.delete(s.products).where(eq(s.products.size, "M"));
    const { kart: site } = await yap("urun_ac", { ad: "Ice Latte", boy: "M", kategori: "Kahveler", fiyat: 180 });
    assert.match(uyari(site), /ayrı bir kalem/);
    const { VERIFIERS } = await import("../src/server/assistant-ops/verify");
    const [yeni] = await db.select().from(s.products).where(eq(s.products.size, "M"));
    const dogrula = () => (VERIFIERS.urun_ac as unknown as (a: unknown, b: unknown, c: unknown) => Promise<unknown[]>)({ name: "Ice Latte", size: "M", categoryId: 1, price: 180, copyFromId: null, branchId: "tuzla" }, null, { made: yeni.id, dil: "tr" });
    assert.deepEqual(await dogrula(), []);
    await db.update(s.saleItemBranches).set({ onMenu: false }).where(eq(s.saleItemBranches.saleItemId, yeni.saleItemId!));
    assert.equal((await dogrula()).length, 1, "şubenin menüsünde değilse fark");
  });

  test("yeni ürün: aynı adın kalemi menüden kaldırılmışsa kart açılmaz; kart açıkken kaldırılırsa yazılmaz", async () => {
    await yap("urun_ac", { ad: "Cortado", boy: "L", kategori: "Kahveler", fiyat: 110 });
    const g = { ad: "Cortado", boy: "M", kategori: "Kahveler", fiyat: 95 };
    const k = await ac("urun_ac", g);
    await db.update(s.saleItems).set({ menuRemovedAt: new Date(NOW) });
    assert.notEqual((await onayla(k)).status, "done");
    assert.match((await acilmaz("urun_ac", g)).message, /menüden kaldırılmış/);
    assert.equal((await tablolar()).urun.length, 1);
  });

  test("kapalı tut: sitenin yanıtı okunamadıysa Geri al sunulmaz (panel yazdığını bilmiyor)", async () => {
    await siteUrunu(true)();
    const k = await ac("urun_islemi", { is: "kapali_tut", urun: "ice latte" });
    yanitBozuk = true;
    await onayla(k);
    yanitBozuk = false;
    assert.equal((await planSatiri(k.id)).undo, null);
    assert.notEqual((await geriAl(k)).status, "undone");
    assert.deepEqual((await tablolar()).site, [["ice-latte", false]]);
  });

  test("tahmini işareti: kart açıkken faturanın fiyatı yazıldıysa kesin fiyat tahmini işaretlenmez", async () => {
    await hammadde();
    const k = await ac("hammadde_islemi", { is: "tahmini", hammadde: "süt", tahmini: true });
    await faturaFiyati();
    assert.notEqual((await onayla(k)).status, "done");
    assert.deepEqual((await tablolar()).hammadde.map((r) => [r.packagePrice, r.isEstimate]), [[55, false]]);
  });

  test("yeni ambalaj malzemesi: ekrandaki gibi ambalaj grubu ve ambalajın KDV'si; başka grup verilirse o", async () => {
    const g = { kategori: "Ambalaj", birim: "adet", paketIcerigi: 50, paketFiyati: 100, tahmini: false };
    const { kart: k } = await yap("hammadde_ac", { ...g, ad: "Karton Bardak", sayimda: true });
    assert.ok(satirlari(k).includes("KDV: %20"), satirlari(k).join());
    await yap("hammadde_ac", { ...g, ad: "Kapak", sayimda: false });
    assert.deepEqual((await tablolar()).hammadde.map((r) => [r.vatRate, r.countGroup]), [[0.2, "AMBALAJ MALZEMELERİ"], [0.2, null]]);
  });

  test("fiyat kararını geri al: reddin kapattığı fiyat güncellemesinin yeniden açılacağı kartta yazar", async () => {
    await oneri();
    await yap("fiyat_onerisi_islemi", { is: "reddet", hammadde: "süt", guncellemeKapansin: true });
    const { kart: k } = await yap("fiyat_onerisi_islemi", { is: "karari_geri_al", hammadde: "süt" });
    assert.deepEqual(satirlari(k), ["Karar: Reddedildi → Yeniden onay bekler", "Bu üründen fiyat güncellemesi: Kapalı → Yeniden açılır", "Fatura: Kuzey Süt · KS-104 · 15.12.2026"]);
    assert.equal((await tablolar()).bag[0].updatePrice, true);
  });

  test("hammadde değil: ekranda beklemeyen kaleme kart açılmaz (tedarikçi kuralı, hammadde olmayan fatura kategorisi)", async () => {
    await bekleyenKalem();
    await tedarikciKurali("Kuzey Temizlik");
    await acilmaz("parasut_hammadde_degil", { urun: "bulaşık deterjanı" });
    await temizle();
    await bekleyenKalem();
    await db.update(s.invoices).set({ category: "Kira" });
    await acilmaz("parasut_hammadde_degil", { urun: "bulaşık deterjanı" });
  });

  test("fatura okut: okunan kipi doğru; okunuyor ve okunamadı başarı sayılmaz", async () => {
    await oneri();
    const g = { is: "faturayi_okut", hammadde: "süt" };
    await yap("fiyat_onerisi_islemi", g);
    await yap("fiyat_onerisi_islemi", { ...g, yeniden: true });
    assert.deepEqual(okunan, ["manual", "force"]);
    for (const sonuc of [{ status: "busy" } as const, { status: "error", message: "Faturanın dosyası yok" } as const]) {
      okuma = sonuc;
      const out = await onayla(await ac("fiyat_onerisi_islemi", g));
      assert.notEqual(out.status, "done", out.message);
    }
  });

  test("iki öneri uyarsa hangisi olduğu sorulur, fatura numarası ayırır; geçersiz kalan öneriyi kart ne açar ne kapatır", async () => {
    await hammadde({ name: "Badem Sütü" });
    await hammadde({ name: "Yulaf Sütü" });
    await oneri();
    await oneri({ ingredientId: 2, productKey: "p:yulaf", invoiceNo: "KS-200" });
    const g = { is: "onayla", hammadde: "sütü" };
    assert.equal((await acilmaz("fiyat_onerisi_islemi", g)).secenek?.length, 2);
    assert.equal((await ac("fiyat_onerisi_islemi", { ...g, faturaNo: "ks-200" })).subject, "Yulaf Sütü");
    await baglantiYaz({ factor: 1_000 })();
    await db.delete(s.assistantOps);
    assert.match((await acilmaz("fiyat_onerisi_islemi", { is: "onayla", hammadde: "Badem Sütü" })).message, /geçerli değil/);
  });

  test("onay: fiyat geçmişine Paraşüt satırı, hammaddeye fiyat; ret fiyatı değiştirmez, istenirse üründen güncellemeyi kapatır", async () => {
    await oneri();
    await yap("fiyat_onerisi_islemi", { is: "onayla", hammadde: "süt" });
    assert.deepEqual((await tablolar()).hammadde.map((r) => [r.packagePrice, r.packageSize, r.isEstimate]), [[720, 12_000, false]]);
    assert.equal((await fiyatGecmisi()).at(-1)!.changedBy, "Paraşüt");
    await temizle();
    await oneri();
    await yap("fiyat_onerisi_islemi", { is: "reddet", hammadde: "süt" });
    assert.deepEqual([(await tablolar()).hammadde[0].packagePrice, (await tablolar()).bag[0].updatePrice], [40, true]);
  });

  test("aynı kaydı iki kişi aynı anda onaylarsa kayıt bir kez yazılır", async () => {
    await oneri();
    const [a, b] = [await ac("fiyat_onerisi_islemi", { is: "onayla", hammadde: "süt" }), await ac("fiyat_onerisi_islemi", { is: "reddet", hammadde: "süt" })];
    const sonuc = await Promise.all([onayla(a), onayla(b)]);
    assert.equal(sonuc.filter((x) => x.status === "done").length, 1, JSON.stringify(sonuc.map((x) => x.message)));
    await temizle();
    const g = { ad: "Yulaf Sütü", kategori: "Süt", birim: "ml", paketIcerigi: 1_000, paketFiyati: 90, tahmini: false, sayimda: false };
    const [c, d] = [await ac("hammadde_ac", g), await ac("hammadde_ac", g)];
    const s2 = await Promise.all([onayla(c), onayla(d)]);
    assert.equal(s2.filter((x) => x.status === "done").length, 1);
    assert.equal((await tablolar()).hammadde.length, 1);
  });
});
