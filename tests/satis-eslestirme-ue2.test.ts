// ÜE2: Satışlar › eşleştirme. "i" açıklamasının metni (eşleştirince ne oluyor, sade Türkçe; sitesiz şubede "site" sözü yok),
// siteye bağlı şube kararı, "Yeni ürün aç" önerisi (ad, boy, fiyat satırdan), "Eski ürün: tahmini maliyetle bırak" satırının
// motorda ve dökümde davranışı (eşleşmeyen sayısından düşer, maliyet tahmini kalır, 0 maliyetle %100 marj yok), AsilPOS
// satırının site kalemi kimliğiyle ad değişse de kendiliğinden bulunması (resolvePosLine).
// Çalıştırma: npx tsx --test tests/satis-eslestirme-ue2.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { netSalesBreakdown } from "../src/app/panel/dashboard-breakdowns";
import { dashboard } from "../src/lib/calc/insights";
import { salesBreakdowns, salesListHref, type SalesMonth } from "../src/app/panel/satislar/breakdowns";
import { matchInfo, MATCH_INFO_LABEL, salesSiteBound } from "../src/app/panel/satislar/match-info";
import { collectSuggestions, previewMatches, suggestNewProduct } from "../src/app/panel/satislar/sales-logic";
import { resolvePosLine, siteSlotKey } from "../src/lib/asilpos/day";
import { ALL_BRANCHES, DEFAULT_BRANCHES, type BranchRow } from "../src/lib/branches";
import { createModel, type SalesLineCalc } from "../src/lib/calc/engine";
import { createPosMappingIndex } from "../src/lib/calc/pos-paste";
import type { Dataset } from "../src/lib/calc/types";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const read = (f: string) => readFileSync(join(root, f), "utf8");
/** Kaynaktan açıklama satırları atılır: ekranda görünmeyen yorumdaki sözcük (ör. "site") metin sayılmaz */
const withoutComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

// ---------------------------------------------------------------- "i" açıklaması

const words = (o: { site: boolean }) => {
  const m = matchInfo(o);
  return [m.title, ...m.paragraphs].join("\n");
};

test("i açıklaması: eşleşince ne olur (reçeteden maliyet, tahmini, hatırlanır, geri alınır, HİZMET, ciro değişmez)", () => {
  const text = words({ site: false });
  assert.match(text, /reçetesinden gelir/, "eşleşenin maliyeti reçeteden");
  assert.match(text, /ortalama oranıyla tahmin edilir/, "eşleşmeyen tahmini");
  assert.match(text, /%100 marj gösterilmez/, "reçetesiz ürün sıfır maliyetle gösterilmez");
  assert.match(text, /sonraki aylarda aynı ad kendiliğinden eşleşir/, "seçim hatırlanır");
  assert.match(text, /Eşleşmeyi kaldır/, "geri alınır");
  assert.match(text, /HİZMET[^\n]*maliyetsiz/, "HİZMET maliyetsiz");
  assert.match(text, /Ciro değişmez; yalnız maliyet ve kâr değişir/, "ciro değişmez");
  assert.match(text, /Gelir-gider/, "Gelir-gider'e etkisi söylenir");
  assert.match(text, /Yeni ürün aç/);
  assert.match(text, /Eski ürün: tahmini maliyetle bırak/);
  assert.equal(MATCH_INFO_LABEL, "Eşleştirme nasıl çalışır", "ekran okuyucunun duyduğu ad");
});

test("i açıklaması: sitesiz şubede site ya da laffogato sözü yok; iç adlar hiçbir sürümde yok; siteli şube site yolunu söyler", () => {
  for (const site of [false, true]) assert.doesNotMatch(words({ site }), /lafmaliyet|ladmin/i, `site=${site}`);
  assert.doesNotMatch(words({ site: false }), /site|laffogato|e-ticaret|mnu-/i);
  assert.match(words({ site: true }), /Panelde ürün aç \(siteden\)/);
  assert.match(words({ site: true }), /adı değişse de kendiliğinden/, "kalem kimliğiyle kendiliğinden eşleşme");
  // Kısa kalsın (balon): her cümle tek fikir
  for (const p of matchInfo({ site: true }).paragraphs) assert.ok(p.length < 260, p);
});

test("Eşleştirme ekranının metinlerinde (yorumlar hariç) lafmaliyet ve ladmin yok; yeni ürün penceresinde site sözü yok", () => {
  for (const f of ["src/app/panel/satislar/match-info.ts", "src/app/panel/satislar/match-info-tip.tsx", "src/app/panel/satislar/new-product-dialog.tsx", "src/app/panel/satislar/product-picker.tsx"]) {
    assert.doesNotMatch(withoutComments(read(f)), /lafmaliyet|ladmin/i, f);
  }
  // "Yeni ürün aç" her şubede: sitesiz şubede de açılan pencerede site sözü olmaz
  assert.doesNotMatch(withoutComments(read("src/app/panel/satislar/new-product-dialog.tsx")), /site|laffogato/i);
});

test("Siteye bağlı şube kararı: Tuzla ve Marina siteli, satılan işletmenin şubesi sitesiz; online kanal seçiliyken yok", () => {
  const rows: BranchRow[] = DEFAULT_BRANCHES.map((b) => ({ ...b, active: true }));
  const sold: BranchRow = { id: "ankara", name: "Ankara", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 4, features: ["yemek_karti"] };
  assert.equal(salesSiteBound("tuzla", rows), true);
  assert.equal(salesSiteBound("marina", rows), true);
  assert.equal(salesSiteBound(ALL_BRANCHES, rows), true, "Tümü'de siteli kasa var");
  assert.equal(salesSiteBound("ankara", [...rows, sold]), false, "satılan şube sitesiz");
  assert.equal(salesSiteBound(ALL_BRANCHES, [sold]), false, "yalnız satılan işletme: site yolu hiç çıkmaz");
  assert.equal(salesSiteBound("online", rows), false, "online kanalın kasası yok");
  assert.equal(salesSiteBound("marina", rows.map((b) => (b.id === "marina" ? { ...b, features: ["yemek_karti"] } : b))), false, "site bağı kapalı şube");
});

// ---------------------------------------------------------------- Yeni ürün önerisi

test("Yeni ürün önerisi: büyük harfle gelen ad düzgün yazıma, sondaki boy sözcüğü boya, fiyat satırdan", () => {
  assert.deepEqual(suggestNewProduct({ posName: "L'AF CHOCOLATE LARGE", qty: 1, revenue: 240 }), { name: "L'Af Chocolate", size: "L", price: 240 });
  assert.deepEqual(suggestNewProduct({ posName: "HİNDİ FÜMELİ SANDVİÇ", qty: 1, revenue: 350 }), { name: "Hindi Fümeli Sandviç", size: "Tek", price: 350 });
  assert.deepEqual(suggestNewProduct({ posName: "KARABUĞDAY SİMİT", qty: 1, revenue: 90 }), { name: "Karabuğday Simit", size: "Tek", price: 90 });
  assert.equal(suggestNewProduct({ posName: "KENYA JAVA HOUSE CRİSPY CRUNCHY GRANOLA BAR", qty: 1, revenue: 139 }).name, "Kenya Java House Crispy Crunchy Granola Bar");
  // İngilizce ModPOS adında I noktasız ı olmaz
  assert.deepEqual(suggestNewProduct({ posName: "ICED CHAI TEA LATTE MEDIUM", qty: 10, revenue: 1_850 }), { name: "Iced Chai Tea Latte", size: "M", price: 185 });
  // Karışık harfle yazılmış ad olduğu gibi; adet ve ciro yoksa fiyat 0
  assert.deepEqual(suggestNewProduct({ posName: "L'af Casata", qty: 6, revenue: 1_500 }), { name: "L'af Casata", size: "Tek", price: 250 });
  assert.deepEqual(suggestNewProduct({ posName: "WAFFLE", qty: 7, revenue: 2_100 }), { name: "Waffle", size: "Tek", price: 300 });
  assert.equal(suggestNewProduct({ posName: "WAFFLE", qty: 0, revenue: 0 }).price, 0);
  // Adı tek sözcük "L" ya da "M" olan satırdan boy ayrılmaz (ad boş kalmasın)
  assert.deepEqual(suggestNewProduct({ posName: "M", qty: 1, revenue: 10 }).name, "M");
  // AsilPOS satırında indirimden önceki liste değeri (brüt) fiyatın dayanağı
  assert.equal(suggestNewProduct({ posName: "HİNDİ FÜMELİ SANDVİÇ", qty: 4, revenue: 1_260, gross: 1_400 }).price, 350);
});

test("İçe aktarma önizlemesi: eski ürün olarak bırakılan ad 'yeni ad' sayılmaz", () => {
  const rows = [{ posName: "L'AF CHOCOLATE LARGE" }, { posName: "WAFFLE" }];
  const mappings = [{ posName: "L'AF CHOCOLATE LARGE", productId: null, isService: false, legacy: true }];
  const [legacy, fresh] = previewMatches(rows, mappings, []);
  assert.equal(legacy.status, "legacy");
  assert.equal(legacy.label, "Eski ürün");
  assert.equal(fresh.status, "new");
});

test("Toplu öneri eski ürün olarak bırakılan satıra uygulanmaz", () => {
  const products = [{ id: 1, name: "Waffle", size: "Tek", active: true }];
  const row = (id: number, legacy: boolean) => ({ id, posName: id === 1 ? "WAFFLE" : "Waffle ", matched: false, isService: false, legacy });
  assert.equal(collectSuggestions([row(1, false)], products).length, 1);
  assert.equal(collectSuggestions([row(1, true)], products).length, 0);
});

// ---------------------------------------------------------------- AsilPOS satırı site kalemi kimliğiyle

test("AsilPOS satırı site kalemi kimliğiyle ürüne kendiliğinden eşleşir (ad değişse de); kimlik yoksa ad eşleştirmesine düşer; eski ürün işareti ürün sayılmaz", () => {
  const bySite = new Map([[siteSlotKey("mnu-0500", "M"), 77]]);
  const index = createPosMappingIndex([{ posName: "ESKI AD", productId: 5, isService: false, legacy: false }]);
  const mapping = (n: string) => index.get(n);
  // Adı sitede değişmiş olsa da kalemin kimliği ve boyu ürünü bulur
  const viaSite = resolvePosLine({ posName: "HİNDİ FÜMELİ SANDVİÇ (YENİ AD)", siteMenuId: "mnu-0500", slot: "M", isService: false }, bySite, mapping);
  assert.deepEqual(viaSite, { productId: 77, isService: false, via: "site" });
  // Kimlik yok: ad eşleştirmesi
  assert.equal(resolvePosLine({ posName: "ESKI AD", siteMenuId: null, slot: null, isService: false }, bySite, mapping).via, "eslestirme");
  // Kimlik var ama ürünü yok: ürünsüz (Satışlar'da "Panelde ürün aç (siteden)" bunu açar)
  assert.equal(resolvePosLine({ posName: "X", siteMenuId: "mnu-0999", slot: "M", isService: false }, bySite, mapping).via, null);
  // Eski ürün işareti (ürünü ve hizmeti yok) satırı bağlamaz: eski okuyucular ve gün sonu aynı davranır
  const legacy = createPosMappingIndex([{ posName: "L'AF CHOCOLATE LARGE", productId: null, isService: false, legacy: true }]);
  assert.deepEqual(resolvePosLine({ posName: "L'AF CHOCOLATE LARGE", siteMenuId: null, slot: null, isService: false }, bySite, (n) => legacy.get(n)), { productId: null, isService: false, via: null });
});

// ---------------------------------------------------------------- Eski ürün: motor ve döküm

const data: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));
const base: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-10" };
const M = "2026-09";
const plain = createModel(base).monthSales(M);
/** Eylül'ün reçeteli üç satırı ürünsüz bırakılmış (ne yapılacağı sorulmamış) */
const picked = plain.lines.filter((l) => l.matched && !l.noRecipe).slice(0, 3).map((l) => l.line.id);
const unlink = (flag: boolean): Dataset => ({
  ...base,
  salesLines: base.salesLines.map((l) => (picked.includes(l.id) ? { ...l, productId: null, ...(flag ? { legacy: true } : {}) } : l)),
});

test("Eski ürün: satır eşleşmeyen sayısından düşer, maliyeti eşleşmeyen satır gibi tahmini kalır (sıfır maliyet ve %100 marj yok); ciro ve ortalama oran değişmez", () => {
  assert.equal(picked.length, 3);
  const open = createModel(unlink(false)).monthSales(M);
  const old = createModel(unlink(true)).monthSales(M);
  assert.equal(old.unmatched.length, open.unmatched.length - 3, "üç satır eşleşmeyen sayısından düştü");
  assert.equal(old.legacy.length, 3);
  assert.equal(open.legacy.length, 0);
  for (const l of old.legacy) {
    assert.equal(l.matched, false);
    assert.equal(l.legacy, true);
    assert.equal(l.unitCost, null);
    assert.ok(l.cost > 0, "maliyet sıfır değil");
    assert.ok(Math.abs(l.cost - l.net * old.avgCostRatio) < 1e-6, "net ciro × ortalama oran");
    assert.ok(l.margin < 0.99, `marj %100 değil: ${l.margin}`);
  }
  // Maliyet, ürünsüz bırakılmış satırla birebir aynı (yalnız sayıdan düşer): kâr, maliyet ve ciro değişmez
  assert.ok(Math.abs(old.grossProfit - open.grossProfit) < 1e-6);
  assert.ok(Math.abs(old.cost - open.cost) < 1e-6);
  assert.equal(old.revenue, open.revenue);
  assert.equal(old.avgCostRatio, open.avgCostRatio);
  // Eşleşmiş bir ürüne bağlı satır eski ürün sayılmaz (işaret yalnız ürünsüz satıra)
  const stray = createModel({ ...base, salesLines: base.salesLines.map((l) => (picked.includes(l.id) ? { ...l, legacy: true } : l)) }).monthSales(M);
  assert.equal(stray.legacy.length, 0);
  // HİZMET satırı eski ürün sayılmaz
  const svc = base.salesLines.find((l) => l.month === M && l.isService);
  if (svc) assert.equal(createModel({ ...base, salesLines: base.salesLines.map((l) => (l.id === svc.id ? { ...l, legacy: true } : l)) }).monthSales(M).legacy.length, 0);
});

const asMonth = (s: SalesMonth) => s;

test("Eski ürün dökümü: kartın rakamını tutar; eşleşmeyen sayısına girmez, ayrı bölüm ve süzgeç adresi", () => {
  const model = createModel(unlink(true));
  const sales = model.monthSales(M);
  const b = salesBreakdowns(asMonth(sales), model.settings, M, model.cardShareOf(M).rate);
  const sumRows = (gs: typeof b.revenue, only?: string[]) => gs.filter((g) => !g.apart && (!only || only.includes(g.key))).flatMap((g) => g.rows.map((r) => r.amount)).reduce((a, x) => a + x, 0);
  assert.ok(Math.abs(sumRows(b.revenue) - sales.revenue) < 1e-6, "ciro dökümü kartı tutar");
  assert.ok(Math.abs(sumRows(b.grossProfit) - sales.grossProfit) < 1e-6, "brüt kâr dökümü kartı tutar (eski ürünlerin tahmini maliyeti dahil)");
  const material = b.grossProfit.find((g) => g.key === "malzeme")!;
  const legacyRow = material.rows.find((r) => r.key === "legacy");
  assert.ok(legacyRow, "malzeme bölümünde eski ürünler satırı");
  assert.ok(Math.abs(legacyRow.amount + sales.legacy.reduce((a, l) => a + l.cost, 0)) < 1e-6);
  assert.match(legacyRow.sub ?? "", /3 POS kalemi/);
  const eski = b.revenue.find((g) => g.key === "eski");
  assert.equal(eski?.label, "Eski ürünler (tahmini)");
  assert.equal(eski?.rows.length, 3);
  assert.equal(eski?.rows[0]?.href?.includes("durum=eski"), true);
  // Eşleşmeyen kartı: eşleşmeyen satır sayısı legacy hariç; durum bölümünde eski ürün satırı ayrı
  const main = b.unmatched.find((g) => g.key === "eslesmeyen")!;
  assert.equal(main.rows.length, sales.unmatched.length);
  const all = b.unmatched.find((g) => g.key === "durum")!;
  assert.equal(all.rows.find((r) => r.key === "legacy")?.amount, 3);
  assert.equal(all.rows.find((r) => r.key === "legacy")?.href, salesListHref(M, "legacy"));
  assert.equal(salesListHref(M, "legacy"), `/panel/satislar?ay=${M}&durum=eski#satirlar`);
  // Eski ürün yoksa bugünkü gibi: yeni satır ve bölüm çıkmaz
  const plainModel = createModel(base);
  const pb = salesBreakdowns(plainModel.monthSales(M), plainModel.settings, M, plainModel.cardShareOf(M).rate);
  assert.equal(pb.grossProfit.find((g) => g.key === "malzeme")!.rows.some((r) => r.key === "legacy"), false);
  assert.equal(pb.revenue.some((g) => g.key === "eski"), false);
  assert.equal(pb.unmatched.find((g) => g.key === "durum")!.rows.some((r) => r.key === "legacy"), false);
});

test("Genel bakış net satış dökümü: eski ürün satırları 'Menüyle eşleşmeyen'e değil ayrı 'Eski ürünler' bölümüne ve ?durum=eski bağlantısına gider", () => {
  const model = createModel(unlink(true));
  const d = dashboard(model, M);
  const b = netSalesBreakdown(model, d);
  const eski = b.groups.find((g) => g.key === "eski");
  assert.ok(eski, "Eski ürünler bölümü var");
  assert.equal(eski.rows.length, 3);
  assert.ok(eski.rows.every((r) => r.href === `/panel/satislar?ay=${M}&durum=eski#satirlar`));
  const open = b.groups.find((g) => g.key === "eslesmeyen");
  assert.equal(open?.rows.length ?? 0, d.sales.unmatched.length, "eşleşmeyen bölümü yalnız gerçekten eşleşmeyenleri sayar");
  // Eski ürün yoksa bölüm de yok
  assert.equal(netSalesBreakdown(createModel(base), dashboard(createModel(base), M)).groups.some((g) => g.key === "eski"), false);
});


test("Eski ürün işareti satırın kendi alanıdır: SalesLineCalc tipinde zorunlu, motor her satıra yazar", () => {
  const lines: SalesLineCalc[] = createModel(unlink(true)).monthSales(M).lines;
  assert.ok(lines.every((l) => typeof l.legacy === "boolean"));
});

test("InfoTip wide: balonun yüksekliği ölçülür; üste, alta ya da ekrana sığacak yere yerleşir (başı ekranın dışında kalmaz)", () => {
  const src = read("src/components/ui/info-tip.tsx");
  assert.match(src, /useLayoutEffect/);
  assert.match(src, /offsetHeight/, "gerçek yükseklik ölçülür");
  assert.match(src, /placedTop/);
  assert.match(src, /100dvh - 16px/, "ekrandan uzun metin taşmaz");
  // Varsayılan (wide olmayan) balonun yerleşimi değişmedi
  assert.match(src, /wide \? "overflow-hidden" : pos\.below \? "" : "-translate-y-full"/);
});
