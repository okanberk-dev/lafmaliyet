// Bugün'ün para birimi (P8; docs/PARA-BICIMI.md, src/app/panel/bugun), veritabanısız:
// - `paraEki`: Türk lirasında bayt bayt "₺'den", KES'te "KES'ten" (içgörünün neden metni)
// - kasa ve sayım satırları sayfanın biçimiyle: KES'te "KES" yazar, "₺" yazmaz
// - işletme geneli Türk lirası satırları (ödeme, fatura, fiyat onayı, zam, hakediş …) yabancı kafede acikIsler'den geçmez
// - kartlar (şubelerin günü, çizgi, içgörüler) verilen para birimiyle; Türk lirasında bugünkü metin
// Kayıt ve menü tests/ekran-para.test.ts'te, kart kuralları tests/magaza-gunu.test.ts'te, veriyle tests/bugun-para-db.test.ts'te.
// Çalıştırma: npx tsx --test tests/bugun-para.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { acikIsler, dayTasks, type CashLite, type DayFacts, type DayTask } from "../src/app/panel/bugun/logic";
import type { BranchDaySummary } from "../src/lib/branch-day";
import { subeIcgoruleri, type Icgoru, type SubeGirdisi } from "../src/lib/calc/icgoruler";
import type { TillRow } from "../src/lib/cash-month";
import { paraBicimi, paraEki } from "../src/lib/format";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { addDays, type UpcomingItem } from "../src/lib/reminders";
import type { SubeTipi } from "../src/lib/sube-tipi";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
// Stil modülleri (grafik bileşenleri): sınıf adı yerine adın kendisi (varsayılan içe aktarma nesnenin kendisini alır)
require.extensions[".css"] = (m) => {
  m.exports = new Proxy({}, { get: (_, key) => (key === "__esModule" ? false : typeof key === "string" ? key : undefined) });
};
stub("server-only", {});
stub("next/navigation", {
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }),
  usePathname: () => "/panel/bugun",
  useSearchParams: () => new URLSearchParams(""),
  redirect: () => {
    throw new Error("redirect");
  },
});

function html<P extends object>(component: FunctionComponent<P>, props: P): string {
  return renderToStaticMarkup(createElement(component, props)).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

let TodayBranches: typeof import("../src/app/panel/bugun/today-branches").TodayBranches;
let MoneySparkline: typeof import("../src/components/panel/arc-charts").MoneySparkline;
let IcgoruKarti: typeof import("../src/app/panel/icgoruler-card").IcgoruKarti;
before(async () => {
  ({ TodayBranches } = await import("../src/app/panel/bugun/today-branches"));
  ({ MoneySparkline } = await import("../src/components/panel/arc-charts"));
  ({ IcgoruKarti } = await import("../src/app/panel/icgoruler-card"));
});

const KES = paraBicimi("KES");
const NBSP = " ";
const mombasa: SubeTipi = { businessType: "kafe", sector: null, country: "KE" };
const tuzla: SubeTipi = { businessType: "kafe", sector: null, country: "TR" };

test("paraEki: Türk lirasında bayt bayt ₺'den / ₺'de; KES'te ünlü uyumlu ve sert ünsüzden sonra t; tanınmayanda —", () => {
  assert.equal(paraEki(ANA_PARA_BICIMI, "den"), "₺'den");
  assert.equal(paraEki(ANA_PARA_BICIMI, "de"), "₺'de");
  assert.equal(paraEki(KES, "den"), "KES'ten");
  assert.equal(paraEki(KES, "de"), "KES'te");
  assert.equal(paraEki(paraBicimi(null), "den"), "—");
  assert.equal(paraEki(paraBicimi("XYZ"), "de"), "—");
});

// ---------------------------------------------------------------- İşler

/** Türkiye saatiyle an */
const tr = (local: string) => new Date(`${local}:00+03:00`);
const EVENING = tr("2026-10-22T21:00");
const report = (date: string, o: Partial<CashLite> = {}): CashLite => ({ date, cashDiff: 0, zTotal: 12400, cash: 3100, card: 9300, submittedByName: "Mehmet", revision: 1, note: null, ...o });
const STOCK = { month: "2026-10", counted: 0, total: 40, prevMonth: "2026-09", prevHasData: true, prevCounted: 40, prevTotal: 40 };
const pay = (title: string, status: UpcomingItem["status"], amount: number, daysLeft: number): UpcomingItem => ({
  ref: `reminder:${title}`,
  source: "reminder",
  sourceId: 1,
  kind: "odeme",
  title,
  detail: null,
  amount,
  dueDate: "2026-10-22",
  daysLeft,
  status,
  remindDaysBefore: 3,
  repeat: "none",
});

/** Yönetici, akşam: dünkü rapor eksik, bugünkü girildi; işletme geneli bütün satırlar dolu */
function admin(): DayFacts {
  return {
    role: "admin",
    now: EVENING,
    cash: { today: report("2026-10-22", { cashDiff: 250 }), yesterday: report("2026-10-21", { cashDiff: -120 }), firstDate: "2026-10-01" },
    stock: STOCK,
    system: [],
    payments: [pay("Kira", "overdue", 30000, -2), pay("Elektrik", "today", 1250.5, 0)],
    invoices: { review: 2, cashOuts: { count: 1, summary: "Migros 2.400,00 ₺", duplicates: 0 } },
    unlinked: 3,
    unpriced: { count: 1, names: ["Vanilya"] },
    approvals: { changes: 1, newProducts: 0, names: ["Latte"], requests: [], oldestAt: null },
    holds: { count: 1, items: [{ name: "Süt", pct: 0.5 }] },
    prices: { detail: "Süt +%12. Bu zamlar ayda ≈ 1.200 ₺ kâr götürüyor.", href: "/panel/urunler#zamlar", count: 2 },
    commission: { overdue: [{ label: "Pluxee", month: "2026-09", due: "2026-10-20" }] },
    countAlerts: { extras: [{ month: "2026-10", count: 2, names: ["Vanilya", "Karamel"], newestId: 7 }], late: null },
  };
}

const keys = (tasks: DayTask[]): string[] => tasks.map((t) => t.key);
const byKey = (tasks: DayTask[]) => Object.fromEntries(tasks.map((t) => [t.key, t])) as Record<string, DayTask>;
const metin = (tasks: DayTask[]) => tasks.map((t) => `${t.badge ?? ""} ${t.detail}`).join("\n");

test("kasa ve sayım satırları sayfanın biçimiyle: KES'te 'KES' yazar, '₺' yazmaz; Türk lirasında bugünkü metin", () => {
  const kes = byKey(dayTasks(admin(), KES));
  assert.equal(kes["kasa-dun"].badge, `120${NBSP}KES eksik`);
  assert.match(kes["kasa-dun"].detail, new RegExp(`Mehmet · Z 12\\.400${NBSP}KES · nakit 3\\.100${NBSP}KES · kart 9\\.300${NBSP}KES`));
  assert.equal(kes.kasa.badge, `250${NBSP}KES fazla`);
  assert.match(kes.kasa.detail, new RegExp(`Z 12\\.400${NBSP}KES`));
  assert.match(kes["sayim-ek-fiyat"].detail, /kapanış stoğuna 0 KES girer/);
  for (const k of ["kasa-dun", "kasa", "sayim-ek-fiyat"]) assert.doesNotMatch(`${kes[k].badge ?? ""} ${kes[k].detail}`, /₺/, k);
  // Türk lirası: aynı olgular bugünkü metinle
  const tl = byKey(dayTasks(admin(), ANA_PARA_BICIMI));
  assert.match(tl["kasa-dun"].badge!, /^120\s₺ eksik$/);
  assert.match(tl["sayim-ek-fiyat"].detail, /kapanış stoğuna 0 ₺ girer/);
});

test("işletme geneli Türk lirası satırları yabancı kafede acikIsler'den geçmez; Tuzla'da ve Tümü'de liste aynı", () => {
  const tasks = dayTasks(admin(), KES);
  // Ödemeler, faturalar, fiyat onayı ve zam satırı Türk lirası yazar (işletme geneli kayıt; sayfanın biçimi değil)
  assert.match(byKey(tasks).odeme.detail, /₺/);
  assert.match(byKey(tasks)["fiyat-onay"].detail, /%/);
  const isletmeGeneli = ["odeme", "komisyon", "fatura", "urun", "fiyat-yok", "fiyat-onay", "zam"];
  for (const k of isletmeGeneli) assert.ok(keys(tasks).includes(k), `${k} satırı kuruldu`);
  const acik = acikIsler(tasks, mombasa, "KES");
  for (const k of isletmeGeneli) assert.ok(!keys(acik).includes(k), `${k} Kenya kafesinde düşer`);
  // Onaylar şubenin para biriminde açık (src/lib/ekran-para.ts): satırı kalır, yalnız sayı yazar
  assert.ok(keys(tasks).includes("onay"), "onay satırı kuruldu");
  assert.deepEqual(byKey(acik).onay, byKey(tasks).onay, "onay satırı Kenya kafesinde kalır");
  // Kalanların hiçbiri Türk lirası yazmaz
  assert.doesNotMatch(metin(acik), /₺|\bTL\b/);
  // Türkiye'de ve Tümü'de süzgeç bir şey düşürmez (satırlar bugünkü gibi)
  const tlTasks = dayTasks(admin(), ANA_PARA_BICIMI);
  assert.deepEqual(acikIsler(tlTasks, tuzla, "TRY"), tlTasks);
  assert.deepEqual(acikIsler(tlTasks, null, null), tlTasks);
});

// ---------------------------------------------------------------- Kartlar

const ozet: BranchDaySummary = {
  day: "2026-10-21",
  isToday: false,
  rows: [{ id: "mombasa", name: "Mombasa", source: "asilpos", revenue: 52_600, receipts: 40, avgReceipt: 1315, lastWeek: 48_000, change: 0.0958, cashDiff: -320 }],
  revenue: 52_600,
  receipts: 40,
  change: 0.0958,
  payments: { cash: 12_600, card: 40_000, mealCard: 0, online: 0, other: 0 },
  missing: 0,
  trend: [
    { day: "2026-10-20", revenue: 48_000, missing: 0 },
    { day: "2026-10-21", revenue: 52_600, missing: 0 },
  ],
};

test("şubelerin günü: KES şubesinin tutarları KES ile, ₺ yok; çizgi de birimiyle", () => {
  const kes = html(TodayBranches, { data: ozet, para: KES });
  assert.match(kes, new RegExp(`52\\.600${NBSP}KES`), "ciro");
  assert.match(kes, new RegExp(`ort\\. 1\\.315${NBSP}KES`), "ortalama fiş");
  assert.match(kes, new RegExp(`Kasa eksik 320${NBSP}KES`), "kasa farkı");
  assert.match(kes, new RegExp(`12\\.600${NBSP}KES`), "ödeme dağılımı");
  assert.doesNotMatch(kes, /₺|\bTL\b/);
  // Türk lirası: aynı veri ₺ ile (bugünkü işlevlerin kendisi)
  const tl = html(TodayBranches, { data: ozet, para: ANA_PARA_BICIMI });
  assert.match(tl, /52\.600\s₺/);
  assert.doesNotMatch(tl, /KES/);
  const cizgi = (birim: string) => html(MoneySparkline, { label: "Son 2 gün", birim, points: ozet.trend.map((p) => ({ label: p.day, value: p.revenue ?? 0 })) });
  assert.match(cizgi("KES"), /52\.600\sKES/);
  assert.doesNotMatch(cizgi("KES"), /₺/);
  assert.match(cizgi("TRY"), /52\.600\s₺/);
  assert.doesNotMatch(cizgi("TRY"), /KES/);
});

const satir = (branchId: string, date: string, zTotal: number): TillRow => ({ date, branchId, zTotal, card: zTotal, mealCard: 0, discounts: 0, offRevenue: null, payments: zTotal });
const gunler = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};

test("içgörüler: KES şubesinin kasa farkı ve cirosu KES ile ('KES'ten'), kart birimi KES; Türk lirasında ₺'den", () => {
  const g: SubeGirdisi = {
    sube: { id: "mombasa", name: "Mombasa", openedOn: null },
    today: "2026-11-22",
    switchDays: {},
    rows: [...gunler("2026-11-16", "2026-11-22").map((d) => satir("mombasa", d, 9_000)), ...gunler("2026-11-09", "2026-11-15").map((d) => satir("mombasa", d, 13_000))],
    receipts: new Map(),
    kasaFarklari: gunler("2026-11-18", "2026-11-22").map((date) => ({ date, cashDiff: -1_500 })),
    model: null,
  };
  const kes = subeIcgoruleri(g, false, KES);
  const fark = kes.find((x) => x.tur === "kasa-farki");
  assert.ok(fark, "kasa farkı içgörüsü");
  assert.match(fark.rakam, new RegExp(`Toplam −7\\.500 KES`));
  assert.match(fark.neden, /1 KES'ten fazla eksikti/);
  const yazi = (l: Icgoru[]) => l.map((x) => `${x.baslik} ${x.rakam} ${x.neden}`).join("\n");
  assert.doesNotMatch(yazi(kes), /₺|\bTL\b/);
  assert.ok(kes.some((x) => x.tur === "ciro-hafta" && /KES/.test(x.rakam)), "ciro KES ile");
  const tl = subeIcgoruleri(g, false, ANA_PARA_BICIMI);
  assert.match(tl.find((x) => x.tur === "kasa-farki")!.neden, /1 ₺'den fazla eksikti/);
  assert.doesNotMatch(yazi(tl), /KES/);
  // Kart: tutarın birimi bölünmez boşlukla bağlanır (KES'te de)
  const kart = html(IcgoruKarti, { items: kes, veri: true, birim: "KES" });
  assert.match(kart, new RegExp(`7\\.500${NBSP}KES`));
  assert.doesNotMatch(kart, /₺/);
});
