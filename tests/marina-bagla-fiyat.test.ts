// Bağlanan ürünün şube fiyatı, saf kurallar (src/lib/site-menu/link-prices.ts; docs/SUBE.md › Hangi şubede satılacak: bağlanırken fiyat): şubenin
// paneldeki kendi fiyatı ne zaman taşınır, sitedeki satır nasıl kurulur (taşınan boy kendi satırı, taşınmayan boy sitenin
// bugünkü değerinde), ne zaman yazım gerekmez ve geri almanın satırı. Davranış (üç yol, ret, geri alma) sahte siteyle:
// tests/marina-bagla-fiyat-db.test.ts.
// Çalıştırma: npx tsx --test tests/marina-bagla-fiyat.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  carryChangedText,
  carryFailedText,
  carryGoneText,
  carryHomeText,
  carryPriceText,
  carryUndoFailedText,
  droppedPlansText,
  linkPreviewNotes,
  bulkDroppedPlans,
  bulkPlansNote,
  panelOwnPrice,
  planCarry,
  undoRow,
} from "../src/lib/site-menu/link-prices";

const T = Date.parse("2026-12-05T12:00:00+03:00");
const before = (min: number) => new Date(T - min * 60_000).toISOString();
const after = (min: number) => new Date(T + min * 60_000).toISOString();

test("panelin kendi fiyatı: satır yoksa, 'tabana dön'se ya da anı gelmemişse yok; varsa şubenin bugünkü fiyatı (L'si tabanı izliyorsa tabanın L'si)", () => {
  const base = { priceMinor: 9_500, priceMinorL: 11_000 };
  assert.equal(panelOwnPrice(base, [], T), null);
  assert.equal(panelOwnPrice(base, [{ priceMinor: 12_000, priceMinorL: 0, effectiveFrom: before(10) }, { priceMinor: null, priceMinorL: 0, effectiveFrom: before(1) }], T), null, "tabana dönmüş");
  assert.equal(panelOwnPrice(base, [{ priceMinor: 12_000, priceMinorL: 0, effectiveFrom: after(5) }], T), null, "anı gelmemiş satır bugün kendi fiyatı değil");
  assert.deepEqual(panelOwnPrice(base, [{ priceMinor: 12_000, priceMinorL: 0, effectiveFrom: before(1) }], T), { priceMinor: 12_000, priceMinorL: 11_000 });
  assert.deepEqual(panelOwnPrice(base, [{ priceMinor: 12_000, priceMinorL: 14_000, effectiveFrom: before(1) }], T), { priceMinor: 12_000, priceMinorL: 14_000 });
  assert.deepEqual(panelOwnPrice({ priceMinor: 9_500, priceMinorL: 0 }, [{ priceMinor: 12_000, priceMinorL: 0, effectiveFrom: before(1) }], T), { priceMinor: 12_000, priceMinorL: 0 });
});

test("sitede satır yok: taşınan fiyat kendi satırı olarak yazılır, geri alma 'tabana dön'", () => {
  const p = planCarry({ priceMinor: 9_500, priceMinorL: 0 }, [], { M: 12_000 }, T);
  assert.deepEqual(p, { want: { priceMinor: 12_000, priceMinorL: 0 }, site: { priceMinor: 9_500, priceMinorL: 0 }, row: { priceMinor: 12_000, priceMinorL: 0 }, undo: { priceMinor: null, priceMinorL: 0 } });
});

test("site şubede zaten aynı fiyatı kendi satırıyla gösteriyor: yazım gerekmez; tabanla aynı fiyat ama tabanı izliyorsa yazılır (Tuzla değişince değişirdi)", () => {
  assert.equal(planCarry({ priceMinor: 9_500, priceMinorL: 0 }, [{ priceMinor: 12_000, priceMinorL: 0, effectiveFrom: before(5) }], { M: 12_000 }, T).row, null);
  assert.deepEqual(planCarry({ priceMinor: 12_000, priceMinorL: 0 }, [], { M: 12_000 }, T).row, { priceMinor: 12_000, priceMinorL: 0 });
});

test("site şubede başka kendi fiyatıyla: panelinki yazılır, geri alma sitenin önceki satırını yeniden yazar", () => {
  const p = planCarry({ priceMinor: 9_500, priceMinorL: 11_000 }, [{ priceMinor: 10_000, priceMinorL: 13_000, effectiveFrom: before(5) }], { M: 12_000, L: 14_000 }, T);
  assert.deepEqual(p.row, { priceMinor: 12_000, priceMinorL: 14_000 });
  assert.deepEqual(p.undo, { priceMinor: 10_000, priceMinorL: 13_000 });
});

test("iki boylu kalemde yalnız M taşınırsa L sitenin bugünkü değerinde kalır: tabanı izliyorsa izlemeye devam eder, kendi fiyatıysa o", () => {
  const follows = planCarry({ priceMinor: 9_500, priceMinorL: 11_000 }, [], { M: 12_000 }, T);
  assert.deepEqual(follows.want, { priceMinor: 12_000, priceMinorL: 11_000 });
  assert.deepEqual(follows.row, { priceMinor: 12_000, priceMinorL: 0 }, "L 0: tabanı izler");
  const own = planCarry({ priceMinor: 9_500, priceMinorL: 11_000 }, [{ priceMinor: 10_000, priceMinorL: 15_000, effectiveFrom: before(5) }], { M: 12_000 }, T);
  assert.deepEqual(own.row, { priceMinor: 12_000, priceMinorL: 15_000 });
});

test("yalnız L taşınırsa ve M tabanı izliyorsa M bugünkü değerinde sabitlenir (sitenin satırı M'siz yazılamaz; fiyat değişmez)", () => {
  const p = planCarry({ priceMinor: 9_500, priceMinorL: 11_000 }, [], { L: 14_000 }, T);
  assert.deepEqual(p.row, { priceMinor: 9_500, priceMinorL: 14_000 });
  assert.deepEqual(p.want, { priceMinor: 9_500, priceMinorL: 14_000 });
});

test("metinler: şube ve fiyat (iki boyda M ve L); yazılamazsa ne olduğu ve ne yapılacağı, geri alınamadıysa sitede kalan fiyat", () => {
  assert.match(carryPriceText("Marina", { priceMinor: 12_000, priceMinorL: 0 }), /^Marina: 120\s₺$/);
  assert.match(carryPriceText("Marina", { priceMinor: 12_000, priceMinorL: 14_000 }), /^Marina: M 120\s₺, L 140\s₺$/);
  const ok = carryFailedText("Marina: 120 ₺", "Site yanıt vermedi (500); fiyat yazılmadı.");
  assert.equal(ok, "Bağlantı kurulmadı: ürünün şubedeki kendi fiyatı (Marina: 120 ₺) siteye yazılamadı (Site yanıt vermedi (500); fiyat yazılmadı). Bağlansaydı şube taban fiyattan satardı. Hiçbir fiyat değişmedi; biraz sonra tekrar deneyin.");
  const left = carryFailedText("Marina: 120 ₺", "site 8 saniyede yanıt vermedi", [{ kind: "failed", price: "Marina: 120 ₺" }]);
  assert.match(left, /geri alınamadı \(Marina: 120 ₺ kaldı\); Fiyatlar › Şube fiyatı'ndan düzeltin\.$/);
  assert.doesNotMatch(left, /Hiçbir fiyat değişmedi/);
});

test("geri almanın satırı sitenin taze satırlarından: yazılan satırdan önceki son kural (kendi fiyatı ya da tabana dön)", () => {
  const at = T;
  assert.deepEqual(undoRow([], at), { priceMinor: null, priceMinorL: 0 }, "önce satır yok: tabana dön");
  assert.deepEqual(undoRow([{ priceMinor: 10_000, priceMinorL: 13_000, effectiveFrom: before(60) }, { priceMinor: 12_000, priceMinorL: 0, effectiveFrom: new Date(at).toISOString() }], at), { priceMinor: 10_000, priceMinorL: 13_000 });
  assert.deepEqual(undoRow([{ priceMinor: 10_000, priceMinorL: 0, effectiveFrom: before(60) }, { priceMinor: null, priceMinorL: 0, effectiveFrom: before(30) }], at), { priceMinor: null, priceMinorL: 0 }, "önceki kural tabana dön");
});

test("metinler: denetim tutmazsa hangi ürün, panelin ve sitenin fiyatı ve hiçbir ürünün bağlanmadığı; yuva bu arada dolduysa 'fiyat değişti' denmez", () => {
  const changed = carryChangedText("Latte M", "Marina: 130 ₺", "Marina: 120 ₺");
  assert.match(changed, /^Bağlantı kurulmadı: Latte M ürününün şube fiyatı bu sırada değişti \(panelde Marina: 130 ₺; sitede Marina: 120 ₺\); hiçbir ürün bağlanmadı\./);
  const gone = carryGoneText("Latte M", "Latte (Tek) zaten Mocha ürününe bağlı");
  assert.match(gone, /Latte M bu sırada bağlanamaz oldu \(Latte \(Tek\) zaten Mocha ürününe bağlı\); hiçbir ürün bağlanmadı/);
  assert.doesNotMatch(gone, /fiyat/);
});

test("metinler: geri alınmayan satır türüne göre (yazılamadı, sitede bu arada değişti: şimdiki fiyat, site okunamadı)", () => {
  assert.match(carryUndoFailedText([{ kind: "failed", price: "Marina: 120 ₺" }]), /geri alınamadı \(Marina: 120 ₺ kaldı\)/);
  const stale = carryUndoFailedText([{ kind: "stale", price: "Marina: 110 ₺" }]);
  assert.match(stale, /başka bir fiyat yazıldı \(şimdi Marina: 110 ₺\)/);
  assert.doesNotMatch(stale, /kaldı/);
  assert.match(carryUndoFailedText([{ kind: "unread", price: "Marina: 120 ₺" }]), /site okunamadı \(Marina: 120 ₺ kalmış olabilir\)/);
});

// KALANLAR §4 #11: ana şubenin elle fiyatı, kalkan ileri tarihli şube fiyatları ve bağlama önizlemesi
const plain = (t: string) => t.replace(/\s/g, " ");

test("metin (a): ana şubenin elle fiyatı sitedekinden farklı; şube, iki fiyat, kasada sürdüğü ve yapılacak iş (iki boyda boy)", () => {
  const t = plain(carryHomeText("Tuzla", 9_000, 9_500));
  assert.match(t, /^Bağlantı kurulmadı: ürünün Tuzla şubesinde panelde elle girilmiş fiyatı \(90 ₺\) sitedeki fiyattan \(95 ₺\) farklı\./);
  assert.match(t, /Kasada 90 ₺ fiyatıyla satmaya devam ediyor/);
  assert.match(t, /tabana döndürün ya da sitedeki fiyatı 90 ₺ yapın/);
  assert.match(plain(carryHomeText("Tuzla", 10_000, 11_500, "L")), /elle girilmiş L fiyatı \(100 ₺\)/);
});

test("metin (c): kalkan ileri tarihli satırlar sayısı, şubesi, anı ve fiyatıyla; satır yoksa null", () => {
  assert.equal(droppedPlansText([]), null);
  const t = plain(
    droppedPlansText([
      { branchName: "Tuzla", effectiveFrom: "2026-12-08T02:00:00.000Z", priceMinor: 10_000, priceMinorL: 0 },
      { branchName: "Marina", effectiveFrom: "2026-12-07T02:00:00.000Z", priceMinor: 13_000, priceMinorL: 15_000 },
      { branchName: "Marina", effectiveFrom: "2026-12-09T02:00:00.000Z", priceMinor: null, priceMinorL: 0 },
    ])!,
  );
  assert.match(t, /^3 ileri tarihli şube fiyatı kalktı \(Marina: 7 Aralık 05:00 M 130 ₺, L 150 ₺; Marina: 9 Aralık 05:00 taban fiyata dönüş; Tuzla: 8 Aralık 05:00 100 ₺\)/);
});

test("önizleme: ana şubenin elle fiyatı sitedekinden farklıysa 'bağlanmaz' (eşitse söz yok); ileri tarihli satırlar yalnız kalem bağ alacaksa", () => {
  const plans = [{ branchName: "Marina", effectiveFrom: "2026-12-07T02:00:00.000Z", priceMinor: 13_000, priceMinorL: 0 }];
  const p = { home: { name: "Tuzla", own: [{ productId: 1, minor: 9_000 }] }, plans, alone: false };
  const bad = linkPreviewNotes(p, [{ productId: 1, siteMinor: 9_500 }], false);
  assert.deepEqual(bad.map((n) => n.tone), ["bad"], "bölünme: ileri tarihli satır kalmaz, yalnız ana şube");
  assert.match(plain(bad[0].text), /Tuzla kasada 90 ₺ fiyatıyla satmaya devam eder/);
  assert.deepEqual(linkPreviewNotes(p, [{ productId: 1, siteMinor: 9_000 }], false), [], "eşit fiyat ve bölünme: söylenecek yok");
  assert.deepEqual(linkPreviewNotes(p, [{ productId: 2, siteMinor: 9_500 }], false), [], "öbür satırın elle fiyatı yok");
  const whole = linkPreviewNotes(p, [{ productId: 1, siteMinor: 9_000 }], true);
  assert.deepEqual(whole.map((n) => n.tone), ["warn"]);
  assert.match(plain(whole[0].text), /^Bağlanınca 1 ileri tarihli şube fiyatı kalkar \(Marina: 7 Aralık 05:00 130 ₺\)/);
  assert.deepEqual(linkPreviewNotes({ ...p, alone: true }, [], false).map((n) => n.tone), ["warn"], "tek satırlı kalem bağ alır");
  assert.deepEqual(linkPreviewNotes({ home: null, plans: [], alone: true }, [{ productId: 1, siteMinor: 1 }], true), []);
});

test("toplu önizleme: kalemin bütün satırları aynı site kalemine bağlanıyorsa ileri tarihli satırları kalkar; bölünmede, başka kaleme ya da seçilmeyince kalmaz", () => {
  const marina = { branchName: "Marina", effectiveFrom: "2026-12-07T02:00:00.000Z", priceMinor: 13_000, priceMinorL: 0 };
  const tuzla = { branchName: "Tuzla", effectiveFrom: "2026-12-08T02:00:00.000Z", priceMinor: 10_000, priceMinorL: 11_500 };
  const groups = [
    { rowIds: [1], plans: [marina] },
    { rowIds: [2, 3], plans: [tuzla] },
  ];
  assert.deepEqual(bulkDroppedPlans(groups, [{ productId: 1, siteMenuId: "a" }]), [marina], "tek satırlı kalem (Marina)");
  assert.deepEqual(bulkDroppedPlans(groups, [{ productId: 2, siteMenuId: "b" }]), [], "yalnız M: bölünür (Tuzla'nın satırı kalır)");
  assert.deepEqual(
    bulkDroppedPlans(groups, [
      { productId: 2, siteMenuId: "b" },
      { productId: 3, siteMenuId: "c" },
    ]),
    [],
    "iki boy ayrı kalemlere: bağ almaz",
  );
  assert.deepEqual(
    bulkDroppedPlans(groups, [
      { productId: 2, siteMenuId: "b" },
      { productId: 3, siteMenuId: "b" },
    ]),
    [tuzla],
    "iki boy aynı kaleme (Tuzla)",
  );
  assert.equal(bulkPlansNote([]), null);
  const n = bulkPlansNote([marina, tuzla])!;
  assert.equal(n.tone, "warn");
  assert.match(plain(n.text), /^Seçilenler bağlanırsa 2 ileri tarihli şube fiyatı kalkar \(Marina: 7 Aralık 05:00 130 ₺; Tuzla: 8 Aralık 05:00 M 100 ₺, L 115 ₺\)/);
});
