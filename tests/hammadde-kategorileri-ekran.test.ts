// Hammadde kategorileri ve sayım grupları ekranda (P6b; docs/AYARLAR.md §10): gerçek bileşenler sunucu çizimiyle.
//
// - Stok sayımı grubu kayıttaki değeriyle tanır: adresteki `?grup=`, süzgecin seçenekleri, çipler ve kartlar değerle, ekranda
//   yazan ad Ayarlar'dan. Ad değişince saklanan adres çalışır; düzenlenmemiş listede adres eskisiyle aynıdır.
// - Ayarlar'daki iki kart: sayfada, her biri kendi listesi, sayıları ve defter durumuyla; kayıt ve silme kendi listesine gider.
// - Hammadde formu kayda kategorinin değerini ve yeni olup olmadığını gönderir (kuralları hammadde-kategorileri.test.ts).
//
// Çalıştırma: npx tsx --test tests/hammadde-kategorileri-ekran.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { before, test } from "node:test";

import { createElement, Fragment, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { createModel } from "../src/lib/calc/engine";
import { countGroupOptions } from "../src/lib/count-item";
import { countGroupName, SEED_COUNT_GROUPS, SEED_INGREDIENT_CATEGORIES } from "../src/lib/ingredient-lists";
import type { NamedItem, NamedList } from "../src/lib/named-list";
import { baslangicVeriKumesi } from "./fixtures/baslangic";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const root = join(__dirname, "..");
const read = (p: string) => yalinKaynak(p);

/** Adres çubuğu */
let query = "";
const calls: unknown[][] = [];
/** Kartın okuduğu kayıtlar */
const USED = [
  { category: "Kahve", group: "TATLILAR", n: 3 },
  { category: "Süt", group: "TATLILAR", n: 4 },
  { category: "Süt", group: "TOZ ÜRÜNLER", n: 1 },
  { category: "Sarf", group: "ESKİ RAF", n: 1 },
];
const renamed = (list: NamedList, key: string, name: string): NamedItem[] => list.map((c) => (c.key === key ? { ...c, name } : c));
const CATEGORIES = renamed(SEED_INGREDIENT_CATEGORIES, "Süt", "Laktoz ürünleri");
const GROUPS = renamed(SEED_COUNT_GROUPS, "TATLILAR", "VİTRİN");

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
const called = (name: string) => async (...args: unknown[]) => (calls.push([name, ...args]), { ok: true, data: null });
stub("server-only", {});
stub("next/navigation", {
  ...require("next/navigation"),
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }),
  usePathname: () => "/panel/sayim",
  useSearchParams: () => new URLSearchParams(query),
});
stub("../src/app/panel/sayim/actions", { addCountItem: called("addCountItem"), saveStaffStockExtras: called("saveStaffStockExtras") });
stub("../src/server/actions/stock", { saveStockCounts: called("saveStockCounts"), saveStockExtras: called("saveStockExtras") });
stub("../src/server/actions/ingredient-lists", { saveIngredientList: called("saveIngredientList"), deleteIngredientListItem: called("deleteIngredientListItem") });
stub("../src/server/db", {
  ...require("../src/server/db"),
  getDb: () => ({ select: () => ({ from: () => ({ groupBy: async () => USED }) }) }),
});
stub("../src/server/ingredient-lists", {
  loadIngredientCategories: async () => CATEGORIES,
  loadCountGroups: async () => GROUPS,
  ledgerGroups: async () => ["TOZ ÜRÜNLER", "Kahve"],
});

let StockCountForm: typeof import("../src/app/panel/sayim/stock-form").StockCountForm;
let IngredientListCards: typeof import("../src/app/panel/ayarlar/ingredient-lists-card").IngredientListCards;
let IngredientListEditor: typeof import("../src/app/panel/ayarlar/ingredient-lists-editor").IngredientListEditor;
before(async () => {
  ({ StockCountForm } = await import("../src/app/panel/sayim/stock-form"));
  ({ IngredientListCards } = await import("../src/app/panel/ayarlar/ingredient-lists-card"));
  ({ IngredientListEditor } = await import("../src/app/panel/ayarlar/ingredient-lists-editor"));
});

const ds = baslangicVeriKumesi(root);
type FormProps = ComponentProps<typeof StockCountForm>;
/** Sayım sayfasının forma verdiği gruplar (page.tsx) */
function countForm(groupsList: NamedList, search: string) {
  const sheet = createModel({ ...ds, countGroups: groupsList }).stockSheet("2026-10");
  const groups: FormProps["groups"] = sheet.groups.map((g) => ({
    key: g.name,
    name: countGroupName(groupsList, g.name),
    rate: 0.01,
    mismatches: [],
    lines: g.lines.map((l) => ({
      id: l.ingredient.id, name: l.ingredient.name, packageDesc: null, countUnit: l.countUnit, unitNow: l.ingredient.countUnit, archived: false, archivedReason: null, passiveInUse: false,
      unitChanged: false, prevQty: null, prevUnit: null, qty: null, factor: l.factor, unitPrice: l.unitPrice, vatRate: 0.01, priceNow: l.unitPrice, factorNow: l.factor,
    })) as unknown as FormProps["groups"][number]["lines"],
  }));
  query = search;
  const props: FormProps = {
    branchId: "tuzla", month: "2026-10", monthLabel: "Ekim 2026", prevMonthLabel: "Eylül 2026", isAdmin: false, groups, extras: [], prevExtras: [], hasPrev: false, history: [], prevTotal: null,
    closingOverride: null, counter: null, addItem: { groups: countGroupOptions(sheet.groups.map((g) => g.name), ds.ingredients, groupsList) },
  };
  const html = renderToStaticMarkup(createElement(StockCountForm, props)).replace(/&amp;/g, "&");
  const all = (re: RegExp) => [...html.matchAll(re)].map((m) => m.slice(1));
  return {
    keys: groups.map((g) => g.key),
    names: groups.map((g) => g.name),
    /** Çizilen grup kartları */
    cards: all(/data-count-group="([^"]*)"/g).map(([k]) => k),
    chips: all(/data-chip="([^"]*)"[^>]*>(?:<svg.*?<\/svg>)?<span>([^<]*)<\/span>/g),
    /** Süzgecin seçenekleri: değer, seçili mi, ad */
    options: all(/<option value="([^"]+)"( selected="")?>([^<]*)<\/option>/g).map(([k, on, name]) => [k, Boolean(on), name]),
    html,
  };
}

test("sayım: adresteki grup kayıttaki değerdir; ad değişince aynı adres çalışır, ekranda yeni ad yazar", () => {
  const plain = countForm(SEED_COUNT_GROUPS, "grup=TATLILAR");
  assert.deepEqual([plain.cards, plain.keys], [["TATLILAR"], plain.names], "düzenlenmemiş listede adres bugünkü gibi adın kendisi");
  const after = countForm(GROUPS, "grup=TATLILAR");
  assert.deepEqual(after.cards, ["TATLILAR"], "eski adres aynı grubu açar");
  assert.deepEqual(after.chips, after.keys.map((k) => [k, k === "TATLILAR" ? "VİTRİN" : k]), "çip değerle, yazısı adla");
  const inFilter = after.options.filter(([k]) => after.keys.includes(k as string));
  assert.ok(inFilter.length >= after.keys.length, "süzgeç çizildi");
  for (const [key, on, name] of inFilter) assert.deepEqual([on, name], [key === "TATLILAR", key === "TATLILAR" ? "VİTRİN" : key]);
  assert.match(after.html, /aria-label="Grup süzgeci: VİTRİN"/);
  assert.doesNotMatch(after.html, />TATLILAR</, "kayıttaki değer ekranda yazmaz");
});

test("sayım: görünen ad ve bilinmeyen değer süzgeç değildir; süzgeçsiz bütün gruplar, arama yeni adı bulur", () => {
  for (const search of ["", "grup=V%C4%B0TR%C4%B0N", "grup=YOK"]) {
    const all = countForm(GROUPS, search);
    assert.deepEqual(all.cards, all.keys, search);
  }
  assert.deepEqual(countForm(GROUPS, "ara=vitrin").cards, ["TATLILAR"]);
});

test("sayım: sayfa forma değeri, eylem eklenen kalemin grubunun değerini verir; form grupları yalnız değerle karşılaştırır", () => {
  assert.match(read("src/app/panel/sayim/page.tsx"), /key: g\.name,\n\s+name: countGroupName\(countGroups, g\.name\),/);
  assert.match(read("src/app/panel/sayim/actions.ts"), /groupKey: created\.groupKey,/);
  const form = read("src/app/panel/sayim/stock-form.tsx");
  assert.match(form, /if \(group && group !== item\.groupKey\) setGroup\(item\.groupKey\);/);
  assert.match(form, /defaultGroup=\{group \|\| activeGroup\}/);
  assert.doesNotMatch(form, /g\.name ===|=== g\.name|setGroup\(item\.group\)|\.get\(g\.name\)/);
  assert.match(read("src/app/panel/sayim/add-item.tsx"), /groups\.find\(\(g\) => g\.key === defaultGroup\)/);
});

// ---------------------------------------------------------------- Ayarlar'daki iki kart

type EditorProps = ComponentProps<typeof IngredientListEditor>;
const editors = async () => {
  const el = (await IngredientListCards()) as ReactElement<{ children: ReactNode }>;
  assert.equal(el.type, Fragment);
  return ([] as ReactNode[]).concat(el.props.children).filter((c): c is ReactElement<EditorProps> => isValidElement(c) && c.type === IngredientListEditor).map((c) => c.props);
};

test("Ayarlar: iki kart sayfada; her biri kendi listesi, kendi sayıları, öbür listedeki yerleri ve defter durumuyla", async () => {
  assert.match(read("src/app/panel/ayarlar/page.tsx"), /<InvoiceCategoriesCard\s+\/>\n\s+<IngredientListCards\s+\/>/);
  const cards = await editors();
  assert.deepEqual(cards.map((c) => c.kind), ["kategori", "sayim-grubu"]);
  const row = (i: number, key: string) => {
    const c = cards[i].items.find((x) => x.key === key)!;
    return [c.name, c.ingredients, c.places, c.inLedger];
  };
  assert.deepEqual(cards.map((c) => c.items.map((x) => x.key)), [CATEGORIES.map((c) => c.key), GROUPS.map((c) => c.key)]);
  assert.deepEqual(row(0, "Süt"), ["Laktoz ürünleri", 5, ["VİTRİN", "TOZ ÜRÜNLER"], false]);
  assert.deepEqual(row(0, "Kahve"), ["Kahve", 3, ["VİTRİN"], false], "kategori defterde aranmaz");
  assert.deepEqual(row(1, "TATLILAR"), ["VİTRİN", 7, ["Laktoz ürünleri", "Kahve"], false]);
  assert.deepEqual(row(1, "TOZ ÜRÜNLER"), ["TOZ ÜRÜNLER", 1, ["Laktoz ürünleri"], true]);
  assert.deepEqual(cards.map((c) => /: (.+?)\./.exec(c.note ?? "")?.[1]), ["Sarf", "ESKİ RAF"]);
});

test("Ayarlar: düzenleyici kendi listesini kaydeder ve siler; ad kuralı ve pasif yapılamayan satır da kendi listesinin", async () => {
  for (const props of await editors()) {
    // Bileşen dili bağlamdan okur: çizimin içinde çağrılır, listeye verdiği değerler alınır
    let el = null as ReactElement<Record<string, unknown>> | null;
    renderToStaticMarkup(createElement(() => ((el = IngredientListEditor(props) as ReactElement<Record<string, unknown>>), null)));
    const p = el!.props as unknown as {
      save: (sent: unknown[], seen: unknown[]) => Promise<unknown>;
      remove: (key: string) => Promise<unknown>;
      nameIssue: (name: string) => string | null;
      alwaysActive: (c: unknown) => string | null;
      listed: unknown;
      note: unknown;
    };
    calls.length = 0;
    const seen = [{ key: "A", name: "A", active: true }];
    await p.save([{ id: "A", saved: props.items[0], name: "Yeni ad", active: false }, { id: "yeni", saved: null, name: "Ek", active: true }], seen);
    await p.remove("A");
    assert.deepEqual(calls, [
      ["saveIngredientList", props.kind, [{ key: props.items[0].key, name: "Yeni ad", active: false }, { key: null, name: "Ek", active: true }], seen],
      ["deleteIngredientListItem", props.kind, "A"],
    ]);
    assert.equal(p.nameIssue("Diğer") === null, props.kind === "kategori", "“DİĞER” yalnız sayım grubunda alınamaz");
    const fixed = props.items.filter((c) => p.alwaysActive(c) !== null).map((c) => c.key);
    assert.deepEqual(fixed, [props.kind === "kategori" ? "Diğer" : "DİĞER GIDA ÜRÜNLERİ"]);
    assert.deepEqual([p.listed, p.note], [props.items, props.note]);
  }
});

test("hammadde formu: kategori alanının durumu kayda, hataya ve öneriye bağlı", () => {
  const form = read("src/app/panel/hammaddeler/ingredients-client.tsx");
  assert.match(form, /const cat = categoryField\(lists\.categories, f\.category, allCats, row\?\.category\);/);
  assert.match(form, /category: cat\.category,\n\s+categoryNew: cat\.categoryNew,/);
  assert.match(form, /category: cat\.error,/);
  assert.match(form, /\(k === "category" && cat\.errorNow\)/);
  assert.match(form, /cat\.creates \? `Yeni kategori:/);
  assert.match(form, /const known = row \? undefined : suggestionCategory\(lists\.categories, category, allCats\);\n\s+if \(known !== undefined\) \{\n\s+const group = touched\.countGroup \? f\.countGroup : groupForCategory\(rows, known, lists\.groups\);/);
});
