// Kasayı bekleyen sayfa ve kasanın kısa stok sorusu (docs/MAGAZA-STOK.md › Kasayı bekleyen belge; sözleşme › Kısa stok
// sorusu): sorunun sıklığı, yeniden çizme kararı, panelin kasaya söylediği aralık.
import assert from "node:assert/strict";
import { test } from "node:test";

import { BEKLEME_BIRAKIR_MS, beklemeAdimi, KASA_GECIKME_MS, KASA_UZADI_MS, notAdimi, yenidenCizilmeli } from "../src/lib/perakende/kasa-bekleme";
import { ISARET_MOLA_MS, ISARET_SONRA, ISARET_SURER_MS, ISARET_UNUTULMUS_MS, isaretAraligi } from "../src/lib/perakende/stok-kasa";

test("sayfa: ilk dakika 1,5 sn, sonra seyrelir; hatada iki katına çıkar, en çok bir dakika", () => {
  const dk = 60_000;
  assert.deepEqual([0, 59_000, dk, 6 * dk, 31 * dk].map((g) => beklemeAdimi(g)), [1_500, 1_500, 3_000, 10_000, 30_000]);
  assert.deepEqual([1, 2, 3, 40].map((h) => beklemeAdimi(0, h)), [3_000, 6_000, 12_000, 48_000]);
  assert.equal(beklemeAdimi(31 * dk, 3), dk);
});

test("sayfa: dokunulmayan ekran gecikme notu yazıldıktan sonra sormayı bırakır, dokununca kaldığı aralıkla sorar; not iki kez değişir", () => {
  assert.equal(beklemeAdimi(BEKLEME_BIRAKIR_MS + 1, 0, BEKLEME_BIRAKIR_MS + 1), null);
  assert.equal(beklemeAdimi(BEKLEME_BIRAKIR_MS + 1, 3, BEKLEME_BIRAKIR_MS + 1), null, "hatada da");
  assert.equal(beklemeAdimi(10 * BEKLEME_BIRAKIR_MS, 0, 0), 30_000);
  assert.ok(BEKLEME_BIRAKIR_MS > KASA_GECIKME_MS, "gecikme notu sormayı bırakmadan yazılır");
  assert.deepEqual([0, KASA_UZADI_MS, KASA_UZADI_MS + 1, KASA_GECIKME_MS + 1].map(notAdimi), [0, 0, 1, 2]);
});

test("sayfa: durum, sürüm ya da ekranda yazan bekleme nedeni değişince yenilenir; nedeni yazmayan sayfa onun için yenilenmez", () => {
  const r = { durum: "kasada", surum: 4, kasaDurum: null };
  assert.equal(yenidenCizilmeli({ durum: "kasada", surum: 4 }, r), false);
  assert.equal(yenidenCizilmeli({ durum: "kasada", surum: 4, kasaAn: null }, r), false);
  assert.equal(yenidenCizilmeli({ durum: "kasada", surum: 4 }, { ...r, durum: "incelemede" }), true);
  assert.equal(yenidenCizilmeli({ durum: "kasada", surum: 4 }, { ...r, surum: 5 }), true);
  assert.equal(yenidenCizilmeli({ durum: "kasada", surum: 4, kasaAn: null }, { ...r, kasaDurum: "2027-01-02T10:00:00.000Z" }), true);
  assert.equal(yenidenCizilmeli({ durum: "kasada", surum: 4 }, { ...r, kasaDurum: "2027-01-02T10:00:00.000Z" }), false);
});

test("kasa: iş sürerken hızlı, açık ama kimse çalışmıyorken seyrek, unutulmuş belge ve iş yokken bir dakika", () => {
  const t = Date.parse("2027-01-02T10:00:00Z");
  const { surerken, acikken, yokken } = ISARET_SONRA;
  assert.deepEqual(isaretAraligi(null, null, t), { sonra: yokken, suren: false });
  assert.deepEqual(isaretAraligi(t, t, t), { sonra: surerken, suren: true });
  assert.deepEqual(isaretAraligi(t + 5_000, null, t), { sonra: surerken, suren: true }, "veritabanının saati biraz ileride");
  assert.deepEqual(isaretAraligi(t - ISARET_SURER_MS - 1, t - ISARET_SURER_MS - 1, t), { sonra: acikken, suren: true });
  assert.deepEqual(isaretAraligi(t - ISARET_SURER_MS - 1, null, t), { sonra: yokken, suren: false });
  // Açık unutulan belge gün açıkken sorulur, gece veritabanını uyanık tutmaz (kasa gün kapalıyken `suren` false ise sormaz)
  assert.deepEqual(isaretAraligi(t - ISARET_MOLA_MS, t - ISARET_MOLA_MS, t), { sonra: acikken, suren: true });
  assert.deepEqual(isaretAraligi(t - ISARET_MOLA_MS - 1, t - ISARET_MOLA_MS - 1, t), { sonra: acikken, suren: false });
  assert.deepEqual(isaretAraligi(t - ISARET_UNUTULMUS_MS - 1, t - ISARET_UNUTULMUS_MS - 1, t), { sonra: yokken, suren: false });
});
