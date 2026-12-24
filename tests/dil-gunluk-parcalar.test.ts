/**
 * Günlük işlerin çevrilmiş ekranlarına başka bölümlerden gelen parçalar (docs/DIL.md): Ödemeler'in geri alma penceresi,
 * kart harcamasının nedeni, karaoke ısı haritasının açıklaması, kontrol listesinde sunucunun reddi ve sayının yanındaki
 * birimler. Türkçesi değişmez, İngilizce ekranda İngilizce çıkar.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { createElement, type FunctionComponent, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { odemelerMetin } from "../src/app/panel/hatirlaticilar/odemeler-metin";
import { kontrolMetin } from "../src/app/panel/kontrol/kontrol-metin";
import { belgeMetin } from "../src/app/panel/personel/belge-metin";
import { personelMetin } from "../src/app/panel/personel/personel-metin";
import { sayimFormMetin } from "../src/app/panel/sayim/form-metin";
import { DilSaglayici } from "../src/components/dil/dil-saglayici";
import { listeMetin } from "../src/lib/checklists-metin";
import type { Dil } from "../src/lib/dil";
import { nakitOrtakMetin } from "../src/lib/nakit-ortak-metin";
import { CEVRILEN } from "./helpers/dil-cevrilen.mjs";
import { KOK, tsDosyalari } from "./helpers/dil-katalog";

/** Ekran parçaları `server-only` taşıyan modülleri de yükler: testte boş işaretle */
const sunucuIsareti = createRequire(import.meta.url).resolve("server-only");
createRequire(import.meta.url).cache[sunucuIsareti] = { id: sunucuIsareti, filename: sunucuIsareti, loaded: true, exports: {} } as unknown as NodeJS.Module;

const ciz = (oge: ReactNode, dil?: Dil) => renderToStaticMarkup(dil ? createElement(DilSaglayici as FunctionComponent<{ dil: Dil; children?: ReactNode }>, { dil }, oge) : oge).replace(/\u00a0/g, " ");
const yazi = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;

test("Ödemeler: geri almanın geçmiş ay onayı ekranın dilinde; Tedarikçiler'de (dil kökü yok) Türkçe", async () => {
  const { EntryConfirm } = await import("../src/app/panel/tedarikciler/[cari]/entry-confirm");
  const pencere = (dil?: Dil) =>
    yazi(
      ciz(
        createElement(EntryConfirm, {
          title: "T",
          description: "D",
          confirmLabel: "OK",
          initialPast: [
            { month: "2026-11", delta: 1250.5 },
            { month: "2026-10", delta: -40 },
            { month: "2026-09", delta: 0, moved: 12 },
          ],
          run: async () => ({ ok: true as const, data: { needs: null } }),
          onDone: () => {},
          onClose: () => {},
        }),
        dil,
      ),
    );
  const en = pencere("en");
  assert.doesNotMatch(en, TURKCE);
  assert.match(en, /November 2026 expenses go up by 1,250\.50 ₺ \(past month\)/);
  assert.match(en, /October 2026 expenses go down by 40\.00 ₺/);
  assert.match(en, /September 2026 expenses: 12\.00 ₺ moves to another category/);
  assert.match(en, /closed figures of November 2026, October 2026, September 2026 will change/);
  assert.match(en, /\|Cancel\|/);
  const tr = pencere();
  assert.match(tr, /Kasım 2026 gideri 1\.250,50 ₺ artar \(geçmiş ay\) · Ekim 2026 gideri 40,00 ₺ azalır \(geçmiş ay\) · Eylül 2026 gideri: 12,00 ₺ başka kategoriye geçer/);
  assert.match(tr, /kapanmış rakamlarının değişeceğini biliyorum/);
  assert.match(tr, /\|Vazgeç\|/);
  assert.equal(pencere("tr"), tr);
});

test("karaoke ısı haritası: açıklamadaki yüzdeler ekranın dilinde", async () => {
  const { Heatmap } = await import("../src/app/panel/karaoke/doluluk/heatmap");
  const cizim = (dil: Dil) => {
    const hucre = { bucket: 0 as const, number: "", label: "", detail: "", open: true, outside: false };
    const view = { hours: [{ hour: 18, label: "18:00", short: "18" }], rows: Array.from({ length: 7 }, () => [hucre]), outsideNote: null, overlapNote: null };
    return yazi(ciz(createElement(Heatmap, { view, hours: { open: 1080, close: 1440 } } as never), dil));
  };
  assert.match(cizim("en"), /\|0%\|1–24%\|25–49%\|50–74%\|75\+%\|/);
  assert.match(cizim("tr"), /\|%0\|%1–24\|%25–49\|%50–74\|%75\+\|/);
});

test("sayının yanındaki birim İngilizcede 1 için tekil; Türkçesi sayıyla değişmez", () => {
  const birimler = (dil: Dil) => [odemelerMetin(dil).odeme, odemelerMetin(dil).gun, odemelerMetin(dil).hatirlatici2, personelMetin(dil).kisi, sayimFormMetin(dil).form.kalemBirimi];
  assert.deepEqual(birimler("en").map((f) => [f(1), f("1"), f(0), f(3)]), [
    ["payment", "payment", "payments", "payments"],
    ["day", "day", "days", "days"],
    ["reminder", "reminder", "reminders", "reminders"],
    ["person", "person", "people", "people"],
    ["item", "item", "items", "items"],
  ]);
  assert.deepEqual(birimler("tr").map((f) => [f(1), f(3)]), ["ödeme", "gün", "hatırlatıcı", "kişi", "kalem"].map((x) => [x, x]));
  assert.deepEqual([kontrolMetin.en.madde("0", "1", ""), kontrolMetin.en.madde("1", "3", " · x")], ["0 / 1 item", "1 / 3 items · x"]);
  assert.deepEqual([kontrolMetin.en.madde3("0", "1"), kontrolMetin.en.madde3("1", "3")], ["0 / 1 item", "1 / 3 items"]);
  assert.deepEqual([kontrolMetin.tr.madde("0", "1", ""), kontrolMetin.tr.madde3("1", "3")], ["0 / 1 madde", "1 / 3 madde"]);
});

test("çevrilmiş ekran kopyalama düğmesine kopyalanamadı bildirimini kendi dilinde verir", () => {
  const cevrilen = (yol: string) => (CEVRILEN as string[]).some((c) => yol === c || yol.startsWith(`${c}/`));
  const cagiran = tsDosyalari("src").filter((yol) => cevrilen(yol) && /\buseCopied\(/.test(readFileSync(join(KOK, yol), "utf8")));
  assert.ok(cagiran.includes("src/app/panel/hatirlaticilar/payment-list-sheet.tsx"));
  for (const yol of cagiran) assert.match(readFileSync(join(KOK, yol), "utf8"), /useCopied\(\{[^}]*\bhata:/, yol);
  assert.equal(odemelerMetin.tr.kopyalanamadi, "Kopyalanamadı; metni basılı tutup elle kopyalayın");
  assert.doesNotMatch(odemelerMetin.en.kopyalanamadi, TURKCE);
});

test("SGK İngilizce ekranda ilk geçtiği yerde açıklanır: Ödemeler, Nakit planı, Personel belgeleri", () => {
  for (const s of [odemelerMetin.en.kiraVergiSgkMaas, belgeMetin.en.hijyenEgitimiSaglikRaporu, nakitOrtakMetin.en.firmaVergiNotu, nakitOrtakMetin.en.sgkPrimi, nakitOrtakMetin.en.sgkPrimleri, nakitOrtakMetin.en.sgk, nakitOrtakMetin.en.vergiVeSgk])
    assert.match(s, /social security \(SGK\)|SGK social security/i);
});

test("kontrol listesi: sunucunun reddi iki dilde de alanının altında", async () => {
  const { fieldOf, itemFieldOf } = await import("../src/app/panel/kontrol/duzenle/hata-alani");
  for (const m of [listeMetin.tr, listeMetin.en]) {
    assert.equal(fieldOf(m.buAddaBirListe), "name");
    assert.equal(fieldOf(m.sonSaatBaslangictanSonra), "dueAt");
    assert.equal(fieldOf(m.aralikEnAz15), "dueAt");
    assert.equal(fieldOf(m.saati0800Biciminde), "opensAt");
    assert.equal(fieldOf(m.enAzBirGun), "weekdays");
    assert.equal(fieldOf(m.subeBulunamadiYaDa), "branchId");
    assert.equal(fieldOf(m.listeBulunamadiSayfayiYenileyin), null);
    assert.equal(itemFieldOf(m.enAzEnCoktan, 5), "range");
    assert.equal(itemFieldOf(m.sinir100Ile1000, 5), "max");
    assert.equal(itemFieldOf(m.sinir100Ile1000, -101), "min");
    assert.equal(itemFieldOf(m.sayiYazin, null), "max");
    assert.equal(itemFieldOf(m.maddeBulunamadiSayfayiYenileyin, 5), null);
  }
  // Boş ve uzun ad: ortak kalıp, alanın adıyla başlar
  for (const s of ["Liste adı gerekli", "Liste adı çok uzun", "Checklist name is required", "Checklist name is too long"]) assert.equal(fieldOf(s), "name", s);
  for (const s of ["Madde adı gerekli", "Madde adı çok uzun", "Item name is required", "Item name is too long"]) assert.equal(itemFieldOf(s, null), "label", s);
});
