// Birden çok kişinin aynı anda sayması (docs/MAGAZA-STOK.md › Birlikte sayım): kimin nerede saydığı, aynı bölümün uyarısı ve
// sorunun sıklığı. Sunucu tarafı (kişi, bölüm, yer başına tek açık sayım) gerçek Postgres'te: tests/magaza-sayim-db.test.ts.
// Çalıştırma: npx tsx --test tests/birlikte-sayim.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { sayanlariAyir, sayanlarArasi, type BirlikteSayan } from "../src/lib/perakende/birlikte-sayim";

const require = createRequire(import.meta.url);
type Modul = typeof import("../src/components/magaza/birlikte-sayanlar");
let BirlikteSayanlar: Modul["BirlikteSayanlar"];
let bolumuSayan: Modul["bolumuSayan"];
before(async () => {
  const yol = require.resolve("server-only");
  require.cache[yol] = { id: yol, filename: yol, loaded: true, exports: {} } as unknown as NodeJS.Module;
  ({ BirlikteSayanlar, bolumuSayan } = await import("../src/components/magaza/birlikte-sayanlar"));
});

const WANJIRU: BirlikteSayan = { cihaz: "tel-1", kisi: "Wanjiru", cihazAdi: "TC21", bolum: 1 };
const OTIENO: BirlikteSayan = { cihaz: "tel-2", kisi: "Otieno", cihazAdi: null, bolum: 2 };
const KASA: BirlikteSayan = { cihaz: "kasa:nairobi1", kisi: null, cihazAdi: null, bolum: null };
const ADLAR = new Map([
  [1, "Bölüm 1"],
  [2, "Bölüm 2"],
]);

const ciz = (p: Partial<Parameters<Modul["BirlikteSayanlar"]>[0]>) => {
  const html = renderToStaticMarkup(createElement(BirlikteSayanlar, { dil: "tr", sayanlar: [], secili: null, bolumlu: true, bolumAdi: (id) => (id === null ? "Bölümsüz" : (ADLAR.get(id) ?? "?")), ...p }));
  return { html, uyari: /role="alert"|bg-warn-soft/.test(html), yazi: html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() };
};

test("aynı bölümü sayan ayrılır; bölüm seçilmemişken kimse aynı yerde sayılmaz; bölümsüz sayımda herkes aynı yerdedir", () => {
  assert.deepEqual(sayanlariAyir([WANJIRU, OTIENO], 1), { ayni: [WANJIRU], oteki: [OTIENO] });
  assert.deepEqual(sayanlariAyir([WANJIRU, OTIENO], undefined), { ayni: [], oteki: [WANJIRU, OTIENO] });
  assert.deepEqual(sayanlariAyir([{ ...WANJIRU, bolum: null }, OTIENO], null).ayni.map((x) => x.kisi), ["Wanjiru"]);
});

test("ekran: başka bölümdekiler bilgi satırı, aynı bölümdeki uyarı; bölüm düğmesinin notu; iki dilde", () => {
  assert.equal(ciz({}).html, "");
  const baska = ciz({ sayanlar: [OTIENO, KASA], secili: 1 });
  assert.equal(baska.uyari, false);
  assert.equal(baska.yazi, "Birlikte sayıyorsunuz: Otieno (Bölüm 2), Kasa (Bölümsüz)");
  const ayni = ciz({ sayanlar: [WANJIRU, OTIENO], secili: 1 });
  assert.equal(ayni.uyari, true);
  assert.match(ayni.yazi, /^Bu bölümü şu an başkası da sayıyor: Wanjiru\. Aynı rafı ikiniz de okutursanız iki kez sayılır; .* Birlikte sayıyorsunuz: Otieno \(Bölüm 2\)$/);
  const bolumsuz = ciz({ dil: "en", sayanlar: [{ ...WANJIRU, bolum: null }], secili: null, bolumlu: false });
  assert.match(bolumsuz.yazi, /^Someone else is scanning in this count now: Wanjiru\. A shelf scanned by both of you is counted twice; split the shelves$/);
  // İki telefonlu kişi bir kez yazılır
  assert.equal(ciz({ sayanlar: [OTIENO, { ...OTIENO, cihaz: "tel-3" }], secili: 1 }).yazi, "Birlikte sayıyorsunuz: Otieno (Bölüm 2)");
  assert.equal(bolumuSayan([WANJIRU, OTIENO], 2, "tr"), "Şu an sayan: Otieno");
  assert.equal(bolumuSayan([WANJIRU, OTIENO], 2, "en"), "Counting now: Otieno");
  assert.equal(bolumuSayan([WANJIRU], 2, "tr"), undefined);
});

test("soru okuturken 10 saniyede bir, durunca seyrekleşir, yarım saat sonra durur: açık unutulan ekran veritabanını uyanık tutmaz", () => {
  assert.deepEqual([0, 4 * 60_000, 5 * 60_000, 29 * 60_000, 30 * 60_000, 9 * 3_600_000].map(sayanlarArasi), [10_000, 10_000, 60_000, 60_000, null, null]);
});
