// Gün yükünün vergi kodlu KDV dökümü (KP-6b'nin panel payı; hesap sözleşmesi §6): vergi kodlu şubede kasa `z.vat[]`'ı oran ve
// kod başına gönderir (`{ rate, code, base, vat }`); aynı orandaki iki kod (Kenya'da sıfır oranlı ve muaf, ikisi de %0) iki
// ayrı satırdır. Panelin ayrıştırıcısı satırları birleştirmez, ikisini de tutar; `code` PN04'ten beri saklanır (gün
// ayrıntısının etiketi onu yazar: tests/gun-ayrinti-vergi-kodu.test.ts). Türkiye'nin kasası alanı göndermez: altın gövdenin
// okunmuş hâli ve gün özeti aynı kalır. Kenya'nın günü P12'den beri kabul kapısından geçer (KES GUN_KABUL_PARA_BIRIMLERI'nde; kabul ve
// retler veritabanında: tests/asilpos-gun-para-birimi-db.test.ts); burada yalnız ayrıştırıcı sınanır.
// Çalıştırma: npx tsx --test tests/asilpos-gun-vergi-kodu.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { dayVatOf } from "../src/lib/cash-month";
import { GUN_KABUL_PARA_BIRIMLERI, parsePosDay } from "../src/lib/asilpos/day";
import { dayHash } from "../src/lib/asilpos/gun-sonu";

const root = join(__dirname, "..");
/** Ortak altın gövde (Marina, 26 Ekim 2026; zTotal 3544) */
const GOLDEN = readFileSync(join(root, "tests/fixtures/asilpos-gun.golden.json"), "utf8");
const NOW = new Date("2026-12-09T12:00:00+03:00");
/** Altın gövdenin gün özeti (tests/asilpos-gun-para-birimi.test.ts ile aynı sabit) */
const GOLDEN_HASH = "aa28a668";

const parse = (body: unknown) => parsePosDay(typeof body === "string" ? body : JSON.stringify(body), NOW);
const golden = () => JSON.parse(GOLDEN) as Record<string, unknown> & { z: Record<string, unknown> };

/** Kenya biçiminde döküm: %16 (A), sıfır oranlı (C) ve muaf (E); Σ(matrah + vergi) = altın gövdenin zTotal'ı */
const KENYA_VAT = [
  { rate: 16, code: "A", base: 2000, vat: 320 },
  { rate: 0, code: "C", base: 724, vat: 0 },
  { rate: 0, code: "E", base: 500, vat: 0 },
];
const kenya = () => {
  const b = golden();
  b.z = { ...b.z, vat: KENYA_VAT };
  return { ...b, currency: "KES" };
};

test("Türkiye: kod alanı yok, altın gövdenin dökümü ve gün özeti bugünkü gibi", () => {
  const p = parse(GOLDEN);
  assert.ok(p.ok, JSON.stringify(p));
  assert.deepEqual(p.data.z.vat, [
    { rate: 10, base: 2312.74, vat: 231.26 },
    { rate: 20, base: 833.33, vat: 166.67 },
  ]);
  assert.equal(dayHash(p.data), GOLDEN_HASH);
});

test("vergi kodlu döküm: gün reddedilmez, aynı orandaki iki satır ayrı kalır (birleşmez, biri kaybolmaz)", () => {
  const p = parse(kenya());
  assert.ok(p.ok, JSON.stringify(p));
  const vat = p.data.z.vat!;
  assert.equal(vat.length, 3, "üç satır da okunur");
  assert.deepEqual(
    vat.map((v) => [v.rate, v.base, v.vat]),
    [
      [16, 2000, 320],
      [0, 724, 0],
      [0, 500, 0],
    ],
  );
  assert.deepEqual(
    vat.map((v) => v.code),
    ["A", "C", "E"],
    "kod saklanır (PN04: gün ayrıntısının etiketi)",
  );
});

test("vergi kodlu döküm: günün KDV'si dökümden (Σ matrah + vergi = ciro), iki %0 satırının matrahı da sayılır", () => {
  const p = parse(kenya());
  assert.ok(p.ok);
  const z = p.data.z;
  const dv = dayVatOf([{ date: "2026-10-26", zTotal: z.zTotal, card: z.card, mealCard: z.mealCard, discounts: z.discounts, offRevenue: z.offRevenue, payments: null, vat: z.vat }]);
  assert.equal(dv.known.days, 1, "döküm ciroyu tutuyor: yeniden hesaplanmaz");
  assert.equal(dv.known.base, 3224);
  assert.equal(dv.known.vat, 320);
});

test("kodlu satırın kodu bozuksa da satır okunur (kod yok sayılır); dökümün kendisi bozuksa yalnız döküm düşer", () => {
  const b = kenya();
  b.z = { ...b.z, vat: KENYA_VAT.map((v, i) => (i === 2 ? { ...v, code: 42 } : v)) };
  const p = parse(b);
  assert.ok(p.ok && p.data.z.vat?.length === 3);
  const bozuk = kenya();
  bozuk.z = { ...bozuk.z, vat: [{ rate: 0, code: "C" }] };
  const q = parse(bozuk);
  assert.ok(q.ok && q.data.z.vat === undefined);
});

test("P12: kapı açık, Kenya'nın günü kabul listesinde; ayrıştırıcı kodlu satırları saklar (üç satır, kodlarıyla)", () => {
  assert.ok((GUN_KABUL_PARA_BIRIMLERI as readonly string[]).includes("KES"));
  const p = parse(kenya());
  assert.ok(p.ok && p.data.currency === "KES");
  assert.equal(p.data.z.vat?.length, 3, "kodlu satırların üçü de saklanır");
});
