import assert from "node:assert/strict";
import { test } from "node:test";

import { COMMISSION_CATEGORY } from "../src/lib/constants";
import { crossesSeparate, isLinkableCategory, separateMoveMonths } from "../src/lib/invoice-linking";
import { GOODS_CATEGORIES, INVOICE_CATEGORIES, PARTNER_CATEGORY, SEED_CATEGORIES, SEPARATE_CATEGORIES } from "./helpers/fatura-kategorileri";

test("hammaddeye bağlanabilen kategoriler: mal alışları, Temizlik & Sarf ve Diğer; kafe dışı, komisyon, kira bağlanmaz", () => {
  // Temizlik & Sarf (25 Kasım 2026): karışık faturanın gıda kalemi bağlanınca mal alışı sayılır (src/lib/invoice-split.ts)
  const linkable = INVOICE_CATEGORIES.filter((c) => isLinkableCategory(SEED_CATEGORIES, c));
  assert.deepEqual(linkable, [...GOODS_CATEGORIES, "Temizlik & Sarf", "Diğer"]);
  for (const c of GOODS_CATEGORIES) assert.equal(isLinkableCategory(SEED_CATEGORIES, c), true, c);
  assert.equal(isLinkableCategory(SEED_CATEGORIES, "Diğer"), true);
  for (const c of SEPARATE_CATEGORIES) assert.equal(isLinkableCategory(SEED_CATEGORIES, c), false, c);
  assert.equal(isLinkableCategory(SEED_CATEGORIES, COMMISSION_CATEGORY), false);
  assert.equal(isLinkableCategory(SEED_CATEGORIES, "Kira & AVM"), false);
});

test("kategori değişikliği: yalnız kafe içi ↔ kafe dışı geçiş alınan miktarı değiştirir", () => {
  assert.equal(crossesSeparate(SEED_CATEGORIES, "Hammadde & İçecek", PARTNER_CATEGORY), true);
  assert.equal(crossesSeparate(SEED_CATEGORIES, PARTNER_CATEGORY, "Hammadde & İçecek"), true);
  assert.equal(crossesSeparate(SEED_CATEGORIES, "Karaoke box", "Diğer"), true);
  // Kafe içi kategoriler arası ve iki kafe dışı kategori arası: applyProductLinks'in saydıkları değişmez
  assert.equal(crossesSeparate(SEED_CATEGORIES, "Hammadde & İçecek", "Diğer"), false);
  assert.equal(crossesSeparate(SEED_CATEGORIES, "Hammadde & İçecek", "Kira & AVM"), false);
  assert.equal(crossesSeparate(SEED_CATEGORIES, "Karaoke box", PARTNER_CATEGORY), false);
  assert.equal(crossesSeparate(SEED_CATEGORIES, PARTNER_CATEGORY, PARTNER_CATEGORY), false);
});

test("yeniden hesaplanacak aylar: sınırı geçen ve kalemi okunmuş faturaların ayları, tekrarsız", () => {
  const moves = [
    // Pruva e-faturası (Damla su kalemi okunmuş) ortak hesabına taşındı
    { id: 1, date: "2026-09-12", from: "Hammadde & İçecek", to: PARTNER_CATEGORY },
    // Aynı ay, ortak hesabından kafeye geri
    { id: 2, date: "2026-09-28", from: PARTNER_CATEGORY, to: "Hammadde & İçecek" },
    // Kalemi okunmamış (elle girilmiş) fatura: hesaplanacak kalem yok
    { id: 3, date: "2026-08-03", from: "Hammadde & İçecek", to: "Karaoke box" },
    // Kafe içi geçiş: miktar değişmez
    { id: 4, date: "2026-07-15", from: "Hammadde & İçecek", to: "Diğer" },
    { id: 5, date: "2026-06-30", from: "Karaoke box", to: "Tatlı & Hazır Ürün" },
  ];
  assert.deepEqual(separateMoveMonths(SEED_CATEGORIES, moves, new Set([1, 2, 4, 5])), ["2026-09", "2026-06"]);
  assert.deepEqual(separateMoveMonths(SEED_CATEGORIES, moves, new Set()), []);
  assert.deepEqual(separateMoveMonths(SEED_CATEGORIES, [], new Set([1])), []);
});
