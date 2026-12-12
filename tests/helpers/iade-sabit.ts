// Önceki gün iadeleri (KP-17 c, panel) öncesinde kafenin bugünkü çıktısı: iadeler bloğu olmayan gövdenin her çıktısı
// tests/fixtures/iade-kafe-sabit/ altında durur; test her koşuda üretim fonksiyonunun çıktısını o dosyayla BAYT BAYT
// karşılaştırır. Dosyalar iade işinden ÖNCEKİ koddan (hesap-vergi-kodu dalı) yazıldı; sonraki PR'lar onları DEĞİŞTİRMEZ.
//
// IADE_SABIT_YAZ=1 verilirse dosyalar yeniden yazılır (yalnız ilk üretim; CI'da değişken yok, eksik dosya düşer).

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { ilkFark, kararli } from "./para-altin";

const DIZIN = join(process.cwd(), "tests/fixtures/iade-kafe-sabit");
const YAZ = process.env.IADE_SABIT_YAZ === "1";

/** Çıktıyı beklenen dosyayla bayt bayt karşılaştırır; yazma kipinde dosyayı yazar */
export function sabit(ad: string, deger: unknown): void {
  const metin = kararli(deger);
  const p = join(DIZIN, `${ad}.json`);
  if (YAZ) {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, metin);
    return;
  }
  assert.ok(existsSync(p), `${ad}: beklenen dosya yok (${p}); ilk üretim için IADE_SABIT_YAZ=1`);
  const beklenen = readFileSync(p, "utf8");
  if (metin === beklenen) return;
  assert.fail(`${ad}: kafenin çıktısı değişti. ${ilkFark(beklenen, metin)}`);
}
