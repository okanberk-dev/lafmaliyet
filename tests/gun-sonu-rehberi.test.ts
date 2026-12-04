// Basılı gün sonu rehberinin üreticisi (scripts/gun-sonu-rehberi.ts, E5): kasanın DAY_CLOSE_STEPS dizisini okur, A4 HTML
// yazar. Çalıştırma: npx tsx --test tests/gun-sonu-rehberi.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { parseSteps, renderGuide } from "../scripts/gun-sonu-rehberi";

const KAYNAK = `/** açıklama */
export const DAY_CLOSE_STEPS: { title: string; detail: string }[] = [
  // yorum
  {
    title: 'Açık adisyon kalmasın',
    detail:
      'Kasa ekranında “Gün sonu (Z)”ye basın; müşteri\\'nin hesabı.',
  },
  { title: "Çift <tırnak>", detail: 'Tek satır & kısa.' },
];
export function X() {}
`;

test("ayrıştırma: çok satırlı ve tek satırlı öğeler, kaçışlı tırnak, sıra", () => {
  assert.deepEqual(parseSteps(KAYNAK), [
    { title: "Açık adisyon kalmasın", detail: "Kasa ekranında “Gün sonu (Z)”ye basın; müşteri'nin hesabı." },
    { title: "Çift <tırnak>", detail: "Tek satır & kısa." },
  ]);
  // Biçim değişip bir öğe yakalanamazsa sessizce eksik rehber üretilmez
  assert.throws(() => parseSteps(KAYNAK.replace("{ title: \"Çift <tırnak>\", detail: 'Tek satır & kısa.' }", "{ title: `şablon`, detail: 'x' }")), /okunamadı/);
  assert.throws(() => parseSteps("export const BASKA = [];"), /bulunamadı/);
});

test("HTML: kaçışlı metin, numara ve kutu, şube/tarih satırı, kaynak", () => {
  const html = renderGuide(parseSteps(KAYNAK), { kasaSurumu: "0.24.0", tarih: "4 Aralık 2026" });
  assert.match(html, /<span class="n">2<\/span><div><h2>Çift &lt;tırnak&gt;<\/h2><p>Tek satır &amp; kısa\.<\/p>/);
  assert.equal((html.match(/<li>/g) ?? []).length, 2);
  assert.match(html, /<span>Şube:<\/span><span>Tarih:<\/span><span>Kapatan:<\/span>/);
  assert.match(html, /kasa sürüm 0\.24\.0\), 4 Aralık 2026/);
  assert.match(html, /@page\{size:A4/);
});

test("depodaki basılı rehber üretilmiş ve adımları dolu", () => {
  const html = readFileSync(join(__dirname, "..", "docs/Gun-Sonu-Rehberi.html"), "utf8");
  assert.ok((html.match(/<li>/g) ?? []).length >= 5);
  assert.match(html, /Günü kapat/);
});
