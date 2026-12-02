// MK4-b1 (docs/planlar/modpos-veri-aktarimi.md §5.1): panelde kullanıcıya görünen hiçbir metinde eski kasa programının adı
// geçmez; kasa "Eski kasa" diye görünür. Kaynağı tarar: `src` altında yorum dışı satırda "ModPOS" sözcüğü yoktur. Tek
// istisna fotoğraf okuma modelinin istemleridir (src/lib/photo-read/prompts.ts): orada kâğıdın BASILI adı modele tanıtılır,
// kullanıcıya görünmez ve kasa adı değil kâğıt tanıma sözlüğüdür.
//
// Aynı dosya uyumluluğu da sabitler: kasa adı değişmezi yalnız gösterim etiketidir; kasaya giden uç, `kaynak` değerleri,
// sıra kuralları, işaret kuralı, `branches.pos_source` değeri ve rota yolu değişmez.
// Çalıştırma: npx tsx --test tests/modpos-gorunmez.test.ts

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { ESKI_KASA, kasaHal, kasaIc } from "../src/lib/asilpos/kasa-adi";
import { monthKasa, periodKasa, tillScope } from "../src/lib/asilpos/kasa";
import { MODPOS_KASA_SIRASI, MODPOS_UC_SIRASI } from "../src/lib/asilpos/modpos-gunler";
import { MODPOS_ISARET_KURALI } from "../src/lib/asilpos/modpos-isaret";
import { kasaName, monthSource } from "../src/lib/asilpos/switch";
import { BRANCH_POS_SOURCES } from "../src/lib/branches";

const root = join(__dirname, "..");
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "src"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter((f) => /\.(ts|tsx)$/.test(f));

/** Yorum dışı satırlar: blok yorumlar ve tam satır `//` yorumları atılır (yorumlar b4'te temizlenir) */
function code(file: string): { n: number; text: string }[] {
  const src = readFileSync(join(root, file), "utf8");
  const noBlocks = src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ""));
  return noBlocks
    .split("\n")
    .map((text, i) => ({ n: i + 1, text }))
    .filter((l) => !/^\s*\/\//.test(l.text));
}

/** Yorumsuz kaynak metni (blok ve tam satır yorumları atılır) */
const yorumsuz = (file: string) =>
  readFileSync(join(root, file), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

/** Açık liste: kâğıdın basılı adını modele tanıtan istemler (kullanıcıya görünmez) */
const IZINLI = ["src/lib/photo-read/prompts.ts"];

test("kaynak: src altında yorum dışı satırda 'ModPOS' sözcüğü yok (tek istisna fotoğraf okuma istemleri)", () => {
  assert.ok(files.length > 500, `${files.length} dosya taranıyor`);
  const bulunan: string[] = [];
  for (const f of files) {
    if (IZINLI.includes(f)) continue;
    for (const l of code(f)) if (l.text.includes("ModPOS")) bulunan.push(`${f}:${l.n}: ${l.text.trim().slice(0, 120)}`);
  }
  assert.deepEqual(bulunan, [], `görünen metinde eski programın adı kalmamalı:\n${bulunan.join("\n")}`);
});

test("istisna listesi tek dosya ve gerçekten gerekli (liste eskimesin)", () => {
  assert.deepEqual(IZINLI, ["src/lib/photo-read/prompts.ts"]);
  const prompts = code(IZINLI[0]).filter((l) => l.text.includes("ModPOS"));
  assert.ok(prompts.length >= 4, `istemlerde kâğıdın basılı adı geçer (${prompts.length} satır)`);
});

test("bilgi tabanı (docs/*.md'den üretilen) ve üretilmiş dosya da temiz", () => {
  const data = code("src/lib/assistant/knowledge-data.ts").filter((l) => l.text.includes("ModPOS"));
  assert.deepEqual(data, []);
});

test("kasa adı değişmezi: 'Eski kasa' tek yerde (kasa-adi.ts); gösterim etiketi, saklanan ve gönderilen değer değil", () => {
  assert.equal(ESKI_KASA, "Eski kasa");
  assert.equal(kasaName("2026-11-09", "2026-11-10"), ESKI_KASA);
  assert.equal(kasaName("2026-11-10", "2026-11-10"), "AsilPOS");
  assert.deepEqual(tillScope("2026-11-09", null), { kasa: ESKI_KASA, asilpos: false, switchDay: null });
  assert.deepEqual(periodKasa([], null), { short: ESKI_KASA, both: ESKI_KASA });
  const eski = monthKasa("2026-09", null);
  assert.deepEqual([eski.source, eski.short, eski.both, eski.long, eski.report], ["modpos", "Eski kasa", "Eski kasa", "Eski kasa", "Eski kasa raporu"]);
  // Hâl ekleri
  assert.equal(kasaHal(ESKI_KASA, "ta"), "eski kasada");
  assert.equal(kasaHal(ESKI_KASA, "tan"), "eski kasadan");
  assert.equal(kasaHal(ESKI_KASA, "taki"), "eski kasadaki");
  assert.equal(kasaHal(ESKI_KASA, "un", true), "Eski kasanın");
  assert.equal(kasaHal("AsilPOS", "ta"), "AsilPOS'ta");
  assert.equal(kasaHal("AsilPOS", "un"), "AsilPOS'un");
  assert.equal(kasaIc(ESKI_KASA), "eski kasa");
  assert.equal(kasaIc("AsilPOS"), "AsilPOS");
  // Kasaya, siteye ve veritabanına giden hiçbir dosya kasa adı değişmezini içe aktarmaz
  for (const f of [
    "src/lib/asilpos/modpos-gunler.ts",
    "src/server/asilpos/modpos-gunler.ts",
    "src/lib/asilpos/modpos-isaret.ts",
    "src/server/asilpos/modpos-isaret.ts",
    "src/app/api/panel/pos/modpos-gunler/route.ts",
    "src/server/db/schema.ts",
  ]) {
    assert.doesNotMatch(readFileSync(join(root, f), "utf8"), /kasa-adi|\/asilpos\/kasa"|\bESKI_KASA\b/, f);
  }
});

test("uyumluluk: kasaya giden uç, kaynak değerleri, sıra kuralları, işaret kuralı, pos_source ve iç kaynak değerleri değişmedi", () => {
  assert.deepEqual([...MODPOS_UC_SIRASI], ["ice_aktarim", "kasa_raporu", "foy"]);
  assert.deepEqual([...MODPOS_KASA_SIRASI], ["kasa_raporu", "foy", "ice_aktarim"]);
  assert.equal(MODPOS_ISARET_KURALI, 2);
  assert.deepEqual([...BRANCH_POS_SOURCES], ["modpos", "asilpos", "yok"]);
  assert.equal(monthSource("2026-09", null), "modpos");
  assert.equal(monthSource("2026-11", "2026-11-10"), "gecis");
  assert.equal(monthSource("2026-12", "2026-11-10"), "asilpos");
  // Rota yolu ve günlük satırı
  assert.ok(existsSync(join(root, "src/app/api/panel/pos/modpos-gunler/route.ts")));
  const isaret = readFileSync(join(root, "src/lib/asilpos/modpos-isaret.ts"), "utf8");
  assert.match(isaret, /\[asilpos modpos\] anahtar=/);
  assert.match(isaret, /kaynak=/);
  // Sitenin menü sözleşmesindeki alan adı ve fotoğraf türleri (saklanan belge kayıtları)
  assert.match(readFileSync(join(root, "src/lib/site-menu/rename.ts"), "utf8"), /modpos: "/);
  const kinds = readFileSync(join(root, "src/lib/photo-read/common.ts"), "utf8");
  assert.match(kinds, /software_z: "Eski kasa Z raporu"/);
  assert.match(readFileSync(join(root, "src/lib/asilpos/modpos-gunler.ts"), "utf8"), /"kasa_raporu" \| "foy" \| "ice_aktarim"/);
});

test("MK4-b1 kalkanları: Kasa gün görünümünün Karşılaştırma bölümü ve 'farklı' rozeti, föy uyarı kartları, ham XML, ModPOS dönemini çek yönlendirmesi", () => {
  assert.ok(!existsSync(join(root, "src/app/panel/kasa/modpos-diffs.tsx")), "farklı yazılan alanlar kutusu kalktı");
  const sheet = yorumsuz("src/app/panel/kasa/modpos-sheet.tsx");
  for (const yok of ["ModposCompareCard", "GitCompareArrows", "RawSheet", "modposWarningTexts", "modposExtraLines", "Karşılaştırma", "belgede olmayan"]) {
    assert.ok(!sheet.includes(yok), `modpos-sheet.tsx: ${yok} kalmamalı`);
  }
  assert.match(sheet, /title="Eski kasa kaydı"/);
  const history = yorumsuz("src/app/panel/kasa/cash-history.tsx");
  assert.doesNotMatch(history, /modposDiffs|Eski kasa kaydından farklı|kaydından farklı<\/Badge>/);
  assert.ok(!/modposDiffs/.test(readFileSync(join(root, "src/lib/cash-attention.ts"), "utf8")));
  assert.ok(!/modposDiffs/.test(readFileSync(join(root, "src/lib/cash-report-checks.ts"), "utf8")));
  assert.ok(!/modposDiffs/.test(readFileSync(join(root, "src/app/panel/kasa/report-sheet.tsx"), "utf8")));
  const ladmin = yorumsuz("src/app/panel/kasa/ladmin-report.tsx");
  assert.match(ladmin, /title="Panelde yazılan rapor"/);
  assert.doesNotMatch(ladmin, /title="ladmin"|ladmin&apos;de|aria-label="ladmin/);
  assert.doesNotMatch(yorumsuz("src/app/panel/ayarlar/modpos-gecmis-client.tsx"), /dönemini çek/);
});

test("kasa adına elle kesme işaretiyle hâl eki getirilmez: 'Eski kasa'ta' bozuk Türkçesi kasaHal ile önlenir", () => {
  // Kasa adı AsilPOS iken kesme işareti doğru, "Eski kasa" iken yanlıştır: ek her yerde kasaHal'den gelir
  const bulunan: string[] = [];
  for (const f of files) {
    if (f === "src/lib/asilpos/kasa-adi.ts") continue;
    for (const l of code(f)) if (/\$\{[^}]*\b(short|both|kasa|Kasa)\}'/.test(l.text)) bulunan.push(`${f}:${l.n}: ${l.text.trim().slice(0, 120)}`);
  }
  assert.deepEqual(bulunan, [], `kasa adına kesme işaretiyle ek getirilmez, kasaHal kullanılır:\n${bulunan.join("\n")}`);
  // Gelir-gider'in KAFE ONLİNE ipucu üç kasa durumunda da düzgün Türkçe
  const engine = yorumsuz("src/lib/calc/engine.ts");
  assert.match(engine, /kasaHal\(yk\.short, "ta"\)/);
  assert.equal(periodKasa(["2026-09"], null).short === "Kasa" ? "kasada" : kasaHal(periodKasa(["2026-09"], null).short, "ta"), "eski kasada");
  assert.equal(kasaHal(periodKasa(["2026-12"], "2026-11-10").short, "ta"), "AsilPOS'ta");
  assert.equal(periodKasa(["2026-11"], "2026-11-10").short, "Kasa");
});
