// "Bu şubenin ModPOS'u var mı?" kuralının tek yeri ve onu okuyan yerler (src/lib/modpos/kapsam.ts; docs/MODPOS-API.md ›
// Hangi şubede görünür). Sahibin sözü (28 Kasım 2026): "Marina için ModPOS artık yok, tamamen AsilPOS'a geçtik"; Tuzla
// ModPOS'ta kalır ve çekimi aynen sürer. Saf: veritabanı ve ağ yok.
// Çalıştırma: npx tsx --test tests/modpos-kapsam.test.ts

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { createElement, Fragment, type ReactNode } from "react";

import { textOf } from "../src/app/panel/yardim/faq-build";
import { forKasa, KASA_HELP_UNKNOWN, ModposNames, ModposOnly } from "../src/app/panel/yardim/kasa-metni";
import { STAFF_FAQ_GROUPS, STAFF_ROUTINE, staffPathText } from "../src/app/panel/yardim/personel/content";
import { guidesFor, OP_GUIDES, searchGuides } from "../src/lib/assistant/guides";
import { ALL_BRANCHES, type BranchRow } from "../src/lib/branches";
import { hasModpos, hasModposDaysFrom, isModposDay, modposBranches, modposForText, modposInScope, modposNames, namesText } from "../src/lib/modpos/kapsam";
import { modposBranchIds } from "../src/lib/modpos/sube";
import { modposMismatches } from "../src/lib/modpos/zil";
import { modposCardView } from "../src/lib/pos-cards";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const b = (id: string, name: string, o: Partial<BranchRow> = {}): BranchRow => ({ id, name, kind: "fiziksel", posSource: "modpos", active: true, openedOn: null, sortOrder: 0, ...o });

// Canlıdaki durum (28 Kasım 2026): Tuzla ModPOS'ta, Marina AsilPOS'ta (geçiş günü 22 Kasım), laffogato.net online kanal
const TUZLA = b("tuzla", "Tuzla", { sortOrder: 1 });
const MARINA = b("marina", "Marina", { posSource: "asilpos", sortOrder: 2 });
const ONLINE = b("online", "laffogato.net", { kind: "online", posSource: "yok", sortOrder: 3 });
const LIVE = [TUZLA, MARINA, ONLINE];
/** Hiçbir şube ModPOS'ta değil (Tuzla da AsilPOS'a geçtiğinde) */
const NONE = [{ ...TUZLA, posSource: "asilpos" as const }, MARINA, ONLINE];
const SWITCH = { marina: "2026-11-22" };

test("şube düzeyi: ModPOS'lu şube Tuzla; AsilPOS'lu Marina, online kanal, kapalı şube ModPOS'suz", () => {
  assert.equal(hasModpos(TUZLA), true);
  assert.equal(hasModpos(MARINA), false);
  assert.equal(hasModpos(ONLINE), false);
  assert.equal(hasModpos({ ...TUZLA, active: false }), false, "kapalı şube");
  assert.equal(hasModpos(null), false);
  assert.equal(hasModpos(undefined), false);
  assert.deepEqual(modposNames(LIVE), ["Tuzla"]);
  assert.deepEqual(modposNames(NONE), []);
  // Kütüğün sırası (sıra, sonra ad), veriden; ad sabit yazılmaz
  const kadikoy = b("kadikoy", "Kadıköy", { sortOrder: 0 });
  assert.deepEqual(modposBranches([TUZLA, MARINA, kadikoy]).map((x) => x.id), ["kadikoy", "tuzla"]);
  assert.deepEqual(modposNames([TUZLA, MARINA, kadikoy]), ["Kadıköy", "Tuzla"]);
  // Sabah işinin listesi aynı kuraldan (sube.ts modposBranchIds kendi başına dallanmaz)
  assert.deepEqual(modposBranchIds(LIVE), ["tuzla"]);
  assert.deepEqual(modposBranchIds(NONE), []);
  assert.match(read("src/lib/modpos/sube.ts"), /return branches\.filter\(hasModpos\)\.map\(\(b\) => b\.id\);/);
});

test("firma geneli metin: 'Tuzla için'; hiçbir şube ModPOS'ta değilse yok", () => {
  assert.equal(modposForText(["Tuzla"]), "Tuzla için");
  assert.equal(modposForText(["Kadıköy", "Tuzla"]), "Kadıköy ve Tuzla için");
  assert.equal(namesText(["A", "B", "C"]), "A, B ve C");
  assert.equal(modposForText([]), null);
  // Kapsam: "Tümü"de herhangi bir şube, tek şubede o şube
  assert.equal(modposInScope(LIVE, ALL_BRANCHES), true);
  assert.equal(modposInScope(LIVE, "tuzla"), true);
  assert.equal(modposInScope(LIVE, "marina"), false);
  assert.equal(modposInScope(LIVE, "online"), false);
  assert.equal(modposInScope(NONE, ALL_BRANCHES), false);
});

test("gün düzeyi: Marina'nın geçiş gününden önceki günleri ModPOS günü (geçmiş veri kalır), sonrası değil; Tuzla'nın her günü", () => {
  assert.equal(isModposDay(SWITCH, "marina", "2026-11-21"), true, "geçişten önce");
  assert.equal(isModposDay(SWITCH, "marina", "2026-11-22"), false, "geçiş günü");
  assert.equal(isModposDay(SWITCH, "marina", "2026-12-05"), false, "sonrası");
  assert.equal(isModposDay(SWITCH, "tuzla", "2026-12-05"), true);
  assert.equal(isModposDay(SWITCH, null, "2026-12-05"), true, "şubesiz eski kayıt Tuzla'nın");
  // Geçiş günü girilmemiş AsilPOS kasası eski kurala göre ModPOS sayılır (AsilPOS'tan gelenler deneme)
  assert.equal(isModposDay({ marina: null }, "marina", "2026-12-05"), true);
  // Dönemin ModPOS günü var mı (Kayıp önleme'nin "ModPOS iptal göndermez" notu)
  assert.equal(hasModposDaysFrom([MARINA], SWITCH, "2026-11-01"), true, "Kasım: 1–21 ModPOS");
  assert.equal(hasModposDaysFrom([MARINA], SWITCH, "2026-12-01"), false, "Aralık: yalnız AsilPOS");
  assert.equal(hasModposDaysFrom([TUZLA, MARINA], SWITCH, "2026-12-01"), true, "Tuzla hep");
  assert.equal(hasModposDaysFrom([ONLINE], {}, "2026-12-01"), false, "online kanalın kasası yok");
  assert.match(read("src/server/data/kayip-onleme.ts"), /modpos: hasModposDaysFrom\(branches, switchDay, from\),/);
  assert.match(read("src/app/panel/raporlar/kayip/page.tsx"), /\{data\.modpos \? " ModPOS \(föy ve kasa raporu\) iptal göndermez\." : ""\}/);
});

test("zil ve sabah e-postası: Marina'nın raporu geçiş gününden sonra föyle karşılaştırılmaz, öncesi karşılaştırılır (tek kural)", () => {
  const z = { durum: "KAPALI" } as const;
  const sheet = (branchId: string, day: string) => ({ day, branchId, revision: 1, foy: { kasalar: [{ ...z }] } }) as never;
  const rep = (branchId: string, date: string) => ({ date, branchId, zTotal: 1, cash: 1 }) as never;
  // Föyün Z'si boşsa satır yok: kural yalnız gün süzgecinde sınanır (kapsamın dışındaki gün föye hiç bakılmadan atlanır)
  const out = modposMismatches([rep("marina", "2026-11-25")], [sheet("marina", "2026-11-25")], SWITCH);
  assert.deepEqual(out, []);
  assert.match(read("src/lib/modpos/zil.ts"), /if \(!isModposDay\(switchDays, report\.branchId, report\.date\)\) continue;/);
});

test("ekran: Ayarlar › ModPOS API Tuzla'da bölümüyle, Marina'da 'Bu şubede kullanılmıyor' (Tuzla'yı adıyla söyler); hiçbir şube ModPOS'ta değilse kart ve gezinme satırı yok", () => {
  assert.deepEqual(modposCardView("tuzla", LIVE), { kind: "show", ids: ["tuzla"], named: false });
  assert.deepEqual(modposCardView("marina", LIVE), { kind: "elsewhere", users: [{ id: "tuzla", name: "Tuzla" }] });
  assert.deepEqual(modposCardView(ALL_BRANCHES, LIVE), { kind: "show", ids: ["tuzla"], named: true });
  // Hiçbir açık şube ModPOS'ta değil: Tuzla'ya geri düşülmez, kart hiç yok (her seçimde)
  for (const scope of [ALL_BRANCHES, "tuzla", "marina", "online"]) assert.deepEqual(modposCardView(scope, NONE), { kind: "none" }, scope);
  assert.deepEqual(modposCardView("tuzla", [{ ...TUZLA, active: false }, MARINA]), { kind: "none" }, "ModPOS'lu şube kapalı");
  // Kütük okunamadıysa (boş liste) eski kural: Tuzla'nın bölümü
  assert.deepEqual(modposCardView(ALL_BRANCHES, []), { kind: "show", ids: ["tuzla"], named: false });
  const card = read("src/app/panel/ayarlar/modpos-card.tsx");
  assert.match(card, /if \(view\.kind === "none"\) return null;/);
  assert.match(card, /const forText = modposForText\(modposNames\(branches\)\);/);
  assert.match(card, /ModPOS API&apos;den \{forText \? `\$\{forText\} ` : ""\}kasa verisi her sabah/);
  const page = read("src/app/panel/ayarlar/page.tsx");
  assert.match(page, /<SettingsNav hide=\{modposCardView\(scope, branches\)\.kind === "none" \? \["modpos"\] : \[\]\} \/>/);
  const nav = read("src/app/panel/ayarlar/section-nav.tsx");
  assert.match(nav, /const sections = SETTINGS_SECTIONS\.filter\(\(s\) => !hide\.includes\(s\.id\)\);/);
  assert.doesNotMatch(nav, /(options|items)=\{SETTINGS_SECTIONS\.map/, "gezinme süzülmüş listeyi çizer");
});

test("ekran: Şube ayarları'nda ModPOS kartı yalnız kasası ModPOS olan şubede (Tuzla'da var, Marina'da yok)", () => {
  const page = read("src/app/panel/subeler/[id]/page.tsx");
  assert.match(page, /const modposHere = hasModpos\(branch\);/);
  assert.match(page, /\{modposHere \|\| modpos\.link\?\.sharedWith\.length \? \(\s*<ModposBranchCard/);
  assert.equal(hasModpos(LIVE.find((x) => x.id === "tuzla")), true, "Tuzla'nın sayfasında ModPOS kartı");
  assert.equal(hasModpos(LIVE.find((x) => x.id === "marina")), false, "Marina'nın sayfasında ModPOS kartı yok");
});

test("sabah işi ve 'Bu günü çek': kasası ModPOS olmayan şube için ModPOS'a istek gitmez (anahtarı ortamda dursa da)", () => {
  const sync = read("src/server/modpos/sync.ts");
  assert.match(sync, /const peers = modposBranchIds\(branches\);\s*\/\/[^\n]*\n[^\n]*\n\s*if \(!peers\.includes\(branchId\)\) return \{ status: "off", days: \[\], left: null \};/);
  assert.match(sync, /for \(const id of modposBranchIds\(branches\)\) \{/);
  assert.match(read("src/server/actions/modpos.ts"), /if \(!peers\.includes\(branchId\)\) throw new UserError\("Bu şubenin kasası ModPOS'tan çekilmiyor/);
  assert.match(read("src/app/api/cron/gunluk/route.ts"), /syncModposAll\("cron"/);
});

test("asistanın kılavuzu: ModPOS rehberi Tuzla varken 'Tuzla için' der; hiçbir şube ModPOS'ta değilse bulunmaz; kütük okunamazsa olduğu gibi", () => {
  const modposGuide = OP_GUIDES.find((g) => g.kasa === "modpos");
  assert.ok(modposGuide, "ModPOS rehberi ayrı girdi");
  assert.equal(modposGuide.path, "/panel/ayarlar#modpos");
  // Genel Ayarlar rehberi ModPOS'u anmaz
  const ayarlar = OP_GUIDES.find((g) => g.id === "ayarlar")!;
  assert.doesNotMatch(`${ayarlar.topic} ${ayarlar.why} ${ayarlar.steps.join(" ")} ${ayarlar.keywords.join(" ")}`, /ModPOS/i);
  for (const g of OP_GUIDES.filter((x) => x.kasa !== "modpos")) assert.doesNotMatch(`${g.topic} ${g.why} ${g.steps.join(" ")}`, /ModPOS/, g.id);
  const withTuzla = guidesFor(["Tuzla"]);
  assert.equal(withTuzla.length, OP_GUIDES.length);
  assert.equal(withTuzla.find((g) => g.id === "modpos-api")?.topic, "ModPOS API: günü çek, ay rakamına yedek (Tuzla için)");
  assert.equal(searchGuides("modpos günü çek", 3, withTuzla)[0].id, "modpos-api");
  const none = guidesFor([]);
  assert.ok(!none.some((g) => g.kasa === "modpos"));
  assert.ok(!searchGuides("modpos günü çek", 3, none).some((g) => g.kasa === "modpos"));
  assert.deepEqual(guidesFor(null), [...OP_GUIDES]);
  // Araç kütüğü okuyucudan alır (sunucuya bağlanmaz; testte kütüksüz)
  const tools = read("src/server/ai/assistant/op-tools.ts");
  assert.match(tools, /const names = deps\.branches \? await deps\.branches\(\)\.then\(\(b\) => modposNames\(b\.rows\)\)\.catch\(\(\) => null\) : null;/);
  assert.match(read("src/server/ai/assistant/tool-defs.ts"), /islemRehberiFor\(deps\) as unknown as AssistantTool/);
});

test("Yardım: ModPOS parçaları süzülür; ModposNames şubelerin adını yazar, ModPOS'suz kurulumda ModPOS hiç geçmez", () => {
  const node = createElement(
    Fragment,
    null,
    "Ortak cümle. ",
    createElement(ModposOnly, null, "ModPOS'lu şubede", createElement(ModposNames), " elle girilir. "),
    "AsilPOS'lu şubede kendiliğinden.",
  );
  const plain = (n: ReactNode) => textOf(n, () => undefined).replace(/\s+/g, " ").trim();
  assert.equal(plain(forKasa(node, { modpos: true, names: ["Tuzla"] })), "Ortak cümle. ModPOS'lu şubede (Tuzla) elle girilir. AsilPOS'lu şubede kendiliğinden.");
  assert.equal(plain(forKasa(node, { modpos: false, names: [] })), "Ortak cümle. AsilPOS'lu şubede kendiliğinden.");
  assert.equal(plain(forKasa(node, KASA_HELP_UNKNOWN)), "Ortak cümle. ModPOS'lu şubede elle girilir. AsilPOS'lu şubede kendiliğinden.", "kütük okunamazsa bugünkü metin");
  // Yöneticinin Yardım'ı firma geneli: kütükten ad, ModPOS adımı yalnız ModPOS'lu şube varken
  const admin = read("src/app/panel/yardim/page.tsx");
  assert.match(admin, /const kasa = await companyKasa\(\);/);
  assert.match(admin, /const routine = ROUTINE\.filter\(\(r\) => !r\.modpos \|\| kasa\.modpos\);/);
  assert.match(admin, /title: r\.modpos && kasa\.names\.length \? `\$\{r\.title\} \(\$\{namesText\(kasa\.names\)\}\)` : r\.title,/);
  assert.match(admin, /title: "Satış raporunu yükleyin",[\s\S]*?modpos: true,/);
  // İşaretin dışında ModPOS geçen satır yalnız iki: ModPOS adımının gövdesi (adımın tamamı işaretli) ve geçiş ayının
  // listesi (geçmiş veriyi anlatır; geçiş ayı ModPOS'suz kurulumda da olabilir)
  const unmarked = admin
    .replace(/<ModposOnly>[\s\S]*?<\/ModposOnly>/g, "")
    .split("\n")
    .filter((l) => /ModPOS/.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l))
    .map((l) => l.trim());
  assert.equal(unmarked.length, 2, unmarked.join("\n"));
  assert.match(unmarked[0], /^ModPOS Patron › Raporlar › Satış/);
  assert.match(unmarked[1], /geçiş ayında ModPOS listesi yalnız geçiş gününden$/);
  assert.doesNotMatch(admin, /q: "[^"]*ModPOS/, "soru başlıklarında ModPOS yok");
});

test("Personelin Yardım'ı: Marina'nın personeli ModPOS yönergesi görmez; Tuzla'nınki bugünkü metni görür", () => {
  const all = [...STAFF_ROUTINE.map((r) => r.body), ...STAFF_FAQ_GROUPS.flatMap((g) => g.items.map((f) => f.a))];
  const text = (k: Parameters<typeof forKasa>[1]) => all.map((n) => textOf(forKasa(n, k), staffPathText)).join("\n");
  const marina = text({ modpos: false, names: [] });
  assert.doesNotMatch(marina, /ModPOS/, "Marina'nın personeli");
  assert.match(marina, /AsilPOS'ta\s+Günü kapat/);
  assert.match(marina, /Pavo'dan gün sonu fişini \(detaylı Z\)/);
  const tuzla = text({ modpos: true, names: ["Tuzla"] });
  const today = all.map((n) => textOf(n, staffPathText)).join("\n");
  assert.equal(tuzla, today, "Tuzla'nın personeli: metin süzülmeden önceki gibi");
  assert.match(tuzla, /Kapanışta ModPOS'tan ve banka POS'tan \(yazarkasa\) Z raporunu alın/);
  // Sayfa şubesine kilitli kişide kendi şubesinin kasasıyla süzer
  const page = read("src/app/panel/yardim/personel/page.tsx");
  assert.match(page, /const kasa = await kasaOf\(me\.branchId\);/);
  assert.match(page, /if \(own\) return \{ modpos: hasModpos\(own\), names: hasModpos\(own\) \? \[own\.name\] : \[\] \};/);
});
