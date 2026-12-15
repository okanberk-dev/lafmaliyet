// Önceki gün iadeleri (KP-17 c, panel): mağaza kasasının `iadeler` bloğu gerçek Postgres'te kabul edilir, kendi sütununda
// (pos_day_reports.iadeler, göç 0135) saklanır ve okunur; beklenen nakit kasanınkiyle aynı (ön doldurma, otomatik rapor,
// gün sonu e-postası), nakit iade Kasadan çıkanlar'a (Aylık harcamalar) yazılmaz, Kasa raporu metninin iade ve kasa
// bölümleri kasanın metniyle aynı, Satışlar ayın iadesini ayrı okur. Bozuk blok düşer, gün yazılır (sütun boş).
// Saf eşi: tests/iade-gunler-arasi.test.ts. Kafenin bugünkü çıktısı: tests/iade-kafe-sabit-db.test.ts.
//
// Kendi geçici veritabanını açar (IADE_TEST_DATABASE_URL'in sunucusunda), sonunda siler. Değişken yoksa atlanır.
// Çalıştırma: IADE_TEST_DATABASE_URL=postgres://ci:ci@localhost:5432/postgres npx tsx --test tests/iade-gunler-arasi-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

import { parsePosDay } from "../src/lib/asilpos/day";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import type { DB } from "../src/server/db";
import * as s from "../src/server/db/schema";

import { seedBranches } from "./helpers/subeler";

const SERVER_URL = process.env.IADE_TEST_DATABASE_URL;
const DB_NAME = `laffogato_iade_gun_${process.pid}`;
const NOW = new Date("2026-10-27T00:30:00+03:00");
const DAY = "2026-10-26";
const SWITCH = "2026-10-01";
const fixture = (name: string) => readFileSync(join(process.cwd(), "tests/fixtures", name), "utf8");
const IADELI = JSON.parse(fixture("asilpos-gun-iade.json")) as Record<string, unknown> & { iadeler: Record<string, unknown> };
const KASA_METNI = fixture("iade-kasa-metni.golden.txt");
const sp = (x: string) => x.replace(/ /g, " ");
/** Tuzla'nın gövdesi: tutarsız iade bloğu (Σ yol ≠ toplam) ve kendi kasa hareketi kimlikleri */
const TUZLA = {
  ...IADELI,
  sube: "tuzla",
  iadeler: { ...IADELI.iadeler, total: 251 },
  cashMoves: (IADELI.cashMoves as { id: string }[]).map((m) => ({ ...m, id: `${m.id.slice(0, -1)}T` })),
};

describe("önceki gün iadeleri: veritabanında kabul, saklama, kasa ve Satışlar", { skip: !SERVER_URL && "IADE_TEST_DATABASE_URL yok" }, () => {
  let admin: postgres.Sql;
  let db: DB;
  const sent: { subject: string; text: string; html: string }[] = [];
  const realFetch = globalThis.fetch;

  before(async () => {
    admin = postgres(SERVER_URL!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${DB_NAME}`);
    const url = new URL(SERVER_URL!);
    url.pathname = `/${DB_NAME}`;
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      AUTH_SECRET: "iade-gun-testi-icin-en-az-otuz-iki-karakterlik-anahtar",
      RESEND_API_KEY: "re_test_iade_gun",
    });
    delete process.env.LAFFOGATO_URL;
    const require = createRequire(import.meta.url);
    const stub = (id: string, exports: unknown) => {
      const p = require.resolve(id);
      require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
    };
    stub("server-only", {});
    stub("next/cache", { ...require("next/cache"), refresh: () => {}, revalidatePath: () => {}, revalidateTag: () => {} });
    db = (await import("../src/server/db")).getDb();
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedBranches(db);
    await db.update(s.branches).set({ posSource: "asilpos" }).where(eq(s.branches.id, "tuzla"));
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    for (const id of ["tuzla", "marina"]) await db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, id, { switchDay: SWITCH }, "İade testi"));
    const { saveCashSettings } = await import("../src/server/data/cash-reports");
    await saveCashSettings({ recipients: ["sahip@ornek.com"], emailEnabled: true, whatsapp: null }, "tuzla");
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const href = String(input instanceof Request ? input.url : input);
      if (href.startsWith("https://api.resend.com/")) {
        const body = JSON.parse(String(init?.body)) as { subject: string; text: string; html: string };
        sent.push({ subject: body.subject, text: body.text, html: body.html });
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

  test("kabul: blok kendi sütununda ve sürüm geçmişinde; tutarsız blok düşer, gün yazılır", async () => {
    const { storePosDay } = await import("../src/server/asilpos/ingest");
    const marina = parsePosDay(JSON.stringify(IADELI), NOW);
    assert.ok(marina.ok);
    const warns: string[] = [];
    const orig = console.warn;
    console.warn = (...a: unknown[]) => void warns.push(a.map(String).join(" "));
    let tuzla;
    try {
      tuzla = parsePosDay(JSON.stringify(TUZLA), NOW);
    } finally {
      console.warn = orig;
    }
    assert.ok(tuzla.ok);
    assert.equal(tuzla.data.iadeler, undefined);
    assert.ok(warns.some((w) => w.includes("iadeler (payments: custom)")), warns.join(" | "));
    const r1 = await storePosDay(db, marina.data, NOW, "marina");
    assert.equal(tuzla.iadelerOkunamadi, "payments: custom");
    // Uç gibi (receivePosDay): okunamayan bloğun nedeni saklanır
    const r2 = await storePosDay(db, tuzla.data, NOW, "tuzla", { iadelerOkunamadi: tuzla.iadelerOkunamadi });
    for (const r of [r1, r2]) assert.equal((r as { ok?: boolean }).ok ?? true, true, JSON.stringify(r));
    const rows = await db.select({ branchId: s.posDayReports.branchId, iadeler: s.posDayReports.iadeler, z: s.posDayReports.z }).from(s.posDayReports).where(eq(s.posDayReports.date, DAY));
    const of = (id: string) => rows.find((x) => x.branchId === id)!;
    assert.deepEqual(of("marina").iadeler, marina.data.iadeler);
    // Okunamayan blok: bloğun yerine işaret (okuyucular blok saymaz), işlem geçmişinde kayıt (neden; tutar yok)
    assert.deepEqual(of("tuzla").iadeler, { okunamadi: "payments: custom" });
    const logs = await db.select({ action: s.activityLog.action, detail: s.activityLog.detail, branchId: s.activityLog.branchId }).from(s.activityLog).where(eq(s.activityLog.action, "Önceki gün iadeleri okunamadı (AsilPOS)"));
    assert.equal(logs.length, 1);
    assert.equal(logs[0].branchId, "tuzla");
    assert.match(logs[0].detail ?? "", /blok tutmadı \(neden: payments: custom\), gün yazıldı; nakit iade olması gerekenden düşülmedi/);
    // Ciro alanları iadeden etkilenmez
    assert.equal((of("marina").z as { zTotal: number }).zTotal, 3544);
    const [rev] = await db.select({ body: s.posDayRevisions.body }).from(s.posDayRevisions).where(and(eq(s.posDayRevisions.date, DAY), eq(s.posDayRevisions.branchId, "marina")));
    assert.deepEqual((rev.body as { iadeler?: unknown }).iadeler, marina.data.iadeler);
  });

  test("okuyucular: ön doldurmanın olması gerekeni kasanınki, gün ekranında iade bölümleri", async () => {
    const day = await import("../src/server/data/asilpos-day");
    const { computeCash } = await import("../src/lib/cash-report");
    const tek = await day.loadAsilposDay(DAY, db, "marina");
    assert.ok(tek);
    assert.deepEqual(tek.till, { spent: 120, handed: 200, iade: 112.3 });
    assert.equal(tek.iadeler?.count, 3);
    const v = tek.prefill.values;
    const n = (k: keyof typeof v) => Number(v[k]?.value ?? 0);
    const c = computeCash({
      zTotal: n("zTotal"),
      cash: n("cash"),
      card: n("card"),
      mealCard: n("mealCard"),
      online: n("online"),
      other: n("other"),
      openingCash: n("openingCash"),
      cashIn: n("cashIn"),
      cashOut: n("cashOut"),
      countedCash: n("countedCash"),
      handedOver: 0,
      bankPos: null,
    });
    assert.equal(c.expectedCash, 1587.7);
    assert.equal(c.cashDiff, 0);
    const ay = await day.loadKasaAsilposDays("2026-10-01", "2026-10-31", db);
    assert.equal(ay(DAY, "marina").day?.till.iade, 112.3);
    assert.ok(ay(DAY, "tuzla").day);
    assert.equal(ay(DAY, "tuzla").day?.till.iade, undefined);
    assert.equal("iadeler" in ay(DAY, "tuzla").day!, false);
    const detay = await day.loadAsilposDayDetail(DAY, db, "marina");
    assert.deepEqual(detay?.sections.slice(0, 2).map((x) => x.title), ["Önceki gün iadeleri (AsilPOS)", "İade belgeleri (AsilPOS)"]);
    const tuzla = await day.loadAsilposDayDetail(DAY, db, "tuzla");
    assert.equal(tuzla?.sections.some((x) => x.title.includes("iade")), false);
  });

  test("gün sonu: otomatik rapor kasanın beklenen nakdiyle tutar, nakit iade Kasadan çıkanlar'a yazılmaz, e-posta ve metin kasanınki gibi", async () => {
    const gun = await import("../src/server/asilpos/gun-sonu");
    const { computeCash } = await import("../src/lib/cash-report");
    const { reportTextSections } = await import("../src/server/cash/report-email");
    const { cashReportExtras } = await import("../src/server/data/cash-photos");
    const bas = sent.length;
    await gun.runAsilposDayEnd(db, DAY, "marina", NOW, { noPavoWait: true });
    const [rep] = await db.select().from(s.cashReports).where(and(eq(s.cashReports.date, DAY), eq(s.cashReports.branchId, "marina")));
    assert.ok(rep, "rapor yazıldı");
    assert.equal(rep.cashOut, 432.3);
    assert.equal(rep.cashOutNote, "Buz, teslim (Patron), Önceki gün nakit iadesi");
    const c = computeCash(rep);
    assert.equal(c.expectedCash, 1587.7);
    assert.equal(c.cashDiff, 0);
    // Kasadan çıkanlar yalnız AsilPOS'un harcama ve teslimi; iade satırı yok, Aylık harcamalar'da iade yok
    const outs = await db.select({ kind: s.cashOuts.kind, amount: s.cashOuts.amount, description: s.cashOuts.description }).from(s.cashOuts).where(and(eq(s.cashOuts.date, DAY), eq(s.cashOuts.branchId, "marina")));
    assert.deepEqual(outs.map((o) => [o.kind, o.amount]).sort(), [["harcama", 120], ["teslim", 200]]);
    const expenses = await db.select({ amount: s.expenseEntries.amount, description: s.expenseEntries.description }).from(s.expenseEntries);
    assert.equal(expenses.some((e) => e.amount === 112.3 || /iade/i.test(e.description ?? "")), false);
    // Fişsiz çıkış yok (nakit iadenin fişi iade belgesi)
    const extras = await cashReportExtras(rep);
    assert.equal(extras.unreceipted ?? null, null);
    assert.equal(extras.iadeler?.count, 3);
    // Kayıtlı raporun metni: iade ve kasa bölümleri kasanın metniyle aynı
    const metin = await reportTextSections(rep, "Marina", ANA_PARA_BICIMI);
    const kasaBlock = (title: string) => KASA_METNI.split("\n\n").find((b) => b.startsWith(title));
    assert.equal(metin.find((x) => x.key === "iade")?.lines.join("\n"), kasaBlock("*Önceki gün iadeleri*"));
    assert.equal(metin.find((x) => x.key === "kasa")?.lines.join("\n"), kasaBlock("*Kasa (nakit)*"));
    // Gün sonu e-postası: iade bölümü bir kez, olması gereken kasanınki, belgeler ek bölümde
    const mails = sent.slice(bas);
    assert.equal(mails.length, 1);
    const t = sp(mails[0].text);
    assert.equal(t.split("Önceki gün iadeleri").length - 1, 1, t);
    assert.ok(t.includes("= Olması gereken: 1.587,70 ₺"), t);
    assert.ok(t.includes("İade belgeleri (AsilPOS)"), t);
    assert.ok(mails[0].subject.includes("tutuyor"), mails[0].subject);
  });

  test("okunamayan blok: otomatik raporun notu ve gün sonu e-postası söyler (AsilPOS'un olması gerekeni)", async () => {
    const gun = await import("../src/server/asilpos/gun-sonu");
    const { IADELER_OKUNAMADI_BASLIGI, IADELER_OKUNAMADI_TEXT } = await import("../src/lib/asilpos/iadeler");
    const bas = sent.length;
    await gun.runAsilposDayEnd(db, DAY, "tuzla", NOW, { noPavoWait: true });
    const [rep] = await db.select().from(s.cashReports).where(and(eq(s.cashReports.date, DAY), eq(s.cashReports.branchId, "tuzla")));
    assert.ok(rep, "rapor yazıldı");
    // Nakit iade düşülemedi (rakamlar iadesiz gün gibi); not bunu söyler
    assert.equal(rep.cashOut, 320);
    assert.ok(rep.note?.includes(IADELER_OKUNAMADI_TEXT), rep.note ?? "");
    const mails = sent.slice(bas);
    assert.equal(mails.length, 1);
    const t = sp(mails[0].text);
    assert.ok(t.includes(IADELER_OKUNAMADI_BASLIGI), t);
    assert.ok(t.includes("AsilPOS'ta olması gereken") && t.includes("1.587,70 ₺"), t);
    assert.ok(mails[0].html.includes(IADELER_OKUNAMADI_BASLIGI), "e-postanın HTML'i de");
    // Asistanın okuyucusu: Marina'da blok, Tuzla'da okunamadı işareti
    const { loadAsilposDayEnd } = await import("../src/server/data/asilpos-day-end");
    const marina = await loadAsilposDayEnd(DAY, "marina", db);
    assert.equal(typeof marina?.iadeler === "object" ? marina.iadeler.count : null, 3);
    assert.equal((await loadAsilposDayEnd(DAY, "tuzla", db))?.iadeler, "okunamadi");
  });

  test("muhasebe paketi: ayın önceki gün iadeleri ayrı (yalnız okunan blok), kasa satırları aynı", async () => {
    const { loadPackageData, packageFile } = await import("../src/server/muhasebe/paket");
    const d = await loadPackageData("2026-10", NOW);
    assert.deepEqual(d.iadeler?.map((r) => ({ ...r, vatText: sp(r.vatText) })), [
      { date: DAY, branch: "Marina", count: 3, total: 250, cash: 112.3, vat: 33.16, vatText: "KDV %10: matrah 102,09 ₺ · KDV 10,21 ₺; KDV %20: matrah 114,75 ₺ · KDV 22,95 ₺" },
    ]);
    const { data } = await packageFile("2026-10", NOW);
    assert.equal(data.iadeler?.length, 1);
    // İadesiz ay: alan yok
    const kasim = await loadPackageData("2026-11", NOW);
    assert.equal("iadeler" in kasim, false);
  });

  test("Satışlar: ayın iadesi ayrı (yalnız Marina), satış satırları değişmez", async () => {
    const { loadAsilposMonthSales } = await import("../src/server/data/asilpos-sales");
    const { withBranchScope } = await import("../src/server/branch-scope");
    const froms = { tuzla: SWITCH, marina: SWITCH };
    const marina = await withBranchScope("marina", () => loadAsilposMonthSales(db, froms));
    assert.deepEqual(marina.iadeler, [{ month: "2026-10", count: 3, total: 250, cash: 112.3, z: 3544 }]);
    const tuzla = await withBranchScope("tuzla", () => loadAsilposMonthSales(db, froms));
    assert.equal("iadeler" in tuzla, false);
    const hepsi = await withBranchScope("hepsi", () => loadAsilposMonthSales(db, froms));
    assert.deepEqual(hepsi.iadeler, [{ month: "2026-10", count: 3, total: 250, cash: 112.3, z: 7088 }]);
    // Satış satırları iki şubede aynı (iade ciroya girmez)
    const sum = (x: typeof marina) => x.lines.reduce((a, l) => a + l.revenue, 0);
    assert.equal(sum(marina), sum(tuzla));
  });
});
