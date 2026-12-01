// Yeni kaydın şubesi (şube ayrımı 1, 2 Aralık 2026; docs/SUBE.md › Yeni kaydın şubesi), veritabanısız: yeni gider, sabit
// gider, tek seferlik yatırım, ödeme hatırlatıcısı, Aylık harcamalar ve cari "gider yaz" kaydı "Tümü" seçiliyken ve birden
// çok etkin fiziksel şube varken şubeyi SORAR (sessiz "İşletme geneli" yok); tek etkin fiziksel şubede kayıt o şubeye yazılır.
// Kural saf dosyada (costBranchDefault); formlar, sunucu eylemleri ve asistan aynı kuralı çağırır. Veritabanıyla:
// tests/yeni-kayit-sube-db.test.ts. Bütün adlar uydurmadır. Çalıştırma: npx tsx --test tests/yeni-kayit-sube.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";

import { ALL_BRANCHES, BRANCH_REQUIRED, costBranchDefault, costBranchFormDefault, DEFAULT_BRANCHES, EXPENSE_SHARED, type BranchRow } from "../src/lib/branches";
import { editorKey } from "../src/lib/editor-key";
import { ToolInputError } from "../src/lib/mcp/answers/common";

// Asistanın çözücüsü "server-only" içe aktarır (istemciden çağrılmasın); testte boş modülle değiştirilir
const requireModule = createRequire(import.meta.url);
{
  const p = requireModule.resolve("server-only");
  requireModule.cache[p] = { id: p, filename: p, loaded: true, exports: {} } as unknown as NodeJS.Module;
}

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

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
  assert.match(scope, /export async function currentExpenseBranch\(\): Promise<string \| null> \{[\s\S]*?const d = costBranchDefault\(scope, known\);\s+if \("ask" in d\) throw new UserError\(BRANCH_REQUIRED\);\s+return d\.id;/);
  const costs = read("src/server/actions/costs.ts");
  assert.match(costs, /async function checkedBranch\(raw: string \| null \| undefined, physical: boolean, fresh = false\)/);
  assert.match(costs, /if \(raw === EXPENSE_SHARED && !physical\) return null;/);
  assert.match(costs, /if \(fresh && \(raw === undefined \|\| raw === null\)\) \{[\s\S]*?costBranchDefault\(scope, known\)[\s\S]*?throw new UserError\(BRANCH_REQUIRED\)/);
  assert.equal(costs.match(/checkedBranch\(branchInput, false, !id\)/g)?.length, 2, "sabit gider ve yatırım: yeni kayıtta kural");
  const reminders = read("src/server/actions/reminders.ts");
  assert.match(reminders, /if \(rawBranch === ""\) throw new UserError\(BRANCH_REQUIRED\);/);
  assert.match(reminders, /rawBranch === EXPENSE_SHARED \? null : rawBranch \? await reminderBranch\(rawBranch\) : await currentExpenseBranch\(\)/);
  // Harcama: formBranch → pickFormBranch → costBranchDefault
  assert.match(read("src/lib/branches.ts"), /const d = costBranchDefault\(o\.scope, o\.known\);\s+return "ask" in d \? \{ error: BRANCH_REQUIRED \} : \{ id: d\.id \};/);
  // Cari: boş dize red, gönderilmeyen düzeltmede önceki gider kalır
  assert.match(read("src/server/actions/cari.ts"), /d\.expenseBranch !== undefined && d\.expenseBranch !== null \? await formBranch\(d\.expenseBranch, "expense"\)/);
});

test("formlar: varsayılan kuraldan, sorulurken boş seçimle kaydedilmez; İşletme geneli açık seçenek", () => {
  const giderler = read("src/app/panel/giderler/page.tsx");
  assert.match(giderler, /fallback: costBranchFormDefault\(scope, all\)/);
  const client = read("src/app/panel/giderler/expenses-client.tsx");
  assert.match(client, /if \(branches\.options\.length > 1 && !f\.branch\) return void \(toast\.error\(BRANCH_REQUIRED\), document\.getElementById\("fx-b"\)\?\.focus\(\)\);/);
  assert.match(client, /if \(branches\.options\.length > 1 && !branch\) return void \(toast\.error\(BRANCH_REQUIRED\), document\.getElementById\("iv-b"\)\?\.focus\(\)\);/);
  assert.match(client, /<option value=\{EXPENSE_SHARED\}>İşletme geneli<\/option>/);
  assert.doesNotMatch(client, /branchId: f\.branch \|\| null/);
  assert.doesNotMatch(client, /branchId: branch \|\| null/);
  assert.match(client, /effectiveFrom: fromMonth, branchId: r\.branchId \?\? EXPENSE_SHARED/, "devam ettirmede şubesiz kalem açıkça işletme geneli kalır");
  assert.match(read("src/app/panel/harcamalar/page.tsx"), /defaultId: costBranchFormDefault\(scope, branchRows\),/);
  assert.match(read("src/app/panel/harcamalar/monthly-expenses.tsx"), /if \(branches\.ask && !d\.branchId\) return void toast\.error\(BRANCH_REQUIRED\);/);
  assert.match(read("src/app/panel/tedarikciler/[cari]/page.tsx"), /defaultId: costBranchFormDefault\(scope, branches\),/);
  assert.match(read("src/app/panel/tedarikciler/[cari]/debt-dialog.tsx"), /if \(mode === "gider" && expenseBranches\.ask && !expenseBranch\) return void setError\(BRANCH_REQUIRED\);/);
  assert.match(read("src/components/panel/expense-branch-field.tsx"), /\{value === "" \? <option value="">Şubeyi seçin<\/option> : null\}/);
  const hat = read("src/app/panel/hatirlaticilar/reminder-sheet.tsx");
  assert.match(hat, /if \(showBranch && !branchId\) return void toast\.error\(BRANCH_REQUIRED\);/);
  assert.match(hat, /<option value=\{EXPENSE_SHARED\}>İşletme geneli<\/option>/);
  assert.match(read("src/app/panel/hatirlaticilar/page.tsx"), /defaultId: costBranchFormDefault\(scope\.scope, allBranches\.filter\(\(b\) => b\.kind === "fiziksel"\)\),/);
});

test("asistan: Tümü'de birden çok şube varken şubeyi sorar; işletme geneli yalnız açıkça söylenince", async () => {
  const { expenseBranch } = await import("../src/server/assistant-ops/resolve");
  assert.throws(() => expenseBranch(undefined, ALL_BRANCHES, TWO), (e: unknown) => e instanceof ToolInputError && /hangi şubenin\? Kullanıcıya sor/.test(e.message));
  assert.deepEqual(expenseBranch(undefined, "marina", TWO), { branchId: "marina", scope: "marina", label: "Marina" });
  assert.deepEqual(expenseBranch(undefined, ALL_BRANCHES, ONE), { branchId: "tuzla", scope: "tuzla", label: "Tuzla" });
  assert.deepEqual(expenseBranch("işletme geneli", ALL_BRANCHES, TWO), { branchId: null, scope: ALL_BRANCHES, label: "İşletme geneli" });
  assert.deepEqual(expenseBranch("Marina", ALL_BRANCHES, TWO), { branchId: "marina", scope: "marina", label: "Marina" });
  // Önizlemede çözülen şube uygulamaya gider: "Tümü" kapsamında açık işletme geneli de yazılabilsin
  assert.match(read("src/server/assistant-ops/preview.ts"), /branchId: eb\.branchId, receipt: receipt\?\.args \?\? null/);
  assert.match(read("src/server/assistant-ops/apply.ts"), /\.\.\.\(args\.branchId === undefined \? \{\} : \{ branchId: args\.branchId \?\? EXPENSE_SHARED \}\)/);
  assert.match(read("src/server/assistant-ops/apply.ts"), /branchId: args\.branchId \?\? EXPENSE_SHARED \}\);/);
  assert.equal(BRANCH_REQUIRED, "Hangi şubeye yazılsın? Şubeyi seçin");
});

test("düzenle penceresi: kalemin kimliği anahtar; başka kalem açılınca alanlar yeniden kurulur (fx-n, fx-a, fx-note)", () => {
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
  // Pencerenin alanları kalemden bir kez kurulur: anahtar olmadan başka kalem öncekinin durumunu taşırdı
  assert.match(client, /name: row\?\.name \?\? ""/);
  assert.match(client, /amount: row \? num\(row\.amount, 2\) : ""/);
  assert.match(client, /note: row\?\.note \?\? ""/);
});
