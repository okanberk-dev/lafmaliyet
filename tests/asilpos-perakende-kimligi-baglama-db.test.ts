// Kimlikli mağaza satırı panelin Türkiye ürününe hiçbir yoldan bağlanmaz (KP-20b; docs/ASILPOS.md › Gün sonu › Mağaza
// satırı), gerçek Postgres'te. Kasanın gönderdiği kimlik satırla saklanır (`pos_daily_sales.perakende_kimligi`, kabul de
// edilse reddedilse de); reddedilen kimlikli satır ve katalog bağı düşmüş satır (`perakende_urun_id` boş, kimlik dolu)
// kimliksiz satırdan bu sütunla ayrılır. Kütükte Türk lirasıyla çalışan bir mağaza var (Kadıköy: iş türü perakende, para
// birimi ana para birimi; kafe adımları ona açık); "Espresso" adı Türkiye'nin ürününe hafızada bağlı. Her yolda:
//
// - gün alımı kimliği yazar (kabul edilen, reddedilen; perakende olmayan şubede de), kimliksiz, hizmet ve ek parçası satırında
//   boş bırakır; katalog ürünü silinince bağ düşer, kimlik kalır;
// - veritabanı iki ihlali de reddeder: kimlikli satıra panelin ürünü, kimliksiz satıra katalog bağı;
// - sonradan bağlama (sitenin kalemi, ad; HİZMET de), Satışlar'ın önerileri ve ad eşleştirmesi, "Eski ürün" ve "Yeni ürün
//   aç" (açık satır denetimi), Kasada var'ın öbür şube sayımı, Ayarlar › AsilPOS kartı ve stok defterinin okuma anı
//   kimlikli satırı Türkiye ürününe bağlamaz ve eşleşmemiş saymaz; kimliksiz satır (Marina, Tuzla, Kadıköy) bugünkü gibi.
//
// ASILPOS_PERAKENDE_BAGLAMA_TEST_DATABASE_URL verilmezse atlanır (npm run test:db onu TEST_DATABASE_URL'e bağlar).
// Çalıştırma: ASILPOS_PERAKENDE_BAGLAMA_TEST_DATABASE_URL=postgres://localhost/postgres npx tsx --test tests/asilpos-perakende-kimligi-baglama-db.test.ts

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";

import { and, asc, eq, sql } from "drizzle-orm";

import { parsePosDay, type PosDayPush } from "../src/lib/asilpos/day";
import type { YerelUrun } from "../src/lib/asilpos/yerel-urunler";
import * as s from "../src/server/db/schema";

import { gunYaz, hafiza, kurAdEsleme, NAIROBI, satirlar, SIMDI, type AdEslemeOrtami, type Temel } from "./helpers/ad-esleme-db";

const URL_ = process.env.ASILPOS_PERAKENDE_BAGLAMA_TEST_DATABASE_URL;

/** Türkiye mağazası: ana para birimi (kafe adımları ona açık), iş türü perakende */
const KADIKOY = { ...NAIROBI, id: "kadikoy", name: "Kadıköy", sortOrder: 6, country: "TR", currency: "TRY", locale: "tr" as const };
/** Satışlar'ın açık satır denetiminin ret metni (src/server/actions/sales.ts assertOpenRow) */
const BAYAT = "Satır bu arada değişmiş; sayfayı yenileyin.";

const yerel = (id: string, name: string, posNames: string[]): YerelUrun => ({ id, name, category: "Sıcak içecekler", posNames, price: 90, priceL: null, kdv: 10, active: true, hidden: false, twin: null });

/** Kasanın gün gövdesi (uçla aynı ayrıştırma); satır alanları olduğu gibi */
function govde(date: string, lines: Record<string, unknown>[]): PosDayPush {
  const body = {
    version: 1,
    source: "asilpos",
    date,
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

/** Veritabanı hatası bu kısıtın mı (drizzle hatayı `cause`'a sarar) */
const kisit = (ad: string) => (e: unknown) => new RegExp(ad).test(String((e as { cause?: unknown }).cause ?? e));

describe("kimlikli mağaza satırı (KP-20b): reddedilen ve bağı düşmüş satır da Türkiye ürününe hiçbir yoldan bağlanmaz", { skip: !URL_ && "ASILPOS_PERAKENDE_BAGLAMA_TEST_DATABASE_URL yok" }, () => {
  let o: AdEslemeOrtami;
  let t: Temel;
  /** Katalog: Nairobi'nin bir ürünü; Kadıköy'ün iki ürünü (Nevresim kurulumda silinir: bağı düşer) */
  let k: { nairobi: number; nevresim: number; yastik: number };
  /** Kurulumun gün alımının günlüğü */
  let kurulumGunlugu: string[];

  const satirlari = (branchId: string) =>
    o.db
      .select({
        date: s.posDailySales.date,
        posName: s.posDailySales.posName,
        productId: s.posDailySales.productId,
        isService: s.posDailySales.isService,
        perakendeKimligi: s.posDailySales.perakendeKimligi,
        perakendeUrunId: s.posDailySales.perakendeUrunId,
      })
      .from(s.posDailySales)
      .where(eq(s.posDailySales.branchId, branchId))
      .orderBy(asc(s.posDailySales.date), asc(s.posDailySales.id));
  /** Kadıköy'ün kurulumdaki dört kimlikli satırı (ad, panelin ürünü, hizmet): hepsi ürünsüz ve hizmetsiz kalmalı */
  const kadikoyBagsiz = async () =>
    assert.deepEqual(
      (await satirlari(KADIKOY.id)).filter((x) => x.date === "2026-12-05").map((x) => [x.posName, x.productId, x.isService]),
      [
        ["ESPRESSO", null, false],
        ["LATTE BUYUK", null, false],
        ["NEVRESIM", null, false],
        ["YASTIK", null, false],
      ],
      "Kadıköy'ün kimlikli satırları Türkiye ürününe bağlanmadı",
    );

  before(async () => {
    o = await kurAdEsleme(URL_!, `lm_perakende_bag_${process.pid}`, { kenya: true });
    await o.db.insert(s.branches).values(KADIKOY);
  });
  after(async () => {
    await o?.kapat();
  });
  beforeEach(async () => {
    t = await o.sifirla();
    await o.db.execute(sql`TRUNCATE perakende_urunler RESTART IDENTITY CASCADE`);
    const urun = (branchId: string, ad: string) => ({ branchId, ad, fiyat: 199_000 });
    const rows = await o.db
      .insert(s.perakendeUrunler)
      .values([urun(NAIROBI.id, "Duvet Cover"), urun(KADIKOY.id, "Nevresim"), urun(KADIKOY.id, "Yastık")])
      .returning({ id: s.perakendeUrunler.id });
    k = { nairobi: rows[0].id, nevresim: rows[1].id, yastik: rows[2].id };
    // Kadıköy'ün günü kasadan: başka şubenin kimliği (ad hafızası Türkiye ürününe çıkar), olmayan kimlik (sitenin kalemiyle),
    // kendi kataloğundaki iki kimlik
    const gun = govde("2026-12-05", [
      { posName: "ESPRESSO", qty: 3, perakendeId: k.nairobi },
      { posName: "LATTE BUYUK", siteMenuId: "mnu-0700", slot: "L", perakendeId: 999_999 },
      { posName: "NEVRESIM", perakendeId: k.nevresim },
      { posName: "YASTIK", perakendeId: k.yastik },
    ]);
    kurulumGunlugu = (await uyarilar(() => o.ingest.storePosDay(o.db, gun, new Date(SIMDI), KADIKOY.id))).log;
    // Katalog ürünü silinir (ürün arşivlenir, silinmez; bağ yine de düşerse): perakende_urun_id set null, kimlik kalır
    await o.db.delete(s.perakendeUrunler).where(eq(s.perakendeUrunler.id, k.nevresim));
    // Kafe şubelerinin kimliksiz satırları (aynı adlar; Marina'da sitenin kalemi L boyuyla)
    await gunYaz(o.db, "marina", "2026-12-05", [{ posName: "ESPRESSO" }, { posName: "LATTE L", siteMenuId: "mnu-0700", slot: "L" }, { posName: "NEVRESIM" }, { posName: "YASTIK" }]);
    await gunYaz(o.db, "tuzla", "2026-12-05", [{ posName: "YASTIK" }]);
  });

  test("gün alımı: kasanın kimliği yazılır (kabul edilen, reddedilen; perakende olmayan şubede de); katalog bağı düşünce kimlik kalır; kimliksiz, hizmet ve ek parçası satırında boş", async () => {
    assert.deepEqual(
      (await satirlari(KADIKOY.id)).map((x) => [x.posName, x.productId, x.perakendeKimligi, x.perakendeUrunId]),
      [
        ["ESPRESSO", null, k.nairobi, null],
        ["LATTE BUYUK", null, 999_999, null],
        ["NEVRESIM", null, k.nevresim, null],
        ["YASTIK", null, k.yastik, k.yastik],
      ],
    );
    // Perakende şubesinde ret nedeni: kimlik şubenin kataloğunda yok (değer yazılmaz)
    const ret = kurulumGunlugu.find((w) => w.includes("perakende kimliği")) ?? "";
    assert.match(ret, /şubenin kataloğunda yok/);
    assert.match(ret, /lines\.0\.perakendeId, lines\.1\.perakendeId/);
    assert.doesNotMatch(ret, /999999/);
    // Kimliksiz satır kafe adımlarıyla bağlanır; hizmet ve ek parçası satırında kimlik yok sayılır (sütun boş)
    await uyarilar(() =>
      o.ingest.storePosDay(
        o.db,
        govde("2026-12-07", [
          { posName: "LATTE ORTA", siteMenuId: "mnu-0700", slot: "M" },
          { posName: "HEDIYE PAKETI", isService: true, perakendeId: k.yastik },
          { posName: "EXTRA SHOT", isAddon: true, perakendeId: k.yastik },
        ]),
        new Date(SIMDI),
        KADIKOY.id,
      ),
    );
    assert.deepEqual(
      (await satirlari(KADIKOY.id)).filter((x) => x.date === "2026-12-07").map((x) => [x.posName, x.productId, x.isService, x.perakendeKimligi, x.perakendeUrunId]),
      [
        ["LATTE ORTA", t.latte, false, null, null],
        ["HEDIYE PAKETI", null, true, null, null],
        ["EXTRA SHOT", null, false, null, null],
      ],
    );
    // Kafe şubesi (perakende değil): kimlik yine yazılır, katalog okunmaz; ret nedeni ayrı söylenir
    const { log } = await uyarilar(() => o.ingest.storePosDay(o.db, govde("2026-12-08", [{ posName: "Espresso", perakendeId: k.yastik }]), new Date(SIMDI), "marina"));
    assert.deepEqual(
      (await satirlari("marina")).filter((x) => x.date === "2026-12-08").map((x) => [x.posName, x.productId, x.perakendeKimligi, x.perakendeUrunId]),
      [["Espresso", null, k.yastik, null]],
    );
    const kafeRet = log.find((w) => w.includes("perakende kimliği")) ?? "";
    assert.match(kafeRet, /şube perakende değil/);
    assert.doesNotMatch(kafeRet, /kataloğunda yok/);
  });

  test("kısıtlar: kimlikli satıra panelin ürünü yazılmaz; katalog bağı kimliksiz satırda olmaz", async () => {
    const d = s.posDailySales;
    const kadikoy = (posName: string) => and(eq(d.branchId, KADIKOY.id), eq(d.posName, posName));
    // Reddedilen ve bağı düşmüş kimlikli satır: panelin ürünü yazılamaz
    await assert.rejects(o.db.update(d).set({ productId: t.espresso }).where(kadikoy("ESPRESSO")), kisit("pos_daily_sales_perakende_kimligi_ck"));
    await assert.rejects(o.db.update(d).set({ productId: t.ihlamur }).where(kadikoy("NEVRESIM")), kisit("pos_daily_sales_perakende_kimligi_ck"));
    // Katalog bağı kimliksiz kalamaz: ne yeni satırda ne kimliği silinen satırda
    const satir = { date: "2026-12-09", branchId: KADIKOY.id, posName: "SEPET", qty: 1, revenue: 100 };
    await assert.rejects(o.db.insert(d).values({ ...satir, perakendeUrunId: k.yastik }), kisit("pos_daily_sales_perakende_urun_ck"));
    await assert.rejects(o.db.update(d).set({ perakendeKimligi: null }).where(kadikoy("YASTIK")), kisit("pos_daily_sales_perakende_urun_ck"));
    // İzinli: kimlik tek başına (reddedilen) ve kimlik + kendi katalog bağı
    await o.db.insert(d).values([{ ...satir, perakendeKimligi: 12_345 }, { ...satir, posName: "YASTIK 2", perakendeKimligi: k.yastik, perakendeUrunId: k.yastik }]);
    await kadikoyBagsiz();
  });

  test("sonradan bağlama: sitenin kalemi ve ad eşleştirmesi (HİZMET de) kimlikli satırı bağlamaz; kimliksiz satır bugünkü gibi bağlanır", async () => {
    const { rematchPosSalesBySite, rematchPosSalesByName } = await import("../src/server/asilpos/rematch");
    // Sitenin kalemi: Kadıköy'ün reddedilen satırı da mnu-0700 L ile geldi; yalnız Marina'nınki bağlanır
    assert.equal(await o.db.transaction((tx) => rematchPosSalesBySite(tx, [{ productId: t.latte, siteMenuId: "mnu-0700", slot: "L" }])), 1);
    // Ad: reddedilen (ESPRESSO), bağı düşmüş (NEVRESIM) ve kataloğa bağlı (YASTIK) satır yerinde; kafe satırları bağlanır
    assert.equal(await o.db.transaction((tx) => rematchPosSalesByName(tx, "ESPRESSO", { productId: t.espresso, isService: false })), 1);
    assert.equal(await o.db.transaction((tx) => rematchPosSalesByName(tx, "NEVRESIM", { productId: t.ihlamur, isService: false })), 1);
    assert.equal(await o.db.transaction((tx) => rematchPosSalesByName(tx, "YASTIK", { productId: t.ihlamur, isService: false })), 2);
    // HİZMET eşleştirmesi de kimlikli satıra geçmez
    assert.equal(await o.db.transaction((tx) => rematchPosSalesByName(tx, "LATTE BUYUK", { productId: null, isService: true })), 0);
    await kadikoyBagsiz();
    assert.deepEqual(
      (await satirlari("marina")).map((x) => [x.posName, x.productId]),
      [
        ["ESPRESSO", t.espresso],
        ["LATTE L", t.latte],
        ["NEVRESIM", t.ihlamur],
        ["YASTIK", t.ihlamur],
      ],
    );
  });

  test("Satışlar: öneriler ve ad eşleştirmesi kimlikli satırı bağlamaz; eski ürün ve yeni ürün aç onu açık saymaz", async () => {
    // Öneriler: Marina'nın ESPRESSO'su bağlanır, Kadıköy'ünki yerinde; yalnız Kadıköy'de kimlikli kalan ad uygulanmaz
    const a = await o.sales.applyAsilposMatches("2026-12", [
      { posName: "ESPRESSO", productId: t.espresso },
      { posName: "LATTE BUYUK", productId: t.latte },
    ]);
    assert.deepEqual(a, { ok: true, data: { applied: 1, skipped: 1 } });
    assert.equal(await hafiza(o.db, "LATTE BUYUK"), undefined);
    // Ay toplamının eşleştirmesi: bağı düşmüş satırla aynı adlı Marina satırı bağlanır, Kadıköy'ünki yerinde
    const m = await o.withBranchScope("marina", () =>
      o.sales.matchAsilposName({ month: "2026-12", posName: "NEVRESIM", productId: t.ihlamur, isService: false, current: { productId: null, isService: false } }),
    );
    assert.equal(m.ok, true, JSON.stringify(m));
    // Yalnız Kadıköy'de kimlikli kalan ad: ne eşleştirilir ne hafızaya yazılır
    const yalniz = await o.withBranchScope(KADIKOY.id, () =>
      o.sales.matchAsilposName({ month: "2026-12", posName: "LATTE BUYUK", productId: t.latte, isService: false, current: { productId: null, isService: false } }),
    );
    assert.equal(yalniz.ok, false, JSON.stringify(yalniz));
    assert.equal(await hafiza(o.db, "LATTE BUYUK"), undefined);
    // Açık satır denetimi (assertOpenRow): "Eski ürün" ve "Yeni ürün aç" kimlikli satırı açık saymaz
    assert.deepEqual(await o.sales.setLegacyMatch({ month: "2026-12", posName: "LATTE BUYUK", lineId: null }), { ok: false, error: BAYAT });
    assert.equal(await hafiza(o.db, "LATTE BUYUK"), undefined);
    const urunler = (await o.db.select({ id: s.products.id }).from(s.products)).length;
    const yeni = await o.withBranchScope(KADIKOY.id, () =>
      o.sales.createProductForSalesLine({ month: "2026-12", posName: "LATTE BUYUK", lineId: null, name: "Latte Büyük", size: "L", categoryId: t.cat, price: 205 }),
    );
    assert.deepEqual(yeni, { ok: false, error: BAYAT });
    assert.equal((await o.db.select({ id: s.products.id }).from(s.products)).length, urunler, "ürün açılmadı");
    await kadikoyBagsiz();
    assert.deepEqual((await satirlar(o.db, "ESPRESSO")).map((x) => [x.branchId, x.productId]), [
      ["kadikoy", null],
      ["marina", t.espresso],
    ]);
    assert.deepEqual((await satirlar(o.db, "NEVRESIM")).map((x) => [x.branchId, x.productId]), [
      ["kadikoy", null],
      ["marina", t.ihlamur],
    ]);
  });

  test("Kasada var: öbür şubenin bağlanan satır sayısı kimlikli satırı (kataloğa bağlı, bağı düşmüş) saymaz", async () => {
    await o.yerelKayit.saveYerelUrunler(o.db, "marina", {
      version: 1,
      at: "2026-12-09T21:00:00.000Z",
      total: 2,
      truncated: 0,
      twins: 0,
      items: [yerel("01YST", "Yastık Kek", ["YASTIK"]), yerel("01NEV", "Nevresim Kek", ["NEVRESIM"])],
    });
    // YASTIK: Marina ve Tuzla bağlanır; öbür şubeden yalnız Tuzla (Kadıköy'ün kataloğa bağlı satırı sayılmaz)
    const y = await o.kasadaVar.takeLocalProduct({ branchId: "marina", kasaId: "01YST", name: "Yastık Kek", categoryId: t.cat, rows: [{ posName: "YASTIK", size: "Tek" }] });
    assert.equal(y.ok, true, JSON.stringify(y));
    assert.deepEqual(y.ok && [y.data.lines, y.data.digerSube], [2, 1]);
    // NEVRESIM: yalnız Marina; Kadıköy'ün bağı düşmüş satırı ne bağlanır ne sayılır
    const n = await o.kasadaVar.takeLocalProduct({ branchId: "marina", kasaId: "01NEV", name: "Nevresim Kek", categoryId: t.cat, rows: [{ posName: "NEVRESIM", size: "Tek" }] });
    assert.equal(n.ok, true, JSON.stringify(n));
    assert.deepEqual(n.ok && [n.data.lines, n.data.digerSube], [1, 0]);
    await kadikoyBagsiz();
  });

  test("Ayarlar › AsilPOS kartı: kimlikli satır (reddedilen, bağı düşmüş, kataloğa bağlı) eşleşmeyen adlarda yok; kimliksiz satır var", async () => {
    await gunYaz(o.db, KADIKOY.id, "2026-12-06", [{ posName: "SEPET" }]);
    const { loadAsilposCard } = await import("../src/server/asilpos/status");
    const kart = await loadAsilposCard(o.db, KADIKOY.id, new Date(SIMDI));
    assert.deepEqual(
      kart.unmatched.map((u) => u.posName),
      ["SEPET"],
    );
  });

  test("stok defteri: kimlikli satır okuma anında Türkiye ürününe sayılmaz, reçetesiyle stok düşmez; kimliksiz satır bugünkü gibi düşer", async () => {
    // Aynı ad (hafızada Espresso'ya bağlı) ertesi gün kimliksiz ve ürünsüz yazıldı: okuma anında bağlanır
    await gunYaz(o.db, KADIKOY.id, "2026-12-06", [{ posName: "ESPRESSO", qty: 2 }]);
    const ds = await o.withBranchScope(KADIKOY.id, () => o.dataset.loadDataset());
    const sube = { id: KADIKOY.id, kind: "fiziksel" as const, active: true, features: [] as string[], currency: "TRY" };
    const r = await o.stokDefteri.loadLedgerOutflows({ branch: sube, branchId: KADIKOY.id, startsOn: "2026-12-05", to: "2026-12-06", switchDay: null, model: { ds } });
    const satis = (r.moves.get(t.sut) ?? []).filter((m) => m.kind === "satis").reduce((a, m) => a + m.qty, 0);
    assert.equal(satis, -(2 * 30), "yalnız kimliksiz Espresso'nun sütü düştü");
    assert.deepEqual([...new Set(r.pending.map((p) => p.name))].sort(), ["ESPRESSO", "LATTE BUYUK", "NEVRESIM", "YASTIK"]);
  });
});

