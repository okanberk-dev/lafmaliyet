// Kasa raporu ve kasa raporu e-postası şubenin para biriminde (P8a; docs/PARA-BICIMI.md › Dönüşenler), gerçek
// Postgres'te. Türkiye altınının veritabanı ve Kenya eki (tests/helpers/para-altin-db.ts: Nairobi, KES, perakende):
// - Nairobi seçiliyken Kasa raporu açık, Onaylar kapalı;
// - yöneticinin Nairobi raporu yazılır; e-postası ve işlem geçmişi KES'tir (₺ ve "TL" yok, tam şilin);
// - küsuratlı KES tutarı reddedilir;
// - Nairobi personelinin silme isteği Onaylar kapalı olduğu için metniyle reddedilir;
// - zilin Nairobi kasa farkı satırı KES'tir;
// - Tuzla'nın kasa raporu e-postası değişmez (₺).
//
// KASA_PARA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/kasa-para-birimi-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, desc, eq } from "drizzle-orm";

import { CASH_REQUEST_TEXT } from "../src/lib/cash-requests";
import { CLOSED_TEXT } from "../src/lib/closed-days";
import { KESIRSIZ_TUTAR } from "../src/lib/para";
import * as s from "../src/server/db/schema";

import { BUGUN, girisYap, KENYA_TUTAR, kur, type Ortam } from "./helpers/para-altin-db";

const URL_ = process.env.KASA_PARA_TEST_DATABASE_URL;
const TL = /₺|\bTL\b/;
const hata = (r: unknown) => ((r as { ok: boolean }).ok ? null : (r as { error: string }).error);

describe("Kasa raporu Kenya şubesinde (P8a)", { skip: !URL_ && "KASA_PARA_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(URL_!, `laffogato_kasa_para_${process.pid}`, "verili");
  });
  after(async () => {
    await o?.kapat();
  });

  // Dünün raporunun devri (sayılan − teslim): açılış onunla tutar; 150 şilin eksik
  const devir = KENYA_TUTAR + 7_777;
  const alanlar = () => ({
    date: BUGUN,
    zNo: null,
    receipts: null,
    zTotal: 10_000,
    cash: 3_000,
    card: 7_000,
    mealCard: 0,
    online: 0,
    other: 0,
    openingCash: devir,
    cashIn: 0,
    cashOut: 0,
    cashOutNote: null,
    countedCash: devir + 3_000 - 150,
    handedOver: 0,
    bankPos: null,
    offRevenue: null,
    note: "Nairobi P8a",
    discounts: null,
    countedBy: null,
    photos: [] as number[],
    branchId: "nairobi",
  });

  test("Nairobi seçiliyken Kasa raporu açık, Onaylar kapalı", async () => {
    await girisYap(o, o.users.admin, "nairobi");
    const { ekranKapaliHatasi } = await import("../src/server/ekran-tipi");
    assert.equal(await ekranKapaliHatasi("/panel/kasa"), null);
    assert.notEqual(await ekranKapaliHatasi("/panel/onaylar"), null);
  });

  test("yöneticinin Nairobi raporu yazılır; e-postası ve işlem geçmişi KES", async () => {
    const { saveCashSettings } = await import("../src/server/data/cash-reports");
    await saveCashSettings({ recipients: ["kasa-nairobi@ornek.com"], emailEnabled: true }, "nairobi");
    await girisYap(o, o.users.admin, "nairobi");
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const bas = o.giden.length;
    const r = await submitCashReport({ ...alanlar(), revision: 0, handedTo: { kind: "banka" } });
    assert.equal(hata(r), null, `rapor yazılmadı: ${hata(r)}`);
    assert.equal((r as { data: { cashDiff: number } }).data.cashDiff, -150);
    const [rapor] = await o.db.select().from(s.cashReports).where(and(eq(s.cashReports.branchId, "nairobi"), eq(s.cashReports.date, BUGUN)));
    assert.ok(rapor, "Nairobi raporu yok");

    const yeni = o.giden.slice(bas);
    assert.equal(yeni.length, 1, "Nairobi raporunun e-postası gitmedi");
    const [e] = yeni;
    assert.deepEqual(e.to, ["kasa-nairobi@ornek.com"]);
    for (const t of [e.subject, e.html, e.text]) assert.doesNotMatch(t, TL);
    assert.match(e.text, /KES/);
    assert.match(e.text, /150 KES/);
    // Tam şilin: KES tutarında kuruş yok
    assert.doesNotMatch(e.text, /\d,\d{2} KES/);

    const [iz] = await o.db.select().from(s.activityLog).where(and(eq(s.activityLog.action, "Kasa raporu"), eq(s.activityLog.branchId, "nairobi"))).orderBy(desc(s.activityLog.id)).limit(1);
    assert.ok(iz, "işlem geçmişi satırı yok");
    assert.match(iz.detail ?? "", /150 KES eksik/);
    assert.doesNotMatch(iz.detail ?? "", TL);
  });

  test("küsuratlı KES tutarı reddedilir", async () => {
    await girisYap(o, o.users.admin, "nairobi");
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const bas = o.giden.length;
    const r = await submitCashReport({ ...alanlar(), cash: 3_000.5, revision: 1, handedTo: { kind: "banka" } });
    assert.equal(hata(r), KESIRSIZ_TUTAR);
    const [rapor] = await o.db.select({ revision: s.cashReports.revision, cash: s.cashReports.cash }).from(s.cashReports).where(and(eq(s.cashReports.branchId, "nairobi"), eq(s.cashReports.date, BUGUN)));
    assert.deepEqual({ revision: rapor.revision, cash: Number(rapor.cash) }, { revision: 1, cash: 3_000 });
    // Yazarkasa bölümünün tutarı da (form ve sunucu aynı kural)
    const okc = await submitCashReport({ ...alanlar(), okcTotal: 10_000.5, okcCash: 3_000, okcCard: 7_000.5, revision: 1, handedTo: { kind: "banka" } });
    assert.equal(hata(okc), KESIRSIZ_TUTAR);
    const [sonra] = await o.db.select({ revision: s.cashReports.revision }).from(s.cashReports).where(and(eq(s.cashReports.branchId, "nairobi"), eq(s.cashReports.date, BUGUN)));
    assert.equal(sonra.revision, 1);
    assert.equal(o.giden.length, bas);
  });

  test("Nairobi personelinin silme isteği metniyle reddedilir (Onaylar bu para biriminde kapalı)", async () => {
    const [{ id }] = await o.db.insert(s.users).values({ name: "Nairobi Personel", email: "nairobi-personel@ornek.com", role: "staff", branchId: "nairobi", passwordHash: "x" }).returning({ id: s.users.id });
    await girisYap(o, id, "nairobi");
    const { ekranKapaliHatasi } = await import("../src/server/ekran-tipi");
    assert.equal(await ekranKapaliHatasi("/panel/kasa"), null, "personelin Kasa raporu açık");
    const { requestCashDelete } = await import("../src/server/actions/cash-requests");
    const r = await requestCashDelete({ date: BUGUN, baseRevision: 1, branchId: "nairobi", message: "Yanlış girildi", clientKey: "kasa-para-silme-1" });
    assert.equal(hata(r), CASH_REQUEST_TEXT.foreignCurrency);
    // "Kafe kapalıydı" bildirimi de Onaylar'a gider: aynı kapı
    const { requestClosedDay } = await import("../src/server/actions/closed-days");
    const dun = new Date(Date.parse(`${BUGUN}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const k = await requestClosedDay({ date: dun, reason: "Elektrik yoktu", clientKey: "kasa-para-kapali-1", branchId: "nairobi" });
    assert.equal(hata(k), CLOSED_TEXT.foreignCurrency);
    assert.equal((await o.db.select({ id: s.staffRequests.id }).from(s.staffRequests).where(eq(s.staffRequests.requestedBy, id))).length, 0);
  });

  test("zilin Nairobi kasa farkı satırı KES", async () => {
    await girisYap(o, o.users.admin, "nairobi");
    const { getCurrentUser } = await import("../src/server/auth/dal");
    const { kasaBell } = await import("../src/server/bell/kasa");
    const me = await getCurrentUser();
    const satirlar = await kasaBell(me!, () => {});
    const fark = satirlar.find((n) => n.id.startsWith("kasa-fark-"));
    assert.ok(fark, `fark satırı yok: ${JSON.stringify(satirlar.map((n) => n.title))}`);
    assert.match(fark.title, /Kasa: 150 KES eksik/);
    for (const n of satirlar) assert.doesNotMatch(`${n.title} ${n.body}`, TL);
  });

  test("Tuzla'nın kasa raporu e-postası değişmez (₺)", async () => {
    await girisYap(o, o.users.admin, "tuzla");
    const [rapor] = await o.db.select({ id: s.cashReports.id }).from(s.cashReports).where(and(eq(s.cashReports.branchId, "tuzla"), eq(s.cashReports.date, o.seed.d1)));
    const { resendCashReportEmail } = await import("../src/server/actions/cash-report");
    const bas = o.giden.length;
    assert.equal(hata(await resendCashReportEmail(rapor.id)), null);
    const yeni = o.giden.slice(bas);
    assert.equal(yeni.length, 1);
    assert.match(yeni[0].text, /₺/);
    assert.doesNotMatch(`${yeni[0].subject} ${yeni[0].html} ${yeni[0].text}`, /KES/);
  });
});
