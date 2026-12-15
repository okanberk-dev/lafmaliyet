// Para altın testleri, saf kısım (plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1 P1): para birimi ayrımından
// (P2–P12) ÖNCE Türkiye şubelerinin bugünkü çıktısı bayt bayt donar. Sonraki PR'lar bu dosyayı ve
// tests/fixtures/para-altin/ altındaki beklenenleri DEĞİŞTİRMEDEN geçmek zorundadır. Veritabanı isteyen çıktılar
// tests/para-altin-db.test.ts'te; çalışma kitabının tam dökümü tests/export-workbook.test.ts'te.
//
// Burada: içgörülerin ve haftalık özet maddelerinin para metinleri (saf yapıcılar; veritabanı fikstüründe bu yollar
// tetiklenmiyor: Bugün'ün içgörüleri boş, haftalık özette yalnız kasa cirosu satırı), gün sonu e-postaları (elle girilmiş günün kasa raporu e-postası ve AsilPOS gün sonu e-postası, Tuzla ve Marina
// örnekleri ve türevleri: HTML, düz metin, konu, WhatsApp ve yöneticinin metni), sabah özetinin alıcı gruplaması
// (digestGroups: işletme geneli, [tuzla, marina], yalnız tuzla, kapalı şube alıcısı), motorun Gelir-gider rakamları ve
// MCP yanıtlarının saf kısmı (başlangıç verisiyle).
//
// Saat, rastgelelik ve yerel ayardan bağımsız: örneklerin tarihleri sabit, "şimdi" verilen sabit an. TZ=UTC ve
// TZ=Europe/Istanbul ile aynı sonuç. İlk üretim ya da bilinçli yenileme: PARA_ALTIN_YAZ=1.
// Çalıştırma: npx tsx --test tests/para-altin.test.ts

// Ortam önce (APP_URL modül yüklenirken okunur): yerel APP_URL çıktıyı değiştirmesin
import "./helpers/para-altin-ortam";

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { altin } from "./helpers/para-altin";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";
import { SAMPLES, VARIANTS, type BranchSample } from "./helpers/gun-sonu-eposta-ornek";

import { renderDayEnd } from "../src/lib/asilpos/gun-sonu";
import { createModel } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import { cashEmailSections, cashReportText, whatsappText, type CashTextSection } from "../src/lib/cash-report";
import { dataMonths, monthSummary, yearSummary } from "../src/lib/mcp/answers/month";
import { productProfitability } from "../src/lib/mcp/answers/products";
import { urunKarliligiInput } from "../src/lib/mcp/schemas";
import { digestGroups, digestItemInGroup, digestPreviewGroup, hasFirmDigestGroup, branchesClosed } from "../src/lib/notify-recipients";
import { renderCashReport } from "../src/server/notify/cash-report-template";
import { icgoruBirlestir, icgoruSirala, subeIcgoruleri, type SubeGirdisi, type UrunEtkisi } from "../src/lib/calc/icgoruler";
import type { TillRow } from "../src/lib/cash-month";
import { addDays } from "../src/lib/reminders";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { weekInfo, type WeeklySummary } from "../src/lib/weekly/core";
import { cashItem, commissionItems, karaokeItem, kasaItem, posPriceItem, salesLine, stockItem, wasteItem, zamItem } from "../src/lib/weekly/items";
import { renderWeekly } from "../src/server/notify/weekly-template";

const SIMDI = new Date("2026-10-20T10:00:00+03:00");

// ------------------------------------------------------------------ 1. Gün sonu e-postaları

/** Sunucunun AsilPOS gün sonu e-postasına verdiği rapor bölümleri (src/server/cash/report-email.ts reportTextSections gibi) */
const bolumler = (s: BranchSample): CashTextSection[] =>
  cashEmailSections(s.report, { waste: s.cashMeta.waste, branchName: s.branch.name, ...s.cashMeta, approval: undefined } as Parameters<typeof cashEmailSections>[1]);

const epostalar = (s: BranchSample) => {
  const meta = { ...s.cashMeta, branchName: s.branch.name };
  return {
    elle: renderCashReport(s.report, s.cashMeta),
    asilpos: renderDayEnd({ ...s.dayEnd, sections: bolumler(s) }),
    asilposBolumsuz: renderDayEnd({ ...s.dayEnd, sections: null }),
    whatsapp: whatsappText(s.report, meta),
    yoneticiMetni: cashReportText(s.report, meta, "admin"),
  };
};

for (const [ad, s] of Object.entries(SAMPLES)) {
  test(`gün sonu e-postaları: ${s.branch.name} (elle girilmiş gün ve AsilPOS günü; HTML, düz metin, konu)`, () => {
    altin(`gun-sonu-eposta-${ad}`, epostalar(s));
  });
}
/** Türevlerde HTML bayt bayt özetiyle (dosya boyutu: türev başına üç HTML); konu, düz metin ve metinler tam */
const ozetli = (m: { subject: string; html: string; text: string }) => ({ subject: m.subject, htmlSha256: createHash("sha256").update(m.html).digest("hex"), text: m.text });
test("gün sonu e-postaları: türevler (fark, düzeltme, yemek kartı, fotoğraf ve ötekiler)", () => {
  altin(
    "gun-sonu-eposta-turevler",
    Object.fromEntries(
      Object.entries(VARIANTS).map(([k, s]) => {
        const e = epostalar(s);
        return [k, { elle: ozetli(e.elle), asilpos: ozetli(e.asilpos), asilposBolumsuz: ozetli(e.asilposBolumsuz), whatsapp: e.whatsapp, yoneticiMetni: e.yoneticiMetni }];
      }),
    ),
  );
});

// ------------------------------------------------------------------ 2. Sabah özetinin alıcı gruplaması

/** Fikstür: işletme geneli alıcı, [tuzla, marina] alıcısı, yalnız tuzla alıcısı, kapalı şube alıcısı */
const ALICILAR = [
  { email: "isletme@ornek.com", branchIds: [] },
  { email: "iki-sube@ornek.com", branchIds: ["tuzla", "marina"] },
  { email: "yalniz-tuzla@ornek.com", branchIds: ["tuzla"] },
  { email: "kapali-sube@ornek.com", branchIds: ["kapali"] },
];
/** Bugünün kasaları (etkin fiziksel şubeler) */
const KASALAR = [{ id: "tuzla" }, { id: "marina" }];

test("sabah özeti: alıcı grupları ve hangi alıcının hangi kalemleri gördüğü (digestGroups)", () => {
  const gruplar = digestGroups(ALICILAR, KASALAR);
  const firma = hasFirmDigestGroup(gruplar);
  // Kalemlerin şubesi: Tuzla'nın, Marina'nın, işletme geneli (null), kapalı şubenin
  const kalemler = ["tuzla", "marina", null, "kapali"] as const;
  altin("sabah-ozeti-gruplar", {
    gruplar,
    firmaGrubu: firma,
    gorulen: gruplar.map((g) => ({ alicilar: g.emails, subeler: g.branchIds, kalemler: kalemler.filter((k) => !g.branchIds.length || digestItemInGroup(k, g.branchIds, firma)) })),
    kapali: ALICILAR.map((a) => [a.email, branchesClosed(a.branchIds, KASALAR)]),
    onizlemeGrubu: ["tuzla", "marina", "hepsi", "online", "kapali"].map((k) => [k, digestPreviewGroup(k, KASALAR)]),
    firmasiz: digestGroups(ALICILAR.slice(1), KASALAR),
  });
});

// ------------------------------------------------------------------ 6 ve 4. Motorun rakamları ve MCP'nin saf yanıtları

const veri: SeedData = JSON.parse(readFileSync(join(process.cwd(), "tests/fixtures/baslangic/veri.json"), "utf8"));
function dataset(): Dataset {
  const ds = datasetFromSeed(veri);
  ds.currentMonth = "2026-10";
  return ds;
}

test("motor: Gelir-gider, net ciro, KDV hariç ciro, kâr ve posNet (başlangıç verisi, her ay)", () => {
  const m = createModel(dataset());
  altin(
    "motor-gelir-gider",
    dataMonths(m).map((ay) => {
      const p = m.pnlMonth(ay);
      return {
        ay,
        ciro: p.revenue,
        netCiro: p.revenueNet,
        toplamNetCiro: p.revenueTotalNet,
        hizmetCirosu: p.serviceRevenue,
        gider: p.expenses,
        malMaliyeti: p.cogs,
        alinan: p.purchases,
        kar: p.profit,
        bolumler: p.sections,
        subeKirilimi: p.byBranch,
        isletmeGeneli: { toplam: p.shared.total, parcalar: p.shared.parts },
        posNet: m.posNet(ay),
        hucreler: [...p.cells],
      };
    }),
  );
});

test("MCP yanıtları (saf): ay özeti, yıl özeti, ürün kârlılığı", () => {
  const m = createModel(dataset());
  const ctx = { base: "https://panel.test", now: SIMDI };
  altin("mcp-saf", {
    aylar: dataMonths(m),
    ayOzeti: ["2026-09", "2026-10"].map((ay) => monthSummary(m, ay, ctx)),
    yilOzeti: yearSummary(m, 2026, ctx),
    urunKarliligi: productProfitability(m, { ...urunKarliligiInput.parse({}), ay: "2026-09" }, ctx),
  });
});

// ------------------------------------------------------------------ 8. İçgörülerin para metinleri (src/lib/calc/icgoruler.ts)

/** [from, to] günleri */
const gunler = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};
/** Kasa satırı: Z, ödemeler Z'yi tutar; `ikram` Z'nin içindeki ödenmez */
const satir = (branchId: string, date: string, zTotal: number, ikram: number | null = null): TillRow => ({ date, branchId, zTotal, card: zTotal, mealCard: 0, discounts: 0, offRevenue: ikram, payments: ikram === null ? zTotal : zTotal - ikram });
/** Bugün (pazar 22 Kasım): bu hafta 16–22, geçen hafta 9–15 Kasım, geçen yılın aynı günleri 364 gün önce */
const ICGORU_GUNU = "2026-11-22";
const haftalar = (b: string, bu: number, gecen: number, yil: number, ikram: number | null) => [
  ...gunler("2026-11-16", "2026-11-22").map((d) => satir(b, d, bu, ikram)),
  ...gunler("2026-11-09", "2026-11-15").map((d) => satir(b, d, gecen, ikram)),
  ...gunler("2026-11-16", "2026-11-22").map((d) => satir(b, addDays(d, -364), yil)),
];
const fisler = (b: string, bu: number, gecen: number) => new Map<string, number | null>([...gunler("2026-11-16", "2026-11-22").map((d) => [`${b}|${d}`, bu] as const), ...gunler("2026-11-09", "2026-11-15").map((d) => [`${b}|${d}`, gecen] as const)]);
const urunEtkisi = (ad: string, o: Partial<UrunEtkisi> = {}): UrunEtkisi => ({ ad, oncekiOran: 0.24, sonrakiOran: 0.31, oncekiMarj: 0.76, sonrakiMarj: 0.66, oncekiDurum: "İyi", sonrakiDurum: "Dikkat", kapali: false, ...o });

test("içgörüler: para geçen metinler (ciro hafta ve yıl, fiş, ikram, kasa farkı, fire, personel, maliyet, marj), Tuzla ve Marina", () => {
  const tuzla: SubeGirdisi = {
    sube: { id: "tuzla", name: "Tuzla", openedOn: null },
    today: ICGORU_GUNU,
    switchDays: {},
    // Ciro düşüşü (%30), geçen yıla göre düşüş, fiş sayısı azaldı, ikram %4
    rows: haftalar("tuzla", 9_190.55, 13_129.35, 12_000.4, 380.25),
    receipts: fisler("tuzla", 60, 100),
    kasaFarklari: gunler("2026-11-18", "2026-11-22").map((date) => ({ date, cashDiff: -123.45 })),
    model: { ay: "2026-11", netCiro: 91_000.5, zayiMaliyeti: 5_432.1, personelOrani: 0.47, urunler: [urunEtkisi("Latte Medium"), urunEtkisi("Americano Small", { sonrakiOran: 0.29, sonrakiMarj: 0.7 })] },
  };
  const marina: SubeGirdisi = {
    sube: { id: "marina", name: "Marina", openedOn: null },
    today: ICGORU_GUNU,
    switchDays: {},
    // Ciro artışı, ortalama fiş düştü
    rows: haftalar("marina", 4_400, 3_000, 2_500.75, null),
    receipts: fisler("marina", 80, 40),
    kasaFarklari: gunler("2026-11-20", "2026-11-22").map((date) => ({ date, cashDiff: -40 })),
    model: { ay: "2026-11", netCiro: 30_000, zayiMaliyeti: 2_400, personelOrani: 0.3, urunler: [urunEtkisi("Mocha Large", { sonrakiDurum: "Düşük kâr", sonrakiMarj: 0.58 })] },
  };
  const t = subeIcgoruleri(tuzla, true, ANA_PARA_BICIMI);
  const m = subeIcgoruleri(marina, true, ANA_PARA_BICIMI);
  altin("icgoru-metinleri", {
    tuzla: subeIcgoruleri(tuzla, false, ANA_PARA_BICIMI),
    marina: subeIcgoruleri(marina, false, ANA_PARA_BICIMI),
    tumu: icgoruSirala(icgoruBirlestir([t, m])),
  });
});

// ------------------------------------------------------------------ 3. Haftalık özetin para metinleri (src/lib/weekly/items.ts ve şablonu)

test("haftalık özet: para geçen maddeler (zam, nakit, kasa, kasa cirosu, komisyon, kasadaki eski fiyat, zayi, stok) ve e-postası", () => {
  const week = weekInfo("2026-11-30");
  const gecen = gunler(week.lastFrom, week.lastTo);
  const tuzla = { id: "tuzla", name: "Tuzla" };
  const marina = { id: "marina", name: "Marina" };
  const items = [
    zamItem({
      basisMonth: "2026-10",
      actionable: 3,
      title: "Hammadde zammı: 3 ürünün fiyatına bakın",
      products: [
        { productId: 1, name: "Latte", monthly: 4_812.4, drivers: [{ ingredientId: 7, name: "Süt", monthly: 4_100.25 }, { ingredientId: 9, name: "Espresso çekirdeği", monthly: 712.15 }] },
        { productId: 2, name: "Latte", monthly: 1_200.6, drivers: [{ ingredientId: 7, name: "Süt", monthly: 1_200.6 }] },
        { productId: 3, name: "Mocha", monthly: 640, drivers: [{ ingredientId: 11, name: "Çikolata sosu", monthly: 640 }] },
      ],
    }),
    cashItem({ today: week.day, opening: { staleDays: 5 }, firstNegative: { date: addDays(week.day, 3), balance: -12_406.7, top: [{ title: "Maaşlar (Kasım, tahmini)", amount: 91_000.4 }, { title: "Kira", amount: 25_000 }] } }),
    kasaItem({
      week,
      reports: [
        ...gecen.map((date, i) => ({ date, zTotal: 9_000 + i, revenue: 8_800 + i, cashDiff: i % 2 ? -234.56 : 0, branch: tuzla })),
        ...gecen.map((date) => ({ date, zTotal: 4_000, cashDiff: date === week.lastTo ? -120.4 : 0, branch: marina })),
      ],
      carryMismatch: 1,
      lateEdits: 2,
      photoDiffs: 1,
    }),
    ...commissionItems([
      { alertKey: "gecikti:pluxee:2026-10", kind: "gecikti", label: "Pluxee", month: "2026-10", href: "/panel/komisyonlar", tl: 3_456.78, due: "2026-11-20", rate: null, lineText: null },
      { alertKey: "oran:multinet:2026-10", kind: "oran", label: "Multinet", month: "2026-10", href: "/panel/komisyonlar", tl: 812.3, due: null, rate: 0.085, lineText: null },
      { alertKey: "yasak:edenred:2026-10", kind: "yasak", label: "Edenred", month: "2026-10", href: "/panel/komisyonlar", tl: 150, due: null, rate: null, lineText: "“POS Cihaz Kira Bedeli” 150 ₺" },
    ]),
    posPriceItem({ today: week.day, kdv: 0.1, rows: [{ label: "Latte M", price: 145, posPrice: 130, since: "2026-11-20", perMonth: 600 }, { label: "Mocha L", price: 175.5, posPrice: 165, since: "2026-11-25", perMonth: 120 }] }),
    wasteItem({ week, entries: [...gecen.slice(0, 3).map((date) => ({ date, name: "Latte", cost: 412.35 })), { date: addDays(week.lastFrom, -7), name: "Mocha", cost: 90.5 }] }),
    stockItem({ month: "2026-10", comparable: true, unexplained: 6_234.5, top: { name: "Süt", amount: 3_100.25 } }),
    karaokeItem({ ready: true, overall: 0.4, block: { key: "1-3:14-17", where: "Salı–Perşembe 14–17", ratio: 0.12 } }),
  ].filter((x) => x !== null);
  const satirlar = [...gecen, ...gunler(addDays(week.lastFrom, -28), addDays(week.lastFrom, -1))];
  const line = salesLine({
    week,
    rows: [...satirlar.map((d) => satir("tuzla", d, d >= week.lastFrom ? 9_876.5 : 8_765.4, 120)), ...satirlar.map((d) => satir("marina", d, 4_321))],
    branches: [
      { id: "tuzla", name: "Tuzla", openedOn: null },
      { id: "marina", name: "Marina", openedOn: null },
    ],
    switchDays: {},
  });
  const summary: WeeklySummary = { week, items, lines: line ? [line] : [], failed: [] };
  altin("haftalik-maddeler", { maddeler: items, satir: line, eposta: renderWeekly(summary, { today: week.day }) });
});
