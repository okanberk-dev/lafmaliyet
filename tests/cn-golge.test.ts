// cn() kitin gölge adlarını tanır (src/lib/utils.ts; gölge adları src/app/globals.css @theme: --shadow-soft, --shadow-lift,
// --shadow-float, --shadow-glow). tailwind-merge bu adları bilmezse onları gölge rengi sayar: cn("shadow-lg", "shadow-soft")
// ikisini tutar, cn("shadow-soft", "shadow-black/10") gölgeyi atar. Tanıyınca gölge ölçüsü ölçüyü ezer, gölge rengi
// ölçünün yanında kalır (durum ve kırılım önekleri ayrı tutulur).
// Çalıştırma: npx tsx --test tests/cn-golge.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { cn } from "../src/lib/utils";

test("kitin gölgesi hazır gölgeyi ezer", () => {
  assert.equal(cn("shadow-lg", "shadow-soft"), "shadow-soft");
  assert.equal(cn("shadow-sm", "shadow-float"), "shadow-float");
  assert.equal(cn("rounded-card bg-surface shadow-md", "shadow-lift"), "rounded-card bg-surface shadow-lift");
});

test("sonra gelen hazır gölge ya da gölgesizlik kitin gölgesini ezer", () => {
  assert.equal(cn("shadow-glow", "shadow-none"), "shadow-none");
  assert.equal(cn("shadow-float", "shadow-xl"), "shadow-xl");
  assert.equal(cn("shadow-lift", "shadow-[0_1px_2px_rgb(13_16_18/0.08)]"), "shadow-[0_1px_2px_rgb(13_16_18/0.08)]");
});

test("kitin iki gölgesinden sonra gelen kalır", () => {
  assert.equal(cn("shadow-soft", "shadow-lift"), "shadow-lift");
  assert.equal(cn("shadow-float", "shadow-glow"), "shadow-glow");
});

test("gölge rengi kitin gölgesini atmaz", () => {
  assert.equal(cn("shadow-soft", "shadow-black/10"), "shadow-soft shadow-black/10");
  assert.equal(cn("shadow-black/10", "shadow-float"), "shadow-black/10 shadow-float");
  // Renk rengi ezer, gölge yerinde kalır
  assert.equal(cn("shadow-lift shadow-black/10", "shadow-black/35"), "shadow-lift shadow-black/35");
});

test("durum ve kırılım önekli gölge yalnız kendi önekini ezer", () => {
  assert.equal(cn("hover:shadow-lg", "hover:shadow-lift"), "hover:shadow-lift");
  assert.equal(cn("shadow-lg", "hover:shadow-lift"), "shadow-lg hover:shadow-lift");
  assert.equal(cn("sm:shadow-soft", "sm:shadow-float"), "sm:shadow-float");
  assert.equal(cn("shadow-glow", "dark:shadow-none"), "shadow-glow dark:shadow-none");
  assert.equal(cn("dark:shadow-glow", "dark:shadow-none"), "dark:shadow-none");
});

test("köşe adları gölgeden etkilenmez", () => {
  assert.equal(cn("rounded-xl shadow-lg", "rounded-card shadow-soft"), "rounded-card shadow-soft");
});
