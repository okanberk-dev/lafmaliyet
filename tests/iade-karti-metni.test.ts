import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { IADE_KARTI_ACIKLAMASI } from "../src/lib/asilpos/iadeler";
import { IADE_PACKAGE_NOTE } from "../src/lib/muhasebe/paket";

// Kasa gün kartı motorun kuralını söyler: iade yalnız cirosu kasadan gelen ayda düşülür (engine.ts iadeOf; elle devralınan
// ya da kasa raporlarının ay ortasında başladığı ayda düşülmez). Muhasebe paketinin notuyla aynı koşul
test("önceki gün iadeleri kartı: Gelir-gider cümlesi koşullu, paket notuyla aynı koşul", () => {
  assert.match(IADE_KARTI_ACIKLAMASI, /cirosu kasadan gelen ayda/);
  assert.match(IADE_PACKAGE_NOTE, /cirosu kasadan gelen ayda/);
  assert.match(IADE_KARTI_ACIKLAMASI, /elle yazıldıysa düşülmez/);
  assert.doesNotMatch(IADE_KARTI_ACIKLAMASI, /Gelir-gider'de bu ayın cirosundan düşülür/);
  assert.match(IADE_KARTI_ACIKLAMASI, /günün Z'sine girmez/);
  assert.match(IADE_KARTI_ACIKLAMASI, /Gün içinde çıkan/);
});

test("önceki gün iadeleri kartı ortak metni kullanır", () => {
  const src = readFileSync(new URL("../src/app/panel/kasa/iade-card.tsx", import.meta.url), "utf8");
  assert.match(src, /description=\{IADE_KARTI_ACIKLAMASI\}/);
  assert.doesNotMatch(src, /cirosundan düşülür/);
});
