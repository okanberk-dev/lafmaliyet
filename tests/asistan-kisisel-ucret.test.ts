// Asistanın (ElevenLabs ajanı) "kişisel ücret" kuralı (src/lib/kisisel-ucret.ts; docs/ASISTAN-SES.md › Kişisel ücret).
// Sahibin kararı (EL1 planı §12 karar 3 ve 6): maaş ve kişisel ücret ElevenLabs'e ve LLM'ine hiç gitmez. Bağımsız güvenlik
// doğrulamasının örneklerinin hepsi asistan kanalında maskeli; aynı girdiler Claude bağlantısı (MCP) ve panel asistanı
// yolunda (kural verilmeden) önceki gibi aynen: ekrandaki tür ve ikon kuralı (reminderCategory) değişmedi. Saf; veritabanı
// ve ağ yok. Çalıştırma: npx tsx --test tests/asistan-kisisel-ucret.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { buildCashPlan, planNotes, type CashPlanInput } from "../src/lib/cash-plan";
import { createModel, isPartTime } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import {
  adParcalari,
  hatirlaticiBasligi,
  KISISEL_HATIRLATICI,
  kisiselUcretKalemi,
  kisiselUcretKurali,
  NAKIT_MAAS_NOTU,
  NAKIT_SGK_NOTU,
  nakitNotlariMaskele,
  PERSONEL_ODEMESI,
  personelOdemesiMaskele,
  TEK_PERSONEL_NOTU,
  tekPersonelMaskele,
} from "../src/lib/kisisel-ucret";
import { monthSummary } from "../src/lib/mcp/answers/month";
import { upcomingPayments } from "../src/lib/mcp/answers/payments";
import { odemelerInput } from "../src/lib/mcp/schemas";
import { daysBetween, reminderCategory, type ReminderKind, type UpcomingItem } from "../src/lib/reminders";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const TODAY = "2026-12-02";
const ctx = { base: "https://panel.ornek.test" };

/** Personel tablosu (etkin ve pasif): Mehmet Kaya etkin, Selin Ak pasif */
const PERSONEL = ["Mehmet Kaya", "Selin Ak", "Ali"];
const kural = kisiselUcretKurali(PERSONEL);

let nextId = 1;
function kalem(title: string, kind: ReminderKind = "odeme", over: Partial<UpcomingItem> = {}): UpcomingItem {
  const dueDate = over.dueDate ?? "2026-12-04";
  return {
    ref: `reminder:${nextId}`,
    source: "reminder",
    sourceId: nextId++,
    kind,
    title,
    detail: null,
    amount: 10_000,
    dueDate,
    daysLeft: daysBetween(TODAY, dueDate),
    status: "soon",
    remindDaysBefore: 3,
    repeat: "none",
    ...over,
  };
}

/** Doğrulamanın örnekleri: başlık, tür, ekrandaki (main'deki) kategori */
const ORNEKLER: { title: string; kind: ReminderKind; amount: number; ekran: string }[] = [
  { title: "Ahmet maaş + SGK", kind: "odeme", amount: 41_234, ekran: "sgk" },
  { title: "Zeynep haftalık ücret", kind: "odeme", amount: 7_321, ekran: "odeme" },
  { title: "Part-time yevmiye Ali", kind: "odeme", amount: 1_987, ekran: "odeme" },
  { title: "Ayşe ikramiye", kind: "odeme", amount: 5_432, ekran: "odeme" },
  { title: "Ali prim", kind: "diger", amount: 2_468, ekran: "diger" },
  { title: "Ahmet maaş", kind: "vergi", amount: 29_876, ekran: "vergi" },
  { title: "Mehmet'e 3.000 ₺", kind: "odeme", amount: 3_000, ekran: "odeme" },
];
const ADLAR = /Ahmet|Zeynep|Ali\b|Ayşe|Mehmet/;
const TUTARLAR = /41234|7321|1987|5432|2468|29876|3\.000/;

// ---------------------------------------------------------------- Kural

test("kural: doğrulamanın örneklerinin hepsi kişisel ücret (tür ne olursa olsun, sıradan bağımsız)", () => {
  for (const o of ORNEKLER) assert.equal(kisiselUcretKalemi(kural, kalem(o.title, o.kind)), true, o.title);
  // Ücret sözcükleri ekleriyle, büyük / küçük harf ve şapkasız yazımla
  for (const t of ["MAAŞ ÖDEMESİ", "maas", "Ekim maaşları", "Bordro farkı", "AVANS", "Ücreti", "UCRET", "Yevmiyeler", "İKRAMİYE", "ikramiye", "Satış primi", "Harçlık", "harclik", "Fazla mesai", "Kıdem tazminatı", "KIDEM TAZMINATI", "Personel yemeği", "Elden ödeme"]) {
    assert.equal(kural.metin(t), true, t);
  }
  // Personelin adı ya da soyadı (en az 3 harf), sözcük olarak; pasif personel de
  for (const t of ["Mehmet'e 3.000 ₺", "MEHMET", "Kaya'ya borç", "Selin için", "Ali - kasa açığı"]) assert.equal(kural.metin(t), true, t);
  // Not (detail) da sayılır: başlık masum, not kişisel
  assert.equal(kisiselUcretKalemi(kural, kalem("Ekim ödemesi", "odeme", { detail: "Mehmet'in avansı" })), true, "not");
  // Fatura ve faturasız borç da (tür ne olursa olsun)
  assert.equal(kisiselUcretKalemi(kural, kalem("Mehmet Kaya", "fatura", { source: "invoice", detail: "Fatura 12" })), true, "fatura");
});

test("kural: sıradan ödemeler kişisel ücret değil; ad sözcük sınırıyla (Alize, Kayak, Sel değil), 3 harften kısa parça yok", () => {
  for (const t of ["Kira", "Elektrik faturası", "Aidat", "KDV", "Alize su", "Kayak kirası", "Selinti tamiri", "İnternet", "Muhtasar"]) assert.equal(kural.metin(t), false, t);
  assert.equal(kisiselUcretKalemi(kural, kalem("Kira", "kira", { detail: "Ekim kirası" })), false);
  assert.deepEqual(adParcalari(["Ali Can Yılmaz", "Ak", "Şükrü-Öz", "  "]).sort(), ["ali", "can", "sukru", "yilmaz"].sort());
  assert.equal(kisiselUcretKurali([]).metin("Mehmet"), false, "personel yoksa ad denetimi yok");
});

test("maskeleme: Bugün'ün Ödemeler kalemi 'Personel ödemesi', adsız ve tutarsız; öteki kalemler aynen", () => {
  const maskeli = ORNEKLER.map((o) => personelOdemesiMaskele(kural, kalem(o.title, o.kind, { amount: o.amount, detail: "not" })));
  for (const m of maskeli) {
    assert.equal(m.title, PERSONEL_ODEMESI);
    assert.equal(m.amount, null);
    assert.equal(m.detail, null);
  }
  assert.doesNotMatch(JSON.stringify(maskeli), ADLAR);
  assert.doesNotMatch(JSON.stringify(maskeli), TUTARLAR);
  const kira = kalem("Kira", "kira", { detail: "Ekim" });
  assert.deepEqual(personelOdemesiMaskele(kural, kira), kira);
});

test("bekleyen_isler: kişisel hatırlatıcının başlığı 'Kişisel hatırlatıcı (personel)' (başlık ya da not); öteki aynen", () => {
  assert.equal(hatirlaticiBasligi(kural, { title: "Mehmet'e 3.000 ₺ avans", note: null }), KISISEL_HATIRLATICI);
  assert.equal(hatirlaticiBasligi(kural, { title: "Ödeme hatırlat", note: "Ayşe'nin ikramiyesi" }), KISISEL_HATIRLATICI);
  assert.equal(hatirlaticiBasligi(kural, { title: "Süt siparişi ver", note: null }), "Süt siparişi ver");
});

// ---------------------------------------------------------------- odemeler: asistan kanalı ve MCP

test("odemeler: asistan kanalında örnekler listeden ve toplamdan çıkar; MCP yolunda (kural yok) aynen", () => {
  const items = [...ORNEKLER.map((o) => kalem(o.title, o.kind, { amount: o.amount })), kalem("Kira", "kira", { amount: 20_000 })];
  const input = odemelerInput.parse({ aralik: "hafta" });
  // Asistan kanalı: src/server/mcp/tools.ts › odemeler (ctx.maasGizli) ile aynı süzgeç
  const ses = upcomingPayments({ today: TODAY, items: items.filter((i) => !kisiselUcretKalemi(kural, i)), invoiceTermDays: 30 }, input, null, ctx);
  const sesText = JSON.stringify(ses);
  assert.doesNotMatch(sesText, ADLAR);
  assert.doesNotMatch(sesText, TUTARLAR);
  assert.equal(ses.kalemler.length, 1);
  assert.equal(ses.ozet.hafta.toplam, 20_000, "toplam yalnız kira");
  assert.equal(items.filter((i) => kisiselUcretKalemi(kural, i)).length, ORNEKLER.length, "gizliKalem sayısı");
  // MCP ve panel asistanı: kural verilmez, kalemler ve toplam önceki gibi
  const mcp = upcomingPayments({ today: TODAY, items, invoiceTermDays: 30 }, input, null, ctx);
  assert.equal(mcp.kalemler.length, ORNEKLER.length + 1);
  assert.equal(mcp.ozet.hafta.toplam, 20_000 + ORNEKLER.reduce((a, o) => a + o.amount, 0));
  for (const o of ORNEKLER) assert.ok(mcp.kalemler.some((k) => k.baslik === o.title && k.tutar === o.amount), `MCP ${o.title}`);
});

test("ekran kuralı değişmedi: örneklerin reminderCategory'si main'deki gibi (ikon ve tür)", () => {
  for (const o of ORNEKLER) assert.equal(reminderCategory(o.kind, o.title), o.ekran, o.title);
  assert.equal(reminderCategory("maas", "Zeynep"), "maas");
  assert.equal(reminderCategory("odeme", "Ekim avansı"), "maas");
});

// ---------------------------------------------------------------- Nakit planı notları

function planInput(people: number): CashPlanInput {
  const payroll = { net: 28_000, sgk: 10_765, people };
  return {
    today: "2026-10-22",
    opening: null,
    excluded: [],
    settings: { komisyon: 0.025, kartOrani: 0.8, acikGun: 30 },
    invoiceTermDays: 30,
    cashReports: [],
    posMonth: null,
    online: null,
    invoices: [],
    reminders: [],
    goods: [],
    goodsSpanDays: 0,
    months: Object.fromEntries(["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map((m) => [m, { payroll, fixed: [] }])),
    fixedNames: [],
  };
}

test("nakit planı: tek kişide maaş ve SGK notları asistan kanalında tutarsız; MCP'de aynen", () => {
  const plan = buildCashPlan(planInput(1));
  const input = odemelerInput.parse({ aralik: "hafta", nakitPlani: true });
  const mcp = upcomingPayments({ today: "2026-10-22", items: [], invoiceTermDays: 30 }, input, { plan, komisyon: 0.025, acikGun: 30 }, ctx);
  const notlar = mcp.nakitPlani!.notlar;
  assert.ok(notlar.some((n) => /^Maaşlar: 1 kişinin net maaşı .*28\.000/.test(n)), `MCP maaş notu aynen: ${notlar.join(" | ")}`);
  assert.ok(notlar.some((n) => /^SGK: .*10\.765/.test(n)), "MCP SGK notu aynen");
  // Planın notlarıyla birebir (MCP yolu değişmedi)
  assert.equal(notlar.length, planNotes(plan, { komisyon: 0.025, acikGun: 30, invoiceTermDays: 30 }).length);
  const ses = nakitNotlariMaskele(notlar);
  assert.ok(ses.includes(`Maaşlar: ${NAKIT_MAAS_NOTU}`));
  assert.ok(ses.includes(`SGK: ${NAKIT_SGK_NOTU}`));
  assert.doesNotMatch(ses.join("\n"), /28\.000|10\.765|1 kişi/);
  assert.equal(ses.length, notlar.length, "öteki notlar aynen");
  // Tahmine katılmayan maaşın notu (tutarsız) aynen kalır
  const off = planNotes(buildCashPlan({ ...planInput(1), excluded: ["salary"] }), { komisyon: 0.025, acikGun: 30, invoiceTermDays: 30 }).map((n) => `${n.title}: ${n.text}`);
  const offMaas = off.find((n) => n.startsWith("Maaşlar:"))!;
  assert.match(offMaas, /katılmıyor/);
  assert.equal(nakitNotlariMaskele([offMaas])[0], offMaas);
});

// ---------------------------------------------------------------- ay_ozeti

const data: SeedData = JSON.parse(read("tests/fixtures/baslangic/veri.json"));
const base: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-10" };

test("ay_ozeti: tek tam zamanlı personelde personel tutarı asistan kanalında yok (yalnız not); MCP'de aynen; 2 ve üstünde kalır", () => {
  const tam = base.staff.filter((x) => !isPartTime(x));
  assert.ok(tam.length >= 2, "fixture'da en az iki tam zamanlı personel");
  // Tek kişi: kapsamda yalnız birinci personel
  const tek = createModel({ ...base, staff: [tam[0]] });
  const sayi = tek.personnelFor("2026-10").rows.filter((r) => !isPartTime(r.staff)).length;
  assert.equal(sayi, 1);
  const mcp = monthSummary(tek, "2026-10", ctx);
  assert.ok(mcp.gerceklesen && mcp.gerceklesen.personel > 0, "MCP personel tutarı aynen");
  const personel = mcp.gerceklesen!.personel;
  const ses = tekPersonelMaskele(mcp, sayi);
  assert.equal(ses.gerceklesen?.personel, null);
  assert.equal(ses.personelNotu, TEK_PERSONEL_NOTU);
  const giderler = ses.hesap.find((h) => h.startsWith("Giderler = "))!;
  assert.match(giderler, /personel \(tutar verilmez\)/);
  assert.equal(mcp.hesap.find((h) => h.startsWith("Giderler = "))!.includes("(tutar verilmez)"), false, "MCP hesap satırı aynen");
  const tlPersonel = personel.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  assert.equal(JSON.stringify(ses.hesap).includes(tlPersonel), false, "hesapta personel tutarı yok");
  // Sıfır kişi de (part-time ya da hiç personel): tutar verilmez
  assert.equal(tekPersonelMaskele(mcp, 0).gerceklesen?.personel, null);
  // İki ve üstü: toplam kişi başı değil, aynen
  const iki = createModel(base);
  const m2 = monthSummary(iki, "2026-10", ctx);
  const n2 = iki.personnelFor("2026-10").rows.filter((r) => !isPartTime(r.staff)).length;
  assert.ok(n2 >= 2);
  assert.deepEqual(tekPersonelMaskele(m2, n2), m2);
});

// ---------------------------------------------------------------- Kaynak bekçileri

test("kaynak: kural yalnız asistan kanalında (maasGizli); MCP sunucusu ve panel asistanı kural vermez", () => {
  const tools = read("src/server/mcp/tools.ts");
  assert.match(tools, /const kural = ctx\.maasGizli \? kisiselUcretKurali\(/);
  assert.match(tools, /if \(ctx\.maasGizli\) return \{ \.\.\.tekPersonelMaskele\(/);
  assert.match(tools, /if \(kural && answer\.nakitPlani\)/);
  assert.doesNotMatch(read("src/server/mcp/server.ts"), /maasGizli|personelAdlari|kisisel-ucret/);
  const reads = read("src/server/assistant-reads/index.ts");
  assert.match(reads, /return todayFor\(user\);/, "panel asistanının Bugün'ü kuralsız");
  assert.match(reads, /return pendingFor\(user, loadPanelNotifications\);/, "panel asistanının bekleyen işleri kuralsız");
  const ses = read("src/server/asistan-ses/varsayilan.ts");
  assert.match(ses, /maasGizli: true, personelAdlari/);
  assert.match(ses, /todayFor\(ben, \{ kisiselUcret: await kural\(\) \}\)/);
  assert.match(ses, /pendingFor\(ben, async \(\) => \[\], \{ kisiselUcret: await kural\(\) \}\)/);
  // Ekrandaki ikon ve tür kuralı bu modülü kullanmaz
  assert.doesNotMatch(read("src/lib/reminders.ts"), /kisisel-ucret|isPayrollItem|maskPayroll/);
});
