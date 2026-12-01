// Hesap sözleşmesi (docs/hesap-sozlesmesi.md): AsilPOS ile ladmin'in ortak hesap belgesi iki depoda bayt bayt aynıdır.
// Bu test belgenin SHA-256 özetini sabitler; AsilPOS'taki tests/hesap-sozlesmesi.test.ts aynı sabiti taşır. Belge
// değişince iki kopya ve iki test aynı PR serisinde güncellenir.
// Çalıştırma: npx tsx --test tests/hesap-sozlesmesi.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/**
 * docs/hesap-sozlesmesi.md'nin SHA-256 özeti (AsilPOS ile aynı olmalı). EX1 PR 7 §12 "Yuvarlama yeri"ni ekledi: kasa
 * deposundaki kopya ve testin sabiti eş kasa PR'ıyla bu belgeye eşitlenir (önceki özet d447b402…).
 */
const HESAP_SOZLESMESI_SHA256 = "5ea44107514dd9eb1c10e254f26c5bbc0807a937306a247ecd10bcb78973656f";

const root = join(__dirname, "..");

test("hesap sözleşmesi: belge AsilPOS'taki kopyayla bayt bayt aynı (SHA-256 sabit)", () => {
  const doc = readFileSync(join(root, "docs/hesap-sozlesmesi.md"));
  assert.equal(createHash("sha256").update(doc).digest("hex"), HESAP_SOZLESMESI_SHA256);
});

test("hesap sözleşmesi: AsilPOS belgesinden bağlantılı", () => {
  assert.match(readFileSync(join(root, "docs/ASILPOS.md"), "utf8"), /\]\((\.\/)?hesap-sozlesmesi\.md\)/);
});
