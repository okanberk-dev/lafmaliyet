// Personelin kendi isteği okuyanın dilinde (docs/DIL.md › Saklanan metin): başlık ve sistemin notu veritabanında Türkçe
// durur (zil, işlem geçmişi), İsteklerim ve Kapalı gün bildirimlerim ekranda çevirir. Yöneticinin yazdığı not çevrilmez.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { cashOutRequestTitle, photoRemovalTitle } from "../src/lib/cash-out-requests";
import { correctionTitle, deleteTitle, lateTitle } from "../src/lib/cash-requests";
import { closedEndedTitle, closedTitle, zGapOf } from "../src/lib/closed-days";
import { istekBasligi, istekNotu, istekNotuMetni } from "../src/lib/istek-gorunumu";
import { istekNotuMetin } from "../src/lib/istek-notu-metin";
import type { StaffRequestKind } from "../src/lib/staff-requests";

const kaynak = (p: string) => readFileSync(join(import.meta.dirname, "..", p), "utf8");
const GUN = "2026-10-22";
/** Gün ile ay bölünmeyen boşlukla yazılır */
const duz = (s: string) => s.replace(/\u00a0/g, " ");
const TURKCE = /[ğışçöüİĞŞÇÖÜ]|kasa|rapor|Ekim/;

const BASLIKLAR: [StaffRequestKind, string, string][] = [
  ["kasa-duzeltme", correctionTitle(GUN), "Cash report correction · 22 October"],
  ["kasa-silme", deleteTitle(GUN), "Cash report deletion · 22 October"],
  ["kasa-gec", lateTitle(GUN), "Late cash report · 22 October"],
  ["kasa-cikan", cashOutRequestTitle("ekle", GUN), "Cash out addition · 22 October"],
  ["kasa-cikan", cashOutRequestTitle("duzelt", GUN), "Cash out correction · 22 October"],
  ["kasa-cikan", cashOutRequestTitle("sil", GUN), "Cash out deletion · 22 October"],
  ["foto-kaldir", photoRemovalTitle("kasa-z", GUN), "Z report photo removal · 22 October"],
  ["foto-kaldir", photoRemovalTitle("kasa-pos", GUN), "Card terminal photo removal · 22 October"],
  ["foto-kaldir", photoRemovalTitle("kasa-okc", GUN), "Cash register Z photo removal · 22 October"],
  ["kapali-gun", closedTitle(GUN), "Closed day · 22 October"],
];

test("isteğin başlığı: Türkçede saklanan başlık birebir, İngilizcede tür, iş ve gün", () => {
  for (const [kind, title, en] of BASLIKLAR) {
    assert.equal(istekBasligi({ kind, title, day: GUN }, "tr"), title);
    assert.equal(duz(istekBasligi({ kind, title, day: GUN }, "en")), en);
  }
  // Tanınmayan eski başlık: Türkçe metin çıkmaz, türün adı yazılır
  assert.equal(duz(istekBasligi({ kind: "kasa-cikan", title: "eski başlık", day: GUN }, "en")), "Cash out · 22 October");
  assert.equal(istekBasligi({ kind: "kasa-silme", title: "eski başlık", day: null }, "en"), "Cash report deletion");
});

test("sistemin notu okuyanın dilinde; yöneticinin yazdığı not olduğu gibi", () => {
  for (const [k, tr] of Object.entries(istekNotuMetin.tr)) {
    assert.equal(istekNotu(tr, "tr"), tr);
    assert.equal(istekNotu(tr, "en"), istekNotuMetin.en[k as keyof typeof istekNotuMetin.en]);
    assert.doesNotMatch(istekNotu(tr, "en"), TURKCE, k);
  }
  assert.equal(istekNotu("AsilPOS gün sonu geldi (Z 41 · 97 fiş)", "en"), "The AsilPOS end of day arrived (Z 41 · 97 receipts)");
  assert.equal(istekNotu("AsilPOS gün sonu geldi (Z 41 · 1 fiş)", "en"), "The AsilPOS end of day arrived (Z 41 · 1 receipt)");
  assert.equal(istekNotu("AsilPOS gün sonu geldi (Z 41)", "en"), "The AsilPOS end of day arrived (Z 41)");
  assert.equal(istekNotuMetni({ status: "superseded", reviewNote: "Rapor silindi" }, "en"), "The report was deleted");
  assert.equal(istekNotuMetni({ status: "rejected", reviewNote: "Rapor silindi" }, "en"), "Rapor silindi", "kararın notu yöneticinin sözü");
  assert.equal(closedEndedTitle("revoked", istekNotu(istekNotuMetin.tr.isaretKalkti, "en"), "en").includes(istekNotuMetin.en.isaretKalkti), true);
});

test("Z boşluğuyla kalkan işaretin notu okuyanın dilinde: iki Z no, iki gün ve boşluk saklanan metinden", () => {
  const [once, sonra] = [{ date: "2026-12-19", zNo: "100" }, { date: "2026-12-21", zNo: "102" }];
  const not = `Z no boşluğu: ${zGapOf("2026-12-20", once, sonra, 0)!.text}`;
  assert.equal(duz(not), "Z no boşluğu: Z no 100 (19 Aralık) ile 102 (21 Aralık) arasında 1 Z eksik");
  assert.equal(istekNotuMetni({ status: "revoked", reviewNote: not }, "tr"), not);
  const en = `Z number gap: ${zGapOf("2026-12-20", once, sonra, 0, "en")!.text}`;
  assert.equal(istekNotuMetni({ status: "revoked", reviewNote: not }, "en"), en);
  assert.doesNotMatch(en, /[ğışçöüİĞŞÇÖÜ]|Aralık|eksik/);
  assert.equal(duz(istekNotu(`Z no boşluğu: ${zGapOf("2026-02-29", { date: "2026-02-28", zNo: "0007" }, { date: "2026-03-02", zNo: "10" }, 0)!.text}`, "en")), "Z number gap: 2 Z reports are missing between Z no. 0007 (28 February) and 10 (2 March)");
  assert.equal(istekNotuMetni({ status: "rejected", reviewNote: not }, "en"), not, "kararın notu yöneticinin sözü");
  assert.equal(istekNotu("Z no boşluğu: elle yazılmış", "en"), "Z no boşluğu: elle yazılmış");
});

test("katalogdaki her not onu yazan dosyada birebir geçer; kapanma notu yazan yerler katalogda", () => {
  const yazanlar = [
    "src/server/cash/requests.ts",
    "src/server/cash/late.ts",
    "src/server/cash/report-store.ts",
    "src/server/cash-outs/requests.ts",
    "src/server/cash-outs/write.ts",
    "src/server/asilpos/gun-sonu.ts",
    "src/server/actions/photos.ts",
    "src/server/actions/special-days.ts",
    "src/server/closed-days.ts",
    "scripts/seed.ts",
  ].map(kaynak);
  const tumu = yazanlar.join("\n");
  for (const tr of Object.values(istekNotuMetin.tr)) assert.ok(tumu.includes(`"${tr}"`), tr);
  assert.ok(tumu.includes("`AsilPOS gün sonu geldi (Z ${z.zNo}${z.receipts > 0 ? ` · ${z.receipts} fiş` : \"\"})`"));
  // Yeni bir kapanma nedeni yazılırsa katalogda da olmalı
  const bilinen = new Set<string>(Object.values(istekNotuMetin.tr));
  const cagrilar = [...tumu.matchAll(/(?:supersede|supersedeClosedRequests|revokeClosedRequests|recheckClosedRequests)\((?:tx|getDb\(\)),[^\n]*/g)].flatMap((m) => [...m[0].matchAll(/"([^"]*)"/g)].map((x) => x[1]).filter((x) => x.includes(" ")));
  assert.ok(cagrilar.length >= 10, String(cagrilar.length));
  assert.deepEqual(cagrilar.filter((x) => !bilinen.has(x)), []);
  // Kapalı işareti kaldıran her yer: notu sabit metinse katalogda, değişkenliyse kataloğun işlevinden ya da yukarıdaki kanıttan
  const kaldiran = [...tumu.matchAll(/(?<!function )(?:clearClosedMark|dropClosedMark|revokeFor)\(tx, ([^\n]*)/g)].map((m) => m[1]);
  assert.ok(kaldiran.length >= 6, String(kaldiran.length));
  for (const c of kaldiran) {
    for (const [, sabit] of c.matchAll(/"([^"]*)"/g)) assert.ok(bilinen.has(sabit), sabit);
    assert.doesNotMatch(c, /`/, `kataloğun dışında kurulan not: ${c}`);
  }
  assert.ok(tumu.includes("zBosluguMetin.tr.kalkti(gap.text)"));
});

test("ekranlar başlığı, durumu ve notu okuyanın dilinde çizer", () => {
  const istekler = kaynak("src/app/panel/kasa/cash-requests.tsx");
  const kapali = kaynak("src/app/panel/kasa/closed-requests.tsx");
  for (const src of [istekler, kapali]) {
    assert.match(src, /istekDurumuMetin\(dil\)\[/);
    assert.match(src, /istekNotuMetni\(/);
    assert.doesNotMatch(src, /STATUS_LABEL/);
  }
  assert.match(istekler, /istekBasligi\(r, dil\)/);
  assert.match(kaynak("src/app/panel/kasa/closed-day.tsx"), /istekNotu\(p\.ended\.note, dil\)/);
});
