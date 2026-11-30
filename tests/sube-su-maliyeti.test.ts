// Şube seçiliyken işletme geneli kalan iki hesap (denetim 21 Kasım; docs/SUBE.md › Şube görünümünde maliyet):
// #4 su + buz: su fiyatı hesabı 29 Kasım 2026'da kaldırıldı (docs/planlar/modpos-kaldirma.md › Su fiyatı hesabı): su ve
//    buz maliyetsiz, ürün ve reçete maliyeti seçili şubeye göre değişmez; SU GİDERİ sabit gider olarak kalır.
// #32 Ayarlar › Stok değerleme önizlemesi "Tümü"nün sayımlarıyla: ayar işletme genelinin kâr-zararını değiştirir.
// Veri: Excel'in Eylül verisi (calc.test.ts ile aynı tohum), satışlar iki şubeye bölünmüş.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createModel, type Model } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import type { SiteSalesLine, SiteSalesMonth } from "../src/lib/site-sales/schema";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const oku = (p: string) => readFileSync(join(root, p), "utf8");
const data: SeedData = JSON.parse(oku("tests/fixtures/baslangic/veri.json"));
const excel = datasetFromSeed(data);

const M = "2026-09";
const none = { orders: 0, grossMinor: 0, discountMinor: 0, deliveryMinor: 0, refundedMinor: 0, netMinor: 0, kdvMinor: 0, unknownKdvNetMinor: 0 };
function siteMonth(month: string, lines: SiteSalesLine[]): SiteSalesMonth {
  return {
    month,
    pulledAt: `${month}-28T06:00:00.000Z`,
    now: `${month}-28T06:00:00.000Z`,
    from: `${month}-01`,
    to: `${month}-30`,
    closed: true,
    cafe: { ...none, orders: 50, grossMinor: 1_500_000, netMinor: 1_500_000, kdvMinor: 136_364, lines },
    shop: { ...none },
    karaoke: { bookings: 0, collectedMinor: 0, refundedMinor: 0, netMinor: 0, refundPendingMinor: 0, kdvMinor: 0, unknownKdvNetMinor: 0 },
    manual: { orders: 0, grossMinor: 0, netMinor: 0 },
  };
}

// "Tümü": Eylül'e 3.000 ₺ SU GİDERİ; Americano M siteye bağlı, 100 adet online satılmış (180 ml su = 18 L)
const americano = excel.products.find((p) => p.name === "Americano" && p.size === "M")!;
const tum: Dataset = {
  ...excel,
  currentMonth: "2026-10",
  wasteEntries: [],
  products: excel.products.map((p) => (p.id === americano.id ? { ...p, siteMenuId: "mnu-0010", siteMenuSlot: "M" as const } : p)),
  pnlEntries: [...excel.pnlEntries, { month: M, rowKey: "manual:su", amount: 3000, note: null }],
  siteSales: [siteMonth(M, [{ menuItemId: "mnu-0010", size: "M", name: "Americano", qty: 100, listMinor: 100 * 15_000 }])],
};

/** Şube görünümü (veri yükleyicinin verdiği gibi): satış satırları şubenin payı kadar, online satış yok (fiziksel şube), SU GİDERİ her şubede */
function sube(id: string, name: string, share: number): Dataset {
  return {
    ...tum,
    branchView: { id, name, kind: "fiziksel" },
    salesLines: tum.salesLines.map((l) => ({ ...l, qty: l.qty * share, revenue: l.revenue * share })),
    siteSales: [],
  };
}
const tumModel = createModel(tum);
const tuzla = createModel(sube("tuzla", "Tuzla", 2 / 3));
const marina = createModel(sube("marina", "Marina", 1 / 3));
const costs = (m: Model) => new Map(m.products.map((p) => [p.product.id, p.cost]));

test("#4: su ve buz maliyetsiz; şube seçiliyken ürün maliyetleri Tümü'yle aynı, SU GİDERİ reçeteye dağıtılmaz", () => {
  const water = tum.ingredients.filter((i) => i.priceSource === "water");
  assert.ok(water.length > 0, "tohumda su ve buz var");
  for (const i of water) assert.equal(tumModel.unitCost.get(i.id), 0, i.name);
  assert.deepEqual(costs(tuzla), costs(tumModel));
  assert.deepEqual(costs(marina), costs(tumModel));
  // SU GİDERİ girilmiş Tümü ile girilmemiş veri kümesi aynı ürün maliyetini verir
  assert.deepEqual(costs(createModel({ ...tum, pnlEntries: excel.pnlEntries })), costs(tumModel));
  assert.equal("water" in tumModel, false, "motor su hesabı döndürmez");
});

test("#32 kaynak: Ayarlar › Stok değerleme önizlemesi şube seçiliyken Stok değeri alanının kipiyle (firma kipinde Tümü modeli)", () => {
  const p = oku("src/app/panel/ayarlar/page.tsx");
  // Şube ayrımı parça 5: firma kipinde "Tümü"nün modeli (#32), şube kipinde şubenin modeli (şubenin havuzu)
  assert.match(p, /const valuationScope = model\.ds\.branchView \? await areaScope\("stok_degeri"\) : ALL_BRANCHES;/);
  assert.match(p, /const company = model\.ds\.branchView && valuationScope === ALL_BRANCHES \? await loadModel\(\{ scope: valuationScope \}\) : model;/);
  assert.match(p, /fifoMonthOptions\(company\.countedMonths, company\.fifoStart, company\.ds\.currentMonth \?\? currentMonthTR\(\)\)/);
  assert.match(p, /start=\{company\.fifoStart\}/);
  assert.match(p, /rows=\{valuationRows\(company, fifoOptions\)\}/);
  assert.match(p, /openingOverrides=\{company\.ds\.pnlEntries\.filter\(\(e\) => e\.rowKey === "stock:opening"\)/);
  assert.doesNotMatch(p, /valuationRows\(model,/);
});

test("#32: şube modeli sayımı ve elle girilmiş devri görmez; önizleme bu yüzden Tümü'yle (motor)", () => {
  // Aynı ay iki şubede sayıldı, Eylül'ün kapanışı Gelir-giderde elle girildi (stock:* yalnız Tümü'de; branchPnlEntry)
  const esp = excel.ingredients.find((i) => i.name === "Espresso çekirdeği")!;
  const counts = [
    { month: M, ingredientId: esp.id, qty: 2, factor: 1000, branchId: "tuzla" },
    { month: M, ingredientId: esp.id, qty: 1, factor: 1000, branchId: "marina" },
  ];
  const stockClosing = { month: M, rowKey: "stock:closing", amount: 12_345, note: null };
  const all = createModel({ ...tum, stockCounts: counts, pnlEntries: [...tum.pnlEntries, stockClosing] });
  const mar = createModel({ ...sube("marina", "Marina", 1 / 3), stockCounts: counts.filter((c) => c.branchId === "marina") });
  assert.equal(all.closingStock(M).overridden, true, "Tümü elle girilmiş kapanışı görür");
  assert.equal(mar.closingStock(M).overridden, false, "şube görmez");
  assert.ok(all.valuationPreview(M).old > mar.valuationPreview(M).old, "şubenin stoğu kısmi");
});
