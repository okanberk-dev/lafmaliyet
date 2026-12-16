// Yabancı para birimli şubenin KDV hariç cirosu ve kayıtlı giderlerle kârı (P11; kasa deposunun hesap sözleşmesi §6,
// docs/PARA-BICIMI.md › P11). Kenya şubesi seçiliyken motor oranı Ayarlar'dan değil şubenin ülkesinden alır (%16): günün
// KDV'si kasanın dökümünden (z.vat; Σ matrah + KDV günün cirosunu tutuyorsa), dökümsüz ya da tutmayan gün kuruşa
// yuvarlanmış ciro ÷ 1,16; ay günlerin toplamı. Cirosu ay bilgisinden gelen ay tek seferde aynı oranla. Kâr = KDV hariç
// ciro − Gelir-gider'de gösterilen şubenin kendi gider satırları (sabit giderler ve aylık harcamalar); Genel bakış'ın
// kartı ve Gelir-gider'in satırı aynı sayıyı verir. Türkiye kapsamında (yabanciKdv yok) posNet bugünkü gibi.
// Ekranların DB'li çizimi: tests/yabanci-kdv-db.test.ts.
// Çalıştırma: npx tsx --test tests/yabanci-kdv.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { yabanciKarDokumu, yabanciNetSatisDokumu } from "../src/app/panel/genel-bakis-yabanci";
import { createModel, type Model } from "../src/lib/calc/engine";
import type { Dataset, ExpenseCategory, ExpenseEntry, FixedExpense } from "../src/lib/calc/types";
import { resolveMonths, tillMonths, type TillRow } from "../src/lib/cash-month";
import { kurus, sumKurus } from "../src/lib/money";
import { paraBicimi } from "../src/lib/format";
import { ULKELER, ulkeStandartKdv } from "../src/lib/sube-tipi";
import { kdvHaricNotu, YABANCI_KAR_ETIKETI, yabanciGiderSatiriMi, yabanciKar, yabanciPnlSatiriMi } from "../src/lib/yabanci-rapor";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const seed: SeedData = JSON.parse(readFileSync(join(__dirname, "fixtures/baslangic/veri.json"), "utf8"));
const M = "2026-11";
const KENYA = "nairobi";

type Vat = NonNullable<TillRow["vat"]>;
const gun = (date: string, zTotal: number, vat?: Vat): TillRow => ({
  date,
  zTotal,
  card: 0,
  mealCard: 0,
  discounts: 0,
  offRevenue: 0,
  branchId: KENYA,
  ...(vat ? { vat } : {}),
});

/** Dökümlü gün: B %16 (KDV iki ondalık) ve C %0 satırı; Σ(matrah + KDV) = 11.600 = günün cirosu */
const DOKUMLU: Vat = [
  { rate: 16, base: 8_620.69, vat: 1_379.31 },
  { rate: 0, base: 1_600, vat: 0 },
];
/** Tutmayan döküm: Σ = 5.800, gün cirosu 7.000 (döküm sayılmaz, gün oranla) */
const TUTMAYAN: Vat = [{ rate: 16, base: 5_000, vat: 800 }];
const SATIRLAR: TillRow[] = [gun(`${M}-01`, 11_600, DOKUMLU), gun(`${M}-02`, 5_000), gun(`${M}-03`, 7_000, TUTMAYAN)];

/** Elle hesap: dökümden 8.620,69 + 1.600; dökümsüz 5.000 ÷ 1,16 = 4.310,34; tutmayan 7.000 ÷ 1,16 = 6.034,48 */
const NET = 20_565.51;
const CIRO = 23_600;

const SABIT: FixedExpense = { id: 9101, name: "Dükkan kirası", section: "kira", period: "aylik", amount: 30_000, note: null, active: true, startMonth: null, endMonth: null, sortOrder: 1, branchId: KENYA };
/** İşletme geneli kalem (şubesi boş): şube seçiliyken satırı çizilmez, kâra girmez (yabancı şubenin veri kümesine zaten gelmez) */
const ISLETME_GENELI: FixedExpense = { ...SABIT, id: 9102, name: "Muhasebe", section: "genel", amount: 5_000, branchId: null, sortOrder: 2 };
const KATEGORI: ExpenseCategory = { id: 9201, name: "Maaşlar (elden)", section: "personel", panelGroup: "personel", invoiceCategory: null, monthly: true, active: true, sortOrder: 1 };
const HARCAMA: ExpenseEntry = { id: 9301, date: `${M}-10`, categoryId: KATEGORI.id, description: null, amount: 12_500, paymentMethod: "nakit", note: null, branchId: KENYA };

/** Kenya şubesinin görünümü: Türkiye fikstürünün ayları, satışları, faturaları ve giderleri yok; şubenin kendi kayıtları */
function kenyaDs(opt: { satirlar?: TillRow[]; through?: string; oran?: number | null; yabanci?: boolean; elle?: number; sabitler?: FixedExpense[] } = {}): Dataset {
  const base = datasetFromSeed(seed);
  const rows = opt.satirlar ?? SATIRLAR;
  // Kasa ayın ilk günü açılmış, rapor beklenen son gün son satırın günü: ay yarım değil, eksik gün yok (yarım ayın cirosu
  // kasadan alınmaz, kasaValues)
  const tills = tillMonths(rows, opt.through ?? rows.at(-1)?.date ?? `${M}-30`, rows[0]?.date ?? null, [], [], rows[0]?.date ?? null, null, undefined, { froms: null, tills: [KENYA] });
  const entries = opt.elle === undefined ? [] : [{ month: M, openDays: 26, posRevenue: opt.elle, discounts: null, offRevenue: null, note: null, cardShare: null }];
  return {
    ...base,
    currentMonth: "2026-12",
    months: resolveMonths(entries, tills),
    salesLines: [],
    invoices: [],
    staff: [],
    purchaseQuantities: [],
    fixedExpenses: opt.sabitler ?? [SABIT],
    expenseCategories: [KATEGORI],
    expenseEntries: [HARCAMA],
    branchView: { id: KENYA, name: "Nairobi", kind: "fiziksel" },
    ...(opt.yabanci === false ? {} : { yabanciKdv: { oran: opt.oran === undefined ? 0.16 : opt.oran } }),
  };
}

const posOf = (ds: Dataset) => createModel(ds).posNet(M);

test("ulkeStandartKdv: Kenya %16 (varsayılan kodun oranı, tablodan); Türkiye, bilinmeyen ve boş ülke null", () => {
  assert.equal(ulkeStandartKdv("KE"), 0.16);
  const ke = ULKELER.KE.vergi!;
  assert.equal(ulkeStandartKdv("KE"), ke.kodlar.find((k) => k.kod === ke.varsayilan)!.oran / 100, "yeni sabit yok, tablodan okunur");
  assert.equal(ulkeStandartKdv("TR"), null, "Türkiye'nin oranı Ayarlar'da: bu yardımcı vermez");
  assert.equal(ulkeStandartKdv("XX"), null);
  assert.equal(ulkeStandartKdv(null), null);
  assert.equal(ulkeStandartKdv(undefined), null);
});

test("kasanın günleri gün gün: dökümlü gün matrahı dökümden (B %16 ve C %0), dökümsüz ve tutmayan gün ÷ 1,16", () => {
  const ds = kenyaDs();
  const info = ds.months.find((m) => m.month === M)!;
  assert.equal(info.sources?.posRevenue, "kasa");
  assert.deepEqual(info.kasa?.till.dayVat, { known: { days: 1, revenue: 11_600, base: 10_220.69, vat: 1_379.31 }, days: [5_000, 7_000] });
  const pos = posOf(ds)!;
  assert.equal(pos.net, NET);
  assert.equal(pos.vat, kurus(CIRO - NET));
  assert.equal(pos.vat, 3_034.49);
  assert.equal(pos.byDay, true);
  // Ay = günlerin toplamı: her gün ayrı ayrı (ay toplamından 23.600 ÷ 1,16 = 20.344,83 olurdu)
  const gunler = [sumKurus([8_620.69, 1_600]), kurus(5_000 / 1.16), kurus(7_000 / 1.16)];
  assert.deepEqual(gunler, [10_220.69, 4_310.34, 6_034.48]);
  assert.equal(sumKurus(gunler), pos.net);
  assert.notEqual(pos.net, kurus(CIRO / 1.16));
  assert.deepEqual(pos.ulke, {
    oran: 0.16,
    ayToplami: false,
    dokum: { gun: 1, ciro: 11_600, matrah: 10_220.69, kdv: 1_379.31 },
    oranla: { gun: 2, ciro: 12_000, matrah: 10_344.82 },
  });
  // Hesap iki ondalıkla: net ve KDV kuruş
  assert.equal(kurus(pos.net), pos.net);
  assert.equal(kurus(pos.vat), pos.vat);
});

test("her günün ayrı yuvarlanması: kuruşlu günler ay toplamından farklı ve kuruşta günlerin toplamı", () => {
  const satirlar = [gun(`${M}-01`, 100.01), gun(`${M}-02`, 100.01), gun(`${M}-03`, 100.01)];
  const pos = posOf(kenyaDs({ satirlar }))!;
  // 100,01 ÷ 1,16 = 86,2155… → 86,22; üç gün 258,66 (ay toplamından 300,03 ÷ 1,16 = 258,65)
  assert.equal(pos.net, 258.66);
  assert.equal(kurus(300.03 / 1.16), 258.65);
  assert.equal(pos.vat, 41.37);
});

test("ay bilgisiyle yazılan ciro: ayın tamamı ülkenin oranıyla bir kez; kasa günleri olsa da elle yazılan ezer", () => {
  const elle = posOf(kenyaDs({ satirlar: [], elle: 777_777 }))!;
  assert.equal(elle.net, 670_497.41);
  assert.equal(elle.vat, 107_279.59);
  assert.equal(elle.byDay, false);
  assert.deepEqual(elle.ulke, { oran: 0.16, ayToplami: true, dokum: { gun: 0, ciro: 0, matrah: 0, kdv: 0 }, oranla: { gun: 0, ciro: 777_777, matrah: 670_497.41 } });
  const ezilen = posOf(kenyaDs({ elle: 30_000 }))!;
  assert.equal(ezilen.net, kurus(30_000 / 1.16));
  assert.equal(ezilen.ulke?.ayToplami, true);
});

test("ülkenin oranı bilinmiyor: KDV hariç ciro hesaplanmaz (null); Ayarlar'ın Türk oranı uygulanmaz", () => {
  const ds = kenyaDs({ oran: null });
  const model = createModel(ds);
  assert.equal(model.posNet(M), null);
  const pm = model.pnlMonth(M);
  assert.equal(pm.revenue, CIRO);
  assert.equal(pm.revenueNet, null);
  // Kâr da yazılmaz (ciro var, KDV hariç ciro yok)
  assert.equal(yabanciKar(pm).kar, null);
  // Not bugünkü gibi: oran yoksa P10a'nın metni
  assert.match(kdvHaricNotu("genel-bakis", "Kenya şubesinde", "KES", null).title, /henüz hesaplanmıyor/);
  assert.match(kdvHaricNotu("gelir-gider", "Kenya şubesinde", "KES").title, /henüz hesaplanmıyor/);
});

test("Türkiye kapsamı (yabanciKdv yok): aynı günler Ayarlar'ın oranıyla, ülke dökümü yok (bugünkü yol)", () => {
  const ds = kenyaDs({ yabanci: false });
  assert.equal(ds.settings.kdv, 0.1);
  const pos = posOf(ds)!;
  // Dökümlü gün yine dökümden; öteki iki gün ÷ 1,10: 4.545,45 + 6.363,64
  assert.equal(pos.net, kurus(10_220.69 + 4_545.45 + 6_363.64));
  assert.equal(pos.net, 21_129.78);
  assert.equal(pos.ulke, undefined);
  assert.notEqual(pos.net, NET);
  // Hizmet satırları (karaoke) Türkiye'de hizmet KDV'siyle ayrılır; yabancı şubede ayrılmaz (ülkenin oranı)
  const hizmetli: Dataset = { ...kenyaDs({ satirlar: [], elle: 11_600 }), salesLines: [{ id: 1, month: M, posName: "Karaoke", qty: 1, revenue: 5_800, productId: null, isService: true, note: null }] };
  assert.equal(createModel(hizmetli).posNet(M)!.net, kurus(11_600 / 1.16), "yabancı: hizmet de %16");
  const trNet = createModel({ ...hizmetli, yabanciKdv: undefined }).posNet(M)!.net;
  assert.notEqual(trNet, kurus(11_600 / 1.1), "Türkiye: hizmet payı hizmet KDV'siyle ayrılır (yol değişmedi)");
});

test("kâr = KDV hariç ciro − gösterilen gider satırları (sabit gider ve aylık harcama); Genel bakış ve Gelir-gider aynı sayı", () => {
  const model = createModel(kenyaDs());
  const pm = model.pnlMonth(M);
  assert.equal(pm.revenueNet, NET);
  const k = yabanciKar(pm);
  assert.equal(k.ciro, NET);
  assert.equal(k.sabit, 30_000);
  assert.equal(k.harcama, 12_500);
  assert.equal(k.gider, 42_500);
  assert.equal(k.kar, kurus(NET - 42_500));
  assert.equal(k.kar, -21_934.49);
  // Motorun kârı (bordro, mal maliyeti, komisyon) kullanılmaz
  assert.ok(Number.isFinite(pm.profit));

  // Gelir-gider: yabancı tablonun satırları (ciro ve şubenin kendi gider satırları); kâr satırı = ciro − gösterilen giderler
  const satirlar = gelirGiderSatirlari(model);
  assert.deepEqual(
    satirlar.map((s) => [s.key, s.value]),
    [
      ["revenue", CIRO],
      // Satırlar Türkiye tablosunun bölüm sırasıyla: personel (harcamanın kategorisi), sonra kira
      [`expense:${KATEGORI.id}`, 12_500],
      [`fixed:${SABIT.id}`, 30_000],
    ],
  );
  const gosterilen = sumKurus(satirlar.filter((s) => yabanciGiderSatiriMi(s.key)).map((s) => s.value));
  assert.equal(gosterilen, k.gider);
  assert.equal(sumKurus([pm.revenueNet!, -gosterilen]), k.kar);

  // Genel bakış: kârın dökümü aynı sonuç; satırları ciro ve giderler
  const kart = yabanciKarDokumu(model, { month: M }, k);
  assert.equal(kart.total, k.kar);
  assert.equal(kart.totalLabel, YABANCI_KAR_ETIKETI);
  const dokumToplami = sumKurus(kart.groups.flatMap((g) => g.rows.map((r) => r.amount)));
  assert.equal(dokumToplami, k.kar, "dökümün satırları kârı tutar");
  assert.deepEqual(
    kart.groups.map((g) => g.key),
    ["gelir", "sabit", "harcama"],
  );
  // Net satış kartı Gelir-gider'in "Aylık ciro (KDV hariç)" satırıyla aynı
  const para = paraBicimi("KES");
  const net = yabanciNetSatisDokumu({ month: M }, model.posNet(M), pm.revenue, para);
  assert.equal(net.total, model.pnlValue(pm, "revenueNet").value);
  assert.equal(sumKurus(net.groups.filter((g) => !g.apart).flatMap((g) => g.rows.map((r) => r.amount))), net.total);
  const metin = JSON.stringify(net);
  assert.ok(!/₺| TL\b/.test(metin), `Türk lirası izi: ${metin}`);
  assert.match(metin, /1 gün/);
  assert.match(metin, /2 gün/);

  // İşletme geneli kalem (şubesi boş) hücresi motorda olsa da satırı çizilmez ve kâra girmez
  const genelli = createModel(kenyaDs({ sabitler: [SABIT, ISLETME_GENELI] }));
  const gpm = genelli.pnlMonth(M);
  assert.ok(gpm.shared.keys.has(`fixed:${ISLETME_GENELI.id}`));
  assert.ok(!gelirGiderSatirlari(genelli).some((s) => s.key === `fixed:${ISLETME_GENELI.id}`));
  assert.deepEqual(yabanciKar(gpm), k);
  assert.equal(yabanciKarDokumu(genelli, { month: M }, yabanciKar(gpm)).total, k.kar);
});

test("kâr: ciro yok, gider var → −gider; ciro ve gider yok → yazılmaz; yalnız şubenin gider satırları", () => {
  const giderli = createModel(kenyaDs({ satirlar: [] })).pnlMonth(M);
  assert.equal(giderli.revenue, null);
  const k = yabanciKar(giderli);
  // Sabit gider açık güne göre oranlanır: ayın bilgisi (açık günü) yoksa 0, satırı çizilmez; harcama olduğu gibi
  assert.equal(k.sabit, 0);
  assert.equal(k.kar, -12_500);
  const bos = yabanciKar({ revenue: null, revenueNet: null, cells: new Map() });
  assert.equal(bos.kar, null);
  // Yalnız Kenya'nın kendi gider satırları sayılır: stopaj, komisyon, işletme geneli payı ve bordro satırı sayılmaz
  const cells = new Map<string, { value: number | null }>([
    ["fixed:1", { value: 100 }],
    ["expense:2", { value: 50.5 }],
    ["fixed:shared", { value: 999 }],
    ["commission:pos", { value: 999 }],
    ["staff:1", { value: 999 }],
    ["withholding:1", { value: 999 }],
  ]);
  assert.deepEqual(yabanciKar({ revenue: 1_160, revenueNet: 1_000, cells }), { ciro: 1_000, sabit: 100, harcama: 50.5, gider: 150.5, kar: 849.5 });
});

/** Gelir-gider'in yabancı tablosundaki satırlar (src/app/panel/gelir-gider/page.tsx YabanciGelirGider'in süzgeci) */
function gelirGiderSatirlari(model: Model) {
  const pm = model.pnlMonth(M);
  return model
    .pnlRowDefs([M])
    .filter((d) => d.kind !== "total" && yabanciPnlSatiriMi(d.key))
    .map((d) => ({ key: d.key, value: model.pnlValue(pm, d.key).value ?? 0 }))
    .filter((s) => s.key === "revenue" || s.value !== 0)
    // Ciro satırı tabloda başta
    .sort((a, b) => Number(b.key === "revenue") - Number(a.key === "revenue"));
}
