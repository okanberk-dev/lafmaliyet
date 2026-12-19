// Fatura kategorileri tablodan (P6a, 17 Aralık 2026; docs/PARASUT.md › 4a): göçün tohumu kodun yerleşik listesiyle aynı;
// ad değişince ve kategori pasife alınınca gelir-gider, fatura payları ve çalışma kitabının rakamları oynamaz; pasif
// kategori yeni seçimde çıkmaz, kuralda ve geçmişte geçer; ad kuralları; kodda ve belgelerde kişi adı kalmadı. Bağımsız
// incelemenin bulguları: "aynı gider iki kez" görünen ada bakar, "Mal maliyeti = …" çalışma kitabıyla aynı kümeyi yazar,
// seçeneğin değeri hep açık yazılır, görünmeyen karakter ve çift boşluk adda kalmaz, formun satırları sunucuyla birleşir.
// Çalıştırma: npx tsx --test tests/fatura-kategorileri.test.ts

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type ExcelJS from "exceljs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { buildWorkbook } from "../src/app/api/export/workbook";
import { formOf, mergeRows, nameChanged, removedForm, rowOf, rowsDirty, savedForm, syncForm, type CategoryRow, type InvoiceCategoryItem } from "../src/app/panel/ayarlar/invoice-category-rows";
import { CategoryOptions } from "../src/app/panel/faturalar/category-options";
import { createModel } from "../src/lib/calc/engine";
import { COMMISSION_CATEGORY } from "../src/lib/constants";
import {
  BUILT_IN_INVOICE_CATEGORIES,
  canDeactivateCategory,
  categoryName,
  categoryNameIssue,
  categoryRole,
  cleanCategoryName,
  DEFAULT_INVOICE_CATEGORY,
  foldCategoryName,
  goodsCategoryNames,
  goodsCostNames,
  isBuiltInCategory,
  isGoodsCategory,
  isMappableCategory,
  isSeparateCategory,
  NEW_CATEGORY_ROLES,
  OTHER_INVOICE_CATEGORY,
  reportCategories,
  selectableCategories,
  type InvoiceCategory,
} from "../src/lib/invoice-categories";
import { REASON_TARGET } from "../src/lib/invoice-split";
import { pickCategory, recategorizeFromLines } from "../src/server/parasut/mapping";
import { baslangicVeriKumesi, investmentSeed, readSeedData } from "./fixtures/baslangic";
import { PARTNER_CATEGORY, SEED_CATEGORIES } from "./helpers/fatura-kategorileri";

const root = join(__dirname, "..");
const change = (key: string, p: Partial<InvoiceCategory>) => SEED_CATEGORIES.map((c) => (c.key === key ? { ...c, ...p } : c));
/** Bütün kategorilerin adı değişmiş, pasife alınabilenler pasif: kayıtlardaki anahtarlar aynı */
const RENAMED: InvoiceCategory[] = SEED_CATEGORIES.map((c, i) => ({ ...c, name: `Yeni ad ${i + 1}`, active: !canDeactivateCategory(c.key) }));

test("göçün tohumu: yerleşik liste aynı sırada ve rolde; fazladan yalnız ortak hesabı; adlar anahtarın kendisi", () => {
  assert.deepEqual(SEED_CATEGORIES.filter((c) => c.role !== "ortak_hesabi"), BUILT_IN_INVOICE_CATEGORIES);
  assert.equal(SEED_CATEGORIES.filter((c) => c.role === "ortak_hesabi").length, 1);
  assert.ok(SEED_CATEGORIES.every((c) => c.name === c.key && c.active));
  // Göçten önceki kodun sırası: ortak hesabı Karaoke box ile Temizlik & Sarf arasındaydı
  const keys = SEED_CATEGORIES.map((c) => c.key);
  assert.deepEqual([keys[keys.indexOf(PARTNER_CATEGORY) - 1], keys[keys.indexOf(PARTNER_CATEGORY) + 1]], ["Karaoke box", "Temizlik & Sarf"]);
  assert.equal(isBuiltInCategory(PARTNER_CATEGORY), false);
  // Kodun anahtarla yazdığı her yer listede
  for (const k of [DEFAULT_INVOICE_CATEGORY, OTHER_INVOICE_CATEGORY, COMMISSION_CATEGORY, ...Object.values(REASON_TARGET).filter((v) => !v.startsWith("__"))]) assert.ok(isBuiltInCategory(k), k);
  assert.deepEqual([DEFAULT_INVOICE_CATEGORY, COMMISSION_CATEGORY, OTHER_INVOICE_CATEGORY].map(canDeactivateCategory), [false, false, false]);
  assert.ok(!NEW_CATEGORY_ROLES.includes("komisyon"), "komisyon yalnız yerleşik kategorinin");
});

test("rol ve ad: kod kategoriyi rolüyle tanır; listede olmayan eski değer gider sayılır ve kendi adıyla görünür", () => {
  assert.deepEqual(["Ambalaj", "Hizmet", "Komisyon", "Karaoke box", PARTNER_CATEGORY].map((k) => categoryRole(SEED_CATEGORIES, k)), ["mal", "gider", "komisyon", "kafe_disi", "ortak_hesabi"]);
  assert.equal(isSeparateCategory(SEED_CATEGORIES, PARTNER_CATEGORY), true);
  assert.equal(isMappableCategory(SEED_CATEGORIES, PARTNER_CATEGORY), false);
  assert.deepEqual([categoryRole(SEED_CATEGORIES, "Eski kategori"), categoryName(SEED_CATEGORIES, "Eski kategori")], ["gider", "Eski kategori"]);
  const cats = change("Ambalaj", { name: "Paket malzemesi" });
  assert.equal(categoryName(cats, "Ambalaj"), "Paket malzemesi");
  assert.equal(isGoodsCategory(cats, "Ambalaj"), true);
  assert.equal(isGoodsCategory(cats, "Paket malzemesi"), false, "yeni ad kayıtlarda durmaz, anahtar değildir");
  assert.deepEqual(goodsCategoryNames(change("Ambalaj", { active: false })), ["Hammadde & İçecek", "Tatlı & Hazır Ürün"]);
});

test("pasif: yeni seçimde çıkmaz, kaydın bugünkü kategorisi kalır; raporda yalnız faturası varsa", () => {
  const cats = change("Hizmet", { active: false });
  assert.ok(!selectableCategories(cats).some((c) => c.key === "Hizmet"));
  assert.ok(selectableCategories(cats, "Hizmet").some((c) => c.key === "Hizmet"));
  assert.deepEqual(selectableCategories(cats, "Eski kategori").at(-1), { key: "Eski kategori", name: "Eski kategori", role: "gider", active: false });
  assert.ok(!reportCategories(cats, []).includes("Hizmet"));
  assert.deepEqual(reportCategories(cats, ["Hizmet"]), reportCategories(SEED_CATEGORIES, []), "faturası olan pasif yerinde");
});

test("pasif ve eşitleme: ipucu pasif kategoriye yazmaz; açık kural ve tedarikçinin geçmişi yazar (kafe dışı fatura kafeye düşmez)", () => {
  const d = { supplier: "Yeni Firma", description: "Temizlik hizmet bedeli", parasutCategory: null, lines: [] };
  assert.equal(pickCategory(d, [], new Map(), SEED_CATEGORIES).category, "Hizmet");
  const cats = change("Hizmet", { active: false });
  assert.notEqual(pickCategory(d, [], new Map(), cats).category, "Hizmet");
  const partner = change(PARTNER_CATEGORY, { active: false });
  const rule = { matchType: "supplier" as const, pattern: "pruva", category: PARTNER_CATEGORY, priority: 1 };
  const pruva = { supplier: "Pruva", description: null, parasutCategory: null, lines: [{ productName: "SÜT 1 LT" }] };
  assert.equal(pickCategory(pruva, [rule], new Map(), partner).category, PARTNER_CATEGORY);
  assert.equal(isSeparateCategory(partner, PARTNER_CATEGORY), true);
  // Silinmiş kategoriye yazan eski kural atlanır
  assert.notEqual(pickCategory(pruva, [{ ...rule, category: "Silinmiş" }], new Map(), partner).category, "Silinmiş");
  assert.equal(recategorizeFromLines({ category: "Diğer", needsReview: true, origin: "parasut", supplier: "X", description: null, note: null } as never, [], [], cats), null);
});

test("ad değişince ve pasife alınınca hesaplar bayt bayt aynı: gelir-gider hücreleri, mal alışı, başabaş", () => {
  const ds = baslangicVeriKumesi(root);
  ds.currentMonth = "2026-10";
  // Başlangıç verisinde kafe dışı fatura yok: iki rolden de birer fatura
  const extra = (id: number, category: string, amount: number) => ({ ...ds.invoices[0], id, date: "2026-09-14", supplier: "Pruva", category, amount, discount: 0, payable: amount * 1.1, lines: undefined });
  ds.invoices = [...ds.invoices, extra(900_001, PARTNER_CATEGORY, 5_000), extra(900_002, "Karaoke box", 70_000)];
  const a = createModel(ds);
  const b = createModel({ ...ds, invoiceCategories: RENAMED });
  for (const m of ["2026-07", "2026-08", "2026-09", "2026-10"]) {
    const values = (x: typeof a) => [...x.pnlMonth(m).cells].map(([k, c]) => [k, c.value]);
    assert.deepEqual(values(b), values(a), m);
    assert.equal(b.goodsPurchases(m), a.goodsPurchases(m), m);
    assert.equal(b.breakEvenFixedFor(m), a.breakEvenFixedFor(m), m);
  }
  // Ortak hesabının rolü gider olsaydı rakam oynardı: aynılık boş bir karşılaştırma değil
  const asCafe = createModel({ ...ds, invoiceCategories: change(PARTNER_CATEGORY, { role: "mal" }) });
  assert.notDeepEqual(["2026-07", "2026-08", "2026-09", "2026-10"].map((m) => asCafe.goodsPurchases(m)), ["2026-07", "2026-08", "2026-09", "2026-10"].map((m) => a.goodsPurchases(m)));
});

test("çalışma kitabı: adı değişen kategorinin satırı aynı yerde ve aynı rakamda, yeni adla; faturanın satırı da yeni adla", () => {
  const ds = baslangicVeriKumesi(root);
  ds.currentMonth = "2026-10";
  const seed = readSeedData(root);
  const book = (cats: readonly InvoiceCategory[]) =>
    buildWorkbook(createModel({ ...ds, invoiceCategories: cats }), "2026-09", { investments: seed.investments.map(investmentSeed), findings: seed.findings, now: new Date("2026-10-20T10:00:00Z") });
  const cellText = (c: ExcelJS.Cell) => String(c.formula ?? c.value ?? "") + "|" + String(c.result ?? "");
  const dump = (wb: ExcelJS.Workbook) => wb.worksheets.flatMap((ws) => {
    const out: string[] = [];
    ws.eachRow((r, i) => r.eachCell((c, j) => void out.push(`${ws.name}!${i}:${j} ${cellText(c)}`)));
    return out;
  });
  const before = dump(book(SEED_CATEGORIES));
  const after = dump(book(change("Ambalaj", { name: "Paket malzemesi" })));
  assert.equal(after.length, before.length);
  const diff = before.flatMap((x, i) => (x === after[i] ? [] : [[x, after[i]]]));
  assert.ok(diff.length > 0);
  for (const [x, y] of diff) assert.equal(y, x.replaceAll("Ambalaj", "Paket malzemesi"), "yalnız ad değişti");
});

test("ad kuralları: boş, uzun, formül jokeri ve süzgeç sözcüğü olmaz; aynı ad büyük/küçük harf ve aksan saymaz", () => {
  for (const ok of ["Kırtasiye", "Bakım & Onarım", "Su / elektrik", "3. taraf", "Ambalaj (yeni)"]) assert.equal(categoryNameIssue(ok), null, ok);
  for (const bad of ["", "   ", "x".repeat(61), "=SUM(A1)", "* hepsi", "Bakım*", "Ne?", "a~b", "a<b", 'a"b', "a\nb", "__mal", "mal", " MAL "]) assert.notEqual(categoryNameIssue(bad), null, JSON.stringify(bad));
  for (const c of SEED_CATEGORIES) assert.equal(categoryNameIssue(c.name), null, c.name);
  assert.equal(foldCategoryName("  KIRTASİYE  Gideri "), foldCategoryName("kırtasiye gideri"));
  assert.notEqual(foldCategoryName("Su & Gaz"), foldCategoryName("Su Gaz"));
});

test("ad temizliği: iç boşluk teke iner, görünmeyen karakter ayıklanır; yalnız onlardan oluşan ad boştur", () => {
  assert.equal(cleanCategoryName("  Kargo   gideri "), "Kargo gideri");
  assert.equal(cleanCategoryName("Su\u00a0\u00a0Gaz"), "Su Gaz", "bölünmez boşluk da boşluktur");
  // Sıfır genişlikli boşluk ve birleştirici, yumuşak tire, kelime birleştirici, BOM, yön işareti, biçim seçici
  for (const c of ["\u200b", "\u200d", "\u00ad", "\u2060", "\ufeff", "\u200e", "\ufe0f", "\u034f", "\u3164"]) {
    const name = `Kar${c}go${c}`;
    assert.equal(cleanCategoryName(name), "Kargo", JSON.stringify(c));
    assert.equal(foldCategoryName(name), foldCategoryName("KARGO"), JSON.stringify(c));
    assert.equal(categoryNameIssue(name), null);
    assert.equal(categoryNameIssue(`${c} ${c}`), "Kategori adı gerekli", JSON.stringify(c));
  }
  for (const c of SEED_CATEGORIES) assert.equal(cleanCategoryName(c.name), c.name, "tohumun adları temiz: bugünkü liste değişmez");
});

test("seçeneğin değeri hep açık yazılır: tarayıcı değersiz seçenekte görünen yazıyı boşlukları tekleyerek değer sayar", () => {
  const options = [...SEED_CATEGORIES, { key: "Su  Gaz", name: "Su  Gaz", role: "gider" as const, active: true }, { key: "Hizmet", name: "Danışmanlık", role: "gider" as const, active: true }];
  const html = renderToStaticMarkup(createElement("select", null, createElement(CategoryOptions, { options })));
  const esc = (t: string) => t.replaceAll("&", "&amp;");
  assert.deepEqual([...html.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)].map((m) => [m[1], m[2]]), options.map((c) => [esc(c.key), esc(c.name)]));
});

test("\"Mal maliyeti = …\": tutara giren pasif kategori de yazılır, çalışma kitabının satırıyla aynı; kimse pasif değilken metin aynı", () => {
  const all = SEED_CATEGORIES.map((c) => c.key);
  for (const used of [[], all, ["Eski kategori"]]) assert.deepEqual(goodsCostNames(SEED_CATEGORIES, used), goodsCategoryNames(SEED_CATEGORIES));
  const cats = change("Ambalaj", { active: false });
  assert.deepEqual(goodsCostNames(cats, ["Hizmet"]), ["Hammadde & İçecek", "Tatlı & Hazır Ürün"], "faturası olmayan pasif yazılmaz");
  assert.deepEqual(goodsCostNames(cats, ["Ambalaj"]), ["Hammadde & İçecek", "Tatlı & Hazır Ürün", "Ambalaj"]);
  const ds = { ...baslangicVeriKumesi(root), currentMonth: "2026-10", invoiceCategories: change("Ambalaj", { active: false, name: "Paket" }) };
  const names = goodsCostNames(ds.invoiceCategories, ds.invoices.map((i) => i.category));
  assert.ok(names.includes("Paket"), "başlangıç verisinde Ambalaj faturası var");
  const seed = readSeedData(root);
  const wb = buildWorkbook(createModel(ds), "2026-09", { investments: seed.investments.map(investmentSeed), findings: seed.findings, now: new Date("2026-10-20T10:00:00Z") });
  const labels: string[] = [];
  wb.getWorksheet("Aylık Alımlar")!.eachRow((r) => void labels.push(String(r.getCell(1).value ?? "")));
  assert.ok(labels.includes(`Mal maliyeti (${names.join(" + ")})`), labels.filter((l) => l.startsWith("Mal")).join());
  // Faturalar: formül bu kümeyi yazar, "Kategorisini … yapın" yalnız seçilebilenleri
  const page = readFileSync(join(root, "src/app/panel/faturalar/page.tsx"), "utf8");
  assert.match(page, /const goodsNames = goodsCostNames\(cats, invoices\.map\(\(i\) => i\.category\)\)\.join\(" \+ "\);/);
  assert.equal(page.match(/\$\{goodsNames\}/g)?.length, 3);
  assert.match(page, /<ReviewNotice [^>]*goodsNames=\{goodsCategoryNames\(cats\)\.join\(", "\)\}/);
});

test("aynı gider iki kez: kategorinin görünen adına bakılır, kayıttaki anahtara değil (iki yönlü)", () => {
  const base = baslangicVeriKumesi(root);
  const month = "2026-11";
  const found = (key: string, name: string) => {
    const cats = [...SEED_CATEGORIES.filter((c) => c.key !== key), { key, name, role: "gider" as const, active: true }];
    const model = createModel({
      ...base,
      currentMonth: "2026-12",
      invoiceCategories: cats,
      months: [...base.months.filter((m) => m.month !== month), { month, openDays: 30, posRevenue: 100_000, discounts: 0, offRevenue: 0, cardShare: null, note: null }],
      fixedExpenses: [{ id: 9100, name: "Muhasebe", section: "genel", period: "aylik", amount: 5000, note: null, active: true, startMonth: "2026-01", endMonth: null, sortOrder: 99, branchId: null }],
      expenseCategories: [{ id: 71, name: "Dış alımlar", section: "genel", panelGroup: "diger", invoiceCategory: key, monthly: false, active: true, sortOrder: 1 }],
      expenseEntries: [],
      invoices: [{ id: 9900, date: `${month}-30`, supplier: "Yıldız Ltd", description: null, invoiceNo: null, category: key, amount: 5000, discount: 0, payable: 6000, unpaid: false, note: null }],
    });
    assert.equal(model.pnlMonth(month).cells.get("expense:71")?.value, 5000, "fatura bu ay sayılıyor");
    return model.duplicateExpenses(month).flatMap((d) => d.matches.map((m) => [m.kind, m.label]));
  };
  assert.deepEqual(found("Hizmet", "Muhasebe"), [["fatura", "Yıldız Ltd"]], "adı Muhasebe yapılan kategorinin faturası uyarır");
  assert.deepEqual(found("Muhasebe", "Kargo"), [], "ilk adı Muhasebe olan, artık Kargo denen kategori uyarmaz");
  assert.deepEqual(found("Hizmet", "Hizmet"), []);
});

// ---------------------------------------------------------------- Ayarlar'daki formun satırları

const item = (c: InvoiceCategory, p: Partial<InvoiceCategory> = {}): InvoiceCategoryItem => ({ ...c, ...p, invoices: 0, rules: 0, expenseName: null, builtIn: isBuiltInCategory(c.key), alwaysActive: !canDeactivateCategory(c.key) });
const ITEMS = SEED_CATEGORIES.slice(0, 5).map((c) => item(c));
const view = (rows: readonly CategoryRow[]) => rows.map((r) => [r.saved?.key ?? null, r.name, r.active]);

test("form: dokunulmamış ad, aktiflik ve sıra sunucudaki yeni değeri alır; yazılmakta olan korunur", () => {
  const [a, b, c, d, e] = ITEMS;
  // Başkası: a'nın adı, b'nin aktifliği, d ile e'nin sırası. Bu sekmede: c'nin adı ve aktifliği yazılıyor, sonda yeni satır
  const server = [item(a, { name: "Yeni a" }), item(b, { active: false }), item(c, { active: false }), e, d];
  const draft: CategoryRow = { id: "yeni-1", saved: null, name: "Kargo", role: "gider", active: true };
  const rows = [...ITEMS.map(rowOf).map((r) => (r.id === c.key ? { ...r, name: "Yazılan c" } : r)), draft];
  const merged = mergeRows(rows, ITEMS.map(rowOf), server);
  assert.deepEqual(view(merged), [
    [a.key, "Yeni a", true],
    [b.key, b.name, false],
    [c.key, "Yazılan c", false],
    [e.key, e.name, true],
    [d.key, d.name, true],
    [null, "Kargo", true],
  ]);
  assert.ok(rowsDirty(merged, server), "yazılan ad ve yeni satır kaydedilmedi");
  // Hiçbir şeye dokunulmadıysa form sunucunun listesidir
  const clean = mergeRows(ITEMS.map(rowOf), ITEMS.map(rowOf), server);
  assert.deepEqual(view(clean), server.map((x) => [x.key, x.name, x.active]));
  assert.equal(rowsDirty(clean, server), false);
});

test("form: kullanıcının sırası ve aktifliği korunur; silinen düşer, başkasının eklediği gelir, kaydedilen yeni satır anahtarını alır", () => {
  const [a, b, c, d] = ITEMS;
  const base = [a, b, c, d];
  const moved = [b, a, c, d].map(rowOf).map((r) => (r.id === c.key ? { ...r, active: false } : r));
  const server = [item(a, { name: "Yeni a" }), b, c, item(ITEMS[4])];
  const merged = mergeRows(moved, base.map(rowOf), server);
  assert.deepEqual(view(merged), [
    [b.key, b.name, true],
    [a.key, "Yeni a", true],
    [c.key, c.name, false],
    [ITEMS[4].key, ITEMS[4].name, true],
  ]);
  const added: CategoryRow = { id: "yeni-1", saved: null, name: " Kargo  gideri\u200b ", role: "gider", active: true };
  const kargo = item({ key: "Kargo gideri", name: "Kargo gideri", role: "gider", active: true });
  const after = mergeRows([...base.map(rowOf), added], base.map(rowOf), [...base, kargo]);
  assert.deepEqual([after.at(-1)!.saved?.key, after.at(-1)!.name], ["Kargo gideri", "Kargo gideri"]);
  assert.equal(rowsDirty(after, [...base, kargo]), false);
});

test("form: sondaki boşluk ve çift boşluk değişiklik sayılmaz; kayıttan sonra satır sunucunun temizlediği adı gösterir", () => {
  const rows = ITEMS.map(rowOf);
  const typed = rows.map((r, i) => (i === 3 ? { ...r, name: "Tanıtım  ve reklam " } : r));
  assert.ok(nameChanged(typed[3]) && rowsDirty(typed, ITEMS));
  const saved = ITEMS.map((x, i) => (i === 3 ? item(x, { name: "Tanıtım ve reklam" }) : x));
  const merged = mergeRows(typed, ITEMS.map(rowOf), saved);
  assert.equal(merged[3].name, "Tanıtım ve reklam");
  assert.equal(rowsDirty(merged, saved), false, "\"kaydedilmedi\" uyarısı kalmaz");
  const space = rows.map((r, i) => (i === 3 ? { ...r, name: `${r.name} ` } : r));
  assert.equal(rowsDirty(space, ITEMS), false, "yalnız boşluk kaydedilecek bir şey değildir");
  // Düzenleyici bu fonksiyonları ve formun dayandığı listeyi kullanır (hammadde kategorileri ve sayım gruplarıyla ortak)
  const editor = readFileSync(join(root, "src/app/panel/ayarlar/list-editor.tsx"), "utf8");
  assert.match(editor, /setForm\(\(f\) => ops\.syncForm\(f, listed\)\)/);
  assert.match(editor, /const dirty = rowsDirty\(rows, items\);/);
  assert.match(editor, /items\.map\(\(\{ key, name, active \}\) => \(\{ key, name, active \}\)\)/);
  assert.match(editor, /setForm\(\(f\) => ops\.savedForm\(f, sent, res\.data\)\)/);
  assert.match(editor, /setForm\(\(f\) => ops\.removedForm\(f, key\)\)/);
  assert.doesNotMatch(editor.slice(editor.indexOf("const { items, rows } = form;")), /\blisted\b/, "sayfanın listesi yalnız forma girer; kayıt, uyarı ve özet formun dayandığı listeden");
  const own = readFileSync(join(root, "src/app/panel/ayarlar/invoice-categories-editor.tsx"), "utf8");
  assert.match(own, /listed=\{categories\}\s+form=\{categoryForm\}/);
  assert.equal(own.match(/\bcategories\b(?!")/g)?.length, 3, "sayfanın listesi yalnız ortak düzenleyiciye gider");
});

/** Eylemin döndürdüğü liste: gönderilen satırlar, sunucunun temizlediği adla */
const returned = (rows: readonly CategoryRow[]) => rows.map((r): InvoiceCategory => ({ key: r.saved?.key ?? cleanCategoryName(r.name), name: cleanCategoryName(r.name), role: r.role, active: r.active }));

test("form: kayıt döner dönmez yeni listeye dayanır; sayfa yenilenmeden yapılan ikinci kayıt bayat sayılmaz", () => {
  const first = formOf(ITEMS);
  const draft: CategoryRow = { id: "yeni-1", saved: null, name: "Kargo ", role: "kafe_disi", active: true };
  const sent = [...first.rows.map((r, i) => (i === 3 ? { ...r, active: false } : r)), draft];
  const list = returned(sent);
  const saved = savedForm({ ...first, rows: sent }, sent, list);
  // Sunucuya bir sonraki kayıtta gidecek liste, sunucudakinin aynısı
  assert.deepEqual(saved.items.map(({ key, name, role, active }) => ({ key, name, role, active })), list);
  assert.equal(rowsDirty(saved.rows, saved.items), false, "\"kaydedilmedi\" uyarısı sayfayı beklemez");
  assert.deepEqual([saved.rows.at(-1)!.saved?.key, saved.rows.at(-1)!.name, saved.rows.at(-1)!.id], ["Kargo", "Kargo", "yeni-1"], "satırın ekrandaki kimliği değişmez (odak kaybolmaz)");
  assert.deepEqual([saved.items.at(-1)!.invoices, saved.items.at(-1)!.builtIn, saved.items[0].alwaysActive], [0, false, true]);
  // Sayfa gelince (sayılarla) yazılmakta olan ikinci değişiklik korunur
  const typing = { ...saved, rows: saved.rows.map((r, i) => (i === 4 ? { ...r, active: false } : r)) };
  const page = syncForm(typing, saved.items.map((x) => ({ ...x, invoices: 7 })));
  assert.deepEqual([page.rows[4].active, page.rows[3].active, page.rows[0].saved?.invoices], [false, false, 7]);
  assert.ok(rowsDirty(page.rows, page.items));
  // Hiçbir şey değişmediyse eylem aynı listeyi döner; form takılmaz
  assert.deepEqual(view(savedForm(first, first.rows, ITEMS).rows), view(first.rows));
});

test("form: kayıt sürerken ilk hâline döndürülen ad, aktiflik ve sıra silinmez, kaydedilmedi olarak kalır", () => {
  const first = formOf(ITEMS);
  const at = 3;
  const swap = (rows: readonly CategoryRow[]) => rows.map((r, i) => (i === at ? rows[at + 1] : i === at + 1 ? rows[at] : r));
  const edits: Record<string, (rows: readonly CategoryRow[]) => readonly CategoryRow[]> = {
    ad: (rows) => rows.map((r, i) => (i === at ? { ...r, name: "Başka ad" } : r)),
    aktiflik: (rows) => rows.map((r, i) => (i === at ? { ...r, active: !r.active } : r)),
    sıra: swap,
  };
  for (const [what, edit] of Object.entries(edits)) {
    const sent = edit(first.rows);
    // Kayıt sürerken geri alındı: ekrandaki satırlar yine ilk hâl
    const saved = savedForm(first, sent, returned(sent));
    assert.deepEqual(view(saved.rows), view(first.rows), what);
    assert.ok(rowsDirty(saved.rows, saved.items), `${what}: "kaydedilmedi" uyarısı çıkar, Kaydet açılır`);
    // Sayfanın yenilenmesi de silmez
    const page = syncForm(saved, saved.items.map((x) => ({ ...x })));
    assert.deepEqual(view(page.rows), view(first.rows), what);
    assert.ok(rowsDirty(page.rows, page.items), what);
    // Geri alınmadıysa kaydedilen hâl durur, uyarı yok
    const kept = savedForm({ ...first, rows: sent }, sent, returned(sent));
    assert.deepEqual([view(kept.rows), rowsDirty(kept.rows, kept.items)], [view(sent), false], what);
  }
  // Yeni satırın adı kayıt sürerken değişti: kaydedilen kategoriye bağlanır, yazılan ad kaydedilmedi olarak durur
  const draft: CategoryRow = { id: "yeni-1", saved: null, name: "Kargo", role: "gider", active: true };
  const sent = [...first.rows, draft];
  const renamed = savedForm({ ...first, rows: [...first.rows, { ...draft, name: "Kargo gideri" }] }, sent, returned(sent));
  assert.deepEqual([renamed.rows.length, renamed.rows.at(-1)!.saved?.key, renamed.rows.at(-1)!.name], [sent.length, "Kargo", "Kargo gideri"]);
  assert.ok(rowsDirty(renamed.rows, renamed.items));
});

test("form: silinen kategori dayanılan listeden de düşer; yazılmakta olan durur", () => {
  const first = formOf(ITEMS);
  const typing = { ...first, rows: first.rows.map((r, i) => (i === 3 ? { ...r, name: "Yazılan" } : r)) };
  const after = removedForm(typing, ITEMS[4].key);
  assert.deepEqual(after.items.map((x) => x.key), ITEMS.filter((_, i) => i !== 4).map((x) => x.key));
  assert.deepEqual([after.rows.length, after.rows[3].name], [ITEMS.length - 1, "Yazılan"]);
  assert.equal(rowsDirty(removedForm(first, ITEMS[4].key).rows, removedForm(first, ITEMS[4].key).items), false);
});

test("kaynak: ortak hesabının kategori adı yalnız göçün tohumunda; kodda eski sabit listeler yok", () => {
  const files = (args: string[]) => {
    try {
      return execFileSync("git", ["grep", "-l", "--untracked", ...args], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
    } catch (e) {
      // Eşleşme yoksa git grep 1 ile biter
      if ((e as { status?: number }).status === 1) return [];
      throw e;
    }
  };
  // Altın dosyalar göçten önceki çıktının kendisidir (DP5-b yalnız kafe dışı satırların SUMIFS ölçütünü yeniledi; ad etikette
  // ve ölçütte aynı dosyalarda kalır)
  assert.deepEqual(files(["-F", PARTNER_CATEGORY]).sort(), [
    "drizzle/0141_fatura_kategorileri.sql",
    "tests/fixtures/para-altin/calisma-kitabi.json",
    "tests/fixtures/para-altin/db/disa-aktarim.json",
  ]);
  assert.deepEqual(files(["-wE", "INVOICE_CATEGORIES|SEPARATE_CATEGORIES|GOODS_CATEGORIES|LINKABLE_CATEGORIES", "--", "src", "scripts"]), []);
  // Liste ayarlanan bir şeydir: ekran ve rapor onu tablodan okur
  assert.match(readFileSync(join(root, "src/server/data/dataset.ts"), "utf8"), /invoiceCategories/);
});
