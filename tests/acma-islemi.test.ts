// Belge açma formlarının işlem numarası (src/lib/perakende/acma-islemi.ts; docs/MAGAZA-STOK.md › Açma isteğinin numarası): yanıtı
// gelmeyen istek aynı bilgilerle yinelenince aynı numarayla gider, bilgi değişince yeni numara alır. Formlar:
// tests/mal-kabul-bolum-secimi.test.ts ve tests/sayim-ac-formu.test.ts; veri katmanı: tests/belge-acma-islemi-db.test.ts.

import assert from "node:assert/strict";
import { test } from "node:test";

import { acmaIslemi } from "../src/lib/perakende/acma-islemi";

const sirali = () => {
  let n = 0;
  return () => `no-${++n}`;
};

test("aynı bilgiler: aynı numara; değişen bilgi ya da yanıtı gelmiş istek: yeni numara", () => {
  const uret = sirali();
  const ilk = acmaIslemi(null, { tur: "mal_kabul", kaynakNo: "F-1" }, uret);
  assert.equal(ilk.no, "no-1");
  assert.equal(acmaIslemi(ilk, { tur: "mal_kabul", kaynakNo: "F-1" }, uret), ilk);
  assert.equal(acmaIslemi(ilk, { tur: "mal_kabul", kaynakNo: "F-2" }, uret).no, "no-2");
  assert.equal(acmaIslemi(null, { tur: "mal_kabul", kaynakNo: "F-1" }, uret).no, "no-3");
});

test("numara varsayılanda rastgele uuid", () => {
  assert.match(acmaIslemi(null, {}).no, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
