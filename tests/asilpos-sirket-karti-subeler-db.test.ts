// Şirket kartı harcamaları iki şubede uçtan uca (#420 incelemesinin kalanları, 7 Aralık 2026), gerçek Postgres'te. Tuzla
// ve Marina ikisi de AsilPOS kasası; aynı gövde iki şubede aynı sonucu ve aynı biçimi verir (şubeler arası tutarlılık):
// - kategorili kart harcaması şubenin Aylık harcamalar'ına "Kart" ödemesiyle yazılır, Kasadan çıkanlar'a ve otomatik Kasa
//   raporunun nakdine girmez;
// - kategorisiz harcama yazılmaz ama sessiz kalmaz: işlem geçmişinde, gün görünümünde ve gün sonu e-postasında
//   "yazılamadı";
// - pasif kategorideki harcama yazılır ve işaretlenir;
// - aynı gün, aynı tutar ve kategoride elle girilmiş kayıt varsa olası çift kayıt işaretlenir; elle kayıt silinmez;
// - gün görünümünün ve e-postanın "Şirket kartı (AsilPOS)" bölümü kasa hareketlerinden ayrı, iki şubede aynı satırlarla;
//   bir şubenin kart harcaması öbürünün gününe karışmaz;
// - Aylık harcamalar'ın uyarısı (loadUnwrittenCardExpenses) şube seçiliyken yalnız o şubenin yazılamamış harcamasını,
//   "Tümü"de ikisini gösterir.
//
// Test kendi geçici veritabanını açar (KART_SUBELER_TEST_DATABASE_URL'in sunucusunda), migration'ları uygular, sonunda
// siler. Değişken verilmezse atlanır.
// Çalıştırma: KART_SUBELER_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/asilpos-sirket-karti-subeler-db.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { after, before, describe, test } from "node:test";

import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { signedHeaders } from "../src/lib/karaoke/signature";
import { ASILPOS_GROUP } from "../src/lib/branch-settings/groups";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.KART_SUBELER_TEST_DATABASE_URL;
const DB_NAME = `laffogato_kart_subeler_${process.pid}`;
const SECRET = "test-secret-0123456789-abcdefghijklmnop";
const GUN = new URL("https://ladmin.laffogato.net/api/pos/gun");
const SWITCH = "2026-11-20";
const NOW = new Date("2026-11-28T12:00:00+03:00");
const later = (min: number) => new Date(NOW.getTime() + min * 60_000);
const ulid = (tag: string) => `01M9${tag}`.padEnd(26, "0");
const D = "2026-11-24";
const SECTION = "Şirket kartı (AsilPOS)";
/** money() tutar ile ₺ arasına bölünmez boşluk koyar */
const plain = (x: string) => x.replace(/ /g, " ");

const BRANCHES = [
  { id: "tuzla", tag: "T" },
  { id: "marina", tag: "M" },
] as const;

describe("şirket kartı harcamaları: Tuzla ve Marina'da aynı akış", { skip: !SERVER_URL && "KART_SUBELER_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  let status: typeof import("../src/server/asilpos/status");
  let gunSonu: typeof import("../src/server/asilpos/gun-sonu");
  let dayData: typeof import("../src/server/data/asilpos-day");
  let cats = { diger: 0, bakim: 0, pasif: 0 };
  const realFetch = globalThis.fetch;
  const sent: { to: string[]; subject: string; text: string }[] = [];

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "kart-subeler-testi-icin-en-az-otuz-iki-karakter",
      ASILPOS_SYNC_SECRET: SECRET,
      RESEND_API_KEY: "re_test_kart_subeler",
    });
    delete process.env.KARAOKE_SYNC_SECRET;
    delete process.env.LAFFOGATO_URL;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {}, cacheTag: () => {}, cacheLife: () => {} });
    const dbModule = await import("../src/server/db");
    db = dbModule.getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    // İki şube de AsilPOS kasası, aynı geçiş günüyle (her şubenin kendi ayarı)
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    for (const b of BRANCHES) await db.insert(s.branchSettings).values({ branchId: b.id, grp: ASILPOS_GROUP.id, value: { switchDay: SWITCH }, updatedBy: "test" });
    (await import("../src/server/pos/tills")).forgetPosTills();
    const byName = async (name: string) => (await db.select().from(s.expenseCategories).where(eq(s.expenseCategories.name, name)))[0]?.id ?? 0;
    const [pasif] = await db.insert(s.expenseCategories).values({ name: "Eski kart kategorisi", section: "genel", panelGroup: "diger", active: false }).returning();
    cats = { diger: await byName("Diğer fatura dışı"), bakim: await byName("Bakım & onarım"), pasif: pasif.id };
    assert.ok(cats.diger && cats.bakim, "migration'ın kategorileri");
    const reports = await import("../src/server/data/cash-reports");
    // Marina'nın kasa raporu alıcıları Tuzla'nın ayarını kullanır (tohum): tek alıcı iki şubenin e-postasını alır
    await reports.saveCashSettings({ recipients: ["sahip@ornek.com"], emailEnabled: true, whatsapp: null });
    status = await import("../src/server/asilpos/status");
    gunSonu = await import("../src/server/asilpos/gun-sonu");
    dayData = await import("../src/server/data/asilpos-day");
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const href = String(input instanceof Request ? input.url : input);
      if (href.startsWith("https://api.resend.com/")) {
        const body = JSON.parse(String(init?.body)) as { to: string[]; subject: string; text: string };
        sent.push({ to: body.to, subject: body.subject, text: body.text });
        return new Response(JSON.stringify({ id: `em_${sent.length}` }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return realFetch(input, init);
    }) as typeof fetch;
  });

  after(async () => {
    globalThis.fetch = realFetch;
    await db?.$client.end();
    await admin?.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin?.end();
  });

  type Card = { id: string; amount: number; description: string; at: string; categoryId: number | null };
  const card = (tag: string, amount: number, categoryId: number | null, description: string): Card => ({ id: ulid(tag), amount, description, at: "2026-11-24T13:45:00.000Z", categoryId });
  const cash = (tag: string, amount: number) => ({ id: ulid(tag), kind: "harcama" as const, amount, description: "Fişsiz", at: "2026-11-24T13:40:00.000Z", categoryId: cats.diger });
  const cardsOf = (t: string) => [card(`${t}K1`, 1_250, cats.bakim, "Makine servisi"), card(`${t}K2`, 40.5, null, "Kategorisiz alım"), card(`${t}K3`, 20, cats.pasif, "Limon")];
  const body = (branch: string, t: string, revision = 1) => {
    const moves = [cash(`${t}N1`, 80)];
    return {
      version: 1,
      source: "asilpos",
      sube: branch,
      date: D,
      revision,
      z: {
        zNo: 31,
        receipts: 10,
        zTotal: 2_000,
        cash: 1_000,
        card: 1_000,
        mealCard: 0,
        online: 0,
        other: 0,
        offRevenue: 0,
        discounts: 0,
        openingCash: 500,
        // Yalnız kasadan çıkan nakit harcama (kart harcaması z.cashOut'ta yok)
        cashOut: 80,
        countedCash: 1_420,
        handedOver: 0,
        cashDiff: 0,
        cashIn: 0,
        expectedCash: 1_420,
      },
      lines: [{ posName: `LATTE ${branch}`, siteMenuId: null, slot: null, qty: 2, revenue: 400, isService: false }],
      ikram: [],
      payments: [],
      cashMoves: moves,
      companyCardExpenses: cardsOf(t),
    };
  };
  const send = async (branch: string, payload: unknown, now = NOW) => {
    const raw = JSON.stringify(payload);
    const h = signedHeaders(SECRET, "POST", GUN, raw, now.getTime());
    const r = await status.handlePosDay(db, { branchId: branch, secret: SECRET, url: GUN, body: raw, timestamp: h["x-laf-timestamp"], signature: h["x-laf-signature"] }, now, { unverifiedWindowMs: 0 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  };
  const cardRows = (branch: string) =>
    db
      .select()
      .from(s.expenseEntries)
      .where(and(eq(s.expenseEntries.date, D), eq(s.expenseEntries.branchId, branch), isNotNull(s.expenseEntries.asilposId)))
      .orderBy(asc(s.expenseEntries.id));
  const cardLog = (branch: string) =>
    db
      .select()
      .from(s.activityLog)
      .where(and(eq(s.activityLog.action, "Şirket kartı harcamaları (AsilPOS)"), eq(s.activityLog.branchId, branch)))
      .orderBy(asc(s.activityLog.id));

  /** Şube başına gün görünümünün ve e-postanın şirket kartı satırları (iki şubeyi karşılaştırmak için) */
  const shown = new Map<string, { view: [string, string][]; mail: string[] }>();

  for (const b of BRANCHES) {
    test(`${b.id}: kart harcaması yazılır, kategorisiz görünür, pasif ve olası çift işaretlenir; kasanın nakdi değişmez`, async () => {
      // Yönetici aynı servisi elle de girmiş (aynı gün, tutar ve kategori)
      const [manual] = await db
        .insert(s.expenseEntries)
        .values({ branchId: b.id, date: D, categoryId: cats.bakim, description: "Elle girilen servis", amount: 1_250, paymentMethod: "kart", createdBy: "Yönetici" })
        .returning();
      await send(b.id, body(b.id, b.tag));

      // Aylık harcamalar: kategorili ve pasif kategorideki yazıldı, kategorisiz yazılmadı
      const rows = await cardRows(b.id);
      assert.deepEqual(
        rows.map((e) => [e.asilposId, e.amount, e.categoryId, e.paymentMethod, e.description]),
        [
          [ulid(`${b.tag}K1`), 1_250, cats.bakim, "kart", "Makine servisi"],
          [ulid(`${b.tag}K3`), 20, cats.pasif, "kart", "Limon"],
        ],
      );
      // Elle kayıt silinmedi, birleştirilmedi
      const [still] = await db.select().from(s.expenseEntries).where(eq(s.expenseEntries.id, manual.id));
      assert.deepEqual([still?.amount, still?.asilposId, still?.description], [1_250, null, "Elle girilen servis"]);
      // Kasadan çıkanlar yalnız nakit harcama
      const outs = await db.select().from(s.cashOuts).where(and(eq(s.cashOuts.date, D), eq(s.cashOuts.branchId, b.id)));
      assert.deepEqual(outs.map((o) => [o.kind, o.amount]), [["harcama", 80]]);

      // İşlem geçmişi: yazılamayan, pasif ve olası çift
      const log = (await cardLog(b.id)).map((l) => l.detail ?? "");
      assert.equal(log.length, 1, log.join(" | "));
      assert.match(log[0], /2 yeni/);
      assert.match(log[0], /1 kategorisiz/);
      assert.match(log[0], /1 pasif kategoriye yazıldı/);
      assert.match(log[0], /1 harcamanın aynı gün, aynı tutar ve kategoride elle girilmiş eşi var/);

      // Gün görünümü: kasa hareketlerinden ayrı bölüm
      const detail = await dayData.loadAsilposDayDetail(D, db, b.id);
      assert.ok(detail, "gün ayrıntısı");
      const titles = detail.sections.map((x) => x.title);
      assert.equal(titles[titles.indexOf(SECTION) - 1], "Kasa hareketleri (AsilPOS)", titles.join(", "));
      const view = detail.sections.find((x) => x.title === SECTION)!.rows.map(([a, v]): [string, string] => [a, plain(v)]);
      assert.deepEqual(view, [
        ["Şirket kartıyla ödenen", "3 · 1.310,50 ₺ · kasadan nakit düşmez"],
        ["Aylık harcamalar'a yazılamayan", "1 · 40,50 ₺"],
        ["Makine servisi · Bakım & onarım", "1.250 ₺ · Aylık harcamalar'da · aynı gün aynı tutarda elle girilmiş kayıt var, iki kez sayılmış olabilir"],
        ["Kategorisiz alım · kategorisiz", "40,50 ₺ · yazılamadı: kategorisiz"],
        ["Limon · Eski kart kategorisi", "20 ₺ · Aylık harcamalar'da · kategori pasif, düzeltin"],
      ]);
      const moves = detail.sections.find((x) => x.title === "Kasa hareketleri (AsilPOS)")!;
      assert.equal(plain(moves.rows.find(([l]) => l === "Harcama")![1]), "1 · 80 ₺", "kasa hareketleri kartı saymaz");

      // Otomatik Kasa raporu ve gün sonu e-postası: nakit yalnız kasanınki; e-postada şirket kartı bölümü
      const before = sent.length;
      const r = await gunSonu.runAsilposDayEnd(db, D, b.id, later(1), { noPavoWait: true });
      assert.equal(r.report, "written");
      assert.equal(r.email, "sent", JSON.stringify(r));
      const [rep] = await db.select().from(s.cashReports).where(and(eq(s.cashReports.date, D), eq(s.cashReports.branchId, b.id)));
      assert.deepEqual([rep.cashOut, rep.countedCash], [80, 1_420]);
      const mails = sent.slice(before).filter((m) => m.to.includes("sahip@ornek.com"));
      assert.equal(mails.length, 1, "yöneticinin gün sonu e-postası");
      const text = plain(mails[0].text);
      assert.ok(text.includes(SECTION), "e-postada şirket kartı bölümü");
      const mail = text.split("\n").filter((l) => /Şirket kartıyla ödenen|yazılamayan|Makine servisi ·|Kategorisiz alım ·|Limon ·/.test(l));
      assert.equal(mail.length, 5, mail.join("\n"));
      assert.ok(mail.some((l) => l.includes("yazılamadı: kategorisiz")));
      assert.ok(mail.some((l) => l.includes("kasadan nakit düşmez")));
      shown.set(b.id, { view, mail });

      // Aynı gövdenin yeniden gönderimi: yeni kayıt yok, olası çift yeniden yazılmaz
      await send(b.id, body(b.id, b.tag, 2), later(2));
      assert.equal((await cardRows(b.id)).length, 2);
      // Yazılamayan her gönderimde yeniden yazılır (hâlâ yazılamadı); olası çift ve pasif yalnız yazılan kayıtta, yinelenmez
      const again = (await cardLog(b.id)).map((l) => l.detail ?? "");
      assert.equal(again.length, 2, again.join(" | "));
      assert.match(again[1], /1 kategorisiz/);
      assert.doesNotMatch(again[1], /yeni|pasif|elle girilmiş/);
    });
  }

  test("iki şube aynı biçim ve davranış; şubeler birbirinin gününe karışmaz", async () => {
    const tuzla = shown.get("tuzla");
    const marina = shown.get("marina");
    assert.ok(tuzla && marina, "iki şubenin testi koştu");
    assert.deepEqual(tuzla.view, marina.view, "gün görünümü aynı");
    assert.deepEqual(tuzla.mail, marina.mail, "e-posta satırları aynı");
    // Her şubenin günü yalnız kendi kart harcamaları (öbürünün kimliği yok)
    for (const b of BRANCHES) {
      const rows = await cardRows(b.id);
      assert.ok(rows.every((e) => e.asilposId!.startsWith(`01M9${b.tag}`)), `${b.id}: yalnız kendi kayıtları`);
    }
    // İşletme geneli (şubesiz) kart kaydı yok
    const shared = await db.select().from(s.expenseEntries).where(and(isNull(s.expenseEntries.branchId), isNotNull(s.expenseEntries.asilposId)));
    assert.equal(shared.length, 0);
  });

  test("Aylık harcamalar uyarısı: şube seçiliyken öbür şubenin yazılamamış harcaması görünmez; Tümü'de ikisi", async () => {
    const { loadUnwrittenCardExpenses } = await import("../src/server/asilpos/card-expenses");
    const all = await loadUnwrittenCardExpenses(db, "2026-11", null);
    assert.deepEqual(
      all.map((x) => [x.branchId, x.id, x.amount, x.reason]),
      [
        ["marina", ulid("MK2"), 40.5, "kategorisiz"],
        ["tuzla", ulid("TK2"), 40.5, "kategorisiz"],
      ],
    );
    for (const b of BRANCHES) {
      const own = await loadUnwrittenCardExpenses(db, "2026-11", [b.id]);
      assert.deepEqual(own.map((x) => [x.branchId, x.id]), [[b.id, ulid(`${b.tag}K2`)]], `${b.id}: yalnız kendi`);
    }
  });
});
