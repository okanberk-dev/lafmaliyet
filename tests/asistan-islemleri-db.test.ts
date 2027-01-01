// Panel asistanının işlemleri gerçek Postgres'te (docs/ASISTAN-ISLEMLER.md): plan → onay → tek kullanım (ikinci onay
// hiçbir şey yazmaz), süre dolması, başka kullanıcının planı, bayat değer, model girdisinin ve planın yeniden
// ayrıştırılması, personel reddi, vazgeç, geri al, işlem geçmişinde "asistan aracılığıyla" (via = 'asistan') ve her
// uyarlayıcının gerçek eylemle uçtan uca çalışması (Tükendi / satışa aç sitenin sahte ucuyla). Claude'a istek gitmez;
// oturum ve next/cache taklit edilir.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır (ör. postgres://postgres:postgres@localhost:5432/lm_asistan). Test o
// sunucuda kendi geçici veritabanını (lm_asistan_islem_<pid>) açar, migration'ları uygular, sonunda siler.
// Çalıştırma: ASISTAN_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/lm_asistan npx tsx --test tests/asistan-islemleri-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import type { OpCard } from "../src/lib/assistant/ops";
import type { OpName } from "../src/lib/assistant/op-specs";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import { businessDate } from "../src/lib/cash-report";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { addDays, todayTR } from "../src/lib/reminders";
import type { SiteMenuItem } from "../src/lib/site-menu/schema";
import { weekStart } from "../src/lib/vardiya";
import { isPanelAssistantVia } from "../src/lib/activity-via";
import * as s from "../src/server/db/schema";
import { ikiOnayli } from "./helpers/asistan-onay";
import { retype } from "./helpers/cift-onay";
import { dalCapabilities } from "./helpers/dal-stub";
import { GOODS_CATEGORIES } from "./helpers/fatura-kategorileri";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_islem_${process.pid}`;
const SITE = "http://site.test";

type Who = { id: number; name: string; role: "admin" | "staff" };

describe("asistanın işlemleri: veritabanında", { skip: !SERVER_URL && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: import("../src/server/db").DB;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  const users: Record<"ali" | "veli" | "ayse", Who> = {
    ali: { id: 0, name: "Ali Yönetici", role: "admin" },
    veli: { id: 0, name: "Veli Yönetici", role: "admin" },
    ayse: { id: 0, name: "Ayşe", role: "staff" },
  };
  /** Oturumdaki kişi (eylemlerin requireAdmin'i bunu döner) */
  let me: Who = users.ali;
  const realFetch = globalThis.fetch;

  // ------------------------------------------------ Sitenin sahte ucu (Tükendi / satışa aç)
  const site = new Map<string, SiteMenuItem>();
  let posts = 0;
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
    return json(200, { item });
  }

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "asistan-islemleri-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      KARAOKE_SYNC_SECRET: "asistan-islem-testi-site-anahtari-0123456789",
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
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  beforeEach(() => {
    me = users.ali;
  });

  // ------------------------------------------------ yardımcılar

  const open = (name: OpName, input: unknown, opts: { who?: Who; scope?: string; now?: Date } = {}): Promise<OpCard> =>
    plan.planOp(opts.who ?? users.ali, name, input, { scope: opts.scope ?? "tuzla", now: opts.now });
  const ok = async (name: OpName, input: unknown, opts: { scope?: string } = {}) => {
    const card = await open(name, input, opts);
    // Yüksek riskli kartta çift onay: tutar yeniden yazılır (öteki kartlarda boş)
    const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
    assert.equal(out.status, "done", out.message);
    return { card, out };
  };
  const opRow = async (id: string) => (await db.select().from(s.assistantOps).where(eq(s.assistantOps.id, id)))[0];
  const logs = () => db.select().from(s.activityLog).orderBy(s.activityLog.id);
  let ingredientSeq = 0;
  async function ingredient(name: string, packagePrice = 100, extra: Partial<typeof s.ingredients.$inferInsert> = {}) {
    const [r] = await db
      .insert(s.ingredients)
      .values({ name: `${name}`, category: "Süt", packageDesc: "1 L", packagePrice, packageSize: 1000, unit: "ml", sortOrder: ++ingredientSeq, ...extra })
      .returning();
    return r;
  }
  async function product(name: string, size: "M" | "L" | "Tek", price: number, extra: Partial<typeof s.products.$inferInsert> = {}) {
    const [c] = await db.insert(s.categories).values({ name: "Kahveler" }).onConflictDoNothing().returning();
    const cat = c ?? (await db.select().from(s.categories).where(eq(s.categories.name, "Kahveler")))[0];
    const [p] = await db.insert(s.products).values({ categoryId: cat.id, name, size, price, ...extra }).returning();
    return p;
  }
  async function expenseCategory(name = "Temizlik") {
    const [c] = await db.insert(s.expenseCategories).values({ name, section: "genel" }).onConflictDoNothing().returning();
    return c ?? (await db.select().from(s.expenseCategories).where(eq(s.expenseCategories.name, name)))[0];
  }

  /** Ekrandan yapılan iş: satırları işlem geçmişinden silinir (son test yalnız asistanın satırlarına bakar) */
  async function byHand<T extends { ok: boolean }>(run: () => Promise<T>) {
    const last = (await logs()).at(-1)?.id ?? 0;
    const r = await run();
    assert.equal(r.ok, true, JSON.stringify(r));
    await db.delete(s.activityLog).where(gt(s.activityLog.id, last));
  }
  /** Kendi kartı olan tedarikçi: faturaları, hesabındaki ödemeleri ve "fatura ödendi" kartı */
  async function supplier(name: string) {
    const { saveSupplierPayment } = await import("../src/server/actions/cari");
    const [{ id: cardId }] = await db.insert(s.suppliers).values({ name, key: name.toLowerCase() }).returning();
    const invoice = async (id: number) => (await db.select().from(s.invoices).where(eq(s.invoices.id, id)))[0];
    return {
      invoice,
      bill: async (invoiceNo: string, payable: number) =>
        (await db.insert(s.invoices).values({ date: addDays(todayTR(), -2), supplier: name, invoiceNo, category: GOODS_CATEGORIES[0], amount: payable, payable, unpaid: true }).returning())[0].id,
      /** `id`: var olan ödeme düzenlenir; `to`: para bu faturaya sayılır (yoksa hesapta bekler) */
      pay: (amount: number, x: { id?: number; back?: number; method?: "elden" | "havale"; to?: number } = {}) =>
        byHand(() =>
          saveSupplierPayment({
            target: { cardId },
            id: x.id ?? null,
            date: addDays(todayTR(), -(x.back ?? 5)),
            amount,
            method: x.method ?? "elden",
            cashOut: null,
            allocation: x.to ? { mode: "manual", lines: [{ kind: "invoice", id: x.to, amount }] } : { mode: "none", lines: [] },
            note: null,
            photoId: null,
          }),
        ),
      paymentId: async () => (await db.select().from(s.supplierEntries).where(eq(s.supplierEntries.supplierId, cardId)))[0].id,
      card: (faturaNo: string, extra: Record<string, unknown> = {}) => open("fatura_odendi", { tedarikci: name, faturaNo, durum: "odendi", odemeSekli: "havale", ...extra }),
      /** Kart açıldığı gibi duruyor: ödenmemiş, hesaptan sayılan `allocated` */
      untouched: async (id: number, allocated = 0) => {
        const now = await invoice(id);
        assert.deepEqual([now.unpaid, now.paidAt, now.paidVia, now.allocated ?? 0], [true, null, null, allocated]);
      },
    };
  }

  // ------------------------------------------------ Onayın kuralları

  test("plan kartı yazmaz; onay bir kez yazar (ikinci onay hiçbir şey yazmaz); işlem geçmişi 'asistan aracılığıyla'; geri al bir kez", async () => {
    const ing = await ingredient("Süt Tam Yağlı", 40);
    const card = await open("hammadde_fiyati_degistir", { hammadde: "süt tam yağlı", paketFiyati: 48, not: "Faturadaki yeni fiyat" });
    assert.equal(card.subject, "Süt Tam Yağlı");
    assert.deepEqual(card.lines[0], { label: "Paket fiyatı", from: "40,00 ₺", to: "48,00 ₺" });
    assert.equal(card.note, "Faturadaki yeni fiyat");
    assert.equal(card.undoable, true);
    // Para etkisi (kuru çalıştırma, AS1-1): paket fiyatının farkı
    assert.deepEqual(card.money, [{ label: "Paket fiyatı", delta: 8 }]);
    assert.ok(Date.parse(card.expiresAt) - Date.now() > 9 * 60_000);
    // Kart açıldı: hiçbir şey değişmedi, işlem geçmişi boş
    assert.equal((await db.select().from(s.ingredients).where(eq(s.ingredients.id, ing.id)))[0].packagePrice, 40);
    assert.equal((await logs()).length, 0);
    assert.equal((await opRow(card.id)).status, "pending");

    const first = await confirm.confirmOp(users.ali, card.id);
    assert.equal(first.status, "done", first.message);
    assert.ok(first.undoUntil);
    assert.equal((await db.select().from(s.ingredients).where(eq(s.ingredients.id, ing.id)))[0].packagePrice, 48);
    const afterFirst = await logs();
    assert.equal(afterFirst.length, 1);
    assert.equal(afterFirst[0].via, "asistan:iki-onay");
    assert.equal(afterFirst[0].userId, users.ali.id);
    assert.match(afterFirst[0].action, /Hammadde fiyatı/);
    const history = await db.select().from(s.ingredientPrices).where(eq(s.ingredientPrices.ingredientId, ing.id));

    // İkinci dokunuş: hiçbir şey yazılmaz
    const second = await confirm.confirmOp(users.ali, card.id);
    assert.equal(second.status, "refused");
    assert.match(second.message, /zaten yapıldı/);
    assert.equal((await logs()).length, 1);
    assert.equal((await db.select().from(s.ingredientPrices).where(eq(s.ingredientPrices.ingredientId, ing.id))).length, history.length);
    // Aynı anda iki onay: biri yazar
    const ing2 = await ingredient("Krema", 70);
    const c2 = await open("hammadde_fiyati_degistir", { hammadde: "Krema", paketFiyati: 75 });
    const both = await Promise.all([confirm.confirmOp(users.ali, c2.id), confirm.confirmOp(users.ali, c2.id)]);
    assert.deepEqual(both.map((b) => b.status).sort(), ["done", "refused"]);
    assert.equal((await db.select().from(s.ingredientPrices).where(eq(s.ingredientPrices.ingredientId, ing2.id))).length, 1);

    // Geri al: eski fiyat, bir kez
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.equal((await db.select().from(s.ingredients).where(eq(s.ingredients.id, ing.id)))[0].packagePrice, 40);
    assert.equal((await confirm.undoOp(users.ali, card.id)).status, "refused");
    assert.equal((await opRow(card.id)).status, "undone");
    // Bütün kayıtlar asistan aracılığıyla ve onaylayan yöneticinin adına
    for (const l of await logs()) {
      assert.ok(isPanelAssistantVia(l.via), `${l.action}: ${l.via}`);
      assert.equal(l.userName, users.ali.name);
    }
  });

  test("süresi dolan kart hiçbir şey yazmaz; başka kullanıcının kartı onaylanamaz; personel reddedilir; vazgeç", async () => {
    const ing = await ingredient("Kakao", 300);
    const old = await open("hammadde_fiyati_degistir", { hammadde: "Kakao", paketFiyati: 320 }, { now: new Date(Date.now() - 11 * 60_000) });
    const expired = await confirm.confirmOp(users.ali, old.id);
    assert.equal(expired.status, "expired");
    assert.equal((await opRow(old.id)).status, "expired");
    assert.equal((await db.select().from(s.ingredients).where(eq(s.ingredients.id, ing.id)))[0].packagePrice, 300);

    const card = await open("hammadde_fiyati_degistir", { hammadde: "Kakao", paketFiyati: 330 });
    // Başka yönetici: kart yokmuş gibi, plan beklemede kalır
    me = users.veli;
    const other = await confirm.confirmOp(users.veli, card.id);
    assert.equal(other.status, "refused");
    assert.match(other.message, /bulunamadı/);
    assert.equal((await opRow(card.id)).status, "pending");
    // Personel: ne kart açar ne onaylar
    me = users.ayse;
    const staff = await confirm.confirmOp(users.ayse, card.id);
    assert.equal(staff.status, "refused");
    assert.match(staff.message, /yalnız yönetici/);
    await assert.rejects(open("hammadde_fiyati_degistir", { hammadde: "Kakao", paketFiyati: 1 }, { who: users.ayse }), ToolInputError);
    assert.equal((await opRow(card.id)).status, "pending");
    assert.equal((await confirm.cancelOp(users.veli, card.id)).status, "refused");
    // Sahibi vazgeçer: kapanır, onaylanamaz
    me = users.ali;
    assert.equal((await confirm.cancelOp(users.ali, card.id)).status, "cancelled");
    assert.equal((await confirm.confirmOp(users.ali, card.id)).status, "refused");
    assert.equal((await db.select().from(s.ingredients).where(eq(s.ingredients.id, ing.id)))[0].packagePrice, 300);
    // Bozuk kimlik sorguya gitmez
    assert.equal((await confirm.confirmOp(users.ali, "'; drop table users; --")).status, "refused");
  });

  test("bayat değer: önizlemeden sonra değişen değerle hiçbir şey yazılmaz", async () => {
    const ing = await ingredient("Şeker", 50);
    const card = await open("hammadde_fiyati_degistir", { hammadde: "Şeker", paketFiyati: 55 });
    await db.update(s.ingredients).set({ packagePrice: 52 }).where(eq(s.ingredients.id, ing.id));
    const out = await confirm.confirmOp(users.ali, card.id);
    assert.equal(out.status, "failed");
    assert.match(out.message, /Değer değişti, yeniden bakın/);
    assert.equal((await db.select().from(s.ingredients).where(eq(s.ingredients.id, ing.id)))[0].packagePrice, 52);
    assert.equal((await opRow(card.id)).status, "failed");
  });

  test("model girdisi ve plan onayda zod ile yeniden ayrıştırılır: veritabanında bozulan plan eyleme gitmez", async () => {
    const ing = await ingredient("Vanilya Şurubu", 200);
    const a = await open("hammadde_fiyati_degistir", { hammadde: "Vanilya Şurubu", paketFiyati: 210 });
    await db.update(s.assistantOps).set({ input: { hammadde: "Vanilya Şurubu", paketFiyati: -5, silinsin: true } }).where(eq(s.assistantOps.id, a.id));
    const outA = await confirm.confirmOp(users.ali, a.id);
    assert.equal(outA.status, "failed");
    assert.match(outA.message, /verisi geçersiz/);
    const b = await open("hammadde_fiyati_degistir", { hammadde: "Vanilya Şurubu", paketFiyati: 210 });
    const row = await opRow(b.id);
    const preview = row.preview as { args: Record<string, unknown> };
    await db
      .update(s.assistantOps)
      .set({ preview: { ...preview, args: { ...preview.args, ingredientId: "1 or 1=1" } } })
      .where(eq(s.assistantOps.id, b.id));
    assert.equal((await confirm.confirmOp(users.ali, b.id)).status, "failed");
    // Modelin uydurduğu alan ham hâliyle de kart açmaz
    await assert.rejects(open("hammadde_fiyati_degistir", { hammadde: "Vanilya Şurubu", paketFiyati: 210, ingredientId: 1 }), /Girdi geçersiz/);
    assert.equal((await db.select().from(s.ingredients).where(eq(s.ingredients.id, ing.id)))[0].packagePrice, 200);
  });

  // ------------------------------------------------ Uyarlayıcılar

  test("Tükendi / satışa aç: sitenin sahte ucuyla; kart M ve L'yi gösterir; geri al", async () => {
    site.set("ice-latte", { id: "ice-latte", name: "Ice Latte", categoryKey: "soguk", categoryLabel: "Soğuk", priceMinor: 18_000, priceMinorL: 21_000, isActive: true, sortOrder: 0, updatedAt: new Date(Date.now() - 3_600_000).toISOString() });
    await product("Ice Latte", "M", 180, { siteMenuId: "ice-latte", siteMenuSlot: "M" });
    await product("Ice Latte", "L", 210, { siteMenuId: "ice-latte", siteMenuSlot: "L" });
    await product("Filtre Kahve", "M", 120);
    const value = { now: new Date().toISOString(), at: new Date().toISOString(), items: [...site.values()] };
    await db.insert(s.integrationState).values({ key: "menu_site_items", value }).onConflictDoUpdate({ target: s.integrationState.key, set: { value } });
    // Siteye bağlı olmayan ürün: kart açılmaz, yol gösterilir
    await assert.rejects(open("urun_tukendi_yap", { urun: "Filtre Kahve" }), /Site menüsü/);
    await assert.rejects(open("urun_satisa_ac", { urun: "Ice Latte" }), /zaten satışta/);
    const { card } = await ok("urun_tukendi_yap", { urun: "ice latte" });
    assert.deepEqual(card.effects, ["site", "asilpos"]);
    assert.ok(card.lines.some((l) => l.label === "Boylar" && l.to === "M, L"));
    assert.equal(site.get("ice-latte")!.isActive, false);
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.equal(site.get("ice-latte")!.isActive, true);
    const [l] = (await logs()).filter((x) => /Tükendi|satışa/i.test(x.action));
    assert.ok(l, "işlem geçmişinde Tükendi satırı");
    assert.equal(l.via, "asistan:bir-onay");
  });

  test("Paraşüt ürünü → hammadde: yeni bağlantı (geri alma rehber), var olanı değiştirme ve geri al", async () => {
    const ing = await ingredient("Süt Laktozsuz", 45);
    const [inv] = await db.insert(s.invoices).values({ date: "2026-11-10", supplier: "Sütaş", category: GOODS_CATEGORIES[0], amount: 450, payable: 450, unpaid: false }).returning();
    await db.insert(s.parasutBillLines).values({ invoiceId: inv.id, externalId: "bl-1", productKey: "sutas|laktozsuz sut 1 lt", productName: "LAKTOZSUZ SÜT 1 LT", quantity: 10, unit: "Adet", unitPrice: 45, netTotal: 450 });
    const { card } = await ok("parasut_urun_bagla", { urun: "Laktozsuz Süt 1 LT", hammadde: "Süt Laktozsuz", carpan: 1000, fiyatGuncellensin: false });
    assert.equal(card.undoable, false);
    assert.match(card.undo, /silmedir/);
    const [link] = await db.select().from(s.parasutProductLinks).where(eq(s.parasutProductLinks.productKey, "sutas|laktozsuz sut 1 lt"));
    assert.equal(link.ingredientId, ing.id);
    assert.equal(link.factor, 1000);
    await assert.rejects(open("parasut_urun_bagla", { urun: "LAKTOZSUZ SÜT 1 LT", hammadde: "Süt Laktozsuz", carpan: 1000, fiyatGuncellensin: false }), /değişiklik yok/);
    const change = await ok("parasut_urun_bagla", { urun: "LAKTOZSUZ SÜT 1 LT", hammadde: "Süt Laktozsuz", carpan: 500, fiyatGuncellensin: false });
    assert.equal(change.card.undoable, true);
    assert.equal((await db.select().from(s.parasutProductLinks))[0].factor, 500);
    assert.equal((await confirm.undoOp(users.ali, change.card.id)).status, "undone");
    assert.equal((await db.select().from(s.parasutProductLinks))[0].factor, 1000);
  });

  test("hatırlatıcı ekle (şube açık), geri al kapatır (silmez) ve kendi işlem geçmişi satırını yazar", async () => {
    const due = addDays(todayTR(), 10);
    const { card } = await ok("hatirlatici_ekle", { baslik: "Kira Tuzla", tur: "kira", tutar: 25000, ilkTarih: due, tekrar: "monthly", sube: "Tuzla" });
    assert.equal(card.branch, "Tuzla");
    const [r] = await db.select().from(s.reminders).where(eq(s.reminders.title, "Kira Tuzla"));
    assert.equal(r.branchId, "tuzla");
    assert.equal(r.amount, 25000);
    assert.equal(r.active, true);
    assert.equal((await confirm.undoOp(users.ali, card.id)).status, "undone");
    const [after_] = await db.select().from(s.reminders).where(eq(s.reminders.id, r.id));
    assert.equal(after_.active, false);
    const own = (await logs()).find((l) => l.action === "Asistan: hatırlatıcı kapatıldı");
    assert.ok(own, "geri almanın işlem geçmişi satırı");
    assert.equal(own.via, "asistan");
    // İşletme geneli
    const g = await ok("hatirlatici_ekle", { baslik: "Muhasebe", tur: "odeme", ilkTarih: due, tekrar: "none", sube: "işletme geneli" });
    assert.equal(g.card.branch, "İşletme geneli");
    assert.equal((await db.select().from(s.reminders).where(eq(s.reminders.title, "Muhasebe")))[0].branchId, null);
  });

  test("hatırlatıcı ödendi: tek dönem ilerler; geri al eski hâline döndürür; tek seferlik kapanır", async () => {
    const due = addDays(todayTR(), 3);
    await db.insert(s.reminders).values([
      { title: "Elektrik Faturası", kind: "fatura", amount: 1800, dueDate: due, anchorDate: due, repeat: "monthly" },
      { title: "Tabela Taksiti", kind: "odeme", amount: 5000, dueDate: due, anchorDate: due, repeat: "none" },
    ]);
    const { card } = await ok("hatirlatici_odendi", { hatirlatici: "elektrik faturası" });
    assert.ok(card.lines.some((l) => l.label === "Kapanan dönem"));
    const [r] = await db.select().from(s.reminders).where(eq(s.reminders.title, "Elektrik Faturası"));
    assert.ok(r.dueDate > due, "sıradaki döneme geçti");
    assert.ok(r.lastDoneAt);
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    const [back] = await db.select().from(s.reminders).where(eq(s.reminders.title, "Elektrik Faturası"));
    assert.equal(back.dueDate, due);
    assert.equal(back.lastDoneAt, null);
    await ok("hatirlatici_odendi", { hatirlatici: "Tabela Taksiti" });
    assert.equal((await db.select().from(s.reminders).where(eq(s.reminders.title, "Tabela Taksiti")))[0].active, false);
    // Kapalı hatırlatıcı aday değildir
    await assert.rejects(open("hatirlatici_odendi", { hatirlatici: "Tabela Taksiti" }), /bulunamadı/);
  });

  test("fatura ödendi: birden çok aday sorulur; tek fatura ödendi, geri al eski durumu yazar", async () => {
    const mk = (no: string, payable: number) =>
      db.insert(s.invoices).values({ date: "2026-11-05", supplier: "Kahveci Ltd", invoiceNo: no, category: GOODS_CATEGORIES[0], amount: payable, payable, unpaid: true }).returning();
    const [a] = await mk("KAH2026001", 1200);
    await mk("KAH2026002", 800);
    await assert.rejects(open("fatura_odendi", { tedarikci: "kahveci ltd", durum: "odendi" }), /2 ödenmemiş faturası var/);
    const { card } = await ok("fatura_odendi", { tedarikci: "Kahveci Ltd", faturaNo: "KAH2026001", durum: "odendi", odemeSekli: "havale" });
    assert.ok(card.lines.some((l) => l.label === "Durum" && l.from === "Ödenmedi" && l.to === "Ödendi"));
    // Para etkisi: faturanın kalanı (Ödemeler'in toplamıyla aynı kural)
    assert.deepEqual(card.money, [{ label: "Ödenmemiş faturalar", delta: -1200 }]);
    const [paid] = await db.select().from(s.invoices).where(eq(s.invoices.id, a.id));
    assert.equal(paid.unpaid, false);
    assert.equal(paid.paidAt, businessDate()); // asistanın "bugün"ü iş günü (05:00 kuralı): gece yarısından sonra takvim günü değil
    assert.equal(paid.paidVia, "havale");
    assert.equal((await confirm.undoOp(users.ali, card.id)).status, "undone");
    assert.equal((await db.select().from(s.invoices).where(eq(s.invoices.id, a.id)))[0].unpaid, true);
    // Kısmen ödenmiş fatura: para etkisi Ödenecek değil kalan (Paraşüt'ün gösterdiği kalan 400 ₺)
    await db.insert(s.invoices).values({ date: "2026-11-06", supplier: "Kısmi Gıda", invoiceNo: "KSM1", category: GOODS_CATEGORIES[0], amount: 1000, payable: 1000, outstanding: 400, unpaid: true });
    const part = await open("fatura_odendi", { tedarikci: "Kısmi Gıda", durum: "odendi" });
    assert.deepEqual(part.money, [{ label: "Ödenmemiş faturalar", delta: -400 }]);
    // Ödeme talebi parayı değiştirmez
    assert.deepEqual((await open("fatura_odendi", { tedarikci: "Kısmi Gıda", durum: "odeme_talep_edildi" })).money, []);
    // İleri tarih reddedilir
    await assert.rejects(open("fatura_odendi", { tedarikci: "Kahveci Ltd", faturaNo: "KAH2026002", durum: "odendi", odemeGunu: addDays(todayTR(), 3) }), /ileri/);
  });

  test("fatura ödendi: hesaptaki para faturayı kapatınca kart ödemenin gününü ve şeklini gösterir; geri al çalışır", async () => {
    const { saveSupplierPayment } = await import("../src/server/actions/cari");
    const [sutcu] = await db.insert(s.suppliers).values({ name: "Sütçü", key: "sutcu" }).returning();
    const payDay = addDays(todayTR(), -5);
    const pay = await saveSupplierPayment({ target: { cardId: sutcu.id }, id: null, date: payDay, amount: 1000, method: "elden", cashOut: null, allocation: { mode: "none", lines: [] }, note: null, photoId: null });
    assert.equal(pay.ok, true, JSON.stringify(pay));
    // Hazırlığın ödemesi ekrandan girilmiş gibi: işlem geçmişi testi yalnız asistanın satırlarına bakar
    await db.delete(s.activityLog).where(and(eq(s.activityLog.action, "Cari ödeme eklendi"), isNull(s.activityLog.via)));
    const [inv] = await db.insert(s.invoices).values({ date: addDays(todayTR(), -2), supplier: "Sütçü", invoiceNo: "SUT1", category: GOODS_CATEGORIES[0], amount: 400, payable: 400, unpaid: true }).returning();
    const card = await open("fatura_odendi", { tedarikci: "Sütçü", durum: "odendi", odemeSekli: "havale" });
    // Kart: hesaptan sayılan tutar, gün ve şekil ödemenin kendisinden; kartın bugünü ve havale gösterilmez
    assert.ok(card.lines.some((l) => l.label === "Hesaptan sayılacak" && /^400,00\s₺ \(faturanın tamamı\)$/.test(l.to)), JSON.stringify(card.lines));
    assert.ok(card.lines.some((l) => l.label === "Ödeme günü ve şekli" && l.to.includes("Nakit")), JSON.stringify(card.lines));
    assert.equal(card.lines.some((l) => l.label === "Ödeme günü" || l.label === "Ödeme şekli"), false);
    // Çift onay (AS1-5): tutar yeniden yazılmadan ya da yanlış yazılınca hiçbir şey değişmez, kart beklemede kalır
    assert.deepEqual(card.confirmAmounts, [{ label: "Faturanın tutarı", amount: 400 }]);
    for (const typed of [[], ["40"], ["400,01"]]) {
      const no = await confirm.confirmOp(users.ali, card.id, undefined, typed);
      assert.equal(no.status, "refused", no.message);
      assert.match(no.message, /yeniden yazın/);
    }
    assert.equal((await opRow(card.id)).status, "pending");
    assert.equal((await db.select().from(s.invoices).where(eq(s.invoices.id, inv.id)))[0].unpaid, true);
    const out = await confirm.confirmOp(users.ali, card.id, undefined, ["400"]);
    assert.equal(out.status, "done", out.message);
    assert.match(out.message, /hesaptaki ödemeyle kapandı/);
    assert.ok(out.undoUntil);
    const [paid] = await db.select().from(s.invoices).where(eq(s.invoices.id, inv.id));
    assert.equal(paid.unpaid, false);
    assert.equal(paid.paidAt, payDay);
    assert.equal(paid.paidByLedger, true);
    // Geri al: dağıtım silinir, para hesaba döner, fatura yeniden ödenmemiş
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    const [back] = await db.select().from(s.invoices).where(eq(s.invoices.id, inv.id));
    assert.equal(back.unpaid, true);
    assert.equal(back.allocated, 0);
    // Kısmen: hesapta 1000 ₺ var, 1500 ₺'lik faturada 1000 ₺ sayılır, kalanı kartın günü ve şekliyle
    await db.insert(s.invoices).values({ date: addDays(todayTR(), -1), supplier: "Sütçü", invoiceNo: "SUT2", category: GOODS_CATEGORIES[0], amount: 1500, payable: 1500, unpaid: true });
    const part = await open("fatura_odendi", { tedarikci: "Sütçü", faturaNo: "SUT2", durum: "odendi", odemeSekli: "havale" });
    assert.ok(part.lines.some((l) => l.label === "Hesaptan sayılacak" && /^1\.000,00\s₺ \(kalan 500,00\s₺/.test(l.to)), JSON.stringify(part.lines));
    assert.ok(part.lines.some((l) => l.label === "Ödeme şekli" && l.to === "Havale / EFT"));
    await confirm.cancelOp(users.ali, part.id);
    // "Ayrıca ödendi": hesaptaki para sayılmaz, kartın günü ve şekli yazılır
    const sep = await open("fatura_odendi", { tedarikci: "Sütçü", faturaNo: "SUT1", durum: "odendi", odemeSekli: "kart", ayricaOdendi: true });
    assert.equal(sep.lines.some((l) => l.label === "Hesaptan sayılacak"), false);
    await confirm.cancelOp(users.ali, sep.id);
  });

  const ACCOUNT_CHANGED = "Değer değişti, yeniden bakın: Tedarikçinin hesabından bu faturaya sayılacak ödeme bu arada değişti; kartı yeniden isteyin. Hiçbir şey yazılmadı.";
  const INVOICE_CHANGED = "Değer değişti, yeniden bakın: Faturanın tutarı, kalanı ya da ödeme durumu bu arada değişti; Faturalar ekranında bakın. Hiçbir şey yazılmadı.";

  test("fatura ödendi: kart açıkken hesaptaki para başka faturaya sayılınca onay durur; yeniden istenen kart hesabın yeni hâlini gösterir", async () => {
    const { setInvoicePayment } = await import("../src/server/actions/invoices");
    const x = await supplier("Peynirci");
    const [a, b, c] = [await x.bill("PEY1", 400), await x.bill("PEY2", 400), await x.bill("PEY3", 400)];
    await x.pay(400);
    // Aynı 400 ₺'yi gösteren iki kart (iki ayrı yanıtta); para ekrandan üçüncü faturaya sayılır
    const cards = [await x.card("PEY1"), await x.card("PEY2")];
    for (const card of cards) assert.ok(card.lines.some((l) => l.label === "Hesaptan sayılacak"), JSON.stringify(card.lines));
    await byHand(() => setInvoicePayment([c], { status: "paid", date: todayTR() }, { onlyOpen: true }));
    assert.equal((await x.invoice(c)).paidByLedger, true);
    const out = await confirm.confirmOp(users.ali, cards[0].id, undefined, retype(cards[0]));
    assert.deepEqual([out.status, out.message, out.undoUntil ?? null], ["failed", ACCOUNT_CHANGED, null]);
    assert.equal((await opRow(cards[0].id)).status, "failed");
    await x.untouched(a);
    const again = await x.card("PEY1");
    assert.equal(again.lines.some((l) => l.label === "Hesaptan sayılacak"), false);
    assert.equal((await confirm.confirmOp(users.ali, again.id, undefined, retype(again))).status, "done");
    assert.equal((await x.invoice(a)).paidVia, "havale");
    assert.equal((await confirm.confirmOp(users.ali, cards[1].id, undefined, retype(cards[1]))).message, ACCOUNT_CHANGED);
    await x.untouched(b);
  });

  test("fatura ödendi: aynı ödemeye dayanan iki karttan ilki onaylanınca ikincisi yazmaz", async () => {
    const x = await supplier("Yumurtacı");
    const [a, b] = [await x.bill("YUM1", 400), await x.bill("YUM2", 400)];
    await x.pay(400);
    const cards = [await x.card("YUM1"), await x.card("YUM2")];
    assert.equal((await confirm.confirmOp(users.ali, cards[0].id, undefined, retype(cards[0]))).status, "done");
    assert.equal((await x.invoice(a)).paidByLedger, true);
    const second = await confirm.confirmOp(users.ali, cards[1].id, undefined, retype(cards[1]));
    assert.deepEqual([second.status, second.message], ["failed", ACCOUNT_CHANGED]);
    await x.untouched(b);
  });

  // Kartın gösterdiği tahminin her parçası tek başına değişir (faturanın dört ödeme alanı aynı kalır)
  const changes: { name: string; what: string; payable: number; credit: number | null; change: (x: Awaited<ReturnType<typeof supplier>>, invoiceId: number) => Promise<unknown>; allocated?: number }[] = [
    { name: "Zeytinci", what: "boş hesaba ödeme girildi", payable: 400, credit: null, change: (x) => x.pay(400) },
    { name: "Baharatçı", what: "sayılacak tutar azaldı", payable: 1500, credit: 1000, change: async (x) => x.pay(800, { id: await x.paymentId() }) },
    // Faturaya doğrudan sayılan ikinci ödeme: hesaptaki 1.000 ₺ aynı, ama artık faturanın tamamını kapatır
    { name: "Kuruyemişçi", what: "aynı tutar artık faturanın tamamı", payable: 1500, credit: 1000, change: (x, id) => x.pay(500, { to: id }), allocated: 500 },
    { name: "Turşucu", what: "ödemenin günü değişti", payable: 400, credit: 400, change: async (x) => x.pay(400, { id: await x.paymentId(), back: 4 }) },
    { name: "Reçelci", what: "ödemenin şekli değişti", payable: 400, credit: 400, change: async (x) => x.pay(400, { id: await x.paymentId(), method: "havale" }) },
  ];
  for (const { name, what, payable, credit, change, allocated } of changes)
    test(`fatura ödendi: kart açıkken ${what}: onay durur, fatura ödenmemiş kalır`, async () => {
      const x = await supplier(name);
      const id = await x.bill("HES1", payable);
      if (credit !== null) await x.pay(credit);
      const card = await x.card("HES1");
      await change(x, id);
      const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
      assert.deepEqual([out.status, out.message], ["failed", ACCOUNT_CHANGED]);
      await x.untouched(id, allocated);
    });

  test("fatura: kart açıkken Ödenecek eşitlemeyle değişince ödendi, ayrıca ödendi ve ödeme talebi kartları yazmaz", async () => {
    const x = await supplier("Ambarcı");
    for (const [no, extra] of [["AMR1", {}], ["AMR2", { ayricaOdendi: true }], ["AMR3", { durum: "odeme_talep_edildi" }]] as const) {
      const id = await x.bill(no, 400);
      const card = await x.card(no, extra);
      await db.update(s.invoices).set({ amount: 450, payable: 450 }).where(eq(s.invoices.id, id));
      const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
      assert.deepEqual([out.status, out.message], ["failed", INVOICE_CHANGED], no);
      await x.untouched(id);
      assert.equal((await x.invoice(id)).paymentRequestedAt, null);
    }
  });

  test("fatura ödendi: kart açıkken faturanın kalanı değişince (kısmi ödeme girildi, silindi, eşitleme) onay durur, ayrıca ödendi kartı da", async () => {
    const { deleteSupplierEntry } = await import("../src/server/actions/cari");
    const x = await supplier("Çırakçı");
    for (const [no, extra] of [["CIR1", {}], ["CIR2", { ayricaOdendi: true }]] as const) {
      const id = await x.bill(no, 1000);
      const stops = async (card: Awaited<ReturnType<typeof x.card>>, allocated: number) => {
        const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
        assert.deepEqual([out.status, out.message], ["failed", INVOICE_CHANGED], no);
        await x.untouched(id, allocated);
      };
      // Kartın "Ödenmemiş faturalar" satırı −1.000 ₺ derken faturaya doğrudan 600 ₺ sayılır; sonraki kart −400 ₺ derken o ödeme silinir
      const full = await x.card(no, extra);
      await x.pay(600, { to: id });
      await stops(full, 600);
      const rest = await x.card(no, extra);
      assert.deepEqual(rest.money?.map((k) => k.delta), [-400]);
      await byHand(async () => deleteSupplierEntry({ id: await x.paymentId() }));
      await stops(rest, 0);
    }
    // Takipte olmayan faturada Paraşüt'ün kalanı
    const id = await x.bill("CIR3", 1000);
    await db.update(s.invoices).set({ outstanding: 100 }).where(eq(s.invoices.id, id));
    const card = await x.card("CIR3");
    await db.update(s.invoices).set({ outstanding: 1000 }).where(eq(s.invoices.id, id));
    assert.equal((await confirm.confirmOp(users.ali, card.id, undefined, retype(card))).message, INVOICE_CHANGED);
  });

  test("fatura ödendi: hesaptaki aynı paraya dayanan iki kart aynı anda onaylanınca yalnız biri yazar; öbürünün faturası ödenmemiş kalır", async () => {
    const x = await supplier("Limoncu");
    const ids = [await x.bill("LIM1", 400), await x.bill("LIM2", 400)];
    await x.pay(400);
    const cards = [await x.card("LIM1"), await x.card("LIM2")];
    const [{ card: cardId }] = await db.select({ card: s.supplierEntries.supplierId }).from(s.supplierEntries).where(eq(s.supplierEntries.id, await x.paymentId()));
    // Yarış rastlantıya bırakılmaz: tedarikçinin satırı kilitliyken ikisi de bayatlık denetimini geçip kilitte bekler
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    const kilit = postgres(url.href, { max: 2, prepare: false, onnotice: () => {} });
    let birak!: () => void;
    const kapi = new Promise<void>((r) => (birak = r));
    let kilitlendi!: () => void;
    const kilitli = new Promise<void>((r) => (kilitlendi = r));
    const tutan = kilit.begin(async (tx) => {
      await tx`select id from suppliers where id = ${cardId} for update`;
      kilitlendi();
      await kapi;
    });
    try {
      // Onaylar satır kilitlenmeden başlarsa biri kilidi önce alıp biter, ikincisi hiç beklemez
      await Promise.race([kilitli, tutan]);
      const onaylar = cards.map((c) => confirm.confirmOp(users.ali, c.id, undefined, retype(c)));
      for (const son = Date.now() + 15_000; ; await new Promise((r) => setTimeout(r, 20))) {
        const [{ n }] = await kilit<{ n: number }[]>`select count(*)::int n from pg_stat_activity where datname = ${DB_NAME} and wait_event_type = 'Lock'`;
        if (n >= 2) break;
        assert.ok(Date.now() < son, "iki onay da kilide gelmedi");
      }
      birak();
      const outs = await Promise.all(onaylar);
      assert.deepEqual(outs.map((o) => o.status).sort(), ["done", "failed"], JSON.stringify(outs));
      const kalan = outs.findIndex((o) => o.status === "failed");
      assert.equal(outs[kalan].message, "Tedarikçinin hesabından bu faturaya sayılacak ödeme bu arada değişti; kartı yeniden isteyin.");
      await x.untouched(ids[kalan]);
      assert.equal((await x.invoice(ids[1 - kalan])).paidByLedger, true);
    } finally {
      birak();
      await tutan.catch(() => {});
      await kilit.end();
    }
  });

  test("ödendi yazımı kartın beklediği hesap parasını bulamazsa hiçbir şey yazmaz: hesap boş, para eksik, para beklenmiyordu", async () => {
    const { setInvoicePayment } = await import("../src/server/actions/invoices");
    const { cardsWithCredit } = await import("../src/server/cari/settle");
    const x = await supplier("Portakalcı");
    const id = await x.bill("POR1", 400);
    const yaz = (hesaptan?: number) => setInvoicePayment([id], { status: "paid", date: todayTR(), via: "havale" }, { onlyOpen: true, hesaptan });
    const durur = async (hesaptan: number, ne: string) => {
      const r = await yaz(hesaptan);
      assert.deepEqual([r.ok, r.ok ? "" : r.error], [false, "Tedarikçinin hesabından bu faturaya sayılacak ödeme bu arada değişti; kartı yeniden isteyin."], ne);
      await x.untouched(id);
      assert.equal((await db.select().from(s.supplierAllocations).where(eq(s.supplierAllocations.invoiceId, id))).length, 0, ne);
    };
    // Öteki testlerin hesaplarda bıraktığı para: hiçbir kartın hesabında para olmayan hâl
    await db.delete(s.supplierAllocations);
    await db.delete(s.supplierEntries);
    assert.equal((await cardsWithCredit()).size, 0);
    await durur(400, "hiçbir hesapta para yok");
    await (await supplier("Greyfurtçu")).pay(400);
    await durur(400, "para başka tedarikçinin hesabında");
    await x.pay(300);
    await durur(400, "hesapta 300 ₺ var");
    await durur(0, "kart hesabı boş gösteriyordu");
    await byHand(() => yaz(300));
    assert.deepEqual([(await x.invoice(id)).unpaid, (await x.invoice(id)).allocated], [false, 300]);
  });

  test("fatura ödendi: hesabı boş gösteren kartın yazımı hesapta para bulursa durur", async () => {
    const { APPLIERS } = await import("../src/server/assistant-ops/apply");
    const x = await supplier("Greyfurt Bahçesi");
    const id = await x.bill("GRE1", 400);
    await x.pay(400);
    // Bayatlık denetiminden sonra girilen ödeme: kart boş hesapla hazırlanmıştı (credit: null)
    const args = { invoiceId: id, status: "paid", date: todayTR(), via: "havale", separately: false };
    const once = { unpaid: true, paidAt: null, paidVia: null, paymentRequestedAt: null };
    const yaz = (before: object) => (APPLIERS.fatura_odendi.apply as (a: unknown, b: unknown, c: unknown) => Promise<{ ok: boolean; error?: string }>)(args, before, { dil: "tr" });
    const r = await yaz({ ...once, credit: null });
    assert.deepEqual([r.ok, r.error], [false, "Tedarikçinin hesabından bu faturaya sayılacak ödeme bu arada değişti; kartı yeniden isteyin."]);
    await x.untouched(id);
    // Eski kart (tahmini taşımaz) önceki gibi yazar
    await byHand(() => yaz(once));
    assert.equal((await x.invoice(id)).paidByLedger, true);
  });

  test("fatura ödendi: Paraşüt'ün kalanı Ödenecek'ten büyükse kart hesaptan en çok Ödenecek kadar sayar ve onaylanır", async () => {
    for (const [ad, hesapta, kapatir] of [["Limoni", 1500, true], ["Bergamotçu", 600, false]] as const) {
      const x = await supplier(ad);
      await x.pay(hesapta);
      // Ödemeden sonra gruba giren fatura: tabanı boş, eşitleme Paraşüt'ün kalanını Ödenecek'ten büyük yazmış
      const id = await x.bill("BER1", 1000);
      await db.update(s.invoices).set({ outstanding: 1200 }).where(eq(s.invoices.id, id));
      const card = await x.card("BER1");
      const satir = card.lines.find((l) => l.label === "Hesaptan sayılacak")?.to ?? "";
      assert.match(satir, kapatir ? /^1\.000,00\s₺ \(/ : /^600,00\s₺ \(kalan 400,00\s₺ /, ad);
      const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
      assert.equal(out.status, "done", out.message);
      const son = await x.invoice(id);
      assert.deepEqual([son.unpaid, son.allocated, son.paidByLedger], [false, kapatir ? 1000 : 600, kapatir], ad);
    }
  });

  test("fatura ödendi: kısmen ödenmiş faturada kartın 'kalan'ı kalan borçtan çıkar, Ödenecek'ten değil", async () => {
    const x = await supplier("Elmacı");
    const id = await x.bill("ELM1", 1500);
    await x.pay(500, { to: id });
    await x.pay(300);
    const card = await x.card("ELM1");
    const satir = card.lines.find((l) => l.label === "Hesaptan sayılacak");
    assert.match(satir?.to ?? "", /^300,00\s₺ \(kalan 700,00\s₺ /);
    assert.deepEqual(card.money?.map((k) => k.delta), [-1000]);
    await confirm.cancelOp(users.ali, card.id);
  });

  test("fatura: ödeme talebi kartı kalanı göstermez; kısmi ödeme onu bayatlatmaz", async () => {
    const x = await supplier("Tartıcı");
    const id = await x.bill("TAR1", 1000);
    const card = await x.card("TAR1", { durum: "odeme_talep_edildi" });
    await x.pay(600, { to: id });
    const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
    assert.equal(out.status, "done", out.message);
  });

  test("fatura ödendi: kart açıkken fatura ekrandan ödendi ya da talep edildi işaretlenince, ya da silinince onay durur", async () => {
    const { setInvoicePayment } = await import("../src/server/actions/invoices");
    const x = await supplier("Tepsici");
    const today = todayTR();
    const elsewhere: [string, (id: number) => Promise<unknown>, string][] = [
      ["TEP1", (id) => byHand(() => setInvoicePayment([id], { status: "paid", date: today }, { onlyOpen: true })), INVOICE_CHANGED],
      ["TEP2", (id) => byHand(() => setInvoicePayment([id], { status: "requested", date: today }, { onlyOpen: true })), INVOICE_CHANGED],
      ["TEP3", (id) => db.delete(s.invoices).where(eq(s.invoices.id, id)), "Değer değişti, yeniden bakın: Fatura bulunamadı; silinmiş olabilir. Hiçbir şey yazılmadı."],
    ];
    for (const [no, change, message] of elsewhere) {
      const id = await x.bill(no, 400);
      const card = await x.card(no);
      await change(id);
      const before = await x.invoice(id);
      const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
      assert.deepEqual([out.status, out.message], ["failed", message], no);
      assert.deepEqual(await x.invoice(id), before, no);
    }
  });

  test("fatura: hesaba dayanmayan kart hesap değişince bayatlamaz (ayrıca ödendi, ödeme talebi, başka tedarikçinin hesabı)", async () => {
    const [x, other] = [await supplier("Şurupçu"), await supplier("Bardakçı")];
    const [apart, asked, own] = [await x.bill("SUR1", 400), await x.bill("SUR2", 400), await x.bill("SUR3", 400)];
    await x.pay(400);
    const cards = [await x.card("SUR1", { ayricaOdendi: true }), await x.card("SUR2", { durum: "odeme_talep_edildi" }), await x.card("SUR3")];
    await other.pay(400);
    // Kendi hesabının parasını sayan kart: başka hesaptaki ödeme onu durdurmaz
    assert.equal((await confirm.confirmOp(users.ali, cards[2].id, undefined, retype(cards[2]))).status, "done");
    assert.equal((await x.invoice(own)).paidByLedger, true);
    // Hesaptaki 400 ₺ az önce SUR3'e sayıldı, şimdi 300 ₺ bekliyor: ötekiler hesaba dayanmıyordu
    await x.pay(300);
    for (const card of cards.slice(0, 2)) {
      const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
      assert.equal(out.status, "done", out.message);
    }
    assert.deepEqual([(await x.invoice(apart)).paidVia, (await x.invoice(apart)).allocated ?? 0], ["havale", 0]);
    assert.ok((await x.invoice(asked)).paymentRequestedAt);
  });

  test("fatura ödendi: tahmini ve Ödenecek'i saklamayan eski kart bugünkü gibi onaylanır, geri al çalışır", async () => {
    const x = await supplier("Çaycı");
    const id = await x.bill("CAY1", 400);
    const card = await x.card("CAY1");
    await db
      .update(s.assistantOps)
      .set({ preview: sql`${s.assistantOps.preview} #- '{before,credit}' #- '{before,payable}' #- '{before,open}'` })
      .where(eq(s.assistantOps.id, card.id));
    assert.deepEqual(Object.keys(((await opRow(card.id)).preview as { before: object }).before).sort(), ["paidAt", "paidVia", "paymentRequestedAt", "unpaid"]);
    await x.pay(400);
    await db.update(s.invoices).set({ amount: 450, payable: 450 }).where(eq(s.invoices.id, id));
    const out = await confirm.confirmOp(users.ali, card.id, undefined, retype(card));
    assert.equal(out.status, "done", out.message);
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    await x.untouched(id);
  });

  test("tedarikçiye ödeme: kartı olan tedarikçiye, otomatik dağıtımla; kartı olmayana rehber", async () => {
    const [card0] = await db.insert(s.suppliers).values({ name: "Ambalajcı", key: "ambalajci" }).returning();
    await db.insert(s.invoices).values({ date: "2026-11-01", supplier: "Ambalajcı", invoiceNo: "AMB1", category: GOODS_CATEGORIES[2], amount: 500, payable: 500, unpaid: true });
    await assert.rejects(open("tedarikci_odemesi_ekle", { tedarikci: "Kartsız Firma", tutar: 100, tarih: todayTR(), odemeSekli: "havale", dagitim: "otomatik" }), /tedarikçi kartı yok/);
    const { card, out } = await ok("tedarikci_odemesi_ekle", { tedarikci: "ambalajcı", tutar: 300, tarih: todayTR(), odemeSekli: "havale", dagitim: "otomatik", aciklama: "Dekont 42" });
    assert.equal(card.undoable, false);
    assert.match(out.message, /Ödeme kaydedildi/);
    const entries = await db.select().from(s.supplierEntries).where(and(eq(s.supplierEntries.supplierId, card0.id), eq(s.supplierEntries.kind, "odeme")));
    assert.equal(entries.length, 1);
    assert.equal(entries[0].amount, 300);
    // Aynı gün aynı tutar: kartta uyarı
    const again = await open("tedarikci_odemesi_ekle", { tedarikci: "Ambalajcı", tutar: 300, tarih: todayTR(), odemeSekli: "havale", dagitim: "hesapta_beklesin" });
    assert.match(again.warnings.join(" "), /aynı tutarda/);
  });

  test("ürün fiyatı: siteye bağlı değil → eski kasa rozeti; boy sorulur; geri al eski fiyatı yazar", async () => {
    const m = await product("Mocha", "M", 110);
    await product("Mocha", "L", 130);
    await assert.rejects(open("urun_fiyati_degistir", { urun: "Mocha", yeniFiyat: 120 }), /hangi boy/);
    const { card } = await ok("urun_fiyati_degistir", { urun: "mocha", boy: "M", yeniFiyat: 120 });
    assert.deepEqual(card.effects, ["modpos"]);
    assert.equal((await db.select().from(s.products).where(eq(s.products.id, m.id)))[0].price, 120);
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.equal((await db.select().from(s.products).where(eq(s.products.id, m.id)))[0].price, 110);
  });

  test("ürün fiyatı: kart şube fiyatını bilir; açık ekranın şubesi kendi fiyatlıysa en başta uyarır, planlı satırı söyler", async () => {
    const item: SiteMenuItem = { id: "sube-latte", name: "Şube Latte", categoryKey: "sicak", categoryLabel: "Sıcak", priceMinor: 19_000, priceMinorL: 22_000, isActive: true, sortOrder: 0, updatedAt: new Date(Date.now() - 3_600_000).toISOString() };
    await product("Şube Latte", "M", 190, { siteMenuId: item.id, siteMenuSlot: "M" });
    await product("Şube Latte", "L", 220, { siteMenuId: item.id, siteMenuSlot: "L" });
    const items = { now: new Date().toISOString(), at: new Date().toISOString(), items: [item] };
    await db.insert(s.integrationState).values({ key: "menu_site_items", value: items }).onConflictDoUpdate({ target: s.integrationState.key, set: { value: items } });
    // Marina'nın kendi fiyatı: M 205 ₺ (dünden beri), L tabanı izler; yarın 05:00'ten M 210 ₺ planlı
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const future = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const rows = [
      { id: item.id, branch: "marina", priceMinor: 20_500, priceMinorL: 0, effectiveFrom: past, createdAt: past },
      { id: item.id, branch: "marina", priceMinor: 21_000, priceMinorL: 0, effectiveFrom: future, createdAt: past },
    ];
    const prices = { now: new Date().toISOString(), at: new Date().toISOString(), rows };
    await db.insert(s.integrationState).values({ key: "menu_site_branch_prices", value: prices }).onConflictDoUpdate({ target: s.integrationState.key, set: { value: prices } });
    try {
      // Açık ekran Marina: kart tabanı değiştirir, Marina'nın fiyatı değişmez (en başta söylenir)
      const m = await open("urun_fiyati_degistir", { urun: "Şube Latte", boy: "M", yeniFiyat: 195 }, { scope: "marina" });
      assert.match(m.warnings[0], /Açık ekranda Marina seçili ve Marina'nın kendi fiyatı var \(205,00\s₺\): bu kart Marina'da fiyatı değiştirmez/);
      assert.match(m.branch ?? "", /Taban fiyat \(Marina hariç/);
      assert.ok(m.lines.some((l) => l.label === "Marina'da" && /^205,00\s₺$/.test(l.from ?? "") && /değişmez/.test(l.to)), JSON.stringify(m.lines));
      assert.match(m.warnings.join(" "), /Marina'da .*210,00\s₺ planlı \(şube fiyatı\)/);
      // Açık ekran Tuzla: uyarı sonda, yine söylenir
      const t = await open("urun_fiyati_degistir", { urun: "Şube Latte", boy: "M", yeniFiyat: 195 }, { scope: "tuzla" });
      // Para etkisi: adet başına fiyat farkı (reçetesiz üründe net kâr satırı yok)
      assert.deepEqual(t.money, [{ label: "Satış fiyatı (adet başına)", delta: 5 }]);
      assert.doesNotMatch(t.warnings[0], /Açık ekranda/);
      assert.match(t.warnings.join(" "), /Marina kendi fiyatıyla kalır/);
      // L tabanı izliyor: Marina'da da değişir, şube satırı yok
      const l = await open("urun_fiyati_degistir", { urun: "Şube Latte", boy: "L", yeniFiyat: 230 }, { scope: "marina" });
      assert.equal(l.branch, "Bütün şubeler (menü ortak)");
      assert.ok(!l.lines.some((x) => x.label === "Marina'da"));
      assert.doesNotMatch(l.warnings.join(" "), /Açık ekranda/);
    } finally {
      await db.delete(s.integrationState).where(eq(s.integrationState.key, "menu_site_branch_prices"));
    }
  });

  test("kasadan çıkan: 'Tümü'de şube sorulur; bugünün kasasına yazılır; raporu girilmiş güne rehber", async () => {
    const cat = await expenseCategory("Market");
    await assert.rejects(open("kasadan_cikan_ekle", { tur: "harcama", tutar: 85, belge: "fis", harcamalaraYaz: false }, { scope: ALL_BRANCHES }), /hangi şube/);
    const { card } = await ok("kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 85.5, yer: "Migros", aciklama: "süt", belge: "fis", kategori: "Market", harcamalaraYaz: true }, { scope: ALL_BRANCHES });
    assert.equal(card.branch, "Tuzla");
    const rows = await db.select().from(s.cashOuts);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].branchId, "tuzla");
    assert.equal(rows[0].date, businessDate());
    assert.equal(rows[0].amount, 85.5);
    assert.equal((await db.select().from(s.expenseEntries).where(eq(s.expenseEntries.categoryId, cat.id))).length, 1);
    // Marina'nın raporu girilmiş: kart açılmaz, ekran gösterilir
    await db.insert(s.cashReports).values({ date: businessDate(), branchId: "marina", zTotal: 1000, cash: 500, card: 500, submittedByName: "Ayşe" });
    await assert.rejects(open("kasadan_cikan_ekle", { sube: "Marina", tur: "teslim", tutar: 100, belge: "yok", harcamalaraYaz: false }), /raporu girilmiş/);
  });

  test("harcama: işletme geneli ve şube; tarih ileri olamaz", async () => {
    await expenseCategory("Kırtasiye");
    const a = await ok("harcama_ekle", { kategori: "kırtasiye", tutar: 240, tarih: todayTR(), odemeSekli: "kart", sube: "işletme geneli" });
    assert.equal(a.card.branch, "İşletme geneli");
    const b = await ok("harcama_ekle", { kategori: "Kırtasiye", tutar: 60, tarih: todayTR(), sube: "Marina" });
    assert.equal(b.card.branch, "Marina");
    const rows = await db.select().from(s.expenseEntries).orderBy(s.expenseEntries.id);
    const mine = rows.filter((r) => r.amount === 240 || r.amount === 60);
    assert.deepEqual(
      mine.map((r) => [r.amount, r.branchId]),
      [
        [240, null],
        [60, "marina"],
      ],
    );
    await assert.rejects(open("harcama_ekle", { kategori: "Kırtasiye", tutar: 10, tarih: addDays(todayTR(), 2) }), /ileri/);
  });

  test("fiş fotoğrafı: okunan fişten kasadan çıkan ve harcama; fotoğraf onayda bağlanır, başkasınınki ve bağlı olan eklenemez", async () => {
    const photos = await import("../src/server/storage/photos");
    const drivers = await import("../src/server/storage/drivers");
    const receipt = await import("../src/server/assistant-ops/receipt");
    const { slipPng } = await import("./helpers/fis-gorsel");
    photos.__setPhotoDriverForTests(drivers.memoryDriver());
    try {
      const market = await expenseCategory("Market");
      const day = businessDate();
      const amount = (value: number | null, text: string | null = value === null ? null : String(value)) => ({ text, value, confidence: "high" as const });
      /** Kasanın fiş okumasının kaydı (sohbetteki /api/foto yüklemesinin yazdığı gibi): fotoğraf ve başarılı okuma */
      const upload = async (who: Who, total: number, o: { paymentMethod?: "cash" | "card"; documentType?: "purchase_receipt" | "invoice"; date?: string; expiresAt?: Date } = {}) => {
        const { id } = await photos.savePhoto({ kind: "fis", bytes: slipPng(["MIGROS", "SUT", "BUZ", `TOPLAM ${total}`]), contentType: "image/png", userId: who.id, ...(o.expiresAt ? { expiresAt: o.expiresAt } : {}) });
        const raw = {
          documentType: o.documentType ?? "purchase_receipt",
          readable: true,
          store: "MİGROS TİC. A.Ş.",
          storeTaxNo: "1234567890",
          date: o.date ?? day,
          time: "10:12",
          receiptNo: "0042",
          total: amount(total),
          vatTotal: amount(22.32),
          vatLines: [],
          paymentMethod: o.paymentMethod ?? "cash",
          items: [],
          itemSummary: "süt, buz",
          categoryId: market.id,
          issues: [],
        };
        await db.insert(s.aiCalls).values({ feature: "fis", model: "haiku", status: "ok", userId: who.id, photoId: id, result: raw });
        return id;
      };

      // Sohbet ucunun veri bloğu: okunanlar ve önerilen kategori; başkasının fotoğrafı eklenemez
      const p1 = await upload(users.ali, 245.5);
      const block = await receipt.chatReceiptBlock(users.ali.id, p1, null);
      assert.ok(block.ok, block.ok ? "" : block.error);
      assert.match(block.text, new RegExp(`<fis_fotografi fisFotografi=${p1}>`));
      assert.match(block.text, /Toplam: 245,50 ₺/);
      assert.match(block.text, /Önerilen kategori: Market/);
      assert.doesNotMatch(block.text, /1234567890/, "satıcının vergi numarası gitmez");
      const foreign = await receipt.chatReceiptBlock(users.veli.id, p1, null);
      assert.deepEqual(foreign, { ok: false, error: "Bu fotoğrafı siz eklemediniz; fişi sohbete kendiniz ekleyin." });
      await assert.rejects(open("kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 245.5, belge: "fis", kategori: "Market", harcamalaraYaz: true, fisFotografi: p1 }, { who: users.veli }), /siz eklemediniz/);

      // Kasadan çıkan: belgesiz dense de fişli yazılır; tutar farkı kartta uyarı; onayda fotoğraf bağlanır
      const card = await open("kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 254.5, yer: "Migros", aciklama: "süt, buz", belge: "yok", kategori: "Market", harcamalaraYaz: true, fisFotografi: p1 });
      assert.equal(card.photoId, p1);
      assert.ok(card.lines.some((l) => l.label === "Belge" && l.to === "Fiş"), "belge fiş");
      assert.ok(card.lines.some((l) => l.label === "Fiş fotoğrafı"), "fotoğraf satırı");
      assert.ok(card.warnings.some((w) => w.startsWith("Fişte okunan toplam 245,50")), card.warnings.join(" | "));
      assert.equal((await photos.getPhoto(p1))!.linkedAt, null, "önizleme fotoğrafı bağlamaz");
      const out = await confirm.confirmOp(users.ali, card.id);
      assert.equal(out.status, "done", out.message);
      const [row] = await db.select().from(s.cashOuts).where(eq(s.cashOuts.photoId, p1));
      assert.ok(row, "kasadan çıkan fotoğrafıyla yazıldı");
      assert.equal(row.docType, "fis");
      assert.equal(row.receiptNo, "0042");
      assert.equal(row.receiptDate, day);
      assert.equal(row.vat, 22.32);
      assert.ok((await photos.getPhoto(p1))!.linkedAt, "onayda bağlandı");
      // Bağlanan fiş ikinci kez eklenemez
      assert.deepEqual(await receipt.chatReceiptBlock(users.ali.id, p1, null), { ok: false, error: "Bu fiş zaten bir kayda bağlı; ikinci kez eklenmez." });

      // Harcama (kartla ödenmiş fiş): gider fotoğrafı ve KDV'siyle; kart yazılmadan önce fiş başka kayda bağlanırsa bayat
      const p2 = await upload(users.ali, 120, { paymentMethod: "card" });
      const exp = await open("harcama_ekle", { kategori: "Market", tutar: 120, tarih: todayTR(), odemeSekli: "kart", sube: "Tuzla", fisFotografi: p2 });
      assert.equal(exp.photoId, p2);
      assert.ok(exp.lines.some((l) => l.label === "KDV (fişten)"), "KDV satırı");
      assert.ok(exp.warnings.some((w) => /kartla ödenmiş/.test(w)), "okumanın uyarısı kartta");
      const done = await confirm.confirmOp(users.ali, exp.id);
      assert.equal(done.status, "done", done.message);
      const [entry] = await db.select().from(s.expenseEntries).where(eq(s.expenseEntries.photoId, p2));
      assert.ok(entry, "harcama fotoğrafıyla yazıldı");
      assert.equal(entry.vat, 22.32);
      assert.equal(entry.amount, 120);
      assert.ok((await photos.getPhoto(p2))!.linkedAt, "harcamaya bağlandı");

      const p3 = await upload(users.ali, 50);
      const stale = await open("harcama_ekle", { kategori: "Market", tutar: 50, tarih: todayTR(), fisFotografi: p3 });
      await photos.keepPhoto(p3, null);
      const refused = await confirm.confirmOp(users.ali, stale.id);
      assert.notEqual(refused.status, "done");
      assert.match(refused.message, /Fiş fotoğrafı: Bu fiş zaten bir kayda bağlı/);
      assert.equal((await db.select().from(s.expenseEntries).where(eq(s.expenseEntries.amount, 50))).length, 0, "hiçbir şey yazılmadı");

      // Teslime fiş eklenmez; okunmamış fotoğraf da eklenir (okunamadı, kart uyarır)
      await assert.rejects(open("kasadan_cikan_ekle", { sube: "Tuzla", tur: "teslim", tutar: 10, belge: "yok", harcamalaraYaz: false, fisFotografi: p3 }), /teslimde fiş olmaz/);
      const { id: bare } = await photos.savePhoto({ kind: "fis", bytes: slipPng(["FIS", "1", "2", "3"]), contentType: "image/png", userId: users.ali.id });
      const unread = await receipt.chatReceiptBlock(users.ali.id, bare, null);
      assert.ok(unread.ok && /Fiş okunamadı/.test(unread.text), "okunamadı bloğu");
      const blind = await open("harcama_ekle", { kategori: "Market", tutar: 30, tarih: todayTR(), fisFotografi: bare });
      assert.ok(blind.warnings.includes("Fişin toplamı okunamadı; tutarı fişle karşılaştırın."), blind.warnings.join(" | "));

      // Geçen ayın fişi (2 Ocak'ta 31 Aralık): kasa satırı kasanın gününe, gider fişin gününe (en çok 3 gün önce;
      // cash-outs/write.ts) yazılır; kart giderin ayını ve gününü söyler, geçmiş ay uyarısı çıkar. Yalnız önizleme
      // (onay iş günü değiştiği için bayat sayılır)
      const jan2 = new Date("2027-01-02T09:00:00Z");
      const later = new Date("2027-02-01T00:00:00Z");
      const p4 = await upload(users.ali, 80, { date: "2026-12-31", expiresAt: later });
      const prev = await open("kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 80, yer: "Migros", belge: "fis", kategori: "Market", harcamalaraYaz: true, fisFotografi: p4 }, { now: jan2 });
      assert.equal(prev.day, "2 Ocak Cumartesi 2027");
      assert.deepEqual(
        prev.money?.map((m) => [m.label, m.month, m.delta]),
        [
          ["Tuzla kasasındaki nakit", "2027-01", -80],
          ["Aralık 2026 gideri", "2026-12", 80],
        ],
      );
      assert.ok(prev.lines.some((l) => l.label === "Giderin günü" && l.to === "31 Aralık Perşembe 2026 (fişin günü)"), JSON.stringify(prev.lines));
      assert.ok(prev.warnings.includes("Fişin tarihi 31.12.2026; kasa satırı 02.01.2027 gününe, Aylık harcamalar'daki gider 31.12.2026 gününe yazılır."), prev.warnings.join(" | "));
      assert.ok(prev.warnings.includes("Gider geçmiş aya (Aralık 2026) yazılır: o ayın kârı değişir."), prev.warnings.join(" | "));
      // Fişin ayı kapalı: kasa satırı yine yazılır, gider karar bekler; kart ayın giderine eklenmiş gibi göstermez
      await db.insert(s.integrationState).values({ key: "donem.kapali", value: JSON.stringify({ months: { "2026-12": { at: "2099-01-01T00:00:00.000Z", by: "Ali" } } }) });
      const kapali = await open("kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 80, yer: "Migros", belge: "fis", kategori: "Market", harcamalaraYaz: true, fisFotografi: p4 }, { now: jan2 });
      await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
      assert.deepEqual([kapali.money?.map((m) => m.label), kapali.effects], [["Tuzla kasasındaki nakit"], ["kasa"]]);
      assert.ok(kapali.warnings.includes("Aralık 2026 kapalı: gider hesaba girmez, Ayarlar › Dönem kapanışı'nda kararınızı bekler. Kasa satırı bugüne yazılır."), kapali.warnings.join(" | "));
      assert.ok(!kapali.warnings.some((w) => /kârı değişir/.test(w)), kapali.warnings.join(" | "));
      // Aylık harcamalar'a yazılmıyorsa giderin günü ve geçmiş ay söylenmez; kasa satırı tek gün
      const p5 = await upload(users.ali, 70, { date: "2026-12-31", expiresAt: later });
      const kasaOnly = await open("kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 70, belge: "fis", harcamalaraYaz: false, fisFotografi: p5 }, { now: jan2 });
      assert.ok(!kasaOnly.lines.some((l) => l.label === "Giderin günü"), JSON.stringify(kasaOnly.lines));
      assert.ok(kasaOnly.warnings.includes("Fişin tarihi 31.12.2026; kayıt 02.01.2027 gününe yazılır."), kasaOnly.warnings.join(" | "));
      assert.ok(!kasaOnly.warnings.some((w) => /geçmiş aya/.test(w)), kasaOnly.warnings.join(" | "));
      // Fiş 3 günden eskiyse gider de kasanın gününe: ay kasanınki, uyarı tek gün
      const p6 = await upload(users.ali, 60, { date: "2026-12-28", expiresAt: later });
      const old = await open("kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 60, belge: "fis", kategori: "Market", harcamalaraYaz: true, fisFotografi: p6 }, { now: jan2 });
      assert.deepEqual(old.money?.map((m) => [m.label, m.month]), [["Tuzla kasasındaki nakit", "2027-01"], ["Ocak 2027 gideri", "2027-01"]]);
      assert.ok(!old.lines.some((l) => l.label === "Giderin günü"), JSON.stringify(old.lines));
      assert.ok(old.warnings.includes("Fişin tarihi 28.12.2026; kayıt 02.01.2027 gününe yazılır."), old.warnings.join(" | "));
      assert.ok(!old.warnings.some((w) => /geçmiş aya/.test(w)), old.warnings.join(" | "));
      // Aynı ayda başka gün (5 Ocak'ta 3 Ocak fişi): satır ve iki günlü uyarı çıkar, gider bu ayın, geçmiş ay uyarısı yok
      const p7 = await upload(users.ali, 40, { date: "2027-01-03", expiresAt: later });
      const sameMonth = await open("kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 40, belge: "fis", kategori: "Market", harcamalaraYaz: true, fisFotografi: p7 }, { now: new Date("2027-01-05T09:00:00Z") });
      assert.deepEqual(sameMonth.money?.map((m) => [m.label, m.month]), [["Tuzla kasasındaki nakit", "2027-01"], ["Ocak 2027 gideri", "2027-01"]]);
      assert.ok(sameMonth.lines.some((l) => l.label === "Giderin günü" && l.to === "3 Ocak Pazar 2027 (fişin günü)"), JSON.stringify(sameMonth.lines));
      assert.ok(sameMonth.warnings.includes("Fişin tarihi 03.01.2027; kasa satırı 05.01.2027 gününe, Aylık harcamalar'daki gider 03.01.2027 gününe yazılır."), sameMonth.warnings.join(" | "));
      assert.ok(!sameMonth.warnings.some((w) => /geçmiş aya/.test(w)), sameMonth.warnings.join(" | "));
      // Fiş kasanın gününden sonra (2 Ocak'ta 3 Ocak fişi): gider de kasanın gününe, tek günlü uyarı
      const p8 = await upload(users.ali, 30, { date: "2027-01-03", expiresAt: later });
      const ahead = await open("kasadan_cikan_ekle", { sube: "Tuzla", tur: "harcama", tutar: 30, belge: "fis", kategori: "Market", harcamalaraYaz: true, fisFotografi: p8 }, { now: jan2 });
      assert.deepEqual(ahead.money?.map((m) => [m.label, m.month]), [["Tuzla kasasındaki nakit", "2027-01"], ["Ocak 2027 gideri", "2027-01"]]);
      assert.ok(!ahead.lines.some((l) => l.label === "Giderin günü"), JSON.stringify(ahead.lines));
      assert.ok(ahead.warnings.includes("Fişin tarihi 03.01.2027; kayıt 02.01.2027 gününe yazılır."), ahead.warnings.join(" | "));
    } finally {
      photos.__setPhotoDriverForTests(undefined);
    }
  });

  test("zayi / ikram: şubesine, istemci anahtarı planın kimliği", async () => {
    await product("Cheesecake", "Tek", 150);
    await assert.rejects(open("zayi_ikram_ekle", { tur: "zayi", urun: "Cheesecake", miktar: 1 }, { scope: ALL_BRANCHES }), /hangi şube/);
    const { card } = await ok("zayi_ikram_ekle", { sube: "Marina", tur: "zayi", urun: "cheesecake", miktar: 2, neden: "Döküldü / kırıldı" }, { scope: ALL_BRANCHES });
    const [w] = await db.select().from(s.wasteEntries);
    assert.equal(w.branchId, "marina");
    assert.equal(w.qty, 2);
    assert.equal(w.clientKey, card.id);
    assert.equal(w.createdBy, users.ali.id);
  });

  test("zayi / ikram: kart açıkken şube kapatılırsa kayıt yazılmaz (Zayi sayfasının formu gibi)", async () => {
    await product("Havuçlu Kek", "Tek", 150);
    const { id } = await open("zayi_ikram_ekle", { sube: "Marina", tur: "zayi", urun: "havuçlu kek", miktar: 7 }, { scope: ALL_BRANCHES });
    await db.update(s.branches).set({ active: false }).where(eq(s.branches.id, "marina"));
    try {
      const r = await confirm.confirmOp(users.ali, id);
      assert.equal(r.status, "failed", r.message);
      assert.match(r.message, /bulunamadı ya da kapalı/);
      assert.equal((await db.select().from(s.wasteEntries).where(eq(s.wasteEntries.clientKey, id))).length, 0);
    } finally {
      await db.update(s.branches).set({ active: true }).where(eq(s.branches.id, "marina"));
    }
  });

  test("vardiya: tek kişinin istenen günleri yazılır, başka hücreye dokunulmaz; boşaltma kırmızı; geri al", async () => {
    const monday = weekStart(addDays(todayTR(), 7));
    const day = (i: number) => addDays(monday, i);
    // Ayşe'nin Pazartesi'si zaten yazılı; başka bir çalışanın Salı'sı da
    await db.insert(s.shifts).values([
      { branchId: "tuzla", date: day(0), personRef: `u:${users.ayse.id}`, userId: users.ayse.id, personName: users.ayse.name, kind: "work", startMin: 540, endMin: 1080, updatedByName: "Ali" },
      { branchId: "tuzla", date: day(1), personRef: "n:mehmet", userId: null, personName: "Mehmet", kind: "work", startMin: 600, endMin: 1080, updatedByName: "Ali" },
    ]);
    await assert.rejects(open("vardiya_hucre_yaz", { kisi: "Ayşe", gunler: [{ gun: day(4), metin: "10-18" }] }, { scope: ALL_BRANCHES }), /hangi şube/);
    await assert.rejects(open("vardiya_hucre_yaz", { sube: "Tuzla", kisi: "Ayşe", gunler: [{ gun: day(4), metin: "25-30" }] }), /Saat|saat/);
    const { card } = await ok("vardiya_hucre_yaz", { sube: "Tuzla", kisi: "ayşe", gunler: [{ gun: day(4), metin: "10-18 kasa" }, { gun: day(6), metin: "izin" }, { gun: day(0), metin: "" }] });
    const zero = card.lines.find((l) => l.danger);
    assert.ok(zero, "boşaltılan gün kırmızı");
    const rows = await db.select().from(s.shifts).where(eq(s.shifts.branchId, "tuzla")).orderBy(s.shifts.date);
    const ayse = rows.filter((r) => r.personRef === `u:${users.ayse.id}`);
    assert.deepEqual(
      ayse.map((r) => [r.date, r.kind, r.startMin, r.note]),
      [
        [day(4), "work", 600, "kasa"],
        [day(6), "off", null, null],
      ],
    );
    assert.equal(rows.filter((r) => r.personRef === "n:mehmet").length, 1, "başkasının hücresi yerinde");
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    const back = await db.select().from(s.shifts).where(and(eq(s.shifts.branchId, "tuzla"), eq(s.shifts.personRef, `u:${users.ayse.id}`)));
    assert.deepEqual(
      back.map((r) => [r.date, r.startMin]),
      [[day(0), 540]],
    );
    // "s" kısaltması şubenin hazır vardiya ayarına açılır (Şube ayarları › Hazır vardiyalar; ayarsızken 09:00–18:00)
    await db.insert(s.branchSettings).values({ branchId: "tuzla", grp: "vardiya.hazir", value: { presets: [{ key: "morning", startMin: 510, endMin: 1050 }] }, updatedBy: "Ali" });
    try {
      const preview = await open("vardiya_hucre_yaz", { sube: "Tuzla", kisi: "ayşe", gunler: [{ gun: day(2), metin: "s kasa" }] });
      assert.equal(preview.lines[0]?.to, "08:30–17:30 · kasa");
    } finally {
      await db.delete(s.branchSettings).where(and(eq(s.branchSettings.branchId, "tuzla"), eq(s.branchSettings.grp, "vardiya.hazir")));
    }
  });

  test("toplu vardiya (AS1-2): tek kart birden çok kişi, tam fark, part-time farkı, tek işlem, tek Geri al; bayat kart ve kapalı ay yazmaz", async () => {
    const monday = weekStart(addDays(todayTR(), 14));
    const day = (i: number) => addDays(monday, i);
    const ayse = `u:${users.ayse.id}`;
    const tuzla = () => db.select().from(s.shifts).where(eq(s.shifts.branchId, "tuzla"));
    const cellsOf = async (ref: string, from = monday) =>
      (await tuzla())
        .filter((r) => r.personRef === ref && r.date >= from && r.date <= addDays(from, 6))
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((r) => [r.date, r.kind, r.startMin, r.endMin]);
    await db.insert(s.shifts).values([
      { branchId: "tuzla", date: day(0), personRef: ayse, userId: users.ayse.id, personName: users.ayse.name, kind: "work", startMin: 540, endMin: 1080, updatedByName: "Ali" },
      { branchId: "tuzla", date: day(1), personRef: "n:zeynep", userId: null, personName: "Zeynep", kind: "work", startMin: 600, endMin: 1080, updatedByName: "Ali" },
      { branchId: "tuzla", date: day(2), personRef: "n:selin", userId: null, personName: "Selin", kind: "work", startMin: 600, endMin: 1080, updatedByName: "Ali" },
    ]);
    // Zeynep Vardiya'ya bağlı part-time (günlük 1.500 ₺): çağrıldığı gün artınca ücret artar
    await db.insert(s.staff).values({ branchId: "tuzla", name: "Zeynep", kind: "part_time", dailyWage: 1500, personRef: "n:zeynep", startMonth: "2026-01" });
    const input = {
      sube: "Tuzla",
      kisiler: [
        { kisi: "ayşe", gunler: [{ gun: day(4), metin: "10-18" }, { gun: day(0), metin: "" }] },
        { kisi: "Zeynep", gunler: [{ gun: day(3), metin: "12-20" }, { gun: day(5), metin: "izin" }] },
      ],
    };
    await assert.rejects(open("vardiya_hafta_yaz", { kisiler: input.kisiler }, { scope: ALL_BRANCHES }), /hangi şube/);
    await assert.rejects(open("vardiya_hafta_yaz", { sube: "Tuzla", kisiler: [{ kisi: "Ayşe", gunler: [{ gun: day(0), metin: "10-18" }] }, { kisi: "ayşe", gunler: [{ gun: day(1), metin: "10-18" }] }] }), /iki kez/);
    await assert.rejects(open("vardiya_hafta_yaz", { sube: "Tuzla", kisiler: [{ kisi: "Ayşe", gunler: [{ gun: day(0), metin: "10-18" }, { gun: addDays(monday, 7), metin: "10-18" }] }] }), /aynı haftada/);
    await assert.rejects(open("vardiya_hafta_yaz", { sube: "Tuzla", kisiler: [{ kisi: "Zeynep", gunler: [{ gun: day(1), metin: "10-18" }] }] }), /değişiklik yok/);

    const card = await open("vardiya_hafta_yaz", input);
    assert.match(card.title, /2 kişinin vardiyası/);
    assert.equal(card.lines.filter((l) => / · (Pzt|Sal|Çar|Per|Cum|Cmt|Paz) \d+$/.test(l.label)).length, 4, "değişen dört hücre");
    assert.ok(card.lines.some((l) => l.danger && l.to === "Boşaltılacak"), "boşalan hücre kırmızı");
    assert.equal(card.undoable, true);
    // Para etkisi: Zeynep'in bir çalışma günü eklendi (izin çalışma sayılmaz) → +1.500 ₺ (hafta iki aya bölünürse toplam)
    assert.equal(Math.round((card.money ?? []).reduce((a, m) => a + m.delta, 0)), 1500);
    assert.equal((await cellsOf(ayse)).length, 1, "kart yazmaz");

    // Bayat kart: arada ekrandan değişen hücre bütün kaydı durdurur
    const stale = await open("vardiya_hafta_yaz", { sube: "Tuzla", kisiler: [{ kisi: "Selin", gunler: [{ gun: day(6), metin: "10-18" }] }, { kisi: "Zeynep", gunler: [{ gun: day(6), metin: "10-18" }] }] });
    await db.update(s.shifts).set({ startMin: 660 }).where(and(eq(s.shifts.personRef, "n:selin"), eq(s.shifts.date, day(2))));
    const staleOut = await confirm.confirmOp(users.ali, stale.id);
    assert.equal(staleOut.status, "failed", staleOut.message);
    assert.match(staleOut.message, /değişti/);
    assert.equal((await cellsOf("n:zeynep")).length, 1, "bayat kartta hiçbir kişi yazılmadı");

    const out = await confirm.confirmOp(users.ali, card.id);
    assert.equal(out.status, "done", out.message);
    assert.match(out.message, /2 kişi/);
    assert.deepEqual(await cellsOf(ayse), [[day(4), "work", 600, 1080]]);
    assert.deepEqual(await cellsOf("n:zeynep"), [
      [day(1), "work", 600, 1080],
      [day(3), "work", 720, 1200],
      [day(5), "off", null, null],
    ]);
    assert.equal((await cellsOf("n:selin")).length, 1, "karta girmeyen kişiye dokunulmadı");
    const [log] = await db.select().from(s.activityLog).orderBy(sql`${s.activityLog.id} desc`).limit(1);
    assert.equal(log.via, "asistan:iki-onay");
    assert.match(log.action, /Vardiya planı/);

    // Tek Geri al: iki kişi birden eski hâline
    const undo = await confirm.undoOp(users.ali, card.id);
    assert.equal(undo.status, "undone", undo.message);
    assert.deepEqual(await cellsOf(ayse), [[day(0), "work", 540, 1080]]);
    assert.deepEqual(await cellsOf("n:zeynep"), [[day(1), "work", 600, 1080]]);

    // Kopyala: bu hafta → sonraki hafta (kaynakta boş günler hedefte kalır), tek Geri al. Pasif hesap kopyalanmaz
    const next = addDays(monday, 7);
    const [burak] = await db.insert(s.users).values({ email: "burak@test.local", name: "Burak", passwordHash: "x", role: "staff", branchId: "tuzla" }).returning({ id: s.users.id });
    await db.insert(s.shifts).values({ branchId: "tuzla", date: day(4), personRef: `u:${burak.id}`, userId: burak.id, personName: "Burak", kind: "work", startMin: 600, endMin: 1080, updatedByName: "Ali" });
    await db.update(s.users).set({ active: false }).where(eq(s.users.id, burak.id));
    await db.insert(s.shifts).values({ branchId: "tuzla", date: addDays(next, 6), personRef: "n:zeynep", userId: null, personName: "Zeynep", kind: "off", updatedByName: "Ali" });
    const copy = await open("vardiya_hafta_kopyala", { sube: "Tuzla", kaynakHafta: day(3), hedefHafta: addDays(next, 2) });
    assert.match(copy.title, /kopyalanacak/);
    assert.ok(copy.warnings.some((w) => /Kopyalanmayan.*Burak/.test(w)), "pasif hesap kartta söylenir");
    assert.ok(!copy.lines.some((l) => l.label.startsWith("Burak")), "pasif hesap kopyalanmaz");
    assert.equal(copy.lines.filter((l) => l.from === "Planlanmadı").length, 3, "Ayşe Pzt, Zeynep Sal, Selin Çar");
    const copied = await confirm.confirmOp(users.ali, copy.id);
    assert.equal(copied.status, "done", copied.message);
    assert.deepEqual(await cellsOf(ayse, next), [[next, "work", 540, 1080]]);
    assert.deepEqual(await cellsOf("n:zeynep", next), [
      [addDays(next, 1), "work", 600, 1080],
      [addDays(next, 6), "off", null, null],
    ]);
    assert.equal((await confirm.undoOp(users.ali, copy.id)).status, "undone");
    assert.deepEqual(await cellsOf("n:zeynep", next), [[addDays(next, 6), "off", null, null]]);
    assert.deepEqual(await cellsOf(ayse, next), []);
    assert.deepEqual(await cellsOf(`u:${burak.id}`, next), []);
    await db.delete(s.shifts).where(eq(s.shifts.personRef, `u:${burak.id}`));

    // Günü boşalt: o günün bütün hücreleri, tek Geri al
    await db.insert(s.shifts).values({ branchId: "tuzla", date: day(1), personRef: ayse, userId: users.ayse.id, personName: users.ayse.name, kind: "off", updatedByName: "Ali" });
    const clear = await open("vardiya_gun_bosalt", { sube: "Tuzla", gun: day(1) });
    assert.equal(clear.lines.filter((l) => l.danger).length, 2);
    assert.equal((await confirm.confirmOp(users.ali, clear.id)).status, "done");
    assert.equal((await tuzla()).filter((r) => r.date === day(1)).length, 0);
    assert.equal((await confirm.undoOp(users.ali, clear.id)).status, "undone");
    assert.equal((await tuzla()).filter((r) => r.date === day(1)).length, 2);
    await assert.rejects(open("vardiya_gun_bosalt", { sube: "Tuzla", gun: day(5) }), /kimse yok/);
    // Gün boşaltma bayat: karttan sonra o güne yeni kişi yazıldıysa hiçbir şey boşaltılmaz
    const staleClear = await open("vardiya_gun_bosalt", { sube: "Tuzla", gun: day(1) });
    await db.insert(s.shifts).values({ branchId: "tuzla", date: day(1), personRef: "n:selin", userId: null, personName: "Selin", kind: "work", startMin: 600, endMin: 900, updatedByName: "Ali" });
    const staleClearOut = await confirm.confirmOp(users.ali, staleClear.id);
    assert.equal(staleClearOut.status, "failed", staleClearOut.message);
    assert.equal((await tuzla()).filter((r) => r.date === day(1)).length, 3);
    await db.delete(s.shifts).where(and(eq(s.shifts.personRef, "n:selin"), eq(s.shifts.date, day(1))));

    // Kapalı ay: kart açılmaz; açıkken kurulmuş kart onayda yazmaz
    const late = await open("vardiya_hafta_yaz", { sube: "Tuzla", kisiler: [{ kisi: "Selin", gunler: [{ gun: day(6), metin: "10-18" }] }] });
    const month = day(6).slice(0, 7);
    await db.insert(s.integrationState).values({ key: "donem.kapali", value: { months: { [month]: { at: new Date().toISOString(), by: "Ali" } } } });
    try {
      await assert.rejects(open("vardiya_hafta_yaz", { sube: "Tuzla", kisiler: [{ kisi: "Selin", gunler: [{ gun: day(6), metin: "12-20" }] }] }), /dönemi kapalı/);
      await assert.rejects(open("vardiya_hucre_yaz", { sube: "Tuzla", kisi: "Selin", gunler: [{ gun: day(6), metin: "12-20" }] }), /dönemi kapalı/);
      const lateOut = await confirm.confirmOp(users.ali, late.id);
      assert.equal(lateOut.status, "failed", lateOut.message);
      assert.match(lateOut.message, /dönemi kapalı/);
      assert.equal((await cellsOf("n:selin")).filter((r) => r[0] === day(6)).length, 0);
      // Kilit eylemin kendi işleminde: Vardiya ekranının kaydı da kapalı aya yazmaz (L7)
      const { saveShiftWeekAction } = await import("../src/server/actions/vardiya");
      const screen = await saveShiftWeekAction({ branchId: "tuzla", week: monday, rows: [{ ref: "n:selin", name: "Selin", cells: ["", "", "11:00–18:00", "", "", "", "10-18"], seen: ["", "", "11:00–18:00", "", "", "", ""] }] });
      assert.equal(screen.ok, false);
      assert.match(screen.ok ? "" : screen.error, /dönemi kapalı/);
      assert.equal((await cellsOf("n:selin")).filter((r) => r[0] === day(6)).length, 0);
    } finally {
      await db.delete(s.integrationState).where(eq(s.integrationState.key, "donem.kapali"));
    }
  });

  test("işlem geçmişi: onaydan gelen her satır asistan aracılığıyla; ekrandan yapılan iş öyle işaretlenmez", async () => {
    const all = await logs();
    assert.ok(all.length >= 10, String(all.length));
    const notVia = all.filter((l) => !isPanelAssistantVia(l.via));
    assert.deepEqual(
      notVia.map((l) => l.action),
      [],
    );
    // Asistan bağlamı dışında aynı yazıcı işaret koymaz
    const { logActivity } = await import("../src/server/actions/log");
    await logActivity(users.ali, "Elle yapılan iş", "ekrandan");
    const [last] = await db.select().from(s.activityLog).orderBy(sql`${s.activityLog.id} desc`).limit(1);
    assert.equal(last.via, null);
    // Plan tablosu da denetim kaydıdır: kim, hangi araç, ne zaman
    const ops = await db.select().from(s.assistantOps);
    assert.ok(ops.every((o) => o.userId === users.ali.id || o.userId === users.ayse.id));
    assert.ok(ops.some((o) => o.status === "done" && o.doneAt));
  });
});
