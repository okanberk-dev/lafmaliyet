// Önceki gün iadelerinin ciroya ve KDV'ye etkisi (PN05; KP-17'nin ciro/KDV adımı; hesap sözleşmesi §5, docs/PARA-BICIMI.md ›
// Önceki gün iadeleri). Mağaza kasasının önceki günlerin fişinden yaptığı iade, iadenin yapıldığı günün gövdesinde ayrı
// `iadeler` bloğuyla gelir; o günün Z'si iadeden etkilenmez, net ciro = Z − iade. Panelde iade, Z'si ayın cirosuna giren
// günle birlikte o ayda düşülür:
// - ay bilgisi (tillMonths) ayın iadesini taşır: dökümü iadenin toplamını tutan günler matrah ve KDV'yi dökümden, tutmayan ya
//   da dökümsüz günlerin toplamı ayrı (her gün ayrı oranla bölünür);
// - motorun KDV hariç cirosu ve KDV'si (posNet) iade düşülmüş; AYLIK CİRO (KDV dahil – POS) Z olarak kalır, altında yalnız
//   iadeli ayda "NET CİRO" satırı (Z − iade);
// - yabancı şubede KDV hariç ciro ve kayıtlı giderlerle kâr iade düşülmüş; Genel bakış'ın dökümleri iadeyi ayrı satırda yazar;
// - ciro elle yazıldıysa iade düşülmez (elle yazılan her zaman geçerlidir); iadesiz ayda hiçbir şey değişmez.
// Veritabanlı eşi: tests/iade-ciro-db.test.ts.
// Çalıştırma: npx tsx --test tests/iade-ciro.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { posRevenueBreakdown } from "../src/app/panel/dashboard-breakdowns";
import { yabanciNetSatisDokumu } from "../src/app/panel/genel-bakis-yabanci";
import { createModel, IADE_NET_KEY } from "../src/lib/calc/engine";
import { dashboard } from "../src/lib/calc/insights";
import type { Dataset } from "../src/lib/calc/types";
import { resolveBranchMonths, resolveMonths, tillMonths, type TillRow } from "../src/lib/cash-month";
import { kurus, sumKurus } from "../src/lib/money";
import { paraBicimi } from "../src/lib/format";
import { iadeAlani } from "../src/lib/asilpos/iadeler";
import { yabanciKar } from "../src/lib/yabanci-rapor";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const seed: SeedData = JSON.parse(readFileSync(join(__dirname, "fixtures/baslangic/veri.json"), "utf8"));
const M = "2026-11";

type Vat = NonNullable<TillRow["vat"]>;
type Iade = NonNullable<TillRow["iade"]>;
const gun = (branchId: string, date: string, zTotal: number, vat?: Vat, iade?: Iade): TillRow => ({
  date,
  zTotal,
  card: 0,
  mealCard: 0,
  discounts: 0,
  offRevenue: 0,
  branchId,
  ...(vat ? { vat } : {}),
  ...(iade ? { iade } : {}),
});

/** Günün dökümü: B %16 ve C %0; Σ(matrah + KDV) = 11.600 = günün cirosu */
const DOKUMLU: Vat = [
  { rate: 16, base: 8_620.69, vat: 1_379.31 },
  { rate: 0, base: 1_600, vat: 0 },
];
/** Dökümü tutan iade: 2 belge, 1.160 = matrah 1.000 + KDV 160 */
const IADE_DOKUMLU: Iade = { count: 2, total: 1_160, vat: [{ rate: 16, base: 1_000, vat: 160 }] };
/** Dökümsüz iade (eski kasa ya da boş döküm): 1 belge, 580; günün oranıyla bölünür */
const IADE_DOKUMSUZ: Iade = { count: 1, total: 580, vat: [] };

/** Üç gün: d1 dökümlü ve dökümlü iadeli, d2 dökümsüz ve dökümsüz iadeli, d3 iadesiz */
function satirlar(b: string, iadeli = true): TillRow[] {
  return [
    gun(b, `${M}-01`, 11_600, DOKUMLU, iadeli ? IADE_DOKUMLU : undefined),
    gun(b, `${M}-02`, 5_000, undefined, iadeli ? IADE_DOKUMSUZ : undefined),
    gun(b, `${M}-03`, 7_000),
  ];
}
const CIRO = 23_600;
const IADE = 1_740;

/** Şubenin görünümü: fikstürün ayları ve satışları yok, kasa günleri bu satırlar */
function ds(b: string, opt: { iadeli?: boolean; yabanci?: boolean; elle?: number; oran?: number | null } = {}): Dataset {
  const base = datasetFromSeed(seed);
  const rows = satirlar(b, opt.iadeli ?? true);
  const tills = tillMonths(rows, rows.at(-1)!.date, rows[0].date, [], [], rows[0].date, null, undefined, { froms: null, tills: [b] });
  const entries = opt.elle === undefined ? [] : [{ month: M, openDays: 26, posRevenue: opt.elle, discounts: null, offRevenue: null, note: null, cardShare: null }];
  return {
    ...base,
    currentMonth: "2026-12",
    months: resolveMonths(entries, tills),
    salesLines: [],
    invoices: [],
    staff: [],
    purchaseQuantities: [],
    fixedExpenses: [],
    expenseEntries: [],
    branchView: { id: b, name: b, kind: "fiziksel" },
    ...(opt.yabanci ? { yabanciKdv: { oran: opt.oran === undefined ? 0.16 : opt.oran } } : {}),
  };
}

test("ay bilgisi: ayın iadesi günlerin toplamı; dökümü tutan gün matrah ve KDV'yi dökümden, dökümsüz gün ayrı", () => {
  const [t] = tillMonths(satirlar("nairobi"), `${M}-03`, `${M}-01`, [], [], `${M}-01`, null, undefined, { froms: null, tills: ["nairobi"] });
  assert.equal(t.posRevenue, CIRO, "satışın cirosu (Z) iadeden etkilenmez");
  assert.deepEqual(t.iade, { count: 3, total: IADE, known: { total: 1_160, base: 1_000, vat: 160 }, days: [580] });
  // Dökümü toplamı tutmayan iade dökümsüz sayılır (günün KDV dökümüyle aynı kural)
  const tutmayan = [gun("nairobi", `${M}-01`, 11_600, DOKUMLU, { count: 1, total: 1_000, vat: [{ rate: 16, base: 500, vat: 80 }] })];
  assert.deepEqual(tillMonths(tutmayan, `${M}-01`, `${M}-01`)[0].iade, { count: 1, total: 1_000, known: { total: 0, base: 0, vat: 0 }, days: [1_000] });
  // Eşik tamsayı kuruşta: döküm 1 kuruş farkla tutar, 2 kuruş farkla tutmaz
  const kurusFark = (fark: number) =>
    tillMonths([gun("nairobi", `${M}-01`, 11_600, DOKUMLU, { count: 1, total: 1_160, vat: [{ rate: 16, base: 1_000, vat: kurus(160 + fark) }] })], `${M}-01`, `${M}-01`)[0].iade!;
  assert.deepEqual(kurusFark(0.01).known, { total: 1_160, base: 1_000, vat: 160.01 });
  assert.deepEqual(kurusFark(-0.01).days, []);
  assert.deepEqual(kurusFark(0.02).days, [1_160]);
  // İadesiz ayda alan hiç yok (ay bilgisi bugünkü gibi)
  const [bos] = tillMonths(satirlar("nairobi", false), `${M}-03`, `${M}-01`, [], [], `${M}-01`, null, undefined, { froms: null, tills: ["nairobi"] });
  assert.equal("iade" in bos, false);
  // Sayısı ya da toplamı sıfır olan blok iade sayılmaz
  const sifir = [gun("nairobi", `${M}-01`, 100, undefined, { count: 0, total: 0, vat: [] })];
  assert.equal("iade" in tillMonths(sifir, `${M}-01`, `${M}-01`)[0], false);
});

test("yabancı şube: KDV hariç ciro ve KDV iade düşülmüş, ciro (Z) aynı; kâr iade kadar düşer; NET CİRO satırı Z − iade", () => {
  const iadesiz = createModel(ds("nairobi", { iadeli: false, yabanci: true }));
  const model = createModel(ds("nairobi", { yabanci: true }));
  const once = iadesiz.posNet(M)!;
  const pos = model.posNet(M)!;
  // İadenin matrahı: dökümden 1.000 + dökümsüz 580 ÷ 1,16 = 500 → 1.500; KDV 160 + 80 = 240
  assert.deepEqual(pos.iade, { count: 3, total: IADE, base: 1_500, vat: 240 });
  assert.equal(pos.net, kurus(once.net - 1_500));
  assert.equal(pos.net, 19_065.51);
  assert.equal(pos.vat, kurus(once.vat - 240));
  assert.equal(pos.vat, 2_794.49);
  assert.equal(sumKurus([pos.net, pos.vat]), CIRO - IADE, "net + KDV = Z − iade");
  // Ülke dökümü (nasıl bulundu) satışın günleriyle aynı kalır
  assert.deepEqual(pos.ulke, once.ulke);

  const pm = model.pnlMonth(M);
  assert.equal(pm.revenue, CIRO, "AYLIK CİRO (KDV dahil – POS) Z'dir: Satışlar'ın ay bilgisiyle aynı");
  assert.equal(pm.revenueNet, pos.net);
  assert.deepEqual(pm.iade, pos.iade);
  assert.equal(yabanciKar(pm).kar, kurus(yabanciKar(iadesiz.pnlMonth(M)).kar! - 1_500));

  // Gelir-gider: NET CİRO satırı yalnız iadeli ayda, AYLIK CİRO'nun hemen altında
  const keys = model.pnlRowDefs([M]).map((d) => d.key);
  assert.equal(keys[keys.indexOf("revenue") + 1], IADE_NET_KEY);
  assert.equal(keys[keys.indexOf(IADE_NET_KEY) + 1], "revenueNet");
  const cell = model.pnlValue(pm, IADE_NET_KEY);
  assert.equal(cell.value, CIRO - IADE);
  assert.match(cell.info ?? "", /3 iade belgesi/);
  assert.equal(iadesiz.pnlRowDefs([M]).some((d) => d.key === IADE_NET_KEY), false, "iadesiz ayda satır yok");
  assert.equal("iade" in iadesiz.pnlMonth(M), false);

  // Genel bakış'ın net satış dökümü: Z, iade, KDV; satırlar net satışı tutar
  const net = yabanciNetSatisDokumu({ month: M }, pos, pm.revenue, paraBicimi("KES"));
  const hesap = net.groups.find((g) => g.key === "hesap")!.rows;
  assert.deepEqual(
    hesap.map((r) => [r.key, r.amount]),
    [
      ["pos", CIRO],
      ["iade", -IADE],
      ["kdv", -pos.vat],
    ],
  );
  assert.equal(sumKurus(hesap.map((r) => r.amount)), net.total);
  assert.equal(net.total, pm.revenueNet);
  // İadesiz ayda döküm bugünkü gibi iki satır
  const eski = yabanciNetSatisDokumu({ month: M }, once, iadesiz.pnlMonth(M).revenue, paraBicimi("KES"));
  assert.deepEqual(
    eski.groups.find((g) => g.key === "hesap")!.rows.map((r) => r.key),
    ["pos", "kdv"],
  );
});

test("ülkenin oranı bilinmiyor: KDV hariç ciro yine yok; NET CİRO satırı (KDV dahil) iade düşülmüş", () => {
  const model = createModel(ds("nairobi", { yabanci: true, oran: null }));
  assert.equal(model.posNet(M), null);
  const pm = model.pnlMonth(M);
  assert.equal(pm.revenueNet, null);
  assert.equal(pm.iade?.total, IADE);
  assert.equal(pm.iade?.base, null, "oran bilinmeden dökümsüz günün matrahı bulunmaz");
  assert.equal(model.pnlValue(pm, IADE_NET_KEY).value, CIRO - IADE);
});

test("ciro elle yazıldı: iade düşülmez (elle yazılan geçerlidir), NET CİRO satırı yok", () => {
  const elle = createModel(ds("nairobi", { yabanci: true, elle: 30_000 }));
  const elleIadesiz = createModel(ds("nairobi", { yabanci: true, iadeli: false, elle: 30_000 }));
  assert.deepEqual(elle.posNet(M), elleIadesiz.posNet(M));
  assert.equal("iade" in elle.pnlMonth(M), false);
  assert.equal(elle.pnlRowDefs([M]).some((d) => d.key === IADE_NET_KEY), false);
});

test("Türkiye şubesi (yabanciKdv yok): aynı kural, dökümsüz iade Ayarlar'ın satış KDV'siyle; motorun satış KDV'si (posNet.vat) de düşer", () => {
  const iadesiz = createModel(ds("tuzla", { iadeli: false }));
  const model = createModel(ds("tuzla"));
  const st = model.settingsAt(M);
  assert.equal(st.kdv, 0.1);
  const once = iadesiz.posNet(M)!;
  const pos = model.posNet(M)!;
  // Matrah: dökümden 1.000 + 580 ÷ 1,10 = 527,27
  const base = sumKurus([1_000, kurus(580 / 1.1)]);
  assert.equal(base, 1_527.27);
  assert.deepEqual(pos.iade, { count: 3, total: IADE, base, vat: kurus(IADE - base) });
  assert.equal(pos.net, kurus(once.net - base));
  assert.equal(pos.vat, kurus(CIRO - IADE - pos.net));
  assert.equal(pos.ulke, undefined);
  const pm = model.pnlMonth(M);
  assert.equal(pm.revenue, CIRO);
  assert.equal(pm.revenueNet, pos.net);
  assert.equal(pm.revenueTotalNet, pos.net, "kârın cirosu iade düşülmüş");
  assert.equal(model.pnlValue(pm, IADE_NET_KEY).value, CIRO - IADE);

  // Genel bakış'ın POS cirosu dökümü: KDV hariç ciro + KDV + iade = POS cirosu (Z); iadesiz ayda iade satırı yok
  const d = dashboard(model, M);
  const kart = posRevenueBreakdown(model, d);
  const rows = kart.groups.find((g) => g.key === "pos")!.rows;
  assert.deepEqual(
    rows.map((r) => [r.key, r.amount]),
    [
      ["net", pos.net],
      ["kdv", pos.vat],
      ["iade", IADE],
    ],
  );
  assert.equal(sumKurus(rows.map((r) => r.amount)), kart.total);
  assert.equal(kart.total, CIRO);
  const eski = posRevenueBreakdown(iadesiz, dashboard(iadesiz, M));
  assert.deepEqual(
    eski.groups.find((g) => g.key === "pos")!.rows.map((r) => r.key),
    ["net", "kdv"],
  );
});

// ─── "Tümü": iade şube şube, yalnız cirosu kasadan gelen şubelerin ─────────────────────────────

/**
 * "Tümü"nün veri kümesi: Tuzla (kafe, iadesiz) ve mağaza (iadeli), her şube kendi elle yazılanı ve kasasıyla çözülür
 * (resolveBranchMonths; dataset.ts'in yolu). `tuzlaElle`: Tuzla'nın ay bilgisine elle yazılan ciro. `magazaGec`: mağazanın
 * kasa raporları ayın 3'ünde başlar (açılışı yazılı değil): toplamları uygulanmaz, Z'si "Tümü"nün cirosuna girmez
 */
function tumu(opt: { tuzlaElle?: number; magazaGec?: boolean; iadeli?: boolean } = {}): Dataset {
  const base = datasetFromSeed(seed);
  const tuzla = [gun("tuzla", `${M}-01`, 10_000), gun("tuzla", `${M}-02`, 12_000), gun("tuzla", `${M}-03`, 8_000)];
  const magaza = satirlar("magaza", opt.iadeli ?? true).filter((r) => !opt.magazaGec || r.date >= `${M}-02`);
  const pos = (ids: string[]) => ({ froms: null, tills: ids });
  const ayOf = (rows: TillRow[], ids: string[]) => tillMonths(rows, `${M}-03`, rows[0].date, [], [], rows[0].date, null, undefined, pos(ids));
  const tuzlaElle = opt.tuzlaElle === undefined ? [] : [{ month: M, openDays: 26, posRevenue: opt.tuzlaElle, discounts: null, offRevenue: null, note: null, cardShare: null }];
  const butun = [...tuzla, ...magaza].sort((a, b) => a.date.localeCompare(b.date));
  const months = resolveBranchMonths(
    [
      { branchId: "tuzla", entries: tuzlaElle, tills: ayOf(tuzla, ["tuzla"]) },
      { branchId: "magaza", entries: [], tills: ayOf(magaza, ["magaza"]) },
    ],
    tillMonths(butun, `${M}-03`, `${M}-01`, [], [], `${M}-01`, null, undefined, pos(["tuzla", "magaza"])),
  );
  return { ...base, currentMonth: "2026-12", months, salesLines: [], invoices: [], staff: [], purchaseQuantities: [], fixedExpenses: [], expenseEntries: [] };
}

test("Tümü, senaryo A: Tuzla cirosunu elle yazdı, mağaza kasadan: mağazanın iadesi Tümü'de de düşülür (şube toplamıyla aynı)", () => {
  const model = createModel(tumu({ tuzlaElle: 40_000 }));
  const iadesiz = createModel(tumu({ tuzlaElle: 40_000, iadeli: false }));
  const info = model.monthInfo.get(M)!;
  assert.equal(info.sources?.posRevenue, "manual", "birleşik ayın kaynağı elle (bir şube elle yazdı)");
  assert.equal(info.posRevenue, 40_000 + CIRO);
  const pm = model.pnlMonth(M);
  // Mağazanın iadesi: dökümden 1.000 + 580 ÷ 1,10
  const base = sumKurus([1_000, kurus(580 / 1.1)]);
  assert.deepEqual(pm.iade, { count: 3, total: IADE, base, vat: kurus(IADE - base) });
  assert.equal(pm.revenue, 40_000 + CIRO);
  assert.equal(pm.revenueNet, kurus(iadesiz.pnlMonth(M).revenueNet! - base));
  assert.equal(model.pnlValue(pm, IADE_NET_KEY).value, 40_000 + CIRO - IADE);
  assert.equal(model.posNet(M)!.vat, kurus(40_000 + CIRO - IADE - pm.revenueNet!), "Vergi'nin okuduğu satış KDV'si iade düşülmüş");
  // Şube görünümünde mağazanın iadesi aynı
  assert.deepEqual(createModel(ds("magaza")).pnlMonth(M).iade, pm.iade);
});

test("Tümü, senaryo B: Z'si toplama girmeyen (ay ortasında başlayan) mağazanın iadesi düşülmez", () => {
  const model = createModel(tumu({ magazaGec: true }));
  const info = model.monthInfo.get(M)!;
  assert.equal(info.byBranch?.magaza?.posRevenue, null, "mağazanın Z'si toplama girmez");
  assert.equal(info.posRevenue, 30_000, "Tümü'nün cirosu yalnız Tuzla");
  assert.ok(info.kasa?.till.iade, "birleşik kasa ayı mağazanın iadesini taşır");
  const pm = model.pnlMonth(M);
  assert.equal("iade" in pm, false, "cirosu sayılmayan şubenin iadesi düşülmez");
  assert.equal(model.pnlRowDefs([M]).some((d) => d.key === IADE_NET_KEY), false);
  assert.deepEqual(model.posNet(M), createModel(tumu({ magazaGec: true, iadeli: false })).posNet(M));
});

test("Tümü, iki şube de kasadan: iade şubelerin iadesinin toplamı; iadesiz Tümü bugünkü gibi", () => {
  const model = createModel(tumu());
  assert.equal(model.pnlMonth(M).iade?.total, IADE);
  assert.equal("iade" in createModel(tumu({ iadeli: false })).pnlMonth(M), false);
});

// ─── Saklı sütunun okunuşu (asilposTillRows'un iade alanı) ──────────────────────────

test("iadeAlani: belgesiz okunan blok sayı, toplam ve dökümle; okunamadı, bozuk, sıfır ve boş blok alan vermez", () => {
  const fikstur = (JSON.parse(readFileSync(join(__dirname, "fixtures/asilpos-gun-iade.json"), "utf8")) as { iadeler: Record<string, unknown> }).iadeler;
  // Sütun belge listesi çıkarılmış okunur (`iadeler - 'docs'`)
  const belgesiz = Object.fromEntries(Object.entries(fikstur).filter(([k]) => k !== "docs"));
  assert.deepEqual(iadeAlani(belgesiz), {
    iade: {
      count: 3,
      total: 250,
      vat: [
        { rate: 10, base: 102.09, vat: 10.21 },
        { rate: 20, base: 114.75, vat: 22.95 },
      ],
    },
  });
  // Okunamayan işaret (storePosDay), bozuk blok (nakit toplamı aşar, toplam tutmaz, alan yok), sıfır blok, boş sütun
  assert.deepEqual(iadeAlani({ okunamadi: "payments: custom" }), {});
  assert.deepEqual(iadeAlani({ ...belgesiz, cash: 1_000 }), {});
  assert.deepEqual(iadeAlani({ ...belgesiz, total: 999 }), {});
  assert.deepEqual(iadeAlani({ count: 3 }), {});
  assert.deepEqual(iadeAlani("bozuk"), {});
  assert.deepEqual(iadeAlani({ count: 0, total: 0, cash: 0, payments: [], vat: [] }), {});
  assert.deepEqual(iadeAlani(null), {});
  assert.deepEqual(iadeAlani(undefined), {});
});
