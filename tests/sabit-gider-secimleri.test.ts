// Sabit giderin kalem kartında seçilen grubu ve kira stopajı işareti (DP7, 18 Aralık 2026; src/lib/fixed-expense-choices.ts):
// - seçimi olmayan kalem (göç 0143'ten önceki bütün kalemler: sütunlar boş eklenir) DP7'den önceki kuralla, addan bulunur:
//   kural eski koddan kopyalanan başvuruyla her adda ve bölümde karşılaştırılır;
// - seçim addan önce gelir; seçim değişince "Para nereye gitti?"de yalnız o kalemin tutarı grup değiştirir, kâr ve toplam
//   değişmez; kira stopajı işareti yalnız çift sayım uyarısını değiştirir;
// - kartın önerisi ad ve bölüm değiştikçe yenilenir, kayıtlı seçim yenilenmez; "Kira stopajı kalemi" yalnız Türkiye'de ve
//   gerektiğinde sorulur; işlem geçmişi yalnız değişen seçimi yazar;
// - bağımsız inceleme (18 Aralık): anahtar kapatılınca yerinde kalır ve Kaydet "değil" gönderir (pencere gerçek olaylarla
//   oynatılır: tıklamadan sonraki çizim ve eyleme giden yük); yabancı para birimli şubede grup alanının açıklaması
//   Harcamalar'daki etkisini söyler; Genel bakış balonunun grup açıklamaları "grubu seçilmedikçe" der (yalnız panel: model,
//   çalışma kitabı ve dışa aktarım eski açıklamayı taşır, para altını değişmez).
// Çalıştırma: npx tsx --test tests/sabit-gider-secimleri.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { createModel, stopajKey } from "../src/lib/calc/engine";
import { alerts, fixedCostsForMonth } from "../src/lib/calc/insights";
import type { Dataset, FixedExpense, FixedSection } from "../src/lib/calc/types";
import { PANEL_FIXED_GROUPS, PANEL_GROUP_KEYWORDS, type PanelFixedGroup } from "../src/lib/constants";
import {
  fixedChoiceForm,
  fixedChoicesLog,
  isRentStopajItem,
  panelFlowInfo,
  panelGroupGuess,
  panelGroupOf,
  rentStopajAsked,
  rentStopajItemGuess,
  shownFixedChoices,
} from "../src/lib/fixed-expense-choices";
import { datasetFromSeed, type SeedData } from "./fixtures/baslangic";

import { turkceKaynak } from "./helpers/turkce-kaynak";

/** Pencerenin Kaydet'te eyleme gönderdiği yükler (sırayla) */
const KAYITLAR: unknown[] = [];

// Pencerenin eylemleri "server-only" içe aktarır: gerçek çizim testinde boş modülle değiştirilir. Sabit gider eylemleri
// (src/server/actions/costs.ts) yerine yükü saklayan taklit: Kaydet'in gönderdiği yük okunur, veritabanına gidilmez
{
  const r = createRequire(import.meta.url);
  const p = r.resolve("server-only");
  r.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
  const c = r.resolve("../src/server/actions/costs");
  const tamam = async () => ({ ok: true, data: { id: 1 } });
  const exports = {
    __esModule: true,
    saveFixedExpense: async (yuk: unknown) => (KAYITLAR.push(yuk), tamam()),
    deleteFixedExpense: tamam,
    deleteFixedExpenseVersion: tamam,
    deleteInvestment: tamam,
    endFixedExpense: tamam,
    saveInvestment: tamam,
  };
  r.cache[c] = { id: c, filename: c, loaded: true, exports } as unknown as NodeJS.Module;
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

test("kart: kira stopajı kalemi yalnız Türkiye'de, resmi kirası olmayan kira kaleminde ya da kalem stopaj sayılıyorsa (açılışta, şimdi ya da seçimle) sorulur", () => {
  const sor = (yabanci: boolean, section: FixedSection, officialRent: boolean, shown: boolean, atOpen = false, chosen: boolean | null = null) =>
    rentStopajAsked({ yabanci, section, officialRent, shown, atOpen, chosen });
  assert.equal(sor(false, "kira", false, false), true, "kira bölümü, resmi kira yok");
  assert.equal(sor(false, "kira", true, false), false, "resmi kiralı kalem stopajın kaynağı");
  assert.equal(sor(false, "genel", false, false), false);
  assert.equal(sor(false, "faturalar", false, false), false);
  assert.equal(sor(false, "personel", false, false), false);
  assert.equal(sor(false, "genel", false, true), true, "stopaj sayılan kalemde kaldırılabilsin");
  assert.equal(sor(false, "kira", true, true), true);
  // Soru anahtarın o anki değerine bağlı değil: kapatılınca (gösterilen false) açılıştaki değer ya da dokunulmuş seçim tutar
  assert.equal(sor(false, "genel", false, false, true, false), true, "açılışta stopaj sayılan kalem kapatıldı");
  assert.equal(sor(false, "faturalar", false, false, false, false), true, "yeni kalemde addan açılan anahtar kapatıldı");
  assert.equal(sor(false, "kira", true, false, true, false), true, "işaretli kira kalemine resmi kira yazıldı, anahtar kapatıldı");
  assert.equal(sor(false, "genel", false, false, true, null), true, "açılışta stopaj sayılan kalemin adı değişti, anahtara dokunulmadı");
  assert.equal(sor(false, "personel", false, false, false, null), false, "dokunulmamış, stopaj sayılmayan kalem");
  for (const s of SECTIONS)
    for (const r of [true, false]) for (const c of [true, false, null]) assert.equal(sor(true, s, false, r, r, c), false, `yabancı şube: ${s}`);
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

// ---------------------------------------------------------------- pencere (gerçek çizim)

/** Pencereye verilen kalem satırı (Giderler'in FixedRow'u); seçimler boş = göçten önceki kalem */
const BASE_ROW = {
  id: 1,
  name: "",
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
type Satir = typeof BASE_ROW;
const noop = () => undefined;
const pencereProps = (row: Satir | null) => ({
  row,
  branches: { options: [], fallback: "" },
  defaultSection: "genel" as FixedSection,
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
});
/** "Kira stopajı kalemi" anahtarı (yoksa null) */
const anahtar = (html: string) => html.match(/role="switch"[^>]*aria-label="Kira stopajı kalemi"|aria-label="Kira stopajı kalemi"[^>]*role="switch"/)?.[0] ?? null;
/** "Genel bakış grubu" kutusunda seçili değer(ler) */
const grup = (html: string) => {
  const sec = html.match(/<label[^>]*for="([^"]+)"[^>]*>Genel bakış grubu/);
  assert.ok(sec, "Genel bakış grubu alanı");
  const kutu = html.slice(html.indexOf(`id="${sec[1]}"`)).split("</select>")[0];
  return [...kutu.matchAll(/<option value="([^"]+)" selected=""/g)].map((m) => m[1]);
};
const ONERI = /Kalemin adından önerildi; kaydedince bu grup saklanır\./;

/** React öğe ağacında koşulu tutan ilk öğenin props'u (children ve öğe taşıyan öbür props'lar dahil) */
function bul(el: unknown, ok: (props: Record<string, unknown>, type: unknown) => boolean): Record<string, unknown> | null {
  if (Array.isArray(el)) {
    for (const x of el) {
      const r = bul(x, ok);
      if (r) return r;
    }
    return null;
  }
  if (!el || typeof el !== "object" || !("props" in el) || !("type" in el)) return null;
  const props = (el as { props: Record<string, unknown> }).props;
  if (ok(props, (el as { type: unknown }).type)) return props;
  for (const v of Object.values(props)) {
    const r = bul(v, ok);
    if (r) return r;
  }
  return null;
}

/** Kullanıcının yaptığı bir şey: o anki pencere ağacında bir öğenin olayını çağırır */
type Eylem = (agac: unknown) => void;
const anahtariKapat: Eylem = (agac) => {
  const t = bul(agac, (p) => p.label === "Kira stopajı kalemi" && typeof p.onChange === "function");
  assert.ok(t, "anahtar tıklanmadan önce pencerede");
  (t.onChange as (v: boolean) => void)(false);
};
const resmiKiraYaz =
  (tutar: string): Eylem =>
  (agac) => {
    const i = bul(agac, (p) => typeof p.id === "string" && p.id.endsWith("-of") && typeof p.onChange === "function");
    assert.ok(i, "resmi kira alanı");
    (i.onChange as (e: { target: { value: string } }) => void)({ target: { value: tutar } });
  };

/**
 * Pencereyi gerçek olaylarla oynatır: her eylem bir çizimin ağacında çağrılır, pencerenin durumu React'in çizim sırasındaki
 * güncellemesiyle yenilenir (tarayıcıda olay sonrası yeniden çizim gibi; her eylem bir önceki eylemden sonraki ağaçta).
 * Son çizimin HTML'i ve formun gönderilmesiyle (Kaydet) eyleme giden yük döner
 */
async function pencereyiOyna(row: Satir | null, eylemler: Eylem[], kaydetAdi?: string, birim?: string) {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const { FixedDialog } = await import("../src/app/panel/giderler/expenses-client");
  const { ParaKapsami } = await import("../src/components/panel/para-kapsami");
  let adim = 0;
  let son: unknown = null;
  // Pencere işlev olarak çağrılır: kancaları bu bileşenin; eylemin durum güncellemesi bu bileşeni yeniden çizer
  function Oyna(props: ReturnType<typeof pencereProps>) {
    const agac = (FixedDialog as unknown as (p: typeof props) => unknown)(props);
    son = agac;
    if (adim < eylemler.length) eylemler[adim++](agac);
    return agac as ReturnType<typeof FixedDialog>;
  }
  // Para birimi verilirse sayfanın sağlayıcısı gibi (çözülmüş söz: React `use` bekletmeden okur); yoksa Türkiye
  const para = birim ? Object.assign(Promise.resolve({ birim }), { status: "fulfilled", value: { birim } }) : null;
  const pencere = createElement(Oyna, pencereProps(row));
  const html = renderToStaticMarkup(para ? createElement(ParaKapsami, { para }, pencere) : pencere);
  assert.equal(adim, eylemler.length, "bütün eylemler çizildi");
  let yuk: Record<string, unknown> | undefined;
  if (kaydetAdi !== undefined) {
    const once = KAYITLAR.length;
    const form = bul(son, (p, t) => t === "form" && typeof p.onSubmit === "function");
    assert.ok(form, "pencerenin formu");
    (form.onSubmit as (e: { preventDefault(): void }) => void)({ preventDefault: noop });
    await new Promise((r) => setImmediate(r));
    assert.equal(KAYITLAR.length, once + 1, `${kaydetAdi}: Kaydet eylemi çağırdı`);
    yuk = KAYITLAR.at(-1) as Record<string, unknown>;
  }
  return { html, yuk, agac: son };
}

test("pencere (gerçek çizim): seçimsiz kalemde addan öneri ve notu; kayıtlı seçimde not yok; kira stopajı işareti gerektiğinde", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const { FixedDialog } = await import("../src/app/panel/giderler/expenses-client");
  const base = BASE_ROW;
  const ciz = (row: Satir | null) => renderToStaticMarkup(createElement(FixedDialog, pencereProps(row)));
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

test("kart: kayda giden seçimler — grup her kayıtta (öneri dahil), kira stopajı yalnız sorulduysa; kapatılan anahtar \"değil\" gönderir", () => {
  const kart = (i: Partial<Parameters<typeof fixedChoiceForm>[0]>) =>
    fixedChoiceForm({ open: null, name: "", section: "genel", group: null, stopajItem: null, yabanci: false, officialRent: false, ...i });
  // Seçimsiz kalem: önerilen grup saklanır; stopaj sorulmaz, gönderilmez
  assert.deepEqual(kart({ open: { name: "Instagram reklamı", rentStopajItem: null }, name: "Instagram reklamı" }).save, { panelGroup: "reklam" });
  // Genel bölümde "KİRA STOPAJI": açılışta addan açık; kapatılınca sorulmaya devam eder, false gider
  const acik = { name: "KİRA STOPAJI", rentStopajItem: null };
  assert.deepEqual(kart({ open: acik, name: acik.name }).save, { panelGroup: "diger", rentStopajItem: true });
  const kapali = kart({ open: acik, name: acik.name, stopajItem: false });
  assert.equal(kapali.stopajAsked, true);
  assert.equal(kapali.rentStopajItem, false);
  assert.deepEqual(kapali.save, { panelGroup: "diger", rentStopajItem: false });
  // Seçimsiz "KİRA STOPAJI"nın adı değişti, anahtara dokunulmadı: açılıştaki değer soruyu tutar, gösterilen ("değil") gider
  assert.deepEqual(kart({ open: acik, name: "Muhtasar ödemesi" }).save, { panelGroup: "diger", rentStopajItem: false });
  // Yeni kalem: ad yazılınca açılan anahtar kapatıldı (açılış yok, dokunulmuş seçim tutar)
  assert.deepEqual(kart({ name: "Depo kira stopajı", section: "faturalar", stopajItem: false }).save, { panelGroup: "diger", rentStopajItem: false });
  // İşaretli kira kalemine resmi kira yazıldı, anahtar kapatıldı
  const kira = kart({ open: { name: "Kira", rentStopajItem: true }, name: "Kira", section: "kira", officialRent: true, stopajItem: false });
  assert.deepEqual(kira.save, { panelGroup: "kira", rentStopajItem: false });
  // Resmi kiralı, hiç işaretlenmemiş kira kalemi: sorulmaz (stopajın kaynağı)
  assert.equal(kart({ open: { name: "Kira", rentStopajItem: null }, name: "Kira", section: "kira", officialRent: true }).stopajAsked, false);
  // Yabancı şubede hiç sorulmaz, gönderilmez
  const yabanci = kart({ open: { name: "Kira stopajı", rentStopajItem: null }, name: "Kira stopajı", section: "kira", yabanci: true, stopajItem: false });
  assert.equal(yabanci.stopajAsked, false);
  assert.deepEqual(yabanci.save, { panelGroup: "kira" });
});

test("pencere (tıklamadan sonra): kira stopajı anahtarı kapatılınca yerinde kalır, Kaydet \"değil\" gönderir", async () => {
  // Genel bölümde "KİRA STOPAJI" (seçimsiz, addan açık)
  const genel = await pencereyiOyna({ ...BASE_ROW, name: "KİRA STOPAJI" }, [anahtariKapat], "genel");
  assert.match(anahtar(genel.html) ?? "", /aria-checked="false"/, "genel: anahtar kapalı ve yerinde");
  assert.match(genel.html, />Kira stopajı değil\.</);
  assert.equal(genel.yuk?.rentStopajItem, false);
  assert.equal(genel.yuk?.panelGroup, "diger");
  // Faturalar ve Personel bölümünde adında kira stopajı geçen kalem
  for (const section of ["faturalar", "personel"] as const) {
    const r = await pencereyiOyna({ ...BASE_ROW, name: "Depo kira stopajı", section }, [anahtariKapat], section);
    assert.match(anahtar(r.html) ?? "", /aria-checked="false"/, `${section}: anahtar kapalı ve yerinde`);
    assert.equal(r.yuk?.rentStopajItem, false, section);
  }
  // Kayıtta işaretli kira kalemi: önce resmi kirası yazılır, sonra anahtar kapatılır
  const kira = await pencereyiOyna({ ...BASE_ROW, name: "Kira", section: "kira", rentStopajItem: true }, [resmiKiraYaz("100.000"), anahtariKapat], "kira");
  assert.match(anahtar(kira.html) ?? "", /aria-checked="false"/, "kira: anahtar kapalı ve yerinde");
  assert.equal(kira.yuk?.rentStopajItem, false);
  assert.equal(kira.yuk?.officialAmount, 100_000);
  // Resmi kirası kayıtlı, işaretli kira kalemi: açılışta sorulur, kapatılınca false
  const kayitli = await pencereyiOyna({ ...BASE_ROW, name: "Kira", section: "kira", officialAmount: 100_000, rentStopajItem: true }, [anahtariKapat], "kayıtlı kira");
  assert.match(anahtar(kayitli.html) ?? "", /aria-checked="false"/);
  assert.equal(kayitli.yuk?.rentStopajItem, false);
  // Yeni kalem: ad yazılır (anahtar addan açılır), anahtar kapatılır
  const adYaz: Eylem = (agac) => {
    const i = bul(agac, (p) => typeof p.id === "string" && p.id.endsWith("-n") && typeof p.onChange === "function");
    assert.ok(i, "ad alanı");
    (i.onChange as (e: { target: { value: string } }) => void)({ target: { value: "Kira stopajı farkı 2025" } });
  };
  const tutarYaz: Eylem = (agac) => {
    const i = bul(agac, (p) => typeof p.id === "string" && p.id.endsWith("-a") && typeof p.onChange === "function");
    assert.ok(i, "tutar alanı");
    (i.onChange as (e: { target: { value: string } }) => void)({ target: { value: "500" } });
  };
  const yeni = await pencereyiOyna(null, [adYaz, tutarYaz, anahtariKapat], "yeni");
  assert.match(anahtar(yeni.html) ?? "", /aria-checked="false"/);
  assert.equal(yeni.yuk?.id, null);
  assert.equal(yeni.yuk?.rentStopajItem, false);
  // Seçimsiz "KİRA STOPAJI"nın adı değiştirilir, anahtara dokunulmaz: anahtar yerinde (addan artık kapalı), "değil" gider
  const adDegisti: Eylem = (agac) => {
    const i = bul(agac, (p) => typeof p.id === "string" && p.id.endsWith("-n") && typeof p.onChange === "function");
    assert.ok(i, "ad alanı");
    (i.onChange as (e: { target: { value: string } }) => void)({ target: { value: "Muhtasar ödemesi" } });
  };
  const yeniAd = await pencereyiOyna({ ...BASE_ROW, name: "KİRA STOPAJI" }, [adDegisti], "ad değişti");
  assert.match(anahtar(yeniAd.html) ?? "", /aria-checked="false"/, "ad değişince anahtar yerinde, kapalı");
  assert.equal(yeniAd.yuk?.rentStopajItem, false);
  // Dokunulmayan anahtar: kayıt addan bulunanı gönderir (seçimsiz kalem ilk kayıtta işaretini saklar)
  const dokunulmadi = await pencereyiOyna({ ...BASE_ROW, name: "KİRA STOPAJI" }, [], "dokunulmadı");
  assert.equal(dokunulmadi.yuk?.rentStopajItem, true);
  // Stopaj sayılmayan genel kalem: soru yok, alan gönderilmez (kayıt değişmez)
  const elektrik = await pencereyiOyna({ ...BASE_ROW, name: "Elektrik" }, [], "elektrik");
  assert.equal(anahtar(elektrik.html), null);
  assert.equal(elektrik.yuk && "rentStopajItem" in elektrik.yuk, false);
});

test("pencere: grup alanının açıklaması — Türkiye'de \"Para nereye gitti?\", yabancı para birimli şubede Harcamalar'daki etkisi", async () => {
  // Açıklama balonu (InfoTip) yalnız açılınca çizilir: alanın `tip`'i pencerenin ağacından okunur
  const tip = async (birim?: string) => {
    const { html, agac } = await pencereyiOyna({ ...BASE_ROW, name: "Instagram reklamı" }, [], undefined, birim);
    const alan = bul(agac, (p) => p.label === "Genel bakış grubu");
    assert.ok(alan, "Genel bakış grubu alanı");
    return { html, tip: String(alan.tip) };
  };
  for (const birim of [undefined, "TRY"]) {
    const tr = await tip(birim);
    assert.match(tr.tip, /^“Para nereye gitti\?” bölümünde hangi grupta görünsün/, `Türkiye (${birim ?? "sağlayıcısız"})`);
  }
  const ke = await tip("KES");
  assert.doesNotMatch(ke.tip, /Para nereye gitti/, "yabancı şubede olmayan bölüm anılmaz");
  assert.match(ke.tip, /^Harcamalar'daki “Her ay aynı tutarla sayılan giderler” listesinde kullanılır: Reklam grubundakiler önce/);
  assert.match(ke.tip, /aylık girişe çevirince açılan kategori bu grupta olur/);
  // Grup seçimi iki şubede de var (yabancı şubede grup serbest); kira stopajı sorulmaz
  assert.deepEqual(grup(ke.html), ["reklam"]);
  assert.match(ke.html, ONERI);
  assert.equal(anahtar((await pencereyiOyna({ ...BASE_ROW, name: "Kira stopajı" }, [], undefined, "KES")).html), null);
});

test("Genel bakış balonu: grup açıklaması \"grubu seçilmedikçe\" der ve seçimin yerini söyler; model ve dışa aktarım eski açıklamayı taşır", () => {
  const NOT = "Kalemin grubu Giderler'deki sabit gider penceresinden seçilir; seçilmeyen kalem adından bulunur.";
  const info = (k: PanelFixedGroup) => panelFlowInfo({ key: k, hint: PANEL_FIXED_GROUPS.find((g) => g.key === k)!.hint });
  assert.equal(info("personel"), `Maaşlar'daki işveren maliyeti + part-time + personel yemeği. Muhasebeci, grubu seçilmedikçe Diğer'de sayılır. ${NOT}`);
  assert.equal(info("kira"), `Sabit Giderler'deki kira satırı. Ortak gider / aidat, grubu seçilmedikçe Diğer'de sayılır. ${NOT}`);
  assert.equal(info("reklam"), `Reklam, Instagram, influencer gibi tanıtım giderleri. ${NOT}`);
  for (const g of PANEL_FIXED_GROUPS) assert.doesNotMatch(info(g.key), /(Muhasebeci|aidat) Diğer'de sayılır/, `${g.key}: koşulsuz kural cümlesi`);
  // "Bu aya özel giderler" satırı kendi açıklamasıyla
  assert.equal(panelFlowInfo({ key: "extras", hint: "Gelir-gider tablosunda yalnızca bu ay için girilen satırlar." }), "Gelir-gider tablosunda yalnızca bu ay için girilen satırlar.");
  // Model (çalışma kitabı ve dışa aktarım buradan okur): açıklama DP7'den önceki metin, para altını değişmez
  const flow = fixedCostsForMonth(createModel(baslangic), AY).flow;
  assert.equal(flow.find((l) => l.key === "personel")?.hint, "Maaşlar'daki işveren maliyeti + part-time + personel yemeği. Muhasebeci Diğer'de sayılır.");
  assert.equal(flow.find((l) => l.key === "kira")?.hint, "Sabit Giderler'deki kira satırı. Ortak gider / aidat Diğer'de sayılır.");
  for (const l of flow) assert.doesNotMatch(l.hint, /seçilmedikçe|sabit gider penceresi/, `${l.key}: modelde panelin metni yok`);
  // Genel bakış'ın balonu panelin metnini kullanır
  assert.match(turkceKaynak("src/app/panel/page.tsx"), /info: `\$\{panelFlowInfo\(l\)\}\$\{listNote\}`/);
});
