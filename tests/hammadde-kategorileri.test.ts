// Hammadde kategorileri ve sayım grupları tablodan (P6b, 17 Aralık 2026; docs/AYARLAR.md): göçün tohumu koddaki ilk
// listelerle aynı; ad değişince ve satır pasife alınınca maliyet, stok değeri, pompa ve fire aynı kalır, yalnız görünen ad
// değişir; pasif satır yeni seçimde çıkmaz, kaydınki kalır; listede olmayan eski değer kendi adıyla görünür; formun satırları
// sunucuyla birleşir. Çalıştırma: npx tsx --test tests/hammadde-kategorileri.test.ts

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type ExcelJS from "exceljs";

import { buildWorkbook } from "../src/app/api/export/workbook";
import { ingredientListDeleteBlock, ingredientListForm, ingredientListItems, ingredientListNote, ingredientListRowOf, ingredientListUsage, type IngredientListItem, type IngredientListRow } from "../src/app/panel/ayarlar/ingredient-list-rows";
import { rowsDirty } from "../src/app/panel/ayarlar/list-rows";
import { ingredientBreakdowns } from "../src/app/panel/hammaddeler/breakdowns";
import { ingredientCsv } from "../src/app/panel/hammaddeler/csv";
import { categoryField, groupForCategory, suggestionCategory, typedCategoryItem } from "../src/app/panel/hammaddeler/form-helpers";
import { createModel } from "../src/lib/calc/engine";
import { PACKAGING_CATEGORY, PACKAGING_COUNT_GROUP } from "../src/lib/constants";
import { countGroupOptions, groupDefaults } from "../src/lib/count-item";
import {
  builtInReason,
  canDeactivateListItem,
  canSuggest,
  countGroupName,
  findListed,
  INGREDIENT_LIST_KINDS,
  ingredientListNameIssue,
  listOrder,
  NO_COUNT_GROUP,
  OTHER_COUNT_GROUP,
  OTHER_INGREDIENT_CATEGORY,
  SEED_COUNT_GROUPS,
  SEED_INGREDIENT_CATEGORIES,
  selectableItems,
  sortByList,
} from "../src/lib/ingredient-lists";
import { adoptedValue, cleanListName, unlistedByName, type NamedItem, type NamedList } from "../src/lib/named-list";
import { PUREE_CATEGORY, SYRUP_CATEGORY } from "../src/lib/recipe-pump";
import { baslangicVeriKumesi } from "./fixtures/baslangic";
import { SEEDED_COUNT_GROUPS, SEEDED_INGREDIENT_CATEGORIES } from "./helpers/hammadde-listeleri";

const root = join(__dirname, "..");
const seed = baslangicVeriKumesi(root);
/** Başlangıç verisinde sayım yok: sayılan her malzemeden 2 birim */
const ds = { ...seed, stockCounts: seed.ingredients.filter((i) => i.countUnit).map((i) => ({ month: "2026-10", ingredientId: i.id, qty: 2 })) };
const change = (list: NamedList, patch: Record<string, Partial<NamedItem>>): NamedItem[] => list.map((c) => ({ ...c, ...patch[c.key] }));

test("göçün tohumu: iki liste de kodun ilk listesiyle aynı sırada ve adda; kodun özel davrandığı satırların hepsi listede", () => {
  assert.deepEqual(SEEDED_INGREDIENT_CATEGORIES, SEED_INGREDIENT_CATEGORIES);
  assert.deepEqual(SEEDED_COUNT_GROUPS, SEED_COUNT_GROUPS);
  assert.deepEqual([SEED_INGREDIENT_CATEGORIES.length, SEED_COUNT_GROUPS.length], [11, 9]);
  for (const key of [PACKAGING_CATEGORY, SYRUP_CATEGORY, PUREE_CATEGORY, OTHER_INGREDIENT_CATEGORY]) assert.ok(builtInReason("kategori", key), key);
  for (const key of [PACKAGING_COUNT_GROUP, OTHER_COUNT_GROUP]) assert.ok(builtInReason("sayim-grubu", key), key);
  for (const [kind, list] of [["kategori", SEED_INGREDIENT_CATEGORIES], ["sayim-grubu", SEED_COUNT_GROUPS]] as const) {
    const fixed = list.filter((c) => !canDeactivateListItem(kind, c.key)).map((c) => c.key);
    assert.deepEqual(fixed, [kind === "kategori" ? OTHER_INGREDIENT_CATEGORY : OTHER_COUNT_GROUP], "yalnız kodun yazdığı satır pasife alınamaz");
    assert.ok(list.some((c) => builtInReason(kind, c.key) === null), "öbürleri silinebilir");
  }
});

test("ad kuralları: ortak ad kuralı; sayım grubu, grupsuz kalemlerin başlığının adını alamaz", () => {
  for (const kind of INGREDIENT_LIST_KINDS) {
    assert.equal(ingredientListNameIssue(kind, "Baharat & çay (kuru)"), null);
    assert.match(ingredientListNameIssue(kind, " ​ ")!, /gerekli/);
    assert.match(ingredientListNameIssue(kind, "x".repeat(61))!, /en çok 60/);
    assert.match(ingredientListNameIssue(kind, "=TOPLA")!, /harf ya da rakamla/);
    assert.match(ingredientListNameIssue(kind, "Çay*")!, /kullanılamaz/);
  }
  assert.match(ingredientListNameIssue("sayim-grubu", " diğer ")!, /grubu boş kalemlerin başlığı/);
  assert.equal(ingredientListNameIssue("kategori", "Diğer"), null);
});

test("yazılan metnin satırı: kayıttaki değer, ad, yazım farkı ve ilk ad; pasif satır yeni seçimde çıkmaz, kaydınki ve eski değer kalır", () => {
  const list = change(SEED_INGREDIENT_CATEGORIES, { Süt: { name: "Süt ürünleri" }, Toz: { active: false } });
  assert.equal(findListed(list, "Süt ürünleri")?.key, "Süt");
  assert.equal(findListed(list, "Süt")?.key, "Süt", "ilk adı");
  assert.equal(findListed(list, " SUT  ÜRÜNLERİ​")?.key, "Süt");
  assert.equal(findListed(list, "sos & surup")?.key, "Sos & Şurup");
  assert.equal(findListed(list, "Baharat"), undefined);
  assert.equal(findListed(list, " "), undefined);
  assert.deepEqual(selectableItems(list).map((c) => c.key), SEED_INGREDIENT_CATEGORIES.map((c) => c.key).filter((k) => k !== "Toz"));
  assert.ok(selectableItems(list, "Toz").some((c) => c.key === "Toz"), "kaydın bugünkü kategorisi");
  assert.deepEqual(selectableItems(list, "Eski").at(-1), { key: "Eski", name: "Eski", active: false });
  assert.deepEqual([canSuggest(list, "Toz"), canSuggest(list, "Süt"), canSuggest(list, "Eski")], [false, true, true]);
  assert.deepEqual(sortByList(list, ["Eski", "Diğer", "Kahve", "Başka", "Kahve"]), ["Kahve", "Diğer", "Eski", "Başka"], "listede olmayan sonda, geldiği sırayla");
  assert.equal(listOrder(list, "Eski"), list.length);
  assert.deepEqual([countGroupName(SEED_COUNT_GROUPS, null), countGroupName(SEED_COUNT_GROUPS, "ESKİ RAF")], [NO_COUNT_GROUP, "ESKİ RAF"]);
});

test("hammadde formu: yazılanın kategorisi; dokunulmamış alan kaydın değerini korur (pasif, listede yok, başka yazım), yeni ad yeni kategoridir", () => {
  const list = change(SEED_INGREDIENT_CATEGORIES, { Süt: { name: "Süt ürünleri" }, Toz: { active: false } });
  const key = (typed: string, current?: string) => typedCategoryItem(list, typed, current)?.key;
  assert.deepEqual([key("Süt ürünleri", "Süt"), key("süt ÜRÜNLERİ"), key("Süt")], ["Süt", "Süt", "Süt"]);
  assert.deepEqual([key("kahve", "kahve"), key("Kahve", "kahve"), key("kahve")], ["kahve", "Kahve", "Kahve"], "eski yazım kendiliğinden değişmez, elle seçilince değişir");
  assert.deepEqual([key("Eski raf", "Eski raf"), key("eski RAF ", "Eski raf"), key("Eski raf")], ["Eski raf", "Eski raf", undefined]);
  assert.deepEqual([typedCategoryItem(list, "Toz", "Toz")?.active, typedCategoryItem(list, "Toz", "Süt")?.active], [true, false]);
  assert.equal(key("Baharat", "Süt"), undefined);
});

test("kategori alanı: kayda değer gider, yalnız tanınmayan ad yeni kategoridir; pasif ve kurala uymayan ad hemen hata verir, \"oluşturulur\" demez", () => {
  const list = change(SEED_INGREDIENT_CATEGORIES, { Süt: { name: "Süt ürünleri" }, Toz: { active: false } });
  const names = [...selectableItems(list).map((c) => c.name), "Eski raf"];
  const field = (value: string, current?: string) => categoryField(list, value, names, current);
  const plain = { error: null, errorNow: false, near: undefined, creates: false };
  assert.deepEqual(field("Süt ürünleri "), { ...plain, category: "Süt", categoryNew: false });
  assert.deepEqual(field("Süt"), { ...plain, category: "Süt", categoryNew: false }, "ilk adı");
  assert.deepEqual(field("kahve"), { ...plain, category: "Kahve", categoryNew: false, near: "Kahve" });
  assert.deepEqual(field("Baharat"), { ...plain, category: "Baharat", categoryNew: true, creates: true });
  assert.deepEqual(field("Eski raf"), { ...plain, category: "Eski raf", categoryNew: true }, "listede olmayan eski değer: sunucu üstlenir");
  assert.deepEqual(field("Eski raf", "Eski raf"), { ...plain, category: "Eski raf", categoryNew: false });
  assert.deepEqual(field(" "), { ...plain, category: "", categoryNew: true, error: "Kategori yazın ya da listeden seçin" });
  // Pasif kategori yeni seçilemez (adının başka yazımıyla da); malzemenin bugünkü kategorisiyse kalır
  for (const typed of ["Toz", "toz"]) {
    assert.match(field(typed, "Süt").error ?? "", /“Toz” pasif; başka bir kategori seçin/, typed);
    assert.deepEqual([field(typed).errorNow, field(typed).categoryNew], [true, false], typed);
    assert.deepEqual([field(typed, "Toz").error, field(typed, "Toz").category], [null, "Toz"], typed);
  }
  // Sunucunun reddedeceği ad
  for (const typed of ["(Kuru gıda)", "=x", "Çay*"]) {
    assert.equal(field(typed).error, ingredientListNameIssue("kategori", typed), typed);
    assert.match(field(typed).error ?? "", /harf ya da rakamla|kullanılamaz/, typed);
    assert.deepEqual([field(typed).errorNow, field(typed).creates], [true, false], typed);
    assert.equal(field(typed, typed).error, null, `${typed}: kaydın bugünkü değeri kalır`);
  }
});

test("yeni malzemede öneri: başka yazımla ve ilk adıyla yazılan kategoride de grup ve KDV önerilir; pasif ve tanınmayanda değişmez", () => {
  const list = change(SEED_INGREDIENT_CATEGORIES, { Süt: { name: "Süt ürünleri" }, Toz: { active: false } });
  const names = [...selectableItems(list).map((c) => c.name), "Eski raf"];
  const suggest = (value: string) => suggestionCategory(list, value, names);
  assert.deepEqual(["ambalaj", " AMBALAJ ", "Ambalaj", "Süt", "Süt ürünleri", "Eski raf"].map(suggest), [PACKAGING_CATEGORY, PACKAGING_CATEGORY, PACKAGING_CATEGORY, "Süt", "Süt", "Eski raf"]);
  assert.deepEqual(["Toz", "toz", "Bah", "", " "].map(suggest), [undefined, undefined, undefined, undefined, undefined]);
  assert.equal(groupForCategory(ds.ingredients, suggest("ambalaj")!, SEED_COUNT_GROUPS), PACKAGING_COUNT_GROUP);
});

test("üstlenme: önce birebir yazılan değer, sonra yazım farkıyla; aynı ada düşen birden çok değerde seçim belirli", () => {
  const listed = (v: string) => v === "Kahve";
  for (const order of [["meyve", "Meyve", "MEYVE"], ["MEYVE", "Meyve", "meyve"]]) {
    const values = unlistedByName([...order, null, undefined, "", 5, "Kahve", "Kuru  gıda", "KURU GIDA", "Meyve"], listed);
    assert.deepEqual([...values.keys()].sort(), ["kuru gida", "meyve"], "boş, metin olmayan ve listedeki değer sayılmaz");
    assert.deepEqual(["Meyve", "meyve", "MEYVE"].map((n) => adoptedValue(values, n)), ["Meyve", "meyve", "MEYVE"], "birebir");
    assert.equal(adoptedValue(values, "MeYvE"), "MEYVE", "birebir yoksa sıradaki ilk");
    assert.equal(adoptedValue(values, "Kuru gıda"), "Kuru  gıda", "boşluk farkı yazım farkından önce");
    assert.equal(adoptedValue(values, "kuru gıda"), "KURU GIDA");
    assert.equal(adoptedValue(values, "Baharat"), undefined);
  }
  const spaced = unlistedByName(["Kuru gıda", "Kuru  gıda", "KURU GIDA"], listed);
  assert.deepEqual(["Kuru gıda", "Kuru  gıda", "kuru  gıda"].map((n) => adoptedValue(spaced, n)), ["Kuru gıda", "Kuru  gıda", "KURU GIDA"], "birebir yazılan boşluk farklısından önce");
});

test("yeni malzemede sayım grubu önerisi: kategorinin en sık grubu; pasif grup önerilmez, eşitlikte Ayarlar'daki sıra", () => {
  const rows = ds.ingredients;
  assert.equal(groupForCategory(rows, SYRUP_CATEGORY, SEED_COUNT_GROUPS), "SOS / ŞURUP / PÜRE");
  const passive = change(SEED_COUNT_GROUPS, { "SOS / ŞURUP / PÜRE": { active: false }, [PACKAGING_COUNT_GROUP]: { active: false } });
  assert.notEqual(groupForCategory(rows, SYRUP_CATEGORY, passive), "SOS / ŞURUP / PÜRE");
  assert.equal(groupForCategory([], PACKAGING_CATEGORY, SEED_COUNT_GROUPS), PACKAGING_COUNT_GROUP);
  assert.equal(groupForCategory([], PACKAGING_CATEGORY, passive), OTHER_COUNT_GROUP);
  const tie = [
    { category: "Çay", countGroup: "TATLILAR" },
    { category: "Çay", countGroup: "KAHVE & ÇAY" },
  ];
  assert.equal(groupForCategory(tie, "Çay", SEED_COUNT_GROUPS), "KAHVE & ÇAY");
  assert.equal(groupForCategory(tie, "Çay", [...SEED_COUNT_GROUPS].reverse()), "TATLILAR");
});

test("sayımda \"Listeye ekle\": ad listeden, değer kayıttaki; pasif grup yok, kalemi olmayan aktif grup sonda; pasif kategori yeni kaleme verilmez", () => {
  const rows = [
    { countGroup: "TATLILAR", countUnit: "DİLİM" as const, active: true },
    { countGroup: "TOZ ÜRÜNLER", countUnit: "KG" as const, active: true },
    { countGroup: "ESKİ RAF", countUnit: "KG" as const, active: true },
  ];
  const list: NamedItem[] = [
    { key: "TOZ ÜRÜNLER", name: "TOZ ÜRÜNLER", active: false },
    { key: "BAR", name: "BAR ALTI", active: true },
    { key: "TATLILAR", name: "VİTRİN", active: true },
    { key: "DEPO", name: "DEPO", active: false },
  ];
  assert.deepEqual(countGroupOptions(["TATLILAR", "TOZ ÜRÜNLER", "ESKİ RAF", NO_COUNT_GROUP], rows, list), [
    { key: "TATLILAR", name: "VİTRİN", unit: "DİLİM" },
    { key: "ESKİ RAF", name: "ESKİ RAF", unit: "KG" },
    { key: "BAR", name: "BAR ALTI", unit: "ADET" },
  ]);
  // Düzenlenmemiş listede seçenekler eskisiyle aynı (başlangıç verisinde her grubun kalemi var)
  const sorted = [...ds.ingredients].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  const order = createModel(ds).stockSheet("2026-10").groups.map((g) => g.name);
  assert.deepEqual(countGroupOptions(order, sorted, SEED_COUNT_GROUPS), countGroupOptions(order, sorted));
  const defaults = [
    { countGroup: "BAR", category: "Toz", vatRate: 0.01, active: true, categoryOpen: false },
    { countGroup: "BAR", category: "Toz", vatRate: 0.01, active: true, categoryOpen: false },
    { countGroup: "BAR", category: "Kahve", vatRate: 0.2, active: true, categoryOpen: true },
  ];
  assert.deepEqual(groupDefaults(defaults, "BAR"), { category: "Kahve", vatRate: 0.01 });
  assert.deepEqual(groupDefaults(defaults.slice(0, 2), "BAR"), { category: OTHER_INGREDIENT_CATEGORY, vatRate: 0.01 });
});

/** Bütün satırların adı değişmiş, sırası ters, yarısı pasif */
const edited = (list: NamedList, kind: (typeof INGREDIENT_LIST_KINDS)[number]): NamedItem[] =>
  [...list].reverse().map((c, i) => ({ key: c.key, name: `Yeni ${c.name}`, active: i % 2 === 0 || !canDeactivateListItem(kind, c.key) }));
const changed = { ...ds, ingredientCategories: edited(SEED_INGREDIENT_CATEGORIES, "kategori"), countGroups: edited(SEED_COUNT_GROUPS, "sayim-grubu") };

test("ad, sıra ve aktiflik hesaba girmez: ürün maliyetleri (fire, ambalaj, pompa), sayımın grupları ve tutarları bayt bayt aynı", () => {
  const figures = (x: typeof ds) => {
    const m = createModel(x);
    return JSON.stringify([m.products, m.stockSheet("2026-10"), [...m.pnlMonth("2026-10").cells].map(([k, c]) => [k, c.value])]);
  };
  assert.equal(figures(changed), figures(ds));
});

test("Hammaddeler: kartların dökümü ve CSV kategoriyi Ayarlar'daki ad ve sırayla yazar; bağlantılar kayıttaki değerle süzer", () => {
  const rows = ds.ingredients.map((i) => ({ ...i, usedIn: [] as { id: number; label: string; active: boolean }[], unitCost: 1, monthUsage: 0 }));
  const plain = ingredientBreakdowns(rows).all[0].rows;
  assert.deepEqual(ingredientBreakdowns(rows, SEED_INGREDIENT_CATEGORIES).all[0].rows, plain);
  const after = ingredientBreakdowns(rows, changed.ingredientCategories);
  assert.deepEqual(after.all[0].rows.map((r) => r.label), [...plain].reverse().map((r) => `Yeni ${r.label}`));
  assert.deepEqual(after.all[0].rows.map((r) => r.href), [...plain].reverse().map((r) => r.href));
  assert.ok(after.estimates.length > 0 && after.estimates.every((g) => g.label?.startsWith("Yeni ")), "tahmini fiyat dökümü de yeni adla");
  const csv = ingredientCsv(rows, changed.ingredientCategories);
  assert.deepEqual(csv.slice(1).map((l) => l[1]), rows.map((r) => `Yeni ${r.category}`));
  assert.deepEqual(ingredientCsv(rows, SEED_INGREDIENT_CATEGORIES), ingredientCsv(rows));
});

/** Gelir-gider'in tedarikçi satırları: "SÜTAŞ (süt)" */
const supplierSubs = (x: typeof ds) => new Map(createModel(x).pnlRowDefs(ds.months.map((m) => m.month)).filter((d) => d.sub).map((d) => [d.label, d.sub!]));

test("Gelir-gider'in tedarikçi açıklaması: kategori Ayarlar'daki adıyla; kategorisi belli olmayan malzeme kendi adıyla; düzenlenmemiş liste eskisiyle aynı", () => {
  const plain = supplierSubs(ds);
  assert.deepEqual([plain.get("SÜTAŞ"), plain.get("KALDİ"), plain.get("SİBEL AKYOL")], ["süt", "kahve, sos & şurup, toz, püre", "yenilebilir bardak"]);
  assert.deepEqual(supplierSubs({ ...ds, ingredientCategories: [...SEED_INGREDIENT_CATEGORIES] }), plain);
  const after = supplierSubs({ ...ds, ingredientCategories: change(SEED_INGREDIENT_CATEGORIES, { Süt: { name: "Laktoz Ürünleri" }, Toz: { name: "İçecek tozu", active: false }, [OTHER_INGREDIENT_CATEGORY]: { name: "Muhtelif" } }) });
  assert.deepEqual([after.get("SÜTAŞ"), after.get("KALDİ"), after.get("SİBEL AKYOL")], ["laktoz ürünleri", "kahve, sos & şurup, içecek tozu, püre", "yenilebilir bardak"]);
});

test("çalışma kitabı: kategori ve sayım grubu yeni adla, rakamlar ve satırlar yerinde", async () => {
  const sheets = async (x: typeof ds) => {
    const wb = await buildWorkbook(createModel(x), "2026-10", { investments: [], findings: [], now: new Date("2026-11-05T10:00:00Z") });
    return new Map(
      wb.worksheets.map((ws) => {
        const rows: unknown[][] = [];
        ws.eachRow((r: ExcelJS.Row) => void rows.push((r.values as unknown[]).slice(1)));
        return [ws.name, rows];
      }),
    );
  };
  const [before, after] = [await sheets(ds), await sheets(changed)];
  assert.deepEqual([...after.keys()], [...before.keys()]);
  const names = new Map([...SEED_INGREDIENT_CATEGORIES, ...SEED_COUNT_GROUPS].map((c) => [c.name, `Yeni ${c.name}`]));
  // Tedarikçi satırının açıklaması (Gelir-Gider) da kategoriyi yeni adıyla yazar
  const [subs, newSubs] = [supplierSubs(ds), supplierSubs(changed)];
  for (const [label, sub] of subs) if (newSubs.get(label) !== sub) names.set(`${label} (${sub})`, `${label} (${newSubs.get(label)})`);
  const touched = new Map<string, number>();
  for (const [sheet, rows] of before) {
    const next = after.get(sheet)!;
    assert.equal(next.length, rows.length, sheet);
    rows.forEach((row, i) =>
      row.forEach((v, c) => {
        const w = next[i][c];
        if (JSON.stringify(v) === JSON.stringify(w)) return;
        assert.equal(w, names.get(v as string), `${sheet} ${i + 1}. satır`);
        touched.set(sheet, (touched.get(sheet) ?? 0) + 1);
      }),
    );
  }
  // Hammaddeler (kategori + grup), o ayın sayımı (grup başlıkları), sayım kayıtları (grup sütunu), Gelir-Gider (tedarikçiler)
  assert.equal(touched.size, 4, [...touched.keys()].join(", "));
  assert.equal(touched.get("Hammaddeler"), ds.ingredients.length + ds.ingredients.filter((i) => i.countUnit && i.countGroup).length, "her satırın kategorisi ve grubu");
});

// ---------------------------------------------------------------- Ayarlar'ın formu

const item = (c: NamedItem, p: Partial<IngredientListItem> = {}): IngredientListItem => ({ ...c, ingredients: 0, places: [], inLedger: false, reason: builtInReason("kategori", c.key), alwaysActive: !canDeactivateListItem("kategori", c.key), ...p });
const ITEMS = SEED_INGREDIENT_CATEGORIES.map((c) => item(c));
const form = ingredientListForm("kategori");
const view = (rows: readonly IngredientListRow[]) => rows.map((r) => [r.saved?.key ?? null, r.name, r.active]);

test("form: başkasının değişikliği gelir, yazılmakta olan durur; kayıt dönünce yeni satır anahtarını alır, ikinci kayıt ona dayanır", () => {
  const first = form.formOf(ITEMS);
  const typing = { ...first, rows: first.rows.map((r) => (r.saved!.key === "Süt" ? { ...r, name: "Süt ürünleri" } : r)) };
  const server = ITEMS.map((x) => (x.key === "Toz" ? { ...x, active: false } : x.key === "Kahve" ? { ...x, name: "Çekirdek" } : x));
  const synced = form.syncForm(typing, server);
  assert.deepEqual(view(synced.rows).slice(0, 2), [["Kahve", "Çekirdek", true], ["Süt", "Süt ürünleri", true]]);
  assert.equal(synced.rows.find((r) => r.saved?.key === "Toz")!.active, false);
  assert.ok(rowsDirty(synced.rows, synced.items), "yazılan ad kaydedilmedi sayılır");

  const draft: IngredientListRow = { id: "yeni-1", saved: null, name: " Baharat​ ", active: true };
  const sent = [...first.rows, draft];
  const list = sent.map((r) => ({ key: r.saved?.key ?? cleanListName(r.name), name: cleanListName(r.name), active: r.active }));
  const saved = form.savedForm({ ...first, rows: sent }, sent, list);
  assert.deepEqual(saved.items.map(({ key, name, active }) => ({ key, name, active })), list);
  assert.equal(rowsDirty(saved.rows, saved.items), false);
  assert.deepEqual([saved.rows.at(-1)!.id, saved.rows.at(-1)!.saved], ["yeni-1", item({ key: "Baharat", name: "Baharat", active: true })]);
  // Kayıt sürerken geri alınan ad uyarısız silinmez
  const renamed = first.rows.map((r, i) => (i === 1 ? { ...r, name: "Süt ürünleri" } : r));
  const back = form.savedForm(first, renamed, renamed.map((r) => ({ key: r.saved!.key, name: r.name, active: r.active })));
  assert.deepEqual(view(back.rows), view(first.rows));
  assert.ok(rowsDirty(back.rows, back.items), "geri alınan ad kaydedilmedi sayılır");
  const removed = form.removedForm(typing, "Toz");
  assert.deepEqual([removed.items.length, removed.rows.length, removed.rows[1].name], [10, 10, "Süt ürünleri"]);
  assert.deepEqual(ingredientListRowOf(ITEMS[0]), { id: "Kahve", saved: ITEMS[0], name: "Kahve", active: true });
});

test("kart: kullanılan, geçmiş dönemde duran ve yerleşik satır silinmez; kullanım metni iki listenin ilişkisini söyler", () => {
  const free = { key: "Baharat", name: "Baharat", active: true };
  assert.equal(ingredientListDeleteBlock("kategori", item(free)), null);
  assert.match(ingredientListDeleteBlock("kategori", item(free, { ingredients: 2 }))!, /Kullanılan kategori silinemez; pasif yapın/);
  assert.match(ingredientListDeleteBlock("sayim-grubu", item(free, { inLedger: true }))!, /Geçmiş stok dönemlerinde duran grup/);
  assert.match(ingredientListDeleteBlock("kategori", item({ key: PUREE_CATEGORY, name: "Meyve", active: true }))!, /püre pompasıyla ölçülür; silinemez, kullanmıyorsanız pasif yapın/);
  assert.doesNotMatch(ingredientListDeleteBlock("kategori", item({ key: OTHER_INGREDIENT_CATEGORY, name: "Diğer", active: true }))!, /pasif/);
  assert.equal(ingredientListUsage("kategori", item(free)), "kullanılmıyor");
  assert.equal(ingredientListUsage("kategori", item(free, { name: "Kuru baharat", ingredients: 3, places: ["TOZ ÜRÜNLER", "BAR", "DEPO"] })), "3 hammadde · sayımda TOZ ÜRÜNLER, BAR ve 1 grup daha · ilk adı Baharat");
  assert.equal(ingredientListUsage("sayim-grubu", item(free, { ingredients: 1, places: ["Kahve"] })), "1 hammadde · Kahve");
  assert.equal(ingredientListUsage("sayim-grubu", item(free, { inLedger: true })), "geçmiş stok dönemlerinde var");
});

test("kart: satırın hammadde sayısı ve öbür listedeki yerleri; defterde duran ve pasife alınamayan satır", () => {
  const used = [
    { category: "Kahve", group: "BAR", n: 3 },
    { category: "Kahve", group: "DEPO", n: 5 },
    { category: "Süt", group: "BAR", n: 4 },
    { category: "Süt", group: null, n: 2 },
    { category: "BAR", group: "Kahve", n: 70 },
  ];
  const list = (...keys: string[]): NamedItem[] => keys.map((key) => ({ key, name: `${key} adı`, active: key !== "Süt" }));
  const ledger = new Set(["BAR", "Kahve"]);
  const view = (items: IngredientListItem[]) => items.map((c) => [c.key, c.name, c.active, c.ingredients, c.places.join(" / "), c.inLedger, c.alwaysActive]);
  assert.deepEqual(view(ingredientListItems("kategori", list("Süt", "Kahve", OTHER_INGREDIENT_CATEGORY), used, (k) => `raf ${k}`, ledger)), [
    ["Süt", "Süt adı", false, 6, "raf BAR", false, false],
    ["Kahve", "Kahve adı", true, 8, "raf DEPO / raf BAR", false, false],
    [OTHER_INGREDIENT_CATEGORY, "Diğer adı", true, 0, "", false, true],
  ]);
  assert.deepEqual(view(ingredientListItems("sayim-grubu", list("BAR", "DEPO", OTHER_COUNT_GROUP), used, (k) => `tür ${k}`, ledger)), [
    ["BAR", "BAR adı", true, 7, "tür Süt / tür Kahve", true, false],
    ["DEPO", "DEPO adı", true, 5, "tür Kahve", false, false],
    [OTHER_COUNT_GROUP, `${OTHER_COUNT_GROUP} adı`, true, 0, "", false, true],
  ]);
  for (const kind of INGREDIENT_LIST_KINDS)
    for (const c of ingredientListItems(kind, kind === "kategori" ? SEED_INGREDIENT_CATEGORIES : SEED_COUNT_GROUPS, [], (k) => k, new Set())) assert.equal(c.reason, builtInReason(kind, c.key), c.key);
});

test("kartın notu: listede olmayan kategori Hammaddeler'de sonda, grup sayımda malzemesinin sırasında; eklenemeyen yazım malzemenin kartından düzeltilir", () => {
  const used = (...pairs: [string, string | null][]) => pairs.map(([category, group]) => ({ category, group, n: 1 }));
  assert.equal(ingredientListNote("kategori", SEED_INGREDIENT_CATEGORIES, used(["Kahve", "ESKİ RAF"], ["Süt", null])), null);
  assert.equal(ingredientListNote("sayim-grubu", SEED_COUNT_GROUPS, used(["Sarf", "TATLILAR"], ["Süt", null])), null);
  assert.equal(
    ingredientListNote("kategori", SEED_INGREDIENT_CATEGORIES, used(["Sarf", "TATLILAR"], ["Eski", null], ["Sarf", null])),
    "Listede olmayıp hammaddelerde duran eski kategori: Eski, Sarf. Hammaddeler'de bu adla, sonda görünür; aynı adla eklerseniz listeye girer.",
  );
  assert.equal(
    ingredientListNote("sayim-grubu", SEED_COUNT_GROUPS, used(["Sarf", "ESKİ RAF"])),
    "Listede olmayıp hammaddelerde duran eski grup: ESKİ RAF. Sayımda bu adla, malzemelerinin sırasında görünür; aynı adla eklerseniz listeye girer.",
  );
  // Listedeki adın ya da ilk adın başka yazımı ve ad kuralına uymayan değer eklenemez
  const list = change(SEED_INGREDIENT_CATEGORIES, { Süt: { name: "Laktozlu" } });
  assert.equal(
    ingredientListNote("kategori", list, used(["kahve", null], ["SÜT", null], ["=x", null])),
    "Bu yazımla listeye eklenemeyen eski kategori: =x, kahve, SÜT. Malzemenin kartından listedeki adı seçin.",
  );
  const both = ingredientListNote("kategori", list, used(["kahve", null], ["Sarf", null])) ?? "";
  assert.match(both, /eski kategori: Sarf\..* eklenemeyen eski kategori: kahve\./);
  // Notun dediği doğru: sayımda eski grup malzemesinin yerinde
  const first = [...ds.ingredients].filter((i) => i.countUnit).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)[0];
  const moved = { ...ds, ingredients: ds.ingredients.map((i) => (i.id === first.id ? { ...i, countGroup: "ESKİ RAF" } : i)) };
  assert.equal(createModel(moved).stockSheet("2026-10").groups[0].name, "ESKİ RAF");
});

test("kaynak: listeler tablodan; kodda eski sabit listeler yok, hammaddenin kategorisini gösteren sorgu adıyla okur", () => {
  const grep = (args: string[]) => {
    try {
      return execFileSync("git", ["grep", "-l", "--untracked", ...args], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean).sort();
    } catch (e) {
      if ((e as { status?: number }).status === 1) return [];
      throw e;
    }
  };
  assert.deepEqual(grep(["-wE", "INGREDIENT_CATEGORIES|COUNT_GROUPS", "--", "src", "scripts", "docs"]), []);
  // Kategoriyi kayıttaki değeriyle okuyan sorgular: veri kümesi (ad ekranda konur), Tahmini stok (yalnız ambalaj ayrımı),
  // "Listeye ekle" (kayda yazar) ve listenin kendi okuyucuları. Yeni bir yer gösterecekse ingredientCategoryName kullanır
  assert.deepEqual(grep(["-F", "s.ingredients.category", "--", "src"]), [
    "src/app/panel/ayarlar/ingredient-lists-card.tsx",
    "src/server/data/count-item.ts",
    "src/server/data/stock-estimate.ts",
    "src/server/ingredient-lists.ts",
  ]);
  assert.match(readFileSync(join(root, "src/server/data/dataset.ts"), "utf8"), /loadIngredientCategories\(db\),\s+loadCountGroups\(db\)/);
});
