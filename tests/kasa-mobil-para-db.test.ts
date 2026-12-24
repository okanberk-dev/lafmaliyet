// Kasa raporunda mobil para (M-Pesa; P8a-3, docs/KASA-RAPORU.md › Mobil para), gerçek Postgres'te. Türkiye altınının
// veritabanı ve Kenya eki (tests/helpers/para-altin-db.ts: Nairobi, KES); Nairobi burada ev ve yaşam şubesi, `mobilpara`
// açık:
// - yöneticinin mobil paralı raporu yazılır ve geri okunur; e-postada "Mobil para" ve Diğer'in kalanı, toplamlar aynı;
// - Diğer'i aşan ve küsuratlı mobil para reddedilir, hiçbir şey yazılmaz;
// - düzeltme değişiklik geçmişinde ("Mobil para 25.000 KES → 20.000 KES"); anahtarı göndermeyen sayfa kayıtlı değeri korur;
// - Tuzla'da alan yok: dolu mobil para metniyle reddedilir, sütun boş kalır; anahtarsız gönderim bugünkü gibi yazılır.
// Saf kurallar tests/kasa-mobil-para.test.ts.
//
// KASA_MOBIL_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/kasa-mobil-para-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, desc, eq } from "drizzle-orm";

import { MOBILE_MONEY_TEXT } from "../src/lib/cash-report";
import { KESIRSIZ_TUTAR } from "../src/lib/para";
import * as s from "../src/server/db/schema";

import { BUGUN, girisYap, KENYA_TUTAR, kur, type Ortam, yeniIstek } from "./helpers/para-altin-db";

const URL_ = process.env.KASA_MOBIL_TEST_DATABASE_URL;
const NBSP = " ";
const TL = /₺|\bTL\b/;
const hata = (r: unknown) => ((r as { ok: boolean }).ok ? null : (r as { error: string }).error);

describe("Kasa raporunda mobil para (P8a-3)", { skip: !URL_ && "KASA_MOBIL_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(URL_!, `laffogato_kasa_mobil_${process.pid}`, "verili");
    // Nairobi: Kenya'nın ev ve yaşam şubesi, mobil para açık (katalogda yalnız orada)
    await o.db.update(s.branches).set({ sector: "ev_yasam", features: ["mobilpara"] }).where(eq(s.branches.id, "nairobi"));
  });
  after(async () => {
    await o?.kapat();
  });

  // Dünün raporunun devri (sayılan − teslim): açılış onunla tutar. Diğer 30.000, içinde 25.000 M-Pesa; kasa tutuyor
  const devir = KENYA_TUTAR + 7_777;
  const alanlar = () => ({
    date: BUGUN,
    zNo: null,
    receipts: null,
    zTotal: 40_000,
    cash: 3_000,
    card: 7_000,
    mealCard: 0,
    online: 0,
    other: 30_000,
    mobileMoney: 25_000 as number | null,
    openingCash: devir,
    cashIn: 0,
    cashOut: 0,
    cashOutNote: null,
    countedCash: devir + 3_000,
    handedOver: 0,
    bankPos: null,
    offRevenue: null,
    note: "Nairobi M-Pesa",
    discounts: null,
    countedBy: null,
    photos: [] as number[],
    branchId: "nairobi",
  });
  const nairobi = async () => {
    const [r] = await o.db.select().from(s.cashReports).where(and(eq(s.cashReports.branchId, "nairobi"), eq(s.cashReports.date, BUGUN)));
    return r;
  };

  test("mobil paralı rapor yazılır ve geri okunur; e-postada Mobil para ve Diğer'in kalanı", async () => {
    const { mobilParaSubede } = await import("../src/server/cash/report-store");
    await girisYap(o, o.users.admin, "nairobi");
    assert.equal(await mobilParaSubede("nairobi"), true);
    const { saveCashSettings, getCashReport } = await import("../src/server/data/cash-reports");
    await saveCashSettings({ recipients: ["kasa-nairobi@ornek.com"], emailEnabled: true }, "nairobi");
    await girisYap(o, o.users.admin, "nairobi");
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const bas = o.giden.length;
    const r = await submitCashReport({ ...alanlar(), revision: 0, handedTo: { kind: "banka" } });
    assert.equal(hata(r), null, `rapor yazılmadı: ${hata(r)}`);
    // Mobil para toplamlara girmez: kasa tutuyor, Diğer 30.000 (içinde M-Pesa)
    assert.equal((r as { data: { cashDiff: number } }).data.cashDiff, 0);
    const rapor = await nairobi();
    assert.deepEqual({ other: Number(rapor.other), mobileMoney: rapor.mobileMoney, revision: rapor.revision }, { other: 30_000, mobileMoney: 25_000, revision: 1 });
    // Geri okuma: DTO alanı taşır
    const dto = await getCashReport(BUGUN, "admin", "nairobi");
    assert.equal(dto?.mobileMoney, 25_000);
    assert.equal(dto?.other, 30_000);

    const yeni = o.giden.slice(bas);
    assert.equal(yeni.length, 1, "e-posta gitmedi");
    const [e] = yeni;
    // Hesabı olmayan alıcı mağazanın dilinde okur (docs/BILDIRIMLER.md › Alıcının dili)
    assert.ok(e.text.includes(`• Mobile money: 25,000${NBSP}KES\n• Other: 5,000${NBSP}KES`), e.text);
    assert.match(e.html, />Mobile money<\/td>/);
    for (const t of [e.subject, e.html, e.text]) assert.doesNotMatch(t, TL);
    assert.match(e.text, /Cash matches/);
  });

  test("Diğer'i aşan ve küsuratlı mobil para reddedilir; hiçbir şey yazılmaz", async () => {
    await girisYap(o, o.users.admin, "nairobi");
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const bas = o.giden.length;
    assert.equal(hata(await submitCashReport({ ...alanlar(), mobileMoney: 30_001, revision: 1, handedTo: { kind: "banka" } })), MOBILE_MONEY_TEXT.over);
    assert.equal(hata(await submitCashReport({ ...alanlar(), other: 20_000, card: 17_000, revision: 1, handedTo: { kind: "banka" } })), MOBILE_MONEY_TEXT.over, "Diğer küçülünce de");
    assert.equal(hata(await submitCashReport({ ...alanlar(), mobileMoney: 25_000.5, revision: 1, handedTo: { kind: "banka" } })), KESIRSIZ_TUTAR);
    assert.match(hata(await submitCashReport({ ...alanlar(), mobileMoney: -1, revision: 1, handedTo: { kind: "banka" } })) ?? "", /eksi olamaz/);
    const rapor = await nairobi();
    assert.deepEqual({ mobileMoney: rapor.mobileMoney, revision: rapor.revision }, { mobileMoney: 25_000, revision: 1 });
    assert.equal(o.giden.length, bas);
  });

  test("düzeltme değişiklik geçmişinde; anahtarı göndermeyen sayfa kayıtlı değeri korur, 0 boş yazılır", async () => {
    await girisYap(o, o.users.admin, "nairobi");
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const bas = o.giden.length;
    const r = await submitCashReport({ ...alanlar(), mobileMoney: 20_000, revision: 1, handedTo: { kind: "banka" } });
    assert.equal(hata(r), null, `düzeltme yazılmadı: ${hata(r)}`);
    assert.equal((await nairobi()).mobileMoney, 20_000);
    // İşlem geçmişi: değişen tek alan
    const [iz] = await o.db.select().from(s.activityLog).where(and(eq(s.activityLog.action, "Kasa raporu güncellendi"), eq(s.activityLog.branchId, "nairobi"))).orderBy(desc(s.activityLog.id)).limit(1);
    assert.ok(iz, "işlem geçmişi satırı yok");
    assert.match(iz.detail ?? "", new RegExp(`Mobil para 25\\.000${NBSP}KES → 20\\.000${NBSP}KES`));
    // Önceki sürümün kopyası alanı taşır; raporun geçmişi (ekran) aynı satırı gösterir
    const rapor = await nairobi();
    const [kopya] = await o.db.select().from(s.cashReportRevisions).where(and(eq(s.cashReportRevisions.reportId, rapor.id), eq(s.cashReportRevisions.revision, 1)));
    assert.equal((kopya.data as { mobileMoney?: number }).mobileMoney, 25_000);
    const { cashRevisionsFor, getCashReport } = await import("../src/server/data/cash-reports");
    const { historyOf } = await import("../src/lib/cash-report");
    const { paraBicimi } = await import("../src/lib/format");
    const dto = (await getCashReport(BUGUN, "admin", "nairobi"))!;
    const { entries } = historyOf(dto, await cashRevisionsFor([dto.id]), paraBicimi("KES"));
    assert.deepEqual(entries[0].changes.map((c) => [c.label, c.from, c.to]), [["Mobil para", `25.000${NBSP}KES`, `20.000${NBSP}KES`]]);
    // Güncellenen e-posta: değişen satırı ve yeni Diğer
    const [e] = o.giden.slice(bas);
    assert.ok(e, "güncelleme e-postası gitmedi");
    assert.match(e.text, /Changed: .*Mobile money/);
    assert.ok(e.text.includes(`• Mobile money: 20,000${NBSP}KES\n• Other: 10,000${NBSP}KES`), e.text);

    // Anahtarsız gönderim (eski sayfa): kayıtlı mobil para kalır
    const { mobileMoney: _m, ...eski } = alanlar();
    void _m;
    assert.equal(hata(await submitCashReport({ ...eski, note: "eski sayfa", revision: 2, handedTo: { kind: "banka" } })), null);
    assert.deepEqual({ mobileMoney: (await nairobi()).mobileMoney, revision: (await nairobi()).revision }, { mobileMoney: 20_000, revision: 3 });
    // Özellik sonradan kapatılırsa: anahtarsız düzeltme kayıtlı payı silmez, dolu değer reddedilir; sonra yeniden açılır
    // (şube kütüğü isteğin kabında bellekte: değişiklikten sonra yeni istek)
    await o.db.update(s.branches).set({ features: [] }).where(eq(s.branches.id, "nairobi"));
    yeniIstek();
    try {
      assert.equal(hata(await submitCashReport({ ...eski, note: "özellik kapalı", revision: 3, handedTo: { kind: "banka" } })), null);
      assert.deepEqual({ mobileMoney: (await nairobi()).mobileMoney, revision: (await nairobi()).revision }, { mobileMoney: 20_000, revision: 4 });
      assert.equal(hata(await submitCashReport({ ...alanlar(), mobileMoney: 20_000, revision: 4, handedTo: { kind: "banka" } })), MOBILE_MONEY_TEXT.off);
    } finally {
      await o.db.update(s.branches).set({ features: ["mobilpara"] }).where(eq(s.branches.id, "nairobi"));
      yeniIstek();
    }
    // 0 ve boş: mobil para yok (sütun boş), e-posta bugünkü gibi tek Diğer satırı
    const bas2 = o.giden.length;
    assert.equal(hata(await submitCashReport({ ...alanlar(), mobileMoney: 0, revision: 4, handedTo: { kind: "banka" } })), null);
    assert.equal((await nairobi()).mobileMoney, null);
    const [e2] = o.giden.slice(bas2);
    assert.doesNotMatch(e2.text, /Mobile money:/);
    assert.ok(e2.text.includes(`• Other: 30,000${NBSP}KES`));
  });

  test("Tuzla'da alan yok: dolu mobil para reddedilir, sütun boş kalır; anahtarsız gönderim bugünkü gibi", async () => {
    await girisYap(o, o.users.admin, "tuzla");
    const { mobilParaSubede } = await import("../src/server/cash/report-store");
    assert.equal(await mobilParaSubede("tuzla"), false);
    assert.equal(await mobilParaSubede("marina"), false);
    // Tuzla'nın kayıtlı raporu, olduğu gibi yeniden gönderilir
    const [r] = await o.db.select().from(s.cashReports).where(and(eq(s.cashReports.branchId, "tuzla"), eq(s.cashReports.date, o.seed.d1)));
    assert.equal(r.mobileMoney, null);
    const form = {
      date: r.date,
      zNo: r.zNo,
      receipts: r.receipts,
      zTotal: r.zTotal,
      cash: r.cash,
      card: r.card,
      mealCard: r.mealCard,
      online: r.online,
      other: r.other,
      openingCash: r.openingCash,
      cashIn: r.cashIn,
      cashOut: r.cashOut,
      cashOutNote: r.cashOutNote,
      countedCash: r.countedCash,
      handedOver: r.handedOver,
      bankPos: r.bankPos,
      offRevenue: r.offRevenue,
      note: r.note ?? "Tuzla",
      discounts: r.discounts,
      countedBy: null,
      photos: [] as number[],
      branchId: "tuzla",
      revision: r.revision,
      handedTo: undefined,
      // Tohumun yazarkasa bölümü eksik (formun kuralını geçmez): bölüm boş gönderilir, mobil paradan bağımsız
      okcZNo: null,
      okcReceipts: null,
      okcTotal: null,
      okcVatTotal: null,
      okcVat: null,
      okcCash: null,
      okcCard: null,
      okcMealCard: null,
      okcOther: null,
    };
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const bas = o.giden.length;
    assert.equal(hata(await submitCashReport({ ...form, mobileMoney: 500 })), MOBILE_MONEY_TEXT.off);
    const [sonra] = await o.db.select({ revision: s.cashReports.revision, mobileMoney: s.cashReports.mobileMoney }).from(s.cashReports).where(eq(s.cashReports.id, r.id));
    assert.deepEqual(sonra, { revision: r.revision, mobileMoney: null });
    assert.equal(o.giden.length, bas);
    // Boş ya da 0 gelen değer etkisiz; anahtarsız gönderim (bugünkü form) yazılır, sütun boş
    const ok = await submitCashReport({ ...form, mobileMoney: 0 });
    assert.equal(hata(ok), null, `Tuzla yazılmadı: ${hata(ok)}`);
    const [yazildi] = await o.db.select({ revision: s.cashReports.revision, mobileMoney: s.cashReports.mobileMoney }).from(s.cashReports).where(eq(s.cashReports.id, r.id));
    assert.deepEqual(yazildi, { revision: r.revision + 1, mobileMoney: null });
    const ok2 = await submitCashReport({ ...form, revision: r.revision + 1 });
    assert.equal(hata(ok2), null, `Tuzla yazılmadı: ${hata(ok2)}`);
    for (const e of o.giden.slice(bas)) assert.doesNotMatch(e.text, /Mobil para/);
  });
});
