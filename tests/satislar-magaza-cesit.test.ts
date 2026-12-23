// Yurt dışı mağazasının Satışlar'ı: ayın satırları perakende ürün kimliğine göre toplanır (çeşit nitelikleriyle), kimliksiz
// kalan "bağsız" bölümünde; geçiş günü boşken elle satır yerine boş durum; metinler şubenin dilinde.
// Kasa satır adını "ad" (eski) ya da "ad · nitelikler" (yeni) gönderir: ikisi aynı kimlikle tek satırdır.
// Veritabanındaki karşılığı tests/satislar-magaza-urunu-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/satislar-magaza-cesit.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { magazaSatisDurumu, magazaSatisGruplari, type SatisUrunu } from "../src/lib/perakende/satis-gruplari";
import { elleSatirNotu, magazaSatisMetinleri } from "../src/lib/perakende/satislar-metin";
import { asilposSalesCountFrom } from "../src/lib/asilpos/sales";
import { magazaKapsami } from "../src/lib/sales-coverage";
import type { SalesLine } from "../src/lib/calc/types";

// Tablo istemci bileşenidir; satırı silen sunucu eylemi (veritabanı) burada çağrılmaz
const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
stub("server-only", {});
stub("../src/server/actions/sales.ts", { deleteLine: async () => undefined });
let MagazaSatisTablosu: typeof import("../src/app/panel/satislar/magaza-satis-tablosu").MagazaSatisTablosu;
before(async () => {
  ({ MagazaSatisTablosu } = await import("../src/app/panel/satislar/magaza-satis-tablosu"));
});

const M = "2026-12";
let sira = 0;
const satir = (posName: string, qty: number, revenue: number, ek: Partial<SalesLine> = {}): SalesLine => ({
  id: -++sira,
  month: M,
  posName,
  qty,
  revenue,
  productId: null,
  isService: false,
  note: null,
  asilpos: { days: 1 },
  ...ek,
});
const urun = (id: number, ad: string, renk?: string, sku: string | null = null): [number, SatisUrunu] => [
  id,
  { ad, sku, nitelikler: renk ? [{ name: "Colour", value: renk }, { name: "Size", value: "24 cm" }] : [] },
];
const KATALOG = new Map([urun(11, "Deneme Tabak", "Mavi", "DT-1"), urun(12, "Deneme Tabak", "Krem", "DT-2"), urun(13, "Deneme Bardak")]);
const bag = (id: number, qty: number, revenue: number) => ({ id, qty, revenue });

test("aynı temel adlı iki çeşit iki satır, nitelikleriyle; kimliksiz eski birleşik satır bağsız", () => {
  const g = magazaSatisGruplari(
    [
      satir("Deneme Tabak · Mavi · 24 cm", 2, 1_000, { perakendeBaglari: [bag(11, 2, 1_000)] }),
      satir("Deneme Tabak · Krem · 24 cm", 3, 1_500, { perakendeBaglari: [bag(12, 3, 1_500)] }),
      satir("Deneme Tabak", 4, 2_000),
    ],
    KATALOG,
  );
  assert.deepEqual(g.cesitler, [
    { id: 12, ad: "Deneme Tabak", nitelik: "Krem · 24 cm", sku: "DT-2", qty: 3, revenue: 1_500 },
    { id: 11, ad: "Deneme Tabak", nitelik: "Mavi · 24 cm", sku: "DT-1", qty: 2, revenue: 1_000 },
  ]);
  assert.deepEqual(
    g.bagsiz.map((b) => [b.ad, b.qty, b.revenue, b.elle]),
    [["Deneme Tabak", 4, 2_000, false]],
  );
});

test("eski ad ve yeni ad aynı kimlikle tek satır; aynı adda iki kimlik iki satır", () => {
  const g = magazaSatisGruplari(
    [
      // Güncellemeden önceki günler: iki çeşit aynı adla, ama günleri ayrı (kimlik duruyor)
      satir("Deneme Tabak", 3, 1_500, { perakendeBaglari: [bag(11, 1, 500), bag(12, 2, 1_000)] }),
      satir("Deneme Tabak · Mavi · 24 cm", 2, 1_000, { perakendeBaglari: [bag(11, 2, 1_000)] }),
      // Aynı ad ve nitelikli çeşitte kasanın eklediği stok kodu
      satir("Deneme Tabak · Krem · 24 cm [DT-2]", 1, 500, { perakendeBaglari: [bag(12, 1, 500)] }),
    ],
    KATALOG,
  );
  assert.deepEqual(
    g.cesitler.map((c) => [c.id, c.qty, c.revenue]),
    [
      [11, 3, 1_500],
      [12, 3, 1_500],
    ],
  );
  assert.deepEqual(g.bagsiz, []);
});

test("karışık satır: bağlı günleri çeşitte, kalanı bağsız; iki bölümün toplamı ayın toplamı", () => {
  const satirlar = [
    satir("Deneme Bardak", 5, 1_250.1, { perakendeBaglari: [bag(13, 3, 750.06)] }),
    satir("Deneme Bez", 1.25, 100, { perakendeBaglari: [bag(13, 1.1, 88)] }),
    satir("Teslimat", 1, 300, { isService: true }),
  ];
  const g = magazaSatisGruplari(satirlar, KATALOG);
  assert.deepEqual(g.cesitler.map((c) => [c.ad, c.nitelik, c.qty, c.revenue]), [["Deneme Bardak", "", 4.1, 838.06]]);
  assert.deepEqual(
    g.bagsiz.map((b) => [b.ad, b.qty, b.revenue]),
    [
      ["Deneme Bardak", 2, 500.04],
      ["Teslimat", 1, 300],
      ["Deneme Bez", 0.15, 12],
    ],
  );
  const topla = (l: readonly { revenue: number }[]) => Math.round(l.reduce((a, x) => a + x.revenue * 100, 0));
  assert.equal(topla(g.cesitler) + topla(g.bagsiz), topla(satirlar));
});

test("katalogda bulunmayan kimlik bağsızda, kasanın adıyla; elle girilmiş satır silinebilsin diye kimliğiyle", () => {
  const g = magazaSatisGruplari([satir("Deneme Kase", 1, 200, { perakendeBaglari: [bag(99, 1, 200)] }), satir("Elle Satır", 2, 400, { id: 7, asilpos: undefined, note: "not" })], KATALOG);
  assert.deepEqual(g.cesitler, []);
  assert.deepEqual(
    g.bagsiz.map((b) => [b.id, b.ad, b.elle, b.not]),
    [
      [7, "Elle Satır", true, "not"],
      [g.bagsiz[1].id, "Deneme Kase", false, null],
    ],
  );
});

test("ayın durumu geçiş gününden: boşsa kurulum bekler, ay geçişten önceyse sayılmaz, sonrası sayılır", () => {
  assert.equal(magazaSatisDurumu(M, null), "gecis-yok");
  assert.equal(magazaSatisDurumu("2026-11", "2026-12-15"), "once");
  assert.equal(magazaSatisDurumu(M, "2026-12-15"), "sayilir");
  assert.equal(magazaSatisDurumu("2027-01", "2026-12-15"), "sayilir");
});

test("elle satırın notu ayın durumuna göre: silme ve iki kez sayılma yalnız geçiş ayında", () => {
  const GUN = "15 Aralık 2026";
  for (const dil of ["tr", "en"]) {
    const m = magazaSatisMetinleri(dil);
    const sil = /silin\.|\bdelete (a|only|that)\b/i;
    const ikiKez = /iki kez|twice/;
    // Geçiş günü yok, ay geçişten önce: satırlar ayın tek kaynağı, silinen geri yazılamaz
    for (const durum of ["gecis-yok", "once"] as const) {
      const n = elleSatirNotu(m, durum, durum === "once" ? GUN : null);
      assert.equal(n.tone, "neutral", durum);
      assert.match(n.text, /yalnız bu satırlardan|only from these lines/, durum);
      assert.match(n.text, /yeniden yazılamaz|cannot be typed in again/, durum);
      assert.doesNotMatch(n.text, sil, durum);
      assert.doesNotMatch(n.text, ikiKez, durum);
      assert.equal(n.text.includes(m.onceAciklama(GUN)), durum === "once", "geçiş günü yalnız ondan önceki ayda söylenir");
    }
    // Geçiş ayı: iki kaynak da sayılır, yalnız geçişten sonraki satış iki kez sayılabilir
    const n = elleSatirNotu(m, "sayilir", GUN);
    assert.equal(n.tone, "warn");
    assert.match(n.text, ikiKez);
    assert.match(n.text, sil);
    assert.ok(n.text.includes(GUN));
    assert.match(m.silAciklama("Ada"), /yeniden yazılamaz|cannot be typed in again/, "silme penceresi geri dönüşü olmadığını söyler");
  }
});

test("mağazanın elle satırları geçiş ayında geçiş gününden önceki güne kadar: kasanın günleri kayda bakılmadan geçiş gününden sayılır", () => {
  const satirlari = [{ month: M, branchId: "magaza" }];
  const ilk = (kapsam: Record<string, string>) => asilposSalesCountFrom("2026-12-15", satirlari, magazaKapsami(kapsam, "2026-12-15"), "magaza");
  assert.equal(ilk({}), "2026-12-15", "satırlar geçiş gününden önce yazılmış: kayıt yok");
  assert.equal(ilk({ [M]: "2026-12-19" }), "2026-12-15", "geçiş günü sonradan öne alınmış");
  assert.deepEqual(magazaKapsami({ "2026-11": "2026-11-20" }, "2026-12-15"), { "2026-11": "2026-11-20", [M]: "2026-12-14" }, "öteki aylar aynı");
  // Geçiş günü yokken ve ayın 1'indeyken (liste o ay sayılmaz) kapsam değişmez
  const kapsam = { [M]: "2026-12-19" };
  assert.equal(magazaKapsami(kapsam, null), kapsam);
  assert.equal(magazaKapsami(kapsam, "2026-12-01"), kapsam);
});

test("metin: iki dil aynı anahtarlarla; İngilizcede Türkçe harf yok; satırların AsilPOS'tan geldiğini söyler, uymayan cümleler yok", () => {
  const tr = magazaSatisMetinleri("tr");
  const en = magazaSatisMetinleri("en");
  assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort());
  assert.equal(magazaSatisMetinleri("sw"), tr, "tanınmayan dil Türkçe");
  const duz = (v: unknown): string[] => (typeof v === "string" ? [v] : typeof v === "function" ? [String((v as (...a: unknown[]) => unknown)(3, "Ada"))] : []);
  const hepsi = (m: typeof tr) => Object.values(m).flatMap(duz);
  for (const x of hepsi(en)) assert.doesNotMatch(x, /[çğışöüÇĞİŞÖÜ]/, x);
  for (const m of [tr, en]) {
    assert.match(m.aciklama, /AsilPOS/);
    assert.match(m.gecisYok, /geçiş günü|switch-over day/);
    for (const b of [m.baslik, m.gecisYok, m.once, m.satirYok, m.bagsizBaslik]) assert.doesNotMatch(b, /\.$/, b);
    for (const x of hepsi(m)) assert.doesNotMatch(x, /elle girilir|Türk lirası|Turkish lira|reçete|recipe|Satır ekle\b|Add line/i, x);
  }
  assert.equal(en.bagsizSayisi(1), "1 line");
  assert.equal(en.bagsizSayisi(2), "2 lines");
  assert.deepEqual([1, -1, 0, 2, 1.5].map(en.adet), ["item", "item", "items", "items", "items"]);
  assert.deepEqual([1, 2].map(tr.adet), ["adet", "adet"]);
});

test("telefon listesi: bir kez satılan üründe ve toplamda sayının adı tekil; Türkçesi aynı", () => {
  const liste = (qty: number, dil: "tr" | "en", yerel: string) =>
    renderToStaticMarkup(
      createElement(MagazaSatisTablosu, {
        cesitler: [{ id: 11, ad: "Deneme Tabak", nitelik: "", sku: null, qty, revenue: qty * 1_000 }],
        bagsiz: [],
        toplam: { qty, revenue: qty * 1_000 },
        dil,
        yerel,
        currency: "KES",
      }),
    ).replace(/<[^>]+>/g, "|");
  const say = (metin: string, aranan: RegExp) => (metin.match(aranan) ?? []).length;
  const bir = liste(1, "en", "en-KE");
  assert.equal(say(bir, /\b1 item\b/g), 2, "satır ve ay toplamı");
  assert.doesNotMatch(bir, /\b1 items\b/);
  assert.equal(say(liste(2, "en", "en-KE"), /\b2 items\b/g), 2);
  assert.equal(say(liste(1, "tr", "tr-TR"), /\b1 adet\b/g), 2);
});
