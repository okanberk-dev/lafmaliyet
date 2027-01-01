// Panel asistanının netleştirmesi ve doğrulaması gerçek Postgres'te (AS1-3; docs/ASISTAN-ISLEMLER.md › Netleştirme, ›
// Doğrulama):
// - Netleştirme: "Tümü" seçiliyken şubeye özgü yazım, iki kayda uyan ad, hafta sınırında göreli gün ve aylık ödemenin
//   tekrarı kart yerine seçenekli soru döndürür; seçilen metin sonraki çağrıda tek kaydı bulur; soru hiçbir şey yazmaz.
// - Doğrulama: HER işlem üç kez uçtan uca (önizle → onayla): yazılan tutar (kart ve ileti değişmez), yazımla okuma arasında
//   kayıt değişir (tutmaz: fark söylenir) ve yazımdan sonra okuma düşer (yazım "yapıldı" kalır, kart doğrulanamadı der).
//   Yeni işlem bu tabloya girmeden test geçmez.
// Claude'a istek gitmez; oturum, next/cache ve sitenin ucu taklit edilir.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_asistan_soru_<pid>) açar,
// migration'ları uygular, sonunda siler.
// Çalıştırma: ASISTAN_TEST_DATABASE_URL=postgres://localhost:5432/<boş bir veritabanı> npx tsx --test tests/asistan-netlestirme-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, mock, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { QuestionError } from "../src/lib/assistant/ask";
import { OP_NAMES, type OpName } from "../src/lib/assistant/op-specs";
import { verifiedMessage, type OpCard, type OpVerify } from "../src/lib/assistant/ops";
import type { AssistantTurn } from "../src/lib/assistant/protocol";
import { isQuestion, QUESTION_OPTIONS_MAX, questionLine, type Question } from "../src/lib/assistant/question";
import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import { ALL_BRANCHES, BRANCH_COOKIE, DEFAULT_BRANCHES } from "../src/lib/branches";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { addDays } from "../src/lib/reminders";
import type { SiteMenuItem } from "../src/lib/site-menu/schema";
import * as s from "../src/server/db/schema";
import { ikiOnayli } from "./helpers/asistan-onay";
import { retype } from "./helpers/cift-onay";
import { dalCapabilities } from "./helpers/dal-stub";
import { GOODS_CATEGORIES, SEED_CATEGORIES } from "./helpers/fatura-kategorileri";
import { siteSatisYaniti } from "./helpers/site-satis-yaniti";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_soru_${process.pid}`;
const SITE = "http://site.test";
/** 18 Aralık 2026 Cuma öğlen (İstanbul): hafta 14–20 Aralık */
const NOW = "2026-12-18T12:00:00+03:00";
const FRIDAY = "2026-12-18";
const NEXT_FRIDAY = "2026-12-25";

describe("asistanın netleştirmesi ve doğrulaması: veritabanında", { skip: !SERVER_URL && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  const me = { id: 0, name: "Ali Yönetici", role: "admin" as const };
  const realFetch = globalThis.fetch;
  /** Uygulama bitince, doğrulamadan önce çalışır (arada değişen kayıt, düşen okuma) */
  let afterApply: (() => Promise<void> | void) | null = null;
  let readsOff: false | "fail" | "hang" = false;

  const site = new Map<string, SiteMenuItem>();
  /** İsteğin çerezleri: yalnız panelin şube görünümü kartı okur ve yazar */
  const cerezler = new Map<string, string>();
  let posts = 0;
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  async function fakeSite(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    // Kasa raporunun e-postası: ileti gitmez, sağlayıcı kabul etti sayılır
    if (url.hostname === "api.resend.com") return json(200, { id: "ileti" });
    if (url.origin !== SITE) return realFetch(input, init);
    if (url.pathname === "/api/panel/sales") return json(200, siteSatisYaniti(url.searchParams.get("month")!, 50_000));
    if ((init?.method ?? "GET") === "GET") return json(200, { version: 1, now: new Date().toISOString(), items: [...site.values()] });
    posts++;
    const req = JSON.parse(String(init?.body)) as { id: string; isActive?: boolean };
    const cur = site.get(req.id)!;
    if (req.isActive === undefined || req.isActive === cur.isActive) return json(200, { item: cur });
    const item = { ...cur, isActive: req.isActive, updatedAt: new Date(Date.now() + posts).toISOString() };
    site.set(req.id, item);
    return json(200, { item });
  }

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "asistan-netlestirme-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      KARAOKE_SYNC_SECRET: "asistan-netlestirme-testi-site-anahtari-0123456789",
      LAFFOGATO_URL: SITE,
      RESEND_API_KEY: "sahte-test-anahtari",
    });
    globalThis.fetch = fakeSite as typeof fetch;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const kap = () => ({
      get: (ad: string) => (cerezler.has(ad) ? { name: ad, value: cerezler.get(ad)! } : undefined),
      set: (ad: string, deger: string) => void cerezler.set(ad, deger),
    });
    stub("next/headers", { cookies: async () => kap(), headers: async () => new Headers() });
    const session = async () => ({ ...me, branchId: null });
    stub(require.resolve("../src/server/auth/dal"), { requireAdmin: session, requireUser: session, getCurrentUser: session, ...dalCapabilities(session) });
    // Faturayı okuyan model: okumayı gerçek tabloya yazar, istek gitmez
    stub(require.resolve("../src/server/invoice-reading/hold"), {
      readHold: async (_kim: unknown, id: number) => {
        const [h] = await db.select().from(s.ingredientPriceHolds).where(eq(s.ingredientPriceHolds.id, id));
        await db.insert(s.invoiceReadings).values({ invoiceId: h.invoiceId, productKey: h.productKey, status: "ok" });
        return { status: "ok" };
      },
    });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(s.branches).values(DEFAULT_BRANCHES.map((b) => ({ ...b }))).onConflictDoNothing();
    const [u] = await db.insert(s.users).values({ email: "ali@test.local", name: me.name, passwordHash: "x", role: "admin" }).returning({ id: s.users.id });
    me.id = u.id;
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    plan = await import("../src/server/assistant-ops/plan");
    confirm = ikiOnayli(await import("../src/server/assistant-ops/confirm"));
    // Uygulamanın hemen ardından, doğrulamadan önce araya girilir
    const { CONTRACTS } = await import("../src/server/assistant-ops/contract");
    for (const run of new Set(OP_NAMES.map((n) => CONTRACTS[n].run as unknown as { apply: (...a: unknown[]) => Promise<unknown> }))) {
      const apply = run.apply.bind(run);
      run.apply = async (...a) => {
        const r = await apply(...a);
        await afterApply?.();
        return r;
      };
    }
    const select = db.select.bind(db) as (...a: unknown[]) => unknown;
    db.select = ((...a: unknown[]) => {
      if (readsOff === "fail") throw new Error("okuma düştü");
      // Yanıtı hiç gelmeyen sorgu: zincirin her adımı kendisi, beklenince bitmez
      if (readsOff === "hang") {
        const hung: unknown = new Proxy(() => {}, { get: (_t, key) => (key === "then" ? () => {} : () => hung) });
        return hung;
      }
      return select(...a);
    }) as unknown as typeof db.select;
  });

  after(async () => {
    mock.timers.reset();
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  // ------------------------------------------------ yardımcılar

  type Open = { scope?: string; turns?: AssistantTurn[] };
  const open = (name: OpName, input: unknown, o: Open = {}): Promise<OpCard> => plan.planOp(me, name, input, { scope: o.scope ?? "tuzla", turns: o.turns });
  const said = (...texts: string[]): AssistantTurn[] => texts.map((text, i) => ({ role: i % 2 ? "assistant" : "user", text }));
  const opRow = async (id: string) => (await db.select().from(s.assistantOps).where(eq(s.assistantOps.id, id)))[0];
  const opCount = async () => (await db.select().from(s.assistantOps)).length;
  /** Önizlemenin sorusu; soru kart açmaz, plan yazmaz */
  async function ask(name: OpName, input: unknown, o: Open = {}): Promise<Question & { message: string }> {
    const before = await opCount();
    try {
      await open(name, input, o);
    } catch (e) {
      assert.ok(e instanceof QuestionError, `${name}: soru değil: ${String(e)}`);
      assert.ok(e instanceof ToolInputError, "soruyu bilmeyen çağıran metni okur");
      assert.ok(isQuestion(e.question), JSON.stringify(e.question));
      assert.equal(await opCount(), before, "soru plan yazmaz");
      return { ...e.question, message: e.message };
    }
    return assert.fail(`${name}: soru yerine kart açıldı`);
  }
  const labels = (q: Question) => q.options.map((o) => o.label);
  let seq = 0;
  async function ingredient(name: string, extra: Partial<typeof s.ingredients.$inferInsert> = {}) {
    const [r] = await db.insert(s.ingredients).values({ name, category: "Süt", packageDesc: "1 L", packagePrice: 100, packageSize: 1000, unit: "ml", countUnit: "LT", countGroup: "SÜT", priceSource: "manual", sortOrder: ++seq, ...extra }).returning();
    return r;
  }
  async function product(name: string, size: "M" | "L" | "Tek", price: number, extra: Partial<typeof s.products.$inferInsert> = {}) {
    await db.insert(s.categories).values({ name: "Kahveler" }).onConflictDoNothing();
    const [cat] = await db.select().from(s.categories).where(eq(s.categories.name, "Kahveler"));
    const [p] = await db.insert(s.products).values({ categoryId: cat.id, name, size, price, ...extra }).returning();
    return p;
  }
  async function expenseCategory(name: string) {
    await db.insert(s.expenseCategories).values({ name, section: "genel" }).onConflictDoNothing();
    return (await db.select().from(s.expenseCategories).where(eq(s.expenseCategories.name, name)))[0];
  }
  const snapshot = async (items: SiteMenuItem[]) => {
    const value = { now: new Date().toISOString(), at: new Date().toISOString(), items };
    await db.insert(s.integrationState).values({ key: "menu_site_items", value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  };
  const siteItem = (id: string, name: string, isActive: boolean): SiteMenuItem => ({ id, name, categoryKey: "soguk", categoryLabel: "Soğuk", priceMinor: 18_000, priceMinorL: 0, isActive, sortOrder: 0, updatedAt: new Date(Date.now() - 3_600_000).toISOString() });
  const shift = (ref: string, name: string, date: string, extra: Partial<typeof s.shifts.$inferInsert> = {}) =>
    db.insert(s.shifts).values({ branchId: "tuzla", date, personRef: ref, userId: null, personName: name, kind: "work", startMin: 540, endMin: 1080, updatedByName: "Ali", ...extra });

  // ------------------------------------------------ Netleştirme

  test("soru: 'Tümü' seçiliyken şubeye özgü her yazım şubeyi seçenekli sorar; şube söylenince kart açılır", async () => {
    await expenseCategory("Market");
    await product("Limonata", "Tek", 90);
    await ingredient("Süt Yağlı");
    await db.insert(s.users).values({ email: "deniz@test.local", name: "Deniz", passwordHash: "x", role: "staff", branchId: "tuzla" });
    await shift("n:kaya", "Kaya", FRIDAY);
    const asks: [OpName, Record<string, unknown>, string[]][] = [
      ["hatirlatici_ekle", { baslik: "Tabela", tur: "odeme", ilkTarih: "2027-01-10", tekrar: "none" }, ["Tuzla", "Marina", "İşletme geneli"]],
      ["harcama_ekle", { kategori: "Market", tutar: 40, tarih: FRIDAY }, ["Tuzla", "Marina", "İşletme geneli"]],
      ["kasadan_cikan_ekle", { tur: "harcama", tutar: 85, belge: "fis", harcamalaraYaz: false }, ["Tuzla", "Marina"]],
      ["zayi_ikram_ekle", { tur: "zayi", urun: "Limonata", miktar: 1 }, ["Tuzla", "Marina"]],
      ["mal_girisi_ekle", { hammadde: "Süt Yağlı", miktar: 2 }, ["Tuzla", "Marina"]],
      ["vardiya_hucre_yaz", { kisi: "Deniz", gunler: [{ gun: "2026-12-29", metin: "10-18" }] }, ["Tuzla", "Marina"]],
      ["vardiya_hafta_yaz", { kisiler: [{ kisi: "Deniz", gunler: [{ gun: "2026-12-29", metin: "10-18" }] }] }, ["Tuzla", "Marina"]],
      ["vardiya_hafta_kopyala", { kaynakHafta: FRIDAY, hedefHafta: "2026-12-29" }, ["Tuzla", "Marina"]],
      ["vardiya_gun_bosalt", { gun: FRIDAY }, ["Tuzla", "Marina"]],
    ];
    for (const [name, input, options] of asks) {
      const q = await ask(name, input, { scope: ALL_BRANCHES });
      assert.equal(q.field, "sube", name);
      assert.deepEqual(labels(q), options, name);
      assert.equal(q.free, undefined, name);
      // Asistana giden metin eskisi gibi: "Tümü" ve şube adları, kendin seçme
      assert.match(q.message, /Tümü.*Tuzla, Marina/, name);
      const card = await open(name, { ...input, sube: "Tuzla" }, { scope: ALL_BRANCHES });
      assert.equal(card.tool, name);
      await confirm.cancelOp(me, card.id);
    }
    // Şube seçiliyken soru yok (bugünkü davranış)
    await confirm.cancelOp(me, (await open("zayi_ikram_ekle", { tur: "zayi", urun: "Limonata", miktar: 1 })).id);
  });

  test("soru: ad iki kayda uyuyor; seçilen metin sonraki çağrıda tek kaydı bulur; ücret, e-posta ve vergi numarası yok", async () => {
    // Adın bir parçası iki kayıtta
    await ingredient("Vanilya Şurubu");
    await ingredient("Vanilya Tozu");
    const ing = await ask("hammadde_fiyati_degistir", { hammadde: "vanilya", paketFiyati: 120 });
    assert.deepEqual([ing.field, labels(ing)], ["hammadde", ["Vanilya Şurubu", "Vanilya Tozu"]]);
    assert.equal((await open("hammadde_fiyati_degistir", { hammadde: ing.options[1].value, paketFiyati: 120 })).subject, "Vanilya Tozu");
    // Ürün ve boyu
    await product("Cortado", "M", 110);
    await product("Cortado", "L", 130);
    await product("Cortado Buzlu", "M", 120);
    const prod = await ask("urun_fiyati_degistir", { urun: "corta", yeniFiyat: 140 });
    assert.deepEqual([prod.field, labels(prod)], ["urun", ["Cortado", "Cortado Buzlu"]]);
    const size = await ask("urun_fiyati_degistir", { urun: "Cortado", yeniFiyat: 140 });
    assert.deepEqual([size.field, size.text, labels(size)], ["boy", "Cortado: hangi boy?", ["M boy", "L boy"]]);
    // Gider kategorisi: uymayan ad ve hiç söylenmemiş
    await expenseCategory("Çiçek bakımı");
    await expenseCategory("Çiçek alımı");
    const cat = await ask("harcama_ekle", { kategori: "çiçek", tutar: 40, tarih: FRIDAY });
    assert.deepEqual([cat.field, labels(cat).sort()], ["kategori", ["Çiçek alımı", "Çiçek bakımı"]]);
    const none = await ask("kasadan_cikan_ekle", { tur: "harcama", tutar: 40, belge: "fis", harcamalaraYaz: true });
    assert.equal(none.field, "kategori");
    // Liste uzunsa kısaltılır ve yanıt serbest kalır
    const active = (await db.select().from(s.expenseCategories).where(eq(s.expenseCategories.active, true))).length;
    assert.equal(labels(none).length, Math.min(active, QUESTION_OPTIONS_MAX));
    assert.equal(none.free ?? false, active > QUESTION_OPTIONS_MAX);
    // Malzemenin birimi
    const unit = await ask("mal_girisi_ekle", { hammadde: "Vanilya Tozu", miktar: 2, birim: "koli" });
    assert.equal(unit.field, "birim");
    assert.ok(labels(unit).includes("LT"), labels(unit).join());

    // Aynı adlı iki hatırlatıcı: şubesi ve günüyle ayrılır; maaş tutarı seçenekte yok
    await db.insert(s.reminders).values([
      { title: "Maaş Deniz", kind: "maas", amount: 41_237, dueDate: "2027-01-05", anchorDate: "2027-01-05", repeat: "monthly", branchId: "tuzla" },
      { title: "Maaş Deniz", kind: "maas", amount: 52_348, dueDate: "2027-01-07", anchorDate: "2027-01-07", repeat: "monthly", branchId: "marina" },
      { title: "Maaş Deniz", kind: "maas", amount: 63_459, dueDate: "2027-01-07", anchorDate: "2027-01-07", repeat: "monthly", branchId: "marina" },
    ]);
    const rem = await ask("hatirlatici_odendi", { hatirlatici: "maaş deniz" });
    assert.deepEqual(labels(rem), ["Maaş Deniz · Tuzla · 05.01.2027", "Maaş Deniz · Marina · 07.01.2027 · 1. kayıt", "Maaş Deniz · Marina · 07.01.2027 · 2. kayıt"]);
    assert.doesNotMatch(rem.message + JSON.stringify(rem), /41\.?237|52\.?348|63\.?459/);
    for (const [i, branch] of ["Tuzla", "Marina", "Marina"].entries()) {
      const card = await open("hatirlatici_odendi", { hatirlatici: rem.options[i].value });
      assert.equal(card.branch, branch);
      const { preview } = await opRow(card.id);
      const [r] = await db.select().from(s.reminders).where(eq(s.reminders.id, (preview as { args: { reminderId: number } }).args.reminderId));
      assert.equal(r.amount, [41_237, 52_348, 63_459][i], "seçilen metin kendi kaydını bulur");
    }

    // Aynı adlı iki kişi: hesabı ve o haftaki günleriyle; e-posta ve ücret yok
    const [elif] = await db.insert(s.users).values({ email: "elif.gizli@test.local", name: "Elif", passwordHash: "x", role: "staff", branchId: "tuzla" }).returning({ id: s.users.id });
    await shift("n:elif", "Elif", "2026-12-22");
    await db.insert(s.staff).values({ branchId: "tuzla", name: "Elif", kind: "part_time", dailyWage: 1_737, personRef: "n:elif", startMonth: "2026-01" });
    const write = (kisi: string) => ({ kisi, gunler: [{ gun: "2026-12-24", metin: "10-18" }] });
    const who = await ask("vardiya_hucre_yaz", write("elif"));
    assert.equal(who.field, "kisi");
    assert.deepEqual(labels(who).sort(), ["Elif · hesabı var, o hafta boş", "Elif · hesabı yok, o hafta Sal yazılı"]);
    assert.doesNotMatch(who.message + JSON.stringify(who), /@|1\.?737/);
    for (const [text, ref] of [["Elif · hesabı var, o hafta boş", `u:${elif.id}`], ["Elif · hesabı yok, o hafta Sal yazılı", "n:elif"]]) {
      const card = await open("vardiya_hafta_yaz", { kisiler: [write(text)] });
      assert.equal(((await opRow(card.id)).preview as { args: { rows: { ref: string }[] } }).args.rows[0].ref, ref);
    }

    // Tedarikçi, fatura ve tedarikçi kartı
    const invoice = (supplier: string, invoiceNo: string, payable: number) => db.insert(s.invoices).values({ date: "2026-12-05", supplier, invoiceNo, category: GOODS_CATEGORIES[0], amount: payable, payable, unpaid: true });
    await invoice("Kahve Dünyası", "KD1", 1200);
    await invoice("Kahve Dünyası", "KD2", 800);
    await invoice("Kahve Evi", "KE1", 500);
    const sup = await ask("fatura_odendi", { tedarikci: "kahve", durum: "odendi" });
    assert.deepEqual([sup.field, labels(sup).sort()], ["tedarikci", ["Kahve Dünyası", "Kahve Evi"]]);
    const inv = await ask("fatura_odendi", { tedarikci: "Kahve Dünyası", durum: "odendi" });
    assert.equal(inv.field, "fatura");
    assert.ok(labels(inv).every((l) => /^05\.12\.2026 · KD[12] · [\d.]+,00 ₺$/.test(l.replace(/\s/g, " "))), labels(inv).join());
    // Sekizden çok fatura: en eski sekizi eskiden yeniye düğme, yanıt serbest; kalanı numarasıyla bulunur
    for (const i of [1, 6, 11, 4, 9, 2, 7, 12, 3, 10, 5, 8]) {
      await db.insert(s.invoices).values({ date: `2026-12-${String(i).padStart(2, "0")}`, supplier: "Süt Çiftliği", invoiceNo: `SC${i}`, category: GOODS_CATEGORIES[0], amount: 100 + i, payable: 100 + i, unpaid: true });
    }
    const many = await ask("fatura_odendi", { tedarikci: "Süt Çiftliği", durum: "odendi" });
    assert.deepEqual([many.free, labels(many).map((l) => l.slice(0, 2))], [true, ["01", "02", "03", "04", "05", "06", "07", "08"]]);
    assert.equal((await open("fatura_odendi", { tedarikci: "Süt Çiftliği", faturaNo: "SC12", durum: "odendi" })).tool, "fatura_odendi");
    // Ayırt edilemeyen iki fatura soru döngüsüne girmez: ekran gösterilir
    await invoice("İkiz Gıda", "IKZ", 300);
    await invoice("İkiz Gıda", "IKZ", 300);
    await assert.rejects(open("fatura_odendi", { tedarikci: "İkiz Gıda", durum: "odendi" }), (e: unknown) => e instanceof ToolInputError && !(e instanceof QuestionError) && /\/panel\/faturalar/.test(e.message));
    await db.insert(s.suppliers).values([
      { name: "Sütaş Tuzla", key: "sutas-tuzla", taxNumber: "1234567890" },
      { name: "Sütaş Marina", key: "sutas-marina", taxNumber: "9876543210" },
    ]);
    const card = await ask("tedarikci_odemesi_ekle", { tedarikci: "sütaş", tutar: 10, tarih: FRIDAY, odemeSekli: "havale", dagitim: "hesapta_beklesin" });
    assert.deepEqual([card.field, labels(card)], ["tedarikci", ["Sütaş Tuzla", "Sütaş Marina"]]);
    assert.doesNotMatch(card.message + JSON.stringify(card), /1234567890|9876543210/);
    // Paraşüt ürünü: aynı ad iki tedarikçide
    for (const [i, supplier] of ["Toptan A", "Toptan B"].entries()) {
      const [row] = await db.insert(s.invoices).values({ date: "2026-12-01", supplier, category: GOODS_CATEGORIES[0], amount: 50, payable: 50, unpaid: false }).returning();
      await db.insert(s.parasutBillLines).values({ invoiceId: row.id, externalId: `soru-${i}`, productKey: `toptan-${i}|bardak`, productName: "BARDAK 8 OZ", quantity: 1, unit: "Adet", unitPrice: 50, netTotal: 50 });
    }
    const bill = await ask("parasut_urun_bagla", { urun: "bardak 8 oz", hammadde: "Vanilya Tozu", carpan: 1, fiyatGuncellensin: false });
    assert.deepEqual(labels(bill), ["BARDAK 8 OZ · Toptan A", "BARDAK 8 OZ · Toptan B"]);
    const linked = await open("parasut_urun_bagla", { urun: bill.options[1].value, hammadde: "Vanilya Tozu", carpan: 1, fiyatGuncellensin: false });
    assert.equal(((await opRow(linked.id)).preview as { args: { productKey: string } }).args.productKey, "toptan-1|bardak");
    // Aynı adlı iki site kalemi
    const items = [siteItem("ikiz-1", "Frappe", true), siteItem("ikiz-2", "Frappe", true)];
    await product("Frappe", "M", 150, { siteMenuId: "ikiz-1", siteMenuSlot: "M" });
    await product("Frappe", "L", 170, { siteMenuId: "ikiz-2", siteMenuSlot: "L" });
    await snapshot(items);
    const menu = await ask("urun_tukendi_yap", { urun: "Frappe" });
    assert.deepEqual([menu.field, labels(menu).sort()], ["urun", ["Frappe · L boy", "Frappe · M boy"]]);
    const picked = await open("urun_tukendi_yap", { urun: "Frappe · L boy" });
    assert.equal(((await opRow(picked.id)).preview as { args: { siteMenuId: string } }).args.siteMenuId, "ikiz-2");
  });

  test("soru: hafta sınırında yalın gün adı (bugün cuma) hangi hafta diye sorulur; haftası söylenen ve açık tarih sorulmaz", async () => {
    const write = (gun: string) => ({ kisi: "Deniz", gunler: [{ gun, metin: "12-20" }] });
    for (const gun of [FRIDAY, NEXT_FRIDAY]) {
      const q = await ask("vardiya_hucre_yaz", write(gun), { turns: said("Deniz cuma 12-20 çalışsın") });
      assert.deepEqual([q.field, labels(q)], ["gun", ["Bugün Cuma (18 Aralık 2026)", "Gelecek hafta Cuma (25 Aralık 2026)"]], gun);
      assert.match(q.message, /tarihi kendin seçme/);
    }
    // Bu hafta geçmiş gün de belirsiz (düzeltme ya da gelecek hafta); gelmemiş gün değil
    const past = await ask("vardiya_gun_bosalt", { gun: "2026-12-14" }, { turns: said("pazartesiyi boşalt") });
    assert.deepEqual(labels(past), ["Bu hafta Pazartesi (14 Aralık 2026)", "Gelecek hafta Pazartesi (21 Aralık 2026)"]);
    const two = await ask("vardiya_hafta_yaz", { kisiler: [{ kisi: "Deniz", gunler: [{ gun: "2026-12-21", metin: "10-18" }, { gun: "2026-12-23", metin: "10-18" }] }] }, { turns: said("Deniz pazartesi ve çarşamba 10-18") });
    assert.deepEqual([two.text, labels(two)], ["Hangi hafta?", ["Bu hafta (14–20 Aralık 2026)", "Gelecek hafta (21–27 Aralık 2026)"]]);
    for (const turns of [
      said("Deniz bu cuma 12-20"),
      said("Deniz haftaya cuma 12-20"),
      said("Deniz 25 Aralık cuma 12-20"),
      said("Deniz cumartesi 12-20"),
      // Yanıt: düğmenin metni; ya da soru sorulduktan sonra serbest yanıt
      said("Deniz cuma 12-20", "Hangi cuma?", "Gelecek hafta Cuma (25 Aralık 2026)"),
      said("Deniz cuma 12-20", `Hangi cuma?\n\n${questionLine({ field: "gun", text: "“Cuma” hangi gün?", options: [{ label: "x", value: "Bugün Cuma (18 Aralık 2026)" }, { label: "y", value: "Gelecek hafta Cuma (25 Aralık 2026)" }] })}`, "ikincisi"),
      // Kullanıcının sözü verilmedi (sesli kanal): bugünkü davranış
      undefined,
    ]) {
      const card = await open("vardiya_hucre_yaz", write(turns?.[0].text.includes("cumartesi") ? "2026-12-19" : NEXT_FRIDAY), { turns });
      await confirm.cancelOp(me, card.id);
    }
    // Olağan konuşmalar (kuralların tablosu: asistan-netlestirme.test.ts): gün ya da hafta söylenmişse kart
    for (const [gun, ...texts] of [
      [FRIDAY, "Cuma kaçta kapanıyoruz?", "22.00'de.", "Deniz'i bugün 12-20 yaz"],
      ["2026-12-21", "Önümüzdeki pazartesi, salı ve çarşamba Deniz 12-20"],
      ["2026-12-21", "Gelecek haftanın vardiyasını yazacağız", "Kim, hangi gün?", "Deniz pazartesi ve salı 12-20"],
      [FRIDAY, "Deniz cuma 12-20", `Hangi cuma?\n\n${questionLine(past)}`, "ilk cuma"],
      [FRIDAY, "Deniz cuma 12-20", "Hangi cuma, bugün mü gelecek hafta mı?", "cuma"],
    ]) {
      await confirm.cancelOp(me, (await open("vardiya_hucre_yaz", write(gun), { turns: said(...texts) })).id);
    }
    // Hatırlatıcıda geçmiş gün yazılmaz: yalnız bugünün adı belirsiz
    const rem = (ilkTarih: string) => ({ baslik: "Tabela bakımı", tur: "odeme", ilkTarih, tekrar: "none" });
    const r = await ask("hatirlatici_ekle", rem(FRIDAY), { turns: said("cuma için tabela bakımı hatırlatıcısı ekle") });
    assert.deepEqual(labels(r), ["Bugün Cuma (18 Aralık 2026)", "Gelecek hafta Cuma (25 Aralık 2026)"]);
    await confirm.cancelOp(me, (await open("hatirlatici_ekle", rem("2026-12-21"), { turns: said("pazartesi için tabela bakımı hatırlatıcısı ekle") })).id);
    // Yinelenen hatırlatıcıda gün adı tek bir günün değil: sorulmaz
    await confirm.cancelOp(me, (await open("hatirlatici_ekle", { ...rem(FRIDAY), tekrar: "weekly" }, { turns: said("cuma için tabela bakımı hatırlatıcısı ekle") })).id);
    // "Tümü"de önce gün sorulur; şube yanıtından sonra gün yeniden sorulmaz
    const both = await ask("vardiya_hucre_yaz", write(FRIDAY), { scope: ALL_BRANCHES, turns: said("Deniz cuma 12-20") });
    assert.equal(both.field, "gun");
    const then = await ask("vardiya_hucre_yaz", write(NEXT_FRIDAY), { scope: ALL_BRANCHES, turns: said("Deniz cuma 12-20", `Hangi cuma?\n\n${questionLine(both)}`, both.options[1].value) });
    assert.equal(then.field, "sube");
    const last = [...said("Deniz cuma 12-20", `Hangi cuma?\n\n${questionLine(both)}`, both.options[1].value, "Hangi şube?", "Tuzla")];
    assert.equal((await open("vardiya_hucre_yaz", { ...write(NEXT_FRIDAY), sube: "Tuzla" }, { scope: ALL_BRANCHES, turns: last })).branch, "Tuzla");
  });

  test("soru: aylık ödemenin hatırlatıcısında 'şu aydan itibaren her ay mı, yalnız bu ay mı'; kullanıcı söylediyse sorulmaz", async () => {
    const rent = (tekrar: string) => ({ baslik: "Depo kirası", tur: "kira", tutar: 12_000, ilkTarih: "2027-01-05", tekrar });
    for (const tekrar of ["none", "monthly"]) {
      const q = await ask("hatirlatici_ekle", rent(tekrar), { turns: said("5 Ocak'ta depo kirası 12.000 hatırlat") });
      assert.deepEqual([q.field, labels(q)], ["tekrar", ["Ocak 2027 ve sonraki her ay", "Yalnız Ocak 2027"]], tekrar);
      assert.match(q.message, /kendin seçme/);
    }
    for (const [tekrar, ...texts] of [
      ["monthly", "Her ayın 5'inde depo kirası 12.000 hatırlat"],
      ["none", "Tek seferlik depo kirası hatırlatıcısı, 5 Ocak 12.000"],
      ["monthly", "5 Ocak'ta depo kirası 12.000 hatırlat", "Her ay mı?", "Ocak 2027 ve sonraki her ay"],
      ["none", "5 Ocak'ta depo kirası 12.000 hatırlat", "Her ay mı?", "Yalnız Ocak 2027"],
      // Yıllık tekrar araca açıkça verilmiş: aylık soru anlamsız
      ["yearly", "5 Ocak'ta depo kirası 12.000 hatırlat"],
    ]) {
      const card = await open("hatirlatici_ekle", rent(tekrar), { turns: said(...texts) });
      await confirm.cancelOp(me, card.id);
    }
    // Adından aylık olan ödeme de sorulur; aynı sözcükle başlayan başka iş ve tek seferlik görüşme sorulmaz
    for (const [tur, baslik] of [["odeme", "SGK primi"], ["odeme", "Site aidatı"], ["fatura", "Yazılım aboneliği"]]) {
      const q = await ask("hatirlatici_ekle", { ...rent("none"), tur, baslik }, { turns: said(`5 Ocak'ta ${baslik} 12.000 hatırlat`) });
      assert.equal(q.field, "tekrar", baslik);
    }
    for (const [tur, baslik] of [["diger", "Kiracıyla görüşme"], ["diger", "Kiralık makine teslimi"]]) {
      await confirm.cancelOp(me, (await open("hatirlatici_ekle", { ...rent("none"), tur, baslik }, { turns: said(`5 Ocak'ta ${baslik} hatırlat`) })).id);
    }
    // Dönem ya da tekrar başka konuda da geçse, ödeme tek seferlik bir sözle de anlatılsa kart tekrarı gösterir; düzeltmelerde de
    await confirm.cancelOp(me, (await open("hatirlatici_ekle", rent("none"), { turns: said("Bu ay ciro ne kadar?", "310.000 ₺.", "5 Ocak'ta depo kirası 12.000 hatırlat") })).id);
    await confirm.cancelOp(me, (await open("hatirlatici_ekle", { ...rent("none"), baslik: "Depo kira depozitosu" }, { turns: said("Depo kira depozitosunu 5 Ocak'ta hatırlat") })).id);
    await confirm.cancelOp(me, (await open("hatirlatici_ekle", rent("monthly"), { turns: said("Her ayın 5'inde depo kirası 12.000 hatırlat", "Hangi şube?", "Tuzla", "Kart hazır.", "tutarı 13.000 yap", "Kart hazır.", "3 gün önce hatırlatsın") })).id);
    // Aylık olmayan iş sorulmaz (bugünkü davranış)
    await confirm.cancelOp(me, (await open("hatirlatici_ekle", { ...rent("none"), baslik: "Tabela taksiti", tur: "odeme" }, { turns: said("5 Ocak'ta tabela taksiti hatırlat") })).id);
  });

  // ------------------------------------------------ Doğrulama

  interface Case {
    setup?: () => Promise<unknown>;
    /** Her karttan önce: üç kart aynı yeri paylaşıyorsa (karaoke odası) öncekini kaldırır */
    before?: () => Promise<unknown>;
    /** 0: tutan, 1: tutmayan, 2: okunamayan (her biri ayrı kayıt) */
    input: (i: number) => Record<string, unknown>;
    /** Yazımla okuma arasında kaydı değiştirir (başka biri, tetikleyici, eşitleme) */
    tamper: () => Promise<unknown>;
    diff: RegExp;
    /** Kartın Geri al'ı var mı (yazımdan sonraki okuma düştüğünde de kalır) */
    undo: boolean;
    /** Yazımdan sonra okunamayınca Geri al da kalmaz: kimlik o okumadan gelir */
    undoNeedsRead?: boolean;
  }
  const people = ["Vera", "Yiğit", "Zuhal"];
  const refs = ["n:vera", "n:yiğit", "n:zuhal"];
  const name3 = (base: string) => [0, 1, 2].map((i) => `${base} ${["bir", "iki", "üç"][i]}`);
  const tamperShift = (ref: string, date: string) => db.update(s.shifts).set({ startMin: 660 }).where(and(eq(s.shifts.personRef, ref), eq(s.shifts.date, date)));
  /** Sitede elle çevrilmiş ve panele eşitlenmiş kalem */
  const flipSite = async (id: string, isActive: boolean) => {
    site.set(id, { ...site.get(id)!, isActive, updatedAt: new Date(Date.now() + ++posts).toISOString() });
    await snapshot([...site.values()]);
    await db.update(s.products).set({ showOnMenu: isActive }).where(eq(s.products.siteMenuId, id));
  };
  const siteSetup = (prefix: string, names: string[], isActive: boolean) => async () => {
    site.clear();
    for (const [i, n] of names.entries()) {
      site.set(`${prefix}-${i}`, siteItem(`${prefix}-${i}`, n, isActive));
      await product(n, "M", 180, { siteMenuId: `${prefix}-${i}`, siteMenuSlot: "M", showOnMenu: isActive });
    }
    await snapshot([...site.values()]);
  };

  const aylikHatirlatici = (ad: string) => db.insert(s.reminders).values(name3(ad).map((title) => ({ title, kind: "odeme" as const, amount: 900, dueDate: "2027-01-12", anchorDate: "2027-01-12", repeat: "monthly" as const })));
  const vadeliFatura = (ad: string, x: Partial<typeof s.invoices.$inferInsert> = {}) =>
    db.insert(s.invoices).values(name3(ad).map((supplier) => ({ date: "2026-12-02", supplier, invoiceNo: "T24", category: GOODS_CATEGORIES[0], amount: 600, payable: 600, unpaid: true, dueDate: "2027-01-10", ...x })));
  /** Faturası beklenen üç kasadan alım: tutar, tutar + 1, tutar + 2 */
  const kasadanAlim = (tutar: number) =>
    db.insert(s.cashOuts).values([0, 1, 2].map((i) => ({ branchId: "tuzla", date: "2026-12-04", kind: "harcama" as const, amount: tutar + i, store: "Köşe Yapı", docType: "e_arsiv" as const, createdByName: "Ali" })));
  /** Üç tedarikçi kartı ve istenirse her birine ödenmemiş bir faturasız alım */
  const cariKart = (ad: string) => db.insert(s.suppliers).values(name3(ad).map((name, i) => ({ key: `${ad}-${i}`, name, paymentTermDays: 30, paymentMethod: "havale" as const }))).returning();
  const cariAlim = async (ad: string, x: Partial<typeof s.supplierEntries.$inferInsert> = {}) =>
    db.insert(s.supplierEntries).values((await cariKart(ad)).map((k) => ({ supplierId: k.id, kind: "borc" as const, date: "2026-12-02", amount: 320, description: "alım", costMode: "fatura" as const, dueDate: "2027-01-10", createdByName: "Ali", ...x })));
  const kartNo = async (ad: string) => (await db.select().from(s.suppliers).where(eq(s.suppliers.name, name3(ad)[1])))[0].id;
  const BUGUN = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
  /** Üç hammadde, her birine faturasından gelen bir fiyat önerisi (1 lt 40 ₺ → 60 ₺) */
  const oneriler = async (ad: string, x: Partial<typeof s.ingredientPriceHolds.$inferInsert> = {}) => {
    const gun = new Date(Date.now() - 2 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
    for (const [i, name] of name3(ad).entries()) {
      const ing = await ingredient(name, { packagePrice: 40, packageSize: 1_000, isEstimate: false });
      const [f] = await db.insert(s.invoices).values({ date: gun, supplier: "Sütçü Gıda", invoiceNo: `${ad}-${i}`, category: GOODS_CATEGORIES[0], amount: 60, payable: 60, unpaid: false }).returning();
      const kalem = { productKey: `p:${ad}-${i}`, productName: name, quantity: 1, netTotal: 60 };
      await db.insert(s.parasutBillLines).values({ ...kalem, invoiceId: f.id, externalId: `${ad}-${i}`, unitPrice: 60 });
      await db.insert(s.parasutProductLinks).values({ productKey: kalem.productKey, productName: name, ingredientId: ing.id, factor: 1_000 });
      await db.insert(s.ingredientPriceHolds).values({ ...kalem, ingredientId: ing.id, invoiceId: f.id, factor: 1_000, unit: "Adet", invoiceDate: gun, supplier: "Sütçü Gıda", invoiceNo: `${ad}-${i}`, packagePrice: 60, packageSize: 1_000, prevPackagePrice: 40, prevPackageSize: 1_000, ...x });
    }
  };
  const GIDER = SEED_CATEGORIES.filter((c) => c.role === "gider");
  /** Kapalı olmayan üç geçmiş ay ve kasa raporunun üç günü */
  const AYLAR = ["2026-03", "2026-04", "2026-05"];
  const RAPORLAR = ["2026-03-10", "2026-03-11", "2026-03-12"];
  const nakitYaz = (value: unknown) => db.insert(s.integrationState).values({ key: "cashflow.plan", value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
  const sabitGider = (ad: string) => db.insert(s.fixedExpenses).values(name3(ad).map((name) => ({ name, section: "genel" as const, period: "aylik" as const, amount: 500, startMonth: "2026-01", branchId: "tuzla" })));

  const kimlik = async (ad: string, i: number) => (await db.select({ id: s.ingredients.id }).from(s.ingredients).where(eq(s.ingredients.name, name3(ad)[i])))[0].id;

  /** Kontrol listeleri (§ 2.8): adı verilen üç liste, her birinde aynı üç madde ve kaldırılmış bir dördüncüsü */
  const kontrolListesi = async (ad: string) => {
    for (const name of name3(ad)) {
      const [t] = await db.insert(s.checklistTemplates).values({ name, branchId: "tuzla", opensAt: "08:00", dueAt: "20:00", activeFrom: new Date("2026-12-01T06:00:00Z") }).returning();
      await db.insert(s.checklistItems).values(["Vitrin", "Zemin", "Kapı", "Terazi"].map((label, i) => ({ templateId: t.id, label, sortOrder: i + 1, active: label !== "Terazi" })));
    }
  };
  const listeNo = async (ad: string) => (await db.select().from(s.checklistTemplates).where(eq(s.checklistTemplates.name, name3(ad)[1])))[0].id;
  const maddeYaz = async (ad: string, label: string, set: Partial<typeof s.checklistItems.$inferInsert>) =>
    db.update(s.checklistItems).set(set).where(and(eq(s.checklistItems.templateId, await listeNo(ad)), eq(s.checklistItems.label, label)));
  const SEANSLAR = ["11:00", "11:10", "11:20"];
  const seanslar = async () => {
    await db.delete(s.karaokeSessions);
    await db.insert(s.karaokeSessions).values(SEANSLAR.map((saat) => ({ source: "panel" as const, date: FRIDAY, startsAt: new Date(`${FRIDAY}T${saat}:00+03:00`), endsAt: new Date(`${FRIDAY}T14:00:00+03:00`), customerName: "Misafir" })));
  };
  const ikinciSeans = eq(s.karaokeSessions.startsAt, new Date(`${FRIDAY}T${SEANSLAR[1]}:00+03:00`));
  const kisisel = (ad: string) => () =>
    db.insert(s.userReminders).values(name3(ad).map((title) => ({ userId: me.id, title, dueDate: "2026-12-22", dueTime: "10:00", anchorDate: "2026-12-22", anchorTime: "10:00", repeat: "monthly" as const })));
  const kisiselYaz = (ad: string, set: Partial<typeof s.userReminders.$inferInsert>) => () => db.update(s.userReminders).set(set).where(eq(s.userReminders.title, name3(ad)[1]));

  const CASES: Record<OpName, Case> = {
    urun_tukendi_yap: {
      setup: siteSetup("dogrula-t", name3("Buzlu çay"), true),
      input: (i) => ({ urun: name3("Buzlu çay")[i] }),
      tamper: () => flipSite("dogrula-t-1", true),
      diff: /^Durum: okunan Satışta, beklenen Tükendi$/,
      undo: true,
    },
    urun_satisa_ac: {
      setup: siteSetup("dogrula-s", name3("Buzlu kahve"), false),
      input: (i) => ({ urun: name3("Buzlu kahve")[i] }),
      tamper: () => flipSite("dogrula-s-1", false),
      diff: /^Durum: okunan Tükendi, beklenen Satışta$/,
      undo: true,
    },
    parasut_urun_bagla: {
      setup: async () => {
        await ingredient("Şeker Küp");
        const [inv] = await db.insert(s.invoices).values({ date: "2026-12-01", supplier: "Şekerci", category: GOODS_CATEGORIES[0], amount: 50, payable: 50, unpaid: false }).returning();
        for (const [i, n] of name3("KÜP ŞEKER").entries()) await db.insert(s.parasutBillLines).values({ invoiceId: inv.id, externalId: `dogrula-${i}`, productKey: `sekerci|kup-${i}`, productName: n, quantity: 1, unit: "Adet", unitPrice: 50, netTotal: 50 });
      },
      input: (i) => ({ urun: name3("KÜP ŞEKER")[i], hammadde: "Şeker Küp", carpan: 750, fiyatGuncellensin: false }),
      tamper: () => db.update(s.parasutProductLinks).set({ factor: 1 }).where(eq(s.parasutProductLinks.productKey, "sekerci|kup-1")),
      diff: /^Çarpan: okunan 1, beklenen 750$/,
      // Yeni bağlantının kartla geri alması yok (silme)
      undo: false,
    },
    hatirlatici_ekle: {
      input: (i) => ({ baslik: name3("Yangın tüpü")[i], tur: "odeme", tutar: 250, ilkTarih: "2027-02-10", tekrar: "none" }),
      tamper: () => db.update(s.reminders).set({ amount: 25 }).where(eq(s.reminders.title, name3("Yangın tüpü")[1])),
      diff: /^Tutar: okunan 25,00\s₺, beklenen 250,00\s₺$/,
      undo: true,
      undoNeedsRead: true,
    },
    hatirlatici_odendi: {
      setup: () => db.insert(s.reminders).values(name3("İnternet").map((title) => ({ title, kind: "fatura" as const, amount: 900, dueDate: "2026-12-20", anchorDate: "2026-12-20", repeat: "monthly" as const }))),
      input: (i) => ({ hatirlatici: name3("İnternet")[i] }),
      tamper: () => db.update(s.reminders).set({ dueDate: "2026-12-20" }).where(eq(s.reminders.title, name3("İnternet")[1])),
      diff: /^Sıradaki dönem: okunan 20\.12\.2026, beklenen 20\.01\.2027$/,
      undo: true,
    },
    fatura_odendi: {
      setup: () => db.insert(s.invoices).values(name3("Peçeteci").map((supplier) => ({ date: "2026-12-02", supplier, invoiceNo: "PC1", category: GOODS_CATEGORIES[0], amount: 600, payable: 600, unpaid: true }))),
      input: (i) => ({ tedarikci: name3("Peçeteci")[i], durum: "odendi", odemeSekli: "havale" }),
      tamper: () => db.update(s.invoices).set({ unpaid: true, paidAt: null, paidVia: null }).where(eq(s.invoices.supplier, name3("Peçeteci")[1])),
      diff: /^Fatura hâlâ ödenmemiş görünüyor$/,
      undo: true,
    },
    tedarikci_odemesi_ekle: {
      setup: () => db.insert(s.suppliers).values(name3("Bardakçı").map((name, i) => ({ name, key: `bardakci-${i}` }))),
      input: (i) => ({ tedarikci: name3("Bardakçı")[i], tutar: 300, tarih: FRIDAY, odemeSekli: "havale", dagitim: "hesapta_beklesin", aciklama: "Dekont" }),
      tamper: () => db.update(s.supplierEntries).set({ amount: 30 }).where(eq(s.supplierEntries.amount, 300)),
      diff: /^Tutar: okunan 30,00\s₺, beklenen 300,00\s₺$/,
      undo: false,
    },
    hammadde_fiyati_degistir: {
      setup: async () => {
        for (const n of name3("Badem")) await ingredient(n, { packagePrice: 40 });
      },
      input: (i) => ({ hammadde: name3("Badem")[i], paketFiyati: 48 }),
      tamper: () => db.update(s.ingredients).set({ packagePrice: 4.8 }).where(eq(s.ingredients.name, name3("Badem")[1])),
      diff: /^Paket fiyatı: okunan 4,80\s₺, beklenen 48,00\s₺$/,
      undo: true,
    },
    urun_fiyati_degistir: {
      setup: async () => {
        for (const n of name3("Salep")) await product(n, "Tek", 110);
      },
      input: (i) => ({ urun: name3("Salep")[i], yeniFiyat: 125 }),
      tamper: () => db.update(s.products).set({ price: 110 }).where(eq(s.products.name, name3("Salep")[1])),
      diff: /^Satış fiyatı: okunan 110,00\s₺, beklenen 125,00\s₺$/,
      undo: true,
    },
    kasadan_cikan_ekle: {
      setup: () => expenseCategory("Market"),
      input: (i) => ({ tur: "harcama", tutar: 71 + i, yer: "Migros", aciklama: "buz", belge: "fis", kategori: "Market", harcamalaraYaz: true }),
      tamper: () => db.delete(s.expenseEntries).where(eq(s.expenseEntries.amount, 72)),
      diff: /^Aylık harcamalar'daki gider kaydı bulunamadı$/,
      undo: false,
    },
    harcama_ekle: {
      setup: () => expenseCategory("Market"),
      input: (i) => ({ kategori: "Market", tutar: 81 + i, tarih: FRIDAY, odemeSekli: "kart", sube: "Marina", aciklama: "kâğıt" }),
      tamper: () => db.update(s.expenseEntries).set({ branchId: "tuzla" }).where(eq(s.expenseEntries.amount, 82)),
      diff: /^Şube karttakinden farklı$/,
      undo: false,
    },
    zayi_ikram_ekle: {
      setup: () => product("Brownie", "Tek", 150),
      input: (i) => ({ tur: "zayi", urun: "Brownie", miktar: 2 + i, neden: "Döküldü / kırıldı" }),
      tamper: () => db.update(s.wasteEntries).set({ qty: 30 }).where(eq(s.wasteEntries.qty, 3)),
      diff: /^Miktar: okunan 30 adet, beklenen 3 adet$/,
      undo: false,
    },
    mal_girisi_ekle: {
      setup: () => ingredient("Yulaf Sütü"),
      input: (i) => ({ hammadde: "Yulaf Sütü", miktar: 4 + i, birim: "LT", tedarikci: "Toptancı" }),
      tamper: () => db.update(s.stockEntries).set({ branchId: "marina" }).where(eq(s.stockEntries.enteredQty, 5)),
      diff: /^Şube karttakinden farklı$/,
      undo: false,
    },
    vardiya_hucre_yaz: {
      setup: async () => {
        for (const [i, n] of people.entries()) await shift(refs[i], n, "2027-01-04");
      },
      input: (i) => ({ kisi: people[i], gunler: [{ gun: "2027-01-06", metin: "10-18" }] }),
      tamper: () => tamperShift(refs[1], "2027-01-06"),
      diff: /^6 Ocak Çarşamba: okunan 11:00–18:00, beklenen 10:00–18:00$/,
      undo: true,
    },
    vardiya_hafta_yaz: {
      input: (i) => ({ kisiler: [{ kisi: people[i], gunler: [{ gun: "2027-01-08", metin: "12-20" }, { gun: "2027-01-04", metin: "" }] }] }),
      tamper: () => tamperShift(refs[1], "2027-01-08"),
      diff: /^Yiğit, 8 Ocak Cuma: okunan 11:00–20:00, beklenen 12:00–20:00$/,
      undo: true,
    },
    vardiya_hafta_kopyala: {
      input: (i) => ({ kaynakHafta: "2027-01-04", hedefHafta: addDays("2027-01-11", 7 * i) }),
      tamper: () => tamperShift(refs[1], "2027-01-18"),
      diff: /^Yiğit, 18 Ocak Pazartesi: okunan 11:00–18:00, beklenen 09:00–18:00$/,
      undo: true,
    },
    vardiya_gun_bosalt: {
      setup: async () => {
        for (const i of [0, 1, 2]) await shift(refs[0], people[0], addDays("2027-02-02", i));
      },
      input: (i) => ({ gun: addDays("2027-02-02", i) }),
      tamper: () => shift(refs[0], people[0], "2027-02-03"),
      diff: /^Vera, 3 Şubat Çarşamba: okunan 09:00–18:00, beklenen boş$/,
      undo: true,
    },
    // Personel ve reçete kartları (AS1-5)
    personel_ise_giris: {
      input: (i) => ({ kisi: name3("Kasiyer")[i], tur: "tam_zamanli", netMaas: 30_000, baslangicAyi: "2026-12" }),
      tamper: () => db.update(s.staff).set({ netSalary: 3_000 }).where(eq(s.staff.name, name3("Kasiyer")[1])),
      diff: /^Net maaş: okunan 3\.000,00\s₺, beklenen 30\.000,00\s₺$/,
      // Yeni kişinin kartla geri alması yok (silme)
      undo: false,
    },
    personel_bitis_ayi: {
      setup: () => db.insert(s.staff).values(name3("Barista").map((name, i) => ({ branchId: "tuzla", name, netSalary: 30_000, startMonth: "2026-01", sortOrder: 100 + i }))),
      input: (i) => ({ kisi: name3("Barista")[i], sonAy: "2026-12" }),
      tamper: () => db.update(s.staff).set({ endMonth: "2027-01" }).where(eq(s.staff.name, name3("Barista")[1])),
      diff: /^Son çalıştığı ay: okunan Ocak 2027, beklenen Aralık 2026$/,
      undo: true,
    },
    personel_ucret_degistir: {
      setup: () => db.insert(s.staff).values(name3("Garson").map((name, i) => ({ branchId: "tuzla", name, netSalary: 28_000, startMonth: "2026-01", sortOrder: 200 + i }))),
      input: (i) => ({ kisi: name3("Garson")[i], netMaas: 32_000, ay: "2026-12", kapsam: "bu_aydan_itibaren" }),
      // Taban (önceki aylar) değişti: o ayın tutarı tutar, çizelge kartınkinden farklı
      tamper: () => db.update(s.staff).set({ netSalary: 27_000 }).where(eq(s.staff.name, name3("Garson")[1])),
      diff: /^Ücret geçmişi karttakinden farklı$/,
      undo: true,
    },
    recete_degisikligi_oner: {
      setup: async () => {
        const cocoa = await ingredient("Reçete Kakaosu", { category: "Kuru", unit: "gr", packageDesc: "1 kg", countUnit: "KG", countGroup: "KURU" });
        for (const n of name3("Sıcak Çikolata")) {
          const p = await product(n, "Tek", 140);
          await db.insert(s.recipeItems).values({ productId: p.id, ingredientId: cocoa.id, qty: 20 });
        }
      },
      input: (i) => ({ urun: name3("Sıcak Çikolata")[i], hammadde: "Reçete Kakaosu", miktar: 25 }),
      tamper: () =>
        db.execute(sql`update recipe_change_requests set after = jsonb_set(after, '{items,0,qty}', '99') where product_id = (select id from products where name = ${name3("Sıcak Çikolata")[1]})`),
      diff: /^Önerilen miktar: okunan 99 gr, beklenen 25 gr$/,
      undo: true,
    },
    // Sayım satırı ve ay bazlı ayar (AS1-6)
    sayim_miktari: {
      // Kalem daha önce sayılmış: Geri al eski miktarı yazar (ilk sayımın kartla geri alması yok)
      setup: async () => {
        for (const n of name3("Sayım Sütü")) {
          const ing = await ingredient(n);
          await db.insert(s.stockCounts).values({ month: "2026-12", branchId: "tuzla", ingredientId: ing.id, qty: 5, factor: 1000 });
        }
      },
      input: (i) => ({ hammadde: name3("Sayım Sütü")[i], miktar: 12 }),
      tamper: () => db.execute(sql`update stock_counts set qty = 1.2 where ingredient_id = (select id from ingredients where name = ${name3("Sayım Sütü")[1]})`),
      diff: /^Aralık 2026 sayımı: okunan 1,2 LT, beklenen 12 LT$/,
      undo: true,
    },
    aylik_ayar_degistir: {
      input: (i) => ({ ayar: "fire_payi", deger: 3 + i, ay: "2026-12", kapsam: "bu_aydan_itibaren" }),
      tamper: () => db.update(s.settingVersions).set({ value: 0.05 }).where(and(eq(s.settingVersions.key, "fire"), eq(s.settingVersions.branchId, ""), eq(s.settingVersions.fromMonth, "2026-12"))),
      diff: /^Aralık 2026: okunan %5, beklenen %4$/,
      undo: true,
    },
    // Var olan hatırlatıcı, fatura ve kasadan alım (T24)
    hatirlatici_duzenle: {
      setup: () => aylikHatirlatici("Site aidatı"),
      input: (i) => ({ hatirlatici: name3("Site aidatı")[i], tutar: 950 }),
      tamper: () => db.update(s.reminders).set({ amount: 95 }).where(eq(s.reminders.title, name3("Site aidatı")[1])),
      diff: /^Tutar: okunan 95,00\s₺, beklenen 950,00\s₺$/,
      undo: true,
    },
    hatirlatici_ertele: {
      setup: () => aylikHatirlatici("Yazılım ücreti"),
      input: (i) => ({ hatirlatici: name3("Yazılım ücreti")[i], sure: "hafta" }),
      tamper: () => db.update(s.reminders).set({ dueDate: "2027-01-12" }).where(and(eq(s.reminders.title, name3("Yazılım ücreti")[1]), eq(s.reminders.repeat, "monthly"))),
      diff: /^Sıradaki gün: okunan 12\.01\.2027, beklenen 12\.02\.2027$/,
      undo: true,
    },
    hatirlatici_kapat: {
      setup: () => aylikHatirlatici("Eski abonelik"),
      input: (i) => ({ hatirlatici: name3("Eski abonelik")[i] }),
      tamper: () => db.update(s.reminders).set({ active: true }).where(eq(s.reminders.title, name3("Eski abonelik")[1])),
      diff: /^Hatırlatıcı hâlâ açık$/,
      undo: true,
    },
    sabit_giderden_hatirlatici: {
      setup: () => db.insert(s.fixedExpenses).values(name3("Güvenlik hizmeti").map((name) => ({ name, section: "genel" as const, amount: 1_000, vatRate: 0.2 }))),
      input: (i) => ({ gider: name3("Güvenlik hizmeti")[i], ilkTarih: "2027-01-12" }),
      tamper: () => db.update(s.reminders).set({ amount: 1_000 }).where(eq(s.reminders.title, name3("Güvenlik hizmeti")[1])),
      diff: /^Tutar: okunan 1\.000,00\s₺, beklenen 1\.200,00\s₺$/,
      undo: true,
    },
    fatura_vadesi_ertele: {
      setup: () => vadeliFatura("Kapakçı"),
      input: (i) => ({ tedarikci: name3("Kapakçı")[i], sure: "hafta" }),
      tamper: () => db.update(s.invoices).set({ dueDate: "2027-03-01" }).where(eq(s.invoices.supplier, name3("Kapakçı")[1])),
      diff: /^Vade: okunan 01\.03\.2027, beklenen 17\.01\.2027$/,
      undo: true,
    },
    fatura_vadesi_ayarla: {
      setup: () => vadeliFatura("Pipetçi"),
      input: (i) => ({ tedarikci: name3("Pipetçi")[i], vade: "2027-01-25" }),
      tamper: () => db.update(s.invoices).set({ dueDate: "2027-01-10" }).where(eq(s.invoices.supplier, name3("Pipetçi")[1])),
      diff: /^Vade: okunan 10\.01\.2027, beklenen 25\.01\.2027$/,
      undo: true,
    },
    fatura_kategorisi: {
      setup: () => vadeliFatura("Etiketçi"),
      input: (i) => ({ tedarikci: name3("Etiketçi")[i], kategori: GIDER[0].name }),
      tamper: () => db.update(s.invoices).set({ category: GIDER[1].key }).where(eq(s.invoices.supplier, name3("Etiketçi")[1])),
      diff: new RegExp(`^Kategori: okunan ${GIDER[1].name}, beklenen ${GIDER[0].name}$`),
      undo: true,
    },
    fatura_kontrol_edildi: {
      setup: () => vadeliFatura("Kutucu", { needsReview: true }),
      input: (i) => ({ tedarikci: name3("Kutucu")[i] }),
      tamper: () => db.update(s.invoices).set({ needsReview: true }).where(eq(s.invoices.supplier, name3("Kutucu")[1])),
      diff: /^Fatura hâlâ kontrol bekliyor$/,
      undo: true,
    },
    kasadan_alim_gidere_yaz: {
      setup: async () => {
        await expenseCategory("Market");
        await kasadanAlim(701);
      },
      input: (i) => ({ gun: "2026-12-04", tutar: 701 + i, kategori: "Market" }),
      tamper: () => db.update(s.expenseEntries).set({ amount: 70 }).where(eq(s.expenseEntries.amount, 702)),
      diff: /^Giderin tutarı: okunan 70,00\s₺, beklenen 702,00\s₺$/,
      // Geri alması gider kaydını silmek olurdu
      undo: false,
    },
    kasadan_alim_listeden_cikar: {
      setup: () => kasadanAlim(801),
      input: (i) => ({ gun: "2026-12-04", tutar: 801 + i }),
      tamper: () => db.delete(s.integrationState).where(eq(s.integrationState.key, "cashOuts.invoiceHandled")),
      diff: /^Kasadan alım hâlâ listede$/,
      undo: true,
    },
    tedarikci_borcu_ekle: {
      setup: () => cariKart("Sütçü"),
      input: (i) => ({ tedarikci: name3("Sütçü")[i], tutar: 410, alimGunu: BUGUN(), neAlindi: "peynir", gider: "faturasi_gelecek" }),
      tamper: async () => db.update(s.supplierEntries).set({ amount: 41 }).where(eq(s.supplierEntries.supplierId, await kartNo("Sütçü"))),
      diff: /^Tutar: okunan 41,00\s₺, beklenen 410,00\s₺$/,
      // Geri alması kaydı silmek olurdu
      undo: false,
    },
    faturasiz_alim_odendi: {
      setup: () => cariAlim("Yoğurtçu"),
      input: (i) => ({ tedarikci: name3("Yoğurtçu")[i] }),
      tamper: async () => db.update(s.supplierEntries).set({ amount: 32 }).where(and(eq(s.supplierEntries.supplierId, await kartNo("Yoğurtçu")), eq(s.supplierEntries.kind, "odeme"))),
      diff: /^Kayda geçecek ödeme: okunan 32,00\s₺, beklenen 320,00\s₺$/,
      undo: false,
    },
    faturasiz_alim_ertele: {
      setup: () => cariAlim("Kremacı"),
      input: (i) => ({ tedarikci: name3("Kremacı")[i], sure: "hafta" }),
      tamper: async () => db.update(s.supplierEntries).set({ dueDate: "2027-03-01" }).where(eq(s.supplierEntries.supplierId, await kartNo("Kremacı"))),
      diff: /^Vade: okunan 01\.03\.2027, beklenen 17\.01\.2027$/,
      undo: true,
    },
    faturasiz_alim_vadesi: {
      setup: () => cariAlim("Balcı"),
      input: (i) => ({ tedarikci: name3("Balcı")[i], vade: "2027-01-25" }),
      tamper: async () => db.update(s.supplierEntries).set({ dueDate: "2027-01-10" }).where(eq(s.supplierEntries.supplierId, await kartNo("Balcı"))),
      diff: /^Vade: okunan 10\.01\.2027, beklenen 25\.01\.2027$/,
      undo: true,
    },
    faturasiz_alim_bekle: {
      setup: () => cariAlim("Unlucu", { date: "2026-10-01" }),
      input: (i) => ({ tedarikci: name3("Unlucu")[i] }),
      tamper: async () => db.update(s.supplierEntries).set({ remindAfter: null }).where(eq(s.supplierEntries.supplierId, await kartNo("Unlucu"))),
      diff: /^Uyarı günü: okunan boş, beklenen \d\d\.\d\d\.\d{4}$/,
      undo: false,
    },
    aday_fatura_ayri_alim: {
      setup: async () => {
        await cariAlim("Çaycı");
        await vadeliFatura("Çaycı", { invoiceNo: "CY-7", amount: 320, payable: 320 });
      },
      input: (i) => ({ tedarikci: name3("Çaycı")[i], faturaNo: "CY-7" }),
      tamper: async () => db.update(s.supplierEntries).set({ dismissedInvoiceIds: [] }).where(eq(s.supplierEntries.supplierId, await kartNo("Çaycı"))),
      diff: /^Fatura hâlâ bu alımın adayı$/,
      // İşaret araya giren başka sekmede kalkmışsa geri alınacak bir şey de yoktur
      undo: true,
    },
    kasa_satiri_ayri_tut: {
      setup: async () => {
        await cariKart("Şekerci");
        await db.insert(s.cashOuts).values(name3("Şekerci").map((store, i) => ({ branchId: "tuzla", date: "2026-12-04", kind: "teslim" as const, amount: 901 + i, store, docType: "yok" as const, createdByName: "Ali" })));
      },
      input: (i) => ({ gun: "2026-12-04", tutar: 901 + i }),
      tamper: () => db.delete(s.integrationState).where(eq(s.integrationState.key, "cari.kasa-ayri")),
      diff: /^Tedarikçi hesabı/,
      undo: true,
    },
    urun_kapali_tut: {
      setup: siteSetup("dogrula-k", name3("Buzlu mocha"), true),
      input: (i) => ({ urun: name3("Buzlu mocha")[i] }),
      tamper: () => flipSite("dogrula-k-1", true),
      diff: /^Durum: okunan Satışta, beklenen Kapalı; satışa yalnız yönetici açar$/,
      undo: true,
    },
    zam_uyarisini_kapat: {
      setup: async () => {
        for (const ad of name3("Zamlı")) {
          const ing = await ingredient(`${ad} hammaddesi`, { packagePrice: 80, packageSize: 1_000 });
          await db.insert(s.ingredientPrices).values([40, 80].map((packagePrice, i) => ({ ingredientId: ing.id, packagePrice, packageSize: 1_000, changedBy: "Paraşüt", changedAt: new Date(Date.now() - (i ? 3 : 40) * 86_400_000) })));
          const p = await product(ad, "M", 120);
          await db.insert(s.recipeItems).values({ productId: p.id, ingredientId: ing.id, qty: 1_000 });
        }
      },
      input: (i) => ({ urun: name3("Zamlı")[i] }),
      tamper: async () => {
        const [p] = await db.select().from(s.products).where(eq(s.products.name, name3("Zamlı")[1]));
        await db.update(s.integrationState).set({ value: sql`jsonb_set(value, array[${String(p.id)}, 'cost'], '1')` }).where(eq(s.integrationState.key, "prices.ack"));
      },
      diff: /^Zam uyarısı/,
      undo: true,
    },
    urun_ac: {
      setup: () => db.insert(s.categories).values({ name: "Doğrulama içecekleri", sortOrder: 90 }).onConflictDoNothing(),
      input: (i) => ({ ad: name3("Yeni")[i], boy: "Tek", kategori: "Doğrulama içecekleri", fiyat: 140 }),
      tamper: () => db.update(s.products).set({ price: 14 }).where(eq(s.products.name, name3("Yeni")[1])),
      diff: /^Satış fiyatı: okunan 14,00\s₺, beklenen 140,00\s₺$/,
      undo: false,
    },
    hammadde_tahmini: {
      setup: async () => {
        for (const ad of name3("Kakule")) await ingredient(ad, { isEstimate: true });
      },
      input: (i) => ({ hammadde: name3("Kakule")[i], tahmini: false }),
      tamper: () => db.update(s.ingredients).set({ isEstimate: true, updatedAt: new Date() }).where(eq(s.ingredients.name, name3("Kakule")[1])),
      diff: /^Tahmini: okunan Evet, beklenen Hayır$/,
      undo: true,
    },
    hammadde_aktiflik: {
      setup: async () => {
        for (const ad of name3("Tarçın")) await ingredient(ad);
      },
      input: (i) => ({ hammadde: name3("Tarçın")[i], aktif: false }),
      tamper: () => db.update(s.ingredients).set({ active: true, updatedAt: new Date() }).where(eq(s.ingredients.name, name3("Tarçın")[1])),
      diff: /^Aktif: okunan Evet, beklenen Hayır$/,
      undo: true,
    },
    hammadde_bilgisi_duzenle: {
      setup: async () => {
        for (const ad of name3("Susam")) await ingredient(ad);
      },
      input: (i) => ({ hammadde: name3("Susam")[i], tedarikci: "Güney Baharat" }),
      tamper: () => db.update(s.ingredients).set({ supplier: "Doğu Baharat", updatedAt: new Date() }).where(eq(s.ingredients.name, name3("Susam")[1])),
      diff: /^Tedarikçi: okunan “Doğu Baharat”, beklenen “Güney Baharat”$/,
      undo: true,
    },
    hammadde_ac: {
      input: (i) => ({ ad: name3("Yulaf")[i], kategori: "Süt", birim: "ml", paketIcerigi: 1_000, paketFiyati: 90, tahmini: false, sayimda: false }),
      tamper: () => db.update(s.ingredients).set({ packagePrice: 9 }).where(eq(s.ingredients.name, name3("Yulaf")[1])),
      diff: /^Paket fiyatı: okunan 9,00\s₺, beklenen 90,00\s₺$/,
      undo: false,
    },
    fiyat_onerisini_onayla: {
      setup: () => oneriler("Kaymak"),
      input: (i) => ({ hammadde: name3("Kaymak")[i] }),
      tamper: () => db.update(s.ingredients).set({ isEstimate: true }).where(eq(s.ingredients.name, name3("Kaymak")[1])),
      diff: /^Tahmini: okunan Evet, beklenen Hayır$/,
      undo: true,
    },
    fiyat_onerisini_reddet: {
      setup: () => oneriler("Labne"),
      input: (i) => ({ hammadde: name3("Labne")[i], guncellemeKapansin: true }),
      tamper: () => db.update(s.parasutProductLinks).set({ updatePrice: true }).where(eq(s.parasutProductLinks.productKey, "p:Labne-1")),
      diff: /^Bu üründen fiyat güncellemesi/,
      undo: true,
    },
    fiyat_kararini_geri_al: {
      setup: () => oneriler("Lor", { status: "rejected", decidedByName: "Ali", decidedAt: new Date(Date.now() - 3_600_000) }),
      input: (i) => ({ hammadde: name3("Lor")[i] }),
      tamper: () => db.update(s.ingredientPriceHolds).set({ status: "superseded" }).where(eq(s.ingredientPriceHolds.productKey, "p:Lor-1")),
      diff: /^Karar/,
      undo: false,
    },
    fatura_okut: {
      setup: () => oneriler("Tulum"),
      input: (i) => ({ hammadde: name3("Tulum")[i] }),
      tamper: () => db.delete(s.invoiceReadings).where(eq(s.invoiceReadings.productKey, "p:Tulum-1")),
      diff: /^Faturanın okuması bulunamadı$/,
      undo: false,
    },
    parasut_hammadde_degil: {
      setup: async () => {
        const [f] = await db.insert(s.invoices).values({ date: "2026-12-01", supplier: "Temizlikçi", category: GOODS_CATEGORIES[0], amount: 90, payable: 90, unpaid: false }).returning();
        await db.insert(s.parasutBillLines).values(name3("Fırça").map((productName, i) => ({ invoiceId: f.id, externalId: `firca-${i}`, productKey: `p:firca-${i}`, productName, quantity: 1, netTotal: 30, unitPrice: 30 })));
      },
      input: (i) => ({ urun: name3("Fırça")[i] }),
      tamper: () => db.update(s.integrationState).set({ value: [] }).where(eq(s.integrationState.key, "parasut.productIgnore")),
      diff: /^Bekleyenler/,
      undo: true,
    },
    nakit_bakiye: {
      setup: () => nakitYaz({ balance: 5_000, balanceDate: "2026-12-01", balanceBy: "Ali", excluded: [] }),
      input: (i) => ({ tutar: 1_000 * (i + 1) }),
      tamper: () => db.update(s.integrationState).set({ value: sql`jsonb_set(value, '{balance}', '7')` }).where(eq(s.integrationState.key, "cashflow.plan")),
      diff: /^Bakiye: okunan 7,00\s₺, beklenen 2\.000,00\s₺$/,
      undo: true,
    },
    nakit_tahmin_kalemi: {
      setup: () => sabitGider("Tahminli"),
      input: (i) => ({ kalem: name3("Tahminli")[i], katilsin: false }),
      tamper: () => db.update(s.integrationState).set({ value: sql`jsonb_set(value, '{excluded}', '[]')` }).where(eq(s.integrationState.key, "cashflow.plan")),
      diff: /^Nakit planı tahmini/,
      undo: true,
    },
    hakedis_ay_kaydi: {
      setup: () => db.insert(s.commissionMonths).values(AYLAR.map((month) => ({ channel: "multinet", month, sales: 900 }))),
      input: (i) => ({ kanal: "multinet", ay: AYLAR[i], satis: 1_100 }),
      tamper: () => db.update(s.commissionMonths).set({ sales: 11 }).where(eq(s.commissionMonths.month, AYLAR[1])),
      diff: /^Hakediş kaydı/,
      undo: true,
    },
    gelir_gider_hucresi: {
      setup: () => db.insert(s.pnlEntries).values(AYLAR.map((month) => ({ month, rowKey: "manual:su", amount: 300 }))),
      input: (i) => ({ ay: AYLAR[i], satir: "su", tutar: 320 }),
      tamper: () => db.update(s.pnlEntries).set({ amount: 32 }).where(eq(s.pnlEntries.month, AYLAR[1])),
      diff: /^Gelir-gider tutarı: okunan 32,00\s₺, beklenen 320,00\s₺$/,
      undo: true,
    },
    ay_notu: {
      setup: () => db.insert(s.months).values(AYLAR.map((month) => ({ month, branchId: "tuzla", note: "eski" }))),
      input: (i) => ({ ay: AYLAR[i], aciklama: "kapalıydık" }),
      tamper: () => db.update(s.months).set({ note: "başka" }).where(eq(s.months.month, AYLAR[1])),
      diff: /^Not: okunan “başka”, beklenen “eski · kapalıydık”$/,
      undo: true,
    },
    sabit_gider_kaydet: {
      setup: () => sabitGider("Aidat"),
      input: (i) => ({ kayit: name3("Aidat")[i], tutar: 510 }),
      tamper: () => db.update(s.fixedExpenses).set({ note: "başka" }).where(eq(s.fixedExpenses.name, name3("Aidat")[1])),
      diff: /^Not: okunan “başka”/,
      undo: true,
    },
    sabit_gider_bitir: {
      setup: () => sabitGider("Abonelik"),
      input: (i) => ({ kayit: name3("Abonelik")[i], ay: "2026-12" }),
      tamper: () => db.update(s.fixedExpenses).set({ endMonth: "2027-02" }).where(eq(s.fixedExpenses.name, name3("Abonelik")[1])),
      diff: /^Sayıldığı son ay: okunan Şubat 2027, beklenen Aralık 2026$/,
      undo: true,
    },
    yatirim_kaydi: {
      setup: () => db.insert(s.investments).values(name3("Vitrin").map((name) => ({ name, amount: 700, date: "2026-10", branchId: "tuzla" }))),
      input: (i) => ({ kayit: name3("Vitrin")[i], tutar: 750 }),
      tamper: () => db.update(s.investments).set({ amount: 75 }).where(eq(s.investments.name, name3("Vitrin")[1])),
      diff: /^Yatırım/,
      undo: true,
    },
    kasa_epostasini_yeniden_gonder: {
      setup: async () => {
        await db.insert(s.cashReports).values(RAPORLAR.map((date) => ({ date, branchId: "tuzla", zNo: "1", receipts: 1, zTotal: 100, cash: 100, card: 0, openingCash: 0, countedCash: 100, submittedByName: "Ayşe", emailStatus: "failed" as const })));
        await (await import("../src/server/data/cash-reports")).saveCashSettings({ emailEnabled: true, recipients: ["kasa@ornek.test"] }, "tuzla");
      },
      input: (i) => ({ gun: RAPORLAR[i] }),
      tamper: () => db.update(s.cashReports).set({ emailStatus: "failed" }).where(eq(s.cashReports.date, RAPORLAR[1])),
      diff: /^E-posta/,
      undo: false,
    },
    kritik_stok_esigi: {
      setup: async () => {
        await db.insert(s.branchSettings).values({ branchId: "marina", grp: ASILPOS_GROUP.id, value: { switchDay: "2026-11-22" }, updatedBy: "test" }).onConflictDoNothing();
        for (const ad of name3("Vanilya")) await db.insert(s.stockThresholds).values({ branchId: "marina", ingredientId: (await ingredient(ad)).id, qty: 100 });
      },
      input: (i) => ({ hammadde: name3("Vanilya")[i], esik: 200, sube: "Marina" }),
      tamper: async () => db.update(s.stockThresholds).set({ qty: 7 }).where(eq(s.stockThresholds.ingredientId, await kimlik("Vanilya", 1))),
      diff: /^Kritik eşik/,
      undo: true,
    },
    faturanin_geldigi_sube: {
      setup: () => vadeliFatura("Bardakçı", { branchId: "tuzla" }),
      input: (i) => ({ tedarikci: name3("Bardakçı")[i], sube: "Marina" }),
      tamper: () => db.update(s.invoices).set({ branchId: null }).where(eq(s.invoices.supplier, name3("Bardakçı")[1])),
      diff: /^Faturanın şubesi/,
      undo: true,
    },
    alim_yok_isaretle: {
      setup: async () => {
        for (const ad of name3("Karanfil")) {
          const { id: ingredientId } = await ingredient(ad);
          await db.insert(s.stockCounts).values(["2026-04", "2026-05"].map((month) => ({ month, ingredientId, qty: 3, branchId: "tuzla" })));
        }
      },
      input: (i) => ({ hammadde: name3("Karanfil")[i], ay: "2026-05" }),
      tamper: async () => db.update(s.purchaseQuantities).set({ qty: 9, note: null }).where(eq(s.purchaseQuantities.ingredientId, await kimlik("Karanfil", 1))),
      diff: /^Alım yok \(0\)/,
      undo: true,
    },
    bulgu_yaz: {
      setup: () => db.insert(s.findings).values(name3("Kasa farkı").map((title) => ({ section: "Kasa", title, detail: "eski" }))),
      input: (i) => ({ bulgu: name3("Kasa farkı")[i], ayrinti: "yeni" }),
      tamper: () => db.update(s.findings).set({ detail: "başka" }).where(eq(s.findings.title, name3("Kasa farkı")[1])),
      diff: /^Ayrıntı: okunan “başka”, beklenen “yeni”$/,
      undo: true,
    },
    bulgu_cozuldu: {
      setup: () => db.insert(s.findings).values(name3("Stok farkı").map((title) => ({ section: "Stok", title }))),
      input: (i) => ({ bulgu: name3("Stok farkı")[i], cozuldu: true }),
      tamper: () => db.update(s.findings).set({ resolved: false }).where(eq(s.findings.title, name3("Stok farkı")[1])),
      diff: /^Durum/,
      undo: true,
    },
    kontrol_maddesi_yanitla: {
      setup: () => kontrolListesi("Açılış"),
      input: (i) => ({ madde: "Zemin", liste: name3("Açılış")[i], durum: "tamam" }),
      tamper: () => db.update(s.checklistAnswers).set({ note: "başka" }).where(sql`run_id = (select max(id) from checklist_runs)`),
      diff: /^Yanıt/,
      undo: true,
    },
    kontrol_listesi_ac: {
      input: (i) => ({ ad: name3("Kapanış")[i], acilis: "20:00", bitis: "23:00" }),
      tamper: () => db.update(s.checklistTemplates).set({ dueAt: "22:00" }).where(eq(s.checklistTemplates.name, name3("Kapanış")[1])),
      diff: /^Saat aralığı/,
      undo: true,
    },
    kontrol_listesi_duzenle: {
      setup: () => kontrolListesi("Bar"),
      input: (i) => ({ liste: name3("Bar")[i], bitis: "19:00" }),
      tamper: () => db.update(s.checklistTemplates).set({ dueAt: "18:00" }).where(eq(s.checklistTemplates.name, name3("Bar")[1])),
      diff: /^Saat aralığı/,
      undo: true,
    },
    kontrol_listesi_etkinlik: {
      setup: () => kontrolListesi("Depo"),
      input: (i) => ({ liste: name3("Depo")[i], etkin: false }),
      tamper: () => db.update(s.checklistTemplates).set({ active: true }).where(eq(s.checklistTemplates.name, name3("Depo")[1])),
      diff: /^Durum/,
      undo: true,
    },
    kontrol_maddesi_kaydet: {
      setup: () => kontrolListesi("Mutfak"),
      input: (i) => ({ liste: name3("Mutfak")[i], madde: "Zemin", ipucu: "Köşeler dahil" }),
      tamper: () => maddeYaz("Mutfak", "Zemin", { hint: "başka" }),
      diff: /^İpucu/,
      undo: true,
    },
    kontrol_maddesi_tasi: {
      setup: () => kontrolListesi("Teras"),
      input: (i) => ({ liste: name3("Teras")[i], madde: "Vitrin", yon: "asagi" }),
      tamper: () => maddeYaz("Teras", "Vitrin", { sortOrder: 0 }),
      diff: /^Sıra/,
      undo: true,
    },
    kontrol_maddesi_geri_ekle: {
      setup: () => kontrolListesi("Kasa önü"),
      input: (i) => ({ liste: name3("Kasa önü")[i], madde: "Terazi" }),
      tamper: () => maddeYaz("Kasa önü", "Terazi", { active: false }),
      diff: /^Madde bulunamadı$/,
      undo: false,
    },
    karaoke_sayaci_baslat: {
      before: () => db.delete(s.karaokeSessions),
      input: () => ({ sure: 60, kisi: 4 }),
      tamper: () => db.update(s.karaokeSessions).set({ extraMinutes: 15 }),
      diff: /^Süre/,
      undo: true,
    },
    karaoke_uzat: {
      setup: seanslar,
      input: (i) => ({ sure: 30, saat: SEANSLAR[i] }),
      tamper: () => db.update(s.karaokeSessions).set({ extraMinutes: 5 }).where(ikinciSeans),
      diff: /^Bitiş/,
      undo: false,
    },
    karaoke_bitir: {
      setup: seanslar,
      input: (i) => ({ saat: SEANSLAR[i] }),
      tamper: () => db.update(s.karaokeSessions).set({ endedAt: null }).where(ikinciSeans),
      diff: /^Durum/,
      undo: true,
    },
    hatirlaticim_kaydet: {
      setup: kisisel("Fırın bakımı"),
      input: (i) => ({ hatirlatici: name3("Fırın bakımı")[i], saat: "11:30" }),
      tamper: kisiselYaz("Fırın bakımı", { dueTime: "12:00" }),
      diff: /^Zaman/,
      undo: true,
    },
    hatirlaticim_tamamla: {
      setup: kisisel("Filtre değişimi"),
      input: (i) => ({ hatirlatici: name3("Filtre değişimi")[i] }),
      tamper: kisiselYaz("Filtre değişimi", { dueDate: "2027-02-22" }),
      diff: /^Zaman/,
      undo: true,
    },
    hatirlaticim_ertele: {
      setup: kisisel("Kireç temizliği"),
      input: (i) => ({ hatirlatici: name3("Kireç temizliği")[i], kadar: "gun" }),
      tamper: kisiselYaz("Kireç temizliği", { dueDate: "2026-12-25" }),
      diff: /^Zaman/,
      undo: true,
    },
    sube_gorunumu: {
      before: async () => void cerezler.set(BRANCH_COOKIE, "tuzla"),
      input: () => ({ sube: "Marina" }),
      tamper: async () => void cerezler.set(BRANCH_COOKIE, ALL_BRANCHES),
      diff: /^Şube görünümü: okunan Bütün şubeler, beklenen Marina$/,
      undo: true,
    },
    site_satislarini_yenile: {
      input: (i) => ({ aylar: [["2026-12", "2026-11", "2026-10"][i]] }),
      tamper: () => db.delete(s.integrationState).where(eq(s.integrationState.key, "site_sales:2026-11")),
      diff: /^Kasım 2026 · son okuma/i,
      undo: false,
    },
  };

  for (const name of OP_NAMES) {
    test(`doğrulama: ${name} tutar, tutmaz, okunamaz`, async () => {
      const c = CASES[name];
      await c.setup?.();
      const run = async (i: number, hook: typeof afterApply) => {
        await c.before?.();
        const card = await open(name, c.input(i));
        afterApply = hook;
        try {
          return { card, out: await confirm.confirmOp(me, card.id, undefined, retype(card)) };
        } finally {
          afterApply = null;
          readsOff = false;
        }
      };
      const stored = async (id: string) => {
        const row = await opRow(id);
        return { status: row.status, doneAt: row.doneAt, undo: row.undo, ...(row.result as { message: string; verify: OpVerify }) };
      };

      // Tutan: kart, ileti ve durum bugünküyle aynı (yanıtta ek alan yok); sonuç plana yazılır
      const good = await run(0, null);
      assert.equal(good.out.status, "done", good.out.message);
      const goodRow = await stored(good.card.id);
      assert.deepEqual(goodRow.verify, { state: "match" }, JSON.stringify(goodRow.verify));
      assert.deepEqual(Object.keys(good.out).sort(), ["message", "status", "undoUntil"]);
      assert.equal(good.out.message, goodRow.message);
      assert.doesNotMatch(good.out.message, /uyuşmuyor|doğrulan/);
      assert.equal(good.out.undoUntil !== null, c.undo, "Geri al");
      const readGood = await confirm.readOp(me, good.card.id);
      assert.deepEqual([readGood.message, readGood.current?.status, readGood.current && "verify" in readGood.current], [goodRow.message, "done", false]);

      // Tutmayan: iş yapıldı, kart farkı söyler, Geri al (varsa) yerinde
      const bad = await run(1, async () => void (await c.tamper()));
      assert.equal(bad.out.status, "done", bad.out.message);
      assert.equal(bad.out.verify, "mismatch", bad.out.message);
      const badRow = await stored(bad.card.id);
      assert.equal(badRow.status, "done");
      assert.ok(badRow.verify.state === "mismatch", JSON.stringify(badRow.verify));
      assert.equal(badRow.verify.diffs.length, 1, JSON.stringify(badRow.verify.diffs));
      assert.match(badRow.verify.diffs[0], c.diff);
      assert.match(bad.out.message, /^Yapıldı ama beklenenle uyuşmuyor: /);
      assert.ok(bad.out.message.includes(badRow.verify.diffs[0]), bad.out.message);
      assert.equal(/Geri al'a basın/.test(bad.out.message), c.undo);
      assert.equal(bad.out.undoUntil !== null, c.undo, "Geri al");
      // Sekmeden dönen ya da ikinci kez dokunulan kart da aynı sonucu gösterir
      const readBad = await confirm.readOp(me, bad.card.id);
      assert.deepEqual([readBad.message, readBad.current?.verify], [bad.out.message, "mismatch"]);
      const twice = await confirm.confirmOp(me, bad.card.id);
      assert.equal(twice.current?.verify, "mismatch");
      // İlk yanıt ulaşmadıysa fark ikinci dokunuşta da okunur; süresi geçince olmayan Geri al'a yönlendirmez
      for (const again of [twice, await confirm.cancelOp(me, bad.card.id)]) {
        assert.match(again.message, /^Bu kart zaten yapıldı/);
        assert.ok(again.message.includes(badRow.verify.diffs[0]), again.message);
        assert.equal(/Geri al'a basın/.test(again.message), c.undo);
      }
      const late = new Date(Date.now() + 2 * 3_600_000);
      for (const later of [await confirm.readOp(me, bad.card.id, late), await confirm.confirmOp(me, bad.card.id, late)]) {
        assert.ok(later.message.includes(badRow.verify.diffs[0]), later.message);
        assert.doesNotMatch(later.message, /Geri al'a basın/);
        assert.equal(/Geri alma süresi geçti/.test(later.message), c.undo);
      }
      // Kart "Geri al'a basın" dediğinde Geri al çalışır (okunan değerden eski hâle)
      if (c.undo) {
        const undone = await confirm.undoOp(me, bad.card.id);
        assert.equal(undone.status, "undone", undone.message);
      }

      // Okunamayan: yazım "düştü" sayılmaz, kart doğrulanamadığını söyler
      const blind = await run(2, () => void (readsOff = "fail"));
      assert.equal(blind.out.status, "done", blind.out.message);
      assert.equal(blind.out.verify, "unread", blind.out.message);
      const blindRow = await stored(blind.card.id);
      assert.deepEqual([blindRow.status, blindRow.verify], ["done", { state: "unread" }]);
      assert.ok(blindRow.doneAt, "yapıldı yazıldı");
      assert.equal(blind.out.message, verifiedMessage(blindRow.message, { state: "unread" }, c.undo));
      assert.match(blind.out.message, /doğrulanamadı/);
      assert.equal(blind.out.undoUntil !== null, c.undo, "Geri al");
    });
  }

  test("doğrulama: tutmayan kartın Geri al'ı eski değeri yazar; kart çıktıktan sonra değişen değerin üstüne yazmaz", async () => {
    // Kaydın kendisi yanlış yazılmış (tetikleyici): Geri al kartın gördüğü haftaya döner
    await shift("n:özge", "Özge", "2027-03-01");
    await db.execute(sql`create function test_kaydir() returns trigger language plpgsql as $$ begin new.start_min := new.start_min + 30; return new; end $$`);
    await db.execute(sql`create trigger test_kaydir before insert on shifts for each row when (new.person_ref = 'n:özge') execute function test_kaydir()`);
    const card = await open("vardiya_hucre_yaz", { kisi: "Özge", gunler: [{ gun: "2027-03-03", metin: "10-18" }] });
    const out = await confirm.confirmOp(me, card.id);
    assert.equal(out.verify, "mismatch", out.message);
    assert.match(out.message, /3 Mart Çarşamba: okunan 10:30–18:00, beklenen 10:00–18:00/);
    const undo = await confirm.undoOp(me, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.deepEqual((await db.select().from(s.shifts).where(eq(s.shifts.personRef, "n:özge"))).map((r) => r.date), ["2027-03-01"]);
    // Geri alınan planın doğrulaması kayıtta kalır ama kart artık "geri alındı"dır
    const undone = await confirm.readOp(me, card.id);
    assert.deepEqual([undone.current?.status, undone.current?.verify], ["undone", undefined]);
    await db.execute(sql`drop trigger test_kaydir on shifts`);

    // Kartın söylediği değerden (okunan 52) eski değere dönülür; kart çıktıktan sonra başkasının yazdığı ezilmez
    const ing = await ingredient("Fıstık Ezmesi", { packagePrice: 40 });
    const price = await open("hammadde_fiyati_degistir", { hammadde: "Fıstık Ezmesi", paketFiyati: 48 });
    afterApply = async () => void (await db.update(s.ingredients).set({ packagePrice: 52 }).where(eq(s.ingredients.id, ing.id)));
    const changed = await confirm.confirmOp(me, price.id);
    assert.equal(changed.verify, "mismatch");
    assert.match(changed.message, /okunan 52,00\s₺, beklenen 48,00\s₺\. Geri al'a basın/);
    const now = async () => (await db.select().from(s.ingredients).where(eq(s.ingredients.id, ing.id)))[0].packagePrice;
    assert.equal((await confirm.undoOp(me, price.id)).status, "undone");
    assert.equal(await now(), 40);
    const again = await open("hammadde_fiyati_degistir", { hammadde: "Fıstık Ezmesi", paketFiyati: 48 });
    assert.equal((await confirm.confirmOp(me, again.id)).verify, "mismatch");
    afterApply = null;
    await db.update(s.ingredients).set({ packagePrice: 55 }).where(eq(s.ingredients.id, ing.id));
    const refused = await confirm.undoOp(me, again.id);
    assert.equal(refused.status, "done");
    assert.match(refused.message, /Geri alınamadı: Fiyat bu arada yeniden değişmiş/);
    assert.equal(await now(), 55);
  });

  test("doğrulama: dünkü fişle kasadan çıkan; gider fişin gününe yazılır ve tutar", async () => {
    const photos = await import("../src/server/storage/photos");
    const drivers = await import("../src/server/storage/drivers");
    const { slipPng } = await import("./helpers/fis-gorsel");
    photos.__setPhotoDriverForTests(drivers.memoryDriver());
    try {
      const market = await expenseCategory("Market");
      // Fişin günü → giderin günü (kasanın gününden en çok 3 gün önce; daha eskisi ve tarihsiz fiş kasanın gününe)
      for (const [i, [date, expected]] of ([[FRIDAY, FRIDAY], ["2026-12-17", "2026-12-17"], ["2026-12-15", "2026-12-15"], ["2026-12-14", FRIDAY], [null, FRIDAY]] as const).entries()) {
        const tutar = 301 + i;
        const { id } = await photos.savePhoto({ kind: "fis", bytes: slipPng(["MIGROS", "SUT", "BUZ", `TOPLAM ${tutar}`]), contentType: "image/png", userId: me.id });
        const amount = (value: number | null) => ({ text: value === null ? null : String(value), value, confidence: "high" as const });
        const raw = { documentType: "purchase_receipt", readable: true, store: "MİGROS", storeTaxNo: null, date, time: null, receiptNo: null, total: amount(tutar), vatTotal: amount(null), vatLines: [], paymentMethod: "cash", items: [], itemSummary: "buz", categoryId: market.id, issues: [] };
        await db.insert(s.aiCalls).values({ feature: "fis", model: "haiku", status: "ok", userId: me.id, photoId: id, result: raw });
        const card = await open("kasadan_cikan_ekle", { tur: "harcama", tutar, yer: "Migros", belge: "fis", kategori: "Market", harcamalaraYaz: true, fisFotografi: id });
        const out = await confirm.confirmOp(me, card.id);
        assert.deepEqual([out.status, out.verify], ["done", undefined], `${date}: ${out.message}`);
        const [row] = await db.select().from(s.cashOuts).where(eq(s.cashOuts.photoId, id));
        const [gider] = await db.select().from(s.expenseEntries).where(eq(s.expenseEntries.cashOutId, row.id));
        assert.deepEqual([row.date, gider.date], [FRIDAY, expected], String(date));
      }
    } finally {
      photos.__setPhotoDriverForTests(undefined);
    }
  });

  test("doğrulama: sürerken okunan kart 'kontrol ediliyor' der, yarıda kesilirse 'doğrulanamadı' kalır; sonuç üstüne yazılır", async () => {
    await ingredient("Kaju", { packagePrice: 40 });
    const card = await open("hammadde_fiyati_degistir", { hammadde: "Kaju", paketFiyati: 48 });
    const other = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    const state = async () => (await other`select status, result from assistant_ops where id = ${card.id}`)[0] as { status: string; result: { verify?: OpVerify } | null };
    afterApply = () => void (readsOff = "hang");
    try {
      const running = confirm.confirmOp(me, card.id);
      for (let i = 0; i < 200 && (await state()).status !== "done"; i++) await new Promise((r) => setTimeout(r, 25));
      afterApply = null;
      readsOff = false;
      assert.deepEqual((await state()).result?.verify, { state: "unread", running: true });
      // Sekme yenilendi ya da yeniden dokunuldu: düz "Yapıldı" denmez
      const read = await confirm.readOp(me, card.id);
      assert.deepEqual([read.current?.status, read.current?.verify], ["done", "checking"]);
      assert.match(read.message, /Yazılan yeniden okunuyor/);
      assert.notEqual(read.current?.undoUntil, null, "Geri al yerinde");
      const twice = await confirm.confirmOp(me, card.id);
      assert.deepEqual([twice.status, twice.current?.verify], ["refused", "checking"]);
      // Doğrulama yarıda kesilseydi (süreç durdu, sonuç yazılamadı): süresi geçince "doğrulanamadı"
      const dead = await confirm.readOp(me, card.id, new Date(Date.now() + 13_000));
      assert.equal(dead.current?.verify, "unread");
      assert.match(dead.message, /doğrulanamadı/);
      // Gerçek sonuç üstüne yazılır: kart bir daha okununca "kontrol ediliyor"da kalmaz
      assert.equal((await running).verify, "unread");
      assert.deepEqual((await state()).result?.verify, { state: "unread" });
      assert.equal((await confirm.readOp(me, card.id)).current?.verify, "unread");
    } finally {
      afterApply = null;
      readsOff = false;
      await other.end();
    }
    // Sonuç yazılamazsa (bağlantı koptu) kart yine "yapıldı" gibi görünmez
    const lost = await open("hammadde_fiyati_degistir", { hammadde: "Kaju", paketFiyati: 50 });
    await db.execute(sql`create function test_yazma() returns trigger language plpgsql as $$ begin if old.status = 'done' then raise exception 'kopuk'; end if; return new; end $$`);
    await db.execute(sql`create trigger test_yazma before update on assistant_ops for each row execute function test_yazma()`);
    try {
      assert.equal((await confirm.confirmOp(me, lost.id)).status, "done");
    } finally {
      await db.execute(sql`drop trigger test_yazma on assistant_ops`);
    }
    assert.equal((await confirm.readOp(me, lost.id, new Date(Date.now() + 13_000))).current?.verify, "unread");
  });

  test("doğrulama: sürerken reddedilen ya da süren Geri al'da kart neden olmadığını, okunan değeri ve sonucu söyler", async () => {
    const { CONTRACTS } = await import("../src/server/assistant-ops/contract");
    const contract = CONTRACTS.hammadde_fiyati_degistir as unknown as { verify: (...a: unknown[]) => Promise<unknown>; run: { undo: (...a: unknown[]) => Promise<unknown> } };
    const { verify, run } = contract;
    const undo = run.undo;
    const gate = () => {
      let release = () => {};
      const wait = new Promise<void>((r) => (release = r));
      return { wait, release };
    };
    const until = async (id: string, status: string) => {
      for (let i = 0; i < 200 && (await opRow(id)).status !== status; i++) await new Promise((r) => setTimeout(r, 25));
      assert.equal((await opRow(id)).status, status);
    };
    const price = async (id: number) => (await db.select().from(s.ingredients).where(eq(s.ingredients.id, id)))[0].packagePrice;
    /** Onayı doğrulama sürerken yakalar; `finish` doğrulamayı bitirir */
    const confirmSlowly = async (name: string, read: "ok" | "fail" = "ok") => {
      const ing = await ingredient(name, { packagePrice: 40 });
      const card = await open("hammadde_fiyati_degistir", { hammadde: name, paketFiyati: 48 });
      const g = gate();
      contract.verify = async (...a) => {
        await g.wait;
        if (read === "fail") throw new Error("okuma düştü");
        return verify(...a);
      };
      const running = confirm.confirmOp(me, card.id);
      await until(card.id, "done");
      return { ing, id: card.id, finish: async () => void (g.release(), await running) };
    };
    const refusedText = "Geri alınamadı: Fiyat bu arada yeniden değişmiş; Hammaddeler ekranında bakın.";
    try {
      // Başkası araya 52 yazdı: Geri al reddedilir; doğrulama bitince kart okunan 52'yi de yazar, ikinci Geri al görülerek basılır
      const a = await confirmSlowly("Badem");
      await db.update(s.ingredients).set({ packagePrice: 52 }).where(eq(s.ingredients.id, a.ing.id));
      assert.equal((await confirm.undoOp(me, a.id)).message, refusedText);
      const waiting = await confirm.readOp(me, a.id);
      assert.equal(waiting.current?.verify, "checking");
      assert.equal(waiting.message, `${refusedText} Yazılan yeniden okunuyor, sonucu birazdan burada yazar.`);
      await a.finish();
      const seen = await confirm.readOp(me, a.id);
      assert.equal(seen.current?.verify, "mismatch");
      assert.equal(seen.message.replace(/\u00a0/g, " "), `${refusedText} Yazılan beklenenle uyuşmuyor: Paket fiyatı: okunan 52,00 ₺, beklenen 48,00 ₺. Geri al'a basın ya da ilgili ekranda bakın.`);
      assert.equal((await confirm.undoOp(me, a.id)).status, "undone");
      assert.equal(await price(a.ing.id), 40);

      // Doğrulama tuttu, değişiklik sonra geldi: neden geri alınamadığı düz "Yapıldı" altında öneksiz kalmaz; okunamadıysa o da yazar
      for (const [name, read, tail] of [["Ceviz", "ok", ""], ["Fındık", "fail", " Yazılan yeniden okunamadı, doğrulanamadı: ilgili ekranda bakın."]] as const) {
        const b = await confirmSlowly(name, read);
        await b.finish();
        await db.update(s.ingredients).set({ packagePrice: 55 }).where(eq(s.ingredients.id, b.ing.id));
        assert.equal((await confirm.undoOp(me, b.id)).message, refusedText);
        assert.equal((await confirm.readOp(me, b.id)).message, `${refusedText}${tail}`);
        assert.equal(await price(b.ing.id), 55);
      }

      // Kart farkı göstermeden ("kontrol ediliyor" ya da okunamadı) basılan Geri al ezmez: fark döner, ikinci dokunuş geri alır
      const d = await confirmSlowly("Pikan cevizi");
      await db.update(s.ingredients).set({ packagePrice: 52 }).where(eq(s.ingredients.id, d.ing.id));
      await d.finish();
      const unseen = await confirm.undoOp(me, d.id, new Date(), false);
      assert.deepEqual([unseen.status, unseen.current?.status, unseen.current?.verify, await price(d.ing.id)], ["refused", "done", "mismatch", 52]);
      assert.ok(unseen.current?.undoUntil, "Geri al açık kalır");
      assert.equal(unseen.message.replace(/\u00a0/g, " "), "Henüz geri alınmadı. Yazılan beklenenle uyuşmuyor: Paket fiyatı: okunan 52,00 ₺, beklenen 48,00 ₺. Geri al'a basın ya da ilgili ekranda bakın.");
      assert.equal((await confirm.undoOp(me, d.id, new Date(), true)).status, "undone");
      assert.equal(await price(d.ing.id), 40);
      // Tutan ve okunamayan kartta farkı görmek gerekmez
      for (const read of ["ok", "fail"] as const) {
        const e = await confirmSlowly(`Antep fıstığı ${read}`, read);
        await e.finish();
        assert.equal((await confirm.undoOp(me, e.id, new Date(), false)).status, "undone");
      }

      // Geri alma sürerken okunan kart "birazdan" deyip kalmaz: durumu "geri alınıyor"dur, bitince sonucu okunur
      const c = await confirmSlowly("Susam");
      const u = gate();
      run.undo = async (...x) => {
        await u.wait;
        return undo.apply(run, x);
      };
      const undoing = confirm.undoOp(me, c.id);
      await until(c.id, "undoing");
      for (const r of [await confirm.readOp(me, c.id), (await c.finish(), await confirm.readOp(me, c.id))]) {
        assert.deepEqual([r.message, r.current], ["Geri alınıyor; sonucu birazdan burada yazar.", { status: "undoing", undoUntil: null }]);
      }
      // Yanıtı gelmeyen Geri al'a yeniden dokununca kart gerçek durumu alır: sürüyor, sonra geri alındı; değer bir kez yazılır
      const second = await confirm.undoOp(me, c.id);
      assert.deepEqual([second.status, second.message, second.current?.status], ["refused", "Geri alınıyor; sonucu birazdan burada yazar.", "undoing"]);
      u.release();
      const result = await undoing;
      assert.equal(result.status, "undone");
      await db.update(s.ingredients).set({ packagePrice: 61 }).where(eq(s.ingredients.id, c.ing.id));
      const third = await confirm.undoOp(me, c.id);
      assert.deepEqual([third.status, third.message, third.current], ["refused", result.message, { status: "undone", undoUntil: null }]);
      assert.equal(await price(c.ing.id), 61);
      await db.update(s.ingredients).set({ packagePrice: 40 }).where(eq(s.ingredients.id, c.ing.id));
      // Süresi geçen Geri al: kart yapılmış kalır; başkasının kartı yokmuş gibi
      const f = await confirmSlowly("Kestane");
      await f.finish();
      const late = await confirm.undoOp(me, f.id, new Date(Date.now() + 2 * 3_600_000));
      assert.deepEqual([late.status, late.current?.status, await price(f.ing.id)], ["refused", "done", 48]);
      assert.match(late.message, /^Bu işlem kartla geri alınamaz/);
      const other = await confirm.undoOp({ ...me, id: me.id + 999 }, f.id);
      assert.deepEqual([other.status, other.current], ["refused", undefined]);
      const end = await confirm.readOp(me, c.id);
      assert.deepEqual([end.message, end.current?.status], [result.message, "undone"]);
      assert.equal(await price(c.ing.id), 40);
    } finally {
      contract.verify = verify;
      run.undo = undo;
    }
  });

  test("doğrulama: yanıtı gelmeyen okuma sonsuza dek beklenmez (en çok 8 sn); yazım yapıldı kalır", async () => {
    await ingredient("Antep Fıstığı", { packagePrice: 40 });
    const card = await open("hammadde_fiyati_degistir", { hammadde: "Antep Fıstığı", paketFiyati: 48 });
    afterApply = () => void (readsOff = "hang");
    const t0 = process.hrtime.bigint();
    const out = await confirm.confirmOp(me, card.id);
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    afterApply = null;
    readsOff = false;
    assert.deepEqual([out.status, out.verify], ["done", "unread"], out.message);
    assert.ok(ms > 7000 && ms < 12_000, `${ms} ms`);
    assert.equal((await opRow(card.id)).status, "done");
    assert.equal((await confirm.undoOp(me, card.id)).status, "undone");
  });
});
