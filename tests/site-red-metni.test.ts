// Sitenin kuralıyla reddettiği değerin Türkçe açıklaması (400 `invalid` + `message`; site LM-S4 alkol kuralı): panel metni
// olduğu gibi gösterir, panelde ne olmadığını ekler. Eski site (message yok) bugünkü alan metnine düşer. Bütün yazım uçları
// (fiyat, kalem açma, ad, şube listesi, menüden kaldırma, kategori, şube fiyatı) aynı yolu kullanır.
// Çalıştırma: npx tsx --test tests/site-red-metni.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { branchFailureMessage } from "../src/lib/prices/branch";
import { createFailureMessage } from "../src/lib/site-menu/create";
import { archiveFailureMessage } from "../src/lib/site-menu/item-writes";
import { pushFailureMessage, siteRefusalText, type PushFailure } from "../src/lib/site-menu/push";
import { renameFailureMessage } from "../src/lib/site-menu/rename";
import { errorMessage } from "../src/lib/site-menu/schema";

const ALCOHOL = `Alkollü ürün menüye eklenemez: uygulama App Store'da 4+ yaş derecesinde. ("rakı")`;
const refused = (field: string): PushFailure => ({ kind: "http", status: 400, field, error: "invalid", message: ALCOHOL });

test("yanıttaki açıklama okunur: boşluklar sadeleşir, en çok 300 karakter; yoksa ya da metin değilse null", () => {
  assert.equal(errorMessage({ error: "invalid", field: "name", message: `  ${ALCOHOL}\n` }), ALCOHOL);
  assert.equal(errorMessage({ error: "invalid", field: "name" }), null, "eski site");
  assert.equal(errorMessage({ error: "invalid", message: "   " }), null);
  assert.equal(errorMessage({ error: "invalid", message: 12 }), null);
  assert.equal(errorMessage("not json"), null);
  assert.equal(errorMessage({ message: "x".repeat(1000) })?.length, 300);
});

test("ret açıklaması her yazımın metninde, panelde ne olmadığıyla", () => {
  assert.equal(createFailureMessage(refused("name")), `Site kabul etmedi: ${ALCOHOL}; ürün eklenmedi.`);
  // Ad değiştirme: alkol reddi "1–120 karakter" demez
  const rename = renameFailureMessage(refused("name"));
  assert.equal(rename, `Site kabul etmedi: ${ALCOHOL}; ad değişmedi.`);
  assert.match(pushFailureMessage(refused("desc"), "değişiklikler kaydedilmedi"), /Alkollü ürün.*; değişiklikler kaydedilmedi\.$/);
  assert.match(archiveFailureMessage(refused("name"), false), /Alkollü ürün.*; ürün menüye dönmedi\.$/);
  assert.match(branchFailureMessage(refused("name"), "fiyat değişmedi"), /Alkollü ürün.*; fiyat değişmedi\.$/);
  // Sondaki nokta ikilenmez
  assert.equal(siteRefusalText({ kind: "http", status: 400, message: "Ad uygun değil." }, "ad değişmedi"), "Site kabul etmedi: Ad uygun değil; ad değişmedi.");
});

test("açıklamasız 400 ve öbür durumlar bugünkü metin", () => {
  assert.equal(siteRefusalText({ kind: "http", status: 400, field: "name" }, "ad değişmedi"), null);
  assert.equal(siteRefusalText({ kind: "http", status: 409, error: "stale", message: "x" }, "ad değişmedi"), null, "yalnız 400");
  assert.equal(siteRefusalText({ kind: "network" }, "ad değişmedi"), null);
  assert.equal(renameFailureMessage({ kind: "http", status: 400, field: "name" }), "Site adı kabul etmedi (1–120 karakter); ad değişmedi");
  assert.match(createFailureMessage({ kind: "http", status: 400, field: "priceMinor" }), /Site değeri kabul etmedi \(fiyat 0'dan büyük/);
});

test("sitenin hata yanıtını okuyan her yazım açıklamayı da taşır", () => {
  const files = ["src/server/site-menu/listed.ts", "src/server/site-menu/push.ts", "src/server/site-menu/create.ts", "src/server/site-menu/item-writes.ts", "src/server/site-menu/rename.ts", "src/server/prices/branch-write.ts"];
  for (const f of files) {
    const src = readFileSync(join(process.cwd(), f), "utf8");
    const fields = src.match(/field: errorField\(res\.json\)/g)?.length ?? 0;
    const messages = src.match(/message: errorMessage\(res\.json\)/g)?.length ?? 0;
    assert.ok(fields > 0, f);
    assert.equal(messages, fields, `${f}: her hata nesnesinde message`);
  }
});
