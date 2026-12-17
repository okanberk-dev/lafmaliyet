// Sabit giderin kalem kartında seçilen grubu ve kira stopajı işareti (DP7, 18 Aralık 2026; src/lib/fixed-expense-choices.ts):
// - seçimi olmayan kalem (göç 0143'ten önceki bütün kalemler: sütunlar boş eklenir) DP7'den önceki kuralla, addan bulunur:
//   kural eski koddan kopyalanan başvuruyla her adda ve bölümde karşılaştırılır;
// - seçim addan önce gelir; seçim değişince "Para nereye gitti?"de yalnız o kalemin tutarı grup değiştirir, kâr ve toplam
//   değişmez; kira stopajı işareti yalnız çift sayım uyarısını değiştirir;
// - kartın önerisi ad ve bölüm değiştikçe yenilenir, kayıtlı seçim yenilenmez; "Kira stopajı kalemi" yalnız Türkiye'de ve
//   gerektiğinde sorulur; işlem geçmişi yalnız değişen seçimi yazar.
// Çalıştırma: npx tsx --test tests/sabit-gider-secimleri.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { createModel, stopajKey } from "../src/lib/calc/engine";
import { alerts, fixedCostsForMonth } from "../src/lib/calc/insights";
import type { Dataset, FixedExpense, FixedSection } from "../src/lib/calc/types";
import { PANEL_GROUP_KEYWORDS, type PanelFixedGroup } from "../src/lib/constants";
import {
  fixedChoicesLog,
  isRentStopajItem,
  panelGroupGuess,
  panelGroupOf,
  rentStopajAsked,
  rentStopajItemGuess,
  shownFixedChoices,
} from "../src/lib/fixed-expense-choices";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

// Pencerenin eylemleri "server-only" içe aktarır: gerçek çizim testinde boş modülle değiştirilir
{
  const r = createRequire(import.meta.url);
  const p = r.resolve("server-only");
  r.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
}

const root = join(__dirname, "..");
const data: SeedData = JSON.parse(readFileSync(join(root, "tests/fixtures/baslangic/veri.json"), "utf8"));
const baslangic: Dataset = datasetFromSeed(data);
const SECTIONS: FixedSection[] = ["personel", "faturalar", "kira", "genel"];

// ---------------------------------------------------------------- DP7'den önceki kural (14d054dd'deki kod, başvuru)

function eskiFoldKey(s: string): string {
  return s.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFKD").replace(/[̀-ͯ]/g, "");
}
function eskiPanelGroupOf(fe: { name: string; section: FixedSection; panelGroup?: PanelFixedGroup | null }): PanelFixedGroup {
  if (fe.panelGroup) return fe.panelGroup;
  const n = eskiFoldKey(fe.name);
  if (PANEL_GROUP_KEYWORDS.reklam.test(n)) return "reklam";
  if (fe.section === "kira") return PANEL_GROUP_KEYWORDS.kira.test(n) && !PANEL_GROUP_KEYWORDS.notKira.test(n) ? "kira" : "diger";
  if (fe.section === "personel") return PANEL_GROUP_KEYWORDS.notPersonel.test(n) ? "diger" : "personel";
  return "diger";
}
const eskiIsRentStopajItem = (f: { name: string }) => /kira\s*stopaj/.test(f.name.toLocaleLowerCase("tr-TR"));

/** Eşik durumlar: büyük / küçük harf, Türkçe İ ve I, aksanlar, tam genişlik harf, boşluklar, kelime içi eşleşme */
const ADLAR = [
  ...new Set([
    ...baslangic.fixedExpenses.map((f) => f.name),
    "Kira",
    "KİRA",
    "KIRA",
    "kira",
    "Dükkan kirası",
    "Depo Kirası (Marina)",
    "Ortak gider avansı (Opera)",
    "Site aidatı / kira",
    "Kira avansı",
    "Kira stopajı",
    "KİRA STOPAJI",
    "Kira  stopaj farkı",
    "kirastopaj",
    "Stopaj (kira)",
    "Muhtasar - dükkan",
    "Muhasebeci",
    "MALİ MÜŞAVİR",
    "Mali Musavir",
    "Avukat",
    "Hukuk danışmanı",
    "Danışmanlık",
    "Part-time çalışan",
    "Personel yemeği",
    "Instagram reklamı",
    "INSTAGRAM REKLAMI",
    "Reklâm",
    "Sosyal medya yönetimi",
    "Tanıtım",
    "TANITIM",
    "Sponsorluk",
    "TikTok",
    "Facebook",
    "Google Ads",
    "Meta Ads",
    "Influencer",
    "İnfluencer",
    "ＲＥＫＬＡＭ",
    "Elektrik",
    "İlaçlama (Kılavuz IPM)",
    "Güvenlik",
    "",
    "   ",
  ]),
];

test("seçimi olmayan kalem: grup ve kira stopajı işareti DP7'den önceki kuralla aynı (her ad, her bölüm)", () => {
  let n = 0;
  for (const name of ADLAR)
    for (const section of SECTIONS) {
      const eski = eskiPanelGroupOf({ name, section });
      assert.equal(panelGroupGuess(name, section), eski, `${JSON.stringify(name)} / ${section}: öneri`);
      // Göçten önceki kalemde alan yok (undefined) ya da göçten sonra boş (null)
      assert.equal(panelGroupOf({ name, section }), eski, `${JSON.stringify(name)} / ${section}: alan yok`);
      assert.equal(panelGroupOf({ name, section, panelGroup: null }), eski, `${JSON.stringify(name)} / ${section}: boş`);
      n++;
    }
  for (const name of ADLAR) {
    assert.equal(rentStopajItemGuess(name), eskiIsRentStopajItem({ name }), `${JSON.stringify(name)}: stopaj önerisi`);
    assert.equal(isRentStopajItem({ name }), eskiIsRentStopajItem({ name }), `${JSON.stringify(name)}: alan yok`);
    assert.equal(isRentStopajItem({ name, rentStopajItem: null }), eskiIsRentStopajItem({ name }), `${JSON.stringify(name)}: boş`);
  }
  assert.ok(n > 150, "yeterince ad");
  // Başvuru boşa karşılaştırmıyor: dört grup da ve iki stopaj sonucu da çıkıyor
  assert.deepEqual(new Set(ADLAR.flatMap((a) => SECTIONS.map((s) => panelGroupGuess(a, s)))), new Set(["kira", "personel", "reklam", "diger"]));
  assert.deepEqual(new Set(ADLAR.map(rentStopajItemGuess)), new Set([true, false]));
});

test("seçim addan önce gelir: grup ve kira stopajı işareti kalemin kendi değeri", () => {
  assert.equal(panelGroupOf({ name: "Elektrik", section: "faturalar", panelGroup: "reklam" }), "reklam");
  assert.equal(panelGroupOf({ name: "Instagram reklamı", section: "genel", panelGroup: "diger" }), "diger");
  assert.equal(panelGroupOf({ name: "Kira", section: "kira", panelGroup: "personel" }), "personel");
  assert.equal(isRentStopajItem({ name: "Kira stopajı", rentStopajItem: false }), false);
  assert.equal(isRentStopajItem({ name: "Muhtasar - dükkan", rentStopajItem: true }), true);
});

// ---------------------------------------------------------------- Raporlar

const AY = "2026-09";
const withFixed = (id: number, patch: Partial<FixedExpense>, extra: FixedExpense[] = []): Dataset => ({
  ...baslangic,
  fixedExpenses: [...baslangic.fixedExpenses.map((f) => (f.id === id ? { ...f, ...patch } : f)), ...extra],
});
const flowOf = (ds: Dataset) => Object.fromEntries(fixedCostsForMonth(createModel(ds), AY).flow.map((l) => [l.key, l.amount]));
const close = (a: number, b: number, msg: string, eps = 0.005) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} ≠ ${b}`);

test("Para nereye gitti: grup seçimi değişince yalnız o kalemin tutarı grup değiştirir; kâr ve toplam aynı", () => {
  const model = createModel(baslangic);
  const once = fixedCostsForMonth(model, AY);
  // Addan "Diğer" sayılan, bu ay tutarı olan bir kalem
  const kalem = baslangic.fixedExpenses.find((f) => panelGroupOf(f) === "diger" && (once.lines.find((l) => l.key === `fixed:${f.id}`)?.value ?? 0) > 0)!;
  assert.ok(kalem, "Diğer grubunda tutarı olan kalem");
  const tutar = once.lines.find((l) => l.key === `fixed:${kalem.id}`)!.value;
  // Seçim addan bulunanla aynıysa hiçbir şey değişmez
  assert.deepEqual(fixedCostsForMonth(createModel(withFixed(kalem.id, { panelGroup: "diger" })), AY), once);
  const ds = withFixed(kalem.id, { panelGroup: "reklam" });
  const sonra = fixedCostsForMonth(createModel(ds), AY);
  const a = Object.fromEntries(once.flow.map((l) => [l.key, l.amount]));
  const b = flowOf(ds);
  close(b.reklam, a.reklam + tutar, "Reklam kalemin tutarı kadar artar");
  close(b.diger, a.diger - tutar, "Diğer o kadar azalır");
  close(b.kira, a.kira, "Kira aynı");
  close(b.personel, a.personel, "Personel aynı");
  assert.equal(sonra.total, once.total, "sabit gider toplamı aynı");
  assert.ok(sonra.flow.find((l) => l.key === "reklam")!.items.includes(kalem.name), "kalem Reklam'ın kalemlerinde");
  // Öbür satırların grubu ve tutarı aynı; değişen yalnız kalemin satırı
  const fark = sonra.lines.filter((l, i) => JSON.stringify(l) !== JSON.stringify(once.lines[i])).map((l) => l.key);
  assert.deepEqual(fark, [`fixed:${kalem.id}`]);
  // Gelir-gider ve kâr grubu görmez
  const pm0 = model.pnlMonth(AY);
  const pm1 = createModel(ds).pnlMonth(AY);
  assert.deepEqual([...pm1.cells], [...pm0.cells]);
  assert.equal(pm1.profit, pm0.profit);
});

test("Para nereye gitti: seçimi olmayan veri kümesi (göçten önceki kalemler) boş seçimle bayt bayt aynı", () => {
  const bos = { ...baslangic, fixedExpenses: baslangic.fixedExpenses.map((f) => ({ ...f, panelGroup: null, rentStopajItem: null })) };
  for (const ay of ["2026-07", "2026-08", "2026-09", "2026-10"]) {
    assert.equal(JSON.stringify(fixedCostsForMonth(createModel(bos), ay)), JSON.stringify(fixedCostsForMonth(createModel(baslangic), ay)), ay);
  }
});

test("kira stopajı kalemi: işaret çift sayım uyarısını açar ya da kapatır; seçilmemişse addan; tutar değişmez", () => {
  const kira = baslangic.fixedExpenses.find((f) => f.name === "Kira")!;
  const resmi: Partial<FixedExpense> = { landlordType: "sahis", officialAmount: 100_000, officialBasis: "brut", prorate: false };
  const ek = (patch: Partial<FixedExpense>): FixedExpense => ({ ...kira, id: 900, amount: 20_000, officialAmount: null, landlordType: null, sortOrder: 99, ...patch });
  const hucre = (extra: FixedExpense[]) => createModel(withFixed(kira.id, resmi, extra)).pnlMonth(AY).cells.get(stopajKey(kira.id))!;
  const uyari = (extra: FixedExpense[]) => alerts(createModel(withFixed(kira.id, resmi, extra)), AY).some((a) => /stopajı iki kez/.test(a.title));
  const temel = hucre([]);
  assert.equal(temel.warn, undefined);
  // Addan: "Kira stopajı" adlı kalem uyarır (DP7'den önceki gibi)
  assert.match(hucre([ek({ name: "Kira stopajı" })]).warn ?? "", /"Kira stopajı" sabit gideri de sayılıyor/);
  assert.equal(uyari([ek({ name: "Kira stopajı" })]), true);
  // Kartta "değil" seçilmiş "Kira stopajı" uyarmaz
  assert.equal(hucre([ek({ name: "Kira stopajı", rentStopajItem: false })]).warn, undefined);
  assert.equal(uyari([ek({ name: "Kira stopajı", rentStopajItem: false })]), false);
  // Adı başka ama kartta işaretli kalem uyarır
  assert.match(hucre([ek({ name: "Muhtasar - dükkan", rentStopajItem: true })]).warn ?? "", /"Muhtasar - dükkan" sabit gideri de sayılıyor/);
  assert.equal(hucre([ek({ name: "Muhtasar - dükkan" })]).warn, undefined, "işaretsiz ve adı uymayan uyarmaz");
  // Stopaj hücresinin tutarı her durumda aynı
  for (const x of [[], [ek({ name: "Kira stopajı" })], [ek({ name: "Muhtasar - dükkan", rentStopajItem: true })]]) assert.equal(hucre(x).value, temel.value);
});

// ---------------------------------------------------------------- Kart

test("kart: öneri ad ve bölüm değiştikçe yenilenir; kayıtlı ya da değiştirilmiş seçim yenilenmez", () => {
  const yeni = { panelGroup: null, rentStopajItem: null };
  assert.deepEqual(shownFixedChoices({ ...yeni, name: "", section: "genel" }), { panelGroup: "diger", groupSuggested: true, rentStopajItem: false, stopajSuggested: true });
  assert.equal(shownFixedChoices({ ...yeni, name: "Instagram reklamı", section: "genel" }).panelGroup, "reklam");
  assert.equal(shownFixedChoices({ ...yeni, name: "Kira", section: "genel" }).panelGroup, "diger");
  assert.equal(shownFixedChoices({ ...yeni, name: "Kira", section: "kira" }).panelGroup, "kira", "bölüm değişince öneri de");
  assert.equal(shownFixedChoices({ ...yeni, name: "Muhasebeci", section: "personel" }).panelGroup, "diger");
  assert.equal(shownFixedChoices({ ...yeni, name: "Kira stopajı", section: "kira" }).rentStopajItem, true);
  // Seçim: ad ve bölüm değişse de aynı, öneri değil
  const secili = { panelGroup: "reklam" as const, rentStopajItem: false };
  for (const [name, section] of [["Kira", "kira"], ["Muhasebeci", "personel"], ["Kira stopajı", "genel"]] as const) {
    assert.deepEqual(shownFixedChoices({ ...secili, name, section }), { panelGroup: "reklam", groupSuggested: false, rentStopajItem: false, stopajSuggested: false });
  }
});

test("kart: kira stopajı kalemi yalnız Türkiye'de, resmi kirası olmayan kira kaleminde ya da kalem stopaj sayılıyorsa sorulur", () => {
  const sor = (yabanci: boolean, section: FixedSection, officialRent: boolean, rentStopajItem: boolean) => rentStopajAsked({ yabanci, section, officialRent, rentStopajItem });
  assert.equal(sor(false, "kira", false, false), true, "kira bölümü, resmi kira yok");
  assert.equal(sor(false, "kira", true, false), false, "resmi kiralı kalem stopajın kaynağı");
  assert.equal(sor(false, "genel", false, false), false);
  assert.equal(sor(false, "faturalar", false, false), false);
  assert.equal(sor(false, "personel", false, false), false);
  assert.equal(sor(false, "genel", false, true), true, "stopaj sayılan kalemde kaldırılabilsin");
  assert.equal(sor(false, "kira", true, true), true);
  for (const s of SECTIONS) for (const r of [true, false]) assert.equal(sor(true, s, false, r), false, `yabancı şube: ${s}`);
});

test("işlem geçmişi: yalnız değişen seçim yazılır (addan bulunan dahil)", () => {
  // Yeni kalem: öneriyle aynıysa yazılmaz
  assert.equal(fixedChoicesLog(null, { name: "Instagram reklamı", section: "genel" }), "");
  assert.equal(fixedChoicesLog(null, { name: "Instagram reklamı", section: "genel", panelGroup: "reklam", rentStopajItem: false }), "");
  assert.equal(fixedChoicesLog(null, { name: "Elektrik", section: "faturalar", panelGroup: "reklam" }), " · Genel bakış grubu: Reklam");
  assert.equal(fixedChoicesLog(null, { name: "Muhtasar", section: "kira", rentStopajItem: true }), " · kira stopajı kalemi");
  // Düzenleme: boştan aynı değere geçmek bir şey değiştirmez
  const once = { name: "Kira", section: "kira" as const, panelGroup: null, rentStopajItem: null };
  assert.equal(fixedChoicesLog(once, { ...once, panelGroup: "kira", rentStopajItem: false }), "");
  assert.equal(fixedChoicesLog(once, { ...once, panelGroup: "diger" }), " · Genel bakış grubu: Diğer sabit giderler");
  assert.equal(fixedChoicesLog({ ...once, name: "Kira stopajı" }, { ...once, name: "Kira stopajı", rentStopajItem: false }), " · kira stopajı kalemi değil");
  // Seçimsiz kalemin adı değişince addan bulunan grup değişir: yazılır
  assert.equal(fixedChoicesLog({ name: "Reklam ajansı", section: "genel" }, { name: "Ajans", section: "genel" }), " · Genel bakış grubu: Diğer sabit giderler");
  // Kayıtlı seçimde ad değişmesi grubu değiştirmez
  assert.equal(fixedChoicesLog({ name: "Reklam ajansı", section: "genel", panelGroup: "reklam" }, { name: "Ajans", section: "genel", panelGroup: "reklam" }), "");
});

test("pencere (gerçek çizim): seçimsiz kalemde addan öneri ve notu; kayıtlı seçimde not yok; kira stopajı işareti gerektiğinde", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const { FixedDialog } = await import("../src/app/panel/giderler/expenses-client");
  const base = {
    id: 1,
    note: "",
    amount: 1000,
    monthly: 1000,
    stopaj: 0,
    history: [{ fromMonth: null, versionId: null, period: "aylik" as const, amount: 1000 }],
    section: "genel" as FixedSection,
    period: "aylik" as const,
    vatRate: null,
    officialAmount: null as number | null,
    officialBasis: null,
    landlordType: null,
    taxWithholding: null,
    prorate: true,
    startMonth: null,
    endMonth: null,
    status: "active" as const,
    inRangeNow: true,
    valueMonth: "2026-12",
    deleteBlocker: null,
    branchId: null,
    branchName: null,
    panelGroup: null as PanelFixedGroup | null,
    rentStopajItem: null as boolean | null,
  };
  const noop = () => undefined;
  const ciz = (row: (typeof base & { name: string }) | null) =>
    renderToStaticMarkup(
      createElement(FixedDialog, {
        row,
        branches: { options: [], fallback: "" },
        defaultSection: "genel",
        onClose: noop,
        onSaved: noop,
        onDelete: noop,
        onStop: noop,
        onResume: noop,
        onUnstop: noop,
        onUndo: noop,
        acikGun: 30,
        currentMonth: "2026-12",
        closed: [],
        months: ["2026-12"],
      }),
    );
  const grup = (html: string) => {
    const sec = html.match(/<label[^>]*for="([^"]+)"[^>]*>Genel bakış grubu/);
    assert.ok(sec, "Genel bakış grubu alanı");
    const kutu = html.slice(html.indexOf(`id="${sec[1]}"`)).split("</select>")[0];
    return [...kutu.matchAll(/<option value="([^"]+)" selected=""/g)].map((m) => m[1]);
  };
  const ONERI = /Kalemin adından önerildi; değiştirebilirsiniz\./;
  const anahtar = (html: string) => html.match(/role="switch"[^>]*aria-label="Kira stopajı kalemi"|aria-label="Kira stopajı kalemi"[^>]*role="switch"/)?.[0] ?? null;

  // Seçimsiz (göçten önceki) kalem: addan bulunan grup seçili, not var
  const reklam = ciz({ ...base, name: "Instagram reklamı" });
  assert.deepEqual(grup(reklam), ["reklam"]);
  assert.match(reklam, ONERI);
  assert.equal(anahtar(reklam), null, "genel bölümde, işaretsiz kalemde kira stopajı sorulmaz");
  // Kayıtlı seçim: addan bağımsız, not yok
  const secili = ciz({ ...base, name: "Instagram reklamı", panelGroup: "diger" });
  assert.deepEqual(grup(secili), ["diger"]);
  assert.doesNotMatch(secili, ONERI);
  // Yeni kalem: boş adla Diğer önerilir
  const yeni = ciz(null);
  assert.deepEqual(grup(yeni), ["diger"]);
  assert.match(yeni, ONERI);
  // Kira bölümünde resmi kirası olmayan "Kira stopajı": işaret sorulur, addan açık, not var
  const stopaj = ciz({ ...base, name: "Kira stopajı", section: "kira" });
  assert.match(anahtar(stopaj) ?? "", /aria-checked="true"/);
  assert.match(stopaj, /Bu kalem kira stopajının kendisi[^<]*Kalemin adından önerildi\./);
  // Kayıtlı "değil": kapalı, not yok
  const degil = ciz({ ...base, name: "Kira stopajı", section: "kira", rentStopajItem: false });
  assert.match(anahtar(degil) ?? "", /aria-checked="false"/);
  assert.match(degil, />Kira stopajı değil\.</);
  // Resmi kiralı kira kalemi stopajın kaynağı: sorulmaz; işaretli genel kalemde sorulur (kaldırılabilsin)
  assert.equal(anahtar(ciz({ ...base, name: "Kira", section: "kira", officialAmount: 100_000 })), null);
  assert.match(anahtar(ciz({ ...base, name: "Muhtasar", section: "genel", rentStopajItem: true })) ?? "", /aria-checked="true"/);
});
