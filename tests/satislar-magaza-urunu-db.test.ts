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
// Kenya mağazasında (Nairobi, KES) ayın satırları perakende ürün kimliğine göre toplanır (src/lib/perakende/satis-gruplari.ts):
// çeşit nitelikleriyle, kimliksiz satır bağsız bölümde; geçiş günü boşken boş durum.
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

  test("Kenya mağazası: ay ürün kimliğine göre; aynı adlı iki çeşit iki satır, eski ve yeni ad tek satır, kimliksiz eski satır bağsız", async () => {
    const b = KENYA.id;
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    await o.db.delete(s.salesLines).where(eq(s.salesLines.branchId, b));
    await o.db.delete(s.posDailySales).where(eq(s.posDailySales.branchId, b));
    const { d1, d2 } = o.seed;
    const nitelik = (renk: string) => [{ name: "Colour", value: renk }, { name: "Size", value: "24 cm" }];
    const [mavi, krem] = await o.db
      .insert(s.perakendeUrunler)
      .values([
        { branchId: b, ad: "Deneme Tabak", sku: "DT-1", nitelikler: nitelik("Mavi"), fiyat: 50_000 },
        { branchId: b, ad: "Deneme Tabak", sku: "DT-2", nitelikler: nitelik("Krem"), fiyat: 50_000 },
      ])
      .returning({ id: s.perakendeUrunler.id });
    const bagli = (id: number) => ({ branchId: b, perakendeKimligi: id, perakendeUrunId: id });
    await o.db.insert(s.posDailySales).values([
      // Eski kasa: iki rengi tek satırda birleştirmiş, kimliksiz
      { date: d1, branchId: b, posName: "Deneme Tabak", qty: 4, revenue: 2_000 },
      // Eski ad, kimlik duruyor (o gün tek renk satıldı); sonra yeni ad
      { date: d2, ...bagli(mavi.id), posName: "Deneme Tabak", qty: 1, revenue: 500 },
      { date: d2, ...bagli(krem.id), posName: "Deneme Tabak · Krem · 24 cm", qty: 3, revenue: 1_500 },
      { date: d1, ...bagli(mavi.id), posName: "Deneme Tabak · Mavi · 24 cm", qty: 2, revenue: 1_000 },
      // Katalogda olmayan kimlik (reddedilen)
      { date: d1, branchId: b, posName: "Deneme Kase", qty: 1, revenue: 250, perakendeKimligi: 999_999 },
    ]);
    await girisYap(o, o.users.admin, b);
    // Geçiş günü boşken günler deneme sayılır: satır yok, boş durum ve ayarın bağlantısı; elle satır eklenmez
    const bos = await sayfa({ ay: o.ay });
    assert.match(bos, /Fills in once the till is set up and the switch-over day is entered/);
    assert.doesNotMatch(bos, /Deneme Tabak|Satır ekle|elle girilir/);
    // Asıl yönetici günü konsolda kendisi girer; öbür yönetici kimden isteyeceğini okur
    assert.match(bos, /Ask the primary admin\./);
    const [{ email }] = await o.db.select({ email: s.users.email }).from(s.users).where(eq(s.users.id, o.users.admin));
    const once = process.env.LADMIN_ANA_ADMIN;
    process.env.LADMIN_ANA_ADMIN = email;
    try {
      const asil = await sayfa({ ay: o.ay });
      assert.match(asil, /Enter it in the management console, on the branch’s page\./);
      assert.doesNotMatch(asil, /Ask the primary admin/);
    } finally {
      if (once === undefined) delete process.env.LADMIN_ANA_ADMIN;
      else process.env.LADMIN_ANA_ADMIN = once;
    }

    await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, b, { switchDay: `${o.ay}-01` }, "Mağazanın Satışlar'ı testi"));
    await girisYap(o, o.users.admin, b);
    const yazi = await sayfa({ ay: o.ay });
    // Telefon ve masaüstü: çeşitler niteliğiyle, sonra bağsız bölüm
    assert.match(yazi, /Deneme Tabak\s*Krem · 24 cm · SKU DT-2\s*3\s*1,500\s+KES\s*500\s+KES/);
    assert.match(yazi, /Deneme Tabak\s*Mavi · 24 cm · SKU DT-1\s*3\s*1,500\s+KES\s*500\s+KES/, "eski ve yeni ad tek satırda");
    assert.match(yazi, /Unlinked lines · 2 lines[\s\S]*?Deneme Tabak\s*4\s*2,000\s+KES[\s\S]*?Deneme Kase\s*1\s*250\s+KES/);
    assert.match(yazi, /Month total\s*11\s*5,250\s+KES/, "iki bölümün toplamı ayın toplamı");
    assert.match(yazi, /4 lines[\s\S]*?2 products/);
    assert.doesNotMatch(yazi, /₺|\bTL\b|Türk lirası|elle girilir|Satır ekle|Mağaza ürünü/);

    // Geçişten önceki ay: AsilPOS'un hangi günden sayıldığını söyler
    const onceki = (await import("../src/lib/reminders")).shiftMonth(o.ay, -1);
    assert.match(await sayfa({ ay: onceki }), /This month is before the switch-over day[\s\S]*?AsilPOS sales count from 1 /);
  });

  test("Kenya mağazasının elle satırları: not ayın durumuna göre; geçiş günü sonradan girilince kasanın günleri de sayılır", async () => {
    const b = KENYA.id;
    const { putBranchSetting } = await import("../src/server/branch-settings");
    const { ASILPOS_GROUP } = await import("../src/lib/branch-settings/groups");
    const gecis = async (switchDay: string | null) => {
      await o.db.transaction((tx) => putBranchSetting(tx, ASILPOS_GROUP, b, { switchDay }, "Mağazanın elle satırları testi"));
      await girisYap(o, o.users.admin, b);
    };
    const { d1, d2 } = o.seed;
    const onceki = (await import("../src/lib/reminders")).shiftMonth(o.ay, -1);
    await o.db.delete(s.salesLines).where(eq(s.salesLines.branchId, b));
    await o.db.delete(s.posDailySales).where(eq(s.posDailySales.branchId, b));
    await o.db.insert(s.months).values({ month: onceki, branchId: b }).onConflictDoNothing();
    await o.db.insert(s.salesLines).values([
      { month: o.ay, branchId: b, posName: "Elle Tabak", qty: 5, revenue: 3_000, sortOrder: 1 },
      { month: onceki, branchId: b, posName: "Elle Kase", qty: 2, revenue: 800, sortOrder: 1 },
    ]);
    // d2 = geçişten önceki gün, d1 = geçiş günü
    await o.db.insert(s.posDailySales).values([
      { date: d2, branchId: b, posName: "Deneme Bardak", qty: 1, revenue: 100 },
      { date: d1, branchId: b, posName: "Deneme Bardak", qty: 4, revenue: 400 },
    ]);
    const IKI_KEZ = /counted twice|Delete only/;
    const TEK = /This month's revenue comes only from these lines/;

    // Geçiş günü yok: kasanın günleri deneme, ay yalnız elle satırlardan; silmek önerilmez
    await gecis(null);
    const yok = await sayfa({ ay: o.ay });
    assert.match(yok, TEK);
    assert.doesNotMatch(yok, IKI_KEZ);
    assert.match(yok, /Month total\s*5\s*3,000\s+KES/);

    // Geçişten önceki ay: aynı not, geçiş gününü de söyler
    await gecis(d1);
    const once = await sayfa({ ay: onceki });
    assert.match(once, TEK);
    assert.match(once, /AsilPOS sales count from 24 /);
    assert.doesNotMatch(once, IKI_KEZ);
    assert.match(once, /Month total\s*2\s*800\s+KES/);

    // Geçiş ayı, satırlar geçiş gününden önce yazılmış (kapsam kaydı yok): elle satır + geçiş gününden sonraki günler
    const ay = await sayfa({ ay: o.ay });
    assert.match(ay, /Month total\s*9\s*3,400\s+KES/, "kasanın geçiş gününden sonraki günü de toplamda");
    assert.match(ay, IKI_KEZ);
    assert.doesNotMatch(ay, TEK);
  });
});
