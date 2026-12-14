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
 * kopya ve testin sabiti eş kasa PR'ıyla bu belgeye eşitlenir. KP-8 (gün yükünde para birimi ve mobil para) §1'in
 * birim maddesini, §5'in mobil para satırını ve §6'nın Türkiye dışı dökümsüz gün satırını ekledi (özet f523070a…, önceki
 * 17dca0a9…); kasa deposu aynı baytları eş PR'la alır. KP-6b (vergi kodu) §6'ya vergi kodlu şubenin oran ve kod başına
 * döküm satırını ve oranı kodlarda olmayan satırın kodsuzluğunu ekledi (özet a7844de0…, önceki f523070a…); kasa deposu
 * aynı baytları taşır. KP-17 (önceki gün iadeleri) §5'e `iadeler` bloğunun ciroya girmediğini ve net ciroyu, §9'a beklenen
 * nakdin önceki gün nakit iadesini düştüğünü ekledi (özet 6c89637b…, önceki a7844de0…); kasa deposu aynı baytları taşır.
 */
const HESAP_SOZLESMESI_SHA256 = "6c89637bfabd737ad240391721940764bea8af6f81ff74ec6d875112a7fbad08";

const root = join(__dirname, "..");

test("hesap sözleşmesi: belge AsilPOS'taki kopyayla bayt bayt aynı (SHA-256 sabit)", () => {
  const doc = readFileSync(join(root, "docs/hesap-sozlesmesi.md"));
  assert.equal(createHash("sha256").update(doc).digest("hex"), HESAP_SOZLESMESI_SHA256);
});

test("hesap sözleşmesi: AsilPOS belgesinden bağlantılı", () => {
  assert.match(readFileSync(join(root, "docs/ASILPOS.md"), "utf8"), /\]\((\.\/)?hesap-sozlesmesi\.md\)/);
});
