// Kasa raporunda mobil para (M-Pesa; P8a-3, docs/KASA-RAPORU.md › Mobil para): Kenya şubesinde Diğer'in içindeki
// M-Pesa payı ayrı alan. Toplamlara ayrıca girmez; rapor, e-posta ve ekran "Mobil para" satırını ve Diğer'i (Diğer −
// mobil) ayrı yazar. Boş ya da 0 iken her çıktı bugünkü gibi (Tuzla, Marina ve "Tümü" bayt bayt aynı). Form ve sunucu
// aynı kuralla: 0 ≤ mobil ≤ Diğer, KES'te küsurat yok, özelliği kapalı şubede alan yok. Veritabanı yolu
// tests/kasa-mobil-para-db.test.ts. Çalıştırma: npx tsx --test tests/kasa-mobil-para.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { mobilParaAcik } from "../src/lib/branch-features";
import {
  cashEmailSections,
  cashReportText,
  CHANGE_LABELS,
  computeCash,
  MOBILE_MONEY_LABEL,
  MOBILE_MONEY_TEXT,
  mobileMoneyError,
  mobileMoneyOf,
  paymentLines,
  revisionChanges,
  revisionDataOf,
  whatsappText,
  type CashReportFields,
} from "../src/lib/cash-report";
import { mergeProposal, proposalChanges, proposalSummary } from "../src/lib/cash-requests";
import { paraBicimi } from "../src/lib/format";
import { ANA_PARA_BICIMI, kesirAsar } from "../src/lib/para";
import { renderCashReport } from "../src/server/notify/cash-report-template";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const KES = paraBicimi("KES");
const NBSP = "\u00a0";

/** Nairobi'nin günü: Diğer 30.000 KES, içinde 25.000 KES M-Pesa */
const KENYA: CashReportFields = {
  date: "2026-12-14",
  zNo: "0042",
  receipts: 31,
  zTotal: 82_600,
  cash: 12_600,
  card: 40_000,
  mealCard: 0,
  online: 0,
  other: 30_000,
  mobileMoney: 25_000,
  openingCash: 5_000,
  cashIn: 0,
  cashOut: 1_250,
  cashOutNote: "süt",
  countedCash: 16_350,
  handedOver: 10_000,
  bankPos: 40_000,
  offRevenue: null,
  discounts: null,
  note: null,
};

/** Türkiye raporu (anahtar yok: bugünkü form ve kayıt) */
const { mobileMoney: _m, ...TUZLA } = { ...KENYA, mobileMoney: undefined };
void _m;

const meta = (para = KES) => ({ by: "Wanjiru", revision: 1, submittedAt: new Date("2026-12-14T18:30:00Z"), para, branch: { id: "nairobi", name: "Nairobi" } });

test("satırlar: mobil para varsa Diğer'den önce ayrı satır, Diğer onu düşülmüş; toplamlar değişmez", () => {
  assert.deepEqual(paymentLines(KENYA), [
    { label: "Nakit", amount: 12_600 },
    { label: "Kredi / banka kartı", amount: 40_000 },
    { label: MOBILE_MONEY_LABEL, amount: 25_000 },
    { label: "Diğer", amount: 5_000 },
  ]);
  // Diğer'in tamamı M-Pesa: Diğer satırı yok (0 olan ödeme türü yazılmaz)
  assert.deepEqual(paymentLines({ ...KENYA, mobileMoney: 30_000 }).slice(2), [{ label: MOBILE_MONEY_LABEL, amount: 30_000 }]);
  // Toplamlar mobil paradan bağımsız (Diğer'in içinde): computeCash aynı
  const bos: CashReportFields = { ...KENYA, mobileMoney: null };
  assert.deepEqual(computeCash(KENYA), computeCash(bos));
  assert.deepEqual(computeCash(KENYA), computeCash(TUZLA as CashReportFields));
});

test("satırlar: mobil para boş, 0 ya da anahtarsız iken bugünkü gibi", () => {
  const bugun = paymentLines(TUZLA as CashReportFields);
  assert.deepEqual(bugun.map((l) => l.label), ["Nakit", "Kredi / banka kartı", "Diğer"]);
  assert.equal(bugun[2].amount, 30_000);
  for (const mobileMoney of [null, 0, undefined]) assert.deepEqual(paymentLines({ ...KENYA, mobileMoney }), bugun, String(mobileMoney));
  // Bozuk eksi değer satır açmaz (sunucu zaten reddeder)
  assert.deepEqual(paymentLines({ ...KENYA, mobileMoney: -5 }), bugun);
});

test("satırlar: kayıtlı mobil para Diğer'i aşarsa Diğer kadar gösterilir, Diğer eksiye düşmez", () => {
  // Yazım kuralı engeller; Diğer'i sonradan düşüren bir yol kalırsa (P12'de otomatik güncelleme) gösterim yine tutarlı
  assert.deepEqual(paymentLines({ ...KENYA, other: 20_000, mobileMoney: 25_000 }).slice(2), [{ label: MOBILE_MONEY_LABEL, amount: 20_000 }]);
  assert.deepEqual(paymentLines({ ...KENYA, other: 0, mobileMoney: 25_000 }), paymentLines({ ...KENYA, other: 0, mobileMoney: null }));
  for (const l of paymentLines({ ...KENYA, other: 20_000, mobileMoney: 25_000 })) assert.ok(l.amount >= 0, `${l.label} eksi`);
});

test("e-posta: KES raporunda Mobil para satırı ve Diğer'in kalanı; tam şilin, ₺ yok", () => {
  const m = renderCashReport(KENYA, meta());
  assert.ok(m.text.includes(`• Mobil para: 25.000${NBSP}KES\n• Diğer: 5.000${NBSP}KES`), "metin: Mobil para ve Diğer'in kalanı");
  // HTML: satır adı ve tutarı ayrı hücrelerde, Mobil para Diğer'den önce
  const html = m.html.slice(m.html.indexOf(">Mobil para</td>"));
  assert.ok(html.indexOf(`25.000${NBSP}KES`) >= 0 && html.indexOf(`25.000${NBSP}KES`) < html.indexOf(">Diğer</td>"), "html: Mobil para satırı");
  const diger = html.slice(html.indexOf(">Diğer</td>") + ">Diğer</td>".length);
  assert.match(diger.slice(0, diger.indexOf("</td>")), new RegExp(`>5\\.000${NBSP}KES$`), "html: Diğer'in kalanı");
  for (const t of [m.text, m.html]) assert.doesNotMatch(t, /₺|\bTL\b/);
  assert.ok(m.text.indexOf("Mobil para:") < m.text.indexOf("Diğer:"), "Mobil para Diğer'den önce");
  // Bölümler (e-postanın HTML'i bunlardan): Z bölümünde iki satır
  const z = cashEmailSections(KENYA, meta()).find((s) => s.key === "z");
  assert.ok(z?.lines.includes(`• Mobil para: 25.000${NBSP}KES`));
  assert.ok(z?.lines.includes(`• Diğer: 5.000${NBSP}KES`));
  // Konu ve kasa farkı mobil paradan bağımsız
  assert.equal(m.subject, renderCashReport({ ...KENYA, mobileMoney: null }, meta()).subject);
});

test("metin ve e-posta: mobil para boş ya da 0 iken bayt bayt bugünkü gibi (KES ve Türk lirası)", () => {
  for (const para of [KES, ANA_PARA_BICIMI]) {
    const bugun = renderCashReport(TUZLA as CashReportFields, meta(para));
    for (const mobileMoney of [null, 0]) {
      assert.deepEqual(renderCashReport({ ...KENYA, mobileMoney }, meta(para)), bugun);
      assert.equal(cashReportText({ ...KENYA, mobileMoney }, { by: "Ayşe", para }, "admin"), cashReportText(TUZLA as CashReportFields, { by: "Ayşe", para }, "admin"));
      assert.equal(whatsappText({ ...KENYA, mobileMoney }, { by: "Ayşe", para }), whatsappText(TUZLA as CashReportFields, { by: "Ayşe", para }));
    }
  }
  // Yöneticinin metni (cashReportText) mobil parayla iki satır
  const t = cashReportText(KENYA, { by: "Wanjiru", para: KES }, "admin");
  assert.ok(t.includes(`• Mobil para: 25.000${NBSP}KES\n• Diğer: 5.000${NBSP}KES`));
});

test("kural: 0 ≤ mobil ≤ Diğer; boş ve 0 her zaman geçer", () => {
  assert.equal(mobileMoneyError({ other: 30_000, mobileMoney: 30_001 }), MOBILE_MONEY_TEXT.over);
  assert.equal(mobileMoneyError({ other: 0, mobileMoney: 1 }), MOBILE_MONEY_TEXT.over);
  assert.equal(mobileMoneyError({ other: 30_000, mobileMoney: 30_000 }), null);
  assert.equal(mobileMoneyError({ other: 30_000, mobileMoney: 25_000 }), null);
  assert.equal(mobileMoneyError({ other: 0, mobileMoney: 0 }), null);
  assert.equal(mobileMoneyError({ other: 0, mobileMoney: null }), null);
  assert.equal(mobileMoneyError({ other: 0 }), null);
  // Eksi değer mobil para sayılmaz (form "Geçerli bir tutar yazın" der, sunucunun şeması "Tutar eksi olamaz")
  assert.equal(mobileMoneyOf({ mobileMoney: -100 }), 0);
  assert.match(MOBILE_MONEY_TEXT.over, /Diğer'den büyük olamaz/);
  assert.match(MOBILE_MONEY_TEXT.off, /mobil para \(M-Pesa\) kullanılmıyor/);
  for (const t of Object.values(MOBILE_MONEY_TEXT)) assert.doesNotMatch(t, /₺|\bTL\b/);
  // KES küsuratsız: alan KES'in tutar alanlarındandır (form ve sunucu kesirAsar)
  assert.equal(kesirAsar(25_000.5, KES), true);
  assert.equal(kesirAsar(25_000, KES), false);
});

test("değişiklik geçmişi: Mobil para satırı; Türkiye kopyası bugünkü anahtarlarla", () => {
  assert.equal(CHANGE_LABELS.mobileMoney, "Mobil para");
  const ek = { cashDiff: 0, countedByName: null };
  const once = revisionDataOf({ ...KENYA, mobileMoney: 20_000, ...ek });
  const sonra = revisionDataOf({ ...KENYA, ...ek });
  const c = revisionChanges(once, sonra, KES);
  assert.deepEqual(
    c.map((x) => [x.label, x.from, x.to, x.sensitive]),
    [["Mobil para", `20.000${NBSP}KES`, `25.000${NBSP}KES`, false]],
  );
  // Eklenmesi ve silinmesi "—" ile; 0 boş sayılır
  assert.deepEqual(revisionChanges(revisionDataOf({ ...KENYA, mobileMoney: null, ...ek }), sonra, KES).map((x) => [x.from, x.to]), [["—", `25.000${NBSP}KES`]]);
  assert.deepEqual(revisionChanges(revisionDataOf({ ...KENYA, mobileMoney: 0, ...ek }), revisionDataOf({ ...KENYA, mobileMoney: null, ...ek }), KES), []);
  // Türkiye raporunun kopyası anahtarı taşımaz; anahtarsız eski kopyayla karşılaştırma değişiklik saymaz
  const tr = revisionDataOf({ ...(TUZLA as CashReportFields), ...ek });
  assert.equal("mobileMoney" in tr, false);
  assert.equal("mobileMoney" in revisionDataOf({ ...KENYA, mobileMoney: 0, ...ek }), false);
  assert.deepEqual(revisionChanges(tr, revisionDataOf({ ...KENYA, mobileMoney: null, ...ek }), ANA_PARA_BICIMI), []);
});

test("özellik: mobil para yalnız Kenya'nın ev ve yaşam şubesinde `mobilpara` açıkken; Türkiye'de veride kalmış seçim sayılmaz", () => {
  const ke = { id: "nairobi", kind: "fiziksel" as const, active: true, businessType: "perakende", sector: "ev_yasam", country: "KE", currency: "KES" };
  assert.equal(mobilParaAcik({ ...ke, features: ["mobilpara"] }), true);
  assert.equal(mobilParaAcik({ ...ke, features: [] }), false);
  assert.equal(mobilParaAcik({ ...ke, sector: null, features: ["mobilpara"] }), false, "sektörsüz perakende katalogda yok");
  assert.equal(mobilParaAcik({ ...ke, country: "TR", currency: "TRY", features: ["mobilpara"] }), false, "Türkiye'nin ev ve yaşam şubesi");
  assert.equal(mobilParaAcik({ id: "tuzla", kind: "fiziksel", active: true, features: ["mobilpara", "yemekkarti"] }), false, "kafe");
  assert.equal(mobilParaAcik({ id: "tuzla", kind: "fiziksel", active: true, features: null }), false);
});

test("form: alan yalnız mobilPara ile; anahtar kapalıyken gitmez, kural sunucuyla aynı metin; KES küsuratı tutar alanı kuralıyla", () => {
  const form = yalinKaynak("src/app/panel/kasa/cash-form.tsx");
  assert.match(form, /\{mobilPara \? field\("mobileMoney", "Mobil para \(M-Pesa\)", \{ placeholder: "Diğer'in içindeki pay \(isteğe bağlı\)" \}\) : null\}/);
  assert.match(form, /\.filter\(\(k\) => mobile \|\| k !== "mobileMoney"\)/);
  assert.match(form, /\.\.\.\(mobile \? \{ mobileMoney: a\.mobileMoney \?\? null \} : \{\}\)/);
  assert.match(form, /const mobileError = mobile \? mobileMoneyError\(fields\) : null;/);
  assert.match(form, /readValues\(values, date, para, mobilPara\)/);
  // Eksi tutar ve KES küsuratı her tutar alanında olduğu gibi (amount): mobil para da LABELS'ta
  assert.match(form, /if \(n === null \|\| n < 0\) \{/);
  assert.match(form, /if \(kesirAsar\(n, para\)\) \{/);
  assert.match(form, /mobileMoney: "Mobil para",/);
  // Sayfa alanı şubenin özelliğinden açar
  const sayfa = readFileSync("src/app/panel/kasa/page.tsx", "utf8");
  assert.match(sayfa, /mobilPara: own \? mobilParaAcik\(own\) : false,/);
  assert.equal([...sayfa.matchAll(/mobilPara=\{view\.mobilPara === true\}/g)].length, 2, "günün formu ve personelin geç raporu");
  assert.match(readFileSync("src/app/panel/kasa/late-report.tsx", "utf8"), /mobilPara=\{mobilPara\}/);
  // Onaylar'ın "Düzeltip onayla"sı isteğin şubesinin alanlarıyla
  assert.match(readFileSync("src/app/panel/onaylar/kasa-cards.tsx", "utf8"), /odemeler=\{card\.odemeler\}\n\s*mobilPara=\{card\.mobilPara\}/);
  // Sunucu: KES küsuratı, kapalı özellik ve Diğer kuralı tek yazım yolunda
  const store = readFileSync("src/server/cash/report-store.ts", "utf8");
  assert.match(store, /const KASA_TUTARLARI = \[[^\]]*"other", "mobileMoney",/);
  assert.match(store, /withMobileOf\(withOkcOf\(data, prev\), prev, await mobilParaSubede\(o\.branchId\)\)/);
  assert.match(store, /withMobileOf\(withOkcOf\(data, prev\), prev, await mobilParaSubede\(branchId\)\)/);
  // Yeni kodda sabit para işareti yok
  for (const t of [form.slice(form.indexOf('field("mobileMoney"'), form.indexOf('field("offRevenue"')), store.slice(store.indexOf("export function withMobileOf"), store.indexOf("/**\n * Günün kilidi"))]) {
    assert.doesNotMatch(t, /₺|\bTL\b|ANA_PARA_BICIMI/);
  }
});

test("öneri: mobil para değiştiyse uygulanır, önerilmediyse ya da aynıysa raporun şimdiki değeri kalır; hiç yoksa anahtar da yok", () => {
  // Kopyada anahtar yalnız mobil para varken (revisionDataOf)
  const kopya = (mobileMoney?: number) => ({ ...TUZLA, ...(mobileMoney === undefined ? {} : { mobileMoney }), cashDiff: 0, countedByName: "Ayşe" });
  const { date: _d, ...temel } = TUZLA;
  void _d;
  const oneri = (o: { mobileMoney?: number | null } = {}) => ({ ...temel, ...o, countedBy: 2, countedByName: "Ayşe" });
  const birlesen = (simdi: number | undefined, taban: number | undefined, o: { mobileMoney?: number | null }) =>
    mergeProposal({ data: kopya(simdi), countedBy: 2 }, { data: kopya(taban), countedBy: 2 }, oneri(o)).fields;
  assert.equal(birlesen(200, 200, { mobileMoney: 150 }).mobileMoney, 150);
  assert.equal(birlesen(180, 200, { mobileMoney: 200 }).mobileMoney, 180, "önerilmeyen alanın arada düzeltilen değeri korunur");
  assert.equal(birlesen(200, 200, {}).mobileMoney, 200, "alanı göndermeyen sayfa");
  assert.equal(birlesen(200, 200, { mobileMoney: null }).mobileMoney, null, "boşaltmak da öneridir");
  assert.equal("mobileMoney" in birlesen(undefined, undefined, {}), false, "Türkiye raporu");
  const adlar = (o: { mobileMoney?: number | null }) => proposalChanges(kopya(200), oneri(o), KES).map((c) => c.key);
  assert.deepEqual(adlar({ mobileMoney: 150 }), ["mobileMoney"]);
  assert.deepEqual(adlar({}), [], "gönderilmeyen alan değişiklik sayılmaz");
  assert.deepEqual(proposalSummary(kopya(200), oneri(), KES).lines, []);
});
