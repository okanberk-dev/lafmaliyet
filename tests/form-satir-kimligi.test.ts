// Satır listeli formlarda HTML kimliği (id, htmlFor, aria-describedby) satırın sırasından gelir: satırın anahtarı modül
// düzeyindeki bir sayaçtan gelir ve sunucuda her istekte artar, ilk çizim hidrasyonda tutmazdı. Mal girişi formunun
// çizim testi tests/stok-defteri-mal-girisi-ekran.test.ts'te; burada reçete satırları (çizimi reçete kitini ister).
// Çalıştırma: npx tsx --test tests/form-satir-kimligi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

test("reçete satırları: ipucu ve miktar kutusunun kimliği satır sırasından, anahtardan değil", () => {
  const kaynak = readFileSync(join(import.meta.dirname, "../src/app/panel/receteler/recipe-lines.tsx"), "utf8");
  assert.match(kaynak, /const hintId = `\$\{idPrefix\}-\$\{idx\}`;/);
  assert.match(kaynak, /const qtyId = `\$\{hintId\}-miktar`;/);
  assert.doesNotMatch(kaynak, /`\$\{idPrefix\}-\$\{r\.key\}`/);
});
