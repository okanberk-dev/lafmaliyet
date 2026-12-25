// Stok özetindeki bakiyenin anı, saf kural (src/lib/perakende/stok-ani.ts; docs/MAGAZA-STOK.md › Eski bakiye yenisini ezmez):
// - hangi an: bildirimin kasada yazılan anı ile o ürünü (depoda çifti) son yazan bildirimin anı, yoksa özetin anı;
// - kim yazar: ikisini de kasa, kendi saatini panelin saatine çevirerek; panelin saati kıyasa girmez;
// - yalnız eski bakiye yok sayılır: eşit an, bilinmeyen an, okunamayan an ve panelden 10 dakikadan çok ileri an yazılır;
// - saklanan an panelin saatinden ilerideyse (bozuk saatle yazılmış özet) kıyaslanmaz.

import assert from "node:assert/strict";
import { test } from "node:test";

import { bakiyeEski, kiyasAni, ozetAnlariOku, ozetinAni, ozettenYeniler } from "../src/lib/perakende/stok-ani";
import { AN_ILERI_PAYI_MS } from "../src/lib/perakende/stok-kasa";

const SIMDI = Date.parse("2026-12-20T09:00:00Z");

test("yalnız eski bakiye yok sayılır; eşit ve yeni an yazılır", () => {
  assert.equal(bakiyeEski(SIMDI - 2000, SIMDI - 1000, SIMDI), true);
  assert.equal(bakiyeEski(SIMDI - 1000, SIMDI - 1000, SIMDI), false);
  assert.equal(bakiyeEski(SIMDI - 500, SIMDI - 1000, SIMDI), false);
});

test("anı bilinmeyen bakiye ve anı bilinmeyen kayıt eskisi gibi yazılır; panelden ileri saklanan ana güvenilmez", () => {
  assert.equal(bakiyeEski(null, SIMDI - 1000, SIMDI), false);
  assert.equal(bakiyeEski(SIMDI - 1000, null, SIMDI), false);
  assert.equal(bakiyeEski(SIMDI - 1000, undefined, SIMDI), false);
  assert.equal(bakiyeEski(SIMDI - 1000, SIMDI + 1, SIMDI), false);
});

test("bildirimin anı: küçük ileri an kıyasa girer (iki saatin farkı), 10 dakikayı aşan ve okunamayan an girmez", () => {
  assert.equal(kiyasAni(new Date(SIMDI - 5), SIMDI), SIMDI - 5);
  assert.equal(kiyasAni(new Date(SIMDI + AN_ILERI_PAYI_MS), SIMDI), SIMDI + AN_ILERI_PAYI_MS);
  assert.equal(kiyasAni(new Date(SIMDI + AN_ILERI_PAYI_MS + 1), SIMDI), null);
  assert.equal(kiyasAni(new Date(NaN), SIMDI), null);
  assert.equal(kiyasAni(undefined, SIMDI), null);
});

test("saklanan anlar: başka özetinki, bozuk kayıt ve bozuk değer boş sayılır", () => {
  const bos = { ozet: "ozet-2", urun: {}, depo: {} };
  assert.deepEqual(ozetAnlariOku({ ozet: "ozet-2", urun: { 7: 5 }, depo: { "3:7": 6 } }, "ozet-2"), { ozet: "ozet-2", urun: { 7: 5 }, depo: { "3:7": 6 } });
  assert.deepEqual(ozetAnlariOku({ ozet: "ozet-1", urun: { 7: 5 }, depo: {} }, "ozet-2"), bos);
  for (const v of [null, undefined, "x", 4, [], { ozet: "ozet-2" }, { ozet: "ozet-2", urun: [1], depo: "x" }, { ozet: "ozet-2", urun: { 7: "5", 8: null } }]) assert.deepEqual(ozetAnlariOku(v, "ozet-2"), bos);
});

test("özetin anı: panelin saatinden ileri geldiyse geldiği an; bozuk varış anı yok sayılır", () => {
  const ozet = new Date(SIMDI + 5000);
  assert.equal(ozetinAni(ozet, ozetAnlariOku({ ozet: "ozet-1", varis: SIMDI }, "ozet-1")), SIMDI);
  assert.equal(ozetinAni(ozet, ozetAnlariOku({ ozet: "ozet-1", varis: "x" }, "ozet-1")), SIMDI + 5000);
  assert.equal(ozetinAni(new Date(SIMDI - 5000), { varis: SIMDI }), SIMDI - 5000);
});

test("geç gelen özet: yalnız ondan yeni ve panelin saatinden ileri olmayan anlar korunur", () => {
  const an = new Date(SIMDI - 1000);
  assert.deepEqual(ozettenYeniler({ 1: SIMDI - 2000, 2: SIMDI - 1000, 3: SIMDI - 500, 4: SIMDI + 1 }, an, SIMDI), { 3: SIMDI - 500 });
});
