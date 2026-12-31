// Kasa raporlarından ay bilgisi, gerçek Postgres'te (src/lib/cash-month.ts'in kuralları üretim yolunda; P4:
// tests/kasa-ay-bilgisi.test.ts'in kaynağa bakan denetimlerinin yerine):
// - boş ay satırı: Satışlar'ın ay bilgisi ve sayımın ek kalemleri boşalınca satır kalkar; indirim ya da ödenmezin elle
//   yazılmış 0'ı yalnız ayın kasa raporu varsa değerdir (monthRowEmpty);
// - kapanmış veri ayları: açık günü yalnız kasa raporlarından gelen ay da maaş hesabına girmiş sayılır (data-months.ts dataMonths);
// - yükleyici (loadModel): eksik günler düne kadar; onay bekleyen geç rapor ve kapalı gün şubenin (Tümü'nün birleşik
//   satırında hepsi); onaylanmış istek ve kapalı olmayan özel gün sayılmaz; AsilPOS'un indirimi kasanın günlerinden;
//   yabancı para birimli şubenin kasası AsilPOS'ta olmasa da günleri KDV'de gün gün (Türkiye şubesininki değil).
//
// Kurulum tests/helpers/para-altin-db.ts'inki (iki şubeli tohum: 23-24 Kasım raporları, 22 Kasım'ın geç raporu iki şubede
// onay bekliyor). KASA_AY_TEST_DATABASE_URL verilmezse atlanır. Bir Postgres sunucusunun adresi: test kendi geçici
// veritabanını açar, sonunda siler.
// Çalıştırma: KASA_AY_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npx tsx --test tests/kasa-ay-bilgisi-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";

import { ALL_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";
import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";

const SERVER_URL = process.env.KASA_AY_TEST_DATABASE_URL;
const DB_NAME = `laffogato_kasa_ay_${process.pid}`;

describe("kasa raporlarından ay bilgisi, veritabanında", { skip: !SERVER_URL && "KASA_AY_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "yok");
    await girisYap(o, o.users.admin, "tuzla");
  });

  after(async () => {
    await o?.kapat();
  });

  /** Şubenin `tarih`li kasa raporu (23 Kasım'ın kopyası) */
  const raporEkle = async (sube: string, ...tarihler: string[]) => {
    const [r] = await o.db.select().from(s.cashReports).where(and(eq(s.cashReports.date, o.seed.d2), eq(s.cashReports.branchId, sube)));
    const { id: _id, ...satir } = r;
    void _id;
    await o.db.insert(s.cashReports).values(tarihler.map((date) => ({ ...satir, date })));
  };
  const aySatiri = async (ay: string, sube = "tuzla") => (await o.db.select().from(s.months).where(and(eq(s.months.month, ay), eq(s.months.branchId, sube))))[0] ?? null;

  // Önce: sonraki testlerin eski ayların raporları Kasım'ın eksik günlerini değiştirirdi (eksik günler ilk rapordan aranır)
  test("yükleyici: eksik günler düne kadar; onay bekleyen geç rapor ve kapalı gün şubenin, Tümü'de hepsi; AsilPOS'un indirimi", async () => {
    const { loadModel } = await import("../src/server/data/dataset");
    // 19 Kasım'da iki şube de rapor girdi (20-22 eksik); Marina'nın geç raporu 20'si için, Tuzla'nınki 22'si için bekliyor
    await raporEkle("tuzla", "2026-11-19");
    await raporEkle("marina", "2026-11-19");
    const istekler = await o.db.select().from(s.staffRequests).where(and(eq(s.staffRequests.kind, "kasa-gec"), eq(s.staffRequests.status, "pending")));
    const marinaninki = istekler.find((r) => (r.payload as { branchId?: string }).branchId === "marina")!;
    const tuzlaninki = istekler.find((r) => (r.payload as { branchId?: string }).branchId === "tuzla")!;
    await o.db.update(s.staffRequests).set({ day: "2026-11-20" }).where(eq(s.staffRequests.id, marinaninki.id));
    // Tuzla'nın 20'si için onaylanmış (bekleyen değil) eski istek
    const { id: _id, ...kopya } = tuzlaninki;
    void _id;
    await o.db.insert(s.staffRequests).values({ ...kopya, day: "2026-11-20", status: "approved" });
    // Tuzla 21'inde kapalı; Marina'nın 20'sinde kampanya (kapalı değil)
    await o.db.insert(s.specialDays).values([
      { dateFrom: "2026-11-21", dateTo: "2026-11-21", kind: "kapali", title: "Tuzla kapalı", branchId: "tuzla", createdByName: "Yönetici" },
      { dateFrom: "2026-11-20", dateTo: "2026-11-20", kind: "kampanya", title: "Marina kampanyası", effect: 0.1, branchId: "marina", createdByName: "Yönetici" },
    ]);

    const ozet = (t: { missing: string[]; pending?: string[]; closed?: string[]; asilposDiscounts?: number } | undefined) =>
      t && { missing: t.missing, pending: t.pending, closed: t.closed, asilposDiscounts: t.asilposDiscounts };
    const kasa = async (kapsam: string) => {
      await girisYap(o, o.users.admin, kapsam);
      const ay = (await loadModel()).ds.months.find((m) => m.month === o.ay);
      assert.ok(ay?.kasa?.till, kapsam);
      const subeler = ay.byBranch && Object.fromEntries(Object.entries(ay.byBranch).map(([id, m]) => [id, ozet(m.kasa?.till)]));
      return { ...ozet(ay.kasa.till), subeler };
    };
    const tuzla = { missing: ["2026-11-20", "2026-11-22"], pending: ["2026-11-22"], closed: ["2026-11-21"], asilposDiscounts: undefined };
    // Marina'nın kasası AsilPOS'ta (geçiş 1 Kasım): AsilPOS günlerinin indirimi ayrı (satırlarda zaten düşülmüş)
    const marina = { missing: ["2026-11-20", "2026-11-21", "2026-11-22"], pending: ["2026-11-20"], closed: [], asilposDiscounts: 0 };
    // Bugünün (25 Kasım) raporu akşam girilir: eksik sayılmaz. Şube görünümünde şubeler ayrımı yok (tek şubenin satırı)
    assert.deepEqual(await kasa("tuzla"), { ...tuzla, subeler: undefined });
    assert.deepEqual(await kasa("marina"), { ...marina, subeler: undefined });
    // Tümü'nün birleşik satırı: her şubenin bekleyen günü; raporsuz günün herhangi bir şubedeki kapalı işareti. Şube
    // şube ayrımında her şubenin yalnız kendi bekleyeni ve kapalı günü (AsilPOS satışları Tümü'de sayıldığından
    // Tuzla'nın satırında da AsilPOS indirimi alanı var: 0)
    assert.deepEqual(await kasa(ALL_BRANCHES), {
      missing: ["2026-11-20", "2026-11-22"],
      pending: ["2026-11-20", "2026-11-22"],
      closed: ["2026-11-21"],
      asilposDiscounts: 0,
      subeler: { tuzla: { ...tuzla, asilposDiscounts: 0 }, marina },
    });
  });

  test("boş ay satırı: Satışlar ve sayım boşaltınca kalkar; elle yazılmış 0 kasa raporu olan ayda kalır, olmayanda kalkar", async () => {
    const sales = await import("../src/server/actions/sales");
    const stock = await import("../src/server/actions/stock");
    // Mayıs'ta Tuzla'nın kasa raporu var, Haziran'da yok
    await raporEkle("tuzla", "2026-05-11", "2026-05-12");
    const bos = { openDays: null, posRevenue: null, discounts: null, offRevenue: null, note: null, branchId: "tuzla" };
    for (const [alan, ay, kalir] of [
      ["discounts", "2026-05", true],
      ["offRevenue", "2026-05", true],
      ["discounts", "2026-06", false],
      ["offRevenue", "2026-06", false],
    ] as const) {
      // Satışlar'ın ay bilgisi: yalnız 0 yazılır
      const r = await sales.saveMonthInfo({ month: ay, ...bos, [alan]: 0 });
      assert.ok(r.ok, JSON.stringify(r));
      assert.equal((await aySatiri(ay)) !== null, kalir, `Satışlar ${alan} ${ay}`);
      // Sayımın ek kalemleri boşaltılınca: aynı kural
      await o.db.insert(s.months).values({ month: ay, branchId: "tuzla", [alan]: 0 }).onConflictDoNothing();
      const e = await stock.saveStockExtras(ay, [], undefined, "tuzla");
      assert.ok(e.ok, JSON.stringify(e));
      assert.equal((await aySatiri(ay)) !== null, kalir, `sayım ${alan} ${ay}`);
      await o.db.delete(s.months).where(and(eq(s.months.month, ay), eq(s.months.branchId, "tuzla")));
    }
    // Hiçbir şey yazılmamışsa kasa raporu olan ayda da kalkar
    assert.ok((await sales.saveMonthInfo({ month: "2026-05", ...bos })).ok);
    assert.equal(await aySatiri("2026-05"), null);
  });

  test("kapanmış veri ayları: açık günü yalnız kasa raporlarından gelen ay da maaş hesabına girmiş sayılır; açık günsüz ay sayılmaz", async () => {
    const costs = await import("../src/server/actions/costs");
    // Yalnız Nisan'da çalışan ve yalnız Mart'ta çalışan iki kişi; ay satırı yok. Nisan'ın kasa raporu ayın 1'inden (ay
    // ortasında başlayan ilk ayın toplamları uygulanmaz: o ay açık günü kasadan gelmez)
    const [nisan, mart] = await o.db
      .insert(s.staff)
      .values([
        { name: "Nisan Çalışanı", netSalary: 30_000, branchId: "tuzla", startMonth: "2026-04", endMonth: "2026-04" },
        { name: "Mart Çalışanı", netSalary: 30_000, branchId: "tuzla", startMonth: "2026-03", endMonth: "2026-03" },
      ])
      .returning({ id: s.staff.id });
    const engel = async () => {
      const r = await costs.staffDeleteBlockers([nisan.id, mart.id]);
      assert.ok(r.ok, JSON.stringify(r));
      return Object.keys(r.data).map(Number);
    };
    assert.deepEqual(await engel(), [], "kasa raporu yokken veri ayı yok");
    await raporEkle("tuzla", "2026-04-01", "2026-04-02");
    assert.deepEqual(await engel(), [nisan.id], "Nisan kasa raporundan veri ayı; Mart değil");
    // Mart'ın yalnız notu olan ay satırı: açık günü yok, veri ayı değil
    await o.db.insert(s.months).values({ month: "2026-03", branchId: "tuzla", note: "Mart notu" });
    assert.deepEqual(await engel(), [nisan.id], "açık günsüz ay satırı veri ayı değil");
  });

  // Son: yabancı şube kütüğe girince Tümü'nün kapsamı değişir
  test("yabancı şube: kasası AsilPOS değilken de günleri KDV'de gün gün; Türkiye şubesinin ay satırında yok", async () => {
    const { loadModel } = await import("../src/server/data/dataset");
    await o.db.insert(s.branches).values({ ...KENYA, posSource: "modpos" });
    await o.db.insert(s.cashReports).values({ date: o.seed.d1, branchId: KENYA.id, zNo: "777", receipts: 7, zTotal: 1_160, cash: 1_160, card: 0, mealCard: 0, openingCash: 0, countedCash: 1_160, submittedByName: "Nairobi Kasa" });
    const gunGun = async (kapsam: string) => {
      await girisYap(o, o.users.admin, kapsam);
      return (await loadModel()).ds.months.find((m) => m.month === o.ay)?.kasa?.till.dayVat;
    };
    assert.deepEqual((await gunGun(KENYA.id))?.days, [1_160]);
    // Tuzla'nın kasası AsilPOS değil: ay toplamıyla
    assert.equal(await gunGun("tuzla"), undefined);
  });
});
