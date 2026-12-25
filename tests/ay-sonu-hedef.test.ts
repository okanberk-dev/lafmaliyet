// Ay sonu tahmininin hedef kârı ve uyarıları (docs/planlar/ay-sonu-tahmini.md §9, §11; L3 PR-3 ve PR-4): hedefin saf
// kuralları (kayıtlı değerin okunması, kapsam başına yazma ve kaldırma, işlem geçmişinin metni), eylemin ve zilin kaynak
// denetimi, haftalık özetin "ay sonu tahmini" kaynağı. Veritabanlı ve sayfalı denetim tests/ay-sonu-db.test.ts'te.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  hedefOku,
  parseProfitTargets,
  PROFIT_TARGET_KEY,
  PROFIT_TARGET_MAX,
  profitTargetLog,
  profitTargetOf,
  profitTargetScopeName,
  withProfitTarget,
} from "../src/lib/ay-sonu-hedef";
import { ALL_BRANCHES } from "../src/lib/branches";
import { aySonuBellId } from "../src/lib/calc/ay-sonu-text";
import { DEFAULT_SETTINGS, settingsFromRows } from "../src/lib/constants";
import { tl } from "../src/lib/format";
import { selectItems, VALUED_ORDER, type WeeklyItem, type WeeklySource } from "../src/lib/weekly/core";
import { SOURCE_LABELS } from "../src/lib/weekly/text";
import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const plain = (s: string) => s.replace(/[  ]/g, " ");

test("hedef: kayıtlı değer kapsam → tutar; bozuk kapsam ötekini düşürmez, bozuk değer hedefsiz", () => {
  assert.deepEqual(parseProfitTargets({ [ALL_BRANCHES]: 60_000, tuzla: 40_000 }), { [ALL_BRANCHES]: 60_000, tuzla: 40_000 });
  assert.deepEqual(parseProfitTargets({ tuzla: 40_000, marina: "çok", eksi: -5, sifir: 0, buyuk: PROFIT_TARGET_MAX + 1 }), { tuzla: 40_000 });
  for (const bad of [null, undefined, 5, "60000", [], [60_000]]) assert.deepEqual(parseProfitTargets(bad), {}, String(bad));
  assert.equal(profitTargetOf({ tuzla: 40_000 }, "tuzla"), 40_000);
  assert.equal(profitTargetOf({ tuzla: 40_000 }, "marina"), null, "Marina'nın kendi hedefi yok: Tuzla'nınki geçmez");
  assert.equal(profitTargetOf({ tuzla: 40_000 }, ALL_BRANCHES), null, "Tümü'nün hedefi şubelerin toplamı değil");
});

test("hedef: yazma ve kaldırma yalnız o kapsamı değiştirir", () => {
  const v = withProfitTarget(null, "tuzla", 40_000);
  assert.deepEqual(v, { tuzla: 40_000 });
  const w = withProfitTarget(v, ALL_BRANCHES, 60_000);
  assert.deepEqual(w, { tuzla: 40_000, [ALL_BRANCHES]: 60_000 });
  assert.deepEqual(withProfitTarget(w, "tuzla", 45_000), { tuzla: 45_000, [ALL_BRANCHES]: 60_000 });
  assert.deepEqual(withProfitTarget(w, "tuzla", null), { [ALL_BRANCHES]: 60_000 });
  assert.deepEqual(withProfitTarget({ tuzla: 1, bozuk: "x" }, "tuzla", null), {}, "bozuk kapsam yazarken temizlenir");
  assert.deepEqual(w, { tuzla: 40_000, [ALL_BRANCHES]: 60_000 }, "girdi değişmez");
});

test("hedef kutusu: Türkçede her zamanki okuma; İngilizcede tutar kuralı, noktadan sonra üç hane sorulur, kaydedilmez", () => {
  for (const [yazi, sayi] of [["50.000", 50_000], ["50000", 50_000], ["1.250,5", 1250.5], ["50,000", 50], ["çok", null]] as const) {
    assert.equal(hedefOku(yazi), sayi, yazi);
    assert.equal(hedefOku(yazi, "tr"), sayi, yazi);
  }
  for (const [yazi, sayi] of [["50000", 50_000], ["1250.5", 1250.5], ["50,000", 50_000], ["1,250.50", 1250.5], ["1,250,000", 1_250_000], ["many", null]] as const) assert.equal(hedefOku(yazi, "en"), sayi, yazi);
  for (const yazi of ["50.000", "1.250,50", "1,5"]) assert.deepEqual(hedefOku(yazi, "en"), { hata: "belirsiz" }, yazi);
  // Düğme dili bağlamdan okur; Gelir-gider'de yalnız ay sonu kartı kişinin dilinde, kendi kökünde
  assert.match(read("src/app/panel/ay-sonu-hedef.tsx"), /const dil = useDil\(\);/);
  for (const p of ["src/app/panel/page.tsx", "src/app/panel/gelir-gider/page.tsx"]) assert.match(read(p), /<AySonuCard [^\n]* dil=\{dil\} \/>/, p);
  assert.match(read("src/app/panel/gelir-gider/page.tsx"), /<DilKoku dil=\{dil\}>\s*\{\s*[^\n]*\n\s*<AySonuCard/);
});

test("hedef: kapsamın adı ve işlem geçmişinin metni", () => {
  const branches = [{ id: "tuzla", name: "Tuzla" }, { id: "marina", name: "Marina" }];
  assert.equal(profitTargetScopeName(ALL_BRANCHES, branches), "Tümü");
  assert.equal(profitTargetScopeName("marina", branches), "Marina");
  assert.equal(plain(profitTargetLog("Tümü", 50_000, 60_000)), plain(`Tümü: ${tl(50_000)} → ${tl(60_000)}`));
  assert.equal(plain(profitTargetLog("Marina", 40_000, null)), plain(`Marina: ${tl(40_000)} → yok`));
  assert.equal(plain(profitTargetLog("Tuzla", null, 1_000)), plain(`Tuzla: yok → ${tl(1_000)}`));
});

test("hedef: genel ayar yükleyicisi anahtarı tanımaz; Ayarlar'ın kaydı ona dokunmaz (göç yok)", () => {
  assert.ok(!(PROFIT_TARGET_KEY in DEFAULT_SETTINGS));
  const s = settingsFromRows([{ key: PROFIT_TARGET_KEY, value: { [ALL_BRANCHES]: 60_000 } }] as never);
  assert.ok(!(PROFIT_TARGET_KEY in s));
  const settingsAction = read("src/server/actions/settings.ts");
  assert.doesNotMatch(settingsAction, /aySonuHedef|PROFIT_TARGET_KEY/);
});

test("hedef eylemi: yalnız yönetici, kapsam şube kütüğüyle doğrulanır, işlem geçmişine satır", () => {
  const src = read("src/server/actions/ay-sonu.ts");
  const body = src.slice(src.indexOf("export async function saveProfitTarget"));
  assert.match(body, /const me = await requireAdmin\((?:"\w+")?\);/);
  assert.match(body, /scope !== ALL_BRANCHES && !branches\.some\(\(b\) => b\.id === scope && b\.kind === "fiziksel"\)/);
  assert.match(body, /logActivity\(me, "Hedef kâr", profitTargetLog\(/);
  assert.match(body, /db\.transaction\(/);
  // Eşzamanlı iki kayıt birbirini ezmesin: anahtar başına işlem kilidi
  assert.match(body, /pg_advisory_xact_lock\(hashtext\(\$\{PROFIT_TARGET_KEY\}\)\)/);
  // Kart: hedef düğmesi sayfadan gelir; Genel bakış yalnız yöneticinin, Gelir-gider'de yalnız yöneticiye
  assert.match(read("src/app/panel/gelir-gider/page.tsx"), /hedefYazar = viewer\.role === "admin" && [^\n]*\n[^]*?actions=\{hedefYazar \? <ProfitTargetButton/);
  assert.match(read("src/app/panel/page.tsx"), /actions=\{ortak \|\| model\.ds\.branchView \? <ProfitTargetButton \{\.\.\.aySonuScopeOf\(model\)\}/);
  // Pencerenin metinleri (§9)
  const dialog = turkceKaynak("src/app/panel/ay-sonu-hedef.tsx");
  for (const t of ["Aylık hedef kâr", "Hedef kâr (KDV hariç)", "Ör. 50.000", "Hedefi kaldır", "Vazgeç", "Kaydet", "Hedef kâr kaydedildi", "Hedef kaldırıldı"]) assert.ok(dialog.includes(t), t);
});

test("zil kimliği: Tümü'nünki eskisi gibi, şube seçiliyken şube de kimlikte (biri okununca öbürü okunmuş görünmez)", () => {
  assert.equal(aySonuBellId("2026-11", 1), "uyari-aysonu-2026-11-1");
  assert.equal(aySonuBellId("2026-11", 1, "tuzla"), "uyari-aysonu-tuzla-2026-11-1");
  assert.notEqual(aySonuBellId("2026-11", 1, "tuzla"), aySonuBellId("2026-11", 1, "marina"));
  assert.match(read("src/lib/calc/ay-sonu-text.ts"), /id: aySonuBellId\(a\.month, al\.step, a\.scope\.kind === "sube" \? a\.scope\.id : undefined\)/);
});

test("zil: ay sonu tahmininin satırı yöneticinin uyarılarında, aynı modelden; hesaplanamazsa öbür uyarılar yine gelir", () => {
  const src = read("src/server/actions/notifications.ts");
  const body = src.slice(src.indexOf("async function modelNotifications"), src.indexOf("async function staffDocNotifications"));
  assert.match(body, /const a = aySonuOf\(model, \{ today: businessDate\(new Date\(\)\), target: null \}\);/);
  assert.match(body, /const bell = a \? aySonuBell\(a, dil\) : null;\s+if \(bell\) warnings\.unshift\(bell\);/);
  assert.match(body, /catch \(e\) \{\s+console\.error\("\[ay-sonu\] zil", e\);/);
});

test("haftalık özet: 'ay sonu tahmini' kaynağı, nakitten sonra; toplayıcı Tümü'nün modeliyle", () => {
  assert.equal(SOURCE_LABELS["ay-sonu"], "ay sonu tahmini");
  assert.deepEqual(VALUED_ORDER.slice(0, 2), ["nakit", "ay-sonu"]);
  const collect = read("src/server/weekly/collect.ts");
  assert.match(collect, /export const COLLECTORS: Collector\[\] = \[zam, nakit, aySonu, /);
  const body = collect.slice(collect.indexOf("const aySonu: Collector"), collect.indexOf("const kasa: Collector"));
  assert.match(body, /source: "ay-sonu"/);
  assert.match(body, /aySonuOf\(await ctx\.model\(\), \{ today: ctx\.today, target: null \}\)/);
  assert.match(body, /aySonuWeekly\(a, ctx\.dil\)/);
  // Seçim: lira değerli madde; eşit tutarda nakitten sonra, zamdan önce
  const item = (source: WeeklySource, tlv: number): WeeklyItem => ({ key: `${source}:x`, source, title: source, detail: null, tl: tlv, href: "/panel", action: "Bak" });
  const none = { sentToday: new Set<string>(), seenBefore: new Set<string>(), lastWeek: new Set<string>() };
  assert.deepEqual(
    selectItems([item("zam", 5_000), item("ay-sonu", 5_000), item("nakit", 5_000)], none).map((i) => i.source),
    ["nakit", "ay-sonu", "zam"],
  );
  // Lira değerli: geçen hafta da gittiyse yine gelir (zarar sürdükçe her hafta)
  assert.equal(selectItems([item("ay-sonu", 18_000)], { ...none, lastWeek: new Set(["ay-sonu:x"]) }).length, 1);
});
