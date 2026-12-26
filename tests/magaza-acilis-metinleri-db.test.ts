// Mağazanın açılışında ekranın ve e-postanın doğru söylemesi, gerçek Postgres'te: Satışlar'ın ay kutusu AsilPOS'un
// indirimini ikinci kez düşmez (farklı liste yine uyarır); AsilPOS'un yazdığı raporun deneme e-postası alıcılara giden gün
// sonu e-postasının aynısı, kafenin elle girilen raporunda önceki biçim; İngilizce okuyana kasa raporu İngilizce, kayıt
// Türkçe; mağazada mağazanın sözleri; taslakken iptal edilen fişin okutmaları salt okunur görünür.
// Saf eşi: tests/magaza-acilis-metinleri.test.ts
//
// MAGAZA_ACILIS_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/magaza-acilis-metinleri-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, describe, mock, test } from "node:test";

import { and, eq, inArray, sql } from "drizzle-orm";
import { createElement, type ReactElement } from "react";

import { TEL_KART_ALANI } from "../src/lib/asilpos/eski-adlar";
import * as s from "../src/server/db/schema";

import { AKSAM, BUGUN, girisYap, KENYA, kur, SIMDI, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.MAGAZA_ACILIS_TEST_DATABASE_URL;
const DB_NAME = `laffogato_magaza_acilis_${process.pid}`;
const N = KENYA.id;

/** Mağazanın gün sonu: 29.011 KES, 1.925 KES indirim (satırlar indirimden sonra), bankaya teslim, önceki günün iadesi */
const magazaGunu = (date: string) => ({
  version: 1,
  source: "asilpos",
  revision: 1,
  sube: N,
  currency: "KES",
  date,
  z: {
    zNo: 12, receipts: 9, zTotal: 29_011, cash: 9_011, card: 20_000, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 1_925,
    openingCash: 2_000, cashOut: 0, countedCash: 6_611, handedOver: 4_000, cashDiff: 0, cashIn: 0, expectedCash: 6_611,
    vat: [{ rate: 16, code: "B", base: 25_009.48, vat: 4_001.52 }],
    openedAt: `${date}T05:00:00.000Z`, closedAt: `${date}T18:00:00.000Z`,
  },
  lines: [{ posName: "Mug", siteMenuId: null, slot: null, qty: 29, revenue: 29_011, gross: 30_936, isService: false, isAddon: false }],
  payments: [
    { name: "Cash", zField: "cash", channel: null, count: 5, amount: 9_011, kind: "nakit" },
    { name: "Card", zField: "card", channel: null, count: 4, amount: 20_000, kind: "kart" },
  ],
  ikram: [],
  iptal: [],
  cashMoves: [{ id: "01M5WDWP40S3V9J8M2N4P6Q8K1", kind: "teslim", amount: 4_000, description: "Bank", at: `${date}T15:00:00.000Z`, categoryId: null, recipient: "Banka" }],
  iadeler: {
    count: 1, total: 400, cash: 400,
    payments: [{ name: "Cash", zField: "cash", kind: "nakit", channel: null, count: 1, amount: 400 }],
    vat: [{ rate: 16, code: "B", base: 344.83, vat: 55.17 }],
    docs: [{ no: "R-000001", at: `${date}T11:00:00.000Z`, originalDate: "2026-11-20", originalZNo: 3, reason: "kusurlu", late: false, total: 400, lines: [{ name: "Mug", qty: 1, amount: 400, restock: false }] }],
  },
  collections: [],
  shiftCounts: [],
  discountLines: [],
});

describe("mağazanın açılışında ekran ve e-posta", { skip: !SERVER_URL && "MAGAZA_ACILIS_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  type Sayfa = (p: { params?: Promise<Record<string, string>>; searchParams: Promise<Record<string, string>> }) => unknown;
  const cizSayfa = async (yol: string, sp: Record<string, string> = {}, params: Record<string, string> = {}) => {
    const sayfa = (await import(`../src/app/panel/${yol}`)).default as Sayfa;
    return ciz(sayfa({ params: Promise.resolve(params), searchParams: Promise.resolve(sp) }) as ReactElement);
  };
  const sayfa = async (yol: string, sp?: Record<string, string>, params?: Record<string, string>) => metin(await cizSayfa(yol, sp, params)).replace(/[  ]/g, " ").replace(/\s+/g, " ");
  const dil = (v: "tr" | "en" | null) => o.db.update(s.users).set({ locale: v }).where(eq(s.users.id, o.users.admin));
  const rapor = async (branchId: string) => (await o.db.select().from(s.cashReports).where(and(eq(s.cashReports.date, o.seed.d1), eq(s.cashReports.branchId, branchId))))[0];

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verisiz");
    await o.db.update(s.branches).set({ sector: "ev_yasam", features: ["mobilpara", "barkod", "varyant", "stok"] }).where(eq(s.branches.id, N));
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, N, { switchDay: `${o.ay}-01` }, "Mağaza açılışı testi"));
    const { saveCashSettings } = await import("../src/server/data/cash-reports");
    await saveCashSettings({ recipients: ["kasa-nairobi@ornek.com"], emailEnabled: true }, N);
    const { parsePosDay } = await import("../src/lib/asilpos/day");
    const { storePosDay } = await import("../src/server/asilpos/ingest");
    const { runAsilposDayEnd } = await import("../src/server/asilpos/gun-sonu");
    const gun = parsePosDay(JSON.stringify(magazaGunu(o.seed.d1)), SIMDI);
    assert.ok(gun.ok, JSON.stringify(gun));
    assert.equal((gun as { iadelerOkunamadi?: string }).iadelerOkunamadi, undefined);
    await storePosDay(o.db, gun.data, SIMDI, N);
    const r = await runAsilposDayEnd(o.db, o.seed.d1, N, SIMDI, { noPavoWait: true });
    assert.deepEqual([r.report, r.email], ["written", "sent"], JSON.stringify(r));
    istemciKancalari("/panel");
  });

  after(async () => {
    await o?.kapat();
  });

  test("Satışlar: 1.925 KES indirimli ayda liste ile kasa tutar, uyarı yok; liste gerçekten farklıysa uyarır", async () => {
    await girisYap(o, o.users.admin, N);
    const dogru = await sayfa("satislar/page", { ay: o.ay });
    assert.match(dogru, /product list 29,011 KES − discounts 0 KES = 29,011 KES/);
    assert.doesNotMatch(dogru, /27,086/);
    const [satir] = await o.db.select({ id: s.posDailySales.id, revenue: s.posDailySales.revenue }).from(s.posDailySales).where(eq(s.posDailySales.branchId, N));
    await o.db.update(s.posDailySales).set({ revenue: 25_000 }).where(eq(s.posDailySales.id, satir.id));
    try {
      await girisYap(o, o.users.admin, N);
      const farkli = await sayfa("satislar/page", { ay: o.ay });
      assert.match(farkli, /product list 25,000 KES − discounts 0 KES = 25,000 KES · difference from the till revenue [-−]4,011 KES/);
    } finally {
      await o.db.update(s.posDailySales).set({ revenue: satir.revenue }).where(eq(s.posDailySales.id, satir.id));
    }
  });

  test("deneme e-postası, AsilPOS'un yazdığı raporda: giden gün sonu e-postasının aynısı (konusunda [Deneme]); kayıtlara dokunmaz", async () => {
    const { sendCashTestEmail } = await import("../src/server/actions/cash-report");
    const gercek = o.giden.find((e) => e.to.includes("kasa-nairobi@ornek.com"));
    assert.ok(gercek, "gerçek gün sonu e-postası gitti");
    // Hesapsız adres, İngilizce mağaza: e-posta mağazanın dilinde (docs/BILDIRIMLER.md › Alıcının dili)
    assert.match(gercek.text, /Returns from earlier days/);
    assert.doesNotMatch(`${gercek.text}${gercek.html}`, /Eski kasa|Old till/);
    const durum = async () => JSON.stringify([await o.db.select().from(s.asilposDayEnds), await o.db.select().from(s.notificationLog)]);
    const once = await durum();
    await girisYap(o, o.users.admin, N);
    const n = o.giden.length;
    const r = await sendCashTestEmail(N);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(o.giden.length, n + 1);
    const deneme = o.giden[n];
    assert.deepEqual(deneme, { ...gercek, subject: `[Test] ${gercek.subject}` });
    assert.equal(await durum(), once, "gün sonu ve bildirim kaydı aynı");
  });

  test("kafenin deneme e-postası: elle girilen raporda önceki biçim, AsilPOS'un yazdığı raporda gün sonu e-postasının aynısı", async () => {
    const { sendCashTestEmail } = await import("../src/server/actions/cash-report");
    const { renderCashReport } = await import("../src/server/notify/cash-report-template");
    const { cashReportsBetween } = await import("../src/server/data/cash-reports");
    const { withBranchScope } = await import("../src/server/branch-scope");
    const { listBranches } = await import("../src/server/branches");
    const { subeninParasi } = await import("../src/server/para");
    const { epostaMarkasiOf } = await import("../src/lib/eposta-marka");
    const { namedTill } = await import("../src/lib/branches");
    await girisYap(o, o.users.admin, "marina");
    const branches = await listBranches();
    for (const id of ["tuzla", "marina"]) {
      const [son] = await withBranchScope(id, () => cashReportsBetween("2000-01-01", "2026-11-25"));
      const eski = renderCashReport(son, { by: son.submittedByName, revision: 1, submittedAt: new Date(), para: subeninParasi(branches, id), branch: namedTill(branches, id), marka: epostaMarkasiOf(branches, id) });
      const r = await sendCashTestEmail(id);
      assert.ok(r.ok, JSON.stringify(r));
      const { subject, html, text } = o.giden.at(-1)!;
      assert.deepEqual({ subject, html, text }, { subject: `[Deneme] ${eski.subject}`, html: eski.html, text: eski.text }, id);
    }
    // Marina'nın AsilPOS'tan gelen günü: kafenin kendi gövdesi (Türk lirası)
    const { parsePosDay } = await import("../src/lib/asilpos/day");
    const { storePosDay } = await import("../src/server/asilpos/ingest");
    const { runAsilposDayEnd } = await import("../src/server/asilpos/gun-sonu");
    await o.db.delete(s.cashReports).where(eq(s.cashReports.branchId, "marina"));
    await o.db.delete(s.posDayReports).where(and(eq(s.posDayReports.branchId, "marina"), eq(s.posDayReports.date, o.seed.d1)));
    const gun = parsePosDay(readFileSync("tests/fixtures/asilpos-gun-iade.json", "utf8").replaceAll("2026-10-26", o.seed.d1), SIMDI);
    assert.ok(gun.ok, JSON.stringify(gun));
    await storePosDay(o.db, gun.data, SIMDI, "marina");
    const bas = o.giden.length;
    const res = await runAsilposDayEnd(o.db, o.seed.d1, "marina", SIMDI, { noPavoWait: true });
    assert.deepEqual([res.report, res.email], ["written", "sent"], JSON.stringify(res));
    const gercek = o.giden.slice(bas).find((e) => /^Kasa raporu KR-/.test(e.subject));
    assert.ok(gercek, "Marina'nın gün sonu e-postası");
    const r = await sendCashTestEmail("marina");
    assert.ok(r.ok, JSON.stringify(r));
    const deneme = o.giden.at(-1)!;
    assert.deepEqual([deneme.subject, deneme.text, deneme.html], [`[Deneme] ${gercek.subject}`, gercek.text, gercek.html]);
  });

  test("Kasa raporu İngilizce okuyana: gönderen, not ve 'Banka' İngilizce; kayıt ve Türkçe ekran aynı; yardım satırları mağazanın", async () => {
    const kayit = await rapor(N);
    assert.equal(kayit.submittedByName, "AsilPOS (otomatik)");
    assert.match(kayit.cashOutNote ?? "", /teslim \(Banka\)/);
    await dil("en");
    await girisYap(o, o.users.admin, N);
    for (const sp of [{ gun: o.seed.d1 }, { gun: o.seed.d1, gorunum: "ay" }, {}]) {
      const en = await sayfa("kasa/page", sp as Record<string, string>);
      for (const iz of [/Önceki gün nakit iadesi/, /AsilPOS \(otomatik\)/, /otomatik yazıldı/, /Handover · Banka/, /teslim \(Banka\)/, /Groceries|\bice\b|ingredients|Waste & comps/i]) assert.equal(iz.exec(en)?.[0] ?? null, null, `${JSON.stringify(sp)}: ${en.slice(Math.max(0, en.search(iz) - 80), en.search(iz) + 80)}`);
    }
    const gun = await sayfa("kasa/page", { gun: o.seed.d1 });
    assert.match(gun, /AsilPOS \(automatic\)/);
    assert.match(gun, /Handover · Bank\b/);
    assert.match(gun, /handover \(Bank\), Cash refunds for earlier days/);
    // İkram ve hasarlı ürün kartı mağazanın ekranına götürür
    const kart = await cizSayfa("kasa/page", { gun: o.seed.d1 });
    assert.match(metin(kart), /Comps and damaged items/);
    assert.match(kart, /href="\/panel\/magaza\/stok-cikisi"/);
    assert.doesNotMatch(kart, /href="\/panel\/zayi/);
    assert.match(gun, /Written automatically from the AsilPOS end of day\./);
    assert.match(gun, /Delivery, cleaning, repairs/);
    assert.match(await sayfa("kasa/teslim/page", { ay: o.ay }), /Bank\b/);
    // Kafe aynı ekranda kendi sözleriyle
    await girisYap(o, o.users.admin, "marina");
    const kafe = await cizSayfa("kasa/page", { gun: o.seed.d1 });
    assert.match(metin(kafe), /Groceries, ice, repairs/);
    assert.match(metin(kafe), /Waste & comps/);
    assert.match(kafe, /href="\/panel\/zayi\?gun=/);
    await dil("tr");
    await girisYap(o, o.users.admin, N);
    const tr = await sayfa("kasa/page", { gun: o.seed.d1 });
    assert.match(tr, /AsilPOS \(otomatik\)/);
    assert.match(tr, /Teslim · Banka/);
    assert.match(tr, /AsilPOS gün sonundan otomatik yazıldı\./);
    assert.deepEqual(await rapor(N), kayit, "kayıt değişmedi");
  });

  test("düzeltilen günün deneme e-postası son giden e-postayla aynı ('düzeltildi')", async () => {
    const { sendCashTestEmail } = await import("../src/server/actions/cash-report");
    const { parsePosDay } = await import("../src/lib/asilpos/day");
    const { storePosDay } = await import("../src/server/asilpos/ingest");
    const { runAsilposDayEnd } = await import("../src/server/asilpos/gun-sonu");
    const g = magazaGunu(o.seed.d1);
    const gun = parsePosDay(JSON.stringify({ ...g, revision: 2, z: { ...g.z, receipts: 10 } }), SIMDI);
    assert.ok(gun.ok, JSON.stringify(gun));
    await storePosDay(o.db, gun.data, SIMDI, N);
    const r = await runAsilposDayEnd(o.db, o.seed.d1, N, SIMDI, { noPavoWait: true });
    assert.deepEqual([r.report, r.email], ["updated", "sent"], JSON.stringify(r));
    const gercek = o.giden.at(-1)!;
    assert.match(gercek.subject, / · corrected$/);
    await girisYap(o, o.users.admin, N);
    assert.ok((await sendCashTestEmail(N)).ok);
    assert.deepEqual(o.giden.at(-1), { ...gercek, subject: `[Test] ${gercek.subject}` });
  });

  /** Günün rapor, gün sonu ve e-posta kayıtlarını siler: aynı gün baştan gelsin */
  const gunuSil = async (branchId: string) => {
    for (const t of ["cash_reports", "pos_day_reports", "pos_day_revisions", "asilpos_day_ends", "cash_outs"])
      await o.db.execute(sql`delete from ${sql.identifier(t)} where branch_id = ${branchId} and date = ${o.seed.d1}`);
    await o.db.delete(s.notificationLog).where(eq(s.notificationLog.branchId, branchId));
  };
  /** Gövdeyi alır, gün sonunu işler; giden son e-posta */
  const isle = async (govde: object, branchId: string, opts?: { noPavoWait: true }) => {
    const { parsePosDay } = await import("../src/lib/asilpos/day");
    const { storePosDay } = await import("../src/server/asilpos/ingest");
    const { runAsilposDayEnd } = await import("../src/server/asilpos/gun-sonu");
    const gun = parsePosDay(JSON.stringify(govde), SIMDI);
    assert.ok(gun.ok, JSON.stringify(gun));
    await storePosDay(o.db, gun.data, SIMDI, branchId);
    const r = await runAsilposDayEnd(o.db, o.seed.d1, branchId, SIMDI, opts);
    return { sonuc: [r.report, r.email], giden: o.giden.findLast((e) => /gün sonu|^Kasa raporu|^Cash report/i.test(e.subject)) };
  };
  const denemeAyni = async (branchId: string, gercek: Ortam["giden"][number] | undefined, cumle: RegExp) => {
    const { sendCashTestEmail } = await import("../src/server/actions/cash-report");
    assert.ok(gercek, "gerçek e-posta");
    assert.match(gercek.text, cumle);
    await girisYap(o, o.users.admin, branchId);
    const r = await sendCashTestEmail(branchId);
    assert.ok(r.ok, JSON.stringify(r));
    const { subject, text, html } = o.giden.at(-1)!;
    assert.deepEqual({ subject, text, html }, { subject: `[${branchId === N ? "Test" : "Deneme"}] ${gercek.subject}`, text: gercek.text, html: gercek.html });
  };
  // Mağaza İngilizce şube: hesapsız alıcısına e-posta İngilizce
  const YAZILDI = /The cash report was written automatically from AsilPOS/;
  const GUNCELLENDI = /Kasa raporu AsilPOS'un düzeltmesiyle güncellendi|The cash report was updated with the correction from AsilPOS/;

  test("raporu değiştirmeyen son düzeltmenin deneme e-postası: giden e-postanın cümlesiyle", async () => {
    const g = magazaGunu(o.seed.d1);
    const r = await isle({ ...g, revision: 3, z: { ...g.z, receipts: 10 }, payments: g.payments.map((p) => (p.name === "Card" ? { ...p, name: "Card machine" } : p)) }, N, { noPavoWait: true });
    assert.deepEqual(r.sonuc, ["unchanged", "sent"]);
    await denemeAyni(N, r.giden, YAZILDI);
  });

  test("ilk e-postası düşen günün düzeltmesi: deneme e-postası gidenle aynı ('düzeltmesiyle güncellendi', konusunda 'düzeltildi' yok)", async () => {
    await gunuSil(N);
    const g = magazaGunu(o.seed.d1);
    const once = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ name: "validation_error", message: "deneme" }), { status: 422 })) as typeof fetch;
    try {
      assert.deepEqual((await isle(g, N, { noPavoWait: true })).sonuc, ["written", "failed"]);
    } finally {
      globalThis.fetch = once;
    }
    const r = await isle({ ...g, revision: 2, z: { ...g.z, receipts: 11 } }, N, { noPavoWait: true });
    assert.deepEqual(r.sonuc, ["updated", "sent"]);
    assert.doesNotMatch(r.giden!.subject, /düzeltildi|corrected/);
    await denemeAyni(N, r.giden, GUNCELLENDI);
  });

  /** Kayıtlı raporu yöneticinin formundan yeniden gönderir (yalnız verilen alanlar değişir) */
  const formdanGonder = async (branchId: string, degisen: object) => {
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const k = await rapor(branchId);
    await girisYap(o, o.users.admin, branchId);
    const r = await submitCashReport({
      date: k.date, branchId, zNo: k.zNo, receipts: k.receipts, zTotal: k.zTotal, cash: k.cash, card: k.card, mealCard: k.mealCard, online: k.online, other: k.other,
      openingCash: k.openingCash, cashIn: k.cashIn, cashOut: k.cashOut, cashOutNote: k.cashOutNote, countedCash: k.countedCash, handedOver: k.handedOver, bankPos: k.bankPos,
      offRevenue: k.offRevenue, discounts: k.discounts, note: k.note, revision: k.revision, ...degisen,
    });
    assert.ok(r.ok, JSON.stringify(r));
  };

  test("kişinin düzelttiği 'Neye çıktı' notu, AsilPOS günü sonra düzeltse de yazıldığı gibi görünür; sistemin notu çevrilir", async () => {
    const NOT = "teslim, teslim (kargocu), Önceki gün nakit iadesi";
    await gunuSil(N);
    const g = magazaGunu(o.seed.d1);
    assert.deepEqual((await isle(g, N, { noPavoWait: true })).sonuc, ["written", "sent"]);
    await dil("en");
    const oku = async () => {
      await girisYap(o, o.users.admin, N);
      return `${await sayfa("kasa/page", { gun: o.seed.d1 })} ${await sayfa("kasa/page", { gorunum: "ay", ay: o.ay })}`;
    };
    // Yönetici yalnız gün notunu yazar: "Neye çıktı" yine sistemin, satırlar değişse de çevrilir
    const teslim = and(eq(s.cashOuts.branchId, N), eq(s.cashOuts.date, o.seed.d1));
    await formdanGonder(N, { note: "Bakıldı" });
    await o.db.update(s.cashOuts).set({ store: "Grace" }).where(teslim);
    assert.match(await oku(), /handover \(Bank\), Cash refunds for earlier days/);
    await o.db.update(s.cashOuts).set({ store: "Banka" }).where(teslim);
    await formdanGonder(N, { cashOutNote: NOT });
    assert.equal((await isle({ ...g, revision: 2, z: { ...g.z, receipts: 11 } }, N, { noPavoWait: true })).sonuc[0], "updated");
    const kayit = await rapor(N);
    assert.deepEqual([kayit.submittedByName, kayit.cashOutNote], ["AsilPOS (otomatik)", NOT]);
    const en = await oku();
    assert.ok(en.includes(NOT), en);
    assert.doesNotMatch(en, /handover \(kargocu\)|Cash refunds for earlier days/);
    await dil(null);
  });

  test("kişinin düzelttiği AsilPOS raporunun deneme e-postası: alıcılara son giden Kasa raporu e-postası", async () => {
    await gunuSil(N);
    const { sonuc } = await isle(magazaGunu(o.seed.d1), N, { noPavoWait: true });
    assert.deepEqual(sonuc, ["written", "sent"]);
    await formdanGonder(N, { countedCash: 6_500, note: "Bozuk para eksik" });
    const gercek = o.giden.at(-1)!;
    assert.match(gercek.subject, /short \(updated\)$/);
    assert.doesNotMatch(gercek.text, YAZILDI);
    await denemeAyni(N, gercek, /Bozuk para eksik/);
  });

  test("mağazada elle girilen raporun ve ilk rapordan önceki örneğin deneme e-postası: eski kasa, yemek kartı ve yazarkasa yok", async () => {
    const KAFENIN = /Eski kasa|Yemek kartı|Yazarkasa|Banka POS|KDV dökümü|süt|old till|meal card|cash register|card terminal|VAT breakdown|milk/i;
    await gunuSil(N);
    const { sendCashTestEmail } = await import("../src/server/actions/cash-report");
    await girisYap(o, o.users.admin, N);
    assert.ok((await sendCashTestEmail(N)).ok, "örnek rapor");
    const ornek = o.giden.at(-1)!;
    assert.match(ornek.subject, /^\[Test\] Cash report KR-\d+ · Nairobi · .* · 20\sKES short$/);
    assert.match(ornek.text, /AsilPOS end of day \(Z\)/);
    assert.match(ornek.text, /Example report/);
    assert.equal(KAFENIN.exec(`${ornek.text} ${ornek.html}`)?.[0] ?? null, null);
    // Gün sonu gelmeden elle girilen rapor: gerçek e-postanın aynısı
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const r = await submitCashReport({
      date: o.seed.d1, branchId: N, zNo: "12", receipts: 9, zTotal: 29_011, cash: 9_011, card: 20_000, mealCard: 0, online: 0, other: 0, openingCash: 2_000, cashIn: 0, cashOut: 0,
      cashOutNote: null, countedCash: 11_011, handedOver: 0, bankPos: null, offRevenue: null, discounts: null, note: "Elle girildi", revision: 0,
    });
    assert.ok(r.ok, JSON.stringify(r));
    const gercek = o.giden.at(-1)!;
    assert.equal(KAFENIN.exec(gercek.text)?.[0] ?? null, null);
    await denemeAyni(N, gercek, /Elle girildi/);
    await gunuSil(N);
  });

  test("Kasa raporu'nun hasar kartı: Stok çıkışı tamamlansa da 'girilmedi' ya da 'yok' demez, ikramı hasar saymaz; kasiyer de Stok çıkışı'na gider", async () => {
    await gunuSil(N);
    const g = magazaGunu(o.seed.d1);
    assert.deepEqual((await isle({ ...g, ikram: [{ posName: "Mug", siteMenuId: null, slot: null, qty: 1, menuValue: 1_000, reason: "İkram" }] }, N, { noPavoWait: true })).sonuc, ["written", "sent"]);
    const b = await import("../src/server/perakende/stok-belgesi");
    await o.db.insert(s.perakendeUrunler).values({ branchId: N, ad: "Deneme Fincan", sku: "DF-1", barkod: "8680000000020", fiyat: 50_000 });
    const kisi = { id: o.users.admin, name: "Yönetici", role: "admin", branchId: null } as never;
    const cikis = await b.belgeAc(kisi, N, { tur: "cikis", neden: "hasar", not: "Kırıldı" }, o.db);
    await b.okutmalariYaz(kisi, cikis.id, { cihaz: "telefon-hasar-1", cihazAdi: "Telefon", gonderim: SIMDI.toISOString(), olaylar: [{ id: randomUUID(), zaman: SIMDI.toISOString(), adet: 1, barkod: "8680000000020" }] }, o.db);
    await b.belgeyiTamamla(kisi, cikis.id, o.db);
    await o.db.update(s.magazaStokBelgeleri).set({ durum: "uygulandi", uygulandiAt: SIMDI }).where(eq(s.magazaStokBelgeleri.id, cikis.id));
    const DURUM = /(?:Damaged|Comps and damaged items|thrown away)[^.]{0,12}· (?:not entered|none)/i;
    await dil("en");
    await girisYap(o, o.users.admin, N);
    const yonetici = await sayfa("kasa/page", { gun: o.seed.d1 });
    assert.match(yonetici, /Comps and damaged items/);
    assert.match(yonetici, /Comps: 1× Mug/);
    assert.match(yonetici, /Scan anything broken or thrown away in Stock removal/);
    assert.equal(DURUM.exec(yonetici)?.[0] ?? null, null);
    const [kasiyer] = await o.db.insert(s.users).values({ name: "Hasar Kasiyeri", email: "hasar@ornek.com", role: "staff", branchId: N, passwordHash: "x", locale: "en" }).returning({ id: s.users.id });
    await girisYap(o, kasiyer.id, N);
    // Bugün gün sonu yok, dün var: ikisinde de aynı yönerge
    for (const sp of [{ gun: o.seed.d1 }, {}, { gun: "2026-11-15" }]) {
      const html = await cizSayfa("kasa/page", sp as Record<string, string>);
      const yazi = metin(html).replace(/\s+/g, " ");
      const ad = `${JSON.stringify(sp)}: ${yazi}`;
      assert.match(html, /href="\/panel\/magaza\/stok-cikisi"/, ad);
      assert.match(yazi, /Scan anything broken or thrown away in Stock removal/, ad);
      assert.doesNotMatch(yazi, /waste in AsilPOS/, ad);
      assert.equal(DURUM.exec(yazi)?.[0] ?? null, null, ad);
    }
    // Kafede satır aynı
    await o.db.update(s.users).set({ locale: "en" }).where(eq(s.users.id, o.users.marinaStaff));
    await girisYap(o, o.users.marinaStaff, "marina");
    assert.match(await sayfa("kasa/page"), /AsilPOS day: enter expenses, comps and waste in AsilPOS/);
    await o.db.update(s.users).set({ locale: null }).where(eq(s.users.id, o.users.marinaStaff));
    await dil(null);
  });

  test("Marina'da Pavo'yu bekleyen e-posta: sonuçla gelen gönderim raporu günceller, deneme e-postası gidenle aynı", async () => {
    await gunuSil("marina");
    const { bankPos, ...g } = JSON.parse(readFileSync("tests/fixtures/asilpos-gun-iade.json", "utf8").replaceAll("2026-10-26", o.seed.d1));
    assert.deepEqual((await isle({ ...g, bankPosPending: true }, "marina")).sonuc, ["written", "waiting"]);
    const r = await isle({ ...g, revision: 2, bankPos: { ...bankPos, status: "ok", pavoCard: 680, [TEL_KART_ALANI]: 680, diff: 0, message: null, errorCode: null }, bankPosPending: false }, "marina");
    assert.deepEqual(r.sonuc, ["updated", "sent"]);
    await denemeAyni("marina", r.giden, GUNCELLENDI);
  });

  test("Türkiye'nin cihazı olmayan mağazada personel gün sonundan önce: Kasa, Bugün ve zil Pavo'yu ve fotoğrafı söylemez; Marina'da söyler", async () => {
    const [kasiyer] = await o.db.insert(s.users).values({ name: "Mağaza Kasiyeri", email: "kasiyer@ornek.com", role: "staff", branchId: N, passwordHash: "x", locale: "en" }).returning({ id: s.users.id });
    mock.timers.setTime(AKSAM.getTime());
    try {
      await girisYap(o, kasiyer.id, N);
      const kasa = await sayfa("kasa/page");
      assert.match(kasa, /At closing, press Close the day in AsilPOS; the report comes from AsilPOS\./);
      const bugun = await sayfa("bugun/page");
      assert.match(bugun, /the report comes from AsilPOS/);
      const { kasaBell } = await import("../src/server/bell/kasa");
      const { requireUser } = await import("../src/server/auth/dal");
      const zil = async () => (await kasaBell(await requireUser())).find((n) => n.id.startsWith("kasa-bekliyor-"))?.body;
      assert.equal(await zil(), "At closing, press Close the day in AsilPOS; the report comes from AsilPOS");
      for (const t of [kasa, bugun]) assert.doesNotMatch(t, /Pavo|end-of-day slip/);
      await girisYap(o, o.users.marinaStaff, "marina");
      assert.match((await zil()) ?? "", /sonra Pavo'nun gün sonu fişinin fotoğrafını ekleyin$/);
      assert.match(await sayfa("kasa/page"), /Pavo'nun gün sonu fişinin/);
    } finally {
      mock.timers.setTime(SIMDI.getTime());
    }
  });

  test("geçiş günü ileri alınınca: aradaki günün ürün satışı düşer, yazılmış Kasa raporu kalır ve sayılır; mağazanın iletisi eski kasa demez", async () => {
    const { writeAsilposSwitchDay } = await import("../src/server/asilpos/admin");
    const yonetici = { id: o.users.admin, name: "Yönetici", role: "admin" as const };
    await dil("en");
    const yaz = async (gun: string | null) => (await writeAsilposSwitchDay(o.db, yonetici, N, gun, BUGUN))?.tr.replace(/\s/g, " ");
    const oku = async () => {
      await girisYap(o, o.users.admin, N);
      return { satis: await sayfa("satislar/page", { ay: o.ay }), kasa: await sayfa("kasa/page", { gorunum: "ay", ay: o.ay }) };
    };
    const kayit = await rapor(N);
    const once = await oku();
    assert.match(once.satis, /product list 29,011 KES/);
    assert.match(once.kasa, /29,011 KES/);
    try {
      assert.equal(await yaz("2026-12-01"), "Nairobi: AsilPOS'a geçiş günü: 1 Kasım 2026 → 1 Aralık 2026");
      const sonra = await oku();
      assert.doesNotMatch(sonra.satis, /product list 29,011 KES/);
      assert.match(sonra.kasa, /29,011 KES/, "yazılmış rapor sayılır");
      assert.deepEqual(await rapor(N), kayit);
      assert.equal(await yaz(null), "Nairobi: AsilPOS'a geçiş günü: 1 Aralık 2026 → yok");
    } finally {
      await yaz(`${o.ay}-01`);
    }
  });

  test("Kontrol listeleri'nin ve Hatırlatıcılarım'ın bağlam satırı ve konsolun geçiş günü onayı mağazada mağazanın sözleriyle", async () => {
    await dil("tr");
    await girisYap(o, o.users.admin, N);
    for (const s of ["kontrol/page", "hatirlaticilarim/page"]) {
      await girisYap(o, o.users.admin, N);
      assert.match(await cizSayfa(s), /max-sm:hidden[^>]*>Mağaza<\/p>/, s);
      await girisYap(o, o.users.admin, "marina");
      assert.match(await cizSayfa(s), /max-sm:hidden[^>]*>Kafe<\/p>/, s);
    }
    const { subeIslemVerisi } = await import("../src/server/sube-islemleri");
    const { switchEffects } = await import("../src/lib/asilpos/switch");
    const etkiler = async (id: string) => (await subeIslemVerisi(id, o.db, SIMDI))?.gecis?.effects;
    // Pencerenin kalanı Türkçe: maddeler de, yöneticinin dili ne olursa olsun
    await dil("en");
    await girisYap(o, o.users.admin, N);
    assert.deepEqual(await etkiler(N), switchEffects({ branchName: "Nairobi", modposNames: [], stockEstimate: true, isTuru: "perakende" }));
    await dil("tr");
    assert.deepEqual(await etkiler("marina"), switchEffects({ branchName: "Marina", modposNames: ["Tuzla"], stockEstimate: true }));
    // Alanın ipucu onay penceresiyle aynı şeyi söyler: yazılmış rapor sayılır, "hiçbir hesaba girmez" denmez (kafede de)
    const { AsilposSwitchDayForm } = await import("../src/components/sube-islemleri/gecis-gunu");
    const ipucu = async (id: string) => metin(await ciz(createElement(AsilposSwitchDayForm, { branchId: id, ...(await subeIslemVerisi(id, o.db, SIMDI))!.gecis! })));
    for (const id of [N, "marina"]) assert.match(await ipucu(id), /Boş kalırsa AsilPOS'tan gelen günler deneme sayılır: ürün satışları sayılmaz, Kasa raporu yazılmaz\. Yazılmış Kasa raporları kalır ve sayılır; denemeyse silin\./, id);
  });

  test("taslakken iptal edilen mal kabul ve stok çıkışı: okutmalar salt okunur görünür", async () => {
    const b = await import("../src/server/perakende/stok-belgesi");
    const [tabak] = await o.db
      .insert(s.perakendeUrunler)
      .values({ branchId: N, ad: "Deneme Tabak", sku: "DT-1", barkod: "8680000000013", fiyat: 50_000 })
      .returning({ id: s.perakendeUrunler.id });
    const kisi = { id: o.users.admin, name: "Yönetici", role: "admin", branchId: null } as never;
    const okut = async (id: number, barkodlar: string[]) =>
      b.okutmalariYaz(kisi, id, { cihaz: "telefon-acilis-1", cihazAdi: "Telefon", gonderim: SIMDI.toISOString(), olaylar: barkodlar.map((barkod) => ({ id: randomUUID(), zaman: SIMDI.toISOString(), adet: 1, barkod })) }, o.db);
    const mk = await b.belgeAc(kisi, N, { tur: "mal_kabul", kaynakTur: "duzeltme", not: "Açılış" }, o.db);
    await okut(mk.id, ["8680000000013", "8680000000013", "8680000009999"]);
    await b.belgeyiIptalEt(kisi, mk.id, "Yanlış açıldı", o.db);
    const cikis = await b.belgeAc(kisi, N, { tur: "cikis", neden: "hasar", not: "Kırıldı" }, o.db);
    await okut(cikis.id, ["8680000000013"]);
    await b.belgeyiIptalEt(kisi, cikis.id, "Ürün bulundu", o.db);
    for (const [id, adet, okutma] of [[mk.id, 2, 3], [cikis.id, 1, 1]] as const) {
      const d = await b.belgeGetir(kisi, id, o.db);
      assert.equal(d.belge.durum, "iptal");
      assert.deepEqual(d.satirlar.map((x) => [x.urunId, x.sayilan]), [[tabak.id, adet]]);
      assert.equal(d.okutma, okutma);
    }
    // Ekran: okutulan ürün ve bilinmeyen barkod var, eylem yok
    await dil("en");
    await girisYap(o, o.users.admin, N);
    const { FisBelgeSayfasi } = await import("../src/app/panel/magaza/_fis/belge");
    const html = await ciz(FisBelgeSayfasi({ tur: "mal_kabul", params: Promise.resolve({ id: String(mk.id) }) }) as ReactElement);
    const yazi = metin(html);
    assert.match(yazi, /Deneme Tabak/);
    assert.match(yazi, /8680000009999/);
    assert.doesNotMatch(yazi, /No scans yet|While the document is open/);
    assert.doesNotMatch(html, /urunler\/yeni|<button[^>]*data-fis-eylem/);
    // Etiket basılmaz: iptal edilen kabulün ürünü rafa çıkmadı
    assert.deepEqual(await o.db.select({ n: s.magazaStokBelgeSatirlari.belgeId }).from(s.magazaStokBelgeSatirlari).where(inArray(s.magazaStokBelgeSatirlari.belgeId, [mk.id, cikis.id])), []);
    await dil(null);
  });
});
