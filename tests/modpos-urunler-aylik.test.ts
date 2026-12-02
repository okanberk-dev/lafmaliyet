// AsilPOS'un ModPOS dönemi ucunun ay ay ürün listeleri, saf taraf (docs/ASILPOS.md › ModPOS dönemi › Ay ay ürün
// listeleri: `urunlerAylik`). Sahibin derdi (30 Kasım 2026): Uzaktan › Raporlar › Ürünler'de Tuzla için "Bu ay" ya da
// "Geçen ay" seçilince ModPOS ürünleri görünmüyordu: uç ürünleri tek dönem bloğu (`urunler`) veriyordu, kasa bloğu
// yalnız seçilen aralık bloğun tamamını kapsayınca gösteriyordu. Ay ay listeler Satışlar'daki ay satırlarıdır; dönem
// bloğu (`urunler`) aynen kalır (eski kasalar okuyor). Veritabanından okuma ve şube ayrımı
// tests/asilpos-modpos-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/modpos-urunler-aylik.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MODPOS_PRODUCTS_MAX,
  MODPOS_PRODUCTS_REST,
  modposProducts,
  modposProductsMonthly,
  modposWindow,
  type ModposListLine,
  type ModposProductRow,
} from "../src/lib/asilpos/modpos-gunler";
import { addDays } from "../src/lib/reminders";

/** Tuzla 29 Kasım 2026'da AsilPOS'a geçti; ModPOS dönemi 9 Temmuz – 28 Kasım */
const TUZLA_SWITCH = "2026-11-29";
const TUZLA_FIRST = "2026-07-09";

const sumK = (xs: number[]) => xs.reduce((a, v) => a + Math.round(v * 100), 0);

const line = (month: string, posName: string, qty: number, revenue: number, productName: string | null = null, productSize: string | null = null): ModposListLine => ({
  month,
  posName,
  qty,
  revenue,
  productName,
  productSize,
});

/** [from, to] iki uç dahil, gün gün */
function daysBetween(from: string, to: string): { date: string }[] {
  const out: { date: string }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ date: d });
  return out;
}

/** Satışlar'daki ayın satırları, ucun kuralıyla bağımsız toplanmış (eksi satırsız, 500'ün altında): (ad, boy) → adet, tutar */
function expectedRows(lines: readonly ModposListLine[], month: string): ModposProductRow[] {
  const m = new Map<string, ModposProductRow>();
  for (const l of lines.filter((x) => x.month === month)) {
    const ad = l.productName ?? l.posName;
    const boy = l.productName && (l.productSize === "M" || l.productSize === "L") ? l.productSize : null;
    const k = `${ad}|${boy}`;
    const r = m.get(k) ?? { ad, boy, adet: 0, tutar: 0 };
    r.adet += l.qty;
    r.tutar = Math.round((r.tutar + l.revenue) * 100) / 100;
    m.set(k, r);
  }
  return [...m.values()].sort((a, b) => `${a.ad}|${a.boy}`.localeCompare(`${b.ad}|${b.boy}`));
}
const byName = (rows: readonly ModposProductRow[]) => [...rows].sort((a, b) => `${a.ad}|${a.boy}`.localeCompare(`${b.ad}|${b.boy}`));

/** Tuzla'nın Tem–Kas listeleri: her ayın kendi ürünleri ve iki ayda ortak ürün (bağlı Latte M / L) */
const TUZLA_LINES: ModposListLine[] = [
  line("2026-07", "ICED AMERICANO", 40, 4_800),
  line("2026-07", "LATTE M", 30, 3_600, "Latte", "M"),
  line("2026-07", "LATTE MEDIUM", 5, 600, "Latte", "M"),
  line("2026-08", "LATTE M", 90, 10_800, "Latte", "M"),
  line("2026-08", "LATTE L", 20, 2_800, "Latte", "L"),
  line("2026-08", "TIRAMISU", 15, 2_250.5, "Tiramisu", "Tek"),
  line("2026-09", "AFFOGATO", 60, 9_000),
  line("2026-10", "AFFOGATO", 70, 10_500),
  line("2026-10", "COOKIE", 12, 600),
  line("2026-11", "AFFOGATO", 55, 8_250),
  line("2026-11", "LATTE M", 80, 9_600, "Latte", "M"),
];

test("ay ay: Tuzla Tem–Kas her ay ayrı blok; satırlar Satışlar'daki o ayın satırları (ad, boy, adet, tutar); from/to/tam ayın eski kasa günleriyle", () => {
  const window = modposWindow(TUZLA_SWITCH);
  const days = daysBetween(TUZLA_FIRST, addDays(TUZLA_SWITCH, -1));
  const coverage = { "2026-11": "2026-11-28" };
  const aylik = modposProductsMonthly({ lines: TUZLA_LINES, coverage, window, days });
  assert.deepEqual(
    aylik.map((m) => [m.ay, m.from, m.to, m.tam]),
    [
      ["2026-07", "2026-07-09", "2026-07-31", true],
      ["2026-08", "2026-08-01", "2026-08-31", true],
      ["2026-09", "2026-09-01", "2026-09-30", true],
      ["2026-10", "2026-10-01", "2026-10-31", true],
      ["2026-11", "2026-11-01", "2026-11-28", true],
    ],
    "beş ay; Temmuz ilk eski kasa gününden (9 Temmuz), Kasım listenin son gününe (28 Kasım) kadar",
  );
  for (const m of aylik) {
    assert.deepEqual(Object.keys(m), ["ay", "from", "to", "tam", "rows"], m.ay);
    for (const r of m.rows) assert.deepEqual(Object.keys(r), ["ad", "boy", "adet", "tutar"], `${m.ay}: satır biçimi urunler.rows ile aynı`);
    assert.deepEqual(byName(m.rows), expectedRows(TUZLA_LINES, m.ay), `${m.ay}: Satışlar'daki ayın satırları`);
    // Tutara göre sıralı (dönem bloğu gibi)
    assert.deepEqual(
      m.rows.map((r) => r.tutar),
      [...m.rows.map((r) => r.tutar)].sort((a, b) => b - a),
      m.ay,
    );
  }
  // Bağlı ürün adı ve boyu (Latte M iki satırı birleşir), tek boy null
  assert.deepEqual(aylik[0].rows.find((r) => r.ad === "Latte"), { ad: "Latte", boy: "M", adet: 35, tutar: 4_200 });
  assert.deepEqual(aylik[1].rows.find((r) => r.ad === "Tiramisu"), { ad: "Tiramisu", boy: null, adet: 15, tutar: 2_250.5 });

  // Ay blokları toplanınca dönem bloğu (aylar kesintisiz): kasa "kısmi" aralıkta ay bloklarını toplayabilir
  const urunler = modposProducts({ lines: TUZLA_LINES, coverage, window, days })!;
  assert.deepEqual([urunler.from, urunler.to], ["2026-07-09", "2026-11-28"]);
  assert.equal(sumK(aylik.flatMap((m) => m.rows.map((r) => r.tutar))), sumK(urunler.rows.map((r) => r.tutar)));
  assert.equal(
    aylik.flatMap((m) => m.rows).reduce((a, r) => a + r.adet, 0),
    urunler.rows.reduce((a, r) => a + r.adet, 0),
  );
});

test("ay ay, geçiş ayı: liste son günü yoksa (ayın tamamı) ya da geçiş gününü aşıyorsa to geçiş gününden önceki gün; liste ay içinde bir güne kadarsa to o gün, sonrası eski kasa günüyse tam değil", () => {
  // Marina: 22 Kasım'da geçti, 13–21 Kasım ModPOS
  const window = modposWindow("2026-11-22");
  const days = daysBetween("2026-11-13", "2026-11-21");
  const kasim = [line("2026-11", "LATTE", 8, 950)];
  const [tamAy] = modposProductsMonthly({ lines: kasim, coverage: {}, window, days });
  assert.deepEqual([tamAy.ay, tamAy.from, tamAy.to, tamAy.tam], ["2026-11", "2026-11-13", "2026-11-21", true], "kapsam yok: ayın sonu değil, geçişten önceki gün");
  const [asan] = modposProductsMonthly({ lines: kasim, coverage: { "2026-11": "2026-11-27" }, window, days });
  assert.equal(asan.to, "2026-11-21", "kapsam geçiş gününü aşsa da geçişten önceki gün");
  assert.ok(asan.to < "2026-11-22");

  // Tuzla: Kasım listesi 20 Kasım'a kadar yüklendi, ModPOS günleri 28 Kasım'a kadar: blok 1–20, tam değil
  const tw = modposWindow(TUZLA_SWITCH);
  const tdays = daysBetween(TUZLA_FIRST, "2026-11-28");
  const aylik = modposProductsMonthly({ lines: TUZLA_LINES, coverage: { "2026-11": "2026-11-20" }, window: tw, days: tdays });
  const kas = aylik.find((m) => m.ay === "2026-11")!;
  assert.deepEqual([kas.from, kas.to, kas.tam], ["2026-11-01", "2026-11-20", false]);
  assert.ok(aylik.filter((m) => m.ay !== "2026-11").every((m) => m.tam), "öbür aylar tam");
  // Ayın ModPOS günü yoksa from ayın 1'i (gün yokken tam: dışarıda gün yok)
  const [gunsuz] = modposProductsMonthly({ lines: kasim, coverage: {}, window, days: [] });
  assert.deepEqual([gunsuz.from, gunsuz.to, gunsuz.tam], ["2026-11-01", "2026-11-21", true]);
  // Ay ortasında ModPOS günü olmayan boşluk tam'ı bozmaz; ayın ilk ModPOS günü kapsamdan sonraysa from ayın 1'i, tam değil
  const [gec] = modposProductsMonthly({ lines: kasim, coverage: { "2026-11": "2026-11-10" }, window, days });
  assert.deepEqual([gec.from, gec.to, gec.tam], ["2026-11-01", "2026-11-10", false]);
});

test("ay ay: listesi olmayan ay gelmez, boşluklu aylar da ayrı ayrı gelir (dönem bloğu yalnız son kesintisiz kısım); pencere dışı ay, boş ve eksi toplamlı ay gelmez", () => {
  const window = modposWindow(TUZLA_SWITCH);
  const lines = [
    line("2025-10", "PENCERE DIŞI", 1, 100),
    line("2026-07", "TEMMUZ", 3, 300),
    // Ağustos listesi yok
    line("2026-09", "EYLÜL", 2, 200),
    line("2026-10", "BOŞ", 0, 0),
    line("2026-11", "KASIM", 1, 100),
    line("2026-11", "KASIM IADE", -2, -200),
  ];
  const aylik = modposProductsMonthly({ lines, coverage: {}, window, days: [] });
  assert.deepEqual(
    aylik.map((m) => m.ay),
    ["2026-07", "2026-09"],
    "Ağustos (liste yok), Ekim (boş), Kasım (toplam eksi) ve pencerenin başından önce başlayan ay yok",
  );
  // Dönem bloğu değişmedi: son listeli ay Kasım (toplamı eksi: null); ay ay listeler ondan bağımsız
  assert.equal(modposProducts({ lines, coverage: {}, window, days: [] }), null);
  assert.deepEqual(modposProductsMonthly({ lines: [], coverage: {}, window, days: [] }), []);
});

test("ay ay: eksi satır ve satır sınırı dönem bloğunun kuralıyla, ay başına (en çok 500 satır; toplam değişmez); yanıt boyutu ölçülür", () => {
  const window = modposWindow(TUZLA_SWITCH);
  // Bağlanmamış iade: en küçük satırla "Diğer ürünler ve iadeler"
  const [ekim] = modposProductsMonthly({ lines: [line("2026-10", "LATTE", 5, 500), line("2026-10", "COOKIE", 2, 50), line("2026-10", "IADE", -1, -20)], coverage: {}, window, days: [] });
  assert.deepEqual(ekim.rows, [
    { ad: "LATTE", boy: null, adet: 5, tutar: 500 },
    { ad: "Diğer ürünler ve iadeler", boy: null, adet: 1, tutar: 30 },
  ]);
  for (const r of ekim.rows) assert.ok(r.adet >= 0 && r.tutar >= 0, r.ad);

  // En kötü durum: pencerenin bütün ayları (geçişten önceki 400 gün: en çok 14 ay), her ay sınırın üstünde uzun adlı satır
  const months = [...new Set(daysBetween(window.from, window.to).map((d) => d.date.slice(0, 7)))].filter((m) => `${m}-01` >= window.from);
  assert.ok(months.length <= 14, `${months.length} ay`);
  const name = (i: number) => `ÇOK UZUN ADLI ÜRÜN ŞİŞE/BARDAK BOY ${String(i).padStart(4, "0")}`;
  const lines = months.flatMap((m) => Array.from({ length: MODPOS_PRODUCTS_MAX + 100 }, (_, i) => line(m, name(i), 123, 98_765.25 - i)));
  const aylik = modposProductsMonthly({ lines, coverage: {}, window, days: [] });
  assert.equal(aylik.length, months.length);
  for (const m of aylik) {
    assert.equal(m.rows.length, MODPOS_PRODUCTS_MAX, `${m.ay}: en çok 500 satır`);
    assert.equal(m.rows.at(-1)!.ad, MODPOS_PRODUCTS_REST);
    assert.equal(
      sumK(m.rows.map((r) => r.tutar)),
      sumK(lines.filter((l) => l.month === m.ay).map((l) => l.revenue)),
      `${m.ay}: toplam değişmez`,
    );
  }
  // Ölçüm: en kötü durumda alanın boyutu (UTF-8). Gerçek listeler (ayda birkaç yüz satır, kısa adlar) bunun çok altında
  const bytes = Buffer.byteLength(JSON.stringify(aylik), "utf8");
  assert.ok(bytes < 1_000_000, `urunlerAylik en kötü durumda ${bytes} bayt`);
  // Gerçekçi: 5 ay × 150 satır
  const real = modposProductsMonthly({
    lines: months.slice(-5).flatMap((m) => Array.from({ length: 150 }, (_, i) => line(m, `Ürün adı ${i}`, 10 + i, 1_000 + i * 12.5))),
    coverage: {},
    window,
    days: [],
  });
  assert.ok(Buffer.byteLength(JSON.stringify(real), "utf8") < 60_000, `${Buffer.byteLength(JSON.stringify(real), "utf8")} bayt`);
});
