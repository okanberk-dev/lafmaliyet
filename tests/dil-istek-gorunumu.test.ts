// Personelin kendi isteği okuyanın dilinde (docs/DIL.md › Saklanan metin): başlık ve sistemin notu veritabanında Türkçe
// durur (zil, işlem geçmişi), İsteklerim ve Kapalı gün bildirimlerim ekranda çevirir. Yöneticinin yazdığı not çevrilmez.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { cashOutRequestTitle, photoRemovalTitle } from "../src/lib/cash-out-requests";
import { correctionTitle, deleteTitle, lateTitle } from "../src/lib/cash-requests";
import { closedEndedTitle, closedTitle, openingText, zGapOf } from "../src/lib/closed-days";
import { istekBasligi, istekNotu, istekNotuMetni } from "../src/lib/istek-gorunumu";
import { istekNotuMetin, kapaliOlayMetin } from "../src/lib/istek-notu-metin";
import { yukluBaslik } from "../src/lib/istek-yuk-basligi";
import { kapaliOlayAyrintisi } from "../src/lib/kapali-olay";
import { karaokeDeleteTitle } from "../src/lib/karaoke/timer-requests";
import { paraBicimi } from "../src/lib/format";
import { specialSummary, type SpecialDay } from "../src/lib/ozel-gun";
import { longDateTR } from "../src/lib/reminders";
import type { StaffRequestKind } from "../src/lib/staff-requests";
import { lateWasteTitle, wasteDeleteTitle } from "../src/lib/waste-requests";

import { turkceSozler } from "./helpers/ileti-ingilizce";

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

test("zayi, ikram ve karaoke isteğinin bildirimdeki başlığı: Türkçede saklanan, İngilizcede yükten kalem, miktar ve gün", () => {
  const p = { kind: "zayi" as const, name: "Latte M", qty: 2, unit: "adet", date: GUN };
  const kayit = { reason: null, note: null, createdBy: 1, createdByName: "Ann", createdAt: `${GUN}T10:00:00Z` };
  const sut = { ...p, kind: "ikram" as const, name: "Milk", qty: 1.5, unit: "LT" };
  const oturum = { sessionId: 1, startsAt: "2026-10-22T18:00:00Z", endsAt: "2026-10-22T20:00:00Z", extraMinutes: 0, guests: null, endedAt: null, endedBy: null, createdBy: null };
  const satirlar: [StaffRequestKind, string, unknown, string][] = [
    ["zayi-gec", lateWasteTitle(p), p, "Late waste: 2× Latte M · 22 October"],
    ["zayi-gec", lateWasteTitle(sut), sut, "Late comp: Milk 1.5 LT · 22 October"],
    ["zayi-sil", wasteDeleteTitle(p), { entryId: 3, entry: { ...p, ...kayit } }, "Waste deletion: 2× Latte M · 22 October"],
    ["zayi-sil", wasteDeleteTitle(sut), { entryId: 3, entry: { ...sut, ...kayit } }, "Comp deletion: Milk 1.5 LT · 22 October"],
    ["karaoke-sil", karaokeDeleteTitle(oturum), oturum, "Karaoke timer deletion · 22 Oct 21:00–23:00"],
  ];
  for (const [kind, title, payload, en] of satirlar) {
    assert.equal(yukluBaslik({ kind, title, day: GUN, payload }, "tr"), title);
    assert.equal(duz(yukluBaslik({ kind, title, day: GUN, payload }, "en")).replace("Thu 22 Oct", "22 Oct"), en);
  }
  // Yükü okunamayan istek tür ve günle; öteki türler istekBasligi'nin metniyle
  assert.equal(duz(yukluBaslik({ kind: "zayi-gec", title: "Geç zayi", day: GUN, payload: {} }, "en")), "Late waste / comp · 22 October");
  assert.equal(yukluBaslik({ kind: "karaoke-sil", title: "Karaoke", day: null, payload: null }, "en"), "Karaoke timer deletion");
  assert.equal(duz(yukluBaslik({ kind: "kasa-gec", title: lateTitle(GUN), day: GUN, payload: {} }, "en")), "Late cash report · 22 October");
  assert.match(kaynak("src/server/staff-requests/push.ts"), /yukluBaslik\(/);
  assert.match(kaynak("src/server/staff-requests/digest.ts"), /istekBasliklari\(getDb\(\), rows, dil\)/);
});

test("kapalı gün olayının saklanan ayrıntısı zilde okuyanın dilinde: gün, şube, neden, kapalı kalan şubeler", () => {
  const gun = longDateTR("2026-11-24");
  const m = kapaliOlayMetin.tr;
  const bosluk = zGapOf("2026-12-20", { date: "2026-12-19", zNo: "100" }, { date: "2026-12-21", zNo: "102" }, 0)!.text;
  const acilis = openingText({ date: "2026-11-23", carry: 2_000 }, { date: "2026-11-25", opening: 765.5 }, paraBicimi("TRY"))!.text;
  const olaylar: [string, string, string][] = [
    [m.kaldirildi(gun, "kasa raporu girildi"), "24 Kasım Salı · kasa raporu girildi", "Tuesday 24 November · the cash report was entered"],
    [m.kaldirildi(gun, "AsilPOS gün sonu geldi (Z 41 · 97 fiş)"), "24 Kasım Salı · AsilPOS gün sonu geldi (Z 41 · 97 fiş)", "Tuesday 24 November · The AsilPOS end of day arrived (Z 41 · 97 receipts)"],
    [m.kaldirildi(gun, `${m.subede("Marina", "AsilPOS gün sonu geldi (Z 41 · 97 fiş)")} · ${m.kapaliKalan("Tuzla, Nairobi")}`), "24 Kasım Salı · Marina: AsilPOS gün sonu geldi (Z 41 · 97 fiş) · Tuzla, Nairobi kapalı kalıyor", "Tuesday 24 November · Marina: The AsilPOS end of day arrived (Z 41 · 97 receipts) · still closed: Tuzla, Nairobi"],
    [m.kaldirildi(gun, m.subede("Marina", `Z no boşluğu: ${bosluk}`)), `24 Kasım Salı · Marina: Z no boşluğu: ${duz(bosluk)}`, "Tuesday 24 November · Marina: Z number gap: 1 Z report is missing between Z no. 100 (19 December) and 102 (21 December)"],
    [m.araligaRapor(gun), "Kapalı aralığın içindeki 24 Kasım Salı gününe rapor girildi; aralık sürüyorsa Kasa raporu › İleri tarihli kapalı günler'den düzeltin", "A report was entered for Tuesday 24 November, inside a closed period; if the period isn’t over, correct it under Cash report › Upcoming closed days"],
    [m.araligaKanit(gun, "AsilPOS gün sonu geldi (Z 41)"), "Kapalı aralığın içindeki 24 Kasım Salı günü için AsilPOS gün sonu geldi (Z 41); aralık sürüyorsa Kasa raporu › İleri tarihli kapalı günler'den düzeltin", "Tuesday 24 November, inside a closed period: The AsilPOS end of day arrived (Z 41); if the period isn’t over, correct it under Cash report › Upcoming closed days"],
    [m.araligaBosluk(gun, bosluk), `24 Kasım Salı kapalı işaretli ama ${duz(bosluk)}; aralık sürüyorsa Kasa raporu › İleri tarihli kapalı günler'den düzeltin`, "Tuesday 24 November is marked closed, but 1 Z report is missing between Z no. 100 (19 December) and 102 (21 December); if the period isn’t over, correct it under Cash report › Upcoming closed days"],
    [m.acilis(gun, acilis), "24 Kasım Salı kapalı işaretli; 25 Kasım açılışı 23 Kasım devriyle tutmuyor: 1.234,50 ₺ az", "Tuesday 24 November is marked closed; 25 November opening against the 23 November carry-over: doesn’t match, 1,234.50 ₺ under"],
  ];
  for (const [saklanan, tr, en] of olaylar) {
    assert.equal(duz(saklanan), tr);
    assert.equal(kapaliOlayAyrintisi(saklanan, "tr"), saklanan, "Türkçede kayıt olduğu gibi");
    assert.equal(duz(kapaliOlayAyrintisi(saklanan, "en")), en);
    assert.deepEqual(turkceSozler(kapaliOlayAyrintisi(saklanan, "en")), []);
  }
  // Tanınmayan eski yazım: Türkçe metin çıkmaz, kaydın yeri söylenir
  assert.equal(kapaliOlayAyrintisi("24 Kasım: elle yazılmış", "en"), kapaliOlayMetin.en.tanimsiz);
  assert.equal(kapaliOlayAyrintisi("", "en"), "");
  // Yazan yer kataloğun işlevlerini kullanır: ayrıntı ve okuyan kalıp ayrışmaz
  const yazan = kaynak("src/server/closed-days.ts");
  for (const k of ["kaldirildi", "subede", "kapaliKalan", "araligaRapor", "araligaKanit", "araligaBosluk", "acilis"]) assert.ok(yazan.includes(`kapaliOlayMetin.tr.${k}(`), k);
});

test("personelin özel gününün saklanan ayrıntısı okuyanın dilinde; adı yazıldığı gibi", () => {
  const d = (o: Partial<SpecialDay>) => ({ dateFrom: "2026-10-25", dateTo: "2026-10-25", kind: "derbi" as const, title: "Fener – Cimbom (final)", effect: 0.15, ...o });
  const satirlar: [ReturnType<typeof d>, string, string][] = [
    [d({}), "25 Ekim Pazar · Fener – Cimbom (final) (Derbi / maç, +%15)", "Sunday 25 October · Fener – Cimbom (final) (Derby / match, +15%)"],
    [d({ dateTo: "2026-10-28", kind: "avm", effect: -0.3 }), "25–28 Ekim · Fener – Cimbom (final) (AVM etkinliği, −%30)", "25–28 October · Fener – Cimbom (final) (Mall event, −30%)"],
    [d({ dateTo: "2026-11-02", kind: "kampanya", effect: 0 }), "25 Ekim – 2 Kasım · Fener – Cimbom (final) (Kampanya, etkisi bilinmiyor)", "25 October – 2 November · Fener – Cimbom (final) (Campaign, effect unknown)"],
    [d({ kind: "diger", effect: 0 }), "25 Ekim Pazar · Fener – Cimbom (final) (Diğer, etkisi bilinmiyor)", "Sunday 25 October · Fener – Cimbom (final) (Other, effect unknown)"],
    [d({ kind: "kapali", effect: -1 }), "25 Ekim Pazar · Fener – Cimbom (final) (Kafe kapalı)", "Sunday 25 October · Fener – Cimbom (final) (Café closed)"],
  ];
  for (const [gun, tr, en] of satirlar) {
    assert.equal(duz(specialSummary(gun)), tr);
    assert.equal(kapaliOlayAyrintisi(specialSummary(gun), "tr"), specialSummary(gun));
    assert.equal(duz(kapaliOlayAyrintisi(specialSummary(gun), "en")), en);
    assert.equal(specialSummary(gun, "en"), kapaliOlayAyrintisi(specialSummary(gun), "en"));
  }
});
