// Ay bazlı ayarlar (docs/AYARLAR.md, src/lib/month-settings.ts): bir oran "şu aydan itibaren" değişince yalnız o ay ve
// sonrası değişir; sürümsüz ya da başlangıç sürümüyle her ay bugünkü (altın değerle aynı) rakam kalır.
// Çalıştırma: npx tsx --test tests/ay-ayarlari.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { closedDataMonths, sgkSettledMonths } from "../src/app/panel/giderler/history-text";
import { createModel } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import {
  sgkOffLegal,
  sgkOffLegalText,
  sgkRateMonths,
  versionDiff,
  affectedText,
  BASE_MONTH,
  branchPosRateAt,
  changeLogText,
  changeMonthOptions,
  closedMonthIn,
  fromMonthAblative,
  numberAblative,
  planChange,
  redundantMonths,
  removalEffect,
  settingsAt,
  valueAt,
  versionsOf,
  versionValueValid,
  unionClosedMonths,
  type SettingVersion,
} from "../src/lib/month-settings";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const data: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));
const golden = JSON.parse(readFileSync(join(root, "tests/golden.json"), "utf8"));
const seed = datasetFromSeed(data);
// calc.test.ts gibi: eski tablo karaoke dahil bütün satışa tek KDV uyguluyordu
const base: Dataset = { ...seed, settings: { ...seed.settings, kdvHizmet: seed.settings.kdv }, currentMonth: "2026-11" };
const MONTHS = ["2026-07", "2026-08", "2026-09", "2026-10"];

const v = (key: string, fromMonth: string, value: number, branchId = ""): SettingVersion => ({ key, branchId, fromMonth, value });

function close(actual: number | null | undefined, expected: number, label: string, tol = 1e-6) {
  assert.ok(actual !== null && actual !== undefined, `${label}: değer yok`);
  assert.ok(Math.abs(actual - expected) <= tol * Math.max(1, Math.abs(expected)), `${label}: beklenen ${expected}, bulunan ${actual}`);
}

/** Altın değerlerle (golden.json) karşılaştırılan ay rakamları */
function monthFigures(ds: Dataset, month: string) {
  const m = createModel(ds);
  const pm = m.pnlMonth(month);
  return {
    personel: pm.sections.personel,
    pos: pm.cells.get("commission:pos")!.value as number,
    revenueNet: pm.revenueNet as number,
    cogs: pm.cogs,
    profit: pm.profit,
    salesNet: m.monthSales(month).net,
  };
}

// ---------------------------------------------------------------- çözücü

test("settingsAt: sürüm yoksa tabanın kendisi; sürüm ayından itibaren yeni değer, öncesinde taban", () => {
  const st = base.settings;
  assert.equal(settingsAt(st, [], "2026-09"), st);
  assert.equal(settingsAt(st, undefined, "2026-09"), st);
  const versions = [v("isverenSgk", "2026-09", 0.1975)];
  assert.equal(settingsAt(st, versions, "2026-08"), st, "değişmeyen ayda aynı nesne");
  assert.equal(settingsAt(st, versions, "2026-09").isverenSgk, 0.1975);
  assert.equal(settingsAt(st, versions, "2027-03").isverenSgk, 0.1975);
  assert.equal(settingsAt(st, versions, "2026-09").isciSgk, st.isciSgk, "öteki anahtarlar tabandan");
});

test("başlangıç sürümü (göç, 2000-01) tabanla aynıysa hiçbir ay değişmez", () => {
  const versions = [v("isverenSgk", BASE_MONTH, base.settings.isverenSgk), v("kdv", BASE_MONTH, base.settings.kdv), v("komisyon", BASE_MONTH, base.settings.komisyon)];
  for (const m of ["2026-01", "2026-09", "2030-12"]) assert.deepEqual(settingsAt(base.settings, versions, m), base.settings);
});

test("bozuk sürüm yok sayılır (aralık dışı, tam sayı olmayan gün, bozuk ay)", () => {
  assert.equal(versionValueValid("isverenSgk", 1.5), false);
  assert.equal(versionValueValid("mealCardDays", 26.5), false);
  assert.equal(versionValueValid("mealCardDays", 0), false);
  assert.equal(versionValueValid("posRate", 0.02), true);
  assert.equal(versionValueValid("posRate", 0.5), false);
  const versions = [v("isverenSgk", "2026-09", Number.NaN), v("isverenSgk", "2026-13", 0.2), v("mealCardDays", "2026-09", 26.5)];
  assert.equal(settingsAt(base.settings, versions, "2026-12"), base.settings);
});

test("şubenin POS oranı: şubenin kendi sürümü; başka şubeninki ve genel ayar karışmaz", () => {
  const versions = [v("posRate", "2026-10", 0.025, "marina"), v("posRate", "2026-12", 0.03, "tuzla"), v("komisyon", "2026-10", 0.03)];
  assert.equal(branchPosRateAt(versions, "marina", 0.02, "2026-09"), 0.02);
  assert.equal(branchPosRateAt(versions, "marina", 0.02, "2026-10"), 0.025);
  assert.equal(branchPosRateAt(versions, "tuzla", 0.02, "2026-11"), 0.02);
  assert.equal(branchPosRateAt(versions, "tuzla", 0.02, "2026-12"), 0.03);
  assert.equal(branchPosRateAt(versions, "yeni", 0.018, "2027-01"), 0.018, "sürümü olmayan şube sütunundan");
});

// ---------------------------------------------------------------- değişikliğin planı

test("planChange 'şu aydan itibaren': ayına yazılır, sonraki kayıtlı değişikliğe kadar geçer", () => {
  const sorted = versionsOf([v("isverenSgk", BASE_MONTH, 0.1575), v("isverenSgk", "2027-01", 0.1975)], "isverenSgk");
  const p = planChange(sorted, 0.1575, 0.18, "2026-10", "from")!;
  assert.deepEqual(p.upserts, [{ fromMonth: "2026-10", value: 0.18 }]);
  assert.deepEqual(p.affected, { from: "2026-10", through: "2026-12" });
  assert.equal(p.before, 0.1575);
  assert.deepEqual(p.deletes, []);
  // Sonrası yok: sonu açık
  assert.deepEqual(planChange(sorted, 0.1575, 0.2, "2027-03", "from")!.affected, { from: "2027-03", through: null });
  // Aynı değer: değişiklik yok
  assert.equal(planChange(sorted, 0.1575, 0.1575, "2026-10", "from"), null);
});

test("planChange 'yalnız bu ay': ertesi aya eski değer yazılır (orada sürüm yoksa); ertesi ay zaten aynıysa yazılmaz", () => {
  const sorted = versionsOf([v("mealCardDaily", BASE_MONTH, 330)], "mealCardDaily");
  const p = planChange(sorted, 330, 400, "2026-12", "only")!;
  assert.deepEqual(p.upserts, [
    { fromMonth: "2026-12", value: 400 },
    { fromMonth: "2027-01", value: 330 },
  ]);
  assert.deepEqual(p.affected, { from: "2026-12", through: "2026-12" });
  // Ertesi ayda zaten sürüm var: dokunulmaz
  const withNext = versionsOf([v("mealCardDaily", BASE_MONTH, 330), v("mealCardDaily", "2027-01", 400)], "mealCardDaily");
  const q = planChange(withNext, 330, 400, "2026-12", "only")!;
  assert.deepEqual(q.upserts, [{ fromMonth: "2026-12", value: 400 }]);
  assert.deepEqual(q.deletes, ["2027-01"], "Ocak'taki sürüm artık gereksiz (Aralık'la aynı değer)");
});

test("geri almak (aynı ay, eski değer) gereksiz sürümleri siler: liste değişiklikten önceki hâline döner", () => {
  const start = [v("isverenSgk", BASE_MONTH, 0.1575)];
  const p = planChange(versionsOf(start, "isverenSgk"), 0.1575, 0.1975, "2026-11", "only")!;
  const after = new Map(start.map((x) => [x.fromMonth, x.value]));
  for (const u of p.upserts) after.set(u.fromMonth, u.value);
  const sortedAfter = [...after].map(([m, val]) => v("isverenSgk", m, val));
  const back = planChange(versionsOf(sortedAfter, "isverenSgk"), 0.1575, 0.1575, "2026-11", "only")!;
  assert.deepEqual(back.upserts, [{ fromMonth: "2026-11", value: 0.1575 }]);
  assert.deepEqual(back.deletes.sort(), ["2026-11", "2026-12"]);
  assert.deepEqual(redundantMonths(new Map([[BASE_MONTH, 1], ["2026-10", 1], ["2026-11", 2], ["2026-12", 2], ["2027-01", 1]])), ["2026-10", "2026-12"]);
});

test("kaldırmanın etkisi ve kapalı ay kilidi", () => {
  const sorted = versionsOf([v("kdv", BASE_MONTH, 0.1), v("kdv", "2026-09", 0.2), v("kdv", "2026-12", 0.1)], "kdv");
  assert.deepEqual(removalEffect(sorted, 0.1, "2026-09"), { from: "2026-09", through: "2026-11", back: 0.1 });
  assert.equal(closedMonthIn({ from: "2026-09", through: "2026-11" }, ["2026-08", "2026-10"]), "2026-10");
  assert.equal(closedMonthIn({ from: "2026-11", through: null }, ["2026-08", "2026-10"]), null);
  assert.equal(closedMonthIn({ from: "2026-11", through: null }, ["2027-02"]), "2027-02", "ileri kapalı ay da (sonu açık değişiklik)");
});

test("metinler: ayrılma eki yılın okunuşuna göre; işlem geçmişi satırı; seçilebilir aylar", () => {
  assert.deepEqual([2025, 2026, 2027, 2028, 2029, 2030, 2033, 2040, 2050, 2100].map((y) => `${y}'${numberAblative(y)}`), [
    "2025'ten",
    "2026'dan",
    "2027'den",
    "2028'den",
    "2029'dan",
    "2030'dan",
    "2033'ten",
    "2040'tan",
    "2050'den",
    "2100'den",
  ]);
  assert.equal(fromMonthAblative("2027-01"), "Ocak 2027'den");
  assert.equal(fromMonthAblative(BASE_MONTH), "ilk aydan");
  assert.equal(affectedText({ from: "2026-10", through: null }), "Ekim 2026'dan itibaren");
  assert.equal(affectedText({ from: "2026-10", through: "2026-10" }), "Ekim 2026");
  assert.equal(affectedText({ from: "2026-10", through: "2026-12" }), "Ekim 2026 – Aralık 2026");
  assert.equal(changeLogText("isverenSgk", 0.1575, 0.1975, { from: "2027-01", through: null }), "İşveren SGK %15,75 → %19,75 (Ocak 2027'den itibaren)");
  assert.equal(changeLogText("posRate", 0.02, 0.025, { from: "2026-12", through: null }, "Marina"), "Marina POS oranı %2 → %2,5 (Aralık 2026'dan itibaren)");
  const versions = [v("isverenSgk", "2026-09", 0.1975), v("isverenSgk", "2027-01", 0.2)];
  assert.equal(valueAt(versionsOf(versions, "isverenSgk"), 0.1575, "2026-08"), 0.1575);
  const opts = changeMonthOptions("2026-06", "2026-11");
  assert.equal(opts[0], "2026-06");
  assert.equal(opts.at(-1), "2027-11");
  assert.deepEqual(changeMonthOptions(null, "2026-11").slice(0, 2), ["2026-11", "2026-12"]);
});

// ---------------------------------------------------------------- motor: değişiklik yalnız ayından itibaren

test("sürümsüz ve başlangıç sürümlü veri kümesi altın Temmuz–Ekim rakamlarını verir", () => {
  const seeded: Dataset = {
    ...base,
    settingsBase: base.settings,
    settingVersions: (["kdv", "kdvHizmet", "komisyon", "kartOrani", "fire", "isciSgk", "isciIssizlik", "isverenSgk", "isverenIssizlik", "mealCardDaily", "mealCardDays"] as const).map((k) =>
      v(k, BASE_MONTH, base.settings[k]),
    ),
  };
  for (const ds of [base, seeded]) {
    for (const month of MONTHS) {
      const g = golden.pnl[month];
      const f = monthFigures(ds, month);
      close(f.personel, g.personnel, `${month} personel`);
      close(f.pos, g.posCommission, `${month} POS komisyonu`);
      close(f.revenueNet, g.revenueNet, `${month} ciro`);
      close(f.cogs, g.cogs, `${month} SMM`);
      close(f.profit, g.profit, `${month} kâr`);
    }
  }
});

for (const [key, value, field] of [
  ["isverenSgk", 0.1975, "personel"],
  ["isciSgk", 0.15, "personel"],
  ["mealCardDaily", 400, "personel"],
  ["komisyon", 0.03, "pos"],
  ["kartOrani", 0.9, "pos"],
  ["kdv", 0.2, "revenueNet"],
] as const) {
  test(`${key} Eylül 2026'dan itibaren değişince Temmuz ve Ağustos aynı, Eylül ve Ekim yeni değerle`, () => {
    // Yemek kartı: başlangıç verisinde işaretli kimse yok; herkes işaretli kopya (önce ve sonra aynı veri)
    const b: Dataset = key === "mealCardDaily" ? { ...base, staff: base.staff.map((x) => ({ ...x, mealCard: true })) } : base;
    const ds: Dataset = { ...b, settingsBase: b.settings, settingVersions: [v(key, "2026-09", value)] };
    const before = Object.fromEntries(MONTHS.map((m) => [m, monthFigures(b, m)]));
    for (const m of MONTHS) {
      const f = monthFigures(ds, m);
      if (m < "2026-09") {
        assert.deepEqual(f, before[m], `${m} değişmemeli`);
        if (b === base) close(f.profit, golden.pnl[m].profit, `${m} kâr altın değerle aynı`);
      } else {
        assert.notEqual(f[field], before[m][field], `${m} ${field} değişmeli`);
      }
    }
  });
}

test("yalnız bu ay: Eylül'e özel oran Ağustos'u ve Ekim'i değiştirmez", () => {
  const ds: Dataset = { ...base, settingsBase: base.settings, settingVersions: [v("isverenSgk", "2026-09", 0.1975), v("isverenSgk", "2026-10", base.settings.isverenSgk)] };
  close(monthFigures(ds, "2026-08").personel, golden.pnl["2026-08"].personnel, "Ağustos");
  close(monthFigures(ds, "2026-10").personel, golden.pnl["2026-10"].personnel, "Ekim");
  assert.ok(monthFigures(ds, "2026-09").personel > golden.pnl["2026-09"].personnel, "Eylül yüksek oranla");
});

test("bu ayın ayarı (model.settings) ürün kartını ve listeyi belirler; ileri tarihli değişiklik bugünü değiştirmez", () => {
  const ds: Dataset = { ...base, settingsBase: base.settings, settingVersions: [v("isverenSgk", "2027-01", 0.1975), v("kdv", "2027-01", 0.2)] };
  const m = createModel(ds);
  assert.equal(m.settings.isverenSgk, base.settings.isverenSgk);
  assert.equal(m.settingsAt("2027-01").isverenSgk, 0.1975);
  assert.equal(m.settingsAt("2026-11"), m.settings);
  close(m.personnel.total, golden.personnel.total, "bugünün personel maliyeti");
  const p0 = createModel(base).products[0];
  close(m.products[0].net, p0.net, "ürün kartının net fiyatı bugünün KDV'siyle");
});

test("şubenin POS oranı motorda ayına göre (kütükteki şube); kütükte olmayan şube Ayarlar'daki komisyonla", () => {
  const ds: Dataset = {
    ...base,
    settingsBase: base.settings,
    branchRates: [{ id: "tuzla", name: "Tuzla", posRate: 0.02 }],
    settingVersions: [v("posRate", "2026-10", 0.025, "tuzla"), v("komisyon", "2026-10", 0.03)],
  };
  const m = createModel(ds);
  assert.equal(m.posRateAt("tuzla", "2026-09"), 0.02);
  assert.equal(m.posRateAt("tuzla", "2026-10"), 0.025);
  assert.equal(m.posRateAt("baska", "2026-09"), base.settings.komisyon);
  assert.equal(m.posRateAt("baska", "2026-10"), 0.03);
});

test("SGK yasal oran uyarısı: yasal orandan farklı en eski AÇIK ay (yalnız bu ay değil); fark puanla", () => {
  const months = ["2026-10", "2026-11", "2026-12"];
  // Aralık'tan itibaren %19,75 girildi, açık Kasım %15,75'te kaldı; Ekim kapalı
  const values = { "2026-10": 0.1575, "2026-11": 0.1575, "2026-12": 0.1975 };
  const off = sgkOffLegal(values, months, ["2026-10"], 0.1975);
  assert.deepEqual(off, { month: "2026-11", value: 0.1575 });
  const text = sgkOffLegalText(off!, 0.1975);
  assert.match(text, /Açık Kasım 2026 ayında işveren SGK %15,75, yasal orandan 4 puan farklı/);
  assert.doesNotMatch(text, /%4/);
  assert.equal(sgkOffLegal({ ...values, "2026-11": 0.1975 }, months, ["2026-10"], 0.1975), null, "kapalı ay sayılmaz");
  // Temmuz–Eylül açık, Ekim kapalı, Kasım ve sonrası açık: hedef Kasım (Temmuz'dan "şu aydan itibaren" kapalı Ekim'e
  // dokunur, sunucu reddeder; kapalı aydan önceki açık aylar uyarıya girmez)
  const all = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"];
  const old = Object.fromEntries(all.map((m) => [m, 0.1575]));
  assert.deepEqual(sgkOffLegal(old, all, ["2026-10"], 0.1975), { month: "2026-11", value: 0.1575 });
  assert.equal(sgkOffLegal({ ...old, "2026-11": 0.1975, "2026-12": 0.1975 }, all, ["2026-10"], 0.1975), null, "kapalı aydan önceki açık aylar sayılmaz");
});

// Canlı durum (1 Aralık 2026): Temmuz–Kasım hesabı oturmuş (Maaşlar'ın "kapalı aylar" listesi: closedDataMonths), Ayarlar ›
// Dönem kapanışı boş. Uyarı ekranın kapalı aylarını okur: "Açık Temmuz 2026" demez (docs/AYARLAR.md §5)
const LIVE_CURRENT = "2026-12";
const LIVE_MONTHS = changeMonthOptions("2026-07", LIVE_CURRENT);
const LIVE_DS = {
  months: ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map((month) => ({ month, openDays: 20 })),
  pnlEntries: [],
};
const settledLive = closedDataMonths(LIVE_DS, LIVE_CURRENT);
const rateRow = (from: string, rate: number) => Object.fromEntries(LIVE_MONTHS.map((m) => [m, m >= from ? rate : 0.1575]));

test("SGK uyarısı canlı durumda: Tem–Kas kapalı (veri ayları), dönem kapanışı boş, Aralık %19,75 → uyarı yok", () => {
  assert.deepEqual(settledLive, ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
  const closed = unionClosedMonths(settledLive, []);
  assert.equal(sgkOffLegal(rateRow("2026-12", 0.1975), LIVE_MONTHS, closed, 0.1975), null);
  // Eski davranış (yalnız dönem kapanışı): kapalı Temmuz'u "açık" sayıp Temmuz'dan girin derdi
  assert.deepEqual(sgkOffLegal(rateRow("2026-12", 0.1975), LIVE_MONTHS, [], 0.1975), { month: "2026-07", value: 0.1575 });
});

test("SGK uyarısı canlı durumda: Aralık %15,75 kalmışsa 'Açık Aralık 2026' der ve Aralık'tan girin der", () => {
  const off = sgkOffLegal(rateRow("2099-01", 0.1975), LIVE_MONTHS, unionClosedMonths(settledLive, []), 0.1975);
  assert.deepEqual(off, { month: "2026-12", value: 0.1575 });
  const text = sgkOffLegalText(off!, 0.1975);
  assert.match(text, /Açık Aralık 2026 ayında işveren SGK %15,75, yasal orandan 4 puan farklı/);
  assert.match(text, /Aralık 2026 seçip "şu aydan itibaren" %19,75 girin \(kapalı aylar eski oranla kalır\)/);
  assert.doesNotMatch(text, /Temmuz/);
});

test("SGK uyarısı hesap kuralı sürümü 3 aylarını saymaz (Ayarlar ve Maaşlar aynı kural): sürüm 3 ayında uyarı yok, sürüm 2 ayında var", () => {
  const closed = unionClosedMonths(settledLive, []);
  const rates = rateRow("2099-01", 0.1975); // Aralık ve sonrası %15,75 kalmış
  // Aralık'tan itibaren sürüm 3: o aylarda oran kullanılmaz, Maaşlar'da salt okunur → "Aralık'ta %19,75 girin" denmez
  const v3 = Object.fromEntries(LIVE_MONTHS.map((m) => [m, m >= "2026-12"]));
  assert.equal(sgkOffLegal(rates, sgkRateMonths(LIVE_MONTHS, v3), closed, 0.1975), null);
  // Aralık sürüm 2'de (sürüm 3 Ocak'tan): uyarı Aralık'ı gösterir
  const v2 = Object.fromEntries(LIVE_MONTHS.map((m) => [m, m >= "2027-01"]));
  assert.deepEqual(sgkOffLegal(rates, sgkRateMonths(LIVE_MONTHS, v2), closed, 0.1975), { month: "2026-12", value: 0.1575 });
  // Sürüm 3 hiç yoksa ay listesi aynen kalır
  assert.deepEqual(sgkRateMonths(LIVE_MONTHS, {}), LIVE_MONTHS);
});

test("kapalı ay listesi: hesabı oturmuş aylar ile dönem kapanışının birleşimi, eskiden yeniye ve yinelenmeden", () => {
  assert.deepEqual(unionClosedMonths(["2026-09", "2026-07"], ["2026-08", "2026-09"]), ["2026-07", "2026-08", "2026-09"]);
  assert.deepEqual(unionClosedMonths([], undefined), []);
  // Dönem kapanışı veri aylarının sonrasını da kapatmışsa son kapalı ay ondan gelir; açık kuyruk onun ardından başlar
  const closed = unionClosedMonths(settledLive, ["2026-11"]);
  assert.deepEqual(closed, settledLive);
  assert.equal(sgkOffLegal(rateRow("2099-01", 0.1975), LIVE_MONTHS, unionClosedMonths(["2026-07"], ["2026-12"]), 0.1975)!.month, "2027-01");
});

test("kapalı ayların rakamı değişmez: Aralık'tan itibaren giriş Tem–Kas'a dokunmaz ve hiçbir kapalı aya çarpmaz", () => {
  const closed = unionClosedMonths(settledLive, []);
  const sorted = versionsOf([v("isverenSgk", BASE_MONTH, 0.1575)], "isverenSgk");
  const plan = planChange(sorted, 0.1575, 0.1975, "2026-12", "from")!;
  assert.deepEqual(plan.affected, { from: "2026-12", through: null });
  assert.equal(closedMonthIn(plan.affected, closed), null, "ekranın kapalı ayları arasında etkilenen ay yok");
  const after = [...sorted, ...plan.upserts.map((u) => v("isverenSgk", u.fromMonth, u.value))];
  for (const m of closed) assert.equal(valueAt(versionsOf(after, "isverenSgk"), 0.1575, m), 0.1575, `${m} eski oranla kalır`);
  assert.equal(valueAt(versionsOf(after, "isverenSgk"), 0.1575, "2026-12"), 0.1975);
  // Motorda da: kapalı ayların altın değerle aynı personel rakamı değişmez
  const ds: Dataset = { ...base, settingsBase: base.settings, settingVersions: [v("isverenSgk", "2026-12", 0.1975)] };
  for (const m of ["2026-07", "2026-08", "2026-09", "2026-10"]) close(monthFigures(ds, m).personel, golden.pnl[m].personnel, `${m} personel`);
});

test("sunucunun kapalı ay kuralı (kodda değişmedi): yalnız dönem kapanışındaki aya dokunan değişiklik reddedilir", () => {
  const sorted = versionsOf([v("isverenSgk", BASE_MONTH, 0.1575)], "isverenSgk");
  const fromJuly = planChange(sorted, 0.1575, 0.1975, "2026-07", "from")!;
  // Dönem kapanışı boşken hesabı oturmuş Temmuz'a "şu aydan itibaren" yazılabilir (belgeli: geçmiş ay yeniden hesaplanır);
  // bu yüzden Maaşlar'ın metni yalnız Dönem kapanışı'ndaki ayların seçilemeyeceğini söyler
  assert.equal(closedMonthIn(fromJuly.affected, []), null);
  // Temmuz–Kasım dönem kapanışına alınmışsa sunucu da reddeder; Aralık'tan giriş yine geçer
  assert.equal(closedMonthIn(fromJuly.affected, settledLive), "2026-07");
  assert.equal(closedMonthIn(planChange(sorted, 0.1575, 0.1975, "2026-12", "from")!.affected, settledLive), null);
});

test("Geri al'ın farkı: değeri değişen aylar sunucuda önceki ve sonraki listeden", () => {
  const v = (fromMonth: string, value: number) => ({ key: "kdv" as const, branchId: "", fromMonth, value });
  const before = [v("2000-01", 0.1), v("2026-11", 0.2)];
  const after = [v("2000-01", 0.1), v("2026-09", 0.15), v("2026-11", 0.2)];
  const d = versionDiff(before, after, 0.1)!;
  assert.deepEqual({ from: d.from, through: d.through }, { from: "2026-09", through: "2026-10" });
  assert.equal(d.differs("2026-10"), true);
  assert.equal(d.differs("2026-11"), false);
  assert.equal(versionDiff(before, [...before], 0.1), null);
});

test("SGK uyarısı şube görünümünde: hesabı oturmuş aylar işletmenin ay bilgisinden (şubenin açık günü yoksa da Tem–Kas kapalı)", () => {
  // Bu şube Aralık'ta açıldı: kendi ay bilgisinde yalnız Aralık var; işletmenin (Tümü) Temmuz'dan beri açık günü var
  const branchOnly = { months: [{ month: "2026-12", openDays: 5 }], pnlEntries: [] };
  assert.deepEqual(closedDataMonths(branchOnly, LIVE_CURRENT), [], "şubenin kendi listesi boş: eski hata");
  const ds = { ...branchOnly, companyMonths: LIVE_DS.months };
  assert.deepEqual(sgkSettledMonths(ds, LIVE_CURRENT), settledLive);
  assert.equal(sgkOffLegal(rateRow("2026-12", 0.1975), LIVE_MONTHS, unionClosedMonths(sgkSettledMonths(ds, LIVE_CURRENT), []), 0.1975), null);
  // Tümü'nde (companyMonths yok) closedDataMonths ile aynı
  assert.deepEqual(sgkSettledMonths(LIVE_DS, LIVE_CURRENT), settledLive);
});

test("bağlantı pini: Maaşlar ve Ayarlar SGK uyarısına kapalı ayları sgkSettledMonths + unionClosedMonths ile verir", () => {
  const read = (f: string) => readFileSync(join(__dirname, "..", f), "utf8");
  const staff = read("src/app/panel/personel/staff-editor.tsx");
  assert.match(staff, /unionClosedMonths\(sgkSettled, effectiveMonths\.closed\)/);
  assert.doesNotMatch(staff, /sgkOffLegal\([^)]*effectiveMonths\.closed,\s*\n?\s*sgkLegal/);
  assert.match(read("src/app/panel/personel/page.tsx"), /sgkSettled=\{sgkSettledMonths\(model\.ds, cur\)\}/);
  assert.match(read("src/app/panel/ayarlar/page.tsx"), /settledMonths: sgkSettledMonths\(model\.ds, nowMonth\)/);
  assert.match(read("src/app/panel/ayarlar/settings-client.tsx"), /unionClosedMonths\(payroll\.settledMonths, effectiveMonths\.closed\)/);
});
