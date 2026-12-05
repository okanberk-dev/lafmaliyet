// Hesap sözleşmesi (docs/hesap-sozlesmesi.md): AsilPOS ile Asil yönetim panelinin ortak hesap belgesi iki depoda bayt bayt aynıdır.
// Bu test belgenin SHA-256 özetini sabitler; AsilPOS'taki tests/hesap-sozlesmesi.test.ts aynı sabiti taşır. Belge
// değişince iki kopya ve iki test aynı PR serisinde güncellenir.
// Çalıştırma: npx tsx --test tests/hesap-sozlesmesi.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/**
 * docs/hesap-sozlesmesi.md'nin SHA-256 özeti (AsilPOS ile aynı olmalı). EX1 PR 7 §12 "Yuvarlama yeri"ni ekledi (özet
 * 5ea44107…, önceki d447b402…); EX1 PR 9 §12'yi sürüm 2'nin (tek kuruş politikası) kuralıyla güncelledi: kasa deposundaki
 * kopya ve testin sabiti eş kasa PR'ıyla bu belgeye eşitlenir.
 */
const HESAP_SOZLESMESI_SHA256 = "17dca0a9b37dcc85e76f0749791b2c3b7f6ee56b2a979e20ff331f1c383d0917";

const root = join(__dirname, "..");

test("hesap sözleşmesi: belge AsilPOS'taki kopyayla bayt bayt aynı (SHA-256 sabit)", () => {
  const doc = readFileSync(join(root, "docs/hesap-sozlesmesi.md"));
  assert.equal(createHash("sha256").update(doc).digest("hex"), HESAP_SOZLESMESI_SHA256);
});

test("hesap sözleşmesi: AsilPOS belgesinden bağlantılı", () => {
  assert.match(readFileSync(join(root, "docs/ASILPOS.md"), "utf8"), /\]\((\.\/)?hesap-sozlesmesi\.md\)/);
});
