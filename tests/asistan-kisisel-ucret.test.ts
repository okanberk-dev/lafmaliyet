// Asistanın (ElevenLabs ajanı) sesli kanalının İZİN LİSTESİ (src/lib/kisisel-ucret.ts; docs/ASISTAN-SES.md › Kişisel
// ücret). Sahibin kararı (EL1 planı §12 karar 3 ve 6; plan §3.6): kişi başı ücret verisi ElevenLabs'e ve LLM'ine gitmez.
// Önceki üç doğrulamanın bütün sızıntı örnekleri bu kanalda adsız ve tutarsız (yalnız sayı); Paraşüt tedarikçi faturaları
// ve kayıtlı türü Kira ya da Fatura olan (ham başlıkta personelin tam adı ve maaş kökü olmayan) hatırlatıcılar görünür; ay özeti ve nakit planı yalnız izinli alanlar. Aynı girdiler Claude
// bağlantısı (MCP) ve panel asistanı yolunda (izin listesi verilmeden) main'deki gibi aynen. Saf; veritabanı ve ağ yok.
// Çalıştırma: npx tsx --test tests/asistan-kisisel-ucret.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { buildCashPlan, type CashPlanInput } from "../src/lib/cash-plan";
import { createModel, isPartTime } from "../src/lib/calc/engine";
import type { Dataset } from "../src/lib/calc/types";
import {
  gizliNotu,
  gorunenOdemeler,
  hatirlaticiGorunur,
  IZINLI_TURLER,
  sesAyOzeti,
  sesBekleyenIsler,
  sesKurali,
  sesNakitPlani,
  sesTedarikcileri,
  tamAdDenetimi,
  tamAdIcerikDenetimi,
  type HamHatirlatici,
} from "../src/lib/kisisel-ucret";
import { monthSummary } from "../src/lib/mcp/answers/month";
import { upcomingPayments } from "../src/lib/mcp/answers/payments";
import { supplierSummary } from "../src/lib/mcp/answers/suppliers";
import { odemelerInput } from "../src/lib/mcp/schemas";
import { daysBetween, reminderCategory, type ReminderKind, type UpcomingItem } from "../src/lib/reminders";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const TODAY = "2026-12-02";
const ctx = { base: "https://panel.ornek.test" };

/** Personel tablosu (etkin ve pasif): Mehmet Kaya, Selin Ak, Ali Yıldız, Kiraz Demir */
const PERSONEL = ["Mehmet Kaya", "Selin Ak", "Ali Yıldız", "Kiraz Demir"];

/** Hatırlatıcıların veritabanındaki kaydı (kimlikle): kayıtlı tür, ham başlık (şube etiketi yok), not */
const HAM = new Map<number, HamHatirlatici>();
let nextId = 1;
/** `ham`: "Tümü"de şube etiketi eklenmeden önceki başlık (kayıttaki) */
function kalem(title: string, kind: ReminderKind | "abonelik" = "odeme", over: Partial<UpcomingItem> = {}, ham = title): UpcomingItem {
  const dueDate = over.dueDate ?? "2026-12-04";
  const i: UpcomingItem = {
    ref: `reminder:${nextId}`,
    source: "reminder",
    sourceId: nextId++,
    kind: kind as ReminderKind,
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
  if (i.source === "reminder") HAM.set(i.sourceId, { kind, title: ham, note: i.detail });
  return i;
}
/** Paraşüt faturası (kartlı); `parasut: false` elle girilen, `kart: false` kartsız */
const PARASUT = new Set<number>();
function fatura(title: string, amount: number, o: { parasut?: boolean; kart?: boolean } = {}): UpcomingItem {
  const i = kalem(title, "fatura", { source: "invoice", detail: "Fatura 12", amount, ...(o.kart === false ? {} : { supplierId: 900 + nextId }) });
  if (o.parasut !== false) PARASUT.add(i.sourceId);
  return i;
}
const cari = (title: string, amount: number, detail = "Faturasız alım") => kalem(title, "odeme", { source: "cari", detail, amount, supplierId: 7 });

/** Önceki dört doğrulamanın sızıntı örnekleri (hatırlatıcı ve borç): bu kanalda adsız ve tutarsız */
const SIZINTILAR: UpcomingItem[] = [
  kalem("Ahmet maaş + SGK", "odeme", { amount: 41_234 }),
  kalem("Zeynep haftalık ücret", "odeme", { amount: 7_321 }),
  kalem("Part-time yevmiye Ali", "odeme", { amount: 1_987 }),
  kalem("Ayşe ikramiye", "odeme", { amount: 5_432 }),
  kalem("Ali prim", "diger", { amount: 2_468 }),
  kalem("Ahmet maaş", "vergi", { amount: 29_876 }),
  kalem("Mehmet'e 3.000 ₺", "odeme", { amount: 3_000 }),
  // Tür=Maaş, başlık nötr
  kalem("Barista", "maas", { amount: 28_001 }),
  kalem("Fatma abla", "maas", { amount: 9_001 }),
  kalem("Kasiyer", "maas", { amount: 26_543 }),
  kalem("Stajyer Elif", "maas", { amount: 8_765 }),
  // Sözcük listesinin kaçırdıkları
  kalem("Garson haftalığı", "odeme", { amount: 6_789 }),
  kalem("Kıdem ödemesi (Ayşe)", "odeme", { amount: 54_321 }),
  // SGK başlığında tutar, muhtasar ve stopaj
  kalem("SGK 12.345 ₺ Kasım", "vergi", { amount: 12_345 }),
  kalem("Bağkur", "diger", { amount: 4_567 }),
  kalem("Muhtasar ve stopaj", "vergi", { amount: 3_456 }),
  // Şube adıyla birleşik başlık ("Tümü"de başlığa şube eklenir; şubenin adı bir personelin soyadı)
  kalem("Garson haftalığı · Kaya", "odeme", { amount: 6_790 }, "Garson haftalığı"),
  // Başlıktan çıkan işletme kategorisi maaş kökünü de taşıyor
  kalem("Telefon avansı Ali", "odeme", { amount: 2_222 }),
  // Dördüncü doğrulama: Tür=Ödeme / Diğer, başlıktan kira, su, telefon, internet çıkıyor (ekranın sezgisi)
  kalem("Kiraz haftalığı", "odeme", { amount: 7_771 }),
  kalem("Kiraz Demir", "odeme", { amount: 7_772 }),
  kalem("Kiraz - kıdem", "odeme", { amount: 7_773 }),
  kalem("Su yevmiye", "odeme", { amount: 7_774 }),
  kalem("Garson haftalığı · Kirazlı", "odeme", { amount: 7_775 }, "Garson haftalığı"),
  kalem("Ayşe telefon parası", "odeme", { amount: 7_776 }),
  kalem("Ayşe internet desteği", "diger", { amount: 7_777 }),
  // Tür=Ödeme / Diğer işletme gideri de artık yalnız sayı (başlığa bakılmaz)
  kalem("Elektrik", "odeme", { amount: 7_778 }),
  kalem("İnternet aboneliği", "diger", { amount: 7_779 }),
  kalem("Spotify", "odeme", { amount: 7_780 }),
  kalem("Aidat", "odeme", { amount: 7_781 }),
  kalem("Kira · Marina", "odeme", { amount: 7_782 }, "Kira"),
  // Tür=Fatura / Kira ama ham başlıkta personelin tam adı (sıra serbest, araya sözcük girebilir) ya da maaş kökü
  kalem("Elektrik Mehmet Kaya", "fatura", { amount: 7_783 }),
  kalem("Kaya telefonu Mehmet", "fatura", { amount: 7_784 }),
  kalem("Telefon avansı", "fatura", { amount: 7_785 }),
  kalem("Kira avansı", "kira", { amount: 7_786 }),
  kalem("Abonelik bordro", "fatura", { amount: 7_787 }),
  // Tür=Fatura, başlık nötr ama notta personelin tam adı
  kalem("Elektrik", "fatura", { amount: 7_788, detail: "Selin Ak'ın evi" }),
  // "Tümü"de şube etiketli, ham başlıkta personelin tam adı
  kalem("Telefon Ali Yıldız · Marina", "fatura", { amount: 7_789 }, "Telefon Ali Yıldız"),
  // Kaydı bulunmayan hatırlatıcı (okuma arasında silinmiş)
  { ...kalem("Kira", "kira", { amount: 7_790 }), sourceId: 99_999 },
  // Faturasız borç (cari): adı ve kalemi ne olursa olsun
  cari("Süt Çiftliği", 4_321, "Faturasız alım · Kasım maaşı"),
  cari("Kaya Un Değirmeni", 3_210, "Faturasız alım · un"),
  // Paraşüt faturası ama tedarikçi personelin tam adı; elle girilen ve kartsız faturalar
  fatura("Ali Yıldız", 17_171),
  fatura("YILDIZ ALİ", 17_172),
  fatura("Elle Girilen Ltd", 1_357, { parasut: false }),
  fatura("Kartsız Tedarikçi", 24_680, { kart: false }),
];
const ADLAR = /Ahmet|Zeynep|yevmiye|Ayşe|Ali prim|Mehmet'e|Barista|Fatma|Kasiyer|Stajyer|Elif|Garson|Kıdem|kıdem|SGK|Bağkur|Muhtasar|Telefon avansı|Süt Çiftliği|Yıldız|YILDIZ|Elle Girilen|Kartsız|maaş|Kiraz haftal|Kiraz Demir|Kiraz - |Aidat|Marina|avans|bordro|Elektrik Mehmet|Kaya telefonu|Ali Yıldız/;
const TUTARLAR = /41234|7321|1987|5432|2468|29876|3000\b|28001|9001|26543|8765|6789|54321|12345|4567|3456|6790|2222|4321|3210|17171|17172|1357|24680|77[789]\d/;

/** Görünür kalmalı: Paraşüt tedarikçi faturaları ve kayıtlı türü Kira / Fatura olan işletme hatırlatıcıları */
const GORUNUR: UpcomingItem[] = [
  fatura("Avansas", 1_111),
  fatura("Kaya Un Değirmeni", 12_340),
  fatura("Kargo", 450),
  fatura("Primagaz", 6_660),
  fatura("Mehmet Kaya Gıda Ltd", 5_550),
  kalem("Kira", "kira", { amount: 20_000 }),
  kalem("Dükkan kirası", "kira", { amount: 20_202 }),
  // "Tümü"de şube etiketi ham başlıkta değil (şubenin adı bir personelin soyadı ya da adına benziyor)
  kalem("Kira · Kaya", "kira", { amount: 20_001 }, "Kira"),
  kalem("Dükkan kirası · Kirazlı", "kira", { amount: 20_203 }, "Dükkan kirası"),
  kalem("Elektrik", "fatura", { amount: 3_100 }),
  kalem("Elektrik · Kaya", "fatura", { amount: 3_101 }, "Elektrik"),
  kalem("Doğalgaz faturası", "fatura", { amount: 2_100 }),
  // Hazır "Abonelik" şablonu Tür=Fatura yazar; ileride ayrı tür olursa o da izin listesinde
  kalem("Spotify", "fatura", { amount: 120 }),
  kalem("Netflix", "abonelik", { amount: 121 }),
  // Soyad ya da ad tek başına tam ad değildir; notta tam ad olmayan not
  kalem("Kaya Market elektriği", "fatura", { amount: 2_400, detail: "Mehmet'in değil" }),
];

const kural = sesKurali({ personelAdlari: PERSONEL, parasutFaturalari: PARASUT, hatirlaticilar: HAM });

// ---------------------------------------------------------------- Ödeme kalemi

test("izin listesi: kayıtlı tür Kira, Fatura (Abonelik); başlıktan tür çıkarılmaz; ham başlıkta tam ad ve maaş kökü yok", () => {
  assert.deepEqual([...IZINLI_TURLER], ["kira", "fatura", "abonelik"]);
  const tamAd = tamAdIcerikDenetimi(PERSONEL);
  const h = (title: string, kind: string, note: string | null = null) => hatirlaticiGorunur({ kind, title, note }, tamAd);
  for (const [t, k] of [
    ["Kira", "kira"],
    ["Su", "fatura"],
    ["Telefon", "fatura"],
    ["Yazılım lisansı", "fatura"],
    ["SGK", "kira"],
    ["Kiraz Market", "fatura"],
    ["Demir doğrama kirası", "kira"],
  ] as const) {
    assert.equal(h(t, k), true, `${k} ${t}`);
  }
  for (const [t, k] of [
    ["Kira", "maas"],
    ["Kira", "odeme"],
    ["Su", "diger"],
    ["Elektrik", "odeme"],
    ["Netflix", "odeme"],
    ["Aidat", "odeme"],
    ["Yazılım lisansı", "vergi"],
    ["SGK", "vergi"],
    ["Telefon avansı", "fatura"],
    ["Kira avansı", "kira"],
    ["Elektrik bordrosu", "fatura"],
    ["Ekim maaşı", "kira"],
    ["Kiraz Demir", "kira"],
    ["Demir, Kiraz - telefon", "fatura"],
    ["Ali Yıldız internet", "fatura"],
  ] as const) {
    assert.equal(h(t, k), false, `${k} ${t}`);
  }
  assert.equal(h("Elektrik", "fatura", "Mehmet Kaya'nın evi"), false, "notta tam ad");
  assert.equal(h("Elektrik", "fatura", "Mehmet'in evi"), true, "notta ad tek başına");
});

test("ödeme: önceki dört turun bütün sızıntı örnekleri gizli; Paraşüt faturaları ve işletme hatırlatıcıları görünür", () => {
  for (const i of SIZINTILAR) assert.equal(kural.odeme(i), false, `${i.kind} ${i.title}`);
  for (const i of GORUNUR) assert.equal(kural.odeme(i), true, `${i.kind} ${i.title}`);
  const { gorunen, gizli } = gorunenOdemeler(kural, [...SIZINTILAR, ...GORUNUR]);
  assert.equal(gizli, SIZINTILAR.length);
  assert.deepEqual(gorunen, GORUNUR);
  assert.equal(gizliNotu(3), "3 kalem bu kanalda gösterilmez (panelde görünür).");
});

test("ödeme: kalemin türü ve başlığı değil kaydın kendisi okunur ('Tümü'de başlık şube etiketli)", () => {
  // Kalemde Tür=Kira, kayıtta Tür=Ödeme: gizli; kalemin başlığı nötr, kayıtta personelin tam adı: gizli
  const a = kalem("Kira", "kira", { amount: 1 });
  HAM.set(a.sourceId, { kind: "odeme", title: "Kira", note: null });
  const b = kalem("Elektrik · Marina", "fatura", { amount: 1 }, "Elektrik Selin Ak");
  assert.equal(kural.odeme(a), false);
  assert.equal(kural.odeme(b), false);
  // Şube etiketi ("· Kirazlı", "· Demir") tam adı tamamlamaz: ham başlıkta "Kiraz" ya da "Demir" tek başına
  const c = kalem("Kiraz Market · Demir", "fatura", { amount: 1 }, "Kiraz Market");
  assert.equal(kural.odeme(c), true);
});

test("tam ad: ad ve soyad birlikte (sıra, noktalama, büyük / küçük harf serbest); soyad ya da şirket adı değil", () => {
  const tamAd = tamAdDenetimi(["Ali Can Yılmaz", "Ali Yıldız"]);
  for (const t of ["Ali Yıldız", "Yıldız Ali", "ALİ YILDIZ", "ali  yildiz.", "Yılmaz Ali", "Ali Can Yılmaz"]) assert.equal(tamAd(t), true, t);
  for (const t of ["Can Yılmaz", "Yıldız", "Yıldız Kuruyemiş", "Ali Yıldız Gıda Ltd", "", null]) assert.equal(tamAd(t), false, String(t));
  assert.equal(tamAdDenetimi([])("Ali Yıldız"), false, "personel yoksa tam ad yok");
});

// ---------------------------------------------------------------- odemeler: asistan kanalı ve MCP

test("odemeler: asistan kanalında yalnız görünenler listede ve toplamda, gizlenenler yalnız sayı; MCP yolunda aynen", () => {
  const items = [...SIZINTILAR, ...GORUNUR];
  const input = odemelerInput.parse({ aralik: "hafta" });
  const { gorunen, gizli } = gorunenOdemeler(kural, items);
  const ses = { ...upcomingPayments({ today: TODAY, items: gorunen, invoiceTermDays: 30 }, input, null, ctx), gizliKalem: { adet: gizli, not: gizliNotu(gizli) } };
  const sesText = JSON.stringify(ses);
  assert.doesNotMatch(sesText, ADLAR);
  assert.doesNotMatch(sesText, TUTARLAR);
  // Gizlenenlerin vadesi de yok: hepsi 2026-12-04, görünenlerden ayrı günde olanlar yok; ayrı bir vade alanı yok
  assert.doesNotMatch(JSON.stringify(ses.gizliKalem), /vade|2026|toplam|tutar/);
  const gorunurToplam = GORUNUR.reduce((a, i) => a + (i.amount ?? 0), 0);
  assert.equal(ses.ozet.hafta.toplam, gorunurToplam, "toplam yalnız görünenler");
  assert.equal(ses.ozet.hafta.adet, GORUNUR.length);
  for (const i of GORUNUR) assert.ok(ses.kalemler.some((k) => k.baslik === i.title && k.tutar === i.amount), `görünür ${i.title}`);
  // MCP ve panel asistanı: izin listesi verilmez, kalemler ve toplam önceki gibi
  const mcp = upcomingPayments({ today: TODAY, items, invoiceTermDays: 30 }, input, null, ctx);
  assert.equal(mcp.kalemler.length, items.length);
  assert.equal(mcp.ozet.hafta.toplam, items.reduce((a, i) => a + (i.amount ?? 0), 0));
  for (const i of items) assert.ok(mcp.kalemler.some((k) => k.baslik === i.title && k.tutar === i.amount), `MCP ${i.title}`);
});

test("ekran kuralı değişmedi: reminderCategory main'deki gibi", () => {
  assert.equal(reminderCategory("maas", "Barista"), "maas");
  assert.equal(reminderCategory("odeme", "Ekim avansı"), "maas");
  assert.equal(reminderCategory("odeme", "Telefon avansı"), "fatura");
  assert.equal(reminderCategory("vergi", "SGK 12.345 ₺ Kasım"), "sgk");
  assert.equal(reminderCategory("odeme", "Aidat"), "kira");
  // Dördüncü doğrulamanın örnekleri ekranda hâlâ işletme kategorisinde (bu kanal reminderCategory'yi kullanmaz)
  assert.equal(reminderCategory("odeme", "Ayşe telefon parası"), "fatura");
  assert.equal(reminderCategory("diger", "Ayşe internet desteği"), "abonelik");
  assert.equal(reminderCategory("odeme", "Su yevmiye"), "fatura");
});

// ---------------------------------------------------------------- tedarikci_ozeti

const inv = (date: string, payable: number, source: "parasut" | "manual", unpaid = true) => ({
  date,
  supplier: "x",
  payable,
  unpaid,
  invoiceNo: null,
  category: "Mal alışı",
  source,
});
function grup(name: string, invoices: ReturnType<typeof inv>[], over: { names?: string[] } = {}) {
  return {
    key: name,
    keys: [name],
    slug: name.toLowerCase().replace(/\W+/g, "-"),
    name,
    names: [name],
    termDays: 30,
    card: null,
    invoices: invoices.map((i) => ({ ...i, supplier: name })),
    summary: { open: invoices.filter((i) => i.unpaid).reduce((a, i) => a + i.payable, 0) },
    account: { open: 99_999, balance: 88_888, credit: 11_111, debtOpen: 77_777, debtOpenCount: 3 },
    cariPayments: [{ date: "2026-11-30", amount: 66_666, method: "elden" as const, items: 1 }],
    ...over,
  };
}

test("tedarikci_ozeti: yalnız Paraşüt faturası olan tedarikçiler, yalnız Paraşüt faturalarıyla; gerisi yalnız sayı; MCP aynen", () => {
  const groups = [
    grup("Avansas", [inv("2026-11-10", 1_111, "parasut"), inv("2026-11-11", 9_191, "manual")]),
    grup("Kaya Un Değirmeni", [inv("2026-11-12", 12_340, "parasut", false)]),
    grup("Kargo", [inv("2026-11-13", 450, "parasut")]),
    grup("Ali Yıldız", [inv("2026-11-14", 17_171, "parasut")]),
    grup("AY Ticaret", [inv("2026-11-15", 17_173, "parasut")], { names: ["AY Ticaret", "Yıldız Ali"] }),
    grup("Elle Girilen Ltd", [inv("2026-11-16", 1_357, "manual")]),
    grup("Süt Çiftliği", []),
  ];
  const t = sesTedarikcileri(kural, groups, TODAY);
  assert.deepEqual(
    t.gorunen.map((g) => g.name),
    ["Avansas", "Kaya Un Değirmeni", "Kargo"],
  );
  assert.equal(t.gizli, 4);
  const input = { baslangic: "2026-01-01", bitis: TODAY, limit: 20 };
  const ses = JSON.stringify(supplierSummary({ today: TODAY, groups: t.gorunen }, input, ctx));
  assert.doesNotMatch(ses, /Ali Yıldız|AY Ticaret|Elle Girilen|Süt Çiftliği|17171|17173|1357|9191/);
  // Cari hesap (faturasız borç, hesaptaki ödeme, ödeme kayıtları) bu kanalda yok
  assert.doesNotMatch(ses, /99999|88888|11111|77777|66666/);
  assert.match(ses, /"ad":"Avansas","faturaSayisi":1,"faturaToplamiKdvDahil":1111/);
  // Adla sorulan gizli tedarikçi bulunamaz
  const tek = supplierSummary({ today: TODAY, groups: t.gorunen }, { ...input, tedarikci: "Ali Yıldız" }, ctx);
  assert.equal("bulunamadi" in tek, true);
  // MCP: bütün tedarikçiler ve cari hesap aynen
  const mcp = JSON.stringify(supplierSummary({ today: TODAY, groups }, input, ctx));
  for (const n of ["Ali Yıldız", "AY Ticaret", "Elle Girilen Ltd", "Süt Çiftliği"]) assert.ok(mcp.includes(`"ad":${JSON.stringify(n)}`), `MCP ${n}`);
  assert.match(mcp, /99999/);
});

// ---------------------------------------------------------------- ay_ozeti

const data: SeedData = JSON.parse(read("tests/fixtures/baslangic/veri.json"));
const base: Dataset = { ...datasetFromSeed(data), currentMonth: "2026-10" };
const AY_ALANLARI = ["ay", "ayAdi", "durum", "ciroKdvHaric", "malMaliyeti", "malMaliyetiOraniYuzde", "toplamGider", "kar", "karMarjiYuzde", "not", "panelAdresi"];

/** Nesnenin bütün sayıları (iç içe) */
function sayilar(v: unknown, out: number[] = []): number[] {
  if (typeof v === "number") out.push(v);
  else if (Array.isArray(v)) for (const x of v) sayilar(x, out);
  else if (v && typeof v === "object") for (const x of Object.values(v)) sayilar(x, out);
  return out;
}

test("ay_ozeti: yalnız ciro, mal maliyeti, toplam gider, kâr ve marj; personel sayısından bağımsız kırılım yok; MCP aynen", () => {
  const tam = base.staff.filter((x) => !isPartTime(x));
  for (const staff of [[tam[0]], base.staff, []]) {
    const model = createModel({ ...base, staff });
    const mcp = monthSummary(model, "2026-09", ctx);
    const g = mcp.gerceklesen!;
    for (const k of ["personel", "kira", "genel", "faturalar", "komisyon"]) assert.ok(k in g, `MCP ${k} aynen`);
    assert.ok(mcp.hesap.some((h) => h.startsWith("Giderler = ")), "MCP hesap satırları aynen");
    const ses = sesAyOzeti(mcp);
    assert.deepEqual(Object.keys(ses).sort(), [...AY_ALANLARI].sort());
    assert.equal(ses.ciroKdvHaric, g.toplamCiroKdvHaric);
    assert.equal(ses.toplamGider, g.toplamGider);
    assert.equal(ses.kar, g.kar);
    assert.equal(ses.malMaliyetiOraniYuzde, Math.round((g.malMaliyeti / g.toplamCiroKdvHaric!) * 1000) / 10);
    const text = JSON.stringify(ses);
    assert.doesNotMatch(text, /personel|kira|genel|faturalar|komisyon|Giderler =|hesap/i);
    const gizliler = [g.personel, g.kira, g.genel, g.faturalar, g.komisyon].filter((x) => x > 0);
    for (const x of gizliler) assert.equal(sayilar(ses).some((y) => Math.abs(y - x) < 0.005), false, `${x} yok`);
  }
});

test("ay_ozeti süren ay: yalnız tek sayı ay sonu kâr tahmini (tahmin notları, kalan sabit gider ve tahmin edilen kalemler yok)", () => {
  const model = createModel(base);
  const mcp = monthSummary(model, "2026-10", { ...ctx, now: new Date("2026-10-20T12:00:00+03:00") });
  assert.equal(mcp.durum, "suruyor");
  const ses = sesAyOzeti(mcp);
  assert.ok("aySonuTahminiKar" in ses);
  assert.equal(ses.aySonuTahminiKar, mcp.tahmin?.aySonuKar?.orta ?? null);
  const text = JSON.stringify(ses);
  assert.doesNotMatch(text, /notlar|PERSONEL|Ayın kalan sabit gideri|Tahmin edilen kalemler|temkinli|iyimser|basaBas/);
  for (const n of mcp.tahmin?.notlar ?? []) assert.equal(text.includes(n), false, n);
  // Biten ayda tahmin alanı yok
  assert.equal("aySonuTahminiKar" in sesAyOzeti(monthSummary(model, "2026-09", ctx)), false);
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

test("nakit planı: asistan kanalında yalnız haftalık net, hafta sonu bakiyesi ve eksi hafta; not ve ad yok; MCP aynen", () => {
  const plan = buildCashPlan({ ...planInput(1), fixedNames: [] });
  const input = odemelerInput.parse({ aralik: "hafta", nakitPlani: true });
  const mcp = upcomingPayments({ today: "2026-10-22", items: [], invoiceTermDays: 30 }, input, { plan, komisyon: 0.025, acikGun: 30 }, ctx);
  const notlar = mcp.nakitPlani!.notlar;
  assert.ok(notlar.some((n) => /^Maaşlar: 1 kişinin net maaşı .*28\.000/.test(n)), `MCP maaş notu aynen: ${notlar.join(" | ")}`);
  const ses = sesNakitPlani(mcp.nakitPlani!)!;
  assert.deepEqual(Object.keys(ses).sort(), ["eksiHaftaVar", "haftalar", "not"]);
  for (const w of ses.haftalar) assert.deepEqual(Object.keys(w).sort(), ["aralik", "baslik", "haftaSonuBakiye", "netTutar"]);
  assert.equal(ses.haftalar.length, mcp.nakitPlani!.haftalar.length);
  mcp.nakitPlani!.haftalar.forEach((w, k) => assert.equal(ses.haftalar[k].netTutar, Math.round((w.gelen - w.giden) * 100) / 100));
  const text = JSON.stringify(ses);
  assert.doesNotMatch(text, /Maaş|SGK|28\.000|10\.765|kişi/);
  // Bakiye yok: birikimli net; maaş haftası eksiye düşürür
  assert.equal(ses.eksiHaftaVar, true);
  assert.equal(sesNakitPlani(null), null);
  const artı = sesNakitPlani({ ...mcp.nakitPlani!, haftalar: [{ baslik: "Bu hafta", aralik: "x", gelen: 10, giden: 5, haftaSonu: 100 }] })!;
  assert.equal(artı.eksiHaftaVar, false);
});

// ---------------------------------------------------------------- bekleyen_isler

test("bekleyen_isler: hatırlatıcılar yalnız sayı ve saat; zil yalnız başlık başlık sayı", () => {
  const out = {
    basliklar: [{ baslik: "Onaylar", satirlar: [{ baslik: "Ayşe avans istedi 3.000 ₺" }, { baslik: "Ali izin" }] }],
    hatirlaticilarim: [
      { baslik: "Mehmet'e 3.000 ₺ avans", gun: "2026-12-01", saat: null },
      { baslik: "Süt siparişi", gun: TODAY, saat: "10:30" },
      { baslik: "Barista görüşmesi", gun: TODAY, saat: "09:00" },
    ],
  };
  const ses = sesBekleyenIsler(out, TODAY);
  assert.deepEqual(ses, { zil: [{ baslik: "Onaylar", adet: 2 }], hatirlaticilarim: { adet: 3, gecikmis: 1, bugun: 2, saatler: ["09:00", "10:30"] } });
  assert.doesNotMatch(JSON.stringify(ses), /Mehmet|Ayşe|Ali|Barista|Süt|3\.000|avans/);
});

// ---------------------------------------------------------------- Kaynak bekçileri

test("kaynak: izin listesi yalnız asistan kanalında (sesKanali); MCP sunucusu ve panel asistanı vermez; sözcük listesi yok", () => {
  const tools = read("src/server/mcp/tools.ts");
  assert.match(tools, /return ctx\.sesKanali \? sesKurali\(await ctx\.sesKanali\(\)\) : null;/);
  assert.match(tools, /return ctx\.sesKanali \? \{ \.\.\.sesAyOzeti\(summary\) \} : \{ \.\.\.summary \};/);
  assert.match(tools, /const items = liste \? liste\.gorunen : up\.items;/);
  assert.match(tools, /const ledger = t \? \{ \.\.\.full, groups: t\.gorunen \} : full;/);
  assert.doesNotMatch(read("src/server/mcp/server.ts"), /sesKanali|kisisel-ucret/);
  const reads = read("src/server/assistant-reads/index.ts");
  assert.match(reads, /return todayFor\(user\);/, "panel asistanının Bugün'ü izin listesiz");
  assert.match(reads, /return pendingFor\(user, loadPanelNotifications\);/, "panel asistanının bekleyen işleri aynen");
  const ses = read("src/server/asistan-ses/varsayilan.ts");
  assert.match(ses, /sesKanali: sesIzinleri/);
  assert.match(ses, /todayFor\(ben, \{ ses: sesKurali\(await sesIzinleri\(\)\) \}\)/);
  assert.match(ses, /sesBekleyenIsler\(out, todayTR\(c\.now\)\)/);
  // Ekrandaki ikon ve tür kuralı bu modülü kullanmaz; modülde ücret sözcüğü listesi yok
  assert.doesNotMatch(read("src/lib/reminders.ts"), /kisisel-ucret/);
  assert.doesNotMatch(read("src/lib/kisisel-ucret.ts"), /yevmiye|ikramiye|harclik|tazminat|stajyer/);
  // İzin kararı başlık sezgisini kullanmaz
  assert.doesNotMatch(read("src/lib/kisisel-ucret.ts"), /import[^;]*reminderCategory/);
});
