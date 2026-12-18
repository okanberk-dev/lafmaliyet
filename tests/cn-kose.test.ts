// cn() kitin köşe adlarını tanır (src/lib/utils.ts; köşe adları src/app/globals.css @theme: --radius-card, --radius-modal).
// tailwind-merge bu adları bilmezse cn("rounded-xl", "rounded-card") ikisini de tutar ve hangisinin geçerli olacağı CSS'teki
// sıraya kalır; tanıyınca sonra gelen kazanır (yön ve kırılım önekleri ayrı tutulur).
// Çalıştırma: npx tsx --test tests/cn-kose.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { cn } from "../src/lib/utils";

test("kart köşesi eski köşeyi ezer", () => {
  assert.equal(cn("rounded-xl", "rounded-card"), "rounded-card");
  assert.equal(cn("animate-pulse rounded-xl bg-panel", "h-[108px] rounded-card bg-panel"), "animate-pulse h-[108px] rounded-card bg-panel");
});

test("sonra gelen hap köşe kart köşesini ezer", () => {
  assert.equal(cn("rounded-card", "rounded-full"), "rounded-full");
  assert.equal(cn("rounded-card bg-panel", "rounded-none"), "bg-panel rounded-none");
});

test("pencere köşesi eski köşeyi ezer", () => {
  assert.equal(cn("rounded-2xl", "rounded-modal"), "rounded-modal");
  assert.equal(cn("rounded-modal", "rounded-card"), "rounded-card");
});

test("yön önekli köşe yalnız kendi yönünü ezer", () => {
  assert.equal(cn("rounded-t-xl", "rounded-t-card"), "rounded-t-card");
  assert.equal(cn("rounded-t-card", "rounded-b-xl"), "rounded-t-card rounded-b-xl");
  // Bütün köşeler sonra gelirse yön önekliyi ezer; önce gelirse yön önekli üstüne yazılır
  assert.equal(cn("rounded-t-xl", "rounded-card"), "rounded-card");
  assert.equal(cn("rounded-card", "rounded-t-xl"), "rounded-card rounded-t-xl");
});

test("kırılım önekli köşe yalnız kendi kırılımını ezer", () => {
  assert.equal(cn("sm:rounded-xl", "sm:rounded-card"), "sm:rounded-card");
  assert.equal(cn("rounded-xl", "sm:rounded-card"), "rounded-xl sm:rounded-card");
  assert.equal(cn("max-sm:rounded-card", "max-sm:rounded-full"), "max-sm:rounded-full");
});

test("aynı köşe adı bir kez kalır", () => {
  assert.equal(cn("rounded-card px-3", "min-h-11 rounded-card"), "px-3 min-h-11 rounded-card");
});
