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
import { after, before, describe, test } from "node:test";

import { and, eq, inArray } from "drizzle-orm";
import type { ReactElement } from "react";

import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, SIMDI, type Ortam } from "./helpers/para-altin-db";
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
    assert.match(gercek.text, /Önceki gün iadeleri/);
    assert.doesNotMatch(`${gercek.text}${gercek.html}`, /Eski kasa/);
    const durum = async () => JSON.stringify([await o.db.select().from(s.asilposDayEnds), await o.db.select().from(s.notificationLog)]);
    const once = await durum();
    await girisYap(o, o.users.admin, N);
    const n = o.giden.length;
    const r = await sendCashTestEmail(N);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(o.giden.length, n + 1);
    const deneme = o.giden[n];
    assert.deepEqual(deneme, { ...gercek, subject: `[Deneme] ${gercek.subject}` });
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
      for (const iz of [/AsilPOS \(otomatik\)/, /otomatik yazıldı/, /Handover · Banka/, /teslim \(Banka\)/, /Groceries|\bice\b|ingredients/i]) assert.equal(iz.exec(en)?.[0] ?? null, null, `${JSON.stringify(sp)}: ${en.slice(Math.max(0, en.search(iz) - 80), en.search(iz) + 80)}`);
    }
    const gun = await sayfa("kasa/page", { gun: o.seed.d1 });
    assert.match(gun, /AsilPOS \(automatic\)/);
    assert.match(gun, /Handover · Bank\b/);
    assert.match(gun, /Written automatically from the AsilPOS end of day\./);
    assert.match(gun, /Delivery, cleaning, repairs/);
    assert.match(await sayfa("kasa/teslim/page", { ay: o.ay }), /Bank\b/);
    // Kafe aynı ekranda kendi sözleriyle
    await girisYap(o, o.users.admin, "marina");
    assert.match(await sayfa("kasa/page", { gun: o.seed.d1 }), /Groceries, ice, repairs/);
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
    assert.match(gercek.subject, / · düzeltildi$/);
    await girisYap(o, o.users.admin, N);
    assert.ok((await sendCashTestEmail(N)).ok);
    assert.deepEqual(o.giden.at(-1), { ...gercek, subject: `[Deneme] ${gercek.subject}` });
  });

  test("Kontrol listeleri'nin bağlam satırı ve konsolun geçiş günü onayı mağazada mağazanın sözleriyle", async () => {
    await dil("tr");
    await girisYap(o, o.users.admin, N);
    const magaza = await cizSayfa("kontrol/page");
    assert.match(magaza, /max-sm:hidden[^>]*>Mağaza<\/p>/);
    await girisYap(o, o.users.admin, "marina");
    assert.match(await cizSayfa("kontrol/page"), /max-sm:hidden[^>]*>Kafe<\/p>/);
    const { subeIslemVerisi } = await import("../src/server/sube-islemleri");
    const { switchEffects } = await import("../src/lib/asilpos/switch");
    const etkiler = async (id: string) => (await subeIslemVerisi(id, o.db, SIMDI))?.gecis?.effects;
    assert.equal((await etkiler(N))?.length, 4);
    assert.deepEqual(await etkiler("marina"), switchEffects({ branchName: "Marina", modposNames: ["Tuzla"], stockEstimate: true }));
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
