// Yabancı para birimli şubede Satışlar'ın kart komisyonu (PN06, K-09; docs/PARA-BICIMI.md › Kart komisyonu). Komisyon =
// kasa raporlarındaki banka kartı × şubenin POS oranı (Şubeler), şubenin parasıyla; Türkiye'nin Gelir-gider ve Satışlar'daki
// kasa kartlı ay kuralının aynısı (engine.ts posCommission). Türkiye'nin kartsız ay formülü (Ayarlar'ın Türk komisyon oranı
// × kartlı oran) yabancı şubeye uygulanmaz: kart tutarı kasa raporlarından gelmiyorsa (ciro elle yazıldı) komisyon yok.
// Satışlar'ın notu artık "POS komisyonu gösterilmez" demez.
// Veritabanlı eşi: tests/yabanci-kart-komisyonu-db.test.ts.
// Çalıştırma: npx tsx --test tests/yabanci-kart-komisyonu.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createModel } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import { resolveMonths, tillMonths, type TillRow } from "../src/lib/cash-month";
import { kurus } from "../src/lib/money";
import { paraBicimi } from "../src/lib/format";
import { POS_RATE_KEY } from "../src/lib/month-settings";
import { KART_KOMISYONU_NOTU, kdvHaricNotu, yabanciKartKomisyonu } from "../src/lib/yabanci-rapor";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const seed: SeedData = JSON.parse(readFileSync(join(__dirname, "fixtures/baslangic/veri.json"), "utf8"));
const M = "2026-11";
const B = "nairobi";

const gun = (date: string, zTotal: number, card: number): TillRow => ({ date, zTotal, card, mealCard: 0, discounts: 0, offRevenue: 0, branchId: B });
/** Kasım'da iki gün: kart 7.777 + 3.333 = 11.110 KES; Ekim'de bir gün, kart 5.000 */
const SATIRLAR = [gun("2026-10-01", 8_000, 5_000), gun(`${M}-01`, 20_000, 7_777), gun(`${M}-02`, 9_000, 3_333)];
/** Aralık: satış var, kart yok (hepsi nakit ve mobil para) */
const KARTSIZ = [gun("2026-12-01", 6_000, 0)];

type Ay = { month: string; posRevenue?: number | null; cardShare?: number | null };
function ds(opt: { aylar?: Ay[]; posRate?: number; surumler?: Dataset["settingVersions"]; oranTablosu?: Dataset["branchRates"] } = {}): Dataset {
  const base = datasetFromSeed(seed);
  const rows = [...SATIRLAR, ...KARTSIZ];
  const tills = tillMonths(rows, rows.at(-1)!.date, rows[0].date, [], [], rows[0].date, null, undefined, { froms: null, tills: [B] });
  const entries = (opt.aylar ?? []).map((a) => ({ month: a.month, openDays: null, posRevenue: a.posRevenue ?? null, discounts: null, offRevenue: null, note: null, cardShare: a.cardShare ?? null }));
  return {
    ...base,
    currentMonth: "2027-01",
    months: resolveMonths(entries, tills),
    salesLines: [],
    invoices: [],
    staff: [],
    purchaseQuantities: [],
    fixedExpenses: [],
    expenseEntries: [],
    branchView: { id: B, name: "Nairobi", kind: "fiziksel" },
    branchRates: opt.oranTablosu ?? [{ id: B, name: "Nairobi", posRate: opt.posRate ?? 0.015 }],
    ...(opt.surumler ? { settingVersions: opt.surumler } : {}),
    yabanciKdv: { oran: 0.16 },
  };
}

test("kasa kartlı ay: komisyon = kart × şubenin POS oranı, kuruşa; Ayarlar'ın Türk komisyon oranı kullanılmaz", () => {
  const model = createModel(ds());
  const k = yabanciKartKomisyonu(model, M);
  assert.deepEqual(k, { kart: 11_110, oran: 0.015, tutar: kurus(11_110 * 0.015) });
  assert.equal(k!.tutar, 166.65);
  // Şubenin oranı değişince komisyon da (Ayarlar'ın oranı değil)
  assert.equal(yabanciKartKomisyonu(createModel(ds({ posRate: 0.03 })), M)?.tutar, 333.3);
  assert.notEqual(model.settingsAt(M).komisyon, 0.015, "fikstürün Ayarlar oranı şubeninkinden farklı (sınama anlamlı)");
});

test("kuruşlu komisyon: hesap kuruşta (166,65), ekranda şilin kuruşsuz yazılır (167 KES)", () => {
  const k = yabanciKartKomisyonu(createModel(ds()), M)!;
  assert.equal(k.tutar, 166.65);
  // Biçim sayı ile birim arasında bölünmez boşluk yazar
  const yaz = (v: number) => paraBicimi("KES").tl(v).replace(/\s/g, " ");
  assert.equal(yaz(k.tutar), "167 KES");
  assert.equal(yaz(k.kart), "11.110 KES");
});

test("POS oranı yıl ortasında değişti: her ay kendi sürümüyle (Şubeler'in 'şu aydan itibaren'i)", () => {
  const model = createModel(ds({ surumler: [{ key: POS_RATE_KEY, branchId: B, fromMonth: M, value: 0.02 }] }));
  assert.deepEqual(yabanciKartKomisyonu(model, "2026-10"), { kart: 5_000, oran: 0.015, tutar: 75 });
  assert.deepEqual(yabanciKartKomisyonu(model, M), { kart: 11_110, oran: 0.02, tutar: 222.2 });
});

test("ciro elle yazıldı: kart tutarı kasa raporlarından alınmaz, komisyon yok (Türkiye'nin kartsız formülü uygulanmaz)", () => {
  assert.equal(yabanciKartKomisyonu(createModel(ds({ aylar: [{ month: M, posRevenue: 29_000 }] })), M), null);
});

test("kartlı oran elle yazıldı: kasanın kartı kullanılmaz (Türkiye'deki kural), komisyon yok", () => {
  const model = createModel(ds({ aylar: [{ month: M, cardShare: 0.5 }] }));
  assert.equal(model.monthInfo.get(M)?.sources?.cardShare, "manual");
  assert.equal(yabanciKartKomisyonu(model, M), null);
});

test("satışı olan ama kartsız ay: kart 0, komisyon 0 (bilinmiyor değil)", () => {
  assert.deepEqual(yabanciKartKomisyonu(createModel(ds()), "2026-12"), { kart: 0, oran: 0.015, tutar: 0 });
});

test("şube oran tablosunda yoksa komisyon yok: Ayarlar'ın Türk oranına hiç düşmez", () => {
  const model = createModel(ds({ oranTablosu: [] }));
  // Motor oranı bulamayınca Ayarlar'ın oranına döner; yabancı şubede o oran kullanılmaz
  assert.equal(model.posCommission(M)?.parts[0].rate, model.settingsAt(M).komisyon);
  assert.equal(yabanciKartKomisyonu(model, M), null);
  assert.equal(yabanciKartKomisyonu(createModel(ds({ oranTablosu: [{ id: "tuzla", name: "Tuzla", posRate: 0.015 }] })), M), null);
});

test("notlar: Satışlar komisyonu gösterir ve kâra girmediğini söyler; Gelir-gider komisyonu Türk kuralı gerekçesinden ayırır", () => {
  assert.match(KART_KOMISYONU_NOTU, /ciro ya da kartlı oran elle yazıldıysa/);
  assert.match(KART_KOMISYONU_NOTU, /Kâr \/ zarara girmez\./);
  for (const oran of [0.16, null]) {
    const n = kdvHaricNotu("satislar", "Nairobi'de", "KES", oran);
    assert.doesNotMatch(n.text, /POS komisyonu bu şubede gösterilmez|komisyonu bu şubede gösterilmez/, String(oran));
    assert.match(n.text, /maliyet, kâr ve net ciro bu şubede gösterilmez/, String(oran));
    assert.ok(n.text.includes(KART_KOMISYONU_NOTU), String(oran));
    // Gelir-gider: komisyon Türk kuralıyla gösterilmeyenlerin arasında değil; yeri Satışlar, kâra girmez
    const gg = kdvHaricNotu("gelir-gider", "Nairobi'de", "KES", oran).text;
    assert.doesNotMatch(gg, /komisyon[^.]*Türkiye'nin vergi ve bordro kuralıyla/, String(oran));
    assert.match(gg, /Kart komisyonu Satışlar'da; kâra girmez\./, String(oran));
    assert.match(gg, /kira stopajı/, String(oran));
  }
});
