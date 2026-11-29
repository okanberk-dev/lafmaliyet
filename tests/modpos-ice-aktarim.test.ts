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
import { MODPOS_IMPORT_MAX, parseModposImport, previewModposImport, type ModposImportDay } from "../src/lib/asilpos/modpos-ice-aktarim";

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
  assert.match(bad(JSON.stringify({ days: [] })), /gün yok/);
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
  const day = (date: string, card = 100): ModposImportDay => ({ date, zNo: null, receipts: 1, cash: 0, card, mealCard: 0, online: 0, other: 0, discounts: 5, offRevenue: 10, vat: null });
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
    "raporlu ve föylü gün de saklanır (rapor silinirse dolsun); okurken rapor > föy > içe aktarılan",
  );
  assert.deepEqual([p.from, p.to], ["2026-11-25", "2026-11-28"]);
  // Kasaya gidenler: yeni + önceki içe aktarmanın yerine (27 ve 28 Kasım)
  assert.deepEqual([p.ciro, p.odenmez, p.indirim], [200, 20, 10]);
  assert.deepEqual(p.samples.gecis, ["2026-11-29", "2026-11-30"]);
  // Geçiş günü yoksa pencere yok: hepsi yazılır (uç geçiş günü girilene kadar okumaz)
  const none = previewModposImport(days, null, { reports: new Set(), sheets: new Set(), imported: new Set() });
  assert.equal(none.counts.yeni, 7);
  assert.equal(none.write.length, 7);
});

test("tel: uç içe aktarılanı en sona koyar; eylem önizlemenin parmak izini ister, yönetici ister, işlem geçmişine yazar", () => {
  const loader = read("src/server/asilpos/modpos-gunler.ts");
  const order = ["...reports.map(", "...sheets.flatMap(", "...imported.map("].map((x) => loader.indexOf(x));
  assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], "rapor > föy > içe aktarılan");
  assert.match(loader, /\{ kaynak: "ice_aktarim", \.\.\.d \}/);
  const action = read("src/server/actions/modpos-gecmis.ts");
  assert.equal(action.match(/await requireAdmin\(\)/g)?.length, 3, "üç eylemin üçü de yönetici ister");
  assert.match(action, /if \(expected !== plan\.fingerprint\) throw new UserError/);
  assert.match(action, /"ModPOS geçmişi içe aktarıldı"/);
  assert.match(action, /"ModPOS içe aktarması geri alındı"/);
  // Kasa raporu ve föy tablosuna yazılmaz
  const server = read("src/server/asilpos/modpos-gecmis.ts");
  assert.doesNotMatch(server, /\.(insert|update|delete)\(s\.(cashReports|modposCashSheets)\)/);
  assert.match(read("src/app/panel/ayarlar/page.tsx"), /<ModposCard scope=\{scope\} branches=\{branches\} \/>\s*<ModposHistoryCard branches=\{branches\} \/>/);
});
