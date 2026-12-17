// Sabah ve haftalık özetin Türkiye e-postaları bayt bayt aynı (PN09; docs/PARA-BICIMI.md › PN09). Özetler yabancı para
// birimli şube için şubenin parasıyla kurulurken Türk lirası e-postalarının konusu, HTML'i ve düz metni değişmemeli. Aşağıdaki
// SHA-256 değerleri PN09'dan ÖNCEKİ kodla (taban f06e0067) aynı girdilerden alındı ve sabitlendi; şablon ya da madde
// kurucusu Türk lirasında tek bayt değiştirirse test düşer. Girdiler bütün bölümleri doldurur: üç aşamalı ödemeler, yeni
// faturalar, kontrol bekleyen, kasadan faturalı alım, fiyat onayı, eşitleme hatası, zam, sistem uyarısı, dört ek kutu;
// firmaya giden e-posta ve Tuzla'ya bağlı alıcının e-postası; haftalık özetin kasa maddesi (eksik, şube şube, fazla ve
// bütünlük işaretleri), kasa cirosu satırı ve e-postası. Veritabanındaki karşılığı para altınlarıdır (tests/para-altin-db,
// para-altin-kenya-verili-db, para-altin-kenya-verisiz-db: sabah-ozeti-gonderim, sabah-ozeti-gruplar, haftalik-ozet).
//
// Çalıştırma: npx tsx --test tests/ozet-turkiye-ayni.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { ANA_PARA_BICIMI } from "../src/lib/para";

import type { TillRow } from "../src/lib/cash-month";
import type { UpcomingItem } from "../src/lib/reminders";
import { weekInfo, type WeeklySummary } from "../src/lib/weekly/core";
import { kasaItem, kasaItemPara, salesLine, salesLinePara } from "../src/lib/weekly/items";
import { APP_URL, renderDigest, type DigestBox, type DigestExtras, type DigestInvoices, type DigestPrices } from "../src/server/notify/digest-template";
import { renderWeekly } from "../src/server/notify/weekly-template";

// Bağlantılar APP_URL'yi taşır: değerler varsayılan adresle alındı (ortamda APP_URL verilmişse karşılaştırma anlamsız)
test("APP_URL varsayılan", () => assert.equal(APP_URL, "https://ladmin.laffogato.net", "APP_URL ortam değişkeni olmadan koşun"));

const sha = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

const BUGUN = "2026-11-30";
const kalem = (id: number, title: string, amount: number | null, daysLeft: number, status: UpcomingItem["status"]): UpcomingItem => ({
  ref: `reminder:${id}`,
  source: "reminder",
  sourceId: id,
  kind: "odeme",
  title,
  detail: id === 2 ? "Kira · Tuzla" : null,
  amount,
  dueDate: `2026-12-${String(Math.max(1, daysLeft + 1)).padStart(2, "0")}`,
  daysLeft,
  status,
  remindDaysBefore: 3,
  repeat: "monthly",
});
const SATIRLAR = [
  { item: kalem(1, "Elektrik", 1234.56, -2, "overdue"), stage: "overdue" as const },
  { item: kalem(2, "Kira", 25000, 0, "today"), stage: "due" as const },
  { item: kalem(3, "İnternet", null, 3, "soon"), stage: "before" as const },
  { item: kalem(4, "Su", 410.4, 2, "soon"), stage: "before" as const },
];
const FATURALAR: DigestInvoices = {
  items: [
    { supplier: "Süt A.Ş.", date: "2026-11-29", payable: 4820.5, category: "Mal alışı", needsReview: true, unpaid: true, dueDate: "2026-12-10" },
    { supplier: "Kahve Ltd.", date: "2026-11-28", payable: 12000, category: "Mal alışı", needsReview: false },
  ],
  reviewCount: 3,
  stockOnlyCount: 1,
  cashOuts: { count: 2, summary: "Migros 2.400 ₺ ve 1 alım daha", duplicates: 1 },
  syncError: "Paraşüt yanıt vermedi",
  priceHolds: { count: 2, fresh: 1, items: [{ name: "Süt", pct: 0.52 }, { name: "Şeker", pct: null }] },
};
const ZAM: DigestPrices = {
  changes: [
    { name: "Süt", unit: "ml", before: 0.042, after: 0.051, pct: 0.21, monthly: 4800 },
    { name: "Kahve", unit: "gr", before: 0.9, after: 1.1, pct: 0.22, monthly: 0.4 },
    { name: "Bardak", unit: "adet", before: 2.5, after: 3, pct: 0.2 },
  ],
  products: [{ name: "Latte", size: "M", price: 120, suggestedPrice: 135, basis: "target", ratioBefore: 0.28, ratioAfter: 0.33 }],
  productCount: 1,
  monthlyTotal: 4800.4,
  basisMonth: "2026-10",
};
const kutu = (title: string, href: string, subjectPart: string | null): DigestBox => ({
  title,
  lines: [{ strong: "Kalın satır", text: "açıklama" }, { text: "uyarı satırı", tone: "warn" }, { text: "sönük", tone: "muted" }],
  href,
  link: `${title}'te aç`,
  subjectPart,
  headline: null,
});
const KUTULAR: DigestExtras = {
  commission: kutu("Komisyon ve hakediş", "/panel/komisyonlar", "1 hakediş gecikti"),
  kontrol: kutu("Dünkü kontrol listeleri", "/panel/kontrol/gecmis", "dünkü kapanış listesi eksik"),
  approvals: kutu("Onay bekleyenler", "/panel/onaylar", null),
  staffDocs: kutu("Personel belgeleri", "/panel/personel/belgeler", "1 belgenin süresi doldu"),
};
const SISTEM = { items: [{ title: "Dünkü sabah işi çalışmadı", body: "Vercel işi 05:00'te başlamadı." }] };

/** PN09'dan önceki kodun çıktılarının SHA-256'sı (taban f06e0067) */
const BEKLENEN = {
  firmaTam: "0d5c334322707384edec2b78d233bd9e2cc63b6bb59adc807c9d8f7698640b25",
  tuzlaTam: "3839bf5010d70c01eb16bae16bf6b54e7d7c79567c94bd0e1779fa1bde2c7c31",
  yalnizKutu: "3a7fd6f4db6d6a955f1810ee39acd8f372a56d6745c61cad1d883f86419dd05e",
  yalnizZam: "dde07a76e1ed29c4387abda4b7d47300162d824678250d1768406c9a0420be7f",
  haftalik: "bc85f6a96a51ed2e220c5dc622af6b4dd461ef21884eb22070fca8884e7fe0cc",
  kasaMaddesi: "cf32dc6db9f80e15cd45548bdce70d5cae1bd2db491f1f0d8faf7f68c004d132",
  ciroSatiri: "0a4d74b247dd3a51f883bb9a1e0a0144471dcbd0bbfa4c36e7933e414a6194dc",
};

test("sabah özeti: firmaya giden ve Tuzla'ya bağlı alıcının e-postası (bütün bölümler) PN09'dan önceki kodla bayt bayt aynı", () => {
  const firma = renderDigest(SATIRLAR, BUGUN, FATURALAR, ZAM, SISTEM, KUTULAR);
  const tuzla = renderDigest(SATIRLAR, BUGUN, FATURALAR, ZAM, SISTEM, KUTULAR, "Tuzla");
  const yalnizKutu = renderDigest([], BUGUN, null, null, null, { kontrol: KUTULAR.kontrol, staffDocs: KUTULAR.staffDocs }, "Marina");
  const yalnizZam = renderDigest([], BUGUN, null, ZAM, null, null);
  const bulunan = { firmaTam: sha(firma), tuzlaTam: sha(tuzla), yalnizKutu: sha(yalnizKutu), yalnizZam: sha(yalnizZam) };
  assert.deepEqual(bulunan, { firmaTam: BEKLENEN.firmaTam, tuzlaTam: BEKLENEN.tuzlaTam, yalnizKutu: BEKLENEN.yalnizKutu, yalnizZam: BEKLENEN.yalnizZam });
});

const W = weekInfo("2026-11-30");
const rapor = (date: string, cashDiff: number, branch?: { id: string; name: string }) => ({ date, zTotal: 10_000, revenue: 9_500, cashDiff, ...(branch ? { branch } : {}) });
const TUZLA = { id: "tuzla", name: "Tuzla" };
const MARINA = { id: "marina", name: "Marina" };
const kasaGirdisi = {
  week: W,
  reports: [rapor(W.lastFrom, -150.5, TUZLA), rapor(W.lastFrom, -40, MARINA), rapor(W.lastTo, -320, TUZLA), rapor(W.lastTo, 75.25, MARINA)],
  carryMismatch: 1,
  lateEdits: 2,
  photoDiffs: 1,
};
const tillRow = (date: string, branchId: string, zTotal: number): TillRow & { branchId: string } => ({ date, branchId, zTotal, card: zTotal / 2, mealCard: 0, discounts: 0, offRevenue: 0, payments: zTotal });
const ciroGirdisi = () => {
  const rows: (TillRow & { branchId: string })[] = [];
  for (let k = 0; k <= 4; k++) {
    for (let d = 0; d < 7; d++) {
      const date = new Date(Date.parse(`${W.lastFrom}T12:00:00Z`) - (k * 7 - d) * 86_400_000).toISOString().slice(0, 10);
      rows.push(tillRow(date, "tuzla", 10_000 + k * 500 + d * 10.5), tillRow(date, "marina", 7_000 + d));
    }
  }
  return { week: W, rows, branches: [{ id: "tuzla", name: "Tuzla", openedOn: null }, { id: "marina", name: "Marina", openedOn: null }], switchDays: {} };
};

test("haftalık özet: kasa maddesi, kasa cirosu satırı ve e-posta PN09'dan önceki kodla bayt bayt aynı", () => {
  const kasa = kasaItem(kasaGirdisi);
  const ciro = salesLine(ciroGirdisi());
  assert.ok(kasa && ciro, "madde ve satır var");
  // Biçimi açıkça alan sürüm (yabancı kasanın özetinin kullandığı) ana para biçimiyle aynı çıktıyı verir
  assert.deepEqual(kasaItemPara({ ...kasaGirdisi, para: ANA_PARA_BICIMI }), kasa);
  assert.equal(salesLinePara({ ...ciroGirdisi(), para: ANA_PARA_BICIMI }), ciro);
  const ozet: WeeklySummary = { week: W, items: [kasa], lines: [ciro], failed: ["zam"] };
  const eposta = renderWeekly(ozet, { today: W.day });
  assert.deepEqual(
    { haftalik: sha(eposta), kasaMaddesi: sha(kasa), ciroSatiri: sha(ciro) },
    { haftalik: BEKLENEN.haftalik, kasaMaddesi: BEKLENEN.kasaMaddesi, ciroSatiri: BEKLENEN.ciroSatiri },
  );
});
