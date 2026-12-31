// Panel asistanının asilpos_durumu aracı "Tümü"de (src/server/ai/assistant/read-tools.ts; docs/PARA-BICIMI.md › P12'den
// sonra): "Tümü" ana para birimindeki bütün AsilPOS kasalarını okur, her kasa kendi kartıyla ve şube adıyla ayrı yazılır;
// yabancı para birimli kasa "Tümü"ye girmez (para dönüşümü yok, tutarlar toplanmaz). Kartın adı ve verisi aynı kimlikten.
// Sabit: tek AsilPOS kasası varken (bugünkü Tuzla ModPOS + Marina AsilPOS) Tuzla, Marina ve "Tümü" çıktısı değişiklikten
// önceki kodla üretilmiş altınla bayt bayt aynı (tests/fixtures/asistan-asilpos-tumu.json).
// Yeniden üretme (yalnız bilerek): ASISTAN_ASILPOS_YAZ=1 npx tsx --test tests/asistan-asilpos-tumu.test.ts
// Çalıştırma: npx tsx --test tests/asistan-asilpos-tumu.test.ts

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { ALL_BRANCHES, DEFAULT_BRANCHES, type BranchRow } from "../src/lib/branches";
import type { AsilposRejection } from "../src/lib/asilpos/status";
import { readTools, type AsilposCardRead, type ReadToolDeps } from "../src/server/ai/assistant/read-tools";

const ALTIN = join(__dirname, "fixtures/asistan-asilpos-tumu.json");
const YAZ = process.env.ASISTAN_ASILPOS_YAZ === "1";
const SIMDI = new Date("2026-11-24T09:00:00Z");

const NAIROBI = { id: "nairobi", name: "Nairobi", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 4, country: "KE", currency: "KES" } as BranchRow;
/** Tek ana para kasası olan kütük (23 Kasım 2026'nınki): Tuzla ModPOS, Marina AsilPOS, online kanal; yabancı para birimli Nairobi (AsilPOS) */
const BUGUN: BranchRow[] = [...DEFAULT_BRANCHES.map((b) => ({ ...b, active: true, ...(b.id === "tuzla" ? { posSource: "modpos" as const } : {}) })), NAIROBI];
/** Tuzla da AsilPOS'a geçmiş (iki ana para kasası) */
const IKI_KASA: BranchRow[] = BUGUN.map((b) => (b.id === "tuzla" ? { ...b, posSource: "asilpos" as const } : b));
/** Nairobi sırada önde (sortOrder 0): "Tümü"nün kartı yine ana para birimli kasanınki */
const NAIROBI_ONDE: BranchRow[] = BUGUN.map((b) => (b.id === "nairobi" ? { ...b, sortOrder: 0 } : b));

/** Kasanın kartı: her kasanın kendi günü, Z'si ve adı (kart verisi hangi kimlikten okundu, çıktıdan görünür) */
function kart(id: string): AsilposCardRead {
  const no = { tuzla: 10, marina: 42, nairobi: 7 }[id] ?? 1;
  const rej: AsilposRejection & { date: string } = { at: "2026-11-23T23:00:00.000Z", status: 409, error: "z_conflict", field: null, date: "2026-11-22", zNo: no - 2, sentZNo: no - 1, clearedAt: null };
  return {
    secretProblem: null,
    switchDay: "2026-11-01",
    today: "2026-11-24",
    state: { lastOk: { at: "2026-11-23T22:40:00.000Z", date: "2026-11-23", zNo: no }, lastError: rej, rejections: { "2026-11-22": rej }, unverified: null } as unknown as AsilposCardRead["state"],
    lastDay: { date: "2026-11-23", zNo: no, receivedAt: "2026-11-23T22:40:00.000Z" },
    totalDays: 20 + no,
    trialDays: 2,
    missing: ["2026-11-21"],
    rejectionDays: { "2026-11-22": { zNo: no - 2, lines: 12, receivedAt: "2026-11-22T22:00:00.000Z" } },
    days: [{ date: "2026-11-23", zNo: no, zTotal: 1_000 * no + 0.5, receipts: no * 3, lines: 40, receivedAt: "2026-11-23T22:40:00.000Z", counted: true }],
    unmatched: [{ posName: `AD ${id.toUpperCase()}`, qty: 4, days: 2 }],
    unmatchedCount: 1,
    unmatchedIkram: [],
    unmatchedIkramCount: 0,
  };
}

function okuyucular(scope: string, rows: BranchRow[], okunan: string[]): ReadToolDeps {
  const yok = () => Promise.reject(new Error("okunmamalı"));
  return {
    branches: async () => ({ scope, rows }),
    kapali: async () => null,
    switchDays: async () => ({ marina: "2026-11-01", tuzla: "2026-11-01", nairobi: "2026-11-01" }),
    dayEnd: yok,
    zTotals: yok,
    dailySales: yok,
    // Değişiklikten önceki arayüz kimlik almazdı: o zaman "Tümü"nün tek kartı (bugün Marina) okunur
    asilposCard: async (branchId?: string) => {
      const id = branchId ?? (scope === ALL_BRANCHES || !rows.some((b) => b.id === scope && b.posSource === "asilpos") ? "marina" : scope);
      okunan.push(id);
      return kart(id);
    },
    menu: yok,
    shiftsOn: yok,
    shiftWeek: yok,
    today: yok,
    pending: yok,
    stock: yok,
  };
}

async function durum(scope: string, rows: BranchRow[] = BUGUN): Promise<{ json: Record<string, unknown>; okunan: string[] }> {
  const okunan: string[] = [];
  const t = readTools(okuyucular(scope, rows, okunan)).find((x) => x.name === "asilpos_durumu")!;
  const json = (await t.run(t.inputSchema.parse({}) as never, { base: "", now: SIMDI, user: { id: 1, role: "admin" } } as never)) as Record<string, unknown>;
  return { json, okunan };
}

const SABIT_KAPSAMLAR = [
  ["tuzla", "tuzla"],
  ["marina", "marina"],
  ["hepsi", ALL_BRANCHES],
  ["laffogato.net", "online"],
] as const;

test("sabit: tek AsilPOS kasası varken Tuzla, Marina, 'Tümü' ve online kanalın çıktısı bayt bayt aynı (değişiklikten önceki altın)", async () => {
  const out: Record<string, unknown> = {};
  for (const [ad, scope] of SABIT_KAPSAMLAR) out[ad] = (await durum(scope)).json;
  const metin = `${JSON.stringify(out, null, 1)}\n`;
  if (YAZ) writeFileSync(ALTIN, metin);
  assert.equal(metin, readFileSync(ALTIN, "utf8"));
  // Yabancı para birimli kasa "Tümü"yü değiştirmez: Nairobi yokken de aynı
  const nairobisiz = (await durum(ALL_BRANCHES, BUGUN.filter((b) => b.id !== "nairobi"))).json;
  assert.equal(JSON.stringify(nairobisiz), JSON.stringify(out.hepsi));
});

test("sabit: tek şube seçiliyken yalnız o kasanın kartı okunur; 'Tümü'de tek kasa varken yalnız o kasanınki", async () => {
  assert.deepEqual((await durum("marina")).okunan, ["marina"]);
  assert.deepEqual((await durum("tuzla")).okunan, [], "ModPOS'taki şube: kart okunmaz");
  assert.deepEqual((await durum("online")).okunan, [], "online kanal: kart okunmaz");
  assert.deepEqual((await durum(ALL_BRANCHES)).okunan, ["marina"]);
  // Yabancı para birimli kasa seçiliyken kendi kartı (P12: Nairobi'nin AsilPOS'u)
  const ke = await durum("nairobi");
  assert.deepEqual(ke.okunan, ["nairobi"]);
  assert.equal(ke.json.sube, "Nairobi");
});

test("'Tümü', iki ana para kasası: Tuzla ve Marina ayrı yazılır, her biri kendi kartıyla; Nairobi girmez, tutar toplanmaz", async () => {
  const { json, okunan } = await durum(ALL_BRANCHES, IKI_KASA);
  assert.deepEqual(okunan.sort(), ["marina", "tuzla"], "yabancı para birimli kasa okunmaz");
  assert.equal(json.kasaSayisi, 2);
  const kasalar = json.kasalar as Record<string, unknown>[];
  assert.deepEqual(
    kasalar.map((k) => [k.sube, (k.sonGunSonu as { zNo: number }).zNo, (k.sonGunler as { zToplam: number }[])[0].zToplam]),
    [
      ["Tuzla", 10, 10_000.5],
      ["Marina", 42, 42_000.5],
    ],
    "kartın adı ve verisi aynı kasadan",
  );
  assert.deepEqual(
    kasalar.map((k) => (k.eslesmeyenAdlar as { ilkler: { ad: string }[] }).ilkler[0].ad),
    ["AD TUZLA", "AD MARINA"],
  );
  assert.match(String(json.ozet), /^Tümü'de 2 AsilPOS kasası var; her biri ayrı: Tuzla: AsilPOS; Marina: AsilPOS\.$/);
  // Her kasanın kartı tek seçimdekiyle aynı (ortak alanlar üstte bir kez)
  const tuzla = (await durum("tuzla", IKI_KASA)).json;
  const { asilposNedir, onarim, kaynak, panelAdresi, ...tuzlaKarti } = tuzla;
  assert.deepEqual(kasalar[0], tuzlaKarti);
  assert.equal(json.asilposNedir, asilposNedir);
  assert.equal(json.onarim, onarim);
  assert.equal(json.panelAdresi, panelAdresi);
  assert.equal(json.kaynak, `${kaynak} Her kasanın kartı ayrı; tutarlar kasalar arasında toplanmaz.`);
  // Yabancı para birimli kasa okunmaz, yalnız adıyla anılır (bütün kasaları gördüğü sanılmasın); onsuz alan yok
  assert.equal(json.ayriKasalar, "Nairobi kendi para birimiyle ayrı durur, burada okunmadı; durumu için panelde o şubeyi seçin.");
  assert.ok(!("ayriKasalar" in (await durum(ALL_BRANCHES, IKI_KASA.filter((b) => b.id !== "nairobi"))).json));
  // Toplam yok, öbür para birimi yok
  const t = JSON.stringify({ ...json, ayriKasalar: undefined });
  assert.doesNotMatch(t, /Nairobi|KES|AD NAIROBI/);
  for (const alan of ["zToplam", "toplam", "toplamZ"]) assert.ok(!(alan in json), alan);
});

test("'Tümü', yabancı para birimli kasa sırada önde: kartı ve adı ana para birimli kasanın (önceki uyumsuzluk kapandı)", async () => {
  const { json, okunan } = await durum(ALL_BRANCHES, NAIROBI_ONDE);
  assert.deepEqual(okunan, ["marina"]);
  assert.equal(json.sube, "Marina");
  assert.equal((json.sonGunSonu as { zNo: number }).zNo, 42);
});

test("'Tümü'de ana para birimli AsilPOS kasası yok: kart okunmaz; yalnız yabancı kasa varsa adıyla ayrı durduğu söylenir", async () => {
  const yalnizKenya = BUGUN.map((b) => (b.id === "marina" ? { ...b, posSource: "modpos" as const } : b));
  const ke = await durum(ALL_BRANCHES, yalnizKenya);
  assert.deepEqual(ke.okunan, []);
  assert.deepEqual(ke.json, { durum: "AsilPOS yok", ozet: "Tümü'deki şubelerin hiçbirinde AsilPOS yok. Nairobi kendi para birimiyle ayrı durur; durumu için panelde o şubeyi seçin." });
  const hic = await durum(ALL_BRANCHES, yalnizKenya.filter((b) => b.id !== "nairobi"));
  assert.deepEqual(hic.okunan, []);
  assert.deepEqual(hic.json, { durum: "AsilPOS yok", ozet: "Açık şubelerin hiçbirinde AsilPOS yok." });
});
