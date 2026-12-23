// Dilin biçimi (docs/DIL.md; src/lib/dil/bicim.ts): Türkçe biçim bugünkü işlevlerin KENDİSİ; İngilizcede "1,250.50",
// "25.4%", "December 2026". Kişinin yazdığı sayı gösterildiği dilde okunur; iki türlü okunabilen yazım kabul edilmez.

import assert from "node:assert/strict";
import { test } from "node:test";

import { countText, parseCount } from "../src/lib/calc/adet";
import { formatPercentInput, parseNumberTR, parsePercentInput } from "../src/lib/calc/expr";
import { belirsizMi, bicim, sayiYa } from "../src/lib/dil/bicim";
import * as f from "../src/lib/format";
import { countText as sayimYazimi, parseCount as sayimOkunusu } from "../src/app/panel/sayim/logic";

const tr = bicim("tr");
const en = bicim("en");
const duz = (s: string) => s.replace(/\u00a0/g, " ");

test("Türkçe biçim bugünkü işlevlerin kendisi; tanınmayan dil Türkçe", () => {
  for (const k of ["num", "tl", "money", "tl2", "tlUnit", "pct", "qty", "paraBicimi", "belgeParasi", "monthLabel", "monthShort"] as const) assert.equal(tr[k], f[k], k);
  assert.equal(tr.tarih, f.dateTR);
  assert.equal(tr.tarihSaat, f.dateTimeTR);
  assert.equal(tr.sayiOku, parseNumberTR);
  assert.equal(tr.yuzdeOku, parsePercentInput);
  assert.equal(tr.yuzdeGirdisi, formatPercentInput);
  assert.equal(tr.adetOku, parseCount);
  assert.equal(tr.adetGirdisi, countText);
  assert.equal(sayimOkunusu, parseCount);
  assert.equal(sayimYazimi, countText);
  assert.equal(bicim(null), tr);
  assert.equal(bicim("de"), tr);
});

test("İngilizce gösterim", () => {
  assert.equal(en.num(1250.5, 2), "1,250.5");
  assert.equal(en.num(null), "–");
  assert.equal(en.num(-0.4), "0");
  assert.equal(duz(en.tl(1250)), "1,250 ₺");
  assert.equal(duz(en.money(1250.5)), "1,250.50 ₺");
  assert.equal(duz(en.money(1250)), "1,250 ₺");
  assert.equal(duz(en.tlUnit(0.1234)), "0.1234 ₺");
  assert.equal(en.pct(0.2541), "25.4%");
  assert.equal(en.pct(-0.05), "-5.0%");
  assert.equal(en.qty(1.5, "kg"), "1.5 kg");
  assert.equal(duz(en.paraBicimi("KES").tl(5260)), "5,260 KES");
  assert.equal(duz(en.paraBicimi("KES").money(5260.4)), "5,260 KES");
  assert.equal(en.paraBicimi("XXX").tl(5), "—");
  assert.equal(duz(en.belgeParasi(1250.5, "usd")), "1,250.50 USD");
  assert.equal(en.monthLabel("2026-12"), "December 2026");
  assert.equal(en.monthShort("2026-09"), "Sep");
});

test("tarih ve saat iki dilde aynı; ay ve gün adı dilde", () => {
  assert.equal(en.tarih("2026-12-24"), "24.12.2026");
  assert.equal(en.tarihSaat("2026-12-24T06:12:00Z"), tr.tarihSaat("2026-12-24T06:12:00Z"));
  assert.deepEqual([tr.uzunTarih("2026-12-24"), en.uzunTarih("2026-12-24")], ["24 Aralık 2026", "24 December 2026"]);
  assert.deepEqual([tr.gunAdi("2026-12-24"), en.gunAdi("2026-12-24")], ["Perşembe", "Thursday"]);
});

test("İngilizce para işareti, kod ve kesir Türkçesiyle aynı", () => {
  for (const b of ["TRY", "KES"]) {
    const [t, e] = [tr.paraBicimi(b), en.paraBicimi(b)];
    assert.deepEqual([e.birim, e.bilinen, e.simge, e.kod, e.kesir], [t.birim, t.bilinen, t.simge, t.kod, t.kesir]);
    // Rakamlar aynı, yalnız ayraçlar değişir
    for (const v of [0, 1, 999.5, 1250.5, 1234567.891, -42.5]) assert.equal(e.money(v).replace(/[.,]/g, ""), t.money(v).replace(/[.,]/g, ""), `${b} ${v}`);
  }
});

test("İngilizce yazılan sayı: nokta ondalık, virgül yalnız üçer haneli binlik; belirsiz yazım kabul edilmez", () => {
  const oku = (s: string) => {
    const v = en.sayiOku(s);
    return belirsizMi(v) ? "belirsiz" : v;
  };
  const beklenen: [string, number | null | "belirsiz"][] = [
    ["1,500", 1500], ["1.5", 1.5], ["1,250.50", 1250.5], ["1.022", 1.022], ["1500", 1500], ["12,345,678.9", 12345678.9], ["-1,500", -1500],
    [" 250 ₺", 250], ["10%", 0.1], [".5", 0.5], ["", null], ["abc", null], ["1e5", null], ["-", null], [".", null],
    ["1,5", "belirsiz"], ["1,50", "belirsiz"], ["1.234,5", "belirsiz"], ["1.234.567", "belirsiz"], ["0,500", "belirsiz"], ["1,2345", "belirsiz"], ["12,34,567", "belirsiz"],
  ];
  for (const [yazi, v] of beklenen) assert.equal(oku(yazi), v, JSON.stringify(yazi));
  assert.equal(en.sayiOku(null), null);
  assert.equal(en.sayiOku(12.5), 12.5);
  assert.equal(en.sayiOku(Number.NaN), null);
  assert.equal(sayiYa(en.sayiOku("1,5")), null);
});

test("İngilizce yüzde ve adet", () => {
  assert.equal(en.yuzdeOku("10.5"), 0.105);
  assert.equal(en.yuzdeOku("10%"), 0.1);
  assert.deepEqual(en.yuzdeOku("10,5"), { hata: "belirsiz" });
  assert.equal(en.yuzdeOku(""), null);
  assert.equal(en.adetOku("1.500", "KG"), 1.5);
  assert.equal(en.adetOku("1,500", "ADET"), 1500);
  assert.deepEqual(en.adetOku("1,5", "KG"), { hata: "belirsiz" });
});

test("kutunun dolu yazımı kendi dilinde geri okunur", () => {
  assert.deepEqual([tr.sayiGirdisi(1250.5), en.sayiGirdisi(1250.5)], ["1250,5", "1250.5"]);
  assert.deepEqual([tr.sayiGirdisi(null), en.sayiGirdisi(undefined)], ["", ""]);
  assert.deepEqual([tr.yuzdeGirdisi(0.856), en.yuzdeGirdisi(0.856)], ["85,6", "85.6"]);
  assert.deepEqual([tr.adetGirdisi(1.5), en.adetGirdisi(1.5)], ["1,5", "1.5"]);
  for (const b of [tr, en])
    for (const v of [0, 1.5, 1022, 1250.5, 1234567.25]) {
      assert.equal(b.sayiOku(b.sayiGirdisi(v)), v);
      assert.equal(b.adetOku(b.adetGirdisi(v), "KG"), v);
    }
});
