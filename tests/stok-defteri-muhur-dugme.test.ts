// Sürekli stok defteri: "Dönemi mühürle" düğmesi, onay penceresi, mühürlü dönemin notu ve sabah işinin stok defteri adımı;
// saf metinler ve kaynağın biçimi (src/lib/stok-defteri/muhur.ts, src/lib/job-health.ts stokDefteriStep; tasarım
// docs/planlar/surekli-stok.md §10.1, §11.6, §18 satır 6-2; ST1-6 dilim 2b). Veritabanındaki sınama:
// tests/stok-defteri-muhur-gunluk-db.test.ts.
// Çalıştırma: npx tsx --test tests/stok-defteri-muhur-dugme.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { dailyOutcome, stepTexts, stokDefteriStep } from "../src/lib/job-health";
import { lastSealedNote, LEDGER_AUTO_SEALER, sealButtonIssue, sealConfirmText, sealStateText, type LedgerSealState } from "../src/lib/stok-defteri";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

const open: LedgerSealState = { periodId: 7, startsOn: "2026-12-01", openingMonth: "2026-11", closingMonth: null, finality: null };
const due: LedgerSealState & { closingMonth: string } = { ...open, closingMonth: "2026-12" };

test("düğme: kapatan tam sayım yoksa (ay bitmedi ya da sayım eksik) basılamaz, nedeni sade; varsa basılır (kesinleşmemiş olsa da)", () => {
  const noCount = "Dönemi kapatacak tam bir ay sonu sayımı yok: açılıştan sonraki ayın sayımı, ay bitince ve bütün kalemler sayılınca mühürlenir.";
  assert.equal(sealButtonIssue(open), noCount);
  assert.equal(sealStateText(open), noCount);
  assert.equal(sealButtonIssue(null), "Bu şubede açık sürekli stok yok.");
  assert.equal(sealButtonIssue(due), null);
  assert.equal(sealButtonIssue({ ...due, finality: "pencere" }), null);
  assert.equal(
    sealStateText(due),
    "Aralık 2026 sayımı 11.01.2027 05:00'te kesinleşir; o sabah günlük iş dönemi kendiliğinden mühürler. Beklemeden kapatmak için Dönemi mühürle'ye basın.",
  );
  assert.equal(
    sealStateText({ ...due, finality: "kapanis" }),
    "Aralık 2026 sayımı kesinleşti; dönem sabahki günlük işte (08:00–09:00) kendiliğinden mühürlenir. Hemen kapatmak için Dönemi mühürle'ye basın.",
  );
});

test("onay penceresi: hangi şube, hangi günler; mühürden sonra yazılamayan ve iptal edilemeyen, personelin sayımı, geri alınamaz; rakam yok", () => {
  const t = sealConfirmText({ branch: "Tuzla", state: due });
  assert.equal(t.title, "Tuzla: stok dönemi 31.12.2026 tarihine kadar mühürlensin mi?");
  assert.deepEqual(t.lines, [
    "Tuzla şubesinin stok dönemi (01.12.2026 – 31.12.2026) Aralık 2026 sayımıyla kapanır: dönemin hareketleri ve sayım farkı saklanır, yeni dönem 01.01.2027 tarihinden Aralık 2026 sayımıyla açılır.",
    "Mühürden sonra 01.12.2026 – 31.12.2026 günlerine panelden ve kasadan stok hareketi (mal girişi, düzeltme, transfer) yazılamaz; o günlerin kayıtları iptal edilemez.",
    "Personel Aralık 2026 sayımını artık değiştiremez.",
    "Sayım normalde 11.01.2027 05:00'te kesinleşir ve dönem o sabah kendiliğinden mühürlenir; şimdi mühürlerseniz beklemeden kesinleşir.",
    "Mühür ekrandan geri alınamaz. Stok sayımı, Gelir-gider ve kapalı aylar değişmez.",
  ]);
  // Kesinleşmiş sayım; Marina ayrı, kendi günleriyle (dönem iki ay sürdüyse ilk günü açılışın ertesi ayı)
  const m = sealConfirmText({ branch: "Marina", state: { ...due, startsOn: "2026-11-01", openingMonth: "2026-10", closingMonth: "2026-12", finality: "pencere" } });
  assert.equal(m.title, "Marina: stok dönemi 31.12.2026 tarihine kadar mühürlensin mi?");
  assert.match(m.lines[0], /^Marina şubesinin stok dönemi \(01\.11\.2026 – 31\.12\.2026\)/);
  assert.equal(m.lines[3], "Sayım kesinleşti: basmazsanız dönem sabahki günlük işte kendiliğinden mühürlenir.");
  // Rakam yalnız tarih: tutar, miktar, ₺ yok
  for (const line of [t.title, ...t.lines, ...m.lines]) {
    assert.doesNotMatch(line, /₺|TL|KG|\bgr\b/, line);
    assert.doesNotMatch(line.replace(/\d{2}\.\d{2}\.\d{4}|\d{4}|05:00/g, ""), /\d/, line);
  }
});

test("mühürlü dönemin notu: son mühürlü dönem, ne zaman, elle mi kendiliğinden mi", () => {
  const base = { openingCountMonth: "2026-11", closingCountMonth: "2026-12", startsOn: "2026-12-01" };
  assert.equal(lastSealedNote([]), null);
  assert.equal(lastSealedNote([{ ...base, status: "acik", closingCountMonth: null, sealedAt: null, sealedBy: null }]), null);
  const periods = [
    { ...base, status: "muhurlu", sealedAt: new Date("2027-01-11T05:31:00Z"), sealedBy: LEDGER_AUTO_SEALER },
    { openingCountMonth: "2026-12", closingCountMonth: "2027-01", startsOn: "2027-01-01", status: "muhurlu", sealedAt: "2027-02-03T09:15:00Z", sealedBy: "Okan" },
    { openingCountMonth: "2027-01", closingCountMonth: null, startsOn: "2027-02-01", status: "acik", sealedAt: null, sealedBy: null },
  ];
  assert.equal(lastSealedNote(periods), "Aralık 2026 sayımından Ocak 2027 sayımına (01.01.2027 – 31.01.2027) · 03.02.2027 12:15 · elle (Okan)");
  assert.equal(lastSealedNote(periods.slice(0, 1)), "Kasım 2026 sayımından Aralık 2026 sayımına (01.12.2026 – 31.12.2026) · 11.01.2027 08:31 · kendiliğinden (günlük iş)");
});

test("sabah işinin stok defteri adımı: yalnız bir şey olan gün; şube başına metin; bekliyor hata değil, hata ve süre işi kısmen yapar", () => {
  const b = (branch: string, x: Partial<{ frozen: string | null; sealed: string[]; waiting: string | null; error: string | null }> = {}) => ({
    branch,
    frozen: null,
    sealed: [],
    waiting: null,
    error: null,
    ...x,
  });
  assert.equal(stokDefteriStep({ branches: [b("Marina"), b("Tuzla")], left: [], running: null }), undefined, "kesinleşmemiş: adım yok");
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina"), b("Tuzla", { frozen: "2026-11" })], left: [], running: null }), {
    code: "frozen",
    note: "Tuzla: açılış sayımı (Kasım 2026) kesinleşti",
  });
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina", { waiting: "Transfer okunamıyor." }), b("Tuzla", { sealed: ["2026-12"] })], left: [], running: null }), {
    code: "sealed",
    note: "Marina: mühür bekliyor: Transfer okunamıyor. · Tuzla: dönem Aralık 2026 sayımıyla mühürlendi",
  });
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina", { waiting: "Transfer okunamıyor." })], left: [], running: null }), {
    code: "waiting",
    note: "Marina: mühür bekliyor: Transfer okunamıyor.",
  });
  // Süre: başlanamayan şube ve yarıda kalan şube hatadır (ertesi sabah yeniden)
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina", { sealed: ["2026-12"] })], left: ["Tuzla"], running: null }), {
    code: "error",
    error: "Marina: dönem Aralık 2026 sayımıyla mühürlendi · Tuzla: süre yetmedi, yarın denenecek",
  });
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina", { sealed: ["2026-12"] }), b("Tuzla")], left: [], running: "Tuzla" }), {
    code: "error",
    error: "Marina: dönem Aralık 2026 sayımıyla mühürlendi · Tuzla: süre doldu, yarıda kaldı",
  });
  assert.deepEqual(stokDefteriStep({ branches: [b("Marina", { sealed: ["2026-12"] })], left: ["Marina"], running: null }), {
    code: "error",
    error: "Marina: dönem Aralık 2026 sayımıyla mühürlendi, süre yetmedi, yarın sürecek",
  });
  assert.deepEqual(stokDefteriStep({ error: "bağlantı yok" }), { code: "error", error: "bağlantı yok" });
});

test("iş satırı: notlar hatalardan sonra iletide; not yoksa ileti eskisi gibi; ekrandaki sözcükler", () => {
  const ok = { code: "ok" };
  const base = { sync: { code: "today" }, digest: { code: "sent" }, reminders: ok, karaoke: ok, menu: ok, sales: ok };
  assert.equal(dailyOutcome(base).message, null);
  const withNote = dailyOutcome({ ...base, stokDefteri: { code: "sealed", note: "Tuzla: dönem Aralık 2026 sayımıyla mühürlendi" } });
  assert.deepEqual([withNote.status, withNote.steps.stokDefteri, withNote.message], ["ok", "sealed", "Stok defteri: Tuzla: dönem Aralık 2026 sayımıyla mühürlendi"]);
  const mixed = dailyOutcome({ ...base, menu: { code: "error", error: "HTTP 500" }, stokDefteri: { code: "waiting", note: "Marina: mühür bekliyor: x" } });
  assert.deepEqual([mixed.status, mixed.message], ["partial", "Menü eşitlemesi: HTTP 500 · Stok defteri: Marina: mühür bekliyor: x"]);
  assert.deepEqual(stepTexts({ stokDefteri: "sealed" }), ["Stok defteri: dönem mühürlendi"]);
  assert.deepEqual(stepTexts({ stokDefteri: "waiting" }), ["Stok defteri: sayım kesinleşti, mühür bekliyor"]);
  assert.deepEqual(stepTexts({ stokDefteri: "frozen" }), ["Stok defteri: açılış sayımı kesinleşti"]);
  assert.deepEqual(stepTexts({ stokDefteri: "error" }), ["Stok defteri hata"]);
  // Ayarlar › Günlük işler tamam biten işin notunu gösterir
  assert.match(read("src/app/panel/ayarlar/jobs-card.tsx"), /run\?\.message && \(h\.state === "skipped" \|\| h\.state === "ok"\)/);
});

test("kaynak: sabah işi adımı Paraşüt'ten sonra bir kez başlatır; şubeler sırayla, kimlik sırasıyla; bekliyor döngüde yeniden denenmez", () => {
  const route = read("src/app/api/cron/gunluk/route.ts");
  const syncAt = route.indexOf("syncParasutAccounts(");
  const ledgerAt = route.indexOf("runLedgerDailyStep({ deadlineAt: jobStart + LEDGER_START_DEADLINE_MS, run: ledgerRun })");
  assert.ok(syncAt > 0 && ledgerAt > syncAt, "Paraşüt eşitlemesinden sonra");
  assert.ok(ledgerAt < route.indexOf("const extras = async"), "extras()'ın dışında: bir kez başlar");
  assert.match(route, /const ledgerResult = stokDefteriStep\(ledger\);/);
  assert.match(route, /\.\.\.\(ledgerResult \? \{ stokDefteri: ledgerResult \} : \{\}\)/);
  const step = read("src/server/stok-defteri-gunluk.ts");
  assert.match(step, /\.orderBy\(asc\(s\.stockLedgerPeriods\.branchId\)\)/);
  assert.match(step, /sealLedgerPeriod\(branchId, \{ by: AUTO_SEALER, now: now\(\), db \}\)/, "elle değil (manual yok)");
  assert.doesNotMatch(step, /manual/);
  // bekliyor: nedeni yazılır ve döngüden çıkılır (yalnız mühürlenince devam)
  assert.match(step, /if \(res\.status === "bekliyor" && !res\.notFinal\) out\.waiting = res\.reason;\n\s+break;/);
});

test("kaynak: düğme ve not yalnız yöneticinin; eylem requireAdmin; personel dalı mühürden söz etmez (K9, §11.6)", () => {
  const page = read("src/app/panel/sayim/eldeki/page.tsx");
  const staffStart = page.indexOf('if (user.role !== "admin") {');
  const staffEnd = page.indexOf("// Defter şube başına (K8)");
  assert.ok(staffStart > 0 && staffEnd > staffStart);
  const staff = page.slice(staffStart, staffEnd);
  assert.doesNotMatch(staff, /Seal|seal|mühür/i, "personel dalı");
  assert.match(page, /isAdmin\(user\.realRole\) && \(view\.seal \|\| lastSealed\) \? <SealCard/);
  // Tümü'de (birden çok kasa) önce şube sorulur: kart yalnız tek şube seçiliyken
  assert.ok(page.indexOf("<BranchChooser") < page.indexOf("const lastSealed = lastSealedNote(view.periods);"));
  const action = read("src/server/actions/stok-defteri.ts");
  const seal = action.slice(action.indexOf("export async function sealStockLedger"), action.indexOf("// ----------------------------------------------------------------", action.indexOf("export async function sealStockLedger")));
  assert.match(seal, /const me = await requireAdmin\(\);/);
  assert.match(seal, /sealLedgerPeriod\(branchId, \{ by: me\.name, manual: true, periodId \}\)/);
  const button = read("src/app/panel/sayim/eldeki/ledger-actions.tsx");
  assert.match(button, /sealStockLedger\(\{ branchId, periodId \}\)/);
  assert.match(button, /if \(sending\.current\) return;/, "aynı karedeki ikinci tıklama gönderilmez");
  assert.match(button, /disabled=\{issue !== null\}/);
});
