// Kabuğun dili (docs/DIL.md): menünün adları, arama paleti, roller, görünüm ve konsolun bölümleri. Türkçe adlar bugünkü
// değerlerdir (bileşenlerin ve ağacın dışa verdiği değerler değişmez); İngilizcesi eksik kalan ad yok.

import assert from "node:assert/strict";
import { test } from "node:test";

import { NAV_GROUPS, NAV_TREE, SECTION_TABS, mobileTitleFor, navAdi, navDilde, paletDilde, paletSayfalari } from "../src/components/panel/nav";
import { NAV_ARAMA_EN, navMetin } from "../src/components/panel/nav-metin";
import { ROLES } from "../src/lib/constants";
import { rolMetin } from "../src/lib/rol-metin";
import { TIPLI_EKRANLAR } from "../src/lib/sube-tipi";
import { temaAdi, temaMetin } from "../src/lib/tema-metin";
import { THEME_OPTIONS } from "../src/lib/theme";
import { KONSOL_SEKMELERI } from "../src/lib/yonetim-host";
import { konsolMetin } from "../src/lib/yonetim-metin";

test("menü: her ad katalogda, İngilizcesi var; Türkçede ağacın kendisi döner", () => {
  const adlar = new Set<string>([
    ...NAV_GROUPS.flatMap((g) => [g.title, ...g.items.map((i) => i.label)]),
    ...NAV_TREE.flatMap((n) => [n.label, ...(n.children ?? []).map((c) => c.label)]),
    ...Object.values(SECTION_TABS).flatMap((s) => s.map((t) => t.label)),
    ...paletSayfalari(() => true).map((p) => p.label),
  ]);
  const katalogda = new Set<string>(Object.values(navMetin.tr));
  assert.deepEqual([...adlar].filter((a) => !katalogda.has(a)), []);
  assert.equal(katalogda.size, Object.keys(navMetin.tr).length, "ad tekil: Türkçesi aynı iki anahtar aynı ada çevrilirdi");
  assert.equal(navDilde(NAV_TREE, "tr"), NAV_TREE);
  const en = navDilde(NAV_TREE, "en");
  assert.deepEqual(en.map((n) => n.id), NAV_TREE.map((n) => n.id));
  assert.equal(en.find((n) => n.id === "bugun")?.label ?? navAdi("Bugün", "en"), "Today");
  assert.equal(navAdi(mobileTitleFor("/panel/kasa"), "en"), "Cash report");
  assert.equal(navAdi("Listede olmayan ad", "en"), "Listede olmayan ad");
});

test("menü adları kapalı ekran kartlarındaki İngilizce adlarla aynı", () => {
  const agac = new Map(paletSayfalari(() => true).map((p) => [p.href, p.label]));
  // Türkçe adı da ağaçtakiyle aynı olanlar (Paraşüt'ün kartı kısa adı yazar)
  const ayrilan = TIPLI_EKRANLAR.filter((e) => agac.get(e.href) === e.ad && navAdi(e.ad, "en") !== e.en).map((e) => `${e.href}: ${navAdi(e.ad, "en")} / ${e.en}`);
  assert.deepEqual(ayrilan, []);
});

test("palet: öteki dilin sözcükleri de bulunur, kişinin dilindekiler ayrı alanda", () => {
  const sayfalar = paletSayfalari(() => true);
  for (const p of sayfalar) if (p.keywords) assert.ok(Object.entries(navMetin.tr).some(([k, v]) => v === p.label && NAV_ARAMA_EN[k as keyof typeof NAV_ARAMA_EN]), `${p.label}: İngilizce arama sözcüğü yok`);
  const tr = paletDilde(sayfalar, "tr").find((p) => p.href === "/panel/giderler")!;
  const en = paletDilde(sayfalar, "en").find((p) => p.href === "/panel/giderler")!;
  const asil = sayfalar.find((p) => p.href === "/panel/giderler")!;
  assert.deepEqual([tr.label, tr.keywords], [asil.label, asil.keywords], "Türkçede ad ve sözcükler bugünkü");
  assert.match(tr.ote!, /\brent\b/);
  assert.match(en.keywords!, /\brent\b/);
  assert.match(en.ote!, /kira/);
});

test("roller, görünüm ve konsol bölümleri: Türkçesi bugünkü adlar", () => {
  assert.equal(rolMetin.tr, ROLES);
  for (const o of THEME_OPTIONS) assert.equal(temaAdi(o.value, temaMetin.tr), o.label);
  assert.deepEqual(KONSOL_SEKMELERI.map((s) => [s.label, s.kisa]), Object.values(konsolMetin.tr.sekme).map((s) => [s.ad, s.kisa]));
});
