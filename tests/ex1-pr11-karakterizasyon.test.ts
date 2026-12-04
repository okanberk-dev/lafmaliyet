// EX1 PR 11a/11b karakterizasyonu (ex1-plan §3 PR 11): taşınan düz `Math.round(x × 100) / 100` kopyaları ile
// src/lib/money.ts › kurus aynı girdi kümesinde karşılaştırılır. Fark yalnız yarım kuruş eşitliklerinde (x × 100'ün kesri
// 0,5'e kayan nokta artığı kadar yakın) ya da −0'da olabilir, en çok 1 kuruş ve beklenen yönde: kurus yarım kuruşu sıfırdan
// uzağa yuvarlar (1,005 → 1,01; −0,125 → −0,13), düz Math.round +∞ yönüne. Ölçüm (ex1-olcum-sonucu.md §3): canlı kopyada
// taranan 2.199 saklanan para değerinin hiçbiri yarım kuruş eşitliği değil, yani saklı veri ve kapalı ay rakamı değişmez.
import assert from "node:assert/strict";
import { test } from "node:test";

import { kurus, toKurus } from "../src/lib/money";

const eski = (v: number) => Math.round(v * 100) / 100;
/** x × 100'ün kesri yarıma yakın mı (eşitlik bölgesi) */
const yarimaYakin = (v: number) => Math.abs(Math.abs(v * 100) % 1 - 0.5) < 1e-6;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test("kurus ile eski düz yuvarlama: eşitlik bölgesi dışında bit düzeyinde aynı (kasa, cari, harcama tutarları)", () => {
  const r = rng(11);
  const girdiler: number[] = [];
  // Kasa zinciri: sayım − teslim, devir farkı; tutarlar iki ondalıklı girdilerin toplam ve farkları
  for (let i = 0; i < 20_000; i++) {
    const a = Math.round(r() * 5_000_000) / 100;
    const b = Math.round(r() * 5_000_000) / 100;
    const c = Math.round(r() * 100_000) / 100;
    girdiler.push(a - b, a + b + c, (a - b) * 1.2, a / 3, -(a * 0.18), a + 0.1 + 0.2 - b);
  }
  let ayni = 0;
  for (const v of girdiler) {
    const e = eski(v);
    const y = kurus(v);
    if (Object.is(e, y)) {
      ayni++;
      continue;
    }
    if (e === 0 && y === 0) continue; // −0 → 0
    assert.ok(yarimaYakin(v), `eşitlik bölgesi dışında fark: ${v} → eski ${e}, yeni ${y}`);
    assert.ok(Math.abs(e - y) <= 0.0100001, `en çok 1 kuruş: ${v}`);
    assert.equal(Math.abs(y) >= Math.abs(e), true, `kurus sıfırdan uzağa: ${v}`);
  }
  assert.ok(ayni / girdiler.length > 0.99, `${ayni} / ${girdiler.length} aynı`);
});

test("kurus: bilinen yarım kuruş örnekleri ve −0", () => {
  assert.equal(eski(1.005), 1);
  assert.equal(kurus(1.005), 1.01);
  assert.equal(eski(-0.125), -0.12);
  assert.equal(kurus(-0.125), -0.13);
  assert.ok(Object.is(eski(-0.001), -0));
  assert.ok(Object.is(kurus(-0.001), 0));
  // Tamsayı kuruş: eski Math.round(v × 100) ile aynı kural farkı
  assert.equal(Math.round(1.005 * 100), 100);
  assert.equal(toKurus(1.005), 101);
  assert.equal(toKurus(123.45), 12345);
});
