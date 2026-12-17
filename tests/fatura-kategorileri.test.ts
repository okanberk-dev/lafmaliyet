// Fatura kategorileri tablodan (P6a, 17 Aralık 2026; docs/PARASUT.md › 4a): göçün tohumu kodun yerleşik listesiyle aynı;
// ad değişince ve kategori pasife alınınca gelir-gider, fatura payları ve çalışma kitabının rakamları oynamaz; pasif
// kategori yeni seçimde çıkmaz, kuralda ve geçmişte geçer; ad kuralları; kodda ve belgelerde kişi adı kalmadı.
// Çalıştırma: npx tsx --test tests/fatura-kategorileri.test.ts

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import type ExcelJS from "exceljs";

import { buildWorkbook } from "../src/app/api/export/workbook";
import { createModel } from "../src/lib/calc/engine";
import { COMMISSION_CATEGORY } from "../src/lib/constants";
import {
  BUILT_IN_INVOICE_CATEGORIES,
  canDeactivateCategory,
  categoryName,
  categoryNameIssue,
  categoryRole,
  DEFAULT_INVOICE_CATEGORY,
  foldCategoryName,
  goodsCategoryNames,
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
  // Altın dosyalar göçten önceki çıktının kendisidir, yeniden üretilmez
  assert.deepEqual(files(["-F", PARTNER_CATEGORY]).sort(), [
    "drizzle/0141_fatura_kategorileri.sql",
    "tests/fixtures/para-altin/calisma-kitabi.json",
    "tests/fixtures/para-altin/db/disa-aktarim.json",
  ]);
  assert.deepEqual(files(["-wE", "INVOICE_CATEGORIES|SEPARATE_CATEGORIES|GOODS_CATEGORIES|LINKABLE_CATEGORIES", "--", "src", "scripts"]), []);
  // Liste ayarlanan bir şeydir: ekran ve rapor onu tablodan okur
  assert.match(readFileSync(join(root, "src/server/data/dataset.ts"), "utf8"), /invoiceCategories/);
});
