// Şube ayrımı (D, 27 Kasım 2026; docs/SUBE.md › Şube ayrımı): şube seçiliyken ekranlarda yalnız o şubenin bilgisi.
// Kaynak taraması: seçimi bilerek aşan her okuma kayıtlı ve işaretli (a), şubesi olan tablolar kapsamla okunur (b),
// alan ekranı çipini çizer ve "firma geneli" notu yalnız hep firma geneli ekranda kalır (c), saf kurallar (d).
//
// (b) cırcır gibi ilerler: kalan kapsamsız okumalar `BEKLEYEN_B`'de, sayı yalnız azalır (artarsa yeni sızıntıdır). Parça
// 6'dan beri (c)'nin bekleyen alanı kalmadı: her alanın ekranı çipini çizer, "bu ekran firma geneli" notu hiçbir ekranda yok.
// Veritabanındaki sınama: tests/sube-gorunumu-db.test.ts.
// Çalıştırma: npx tsx --test tests/sube-ayrimi.test.ts

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import * as schema from "../src/server/db/schema";
import { COMPANY_WIDE_READS, effectiveView, parseBranchView, READ_MARKER, VIEW_AREA_KEYS, VIEW_AREAS, type ViewArea } from "../src/lib/branch-view";

const ROOT = process.cwd();
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

function walk(dir: string): string[] {
  if (!existsSync(join(ROOT, dir))) return [];
  return readdirSync(join(ROOT, dir)).flatMap((n) => {
    const p = `${dir}/${n}`;
    return statSync(join(ROOT, p)).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : [];
  });
}

const isComment = (line: string) => /^\s*(\/\/|\/\*|\*|\{\/\*)/.test(line);
const MARK = new RegExp(`${READ_MARKER}\\s*([A-Za-z0-9._-]+)`);

// ---------------------------------------------------------------- (a) seçimi aşan okumalar

/** Seçimi aşan okuma: "Tümü"yle sarmak, "Tümü"yle model, kapsamsız yükleyiciler, alanın kapsamı */
const COMPANY_READ = /withBranchScope\(ALL_BRANCHES|scope: ALL_BRANCHES|\bloadUpcoming\((?:undefined, \{ dil \})?\)|\bunlinkedProducts\([^,()]*\)|\bcountUnlinkedProducts\(\)|\bareaScope\(/;
/** Bildirimler (işlevin kendisi), saf dosyalar (okuma yapmaz) ve bu kural sayılmaz */
const DEFINITION = /\bfunction (areaScope|countUnlinkedProducts|unlinkedProducts|loadUpcoming)\b/;

interface Site {
  file: string;
  line: number;
  text: string;
  id: string | null;
}

/**
 * Okumanın işareti: aynı satırın sonunda ya da hemen üstündeki yorum satırlarında (aradaki satır da seçimi aşan bir
 * okumaysa onun üstünde; en çok 6 satır yukarı)
 */
function markerFor(lines: string[], i: number): string | null {
  const same = new RegExp(`(//|/\\*).*${MARK.source}`).exec(lines[i]);
  if (same) return same[2];
  for (let j = i - 1; j >= 0 && i - j <= 6; j--) {
    if (isComment(lines[j])) {
      const m = MARK.exec(lines[j]);
      if (m) return m[1];
      continue;
    }
    if (COMPANY_READ.test(lines[j])) continue;
    break;
  }
  return null;
}

function companyReadSites(): Site[] {
  const out: Site[] = [];
  for (const file of walk("src")) {
    if (file.startsWith("src/lib/")) continue;
    const lines = read(file).split("\n");
    lines.forEach((text, i) => {
      if (isComment(text) || !COMPANY_READ.test(text) || DEFINITION.test(text)) return;
      out.push({ file, line: i + 1, text: text.trim(), id: markerFor(lines, i) });
    });
  }
  return out;
}

const REGISTRY = new Map(COMPANY_WIDE_READS.map((r) => [r.id, r]));

test("(a) tarama sağlam: bugünkü firma geneli okumalar bulunuyor", () => {
  const sites = companyReadSites();
  assert.ok(sites.length >= 30, `${sites.length} yer`);
  assert.ok(sites.some((s) => s.file === "src/server/data/data-months.ts" && /withBranchScope\(ALL_BRANCHES/.test(s.text)));
  assert.ok(sites.some((s) => s.file === "src/server/data/cash-plan.ts" && /loadUpcoming\(undefined, \{ dil \}\)/.test(s.text)));
});

test("(a) seçimi aşan her okumanın üstünde kayıtlı bir işaret var", () => {
  const missing: string[] = [];
  for (const s of companyReadSites()) {
    if (!s.id) missing.push(`${s.file}:${s.line} işaretsiz: ${s.text}`);
    else if (!REGISTRY.has(s.id)) missing.push(`${s.file}:${s.line} kayıtta olmayan işaret "${s.id}"`);
  }
  assert.deepEqual(missing, []);
});

test("(a) areaScope çağrısının işareti alanın kendi `alan` kaydı; öteki okumalarda `alan` işareti yok", () => {
  const wrong: string[] = [];
  for (const s of companyReadSites()) {
    const r = s.id ? REGISTRY.get(s.id) : undefined;
    if (!r) continue;
    const area = /\bareaScope\(\s*"([a-z_]+)"/.exec(s.text)?.[1];
    if (/\bareaScope\(/.test(s.text)) {
      if (r.kind !== "alan" || !area || r.area !== area) wrong.push(`${s.file}:${s.line}: areaScope(${area ?? "?"}) işareti ${r.id} (${r.kind}, ${r.area ?? "-"})`);
    } else if (r.kind === "alan") wrong.push(`${s.file}:${s.line}: ${r.id} yalnız areaScope çağrısında`);
  }
  assert.deepEqual(wrong, []);
});

test("(a) kayıt: kimlikler tek, her kimlik kullanılıyor, `where` dosyaları işaretiyle var", () => {
  const ids = COMPANY_WIDE_READS.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length, "kimlik iki kez");
  const used = new Set([...companyReadSites().map((s) => s.id), ...tableMarks()]);
  assert.deepEqual(
    ids.filter((id) => !used.has(id)),
    [],
    "eskimiş kayıt: hiçbir okumanın üstünde yok",
  );
  for (const r of COMPANY_WIDE_READS) {
    assert.ok(r.reason.length > 10, `${r.id}: gerekçe`);
    for (const part of r.where.split(";").map((x) => x.trim())) {
      const [file, symbol] = part.split("#");
      assert.ok(existsSync(join(ROOT, file)), `${r.id}: ${file} yok`);
      const src = read(file);
      assert.ok(symbol && src.includes(symbol), `${r.id}: ${file} içinde ${symbol} yok`);
      assert.ok(src.includes(`${READ_MARKER} ${r.id}`), `${r.id}: ${file} içinde işareti yok`);
    }
    if (r.kind === "alan") assert.ok(r.area && VIEW_AREA_KEYS.includes(r.area), `${r.id}: alan`);
    if (r.area) assert.ok(VIEW_AREA_KEYS.includes(r.area), `${r.id}: bilinmeyen alan ${r.area}`);
  }
});

test("(a) parça 6'dan sonra kayıt son hâlinde: bekleyen yok, her ayarlı alanın okuması kayıtlı", () => {
  const kinds = new Set(["yalniz-firma", "alan", "butunluk", "ortak-veri", "sozlesme", "hesap", "gecici", "yazim"]);
  assert.deepEqual(
    COMPANY_WIDE_READS.filter((r) => !kinds.has(r.kind)).map((r) => r.id),
    [],
    "bekleyen kayıt kalmadı",
  );
  // İşletme geneli giderler okumayı değiştirmez (kip veri kümesinin bayrağı); öteki sekiz alanın her birinin areaScope
  // kaydı var. Vergi'nin alanı yok (sahibin kararı 27 Kasım 2026: vergi şubeye bölünmez); Vergi bölümü aynı gün
  // kaldırıldı, okuma kaydı (vergi.beyan) da
  const areas = new Set(COMPANY_WIDE_READS.filter((r) => r.kind === "alan").map((r) => r.area));
  assert.deepEqual(
    VIEW_AREA_KEYS.filter((a) => a !== "ortak_gider" && !areas.has(a)),
    [],
  );
  assert.equal(areas.has("ortak_gider"), false);
  assert.equal(COMPANY_WIDE_READS.some((r) => r.id === "alan.vergi" || (r.area as string | undefined) === "vergi"), false);
  assert.equal(COMPANY_WIDE_READS.find((r) => r.id === "vergi.beyan"), undefined);
});

// ---------------------------------------------------------------- (b) şubesi olan tablolar

/** Satırı şubeye bağlı tablolar (doğrudan ya da işletme geneli boşuyla) */
const BRANCH_TABLES = [
  "cashReports",
  "posDayReports",
  "modposCashSheets",
  "salesLines",
  "months",
  "stockCounts",
  "wasteEntries",
  "cashOuts",
  "expenseEntries",
  "fixedExpenses",
  "staff",
  "shifts",
  "staffRequests",
  "invoices",
  "checklistRuns",
  "activityLog",
  "notificationLog",
  "reminders",
  "investments",
  "notificationRecipients",
] as const;

const SCOPED = /[bB]ranchWhere|currentBranchWhere|currentParaBranchWhere|branchWhereWithShared|invoiceScopeWhere|requestInScope|istekKapsamda|requestsInScope|recipientScopeWhere|islemKosulu/;
const READ_DIRS = ["src/server/data", "src/server/bell", "src/server/notify", "src/server/ai", "src/server/mcp", "src/server/assistant-reads"];

/** Şubesi olan tablonun okumasının üstündeki kayıtlı işaretler (b) */
function tableMarks(): Set<string> {
  const marks = new Set<string>();
  unscopedReads(marks);
  return marks;
}

/** `.from(s.X)` ifadesi: önceki `;`'den sonrası (en çok 10 satır yukarı) ile sonraki `;`'ye kadar (en çok 20 satır) */
function unscopedReads(marks = new Set<string>()): Map<string, string[]> {
  const files = [...READ_DIRS.flatMap(walk), ...walk("src/app/panel").filter((f) => f.endsWith("/page.tsx"))];
  const out = new Map<string, string[]>();
  for (const file of files) {
    const lines = read(file).split("\n");
    lines.forEach((text, i) => {
      const table = /\.from\(s\.(\w+)\)/.exec(text)?.[1];
      if (!table || !(BRANCH_TABLES as readonly string[]).includes(table) || isComment(text)) return;
      let start = i;
      while (start > 0 && i - start < 10 && !/;\s*$/.test(lines[start - 1])) start--;
      let end = i;
      while (end < lines.length - 1 && end - i < 20 && !lines[end].includes(";")) end++;
      const st = lines.slice(start, end + 1).join("\n");
      const id = MARK.exec(st)?.[1];
      if (id && REGISTRY.has(id)) marks.add(id);
      if (SCOPED.test(st) || (id && REGISTRY.has(id)) || new RegExp(`(eq|inArray)\\(s\\.${table}\\.branchId`).test(st)) return;
      out.set(file, [...(out.get(file) ?? []), `${i + 1}: ${table}`]);
    });
  }
  return out;
}

/**
 * Bugün kapsamsız okunanlar (dosya → ifade sayısı): şube ayrımının 2–6. parçaları ya kapsamla okur ya da üstüne kayıtlı
 * işaret koyar ve sayıyı düşürür. Yeni dosya eklenmez, sayı artmaz
 */
const BEKLEYEN_B: Record<string, number> = {
  "src/app/panel/faturalar/page.tsx": 2,
  "src/app/panel/hammaddeler/page.tsx": 1,
  "src/server/data/asilpos-day-end.ts": 1,
  "src/server/data/asilpos-day.ts": 2,
  "src/server/data/asilpos-ikram.ts": 1,
  "src/server/data/cari.ts": 6,
  "src/server/data/cash-late.ts": 4,
  "src/server/data/cash-out-invoices.ts": 5,
  "src/server/data/cash-out-requests.ts": 3,
  "src/server/data/cash-outs.ts": 2,
  "src/server/data/cash-reports.ts": 15,
  "src/server/data/cash-requests.ts": 6,
  "src/server/data/checklists.ts": 1,
  "src/server/data/commission.ts": 2,
  "src/server/data/expense-extras.ts": 1,
  "src/server/data/fixed-follow.ts": 1,
  "src/server/data/fixed-reminders.ts": 1,
  "src/server/data/invoice-branch.ts": 4,
  "src/server/data/karaoke-requests.ts": 3,
  "src/server/data/pos-staff.ts": 1,
  "src/server/data/product-history.ts": 4,
  "src/server/data/staff-links.ts": 1,
  "src/server/data/stock-only-invoices.ts": 1,
  "src/server/data/suppliers.ts": 2,
  "src/server/data/waste-requests.ts": 7,
  "src/server/data/waste.ts": 1,
  "src/server/notify/checklist-alerts.ts": 1,
  "src/server/notify/digest.ts": 6,
  "src/server/notify/recipients.ts": 1,
};

/** Şubesi sütundan değil kayıttan okunan tablo: personel isteği (konu, yük ya da kayıt; `requestBranches`) */
const BRANCH_DERIVED = ["staffRequests"];
/** Şube sütunu sırada olan tablolar (parça 3 dördünü getirdi: drizzle/0101_sube_ayrimi.sql; boş) */
const BEKLEYEN_KOLON: string[] = [];

test("(b) tablo listesi şemayla aynı: tablonun şube sütunu var (ya da şubesi kayıttan, ya da sütunu sırada)", () => {
  for (const t of BRANCH_TABLES) {
    const table = (schema as Record<string, unknown>)[t] as Record<string, unknown> | undefined;
    assert.ok(table, `${t}: şemada yok`);
    const has = "branchId" in table || "branchIds" in table;
    if (BRANCH_DERIVED.includes(t)) assert.equal(has, false, `${t}: şube sütunu geldi, BRANCH_DERIVED'dan düşürün`);
    else if (BEKLEYEN_KOLON.includes(t)) assert.equal(has, false, `${t}: şube sütunu geldi, BEKLEYEN_KOLON'dan düşürün`);
    else assert.ok(has, `${t}: şube sütunu yok`);
  }
});

test("(b) şubesi olan tablo kapsamla okunur ya da işaretli (kalanlar BEKLEYEN_B'de, sayı yalnız azalır)", () => {
  const found = unscopedReads();
  assert.ok([...found.values()].flat().length > 0 || Object.keys(BEKLEYEN_B).length === 0);
  const grew: string[] = [];
  for (const [file, rows] of found) {
    const allowed = BEKLEYEN_B[file] ?? 0;
    if (rows.length > allowed) grew.push(`${file}: ${rows.length} kapsamsız okuma (izin ${allowed}): ${rows.join(", ")}`);
  }
  assert.deepEqual(grew, []);
  // Düzelen dosyanın satırı listeden düşer (liste eskimesin)
  const stale = Object.entries(BEKLEYEN_B)
    .filter(([file, n]) => (found.get(file)?.length ?? 0) < n)
    .map(([file, n]) => `${file}: izin ${n}, bugün ${found.get(file)?.length ?? 0} (BEKLEYEN_B'yi düşürün)`);
  assert.deepEqual(stale, []);
});

// ---------------------------------------------------------------- (c) çip ve firma geneli notu

/**
 * Ekranlarına çipi henüz konmamış alanlar: parça 4 dördünü (odemeler, nakit, tedarikciler, komisyon), parça 5 üçünü
 * (tutarlilik, mutabakat, stok_degeri; Mutabakat 28 Kasım 2026'da bölümüyle kalktı), parça 6 son ikisini (karsilastirma,
 * ortak_gider) bağladı: boş
 */
const BEKLEYEN_ALANLAR: readonly ViewArea[] = [];
/**
 * Hep firma geneli kalan ekranlar: "bu ekran firma geneli" notu (CompanyWideNotice) yalnız bunlardaydı (Vergi'nin üç
 * sekmesi). Vergi bölümü 27 Kasım 2026'da kaldırıldı; not ve bileşeni de: boş
 */
const YALNIZ_FIRMA_SAYFALARI: readonly string[] = [];
/** Notu bir alanın ekranı olmadığı hâlde bugün taşıyan sayfalar (Kayıp önleme parça 2'de kapsamla okumaya geçti; boş) */
const BEKLEYEN_NOT: string[] = [];

const pageOf = (path: string) => `src/app${path}/page.tsx`;

test("(c) alanın ekranı çipini çizer; çip yalnız kendi alanının ekranında", () => {
  const missing: string[] = [];
  for (const area of VIEW_AREA_KEYS) {
    if (BEKLEYEN_ALANLAR.includes(area)) continue;
    for (const p of VIEW_AREAS[area].screens) if (!read(pageOf(p)).includes(`<BranchViewChip area="${area}"`)) missing.push(`${pageOf(p)}: <BranchViewChip area="${area}"> yok`);
  }
  assert.deepEqual(missing, []);
  const wrong: string[] = [];
  for (const file of walk("src/app")) {
    for (const m of read(file).matchAll(/<BranchViewChip area="([a-z_]+)"/g)) {
      const area = m[1] as ViewArea;
      if (!VIEW_AREA_KEYS.includes(area)) wrong.push(`${file}: bilinmeyen alan ${area}`);
      else if (!VIEW_AREAS[area].screens.some((p) => pageOf(p) === file)) wrong.push(`${file}: ${area} alanının ekranı değil (VIEW_AREAS.${area}.screens)`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("(c) “bu ekran firma geneli” notu yalnız hep firma geneli ve henüz çipi gelmemiş ekranlarda", () => {
  const allowed = new Set([
    ...YALNIZ_FIRMA_SAYFALARI,
    ...BEKLEYEN_NOT,
    ...BEKLEYEN_ALANLAR.flatMap((a) => VIEW_AREAS[a].screens.map(pageOf)),
    // Sayfanın istemci parçası (notu sayfadan alırdı)
    "src/app/panel/hatirlaticilar/nakit/cash-plan-client.tsx",
  ]);
  const wrong = walk("src")
    .filter((f) => !f.startsWith("src/lib/"))
    .filter((f) => read(f).split("\n").some((l) => !isComment(l) && /<CompanyWideNotice\b|\bcompanyWideNote\(/.test(l)))
    .filter((f) => !allowed.has(f));
  assert.deepEqual(wrong, []);
  for (const f of BEKLEYEN_NOT) assert.match(read(f), /<CompanyWideNotice\b/, `${f}: not kalktıysa BEKLEYEN_NOT'tan düşürün`);
  // Bileşen ve kuralı Vergi'yle birlikte kalktı
  assert.equal(existsSync(join(ROOT, "src/components/panel/company-wide-notice.tsx")), false);
  assert.doesNotMatch(read("src/lib/branches.ts"), /companyWideNote|CompanyWideScreen/);
});

// ---------------------------------------------------------------- (d) saf kurallar

test("(d) yöneticinin varsayılanı her alanda şube; kilitli hesap her alanda şube; tanınmayan tercih düşer", () => {
  for (const a of VIEW_AREA_KEYS) {
    assert.equal(effectiveView(a, "admin", false, {}), "sube", a);
    for (const role of ["admin", "manager", "staff", "accountant"] as const) assert.equal(effectiveView(a, role, true, { [a]: "firma" }), "sube", `${role} ${a}`);
  }
  assert.deepEqual(parseBranchView({ tutarlilik: "firma", bilinmeyen: "firma", nakit: "tumu" }), { tutarlilik: "firma" });
  // Kalkan Vergi alanının eski tercihi de düşer (sahibin kararı 27 Kasım 2026); Mutabakat'ınki de (bölüm 28 Kasım 2026'da
  // kaldırıldı; veritabanındaki tercih silinmez, okunmaz)
  assert.deepEqual(parseBranchView({ vergi: "firma", nakit: "firma" }), { nakit: "firma" });
  assert.deepEqual(parseBranchView({ mutabakat: "firma", nakit: "firma" }), { nakit: "firma" });
});

// ---------------------------------------------------------------- (e) işletme geneli kip şartı (şube ayrımı 2)

/** `name(` çağrılarının argüman sayısı (üst düzey virgüller; yorum satırındaki ve işlev bildirimi hariç) */
function callArgCounts(name: string): { file: string; line: number; args: number }[] {
  const out: { file: string; line: number; args: number }[] = [];
  for (const file of walk("src")) {
    const text = read(file);
    const lines = text.split("\n");
    for (const m of text.matchAll(new RegExp(`\\b${name}\\(`, "g"))) {
      const line = text.slice(0, m.index).split("\n").length;
      const lineText = lines[line - 1];
      if (isComment(lineText) || /^\s*(export )?(async )?function\b/.test(lineText)) continue;
      let i = m.index! + m[0].length;
      let depth = 1;
      let commas = 0;
      let any = false;
      for (; i < text.length && depth > 0; i++) {
        const c = text[i];
        if ("([{".includes(c)) depth++;
        else if (")]}".includes(c)) depth--;
        else if (c === "," && depth === 1) commas++;
        if (depth > 0 && !/\s/.test(c)) any = true;
      }
      out.push({ file, line, args: any ? commas + 1 : 0 });
    }
  }
  return out;
}

/** İkinci (kip) argümansız çağrının bilinçli olduğu yerler: dosya → gerekçe */
const KIPSIZ_FATURA_IZIN: Record<string, string> = {
  "src/lib/upcoming-scope.ts": "fatura işletme geneli değilse (isCompanyWide kolu üstte ayrı); kipten bağımsız şube eşlemesi",
};

test("(e) ekran yükleyicileri fatura kapsamını kip argümanıyla çağırır: invoiceScopeWhere(scope, shared) ve invoiceInScope(row, scope, shared)", () => {
  const missing = [
    ...callArgCounts("invoiceScopeWhere").filter((c) => c.args < 2),
    ...callArgCounts("invoiceInScope").filter((c) => c.args < 3),
  ].filter((c) => !(c.file in KIPSIZ_FATURA_IZIN));
  assert.deepEqual(
    missing.map((c) => `${c.file}:${c.line}`),
    [],
    "kip argümanı yok: İşletme geneli kayıtlar 'Yalnız not' kipinde işletme geneli fatura şubenin ekranına sızar (sharedShownFor ile verin)",
  );
  for (const f of Object.keys(KIPSIZ_FATURA_IZIN)) assert.ok(existsSync(join(ROOT, f)), `${f}: izin listesinde ama yok`);
});

/** `branchWhereWithShared` (şubenin + şubesiz kayıt) kipten bağımsız kalabilen yerler: dosya → gerekçe */
const BRANCH_WITH_SHARED_IZIN: Record<string, string> = {
  "src/server/data/dataset.ts": "harcamalar modele bütün işletme geneliyle okunur; createModel kipe göre süzer (sharedCostsHidden; tests/sube-ayrimi-ortak-db.test.ts kâr eşitliği)",
  "src/server/data/count-alerts.ts": "personelin sayım kaydı: şubesiz eski kaydın şubesi ayrıntıdan okunur, aşağıda süzülür",
  "src/app/panel/ayarlar/page.tsx": "işlem geçmişindeki 'N şubesiz kayıt · Tümü'de' notunun sayısı",
  "src/server/data/users.ts": "hesap listesi, maliyet kaydı değil: şubelerle sınırlı yöneticide şubesiz personel yalnız işletme geneliyle (kıskaç)",
  "src/server/special-days.ts": "özel günler ortak takvimdir, işletme geneli maliyet kaydı değil",
};

test("(e) branchWhereWithShared yalnız kipe bağlı (shared ? … : branchWhere) ya da izin listesindeki yerlerde", () => {
  const bad: string[] = [];
  for (const file of walk("src")) {
    if (file in BRANCH_WITH_SHARED_IZIN || file === "src/server/branch-scope.ts") continue;
    read(file)
      .split("\n")
      .forEach((text, i) => {
        if (isComment(text) || !/\bbranchWhereWithShared\(/.test(text) || /^\s*(export )?(async )?function\b/.test(text) || /^import\b/.test(text)) return;
        if (!/\?\s*branchWhereWithShared\(/.test(text)) bad.push(`${file}:${i + 1}`);
      });
  }
  assert.deepEqual(bad, [], "branchWhereWithShared kip denetimi olmadan: shared ? branchWhereWithShared(...) : branchWhere(...) yazın");
  for (const f of Object.keys(BRANCH_WITH_SHARED_IZIN)) assert.ok(existsSync(join(ROOT, f)), `${f}: izin listesinde ama yok`);
});
