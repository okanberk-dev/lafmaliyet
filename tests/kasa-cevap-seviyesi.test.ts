// Kasanın imzalı iki okumasında yanıtın seviyesi (`v`; docs/ASILPOS.md › Ürün maliyetleri, Kasadan mal girişi): saf kurallar.
// Seviye 2'yi söyleyen kasaya siteye bağlı olmayan ürünlerin maliyeti (satış kalemi kimliğiyle) ve malzeme listesinde deftere
// girmiş fatura kalemlerinin günü gider; söylemeyen kasaya hiçbir şey değişmez. Uçların kendisi gerçek Postgres'te:
// tests/kasa-bagsiz-maliyet-db.test.ts, tests/kasa-fatura-uyarisi-db.test.ts, tests/fatura-uyarisi-tek-kaynak-db.test.ts.
// Çalıştırma: npx tsx --test tests/kasa-cevap-seviyesi.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { POS_COST_MAX_ROWS, posCostItems, posCostItemsBagsiz, posCostRows } from "../src/lib/asilpos/costs";
import { kasaCevapSeviyesi } from "../src/lib/asilpos/request";
import { posDayAccepted, posFaturaKalemleri } from "../src/lib/asilpos/stok-girisi";
import type { Product } from "../src/lib/calc/types";
import { sign } from "../src/lib/karaoke/signature";
import { invoiceLineKey, invoiceLineKeysOn } from "../src/lib/stok-defteri/mal-girisi";

const SECRET = "test-secret-0123456789-abcdefghijklmnop";
const T = 1760000000;
const URUNLER = "https://ladmin.laffogato.net/api/panel/pos/urunler";
const MALZEMELER = "https://ladmin.laffogato.net/api/panel/pos/stok/malzemeler";

test("imza: seviyeli isteklerin vektörleri (kasanın tests/signature.test.ts'i aynılarını sabitler)", () => {
  assert.equal(
    sign(SECRET, { timestamp: T, method: "GET", url: new URL(`${URUNLER}?sube=marina&v=2`), body: "" }),
    "d9bd5d77da22aedd3beeb72db860ec6dd06501f1b8d6eb0f3449e33dd2649cac",
  );
  assert.equal(
    sign(SECRET, { timestamp: T, method: "GET", url: new URL(`${MALZEMELER}?sube=marina&v=2`), body: "" }),
    "954e3fcdae5a5291f94339497910bcc6f84cc17624859449e180354b0e0bcd8a",
  );
});

test("seviye: yalnız bir ile üç haneli sayı okunur, gerisi ve eksik değer 1; panelin bildiğinden yükseği 2 sayılır; hiç hata vermez", () => {
  const seviye = (q: string) => kasaCevapSeviyesi(new URL(`${URUNLER}${q}`));
  const beklenen: [string, number][] = [
    ["", 1],
    ["?sube=marina", 1],
    ["?v=", 1],
    ["?v=0", 1],
    ["?v=1", 1],
    ["?v=2", 2],
    ["?sube=marina&v=2", 2],
    ["?v=02", 2],
    ["?v=3", 2],
    ["?v=999", 2],
    ["?v=1000", 1],
    ["?v=abc", 1],
    ["?v=2.0", 1],
    ["?v=-1", 1],
    ["?v=%202", 1],
    ["?v=2e1", 1],
    ["?V=2", 1],
    ["?v=%D9%A2", 1],
  ];
  assert.deepEqual(beklenen.map(([q]) => [q, seviye(q)]), beklenen);
});

// ---------------------------------------------------------------- Maliyet: siteye bağlı olmayan ürünler

const urun = (o: Partial<Product> & { id: number; name: string }): Product => ({
  categoryId: 1,
  size: "M",
  price: 195,
  fireOverride: null,
  note: "gizli not",
  active: true,
  showOnMenu: true,
  sortOrder: 0,
  siteMenuId: null,
  siteMenuSlot: null,
  ...o,
});
/** Modelin ürün satırı: fiyat, kâr, marj ve reçete de taşır; hiçbiri gitmez */
const satir = (p: Product, cost: number) => ({ product: p, cost, price: p.price, unitProfit: 100, margin: 0.5, lines: [{ total: cost }] });

test("bağsız ürünler: kendi boyuyla (Tek ve M → M, L → L; tek satırı L olan da L), kalem kimliği sırasıyla, yalnız altı alan", () => {
  const rows = [
    satir(urun({ id: 1, name: "Örnek Latte", size: "L", siteMenuId: "mnu-0003", siteMenuSlot: "L" }), 48),
    satir(urun({ id: 2, name: "Vişneli Soda", size: "Tek" }), 18.404),
    satir(urun({ id: 3, name: "Buzlu Ihlamur", size: "M" }), 21.9),
    satir(urun({ id: 4, name: "Buzlu Ihlamur", size: "L" }), 26.5),
    satir(urun({ id: 5, name: "Yalnız Büyük", size: "L" }), 12),
    satir(urun({ id: 6, name: "Ev Kurabiyesi", size: "Tek", active: false }), 0),
    satir(urun({ id: 7, name: "Bozuk Reçete", size: "Tek" }), Number.NaN),
    satir(urun({ id: 8, name: "Kalemsiz", size: "Tek" }), 5),
    satir(urun({ id: 9, name: "Eksi", size: "Tek" }), -3),
  ];
  // Kalemi siteye bağlı ürün haritaya girmez (okuma eler); bağlı ürün haritada olsa da çıkmaz
  const kalem = new Map([[1, 12], [2, 184], [3, 201], [4, 201], [5, 9], [6, 230], [7, 10], [9, 1000]]);
  const items = posCostItemsBagsiz(rows, kalem, POS_COST_MAX_ROWS);
  assert.deepEqual(items, [
    { id: "9", slot: "L", name: "Yalnız Büyük", size: "L", costMinor: 1200, active: true },
    { id: "10", slot: "M", name: "Bozuk Reçete", size: "Tek", costMinor: 0, active: true },
    { id: "184", slot: "M", name: "Vişneli Soda", size: "Tek", costMinor: 1840, active: true },
    { id: "201", slot: "L", name: "Buzlu Ihlamur", size: "L", costMinor: 2650, active: true },
    { id: "201", slot: "M", name: "Buzlu Ihlamur", size: "M", costMinor: 2190, active: true },
    { id: "230", slot: "M", name: "Ev Kurabiyesi", size: "Tek", costMinor: 0, active: false },
    { id: "1000", slot: "M", name: "Eksi", size: "Tek", costMinor: 0, active: true },
  ]);
  for (const i of items) {
    assert.deepEqual(Object.keys(i), ["id", "slot", "name", "size", "costMinor", "active"]);
    assert.ok(Number.isSafeInteger(i.costMinor) && i.costMinor >= 0, `${i.name}: kuruş tam sayı`);
    assert.match(i.id, /^[1-9]\d{0,9}$/);
  }
  // Bağlı satırların listesi bu ürünlerden habersiz: seviyesiz kasanın gördüğü
  assert.deepEqual(posCostItems(rows).map((i) => i.siteMenuId), ["mnu-0003"]);
});

test("bağsız ürünler: aynı kalem ve boya düşen iki satırdan küçük kimlikli olan gider, satırların sırası sonucu değiştirmez", () => {
  const rows = [satir(urun({ id: 31, name: "Sonraki", size: "Tek" }), 9), satir(urun({ id: 30, name: "Önceki", size: "M" }), 7), satir(urun({ id: 32, name: "Üçüncü", size: "M" }), 8)];
  const kalem = new Map([[30, 5], [31, 5], [32, 5]]);
  const beklenen = [{ id: "5", slot: "M", name: "Önceki", size: "M", costMinor: 700, active: true }];
  assert.deepEqual(posCostItemsBagsiz(rows, kalem, 10), beklenen);
  assert.deepEqual(posCostItemsBagsiz([...rows].reverse(), kalem, 10), beklenen);
});

test("maliyetin kuruşu iki satır türünde de aynı ve bugünkü kuralla: yarım kuruş sınırında kurulu kasanın aldığı sayı değişmez", () => {
  const maliyetler = [18.4, 1.005, 0.125, 26.4951, -3, Number.NaN, Number.POSITIVE_INFINITY];
  const bugunku = [1840, 100, 13, 2650, 0, 0, 0];
  const bagli = posCostItems(maliyetler.map((c, i) => satir(urun({ id: i + 1, name: "Örnek", siteMenuId: `mnu-000${i}`, siteMenuSlot: "M" }), c)));
  assert.deepEqual(bagli.map((r) => r.costMinor), bugunku);
  const bagsiz = posCostItemsBagsiz(maliyetler.map((c, i) => satir(urun({ id: i + 1, name: "Örnek" }), c)), new Map(maliyetler.map((_, i) => [i + 1, 100 + i])), 100);
  assert.deepEqual(bagsiz.map((r) => r.costMinor), bugunku);
});

test("bağsız ürünler: yer yetmezse liste sondan kesilir; yer yoksa hiç satır yok; üst sınır kasanınkiyle aynı", () => {
  const rows = [3, 1, 2].map((n) => satir(urun({ id: n, name: `Ürün ${n}`, size: "Tek" }), n));
  const kalem = new Map([[1, 1], [2, 2], [3, 3]]);
  assert.deepEqual(posCostItemsBagsiz(rows, kalem, 2).map((i) => i.id), ["1", "2"]);
  assert.deepEqual(posCostItemsBagsiz(rows, kalem, 0), []);
  assert.deepEqual(posCostItemsBagsiz(rows, kalem, -5), []);
  assert.equal(POS_COST_MAX_ROWS, 10_000);
});

test("liste kasanın sınırını aşmaz: bağsızlara yalnız bağlılardan kalan yer; bağlı satır hiç kesilmez", () => {
  const bagli = (n: number) => Array.from({ length: n }, (_, i) => satir(urun({ id: i + 1, name: "Örnek", siteMenuId: `m${String(i).padStart(5, "0")}`, siteMenuSlot: "M" }), 10));
  const bagsiz = [90001, 90002, 90003].map((id) => satir(urun({ id, name: `Bağsız ${id}` }), 20));
  const kalemler = new Map(bagsiz.map((r) => [r.product.id, r.product.id]));
  const uzunluk = (n: number, k: typeof kalemler | null = kalemler) => {
    const satirlar = posCostRows([...bagsiz, ...bagli(n)], new Map(), k);
    return [satirlar.filter((r) => "siteMenuId" in r).length, satirlar.filter((r) => !("siteMenuId" in r)).map((r) => r.id)];
  };
  assert.deepEqual(uzunluk(9_999), [9_999, ["90001"]]);
  assert.deepEqual(uzunluk(10_000), [10_000, []]);
  assert.deepEqual(uzunluk(10_001), [10_001, []], "bağlı satırlar bugünkü gibi, kesilmez");
  assert.deepEqual(uzunluk(2), [2, ["90001", "90002", "90003"]]);
  assert.deepEqual(uzunluk(2, null), [2, []], "istenmediyse bağsız satır yok");
});

test("belgeler tek şey söyler: maliyet ucunu siteye bağlı ya da bağsız ürünle anan her madde `v=2`'yi de söyler", () => {
  // docs/*.md panel asistanının bilgi tabanıdır (planlar değil): bir belge "gider", öbürü "gitmez" derse asistan ikisini de okur
  const belgeler = ["README.md", ...readdirSync("docs").filter((f) => f.endsWith(".md")).map((f) => join("docs", f))];
  const anan = belgeler.flatMap((f) =>
    readFileSync(f, "utf8")
      .split(/\n\s*\n|\n(?=- |\|)/)
      .map((x) => x.replace(/\s+/g, " "))
      .filter((x) => /panel\/pos\/urunler|ürünlerin reçete maliyeti/.test(x) && /bağsız|siteMenuId|siteye bağlı/.test(x))
      .map((x) => ({ f, soyler: x.includes("v=2"), x: x.slice(0, 160) })),
  );
  assert.deepEqual(anan.filter((a) => !a.soyler), []);
  for (const f of ["README.md", join("docs", "ASILPOS.md"), join("docs", "SUBE.md")]) assert.ok(anan.some((a) => a.f === f), `${f}: madde bulunamadı`);
});

// ---------------------------------------------------------------- Aynı gün fatura kalemi

test("fatura kalemleri: yalnız kasanın yazabildiği iki gün, yeniden eskiye; yalnız listedeki malzemeler, artan sırayla; boşken de iki gün", () => {
  const BUGUN = "2026-12-27";
  const anahtarlar = [
    invoiceLineKey("2026-12-25", 12),
    invoiceLineKey("2026-12-26", 57),
    invoiceLineKey("2026-12-27", 101),
    invoiceLineKey("2026-12-27", 12),
    // Listede olmayan (kullanımdan kaldırılmış) malzeme
    invoiceLineKey("2026-12-27", 900),
    invoiceLineKey("2026-12-28", 57),
  ];
  const liste = [{ id: 101 }, { id: 57 }, { id: 12 }];
  const r = posFaturaKalemleri(anahtarlar, BUGUN, liste);
  assert.deepEqual(r, [
    { gun: "2026-12-27", malzemeler: [12, 101] },
    { gun: "2026-12-26", malzemeler: [57] },
  ]);
  for (const g of r) {
    assert.deepEqual(Object.keys(g), ["gun", "malzemeler"]);
    assert.equal(posDayAccepted(g.gun, BUGUN, "2026-12-26"), true, g.gun);
  }
  assert.deepEqual(posFaturaKalemleri([], BUGUN, liste), [
    { gun: "2026-12-27", malzemeler: [] },
    { gun: "2026-12-26", malzemeler: [] },
  ]);
  // Ay başında bir önceki gün geçen aydadır
  assert.deepEqual(posFaturaKalemleri([invoiceLineKey("2026-12-31", 12)], "2027-01-01", liste).map((g) => [g.gun, g.malzemeler]), [["2027-01-01", []], ["2026-12-31", [12]]]);
});

test("günün anahtarları: personelin formuna yalnız bugün gider; başka günün ve benzer günün anahtarı gitmez", () => {
  const keys = [invoiceLineKey("2026-12-26", 1), invoiceLineKey("2026-12-27", 1), invoiceLineKey("2026-12-27", 12)];
  assert.deepEqual(invoiceLineKeysOn(keys, "2026-12-27"), ["2026-12-27|1", "2026-12-27|12"]);
  assert.deepEqual(invoiceLineKeysOn(keys, "2026-12-2"), []);
  assert.deepEqual(invoiceLineKeysOn([], "2026-12-27"), []);
});

test("kaynak: uyarının tek okuması entryInvoiceLineDays; form, asistanın kartı ve kasa ucu onu çağırır, pencereyi kimse kendi kurmaz", () => {
  const cagiran = (ad: string) =>
    (readdirSync("src", { recursive: true }) as string[])
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => join("src", f))
      .filter((f) => new RegExp(`\\b${ad}\\(`).test(readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")))
      .sort();
  assert.deepEqual(cagiran("invoiceLineDays"), ["src/server/stok-girisi-denetim.ts"]);
  assert.deepEqual(cagiran("entryInvoiceLineDays"), ["src/app/panel/sayim/mal-girisi/page.tsx", "src/server/asilpos/stok-girisi.ts", "src/server/assistant-ops/preview.ts", "src/server/stok-girisi-denetim.ts"]);
  // Kasa ucu onu süreli işlemde çağırır; varsayılan okuma odur (testler yerine kendi okumasını verir)
  assert.match(readFileSync("src/server/asilpos/stok-girisi.ts", "utf8"), /faturaGunleri = sureliFaturaGunleri/);
});
