// Kasa raporu, sade (sahibin kararı, 4 Kasım 2026): rapor numarası ve yöneticinin penceresindeki tek "Kontrol" listesi
// (src/lib/cash-report.ts reportNo, src/lib/cash-report-checks.ts reportChecks, src/app/panel/kasa/report-sheet.tsx)

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { reportNo, reportSubject, whatsappText, type CashReportFields } from "../src/lib/cash-report";
import { reportChecks } from "../src/lib/cash-report-checks";
import { renderCashReport } from "../src/server/notify/cash-report-template";
import { gizliOdemeler, odemeAlanlari, onlineEtiketi, zKatiOzeti } from "../src/lib/kasa-alanlari";
import { STAFF_EMAIL_ERROR } from "../src/lib/staff-errors";
import { ANA_PARA_BICIMI } from "../src/lib/para";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const root = join(__dirname, "..");
const read = (p: string) => yalinKaynak(p);
const plain = (s: string) => s.replace(/ /g, " ");

const day: CashReportFields = {
  date: "2026-11-03",
  zNo: "0312",
  receipts: 214,
  zTotal: 28_450.5,
  cash: 8_210,
  card: 16_120.5,
  mealCard: 2_400,
  online: 1_100,
  other: 620,
  openingCash: 400,
  cashIn: 0,
  cashOut: 870,
  cashOutNote: null,
  countedCash: 7_746.25,
  handedOver: 0,
  bankPos: 16_120.5,
  offRevenue: 145,
  note: null,
};

test("rapor numarası: iş gününden KR-YYYYAAGG; e-posta konusu ve WhatsApp başlığında", () => {
  assert.equal(reportNo("2026-11-03"), "KR-20261103");
  assert.equal(reportNo("2027-01-09"), "KR-20270109");
  assert.match(plain(reportSubject(day, ANA_PARA_BICIMI)), /^Kasa raporu KR-20261103 · 3 Kasım Salı · 6,25 ₺ fazla$/);
  assert.match(whatsappText(day, { by: "Başak", para: ANA_PARA_BICIMI }), /^\*L'Affogato · Gün sonu kasa raporu KR-20261103\*\n3 Kasım Salı · Başak/);
  // Panel: pencere başlığı, liste satırı, gün görünümünün kayıtlı rapor kartı ve Panelde yazılan rapor bölümü
  assert.ok(read("src/app/panel/kasa/cash-history.tsx").includes("title={open ? `Kasa raporu · ${reportNo(open.date)}` : \"\"}"));
  assert.ok(read("src/app/panel/kasa/cash-history.tsx").includes('<span className="tabular">{reportNo(report.date)}</span> · {whoOf(report)}'));
  assert.ok(read("src/app/panel/kasa/cash-form.tsx").includes("title={`Kasa raporu · ${reportNo(date)}`}"));
  assert.ok(read("src/app/panel/kasa/ladmin-report.tsx").includes("Kasa raporu ${reportNo(report.date)}"));
  assert.match(plain(renderCashReport(day, { by: "Başak", revision: 1, submittedAt: new Date("2026-11-03T20:00:00Z"), para: ANA_PARA_BICIMI }).html), /Gün sonu kasa raporu · KR-20261103</);
});

test("kontrol listesi: sorunsuz raporda boş; her uyarı tek satır, e-posta hatası önce ve kırmızı", () => {
  assert.deepEqual(reportChecks({ report: day }, ANA_PARA_BICIMI), []);
  const checks = reportChecks({
    report: { ...day, card: 16_000, bankPos: 16_150.5 },
    carry: { date: "2026-11-03", prevDate: "2026-11-02", carry: 6_950, opening: 400, diff: -6_550, gapDays: 0 },
    emailError: "adres geçersiz",
  }, ANA_PARA_BICIMI);
  assert.deepEqual(
    checks.map((c) => [c.key, c.tone, plain(c.text)]),
    [
      ["email", "bad", "E-posta gitmedi: adres geçersiz"],
      ["payments", "warn", "Ödeme türleri toplamı 28.330 ₺: Z toplamından 120,50 ₺ az"],
      ["carry", "warn", "Açılış 400 ₺, 2 Kasım devri 6.950 ₺: 6.550 ₺ az"],
      ["card", "warn", "Banka POS eski kasa kartından 150,50 ₺ fazla"],
    ],
  );
  // Müdürün ve muhasebecinin penceresi: sabit metin zaten tam cümle, "E-posta gitmedi:" iki kez yazılmaz (bulgu 9)
  assert.deepEqual(
    reportChecks({ report: day, emailError: STAFF_EMAIL_ERROR }, ANA_PARA_BICIMI).map((c) => [c.key, c.tone, c.text]),
    [["email", "bad", STAFF_EMAIL_ERROR]],
  );
});

test("pencere sade: üç rakam, tek Kontrol, döküm, kapalı Ayrıntılar; satır içi uyarı ve ayrı uyarı kutuları yok", () => {
  const sheet = read("src/app/panel/kasa/report-sheet.tsx");
  for (const t of ['label="Toplam satış"', 'label="Sayılan nakit"', 'label="Kasa"', "Kontrol edilecek ${checks.length} konu", "Kontroller tamam", "Ayrıntılar"]) assert.ok(sheet.includes(t), t);
  const history = read("src/app/panel/kasa/cash-history.tsx");
  assert.ok(history.includes("<ReportSheet"));
  // MK4-b1: "Eski kasa kaydından farklı" uyarısı ve rozeti kalktı
  assert.ok(!history.includes("modposDiffs"), "farklı yazılan alan uyarısı için prop yok");
  assert.doesNotMatch(history, /Eski kasa kaydından farklı|ModPOS API/);
  for (const t of ["<ModposDiffList", "<AsilposDiffList", "<CashBreakdown", "<DiffHeadline"]) assert.ok(!history.includes(t), `pencerede yok: ${t}`);
});

test("ülkeye bağlı alanlar: yurt dışı şubesinde yemek kartı ve platform adı yok; Türkiye'de aynı (ayrıntısı tests/kasa-alanlari.test.ts)", () => {
  const sube = (country: string, businessType: string) => ({ id: "ornek", kind: "fiziksel" as const, active: true, features: [], country, businessType });
  const ke = odemeAlanlari(sube("KE", "perakende"));
  assert.deepEqual(gizliOdemeler(ke, []), ["mealCard", "online", "okcMealCard"]);
  assert.doesNotMatch(zKatiOzeti(gizliOdemeler(ke, []), true), /yemek|online/);
  const tr = odemeAlanlari(sube("TR", "kafe"));
  assert.deepEqual(gizliOdemeler(tr, []), []);
  assert.equal(onlineEtiketi(tr), "Online (Yemeksepeti, Getir…)");
  assert.equal(zKatiOzeti([], false), "yemek kartı, online, indirim, fiş sayısı");
});
