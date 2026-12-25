// Yeni kaydın şubesi (şube ayrımı 1, 2 Aralık 2026; docs/SUBE.md › Yeni kaydın şubesi), veritabanısız: yeni gider, sabit
// gider, tek seferlik yatırım, ödeme hatırlatıcısı, Aylık harcamalar ve cari "gider yaz" kaydı "Tümü" seçiliyken ve birden
// çok etkin fiziksel şube varken şubeyi SORAR (sessiz "İşletme geneli" yok); tek etkin fiziksel şubede kayıt o şubeye yazılır.
// Kural saf dosyada (costBranchDefault); formlar, sunucu eylemleri ve asistan aynı kuralı çağırır. Veritabanıyla:
// tests/yeni-kayit-sube-db.test.ts. Bütün adlar uydurmadır. Çalıştırma: npx tsx --test tests/yeni-kayit-sube.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { ALL_BRANCHES, BRANCH_REQUIRED, costBranchDefault, costBranchFormDefault, DEFAULT_BRANCHES, EXPENSE_SHARED, type BranchRow } from "../src/lib/branches";
import { editorKey } from "../src/lib/editor-key";
import { ToolInputError } from "../src/lib/mcp/answers/common";
import { turkceKaynak } from "./helpers/turkce-kaynak";

// Asistanın çözücüsü "server-only" içe aktarır (istemciden çağrılmasın); testte boş modülle değiştirilir
const requireModule = createRequire(import.meta.url);
{
  const p = requireModule.resolve("server-only");
  requireModule.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
}

const read = turkceKaynak;

const TWO: BranchRow[] = DEFAULT_BRANCHES.map((b) => ({ ...b, active: true }));
const ONE: BranchRow[] = TWO.map((b) => (b.id === "marina" ? { ...b, active: false } : b));
/** Hiç etkin fiziksel şube yok (yalnız kanal): işletme geneli tek seçenek */
const NONE: BranchRow[] = TWO.map((b) => (b.kind === "fiziksel" ? { ...b, active: false } : b));

test("varsayılan şube: şube seçiliyken o; Tümü'de tek etkin fiziksel şube o, birden çoksa sorulur", () => {
  assert.deepEqual(costBranchDefault("marina", TWO), { id: "marina" });
  assert.deepEqual(costBranchDefault("tuzla", TWO), { id: "tuzla" });
  assert.deepEqual(costBranchDefault("online", TWO), { id: "online" }, "kanal da bir şubedir (bugünkü kural)");
  assert.deepEqual(costBranchDefault(ALL_BRANCHES, TWO), { ask: true }, "iki etkin fiziksel şube: sorulur, işletme geneline düşmez");
  assert.deepEqual(costBranchDefault(ALL_BRANCHES, ONE), { id: "tuzla" }, "tek etkin fiziksel şube: kayıt o şubeye (ad gömülmez)");
  assert.deepEqual(costBranchDefault(ALL_BRANCHES, NONE), { id: null });
  // Seçili şube kapanmışsa (çerez eski) tek etkin şubeye ya da soruya düşer
  assert.deepEqual(costBranchDefault("marina", ONE), { id: "tuzla" });
  assert.deepEqual(costBranchDefault("yok", TWO), { ask: true });
});

test("ad gömülmez: kural şube kimliğine değil kütüğe bakar (dışarıya satılan işletme)", () => {
  const other: BranchRow[] = [
    { id: "merkez", name: "Merkez", kind: "fiziksel", posSource: "yok", openedOn: null, sortOrder: 1, features: [], active: true },
    { id: "sube2", name: "İkinci", kind: "fiziksel", posSource: "yok", openedOn: "2027-01-10", sortOrder: 2, features: [], active: true },
  ];
  assert.deepEqual(costBranchDefault(ALL_BRANCHES, other), { ask: true });
  assert.deepEqual(costBranchDefault(ALL_BRANCHES, other.slice(0, 1)), { id: "merkez" }, "tek şubeli işletme: kayıt şubeye yazılır, ikinci şube açılınca geçmiş şubesiz kalmaz");
  const src = read("src/lib/branches.ts");
  const fn = src.slice(src.indexOf("export function costBranchDefault"), src.indexOf("export function costBranchFormDefault"));
  assert.doesNotMatch(fn, /tuzla|marina|DEFAULT_BRANCH_ID/i);
});

test("form değeri: sorulacaksa boş, işletme geneli yalnız hiç etkin fiziksel şube yokken", () => {
  assert.equal(costBranchFormDefault(ALL_BRANCHES, TWO), "");
  assert.equal(costBranchFormDefault("marina", TWO), "marina");
  assert.equal(costBranchFormDefault(ALL_BRANCHES, ONE), "tuzla");
  assert.equal(costBranchFormDefault(ALL_BRANCHES, NONE), EXPENSE_SHARED);
});

test("sunucu: gider, sabit gider, yatırım ve hatırlatıcı aynı kuralı çağırır; işletme geneli yalnız açık seçim", () => {
  const scope = read("src/server/branch-scope.ts");
  assert.match(scope, /export async function currentExpenseBranch\(\): Promise<string \| null> \{[\s\S]*?const d = costBranchDefault\(scope, known\);\s+if \("ask" in d\) throw new UserError\(BRANCH_REQUIRED\);[\s\S]*?return d\.id;/);
  const costs = read("src/server/actions/costs.ts");
  assert.match(costs, /async function checkedBranch\(raw: string \| null \| undefined, physical: boolean, fresh = false\)/);
  assert.match(costs, /if \(raw === EXPENSE_SHARED && !physical\) return null;/);
  assert.match(costs, /if \(fresh && \(raw === undefined \|\| raw === null\)\) \{[\s\S]*?costBranchDefault\(scope, known\)[\s\S]*?throw new UserError\(BRANCH_REQUIRED\)/);
  assert.equal(costs.match(/checkedBranch\(branchInput, false, !id\)/g)?.length, 2, "sabit gider ve yatırım: yeni kayıtta kural");
  const reminders = read("src/server/actions/reminders.ts");
  assert.match(reminders, /if \(rawBranch === ""\) throw new UserError\(BRANCH_REQUIRED\);/);
  assert.match(reminders, /rawBranch === EXPENSE_SHARED \? null : rawBranch \? await reminderBranch\(rawBranch\) : await currentExpenseBranch\(\)/);
  // Harcama: formBranch → pickFormBranch → costBranchDefault
  assert.match(read("src/lib/branches.ts"), /const d = costBranchDefault\(o\.scope, o\.known\);\s+return "ask" in d \? \{ error: (?:BRANCH_REQUIRED|branchRequired\((?:dil)?\)) \} : \{ id: d\.id \};/);
  // Cari: boş dize red, gönderilmeyen düzeltmede önceki gider kalır
  assert.match(read("src/server/actions/cari.ts"), /d\.expenseBranch !== undefined && d\.expenseBranch !== null \? await formBranch\(d\.expenseBranch, "expense"\)/);
});

test("formlar: varsayılan kuraldan, sorulurken boş seçimle kaydedilmez; İşletme geneli açık seçenek", () => {
  const giderler = read("src/app/panel/giderler/page.tsx");
  assert.match(giderler, /fallback: costBranchFormDefault\(scope, all\)/);
  const client = read("src/app/panel/giderler/expenses-client.tsx");
  assert.match(client, /if \(branches\.options\.length > 1 && !f\.branch\) return void \(toast\.error\(cozHata\(BRANCH_REQUIRED\)\), document\.getElementById\(`\$\{formId\}-b`\)\?\.focus\(\)\);/);
  assert.match(client, /if \(branches\.options\.length > 1 && !branch\) return void \(toast\.error\(cozHata\(BRANCH_REQUIRED\)\), document\.getElementById\(`\$\{formId\}-b`\)\?\.focus\(\)\);/);
  assert.match(client, /<option value=\{EXPENSE_SHARED\}>İşletme geneli<\/option>/);
  assert.doesNotMatch(client, /branchId: f\.branch \|\| null/);
  assert.doesNotMatch(client, /branchId: branch \|\| null/);
  assert.match(client, /effectiveFrom: fromMonth, branchId: r\.branchId \?\? EXPENSE_SHARED/, "devam ettirmede şubesiz kalem açıkça işletme geneli kalır");
  assert.match(read("src/app/panel/harcamalar/page.tsx"), /defaultId: costBranchFormDefault\(scope, branchRows\),/);
  assert.match(read("src/app/panel/harcamalar/monthly-expenses.tsx"), /if \(branches\.ask && !d\.branchId\) return void toast\.error\(cozHata\(BRANCH_REQUIRED\)\);/);
  assert.match(read("src/app/panel/tedarikciler/[cari]/page.tsx"), /defaultId: costBranchFormDefault\(scope, branches\),/);
  assert.match(read("src/app/panel/tedarikciler/[cari]/debt-dialog.tsx"), /if \(mode === "gider" && expenseBranches\.ask && !expenseBranch\) return void setError\(BRANCH_REQUIRED\);/);
  assert.match(read("src/components/panel/expense-branch-field.tsx"), /\{value === "" \? <option value="">Şubeyi seçin<\/option> : null\}/);
  const hat = read("src/app/panel/hatirlaticilar/reminder-sheet.tsx");
  assert.match(hat, /if \(showBranch && !branchId\) return void toast\.error\(cozHata\(BRANCH_REQUIRED\)\);/);
  assert.match(hat, /<option value=\{EXPENSE_SHARED\}>İşletme geneli<\/option>/);
  assert.match(read("src/app/panel/hatirlaticilar/page.tsx"), /defaultId: costBranchFormDefault\(scope\.scope, allBranches\.filter\(\(b\) => b\.kind === "fiziksel"\)\),/);
});

test("asistan: Tümü'de birden çok şube varken şubeyi sorar; işletme geneli yalnız açıkça söylenince", async () => {
  const { expenseBranch } = await import("../src/server/assistant-ops/resolve");
  assert.throws(() => expenseBranch(undefined, ALL_BRANCHES, TWO, "islem:harcama_ekle"), (e: unknown) => e instanceof ToolInputError && /hangi şubenin\? Kullanıcıya sor/.test(e.message));
  assert.deepEqual(expenseBranch(undefined, "marina", TWO, "islem:harcama_ekle"), { branchId: "marina", scope: "marina", label: "Marina" });
  assert.deepEqual(expenseBranch(undefined, ALL_BRANCHES, ONE, "islem:harcama_ekle"), { branchId: "tuzla", scope: "tuzla", label: "Tuzla" });
  assert.deepEqual(expenseBranch("işletme geneli", ALL_BRANCHES, TWO, "islem:harcama_ekle"), { branchId: null, scope: ALL_BRANCHES, label: "İşletme geneli" });
  assert.deepEqual(expenseBranch("Marina", ALL_BRANCHES, TWO, "islem:harcama_ekle"), { branchId: "marina", scope: "marina", label: "Marina" });
  // Önizlemede çözülen şube uygulamaya gider: "Tümü" kapsamında açık işletme geneli de yazılabilsin
  assert.match(read("src/server/assistant-ops/preview.ts"), /branchId: eb\.branchId, receipt: receipt\?\.args \?\? null/);
  assert.match(read("src/server/assistant-ops/apply.ts"), /\.\.\.\(args\.branchId === undefined \? \{\} : \{ branchId: args\.branchId \?\? EXPENSE_SHARED \}\)/);
  assert.match(read("src/server/assistant-ops/apply.ts"), /branchId: args\.branchId \?\? EXPENSE_SHARED \}\);/);
  assert.equal(BRANCH_REQUIRED, "Hangi şubeye yazılsın? Şubeyi seçin");
});

test("düzenle penceresi: anahtar kalemin kimliği, alan kimlikleri pencereye özel, sayfa gizlenirken pencereler kapanır", async () => {
  const a = { id: 3 };
  const b = { id: 4 };
  assert.notEqual(editorKey(a), editorKey(b), "iki kalemin penceresi aynı anahtarı taşımaz");
  assert.equal(editorKey(a), editorKey({ id: 3 }), "aynı kalem aynı anahtar (yazarken pencere sıfırlanmaz)");
  assert.notEqual(editorKey("new"), editorKey(a));
  assert.equal(editorKey(null), "");
  const client = read("src/app/panel/giderler/expenses-client.tsx");
  // Düzenle penceresi de, yatırım penceresi de anahtarla bağlanır; durdur ve devam ettir pencereleri kalemin kimliğiyle
  assert.match(client, /<FixedDialog\s+\/\/[\s\S]*?key=\{editorKey\(editing\)\}\s+row=\{editing === "new" \? null : editing\}/);
  assert.match(client, /<InvestmentDialog key=\{editorKey\(editing\)\} row=/);
  assert.match(client, /<StopDialog\s+key=\{stopping\.id\}/);
  assert.match(client, /<ResumeDialog\s+key=\{resuming\.id\}/);
  // Sabit kimlikler (fx-n, fx-a, fx-note, iv-n ...) kalmadı: gizli bir sayfa kopyasındaki açık pencere ikinci bir alan
  // takımı bırakıp etiketleri ve kimlikle okuyan araçları yanlış alana götürürdü
  assert.doesNotMatch(client, /(id|htmlFor)="(fx|iv)-/);
  assert.doesNotMatch(client, /getElementById\("(fx|iv)-/);
  // Cache Components sayfayı <Activity> ile gizler: sayfa gizlenirken (düzen etkisinin temizliğinde) açık pencereler kapanır
  const hide = client.match(/useLayoutEffect\(\s*\(\) => \(\) => \{([^}]*)\},\s*\[\],\s*\);/g) ?? [];
  assert.equal(hide.length, 2, "sabit giderler ve yatırımlar sayfası gizlenirken pencereleri kapatır");
  assert.match(hide[0], /setEditing\(null\);[\s\S]*setStopping\(null\);[\s\S]*setResuming\(null\);/);
  assert.match(hide[1], /setEditing\(null\);[\s\S]*setDeleting\(null\);/);
});

test("düzenle penceresi (gerçek çizim): her kalem kendi değerlerini gösterir, iki pencerenin alan kimlikleri çakışmaz", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const { FixedDialog, InvestmentDialog } = await import("../src/app/panel/giderler/expenses-client");
  const base = {
    section: "genel" as const,
    period: "aylik" as const,
    vatRate: null,
    officialAmount: null,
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
    panelGroup: null,
    rentStopajItem: null,
  };
  const row = (id: number, name: string, amount: number, note: string) => ({
    ...base,
    id,
    name,
    note,
    amount,
    monthly: amount,
    stopaj: 0,
    history: [{ fromMonth: null, versionId: null, period: "aylik" as const, amount }],
  });
  const A = row(1, "Kalem Alfa", 1111, "not alfa");
  const B = row(2, "Kalem Beta", 2222, "not beta");
  const noop = () => undefined;
  const dialog = (r: typeof A | null) =>
    createElement(FixedDialog, {
      row: r,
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
    });
  const htmlA = renderToStaticMarkup(dialog(A));
  const htmlB = renderToStaticMarkup(dialog(B));
  assert.match(htmlB, /value="Kalem Beta"/);
  assert.match(htmlB, /value="2\.222/);
  assert.match(htmlB, />not beta</);
  assert.doesNotMatch(htmlB, /Kalem Alfa|not alfa|1\.111/, "B'nin penceresinde A'nın değeri kalmaz");
  assert.match(htmlA, /value="Kalem Alfa"/);
  // Gizli sayfa kopyasında A açık kalmışken B de açılırsa belgede iki pencere olur: hiçbir kimlik çakışmamalı
  const both = renderToStaticMarkup(createElement("div", null, dialog(A), dialog(B)));
  const ids = [...both.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length > 10, "alanlar kimlikli çizildi");
  assert.equal(new Set(ids).size, ids.length, `yinelenen kimlik: ${ids.filter((x, i) => ids.indexOf(x) !== i).join(", ")}`);
  // Her etiket, kendi penceresindeki alana bağlanır
  for (const html of [htmlA, htmlB]) {
    const own = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
    const fors = [...html.matchAll(/\sfor="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(fors.length > 5);
    for (const f of fors) assert.ok(own.has(f), `etiket ${f} kendi penceresinde bir alana bağlı`);
  }
  // Yatırım penceresi de aynı kuralda
  const inv = (id: number, name: string) =>
    createElement(InvestmentDialog, { row: { id, name, amount: id * 100, date: null, note: null, branchId: null, branchName: null }, branches: { options: [], fallback: "" }, onClose: noop, onSaved: noop, onDelete: noop });
  const invBoth = renderToStaticMarkup(createElement("div", null, inv(1, "Yatırım Alfa"), inv(2, "Yatırım Beta")));
  const invIds = [...invBoth.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(invIds).size, invIds.length, "yatırım pencereleri kimlik çakıştırmaz");
});
