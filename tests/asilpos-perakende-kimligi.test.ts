// Gün alımında perakende satırının kataloğa bağlanması (KP-20b'nin panel payı; docs/ASILPOS.md › Gün sonu, `lines[].perakendeId`;
// kasanın payı AsilPOS deposunda docs/03-ENTEGRASYON.md §4), veritabanısız:
// - gövde: `lines[].perakendeId` isteğe bağlı tam sayı (yalnız ekleme); bozuk gelen yalnız alanı düşürür, gün 400 almaz,
//   yolu günlüğe yazılır; alanı olmayan satırda anahtar hiç yok;
// - saf kural (perakendePosLine): kimlik şubenin kataloğundaysa satır perakende ürününe bağlanır, panelin (Türkiye) ürününe
//   hiçbir zaman; katalogda değilse (başka şubenin ya da olmayan ürün) satır ürünsüz; hizmet ve ek parçası satırı kimliği
//   yok sayar;
// - sabit: kafenin gövdeleri (altın gövde, kabul günü, personel ve iade fikstürleri) okunduğunda bayt bayt bugünkü gibi
//   (özet, değişiklikten önceki kodla alındı).
// Veritabanı yarısı (şubenin kataloğu, başka şube, kafe günü, sorgu günlüğü) tests/asilpos-perakende-kimligi-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/asilpos-perakende-kimligi.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { linePerakendeId, parsePosDay, perakendePosLine, resolvePosLine } from "../src/lib/asilpos/day";

const NOW = new Date("2026-12-10T12:00:00+03:00");

const govde = (lines: Record<string, unknown>[]) =>
  JSON.stringify({
    version: 1,
    source: "asilpos",
    date: "2026-12-09",
    z: { zNo: 3, receipts: 2, zTotal: 300, cash: 300, card: 0, mealCard: 0, online: 0, other: 0, offRevenue: 0, discounts: 0, openingCash: 0, cashOut: 0, countedCash: null, handedOver: 0, cashDiff: null },
    lines,
    ikram: [],
    payments: [],
  });
const satir = (posName: string, ek: Record<string, unknown> = {}) => ({ posName, siteMenuId: null, slot: null, qty: 1, revenue: 100, isService: false, ...ek });

/** console.warn'ı yakalar */
function uyarilar<T>(fn: () => T): { out: T; log: string[] } {
  const log: string[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => void log.push(a.map(String).join(" "));
  try {
    return { out: fn(), log };
  } finally {
    console.warn = warn;
  }
}

test("gövde: lines[].perakendeId tam sayı okunur; alan yoksa anahtar yok, null yok demek", () => {
  const r = parsePosDay(govde([satir("DUVET COVER", { perakendeId: 184 }), satir("PILLOW"), satir("THROW", { perakendeId: null }), satir("BLANKET", { perakendeId: 2_147_483_647 })]), NOW);
  assert.ok(r.ok, r.ok ? "" : r.field);
  assert.deepEqual(
    r.data.lines.map((l) => l.perakendeId),
    [184, undefined, null, 2_147_483_647],
  );
  assert.equal("perakendeId" in r.data.lines[1], false, "alanı olmayan satırda anahtar yok");
});

test("gövde: bozuk perakendeId yalnız alanı düşürür (gün 400 almaz), yolu günlüğe yazılır; değer yazılmaz", () => {
  const kotu = [0, -3, 1.5, "184", "r184", 2_147_483_648, { id: 1 }, true];
  const { out: r, log } = uyarilar(() => parsePosDay(govde(kotu.map((v, i) => satir(`URUN ${i}`, { perakendeId: v }))), NOW));
  assert.ok(r.ok, r.ok ? "" : r.field);
  assert.deepEqual(
    r.data.lines.map((l) => l.perakendeId),
    Array(kotu.length).fill(undefined),
  );
  const satirLog = log.find((w) => w.includes("okunamayan alanlar")) ?? "";
  for (let i = 0; i < kotu.length; i++) assert.ok(satirLog.includes(`lines.${i}.perakendeId`), `lines.${i}.perakendeId günlükte yok: ${satirLog}`);
  assert.doesNotMatch(satirLog, /r184|2147483648/);
});

test("kural: kimlik şubenin kataloğundaysa perakende ürününe bağlanır, Türkiye ürününe hiçbir zaman", () => {
  const katalog = new Set([184, 185]);
  // Aynı ad hafızada, sitenin kalemi ve satış kalemiyle Türkiye ürününe çıkar: perakende kimliği olan satırda hiçbiri çalışmaz
  const hafiza = () => ({ productId: 7, isService: false });
  const line = { posName: "ESPRESSO", siteMenuId: "mnu-0005", slot: "M" as const, isService: false, saleItemId: 50, perakendeId: 184 };
  assert.deepEqual(perakendePosLine(line, katalog), { productId: null, isService: false, via: "perakende", perakendeUrunId: 184 });
  // Kafe yolu aynı satırı Türkiye ürününe bağlardı (karşılaştırma için)
  assert.equal(resolvePosLine(line, new Map([["mnu-0005|M", 9]]), hafiza).productId, 9);
  // Katalogda olmayan kimlik (başka şubenin ürünü ya da olmayan ürün): satır ürünsüz, kafe adımlarına düşmez
  assert.deepEqual(perakendePosLine({ ...line, perakendeId: 999 }, katalog), { productId: null, isService: false, via: null });
  assert.deepEqual(perakendePosLine({ ...line, perakendeId: 185 }, new Set()), { productId: null, isService: false, via: null });
});

test("kural: alanı olmayan satır bugünkü yoldan (perakendePosLine null döner); hizmet satırı kimliği yok sayar", () => {
  const katalog = new Set([184]);
  assert.equal(perakendePosLine({ isService: false }, katalog), null);
  assert.equal(perakendePosLine({ isService: false, perakendeId: null }, katalog), null);
  assert.equal(perakendePosLine({ isService: true, perakendeId: 184 }, katalog), null);
  assert.equal(linePerakendeId({ isService: true, perakendeId: 184 }), null);
  assert.equal(linePerakendeId({ isService: false, perakendeId: 184 }), 184);
  assert.equal(linePerakendeId({ isService: false }), null);
});

test("kural: ek parçası satırı kimliği yok sayar (satış kalemi kimliği gibi); satır bugünkü yoldan çözülür", () => {
  const katalog = new Set([184]);
  assert.equal(linePerakendeId({ isService: false, isAddon: true, perakendeId: 184 }), null);
  assert.equal(perakendePosLine({ isService: false, isAddon: true, perakendeId: 184 }, katalog), null);
  assert.equal(linePerakendeId({ isService: false, isAddon: false, perakendeId: 184 }), 184);
  assert.deepEqual(perakendePosLine({ isService: false, isAddon: false, perakendeId: 184 }, katalog), { productId: null, isService: false, via: "perakende", perakendeUrunId: 184 });
});

test("sabit: kafenin gövdeleri bayt bayt bugünkü gibi okunur (perakendeId hiçbir satırda yok)", () => {
  // Özetler bu değişiklikten önceki kodla alındı (JSON.stringify(parsePosDay(...).data) üzerinde sha256)
  const SABIT: [string, string, string][] = [
    ["tests/fixtures/asilpos-gun.golden.json", "2026-10-26T12:00:00+03:00", "2178871b0b5de722fa2f56be144d00105abd0bbe78067179dd0194e63c4e1e1f"],
    ["tests/fixtures/kabul-gunu-2026-11-22.json", "2026-11-22T12:00:00+03:00", "a0b34063f505bf0b561a8121d6e3d6eae263c19a979ec62209cfadb1ac08a546"],
    ["tests/fixtures/asilpos-gun-personel.golden.json", "2026-11-30T12:00:00+03:00", "97218e672eb8844aeda8741a7f2dff149c25762b81d4573be74cdd76eb6347df"],
    ["tests/fixtures/asilpos-gun-iade.json", "2026-12-30T12:00:00+03:00", "4303cc15619b748008de66a2a4114fa296d78119ac5a62b860b3e4844275068f"],
  ];
  for (const [dosya, an, ozet] of SABIT) {
    const r = parsePosDay(readFileSync(dosya, "utf8"), new Date(an));
    assert.ok(r.ok, `${dosya}: ${r.ok ? "" : r.field}`);
    assert.equal(createHash("sha256").update(JSON.stringify(r.data)).digest("hex"), ozet, dosya);
    assert.ok(r.data.lines.length > 0, dosya);
    for (const l of r.data.lines) assert.equal("perakendeId" in l, false, `${dosya}: ${l.posName}`);
  }
});

test("göç yalnız ekleme: boş olabilen kimlik ve perakende ürünü sütunları, kataloğa bağ, iki kısıt (kimlikli satırda panelin ürünü yok; katalog bağı yalnız kimlikli satırda)", () => {
  const sql = readFileSync("drizzle/0138_pos_satir_perakende_urunu.sql", "utf8");
  const ifadeler = sql
    .split("--> statement-breakpoint")
    .map((x) => x.trim())
    .filter(Boolean);
  assert.deepEqual(ifadeler, [
    'ALTER TABLE "pos_daily_sales" ADD COLUMN "perakende_kimligi" integer;',
    'ALTER TABLE "pos_daily_sales" ADD COLUMN "perakende_urun_id" integer;',
    'ALTER TABLE "pos_daily_sales" ADD CONSTRAINT "pos_daily_sales_perakende_urun_id_perakende_urunler_id_fk" FOREIGN KEY ("perakende_urun_id") REFERENCES "public"."perakende_urunler"("id") ON DELETE set null ON UPDATE no action;',
    'ALTER TABLE "pos_daily_sales" ADD CONSTRAINT "pos_daily_sales_perakende_kimligi_ck" CHECK ("pos_daily_sales"."perakende_kimligi" is null or "pos_daily_sales"."product_id" is null);',
    'ALTER TABLE "pos_daily_sales" ADD CONSTRAINT "pos_daily_sales_perakende_urun_ck" CHECK ("pos_daily_sales"."perakende_urun_id" is null or "pos_daily_sales"."perakende_kimligi" is not null);',
  ]);
});
