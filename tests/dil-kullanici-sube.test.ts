// Kullanıcılar'ın bütün parçaları iki dilde (docs/DIL.md): liste, roller, ekleme ve düzenleme pencereleri, "Giriş bilgileri",
// parola onayı. Türkçesi ekran çevrilmeden önceki çizimle aynı (tests/fixtures/para-altin/dil-kullanici-sube), İngilizcesinde
// Türkçe söz kalmaz; kişiye giden mesaj okuyanın değil kişinin dilinde.
//
// Çalıştırma: npx tsx --test tests/dil-kullanici-sube.test.ts

import { before, describe, test } from "node:test";

import type { Dil } from "../src/lib/dil";

import { eylemleriTaklitEt, kullaniciCizimleri, kullaniciMetinleri, turkceIz } from "./helpers/kullanici-cizimleri";
import { altin } from "./helpers/para-altin";

eylemleriTaklitEt();

describe("Kullanıcılar: Türkçesi aynı, İngilizcesi eksiksiz", () => {
  let cizimler: Record<string, (dil: Dil) => string>;
  before(async () => {
    cizimler = await kullaniciCizimleri();
  });

  test("Türkçe çizim ekran çevrilmeden önceki gibi", () => {
    altin("dil-kullanici-sube/kullanicilar-parcalari", Object.fromEntries(Object.entries(cizimler).map(([ad, f]) => [ad, turkceIz(f("tr"))])));
  });

  test("onay, bağlantı ve uyarı metinlerinin Türkçesi aynı", async () => {
    altin("dil-kullanici-sube/kullanicilar-metinleri", await kullaniciMetinleri("tr"));
  });
});
