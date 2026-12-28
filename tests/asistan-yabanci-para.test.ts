// Asistanın ve Claude bağlantısının okuma araçları yabancı para birimli şubede (PN08; docs/PARA-BICIMI.md › PN08), saf:
// - ay_ozeti'nin yabancı karşılığı (src/lib/mcp/answers/yabanci-ay.ts): Genel bakış ve Gelir-gider'in rakamları (KDV hariç
//   ciro ülkenin oranıyla, kayıtlı giderlerle kâr), tutarlar şubenin para biriminde, Türk lirası izi yok; iadeli ay (PN05)
//   ve oranı bilinmeyen ülke; yılın ayları Gelir-gider'in yabancı tablosuyla aynı; sesli kanalın dar biçimi.
// - kasa_raporlari'nın hesap satırları kapsamın para biriminde (Türk lirasında metin bugünkü gibi).
// - sesli asistanın gelir_gider (mal maliyeti yok) ve kacak_kayip (yalnız miktar) araçları yabancı okumada.
// Veritabanındaki sınama: tests/asistan-yabanci-para-db.test.ts. Çalıştırma: npx tsx --test tests/asistan-yabanci-para.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { asilposKartMetin } from "../src/app/panel/ayarlar/asilpos-metin";
import { ALL_BRANCHES, DEFAULT_BRANCHES, type BranchRow } from "../src/lib/branches";
import { createModel } from "../src/lib/calc/engine";
import type { Dataset, ExpenseCategory, ExpenseEntry, FixedExpense } from "../src/lib/calc/types";
import { resolveMonths, tillMonths, type TillRow } from "../src/lib/cash-month";
import { ekranParadaAcik } from "../src/lib/ekran-para";
import { paraBicimi } from "../src/lib/format";
import { sesYabanciAyOzeti, sesYabanciYilOzeti, YABANCI_AY_OZETI_NOTU, YABANCI_AY_OZETI_ORANSIZ_NOTU, YABANCI_YIL_OZETI_ORANSIZ_NOTU, YIL_OZETI_NOTU } from "../src/lib/kisisel-ucret";
import { cashReportSummary, type CashReportLike } from "../src/lib/mcp/answers/cash";
import { yabanciAySummary, yabanciYilSummary } from "../src/lib/mcp/answers/yabanci-ay";
import { kurus, sumKurus } from "../src/lib/money";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { ulkeOf } from "../src/lib/sube-tipi";
import { brutMarjEkranda, kdvHaricNotu, YABANCI_BRUT_EKRANDA, YABANCI_BRUT_YERI, yabanciKar } from "../src/lib/yabanci-rapor";
import { readTools, type AsilposCardRead, type DailySaleRead, type ReadToolDeps } from "../src/server/ai/assistant/read-tools";
import { sesVerisi } from "../src/server/asistan-ses/bicim";
import { ekAraclar, miktaraGoreKacak, type AyOku, type EkOkuyucular, type HatirlaticiOku, type KacakKalemi, type KacakOku, type MagazaKacakOku } from "../src/server/asistan-ses/ek-araclar";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const seed: SeedData = JSON.parse(readFileSync(join(__dirname, "fixtures/baslangic/veri.json"), "utf8"));
const M = "2026-11";
const KENYA = "nairobi";
const KES = paraBicimi("KES");
const YER = "Kenya şubesinde";
const CTX = { base: "https://panel.test" };
/** Türk lirası izi (P12'nin sızıntı taramasıyla aynı) */
const TL_IZI = /₺|\bTL\b|\b[Ll]ira\b|\bTRY\b/;

type Vat = NonNullable<TillRow["vat"]>;
type Iade = NonNullable<TillRow["iade"]>;
const gun = (date: string, zTotal: number, vat?: Vat, iade?: Iade): TillRow => ({ date, zTotal, card: 0, mealCard: 0, discounts: 0, offRevenue: 0, branchId: KENYA, ...(vat ? { vat } : {}), ...(iade ? { iade } : {}) });

/** Dökümlü gün (Σ matrah + KDV = 11.600), dökümsüz gün, tutmayan döküm: tests/yabanci-kdv.test.ts ile aynı günler */
const DOKUMLU: Vat = [
  { rate: 16, base: 8_620.69, vat: 1_379.31 },
  { rate: 0, base: 1_600, vat: 0 },
];
const TUTMAYAN: Vat = [{ rate: 16, base: 5_000, vat: 800 }];
const IADE: Iade = { count: 2, total: 1_160, vat: [{ rate: 16, base: 1_000, vat: 160 }] };
const SATIRLAR = (iadeli = false): TillRow[] => [gun(`${M}-01`, 11_600, DOKUMLU, iadeli ? IADE : undefined), gun(`${M}-02`, 5_000), gun(`${M}-03`, 7_000, TUTMAYAN)];
/** Elle hesap: 8.620,69 + 1.600 + 5.000 ÷ 1,16 + 7.000 ÷ 1,16 */
const NET = 20_565.51;
const CIRO = 23_600;

const SABIT: FixedExpense = { id: 9101, name: "Dükkan kirası", section: "kira", period: "aylik", amount: 30_000, note: null, active: true, startMonth: null, endMonth: null, sortOrder: 1, branchId: KENYA };
const KATEGORI: ExpenseCategory = { id: 9201, name: "Maaşlar (elden)", section: "personel", panelGroup: "personel", invoiceCategory: null, monthly: true, active: true, sortOrder: 1 };
const HARCAMA: ExpenseEntry = { id: 9301, date: `${M}-10`, categoryId: KATEGORI.id, description: null, amount: 12_500, paymentMethod: "nakit", note: null, branchId: KENYA };
/** Cirosuz ama giderli ay (Ekim): yalnız aylık harcama, kasa raporu yok (açık gün yok, sabit gider oranlanmaz) */
const EKIM = "2026-10";
const EKIM_HARCAMASI: ExpenseEntry = { ...HARCAMA, id: 9302, date: `${EKIM}-10`, amount: 8_000 };

/** Kenya şubesinin görünümü: Türkiye fikstürünün ayları, satışları ve faturaları yok; şubenin kendi kayıtları */
function kenyaDs(opt: { iadeli?: boolean; oran?: number | null; ekimHarcamasi?: boolean } = {}): Dataset {
  const base = datasetFromSeed(seed);
  const rows = SATIRLAR(opt.iadeli);
  const tills = tillMonths(rows, rows.at(-1)!.date, rows[0].date, [], [], rows[0].date, null, undefined, { froms: null, tills: [KENYA] });
  return {
    ...base,
    currentMonth: "2026-12",
    months: resolveMonths([], tills),
    salesLines: [],
    invoices: [],
    staff: [],
    purchaseQuantities: [],
    fixedExpenses: [SABIT],
    expenseCategories: [KATEGORI],
    expenseEntries: opt.ekimHarcamasi ? [EKIM_HARCAMASI, HARCAMA] : [HARCAMA],
    branchView: { id: KENYA, name: "Nairobi", kind: "fiziksel" },
    yabanciKdv: { oran: opt.oran === undefined ? 0.16 : opt.oran },
  };
}

/** Çıktının her metninde Türk lirası izi yok */
function izsiz(v: unknown, ne: string): void {
  const t = JSON.stringify(v);
  assert.doesNotMatch(t, TL_IZI, `${ne}: ${t.match(new RegExp(`.{0,60}(${TL_IZI.source}).{0,30}`))?.[0]}`);
}

test("ay özeti (yabancı): Genel bakış ve Gelir-gider'in rakamları; hesap satırları şilinle, Türk lirası izi yok", () => {
  const model = createModel(kenyaDs());
  const o = yabanciAySummary(model, M, CTX, KES, YER);
  const k = yabanciKar(model.pnlMonth(M));
  assert.equal(o.paraBirimi, "KES");
  assert.equal(o.durum, "bitti");
  assert.deepEqual(o.gerceklesen, {
    ciroKdvDahil: CIRO,
    ciroKdvHaric: NET,
    kdv: model.posNet(M)!.vat,
    sabitGiderler: 30_000,
    aylikHarcamalar: 12_500,
    toplamGider: 42_500,
    kar: k.kar,
    karMarjiYuzde: Math.round((k.kar! / NET) * 1000) / 10,
  });
  assert.equal(o.gerceklesen!.kar, -21_934.49);
  assert.equal(sumKurus([o.gerceklesen!.ciroKdvHaric!, o.gerceklesen!.kdv!]), CIRO, "KDV hariç ciro + KDV = Z");
  assert.ok(o.hesap.includes("Kâr / zarar (kayıtlı giderlerle) = KDV hariç ciro − kayıtlı giderler = 20.566 KES − 42.500 KES = -21.934 KES"), o.hesap.join("\n"));
  // Nasıl bulundu: dökümü tutan gün dökümden, öbür iki gün ülkenin oranıyla
  assert.ok(
    o.hesap.some((h) => /^KDV hariç ciro = 1 gün kasanın KDV dökümünden \(ciro 11\.600 KES, matrah 10\.221 KES\) \+ 2 gün ülkenin standart oranıyla \(12\.000 KES ÷ 1,16 = 10\.345 KES\) = 20\.566 KES; KDV 3\.034 KES$/.test(h)),
    o.hesap.join("\n"),
  );
  assert.ok(o.hesap.some((h) => h.startsWith("Kayıtlı giderler = şubenin sabit giderleri 30.000 KES + aylık harcamaları 12.500 KES = 42.500 KES.")));
  assert.deepEqual(o.not, { baslik: kdvHaricNotu("genel-bakis", YER, "KES", 0.16).title, metin: kdvHaricNotu("genel-bakis", YER, "KES", 0.16).text });
  assert.ok(o.kaynak.includes("Tutarlar KES; para dönüşümü yok"));
  assert.equal(o.panelAdresi, "https://panel.test/panel?ay=2026-11");
  // Türkiye'nin cevabının alanları (mal maliyeti, bordro, reçeteye göre kâr, tahmin, başabaş) yok
  for (const alan of ["teorik", "tahmin", "basaBas", "enCokKazandiran"]) assert.ok(!(alan in o), alan);
  izsiz(o, "ay özeti");
  // Bölünmez boşluk yok (JSON okunaklı)
  assert.doesNotMatch(JSON.stringify(o), / | /);
});

test("ay ve yıl özeti (yabancı), mağazada (PN12): not brüt marjın ekranda olduğunu söyler, \"gösterilmez\" demez; rakamlar aynı", () => {
  const model = createModel(kenyaDs());
  const ay = yabanciAySummary(model, M, CTX, KES, YER, true);
  const yil = yabanciYilSummary(model, 2026, CTX, KES, YER, true);
  for (const metin of [ay.not.metin, yil.not.metin]) {
    assert.ok(metin.includes(YABANCI_BRUT_EKRANDA), metin);
    assert.doesNotMatch(metin, /Brüt marj, başabaş/, metin);
    assert.ok(!metin.includes(YABANCI_BRUT_YERI), metin);
  }
  assert.deepEqual({ ...ay, not: null }, { ...yabanciAySummary(model, M, CTX, KES, YER), not: null });
  assert.deepEqual({ ...yil, not: null }, { ...yabanciYilSummary(model, 2026, CTX, KES, YER), not: null });
  izsiz([ay, yil], "mağazanın ay ve yıl özeti");
  // Hangi şubede: yalnız perakende; kafede, "Tümü"nde ve kütükte olmayan şubede hayır
  const subeler: Pick<BranchRow, "id" | "country" | "businessType">[] = [
    { id: "magaza", country: "KE", businessType: "perakende" },
    { id: "kafe", country: "KE", businessType: "kafe" },
  ];
  assert.deepEqual(["magaza", "kafe", ALL_BRANCHES, "yok"].map((s) => brutMarjEkranda(s, subeler)), [true, false, false, false]);
});

test("ay özeti (yabancı), önceki gün iadeli ay (PN05): net ciro satırı, KDV hariç ciro ve kâr iade düşülmüş, not iadeyi söyler", () => {
  const model = createModel(kenyaDs({ iadeli: true }));
  const o = yabanciAySummary(model, M, CTX, KES, YER);
  const g = o.gerceklesen!;
  assert.equal(g.ciroKdvDahil, CIRO, "Z değişmez");
  assert.deepEqual(g.iade, { belge: 2, tutarKdvDahil: 1_160 });
  assert.equal(g.netCiroKdvDahil, CIRO - 1_160);
  assert.equal(g.ciroKdvHaric, kurus(NET - 1_000));
  assert.equal(g.kar, yabanciKar(model.pnlMonth(M)).kar);
  assert.ok(o.hesap.includes("Net ciro (KDV dahil) = POS cirosu 23.600 KES − önceki gün iadeleri 1.160 KES (2 belge) = 22.440 KES"), o.hesap.join("\n"));
  assert.ok(o.hesap.some((h) => / − önceki gün iadelerinin matrahı 1\.000 KES = 19\.566 KES; KDV /.test(h)), o.hesap.join("\n"));
  assert.equal(o.not.metin, kdvHaricNotu("genel-bakis", YER, "KES", 0.16, true).text);
  izsiz(o, "iadeli ay");
});

test("ay özeti (yabancı), ülkenin oranı bilinmiyor: KDV hariç ciro ve kâr null, uyarı; Türk oranıyla hesaplanmaz", () => {
  const o = yabanciAySummary(createModel(kenyaDs({ oran: null })), M, CTX, KES, YER);
  assert.equal(o.gerceklesen!.ciroKdvDahil, CIRO);
  assert.equal(o.gerceklesen!.ciroKdvHaric, null);
  assert.equal(o.gerceklesen!.kdv, null);
  assert.equal(o.gerceklesen!.kar, null);
  assert.deepEqual(o.uyarilar, ["Şubenin ülkesinin KDV oranı bilinmiyor: KDV hariç ciro ve kâr hesaplanmadı."]);
  assert.ok(!o.hesap.some((h) => /KDV hariç ciro =/.test(h)));
  izsiz(o, "oransız");
});

test("ay özeti (yabancı), verisi olmayan ay: gerçekleşen yok, ciro uyarısı", () => {
  const o = yabanciAySummary(createModel(kenyaDs()), "2026-09", CTX, KES, YER);
  assert.equal(o.gerceklesen, null);
  assert.match(o.uyarilar[0], /^Eylül 2026 için POS cirosu girilmedi/);
  izsiz(o, "boş ay");
});

test("ay ve yıl özeti (yabancı), ülkenin oranı bilinmiyor, cirosuz ama giderli ay: kâr ve marj null (ekranlar kâr kartını ve satırını çizmez); sesli kanalın notu oranı söyler", () => {
  const model = createModel(kenyaDs({ oran: null, ekimHarcamasi: true }));
  const o = yabanciAySummary(model, EKIM, CTX, KES, YER);
  assert.equal(o.kdvOrani, null);
  assert.equal(o.gerceklesen!.ciroKdvDahil, null);
  assert.equal(o.gerceklesen!.toplamGider, 8_000);
  assert.equal(o.gerceklesen!.kar, null, "Türk oranıyla da, eksi giderle de kâr verilmez");
  assert.equal(o.gerceklesen!.karMarjiYuzde, null);
  assert.ok(o.uyarilar.includes("Şubenin ülkesinin KDV oranı bilinmiyor: KDV hariç ciro ve kâr hesaplanmadı."), o.uyarilar.join("\n"));
  assert.ok(!o.hesap.some((h) => /^Kâr \/ zarar/.test(h)), o.hesap.join("\n"));
  // Sesli kanal: kâr null, not "kâr kayıtlı giderlerle" demez, oranın bilinmediğini söyler
  const ses = sesYabanciAyOzeti(o);
  assert.equal(ses.kar, null);
  assert.equal(ses.not, YABANCI_AY_OZETI_ORANSIZ_NOTU);
  assert.doesNotMatch(ses.not, /kâr kayıtlı giderlerle/);
  assert.match(ses.not, /KDV oranı bilinmiyor/);
  // Yıl: her ayın kârı ve toplamın kârı null (Gelir-gider kâr satırını çizmez); gider toplamı kalır
  const y = yabanciYilSummary(model, 2026, CTX, KES, YER);
  assert.equal(y.kdvOrani, null);
  assert.deepEqual(y.aylar.map((a) => [a.ay, a.kar]), [[EKIM, null], [M, null]]);
  assert.deepEqual(y.toplam, { ciroKdvDahil: CIRO, ciroKdvHaric: null, gider: 50_500, kar: null });
  const sesYil = sesYabanciYilOzeti(y);
  assert.deepEqual(sesYil.toplam, { ciroKdvHaric: null, toplamGider: 50_500, kar: null });
  assert.equal(sesYil.not, YABANCI_YIL_OZETI_ORANSIZ_NOTU);
  assert.match(sesYil.not, /KDV oranı bilinmiyor/);
  izsiz([o, ses, y, sesYil], "oransız giderli ay");
  // Oran biliniyorken notlar bugünkü gibi
  const bilinen = createModel(kenyaDs());
  assert.equal(yabanciAySummary(bilinen, M, CTX, KES, YER).kdvOrani, 0.16);
  assert.equal(sesYabanciAyOzeti(yabanciAySummary(bilinen, M, CTX, KES, YER)).not, YABANCI_AY_OZETI_NOTU);
  assert.equal(sesYabanciYilOzeti(yabanciYilSummary(bilinen, 2026, CTX, KES, YER)).not, YIL_OZETI_NOTU);
});

test("ay özeti (yabancı), oran biliniyor, cirosuz ama giderli ay: kâr yalnız giderlerle (Genel bakış'ın kartıyla aynı sayı), uyarı bunu söyler", () => {
  const model = createModel(kenyaDs({ ekimHarcamasi: true }));
  const o = yabanciAySummary(model, EKIM, CTX, KES, YER);
  const g = o.gerceklesen!;
  assert.equal(g.ciroKdvDahil, null);
  assert.equal(g.ciroKdvHaric, null);
  assert.equal(g.kar, -8_000);
  assert.equal(g.kar, yabanciKar(model.pnlMonth(EKIM)).kar, "Genel bakış'ın kârı ve Gelir-gider'in kâr hücresi");
  assert.equal(g.karMarjiYuzde, null);
  assert.deepEqual(o.uyarilar, ["Ekim 2026 için POS cirosu girilmedi (Satışlar'daki ay bilgisi ya da kasa raporu): kâr yalnız kayıtlı giderlerle bulundu, ciro sıfır sayıldı."]);
  // Yıl: aynı sayı Gelir-gider'in sütununda ve toplamda
  const y = yabanciYilSummary(model, 2026, CTX, KES, YER);
  assert.equal(y.aylar.find((a) => a.ay === EKIM)!.kar, -8_000);
  assert.equal(y.toplam.kar, sumKurus([-8_000, -21_934.49]));
  izsiz(o, "cirosuz ay");
});

/** Hesap satırlarındaki tutarın yazısı (bölünmez boşluk düz) */
const kes = (v: number) => KES.tl(v).replace(/[  ]/g, " ");

test("ay özeti (yabancı), kesirli oran (%16,5): KDV böleni oranın ondalığıyla (÷ 1,165), iki ondalığa yuvarlanmaz", () => {
  const model = createModel(kenyaDs({ oran: 0.165 }));
  const o = yabanciAySummary(model, M, CTX, KES, YER);
  const h = o.hesap.find((x) => x.startsWith("KDV hariç ciro ="))!;
  assert.match(h, /2 gün ülkenin standart oranıyla \(12\.000 KES ÷ 1,165 = /, h);
  assert.doesNotMatch(h, /÷ 1,17\b/);
  // Böleni hesapla aynı: 12.000 ÷ 1,165, kuruşa (motorun gün gün yuvarlaması)
  assert.equal(model.posNet(M)!.ulke!.oranla.matrah, sumKurus([kurus(5_000 / 1.165), kurus(7_000 / 1.165)]));
});

test("ay özeti (yabancı), dökümlü ve oranla gün yokken: hesap ayın toplamı cümlesine düşer (boş \"=  =\" yok)", () => {
  const gercek = createModel(kenyaDs({ oran: 0.165 }));
  const net = kurus(CIRO / 1.165);
  const vat = kurus(CIRO - net);
  const pos = gercek.posNet(M)!;
  // Kasa ayı ama günü olmayan döküm (savunma dalı): ne dökümlü ne oranla gün
  const sahte = { ...pos, net, vat, ulke: { oran: 0.165, ayToplami: false, dokum: { gun: 0, ciro: 0, matrah: 0, kdv: 0 }, oranla: { gun: 0, ciro: CIRO, matrah: net } } };
  const model = Object.assign(Object.create(gercek), { posNet: (m: string) => (m === M ? sahte : gercek.posNet(m)) }) as typeof gercek;
  const o = yabanciAySummary(model, M, CTX, KES, YER);
  const h = o.hesap.find((x) => x.startsWith("KDV hariç ciro ="))!;
  assert.equal(h, `KDV hariç ciro = 23.600 KES ÷ 1,165 (ayın cirosu tek seferde, ülkenin standart oranı %16,5) = ${kes(net)}; KDV ${kes(vat)}`);
  assert.doesNotMatch(o.hesap.join("\n"), /= {1,2}=/);
});

test("yıl özeti (yabancı): Gelir-gider'in yabancı tablosunun sütunları ve toplamı; sesli kanalın dar biçimi", () => {
  const model = createModel(kenyaDs());
  const y = yabanciYilSummary(model, 2026, CTX, KES, YER);
  assert.deepEqual(
    y.aylar.map((a) => a.ay),
    [M],
    "yalnız cirosu, gideri ya da açık günü olan aylar (bu aya kadar)",
  );
  assert.deepEqual(y.aylar[0], { ay: M, ayAdi: "Kasım 2026", ciroKdvDahil: CIRO, ciroKdvHaric: NET, gider: 42_500, kar: -21_934.49 });
  assert.deepEqual(y.toplam, { ciroKdvDahil: CIRO, ciroKdvHaric: NET, gider: 42_500, kar: -21_934.49 });
  assert.match(y.hesap[1], /→ KDV hariç ciro 20\.566 KES − gider 42\.500 KES = -21\.934 KES$/);
  izsiz(y, "yıl özeti");
  const ses = sesYabanciYilOzeti(y);
  assert.deepEqual(ses.aylar, [{ ay: M, ayAdi: "Kasım 2026", ciroKdvHaric: NET, toplamGider: 42_500, kar: -21_934.49 }]);
  assert.deepEqual(ses.toplam, { ciroKdvHaric: NET, toplamGider: 42_500, kar: -21_934.49 });
});

test("ay özeti, sesli kanal (yabancı): izinli alanlar; mal maliyeti yok (null), ay sonu tahmini yok", () => {
  const o = yabanciAySummary(createModel(kenyaDs()), M, CTX, KES, YER);
  const ses = sesYabanciAyOzeti(o);
  assert.deepEqual(Object.keys(ses).sort(), ["ay", "ayAdi", "ciroKdvHaric", "durum", "kar", "karMarjiYuzde", "malMaliyeti", "malMaliyetiOraniYuzde", "not", "panelAdresi", "toplamGider"]);
  assert.equal(ses.malMaliyeti, null);
  assert.equal(ses.malMaliyetiOraniYuzde, null);
  assert.equal(ses.ciroKdvHaric, NET);
  assert.equal(ses.toplamGider, 42_500);
  assert.equal(ses.not, YABANCI_AY_OZETI_NOTU);
  izsiz(ses, "sesli ay özeti");
});

// ---------------------------------------------------------------- kasa_raporlari

const rapor = (date: string, o: Partial<CashReportLike> = {}): CashReportLike => ({
  date,
  zTotal: 777_777,
  cash: 700_000,
  card: 77_777,
  mealCard: 0,
  online: 0,
  other: 0,
  openingCash: 5_000,
  cashIn: 0,
  cashOut: 0,
  countedCash: 705_000,
  handedOver: 0,
  cashDiff: 0,
  revision: 1,
  ...o,
});

test("kasa raporları: hesap satırları kapsamın para biriminde (KES), Türk lirasında metin bugünkü gibi", () => {
  const ctx = { from: "2026-11-01", to: "2026-11-02", through: "2026-11-02", firstReport: "2026-11-01", before: null, base: CTX.base };
  const ke = cashReportSummary([rapor("2026-11-01"), rapor("2026-11-02", { cashDiff: -0.5 })], { ...ctx, para: KES });
  assert.equal(ke.toplam.zToplam, 1_555_554);
  assert.equal(ke.hesap[0], "Kasa farkı = sayılan nakit − (açılış + nakit satış + gün içinde giren − gün içinde çıkan); 1 KES'ten küçük fark tutuyor sayılır");
  assert.match(ke.hesap[1], /Z toplamı 1\.555\.554 KES \(nakit 1\.400\.000 KES, kart 155\.554 KES/);
  izsiz(ke, "kasa raporları KES");
  const tr = cashReportSummary([rapor("2026-11-01"), rapor("2026-11-02", { cashDiff: -0.5 })], { ...ctx, para: ANA_PARA_BICIMI });
  assert.equal(tr.hesap[0], "Kasa farkı = sayılan nakit − (açılış + nakit satış + gün içinde giren − gün içinde çıkan); 1 ₺'den küçük fark tutuyor sayılır");
  assert.match(tr.hesap[1], /Z toplamı 1\.555\.554 ₺ \(nakit 1\.400\.000 ₺, kart 155\.554 ₺/);
  // Rakamlar para biriminden bağımsız (dönüşüm yok)
  assert.deepEqual(ke.toplam, tr.toplam);
  assert.deepEqual(ke.gunluk, tr.gunluk);
});

// ---------------------------------------------------------------- Sesli asistanın araçları (sahte okuyucularla)

function okuyucular(o: { aylar?: AyOku[]; kacak?: KacakOku }): EkOkuyucular {
  const yok = () => Promise.reject(new Error("okunmamalı"));
  return {
    rol: () => "admin",
    kapsamla: (_s, fn) => fn(),
    aylar: async () => o.aylar ?? [],
    faturalar: yok,
    urunler: yok,
    kacak: async () => o.kacak!,
    eldekiStok: yok,
    zayi: yok,
    bekleyenOnaylar: yok,
    hatirlaticilar: yok,
    ozelGunler: yok,
    kasaGunleri: yok,
    urunSatislari: yok,
    fiyatOnerisiYaz: yok,
  };
}
const calistir = async (d: EkOkuyucular, name: string, args: Record<string, unknown>) => {
  const t = ekAraclar(d).find((x) => x.name === name)!;
  return (await t.run(t.inputSchema.parse(args) as never, { base: "", now: new Date("2026-12-02T10:00:00Z"), sesKanali: true })) as Record<string, unknown>;
};

test("gelir_gider (sesli): kayıtlı giderlerle okunan aylarda mal maliyetinin toplamı yok ve bilgi kârın nasıl bulunduğunu söyler; Türkiye bugünkü gibi", async () => {
  const yabanci: AyOku[] = [
    { ay: "2026-10", ayAdi: "Ekim 2026", ciroKdvHaric: 10_000, malMaliyeti: null, toplamGider: 4_000, kar: 6_000, kayitliGiderlerle: true },
    { ay: "2026-11", ayAdi: "Kasım 2026", ciroKdvHaric: NET, malMaliyeti: null, toplamGider: 42_500, kar: -21_934.49, kayitliGiderlerle: true },
  ];
  const ke = await calistir(okuyucular({ aylar: yabanci }), "gelir_gider", { baslangic: "2026-10", bitis: "2026-11" });
  assert.deepEqual(ke.toplam, { ciroKdvHaric: sumKurus([10_000, NET]), malMaliyeti: null, toplamGider: 46_500, kar: sumKurus([6_000, -21_934.49]) });
  assert.deepEqual(Object.keys((ke.aylar as object[])[0]).sort(), ["ay", "ayAdi", "ciroKdvHaric", "kar", "malMaliyeti", "toplamGider"], "okuyucunun işareti çıktıya geçmez");
  assert.match(String(ke.bilgi), /kayıtlı giderlerle/);
  assert.equal(ke.enKarliAy, "Ekim 2026");
  izsiz(ke, "gelir_gider");
  // Türkiye: işaretsiz aylar, bugünkü toplam ve bilgi
  const tr = await calistir(okuyucular({ aylar: yabanci.map((a) => ({ ay: a.ay, ayAdi: a.ayAdi, ciroKdvHaric: a.ciroKdvHaric, toplamGider: a.toplamGider, kar: a.kar, malMaliyeti: 100 })) }), "gelir_gider", { baslangic: "2026-10", bitis: "2026-11" });
  assert.equal((tr.toplam as { malMaliyeti: number }).malMaliyeti, 200);
  assert.equal(tr.bilgi, "Bu kanalda yalnız ciro, mal maliyeti, toplam gider ve kâr; gider kırılımı panelde Gelir-gider'de ve Panel asistanında.");
});

test("kacak_kayip (sesli): tutarsız okumada (yabancı şube) yalnız miktarlar; tutar alanları yok", async () => {
  const kacak: KacakOku = {
    ay: "2026-11",
    durum: "ok",
    sube: "Nairobi",
    tutarsiz: true,
    rapor: {
      kacakToplam: null,
      fazlaToplam: null,
      net: null,
      kacanlar: [{ malzeme: "Süt", fark: -2.5, birim: "LT", tutar: null }],
      fazlalar: [{ malzeme: "Şeker", fark: 1, birim: "KG", tutar: null }],
      sayilmayan: 1,
      tahminsiz: 0,
      eksikGun: 2,
    },
  };
  const r = await calistir(okuyucular({ kacak }), "kacak_kayip", {});
  for (const alan of ["kacakTutari", "fazlaTutari", "netTutar"]) assert.ok(!(alan in r), alan);
  assert.deepEqual(r.enCokKacan, [{ malzeme: "Süt", eksikMiktar: 2.5, birim: "LT" }]);
  assert.deepEqual(r.enCokFazla, [{ malzeme: "Şeker", fazlaMiktar: 1, birim: "KG" }]);
  assert.equal(r.gunSonuGelmeyenGun, 2);
  assert.match(String(r.bilgi), /tutarı bu şubede verilmez/);
  izsiz(r, "kacak_kayip");
  // Türkiye: tutarlar bugünkü gibi
  const tr = await calistir(
    okuyucular({ kacak: { ...kacak, tutarsiz: undefined, rapor: { ...kacak.rapor!, kacakToplam: -120, fazlaToplam: 20, net: -100, kacanlar: [{ ...kacak.rapor!.kacanlar[0], tutar: -120 }] } } }),
    "kacak_kayip",
    {},
  );
  assert.equal(tr.kacakTutari, 120);
  assert.deepEqual((tr.enCokKacan as object[])[0], { malzeme: "Süt", eksikMiktar: 2.5, birim: "LT", tutar: 120 });
  assert.equal(tr.bilgi, "Gün sonu gelmeyen günlerin satışı düşülmediği için kaçak olduğundan büyük görünebilir. Kişi bazında kayıp önleme panelde Raporlar'da.");
});

test("gelir_gider (sesli), ülkenin oranı bilinmiyor: KDV hariç ciro ve kâr toplamı null (0 değil), bilgi oranın bilinmediğini söyler", async () => {
  const oransiz: AyOku[] = [
    { ay: EKIM, ayAdi: "Ekim 2026", ciroKdvHaric: null, malMaliyeti: null, toplamGider: 8_000, kar: null, kayitliGiderlerle: true, kdvOraniBilinmiyor: true },
    { ay: M, ayAdi: "Kasım 2026", ciroKdvHaric: null, malMaliyeti: null, toplamGider: 42_500, kar: null, kayitliGiderlerle: true, kdvOraniBilinmiyor: true },
  ];
  const r = await calistir(okuyucular({ aylar: oransiz }), "gelir_gider", { baslangic: EKIM, bitis: M });
  assert.deepEqual(r.toplam, { ciroKdvHaric: null, malMaliyeti: null, toplamGider: 50_500, kar: null });
  assert.equal(r.enKarliAy, null);
  assert.doesNotMatch(String(r.bilgi), /kâr kayıtlı giderlerle/);
  assert.match(String(r.bilgi), /KDV oranı bilinmiyor/);
  assert.deepEqual(Object.keys((r.aylar as object[])[0]).sort(), ["ay", "ayAdi", "ciroKdvHaric", "kar", "malMaliyeti", "toplamGider"], "okuyucunun işaretleri çıktıya geçmez");
  izsiz(r, "gelir_gider oransız");
  // Hiç verisi olmayan aylar (gerçekleşen yok): gider toplamı da null
  const bos = await calistir(
    okuyucular({ aylar: [{ ay: "2026-09", ayAdi: "Eylül 2026", ciroKdvHaric: null, malMaliyeti: null, toplamGider: null, kar: null, kayitliGiderlerle: true }] }),
    "gelir_gider",
    { baslangic: "2026-09", bitis: "2026-09" },
  );
  assert.deepEqual(bos.toplam, { ciroKdvHaric: null, malMaliyeti: null, toplamGider: null, kar: null });
});

test("kacak_kayip (sesli), tutarsız okuma: kalemlerin seçimi ve sırası miktara göre, fiyatı olmayan kalem de girer; bağlantı açık Kayıp önleme ekranına", async () => {
  // Raporun satırları (sayım biriminde fark): Türk lirası değerine göre sıra Kahve, Süt; Bardak fiyatsız
  const satirlar: KacakKalemi[] = [
    { malzeme: "Süt", fark: -2.5, birim: "LT", tutar: null },
    { malzeme: "Bardak", fark: -40, birim: "adet", tutar: null },
    { malzeme: "Kahve", fark: -0.8, birim: "KG", tutar: null },
    { malzeme: "Su", fark: 0, birim: "LT", tutar: null },
    { malzeme: "Şeker", fark: 1, birim: "KG", tutar: null },
    { malzeme: "Peçete", fark: 300, birim: "adet", tutar: null },
    { malzeme: "Ayran", fark: -2.5, birim: "LT", tutar: null },
  ];
  const { kacanlar, fazlalar } = miktaraGoreKacak(satirlar);
  assert.deepEqual(kacanlar.map((k) => k.malzeme), ["Bardak", "Ayran", "Süt", "Kahve"], "eksi farkı büyük olan önce; eşitte ada göre");
  assert.deepEqual(fazlalar.map((k) => k.malzeme), ["Peçete", "Şeker"]);
  const kacak: KacakOku = {
    ay: M,
    durum: "ok",
    sube: "Nairobi",
    tutarsiz: true,
    rapor: { kacakToplam: null, fazlaToplam: null, net: null, kacanlar, fazlalar, sayilmayan: 0, tahminsiz: 0, eksikGun: 0 },
  };
  const r = await calistir(okuyucular({ kacak }), "kacak_kayip", {});
  assert.deepEqual((r.enCokKacan as { malzeme: string }[]).map((x) => x.malzeme), ["Bardak", "Ayran", "Süt", "Kahve"]);
  assert.deepEqual(r.enCokFazla, [{ malzeme: "Peçete", fazlaMiktar: 300, birim: "adet" }, { malzeme: "Şeker", fazlaMiktar: 1, birim: "KG" }]);
  // Kaçak raporu ekranı yabancı para biriminde kapalı ("para"); bağlantı açık olan Kayıp önleme'ye
  assert.equal(r.panelAdresi, "/panel/raporlar/kayip");
  assert.equal(ekranParadaAcik(String(r.panelAdresi), "KES"), true);
  assert.equal(ekranParadaAcik("/panel/raporlar/kacak", "KES"), false, "Kaçak raporu bu para biriminde (kafede) hâlâ kapalı");
  assert.match(String(r.bilgi), /Kayıp önleme/);
  izsiz(r, "kacak_kayip miktara göre");
  // Türkiye: bağlantı ve bilgi bugünkü gibi
  const tr = await calistir(okuyucular({ kacak: { ...kacak, tutarsiz: undefined } }), "kacak_kayip", {});
  assert.equal(tr.panelAdresi, "/panel/raporlar/kacak");
  assert.equal(tr.bilgi, "Gün sonu gelmeyen günlerin satışı düşülmediği için kaçak olduğundan büyük görünebilir. Kişi bazında kayıp önleme panelde Raporlar'da.");
});

test("kacak_kayip (sesli), mağaza (PN13): ürünlerin adet farkı ve tutar şubenin para biriminde; Sıfırla işaretli, bağlantı Kaçak raporu'na", async () => {
  const magazaRaporu: MagazaKacakOku = {
    sayimSayisi: 3,
    kacakToplam: -5_300,
    fazlaToplam: 5_000,
    net: -300,
    ...miktaraGoreKacak([
      { malzeme: "Towel", fark: -4, birim: "adet", tutar: -4_800 },
      { malzeme: "Mug", fark: -1, birim: "adet", tutar: -500 },
      { malzeme: "Rug", fark: -9, birim: "adet", tutar: -2_700, sifirlandi: true },
      { malzeme: "Pillow", fark: -2, birim: "adet", tutar: null },
      { malzeme: "Bedsheet", fark: 2, birim: "adet", tutar: 5_000 },
    ]),
    sayilmayan: 1,
    rapordisi: 2,
    maliyetsiz: 1,
  };
  const kacak: KacakOku = { ay: M, durum: "ok", sube: "Nairobi", magaza: true, rapor: null, magazaRaporu };
  const r = await calistir(okuyucular({ kacak }), "kacak_kayip", {});
  assert.deepEqual([r.kacakTutari, r.fazlaTutari, r.netTutar, r.sayimSayisi], [5_300, 5_000, -300, 3]);
  assert.deepEqual(r.enCokKacan, [
    { urun: "Rug", eksikMiktar: 9, birim: "adet", tutar: 2_700, sifirlandi: true },
    { urun: "Towel", eksikMiktar: 4, birim: "adet", tutar: 4_800 },
    { urun: "Pillow", eksikMiktar: 2, birim: "adet", tutar: null },
    { urun: "Mug", eksikMiktar: 1, birim: "adet", tutar: 500 },
  ]);
  assert.deepEqual(r.enCokFazla, [{ urun: "Bedsheet", fazlaMiktar: 2, birim: "adet", tutar: 5_000 }]);
  assert.deepEqual([r.sayilmayanKalem, r.rapordisiKalem, r.maliyetsizKalem], [1, 2, 1]);
  // Alış maliyeti olmayan ürün tutara girmez, adedi ayrı söylenir
  assert.deepEqual([r.eksikAdet, r.fazlaAdet, r.maliyetsizEksikAdet, r.maliyetsizFazlaAdet], [16, 2, 2, 0]);
  assert.match(String(r.bilgi), /tutar boşsa hesaplanamamıştır/);
  assert.equal(r.durum, "Rapor var");
  assert.equal(r.panelAdresi, "/panel/raporlar/kacak");
  assert.equal(ekranParadaAcik(String(r.panelAdresi), "KES", { businessType: "perakende", sector: "ev_tekstili", country: "KE" }), true);
  assert.match(String(r.bilgi), /Sıfırla/);
  assert.match(String(r.bilgi), /Değiştirme seçildiyse yalnız sayısı/);
  // Kafeye özgü kavramlar yok (hammadde, gün sonu, tahmin)
  assert.doesNotMatch(JSON.stringify(r), /sayılmamış|açık değil|hammadde|malzeme|gunSonu|tahminsiz|panelde, bu kanalda/);
  izsiz(r, "kacak_kayip mağazada");
  // Sesli okunuşta tutar şubenin para biriminde (dönüşüm yok)
  const ses = sesVerisi(r, KES, "kacak_kayip") as Record<string, unknown>;
  assert.match(String(ses.kacakTutariOkunur), /^5\.300 /);
  assert.doesNotMatch(JSON.stringify(ses), TL_IZI);

  // Tutarsız okuma (yönetici değil; araç zaten yalnız yöneticiye): tutar alanı hiç yok, miktarlar var
  const tutarsiz: MagazaKacakOku = { ...magazaRaporu, kacakToplam: null, fazlaToplam: null, net: null, kacanlar: magazaRaporu.kacanlar.map((x) => ({ ...x, tutar: null })), fazlalar: magazaRaporu.fazlalar.map((x) => ({ ...x, tutar: null })) };
  const t = await calistir(okuyucular({ kacak: { ...kacak, magazaRaporu: tutarsiz } }), "kacak_kayip", {});
  assert.doesNotMatch(JSON.stringify(t), /"tutar"|Tutari/);
  assert.deepEqual((t.enCokKacan as object[])[0], { urun: "Rug", eksikMiktar: 9, birim: "adet", sifirlandi: true });
  assert.match(String(t.bilgi), /Tutar yalnız yöneticiye verilir/);
  // Müdür adedi görür, hangi payın maliyetsiz olduğunu bu iki yeni alandan öğrenmez
  assert.deepEqual([t.eksikAdet, t.fazlaAdet], [16, 2]);
  assert.ok(!("maliyetsizEksikAdet" in t) && !("maliyetsizFazlaAdet" in t));

  // Hiçbir fazlanın alış maliyeti yoksa tutar 0 değil boştur; adedi vardır ("fazla yok" denmesin)
  const maliyetsiz: MagazaKacakOku = {
    ...magazaRaporu,
    kacakToplam: 0,
    fazlaToplam: 0,
    net: 0,
    maliyetsiz: 2,
    ...miktaraGoreKacak([
      { malzeme: "Vase", fark: 1_000, birim: "adet", tutar: null },
      { malzeme: "Rug", fark: 27, birim: "adet", tutar: null },
    ]),
  };
  const f = await calistir(okuyucular({ kacak: { ...kacak, magazaRaporu: maliyetsiz } }), "kacak_kayip", {});
  assert.deepEqual([f.kacakTutari, f.fazlaTutari, f.netTutar], [0, null, null]);
  assert.deepEqual([f.eksikAdet, f.fazlaAdet, f.maliyetsizFazlaAdet], [0, 1_027, 1_027]);
  assert.ok(![r, t, f].some((x) => /gosterilmeyen|Bütün ürünler/.test(JSON.stringify(x))), "liste kesilmediyse söylenmez");

  // Listeler kesilince (en çok 5 ve 3): adedi en çok olan maliyetsiz ürün değerlilerin arkasında kaybolmaz; kaç ürünün
  // gösterilmediği ve tam listenin yeri söylenir (Kaçak raporu ekranının kuralı)
  const cok: MagazaKacakOku = {
    ...magazaRaporu,
    ...miktaraGoreKacak([
      ...[1, 2, 3, 4, 5, 6, 7].map((i) => ({ malzeme: `Pin ${i}`, fark: -1, birim: "adet", tutar: -10_000 })),
      ...[1, 2, 3, 4].map((i) => ({ malzeme: `Hook ${i}`, fark: 1, birim: "adet", tutar: 10_000 })),
      { malzeme: "Rug", fark: -500, birim: "adet", tutar: null },
      { malzeme: "Curtain", fark: 900, birim: "adet", tutar: null },
    ]),
  };
  for (const oku of [cok, { ...cok, kacakToplam: null, fazlaToplam: null, net: null }]) {
    const c = await calistir(okuyucular({ kacak: { ...kacak, magazaRaporu: oku } }), "kacak_kayip", {});
    assert.deepEqual([(c.enCokKacan as { urun: string }[])[0].urun, (c.enCokFazla as { urun: string }[])[0].urun], ["Rug", "Curtain"]);
    assert.deepEqual([(c.enCokKacan as object[]).length, (c.enCokFazla as object[]).length, c.gosterilmeyenEksikUrun, c.gosterilmeyenFazlaUrun], [5, 3, 3, 2]);
    assert.match(String(c.listeBilgisi), /gosterilmeyenEksikUrun ve gosterilmeyenFazlaUrun[^.]*“Bütün ürünler” tablosunda/);
    assert.doesNotMatch(JSON.stringify(sesVerisi(c, KES, "kacak_kayip")), /…/, "sesli kanal metinleri kesmez");
  }

  // Ayda onaylı sayım yok ve stok kapalı: kendi metinleri, rapor alanı yok
  const yok = await calistir(okuyucular({ kacak: { ay: M, durum: "sayim-yok", sube: "Nairobi", magaza: true, rapor: null, magazaRaporu: null } }), "kacak_kayip", {});
  assert.equal(yok.durum, "Bu ay onaylanmış sayım yok");
  assert.ok(!("enCokKacan" in yok));
  const kapali = await calistir(okuyucular({ kacak: { ay: M, durum: "stok-kapali", sube: "Nairobi", magaza: true, rapor: null, magazaRaporu: null } }), "kacak_kayip", {});
  assert.match(String(kapali.durum), /stok kapalı/);
});

test("kacak_kayip (sesli), kafe: Tuzla, Marina ve yabancı kafede çıktı mağaza işinden önceki çıktıyla bayt bayt aynı", async () => {
  for (const [i, kacak] of KAFE_KACAK.entries()) {
    assert.equal(JSON.stringify(await calistir(okuyucular({ kacak }), "kacak_kayip", {})), KAFE_KACAK_TABANI[i], `${kacak.sube} ${kacak.durum}`);
  }
});

/** Kafenin kaçak okumaları: Türkiye (tutarlı, altıdan çok kalem, fiyatsız kalem), şube sorusu, sayımsız, AsilPOS'suz, ay bitmedi, yabancı kafe */
const KAFE_KACAK: KacakOku[] = [
  {
    ay: "2026-11",
    durum: "ok",
    sube: "Tuzla",
    rapor: {
      kacakToplam: -1500.456,
      fazlaToplam: 200.1,
      net: -1300.356,
      kacanlar: [1, 2, 3, 4, 5, 6].map((i) => ({ malzeme: `Süt ${i}`, fark: -3.5 * i, birim: "LT", tutar: i === 3 ? null : -150 * i })),
      fazlalar: [1, 2, 3, 4].map((i) => ({ malzeme: `Şeker ${i}`, fark: 1.23456 * i, birim: "KG", tutar: 40 * i })),
      sayilmayan: 2,
      tahminsiz: 1,
      eksikGun: 3,
    },
  },
  { ay: "2026-10", durum: "sube-sec", sube: "", subeler: ["Tuzla", "Marina"], rapor: null },
  { ay: "2026-09", durum: "sayim-yok", sube: "Marina", rapor: null },
  { ay: "2026-08", durum: "asilpos-yok", sube: "Marina", rapor: null },
  { ay: "2026-12", durum: "ay-bitmedi", sube: "Marina", rapor: null },
  {
    ay: "2026-11",
    durum: "ok",
    sube: "Mombasa",
    tutarsiz: true,
    rapor: { kacakToplam: null, fazlaToplam: null, net: null, kacanlar: [{ malzeme: "Milk", fark: -2, birim: "LT", tutar: null }], fazlalar: [{ malzeme: "Sugar", fark: 1, birim: "KG", tutar: null }], sayilmayan: 0, tahminsiz: 0, eksikGun: 1 },
  },
];

/** Aynı okumaların mağaza işinden (sesli asistanın mağaza kaçağı) önceki çıktısı, ana daldaki araçla üretildi */
const KAFE_KACAK_TABANI: string[] = [
  "{\"ay\":\"2026-11\",\"ayAdi\":\"Kasım 2026\",\"sube\":\"Tuzla\",\"durum\":\"Rapor var\",\"kacakTutari\":1500.46,\"fazlaTutari\":200.1,\"netTutar\":-1300.36,\"enCokKacan\":[{\"malzeme\":\"Süt 1\",\"eksikMiktar\":3.5,\"birim\":\"LT\",\"tutar\":150},{\"malzeme\":\"Süt 2\",\"eksikMiktar\":7,\"birim\":\"LT\",\"tutar\":300},{\"malzeme\":\"Süt 3\",\"eksikMiktar\":10.5,\"birim\":\"LT\",\"tutar\":null},{\"malzeme\":\"Süt 4\",\"eksikMiktar\":14,\"birim\":\"LT\",\"tutar\":600},{\"malzeme\":\"Süt 5\",\"eksikMiktar\":17.5,\"birim\":\"LT\",\"tutar\":750}],\"enCokFazla\":[{\"malzeme\":\"Şeker 1\",\"fazlaMiktar\":1.2345599999999999,\"birim\":\"KG\",\"tutar\":40},{\"malzeme\":\"Şeker 2\",\"fazlaMiktar\":2.4691199999999998,\"birim\":\"KG\",\"tutar\":80},{\"malzeme\":\"Şeker 3\",\"fazlaMiktar\":3.70368,\"birim\":\"KG\",\"tutar\":120}],\"sayilmayanKalem\":2,\"tahminsizKalem\":1,\"gunSonuGelmeyenGun\":3,\"bilgi\":\"Gün sonu gelmeyen günlerin satışı düşülmediği için kaçak olduğundan büyük görünebilir. Kişi bazında kayıp önleme panelde Raporlar'da.\",\"panelAdresi\":\"/panel/raporlar/kacak\"}",
  "{\"ay\":\"2026-10\",\"ayAdi\":\"Ekim 2026\",\"sube\":\"\",\"durum\":\"Kaçak raporu şube şube; hangi şubenin raporu isteniyor, sorun\",\"subeler\":[\"Tuzla\",\"Marina\"],\"bilgi\":\"Gün sonu gelmeyen günlerin satışı düşülmediği için kaçak olduğundan büyük görünebilir. Kişi bazında kayıp önleme panelde Raporlar'da.\",\"panelAdresi\":\"/panel/raporlar/kacak\"}",
  "{\"ay\":\"2026-09\",\"ayAdi\":\"Eylül 2026\",\"sube\":\"Marina\",\"durum\":\"Bu ay sayılmamış\",\"bilgi\":\"Gün sonu gelmeyen günlerin satışı düşülmediği için kaçak olduğundan büyük görünebilir. Kişi bazında kayıp önleme panelde Raporlar'da.\",\"panelAdresi\":\"/panel/raporlar/kacak\"}",
  "{\"ay\":\"2026-08\",\"ayAdi\":\"Ağustos 2026\",\"sube\":\"Marina\",\"durum\":\"Bu şube AsilPOS'a geçmediği için tahmin yok\",\"bilgi\":\"Gün sonu gelmeyen günlerin satışı düşülmediği için kaçak olduğundan büyük görünebilir. Kişi bazında kayıp önleme panelde Raporlar'da.\",\"panelAdresi\":\"/panel/raporlar/kacak\"}",
  "{\"ay\":\"2026-12\",\"ayAdi\":\"Aralık 2026\",\"sube\":\"Marina\",\"durum\":\"Ay bitmedi; ay sonu sayımı ay bitince\",\"bilgi\":\"Gün sonu gelmeyen günlerin satışı düşülmediği için kaçak olduğundan büyük görünebilir. Kişi bazında kayıp önleme panelde Raporlar'da.\",\"panelAdresi\":\"/panel/raporlar/kacak\"}",
  "{\"ay\":\"2026-11\",\"ayAdi\":\"Kasım 2026\",\"sube\":\"Mombasa\",\"durum\":\"Rapor var\",\"enCokKacan\":[{\"malzeme\":\"Milk\",\"eksikMiktar\":2,\"birim\":\"LT\"}],\"enCokFazla\":[{\"malzeme\":\"Sugar\",\"fazlaMiktar\":1,\"birim\":\"KG\"}],\"sayilmayanKalem\":0,\"tahminsizKalem\":0,\"gunSonuGelmeyenGun\":1,\"bilgi\":\"Kaçağın tutarı bu şubede verilmez (hammadde fiyatları şubenin para biriminde değil); yalnız miktarlar, en büyük farktan. Gün sonu gelmeyen günlerin satışı düşülmediği için kaçak olduğundan büyük görünebilir. Kaçak raporu ekranı bu şubede açık değil; kasa farkı, ikram ve indirim panelde Kayıp önleme'de.\",\"panelAdresi\":\"/panel/raporlar/kayip\"}",
];

test("kacak_kayip okuyucusu: yabancı para birimli şubede kalemler raporun bütün satırlarından miktara göre (Türk lirası değerli listeler değil)", () => {
  const kaynak = readFileSync(join(__dirname, "../src/server/asistan-ses/ek-okuyucular.ts"), "utf8");
  assert.match(kaynak, /tutarsiz\s*\?\s*miktaraGoreKacak\(d\.report\.lines\.map\(kalem\)\)/);
  // Türkiye yolu raporun kendi listeleriyle (src/lib/kacak.ts değişmedi)
  assert.match(kaynak, /kacanlar: d\.report\.leaks\.map\(kalem\), fazlalar: d\.report\.surplus\.map\(kalem\)/);
});

test("hatirlaticilar (sesli): yabancı para birimli kapsamda Ödemeler ekranı kapalı, bağlantı verilmez; Türkiye bugünkü gibi", async () => {
  const liste: HatirlaticiOku[] = [{ tur: "kira", ad: "Nairobi kirası", tutar: 70_000, vade: "2026-12-05", durum: "soon" }];
  const d = (o: { liste: HatirlaticiOku[]; yabanci?: true }): EkOkuyucular => ({ ...okuyucular({}), hatirlaticilar: async () => o });
  const ke = await calistir(d({ liste, yabanci: true }), "hatirlaticilar", {});
  assert.ok(!("panelAdresi" in ke), JSON.stringify(ke));
  assert.equal(ekranParadaAcik("/panel/hatirlaticilar", "KES"), false, "Ödemeler bu para biriminde kapalı");
  assert.doesNotMatch(String(ke.bilgi), /Ödemeler'de/);
  assert.deepEqual(ke.kiraVeFatura, [{ tur: "Kira", ad: "Nairobi kirası", tutar: 70_000, vade: "2026-12-05", durum: "yaklaşıyor" }]);
  izsiz(ke, "hatirlaticilar");
  const tr = await calistir(d({ liste }), "hatirlaticilar", {});
  assert.equal(tr.panelAdresi, "/panel/hatirlaticilar");
  assert.equal(tr.bilgi, "Kira ve fatura hatırlatıcıları ad ve tutarla; maaş, vergi, ödeme ve diğer türler bu kanalda yalnız sayı. Ayrıntı panelde Ödemeler'de.");
});

// ---------------------------------------------------------------- Panel asistanının AsilPOS araçları (sahte okuyucularla)

const NAIROBI = { id: KENYA, name: "Nairobi", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 4, country: "KE", currency: "KES" } as BranchRow;
const SUBELER: BranchRow[] = [...DEFAULT_BRANCHES.map((b) => ({ ...b, active: true })), NAIROBI];
/** Ayarlar › AsilPOS kartının yabancı kasa için yazdığı tek satır (ülkenin adı tablodan) */
const KART_SATIRI = `Bu şubenin satırları ürüne bağlanmaz (${ulkeOf(NAIROBI.country).ad.tr} kataloğu ayrı).`;
const SIMDI_PANEL = new Date("2026-11-24T09:00:00Z");

function panelOkuyuculari(scope: string): ReadToolDeps {
  const yok = () => Promise.reject(new Error("okunmamalı"));
  const satis = (name: string, matched: boolean, qty: number, revenue: number): DailySaleRead => ({ date: "2026-11-23", name, matched, qty, revenue, gross: revenue, isService: false });
  return {
    branches: async () => ({ scope, rows: SUBELER }),
    kapali: async () => null,
    switchDays: async () => ({ marina: "2026-11-01", [KENYA]: "2026-11-01" }),
    dayEnd: yok,
    zTotals: yok,
    dailySales: async () => [satis("MAZIWA 500ML", false, 7, 700), satis("MKATE", false, 3, 450)],
    asilposCard: async () => ({
      secretProblem: null,
      switchDay: "2026-11-01",
      today: "2026-11-24",
      state: { lastOk: null, lastError: null, rejections: {}, unverified: null } as unknown as AsilposCardRead["state"],
      lastDay: { date: "2026-11-23", zNo: 12, receivedAt: "2026-11-23T20:00:00.000Z" },
      totalDays: 23,
      trialDays: 0,
      missing: [],
      rejectionDays: {},
      days: [{ date: "2026-11-23", zNo: 12, zTotal: 1_150, receipts: 9, lines: 2, receivedAt: "2026-11-23T20:00:00.000Z", counted: true }],
      unmatched: [{ posName: "MAZIWA 500ML", qty: 7, days: 1 }],
      unmatchedCount: 1,
      unmatchedIkram: [{ posName: "CHAI", qty: 1, days: 1 }],
      unmatchedIkramCount: 1,
    }),
    menu: yok,
    shiftsOn: yok,
    shiftWeek: yok,
    today: yok,
    pending: yok,
    stock: yok,
  };
}
const panelAraci = async (scope: string, name: string, args: Record<string, unknown> = {}) => {
  const t = readTools(panelOkuyuculari(scope)).find((x) => x.name === name)!;
  return (await t.run(t.inputSchema.parse(args) as never, { base: "", now: SIMDI_PANEL, user: { id: 1, role: "admin" } } as never)) as Record<string, unknown>;
};

test("gunluk_satislar ve asilpos_durumu, yabancı para birimli kasa: satırlar tek tek 'bağlı değil' sayılmaz, adlar listelenmez; Ayarlar › AsilPOS kartının tek satırı", async () => {
  const satis = await panelAraci(KENYA, "gunluk_satislar");
  assert.equal(satis.sube, "Nairobi");
  assert.ok(!("eslesmeyenAdlar" in satis), JSON.stringify(satis));
  assert.deepEqual(satis.enCokSatanlar, [{ urun: "MAZIWA 500ML", adet: 7, ciro: 700 }, { urun: "MKATE", adet: 3, ciro: 450 }], "satırda 'urune: bağlı değil' yok");
  assert.equal(satis.urunBaglantisi, KART_SATIRI);
  const durum = await panelAraci(KENYA, "asilpos_durumu");
  assert.equal(durum.sube, "Nairobi");
  for (const alan of ["eslesmeyenAdlar", "ikramdaEslesmeyenAdlar"]) assert.ok(!(alan in durum), alan);
  assert.equal(durum.urunBaglantisi, KART_SATIRI);
  for (const r of [satis, durum]) {
    assert.doesNotMatch(JSON.stringify(r), /bağlı değil|bağlanamayan|bağlayın|Bağla\b/);
    izsiz(r, String(r.sube));
  }
  // Kartın kendi metniyle aynı (src/app/panel/ayarlar/asilpos-card.tsx)
  assert.equal(asilposKartMetin.tr.adlar.yabanci(ulkeOf(NAIROBI.country).ad.tr), KART_SATIRI);
  // Türkiye kasası (Marina): eşleşmeyen adlar ve satırın işareti bugünkü gibi
  const marina = await panelAraci("marina", "gunluk_satislar");
  assert.deepEqual(marina.eslesmeyenAdlar, { sayi: 2, ilkler: ["MAZIWA 500ML", "MKATE"] });
  assert.equal((marina.enCokSatanlar as { urune?: string }[])[0].urune, "bağlı değil");
  assert.ok(!("urunBaglantisi" in marina));
  const marinaDurum = await panelAraci("marina", "asilpos_durumu");
  assert.deepEqual(marinaDurum.eslesmeyenAdlar, { sayi: 1, ilkler: [{ ad: "MAZIWA 500ML", adet: 7, gun: 1 }] });
  assert.deepEqual(marinaDurum.ikramdaEslesmeyenAdlar, { sayi: 1, ilkler: [{ ad: "CHAI", adet: 1 }] });
  assert.ok(!("urunBaglantisi" in marinaDurum));
});
