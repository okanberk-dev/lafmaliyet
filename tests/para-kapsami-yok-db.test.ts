// "Tümü" yalnız ana para birimini toplar (P4), yabancı şube YOKKEN (bugünkü canlı durum): büyük yükleyicilerin (Gelir-gider
// modeli, şube karşılaştırma, kasa satırları) para sorgularına hiçbir koşul eklenmez; üretilen SQL bugünküyle aynıdır
// (src/server/branch-scope.ts paraBranchWhere: yabancı şube kimliği yoksa koşul yok). Kenya'lı durum:
// tests/para-kapsami-db.test.ts. Kurulum para altın testlerinin veritabanı (tests/helpers/para-altin-db.ts, Kenya yok); süreç
// başına tek veritabanı olduğu için ayrı dosya.
//
// PARA_KAPSAMI_YOK_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: PARA_KAPSAMI_YOK_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/para-kapsami-yok-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { ALL_BRANCHES } from "../src/lib/branches";
import * as s from "../src/server/db/schema";

import { girisYap, kur, type Ortam } from "./helpers/para-altin-db";

const SERVER_URL = process.env.PARA_KAPSAMI_YOK_TEST_DATABASE_URL;
const skip = !SERVER_URL && "PARA_KAPSAMI_YOK_TEST_DATABASE_URL yok";

/** Veritabanının ham istemcisine giden sorgular (drizzle'ın sarmalayıcısı `client.unsafe`'i her sorguda yeniden okur) */
async function sorgulariYakala<T>(o: Ortam, fn: () => Promise<T>): Promise<{ out: T; sorgular: string[] }> {
  const client = o.db.$client as unknown as { unsafe: (q: string, ...rest: unknown[]) => unknown };
  const asil = client.unsafe;
  const sorgular: string[] = [];
  client.unsafe = (q: string, ...rest: unknown[]) => {
    sorgular.push(q);
    return asil.call(client, q, ...rest);
  };
  try {
    return { out: await fn(), sorgular };
  } finally {
    client.unsafe = asil;
  }
}

const PARA_TABLO_ADLARI = /"(cash_reports|pos_day_reports|pos_daily_sales|sales_lines|months|expense_entries|investments|waste_entries|cash_outs|cash_counts|staff_advances|stock_counts|stock_extras)"/;

describe("para kapsamı: yabancı şube yok (bugünkü canlı durum)", { skip }, () => {
  let o: Ortam;

  before(async () => {
    o = await kur(SERVER_URL!, `laffogato_para_kapsami_yok_${process.pid}`, "yok");
  });
  after(async () => {
    await o?.kapat();
  });

  test("büyük yükleyicilerin para sorgularında ek koşul yok (Tümü'de not in yok, tek şubede tek eşitlik)", async () => {
    const { withBranchScope } = await import("../src/server/branch-scope");
    const { loadModel } = await import("../src/server/data/dataset");
    const { loadBranchCompare } = await import("../src/server/data/sube-karsilastirma");
    const { tillRows } = await import("../src/server/data/cash-reports");
    for (const k of [ALL_BRANCHES, "tuzla", "marina"]) {
      await girisYap(o, o.users.admin, k);
      const { sorgular } = await sorgulariYakala(o, () => withBranchScope(k, () => Promise.all([loadModel(), loadBranchCompare(o.ay, 3), tillRows()])));
      const para = sorgular.filter((q) => PARA_TABLO_ADLARI.test(q));
      assert.ok(para.length > 10, `${k}: ${para.length} para sorgusu yakalandı`);
      assert.deepEqual(
        para.filter((q) => /\bnot in \(/.test(q)),
        [],
        `${k}: yabancı şube yokken para sorgusuna koşul eklendi`,
      );
    }
  });

  test("para koşulu için kütük: tek şubede okunmaz, çağıranın verdiği kütükle okunmaz, istekte bir kez (fazladan tur yok)", async () => {
    const { getDb } = await import("../src/server/db");
    const { listBranches } = await import("../src/server/branches");
    const { currentParaBranchWhere, withBranchScope } = await import("../src/server/branch-scope");
    const { listAdvances } = await import("../src/server/staff-advances");
    const { loadFixedForReminders } = await import("../src/server/data/fixed-reminders");
    const { loadInvestments } = await import("../src/server/data/investments");
    const { periodCheckOf } = await import("../src/server/closed-period");
    const db = getDb();
    const kutukOkumasi = (sorgular: string[]) => sorgular.filter((q) => /\bfrom "branches"/.test(q)).length;
    const branches = await listBranches();
    await girisYap(o, o.users.admin, "tuzla");
    // Tek şube: paraBranchWhere tek eşitliktir, kütüğe bakmaz
    for (const [ad, fn] of [
      ["avanslar", () => listAdvances(db, "tuzla")],
      ["isteğin para koşulu", () => withBranchScope("tuzla", () => currentParaBranchWhere(s.cashReports.branchId))],
    ] as const) {
      const { sorgular } = await sorgulariYakala(o, fn as () => Promise<unknown>);
      assert.equal(kutukOkumasi(sorgular), 0, `${ad} (tek şube) kütük okudu`);
    }
    // "Tümü": çağıran kütüğü verdiyse yeniden okunmaz
    for (const [ad, fn] of [
      ["avanslar", () => listAdvances(db, ALL_BRANCHES, branches)],
      ["sabit gider adayları", () => loadFixedForReminders(db, o.ay, ALL_BRANCHES, undefined, branches)],
      ["yatırımlar", () => loadInvestments(ALL_BRANCHES, db, true, branches)],
    ] as const) {
      const { sorgular } = await sorgulariYakala(o, fn as () => Promise<unknown>);
      assert.equal(kutukOkumasi(sorgular), 0, `${ad} ("Tümü", kütük verildi) kütüğü yeniden okudu`);
    }
    // İstekte bir kez: "Tümü"nün para koşulları kütüğü isteğin çerez kabıyla bir kez okur (sunucu eyleminde de: zil); şube
    // yazılınca (kutukDegisti) yeniden okunur
    const { kutukDegisti } = await import("../src/server/branch-scope");
    await girisYap(o, o.users.admin, ALL_BRANCHES);
    const tumu = () => withBranchScope(ALL_BRANCHES, () => Promise.all([1, 2, 3, 4].map(() => currentParaBranchWhere(s.cashReports.branchId))));
    assert.equal(kutukOkumasi((await sorgulariYakala(o, tumu)).sorgular), 1, "istekte kütük birden çok kez okundu");
    assert.equal(kutukOkumasi((await sorgulariYakala(o, tumu)).sorgular), 0, "istekte kütük yeniden okundu");
    await kutukDegisti();
    assert.equal(kutukOkumasi((await sorgulariYakala(o, tumu)).sorgular), 1, "şube yazıldıktan sonra kütük yeniden okunmadı");
    // Dönem sağlaması: kütük fatura okumasıyla aynı turda (sıralı bekleme yok), ayda bir kez
    const { sorgular } = await sorgulariYakala(o, () => periodCheckOf(db, o.ay, { months: {} } as never));
    assert.ok(kutukOkumasi(sorgular) <= 1, `dönem sağlaması kütüğü ${kutukOkumasi(sorgular)} kez okudu`);
  });
});
