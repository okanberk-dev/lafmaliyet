// Satışlar'da mağaza ürünü (PN07), gerçek Postgres'te: gün alımı kasanın perakende kimliğini satırla saklar
// (`pos_daily_sales.perakende_kimligi`, kabul de edilse reddedilse de). Satış okuması kimlikli günlerin adedini ve cirosunu
// satıra yazar; motor bütün günleri kimlikli satırı eşleşmeyenlerden ayırır ("Mağaza ürünü"), kimliksiz günü olan satır
// eşleşmeyende kalır. Satışlar'ın sayacı Ayarlar › AsilPOS kartının eşleşmeyen sayımıyla (isNull(perakende_kimligi)) tutar.
// Ay toplamı ve kâr değişmez. Kafe satırında alan yok: para altınının veri kümesi bayt bayt aynı (tests/para-altin*.test.ts).
//
// Para altınının kurulumu (tests/helpers/para-altin-db.ts) üstüne Marina'nın (AsilPOS'ta) d1 gününe iki satır yazılır:
//
// | Satır (POS adı) | Gün | Kimlik                 | Adet | Ciro |
// | Marina Kupa     | d1  | 999.999 (reddedilen)   | 2    | 300  |
// | Marina Kurabiye | d1  | yok                    | 3    | 150  |
// | Marina Kurabiye | d2  | 999.998 (reddedilen)   | 1    | 50   |
//
// Kenya mağazasında (Nairobi, KES; yabancı para birimli şubenin Satışlar'ı) AsilPOS'un ay satırı bütünüyle kimlikliyse rozeti
// "Mağaza ürünü · AsilPOS · N gün" der; karışık satırın rozeti bugünkü gibi.
//
// MAGAZA_URUNU_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar). Test o sunucuda kendi
// geçici veritabanını açar, sonunda siler.
// Çalıştırma: TEST_DATABASE_URL=postgres://localhost/<boş db> npm run test:db -- tests/satislar-magaza-urunu-db.test.ts

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { eq } from "drizzle-orm";
import type { ReactElement, ReactNode } from "react";

import * as s from "../src/server/db/schema";

import { girisYap, KENYA, kur, type Ortam } from "./helpers/para-altin-db";
import { ciz, istemciKancalari, metin } from "./helpers/sunucu-cizimi";

const SERVER_URL = process.env.MAGAZA_URUNU_TEST_DATABASE_URL;
const DB_NAME = `laffogato_magaza_urunu_${process.pid}`;

describe("Satışlar'da mağaza ürünü (PN07), veritabanında", { skip: !SERVER_URL && "MAGAZA_URUNU_TEST_DATABASE_URL yok" }, () => {
  let o: Ortam;
  type Sayfa = (p: { searchParams: Promise<Record<string, string>> }) => unknown;
  let satislar: Sayfa;
  /** Marina'nın satış ayı ve satırları kimlikli satırlar yazılmadan önce */
  let once: { revenue: number; qty: number; grossProfit: number; cost: number; unmatched: number; lines: string };

  before(async () => {
    o = await kur(SERVER_URL!, DB_NAME, "verili");
    istemciKancalari("/panel/satislar");
    satislar = (await import("../src/app/panel/satislar/page")).default as never;
  });

  after(async () => {
    await o?.kapat();
  });

  const sayfa = async (sp: Record<string, string> = {}) => {
    const dis = (await satislar({ searchParams: Promise.resolve(sp) })) as ReactElement<{ children: ReactNode }>;
    return metin(await ciz(dis));
  };
  const model = async () => (await import("../src/server/data/dataset")).loadModel();

  test("kimlikli satır yokken: kafe satırında alan yok, mağaza ürünü listesi boş", async () => {
    await girisYap(o, o.users.admin, "marina");
    const m = await model();
    assert.ok(m.ds.salesLines.length > 0, "Marina'nın satış satırı var");
    assert.ok(m.ds.salesLines.every((l) => !("perakendeKimlikli" in l)), "kafe satırında perakendeKimlikli yok");
    const ms = m.monthSales(o.ay);
    assert.deepEqual(ms.perakende, []);
    once = { revenue: ms.revenue, qty: ms.qty, grossProfit: ms.grossProfit, cost: ms.cost, unmatched: ms.unmatched.length, lines: JSON.stringify(ms.lines.map((l) => [l.line.posName, l.line.qty, l.line.revenue])) };
    const yazi = await sayfa({ ay: o.ay });
    assert.doesNotMatch(yazi, /Mağaza ürünü|mağaza ürünü/, "kimlikli satır yokken mağaza ürünü sözü yok");
  });

  test("kimlikli satırlar: bütünüyle kimlikli satır mağaza ürünü, karışık satır eşleşmeyen; ay toplamı ve kâr aynı", async () => {
    const { d1, d2 } = o.seed;
    await o.db.insert(s.posDailySales).values([
      { date: d1, branchId: "marina", posName: "Marina Kupa", qty: 2, revenue: 300, perakendeKimligi: 999_999 },
      { date: d1, branchId: "marina", posName: "Marina Kurabiye", qty: 3, revenue: 150 },
      { date: d2, branchId: "marina", posName: "Marina Kurabiye", qty: 1, revenue: 50, perakendeKimligi: 999_998 },
    ]);
    await girisYap(o, o.users.admin, "marina");
    const m = await model();
    const kupa = m.ds.salesLines.find((l) => l.posName === "Marina Kupa");
    const kurabiye = m.ds.salesLines.find((l) => l.posName === "Marina Kurabiye");
    assert.deepEqual(kupa?.perakendeKimlikli, { qty: 2, revenue: 300 });
    assert.deepEqual(kurabiye?.perakendeKimlikli, { qty: 1, revenue: 50, karisik: true });
    assert.ok(
      m.ds.salesLines.filter((l) => !l.posName.startsWith("Marina K")).every((l) => !("perakendeKimlikli" in l)),
      "kimliksiz satırlarda alan yok",
    );
    const ms = m.monthSales(o.ay);
    assert.deepEqual(
      ms.perakende.map((l) => l.line.posName),
      ["Marina Kupa"],
    );
    assert.ok(ms.unmatched.some((l) => l.line.posName === "Marina Kurabiye"), "karışık satır eşleşmeyende");
    assert.ok(!ms.unmatched.some((l) => l.line.posName === "Marina Kupa"), "mağaza ürünü eşleşmeyende değil");
    // Yalnız sınıflandırma: yeni satırların cirosu ve adedi eklenir, mağaza ürününün maliyeti eşleşmeyen gibi tahmini
    assert.equal(ms.revenue, once.revenue + 500);
    assert.equal(ms.qty, once.qty + 6);
    assert.equal(ms.unmatched.length, once.unmatched + 1);
    const kupaCalc = ms.perakende[0];
    assert.ok(Math.abs(kupaCalc.cost - kupaCalc.net * ms.avgCostRatio) < 1e-6, "maliyet net ciro × ortalama oran");

    // Ayarlar › AsilPOS kartının eşleşmeyen adları (bildirimin sayısı) Satışlar'ın eşleşmeyenleriyle aynı ayrımı yapar
    const { loadAsilposCard } = await import("../src/server/asilpos/status");
    const kart = await loadAsilposCard(o.db, "marina");
    const adlar = kart.unmatched.map((u) => u.posName);
    assert.ok(adlar.includes("Marina Kurabiye"), "kimliksiz günü olan satır kartta eşleşmeyen");
    assert.ok(!adlar.includes("Marina Kupa"), "kimlikli satır kartta eşleşmeyen değil");

    // Satışlar ekranı: sayaçta mağaza ürünü ayrı, tabloda rozet ve süzgeç
    const yazi = await sayfa({ ay: o.ay });
    assert.match(yazi, /1 mağaza ürünü \(eşleşmeyen sayılmaz\)/);
    assert.match(yazi, /Mağaza ürünü/);
    assert.match(yazi, /tahmini · mağaza ürünü/);
    // Karışık satır: Satışlar 4 adet gösterir, kartın 3 adediyle farkı (kimlikli 1 adet) satırda söylenir
    assert.equal(ms.unmatched.find((l) => l.line.posName === "Marina Kurabiye")?.line.qty, 4);
    assert.equal(kart.unmatched.find((u) => u.posName === "Marina Kurabiye")?.qty, 3);
    assert.match(yazi, /Marina Kurabiye[\s\S]*?1 adedi mağaza ürünü, eşleştirilmez/);
  });

  test("Tuzla'nın satış satırları ve ay toplamı kimlikli Marina satırlarından etkilenmez", async () => {
    await girisYap(o, o.users.admin, "tuzla");
    const m = await model();
    assert.ok(m.ds.salesLines.every((l) => !("perakendeKimlikli" in l)), "Tuzla'da alan yok");
    assert.deepEqual(m.monthSales(o.ay).perakende, []);
    const yazi = await sayfa({ ay: o.ay });
    assert.doesNotMatch(yazi, /Mağaza ürünü|mağaza ürünü/);
  });

  test("Kenya mağazası: bütünüyle kimlikli AsilPOS satırının rozeti 'Mağaza ürünü', karışık satırınki bugünkü gibi", async () => {
    const b = KENYA.id;
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, b, { switchDay: `${o.ay}-01` }, "PN07 testi"));
    await o.db.delete(s.salesLines).where(eq(s.salesLines.branchId, b));
    await o.db.delete(s.posDailySales).where(eq(s.posDailySales.branchId, b));
    const { d1, d2 } = o.seed;
    await o.db.insert(s.posDailySales).values([
      { date: d1, branchId: b, posName: "Duvet Cover", qty: 3, revenue: 3_480, perakendeKimligi: 999_999 },
      { date: d1, branchId: b, posName: "Kahve", qty: 2, revenue: 400 },
      { date: d2, branchId: b, posName: "Kahve", qty: 1, revenue: 200, perakendeKimligi: 999_998 },
    ]);
    await girisYap(o, o.users.admin, b);
    const yazi = await sayfa({ ay: o.ay });
    assert.match(yazi, /Duvet Cover[\s\S]*?Mağaza ürünü · AsilPOS · 1 gün/);
    assert.equal((yazi.match(/Mağaza ürünü · AsilPOS/g) ?? []).length, 2, "telefon ve masaüstü: yalnız Duvet Cover");
    assert.match(yazi, /Kahve[\s\S]*?AsilPOS · 2 gün/);
  });
});
