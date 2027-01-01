// Panel asistanının stok araçları ve mal girişi kartı gerçek Postgres'te (ST1-7; docs/ASISTAN-ISLEMLER.md § 2.7, § 5.4):
// - Okuma araçları gerçek okuyucularla (Eldeki stok'un loadLedgerView'u, Mal girişi'nin loadRecentEntries'i): yöneticinin
//   rakamı sayfanın okuyucusuyla aynı, Tuzla ve Marina ayrı; personel ve müdür yalnız kendi şubesi ve rakamsız; okuma
//   hiçbir satır yazmaz.
// - Mal girişi kartı: plan hiçbir şey yazmaz (onaysız yazım yok); onay Mal girişi sayfasının eylemiyle (addStockEntries) bir kez
//   yazar, kaynak "asistan", işlem geçmişi "asistan aracılığıyla"; mühürlü güne kart açılmaz; kart açıldıktan sonra dönem
//   mühürlenirse onayda eylem reddeder; yönetici olmayan kart açamaz ve onaylayamaz.
//
// ASISTAN_TEST_DATABASE_URL verilmezse atlanır. Test o sunucuda kendi geçici veritabanını (lm_asistan_stok_<pid>) açar,
// migration'ları uygular, sonunda siler.
// Çalıştırma: ASISTAN_TEST_DATABASE_URL=postgres://localhost:5432/<boş bir veritabanı> npx tsx --test tests/asistan-stok-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, afterEach, before, describe, mock, test } from "node:test";

import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { ALL_BRANCHES } from "../src/lib/branches";
import type { Role } from "../src/lib/constants";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";
import { ikiOnayli } from "./helpers/asistan-onay";
import { dalCapabilities } from "./helpers/dal-stub";
import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.ASISTAN_TEST_DATABASE_URL;
const DB_NAME = `lm_asistan_stok_${process.pid}`;
/** 8 Aralık 2026 öğlen (İstanbul): iki şubenin defteri 1 Kasım'dan açık (Ekim sayımı) */
const NOW = "2026-12-08T12:00:00+03:00";
const TODAY = "2026-12-08";

type Who = { id: number; name: string; role: Role; branchId: string | null };

describe("asistanın stok araçları: veritabanında", { skip: !SERVER_URL && "ASISTAN_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let plan: typeof import("../src/server/assistant-ops/plan");
  let confirm: typeof import("../src/server/assistant-ops/confirm");
  let reads: typeof import("../src/server/assistant-reads");
  let tools: typeof import("../src/server/ai/assistant/stok-tools");
  let runner: typeof import("../src/server/ai/assistant/tool-adapter");
  let ledger: typeof import("../src/server/data/stok-defteri");
  let eldeki: typeof import("../src/lib/stok-defteri/eldeki");
  let scope: typeof import("../src/server/branch-scope");
  let coffee = 0;
  const users: Record<"yonetici" | "mudur" | "personel", Who> = {
    yonetici: { id: 0, name: "Yönetici", role: "admin", branchId: null },
    mudur: { id: 0, name: "Müdür", role: "manager", branchId: "tuzla" },
    personel: { id: 0, name: "Ayşe", role: "staff", branchId: "marina" },
  };
  let me: Who = users.yonetici;

  before(async () => {
    mock.timers.enable({ apis: ["Date"], now: new Date(NOW) });
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, { DATABASE_URL: url.href, AUTH_SECRET: "asistan-stok-testi-icin-en-az-otuz-iki-karakterlik-anahtar" });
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
        if (me.role !== "admin") throw new Error("NEXT_REDIRECT yalnız yönetici");
        return session();
      },
    });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    for (const k of Object.keys(users) as (keyof typeof users)[]) {
      const [u] = await db
        .insert(s.users)
        .values({ email: `${k}@test.local`, name: users[k].name, passwordHash: "x", role: users[k].role, branchId: users[k].branchId })
        .returning({ id: s.users.id });
      users[k].id = u.id;
    }
    await db.execute(sql`DELETE FROM recipe_items`);
    await db.execute(sql`DELETE FROM products`);
    await db.execute(sql`DELETE FROM ingredients`);
    [{ id: coffee }] = await db
      .insert(s.ingredients)
      .values({ name: "Espresso çekirdeği", category: "Kahve", unit: "gr", packagePrice: 500, packageSize: 1000, priceSource: "manual", countUnit: "KG", countGroup: "KAHVE & ÇAY", sortOrder: 1 })
      .returning({ id: s.ingredients.id });
    // Ekim sayımı: Tuzla 5 KG, Marina 2 KG; iki defter 1 Kasım'dan açık
    for (const [branchId, qty] of [
      ["tuzla", 5],
      ["marina", 2],
    ] as const) {
      await db.insert(s.months).values({ month: "2026-10", branchId });
      await db.insert(s.stockCounts).values({ month: "2026-10", branchId, ingredientId: coffee, qty, factor: 1000, countedBy: "Ayşe" });
      await db.insert(s.stockLedgerPeriods).values({ branchId, openingCountMonth: "2026-10", startsOn: "2026-11-01", status: "acik", createdBy: "test" });
    }
    plan = await import("../src/server/assistant-ops/plan");
    confirm = ikiOnayli(await import("../src/server/assistant-ops/confirm"));
    reads = await import("../src/server/assistant-reads");
    tools = await import("../src/server/ai/assistant/stok-tools");
    runner = await import("../src/server/ai/assistant/tool-adapter");
    ledger = await import("../src/server/data/stok-defteri");
    eldeki = await import("../src/lib/stok-defteri/eldeki");
    scope = await import("../src/server/branch-scope");
  });

  after(async () => {
    mock.timers.reset();
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });
  afterEach(() => {
    me = users.yonetici;
  });

  /** Aracı oturumdaki kişiyle ve ekrandaki şubeyle çalıştırır (okuyucular gerçek) */
  async function ask(who: Who, screen: string, name: string, input: unknown = {}) {
    me = who;
    const list = tools.stockTools(reads.assistantReads);
    const r = await scope.withBranchScope(screen, () =>
      runner.runToolUse(list, { id: `t_${name}`, name, input }, { ctx: { base: "", now: new Date() }, onError: (n, e) => assert.fail(`${n}: ${String(e)}`) }),
    );
    return { raw: String(r.content), isError: r.is_error === true, json: r.is_error ? null : (JSON.parse(String(r.content)) as Record<string, unknown>) };
  }
  /** Asistan ucunun kullanıcısı (liveAssistantDeps.user gibi: düzey adminLevel; müdür "staff") */
  const opUser = (w: Who) => ({ id: w.id, name: w.name, role: w.role === "admin" ? ("admin" as const) : ("staff" as const) });
  const entryRows = () => db.select().from(s.stockEntries).orderBy(s.stockEntries.id);

  test("okuma: yöneticinin rakamı Eldeki stok'un okuyucusuyla aynı, şubeler ayrı; personel ve müdür kendi şubesi, rakamsız; yazım yok", async () => {
    const rowsBefore = (await entryRows()).length;
    for (const [branchId, name, kg] of [
      ["tuzla", "Tuzla", "5 KG"],
      ["marina", "Marina", "2 KG"],
    ] as const) {
      const r = await ask(users.yonetici, branchId, "stok_durumu", { malzeme: "espresso" });
      assert.equal(r.isError, false, r.raw);
      assert.equal(r.json!.sube, name);
      const [line] = r.json!.malzemeler as { eldeki: string; degerKdvHaric: number }[];
      assert.equal(line.eldeki, kg);
      const view = await ledger.loadLedgerView(branchId);
      assert.equal(r.json!.toplamDegerKdvHaric, Math.round(eldeki.onHandValue(view.lines, view.opening!) * 100) / 100, "sayfanın okuyucusuyla aynı değer");
      assert.equal(line.degerKdvHaric, Math.round(view.lines[0].value * 100) / 100);
    }
    // Yönetici "Tümü"de: şube sorulur
    const all = await ask(users.yonetici, ALL_BRANCHES, "stok_durumu");
    assert.equal(all.isError, true);
    assert.match(all.raw, /şubeleri birleştirme/);
    // Dönem (mühür durumuyla) yalnız yöneticiye
    const donem = await ask(users.yonetici, "marina", "stok_donemi");
    assert.equal(donem.isError, false, donem.raw);
    assert.equal((donem.json!.donem as { durum: string }).durum, "açık");
    // Personel: kilitli şubesi Marina; ekranda Tuzla seçili olsa da Marina; Tuzla'yı soramaz; rakam yok
    const p = await ask(users.personel, "tuzla", "stok_durumu", { hepsi: true });
    assert.equal(p.isError, false, p.raw);
    assert.equal(p.json!.sube, "Marina");
    assert.doesNotMatch(JSON.stringify({ ...p.json!, panelAdresi: null }), /\d|TL|₺/);
    assert.equal((await ask(users.personel, "marina", "stok_durumu", { sube: "Tuzla" })).isError, true);
    assert.equal((await ask(users.personel, "marina", "stok_donemi")).isError, true);
    // Müdür: kilitli şubesi Tuzla; Marina'yı soramaz
    const m = await ask(users.mudur, "marina", "stok_hareketleri");
    assert.equal(m.json!.sube, "Tuzla");
    const mx = await ask(users.mudur, "tuzla", "stok_durumu", { sube: "Marina" });
    assert.equal(mx.isError, true);
    assert.match(mx.raw, /Yalnız kendi şubenizin \(Tuzla\)/);
    assert.equal((await entryRows()).length, rowsBefore, "okuma yazmaz");
  });

  test("mal girişi kartı: plan yazmaz; onay sayfanın eylemiyle bir kez yazar (kaynak asistan); hareket listesinde personel tutar görmez", async () => {
    const card = await plan.planOp(opUser(users.yonetici), "mal_girisi_ekle", { sube: "Marina", hammadde: "espresso", miktar: 1.5, birim: "kg", tedarikci: "Toptancı" }, { scope: "marina" });
    assert.equal(card.branch, "Marina");
    assert.equal(card.undoable, false);
    assert.deepEqual(
      card.lines.map((l) => [l.label, l.to]),
      [
        ["Şube", "Marina"],
        ["Gün", card.day],
        ["Malzeme", "Espresso çekirdeği"],
        ["Miktar", "1,5 KG"],
        ["Tedarikçi", "Toptancı"],
        ["Tutar", "Girilmez: son alış fiyatıyla değerlenir"],
      ],
    );
    // Onaysız yazım yok
    assert.equal((await entryRows()).length, 0, "kart açıldı, kayıt yok");
    assert.equal((await db.select().from(s.activityLog)).length, 0);
    const out = await confirm.confirmOp(opUser(users.yonetici), card.id);
    assert.equal(out.status, "done", out.message);
    const rows = await entryRows();
    assert.equal(rows.length, 1);
    const [row] = rows;
    assert.equal(row.branchId, "marina");
    assert.equal(row.date, TODAY);
    assert.equal(row.kind, "giris");
    assert.equal(row.qty, 1500);
    assert.equal(row.enteredUnit, "KG");
    assert.equal(row.amount, null);
    assert.equal(row.supplier, "Toptancı");
    assert.equal(row.source, "asistan");
    assert.equal(row.clientKey, `${card.id}:0`, "istemci anahtarı planın kimliği (satır sırasıyla)");
    const logs = await db.select().from(s.activityLog);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].via, "asistan:iki-onay");
    // İkinci onay hiçbir şey yazmaz
    const again = await confirm.confirmOp(opUser(users.yonetici), card.id);
    assert.notEqual(again.status, "done");
    assert.equal((await entryRows()).length, 1);
    // Defter girişi saydı (Marina 2 + 1,5 KG); Tuzla değişmedi
    const view = await ledger.loadLedgerView("marina");
    assert.equal(view.lines.find((l) => l.ingredientId === coffee)!.qty, 3500);
    assert.equal((await ledger.loadLedgerView("tuzla")).lines.find((l) => l.ingredientId === coffee)!.qty, 5000);
    // Hareket listesi: yönetici kaydı tedarikçiyle görür; personel tutarsız (zaten yok) ve yalnız kendi şubesi
    const h = await ask(users.personel, "marina", "stok_hareketleri");
    const [k] = h.json!.kayitlar as Record<string, unknown>[];
    assert.equal(k.malzeme, "Espresso çekirdeği");
    assert.equal(k.miktar, "1,5 KG");
    assert.equal(k.tutarKdvHaric, undefined);
    assert.equal((await ask(users.mudur, "tuzla", "stok_hareketleri")).json!.kayitlar instanceof Array, true);
    assert.deepEqual((await ask(users.mudur, "tuzla", "stok_hareketleri")).json!.kayitlar, [], "Marina'nın kaydı Tuzla'da görünmez");
  });

  test("yetki: müdür ve personel mal girişi kartı açamaz, yöneticinin kartını onaylayamaz", async () => {
    for (const who of [users.mudur, users.personel]) {
      await assert.rejects(plan.planOp(opUser(who), "mal_girisi_ekle", { sube: "Marina", hammadde: "espresso", miktar: 1 }, { scope: "marina" }), /yalnız yönetici/);
    }
    const card = await plan.planOp(opUser(users.yonetici), "mal_girisi_ekle", { sube: "Tuzla", hammadde: "espresso", miktar: 1, birim: "KG" }, { scope: "tuzla" });
    const before = (await entryRows()).length;
    for (const who of [users.mudur, users.personel]) {
      me = who;
      const out = await confirm.confirmOp(opUser(who), card.id);
      assert.notEqual(out.status, "done", who.name);
    }
    assert.equal((await entryRows()).length, before, "hiçbir şey yazılmadı");
    me = users.yonetici;
    assert.equal((await confirm.confirmOp(opUser(users.yonetici), card.id)).status, "done");
  });

  test("mühürlü dönem: kart açıldıktan sonra mühürlenen güne onay yazmaz (eylem reddeder); mühürlü güne kart açılmaz", async () => {
    const card = await plan.planOp(opUser(users.yonetici), "mal_girisi_ekle", { sube: "Marina", hammadde: "espresso", miktar: 1, birim: "KG", tarih: "2026-11-20" }, { scope: "marina" });
    assert.equal(card.day.includes("20 Kasım"), true, card.day);
    // Arada Marina'nın Kasım dönemi mühürlenir (Kasım sayımıyla), yeni dönem 1 Aralık'tan açılır
    await db
      .update(s.stockLedgerPeriods)
      .set({ status: "muhurlu", closingCountMonth: "2026-11", sealInputs: { version: 1, walk: [], sheet: [], movedUntracked: [] }, sealedAt: new Date(), sealedBy: "test" })
      .where(and(eq(s.stockLedgerPeriods.branchId, "marina"), eq(s.stockLedgerPeriods.status, "acik")));
    await db.insert(s.stockLedgerPeriods).values({ branchId: "marina", openingCountMonth: "2026-11", startsOn: "2026-12-01", status: "acik", createdBy: "test" });
    const before = (await entryRows()).length;
    const out = await confirm.confirmOp(opUser(users.yonetici), card.id);
    assert.equal(out.status, "failed", out.message);
    assert.match(out.message, /o döneme kayıt yazılmaz/);
    assert.equal((await entryRows()).length, before, "mühürlü döneme yazılmadı");
    // Mühürlü güne yeni kart açılmaz (önizleme yazımın kendi denetimini sorar)
    await assert.rejects(
      plan.planOp(opUser(users.yonetici), "mal_girisi_ekle", { sube: "Marina", hammadde: "espresso", miktar: 1, tarih: "2026-11-25" }, { scope: "marina" }),
      /o döneme kayıt yazılmaz[^]*Kart açılmadı/,
    );
    // Tuzla mühürlenmedi: aynı gün Tuzla'ya kart açılır
    const tuzla = await plan.planOp(opUser(users.yonetici), "mal_girisi_ekle", { sube: "Tuzla", hammadde: "espresso", miktar: 1, tarih: "2026-11-25" }, { scope: "tuzla" });
    assert.equal(tuzla.branch, "Tuzla");
  });

  test("önizleme eylemin reddedeceği karta açılmaz: ileri gün, 62 günden eski gün, açık dönemin başından önce, yanlış birim", async () => {
    const card = (input: Record<string, unknown>) =>
      plan.planOp(opUser(users.yonetici), "mal_girisi_ekle", { sube: "Tuzla", hammadde: "espresso", miktar: 1, ...input }, { scope: "tuzla" });
    const before = (await db.select().from(s.assistantOps)).length;
    await assert.rejects(card({ tarih: "2026-12-09" }), /İleri tarihe giriş yazılmaz\. Kart açılmadı/);
    // 8 Aralık'tan 62 gün öncesi 7 Ekim: 6 Ekim reddedilir (eylemin aynı işlevi)
    await assert.rejects(card({ tarih: "2026-10-06" }), /En çok 62 gün geriye yazılır\. Kart açılmadı/);
    // Tuzla'nın defteri 1 Kasım'dan açık: 20 Ekim 62 günün içinde ama dönemin başından önce
    await assert.rejects(card({ tarih: "2026-10-20" }), /Sürekli stok 01\.11\.2026 gününden açık; daha önceye yazılmaz\. Kart açılmadı/);
    // Malzemenin birimleri KG ve gr; "lt" reddedilir, birimler sayılır
    await assert.rejects(card({ birim: "lt" }), /Espresso çekirdeği şu birimlerle girilir: KG, gr\. Kullanıcıya hangisi olduğunu sor/);
    assert.equal((await db.select().from(s.assistantOps)).length, before, "hiçbir plan satırı açılmadı");
    // Sınırın içi açılır: 1 Kasım (dönemin ilk günü), gr birimi
    const ok = await card({ tarih: "2026-11-01", birim: "gr", miktar: 250 });
    assert.deepEqual(
      ok.lines.filter((l) => l.label === "Miktar").map((l) => l.to),
      ["250 gr"],
    );
  });

  test("aynı gün fatura kalemi (ST1-4c (6)): o gün o malzemenin faturası deftere girdiyse kartta uyarı, kart yine açılır; başka gün ve öbür şubede yok", async () => {
    const SAME_DAY = "Bu gün bu malzemenin fatura kalemi deftere girdi. Faturalı malı yeniden girmeyin, iki kez sayılır.";
    const card = (sube: "Tuzla" | "Marina", tarih: string) =>
      plan.planOp(opUser(users.yonetici), "mal_girisi_ekle", { sube, hammadde: "espresso", miktar: 1, birim: "KG", tarih }, { scope: sube === "Tuzla" ? "tuzla" : "marina" });
    // Kart, faturadan önce: uyarı yok
    assert.equal((await card("Tuzla", "2026-12-05")).warnings.includes(SAME_DAY), false);
    // Tuzla'ya 5 Aralık'ta espresso faturası (Paraşüt kalemi, hammaddeye bağlı)
    const [inv] = await db
      .insert(s.invoices)
      .values({ date: "2026-12-05", supplier: "Kavurucu", category: "Hammadde & İçecek", amount: 1000, payable: 1200, source: "parasut", origin: "parasut", branchId: "tuzla" })
      .returning({ id: s.invoices.id });
    await db.insert(s.parasutBillLines).values({ invoiceId: inv.id, externalId: "ayni-gun-1", productKey: "p:espresso", productName: "ESPRESSO 1 KG", unit: "KG", quantity: 2, unitPrice: 500, netTotal: 1000 });
    await db.insert(s.parasutProductLinks).values({ productKey: "p:espresso", productName: "ESPRESSO 1 KG", ingredientId: coffee, factor: 1000 });
    const same = await card("Tuzla", "2026-12-05");
    assert.equal(same.warnings.includes(SAME_DAY), true, same.warnings.join(" | "));
    assert.equal((await card("Tuzla", "2026-12-06")).warnings.includes(SAME_DAY), false, "başka gün");
    assert.equal((await card("Marina", "2026-12-05")).warnings.includes(SAME_DAY), false, "öbür şubenin faturası");

    // Tuzla'da "Faturayla stok girişi" 1 Aralık'tan kapalı: 3 Aralık tarihli espresso faturası 6 Aralık'ta "Stoğa ekle" ile
    // kabul edilir, defter kalemi 6 Aralık'a yazar. Kart (panelin formu gibi) uyarıyı kabul gününde verir, faturanın tarihinde değil
    const { STOCK_LEDGER_GROUP } = await import("../src/lib/branch-settings/groups");
    await db.insert(s.branchSettings).values({ branchId: "tuzla", grp: STOCK_LEDGER_GROUP.id, value: { invoiceToStock: [{ from: "2026-12-01", on: false }] }, updatedBy: "test" });
    const [late] = await db
      .insert(s.invoices)
      .values({ date: "2026-12-03", supplier: "Kavurucu", category: "Hammadde & İçecek", amount: 500, payable: 600, source: "parasut", origin: "parasut", branchId: "tuzla" })
      .returning({ id: s.invoices.id });
    await db.insert(s.parasutBillLines).values({ invoiceId: late.id, externalId: "ayni-gun-2", productKey: "p:espresso", productName: "ESPRESSO 1 KG", unit: "KG", quantity: 1, unitPrice: 500, netTotal: 500 });
    await db.insert(s.stockInvoiceAccepts).values({ invoiceId: late.id, branchId: "tuzla", acceptedOn: "2026-12-06", acceptedBy: "test" });
    const accepted = await card("Tuzla", "2026-12-06");
    assert.equal(accepted.warnings.includes(SAME_DAY), true, accepted.warnings.join(" | "));
    assert.equal((await card("Tuzla", "2026-12-03")).warnings.includes(SAME_DAY), false, "faturanın tarihinde değil");
    // 5 Aralık'ın faturası artık kabul bekliyor: deftere girmedi, uyarı yok
    assert.equal((await card("Tuzla", "2026-12-05")).warnings.includes(SAME_DAY), false, "kabul bekleyen fatura");
  });
});
