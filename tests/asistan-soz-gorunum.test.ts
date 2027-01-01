// "Söyleyince yapılır" kararı, panelin şube görünümü: iki kümede de sorulması gereken hiçbir söz sormadan yapılmaz, açık
// komutun en çok onda biri gereksiz yere sorulur (docs/ASISTAN-ISLEMLER.md § 1.3b). Sınama kümesi yalnız ölçer.
// Çalıştırma: npx tsx --test tests/asistan-soz-gorunum.test.ts

import { test } from "node:test";

import { kumeOlc, kumeTutar, SECILI } from "./helpers/asistan-soz-kumeleri";

for (const kume of ["gorunum-gelistirme", "gorunum-sinama"] as const) {
  test(`sube_gorunumu, ${kume}: sorulması gereken söz sormadan yapılmaz, açık komut gereksiz yere sorulmaz`, () => {
    for (const secili of SECILI) kumeTutar(kumeOlc(kume, secili, "sube_gorunumu"), 50, 16);
  });
}
