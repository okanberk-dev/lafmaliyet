// Gün alımında perakende satırının kataloğa bağlanması (KP-20b'nin panel payı; docs/ASILPOS.md › Gün sonu, `lines[].perakendeId`;
// docs/PERAKENDE-KATALOG.md), gerçek Postgres'te. Kütükte üç mağaza var (açılış kapısı eylemi reddettiği için satırlar
// doğrudan yazılır): Nairobi ve Mombasa (Kenya, KES) ile Kadıköy (Türkiye, TRY); "Espresso" adı Türkiye'nin ürününe hafızada
// bağlı. Ülke ya da şube adı değil şubenin profili okunur (iş türü perakende, para birimi):
//
// - Mağazanın satırı kasanın gönderdiği kimlikle aynı şubenin katalog ürününe bağlanır (arşivdeki ürün de); Türkiye ürününe
//   hiçbir yoldan bağlanmaz: ne gün alımında (TRY mağazasında da: ad hafızası, sitenin kalemi), ne sonradan ad eşleştirmesiyle,
//   ne elle; veritabanı da izin vermez (CHECK);
// - başka şubenin ya da olmayan ürünün kimliği reddedilir: satır ürünsüz kalır, yolu ve nedeni günlüğe yazılır;
// - alanı olmayan satır bugünkü gibi (yabancı para birimli şubede ürünsüz, TRY mağazasında kafe adımlarıyla);
// - bağlı satır kasanın yanıtında eşleşmeyen sayılmaz; Ayarlar › AsilPOS kartında kimlikli satır (bağlı ya da reddedilen)
//   eşleşmeyen sayılmaz;
// - kafe günü (Marina) bayt bayt bugünkü gibi yazılır (satırlar, yanıt ve saklanan gövde; özet değişiklikten önceki kodla
//   alındı), perakende tablosu ve şubenin iş türü okunmaz (sorgu günlüğü).
//
// ASILPOS_PERAKENDE_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: ASILPOS_PERAKENDE_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/asilpos-perakende-kimligi-db.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, test } from "node:test";

import { asc, eq, sql } from "drizzle-orm";

import { parsePosDay, type PosDayPush } from "../src/lib/asilpos/day";
import * as s from "../src/server/db/schema";

import { gunYaz, kurAdEsleme, kutukOkumasi, NAIROBI, SIMDI, sorgulariYakala, type AdEslemeOrtami, type Temel } from "./helpers/ad-esleme-db";

const URL_ = process.env.ASILPOS_PERAKENDE_TEST_DATABASE_URL;

/** İkinci Kenya mağazası: aynı ülke ve para birimi, başka katalog */
const MOMBASA = { ...NAIROBI, id: "mombasa", name: "Mombasa", sortOrder: 5 };
/** Türkiye mağazası: ana para birimi (kafe adımları ona açık), iş türü perakende */
const KADIKOY = { ...NAIROBI, id: "kadikoy", name: "Kadıköy", sortOrder: 6, country: "TR", currency: "TRY", locale: "tr" as const };

/** Gün alımının şubenin iş türünü okuyan sorgusu (yalnız kimlikli satır gelince) */
const isTuruOkumasi = (q: string) => /^select "business_type" from "branches"/.test(q);

/** Kasanın gün gövdesi (uçla aynı ayrıştırma); satır alanları olduğu gibi. `currency`: Kenya'nın kasası gibi (Türkiye göndermez) */
function govde(date: string, lines: Record<string, unknown>[], currency?: string): PosDayPush {
  const body = {
    version: 1,
    source: "asilpos",
    date,
    ...(currency ? { currency } : {}),
    z: { zNo: 7, receipts: 3, zTotal: 300, cash: 300, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null },
    lines: lines.map((l) => ({ siteMenuId: null, slot: null, qty: 1, revenue: 100, isService: false, ...l })),
    ikram: [],
    payments: [],
  };
  const r = parsePosDay(JSON.stringify(body), new Date(SIMDI));
  if (!r.ok) throw new Error(`gün gövdesi okunamadı: ${r.field}`);
  return r.data;
}

/** console.warn'ı yakalar */
async function uyarilar<T>(fn: () => Promise<T>): Promise<{ out: T; log: string[] }> {
  const log: string[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => void log.push(a.map(String).join(" "));
  try {
    return { out: await fn(), log };
  } finally {
    console.warn = warn;
  }
}

describe("gün alımında perakende kimliği (KP-20b): mağazanın satırı kendi kataloğuna bağlanır", { skip: !URL_ && "ASILPOS_PERAKENDE_TEST_DATABASE_URL yok" }, () => {
  let o: AdEslemeOrtami;
  let t: Temel;
  /** Katalog: Nairobi'nin iki ürünü (biri arşivde), Mombasa'nın ve Kadıköy'ün birer ürünü */
  let k: { nairobi: number; nairobiArsiv: number; mombasa: number; kadikoy: number };

  const satirlar = (branchId: string) =>
    o.db
      .select({ posName: s.posDailySales.posName, productId: s.posDailySales.productId, perakendeUrunId: s.posDailySales.perakendeUrunId, isService: s.posDailySales.isService })
      .from(s.posDailySales)
      .where(eq(s.posDailySales.branchId, branchId))
      .orderBy(asc(s.posDailySales.id));

  before(async () => {
    o = await kurAdEsleme(URL_!, `lm_perakende_gun_${process.pid}`, { kenya: true });
    await o.db.insert(s.branches).values([MOMBASA, KADIKOY]);
  });
  after(async () => {
    await o?.kapat();
  });
  beforeEach(async () => {
    t = await o.sifirla();
    await o.db.execute(sql`TRUNCATE perakende_urunler RESTART IDENTITY CASCADE`);
    const urun = (branchId: string, ad: string, arsiv = false) => ({ branchId, ad, fiyat: 199_000, ...(arsiv ? { arsivlendiAt: new Date(SIMDI) } : {}) });
    const rows = await o.db
      .insert(s.perakendeUrunler)
      .values([urun(NAIROBI.id, "Duvet Cover"), urun(NAIROBI.id, "Cushion", true), urun(MOMBASA.id, "Pillow"), urun(KADIKOY.id, "Nevresim")])
      .returning({ id: s.perakendeUrunler.id });
    k = { nairobi: rows[0].id, nairobiArsiv: rows[1].id, mombasa: rows[2].id, kadikoy: rows[3].id };
  });

  test("Kenya mağazası: kendi kataloğundaki kimlik bağlanır (arşivdeki de); başka şubenin ve olmayan kimlik reddedilir, günlüğe; alanı olmayan satır ürünsüz", async () => {
    const gun = govde("2026-12-05", [
      { posName: "DUVET COVER", perakendeId: k.nairobi },
      { posName: "CUSHION", perakendeId: k.nairobiArsiv },
      { posName: "PILLOW", perakendeId: k.mombasa },
      { posName: "THROW", perakendeId: 999_999 },
      { posName: "Espresso" },
      { posName: "GIFT WRAP", isService: true },
    ], NAIROBI.currency);
    const { out: r, log } = await uyarilar(() => o.ingest.storePosDay(o.db, gun, new Date(SIMDI), NAIROBI.id));
    // Bağlı iki satır ve hizmet eşleşmiş sayılır; reddedilen ve alanı olmayan satır kasaya eşleşmeyen olarak döner
    assert.deepEqual(r, { ok: true, lines: 6, matched: 3, unmatched: ["Espresso", "PILLOW", "THROW"] });
    assert.deepEqual(
      (await satirlar(NAIROBI.id)).map((x) => [x.posName, x.productId, x.perakendeUrunId, x.isService]),
      [
        ["DUVET COVER", null, k.nairobi, false],
        ["CUSHION", null, k.nairobiArsiv, false],
        ["PILLOW", null, null, false],
        ["THROW", null, null, false],
        ["Espresso", null, null, false],
        ["GIFT WRAP", null, null, true],
      ],
    );
    // Ret günlükte: gün, şube ve satırın yolu (kimliğin değeri değil)
    const ret = log.find((w) => w.includes("perakende kimliği")) ?? "";
    assert.match(ret, /şubenin kataloğunda yok/);
    assert.match(ret, /2026-12-05/);
    assert.match(ret, /nairobi/);
    assert.match(ret, /lines\.2\.perakendeId, lines\.3\.perakendeId/);
    assert.doesNotMatch(ret, /999999/);
    // Saklanan gövde kasanın gönderdiğini taşır (sürüm geçmişi)
    const [rev] = await o.db.select({ body: s.posDayRevisions.body }).from(s.posDayRevisions).where(eq(s.posDayRevisions.branchId, NAIROBI.id));
    assert.deepEqual(
      (rev.body as PosDayPush).lines.map((l) => l.perakendeId ?? null),
      [k.nairobi, k.nairobiArsiv, k.mombasa, 999_999, null, null],
    );
    // Aynı gün yeniden gelince (düzeltme) bağ yeniden kurulur
    await uyarilar(() => o.ingest.storePosDay(o.db, gun, new Date(SIMDI), NAIROBI.id));
    assert.deepEqual((await satirlar(NAIROBI.id)).map((x) => x.perakendeUrunId), [k.nairobi, k.nairobiArsiv, null, null, null, null]);
  });

  test("Türkiye mağazası (TRY, perakende): kimlikli satır Türkiye ürününe bağlanmaz; başka şubenin kimliği ürünsüz; alanı olmayan satır bugünkü gibi bağlanır", async () => {
    const gun = govde("2026-12-06", [
      // Ad hafızası "Espresso"yu Türkiye ürününe bağlar; kimlik varken bu yol çalışmaz
      { posName: "Espresso", perakendeId: k.kadikoy },
      // Sitenin kalemi Latte'ye çıkar; başka şubenin kimliği reddedilir, satır kafe adımına da düşmez
      { posName: "LATTE ORTA", siteMenuId: "mnu-0700", slot: "M", perakendeId: k.nairobi },
      // Alanı olmayan satır: bugünkü sıra (sitenin kalemi)
      { posName: "LATTE BUYUK", siteMenuId: "mnu-0700", slot: "M" },
    ]);
    const { out: r } = await uyarilar(() => o.ingest.storePosDay(o.db, gun, new Date(SIMDI), KADIKOY.id));
    assert.deepEqual(r, { ok: true, lines: 3, matched: 2, unmatched: ["LATTE ORTA"] });
    assert.deepEqual(
      (await satirlar(KADIKOY.id)).map((x) => [x.posName, x.productId, x.perakendeUrunId]),
      [
        ["Espresso", null, k.kadikoy],
        ["LATTE ORTA", null, null],
        ["LATTE BUYUK", t.latte, null],
      ],
    );
  });

  test("sonradan bağlama: ad eşleştirmesi (Satışlar ve hafızanın yeniden bağlaması) bağlı satıra dokunmaz; veritabanı Türkiye ürününü yazdırmaz", async () => {
    await uyarilar(() => o.ingest.storePosDay(o.db, govde("2026-12-06", [{ posName: "DUVET COVER", perakendeId: k.kadikoy }]), new Date(SIMDI), KADIKOY.id));
    await gunYaz(o.db, "marina", "2026-12-07", [{ posName: "DUVET COVER" }]);
    // Marina'da adı Latte'ye eşleştir: Marina'nın ürünsüz satırı bağlanır, Kadıköy'ün kataloğa bağlı satırı yerinde kalır
    const r = await o.withBranchScope("marina", () =>
      o.sales.matchAsilposName({ month: "2026-12", posName: "DUVET COVER", productId: t.latte, isService: false, current: { productId: null, isService: false } }),
    );
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual((await satirlar("marina")).map((x) => [x.posName, x.productId]), [["DUVET COVER", t.latte]]);
    assert.deepEqual((await satirlar(KADIKOY.id)).map((x) => [x.posName, x.productId, x.perakendeUrunId]), [["DUVET COVER", null, k.kadikoy]]);
    // Hafızanın yeniden bağlaması da (ay vermeden)
    const n = await o.db.transaction(async (tx) => (await import("../src/server/asilpos/rematch")).rematchPosSalesByName(tx, "DUVET COVER", { productId: t.espresso, isService: false }));
    assert.equal(n, 0);
    assert.deepEqual((await satirlar(KADIKOY.id)).map((x) => [x.productId, x.perakendeUrunId]), [[null, k.kadikoy]]);
    // Veritabanı: kataloğa bağlı satıra panelin ürünü yazılamaz
    await assert.rejects(
      o.db.update(s.posDailySales).set({ productId: t.espresso }).where(eq(s.posDailySales.branchId, KADIKOY.id)),
      (e: unknown) => /pos_daily_sales_perakende_kimligi_ck/.test(String((e as { cause?: unknown }).cause ?? e)),
    );
  });

  test("Ayarlar › AsilPOS kartı: kimlikli satır (kataloğa bağlı ya da reddedilen) eşleşmeyen adlarda yok, kimliksiz satır var", async () => {
    await uyarilar(() =>
      o.ingest.storePosDay(
        o.db,
        govde("2026-12-05", [{ posName: "DUVET COVER", perakendeId: k.nairobi }, { posName: "PILLOW", perakendeId: k.mombasa }, { posName: "THROW" }], NAIROBI.currency),
        new Date(SIMDI),
        NAIROBI.id,
      ),
    );
    const { loadAsilposCard } = await import("../src/server/asilpos/status");
    const kart = await loadAsilposCard(o.db, NAIROBI.id, new Date(SIMDI));
    // Reddedilen kimlikli satır ad eşleştirmesiyle bağlanmaz (listede kalırdı); kasanın yanıtında eşleşmeyen olarak döner
    assert.deepEqual(
      kart.unmatched.map((u) => u.posName),
      ["THROW"],
    );
  });

  test("kafe şubesi (Marina): kimlikli satır gelince şubenin iş türü bir kez okunur, katalog okunmaz; satır kafe adımlarına düşmez, ürünsüz kalır, nedeni günlükte", async () => {
    const gun = govde("2026-12-08", [{ posName: "Espresso", perakendeId: k.nairobi }, { posName: "LATTE ORTA", siteMenuId: "mnu-0700", slot: "M" }]);
    const { out, sorgular } = await sorgulariYakala(o.db, () => uyarilar(() => o.ingest.storePosDay(o.db, gun, new Date(SIMDI), "marina")));
    assert.deepEqual(out.out, { ok: true, lines: 2, matched: 1, unmatched: ["Espresso"] });
    assert.deepEqual((await satirlar("marina")).map((x) => [x.posName, x.productId, x.perakendeUrunId]), [
      ["Espresso", null, null],
      ["LATTE ORTA", t.latte, null],
    ]);
    assert.equal(sorgular.filter((q) => /perakende_urunler/.test(q)).length, 0, "kafede katalog okunmaz");
    assert.equal(sorgular.filter(isTuruOkumasi).length, 1, "kimlikli satır gelince şubenin iş türü bir kez okunur");
    const ret = out.log.find((w) => w.includes("perakende kimliği")) ?? "";
    assert.match(ret, /lines\.0\.perakendeId/);
    assert.match(ret, /şube perakende değil/);
    assert.doesNotMatch(ret, /kataloğunda yok/);
  });

  test("sabit: kafe günü (Marina, altın gövde) bayt bayt bugünkü gibi yazılır; katalog ve iş türü okunmaz", async () => {
    const r = parsePosDay(readFileSync("tests/fixtures/asilpos-gun.golden.json", "utf8"), new Date(SIMDI));
    assert.ok(r.ok, r.ok ? "" : r.field);
    const { out, sorgular } = await sorgulariYakala(o.db, () => o.ingest.storePosDay(o.db, r.data, new Date(SIMDI), "marina"));
    const d = s.posDailySales;
    const rows = await o.db
      .select({ date: d.date, branchId: d.branchId, posName: d.posName, productId: d.productId, siteMenuId: d.siteMenuId, slot: d.slot, saleItemId: d.saleItemId, qty: d.qty, revenue: d.revenue, gross: d.gross, isAddon: d.isAddon, isService: d.isService, asilposService: d.asilposService, listPrices: d.listPrices })
      .from(d)
      .orderBy(asc(d.id));
    const [rev] = await o.db.select({ body: s.posDayRevisions.body }).from(s.posDayRevisions);
    const ozet = createHash("sha256").update(JSON.stringify({ out, rows, body: rev.body })).digest("hex");
    // Özet bu değişiklikten önceki kodla alındı
    assert.equal(ozet, "4a4b4ccb09dbb4dc361bb57852e569aee44713ff5c8a66ee2d742e4f85ca87cf");
    // Sorgu sayısı ve şube kütüğü okumaları değişiklikten önceki kodla aynı (19 sorgu, kütük 4 kez); katalog ve şubenin iş
    // türü ayrıca okunmaz
    assert.equal(sorgular.length, 19, "sorgu sayısı bugünkü gibi");
    assert.equal(kutukOkumasi(sorgular), 4, "şube kütüğü okumaları bugünkü gibi");
    assert.equal(sorgular.filter((q) => /perakende_urunler/.test(q)).length, 0, "kafede katalog okunmaz");
    assert.equal(sorgular.filter(isTuruOkumasi).length, 0, "kimliksiz günde şubenin iş türü ayrıca okunmaz");
    // Kafe satırlarında perakende kimliği ve katalog bağı boş
    const perakende = await o.db.select({ kimlik: d.perakendeKimligi, urun: d.perakendeUrunId }).from(d).orderBy(asc(d.id));
    assert.equal(perakende.length, rows.length);
    assert.ok(perakende.length > 0, "kafe günü satır yazdı");
    assert.deepEqual(perakende, Array(rows.length).fill({ kimlik: null, urun: null }));
  });
});
