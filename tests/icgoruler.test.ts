// İçgörüler, Katman 1 (AI1-a; src/lib/calc/icgoruler.ts, src/app/panel/icgoruler-card.tsx, docs/ICGORULER.md): her içgörü için eşik
// altı / üstü, veri yok ve Tuzla ile Marina'nın ayrı hesabı; sıralama ve ortak ürün içgörüsünün birleşmesi; kişi adı ve maaşın
// metne girmemesi; kartın boş durumları. Yapay zekâ ya da ağ yok: yalnız saf hesap ve sunucuda çizilen kart.
// Çalıştırma: npx tsx --test tests/icgoruler.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createModel } from "../src/lib/calc/engine";
import {
  degerlendirmeAyi,
  fireIcgorusu as fireHam,
  ICGORU_ESIK,
  icgoruBirlestir,
  icgoruSirala,
  ikramOzeti,
  kasaFarkiIcgorusu as kasaFarkiHam,
  kasaFarkiSerisi,
  kasaIcgoruleri as kasaHam,
  maliyetOraniIcgorusu as maliyetHam,
  marjDusenIcgorusu as marjHam,
  modelOlgulari,
  pencereOf,
  personelCiroIcgorusu as personelHam,
  subeIcgoruleri as subeHam,
  urunEtkisiOf,
  type CiroGirdisi,
  type Icgoru,
  type UrunEtkisi,
} from "../src/lib/calc/icgoruler";
import type { TillRow } from "../src/lib/cash-month";
import type { KiyasBranch } from "../src/lib/kiyas";
import { addDays } from "../src/lib/reminders";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const TUZLA: KiyasBranch = { id: "tuzla", name: "Tuzla", openedOn: null };
const MARINA: KiyasBranch = { id: "marina", name: "Marina", openedOn: null };
/** Pazar: hafta pazartesi 16 Kasım'dan bugüne 7 gün; geçen hafta 9–15 Kasım */
const TODAY = "2026-11-22";

/** Kasa raporu satırı (ödemeler Z'yi tutar: ödenmez düşülmez) */
function row(branchId: string, date: string, zTotal: number, over: Partial<TillRow> = {}): TillRow {
  return { date, branchId, zTotal, card: zTotal, mealCard: 0, discounts: 0, offRevenue: null, payments: zTotal, ...over };
}

/** [from, to] günleri */
function days(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Bu hafta (16–22 Kasım) `cur` ₺, geçen hafta (9–15 Kasım) `prev` ₺ günlük; `year` verilirse geçen yılın aynı günleri (364 gün önce) */
function weeks(branchId: string, cur: number, prev: number, year?: number): TillRow[] {
  return [
    ...days("2026-11-16", "2026-11-22").map((d) => row(branchId, d, cur)),
    ...days("2026-11-09", "2026-11-15").map((d) => row(branchId, d, prev)),
    ...(year === undefined ? [] : days("2026-11-16", "2026-11-22").map((d) => row(branchId, addDays(d, -364), year))),
  ];
}

function girdi(rows: TillRow[], sube = TUZLA, over: Partial<CiroGirdisi> = {}): CiroGirdisi {
  return { sube, onek: false, today: TODAY, rows, switchDays: {}, ...over };
}

/** Tutarlarda ve tarihlerde bölünmez boşluk var (ekranda satır kırılmasın): testler düz boşlukla okur */
const nb = (v: string) => v.replace(/\u00a0/g, " ");
function sp<T extends Icgoru | null | undefined>(x: T): T {
  return x ? ({ ...x, baslik: nb(x.baslik), konu: nb(x.konu), rakam: nb(x.rakam), neden: nb(x.neden) } as T) : x;
}
const kasaIcgoruleri = (g: CiroGirdisi) => kasaHam(g, ANA_PARA_BICIMI).map((x) => sp(x));
const subeIcgoruleri = (g: Parameters<typeof subeHam>[0], onek: boolean) => subeHam(g, onek, ANA_PARA_BICIMI).map((x) => sp(x));
const kasaFarkiIcgorusu = (...a: Parameters<typeof kasaFarkiHam>) => sp(kasaFarkiHam(...a));
const fireIcgorusu = (...a: Parameters<typeof fireHam>) => sp(fireHam(...a));
const personelCiroIcgorusu = (...a: Parameters<typeof personelHam>) => sp(personelHam(...a));
const maliyetOraniIcgorusu = (...a: Parameters<typeof maliyetHam>) => sp(maliyetHam(...a));
const marjDusenIcgorusu = (...a: Parameters<typeof marjHam>) => sp(marjHam(...a));

const find = (list: Icgoru[], tur: Icgoru["tur"]) => list.find((x) => x.tur === tur);
const text = (x: Icgoru) => `${x.baslik} ${x.rakam} ${x.neden}`;

// ---------------------------------------------------------------- pencere

test("pencere: hafta en az 3 gün sürdüyse haftanın günleri, değilse son 7 gün; pazartesi sabahı gösterilen pazar geçen haftanındır", () => {
  const sali = pencereOf("2026-11-17", "2026-11-17"); // pazartesi–salı: 2 gün
  assert.equal(sali.mod, "son-7");
  assert.equal(sali.gunler.length, 7);
  const carsamba = pencereOf("2026-11-18", "2026-11-18");
  assert.equal(carsamba.mod, "hafta");
  assert.deepEqual(carsamba.gunler, ["2026-11-16", "2026-11-17", "2026-11-18"]);
  assert.equal(carsamba.ad, "bu haftanın");
  const pazartesiSabahi = pencereOf("2026-11-22", "2026-11-23");
  assert.equal(pazartesiSabahi.mod, "hafta");
  assert.equal(pazartesiSabahi.ad, "geçen haftanın");
  assert.equal(pazartesiSabahi.oncekine, "önceki haftaya");
});

// ---------------------------------------------------------------- ciro bu hafta / geçen hafta

test("ciro hafta: %30 düşüş önemli (kırmızı), tutarlar ve neden yazılı", () => {
  const x = find(kasaIcgoruleri(girdi(weeks("tuzla", 700, 1000))), "ciro-hafta");
  assert.ok(x);
  assert.equal(x.onem, "yuksek");
  assert.equal(x.ton, "kotu");
  assert.equal(x.sube?.id, "tuzla");
  assert.match(x.baslik, /bu haftanın cirosu geçen haftaya göre %30 düştü/);
  assert.match(x.rakam, /4\.900 ₺ \(öncesi 7\.000 ₺, −2\.100 ₺\)/);
  assert.match(x.neden, /16 Kasım – 22 Kasım günlerinin ciro toplamı, 9 Kasım – 15 Kasım ile kıyaslandı/);
  assert.equal(x.href, "/panel/kasa");
});

test("ciro hafta: eşik altı (%5 düşüş) ve eşiğin hemen üstü (%12 düşüş orta)", () => {
  assert.equal(find(kasaIcgoruleri(girdi(weeks("tuzla", 950, 1000))), "ciro-hafta"), undefined);
  const orta = find(kasaIcgoruleri(girdi(weeks("tuzla", 880, 1000))), "ciro-hafta");
  assert.equal(orta?.onem, "orta");
  assert.equal(orta?.ton, "kotu");
});

test("ciro hafta: artış iyi haber, en düşük önem; eşik altı artış çıkmaz", () => {
  const iyi = find(kasaIcgoruleri(girdi(weeks("tuzla", 1200, 1000))), "ciro-hafta");
  assert.equal(iyi?.ton, "iyi");
  assert.equal(iyi?.onem, "dusuk");
  assert.match(iyi?.baslik ?? "", /%20 arttı/);
  assert.equal(find(kasaIcgoruleri(girdi(weeks("tuzla", 1100, 1000))), "ciro-hafta"), undefined);
});

test("ciro hafta: veri yok sessiz (hiç satır yok, geçen hafta yok, bir tarafta 2 gün)", () => {
  assert.deepEqual(kasaIcgoruleri(girdi([])), []);
  // Yalnız bu hafta var: kıyaslanacak geçen hafta yok
  assert.deepEqual(kasaIcgoruleri(girdi(days("2026-11-16", "2026-11-22").map((d) => row("tuzla", d, 700)))), []);
  // Geçen haftanın yalnız 2 günü biliniyor (en az 3 açık gün gerekir)
  const az = [...days("2026-11-16", "2026-11-22").map((d) => row("tuzla", d, 500)), ...days("2026-11-09", "2026-11-10").map((d) => row("tuzla", d, 1000))];
  assert.equal(find(kasaIcgoruleri(girdi(az)), "ciro-hafta"), undefined);
});

test("ciro hafta: Tuzla ve Marina ayrı hesaplanır, öteki şubenin satırı karışmaz", () => {
  const rows = [...weeks("tuzla", 700, 1000), ...weeks("marina", 1000, 1000)];
  const tuzla = kasaIcgoruleri(girdi(rows, TUZLA, { onek: true }));
  const marina = kasaIcgoruleri(girdi(rows, MARINA, { onek: true }));
  assert.match(find(tuzla, "ciro-hafta")?.baslik ?? "", /^Tuzla: bu haftanın cirosu/);
  assert.equal(find(marina, "ciro-hafta"), undefined);
  // Ters: Marina düşer, Tuzla düz
  const ters = [...weeks("tuzla", 1000, 1000), ...weeks("marina", 600, 1000)];
  assert.equal(find(kasaIcgoruleri(girdi(ters, TUZLA, { onek: true })), "ciro-hafta"), undefined);
  const m = find(kasaIcgoruleri(girdi(ters, MARINA, { onek: true })), "ciro-hafta");
  assert.match(m?.baslik ?? "", /^Marina: .*%40 düştü/);
  assert.equal(m?.sube?.id, "marina");
});

test("ciro hafta: tek şubeli kapsamda başlığa şube adı öneki gelmez", () => {
  const x = find(kasaIcgoruleri(girdi(weeks("tuzla", 700, 1000), TUZLA, { onek: false })), "ciro-hafta");
  assert.ok(x && !x.baslik.startsWith("Tuzla"));
});

test("ciro hafta: kapalı işaretli gün 'satış yok' sayılır, veri yok sıfır sayılmaz", () => {
  // Geçen haftanın 3 günü satış (1000), 4 günü hiç satır yok ve kapalı işaretli değil: bilinmeyen günler kıyasa girmez
  const prev = days("2026-11-09", "2026-11-11").map((d) => row("tuzla", d, 1000));
  const cur = days("2026-11-16", "2026-11-22").map((d) => row("tuzla", d, 700));
  const x = find(kasaIcgoruleri(girdi([...cur, ...prev])), "ciro-hafta");
  assert.ok(x, "eşlenen 3 gün yeter");
  assert.match(x.rakam, /2\.100 ₺ \(öncesi 3\.000 ₺/);
  assert.match(x.neden, /yalnız iki tarafı da bilinen günler/);
});

// ---------------------------------------------------------------- ciro geçen yıl

test("ciro yıl: geçen yılın aynı günlerine göre eşik üstü düşüş; veri yoksa ve şube geçen yıl açılmamışsa sessiz", () => {
  const rows = weeks("tuzla", 1000, 1000, 2000); // geçen yıl günlük 2.000 ₺: %50 düşüş
  const x = find(kasaIcgoruleri(girdi(rows)), "ciro-yil");
  assert.ok(x);
  assert.equal(x.onem, "yuksek");
  assert.match(x.baslik, /bu haftanın cirosu geçen yılın aynı günlerine göre %50 düştü/);
  assert.match(x.neden, /17 Kasım – 23 Kasım 2025/); // 364 gün önce: 2025'in aynı haftası
  // Geçen yılın verisi yok
  assert.equal(find(kasaIcgoruleri(girdi(weeks("tuzla", 1000, 1000))), "ciro-yil"), undefined);
  // Şube geçen yıl henüz açılmamıştı (Marina, 13 Kasım 2026'da açıldı): beklenmez, içgörü yok
  const marina = { id: "marina", name: "Marina", openedOn: "2026-11-13" };
  assert.equal(find(kasaIcgoruleri(girdi(weeks("marina", 1000, 1000, 2000), marina)), "ciro-yil"), undefined);
  // Eşik altı: %10 düşüş (yıl eşiği %15)
  assert.equal(find(kasaIcgoruleri(girdi(weeks("tuzla", 1000, 1000, 1110))), "ciro-yil"), undefined);
  // Artış iyi haber
  const iyi = find(kasaIcgoruleri(girdi(weeks("tuzla", 1300, 1300, 1000))), "ciro-yil");
  assert.equal(iyi?.ton, "iyi");
});

// ---------------------------------------------------------------- fiş sayısı ve ortalama fiş

function fisler(cur: number | null, prev: number | null, branch = "tuzla"): Map<string, number | null> {
  const m = new Map<string, number | null>();
  for (const d of days("2026-11-16", "2026-11-22")) m.set(`${branch}|${d}`, cur);
  for (const d of days("2026-11-09", "2026-11-15")) m.set(`${branch}|${d}`, prev);
  return m;
}

test("fiş: fiş sayısı %40 azaldı (ciro aynı, ortalama fiş arttı) önemli; rakamda ikisi de yazılı", () => {
  const x = find(kasaIcgoruleri(girdi(weeks("tuzla", 1000, 1000), TUZLA, { receipts: fisler(60, 100) })), "fis");
  assert.ok(x);
  assert.equal(x.onem, "yuksek");
  assert.equal(x.ton, "kotu");
  assert.match(x.baslik, /fiş sayısı %40 azaldı/);
  assert.match(x.rakam, /Fiş 700 → 420 · ortalama fiş 10 ₺ → 17 ₺/);
});

test("fiş: yalnız ortalama fiş düştü (%30) orta ya da önemli; eşik altı çıkmaz; fiş bilinmiyorsa çıkmaz", () => {
  // Ciro 1000 → 700, fiş sayısı aynı: ortalama fiş %30 düştü
  const x = find(kasaIcgoruleri(girdi(weeks("tuzla", 700, 1000), TUZLA, { receipts: fisler(100, 100) })), "fis");
  assert.match(x?.baslik ?? "", /ortalama fiş %30 düştü/);
  assert.equal(x?.onem, "yuksek");
  // %5 azalış: eşik altı
  assert.equal(find(kasaIcgoruleri(girdi(weeks("tuzla", 1000, 1000), TUZLA, { receipts: fisler(95, 100) })), "fis"), undefined);
  // Fiş girilmemiş (null): bilinmiyor, içgörü yok
  assert.equal(find(kasaIcgoruleri(girdi(weeks("tuzla", 1000, 1000), TUZLA, { receipts: fisler(null, null) })), "fis"), undefined);
  assert.equal(find(kasaIcgoruleri(girdi(weeks("tuzla", 1000, 1000))), "fis"), undefined);
});

test("fiş: fiş sayısı artışı (ortalama fiş aynı) iyi haber; Tuzla ve Marina ayrı", () => {
  // Ciro da %20 arttı: ortalama fiş aynı kaldı
  const rows = [...weeks("tuzla", 1200, 1000), ...weeks("marina", 1000, 1000)];
  const receipts = new Map([...fisler(120, 100, "tuzla"), ...fisler(100, 100, "marina")]);
  const tuzla = find(kasaIcgoruleri(girdi(rows, TUZLA, { receipts, onek: true })), "fis");
  assert.equal(tuzla?.ton, "iyi");
  assert.equal(tuzla?.onem, "dusuk");
  assert.match(tuzla?.baslik ?? "", /^Tuzla: fiş sayısı %20 arttı$/);
  assert.equal(find(kasaIcgoruleri(girdi(rows, MARINA, { receipts, onek: true })), "fis"), undefined);
});

test("fiş: fiş sayısı arttı ama ortalama fiş düştüyse bilgi (kötü haber değil)", () => {
  // Ciro aynı, fiş %20 arttı: ortalama fiş %17 düştü
  const x = find(kasaIcgoruleri(girdi(weeks("tuzla", 1000, 1000), TUZLA, { receipts: fisler(120, 100) })), "fis");
  assert.equal(x?.ton, "bilgi");
  assert.equal(x?.onem, "dusuk");
  assert.match(x?.baslik ?? "", /fiş sayısı %20 arttı, ortalama fiş %17 düştü/);
});

// ---------------------------------------------------------------- ödenmez / ikram

test("ikram: son 14 günde oran %3'ün altı çıkmaz, %3 üstü orta, %6 üstü önemli", () => {
  const ozel = (off: number | null, n = 14) => days(addDays("2026-11-22", -13), "2026-11-22").slice(0, n).map((d) => row("tuzla", d, 1000, { offRevenue: off }));
  assert.equal(find(kasaIcgoruleri(girdi([...ozel(10), ...weeks("tuzla", 1000, 1000)])), "ikram"), undefined);
  const orta = find(kasaIcgoruleri(girdi(ozel(40))), "ikram");
  assert.equal(orta?.onem, "orta");
  assert.match(orta?.baslik ?? "", /ödenmez ve ikram oranı %3,8/);
  assert.match(orta?.rakam ?? "", /560 ₺ \(son 14 gün\)/);
  const yuksek = find(kasaIcgoruleri(girdi(ozel(80))), "ikram");
  assert.equal(yuksek?.onem, "yuksek");
  assert.equal(yuksek?.href, "/panel/zayi");
});

test("ikram: tutarı girilmemiş gün orana girmez; 5 günden az tutar varsa çıkmaz; Z'ye dahil ödenmez ciroyu düşer", () => {
  assert.equal(ikramOzeti(days("2026-11-18", "2026-11-22").map((d) => row("tuzla", d, 1000, { offRevenue: null })), TUZLA, {}, "2026-11-22"), null);
  const dortGun = days("2026-11-19", "2026-11-22").map((d) => row("tuzla", d, 1000, { offRevenue: 200 }));
  assert.equal(ikramOzeti(dortGun, TUZLA, {}, "2026-11-22"), null, "4 gün: yeterli değil");
  // Ödemeler Z − ödenmez'i tutuyor: Z ödenmezi içeriyor; ciro 800, ödenmez 200, brüt 1000 → %20
  const dahil = days("2026-11-18", "2026-11-22").map((d) => row("tuzla", d, 1000, { offRevenue: 200, payments: 800 }));
  const o = ikramOzeti(dahil, TUZLA, {}, "2026-11-22");
  assert.ok(o);
  assert.equal(o.gun, 5);
  assert.ok(Math.abs(o.oran - 0.2) < 1e-9);
});

test("ikram: şubeler ayrı; Marina'nın geçiş gününden önceki AsilPOS (deneme) günü sayılmaz", () => {
  const t = days("2026-11-18", "2026-11-22").map((d) => row("tuzla", d, 1000, { offRevenue: 100 }));
  const m = days("2026-11-18", "2026-11-22").map((d) => row("marina", d, 1000, { offRevenue: 0 }));
  assert.ok(ikramOzeti([...t, ...m], TUZLA, {}, "2026-11-22"));
  assert.equal(ikramOzeti([...t, ...m], MARINA, {}, "2026-11-22")?.oran, 0);
  // Geçiş günü 22 Kasım: önceki AsilPOS satırları deneme, hiç sayılmaz
  const deneme = days("2026-11-18", "2026-11-22").map((d) => row("marina", d, 1000, { offRevenue: 300, source: "asilpos" }));
  assert.equal(ikramOzeti(deneme, MARINA, { marina: "2026-11-22" }, "2026-11-22"), null);
});

// ---------------------------------------------------------------- kasa farkı

const gun = (date: string, cashDiff: number) => ({ date, cashDiff });

test("kasa farkı: art arda 3 eksi gün orta, 5 önemli; 2 gün ve eşik altı fark çıkmaz", () => {
  const seri = (n: number, fark = -25) => Array.from({ length: n }, (_, i) => gun(addDays("2026-11-22", -(n - 1 - i)), fark));
  const s2 = kasaFarkiSerisi(seri(2), TODAY);
  assert.equal(s2?.gun, 2);
  assert.equal(kasaFarkiIcgorusu({ sube: { id: "tuzla", name: "Tuzla" }, onek: false }, s2, ANA_PARA_BICIMI), null, "2 gün yetmez");
  const orta = kasaFarkiIcgorusu({ sube: { id: "tuzla", name: "Tuzla" }, onek: false }, kasaFarkiSerisi(seri(3), TODAY), ANA_PARA_BICIMI);
  assert.equal(orta?.onem, "orta");
  assert.match(orta?.baslik ?? "", /kasa 3 gün üst üste eksik çıktı/);
  assert.match(orta?.rakam ?? "", /Toplam −75 ₺ · son rapor 22 Kasım/);
  const yuksek = kasaFarkiIcgorusu({ sube: { id: "tuzla", name: "Tuzla" }, onek: false }, kasaFarkiSerisi(seri(5), TODAY), ANA_PARA_BICIMI);
  assert.equal(yuksek?.onem, "yuksek");
  // 1 ₺'den küçük eksik tolerans içindedir
  assert.equal(kasaFarkiSerisi(seri(4, -0.5), TODAY), null);
});

test("kasa farkı: sıfır ya da fazla gün seriyi keser; rapor girilmeyen gün seriyi bozmaz; eski seri ve sırasız girdi", () => {
  const kes = [gun("2026-11-17", -30), gun("2026-11-18", -30), gun("2026-11-19", 0), gun("2026-11-20", -30), gun("2026-11-22", -30)];
  assert.equal(kasaFarkiSerisi(kes, TODAY)?.gun, 2, "21'inde rapor yok (bozmaz), 19'unda sıfır keser");
  assert.equal(kasaFarkiSerisi([gun("2026-11-21", -30), gun("2026-11-22", 10)], TODAY), null, "son gün fazla: seri yok");
  // Sırasız girdi sıralanır
  assert.equal(kasaFarkiSerisi([gun("2026-11-22", -30), gun("2026-11-20", -30), gun("2026-11-21", -30)], TODAY)?.gun, 3);
  // Son rapor 7 günden eski: bayat, sessiz
  assert.equal(kasaFarkiSerisi([gun("2026-11-10", -30), gun("2026-11-11", -30), gun("2026-11-12", -30)], TODAY), null);
  assert.equal(kasaFarkiSerisi([], TODAY), null);
});

test("kasa farkı: Tuzla ve Marina ayrı seri (öteki şubenin günü seriyi bozmaz ve eklenmez)", () => {
  const girdiTuzla = { ...girdi([]), kasaFarklari: [gun("2026-11-20", -40), gun("2026-11-21", -40), gun("2026-11-22", -40)] };
  const girdiMarina = { ...girdi([], MARINA), kasaFarklari: [gun("2026-11-20", 0), gun("2026-11-21", -40), gun("2026-11-22", -40)] };
  const t = find(subeIcgoruleri(girdiTuzla, true), "kasa-farki");
  const m = find(subeIcgoruleri(girdiMarina, true), "kasa-farki");
  assert.match(t?.baslik ?? "", /^Tuzla: kasa 3 gün/);
  assert.equal(m, undefined, "Marina'da yalnız 2 gün art arda");
  // Kasa raporları okunamadıysa (verilmedi) içgörü yok, hata yok
  assert.equal(find(subeIcgoruleri(girdi([]), false), "kasa-farki"), undefined);
});

// ---------------------------------------------------------------- zayi (fire)

test("fire: zayi maliyeti ÷ ciro; %1,5 altı çıkmaz, üstü orta, %3 üstü önemli; ciro ya da zayi yoksa sessiz", () => {
  const sube = { id: "tuzla", name: "Tuzla" };
  const f = (zayi: number, netCiro: number | null) => fireIcgorusu({ sube, onek: false }, { ay: "2026-11", netCiro, zayiMaliyeti: zayi }, ANA_PARA_BICIMI);
  assert.equal(f(1000, 100_000), null, "%1");
  assert.equal(f(1400, 100_000), null, "%1,4");
  assert.equal(f(2000, 100_000)?.onem, "orta");
  const y = f(3500, 100_000);
  assert.equal(y?.onem, "yuksek");
  assert.match(y?.baslik ?? "", /zayi maliyeti ciroya oranla %3,5/);
  assert.match(y?.rakam ?? "", /3\.500 ₺ · Kasım 2026/);
  assert.equal(f(2000, null), null);
  assert.equal(f(0, 100_000), null);
});

test("fire: şube şube (Tuzla'nın zayisi Marina'nın cirosuna bölünmez)", () => {
  const t = subeIcgoruleri({ ...girdi([]), model: { ay: "2026-11", netCiro: 100_000, zayiMaliyeti: 3500, personelOrani: null, urunler: [] } }, true);
  const m = subeIcgoruleri({ ...girdi([], MARINA), model: { ay: "2026-11", netCiro: 300_000, zayiMaliyeti: 3500, personelOrani: null, urunler: [] } }, true);
  assert.match(find(t, "fire")?.baslik ?? "", /^Tuzla: .*%3,5/);
  assert.equal(find(m, "fire"), undefined, "%1,2");
});

// ---------------------------------------------------------------- personel / ciro

test("personel/ciro: hedefin (%30) altı ve eşiği çıkmaz, üstü orta, %38 ve üstü önemli; veri yoksa sessiz", () => {
  const sube = { id: "tuzla", name: "Tuzla" };
  const p = (oran: number | null) => personelCiroIcgorusu({ sube, onek: false }, { ay: "2026-11", personelOrani: oran });
  assert.equal(p(0.25), null);
  assert.equal(p(0.3), null, "hedefin kendisi hedef üstü değil");
  const orta = p(0.34);
  assert.equal(orta?.onem, "orta");
  assert.match(orta?.baslik ?? "", /personel gideri ciroya oranla %34,0/);
  assert.match(orta?.rakam ?? "", /Hedef %30 · Kasım 2026/);
  assert.equal(p(0.4)?.onem, "yuksek");
  assert.equal(p(null), null);
});

test("personel/ciro: metinde tutar, kişi adı ve maaş yok; yalnız oran", () => {
  const x = personelCiroIcgorusu({ sube: { id: "marina", name: "Marina" }, onek: true }, { ay: "2026-11", personelOrani: 0.45 });
  assert.ok(x);
  assert.doesNotMatch(text(x), /₺/);
  assert.match(x.baslik, /^Marina: /);
  assert.equal(x.href, "/panel/raporlar/iscilik");
});

// ---------------------------------------------------------------- ürün maliyeti ve marj

const urun = (ad: string, o: Partial<UrunEtkisi> = {}): UrunEtkisi => ({
  ad,
  oncekiOran: 0.24,
  sonrakiOran: 0.29,
  oncekiMarj: 0.76,
  sonrakiMarj: 0.71,
  oncekiDurum: "İyi",
  sonrakiDurum: "İyi",
  kapali: false,
  ...o,
});

test("maliyet oranı: 3 puandan az artan sayılmaz; en çok artan rakamda; 'böyle kalsın' denen girmez; boş liste sessiz", () => {
  const sube = { id: "tuzla", name: "Tuzla" };
  const f = (list: UrunEtkisi[]) => maliyetOraniIcgorusu({ sube, onek: false }, list);
  assert.equal(f([]), null);
  assert.equal(f([urun("A", { sonrakiOran: 0.26 })]), null, "2 puan");
  const bir = f([urun("Latte Medium", { sonrakiOran: 0.275 })]);
  assert.equal(bir?.onem, "dusuk", "3,5 puan, tek ürün");
  assert.match(bir?.baslik ?? "", /1 ürünün maliyet oranı arttı/);
  assert.match(bir?.rakam ?? "", /En çok: Latte Medium %24 → %28/);
  assert.equal(f([urun("A", { sonrakiOran: 0.3 })])?.onem, "orta", "6 puan");
  assert.equal(f([urun("A", { sonrakiOran: 0.33 })])?.onem, "yuksek", "9 puan");
  assert.equal(f(Array.from({ length: 5 }, (_, i) => urun(`U${i}`, { sonrakiOran: 0.28 })))?.onem, "yuksek", "5 ürün");
  assert.equal(f([urun("A", { sonrakiOran: 0.33, kapali: true })]), null);
});

test("marj düşen ürün: İyi iken Dikkat ya da Düşük kâr'a geçenler; zaten hedef dışındaysa ya da hâlâ İyi ise girmez", () => {
  const sube = { id: "tuzla", name: "Tuzla" };
  const f = (list: UrunEtkisi[]) => marjDusenIcgorusu({ sube, onek: false }, list);
  assert.equal(f([urun("A")]), null, "hâlâ İyi");
  assert.equal(f([urun("A", { oncekiDurum: "Dikkat", sonrakiDurum: "Düşük kâr" })]), null, "zaten hedef dışıydı");
  const x = f([urun("Americano Small", { sonrakiDurum: "Dikkat", sonrakiMarj: 0.66 }), urun("B", { sonrakiDurum: "Dikkat", sonrakiMarj: 0.7 })]);
  assert.equal(x?.onem, "orta");
  assert.match(x?.baslik ?? "", /2 ürünün kâr marjı hedefin altına indi/);
  assert.match(x?.rakam ?? "", /En çok: Americano Small marj %76 → %66/);
  assert.equal(f([urun("A", { sonrakiDurum: "Düşük kâr" })])?.onem, "yuksek");
  assert.equal(f([urun("A", { sonrakiDurum: "Dikkat", kapali: true })]), null);
});

test("marj düşen ürün: şiddet ürün sayısı değil, en çok düşen marjın eşiğe oranı (öbür içgörülerle aynı ölçek)", () => {
  const sube = { id: "tuzla", name: "Tuzla" };
  const cok = Array.from({ length: 12 }, (_, i) => urun(`U${i}`, { sonrakiDurum: "Dikkat", oncekiMarj: 0.72, sonrakiMarj: 0.7 }));
  const az = [urun("A", { sonrakiDurum: "Dikkat", oncekiMarj: 0.8, sonrakiMarj: 0.7 })];
  const s12 = marjHam({ sube, onek: false }, cok)?.siddet ?? NaN;
  const s1 = marjHam({ sube, onek: false }, az)?.siddet ?? NaN;
  assert.ok(Math.abs(s12 - 0.4) < 1e-9, `12 ürün, 2 puan: ${s12}`);
  assert.ok(Math.abs(s1 - 2) < 1e-9, `1 ürün, 10 puan: ${s1}`);
  // Aynı önemde 10 puanlık tek düşüş 2 puanlık on iki düşüşün önüne geçer
  assert.ok(s1 > s12);
});

test("urunEtkisiOf: ürün adı 'Latte|Medium' → 'Latte Medium', onaylı ürün kapalı", () => {
  const u = urunEtkisiOf({ key: "Latte|Medium", ratioBefore: 0.2, ratioAfter: 0.25, marginBefore: 0.8, marginAfter: 0.75, statusBefore: "İyi", statusAfter: "Dikkat", acknowledged: true });
  assert.equal(u.ad, "Latte Medium");
  assert.equal(u.kapali, true);
  assert.equal(urunEtkisiOf({ key: "X|Y", ratioBefore: 0, ratioAfter: 0, marginBefore: 0, marginAfter: 0, statusBefore: "İyi", statusAfter: "İyi" }).kapali, false);
});

// ---------------------------------------------------------------- şube şube birleştirme ve sıralama

test("birleştirme: iki şubede de aynı çıkan ürün maliyeti içgörüsü tek 'Tüm şubeler' olur; farklıysa her şubenin kendisi kalır", () => {
  const urunler = [urun("Latte Medium", { sonrakiOran: 0.3 })];
  const model = (u: UrunEtkisi[]) => ({ ay: "2026-11", netCiro: null, zayiMaliyeti: 0, personelOrani: null, urunler: u });
  const ayni = icgoruBirlestir([subeIcgoruleri({ ...girdi([]), model: model(urunler) }, true), subeIcgoruleri({ ...girdi([], MARINA), model: model(urunler) }, true)]);
  const ortak = ayni.filter((x) => x.tur === "maliyet-orani");
  assert.equal(ortak.length, 1);
  assert.equal(ortak[0].sube, null);
  assert.match(ortak[0].baslik, /^Tüm şubeler: 1 ürünün maliyet oranı arttı/);
  assert.equal(ortak[0].id, "maliyet-orani:hepsi");
  // Marina'nın fiyatıyla oran farklı: ayrı kalır
  const farkli = icgoruBirlestir([
    subeIcgoruleri({ ...girdi([]), model: model(urunler) }, true),
    subeIcgoruleri({ ...girdi([], MARINA), model: model([urun("Latte Medium", { sonrakiOran: 0.32 })]) }, true),
  ]).filter((x) => x.tur === "maliyet-orani");
  assert.equal(farkli.length, 2);
  assert.deepEqual(farkli.map((x) => x.sube?.id).sort(), ["marina", "tuzla"]);
  // Tek şubede birleştirme yok
  assert.equal(icgoruBirlestir([subeIcgoruleri({ ...girdi([]), model: model(urunler) }, false)]).filter((x) => x.tur === "maliyet-orani")[0].sube?.id, "tuzla");
  // Yalnız bir şubede çıkan ortak sayılmaz
  const biri = icgoruBirlestir([subeIcgoruleri({ ...girdi([]), model: model(urunler) }, true), subeIcgoruleri({ ...girdi([], MARINA), model: model([]) }, true)]);
  assert.equal(biri.filter((x) => x.tur === "maliyet-orani")[0].sube?.id, "tuzla");
});

test("sıralama: önce önem, sonra şiddet, sonra tür sırası; iyi haber sonda; sabitler tek yerde", () => {
  const x = (tur: Icgoru["tur"], onem: Icgoru["onem"], siddet: number, ton: Icgoru["ton"] = "kotu"): Icgoru => ({
    id: `${tur}:${onem}:${siddet}`,
    tur,
    sube: TUZLA,
    baslik: tur,
    konu: tur,
    rakam: "",
    neden: "",
    href: "/panel",
    bak: "",
    onem,
    ton,
    siddet,
  });
  const sirali = icgoruSirala([x("ciro-hafta", "dusuk", 9, "iyi"), x("fire", "orta", 1.5), x("kasa-farki", "orta", 1.5), x("fis", "yuksek", 1.2), x("ikram", "yuksek", 2.5), x("marj-dusen", "orta", 3)]);
  assert.deepEqual(
    sirali.map((i) => i.tur),
    ["ikram", "fis", "marj-dusen", "kasa-farki", "fire", "ciro-hafta"],
  );
  assert.equal(ICGORU_ESIK.kartta, 5);
  assert.equal(ICGORU_ESIK.bugun, 3);
});

test("şubeler arası sıra: aynı önem ve şiddette şubenin verilme sırası (Tuzla önce)", () => {
  const rows = [...weeks("tuzla", 700, 1000), ...weeks("marina", 700, 1000)];
  const hepsi = icgoruBirlestir([subeIcgoruleri(girdi(rows, TUZLA), true), subeIcgoruleri(girdi(rows, MARINA), true)]).filter((x) => x.tur === "ciro-hafta");
  assert.deepEqual(hepsi.map((x) => x.sube?.id), ["tuzla", "marina"]);
});

// ---------------------------------------------------------------- hesap motoru (tohum veri): ay seçimi, olgular, kişi adı ve maaş

const seed: SeedData = JSON.parse(readFileSync(join(__dirname, "fixtures/baslangic/veri.json"), "utf8"));
const base = datasetFromSeed(seed);
const ds = { ...base, settings: { ...base.settings, kdvHizmet: base.settings.kdv } };

test("değerlendirilen ay: ayın 8'i geçmişse bu ay, değilse önceki ay", () => {
  assert.equal(degerlendirmeAyi("2026-12-02"), "2026-11");
  assert.equal(degerlendirmeAyi("2026-12-07"), "2026-11");
  assert.equal(degerlendirmeAyi("2026-12-08"), "2026-12");
  assert.equal(degerlendirmeAyi("2026-01-03"), "2025-12");
  assert.equal(ICGORU_ESIK.enAzAyGunu, 8);
});

test("modelOlgulari: ay, KDV hariç ciro, zayi maliyeti ve personel oranı motorun rakamlarından; ciro yoksa oranlar yok", () => {
  const model = createModel(ds);
  const o = modelOlgulari(model, "2026-10-20");
  assert.equal(o.ay, "2026-10");
  const c = model.pnlMonth("2026-10");
  assert.ok(c.revenueTotalNet && c.revenueTotalNet > 0);
  assert.equal(o.netCiro, c.revenueTotalNet);
  assert.ok(o.personelOrani !== null && Math.abs(o.personelOrani - c.sections.personel / c.revenueTotalNet) < 1e-12);
  assert.equal(o.zayiMaliyeti, 0);
  // Zayi kaydı: ürün adedi × reçete maliyeti motorun zayi özetiyle aynı
  const p = model.activeProducts.find((x) => x.cost > 0)!;
  const withWaste = createModel({ ...ds, wasteEntries: [{ date: "2026-10-12", kind: "zayi", productId: p.product.id, ingredientId: null, qty: 10, factor: 1 }] });
  const w = modelOlgulari(withWaste, "2026-10-20");
  assert.ok(w.zayiMaliyeti > 0);
  assert.equal(w.zayiMaliyeti, withWaste.wasteSummary("2026-10").zayi.cost);
  // Ciro girilmemiş ay: oranlar çıkmaz (sıfıra bölünmez)
  const bos = modelOlgulari(model, "2027-06-20");
  assert.equal(bos.netCiro, null);
  assert.equal(bos.personelOrani, null);
  assert.equal(fireIcgorusu({ sube: { id: "tuzla", name: "Tuzla" }, onek: false }, bos, ANA_PARA_BICIMI), null);
});

test("kişi adı ve maaş içgörü metnine girmez (personel yalnız oran)", () => {
  const adli = { ...ds, staff: ds.staff.map((p, i) => ({ ...p, name: `Zeynep Kaya${i}`, netSalary: 41_237 + i })) };
  const model = createModel(adli);
  const olgu = modelOlgulari(model, "2026-10-20");
  // Hedefi aşan bir oran zorlanır: metin kurulur ve taranır
  const zorla = { ...olgu, personelOrani: 0.5, zayiMaliyeti: 50_000 };
  const list = subeIcgoruleri({ ...girdi([]), model: zorla }, true);
  assert.ok(find(list, "personel-ciro") && find(list, "fire"));
  const hepsi = list.map(text).join("\n");
  for (const p of adli.staff) {
    assert.ok(!hepsi.includes(p.name), `kişi adı sızdı: ${p.name}`);
    assert.ok(!hepsi.includes(String(p.netSalary)) && !hepsi.includes("41.237"), "maaş sızdı");
  }
  assert.doesNotMatch(find(list, "personel-ciro")!.rakam, /₺/);
});

// ---------------------------------------------------------------- kart (sunucuda çizilir)

async function render(props: { items: Icgoru[]; veri: boolean; kisa?: boolean; birim?: string }): Promise<string> {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const { IcgoruKarti } = await import("../src/app/panel/icgoruler-card");
  const html = renderToStaticMarkup(createElement(IcgoruKarti, { birim: "TRY", ...props }));
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/ /g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function ornek(n: number): Icgoru[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `fire:s${i}`,
    tur: "fire" as const,
    sube: { id: `s${i}`, name: `Şube ${i}` },
    baslik: `Şube ${i}: zayi maliyeti ciroya oranla %3,${i}`,
    konu: "k",
    rakam: `${i + 1}.000 ₺ · Kasım 2026`,
    neden: `Neden ${i}`,
    href: "/panel/zayi",
    bak: "Zayi ve ikram",
    onem: i === 0 ? ("yuksek" as const) : ("orta" as const),
    ton: "kotu" as const,
    siddet: 1,
  }));
}

test("kart: ilk beşi gösterir, kalanını 'Tümü' ile açar; her satırda başlık, rakam, neden ve nereye bak", async () => {
  const txt = await render({ items: ornek(7), veri: true });
  assert.match(txt, /İçgörüler/);
  assert.match(txt, /7 not/);
  assert.match(txt, /1 önemli/);
  assert.match(txt, /Şube 0: zayi maliyeti ciroya oranla %3,0 1\.000 ₺ · Kasım 2026 Neden 0 Nereye bak: Zayi ve ikram/);
  assert.match(txt, /Şube 4:/);
  assert.doesNotMatch(txt, /Şube 5:/, "altıncı satır 'Tümü'nün arkasında");
  assert.match(txt, /Tümü \(2 not daha\)/);
  const az = await render({ items: ornek(5), veri: true });
  assert.doesNotMatch(az, /Tümü/);
});

test("kart: kişiye kapalı ekranın notu kalır, bağlantısı ve 'Nereye bak'ı çizilmez; bütün işletmeyi gören yöneticide aynı kart", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const { IcgoruKarti } = await import("../src/app/panel/icgoruler-card");
  const { kapaliAdresler } = await import("../src/lib/yonetici-kapsami");
  const items = ornek(2);
  items[0] = { ...items[0], href: "/panel/urunler#zamlar", bak: "Ürünler › zamlar" };
  const ciz = (kapali?: string[]) => renderToStaticMarkup(createElement(IcgoruKarti, { birim: "TRY", veri: true, items, kapaliAdresler: kapali }));
  const sinirli = kapaliAdresler({ role: "admin", subeKapsami: ["tuzla"], anaIsletme: false }, items);
  assert.deepEqual(sinirli, ["/panel/urunler#zamlar"]);
  const html = ciz(sinirli);
  assert.ok(html.includes("Şube 0: zayi maliyeti") && html.includes('href="/panel/zayi"'), "not ve açık ekranın bağlantısı durur");
  assert.doesNotMatch(html, /\/panel\/urunler|Ürünler › zamlar/);
  for (const k of [{ subeKapsami: null, anaIsletme: true }, { subeKapsami: ["tuzla", "marina", "online"], anaIsletme: true }]) {
    const liste = kapaliAdresler({ role: "admin", ...k }, items);
    assert.deepEqual(liste, []);
    assert.equal(ciz(liste), ciz());
  }
  assert.match(ciz(), /href="\/panel\/urunler#zamlar"/);
});

test("kart: Bugün'ün kısa hâli en önemli üçü gösterir, neden ve bağlantı satırı yok, Genel bakış'a bağlanır", async () => {
  const txt = await render({ items: ornek(5), veri: true, kisa: true });
  assert.match(txt, /Şube 2:/);
  assert.doesNotMatch(txt, /Şube 3:/);
  assert.doesNotMatch(txt, /Neden 0|Nereye bak/);
  assert.match(txt, /Tüm 5 not Genel bakış'ta/);
});

test("kart: boş durum (veri var ama öne çıkan yok / henüz veri yok) hata vermez ve sıfır ya da ₺ yazmaz", async () => {
  const yok = await render({ items: [], veri: true });
  assert.match(yok, /Şu an öne çıkan bir değişiklik yok/);
  const veriYok = await render({ items: [], veri: false });
  assert.match(veriYok, /Karşılaştırma yapacak kadar kasa verisi henüz yok/);
  assert.doesNotMatch(yok + veriYok, /₺|undefined|NaN/);
  const kisa = await render({ items: [], veri: true, kisa: true });
  assert.match(kisa, /Şu an öne çıkan bir değişiklik yok/);
});
