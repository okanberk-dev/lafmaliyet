// Genel bakış, Satışlar ve Gelir-gider yabancı para birimli şubede (P10a; docs/PARA-BICIMI.md › P10a), saf kısım:
// - üç ekran "hazir"; ağaçları tutarı Türk lirasıyla yazmaz (hazirEkranBulgulari boş, istisnalar `// para-ağacı:` ile);
// - KES biçimi kuruşsuz, "₺" ya da " TL" yok: sayaç, Genel bakış'ın iki kartının dökümü, ay bilgisi formunun yazısı;
// - TRY'de yeni sayaç (ParaCounter) Türkiye'nin eski sayacıyla (TlCounter) bayt bayt aynı;
// - notlar ve Gelir-gider'in yabancı şubede çizilen satırları (Türkiye'ye özgü satırlar düşer).
// Veritabanıyla çizim ve eylemler: tests/yabanci-rapor-db.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { yabanciGunlukDokumu, yabanciPosDokumu } from "../src/app/panel/genel-bakis-yabanci";
import { fieldShown } from "../src/app/panel/satislar/sales-logic";
import { ParaCounter, TlCounter } from "../src/components/ui/animated-counter";
import { ALL_BRANCHES } from "../src/lib/branches";
import { EKRAN_PARA_SINIFI, ekranParadaAcik, PARA_HAZIR } from "../src/lib/ekran-para";
import { paraBicimi } from "../src/lib/format";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { kdvHaricNotu, paraBirimiAdi, subeYeri, yabanciPnlSatiriMi, yabanciParada } from "../src/lib/yabanci-rapor";

import { bulguMetni, hazirEkranBulgulari } from "./helpers/para-agaci";

const EKRANLAR = ["/panel", "/panel/satislar", "/panel/gelir-gider"] as const;
const KES = paraBicimi("KES");
const TL_IZI = /₺|\bTL\b/;

test("üç ekran hazır: Kenya şubesinde açık, ağaçta Türk lirasıyla yazan kod yok", () => {
  for (const href of EKRANLAR) {
    assert.equal(EKRAN_PARA_SINIFI[href]?.sinif, "hazir", href);
    assert.ok(PARA_HAZIR.includes(href), href);
    assert.equal(ekranParadaAcik(href, "KES", { businessType: "kafe", country: "KE" }), true, `${href}: Kenya kafesinde açık`);
    assert.equal(ekranParadaAcik(href, "TRY", { businessType: "kafe", country: "TR" }), true, `${href}: Türkiye şubesinde açık`);
    assert.deepEqual(hazirEkranBulgulari(`src/app${href}/page.tsx`).map(bulguMetni), [], href);
  }
});

test("sayaç: TRY'de Türkiye'nin sayacıyla bayt bayt aynı; KES kuruşsuz, ₺ yok", () => {
  for (const value of [0, 12_500, -57_065, 1_234.5, null]) {
    for (const digits of [0, 2]) {
      for (const kind of ["tl", "num"] as const) {
        const yeni = renderToStaticMarkup(createElement(ParaCounter, { value, birim: "TRY", kind, digits }));
        assert.equal(yeni, renderToStaticMarkup(createElement(TlCounter, { value, kind, digits })), `${value} ${kind} ${digits}`);
      }
    }
  }
  const kes = renderToStaticMarkup(createElement(ParaCounter, { value: 5_260.75, birim: "KES", digits: 2 }));
  assert.doesNotMatch(kes, TL_IZI);
  assert.match(kes, /5\.261/, "KES kuruşsuz yuvarlanır");
  assert.match(kes, / KES/);
  assert.doesNotMatch(kes, /5\.260,75|5\.261,/);
});

test("Genel bakış'ın iki kartının dökümü şilinle (KDV dahil), ₺ yok", () => {
  const d = {
    month: "2026-11",
    monthState: "running" as const,
    dailyPosAvg: 111_111,
    info: { posRevenue: 777_777, openDays: 7, discounts: 1_500, offRevenue: 2_000, sources: {} },
  } as unknown as Parameters<typeof yabanciGunlukDokumu>[0];
  const pos = yabanciPosDokumu(d, KES);
  const gunluk = yabanciGunlukDokumu(d, KES);
  const yazi = JSON.stringify([pos, gunluk]);
  assert.doesNotMatch(yazi, TL_IZI);
  assert.match(yazi, /777\.777\\u00a0KES|777\.777 KES/);
  assert.equal(gunluk.totalDisplay, "111.111 KES");
  assert.ok(pos.description?.includes("KDV hariç ciro bu şubede henüz hesaplanmıyor"));
  // KDV satırı yok (Türk KDV'si P11)
  assert.doesNotMatch(yazi, /KDV hariç ciro"|KDV tutarı|%10|%20/);
});

test("Satışlar'ın ay bilgisi şubenin biçimiyle; Türkiye'de bugünkü yazı", () => {
  assert.equal(fieldShown("posRevenue", 52_600, KES), "52.600 KES");
  assert.equal(fieldShown("posRevenue", 52_600, ANA_PARA_BICIMI), ANA_PARA_BICIMI.money(52_600));
  assert.equal(fieldShown("openDays", 20, KES), "20 gün");
});

test("notlar: yer şubenin ülkesi, para biriminin adı; ₺ ya da TL yazılmaz", () => {
  const subeler = [
    { id: "nairobi", country: "KE" },
    { id: "tuzla", country: "TR" },
    { id: "eski", country: undefined },
  ];
  assert.equal(subeYeri("nairobi", subeler), "Kenya şubesinde");
  assert.equal(subeYeri(ALL_BRANCHES, subeler), "Bu şubede");
  assert.equal(subeYeri("eski", subeler), "Bu şubede");
  assert.equal(subeYeri("yok", subeler), "Bu şubede");
  assert.equal(paraBirimiAdi(null), "şubenin para birimi");
  assert.equal(paraBirimiAdi("XYZ"), "XYZ");
  for (const ekran of ["genel-bakis", "satislar", "gelir-gider"] as const) {
    const n = kdvHaricNotu(ekran, "Kenya şubesinde", "KES");
    assert.equal(n.title, "Kenya şubesinde KDV hariç rakamlar henüz hesaplanmıyor");
    assert.ok(n.text.startsWith(ekran === "satislar" ? `Satırlar ${paraBirimiAdi("KES")} ile` : `Tutarlar ${paraBirimiAdi("KES")} ile`), n.text);
    assert.doesNotMatch(`${n.title} ${n.text}`, TL_IZI);
  }
  // Yabancı: ana para biriminden başka; "Tümü" ve Türkiye şubesi (TRY ya da boş) değil
  assert.equal(yabanciParada("KES"), true);
  assert.equal(yabanciParada("TRY"), false);
  assert.equal(yabanciParada(null), false);
});

test("Gelir-gider yabancı şubede: yalnız ciro, şubenin sabit giderleri ve harcamaları; Türkiye'ye özgü satırlar düşer", () => {
  for (const key of ["revenue", "fixed:12", "expense:3"]) assert.equal(yabanciPnlSatiriMi(key), true, key);
  const dusen = ["revenueNet", "revenue:total", "site:sales", "purchase:1", "stock:open", "cogs", "personnel:net", "personnel:sgk", "stopaj:4", "commission", "manual:Kanıt", "expenses", "profit", "fixed:shared", "expense:"];
  for (const key of dusen) assert.equal(yabanciPnlSatiriMi(key), false, key);
});
