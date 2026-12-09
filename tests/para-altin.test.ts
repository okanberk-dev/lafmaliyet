// Para altın testleri, saf kısım (plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1 P1): para birimi ayrımından
// (P2–P12) ÖNCE Türkiye şubelerinin bugünkü çıktısı bayt bayt donar. Sonraki PR'lar bu dosyayı ve
// tests/fixtures/para-altin/ altındaki beklenenleri DEĞİŞTİRMEDEN geçmek zorundadır. Veritabanı isteyen çıktılar
// tests/para-altin-db.test.ts'te; çalışma kitabının tam dökümü tests/export-workbook.test.ts'te.
//
// Burada: gün sonu e-postaları (elle girilmiş günün kasa raporu e-postası ve AsilPOS gün sonu e-postası, Tuzla ve Marina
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
