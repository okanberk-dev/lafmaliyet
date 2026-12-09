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
});
