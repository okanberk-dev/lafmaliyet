// Bölünen okutmanın saf kuralları (docs/MAGAZA-STOK.md › Barkodu düzeltme): hangi okutmalar geçer, hangisi bölünür, bölünenin parçaları.
// Veritabanındaki davranış: tests/yanlis-urun-db.test.ts.

import assert from "node:assert/strict";
import { test } from "node:test";

import { gecenOkutmalar, okutmaParcalari, parcalarinAsillari } from "../src/lib/perakende/bolunen-okutma";

test("verilen sırayla dolar, en çok bir okutma bölünür", () => {
  const l = [{ id: "yeni", adet: 2 }, { id: "orta", adet: 5 }, { id: "eski", adet: 3 }];
  assert.deepEqual(gecenOkutmalar(l, 10), { tam: ["yeni", "orta", "eski"], bolunen: null });
  assert.deepEqual(gecenOkutmalar(l, 7), { tam: ["yeni", "orta"], bolunen: null });
  assert.deepEqual(gecenOkutmalar(l, 4), { tam: ["yeni"], bolunen: { id: "orta", gecen: 2, kalan: 3 } });
  assert.deepEqual(gecenOkutmalar(l, 1), { tam: [], bolunen: { id: "yeni", gecen: 1, kalan: 1 } });
  for (let n = 1; n <= 10; n++) {
    const { tam, bolunen } = gecenOkutmalar(l, n);
    assert.equal(l.filter((x) => tam.includes(x.id)).reduce((t, x) => t + x.adet, 0) + (bolunen?.gecen ?? 0), n);
    if (bolunen) assert.equal(bolunen.gecen + bolunen.kalan, l.find((x) => x.id === bolunen.id)!.adet);
  }
});

test("bölünen okutmanın parçaları iç içe çözülür; bölünmemişin parçası kendisidir", () => {
  const kayitlar = [{ bolunen: { asil: "a", kalan: "a1", gecen: "a2" } }, {}, { bolunen: { asil: "a1", kalan: "a11", gecen: "a12" }, geri: {} }];
  assert.deepEqual(okutmaParcalari(kayitlar, "a"), ["a11", "a12", "a2"]);
  assert.deepEqual(okutmaParcalari(kayitlar, "a2"), ["a2"]);
  assert.deepEqual(okutmaParcalari(null, "a"), ["a"]);
  assert.deepEqual(Object.fromEntries(parcalarinAsillari(kayitlar)), { a1: "a", a2: "a", a11: "a", a12: "a" }, "parçanın parçası da ilk asıla çıkar");
  assert.equal(parcalarinAsillari(null).size, 0);
});
