// Ürün formunda ve toplu işlemde KDV oranının (Kenya'da vergi kodunun) boş seçeneği 320 px telefonda kutuya sığar (PN16,
// K-19). Seçim kutusu yazıyı sarmaz: magaza-kdv tarayıcı denemesinde (scripts/magaza-kdv-e2e.ts) 320 px'te kutunun yazı alanı
// ≈ 199 px ölçüldü ("Mağazanın oranı (seçilmedi)" 203 px ile 3 px taşıyordu). Genişlik aşağıdaki tablodan toplanır: panelin
// yazı tipi Geist, 16 px (dokunmatikte text-base), Chrome'da harf harf ölçüldü; harf aralığı (kerning) sayılmaz, toplam gerçek
// genişlikten birkaç piksel büyük çıkar (ihtiyatlı). Türkiye ve Kenya, iki dil, mağazanın oranı seçilmemiş ve her oran.

import assert from "node:assert/strict";
import { test } from "node:test";

import { kdvBosSecenegi } from "../src/lib/perakende/urun-metin";
import { kdvGorunumu, magazaVergisi } from "../src/lib/perakende/vergi";
import { ULKELER } from "../src/lib/sube-tipi";

/** 320 px telefonda seçim kutusunun yazı alanı (px) */
const KUTU = 199;

/** Geist 400, 16 px: harfin genişliği (px; Chrome canvas measureText) */
const GEIST_16: Record<string, number> = {
  "0": 10.61, "1": 6.14, "2": 9.9, "3": 9.81, "4": 9.84, "5": 10.02, "6": 9.49, "7": 8.38, "8": 9.66, "9": 9.49,
  a: 8.82, b: 9.52, c: 8.74, ç: 8.74, d: 9.52, e: 8.98, f: 6.32, g: 9.5, ğ: 9.5, h: 9.3, ı: 3.9, i: 3.9, j: 4.16, k: 9.44,
  l: 4.27, m: 14.03, n: 9.3, o: 9.17, ö: 9.17, p: 9.52, r: 6.06, s: 8.32, ş: 8.32, t: 6.27, u: 9.2, ü: 9.2, v: 8.58,
  y: 8.59, z: 8.59, q: 9.52, w: 13.1, x: 9.36,
  A: 10.69, B: 10.88, C: 11.25, Ç: 11.25, D: 11.1, E: 9.65, F: 9.44, G: 11.2, Ğ: 11.2, H: 11.41, I: 4.32, İ: 4.32, J: 9.55,
  K: 10.24, L: 9.28, M: 14.03, N: 11.89, O: 11.82, Ö: 11.82, P: 10.4, R: 10.75, S: 10.24, Ş: 10.24, T: 8.83, U: 11.02,
  Ü: 11.02, V: 10.67, Y: 9.22, Z: 8.7, Q: 11.73, W: 15.12, X: 9.7,
  " ": 4, "(": 4.38, ")": 4.38, "%": 12.83, ":": 4.75, ";": 4.75, ".": 3.22, ",": 3.22, "-": 6.7, "·": 3.22, "'": 2.85, "/": 7.68,
};

function genislik(metin: string): number {
  return [...metin].reduce((t, h) => {
    const g = GEIST_16[h];
    assert.ok(g !== undefined, `tabloda olmayan harf: "${h}" (${metin})`);
    return t + g;
  }, 0);
}

test("tablo gerçek ölçümü tutar: eski yazı kutudan taşar, ölçülen genişliklerin birkaç piksel üstünde", () => {
  // Chrome'da ölçülen: 202,8 px (taşan eski yazı), 180,4 px
  assert.ok(genislik("Mağazanın oranı (seçilmedi)") > KUTU, "eski yazı taşmalıydı");
  assert.ok(Math.abs(genislik("Mağazanın oranı (seçilmedi)") - 202.8) < 5);
  assert.ok(Math.abs(genislik("Mağaza oranı (seçilmedi)") - 180.4) < 5);
});

test("boş seçenek her ülkede, iki dilde, oran seçilmemişken ve her oranda 320 px'te kutuya sığar", () => {
  let sayi = 0;
  for (const ulke of Object.keys(ULKELER)) {
    const kodlar = [null, ...magazaVergisi(ulke).oranlar.map((o) => o.kod)];
    for (const dil of ["tr", "en"] as const) {
      for (const kayitli of kodlar) {
        const metin = kdvBosSecenegi(kdvGorunumu(ulke, dil, kayitli), dil);
        assert.ok(metin.length > 0);
        assert.ok(genislik(metin) <= KUTU, `${ulke} ${dil} ${kayitli ?? "seçilmedi"}: "${metin}" ${genislik(metin).toFixed(1)} px > ${KUTU} px`);
        sayi++;
      }
    }
  }
  assert.ok(sayi >= 14, `${sayi} durum`);
});

test("Türkiye'de yazı mağazanın oranını kısa gösterimle söyler; Kenya'da şubenin varsayılan kodu", () => {
  assert.equal(kdvBosSecenegi(kdvGorunumu("TR", "tr", null), "tr"), "Mağaza oranı (seçilmedi)");
  assert.equal(kdvBosSecenegi(kdvGorunumu("TR", "tr", "20"), "tr"), "Mağaza oranı (%20)");
  assert.equal(kdvBosSecenegi(kdvGorunumu("TR", "tr", "1"), "tr"), "Mağaza oranı (%1)");
  assert.equal(kdvBosSecenegi(kdvGorunumu("KE", "en", null), "en"), "Branch default (B)");
  assert.equal(kdvBosSecenegi(kdvGorunumu("KE", "en", "C"), "en"), "Branch default (C)");
});
