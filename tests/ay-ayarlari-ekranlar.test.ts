// Ay bazlı ayarlar ekranlarda (docs/AYARLAR.md §2): KDV, fire, komisyon, alış KDV'si, SGK oranı ve yemek kartı "bu aydan
// itibaren" değişince geçen ayın HİÇBİR rakamı ve metni değişmez. Gelir-gider motorunun dışındaki okuyucular: Genel bakış
// (dashboard, kırılımlar), Tutarlılık, Satışlar maliyeti ve brüt kârı, online satış maliyeti, Sayım'ın KDV özeti, asistanın
// ay özeti, Gelir-gider ipuçları ve dışa aktarılan dosyanın sayfaları. Bu ay yeni oranla.
// Çalıştırma: npx tsx --test tests/ay-ayarlari-ekranlar.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type ExcelJS from "exceljs";

import { buildWorkbook } from "../src/app/api/export/workbook";
import { grossProfitBreakdown, netSalesBreakdown, posRevenueBreakdown } from "../src/app/panel/dashboard-breakdowns";
import { createModel, type Model } from "../src/lib/calc/engine";
import { consistency, dashboard, stockVatSummary } from "../src/lib/calc/insights";
import type { Dataset, Settings } from "../src/lib/calc/types";
import { monthSummary } from "../src/lib/mcp/answers/month";
import { settingsAt, type SettingVersion } from "../src/lib/month-settings";
import type { SiteSalesMonth } from "../src/lib/site-sales/schema";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const data: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));
const NOW = "2026-10";
const PREV = "2026-09";
const seed = datasetFromSeed(data);
const base: Dataset = { ...seed, currentMonth: NOW, staff: seed.staff.map((x) => ({ ...x, mealCard: true })) };

/** Ekim'den itibaren değişen oranlar (bugün Ekim): veri kümesi dataset.ts gibi bu ayın ayarını ve sürümleri taşır */
const CHANGES: [keyof Settings, number][] = [
  ["kdv", 0.2],
  ["kdvHizmet", 0.1],
  ["fire", 0.1],
  ["komisyon", 0.03],
  ["kartOrani", 0.9],
  ["alisKdvGida", 0.1],
  ["alisKdvAmbalaj", 0.1],
  ["isverenSgk", 0.1975],
  ["mealCardDaily", 400],
];
const versions: SettingVersion[] = CHANGES.flatMap(([key, value]) => [
  { key, branchId: "", fromMonth: "2000-01", value: base.settings[key] as number },
  { key, branchId: "", fromMonth: NOW, value },
]);
const changed: Dataset = { ...base, settings: settingsAt(base.settings, versions, NOW), settingsBase: base.settings, settingVersions: versions };

const before = createModel(base);
const after = createModel(changed);

/** Sayfanın hücre değerleri (formüllerin sonucu dahil) */
function sheetValues(wb: ExcelJS.Workbook, name: string): unknown[][] {
  const ws = wb.getWorksheet(name);
  assert.ok(ws, `${name} sayfası yok`);
  const out: unknown[][] = [];
  ws.eachRow((row) => out.push((row.values as unknown[]).map((v) => (v && typeof v === "object" && "result" in v ? (v as { result: unknown }).result : v))));
  return out;
}

/**
 * Bugünün ürün kartından gelen alanlar (docs/AYARLAR.md §2): ürün sıralamaları ve kategori tablosu ürünün BUGÜNKÜ fiyatı,
 * reçetesi ve ayarıyla hesaplanır (geçmiş ayın yalnız adedi), satış satırına iliştirilen ürün kartı da öyle. Bunlar ayın
 * rakamı değil; karşılaştırmadan çıkar
 */
const TODAY_CARD = new Set(["product", "bestSellers", "weakest", "topProducts", "bestProduct", "categories", "lowProfitCount", "attentionCount"]);
const monthOnly = (x: unknown) => JSON.parse(JSON.stringify(x, (k, v) => (TODAY_CARD.has(k) ? undefined : v instanceof Map ? [...v] : v instanceof Set ? [...v] : v)));

const plain = (x: unknown) => JSON.parse(JSON.stringify(x, (_k, v) => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : v)));

test("bu ay yeni oranla, geçen ay eski oranla (ön koşul)", () => {
  assert.equal(after.settings.kdv, 0.2);
  assert.equal(after.settingsAt(PREV).kdv, base.settings.kdv);
  assert.equal(after.settingsAt(NOW).fire, 0.1);
  assert.notEqual(after.personnelFor(NOW).total, before.personnelFor(NOW).total, "bu ayın personeli yeni SGK ve yemek kartıyla");
});

test("Satışlar: geçen ayın maliyeti, brüt kârı ve satır birim maliyeti aynı (fire bu aydan değişti)", () => {
  const a = after.monthSales(PREV);
  const b = before.monthSales(PREV);
  assert.equal(a.cost, b.cost);
  assert.equal(a.grossProfit, b.grossProfit);
  assert.equal(a.avgCostRatio, b.avgCostRatio);
  assert.deepEqual(
    a.lines.map((l) => [l.unitCost, l.cost, l.net, l.commission]),
    b.lines.map((l) => [l.unitCost, l.cost, l.net, l.commission]),
  );
  // Bu ayın ürün kartı yeni fire'la: ürün maliyeti değişti (yalnız geçmiş ay korunur)
  const p = after.products.find((x) => x.cost > 0 && !x.fireOverridden)!;
  assert.notEqual(p.cost, before.products.find((x) => x.product.id === p.product.id)!.cost);
});

test("online satışın malzemesi ve Gelir-gider geçen ay aynı", () => {
  assert.deepEqual(plain(after.onlineMonth(PREV)), plain(before.onlineMonth(PREV)));
  const pa = after.pnlMonth(PREV);
  const pb = before.pnlMonth(PREV);
  assert.equal(pa.profit, pb.profit);
  assert.equal(pa.cogs, pb.cogs);
  assert.equal(pa.revenueNet, pb.revenueNet);
});

test("Genel bakış (dashboard), Tutarlılık ve kırılımlar geçen ay aynı", () => {
  const da = dashboard(after, PREV);
  const db = dashboard(before, PREV);
  assert.deepEqual(monthOnly(da), monthOnly(db));
  // Teorik net kâr ve ayın kartları açıkça
  assert.equal(da.theoretical?.netProfit, db.theoretical?.netProfit);
  assert.deepEqual(plain(consistency(after, PREV)), plain(consistency(before, PREV)));
  for (const f of [netSalesBreakdown, grossProfitBreakdown, posRevenueBreakdown]) {
    assert.deepEqual(monthOnly(f(after, da)), monthOnly(f(before, db)), f.name);
  }
});

test("Sayım: geçen ayın KDV özeti ve listede olmayanların oranı ayın alış KDV'siyle", () => {
  const va = stockVatSummary(after.stockSheet(PREV), after.settingsAt(PREV));
  const vb = stockVatSummary(before.stockSheet(PREV), before.settingsAt(PREV));
  assert.deepEqual(plain(va), plain(vb));
  assert.equal(after.settingsAt(PREV).alisKdvGida, base.settings.alisKdvGida);
});

test("asistanın ay özeti geçen ay aynı (KDV metni ayın oranıyla)", () => {
  const ctx = { base: "https://ornek.test", now: new Date("2026-10-20T10:00:00Z") };
  // En çok kazandıranlar ve "N ürünün kârı düşük" uyarısı bugünün ürün kartından (TODAY_CARD gibi)
  const month = (m: Model) => {
    const x = monthSummary(m, PREV, ctx);
    return { ...plain(x), enCokKazandiran: undefined, uyarilar: x.uyarilar.filter((u) => !/ürünün kârı/.test(u)) };
  };
  assert.deepEqual(month(after), month(before));
  assert.ok(monthSummary(after, PREV, ctx).hesap.some((h) => h.includes("÷ 1,1") || h.includes("%10")), "hesap metni Eylül'ün KDV'siyle");
});

test("Gelir-gider ipucu: gösterilen aylarda KDV farklıysa ay ay yazılır", () => {
  const hint = (m: Model) => m.pnlRowDefs([PREV, NOW]).find((r) => r.key === "revenueNet")?.hint ?? "";
  assert.match(hint(after), /ay ay %10 \/ %20 KDV düşülür/);
  assert.match(hint(before), /AYLIK CİRO'dan %10 KDV düşülür/);
});

test("Dışa aktarım: geçen ayın dosyasında Personel, Sayım ve Ayarlar sayfaları aynı (oranlar ayın değeri)", () => {
  const extras = { investments: [], findings: [], now: new Date("2026-10-20T10:00:00Z") };
  const wa = buildWorkbook(after, PREV, extras);
  const wb = buildWorkbook(before, PREV, extras);
  for (const name of ["Personel", "Sayım Eylül 2026", "Ayarlar"]) assert.deepEqual(sheetValues(wa, name), sheetValues(wb, name), name);
  // Bu ayın dosyasında Ayarlar sayfası yeni KDV'yi gösterir ve başlığı ayı söyler
  const now = sheetValues(buildWorkbook(after, NOW, extras), "Ayarlar");
  assert.ok(now.some((r) => r.includes("Satış KDV oranı") && r.includes(0.2)));
  assert.ok(now.some((r) => r.some((c) => typeof c === "string" && c.includes("Ekim 2026 ayında geçerli"))));
});

test("satış listesi olmayan ayın tüketimi: üç yolda da (online eşlenen, online tahmini, ciroya göre) ayın fire ve KDV'si, fire bir kez", () => {
  // Ekim'in satış listesi yok (oran Eylül'ün satırlarından). Fire Eylül'e dek eski oran, Ekim'den %10: Ekim'in tüketimi
  // "baştan beri %10" modeliyle aynı olmalı (oran ayının fire'ı Ekim'e karışmaz)
  const none = { orders: 0, grossMinor: 0, discountMinor: 0, deliveryMinor: 0, refundedMinor: 0, netMinor: 0, kdvMinor: 0, unknownKdvNetMinor: 0 };
  const latte = base.products.find((p) => p.name === "Latte" && p.size === "M")!;
  /** Ekim'de 100 Latte M online; bağlı (menü eşlemesi) ya da bağsız (ortalama oranla tahmin) */
  const site = (menuItemId: string): SiteSalesMonth => ({
    month: NOW,
    pulledAt: `${NOW}-20T06:00:00.000Z`,
    now: `${NOW}-20T06:00:00.000Z`,
    from: `${NOW}-01`,
    to: `${NOW}-20`,
    closed: false,
    cafe: { ...none, orders: 100, grossMinor: 2_000_000, netMinor: 2_000_000, kdvMinor: 181_818, lines: [{ menuItemId, size: "M", name: "Latte", qty: 100, listMinor: 2_000_000 }] },
    shop: { ...none },
    karaoke: { bookings: 0, collectedMinor: 0, refundedMinor: 0, netMinor: 0, refundPendingMinor: 0, kdvMinor: 0, unknownKdvNetMinor: 0 },
    manual: { orders: 0, grossMinor: 0, netMinor: 0 },
  });
  const withSite = (d: Dataset, s: SiteSalesMonth | null): Dataset =>
    s ? { ...d, products: d.products.map((p) => (p.id === latte.id ? { ...p, siteMenuId: "mnu-0003", siteMenuSlot: "M" as const } : p)), siteSales: [s] } : d;
  /** `key` Ekim'den itibaren `value` (from) ya da baştan beri `value` (from null) */
  const changeOf = (key: "fire" | "kdv", value: number, from: string | null, s: SiteSalesMonth | null) => {
    const v: SettingVersion[] = from ? [{ key, branchId: "", fromMonth: "2000-01", value: base.settings[key] }, { key, branchId: "", fromMonth: from, value }] : [];
    const st = { ...base.settings, [key]: value };
    return createModel(withSite({ ...base, settings: st, settingsBase: from ? base.settings : st, settingVersions: v }, s));
  };
  assert.notEqual(base.settings.fire, 0.1);
  assert.notEqual(base.settings.kdv, 0.2);
  const close = (x: number, y: number, what: string) => assert.ok(Math.abs(x - y) < 1e-6, `${what}: ${x} / ${y}`);
  const cases: [string, SiteSalesMonth | null, (m: Model) => void][] = [
    ["online eşlenen", site("mnu-0003"), (m) => assert.ok((m.onlineMonth(NOW)?.mappedCost ?? 0) > 0)],
    ["online eşlenmeyen (tahmini)", site("mnu-yok"), (m) => assert.ok((m.onlineMonth(NOW)?.estimatedCost ?? 0) > 0 && m.onlineMonth(NOW)!.mappedCost === 0)],
    ["ciroya göre (online yok)", null, (m) => assert.equal(m.cogsConsumption(NOW).basis, "revenue")],
  ];
  for (const [key, value] of [["fire", 0.1], ["kdv", 0.2]] as const) {
    for (const [caseName, s, pre] of cases) {
      const name = `${key} · ${caseName}`;
      const changed = changeOf(key, value, NOW, s);
      const always = changeOf(key, value, null, s);
      const never = changeOf(key, base.settings[key], null, s);
      assert.equal(changed.monthSales(NOW).lines.length, 0, "ön koşul: Ekim'in satış listesi yok");
      pre(changed);
      const a = changed.cogsConsumption(NOW);
      const b = always.cogsConsumption(NOW);
      for (const k of ["material", "fireFree", "recipe", "offCost", "total"] as const) close(a[k], b[k], `${name} ${k}`);
      if (s) close(changed.onlineMonth(NOW)!.material, always.onlineMonth(NOW)!.material, `${name} online malzeme`);
      // Fire değişikliği Ekim'i gerçekten etkiler (eski oranla hesaplanmış modelden farklı)
      if (key === "fire") assert.ok(a.total > never.cogsConsumption(NOW).total + 1, `${name}: ayın fire'ı uygulanmalı`);
      // Satış listesi olan geçmiş ay (oran kendi ayından) değişmez
      assert.deepEqual(changed.cogsConsumption(PREV), never.cogsConsumption(PREV), `${name}: Eylül`);
    }
  }
});

test("satış listesi olmayan ay, oran ayının \"yalnız bu ay\" KDV değişikliğiyle değişmez (kapalı ay sızıntısı yok)", () => {
  // Ekim listesiz (oran Eylül'den), Eylül'e yalnız bu ay KDV %20: Ekim'in tüketimi aynı kalır, Eylül'ünki değişir
  const k0 = base.settings.kdv;
  const v: SettingVersion[] = [
    { key: "kdv", branchId: "", fromMonth: "2000-01", value: k0 },
    { key: "kdv", branchId: "", fromMonth: PREV, value: 0.2 },
    { key: "kdv", branchId: "", fromMonth: NOW, value: k0 },
  ];
  const plain = createModel(base);
  const m = createModel({ ...base, settingsBase: base.settings, settingVersions: v });
  assert.equal(m.monthSales(NOW).lines.length, 0, "ön koşul: Ekim'in satış listesi yok");
  assert.equal(m.cogsConsumption(NOW).basis, "revenue");
  assert.deepEqual(m.cogsConsumption(NOW), plain.cogsConsumption(NOW));
  assert.notDeepEqual(m.cogsConsumption(PREV), plain.cogsConsumption(PREV), "ön koşul: Eylül'ün kendi tüketimi değişir");
});
