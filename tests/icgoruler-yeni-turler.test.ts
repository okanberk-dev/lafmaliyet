// İçgörülerin dört yeni türü (docs/ICGORULER.md): harcama kategorisi artışı, nakit uyarısı, sık tükenen ürün ve karaokenin boş
// saatleri. Her tür için: kesin rakamlı olumlu durum (rakam, götürdüğü ekranın kendi hesabından yeniden okunur), veri azken ve
// kapalı günde susması, şubelerin ayrılığı, yabancı para birimi, kişi adı ve maaşın metne girmemesi, İngilizcesi. Bir de eski
// dokuz türün metni, eşiği ve sırası bayt bayt aynı. Veritabanı gerektirmez; yükleyicinin testleri tests/icgoruler-db.test.ts.
// Çalıştırma: npx tsx --test tests/icgoruler-yeni-turler.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createModel, type Model } from "../src/lib/calc/engine";
import { giderArtisiOf, kisiKategorisi } from "../src/lib/calc/gider-artisi";
import {
  giderArtisiIcgorusu,
  ICGORU_ESIK,
  icgoruBirlestir,
  karaokeBosIcgorusu,
  nakitIcgorusu,
  subeIcgoruleri,
  tukenenIcgorusu,
  TUR_SIRASI,
  type GiderArtisi,
  type Icgoru,
  type SubeGirdisi,
  type UrunEtkisi,
} from "../src/lib/calc/icgoruler";
import type { Dataset, ExpenseCategory, ExpenseEntry, Month } from "../src/lib/calc/types";
import type { TillRow } from "../src/lib/cash-month";
import type { CashPlan } from "../src/lib/cash-plan";
import type { Dil } from "../src/lib/dil";
import { ekranParadaAcik } from "../src/lib/ekran-para";
import { paraBicimi } from "../src/lib/format";
import { summaryLines } from "../src/lib/icgoru-ozeti";
import { bosSaatOlgusu } from "../src/lib/karaoke/bos-saat";
import { businessDay, computeOccupancy, dayStart, emptiestBlock, KARAOKE_ROOMS, resolvePeriod, weekdayIndex, type OccSession } from "../src/lib/karaoke/occupancy";
import { insightLines } from "../src/lib/karaoke/occupancy-text";
import { dayKey } from "../src/lib/islem-gecmisi";
import { addDays } from "../src/lib/reminders";
import { sikTukenen, tukendiUrunAdi } from "../src/lib/site-menu/sik-tukenen";
import { WEEKLY_BALANCE_MAX_AGE, WEEKLY_CASH_DAYS, WEEKLY_KARAOKE_EMPTY } from "../src/lib/weekly/core";

import { baslangicVeriKumesi } from "./fixtures/baslangic";

const TL = paraBicimi("TRY");
const KES = paraBicimi("KES");
const TUZLA = { id: "tuzla", name: "Tuzla" };
const MARINA = { id: "marina", name: "Marina" };
const nb = (v: string) => v.replace(/\u00a0/g, " ");
/** Bölünmez boşluklar düz boşlukla okunur */
const sp = <T extends Icgoru | null | undefined>(x: T): T => (x ? ({ ...x, baslik: nb(x.baslik), konu: nb(x.konu), rakam: nb(x.rakam), neden: nb(x.neden), ...(x.ozetBaslik ? { ozetBaslik: nb(x.ozetBaslik) } : {}) } as T) : x);
const yazi = (x: Icgoru) => [x.baslik, x.konu, x.rakam, x.neden, x.bak].join(" | ");

// ---------------------------------------------------------------- Eski dokuz tür

const ESKI_TURLER = ["kasa-farki", "ciro-hafta", "fis", "ikram", "fire", "personel-ciro", "ciro-yil", "maliyet-orani", "marj-dusen"] as const;

const satir = (date: string, branchId: string, z: number, off: number): TillRow => ({ date, branchId, zTotal: z, card: z, mealCard: 0, discounts: 0, offRevenue: off, payments: z });
const URUNLER: UrunEtkisi[] = [
  { ad: "Latte Medium", oncekiOran: 0.3, sonrakiOran: 0.36, oncekiMarj: 0.7, sonrakiMarj: 0.64, oncekiDurum: "İyi", sonrakiDurum: "Dikkat", kapali: false },
  { ad: "Çilekli Kek Tek", oncekiOran: 0.3, sonrakiOran: 0.4, oncekiMarj: 0.7, sonrakiMarj: 0.6, oncekiDurum: "İyi", sonrakiDurum: "Düşük kâr", kapali: false },
];
/** Dokuz türün hepsini çıkaran girdi (yeni alanlar `ek` ile) */
function eskiGirdi(sube: { id: string; name: string }, today: string, ciro: number, fis: number, ek: Partial<SubeGirdisi> = {}): SubeGirdisi {
  const son = addDays(today, -8);
  const rows = Array.from({ length: 400 }, (_, i) => addDays(today, i - 400)).map((d) => satir(d, sube.id, d >= son ? 20_000 * ciro : 20_000, 1500));
  return {
    sube: { ...sube, openedOn: null },
    today,
    rows,
    switchDays: {},
    receipts: new Map(rows.map((r) => [`${sube.id}|${r.date}`, r.date >= son ? Math.round(100 * fis) : 100])),
    kasaFarklari: [1, 2, 3, 4, 5].map((n) => ({ date: addDays(today, -n), cashDiff: -1120.5 })),
    model: { ay: "2026-11", netCiro: 100_000, zayiMaliyeti: 3500, personelOrani: 0.41, urunler: URUNLER },
    ...ek,
  };
}

/** Ay sonu dahil bütün hâller, iki dilde ve iki para biriminde */
const eskiHaller = (ek: Partial<SubeGirdisi> = {}) =>
  (["TRY", "KES"] as const).flatMap((birim) =>
    [[TUZLA], [MARINA], [TUZLA, MARINA]].flatMap((subeler) =>
      ([["2026-11-22", 0.6, 0.5], ["2026-11-22", 1.4, 1.9], ["2026-11-23", 0.5, 0.5], ["2026-11-17", 0.7, 1.02]] as const).flatMap(([today, ciro, fis]) =>
        (["tr", "en"] as const).map((dil) => icgoruBirlestir(subeler.map((x) => subeIcgoruleri(eskiGirdi(x, today, ciro, fis, ek), subeler.length > 1, paraBicimi(birim), dil)), dil)),
      ),
    ),
  );

/** Dokuz türün bu girdilerdeki çıktısının özeti: dört tür eklenmeden önceki koddan alındı, değişmez */
const ESKI_CIKTI = "0eba5568cb6128fd1038eb9138a7034b128c26a1658775ebe60b206773d79ea5";

const OLGULAR = {
  gider: { ay: "2026-11", ad: "Reklam", tutar: 24_300, ortalama: 15_000, aylar: ["2026-08", "2026-09", "2026-10"], suren: false, onemli: true, ortakHaric: true } satisfies GiderArtisi,
  tukenen: { urun: "Tiramisu", gun: 4, son: "2026-11-20", ara: "Tükendi QR Tiramisu", bas: "2026-10-27", bit: "2026-11-23" },
  karaoke: { nerede: "Salı–Perşembe 14–17", oran: 0.08, oranYazi: "%8", genelYazi: "%41" },
};

test("eski dokuz tür: çıktıları bayt bayt aynı, yeni notlar eklenince de; eşikleri ve göreli sıraları değişmedi", () => {
  const once = eskiHaller();
  const turler = new Set(once.flat().map((x) => x.tur));
  assert.deepEqual([...turler].sort(), [...ESKI_TURLER].sort(), "dokuz tür de denendi");
  assert.equal(createHash("sha256").update(JSON.stringify(once)).digest("hex"), ESKI_CIKTI);
  const sonra = eskiHaller(OLGULAR);
  const eskiler = new Set<string>(ESKI_TURLER);
  assert.deepEqual(sonra.map((l) => l.filter((x) => eskiler.has(x.tur))), once);
  assert.ok(sonra.every((l) => l.length > l.filter((x) => eskiler.has(x.tur)).length), "yeni notlar da var");
  assert.deepEqual(TUR_SIRASI, [...ESKI_TURLER, "nakit", "gider-artisi", "tukenen", "karaoke-bos"]);
  const { giderArtisi, nakit, tukenen, karaokeBos, ...eski } = ICGORU_ESIK;
  assert.deepEqual(eski, {
    ciroHafta: { orta: 0.1, yuksek: 0.2, iyi: 0.15, enAzGun: 3 },
    ciroYil: { orta: 0.15, yuksek: 0.3, iyi: 0.2, enAzGun: 3, gunFarki: 364 },
    fis: { orta: 0.12, yuksek: 0.2, iyi: 0.15, ortalamaOrta: 0.1, ortalamaYuksek: 0.2 },
    ikram: { gun: 14, enAzGun: 5, orta: 0.03, yuksek: 0.06 },
    kasaFarki: { orta: 3, yuksek: 5, tazeGun: 7 },
    fire: { orta: 0.015, yuksek: 0.03 },
    personelCiro: { hedef: 0.3, yuksek: 0.38 },
    enAzAyGunu: 8,
    maliyetOrani: { enAzPuan: 0.03, ortaPuan: 0.05, yuksekPuan: 0.08, ortaSayi: 3, yuksekSayi: 5 },
    kartta: 5,
    bugun: 3,
  });
  assert.ok(giderArtisi && nakit && tukenen && karaokeBos);
});

test("yeni türler Bugün'ün kısa hâline girmez: Bugün yükleyiciyi yalnız dille çağırır, dört türün verisini vermez", () => {
  const bugun = readFileSync(join(__dirname, "..", "src/app/panel/bugun/page.tsx"), "utf8");
  assert.match(bugun, /loadIcgoruler\(\{ dil \}\)/);
  // Genel bakış: nakit uyarısı kartın planından; yabancı şubenin görünümü yalnız harcama artışı için modeli verir
  const genel = readFileSync(join(__dirname, "..", "src/app/panel/page.tsx"), "utf8");
  assert.match(genel, /<DashboardCashPlan plan=\{cashPlan\.view\.plan\}[\s\S]*?<IcgoruBolumu model=\{model\} [^>]*nakit=\{cashPlan\} /);
  assert.match(genel, /<IcgoruBolumu till=\{till\} giderModeli=\{model\} birim=\{para\.birim\} ozetli=\{false\} /);
  assert.deepEqual(subeIcgoruleri({ ...eskiGirdi(TUZLA, "2026-11-22", 0.6, 0.5), model: null }, false, TL).filter((x) => !(ESKI_TURLER as readonly string[]).includes(x.tur)), []);
});

// ---------------------------------------------------------------- 1. Harcama kategorisi artışı

const base = baslangicVeriKumesi();
const kategori = (id: number, name: string, over: Partial<ExpenseCategory> = {}): ExpenseCategory => ({ id, name, section: "genel", panelGroup: "diger", invoiceCategory: null, monthly: true, active: true, sortOrder: id, ...over });
let sira = 0;
const harcama = (categoryId: number, date: string, amount: number, branchId: string | null = "tuzla"): ExpenseEntry => ({ id: ++sira, date, categoryId, description: null, amount, paymentMethod: null, note: null, branchId });
const ayBilgisi = (month: string, posRevenue: number | null): Month => ({ ...base.months[0], month, posRevenue, openDays: 30, discounts: 0, offRevenue: 0, note: null });

const AYLAR = ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
const REKLAM = kategori(7, "Reklam", { panelGroup: "reklam" });
/** Ağustos'tan Aralık'a 600.000 ₺ ciro; harcamalar verilen aylar */
function modelOf(entries: ExpenseEntry[], over: Partial<Dataset> = {}): Model {
  return createModel({
    ...base,
    currentMonth: "2026-12",
    months: AYLAR.map((m) => ayBilgisi(m, 600_000)),
    invoices: [],
    salesLines: [],
    expenseCategories: [REKLAM],
    expenseEntries: entries,
    branchView: { id: "tuzla", name: "Tuzla", kind: "fiziksel" },
    ...over,
  });
}
/** Aylık tutarlar: Eylül, Ekim, Kasım, Aralık */
const aylik = (tutarlar: readonly number[], cat = 7, branchId: string | null = "tuzla") => tutarlar.flatMap((t, i) => (t ? [harcama(cat, `${AYLAR[i + 1]}-05`, t, branchId)] : []));
const BUGUN = "2026-12-20";
const GIDER_SECENEK = { openedOn: null, kisiAdlari: [] as readonly string[], ortakHaric: true };
const giderNotu = (model: Model, over: Partial<Parameters<typeof giderArtisiOf>[2]> = {}, today = BUGUN, dil?: Dil, para = TL): Icgoru | null => {
  const o = giderArtisiOf(model, today, { ...GIDER_SECENEK, ...over });
  return o && sp(giderArtisiIcgorusu({ sube: TUZLA, onek: false }, o, para, dil));
};

test("harcama artışı: 15.000 ₺ ortalamadan 24.300 ₺'ye; önemli, rakamlar Gelir-gider'in hücresi, bağlantı o ayın tablosu", () => {
  const model = modelOf(aylik([14_000, 16_000, 15_000, 24_300]));
  const x = giderNotu(model)!;
  assert.ok(x);
  assert.deepEqual([x.id, x.tur, x.onem, x.ton, x.sube?.id], ["gider-artisi:tuzla", "gider-artisi", "yuksek", "kotu", "tuzla"]);
  assert.equal(x.baslik, "“Reklam” harcaması önceki 3 ayın ortalamasının şimdiden %62 üstünde");
  assert.equal(x.rakam, "24.300 ₺ · Aralık 2026 (önceki 3 ayın ortalaması 15.000 ₺, +9.300 ₺)");
  assert.equal(x.neden, "Gelir-gider'deki aynı satırın Eylül, Ekim ve Kasım ortalamasıyla karşılaştırıldı; işletme geneli kayıtlar sayılmadı.");
  assert.equal(x.href, "/panel/gelir-gider?yil=2026&ay=2026-12");
  assert.equal(x.bak, "Gelir-gider");
  assert.ok(!x.anahtar && !x.oneri);
  // Ekranın kendi hücresi: aynı satır, aynı ay
  const hucre = (ay: string) => model.pnlValue(model.pnlMonth(ay), "expense:7").value!;
  assert.ok(nb(x.rakam).startsWith(nb(TL.tl(hucre("2026-12")))));
  assert.equal((hucre("2026-09") + hucre("2026-10") + hucre("2026-11")) / 3, 15_000);
  assert.equal(x.siddet, 1);
});

test("harcama artışı: eşiğin altı sessiz, eşikte dikkat; ciroya göre küçük artış önemli sayılmaz; iki kata çıkan 'katı' diye yazılır", () => {
  assert.equal(giderNotu(modelOf(aylik([10_000, 10_000, 10_000, 12_900]))), null);
  const esikte = giderNotu(modelOf(aylik([10_000, 10_000, 10_000, 13_000])))!;
  assert.equal(esikte.onem, "orta");
  // %70 artış ama 3.500 ₺ (cironun %0,58'i): dikkat; aynı oran 7.000 ₺'yle (%1,2) önemli
  assert.equal(giderNotu(modelOf(aylik([5_000, 5_000, 5_000, 8_500])))!.onem, "orta");
  assert.equal(giderNotu(modelOf(aylik([10_000, 10_000, 10_000, 17_000])))!.onem, "yuksek");
  // Cironun %0,5'inden az artış hiç söylenmez (oran %200 olsa da)
  assert.equal(giderNotu(modelOf(aylik([1_000, 1_000, 1_000, 3_900]))), null);
  assert.match(giderNotu(modelOf(aylik([10_000, 10_000, 10_000, 26_000])))!.baslik, /ortalamasının şimdiden 2,6 katı$/);
  // Önceki üç aydan birini geçmeyen tutar olağandır: ortalama düşük kalmış, artış yok
  assert.equal(giderNotu(modelOf(aylik([30_000, 6_000, 6_000, 20_000]))), null);
});

test("harcama artışı: bir ayı düşük kalmış kategorinin olağan ayı artış sayılmaz; en yüksek aydan da belirgin büyük tutar yazılır", () => {
  // Geç girilen fatura, kapalı günler: ortalama düşer, son ay öbür iki ayla aynıdır
  for (const tutarlar of [[15_000, 3_000, 15_000, 15_100], [30_000, 8_000, 30_000, 31_000], [6_000, 15_000, 15_000, 15_800], [15_000, 3_000, 15_000, 17_900]]) {
    assert.equal(giderNotu(modelOf(aylik(tutarlar))), null, tutarlar.join(" / "));
  }
  const pay = ICGORU_ESIK.giderArtisi.enYuksekAy;
  assert.equal(giderNotu(modelOf(aylik([15_000, 3_000, 15_000, 15_000 * (1 + pay) - 1]))), null);
  assert.ok(giderNotu(modelOf(aylik([15_000, 3_000, 15_000, 15_000 * (1 + pay) + 1]))));
});

test("harcama artışı: en çok artan tek kategori yazılır; azalan ve yeni kategori girmez", () => {
  const cats = [REKLAM, kategori(8, "Temizlik"), kategori(9, "Bakım"), kategori(10, "Yeni kalem")];
  const model = modelOf([...aylik([10_000, 10_000, 10_000, 16_000]), ...aylik([20_000, 20_000, 20_000, 32_000], 8), ...aylik([9_000, 9_000, 9_000, 2_000], 9), ...aylik([0, 0, 0, 50_000], 10)], { expenseCategories: cats });
  assert.match(giderNotu(model)!.baslik, /^“Temizlik” harcaması/);
});

test("harcama artışı: veri azken susar (boş ay, cirosuz ay, yeni açılan şube, ayın ilk günleri)", () => {
  const tam = aylik([15_000, 15_000, 15_000, 24_300]);
  assert.equal(giderNotu(modelOf(aylik([15_000, 0, 15_000, 24_300]))), null, "bir ayı girilmemiş kategori");
  assert.equal(giderNotu(modelOf(tam, { months: AYLAR.map((m) => ayBilgisi(m, m === "2026-10" ? null : 600_000)) })), null, "cirosu bilinmeyen ay");
  assert.equal(giderNotu(modelOf(tam), { openedOn: "2026-09-02" }), null, "ilk ayı yarım şube");
  assert.ok(giderNotu(modelOf(tam), { openedOn: "2026-09-01" }));
  // Ayın 5'i: değerlendirilen ay Kasım'dır, Aralık'ın yarım tutarı okunmaz
  assert.equal(giderNotu(modelOf([harcama(7, "2026-08-05", 15_000), ...tam]), {}, "2026-12-05"), null);
  const kasim = giderNotu(modelOf([harcama(7, "2026-08-05", 15_000), ...aylik([15_000, 15_000, 24_300, 90_000])]), {}, "2026-12-05")!;
  assert.match(kasim.rakam, /^24\.300 ₺ · Kasım 2026/);
  assert.doesNotMatch(kasim.baslik, /şimdiden/);
  assert.match(kasim.neden, /Ağustos, Eylül ve Ekim ortalamasıyla/);
});

test("harcama artışı: ocaktan marta kıyaslanan ay geçen yılınsa yılı yazılır (bağlantı bu yılın tablosunu açar)", () => {
  const notu = (ay: string, aylar: string[], dil: Dil) => sp(giderArtisiIcgorusu({ sube: TUZLA, onek: false }, { ...OLGULAR.gider, ay, aylar }, TL, dil));
  const subat = notu("2027-02", ["2026-11", "2026-12", "2027-01"], "tr");
  assert.match(subat.neden, /aynı satırın Kasım 2026, Aralık 2026 ve Ocak ortalamasıyla/);
  assert.equal(subat.href, "/panel/gelir-gider?yil=2027&ay=2027-02");
  assert.match(notu("2027-02", ["2026-11", "2026-12", "2027-01"], "en").neden, /the November 2026, December 2026 and January average/);
  assert.match(notu("2027-04", ["2027-01", "2027-02", "2027-03"], "tr").neden, /aynı satırın Ocak, Şubat ve Mart ortalamasıyla/);
});

test("harcama artışı: kıyaslanan bir ayda 7'den çok kapalı gün varsa susar (düşük ortalama kapanıştandır), 7 günde konuşur", () => {
  const kapali = (n: number) => Array.from({ length: n }, (_, i) => addDays("2026-10-03", i));
  const tam = aylik([15_000, 15_000, 15_000, 24_300]);
  assert.equal(giderNotu(modelOf(tam, { closedDays: kapali(8) })), null);
  assert.ok(giderNotu(modelOf(tam, { closedDays: kapali(7) })));
});

test("harcama artışı: şubeler ayrı, ortak kayıt şubenin artışına girmez; 'Tümü'nden açılan bağlantı şubeyi taşır", () => {
  const ortak = [...aylik([1_000, 1_000, 1_000, 80_000], 7, null)];
  const tuzla = modelOf([...aylik([15_000, 15_000, 15_000, 24_300]), ...ortak]);
  const x = giderNotu(tuzla)!;
  assert.match(x.rakam, /^24\.300 ₺/);
  assert.equal(giderNotu(modelOf([...aylik([15_000, 15_000, 15_000, 15_000]), ...ortak])), null, "artış yalnız işletme genelindeyse şubede not yok");
  const girdi = (sube: typeof TUZLA, gider: GiderArtisi | null): SubeGirdisi => ({ sube: { ...sube, openedOn: null }, today: BUGUN, rows: [], switchDays: {}, gider, adresteSube: true });
  const olgu = giderArtisiOf(tuzla, BUGUN, GIDER_SECENEK);
  const tumu = icgoruBirlestir([subeIcgoruleri(girdi(TUZLA, olgu), true, TL), subeIcgoruleri(girdi(MARINA, null), true, TL)]);
  assert.equal(tumu.length, 1);
  assert.match(tumu[0].baslik, /^Tuzla: “Reklam” harcaması/);
  assert.equal(tumu[0].href, "/panel/gelir-gider?yil=2026&ay=2026-12&sube=tuzla");
});

test("harcama artışı: yabancı para birimli şube kendi biriminde, eşik cironun payı olduğundan birimden bağımsız; Gelir-gider orada açık", () => {
  const model = modelOf(aylik([14_000, 16_000, 15_000, 24_300], 7, "nairobi"), { branchView: { id: "nairobi", name: "Nairobi", kind: "fiziksel" }, yabanciKdv: { oran: 0.16 } });
  const x = giderNotu(model, {}, BUGUN, "en", KES)!;
  assert.equal(x.rakam, "24,300 KES · December 2026 (average of the previous 3 months 15,000 KES, +9,300 KES)");
  assert.doesNotMatch(yazi(x), /₺|TL/);
  assert.equal(ekranParadaAcik(x.href, "KES", null), true);
});

test("harcama artışı: ücretle ya da bir kişiyle ilgili kategori hiç yazılmaz; günlük özete kategori adı gitmez", () => {
  const kisiler = ["Selin Örnek", "Can Deneme", "Ayşegül Sınar"];
  for (const cat of [
    kategori(7, "Reklam", { section: "personel" }),
    kategori(7, "Reklam", { panelGroup: "personel" }),
    kategori(7, "Usta maaşı"),
    kategori(7, "Staff wages"),
    kategori(7, "HAFTA SONU YEVMİYE"),
    kategori(7, "Selin"),
    kategori(7, "Can ödemesi"),
    kategori(7, "Örnek'e ödenen"),
    kategori(7, "Ayşegüle nakit"),
  ]) {
    assert.equal(kisiKategorisi(cat, kisiler), true, cat.name);
    assert.equal(giderNotu(modelOf(aylik([15_000, 15_000, 15_000, 90_000]), { expenseCategories: [cat] }), { kisiAdlari: kisiler }), null, cat.name);
  }
  for (const ad of ["Reklam", "Temizlik malzemesi", "Canlı müzik", "Kargo"]) assert.equal(kisiKategorisi(kategori(7, ad), kisiler), false, ad);
  // Ad cümledeki ekiyle de tanınır: kısa ad, yumuşayan son harf ("Mehmet" → "Mehmede"), bitişik unvan
  for (const [kisi, ...adlar] of [
    ["Ali Örnek", "Aliye nakit", "Alinin payı", "Alibeye havale"],
    ["Ece Deneme", "Eceye nakit", "Ece'ye havale", "Eceden alınan"],
    ["Nur Sınar", "Nurun payı", "Nurla ortak iş"],
    ["Su Örnek", "Su'ya nakit", "Suya nakit"],
    ["Mehmet Deneme", "Mehmede nakit", "Mehmedin payı"],
    ["Ahmet Örnek", "Ahmed'e havale", "Ahmetlere nakit"],
    ["Recep Sınar", "Recebe havale"],
    ["Burak Örnek", "Burağa nakit", "BURAĞIN PAYI"],
    ["Kamau Deneme", "Kamaus share"],
  ]) {
    for (const ad of adlar) assert.equal(kisiKategorisi(kategori(7, ad), [kisi]), true, `${kisi}: ${ad}`);
  }
  // Adla başlayan başka sözcük kişinin adı değildir
  for (const [kisi, ad] of [["Ali Temiz", "Temizlik & sarf malzemesi"], ["Ulaş Örnek", "Ulaşım"], ["Güven Deneme", "Güvenlik"], ["Selin Aydın", "Aydınlatma"], ["Can Demir", "Demirbaş"], ["Nur Örnek", "Nursuz deneme"], ["Efe Ak", "Ağ gideri"]] as const) {
    assert.equal(kisiKategorisi(kategori(7, ad), [kisi]), false, `${kisi}: ${ad}`);
  }
  // Kişinin adı bilinmese de ücret söyleyen sözcükler
  for (const ad of ["Haftalık", "Yövmiye", "Hakediş ödemesi", "Huzur hakkı", "Bahşiş", "Stajyer", "Ekstra eleman", "Derya'ya ödenen", "Elden verilen", "Casual labour", "Kitchen labor", "Cleaner", "NSSF", "Tips", "Aşçı", "Temizlikçi", "Bulaşıkçı parası", "Chef"]) {
    assert.equal(kisiKategorisi(kategori(7, ad), []), true, ad);
  }
  // Yumuşayan son harf ("haftalık" → "haftalığı") ve sık yazılan öbür ücret ve görev adları
  for (const ad of ["Derya'nın haftalığı", "Derya harçlığı", "Gündelik", "Deryanın gündeliği", "İkramiye", "Aylıklar", "Derya'nın aylığı", "Aylık", "Derya aylık", "Aylık ödemesi", "Part-time", "Parttime", "Komi", "Komiye", "Şef", "Şefin payı", "Müdür", "Kasiyer", "Barmen", "Usta"]) {
    assert.equal(kisiKategorisi(kategori(7, ad), []), true, ad);
  }
  // Benzer başlayan olağan kategoriler susmaz
  for (const ad of ["Kart komisyonu", "Komisyon", "Aylık bakım", "Aylık bakım ödemesi", "Yedek parça", "Spare parts", "Şeffaf poşet", "Seferberlik deneme", "Kurye"]) assert.equal(kisiKategorisi(kategori(7, ad), []), false, ad);
  // Elenen kategori, sıradaki kategorinin notunu susturmaz
  const iki = modelOf([...aylik([15_000, 15_000, 15_000, 90_000], 8), ...aylik([15_000, 15_000, 15_000, 24_300])], { expenseCategories: [REKLAM, kategori(8, "Selin")] });
  const x = giderNotu(iki, { kisiAdlari: kisiler })!;
  assert.match(x.baslik, /^“Reklam”/);
  // Özet satırı (dışarıdaki yapay zekâya giden): kişinin yazdığı ad yerine "bir harcama kategorisi"
  const [satiri] = summaryLines([x]);
  assert.equal(satiri, "1. [yüksek] bir harcama kategorisi önceki 3 ayın ortalamasının şimdiden %62 üstünde — 24.300 ₺ · Aralık 2026 (önceki 3 ayın ortalaması 15.000 ₺, +9.300 ₺). Gelir-gider'deki aynı satırın Eylül, Ekim ve Kasım ortalamasıyla karşılaştırıldı; işletme geneli kayıtlar sayılmadı.");
  assert.doesNotMatch(satiri, /Reklam/);
  const onekli = giderArtisiIcgorusu({ sube: TUZLA, onek: true }, giderArtisiOf(iki, BUGUN, { ...GIDER_SECENEK, kisiAdlari: kisiler })!, TL);
  assert.match(summaryLines([onekli])[0], /^1\. \[yüksek\] Tuzla: bir harcama kategorisi/);
});

test("harcama artışı: Maaşlar ekranı kapalı şubede (yabancı ülke) yalnız panelin kendi kategorileri; kişinin açtığı kategori ücret olabilir, adı kimseyle eşleştirilemez", () => {
  const secenek = { yalnizPanelinki: true };
  const bakim = kategori(8, "Bakım & onarım");
  for (const ad of ["Wanjiru", "Kitchen", "Reklam"]) {
    const m = modelOf(aylik([20_000, 20_000, 20_000, 45_000]), { expenseCategories: [kategori(7, ad)] });
    assert.ok(giderNotu(m), `${ad}: Türkiye'de yazılır`);
    assert.equal(giderNotu(m, secenek), null, ad);
  }
  // Kişinin açtığı kategori daha çok artsa da panelinkinin notunu susturmaz
  const iki = modelOf([...aylik([20_000, 20_000, 20_000, 95_000]), ...aylik([15_000, 15_000, 15_000, 24_300], 8)], { expenseCategories: [kategori(7, "Wanjiru"), bakim] });
  assert.match(giderNotu(iki, secenek)!.baslik, /^“Bakım & onarım” harcaması/);
  assert.match(sp(giderArtisiIcgorusu({ sube: TUZLA, onek: false }, giderArtisiOf(iki, BUGUN, { ...GIDER_SECENEK, ...secenek, dil: "en" })!, KES, "en")).baslik, /^Spending on “Maintenance & repairs” is already/);
});

test("harcama artışı: İngilizcesi", () => {
  const model = modelOf(aylik([14_000, 16_000, 15_000, 24_300]));
  const x = giderNotu(model, {}, BUGUN, "en")!;
  assert.equal(x.baslik, "Spending on “Reklam” is already 62% above the average of the previous 3 months");
  assert.equal(x.rakam, "24,300 ₺ · December 2026 (average of the previous 3 months 15,000 ₺, +9,300 ₺)");
  assert.equal(x.neden, "Compared with the September, October and November average of the same row in Income & expenses; business-wide records are not counted.");
  assert.match(giderNotu(modelOf(aylik([10_000, 10_000, 10_000, 26_000])), {}, BUGUN, "en")!.baslik, /already 2\.6 times the average of the previous 3 months$/);
  // İşletme geneli kayıtları da sayan tek şubeli görünümde o cümle yok
  assert.doesNotMatch(giderNotu(model, { ortakHaric: false })!.neden, /işletme geneli/);
});

// ---------------------------------------------------------------- 2. Nakit uyarısı

const plan = (over: { gun?: number; balance?: number; opening?: CashPlan["opening"]; sales?: CashPlan["basis"]["sales"]; excluded?: string[]; top?: { title: string; amount: number }[] } = {}): CashPlan =>
  ({
    today: BUGUN,
    opening: over.opening === undefined ? { amount: 45_000, date: "2026-12-18", staleDays: 2 } : over.opening,
    firstNegative: over.gun === undefined ? null : { date: addDays(BUGUN, over.gun), balance: over.balance ?? -12_400, top: over.top ?? [] },
    basis: { sales: over.sales ?? { kind: "kasa", reports: 28, days: 28, daily: 20_000, cardShare: 0.8, platformShare: 0 }, closedDays: [] },
    excluded: over.excluded ?? [],
  }) as unknown as CashPlan;
const nakit = (p: CashPlan, coklu = false, dil?: Dil) => sp(nakitIcgorusu(p, coklu, TL, dil));

test("nakit: ilk eksi gün planın kendisinden; 7 günden yakınsa önemli, 14 günden uzaksa sessiz; eşikler pazartesi özetininkiyle aynı", () => {
  const x = nakit(plan({ gun: 10 }))!;
  assert.deepEqual([x.id, x.tur, x.sube, x.onem, x.ton], ["nakit:isletme", "nakit", null, "orta", "kotu"]);
  assert.equal(x.baslik, "30 Aralık'ta para yetmeyebilir");
  assert.equal(x.rakam, "Tahmini −12.400 ₺ · bakiye 45.000 ₺ (2 gün önce girildi)");
  assert.equal(x.neden, "Nakit planı: o güne kadar planlanan ödemeler, beklenen satış girişi ve son girilen bakiye ile hesaplandı.");
  assert.deepEqual([x.href, x.bak], ["/panel/hatirlaticilar/nakit", "Nakit planı"]);
  assert.deepEqual([nakit(plan({ gun: 3 }))!.onem, nakit(plan({ gun: 6 }))!.onem, nakit(plan({ gun: 7 }))!.onem], ["yuksek", "yuksek", "orta"]);
  assert.ok(nakit(plan({ gun: 13 })));
  assert.equal(nakit(plan({ gun: 14 })), null);
  assert.equal(nakit(plan()), null, "eksiye düşmeyen plan");
  assert.ok(nakit(plan({ gun: 3 }))!.siddet > nakit(plan({ gun: 10 }))!.siddet);
  assert.equal(nakit(plan({ gun: 13 }))!.siddet, 1);
  assert.deepEqual([ICGORU_ESIK.nakit.gun, ICGORU_ESIK.nakit.bakiyeYasi], [WEEKLY_CASH_DAYS, WEEKLY_BALANCE_MAX_AGE]);
});

test("nakit: dayanağı eksik plan susar (bakiye yok ya da eski, satış tahmini yok ya da plandan çıkarılmış)", () => {
  assert.equal(nakit(plan({ gun: 5, opening: null })), null);
  assert.equal(nakit(plan({ gun: 5, opening: { amount: 45_000, date: "2026-12-12", staleDays: 8 } })), null);
  assert.ok(nakit(plan({ gun: 5, opening: { amount: 45_000, date: "2026-12-13", staleDays: 7 } })));
  assert.match(nakit(plan({ gun: 5, opening: { amount: 45_000, date: BUGUN, staleDays: 0 } }))!.rakam, /\(bugün girildi\)$/);
  assert.equal(nakit(plan({ gun: 5, sales: { kind: "none" } })), null);
  assert.equal(nakit(plan({ gun: 5, excluded: ["sales"] })), null);
});

test("nakit: birden çok şubede 'İşletme geneli', şube notlarına karışmaz; o günün gider adları ve maaşlar metne girmez; İngilizcesi", () => {
  const maasli = plan({ gun: 3, top: [{ title: "Maaşlar (Selin Örnek)", amount: 41_237 }] });
  const x = nakit(maasli, true)!;
  assert.equal(x.baslik, "İşletme geneli: 23 Aralık'ta para yetmeyebilir");
  assert.doesNotMatch(yazi(x) + summaryLines([x])[0], /Maaş|Selin|41\.237/);
  assert.equal(nakit(maasli, false, "en")!.baslik, "Money may run short on 23 December");
  const en = nakit(maasli, true, "en")!;
  assert.equal(en.baslik, "Whole business: money may run short on 23 December");
  assert.equal(en.rakam, "Estimated −12,400 ₺ · balance 45,000 ₺ (entered 2 days ago)");
  assert.match(nakit(plan({ gun: 5, opening: { amount: 1, date: "2026-12-19", staleDays: 1 } }), false, "en")!.rakam, /\(entered 1 day ago\)$/);
  // Birleşme: şube sayısını değiştirmez (ortak ürün notu yine "Tüm şubeler"), sıraya girer
  const iki = [TUZLA, MARINA].map((s) => subeIcgoruleri(eskiGirdi(s, "2026-11-22", 1, 1), true, TL));
  const birlesik = icgoruBirlestir(iki, "tr", [x]);
  assert.deepEqual(birlesik.filter((n) => n.tur !== "nakit"), icgoruBirlestir(iki, "tr"));
  assert.equal(birlesik.filter((n) => n.tur === "nakit").length, 1);
  assert.deepEqual(icgoruBirlestir([[]], "tr", [x]), [x]);
});

// ---------------------------------------------------------------- 3. Sık tükenen ürün

const NEREDE = "laffogato.net, uygulama ve QR menü";
const isaret = (date: string, urun = "Tiramisu (M, L)", saat = "15:00") => ({ at: new Date(`${date}T${saat}:00+03:00`), detail: `${urun} · ${NEREDE}` });
const acik = () => false;
const tukenen = (rows: Parameters<typeof sikTukenen>[0], dil?: Dil, kapali: (d: string) => boolean = acik) => {
  const o = sikTukenen(rows, BUGUN, kapali);
  return o && sp(tukenenIcgorusu({ sube: TUZLA, onek: false }, o, dil));
};

test("tükenen: ürün son 4 haftada 3 ayrı gün dikkat, 6 ayrı gün önemli, 2 gün sessiz; aynı gün bir kez sayılır", () => {
  const gunler = ["2026-12-01", "2026-12-08", "2026-12-15", "2026-12-20"];
  const x = tukenen([...gunler.map((d) => isaret(d)), isaret("2026-12-01", "Tiramisu (M, L)", "20:00"), isaret("2026-12-02", "Cheesecake")])!;
  assert.deepEqual([x.id, x.tur, x.onem, x.ton], ["tukenen:tuzla", "tukenen", "orta", "kotu"]);
  assert.equal(x.baslik, "Tiramisu son 4 haftada 4 ayrı gün Tükendi yapıldı");
  assert.equal(x.rakam, "4 gün · son kez 20 Aralık");
  assert.equal(x.neden, "Panelin Tükenenler kartından bu şube seçiliyken yapılan işaretler sayıldı; “Tümü” seçiliyken, kasada ve sitede kapatılanlar bu sayıda yok.");
  // Tek kafeli işletmede "Tümü"nde yapılan işaret de sayılır: neden onu dışarıda bırakmaz
  const tek = sp(tukenenIcgorusu({ sube: TUZLA, onek: false, adreste: true }, { ...sikTukenen(gunler.map((d) => isaret(d)), BUGUN, acik)!, subesiz: true }))!;
  assert.equal(tek.neden, "Panelin Tükenenler kartından yapılan işaretler sayıldı; kasada ve sitede kapatılanlar bu sayıda yok.");
  assert.doesNotMatch(tek.href, /sube=/);
  assert.deepEqual([x.href, x.bak, x.siddet], ["/panel/ayarlar?ara=T%C3%BCkendi%20QR%20Tiramisu&bas=2026-11-23&bit=2026-12-20#gecmis", "İşlem geçmişi", 1]);
  assert.equal(tukenen(gunler.slice(0, 3).map((d) => isaret(d)))!.onem, "orta");
  assert.equal(tukenen(gunler.slice(0, 2).map((d) => isaret(d))), null);
  const cok = Array.from({ length: 12 }, (_, i) => isaret(addDays(BUGUN, -i)));
  assert.deepEqual([tukenen(cok.slice(0, 5))!.onem, tukenen(cok.slice(0, 6))!.onem, tukenen(cok)!.siddet], ["orta", "yuksek", 1]);
  // Bir günde beş kez kapatılıp açılan ürün bir gün tükenmiştir
  assert.equal(tukenen(["09", "11", "13", "15", "17"].map((s) => isaret("2026-12-10", "Tiramisu", `${s}:00`))), null);
  assert.equal(tukenen([]), null);
});

test("tükenen: gün İşlem geçmişi'nin takvim günüdür (gece yarısı döner), pencere 28 gün; kapalı işaretli gün ve okunamayan kayıt sayılmaz", () => {
  // Ekran 10 Aralık 00:40 ile 15:00'i aynı başlıkta gösterir: iki ayrı gün kalır
  const gece = [isaret("2026-12-10", "Tiramisu (M, L)", "00:40"), isaret("2026-12-10"), isaret("2026-12-12")];
  assert.equal(new Set(gece.map((r) => dayKey(r.at))).size, 2);
  assert.equal(tukenen(gece), null);
  assert.ok(tukenen([isaret("2026-12-09", "Tiramisu (M, L)", "20:00"), ...gece]));
  const uc = ["2026-12-09", "2026-12-12", "2026-12-14"].map((d) => isaret(d));
  assert.ok(tukenen(uc));
  assert.equal(tukenen(uc, "tr", (d) => d === "2026-12-12"), null, "kapalı gün");
  assert.ok(tukenen([isaret("2026-11-23"), ...uc.slice(1)]), "pencerenin ilk günü");
  assert.equal(tukenen([isaret("2026-11-22"), ...uc.slice(1)]), null, "pencerenin dışı");
  assert.equal(tukenen([...uc.slice(1), { at: uc[0].at, detail: null }, { at: uc[0].at, detail: "Tiramisu" }]), null);
  assert.deepEqual(
    [`Tiramisu (M, L) · ${NEREDE}`, `Kek · ${NEREDE} (Tükenenler listesi dolu)`, `Kahve · sütlü (M) · ${NEREDE}`, `Kutu (6 adet) · ${NEREDE}`, " · x", "adsız", null].map(tukendiUrunAdi),
    ["Tiramisu", "Kek", "Kahve · sütlü", "Kutu (6 adet)", null, null, null],
  );
});

test("tükenen: bağlantı ürünü ve 28 günü taşır; veritabanının aramasında bulunmayan harfli sözcük aramaya girmez", () => {
  const adres = (urun: string) => new URL(tukenen(["2026-12-09", "2026-12-12", "2026-12-14"].map((d) => isaret(d, urun)))!.href, "https://panel.ornek.com").searchParams;
  assert.deepEqual(Object.fromEntries(adres("Sütlü Kahve & Kek (6 adet)")), { ara: "Tükendi QR Sütlü Kahve & Kek (6 adet)", bas: "2026-11-23", bit: BUGUN });
  // "é" veritabanında yalnız küçültülür, aramada "e" olur: eşleşmezdi (KATLA_KAYNAK)
  assert.equal(adres("Crème Brûlée").get("ara"), "Tükendi QR");
  assert.equal(adres("Crème Karamel").get("ara"), "Tükendi QR Karamel");
});

test("tükenen: şube notları ayrı; 'Tümü'nden açılan bağlantı şubeyi taşır; işareti yapanın adı hiç okunmaz; İngilizcesi", () => {
  const olgu = sikTukenen(["2026-12-01", "2026-12-08", "2026-12-15", "2026-12-20"].map((d) => isaret(d)), BUGUN, acik);
  const girdi = (sube: typeof TUZLA, tukenen: typeof olgu): SubeGirdisi => ({ sube: { ...sube, openedOn: null }, today: BUGUN, rows: [], switchDays: {}, tukenen, adresteSube: true });
  const tumu = icgoruBirlestir([subeIcgoruleri(girdi(TUZLA, null), true, TL), subeIcgoruleri(girdi(MARINA, olgu), true, TL)]);
  assert.deepEqual(tumu.map((x) => [x.id, x.href]), [["tukenen:marina", "/panel/ayarlar?ara=T%C3%BCkendi%20QR%20Tiramisu&bas=2026-11-23&bit=2026-12-20&sube=marina#gecmis"]]);
  assert.match(tumu[0].baslik, /^Marina: Tiramisu/);
  const en = tukenen(["2026-12-01", "2026-12-08", "2026-12-15", "2026-12-20"].map((d) => isaret(d)), "en")!;
  assert.equal(en.baslik, "Tiramisu was marked sold out on 4 different days in the last 4 weeks");
  assert.equal(en.rakam, "4 days · last on 20 December");
  assert.equal(en.neden, "Counts marks made from the panel’s Sold out card with this branch selected; closures made under “All branches”, at the till or on the site are not included.");
  assert.deepEqual(Object.keys(olgu!).sort(), ["ara", "bas", "bit", "gun", "son", "urun"]);
});

// ---------------------------------------------------------------- 4. Karaokenin boş saatleri

const SIMDI = dayStart(BUGUN) + 12 * 3_600_000;
const SAATLER = { open: 12, close: 24 };
let oturumNo = 0;
/** İş gününün saatinde (12–23) bir saatlik oturum */
const oturum = (date: string, saat: number, sure = 1): OccSession => {
  const startsAt = dayStart(date) + (saat - 5) * 3_600_000;
  return { id: ++oturumNo, source: "site", startsAt, endsAt: startsAt + sure * 3_600_000, extraMinutes: 0, endedAt: null, guests: 4, status: "confirmed", paymentStatus: "paid", totalMinor: null, bookedAt: null, cancelledAt: null };
};
const donem = resolvePeriod("4h", undefined, SIMDI);
const donemGunleri = Array.from({ length: 28 }, (_, i) => addDays(donem.from, i));
/** Akşamları (18–24) her gün, öğleden sonraları yalnız hafta sonu dolu */
const dolu = donemGunleri.flatMap((d) => [oturum(d, 18, 6), ...(weekdayIndex(d) >= 5 ? [oturum(d, 12, 6)] : [])]);
const bos = (sessions: readonly OccSession[], over: { kapali?: (d: string) => boolean; dil?: Dil } = {}) => bosSaatOlgusu({ sessions, hours: SAATLER, now: SIMDI, kapali: over.kapali ?? acik, dil: over.dil ?? "tr" });
const karaoke = (sessions: readonly OccSession[], dil: Dil = "tr") => {
  const o = bos(sessions, { dil });
  return o && sp(karaokeBosIcgorusu({ sube: TUZLA, onek: false }, o, dil));
};

test("karaoke: son 4 haftanın en boş saatleri Doluluk ekranının kendi hesabından; bilgi notu, sıranın sonunda", () => {
  const x = karaoke(dolu)!;
  assert.deepEqual([x.id, x.tur, x.onem, x.ton], ["karaoke-bos:tuzla", "karaoke-bos", "dusuk", "bilgi"]);
  // Ekranın hesabı: aynı dönem, aynı oda, aynı blok
  const { grid, summary } = computeOccupancy(dolu, donem, { hours: SAATLER, rooms: KARAOKE_ROOMS });
  const blok = emptiestBlock(grid)!;
  const ekran = nb(insightLines(grid, summary, donem).lines[0]);
  const nerede = /karaoke (.+) arası (%[\d,]+) dolu/.exec(x.baslik)!;
  assert.ok(ekran.includes(nerede[1]) && ekran.includes(nerede[2]), `${ekran} ↔ ${x.baslik}`);
  assert.equal(x.baslik, "karaoke Pazartesi–Perşembe 12–16 arası %0 dolu");
  assert.equal(x.rakam, `Bu saatlerde %0 · genel doluluk %${Math.round(summary.ratio! * 100)}`);
  assert.equal(x.neden, "Son 4 haftanın en boş saatleri; bugün sayılmaz.");
  assert.deepEqual([x.href, x.bak, x.siddet], ["/panel/karaoke/doluluk", "Karaoke doluluğu", 1]);
  assert.equal(blok.ratio, 0);
  assert.equal(ICGORU_ESIK.karaokeBos.enCokOran, WEEKLY_KARAOKE_EMPTY);
  assert.equal(karaoke(dolu, "en")!.baslik, "Karaoke is 0% full Monday–Thursday 12–16");
  assert.equal(karaoke(dolu, "en")!.neden, "The quietest hours of the last 4 weeks; today is not counted.");
});

test("karaoke: veri azken susar (az oturum, oturumsuz hafta, oda genel olarak boş, belirgin boş blok yok)", () => {
  assert.equal(bos([]), null);
  assert.equal(bos(dolu.slice(0, 7)), null, "8 oturumdan az");
  const ucHafta = dolu.filter((s) => businessDay(s.startsAt) >= addDays(donem.from, 7));
  assert.equal(bos(ucHafta), null, "ilk haftanın verisi yok");
  // Oda genel olarak boş: %8 dolulukta "boş saat" bir şey söylemez
  assert.equal(bos(donemGunleri.map((d) => oturum(d, 20))), null);
  assert.equal(bos(donemGunleri.map((d) => oturum(d, 12, 12))), null, "hep dolu oda");
});

test("karaoke: boş bloğun gününde kapalı işaretli gün varsa susar (kapalı gün boş gün değildir), başka günde konuşur", () => {
  const sali = donemGunleri.find((d) => weekdayIndex(d) === 1)!;
  const pazar = donemGunleri.find((d) => weekdayIndex(d) === 6)!;
  assert.equal(bos(dolu, { kapali: (d) => d === sali }), null);
  assert.ok(bos(dolu, { kapali: (d) => d === pazar }));
});

// ---------------------------------------------------------------- Ortak

test("yeni türler birlikte: önem ve şiddetle sıralanır, iyi haber ve bilgi sonda; kart ilk beşi gösterir", () => {
  const list = icgoruBirlestir(
    [subeIcgoruleri({ sube: { ...TUZLA, openedOn: null }, today: BUGUN, rows: [], switchDays: {}, ...OLGULAR }, false, TL)],
    "tr",
    [nakitIcgorusu(plan({ gun: 3 }), false, TL)!],
  );
  assert.deepEqual(list.map((x) => [x.tur, x.onem]), [["nakit", "yuksek"], ["gider-artisi", "yuksek"], ["tukenen", "orta"], ["karaoke-bos", "dusuk"]]);
  for (const x of list) {
    assert.ok(x.rakam && x.neden && x.href.startsWith("/panel/") && x.bak, x.tur);
    assert.doesNotMatch(x.baslik, /\.$/, "başlıkta sonda nokta yok");
    assert.ok(x.siddet > 0 && x.siddet < 3, x.tur);
  }
});

test("sıra: harcama artışı ve sık tükenen, aynı önemdeki kasa eksiğinin ve personel giderinin önüne geçmez", () => {
  const kasa = (n: number) => Array.from({ length: n }, (_, i) => ({ date: addDays(BUGUN, -1 - i), cashDiff: -500 }));
  const sirala = (gun: number, personelOrani: number, artis: number, onemli: boolean, tukendi: number) =>
    icgoruBirlestir([
      subeIcgoruleri(
        {
          sube: { ...TUZLA, openedOn: null },
          today: BUGUN,
          rows: [],
          switchDays: {},
          kasaFarklari: kasa(gun),
          model: { ay: "2026-12", netCiro: 100_000, zayiMaliyeti: 0, personelOrani, urunler: [] },
          gider: { ...OLGULAR.gider, tutar: 15_000 * (1 + artis), onemli },
          tukenen: { ...OLGULAR.tukenen, gun: tukendi },
        },
        false,
        TL,
      ),
    ]).map((x) => `${x.tur} ${x.onem}`);
  // Önemli: beş günlük eksik (5 ÷ 3) ve %39 personel (1,3), on katına çıkan harcama ve her gün biten üründen önce
  assert.deepEqual(sirala(5, 0.39, 9, true, 28), ["kasa-farki yuksek", "personel-ciro yuksek", "gider-artisi yuksek", "tukenen yuksek"]);
  // Dikkat: üç günlük eksik (1) eşitlikte önde; küçük tabanın katları ve beş gün biten ürün arkada
  assert.deepEqual(sirala(3, 0.31, 9, false, 5), ["personel-ciro orta", "kasa-farki orta", "gider-artisi orta", "tukenen orta"]);
});

test("kart: karaokenin fırsat notu uyarı ikonuyla çizilmez, eski türlerin çizimi aynı; boşluksuz uzun ad satırın içinde kırılır", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { IcgoruKarti } = await import("../src/app/panel/icgoruler-card");
  const { TONE_TILE } = await import("../src/components/ui/notice");
  const ciz = (x: Icgoru) => renderToStaticMarkup(createElement(IcgoruKarti, { birim: "TRY", veri: true, items: [x] }));
  const bilgi = ciz(karaokeBosIcgorusu({ sube: TUZLA, onek: false }, OLGULAR.karaoke));
  assert.ok(bilgi.includes("lucide-info") && bilgi.includes(TONE_TILE.neutral), "bilgi ikonu ve kuyusu");
  assert.doesNotMatch(bilgi, /lucide-triangle-alert/);
  // Fiş sayısı artıp ortalaması düşen notun tonu da "bilgi"dir: onun çizimi değişmez
  const fis = ciz({ id: "fis:tuzla", tur: "fis", sube: TUZLA, konu: "x", baslik: "x", rakam: "x", neden: "x", href: "/panel/kasa", bak: "x", onem: "dusuk", ton: "bilgi", siddet: 1 });
  assert.ok(fis.includes("lucide-trending-down") && fis.includes(TONE_TILE.warn));
  const uzun = ciz(giderArtisiIcgorusu({ sube: TUZLA, onek: false }, { ...OLGULAR.gider, ad: "Uzunkategoriadi".repeat(4) }, TL));
  assert.match(uzun, /<span class="[^"]*\bbreak-words\b[^"]*"><span class="sr-only">/);
});
