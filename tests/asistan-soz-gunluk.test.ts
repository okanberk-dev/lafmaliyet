// "Söyleyince yapılır" kararı, kontrol maddesi ve kişisel hatırlatıcı: iki kümede de sorulması gereken hiçbir söz sormadan
// yapılmaz, açık komutun en çok onda biri gereksiz yere sorulur (docs/ASISTAN-ISLEMLER.md § 1.3b). Sınama kümesi yalnız ölçer.
// Çalıştırma: npx tsx --test tests/asistan-soz-gunluk.test.ts

import { test } from "node:test";

import { kumeOlc, kumeTutar, SECILI } from "./helpers/asistan-soz-kumeleri";

for (const tool of ["kontrol_maddesi_yanitla", "hatirlaticim_kaydet"] as const) {
  for (const kume of ["gunluk-gelistirme", "gunluk-sinama"] as const) {
    test(`${tool}, ${kume}: sorulması gereken söz sormadan yapılmaz, açık komut gereksiz yere sorulmaz`, () => {
      for (const secili of SECILI) kumeTutar(kumeOlc(kume, secili, tool), 50, 16);
    });
  }
}
