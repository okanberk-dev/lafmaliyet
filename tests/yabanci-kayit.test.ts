// Sabit giderler, Aylık harcamalar, Zayi & ikram ve Kayıp önleme yabancı para birimli şubede (P10b; docs/PARA-BICIMI.md ›
// P10b), saf kısım:
// - dört ekran "hazir", Kenya'da açık; ağaçları tutarı Türk lirasıyla yazmaz (hazirEkranBulgulari boş, istisnalar
//   `// para-ağacı:` ile). Şube karşılaştırma, İşçilik / ciro ve Kaçak raporu "para" kalır;
// - notlar ve ret metinleri sade Türkçe, "₺" ya da " TL" yazmaz, para biriminin adını söyler;
// - yabancı şubenin bölüm toplamı kira stopajını saymaz (Türkiye'nin vergisi), Türkiye'de bugünkü gibi sayar;
// - Kayıp önleme'nin sekmeleri yabancı şubede tek kalır (çizilmez).
// Veritabanıyla çizim ve eylemler: tests/yabanci-kayit-db.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { fixedSectionTotals } from "../src/app/panel/giderler/section-totals";
import { sectionTabsFor } from "../src/components/panel/nav";
import { createModel, rentStopajOf } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import { EKRAN_PARA_SINIFI, ekranParadaAcik, PARA_HAZIR } from "../src/lib/ekran-para";
import {
  BASKA_PARA_KAYDI,
  YABANCI_GIDER_ALANI,
  YABANCI_ISLETME_GENELI,
  YABANCI_SABIT_HUCRESI,
  YABANCI_ZAYI_ISTEGI,
  yabanciKayitNotu,
  type YabanciKayitEkrani,
} from "../src/lib/yabanci-rapor";

import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";
import { bulguMetni, hazirEkranBulgulari } from "./helpers/para-agaci";

const EKRANLAR = ["/panel/giderler", "/panel/harcamalar", "/panel/zayi", "/panel/raporlar/kayip"] as const;
const PARA_KALAN = ["/panel/raporlar", "/panel/raporlar/iscilik", "/panel/raporlar/kacak"] as const;
const TL_IZI = /₺|\bTL\b/;
const KAFE_KE = { businessType: "kafe" as const, country: "KE" };
const KAFE_TR = { businessType: "kafe" as const, country: "TR" };

test("dört ekran hazır: Kenya kafesinde açık, ağaçta Türk lirasıyla yazan kod yok", () => {
  for (const href of EKRANLAR) {
    assert.equal(EKRAN_PARA_SINIFI[href]?.sinif, "hazir", href);
    assert.ok(PARA_HAZIR.includes(href), href);
    assert.equal(EKRAN_PARA_SINIFI[href].isletmeGeneli, undefined, `${href} işletme geneli değil`);
    assert.equal(ekranParadaAcik(href, "KES", KAFE_KE), true, `${href}: Kenya kafesinde açık`);
    assert.equal(ekranParadaAcik(href, "TRY", KAFE_TR), true, `${href}: Türkiye şubesinde açık`);
    assert.deepEqual(hazirEkranBulgulari(`src/app${href}/page.tsx`).map(bulguMetni), [], href);
  }
});

test("Şube karşılaştırma, İşçilik / ciro ve Kaçak raporu para biriminde kapalı kalır (Türkiye karşılaştırması, bordro, reçete)", () => {
  for (const href of PARA_KALAN) {
    assert.equal(EKRAN_PARA_SINIFI[href]?.sinif, "para", href);
    assert.equal(ekranParadaAcik(href, "KES", KAFE_KE), false, href);
    assert.equal(ekranParadaAcik(href, "TRY", KAFE_TR), true, href);
  }
  // Raporlar'ın sekmeleri: Kenya'da yalnız Kayıp önleme kalır, tek sekme çizilmez; Türkiye'de dördü
  assert.deepEqual(sectionTabsFor("raporlar", "admin", { businessType: "kafe", country: "KE" } as never, "KES"), []);
  assert.equal(sectionTabsFor("raporlar", "admin", null, "TRY").length, 4);
});

test("notlar: yer şubenin ülkesi, para biriminin adı; ₺ ya da TL yazılmaz", () => {
  for (const ekran of ["giderler", "harcamalar", "zayi", "kayip"] as YabanciKayitEkrani[]) {
    const n = yabanciKayitNotu(ekran, "Kenya şubesinde", "KES");
    assert.ok(n.title.startsWith("Kenya şubesinde"), ekran);
    assert.match(n.text, /Kenya şilini ile/, ekran);
    assert.doesNotMatch(`${n.title} ${n.text}`, TL_IZI, ekran);
    // Para dönüşümü yok: "çevrildi", "kur" gibi bir söz yok
    assert.doesNotMatch(n.text, /çevril|kurla|döviz/, ekran);
  }
  // Bilinmeyen para birimi kodu: kodun kendisi
  assert.match(yabanciKayitNotu("harcamalar", "Bu şubede", "XYZ").text, /XYZ ile/);
  for (const m of [BASKA_PARA_KAYDI, YABANCI_ISLETME_GENELI, YABANCI_GIDER_ALANI, YABANCI_ZAYI_ISTEGI, YABANCI_SABIT_HUCRESI]) {
    assert.doesNotMatch(m, TL_IZI, m);
    assert.ok(m.endsWith("."), `${m}: cümle`);
  }
});

test("bölüm toplamı: yabancı şubede kira stopajı sayılmaz; Türkiye'de bugünkü gibi sayılır", () => {
  const data: SeedData = JSON.parse(readFileSync(join(__dirname, "fixtures/baslangic/veri.json"), "utf8"));
  const base: Dataset = datasetFromSeed(data);
  const kira = base.fixedExpenses.find((f) => f.name === "Kira")!;
  const ds: Dataset = {
    ...base,
    currentMonth: "2026-12",
    fixedExpenses: base.fixedExpenses.map((f) => (f.id === kira.id ? { ...f, landlordType: "sahis", officialAmount: 100_000, officialBasis: "brut", prorate: false } : f)),
  };
  const m = createModel(ds);
  const ay = m.currentMonth;
  const own = m.fixedOwnInMonth(ay);
  const tr = fixedSectionTotals(own, ds.settings, ay, m.personnel.total);
  const yabanci = fixedSectionTotals(own, ds.settings, ay, 0, false);
  const kiraOf = (xs: typeof tr) => xs.find((x) => x.key === "kira")!.total;
  const stopaj = rentStopajOf({ landlordType: "sahis", officialAmount: 100_000, officialBasis: "brut" }, ay);
  assert.ok(stopaj > 0);
  assert.ok(Math.abs(kiraOf(tr) - kiraOf(yabanci) - stopaj) < 0.01, "fark yalnız stopaj");
  // Maaşlar (Türkiye bordrosu) yabancı şubede sayfadan gelmez: personel bölümü yalnız kalemleriyle
  const personelOf = (xs: typeof tr) => xs.find((x) => x.key === "personel")!.total;
  assert.ok(m.personnel.total > 0);
  assert.ok(Math.abs(personelOf(tr) - m.personnel.total - personelOf(yabanci)) < 0.01, "maaşlar yabancı şubede sayılmaz");
  // Varsayılan (Türkiye) bugünkü çağrıyla aynı
  assert.deepEqual(fixedSectionTotals(own, ds.settings, ay, m.personnel.total, true), tr);
});
