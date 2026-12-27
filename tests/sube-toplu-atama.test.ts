// Açılış öncesi kayıtları ilk şubeye toplu atama (şube ayrımı 1, 2 Aralık 2026; docs/SUBE.md › Açılış öncesi kayıtlar),
// veritabanısız: dayanak (ilk açılan şube, sonradan açılan şubenin açılış günü), tarih kuralları, ekran ve eylemin yeri.
// Veritabanıyla: tests/sube-toplu-atama-db.test.ts. Bütün adlar uydurmadır.
// Çalıştırma: npx tsx --test tests/sube-toplu-atama.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { ayarBolumuMetin } from "../src/app/panel/ayarlar/sayfa-metin";
import {
  BACKFILL_KEY_PREFIX,
  backfillBatchKey,
  backfillReference,
  backfillShortId,
  dayBefore,
  fixedReview,
  fixedStartedBefore,
  investmentDay,
  investmentReview,
  preselected,
  REVIEW_OPENING_MONTH,
  REVIEW_UNDATED,
  REVIEW_UNREADABLE,
  reminderStartDay,
} from "../src/lib/branch-backfill";
import { DEFAULT_BRANCHES, type BranchRow } from "../src/lib/branches";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

const withOpening = (marina: string | null, tuzla: string | null = null): BranchRow[] =>
  DEFAULT_BRANCHES.map((b) => ({ ...b, active: true, openedOn: b.id === "marina" ? marina : b.id === "tuzla" ? tuzla : b.openedOn }));

test("dayanak: ilk açılan şube hedef, sonradan açılanın açılış günü kesim günü", () => {
  const r = backfillReference(withOpening("2026-11-13"));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.first.id, "tuzla");
  assert.equal(r.later.id, "marina");
  assert.equal(r.cutoff, "2026-11-13");
  assert.deepEqual(r.targets.map((b) => b.id), ["tuzla", "marina"], "hedef seçilebilir: etkin fiziksel şubeler, ilk açılan önce");
  // Açılış günü yazılmış iki şube: erken açılan ilk şube
  const both = backfillReference(withOpening("2026-11-13", "2025-03-01"));
  assert.ok(both.ok && both.first.id === "tuzla" && both.cutoff === "2026-11-13");
  const swapped = backfillReference(withOpening("2024-01-05", "2025-03-01"));
  assert.ok(swapped.ok && swapped.first.id === "marina" && swapped.later.id === "tuzla" && swapped.cutoff === "2025-03-01", "ada özel kural yok: tarih belirler");
});

test("dayanak yok: tek şube ya da sonradan açılanın açılış günü yazılı değil (tahmin edilmez)", () => {
  const none = backfillReference(withOpening(null));
  assert.equal(none.ok, false);
  assert.match(!none.ok ? none.reason : "", /açılış günü yazılı değil/);
  const single = backfillReference(withOpening("2026-11-13").map((b) => (b.id === "marina" ? { ...b, active: false } : b)));
  assert.equal(single.ok, false);
  assert.match(!single.ok ? single.reason : "", /Tek şube/);
  // Online kanal fiziksel şube sayılmaz
  const channelOnly = backfillReference(DEFAULT_BRANCHES.map((b) => ({ ...b, active: b.id !== "marina", openedOn: b.kind === "online" ? "2026-11-13" : null })));
  assert.equal(channelOnly.ok, false);
});

test("tarih kuralları: açılış gününden ÖNCE; sabit giderde başladığı ay, yatırımda tarih ya da ay", () => {
  const cutoff = "2026-11-13";
  assert.equal(dayBefore("2026-11-12", cutoff), true);
  assert.equal(dayBefore("2026-11-13", cutoff), false, "açılış günü ve sonrası aday değil");
  // Sabit gider: ayın ilk günü kesimden önceyse; başlangıç ayı boşsa başından beri
  assert.equal(fixedStartedBefore("2026-07", cutoff), true);
  assert.equal(fixedStartedBefore("2026-11", cutoff), true, "açılış ayında başlayan: ayın ilk günü açılıştan önce");
  assert.equal(fixedStartedBefore("2026-12", cutoff), false);
  assert.equal(fixedStartedBefore(null, cutoff), true);
  // Yatırım: tam tarih, ay ya da tarihsiz
  assert.equal(investmentDay("2026-07-15"), "2026-07-15");
  assert.equal(investmentDay("2026-07"), "2026-07-01");
  assert.equal(investmentDay(""), null);
  assert.equal(investmentDay(null), null);
  assert.equal(investmentDay("Temmuz-Eylül"), null);
  // Hatırlatıcı: ilk ödeme günü ile açıldığı günün erkeni
  assert.equal(reminderStartDay("2026-10-25", "2026-10-20"), "2026-10-20");
  assert.equal(reminderStartDay("2026-10-05", "2026-10-20"), "2026-10-05");
});

test("belirsiz kayıtlar listelenir ama işaretsiz gelir: açılış ayında başlayan, tarihsiz, tarihi okunamayan", () => {
  const cutoff = "2026-11-13";
  // Sabit gider: açılış ayında başlayanın gerçek günü bilinmez (açılıştan sonra girilmiş olabilir); önceki ay işaretli
  assert.equal(fixedReview("2026-11", cutoff), REVIEW_OPENING_MONTH);
  assert.equal(fixedReview("2026-10", cutoff), null);
  assert.equal(fixedReview("2026-07", cutoff), null);
  assert.equal(fixedReview(null, cutoff), null, "başından beri: açılıştan önce de vardı");
  // Yatırım: tam tarih işaretli; yalnız ay açılış ayıysa, tarihsiz ya da serbest metinse (\"Aralık 2026\") işaretsiz
  assert.equal(investmentReview("2026-10-01", cutoff), null);
  assert.equal(investmentReview("2026-07", cutoff), null);
  assert.equal(investmentReview("2026-11", cutoff), REVIEW_OPENING_MONTH);
  assert.equal(investmentReview(null, cutoff), REVIEW_UNDATED);
  assert.equal(investmentReview("  ", cutoff), REVIEW_UNDATED);
  assert.equal(investmentReview("Aralık 2026", cutoff), REVIEW_UNREADABLE);
  // Ekranda işaretli gelen: atlanmayan ve incelemesi gerekmeyen
  assert.equal(preselected({ skip: null, review: null }), true);
  assert.equal(preselected({ skip: null, review: REVIEW_UNDATED }), false);
  assert.equal(preselected({ skip: "Eylül 2026 dönemi kapalı", review: null }), false);
});

test("toplu kimlik: durum anahtarı ve işlem geçmişinde kısa hâli", () => {
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
  assert.equal(backfillBatchKey(id), `${BACKFILL_KEY_PREFIX}${id}`);
  assert.equal(backfillShortId(id), "0f8fad5b");
});

test("ad gömülmez: dayanak ve araç şube adına bakmaz (dışarıya satılan işletmede de çalışır)", () => {
  for (const f of ["src/lib/branch-backfill.ts", "src/server/branch-backfill.ts", "src/server/actions/branch-backfill.ts", "src/app/panel/ayarlar/backfill-client.tsx", "src/app/panel/ayarlar/backfill-card.tsx"]) {
    const src = read(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(src, /["'`](tuzla|marina)["'`]/i, f);
    assert.doesNotMatch(src, /DEFAULT_BRANCH_ID|L'Affogato|laffogato/i, f);
  }
});

test("yetki: üç eylem de yalnız yönetici; ekran Ayarlar'da, bölüm gezinmesinde", () => {
  const actions = read("src/server/actions/branch-backfill.ts");
  for (const name of ["previewBranchBackfill", "applyBranchBackfill", "undoBranchBackfill"]) {
    const body = actions.slice(actions.indexOf(`export async function ${name}`));
    const head = body.slice(0, body.indexOf("});") + 3);
    assert.match(head, /requireAdmin\((?:"\w+")?\)/, name);
  }
  assert.match(read("src/app/panel/ayarlar/page.tsx"), /<BranchSettingsLinkCard dil=\{dil\} \/>\s+<BackfillCard dil=\{dil\} \/>/);
  assert.match(read("src/app/panel/ayarlar/sections.ts"), /\{ id: "acilis-oncesi", icon: ArrowRightLeft \}/);
  assert.equal(ayarBolumuMetin.tr["acilis-oncesi"], "Açılış öncesi kayıtlar");
  // Ekran: her satırda işaret kutusu, hepsi seçili gelir, kapalı dönem harcaması kutusuz; onaylı uygula; Geri al
  const ui = read("src/app/panel/ayarlar/backfill-client.tsx");
  assert.match(ui, /initial\.items\.filter\(preselected\)\.map\(keyOf\)/);
  assert.equal((ui.match(/items\.filter\(preselected\)\.map\(keyOf\)/g) ?? []).length, 3, "ilk durum, yeniden yükleme ve atama sonrası aynı kural");
  assert.match(ui, /type="checkbox"/);
  assert.match(ui, /disabled=\{Boolean\(i\.skip\) \|\| pending\}/);
  assert.match(ui, /undoBranchBackfill\(batchId\)/);
  assert.match(ui, /<ConfirmDialog/);
});

test("kapsam: yalnız şubesiz satırlar, kasadan çıkanlar hariç; fatura bu araçta yok; kapalı dönem harcaması atlanır", () => {
  const server = read("src/server/branch-backfill.ts");
  assert.match(server, /isNull\(s\.fixedExpenses\.branchId\)/);
  assert.match(server, /isNull\(s\.investments\.branchId\)/);
  assert.match(server, /and\(isNull\(s\.expenseEntries\.branchId\), isNull\(s\.expenseEntries\.cashOutId\)\)/);
  assert.match(server, /isNull\(s\.reminders\.branchId\)/);
  assert.doesNotMatch(server, /s\.invoices/);
  assert.match(server, /lockRefusal\(\[accountDate\(e, closed\)\], closed\)/);
  // Yazım: şubesi hâlâ boş olan satır (yarış), hedef şubeye
  assert.match(server, /expect === null \? isNull\(t\.branchId\) : eq\(t\.branchId, expect\)/);
  assert.match(server, /for \(const i of written\) \{\s+await tx\.insert\(s\.activityLog\)/, "her kayıt işlem geçmişine");
});
