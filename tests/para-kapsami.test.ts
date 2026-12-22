// "Tümü" yalnız ana para birimini toplar (P4; plan: AsilPOS deposunun docs/09-KENYA-PERAKENDE.md §5.1; docs/SUBE.md ›
// Tümü ve para birimi). Kaynak taraması (emsal tests/sube-ayrimi.test.ts) ve saf kurallar:
//
// (a) Para tablolarından okuyan her sorgu ya para yardımcısından geçer (paraBranchWhere, paraBranchWhereWithShared,
//     currentParaBranchWhere), ya tek bir şubeyi ya da tek kaydı okur (`eq(… .branchId, …)`, `eq(… .id, …)`), ya da
//     üstünde gerekçesiyle `// para-kapsamı: <gerekçe>` işareti taşır. Koşulun bir kolu boşsa (`scope === ALL_BRANCHES ?
//     undefined : eq(…)`) tek şube sayılmaz; şube kimliği listesi (`inArray(… .branchId, …)`) her dosyada işaret ister.
//     P4'ün P6'ya bıraktığı dosyalar (e-posta, asistan, MCP, dışa aktarım, muhasebe paketi) P6'da düzeldi: hiçbir dosyada
//     `// para-kapsamı: P6 (…)` işareti kalmaz, bu dosyalar da aynı kurallara tabidir (istisna yok).
// (b) Şube listesi üstünden toplayan dosyalarda `tillBranches`, satır içi `kind === "fiziksel"` süzgeci ve para
//     tablosunu `inArray(… .branchId, …)` ile okumak yasak (toplamaSubeleri / kapsamKasalari gerekir); bilinçli istisna
//     işaretlidir.
// (c) `branchWhere`, `branchWhereWithShared` ve `currentBranchWhere` (takma adla içe aktarılsa da) para tablosunda kullanılmaz (para dışı tablolar:
//     denetim kaydı, bildirim günlüğü, personel listesi, vardiya, özel günler onlarla okunmaya devam eder).
// (d) Saf kurallar: toplamaSubeleri, kapsamKasalari, yabancı şube yokken koşul yok, seçicinin grupları, firma kipi.
//
// Veritabanındaki sınama: tests/para-kapsami-db.test.ts. Çalıştırma: npx tsx --test tests/para-kapsami.test.ts

import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, join } from "node:path";
import { tmpdir } from "node:os";
import { before, test } from "node:test";

import { PgDialect } from "drizzle-orm/pg-core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ALL_BRANCHES, type BranchRow, kapsamKasalari, seciciGruplari, tillBranches, toplamaSubeleri, yabanciParaKapsami, yabanciParaSubeIdleri } from "../src/lib/branches";
import { companyWideScreens, showViewChip, viewScope } from "../src/lib/branch-view";
import * as schema from "../src/server/db/schema";

const ROOT = process.cwd();
const read = (f: string) => readFileSync(isAbsolute(f) ? f : join(ROOT, f), "utf8");

function walk(dir: string): string[] {
  if (!existsSync(join(ROOT, dir))) return [];
  return readdirSync(join(ROOT, dir)).flatMap((n) => {
    const p = `${dir}/${n}`;
    return statSync(join(ROOT, p)).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

const isComment = (line: string) => /^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line);
const MARK = /para-kapsamı:\s*\S.{4,}/;

// ---------------------------------------------------------------- Para tabloları

/**
 * Tutar taşıyan, şubeye bağlı tablolar (src/server/actions/branches.ts paraKaydiVar'ın listesi ve şubesi kayıttan gelen
 * para tabloları). Personel (staff) burada değil: personel listesi para dışıdır ("Tümü"de bütün şubelerin kişileri),
 * maaşı ise Gelir-gider'in modelinde para kaydı olarak okunur (src/server/data/dataset.ts paraBranchWhere)
 */
export const PARA_TABLOLARI = [
  "cashReports",
  "cashCounts",
  "cashOuts",
  "posDayReports",
  "asilposDayEnds",
  "posDayRevisions",
  "posDailySales",
  "modposCashSheets",
  "modposImportDays",
  "salesLines",
  "months",
  "expenseEntries",
  "fixedExpenses",
  "fixedExpenseVersions",
  "investments",
  "invoices",
  "wasteEntries",
  "staffAdvances",
  "stockCounts",
  "stockEntries",
  "stockExtras",
  "stockLedgerPeriods",
  "stockLedgerMoves",
] as const;
/** Şubesi kendi sütununda değil, bağlı kayıttan gelen para tabloları (sabit gider sürümü: sabit gider; avans: kişi) */
const TURETILMIS = ["fixedExpenseVersions", "staffAdvances"];

test("(a) para tabloları şemada; şube sütunu var (ya da şubesi bağlı kayıttan)", () => {
  for (const t of PARA_TABLOLARI) {
    const table = (schema as Record<string, unknown>)[t] as Record<string, unknown> | undefined;
    assert.ok(table, `${t}: şemada yok`);
    if (TURETILMIS.includes(t)) assert.equal("branchId" in table, false, `${t}: şube sütunu geldi, TURETILMIS'ten düşürün`);
    else assert.ok("branchId" in table, `${t}: şube sütunu yok`);
  }
});

const READ_DIRS = [
  "src/server/data",
  "src/server/bell",
  "src/server/notify",
  "src/server/weekly",
  "src/server/ai",
  "src/server/mcp",
  "src/server/assistant-reads",
  "src/server/assistant-ops",
  "src/server/muhasebe",
  "src/app/api/export",
  "src/server/asistan-ses",
];
const READ_FILES = ["src/server/staff-advances.ts", "src/server/closed-period.ts", "src/server/actions/costs.ts", "src/server/actions/notifications.ts"];
const PARA_HELPER = /\b(paraBranchWhere|paraBranchWhereWithShared|currentParaBranchWhere)\(/;
/**
 * Koşulun bir kolu boş ya da "Tümü"ye bağlı: `scope === ALL_BRANCHES ? undefined : eq(…)`, `herkes ? undefined : eq(…)`,
 * `x ? eq(…) : undefined`. Böyle bir ifadede tek şube koşulu "Tümü"de (ya da bayrak açıkken) hiç yoktur: toplama sayılır
 */
const TUMUDE_BOS = /\bALL_BRANCHES\b|["']hepsi["']|\?\s*undefined\s*:\s*(?:eq|inArray)\(|\b(?:eq|inArray)\([^()]*\)\s*:\s*undefined\b/;

/**
 * Dosyada kapsamı taşıyan adlar: değeri para yardımcısından ya da tek şube koşulundan gelen değişken ve işlev
 * (`const sube = await currentParaBranchWhere(…)`, `const subeKosulu = () => currentParaBranchWhere(…)`,
 * `const sube = branchId !== undefined ? eq(s.X.branchId, branchId) : …`, `const [a, b] = await Promise.all([currentPara…])`)
 */
const KAPSAM_KAYNAGI = /\b(currentParaBranchWhere|paraBranchWhere|paraBranchWhereWithShared|kasaSubesi)\(|\beq\(\s*[\w.]*\.branchId\b/;
function scopeNamesOf(lines: readonly string[]): string[] {
  const out: string[] = [];
  lines.forEach((l, i) => {
    if (isComment(l) || !KAPSAM_KAYNAGI.test(l)) return;
    // Tek şube koşulu "Tümü"de boşa düşüyorsa (`scope === ALL_BRANCHES ? undefined : eq(…)`) kapsam değildir: Tümü'de koşulsuz
    if (!PARA_HELPER.test(l) && TUMUDE_BOS.test(l)) return;
    // Aynı satırdaki ya da bir-iki satır yukarıdaki bildirim (uzun satırlar bölünür)
    for (const t of [l, lines[i - 1] ?? "", lines[i - 2] ?? ""]) {
      const one = /\b(?:const|let)\s+(\w+)\s*=/.exec(t);
      const many = /\b(?:const|let)\s+\[([\w\s,]+)\]\s*=/.exec(t);
      if (one) out.push(one[1]);
      if (many) out.push(...many[1].split(",").map((x) => x.trim()).filter(Boolean));
      if (one || many) break;
    }
  });
  return [...new Set(out)];
}

/** Dosyanın `const d = s.posDailySales` gibi takma adları: ad → tablo */
function aliasesOf(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of text.matchAll(/\bconst\s+(\w+)\s*=\s*s\.(\w+)\s*;/g)) out.set(m[1], m[2]);
  return out;
}

/** `.from(s.X)` ifadesi: önceki `;`'den sonrası (en çok 12 satır yukarı) ile sonraki `;`'ye kadar (en çok 24 satır) */
function statementAt(lines: string[], i: number): { text: string; start: number } {
  let start = i;
  while (start > 0 && i - start < 12 && !/;\s*$/.test(lines[start - 1])) start--;
  let end = i;
  while (end < lines.length - 1 && end - i < 24 && !lines[end].includes(";")) end++;
  return { text: lines.slice(start, end + 1).join("\n"), start };
}

/** İşaret: ifadenin içinde ya da hemen üstündeki yorum satırlarında (en çok 6 satır) */
function markedAbove(lines: string[], start: number): boolean {
  for (let j = start - 1; j >= 0 && start - j <= 6; j--) {
    if (!isComment(lines[j])) break;
    if (MARK.test(lines[j])) return true;
  }
  return false;
}

/** Para tablosunu kapsamsız okuyan ifadeler: dosya → "satır: tablo" */
export function kapsamsizParaOkumalari(files: readonly string[] = [...READ_DIRS.flatMap(walk), ...READ_FILES, ...walk("src/app/panel").filter((f) => f.endsWith("/page.tsx"))]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const file of files) {
    const text = read(file);
    const aliases = aliasesOf(text);
    const lines = text.split("\n");
    const names = scopeNamesOf(lines);
    const byName = names.length ? new RegExp(`\\b(${names.join("|")})\\b`) : null;
    lines.forEach((line, i) => {
      if (isComment(line)) return;
      for (const m of line.matchAll(/\.from\((?:s\.(\w+)|(\w+))\)/g)) {
        const table = m[1] ?? aliases.get(m[2]);
        if (!table || !(PARA_TABLOLARI as readonly string[]).includes(table)) continue;
        const alias = m[1] ? null : m[2];
        const { text: st, start } = statementAt(lines, i);
        const col = (c: string) => `(?:s\\.${table}${alias ? `|\\b${alias}` : ""})\\.${c}`;
        // Tek şube (`eq(… .branchId, …)`, kasanın koşulu kasaSubesi) ya da kimliğiyle bağlı kayıtlar (kaydın kendisi, faturanın,
        // gün sonunun, kişinin, transferin, kasadan çıkanın, sabit giderin, cari borcun satırları): toplama değil
        // Şube kimliği LİSTESİ (`inArray(… .branchId, …)`) tek şube değildir: listenin nereden geldiği görünmez (tillBranches
        // olabilir), her dosyada işaret ister. Koşulun bir kolu boşsa (`… ? undefined : eq(…)`) tek şube de sayılmaz
        const single =
          !TUMUDE_BOS.test(st) &&
          (new RegExp(`\\beq\\(\\s*${col("(branchId|id|invoiceId|reportId|staffId|transferKey|cashOutId|fixedExpenseId|supplierEntryId)")}\\b`).test(st) ||
            new RegExp(`\\binArray\\(\\s*${col("(id|invoiceId|reportId|staffId|transferKey|cashOutId|fixedExpenseId|supplierEntryId)")}\\b`).test(st) ||
            /\bkasaSubesi\(/.test(st));
        // Fatura: invoiceScopeWhere (faturanın şubesi yabancı para birimli şube olamaz: P3, src/lib/invoice-branch.ts;
        // "Tümü"nün faturaları Türk lirasıdır)
        const fatura = table === "invoices" && /\binvoiceScopeWhere\(/.test(st);
        if (PARA_HELPER.test(st) || MARK.test(st) || markedAbove(lines, start) || single || fatura || (byName && byName.test(st.replace(/^[\s\S]*?\.from\(/, ".from(")))) continue;
        out.set(file, [...(out.get(file) ?? []), `${i + 1}: ${table}`]);
      }
    });
  }
  return out;
}

test("(a) tarama sağlam: para tablosundan okuyan ifadeler bulunuyor", () => {
  const files = [...READ_DIRS.flatMap(walk), ...READ_FILES];
  let n = 0;
  for (const f of files) n += (read(f).match(/\.from\(s\.(cashReports|posDayReports|expenseEntries|cashOuts)\)/g) ?? []).length;
  assert.ok(n >= 60, `${n} okuma`);
});

test("(a) para tablosundan okuyan her ifade para yardımcısından geçer, tek şubeyi ya da kaydı okur ya da işaretli", () => {
  const found = kapsamsizParaOkumalari();
  assert.deepEqual(
    [...found].map(([f, rows]) => `${f}: ${rows.join(", ")}`),
    [],
    "kapsamsız para okuması: paraBranchWhere / currentParaBranchWhere ile okuyun ya da üstüne `// para-kapsamı: <gerekçe>` yazın",
  );
});

test("(a) P6 bitti: kaynakta 'para-kapsamı: P6' işareti kalmadı (ekran dışı çıktılar P4'ün kurallarına tabi)", () => {
  const bad: string[] = [];
  for (const file of walk("src")) {
    read(file)
      .split("\n")
      .forEach((l, i) => {
        if (/para-kapsamı:\s*P6\b/.test(l)) bad.push(`${file}:${i + 1}`);
      });
  }
  assert.deepEqual(bad, [], "P6'nın işi bitti; yeni bir istisna gerekçesiyle `// para-kapsamı: <gerekçe>` yazılır");
});

// ---------------------------------------------------------------- (b) toplayan dosyalar

/**
 * Şube listesi üstünden toplayan dosyalar (P4'ün listesi ve P6'nın dosyaları). Burada tillBranches, satır içi fiziksel
 * süzgeç ve para tablosunu şube kimliği listesiyle okumak yasak; bilinçli istisna `// para-kapsamı:` ile işaretli
 */
export const TOPLAYAN_DOSYALAR = [
  "src/server/data/today.ts",
  "src/server/data/cash-plan.ts",
  "src/server/data/sube-karsilastirma.ts",
  "src/server/data/kiyas.ts",
  "src/server/data/dataset.ts",
  "src/server/bell/kasa.ts",
  "src/server/data/iscilik.ts",
  "src/server/data/kayip-onleme.ts",
  "src/server/data/count-progress.ts",
  "src/server/data/stock-estimate.ts",
  "src/server/data/icgoruler.ts",
  "src/server/data/branch-day.ts",
  "src/server/staff-advances.ts",
  "src/server/actions/costs.ts",
  "src/app/panel/kasa/page.tsx",
  "src/app/panel/gelir-gider/page.tsx",
  "src/app/panel/satislar/page.tsx",
  // P6 (ekran dışı çıktılar)
  "src/server/data/till-scope.ts",
  "src/server/notify/digest.ts",
  "src/server/weekly/collect.ts",
  "src/server/mcp/tools.ts",
  "src/server/ai/assistant/read-tools.ts",
  "src/server/ai/assistant/stok-tools.ts",
  "src/server/assistant-ops/preview.ts",
  "src/server/assistant-ops/resolve.ts",
  "src/app/api/export/route.ts",
  "src/server/muhasebe/paket.ts",
  "src/server/asistan-ses/ek-okuyucular.ts",
  "src/server/asistan-ses/belge.ts",
];

const TOPLAMA_YASAK = [
  { ad: "tillBranches", re: /\btillBranches\(/ },
  { ad: 'satır içi kind === "fiziksel" süzgeci', re: /\.filter\(\s*\(?\w+\)?\s*=>[^;]*\bkind\s*===\s*["']fiziksel["']/ },
  { ad: "para tablosunu şube kimliği listesiyle okuma", re: new RegExp(`\\binArray\\(\\s*s\\.(${PARA_TABLOLARI.join("|")})\\.branchId\\b`) },
];

export function toplamaIhlalleri(files: readonly string[] = TOPLAYAN_DOSYALAR): string[] {
  const out: string[] = [];
  for (const file of files) {
    const lines = read(file).split("\n");
    lines.forEach((line, i) => {
      if (isComment(line) || /^import\b/.test(line)) return;
      for (const k of TOPLAMA_YASAK) {
        if (!k.re.test(line)) continue;
        if (MARK.test(line) || markedAbove(lines, i)) continue;
        out.push(`${file}:${i + 1} ${k.ad}`);
      }
    });
  }
  return out;
}

test("(b) toplayan dosyalar var; tarama bugünkü istisnaları buluyor", () => {
  for (const f of TOPLAYAN_DOSYALAR) assert.ok(existsSync(join(ROOT, f)), `${f}: yok (listeden düşürün)`);
  // İşaretli istisnaların her biri işaretsiz hâliyle bulunur (tarama sağlam)
  const marked = TOPLAYAN_DOSYALAR.flatMap((f) => read(f).split("\n").filter((l, i, all) => TOPLAMA_YASAK.some((k) => k.re.test(l)) && !isComment(l) && !/^import\b/.test(l) && (MARK.test(l) || markedAbove(all, i))));
  assert.ok(marked.length >= 8, `${marked.length} işaretli istisna`);
});

test("(b) toplayan dosyalarda tillBranches, satır içi fiziksel süzgeç ve para tablosunu inArray(branchId) ile okumak yok (toplamaSubeleri)", () => {
  assert.deepEqual(toplamaIhlalleri(), [], "toplamaSubeleri / kapsamKasalari kullanın ya da üstüne `// para-kapsamı: <gerekçe>` yazın");
});

// ---------------------------------------------------------------- (c) branchWhere para tablosunda yok

const ESKI_YARDIMCILAR = ["branchWhere", "branchWhereWithShared", "currentBranchWhere"];

/** Eski yardımcıların dosyadaki adları: kendi adları ve takma adla içe aktarılanlar (`import { branchWhere as bw }`) */
function eskiYardimciAdlari(text: string): string[] {
  const out = [...ESKI_YARDIMCILAR];
  for (const m of text.matchAll(/\b(branchWhere|branchWhereWithShared|currentBranchWhere)\s+as\s+(\w+)/g)) out.push(m[2]);
  return out;
}

export function eskiYardimciParaTablosunda(files: readonly string[] = walk("src")): string[] {
  const out: string[] = [];
  for (const file of files) {
    if (file === "src/server/branch-scope.ts") continue;
    const text = read(file);
    const aliases = aliasesOf(text);
    const lines = text.split("\n");
    const call = new RegExp(`(?<![A-Za-z])(${eskiYardimciAdlari(text).join("|")})\\(\\s*(?:s\\.(\\w+)|(\\w+))\\.branchId`, "g");
    lines.forEach((line, i) => {
      if (isComment(line)) return;
      for (const m of line.matchAll(call)) {
        const table = m[2] ?? aliases.get(m[3]);
        if (!table || !(PARA_TABLOLARI as readonly string[]).includes(table)) continue;
        const { text: st, start } = statementAt(lines, i);
        if (MARK.test(st) || markedAbove(lines, start)) continue;
        out.push(`${file}:${i + 1} ${m[1]}(${table})`);
      }
    });
  }
  return out;
}

test("(c) branchWhere, branchWhereWithShared ve currentBranchWhere para tablosunda kullanılmaz", () => {
  assert.deepEqual(eskiYardimciParaTablosunda(), [], "para tablosu paraBranchWhere / currentParaBranchWhere ile okunur");
  // Para dışı tablolar eski yardımcıyla okunmaya devam eder ("Tümü"de Kenya da görünür)
  assert.match(read("src/server/data/islem-gecmisi.ts"), /branchWhere\(s\.activityLog\.branchId, scope\)/);
  assert.match(read("src/server/notify/digest.ts"), /branchWhere\(s\.notificationLog\.branchId, scope\)/);
});

test("(c) branchWhere ve branchWhereWithShared: \"Tümü\"de koşul yok (kıskaçtan geçmiş kapsam; kapsamlı yönetici dışında kapsamın kendisi)", () => {
  const src = read("src/server/branch-scope.ts");
  assert.match(src, /export function branchWhere\(col: PgColumn, scope: BranchScope\): SQL \| undefined \{\n {2}return kapsamKosulu\(col, scope\);\n\}/);
  const kosul = read("src/server/kapsam-kosulu.ts");
  assert.match(kosul, /export function kapsamKosulu\(col: PgColumn, scope: BranchScope\): SQL \| undefined \{\n {2}const k = kiskac\(scope\);\n[\s\S]{0,200}?\n {2}return k === ALL_BRANCHES \? undefined : eq\(col, k\);\n\}/);
  assert.match(src, /export function branchWhereWithShared\(col: PgColumn, scope: BranchScope\): SQL \| undefined \{\n {2}const k = kiskac\(scope\);\n[\s\S]{0,200}?\n {2}if \(k === ALL_BRANCHES\) return undefined;\n {2}return ortakGorunur\(\) \? or\(eq\(col, k\), isNull\(col\)\) : eq\(col, k\);\n\}/);
  // Kıskaç yalnız isteğin tutucusundaki kapsamlı yöneticide daraltır
  assert.match(kosul, /function kiskac\(scope: BranchScope\): BranchScope \{\n {2}return kapsamKiskaci\(scope, istekTutucusu\(\)\?\.kisi\);\n\}/);
});

test("tarama atlatma desenlerini de yakalar: Tümü'de boş kollu tek şube, şube listesi, takma adlı branchWhere", () => {
  const dir = mkdtempSync(join(tmpdir(), "para-kapsami-"));
  const yaz = (ad: string, kod: string) => {
    const f = join(dir, ad);
    writeFileSync(f, kod);
    return f;
  };
  try {
    // (a) "Tümü"de koşulsuz okuyan üçlü (staff-advances'ın P4 öncesi sızıntısı; cash-out-requests'in tekrar araması)
    const uclu = yaz("uclu.ts", 'export const a = () => getDb().select().from(s.cashReports).where(scope === "hepsi" ? undefined : eq(s.cashReports.branchId, scope));\n');
    const bayrak = yaz("bayrak.ts", "export const a = () => db.select().from(s.cashOuts).where(and(gte(s.cashOuts.date, d), herkes ? undefined : eq(s.cashOuts.branchId, sube)));\n");
    const ad = yaz("ad.ts", "const w = scope === ALL_BRANCHES ? undefined : eq(s.expenseEntries.branchId, scope);\nexport const a = () => db.select().from(s.expenseEntries).where(w);\n");
    // (a) şube kimliği listesi her dosyada işaret ister (toplayan listesi dışında da)
    const liste = yaz("liste.ts", "export const a = () => db.select().from(s.cashReports).where(inArray(s.cashReports.branchId, tillBranches(all).map((b) => b.id)));\n");
    const bulunan = kapsamsizParaOkumalari([uclu, bayrak, ad, liste]);
    assert.deepEqual([...bulunan.keys()].sort(), [ad, bayrak, liste, uclu].sort());
    // Tek şube ve kayıt okuması geçer (yanlış alarm yok); ilgisiz bir `: undefined` tek şubeyi bozmaz
    const tek = yaz(
      "tek.ts",
      "export const a = () => db.select().from(s.cashReports).where(eq(s.cashReports.branchId, sube));\nexport const b = (id?: number) => (id ? db.select().from(s.cashOuts).where(eq(s.cashOuts.id, id)).limit(1) : undefined);\n",
    );
    assert.deepEqual([...kapsamsizParaOkumalari([tek])], []);
    // (b) toplayan dosyada tillBranches, satır içi fiziksel süzgeç ve şube listesiyle okuma
    const toplayan = yaz("toplayan.ts", 'const a = tillBranches(all);\nconst b = all.filter((x) => x.kind === "fiziksel");\nconst c = inArray(s.cashReports.branchId, ids);\n');
    assert.equal(toplamaIhlalleri([toplayan]).length, 3);
    // (c) takma adla içe aktarılan branchWhere
    const takma = yaz("takma.ts", 'import { branchWhere as bw } from "@/server/branch-scope";\nexport const a = () => db.select().from(s.cashReports).where(bw(s.cashReports.branchId, scope));\n');
    assert.deepEqual(eskiYardimciParaTablosunda([takma]), [`${takma}:2 bw(cashReports)`]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- (d) saf kurallar

const B = (id: string, o: Partial<BranchRow> = {}): BranchRow => ({ id, name: id[0].toUpperCase() + id.slice(1), kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 1, ...o });
const TR: BranchRow[] = [B("tuzla", { sortOrder: 1, posSource: "modpos" }), B("marina", { sortOrder: 2 }), B("online", { kind: "online", posSource: "yok", sortOrder: 3 }), B("kapali", { active: false, sortOrder: 5 })];
const KE = B("nairobi", { sortOrder: 4, country: "KE", currency: "KES" });
const KE_PASIF = B("mombasa", { sortOrder: 6, country: "KE", currency: "KES", active: false });
const ILE = [...TR, KE, KE_PASIF];

test("(d) toplamaSubeleri: kasalı şubeler ∩ ana para birimi; yabancı şube yokken tillBranches ile aynı", () => {
  assert.deepEqual(toplamaSubeleri(TR), tillBranches(TR));
  assert.deepEqual(
    toplamaSubeleri(ILE).map((b) => b.id),
    ["tuzla", "marina"],
  );
  // Para birimi okunmamış satır (eski okuyucu, tohum) ana para birimi sayılır
  assert.deepEqual(toplamaSubeleri([B("tuzla", { currency: undefined })]).map((b) => b.id), ["tuzla"]);
});

test("(d) kapsamKasalari: Tümü'de ana para; tek şubede o şube (yabancı da: kendi verisi kendi görünümünde)", () => {
  assert.deepEqual(kapsamKasalari(ALL_BRANCHES, ILE).map((b) => b.id), ["tuzla", "marina"]);
  assert.deepEqual(kapsamKasalari("nairobi", ILE).map((b) => b.id), ["nairobi"]);
  assert.deepEqual(kapsamKasalari("marina", ILE).map((b) => b.id), ["marina"]);
  assert.deepEqual(kapsamKasalari("online", ILE), []);
});

test("(d) yabancı şube kimlikleri pasifleri de kapsar; pasif Türk lirası şubesi içeride kalır", () => {
  assert.deepEqual(yabanciParaSubeIdleri(TR), []);
  assert.deepEqual(yabanciParaSubeIdleri(ILE), ["nairobi", "mombasa"]);
  assert.equal(yabanciParaKapsami("nairobi", ILE), true);
  assert.equal(yabanciParaKapsami("tuzla", ILE), false);
  assert.equal(yabanciParaKapsami(ALL_BRANCHES, ILE), false);
  assert.equal(yabanciParaKapsami("bilinmeyen", ILE), false);
});

test("(d) firma kipi yabancı şubede yok: viewScope, çip ve işaret", () => {
  assert.equal(viewScope("marina", "firma"), ALL_BRANCHES);
  assert.equal(viewScope("nairobi", "firma", true), "nairobi");
  assert.equal(viewScope("nairobi", "sube", true), "nairobi");
  const o = { scope: "nairobi", activeBranches: 4, role: "admin" as const, locked: false, prefs: { odemeler: "firma" as const, nakit: "firma" as const } };
  assert.ok(companyWideScreens({ ...o, scope: "marina" }).length > 0, "Türk lirası şubesinde firma kipindeki ekranlar sayılır");
  assert.deepEqual(companyWideScreens({ ...o, yabanci: true }), []);
  assert.equal(showViewChip({ scope: "marina", activeBranches: 4, role: "admin", locked: false }), true);
  assert.equal(showViewChip({ scope: "nairobi", activeBranches: 4, role: "admin", locked: false, yabanci: true }), false);
});

let paraBranchWhere: typeof import("../src/server/branch-scope").paraBranchWhere;
let paraBranchWhereWithShared: typeof import("../src/server/branch-scope").paraBranchWhereWithShared;
let branchWhere: typeof import("../src/server/branch-scope").branchWhere;
let branchWhereWithShared: typeof import("../src/server/branch-scope").branchWhereWithShared;
let BranchPicker: typeof import("../src/components/panel/branch-picker").BranchPicker;

before(async () => {
  const require = createRequire(import.meta.url);
  const stub = (id: string, exports: unknown) => {
    const p = require.resolve(id);
    require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
  };
  stub("server-only", {});
  stub("next/navigation", {
    useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }),
    usePathname: () => "/panel",
    useSearchParams: () => new URLSearchParams(""),
    redirect: () => {
      throw new Error("redirect");
    },
  });
  ({ paraBranchWhere, paraBranchWhereWithShared, branchWhere, branchWhereWithShared } = await import("../src/server/branch-scope"));
  ({ BranchPicker } = await import("../src/components/panel/branch-picker"));
});

const dialect = new PgDialect();
const sqlOf = (w: ReturnType<typeof branchWhere>) => (w === undefined ? null : dialect.sqlToQuery(w));

test("(d) paraBranchWhere: yabancı şube yokken branchWhere ile bayt bayt aynı (Tümü'de koşul yok)", () => {
  for (const scope of [ALL_BRANCHES, "tuzla", "marina"]) {
    assert.deepEqual(sqlOf(paraBranchWhere(schema.cashReports.branchId, scope, TR)), sqlOf(branchWhere(schema.cashReports.branchId, scope)), scope);
    assert.deepEqual(sqlOf(paraBranchWhere(schema.expenseEntries.branchId, scope, TR)), sqlOf(branchWhere(schema.expenseEntries.branchId, scope)), scope);
    assert.deepEqual(sqlOf(paraBranchWhereWithShared(schema.expenseEntries.branchId, scope, TR)), sqlOf(branchWhereWithShared(schema.expenseEntries.branchId, scope)), scope);
  }
  assert.equal(paraBranchWhere(schema.cashReports.branchId, ALL_BRANCHES, TR), undefined);
});

test("(d) paraBranchWhere: Tümü'de yabancı şubeler (pasif dahil) dışarıda, şubesiz kayıt içeride; yabancı şubede işletme geneli yok", () => {
  const notNull = sqlOf(paraBranchWhere(schema.cashReports.branchId, ALL_BRANCHES, ILE))!;
  assert.equal(notNull.sql, '"cash_reports"."branch_id" not in ($1, $2)');
  assert.deepEqual(notNull.params, ["nairobi", "mombasa"]);
  const nullable = sqlOf(paraBranchWhere(schema.expenseEntries.branchId, ALL_BRANCHES, ILE))!;
  assert.equal(nullable.sql, '("expense_entries"."branch_id" is null or "expense_entries"."branch_id" not in ($1, $2))');
  assert.deepEqual(sqlOf(paraBranchWhereWithShared(schema.expenseEntries.branchId, "nairobi", ILE)), sqlOf(branchWhere(schema.expenseEntries.branchId, "nairobi")));
  assert.deepEqual(sqlOf(paraBranchWhereWithShared(schema.expenseEntries.branchId, "marina", ILE)), sqlOf(branchWhereWithShared(schema.expenseEntries.branchId, "marina")));
});

test("(d) paraBranchWhere: Silinenler'deki şube Tümü'den düşer (yabancılarla birlikte, ekrandaki sırayla); tek şubede tek eşitlik", () => {
  const SIL = B("bodrum", { active: false, sortOrder: 4, deletedAt: new Date("2026-12-01T09:00:00Z") });
  const notNull = sqlOf(paraBranchWhere(schema.cashReports.branchId, ALL_BRANCHES, [...TR, SIL]))!;
  assert.equal(notNull.sql, '"cash_reports"."branch_id" not in ($1)');
  assert.deepEqual(notNull.params, ["bodrum"]);
  const nullable = sqlOf(paraBranchWhere(schema.expenseEntries.branchId, ALL_BRANCHES, [...TR, SIL]))!;
  assert.equal(nullable.sql, '("expense_entries"."branch_id" is null or "expense_entries"."branch_id" not in ($1))');
  assert.deepEqual(sqlOf(paraBranchWhere(schema.cashReports.branchId, ALL_BRANCHES, [...ILE, SIL]))!.params, ["bodrum", "nairobi", "mombasa"]);
  assert.deepEqual(sqlOf(paraBranchWhere(schema.cashReports.branchId, "tuzla", [...TR, SIL])), sqlOf(branchWhere(schema.cashReports.branchId, "tuzla")));
  // Geri alınan şube (alan yok): bugünkü SQL, koşul yok
  const { deletedAt: _d, ...geri } = SIL;
  void _d;
  assert.equal(paraBranchWhere(schema.cashReports.branchId, ALL_BRANCHES, [...TR, geri]), undefined);
});

const pickerHtml = (branches: readonly BranchRow[], scope = ALL_BRANCHES) => renderToStaticMarkup(createElement(BranchPicker, { scope, branches }));

test("(d) seçici: yabancı şube yokken çizim bugünkü düz liste (grup yok)", () => {
  const html = pickerHtml(TR);
  assert.doesNotMatch(html, /<optgroup/);
  assert.match(html, /<option value="hepsi" selected="">Tümü<\/option><option value="tuzla">Tuzla<\/option><option value="marina">Marina<\/option><option value="online">Online<\/option><\/select>/);
  assert.deepEqual(seciciGruplari(TR).yabanci, []);
});

test("(d) seçici: yabancı şube ayrı grupta, para birimi rozetiyle; Tümü ana para grubunda", () => {
  const html = pickerHtml(ILE, "nairobi");
  assert.match(
    html,
    /<optgroup label="Türk lirası"><option value="hepsi">Tümü<\/option><option value="tuzla">Tuzla<\/option><option value="marina">Marina<\/option><option value="online">Online<\/option><\/optgroup><optgroup label="Kenya şilini"><option value="nairobi" selected="">Nairobi · KES<\/option><\/optgroup>/,
  );
  // Pasif yabancı şube seçicide yok
  assert.doesNotMatch(html, /mombasa/);
  const g = seciciGruplari(ILE);
  assert.deepEqual(g.ana.map((b) => b.id), ["tuzla", "marina", "online"]);
  assert.deepEqual(g.yabanci.map((x) => [x.para, x.subeler.map((b) => b.id)]), [["KES", ["nairobi"]]]);
});
