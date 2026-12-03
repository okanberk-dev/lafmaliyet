// Ürünün öteki adları (ARA-AD, 3 Ara 2026): panelde "Çay", sitede ve kasada "Tea". Aramalar üç adı da tanır, kartta
// ikinci ad görünür; ortak kural src/lib/product-aliases.ts, sunucu src/server/data/product-aliases.ts.
// Çalıştırma: npx tsx --test tests/urun-adlari.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { matches } from "../src/components/ui/filters";
import { aliasCaption, aliasKey, aliasSearchText, ALIASES_MAX, productAliases } from "../src/lib/product-aliases";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

test("productAliases: panel adından ve birbirinden farklı adlar, sırayla; harf ve aksan duyarsız tekrar düşer", () => {
  assert.deepEqual(productAliases("Çay", ["Tea", "TEA", " tea ", null, undefined, "", "ÇAY"]), ["Tea"]);
  assert.deepEqual(productAliases("Ice Latte", ["Iced Latte", "ICE LATTE", "Buzlu Latte"]), ["Iced Latte", "Buzlu Latte"]);
  assert.deepEqual(productAliases("Latte", []), []);
  assert.equal(productAliases("X", Array.from({ length: 20 }, (_, i) => `Ad ${i}`)).length, ALIASES_MAX);
  assert.equal(aliasKey("  Sütlü   ÇAY "), "sutlu cay");
});

test("arama: 'tea' Çay'ı bulur; ikinci ad satırı", () => {
  const hay = `Çay${aliasSearchText(["Tea"])} M Medium Sıcak`;
  assert.ok(matches(hay, "tea"));
  assert.ok(matches(hay, "çay"));
  assert.ok(matches(hay, "cay medium"));
  assert.equal(aliasSearchText(undefined), "");
  assert.equal(aliasCaption(["Tea"]), "Diğer ad: Tea");
  assert.equal(aliasCaption(["Tea", "TEA BARDAK", "Çay büyük"]), "Diğer ad: Tea, TEA BARDAK…");
  assert.equal(aliasCaption([]), null);
});

test("kaynak: Ürünler, Fiyatlar (Toplu, Şube fiyatı, Geçmiş), Cmd-K, Satışlar, Analiz ve Site bağlama penceresi öteki adı arar", () => {
  assert.match(read("src/app/panel/urunler/fiyatlar/logic.ts"), /\$\{r\.name\}\$\{aliasSearchText\(r\.aliases\)\}/);
  assert.match(read("src/app/panel/urunler/page.tsx"), /aliases: aliases\.get\(pc\.product\.id\)/);
  assert.match(read("src/app/panel/urunler/fiyatlar/page.tsx"), /aliases: aliases\.get\(p\.product\.id\)/);
  assert.match(read("src/app/panel/urunler/fiyatlar/branch-prices.tsx"), /aliasSearchText\(i\.aliases\)/);
  assert.match(read("src/app/panel/urunler/fiyatlar/price-history.tsx"), /aliasSearchText\(aliases\)/);
  assert.match(read("src/server/data/search.ts"), /aliases\.get\(p\.id\)/);
  assert.match(read("src/app/panel/satislar/product-picker.tsx"), /aliasSearchText\(p\.aliases\)/);
  assert.match(read("src/app/panel/analiz/analysis-client.tsx"), /aliasSearchText\(i\.aliases\)/);
  assert.match(read("src/app/panel/urunler/site-link-dialog.tsx"), /panelNames\.get\(item\.id\)/);
  // Kasa adları hizmet satırından değil; okunamazsa boş harita (ekran düşmez)
  const server = read("src/server/data/product-aliases.ts");
  assert.match(server, /eq\(s\.posMappings\.isService, false\)/);
  assert.match(server, /return new Map\(\);/);
});
