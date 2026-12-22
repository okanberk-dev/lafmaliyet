// Mağazanın Kasa raporu sayfası (docs/KASA-RAPORU.md › Raporun beklendiği ilk gün, Ülkeye bağlı alanlar), gerçek Postgres'te.
// Türkiye altınının veritabanı ve Kenya eki (tests/helpers/para-altin-db.ts: Nairobi, KES):
// - personelin "Girilmemiş günler"i, Bugün'ün ve zilin sınırı şubenin açılış gününden, AsilPOS'a geçiş günü sonraysa
//   ondan başlar; açılıştan önceki deneme raporu günleri eksik saydırmaz; Tuzla ve Marina'da sınır değişmez;
// - kapalı işaretli güne kayıt reddi şubenin iş türünün sözcüğüyle;
// - formda gizli alanın (yemek kartı, online) kayıtlı tutarı düzeltmede kaybolmaz.
// Saf kurallar tests/kasa-raporu.test.ts ve tests/kasa-alanlari.test.ts.
//
// KASA_MAGAZA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/kasa-magaza-raporu-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { and, eq } from "drizzle-orm";

import { CLOSED_TEXT } from "../src/lib/closed-days";
import * as s from "../src/server/db/schema";

import { BUGUN, girisYap, KENYA_TUTAR, kur, type Ortam } from "./helpers/para-altin-db";

const URL_ = process.env.KASA_MAGAZA_TEST_DATABASE_URL;
const hata = (r: unknown) => ((r as { ok: boolean }).ok ? null : (r as { error: string }).error);

describe("Mağazanın kasa raporu", { skip: !URL_ && "KASA_MAGAZA_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(URL_!, `laffogato_kasa_magaza_${process.pid}`, "verili");
    await o.db.update(s.branches).set({ sector: "ev_yasam", openedOn: "2026-11-20" }).where(eq(s.branches.id, "nairobi"));
  });
  after(async () => {
    await o?.kapat();
  });

  const devir = KENYA_TUTAR + 7_777;
  const alanlar = (date: string) => ({
    date,
    zNo: null,
    receipts: null,
    zTotal: 10_750,
    cash: 3_000,
    card: 7_000,
    mealCard: 500,
    online: 250,
    other: 0,
    openingCash: devir,
    cashIn: 0,
    cashOut: 0,
    cashOutNote: null,
    countedCash: devir + 3_000,
    handedOver: 0,
    bankPos: null,
    offRevenue: null,
    note: "Deneme",
    discounts: null,
    countedBy: null,
    photos: [] as number[],
    branchId: "nairobi",
  });

  test("girilmemiş günler açılıştan, geçiş günü sonraysa ondan başlar; açılıştan önceki deneme raporu saydırmaz", async () => {
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const { staffLateDays } = await import("../src/server/data/cash-late");
    const { withBranchScope } = await import("../src/server/branch-scope");
    const { ilkBeklenenGun } = await import("../src/server/cash/rapor-baslangici");
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await girisYap(o, o.users.admin, "nairobi");
    assert.equal(hata(await submitCashReport({ ...alanlar("2026-11-12"), revision: 0, handedTo: null })), null);
    const gunler = () => withBranchScope("nairobi", () => staffLateDays({ id: o.users.subesizPersonel })).then((l) => l.map((d) => d.date));
    const acilis = await gunler();
    assert.ok(acilis.length > 0, "açılıştan sonraki raporsuz günler listede");
    assert.ok(acilis.every((d) => d >= "2026-11-20"), acilis.join(", "));
    assert.equal(await ilkBeklenenGun("nairobi", "2026-11-12"), "2026-11-20");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, "nairobi", { switchDay: "2026-11-22" }, "Mağaza kasa raporu testi"));
    await girisYap(o, o.users.admin, "nairobi");
    assert.deepEqual(await gunler(), acilis.filter((d) => d >= "2026-11-22"));
    assert.equal(await ilkBeklenenGun("nairobi", "2026-11-12"), "2026-11-22");
    // Hiç rapor girilmemiş kasada rapor beklenmez (bugünkü kural)
    assert.equal(await ilkBeklenenGun("nairobi", null), null);
  });

  test("Tuzla ve Marina: Bugün'ün ve zilin sınırı ilk rapor (bugünkü gibi)", async () => {
    const { ilkBeklenenGun } = await import("../src/server/cash/rapor-baslangici");
    await girisYap(o, o.users.admin, "tuzla");
    for (const id of ["tuzla", "marina"]) {
      const [sube] = await o.db.select({ openedOn: s.branches.openedOn }).from(s.branches).where(eq(s.branches.id, id));
      const ilk = sube.openedOn ?? "2026-07-09";
      assert.equal(await ilkBeklenenGun(id, ilk), ilk, id);
    }
  });

  test("kapalı işaretli güne kayıt reddi: mağazada 'mağaza', kafede bugünkü metin", async () => {
    const { closedDayRefusal } = await import("../src/server/closed-days");
    await o.db.insert(s.specialDays).values(["nairobi", "tuzla"].map((branchId) => ({ kind: "kapali" as const, title: "Tadilat", dateFrom: "2026-11-03", dateTo: "2026-11-03", branchId, effect: -1, createdByName: "Deneme" })));
    assert.equal(await closedDayRefusal("2026-11-03", "staff", o.db, "tuzla"), CLOSED_TEXT.refusal);
    assert.equal(await closedDayRefusal("2026-11-03", "staff", o.db, "nairobi"), "Bu gün mağaza kapalı işaretli; kayıt girilemez. Kapalı değilse yöneticiye söyleyin");
    assert.equal(await closedDayRefusal("2026-11-03", "admin", o.db, "nairobi"), null);
    assert.equal(await closedDayRefusal("2026-11-04", "staff", o.db, "nairobi"), null);
  });

  test("gizli alanın kayıtlı tutarı düzeltmede kalır: form değeri kayıttan alır ve geri gönderir", async () => {
    const { submitCashReport } = await import("../src/server/actions/cash-report");
    const { getCashReport } = await import("../src/server/data/cash-reports");
    const { gizliOdemeler, odemeAlanlari, tutarliOdemeler } = await import("../src/lib/kasa-alanlari");
    const { listBranches } = await import("../src/server/branches");
    await girisYap(o, o.users.admin, "nairobi");
    assert.equal(hata(await submitCashReport({ ...alanlar(BUGUN), revision: 0, handedTo: null })), null);
    const dto = (await getCashReport(BUGUN, "admin", "nairobi"))!;
    assert.deepEqual([dto.mealCard, dto.online], [500, 250]);
    const kural = odemeAlanlari((await listBranches()).find((b) => b.id === "nairobi")!);
    assert.deepEqual(kural, { yemekKarti: false, online: null });
    // Kayıtlı tutar alanı görünür tutar; yazarkasanın yemek kartı boş, gizli kalır
    assert.deepEqual(gizliOdemeler(kural, tutarliOdemeler(dto)), ["okcMealCard"]);
    assert.equal(hata(await submitCashReport({ ...alanlar(BUGUN), mealCard: dto.mealCard, online: dto.online, note: "Düzeltildi", revision: dto.revision, handedTo: null })), null);
    const [kayit] = await o.db.select().from(s.cashReports).where(and(eq(s.cashReports.branchId, "nairobi"), eq(s.cashReports.date, BUGUN)));
    assert.deepEqual([Number(kayit.mealCard), Number(kayit.online), kayit.note, kayit.revision], [500, 250, "Düzeltildi", 2]);
  });
});
