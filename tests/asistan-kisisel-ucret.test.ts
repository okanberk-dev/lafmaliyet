// Asistanın (ElevenLabs ajanı) "kişisel ücret" kuralı (src/lib/kisisel-ucret.ts; docs/ASISTAN-SES.md › Kişisel ücret).
// Sahibin kararı (EL1 planı §12 karar 3 ve 6): maaş ve kişisel ücret ElevenLabs'e ve LLM'ine hiç gitmez; işletme faturaları
// gereksiz gizlenip yanlış etiketlenmez. Önceki iki doğrulamanın örneklerinin hepsi ve Tür=Maaş nötr başlıklar asistan
// kanalında gizli; tedarikçi adı yalnız personelin tam adıysa gizli ("Kaya Un Değirmeni", "Kargo ücreti", "Prim Gıda"
// görünür); SGK'nın tutarı gizli; tek personelde ay özetinden personel türetilemez. Aynı girdiler Claude bağlantısı (MCP)
// ve panel asistanı yolunda (kural verilmeden) main'deki gibi aynen. Saf; veritabanı ve ağ yok.
// Çalıştırma: npx tsx --test tests/asistan-kisisel-ucret.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { buildCashPlan, planNotes, type CashPlan, type CashPlanInput } from "../src/lib/cash-plan";
import { createModel, isPartTime } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import {
  adParcalari,
  ayOzetiMaskele,
  GIZLI_KALEM,
  GIZLI_KALEM_ADI,
  GIZLI_ODEME,
  hatirlaticiBasligi,
  kalemleriAyir,
  kisiselUcretKurali,
  NAKIT_MAAS_NOTU,
  NAKIT_SGK_NOTU,
  nakitNotlariMaskele,
  nakitPlaniMaskele,
  odemeMaskele,
  SGK_ODEMESI,
  TEK_PERSONEL_NOTU,
} from "../src/lib/kisisel-ucret";
import { tl } from "../src/lib/mcp/answers/common";
import { monthSummary } from "../src/lib/mcp/answers/month";
import { sumKurus } from "../src/lib/money";
import { sharedPaymentsAnswer, upcomingPayments } from "../src/lib/mcp/answers/payments";
import { odemelerInput } from "../src/lib/mcp/schemas";
import { daysBetween, reminderCategory, type ReminderKind, type UpcomingItem } from "../src/lib/reminders";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const TODAY = "2026-12-02";
const ctx = { base: "https://panel.ornek.test" };

/** Personel tablosu (etkin ve pasif): Mehmet Kaya etkin, Selin Ak pasif, Ali Yıldız etkin */
const PERSONEL = ["Mehmet Kaya", "Selin Ak", "Ali Yıldız"];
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
const fatura = (title: string, amount: number, over: Partial<UpcomingItem> = {}) => kalem(title, "fatura", { source: "invoice", detail: "Fatura 12", amount, ...over });
const cari = (title: string, amount: number, detail = "Faturasız alım") => kalem(title, "odeme", { source: "cari", detail, amount });

/** Önceki doğrulamaların hatırlatıcı örnekleri: başlık, tür, ekrandaki (main'deki) kategori */
const ORNEKLER: { title: string; kind: ReminderKind; amount: number; ekran: string }[] = [
  { title: "Ahmet maaş + SGK", kind: "odeme", amount: 41_234, ekran: "sgk" },
  { title: "Zeynep haftalık ücret", kind: "odeme", amount: 7_321, ekran: "odeme" },
  { title: "Part-time yevmiye Ali", kind: "odeme", amount: 1_987, ekran: "odeme" },
  { title: "Ayşe ikramiye", kind: "odeme", amount: 5_432, ekran: "odeme" },
  { title: "Ali prim", kind: "diger", amount: 2_468, ekran: "diger" },
  { title: "Ahmet maaş", kind: "vergi", amount: 29_876, ekran: "vergi" },
  { title: "Mehmet'e 3.000 ₺", kind: "odeme", amount: 3_000, ekran: "odeme" },
  // Bu turun gerilemesi: Tür=Maaş, başlık nötr
  { title: "Barista", kind: "maas", amount: 28_000, ekran: "maas" },
  { title: "Fatma abla", kind: "maas", amount: 9_000, ekran: "maas" },
  { title: "Kasiyer", kind: "maas", amount: 26_543, ekran: "maas" },
  { title: "Sabah vardiyası", kind: "maas", amount: 24_321, ekran: "maas" },
  { title: "Stajyer Elif", kind: "maas", amount: 8_765, ekran: "maas" },
];
const ADLAR = /Ahmet|Zeynep|Ali\b|Ayşe|Mehmet|Barista|Fatma|Kasiyer|Sabah vardiyası|Stajyer|Elif|Yıldız/;
const TUTARLAR = /41234|7321|1987|5432|2468|29876|3\.000|28000|9000|26543|24321|8765|17171/;

/** Görünür kalmalı: işletme faturaları ve faturasız borçlar (soyad tek başına, "ücret", "prim" gizlemez) */
const GORUNUR = [
  fatura("Kaya Un Değirmeni", 12_340),
  fatura("Demir Hırdavat", 2_220),
  fatura("Kargo ücreti", 450),
  fatura("Prim Gıda", 6_660),
  fatura("POS hizmet ücreti", 330),
  cari("Muhtasar (ücret stopajı)", 1_110),
  kalem("Kira", "kira", { amount: 20_000 }),
];

// ---------------------------------------------------------------- Kural: hatırlatıcı

test("hatırlatıcı: önceki örneklerin ve Tür=Maaş nötr başlıkların hepsi kişisel ücret", () => {
  for (const o of ORNEKLER) assert.equal(kural.kalem(kalem(o.title, o.kind)), "kisisel", o.title);
  // Ücret sözcükleri ekleriyle, büyük / küçük harf ve şapkasız yazımla
  for (const t of [
    "MAAŞ ÖDEMESİ",
    "maas",
    "Ekim maaşları",
    "Bordro farkı",
    "AVANS",
    "Ücreti",
    "UCRET",
    "Yevmiyeler",
    "İKRAMİYE",
    "Satış primi",
    "Harçlık",
    "harclik",
    "Fazla mesai",
    "Kıdem tazminatı",
    "KIDEM TAZMINATI",
    "Personel yemeği",
    "Elden ödeme",
    "Bahşiş dağıtımı",
    "BAHSIS",
    "Hakediş",
    "Harcırah",
    "Yol parası",
    "YOL PARASINI ver",
    "yolparasi",
    "Stajyerler",
  ]) {
    assert.equal(kural.metin(t), true, t);
    assert.equal(kural.kalem(kalem(t, "odeme")), "kisisel", `kalem ${t}`);
  }
  // Personelin adı ya da soyadı (en az 3 harf), tam sözcük, kesme işareti sınır; pasif personel de
  for (const t of ["Mehmet'e 3.000 ₺", "MEHMET", "Kaya'ya borç", "Selin için", "Ali - kasa açığı", "YILDIZ"]) assert.equal(kural.kalem(kalem(t)), "kisisel", t);
  // Not (detail) da sayılır: başlık masum, not kişisel
  assert.equal(kural.kalem(kalem("Ekim ödemesi", "odeme", { detail: "Mehmet'in avansı" })), "kisisel", "not");
  // Kişinin hatırlatıcısı (türsüz): metin kuralı
  assert.equal(kural.hatirlatici({ title: "Barista", note: null }), null, "türsüz nötr başlık görünür");
  assert.equal(kural.hatirlatici({ title: "Stajyer Elif'e söyle" }), "kisisel");
});

test("hatırlatıcı: sıradan ödemeler görünür; ad sözcük sınırıyla (Alize, Kayak, Sel değil), 3 harften kısa parça yok", () => {
  for (const t of ["Kira", "Elektrik faturası", "Aidat", "KDV", "Alize su", "Kayak kirası", "Selinti tamiri", "İnternet", "Muhtasar"]) assert.equal(kural.metin(t), false, t);
  assert.equal(kural.kalem(kalem("Kira", "kira", { detail: "Ekim kirası" })), null);
  assert.equal(kural.kalem(kalem("Elektrik", "fatura")), null);
  assert.deepEqual(adParcalari(["Ali Can Yılmaz", "Ak", "Şükrü-Öz", "  "]).sort(), ["ali", "can", "sukru", "yilmaz"].sort());
  assert.equal(kisiselUcretKurali([]).metin("Mehmet"), false, "personel yoksa ad denetimi yok");
});

test("SGK: tutarı gizli, adı kalır; 'prim' ve 'personel' SGK'yı kişisel yapmaz; maaş ya da kişi adı yapar", () => {
  for (const [t, k] of [
    ["SGK", "odeme"],
    ["SGK primi Kasım", "vergi"],
    ["SGK personel primleri", "odeme"],
    ["SSK", "odeme"],
    ["Bağkur", "diger"],
    ["Muhtasar ve SGK", "vergi"],
  ] as const) {
    assert.equal(kural.kalem(kalem(t, k)), "sgk", t);
  }
  assert.equal(kural.kalem(kalem("Ahmet maaş + SGK")), "kisisel");
  assert.equal(kural.kalem(kalem("Mehmet SGK")), "kisisel");
  assert.equal(kural.kalem(kalem("SGK", "maas")), "kisisel", "Tür=Maaş önce gelir");
  assert.equal(kural.kalem(kalem("SGK", "odeme", { detail: "Selin'in girişi" })), "kisisel");
  // Kişinin hatırlatıcısında SGK başlığı kalır (tutar yok)
  assert.equal(hatirlaticiBasligi(kural, { title: "SGK primini yatır", note: null }), "SGK primini yatır");
});

// ---------------------------------------------------------------- Kural: fatura ve faturasız borç

test("fatura: yalnız personelin tam adı (sıra serbest) ya da maaş, bordro, avans gizler; soyad, 'ücret', 'prim' gizlemez", () => {
  for (const t of ["Ali Yıldız", "Yıldız Ali", "ALİ YILDIZ", "ali  yildiz.", "Mehmet Kaya", "Selin Ak"]) {
    assert.equal(kural.kalem(fatura(t, 1)), "kisisel", t);
    assert.equal(kural.kalem(cari(t, 1)), "kisisel", `cari ${t}`);
  }
  assert.equal(kisiselUcretKurali(["Ali Can Yılmaz"]).tamAd("Yılmaz Ali"), true, "ad + soyad (ikinci ad olmadan)");
  assert.equal(kisiselUcretKurali(["Ali Can Yılmaz"]).tamAd("Can Yılmaz"), false);
  for (const t of ["Maaş ödemesi", "Bordro hizmeti A.Ş.", "Avans"]) assert.equal(kural.kalem(fatura(t, 1)), "kisisel", t);
  assert.equal(kural.kalem(fatura("Süt Çiftliği", 1, { detail: "Ekim maaşı" })), "kisisel", "kalem");
  assert.equal(kural.kalem(cari("Süt Çiftliği", 1, "Faturasız alım · avans")), "kisisel", "cari kalem");
  for (const i of GORUNUR) assert.equal(kural.kalem(i), null, i.title);
  // Tam ad bir şirket adının parçasıysa gizlemez (ad tam ad değil)
  assert.equal(kural.kalem(fatura("Mehmet Kaya Gıda Ltd", 5_550)), null);
  // Tedarikçi (tedarikci_ozeti): adlarından biri tam ad
  assert.equal(kural.tedarikci({ name: "Ali Yıldız", names: [] }), true);
  assert.equal(kural.tedarikci({ name: "AY Ticaret", names: ["Yıldız Ali"] }), true);
  for (const n of ["Kaya Un Değirmeni", "Demir Hırdavat", "Prim Gıda", "Kargo ücreti", "Muhtasar (ücret stopajı)"]) assert.equal(kural.tedarikci({ name: n, names: [n] }), false, n);
});

// ---------------------------------------------------------------- Bugün ve bekleyen işler

test("bugun_ozeti: kişisel 'gösterilmeyen ödeme', SGK 'SGK ödemesi'; ikisi de tutarsız; faturalar ve kira aynen", () => {
  const maskeli = ORNEKLER.map((o) => odemeMaskele(kural, kalem(o.title, o.kind, { amount: o.amount, detail: "not" })));
  for (const m of maskeli) {
    assert.equal(m.title, GIZLI_ODEME);
    assert.equal(m.amount, null);
    assert.equal(m.detail, null);
  }
  assert.doesNotMatch(JSON.stringify(maskeli), ADLAR);
  assert.doesNotMatch(JSON.stringify(maskeli), TUTARLAR);
  assert.doesNotMatch(JSON.stringify(maskeli), /Personel ödemesi/, "yanlış etiket yok");
  const sgk = odemeMaskele(kural, kalem("SGK primi Kasım", "vergi", { amount: 10_765 }));
  assert.equal(sgk.title, SGK_ODEMESI);
  assert.equal(sgk.amount, null);
  assert.equal(odemeMaskele(kural, fatura("Ali Yıldız", 17_171)).title, GIZLI_ODEME);
  for (const i of GORUNUR) assert.deepEqual(odemeMaskele(kural, i), i, i.title);
});

test("bekleyen_isler: kişisel hatırlatıcının başlığı 'Bu kanalda gösterilmeyen kalem' (başlık ya da not); öteki aynen", () => {
  assert.equal(hatirlaticiBasligi(kural, { title: "Mehmet'e 3.000 ₺ avans", note: null }), GIZLI_KALEM);
  assert.equal(hatirlaticiBasligi(kural, { title: "Ödeme hatırlat", note: "Ayşe'nin ikramiyesi" }), GIZLI_KALEM);
  assert.equal(hatirlaticiBasligi(kural, { title: "Stajyer Elif'e söyle", note: null }), GIZLI_KALEM);
  assert.equal(hatirlaticiBasligi(kural, { title: "Süt siparişi ver", note: null }), "Süt siparişi ver");
  assert.doesNotMatch(GIZLI_KALEM, /personel|kişisel/i, "etiket kalemin ne olduğunu söylemez");
});

// ---------------------------------------------------------------- odemeler: asistan kanalı ve MCP

test("odemeler: asistan kanalında kişisel ve SGK kalemleri listeden ve toplamdan çıkar; faturalar görünür; MCP yolunda aynen", () => {
  const gizli = [...ORNEKLER.map((o) => kalem(o.title, o.kind, { amount: o.amount })), fatura("Ali Yıldız", 17_171), kalem("SGK primi Kasım", "vergi", { amount: 10_765 })];
  const items = [...gizli, ...GORUNUR];
  const input = odemelerInput.parse({ aralik: "hafta" });
  // Asistan kanalı: src/server/mcp/tools.ts › odemeler (ctx.maasGizli) ile aynı ayrım
  const ayrim = kalemleriAyir(kural, items);
  assert.equal(ayrim.kisisel, ORNEKLER.length + 1);
  assert.deepEqual(
    ayrim.sgk.map((i) => i.title),
    ["SGK primi Kasım"],
  );
  const ses = upcomingPayments({ today: TODAY, items: ayrim.gorunen, invoiceTermDays: 30 }, input, null, ctx);
  const sesText = JSON.stringify(ses);
  assert.doesNotMatch(sesText, ADLAR);
  assert.doesNotMatch(sesText, TUTARLAR);
  assert.doesNotMatch(sesText, /10765|SGK/, "SGK tutarı ve kalemi listede yok");
  const gorunurToplam = GORUNUR.reduce((a, i) => a + (i.amount ?? 0), 0);
  assert.equal(ses.ozet.hafta.toplam, gorunurToplam, "toplam yalnız görünenler");
  for (const i of GORUNUR) assert.ok(ses.kalemler.some((k) => k.baslik === i.title && k.tutar === i.amount), `görünür ${i.title}`);
  // MCP ve panel asistanı: kural verilmez, kalemler ve toplam önceki gibi
  const mcp = upcomingPayments({ today: TODAY, items, invoiceTermDays: 30 }, input, null, ctx);
  assert.equal(mcp.kalemler.length, items.length);
  assert.equal(mcp.ozet.hafta.toplam, items.reduce((a, i) => a + (i.amount ?? 0), 0));
  for (const i of items) assert.ok(mcp.kalemler.some((k) => k.baslik === i.title && k.tutar === i.amount), `MCP ${i.title}`);

  // İşletme geneli (faturasız borç) ve şubesi seçilmemiş faturalar: gizlenen kalem sayıdan ve toplamdan çıkar
  const ortak = [cari("Ali Yıldız", 17_171), cari("Kaya Un Değirmeni", 3_000, "Faturasız alım · un")];
  const secilmemis = [fatura("Yıldız Ali", 4_444), fatura("Prim Gıda", 600)];
  const o = kalemleriAyir(kural, ortak);
  const s = kalemleriAyir(kural, secilmemis);
  const sesOrtak = sharedPaymentsAnswer(o.gorunen, { count: s.gorunen.length, total: s.gorunen.reduce((a, i) => a + (i.amount ?? 0), 0) }, null);
  assert.deepEqual(sesOrtak.faturasizBorc, { adet: 1, toplam: 3_000 });
  assert.deepEqual(sesOrtak.subesiSecilmemisFatura, { adet: 1, toplam: 600 });
  assert.equal(o.kisisel + s.kisisel, 2);
  const mcpOrtak = sharedPaymentsAnswer(ortak, { count: 2, total: 5_044 }, null);
  assert.deepEqual(mcpOrtak.faturasizBorc, { adet: 2, toplam: 20_171 }, "MCP aynen");
});

test("ekran kuralı değişmedi: örneklerin reminderCategory'si main'deki gibi (ikon ve tür)", () => {
  for (const o of ORNEKLER) assert.equal(reminderCategory(o.kind, o.title), o.ekran, o.title);
  assert.equal(reminderCategory("maas", "Zeynep"), "maas");
  assert.equal(reminderCategory("odeme", "Ekim avansı"), "maas");
  assert.equal(reminderCategory("vergi", "SGK primi Kasım"), "sgk");
});

// ---------------------------------------------------------------- Nakit planı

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
const NOT_OPTS = { komisyon: 0.025, acikGun: 30, invoiceTermDays: 30 };

test("nakit planı: tek kişide maaş ve SGK notları asistan kanalında tutarsız; MCP'de aynen", () => {
  const plan = buildCashPlan(planInput(1));
  const input = odemelerInput.parse({ aralik: "hafta", nakitPlani: true });
  const mcp = upcomingPayments({ today: "2026-10-22", items: [], invoiceTermDays: 30 }, input, { plan, komisyon: 0.025, acikGun: 30 }, ctx);
  const notlar = mcp.nakitPlani!.notlar;
  assert.ok(notlar.some((n) => /^Maaşlar: 1 kişinin net maaşı .*28\.000/.test(n)), `MCP maaş notu aynen: ${notlar.join(" | ")}`);
  assert.ok(notlar.some((n) => /^SGK: .*10\.765/.test(n)), "MCP SGK notu aynen");
  assert.equal(notlar.length, planNotes(plan, NOT_OPTS).length);
  const ses = nakitNotlariMaskele(notlar);
  assert.ok(ses.includes(`Maaşlar: ${NAKIT_MAAS_NOTU}`));
  assert.ok(ses.includes(`SGK: ${NAKIT_SGK_NOTU}`));
  assert.doesNotMatch(ses.join("\n"), /28\.000|10\.765|1 kişi/);
  assert.equal(ses.length, notlar.length, "öteki notlar aynen");
  // Tahmine katılmayan maaşın notu (tutarsız) aynen kalır
  const off = planNotes(buildCashPlan({ ...planInput(1), excluded: ["salary"] }), NOT_OPTS).map((n) => `${n.title}: ${n.text}`);
  const offMaas = off.find((n) => n.startsWith("Maaşlar:"))!;
  assert.match(offMaas, /katılmıyor/);
  assert.equal(nakitNotlariMaskele([offMaas])[0], offMaas);
});

test("nakit planı: 'Dahil değil' notunda eşleşen ad 'gösterilmeyen kalem'; faturası beklenen personel adlı borç nottan çıkar; MCP aynen", () => {
  const base = buildCashPlan(planInput(2));
  const plan: CashPlan = {
    ...base,
    notIncluded: [
      { title: "Ali Yıldız ikramiyesi", amount: 17_171, period: "yillik" as const },
      { title: "Kasko", amount: 9_999, period: "yillik" as const },
    ],
    basis: {
      ...base.basis,
      goodsReduced: [
        { name: "Ali Yıldız", amount: 4_444 },
        { name: "Kaya Un Değirmeni", amount: 1_000 },
      ],
    },
  };
  const dahilDegil = (p: CashPlan) => planNotes(p, NOT_OPTS).find((n) => n.key === "excluded")!.text;
  assert.match(dahilDegil(plan), /Ali Yıldız ikramiyesi, Kasko/, "MCP aynen");
  const maskeli = nakitPlaniMaskele(kural, plan);
  assert.match(dahilDegil(maskeli), new RegExp(`\\(${GIZLI_KALEM_ADI}, Kasko\\)`));
  assert.doesNotMatch(JSON.stringify(planNotes(maskeli, NOT_OPTS)), /Ali|Yıldız/);
  assert.deepEqual(maskeli.basis.goodsReduced, [{ name: "Kaya Un Değirmeni", amount: 1_000 }]);
  assert.deepEqual(maskeli.weeks, plan.weeks, "planın rakamları aynen");
});

// ---------------------------------------------------------------- ay_ozeti

const data: SeedData = JSON.parse(read("tests/fixtures/baslangic/veri.json"));
const base: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-10" };

/** Nesnenin bütün sayıları (iç içe) */
function sayilar(v: unknown, out: number[] = []): number[] {
  if (typeof v === "number") out.push(v);
  else if (Array.isArray(v)) for (const x of v) sayilar(x, out);
  else if (v && typeof v === "object") for (const x of Object.values(v)) sayilar(x, out);
  return out;
}

test("ay_ozeti: tek tam zamanlı personelde personel, kira, genel tek kovada; toplamlardan personel türetilemez; MCP aynen", () => {
  const tam = base.staff.filter((x) => !isPartTime(x));
  assert.ok(tam.length >= 2, "fixture'da en az iki tam zamanlı personel");
  const tek = createModel({ ...base, staff: [tam[0]] });
  const sayi = tek.personnelFor("2026-10").rows.filter((r) => !isPartTime(r.staff)).length;
  assert.equal(sayi, 1);
  const mcp = monthSummary(tek, "2026-10", ctx);
  const g = mcp.gerceklesen!;
  assert.ok(g.personel > 0 && g.kira > 0 && g.genel > 0, "MCP personel, kira, genel aynen");
  const personel = g.personel;
  const ses = ayOzetiMaskele(mcp, sayi) as unknown as { personelNotu: string; gerceklesen: Record<string, number | null>; hesap: string[] };
  assert.equal(ses.personelNotu, TEK_PERSONEL_NOTU);
  for (const k of ["personel", "kira", "genel"]) assert.equal(k in ses.gerceklesen, false, `${k} ayrı verilmez`);
  assert.equal(ses.gerceklesen.isletmeGiderleri, sumKurus([g.personel, g.kira, g.genel]));

  // Toplamlarla deneme: gerçekleşenin sayılarının her ± bileşimi (−1, 0, +1) personeli vermez
  const alanlar = Object.entries(ses.gerceklesen).filter((e): e is [string, number] => typeof e[1] === "number");
  const v = alanlar.map(([, x]) => x);
  let bulundu: string | null = null;
  const n = v.length;
  for (let code = 1; code < 3 ** n && !bulundu; code++) {
    let c = code;
    let sum = 0;
    for (let i = 0; i < n; i++, c = Math.floor(c / 3)) sum += ((c % 3) - 1) * v[i];
    if (Math.abs(sum - personel) < 0.005) bulundu = String(code);
  }
  assert.equal(bulundu, null, "gerçekleşenin hiçbir ± bileşimi personeli vermez");
  // Hiçbir alan ve hesap satırı personel tutarını taşımaz
  assert.equal(
    sayilar(ses).some((x) => Math.abs(x - personel) < 0.005),
    false,
  );
  const giderler = ses.hesap.find((h) => h.startsWith("Giderler = "))!;
  assert.match(giderler, /\+ faturalar .* \+ işletme giderleri \(personel, kira ve genel\) .* \+ komisyon /);
  assert.doesNotMatch(giderler, / personel [\d.]+ ₺| kira [\d.]+ ₺| genel [\d.]+ ₺/);
  for (const x of [g.personel, g.kira, g.genel]) assert.equal(JSON.stringify(ses).includes(tl(x).replace(/ /g, " ")), false, `${x} metinde yok`);
  // MCP hesap satırı ve alanları aynen
  assert.match(mcp.hesap.find((h) => h.startsWith("Giderler = "))!, / \+ personel .* \+ kira .* \+ genel /);
  // Sıfır kişi de (part-time ya da hiç personel): tek kova
  assert.equal("personel" in (ayOzetiMaskele(mcp, 0).gerceklesen ?? {}), false);
  // İki ve üstü: toplam kişi başı değil, aynen
  const iki = createModel(base);
  const m2 = monthSummary(iki, "2026-10", ctx);
  const n2 = iki.personnelFor("2026-10").rows.filter((r) => !isPartTime(r.staff)).length;
  assert.ok(n2 >= 2);
  assert.deepEqual(ayOzetiMaskele(m2, n2), m2);
});

// ---------------------------------------------------------------- Kaynak bekçileri

test("kaynak: kural yalnız asistan kanalında (maasGizli); MCP sunucusu ve panel asistanı kural vermez", () => {
  const tools = read("src/server/mcp/tools.ts");
  assert.match(tools, /return ctx\.maasGizli \? kisiselUcretKurali\(/);
  assert.match(tools, /if \(ctx\.maasGizli\) return \{ \.\.\.ayOzetiMaskele\(/);
  assert.match(tools, /if \(kural && answer\.nakitPlani\)/);
  assert.match(tools, /plan: kural \? nakitPlaniMaskele\(kural, view\.plan\) : view\.plan/);
  assert.match(tools, /const items = liste \? liste\.gorunen : up\.items;/);
  assert.match(tools, /const sharedItems = ortak \? ortak\.gorunen : up\.shared;/);
  assert.match(tools, /const ledger = kural && gizli \? \{ \.\.\.full, groups: full\.groups\.filter\(\(g\) => !kural\.tedarikci\(g\)\) \} : full;/);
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
