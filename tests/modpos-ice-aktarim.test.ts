// ModPOS geçmişini içe aktarma, saf kurallar (src/lib/asilpos/modpos-ice-aktarim.ts; docs/ASILPOS.md › ModPOS geçmişini
// içe aktarma): Tuzla'nın 9 Temmuz – 28 Kasım 2026 ModPOS günleri ModPOS Patron'dan çıkarılıp panele yüklenir. Dosyanın
// okunuşu (biçim, ciro = ödemeler, ödenmez + ikram tek tutar, bilinmeyen indirim null, KDV satırları), şube denetimi ve
// önizlemenin sınıfları (yeni, önceki içe aktarmanın yerine, raporlu, föylü, geçiş günü ve sonrası, 400 günden eski).
// Çalıştırma: npx tsx --test tests/modpos-ice-aktarim.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { modposDay } from "../src/lib/asilpos/modpos-gunler";
import { matchModposProduct, MODPOS_IMPORT_MAX, parseModposImport, previewModposImport, type ModposImportDay } from "../src/lib/asilpos/modpos-ice-aktarim";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

/** Sözleşmenin gün biçimi (gunler.json'ın bir günü) */
const gun = (date: string, o: Record<string, unknown> = {}) => ({
  date,
  ciro: 1_150,
  kart: 1_000,
  nakit: 100,
  yemek: 50,
  online: 0,
  diger: 0,
  indirim: 25.5,
  odenmez: 270,
  ikram: 30,
  fis: 7,
  zNo: "2026-001",
  kdv: [{ rate: 10, base: 1_045.45, vat: 104.55 }],
  yemekKirilim: { MULTINET: 50 },
  ...o,
});
const file = (days: unknown[], extra: Record<string, unknown> = {}) => JSON.stringify({ sube: "tuzla", ...extra, days });

test("dosya: günler sıralı, alanlar panelin adlarıyla; ödenmez + ikram tek tutar, KDV {rate,total,vat}", () => {
  const r = parseModposImport(file([gun("2026-07-10"), gun("2026-07-09", { indirim: null, kdv: undefined, zNo: "  ", fis: undefined })]));
  assert.ok(r.ok, "okunur");
  assert.equal(r.sube, "tuzla");
  assert.deepEqual(
    r.days.map((d) => d.date),
    ["2026-07-09", "2026-07-10"],
  );
  assert.deepEqual(r.days[1], {
    date: "2026-07-10",
    zNo: "2026-001",
    receipts: 7,
    cash: 100,
    card: 1_000,
    mealCard: 50,
    online: 0,
    other: 0,
    discounts: 25.5,
    offRevenue: 300,
    vat: [{ rate: 10, total: 1_150, vat: 104.55 }],
  });
  // Bilinmeyen indirim null (0 değil), boş Z no ve fiş null, döküm yoksa null
  assert.deepEqual([r.days[0].discounts, r.days[0].zNo, r.days[0].receipts, r.days[0].vat], [null, null, null, null]);
});

test("dosya: uçtaki gün biçimine aynen döner (kaynak ice_aktarim, indirim bilinir, KDV dökümü ciroyu tutuyor)", () => {
  const r = parseModposImport(file([gun("2026-07-10")]));
  assert.ok(r.ok, "okunur");
  const day = modposDay({ kaynak: "ice_aktarim", ...r.days[0] });
  assert.deepEqual(day, {
    date: "2026-07-10",
    ciro: 1_150,
    kart: 1_000,
    nakit: 100,
    yemek: 50,
    online: 0,
    diger: 0,
    indirim: 25.5,
    odenmez: 300,
    ikram: 0,
    fis: 7,
    zNo: "2026-001",
    kdv: [{ rate: 10, base: 1_045.45, vat: 104.55 }],
    kaynak: "ice_aktarim",
  });
});

test("dosya: bozuk olan reddedilir, ilk hatanın günü ve alanıyla", () => {
  const bad = (text: string) => {
    const r = parseModposImport(text);
    assert.equal(r.ok, false, text.slice(0, 80));
    return r.ok ? "" : r.error;
  };
  assert.match(bad("{"), /JSON değil/);
  assert.match(bad(JSON.stringify({ days: [] })), /gün de ürün listesi de yok/);
  assert.match(bad(file([gun("2026-02-30")])), /Geçersiz tarih/);
  assert.match(bad(file([gun("2026-07-09", { kart: -1, ciro: -1 + 150 })])), /^2026-07-09: kart · Tutar eksi olamaz$/);
  assert.match(bad(file([gun("2026-07-09", { ciro: 1_150.01 })])), /^2026-07-09: ciro \(1150\.01\) ödemelerin toplamını \(1150\) tutmuyor$/);
  assert.match(bad(file([gun("2026-07-09"), gun("2026-07-09")])), /aynı gün iki kez/);
  assert.match(bad(file([gun("2026-07-09", { fis: 1.5 })])), /fis · Fiş sayısı tam sayı/);
  assert.match(bad(file([gun("2026-07-09", { zNo: "x".repeat(41) })])), /Z no en çok 40/);
  const many = Array.from({ length: MODPOS_IMPORT_MAX + 1 }, (_, i) => gun(`2025-${String((i % 12) + 1).padStart(2, "0")}-01`));
  assert.match(bad(file(many)), /en çok 500 gün/);
  // ciro verilmeyebilir: ödemelerin toplamı
  const r = parseModposImport(file([gun("2026-07-09", { ciro: undefined })]));
  assert.ok(r.ok, "cirosuz gün okunur");
});

test("önizleme: her gün tek sınıfta; geçiş günü ve sonrası ile 400 günden eski yazılmaz; kasaya gidenlerin toplamı", () => {
  const day = (date: string, card = 100): ModposImportDay => ({
    date,
    zNo: null,
    receipts: 1,
    cash: 0,
    card,
    mealCard: 0,
    online: 0,
    other: 0,
    discounts: 5,
    offRevenue: 10,
    vat: null,
  });
  const days = ["2025-10-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30"].map((d) => day(d));
  const p = previewModposImport(days, "2026-11-29", {
    reports: new Set(["2026-11-25"]),
    sheets: new Set(["2026-11-25", "2026-11-26"]),
    imported: new Set(["2026-11-26", "2026-11-27"]),
  });
  assert.deepEqual(p.counts, { yeni: 1, guncel: 1, rapor: 1, foy: 1, gecis: 2, eski: 1 });
  assert.deepEqual(
    p.write.map((d) => d.date),
    ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28"],
    "raporlu ve föylü gün de saklanır; uçta içe aktarılan esas (MP5), Kasa raporu'nda rapor > föy > içe aktarılan",
  );
  assert.deepEqual([p.from, p.to], ["2026-11-25", "2026-11-28"]);
  // Kasaya gidenler: yazılan her gün (MP5: raporlu ve föylü günde de içe aktarılan gider), 25–28 Kasım
  assert.deepEqual([p.ciro, p.odenmez, p.indirim], [400, 40, 20]);
  assert.deepEqual(p.samples.gecis, ["2026-11-29", "2026-11-30"]);
  // Geçiş günü yoksa pencere yok: hepsi yazılır (uç geçiş günü girilene kadar okumaz)
  const none = previewModposImport(days, null, { reports: new Set(), sheets: new Set(), imported: new Set() });
  assert.equal(none.counts.yeni, 7);
  assert.equal(none.write.length, 7);
});

test("tel: yükleyici Kasa raporu'nun sırasıyla verir, uç içe aktarılanı öne alır (MP5); eylem önizlemenin parmak izini ister, yönetici ister, işlem geçmişine yazar", () => {
  const loader = read("src/server/asilpos/modpos-gunler.ts");
  const order = ["...reports.map(", "...sheets.flatMap(", "...imported.map("].map((x) => loader.indexOf(x));
  assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], "yükleyici: rapor > föy > içe aktarılan");
  assert.match(loader, /modposDays\(modposKaynakSirasi\(inputs, MODPOS_UC_SIRASI\), window\)/, "uç: içe aktarılan esas");
  assert.match(loader, /\{ kaynak: "ice_aktarim", \.\.\.d \}/);
  const action = read("src/server/actions/modpos-gecmis.ts");
  assert.equal(action.match(/await requireAdmin\(\)/g)?.length, 3, "üç eylemin üçü de yönetici ister");
  assert.match(action, /if \(expected !== plan\.fingerprint\) throw new UserError/);
  assert.match(action, /"Eski kasa geçmişi içe aktarıldı"/);
  assert.match(action, /"Eski kasa içe aktarması geri alındı"/);
  // Kasa raporu ve föy tablosuna yazılmaz
  const server = read("src/server/asilpos/modpos-gecmis.ts");
  assert.doesNotMatch(server, /\.(insert|update|delete)\(s\.(cashReports|modposCashSheets)\)/);
  // ModPOS API kartı kaldırıldı (docs/planlar/modpos-kaldirma.md); geçmiş kartı kalır
  assert.match(read("src/app/panel/ayarlar/page.tsx"), /<AsilposCard[\s\S]*?\/>\s*<ModposHistoryCard branches=\{branches\} \/>/);
  assert.doesNotMatch(read("src/app/panel/ayarlar/page.tsx"), /<ModposCard\b/);
});

test("ürün listesi: ay ay, Satışlar adı posAd ya da ad + boy; boş satır düşer; bozuk ay ve satır reddedilir", () => {
  const r = parseModposImport(
    JSON.stringify({
      sube: "tuzla",
      urunler: {
        "2026-11": {
          to: "2026-11-28",
          satirlar: [
            { ad: "LATTE", boy: "M", adet: 189, tutar: 41_355.09 },
            { ad: "LATTE", boy: "L", adet: 65, tutar: 15_644.91, posAd: "LATTE  LARGE" },
            { ad: "ICED AMERICANO", boy: "M", adet: 99, tutar: 16_335, posAd: "ICED AMERICANO MEDİUM" },
            { ad: "SU (CAM)", boy: null, adet: 152, tutar: 9_120 },
            { ad: "BOŞ", adet: 0, tutar: 0 },
          ],
        },
        "2026-07": { satirlar: [{ ad: "TEA", adet: 1, tutar: 80 }] },
      },
    }),
  );
  assert.ok(r.ok, r.ok ? "" : r.error);
  assert.deepEqual(r.days, []);
  assert.deepEqual(
    r.months.map((m) => [m.month, m.through, m.lines.length]),
    [
      ["2026-07", null, 1],
      ["2026-11", "2026-11-28", 4],
    ],
  );
  assert.deepEqual(
    r.months[1].lines.map((l) => [l.posName, l.ad, l.boy, l.qty, l.revenue]),
    [
      ["LATTE MEDIUM", "LATTE", "M", 189, 41_355.09],
      ["LATTE LARGE", "LATTE", "L", 65, 15_644.91],
      ["ICED AMERICANO MEDİUM", "ICED AMERICANO", "M", 99, 16_335],
      ["SU (CAM)", "SU (CAM)", null, 152, 9_120],
    ],
  );
  const bad = (urunler: unknown) => {
    const x = parseModposImport(JSON.stringify({ urunler }));
    return x.ok ? "" : x.error;
  };
  assert.match(bad({ "2026-13": { satirlar: [] } }), /ayı geçersiz/);
  assert.match(bad({ "2026-11": { to: "2026-10-31", satirlar: [{ ad: "A", adet: 1, tutar: 1 }] } }), /ayın içinde değil/);
  assert.match(bad({ "2026-11": { satirlar: [{ ad: "", adet: 1, tutar: 1 }] } }), /^2026-11 1\. ürün: ad · Ürün adı boş$/);
  assert.match(bad({ "2026-11": { satirlar: [{ ad: "A", boy: "XL", adet: 1, tutar: 1 }] } }), /boy/);
});

test("ürün eşleme: önce POS adı hafızası (ürün ya da hizmet), sonra ad ve boyla tek ürün; birden çok aday ya da yoksa öneri", () => {
  const products = [
    { id: 1, name: "Latte", size: "M" as const },
    { id: 2, name: "Latte", size: "L" as const },
    { id: 3, name: "Su (Cam)", size: "Tek" as const },
    { id: 4, name: "Iced Americano", size: "M" as const },
    { id: 5, name: "Iced Americano", size: "L" as const },
    { id: 6, name: "Çay", size: "Tek" as const },
    { id: 7, name: "Çay", size: "M" as const },
  ];
  const memory = (posName: string) =>
    ({ "KARAOKE TOPLU": { productId: null, isService: true }, "ICE CARAMEL LATTE M": { productId: 1, isService: false } })[posName];
  const m = (posName: string, ad: string, boy: "M" | "L" | null) => matchModposProduct({ posName, ad, boy }, memory, products);
  assert.deepEqual(m("KARAOKE TOPLU", "KARAOKE TOPLU", null), { kind: "hafiza", productId: null, isService: true });
  assert.deepEqual(m("ICE CARAMEL LATTE M", "ICE CARAMEL LATTE", "M"), { kind: "hafiza", productId: 1, isService: false });
  assert.deepEqual(m("LATTE LARGE", "LATTE", "L"), { kind: "ad", productId: 2, isService: false });
  // I / İ ve büyük / küçük harf farkı yok
  assert.deepEqual(m("ICED AMERICANO MEDİUM", "İCED AMERİCANO", "M"), { kind: "ad", productId: 4, isService: false });
  assert.deepEqual(m("SU (CAM)", "SU (CAM)", null), { kind: "ad", productId: 3, isService: false });
  // Boysuz satır: adın tek boylu ürünü
  assert.deepEqual(m("ÇAY", "ÇAY", null), { kind: "ad", productId: 6, isService: false });
  // Boysuz ve adın tek boylusu yok, iki boy var: bağlanmaz, öneri o adın ürünleri
  const latte = m("LATTE", "LATTE", null);
  assert.equal(latte.kind, "yok");
  assert.deepEqual(latte.kind === "yok" ? latte.suggestions : [], ["Latte (M)", "Latte (L)"]);
  // Ad hiç tutmuyor: içeren / içinde geçen ürün önerisi
  const iced = m("ICED AMERICANO XL", "ICED AMERICANO XL", null);
  assert.deepEqual(iced.kind === "yok" ? iced.suggestions : null, ["Iced Americano (M)", "Iced Americano (L)"]);
  const none = m("SAN SEBASTIAN", "SAN SEBASTIAN", null);
  assert.deepEqual(none, { kind: "yok", productId: null, isService: false, suggestions: [] });
});
