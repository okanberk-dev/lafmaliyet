// "AsilPOS'tan doldur"da mobil para (docs/KASA-RAPORU.md › Mobil para; docs/ASILPOS.md › Kasa raporu), gerçek Postgres'te.
// Para altınının "verili" kurulumu (tests/helpers/para-altin-db.ts: Nairobi KES); Nairobi ev ve yaşam şubesi, `mobilpara`
// açık. Günün AsilPOS özeti (loadAsilposDay, Kasa raporu formunun verisi):
// - mobil paralı şubede ön doldurma mobil parayı AsilPOS'un mobil ödemelerinden yazar (otomatik raporun kuralı,
//   autoMobileOf); Diğer'i aşarsa yazmaz, bilgi satırı nedenini şilinle söyler; ödeme satırları özete girmez;
// - mobil parası olmayan şubede (Tuzla) aynı ödemelerle bile özet bugünkü gibi: `mobileMoney` anahtarı yok, nesne
//   ödemesiz kurulan özetle aynı;
// - özellik kapatılınca Nairobi'de de anahtar yok.
// Saf kurallar tests/para-artiklari.test.ts.
//
// ASILPOS_DOLDUR_MOBIL_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/asilpos-doldur-mobil-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";

import type { PosDayZ, PosPayment } from "../src/lib/asilpos/day";
import { asilposDayOf } from "../src/lib/asilpos/prefill";
import { paraBicimi } from "../src/lib/format";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import * as s from "../src/server/db/schema";

import { kur, yeniIstek, type Ortam } from "./helpers/para-altin-db";

const URL_ = process.env.ASILPOS_DOLDUR_MOBIL_TEST_DATABASE_URL;
const TL_IZI = /₺|\bTL\b/;
const GUN = "2026-11-24";

const Z: PosDayZ = {
  zNo: 31,
  receipts: 40,
  zTotal: 40_000,
  cash: 3_000,
  card: 7_000,
  mealCard: 0,
  online: 0,
  other: 30_000,
  offRevenue: 0,
  discounts: 0,
  openingCash: 5_000,
  cashOut: 0,
  countedCash: 8_000,
  handedOver: 0,
  cashDiff: 0,
  cashIn: 0,
};
const PAYMENTS: PosPayment[] = [
  { name: "Cash", zField: "cash", channel: null, count: 10, amount: 3_000, kind: "nakit" },
  { name: "Card", zField: "card", channel: null, count: 7, amount: 7_000, kind: "kart" },
  { name: "M-Pesa", zField: "other", channel: null, count: 20, amount: 25_000, kind: "mobil" },
  { name: "Transfer", zField: "other", channel: null, count: 1, amount: 5_000, kind: "havale" },
];

describe("AsilPOS'tan doldur: mobil para", { skip: !URL_ && "ASILPOS_DOLDUR_MOBIL_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(URL_!, `laffogato_doldur_mobil_${process.pid}`, "verili");
    await o.db.update(s.branches).set({ sector: "ev_yasam", features: ["mobilpara"] }).where(eq(s.branches.id, "nairobi"));
    await o.db.delete(s.posDayReports).where(eq(s.posDayReports.date, GUN));
    await o.db.insert(s.posDayReports).values([
      { date: GUN, branchId: "nairobi", z: Z, payments: PAYMENTS, ikram: [], source: "asilpos" },
      // Tuzla'nın gününde de "mobil" türlü ödeme olsa bile mobil para alanı yok
      { date: GUN, branchId: "tuzla", z: Z, payments: PAYMENTS, ikram: [], source: "asilpos" },
    ]);
  });
  after(async () => {
    await o?.kapat();
  });

  test("mobil paralı şubede mobil para ödemelerden dolar; ödeme satırları özete girmez", async () => {
    const { loadAsilposDay } = await import("../src/server/data/asilpos-day");
    const day = await loadAsilposDay(GUN, o.db, "nairobi");
    assert.ok(day);
    assert.deepEqual(day.prefill.values.mobileMoney, { value: 25_000, confidence: "high" });
    assert.ok(!("payments" in day));
    assert.ok(!JSON.stringify(day).includes("M-Pesa"), "ödeme adları tarayıcıya gitmez");
    assert.deepEqual(day, asilposDayOf(Z, day.receivedAt, paraBicimi("KES"), null, null, null, PAYMENTS));
  });

  test("Diğer'i aşan mobil para doldurulmaz; bilgi satırı nedenini şubenin parasıyla söyler", async () => {
    await o.db.update(s.posDayReports).set({ z: { ...Z, other: 20_000 } }).where(eq(s.posDayReports.branchId, "nairobi"));
    try {
      const { loadAsilposDay } = await import("../src/server/data/asilpos-day");
      const day = await loadAsilposDay(GUN, o.db, "nairobi");
      assert.ok(day);
      assert.ok(!("mobileMoney" in day.prefill.values));
      const satir = day.prefill.checks.find((c) => c.text.startsWith("Mobil para yazılmadı"));
      assert.ok(satir);
      assert.match(satir.text.replace(/ /g, " "), /25\.000 KES/);
      assert.doesNotMatch(satir.text, TL_IZI);
    } finally {
      await o.db.update(s.posDayReports).set({ z: Z }).where(eq(s.posDayReports.branchId, "nairobi"));
    }
  });

  test("mobil parası olmayan şubede (Tuzla) özet bugünkü gibi: anahtar yok, ödemesiz özetle aynı", async () => {
    const { loadAsilposDay } = await import("../src/server/data/asilpos-day");
    const day = await loadAsilposDay(GUN, o.db, "tuzla");
    assert.ok(day);
    assert.ok(!("mobileMoney" in day.prefill.values));
    assert.deepEqual(day, asilposDayOf(Z, day.receivedAt, ANA_PARA_BICIMI, null, null, null));
  });

  test("özellik kapatılınca mobil para doldurulmaz", async () => {
    // Şube kütüğü isteğin kabında bellekte: değişiklikten sonra yeni istek
    await o.db.update(s.branches).set({ features: [] }).where(eq(s.branches.id, "nairobi"));
    yeniIstek();
    try {
      const { loadAsilposDay } = await import("../src/server/data/asilpos-day");
      const day = await loadAsilposDay(GUN, o.db, "nairobi");
      assert.ok(day);
      assert.ok(!("mobileMoney" in day.prefill.values));
      assert.deepEqual(day, asilposDayOf(Z, day.receivedAt, paraBicimi("KES"), null, null, null));
    } finally {
      await o.db.update(s.branches).set({ features: ["mobilpara"] }).where(eq(s.branches.id, "nairobi"));
      yeniIstek();
    }
  });
});
