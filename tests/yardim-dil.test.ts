/**
 * Personelin Yardım'ı iki dilde (docs/DIL.md › Uzun yardım metni): İngilizcesi (ingilizce.tsx) Türkçesiyle (content.tsx,
 * mudur.tsx, magaza-kasa.tsx) aynı adımları, soruları, menü yollarını ve sayıları taşır; Türkçe sözcük kalmaz
 */

import assert from "node:assert/strict";
import { Children, isValidElement, type ReactNode } from "react";
import { test } from "node:test";

import { textOf } from "../src/app/panel/yardim/faq-build";
import { forKasa } from "../src/app/panel/yardim/kasa-metni";
import { staffPathOf } from "../src/app/panel/yardim/nav-paths";
import { STAFF_FAQ_GROUPS, STAFF_ROUTINE, staffHelpFor, staffPathText } from "../src/app/panel/yardim/personel/content";
import { mudurIsleri, yardimDilde } from "../src/app/panel/yardim/personel/dilde";
import { SORU_EN } from "../src/app/panel/yardim/personel/ingilizce";
import { magazaKasaSorulari, magazaMudurIsleri } from "../src/app/panel/yardim/personel/magaza-kasa";
import { MANAGER_HELP } from "../src/app/panel/yardim/personel/mudur";
import type { BranchRow } from "../src/lib/branches";
import { turkceKalanlar } from "../src/lib/dil/terimler";
import { TURKCE_ASCII } from "../src/lib/dil/turkce-ascii";

const TR = staffHelpFor(() => true);
const EN = yardimDilde(TR, "en");
const metin = (n: ReactNode) => textOf(n, staffPathText).replace(/\s+/g, " ").trim();
/** Fişin üstünde yazan satırlar: fişteki gibi durur */
const FISTEKI = /NET SATIŞ|TOPLAM|K\.KARTI|Z RAPORU/g;

/** Gövdedeki menü yolları (sırasız) */
function yollar(n: ReactNode): string[] {
  const out: string[] = [];
  const gez = (x: ReactNode): void =>
    Children.forEach(x, (c) => {
      if (!isValidElement<{ href?: string; children?: ReactNode }>(c)) return;
      if (c.props.href) out.push(c.props.href);
      gez(c.props.children);
    });
  gez(n);
  return out.sort();
}
/** Metindeki sayılar (saat, gün, dakika; "1,5" ile "1.5" aynı), sırasız ve tekrarsız */
const sayilar = (s: string) => [...new Set(s.replace(/(\d),(\d)/g, "$1.$2").match(/\d+(?:[.:]\d+)?/g) ?? [])].sort();

const TUR = [
  ...TR.routine.map((r, i) => ({ ad: r.title, tr: r.body, en: EN.routine[i].body, baslik: EN.routine[i].title })),
  ...TR.groups.flatMap((g, i) => g.items.map((f, j) => ({ ad: f.id, tr: f.a, en: EN.groups[i].items[j].a, baslik: EN.groups[i].items[j].q }))),
  ...MANAGER_HELP.map((m, i) => ({ ad: m.title, tr: m.body, en: mudurIsleri("en")[i].body, baslik: mudurIsleri("en")[i].title })),
];

test("Türkçesi olduğu gibi; İngilizcede aynı adımlar, sorular ve bağlantılar, hepsinin karşılığı var", () => {
  assert.equal(yardimDilde(TR, "tr"), TR);
  assert.equal(mudurIsleri("tr"), MANAGER_HELP);
  assert.deepEqual(EN.routine.map((r) => [r.href, r.icon]), STAFF_ROUTINE.map((r) => [r.href, r.icon]));
  assert.deepEqual(EN.groups.map((g) => g.items.map((f) => [f.id, f.links?.map((l) => l.href)])), STAFF_FAQ_GROUPS.map((g) => g.items.map((f) => [f.id, f.links?.map((l) => l.href)])));
  assert.deepEqual(Object.keys(SORU_EN).sort(), STAFF_FAQ_GROUPS.flatMap((g) => g.items.map((f) => f.id)).sort());
  for (const g of EN.groups) for (const f of g.items) for (const l of f.links ?? []) assert.ok(l.label, `${f.id}: ${l.href}`);
  for (const t of TUR) assert.ok(t.baslik && metin(t.en) && metin(t.en) !== metin(t.tr), t.ad);
});

test("gövdeler aynı şeyi söyler: menü yolları ve koddan gelen sayılar iki dilde aynı, uzunluk sınırı içinde", () => {
  for (const t of TUR) {
    assert.deepEqual([...new Set(yollar(t.en))], [...new Set(yollar(t.tr))], `${t.ad}: menü yolları`);
    assert.deepEqual(sayilar(metin(t.en)), sayilar(metin(t.tr)), `${t.ad}: sayılar`);
    assert.ok(metin(t.en).length <= 1000, `${t.ad}: ${metin(t.en).length} harf`);
  }
  // ModPOS'suz şubede aynı parça düşer
  const kasasiz = (n: ReactNode) => metin(forKasa(n, { modpos: false, names: [] }));
  for (const t of TUR) assert.equal(kasasiz(t.en) === metin(t.en), kasasiz(t.tr) === metin(t.tr), t.ad);
});

test("İngilizcede Türkçe harf ve sözcük yok; menü adları İngilizce menüdeki gibi", () => {
  const hepsi = [...TUR.map((t) => `${t.baslik} ${metin(t.en)}`), ...EN.groups.flatMap((g) => [g.title, ...g.items.flatMap((f) => f.links?.map((l) => l.label) ?? [])])];
  for (const s of hepsi) assert.deepEqual(turkceKalanlar(s.replace(FISTEKI, ""), TURKCE_ASCII), [], s.slice(0, 80));
  assert.deepEqual(staffPathOf("/panel/sayim", "en"), ["Stock", "Ingredient stock count"]);
  assert.deepEqual(staffPathOf("/panel/kontrol/gecmis", "en"), ["Checklists", "History"]);
  assert.deepEqual(staffPathOf("/panel/kasa/fiyatlar", "en"), ["Today", "Prices on the till"]);
  assert.deepEqual(staffPathOf("/panel/hesap", "en"), ["My account"]);
});

test("mağazada İngilizce: kafe sözcüğü ve kafenin işi yok, Türkçesi ayrı kalır", () => {
  const sube: BranchRow = { id: "ornek", name: "Örnek", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 0, country: "TR", currency: "TRY", businessType: "perakende", sector: "ev_yasam", locale: "tr" };
  const kafe = /caf[eé]|\bwaste|\bcomp|karaoke|recipe|bar screen/i;
  const sorular = magazaKasaSorulari(sube, () => true, "en").flatMap((g) => g.items);
  assert.deepEqual(sorular.map((f) => f.id), magazaKasaSorulari(sube, () => true).flatMap((g) => g.items.map((f) => f.id)));
  for (const f of sorular) assert.doesNotMatch(`${f.q} ${metin(f.a)}`, kafe, f.id);
  assert.match(metin(sorular.find((f) => f.id === "kasa-kapali")!.a), /Store was closed/);
  for (const m of magazaMudurIsleri(sube, "en")) assert.doesNotMatch(`${m.title} ${metin(m.body)}`, kafe, m.href);
  assert.match(metin(magazaMudurIsleri(sube)[0].body), /mağaza kapalıydı/);
});
