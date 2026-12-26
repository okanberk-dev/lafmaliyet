// Satışlar'da mağaza ürünü (PN07): kasanın perakende kimliğiyle gelen satır (kataloğa bağlı ya da reddedilen kimlik)
// eşleşmeyenlerden ayrı sayılır. Yalnız sınıflandırma: ay toplamı, maliyet ve kâr aynı kalır; kimliksiz günü olan (karışık)
// satır eşleşmeyende kalır; kimlikli günü olmayan satır (kafe, ModPOS listesi) bugünkü gibi. Liste, sayaç ve dökümler aynı
// motor satırlarından; kataloğa bağlı / bağsız ayrımı PN12'nin brüt marjıyla aynı.
// Çalıştırma: npx tsx --test tests/satislar-magaza-urunu.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { netSalesBreakdown } from "../src/app/panel/dashboard-breakdowns";
import { karisikMagazaAdedi, salesBreakdowns, salesListHref } from "../src/app/panel/satislar/breakdowns";
import { collectSuggestions } from "../src/app/panel/satislar/sales-logic";
import { mergeSalesSources, perakendeKimlikliOf, type AsilposMonthLine } from "../src/lib/asilpos/sales";
import { createModel } from "../src/lib/calc/engine";
import { dashboard } from "../src/lib/calc/insights";
import type { Dataset, PerakendeKimlikli } from "../src/lib/calc/types";
import { GECIS_GUNU_METNI, magazaSatisMetinleri } from "../src/lib/perakende/satislar-metin";
import { yabanciBrutMarj } from "../src/lib/yabanci-brut-marj";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const data: SeedData = JSON.parse(readFileSync(join(__dirname, "..", "tests/fixtures/baslangic/veri.json"), "utf8"));
const base: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-10" };
const M = "2026-09";
const plain = createModel(base).monthSales(M);
/** Eylül'ün eşleşmeyen ilk üç satırı: ikisi bütünüyle kimlikli (mağaza ürünü), biri karışık */
const [tam1, tam2, karisik] = plain.unmatched.slice(0, 3).map((l) => l.line.id);
const kimlikli = (ids: Record<number, PerakendeKimlikli>): Dataset => ({
  ...base,
  salesLines: base.salesLines.map((l) => (ids[l.id] ? { ...l, perakendeKimlikli: ids[l.id] } : l)),
});
const lineOf = (id: number) => base.salesLines.find((l) => l.id === id)!;
const tum = (id: number): PerakendeKimlikli => ({ qty: lineOf(id).qty, revenue: lineOf(id).revenue });
const ds = kimlikli({ [tam1]: tum(tam1), [tam2]: tum(tam2), [karisik]: { qty: 1, revenue: 10, karisik: true } });
const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test("perakende kimlikli günlerin okunuşu: adet, kuruşa ciro; kimliksiz gün varsa karışık; kimliksiz ya da bozuk grupta yok", () => {
  assert.deepEqual(perakendeKimlikliOf([5, 5800.004, true]), { qty: 5, revenue: 5800 });
  assert.deepEqual(perakendeKimlikliOf([4, 2000, false]), { qty: 4, revenue: 2000, karisik: true });
  assert.equal(perakendeKimlikliOf(null), null);
  assert.equal(perakendeKimlikliOf([null, null, false]), null);
  assert.equal(perakendeKimlikliOf(["x", 1, true]), null);
  assert.equal(perakendeKimlikliOf([1, 2]), null);
});

test("birleştirme alanı taşır; kimlikli günü olmayan satırda alan hiç yok (kafe veri kümesi aynı)", () => {
  const line = (posName: string, extra: Partial<AsilposMonthLine> = {}): AsilposMonthLine => ({ month: M, posName, productId: null, isService: false, qty: 2, revenue: 100, days: 1, ...extra });
  const out = mergeSalesSources({
    switchDays: { marina: `${M}-01` },
    salesLines: [],
    coverage: {},
    asilposLines: [line("KAFE"), line("MUG", { perakendeKimlikli: { qty: 2, revenue: 100 } })],
    asilposDays: [{ month: M, days: 1, last: `${M}-02` }],
  });
  const byName = new Map(out.salesLines.map((l) => [l.posName, l]));
  assert.equal("perakendeKimlikli" in byName.get("KAFE")!, false);
  assert.deepEqual(byName.get("MUG")!.perakendeKimlikli, { qty: 2, revenue: 100 });
});

test("motor: bütünüyle kimlikli satır eşleşmeyenden mağaza ürününe geçer; karışık satır eşleşmeyende kalır; ay toplamı, maliyet ve kâr aynı", () => {
  const ms = createModel(ds).monthSales(M);
  assert.equal(ms.unmatched.length, plain.unmatched.length - 2);
  assert.deepEqual(ms.perakende.map((l) => l.line.id).sort(), [tam1, tam2].sort());
  assert.ok(ms.unmatched.some((l) => l.line.id === karisik), "karışık satır eşleşmeyende");
  for (const l of ms.perakende) {
    assert.equal(l.perakende, true);
    assert.equal(l.matched, false);
    assert.equal(l.legacy, false);
    assert.equal(l.unitCost, null);
    close(l.cost, l.net * ms.avgCostRatio);
  }
  // Yalnız sınıflandırma
  assert.equal(ms.revenue, plain.revenue);
  assert.equal(ms.qty, plain.qty);
  close(ms.cost, plain.cost);
  close(ms.grossProfit, plain.grossProfit);
  close(ms.commission, plain.commission);
  assert.equal(ms.avgCostRatio, plain.avgCostRatio);
  // Gelir-gider'in rakamları da aynı
  assert.deepEqual(JSON.stringify(createModel(ds).pnlMonth(M)), JSON.stringify(createModel(base).pnlMonth(M)));
});

test("motor: kimlikli günü olmayan ay bugünkü gibi (satırlarda perakende alanı yok, liste boş); eski ürün ve hizmet önce gelir", () => {
  assert.deepEqual(plain.perakende, []);
  assert.ok(plain.lines.every((l) => !("perakende" in l)), "alan yalnız doğruyken yazılır");
  // Eski ürün işaretli ve kimlikli satır eski üründür (eşleşmeyen sayısına zaten girmez); hizmet satırı hizmettir
  const svc = base.salesLines.find((l) => l.month === M && l.isService)!;
  const both = createModel({
    ...base,
    salesLines: base.salesLines.map((l) => (l.id === tam1 ? { ...l, legacy: true, perakendeKimlikli: tum(tam1) } : l.id === svc.id ? { ...l, perakendeKimlikli: tum(svc.id) } : l)),
  }).monthSales(M);
  assert.equal(both.perakende.length, 0);
  assert.ok(both.legacy.some((l) => l.line.id === tam1));
});

test("Satışlar dökümü: mağaza ürünleri ayrı bölüm ve ?durum=magaza; eşleşmeyen kartı yalnız eşleşmeyenler; dökümler kartı tutar", () => {
  const model = createModel(ds);
  const sales = model.monthSales(M);
  const b = salesBreakdowns(sales, model.settings, M, model.cardShareOf(M).rate);
  const sumRows = (gs: typeof b.revenue) => gs.filter((g) => !g.apart).flatMap((g) => g.rows.map((r) => r.amount)).reduce((a, x) => a + x, 0);
  close(sumRows(b.revenue), sales.revenue);
  close(sumRows(b.grossProfit), sales.grossProfit);
  close(sumRows(b.qty), sales.qty);
  const magaza = b.revenue.find((g) => g.key === "magaza");
  assert.equal(magaza?.label, "Mağaza ürünleri (tahmini)");
  assert.equal(magaza?.rows.length, 2);
  assert.ok(magaza?.rows.every((r) => r.href?.includes("durum=magaza")));
  assert.equal(salesListHref(M, "perakende"), `/panel/satislar?ay=${M}&durum=magaza#satirlar`);
  assert.equal(b.unmatched.find((g) => g.key === "eslesmeyen")!.rows.length, sales.unmatched.length);
  const durum = b.unmatched.find((g) => g.key === "durum")!;
  assert.equal(durum.rows.find((r) => r.key === "perakende")?.amount, 2);
  const malzeme = b.grossProfit.find((g) => g.key === "malzeme")!.rows.find((r) => r.key === "perakende");
  close(malzeme!.amount, -sales.perakende.reduce((a, l) => a + l.cost, 0));
  assert.ok(b.unmatched.find((g) => g.key === "tahmin")!.rows.some((r) => r.key === "perakende-estimate"));
  // Mağaza ürünü yoksa yeni satır ve bölüm çıkmaz
  const pm = createModel(base);
  const pb = salesBreakdowns(pm.monthSales(M), pm.settings, M, pm.cardShareOf(M).rate);
  assert.equal(pb.revenue.some((g) => g.key === "magaza"), false);
  assert.equal(pb.grossProfit.find((g) => g.key === "malzeme")!.rows.some((r) => r.key === "perakende"), false);
  assert.equal(pb.unmatched.find((g) => g.key === "durum")!.rows.some((r) => r.key === "perakende"), false);
  assert.equal(pb.unmatched.find((g) => g.key === "tahmin")!.rows.some((r) => r.key === "perakende-estimate"), false);
});

test("karışık satırın kimlikli adedi eşleşmeyen dökümünde söylenir (eşleştirilmez); öbür satırlarda not yok", () => {
  const model = createModel(ds);
  const sales = model.monthSales(M);
  const k = sales.unmatched.find((l) => l.line.id === karisik)!;
  assert.equal(karisikMagazaAdedi(k), 1);
  for (const l of sales.lines) if (l.line.id !== karisik) assert.equal(karisikMagazaAdedi(l), null);
  const rows = salesBreakdowns(sales, model.settings, M).unmatched.find((g) => g.key === "eslesmeyen")!.rows;
  const row = rows.find((r) => r.key === `l${karisik}`)!;
  assert.match(row.sub ?? "", new RegExp(`^${lineOf(karisik).qty} adet · 1 adedi mağaza ürünü, eşleştirilmez · tahmini maliyet `));
  assert.equal(rows.filter((r) => /mağaza ürünü/.test(r.sub ?? "")).length, 1);
  // Kimlikli günü olmayan ayda dökümün metni bugünkü gibi
  const pm = createModel(base);
  assert.ok(salesBreakdowns(pm.monthSales(M), pm.settings, M).unmatched.find((g) => g.key === "eslesmeyen")!.rows.every((r) => !/mağaza/.test(r.sub ?? "")));
  // Karışık ama eski ürün bırakılmış satırda not yok (eşleşmeyen değil)
  const eski = createModel({ ...ds, salesLines: ds.salesLines.map((l) => (l.id === karisik ? { ...l, legacy: true } : l)) }).monthSales(M);
  assert.equal(karisikMagazaAdedi(eski.legacy.find((l) => l.line.id === karisik)!), null);
});

test("kataloğa bağlı ve bağsız adet PN12'nin brüt marjıyla aynı ayrım: bağlı parça alış fiyatıyla, kalanı maliyeti bilinmeyen", () => {
  const l1 = lineOf(tam1);
  const bagli = Math.max(1, Math.floor(l1.qty / 2));
  const bagliCiro = Math.round((l1.revenue * bagli) / l1.qty);
  const kume = kimlikli({ [tam1]: tum(tam1) });
  kume.salesLines = kume.salesLines.map((l) => (l.id === tam1 ? { ...l, perakendeBaglari: [{ id: 7, qty: bagli, revenue: bagliCiro }] } : l));
  const model = createModel(kume);
  const sales = model.monthSales(M);
  const row = salesBreakdowns(sales, model.settings, M).unmatched.find((g) => g.key === "durum")!.rows.find((r) => r.key === "perakende")!;
  const kalan = l1.qty - bagli;
  if (kalan > 0) assert.match(row.sub ?? "", new RegExp(`kataloğa bağlı ${bagli} adet, bağsız ${kalan} adet`));
  // Brüt marj: aynı satırın bağlı adedi bilinen, kalanı bilinmeyen
  const marj = yabanciBrutMarj([kume.salesLines.find((l) => l.id === tam1)!], new Map([[7, { alis: 100, kdv: 0.16 }]]));
  assert.equal(marj.bilinen.adet, bagli);
  close(marj.bilinmeyen.ciro, l1.revenue - bagliCiro, 0.01);
});

test("Genel bakış net satış dökümü: mağaza ürünü 'Menüyle eşleşmeyen'e değil 'Mağaza ürünleri'ne ve ?durum=magaza'ya gider", () => {
  const model = createModel(ds);
  const d = dashboard(model, M);
  const groups = netSalesBreakdown(model, d).groups;
  const magaza = groups.find((g) => g.key === "magaza");
  assert.ok(magaza, "mağaza ürünleri bölümü");
  assert.equal(magaza.rows.length, 2);
  assert.ok(magaza.rows.every((r) => r.href === `/panel/satislar?ay=${M}&durum=magaza#satirlar`));
  assert.equal(groups.find((g) => g.key === "eslesmeyen")?.rows.length ?? 0, d.sales.unmatched.length);
  const pm = createModel(base);
  assert.equal(netSalesBreakdown(pm, dashboard(pm, M)).groups.some((g) => g.key === "magaza"), false);
});

test("toplu öneri mağaza ürününe uygulanmaz (panelin ürününe bağlanmaz)", () => {
  const products = [{ id: 1, name: "Waffle", size: "Tek", active: true }];
  const row = (perakende?: boolean) => ({ id: 1, posName: "WAFFLE", matched: false, isService: false, legacy: false, ...(perakende ? { perakende } : {}) });
  assert.equal(collectSuggestions([row()], products).length, 1);
  assert.equal(collectSuggestions([row(true)], products).length, 0);
});

test("geçiş günü girilmemiş yurt dışı mağazası: gün konsolda girilir; asıl yönetici kapalı Ayarlar'ın üstünden oraya gider, öbür kişi kimden isteyeceğini okur", () => {
  const tr = magazaSatisMetinleri("tr");
  const en = magazaSatisMetinleri("en");
  assert.match(tr.gecisYokAciklama, /Geçiş günü Yönetim konsolu › Şubeler ve kasalar › şubenin sayfasında girilir\.$/);
  assert.match(en.gecisYokAciklama, /Enter it in the management console, on the branch’s page\.$/);
  for (const m of [tr, en]) assert.doesNotMatch(m.gecisYokAciklama + m.gecisYokIstenir, /Ayarlar|Settings/, "Ayarlar bu para biriminde kapalı");
  assert.ok(tr.gecisYokIstenir.endsWith(GECIS_GUNU_METNI("tr").istenir) && en.gecisYokIstenir.endsWith(GECIS_GUNU_METNI("en").istenir));
  assert.equal(GECIS_GUNU_METNI("tr").istenir, "Geçiş günü henüz girilmedi: gelen günler deneme sayılır. Asıl yöneticiden isteyin.");
  assert.equal(GECIS_GUNU_METNI("en").istenir, "The switch-over day has not been entered: days that arrive count as a trial. Ask the primary admin.");
  assert.match(en.gecisYokAciklama, /count as a trial\./, "deneme günü kasa kartlarındaki sözle; training kasanın Eğitim kipi");
  const ayarlar = readFileSync(join(__dirname, "../src/app/panel/ayarlar/page.tsx"), "utf8");
  assert.match(ayarlar, /<EkranKapisi path="\/panel\/ayarlar" ek=\{<GecisGunuYolu \/>\}>/);
  const yol = readFileSync(join(__dirname, "../src/app/panel/ayarlar/gecis-gunu-yolu.tsx"), "utf8");
  assert.match(yol, /<DilKoku dil=\{dil\}>\s*<Notice/, "uyarının ekran okuyucu öneki (Dikkat) de okuyanın dilinde");
  assert.match(yol, /isAnaAdmin\(me\) \? \(\s*<ButtonLink href=\{panelden\(konsolSubeYolu\(sube\.id\)\)\}/);
});
