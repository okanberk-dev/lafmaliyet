// Personelin kasa isteklerinde mobil para (M-Pesa; docs/KASA-RAPORU.md › Mobil para, docs/ONAYLAR.md), gerçek Postgres'te.
// Türkiye altınının veritabanı ve Kenya eki (tests/helpers/para-altin-db.ts); Nairobi ev ve yaşam şubesi, `mobilpara` açık:
// - düzeltme önerisi mobil parayı taşır: kart gösterir, onaylanan sürüm önerilen değeri yazar (yalnız mobil para değişse de);
// - Diğer ile mobil para birlikte düşürülünce onaylanır; Diğer'i aşan öneri istekte reddedilir;
// - anahtarı göndermeyen sayfa mobil parayı önermez: kayıtlı değer kalır, değişiklik sayılmaz;
// - geç rapor mobil parayla açılır, kartta görünür, olduğu gibi ve "Düzeltip onayla" ile aynı değerle yazılır;
// - Tuzla'nın isteğinin yükünde anahtar yok, dolu değer reddedilir.
//
// KASA_MOBIL_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/kasa-mobil-istek-db.test.ts

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, desc, eq } from "drizzle-orm";

import { MOBILE_MONEY_TEXT, type CashReportFields } from "../src/lib/cash-report";
import { cozHata } from "../src/lib/dil/hata";
import { KESIRSIZ_TUTAR } from "../src/lib/para";
import * as s from "../src/server/db/schema";

import { BUGUN, girisYap, KENYA, kur, type Ortam, yeniIstek } from "./helpers/para-altin-db";

const URL_ = process.env.KASA_MOBIL_TEST_DATABASE_URL;
/** Kenya mağazasının dil seçmemiş personeli iletiyi İngilizce okur (docs/DIL.md) */
const ASAN = cozHata(MOBILE_MONEY_TEXT.over, "en");
const hata = (r: unknown) => ((r as { ok: boolean }).ok ? null : (r as { error: string }).error);
const duz = (t: string) => t.replace(/\u00a0/g, " ");

describe("Kasa isteklerinde mobil para", { skip: !URL_ && "KASA_MOBIL_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  let personel = 0;
  let tuzlali = 0;

  before(async () => {
    o = await kur(URL_!, `laffogato_kasa_mobil_istek_${process.pid}`, "verili");
    await o.db.update(s.branches).set({ sector: "ev_yasam", features: ["mobilpara"] }).where(eq(s.branches.id, KENYA.id));
    await o.db.delete(s.staffRequests);
    const ekle = async (name: string, branchId: string) =>
      (await o.db.insert(s.users).values({ name, email: `${name.toLowerCase().replace(/\W/g, "-")}@ornek.com`, role: "staff", branchId, passwordHash: "x" }).returning({ id: s.users.id }))[0].id;
    personel = await ekle("Nairobi Personel", KENYA.id);
    tuzlali = await ekle("Tuzlali Personel", "tuzla");
    // Bugünün raporu girilmiş: dün kilitli gün, her düzeltme istek olur
    for (const branchId of [KENYA.id, "tuzla"]) {
      await o.db.insert(s.cashReports).values({ date: BUGUN, branchId, zTotal: 0, cash: 0, card: 0, mealCard: 0, openingCash: 0, countedCash: 0, submittedByName: "Kasa" }).onConflictDoNothing();
    }
  });
  after(async () => {
    await o?.kapat();
  });

  const dun = async (branchId: string = KENYA.id) => (await o.db.select().from(s.cashReports).where(and(eq(s.cashReports.branchId, branchId), eq(s.cashReports.date, o.seed.d1))))[0];
  /** Dünün raporu: Diğer 30.000, içinde 25.000 mobil para */
  beforeEach(async () => {
    await o.db.update(s.cashReports).set({ zTotal: 777_777 + 30_000, other: 30_000, mobileMoney: 25_000, countedBy: personel, countedByName: "Nairobi Personel" }).where(eq(s.cashReports.id, (await dun()).id));
    await o.db.delete(s.staffRequests);
  });

  const alanlar = (r: Awaited<ReturnType<typeof dun>>): Omit<CashReportFields, "date"> => ({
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
    discounts: r.discounts,
    note: r.note,
  });
  const oner = async (degisen: Partial<CashReportFields>, kim = personel, branchId: string = KENYA.id) => {
    await girisYap(o, kim, branchId);
    const { requestCashCorrection } = await import("../src/server/actions/cash-requests");
    const r = await dun(branchId);
    return requestCashCorrection({ date: o.seed.d1, baseRevision: r.revision, branchId, message: "Tutar yanlış yazılmış", clientKey: randomUUID(), fields: { ...alanlar(r), ...degisen } as never });
  };
  const kart = async (id: number) => {
    await girisYap(o, o.users.admin, KENYA.id);
    const { loadCashRequestQueue } = await import("../src/server/data/cash-requests");
    const c = (await loadCashRequestQueue(new Date(), KENYA.id)).find((x) => x.id === id);
    assert.ok(c, "istek kuyrukta");
    return c;
  };
  const satirlar = (c: { changes: { label: string; from: string; to: string }[] }) => c.changes.map((x) => duz(`${x.label}: ${x.from} → ${x.to}`));
  const karar = async (c: { id: number; version: number }, seenRevision: number | null, ek: Record<string, unknown> = {}) => {
    const { reviewCashRequest } = await import("../src/server/actions/cash-requests");
    return reviewCashRequest({ id: c.id, seenVersion: c.version, seenRevision, decision: "approve", note: "", ...ek } as never);
  };
  const onayla = async (id: number, beklenen: string[]) => {
    const c = await kart(id);
    assert.ok(c.kind === "kasa-duzeltme");
    assert.deepEqual(satirlar(c), beklenen);
    return karar(c, c.reportRevision);
  };

  test("Diğer ile mobil para birlikte önerilir: kart ikisini de gösterir, onaylanan sürüm ikisini de yazar", async () => {
    const r = await oner({ zTotal: 777_777 + 28_000, other: 28_000, mobileMoney: 20_000 });
    assert.ok(r.ok, hata(r) ?? "");
    const once = await dun();
    const sonuc = await onayla(r.data.id, ["Toplam satış: 807.777 KES → 805.777 KES", "Diğer: 30.000 KES → 28.000 KES", "Mobil para: 25.000 KES → 20.000 KES"]);
    assert.equal(hata(sonuc), null);
    const rapor = await dun();
    assert.deepEqual([rapor.other, rapor.mobileMoney, rapor.revision], [28_000, 20_000, once.revision + 1]);
  });

  test("yalnız mobil para önerilir: kart boş değil, onay yazar; boşaltmak da öneridir", async () => {
    const r = await oner({ mobileMoney: 20_000 });
    assert.ok(r.ok, hata(r) ?? "");
    assert.equal(hata(await onayla(r.data.id, ["Mobil para: 25.000 KES → 20.000 KES"])), null);
    assert.deepEqual([(await dun()).other, (await dun()).mobileMoney], [30_000, 20_000]);
    const bos = await oner({ mobileMoney: null });
    assert.ok(bos.ok, hata(bos) ?? "");
    assert.equal(hata(await onayla(bos.data.id, ["Mobil para: 20.000 KES → —"])), null);
    assert.equal((await dun()).mobileMoney, null);
  });

  test("Diğer eski mobil paranın altına düşerken mobil para da düşürülürse onaylanır; Diğer'i aşan öneri istekte reddedilir", async () => {
    const asan = await oner({ zTotal: 777_777 + 20_000, other: 20_000, mobileMoney: 20_001 });
    assert.equal(hata(asan), ASAN);
    // Alanı göndermeyen sayfa: kayıtlı 25.000 yeni Diğer'i aşar, istek onaylanamaz hâlde açılmaz
    assert.equal(hata(await oner({ zTotal: 777_777 + 20_000, other: 20_000 })), ASAN);
    assert.equal((await o.db.select().from(s.staffRequests)).length, 0);
    const r = await oner({ zTotal: 777_777 + 20_000, other: 20_000, mobileMoney: 15_000 });
    assert.ok(r.ok, hata(r) ?? "");
    assert.equal(hata(await onayla(r.data.id, ["Toplam satış: 807.777 KES → 797.777 KES", "Diğer: 30.000 KES → 20.000 KES", "Mobil para: 25.000 KES → 15.000 KES"])), null);
    assert.deepEqual([(await dun()).other, (await dun()).mobileMoney], [20_000, 15_000]);
  });

  test("anahtarı göndermeyen sayfa mobil parayı önermez: kayıtlı değer kalır; özellik sonradan kapansa da onaylanır", async () => {
    const r = await oner({ zTotal: 777_777 + 31_000, other: 31_000 });
    assert.ok(r.ok, hata(r) ?? "");
    await o.db.update(s.branches).set({ features: [] }).where(eq(s.branches.id, KENYA.id));
    yeniIstek();
    try {
      assert.equal(hata(await onayla(r.data.id, ["Toplam satış: 807.777 KES → 808.777 KES", "Diğer: 30.000 KES → 31.000 KES"])), null);
    } finally {
      await o.db.update(s.branches).set({ features: ["mobilpara"] }).where(eq(s.branches.id, KENYA.id));
      yeniIstek();
    }
    assert.deepEqual([(await dun()).other, (await dun()).mobileMoney], [31_000, 25_000]);
  });

  test("rapor öneriden sonra değiştiyse: önerilmeyen mobil paranın yeni değeri korunur, önerilen uygulanır", async () => {
    const { pendingCashForDay } = await import("../src/server/data/cash-requests");
    const r = await oner({ note: "Not düzeltildi", mobileMoney: 25_000 });
    assert.ok(r.ok, hata(r) ?? "");
    const ara = await dun();
    await o.db.update(s.cashReports).set({ mobileMoney: 22_000, revision: ara.revision + 1 }).where(eq(s.cashReports.id, ara.id));
    await girisYap(o, personel, KENYA.id);
    const own = (await pendingCashForDay(o.seed.d1, { id: personel })).own[0];
    assert.ok(own?.kind === "kasa-duzeltme");
    assert.equal(own.proposed.mobileMoney, 22_000, "Öneriyi düzenle raporun şimdiki değeriyle açılır");
    assert.equal(hata(await onayla(r.data.id, ["Not:  → "])), null);
    assert.equal((await dun()).mobileMoney, 22_000);
  });

  test("Tuzla: istek yükünde mobil para anahtarı yok; dolu değer reddedilir", async () => {
    const once = await dun("tuzla");
    assert.equal(hata(await oner({ note: "Tuzla", mobileMoney: 500 }, tuzlali, "tuzla")), MOBILE_MONEY_TEXT.off);
    // Tohumun yazarkasa bölümü eksik: bölüm boş gönderilir
    const okc = { okcZNo: null, okcReceipts: null, okcTotal: null, okcVatTotal: null, okcVat: null, okcCash: null, okcCard: null, okcMealCard: null, okcOther: null };
    const r = await oner({ ...okc, other: once.other + 10 }, tuzlali, "tuzla");
    assert.ok(r.ok, hata(r) ?? "");
    const [row] = await o.db.select().from(s.staffRequests).where(eq(s.staffRequests.id, r.data.id));
    assert.doesNotMatch(JSON.stringify(row.payload), /mobileMoney/);
    assert.equal((row.payload as { proposed: { other: number } }).proposed.other, once.other + 10);
  });

  describe("geç rapor", () => {
    const GEC = "2026-11-20";
    before(async () => {
      await o.db.insert(s.cashReports).values({ date: "2026-11-18", branchId: KENYA.id, zTotal: 0, cash: 0, card: 0, mealCard: 0, openingCash: 0, countedCash: 0, submittedByName: "Kasa" });
    });
    beforeEach(async () => {
      await o.db.delete(s.cashReports).where(and(eq(s.cashReports.branchId, KENYA.id), eq(s.cashReports.date, GEC)));
    });
    const gonder = async (mobileMoney: number, fotografli = true) => {
      const [{ id: foto }] = await o.db
        .insert(s.photos)
        .values({ kind: "kasa-z", storageKey: `kasa/2026/11/${randomUUID()}.jpg`, contentType: "image/jpeg", sizeBytes: 100, createdBy: personel, createdByName: "Nairobi Personel", expiresAt: new Date("2100-01-01T00:00:00Z") })
        .returning({ id: s.photos.id });
      await girisYap(o, personel, KENYA.id);
      const { requestLateCashReport } = await import("../src/server/actions/cash-requests");
      return requestLateCashReport({
        ...{ date: GEC, zNo: "770", receipts: null, zTotal: 40_000, cash: 3_000, card: 7_000, mealCard: 0, online: 0, other: 30_000, mobileMoney },
        ...{ openingCash: 0, cashIn: 0, cashOut: 0, cashOutNote: null, countedCash: 3_000, handedOver: 0, bankPos: null, offRevenue: null, discounts: null, note: null },
        reason: "Akşam sistem kapalıydı",
        requestVersion: 0,
        photoIds: fotografli ? [foto] : [],
        handedTo: null,
        branchId: KENYA.id,
        clientKey: randomUUID(),
      });
    };
    test("Türkiye'nin cihazı olmayan şubede geç rapor fotoğrafsız gider; kartın formunda yazarkasa ve fiş fotoğrafı yok", async () => {
      const r = await gonder(25_000, false);
      assert.ok(r.ok, hata(r) ?? "");
      const c = await kart(r.data.id);
      assert.ok(c.kind === "kasa-gec");
      assert.equal(c.turkiyeCihazi, false);
    });

    const gec = async () => (await o.db.select().from(s.cashReports).where(and(eq(s.cashReports.branchId, KENYA.id), eq(s.cashReports.date, GEC))))[0];

    test("mobil parayla açılır, kartta ve kişinin formunda görünür, onaylanınca aynı değerle yazılır", async () => {
      assert.equal(hata(await gonder(30_001)), ASAN);
      const r = await gonder(25_000);
      assert.ok(r.ok, hata(r) ?? "");
      const { lateRequestFor } = await import("../src/server/data/cash-late");
      assert.equal((await lateRequestFor(GEC, { id: personel })).own?.fields.mobileMoney, 25_000);
      const c = await kart(r.data.id);
      assert.ok(c.kind === "kasa-gec");
      assert.equal(c.fields.mobileMoney, 25_000);
      assert.equal(c.mobilPara, true, "Düzeltip onayla formu alanı çizer");
      assert.deepEqual(c.odemeler, { yemekKarti: false, online: null }, "form şubenin ödeme alanlarıyla");
      assert.equal(hata(await karar(c, null)), null);
      const rapor = await gec();
      assert.deepEqual([rapor.other, rapor.mobileMoney, rapor.revision], [30_000, 25_000, 1]);
    });

    test("onayda tutarlar şubenin para birimiyle yeniden denetlenir: küsuratlı şilin yazılmaz", async () => {
      const r = await gonder(25_000);
      assert.ok(r.ok, hata(r) ?? "");
      const [row] = await o.db.select().from(s.staffRequests).where(eq(s.staffRequests.id, r.data.id));
      await o.db.update(s.staffRequests).set({ payload: { ...(row.payload as object), card: 6_999.5 } as never }).where(eq(s.staffRequests.id, row.id));
      assert.equal(hata(await karar(await kart(row.id), null)), KESIRSIZ_TUTAR);
      assert.equal(await gec(), undefined);
    });

    test("Düzeltip onayla: isteyenin değeri birinci sürümde, yöneticininki ikincide", async () => {
      const r = await gonder(25_000);
      assert.ok(r.ok, hata(r) ?? "");
      const c = await kart(r.data.id);
      assert.ok(c.kind === "kasa-gec");
      const { date: _d, ...f } = c.fields;
      void _d;
      assert.equal(hata(await karar(c, null, { fields: { ...f, mobileMoney: 24_000 } })), null);
      const rapor = await gec();
      assert.deepEqual([rapor.mobileMoney, rapor.revision], [24_000, 2]);
      const [ilk] = await o.db.select().from(s.cashReportRevisions).where(eq(s.cashReportRevisions.reportId, rapor.id)).orderBy(desc(s.cashReportRevisions.revision)).limit(1);
      assert.equal((ilk.data as { mobileMoney?: number }).mobileMoney, 25_000);
    });
  });

  test("Türk lirası şubesinin kartında mobil para ve ödeme alanı anahtarı yok", async () => {
    const { formAlanlari } = await import("../src/server/data/cash-requests");
    const { currentBranches } = await import("../src/server/branch-scope");
    await girisYap(o, o.users.admin, "tuzla");
    for (const id of ["tuzla", "marina"]) assert.deepEqual(formAlanlari((await currentBranches()).find((b) => b.id === id)), {});
  });
});
