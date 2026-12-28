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
  keptBySite,
  linkTarget,
  panelOwnPrice,
  planCarry,
  siteKeepers,
  slotLostPlans,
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
  assert.match(t, /^Bağlantı kurulmadı: ürünün Tuzla şubesindeki kendi fiyatı \(90 ₺\) sitedeki fiyattan \(95 ₺\) farklı\./);
  assert.match(t, /Kasada 90 ₺ fiyatıyla satmaya devam ediyor/);
  assert.match(t, /tabana döndürün ya da sitedeki fiyatı 90 ₺ yapın/);
  assert.match(plain(carryHomeText("Tuzla", 10_000, 11_500, "L")), /Tuzla şubesindeki kendi L fiyatı \(100 ₺\)/);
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
  const p = { home: { name: "Tuzla", own: [{ productId: 1, minor: 9_000 }] }, plans, split: [], alone: false };
  const bad = linkPreviewNotes(p, [{ productId: 1, siteMinor: 9_500 }], false);
  assert.deepEqual(bad.map((n) => n.tone), ["bad"], "bölünme: ileri tarihli satır kalmaz, yalnız ana şube");
  assert.match(plain(bad[0].text), /Tuzla kasada 90 ₺ fiyatıyla satmaya devam eder/);
  assert.deepEqual(linkPreviewNotes(p, [{ productId: 1, siteMinor: 9_000 }], false), [], "eşit fiyat ve bölünme: söylenecek yok");
  assert.deepEqual(linkPreviewNotes(p, [{ productId: 2, siteMinor: 9_500 }], false), [], "öbür satırın elle fiyatı yok");
  const whole = linkPreviewNotes(p, [{ productId: 1, siteMinor: 9_000 }], true);
  assert.deepEqual(whole.map((n) => n.tone), ["warn"]);
  assert.match(plain(whole[0].text), /^Bağlanınca 1 ileri tarihli şube fiyatı kalkar \(Marina: 7 Aralık 05:00 130 ₺\)/);
  assert.deepEqual(linkPreviewNotes({ ...p, alone: true }, [], false).map((n) => n.tone), ["warn"], "tek satırlı kalem bağ alır");
  assert.deepEqual(linkPreviewNotes({ home: null, plans: [], split: [], alone: true }, [{ productId: 1, siteMinor: 1 }], true), []);
  // Bölünmede bağlanan boyun planı uygulanmaz: önceden söylenir (kalem bağ alırsa satırın kalkması söylenir, ikisi birden değil)
  const split = [{ branchName: "Marina", effectiveFrom: "2026-12-07T02:00:00.000Z", priceMinor: 12_500, priceMinorL: 0, slot: "M" as const }];
  const part = linkPreviewNotes({ ...p, home: null, split }, [{ productId: 1, siteMinor: 9_500 }], false);
  assert.deepEqual(part.map((n) => n.title), ["Bağlanan boyun ileri tarihli şube fiyatları uygulanmaz"]);
  assert.match(plain(part[0].text), /^Bağlanan boyun 1 ileri tarihli şube fiyatı uygulanmaz \(Marina: 7 Aralık 05:00 M 125 ₺\): bağlı boyun şube fiyatı sitenindir; panelde kalan boyun planı yerinde kalır\./);
  assert.deepEqual(linkPreviewNotes({ ...p, home: null, split }, [], true).map((n) => n.title), ["İleri tarihli şube fiyatları kalkar"], "bütün satırlar birlikte: kalem bağ alır");
});

test("bölünmede kaybolan plan: yalnız bağlanan boyu değiştiren ileri tarihli satırlar, boyun o andan sonraki fiyatıyla", () => {
  const base = { priceMinor: 9_500, priceMinorL: 11_000 };
  const rows = [
    { branchName: "Marina", priceMinor: 12_000, priceMinorL: 14_000, effectiveFrom: before(60) },
    { branchName: "Marina", priceMinor: 12_500, priceMinorL: 14_500, effectiveFrom: after(60) },
    { branchName: "Marina", priceMinor: 12_500, priceMinorL: 15_000, effectiveFrom: after(120) },
    { branchName: "Tuzla", priceMinor: null, priceMinorL: 0, effectiveFrom: after(60) },
  ];
  assert.deepEqual(
    slotLostPlans(base, rows, T, "M").map((x) => [x.branchName, x.priceMinor, x.slot]),
    [["Marina", 12_500, "M"]],
    "M: Marina yarın 125 ₺ (ikinci satır M'yi değiştirmez); Tuzla'nın 'tabana dön'ü zaten tabandaki M'yi değiştirmez",
  );
  assert.deepEqual(
    slotLostPlans(base, rows, T, "L").map((x) => [x.branchName, x.priceMinor]),
    [
      ["Marina", 14_500],
      ["Marina", 15_000],
    ],
  );
  assert.deepEqual(slotLostPlans(base, rows.slice(0, 1), T, "M"), [], "ileri tarihli satır yok");
  const t = plain(droppedPlansText([{ branchName: "Marina", effectiveFrom: "2026-12-07T02:00:00.000Z", priceMinor: 12_500, priceMinorL: 0, slot: "M" }])!);
  assert.match(t, /^Bağlanan boyun 1 ileri tarihli şube fiyatı uygulanmayacak \(Marina: 7 Aralık 05:00 M 125 ₺\).*Gerekirse Fiyatlar'dan yeniden planlayın\.$/);
});

test("toplu önizleme: kalemin bütün satırları bağlanıyorsa (aynı ya da ayrı site kalemlerine) ileri tarihli satırları kalkar; bölünmede yalnız bağlanan boyun planı, seçilmeyince hiçbiri", () => {
  const marina = { branchName: "Marina", effectiveFrom: "2026-12-07T02:00:00.000Z", priceMinor: 13_000, priceMinorL: 0 };
  const tuzla = { branchName: "Tuzla", effectiveFrom: "2026-12-08T02:00:00.000Z", priceMinor: 10_000, priceMinorL: 11_500 };
  const tuzlaM = { branchName: "Tuzla", effectiveFrom: "2026-12-08T02:00:00.000Z", priceMinor: 10_000, priceMinorL: 0, slot: "M" as const };
  const groups = [
    { rowIds: [1], plans: [marina], split: [] },
    { rowIds: [2, 3], plans: [tuzla], split: [{ productId: 2, plans: [tuzlaM] }] },
  ];
  assert.deepEqual(bulkDroppedPlans(groups, [{ productId: 1, siteMenuId: "a" }]), [marina], "tek satırlı kalem (Marina)");
  assert.deepEqual(bulkDroppedPlans(groups, [{ productId: 2, siteMenuId: "b" }]), [tuzlaM], "yalnız M: bölünür, Tuzla'nın satırı kalır ama M'nin planı uygulanmaz");
  assert.deepEqual(bulkDroppedPlans(groups, [{ productId: 3, siteMenuId: "b" }]), [], "yalnız L: L'nin planı yok (satır L'yi değiştirmiyor)");
  assert.deepEqual(
    bulkDroppedPlans(groups, [
      { productId: 2, siteMenuId: "b" },
      { productId: 3, siteMenuId: "c" },
    ]),
    [tuzla],
    "iki boy ayrı kalemlere: ikinci satır eski kalemi kendi site kalemine bağlar, satır kalkar",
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
  const m = bulkPlansNote([marina, tuzlaM])!;
  assert.match(plain(m.text), /kalkar \(Marina: 7 Aralık 05:00 130 ₺\).* Bağlanan boyun 1 ileri tarihli şube fiyatı uygulanmaz \(Tuzla: 8 Aralık 05:00 M 100 ₺\)/);
  assert.equal(bulkPlansNote([tuzlaM])!.title, "Bağlanan boyun ileri tarihli şube fiyatları uygulanmaz");
});

test("sitenin kendi planı (KALANLAR §4 11b N2): hedef kalemde aynı anda aynı fiyatı planlayan site satırı planı tutar; uyarıda sayılmaz", () => {
  const when = "2026-12-07T02:00:00.000Z";
  const side = {
    items: [
      { id: "x", priceMinor: 9_500, priceMinorL: 11_000 },
      { id: "t", priceMinor: 9_500, priceMinorL: 0 },
    ],
    rows: [
      { id: "x", branch: "marina", priceMinor: null, priceMinorL: 0, effectiveFrom: when },
      { id: "t", branch: "marina", priceMinor: 13_000, priceMinorL: 0, effectiveFrom: new Date(Date.parse(when) + 1).toISOString() },
      { id: "t", branch: "tuzla", priceMinor: 13_000, priceMinorL: 0, effectiveFrom: when },
    ],
  };
  assert.deepEqual(siteKeepers(side, "marina", when, 9_500), ["x:M"], "X'in 'tabana dön'ü: M tabanda (95), L tabanda (110) değil");
  assert.deepEqual(siteKeepers(side, "marina", when, null).sort(), ["x:L", "x:M"], "'tabana dön' planı iki boyda da tutar");
  assert.deepEqual(siteKeepers(side, "marina", when, 13_000), ["t:M"], "aynanın yan anı (1 ms) aynı an sayılır");
  assert.deepEqual(siteKeepers(side, "marina", when, 12_500), [], "fiyat farklı: tutmaz");
  assert.deepEqual(siteKeepers(side, "tuzla", when, 13_000), ["t:M"], "ana şubenin planı kopyadan uygulanır: tutar (T20)");
  // Ana şubenin L'si boş satırı önceki planın L'sini tutar (site tabana sırayla işler); işlenmiş satırınki zaten tabandadır
  const once = new Date(Date.parse(when) - 3_600_000).toISOString();
  const iki = (L: number, appliedAt?: string) => ({
    items: side.items,
    rows: [
      { id: "x", branch: "tuzla", priceMinor: 12_000, priceMinorL: L, effectiveFrom: once, ...(appliedAt ? { appliedAt } : {}) },
      { id: "x", branch: "tuzla", priceMinor: 12_500, priceMinorL: 0, effectiveFrom: when },
      { id: "x", branch: "marina", priceMinor: 12_000, priceMinorL: 14_000, effectiveFrom: once },
      { id: "x", branch: "marina", priceMinor: 12_500, priceMinorL: 0, effectiveFrom: when },
    ],
  });
  assert.deepEqual(siteKeepers(iki(14_000), "tuzla", when, 14_000), ["x:L"]);
  assert.deepEqual(siteKeepers(iki(14_000), "tuzla", when, 11_000), [], "L o anda 140, taban 110 değil");
  assert.deepEqual(siteKeepers(iki(14_000, once), "tuzla", when, 14_000), []);
  assert.deepEqual(siteKeepers(iki(0), "tuzla", when, 11_000), ["x:L"], "önceki planın L'si de boş: taban");
  assert.deepEqual(siteKeepers(iki(14_000), "marina", when, 14_000), [], "öbür şubede L'si boş satır tabana döner");
  assert.equal(linkTarget({ siteMenuId: "x", slot: "M" }), "x:M");
  assert.equal(linkTarget({ siteMenuId: "x" }), null);
  const plan = { branchName: "Marina", effectiveFrom: when, priceMinor: 9_500, priceMinorL: 0, slot: "M" as const, keptOn: { 1: ["x:M"] } };
  assert.equal(keptBySite(plan, [{ productId: 1, target: "x:M" }]), true);
  assert.equal(keptBySite(plan, [{ productId: 1, target: "y:M" }]), false, "başka kaleme: plan uygulanmaz");
  assert.equal(keptBySite(plan, [{ productId: 1 }]), false, "hedef bilinmiyor (sitede yeni açılacak)");
  assert.equal(keptBySite(plan, []), false);
  assert.equal(keptBySite({ ...plan, keptOn: undefined }, [{ productId: 1, target: "x:M" }]), false);
  const p = { home: null, plans: [], split: [plan], alone: false };
  assert.deepEqual(linkPreviewNotes(p, [{ productId: 1, siteMinor: 9_500, target: "x:M" }], false), [], "aynı kaleme: 'uygulanmaz' denmez");
  assert.deepEqual(linkPreviewNotes(p, [{ productId: 1, siteMinor: 9_500, target: "y:M" }], false).map((n) => n.title), ["Bağlanan boyun ileri tarihli şube fiyatları uygulanmaz"]);
  const whole = { branchName: "Marina", effectiveFrom: when, priceMinor: 13_000, priceMinorL: 0, keptOn: { 1: ["t:M"] } };
  assert.deepEqual(linkPreviewNotes({ home: null, plans: [whole], split: [], alone: true }, [{ productId: 1, siteMinor: 9_500, target: "t:M" }], false), []);
  const groups = [{ rowIds: [1], plans: [whole], split: [] }];
  assert.deepEqual(bulkDroppedPlans(groups, [{ productId: 1, siteMenuId: "t", slot: "M" }]), [], "toplu: aynı kaleme");
  assert.deepEqual(bulkDroppedPlans(groups, [{ productId: 1, siteMenuId: "y", slot: "M" }]), [whole], "toplu: başka kaleme");
  assert.deepEqual(bulkDroppedPlans(groups, [{ productId: 1, siteMenuId: "t" }]), [whole], "toplu: yuvası bilinmiyor");
});
