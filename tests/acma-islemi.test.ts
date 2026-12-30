// Belge açma formlarının işlem numarası (src/lib/perakende/acma-islemi.ts; docs/MAGAZA-STOK.md › Açma isteğinin numarası): yanıtı
// gelmeyen istek aynı bilgilerle yinelenince aynı numarayla gider, bilgi değişince yeni numara alır. Formlar:
// tests/mal-kabul-bolum-secimi.test.ts ve tests/sayim-ac-formu.test.ts; veri katmanı: tests/belge-acma-islemi-db.test.ts.

import assert from "node:assert/strict";
import { test } from "node:test";

import { ACMA_SAKLA_MS, acmaIslemi, bekleyenAcma } from "../src/lib/perakende/acma-islemi";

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

test("yanıtı gelmeyen istek telefonda bir gün saklanır; yanıtı gelen silinir, başka sekmenin yeni isteği silinmez", () => {
  const kayit = new Map<string, string>();
  const depo = { getItem: (k: string) => kayit.get(k) ?? null, setItem: (k: string, v: string) => void kayit.set(k, v), removeItem: (k: string) => void kayit.delete(k) };
  let an = 1_000_000;
  const ac = (anahtar = "a") => bekleyenAcma(anahtar, () => depo, () => an);
  const istek = { no: "no-1", bilgi: "{}" };
  ac().yaz(istek);
  assert.deepEqual([ac().oku(), ac("b").oku()], [istek, null]);
  an += ACMA_SAKLA_MS;
  assert.deepEqual(ac().oku(), istek);
  an += 1;
  assert.deepEqual([ac().oku(), kayit.size], [null, 0]);
  ac().yaz({ no: "no-2", bilgi: "{}" });
  ac().sil("no-1");
  assert.equal(ac().oku()?.no, "no-2");
  ac().sil("no-2");
  assert.equal(ac().oku(), null);
  // Telefonun saati geri alınmışsa ya da kayıt bozuksa saklanan yoktur
  ac().yaz(istek);
  an -= 1;
  assert.equal(ac().oku(), null);
  kayit.set("a", "{bozuk");
  assert.equal(ac().oku(), null);
});

test("telefonun deposu kapalıysa saklama sessizce yoktur", () => {
  const k = bekleyenAcma("a", () => {
    throw new Error("kapalı");
  });
  k.yaz({ no: "no-1", bilgi: "{}" });
  k.sil("no-1");
  assert.equal(k.oku(), null);
});
