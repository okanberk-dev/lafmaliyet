// Vergi bölümü 27 Kasım 2026'da kaldırıldı (sahibin kararı: vergiyi muhasebeci yürütüyor; "veriler silinmesin"); 14 Aralık
// 2026'da sade biçimde tek ekran olarak geri geldi (sahibin isteği: "şirket tipi ekleme yap ve o da geri gelsin … basit bir
// şekilde"; docs/VERGI.md). Bu dosya ikisinin sınırını sabitler: /panel/vergi sayfadır (yalnız yönetici, Kâr & ödemeler'in
// satırı); eski alt sayfaları (Vergi kârı, Demirbaş, Muhasebeci) 404 yerine oraya yönlenir; eski `?kaldirildi=vergi` notu
// kalktı; eski modülün ekranları, eylemleri ve adları geri gelmedi (yeni kod src/lib/vergi altında, yeni adlarla); eski
// vergi tabloları ve sütunları şemada kalır (DROP yok) ve okunmaz. Bordro ve stopaj src/lib/bordro'da (tests/bordro.test.ts);
// sade Vergi'nin kuralları tests/vergi-sade.test.ts.
// Çalıştırma: npx tsx --test tests/vergi-kaldirildi.test.ts

import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { BOTTOM_NAV, bottomNavFor, groupLabelOf, mobileTitleFor, NAV_FOOTER, NAV_GROUPS, NAV_TREE, navTreeFor, SECTION_TABS } from "../src/components/panel/nav";
import { ROLES as ROLE_NAMES, type Role } from "../src/lib/constants";
import { EKRAN_PARA_SINIFI, ekranParadaAcik } from "../src/lib/ekran-para";
import { canOpen, REMOVED_NOTICES, removedNotice, retiredRedirect, ROLE_PERMISSIONS } from "../src/lib/roles";
import { ekranTipteAcik, tipliEkran } from "../src/lib/sube-tipi";
import * as schema from "../src/server/db/schema";

import { turkceKaynak } from "./helpers/turkce-kaynak";

const ROLES = Object.keys(ROLE_NAMES) as Role[];
const root = process.cwd();
const read = turkceKaynak;
const walk = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.(tsx?|mjs|js)$/.test(e.name) ? [`${dir}/${e.name}`] : []));
/** Yorumları atar: kaldırılış notları kalabilir, kod ve metin kalamaz */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const ESKI_ALT = ["/panel/vergi/gelir-gider", "/panel/vergi/demirbas", "/panel/vergi/kurallar"];

test("adresler: /panel/vergi sayfadır; eski alt sayfaları (ve altları) Vergi'ye, oturumdan önce; yol parçası sınırında", () => {
  for (const p of ["/panel/vergi", "/panel/vergiler", "/panel", "/panel/gelir-gider", "/vergi"]) assert.equal(retiredRedirect(p), null, p);
  for (const p of [...ESKI_ALT, "/panel/vergi/kurallar/eski", "/panel/vergi/gelir-gider/"]) assert.equal(retiredRedirect(p), "/panel/vergi", p);
  assert.equal(retiredRedirect("/panel/vergi/kurallarx"), null, "yol parçası sınırı");
  assert.ok(existsSync(join(root, "src/app/panel/vergi/page.tsx")), "Vergi ekranının sayfası");
  for (const p of ESKI_ALT) assert.equal(existsSync(join(root, `src/app${p}`)), false, `${p}: eski alt sayfa geri gelmedi`);
  const proxy = read("src/proxy.ts");
  const body = proxy.slice(proxy.indexOf("export async function proxy"));
  assert.ok(body.indexOf("retiredRedirect(pathname)") < body.indexOf("verifySession("), "oturum okunmadan önce");
  assert.match(body, /if \(retired\) return NextResponse\.redirect\(new URL\(retired, request\.url\)\);/);
  assert.doesNotMatch(proxy, /\b308\b|permanent/);
});

test("not: eski ?kaldirildi=vergi notu kalktı (eski bağlantı Genel bakış'ı notsuz açar); Mutabakat'ın notu yerinde", () => {
  assert.equal(removedNotice("vergi"), null);
  // Kötü anahtar notsuz: nesnenin kendi alanı olmayan değer (Object.hasOwn) başlıksız not çizmez
  for (const v of [undefined, null, "", "yok", "vergi", "Mutabakat", "toString", "__proto__", "constructor", "hasOwnProperty", "valueOf"]) {
    assert.equal(removedNotice(v), null, `${String(v)}: not çıktı`);
  }
  assert.deepEqual(Object.keys(REMOVED_NOTICES), ["mutabakat"]);
  assert.doesNotMatch(JSON.stringify(REMOVED_NOTICES), /Vergi bölümü kaldırıldı|vergi tahmini yapmıyor/);
  assert.match(read("src/app/panel/page.tsx"), /const removed = removedNotice\(sp\.kaldirildi\);/);
});

test("menü: Vergi Kâr & ödemeler'in son satırı, yalnız yönetici; kendi grubu ve sekmeleri geri gelmedi", () => {
  const finans = NAV_TREE.find((n) => n.id === "finans");
  assert.deepEqual(
    finans?.children?.map((c) => [c.id, c.href, c.roles.join(",")]),
    [
      ["gelir-gider", "/panel/gelir-gider", "admin"],
      ["hatirlaticilar", "/panel/hatirlaticilar", "admin"],
      ["nakit", "/panel/hatirlaticilar/nakit", "admin"],
      ["vergi", "/panel/vergi", "admin"],
    ],
  );
  assert.ok(!NAV_TREE.some((n) => n.id === "vergi" || /vergi/i.test(n.label)), "kendi grubu yok");
  assert.ok(!NAV_GROUPS.some((g) => /vergi/i.test(g.title)), "paletin kendi başlığı yok");
  const palet = NAV_GROUPS.find((g) => g.title === "Kâr & ödemeler")!.items.filter((i) => i.href.startsWith("/panel/vergi"));
  assert.deepEqual(
    palet.map((i) => [i.href, i.label, i.roles.join(",")]),
    [
      ["/panel/vergi", "Vergi", "admin"],
      ["/panel/vergi#kdv", "KDV tahmini", "admin"],
      ["/panel/vergi#gecici", "Geçici vergi", "admin"],
    ],
  );
  // Menüdeki hiçbir hedef eski alt sayfaya ya da yönlenen adrese gitmez
  const hrefs = [
    ...NAV_TREE.flatMap((n) => [n.href, ...(n.children ?? []).map((c) => c.href)]),
    ...NAV_GROUPS.flatMap((g) => g.items.map((i) => i.href)),
    ...NAV_FOOTER.map((i) => i.href),
    ...Object.values(SECTION_TABS).flatMap((tabs) => tabs.map((t) => t.href)),
    ...ROLES.flatMap((r) => BOTTOM_NAV[r].map((i) => i.href)),
  ].filter((h): h is string => Boolean(h));
  for (const h of hrefs) assert.equal(retiredRedirect(h.split(/[?#]/)[0]), null, h);
  assert.ok(!("vergi" in SECTION_TABS), "sekmesiz");
  for (const role of ROLES) {
    assert.ok(!bottomNavFor(role, { assistant: true }).some((i) => i.href?.startsWith("/panel/vergi")), `${role}: alt menüde Vergi yok`);
    const agacta = navTreeFor(role).some((n) => n.href === "/panel/vergi" || n.children?.some((c) => c.href === "/panel/vergi"));
    assert.equal(agacta, role === "admin", `${role}: ağaçta Vergi`);
  }
  assert.equal(groupLabelOf("/panel/vergi", "admin"), "Kâr & ödemeler");
  assert.equal(mobileTitleFor("/panel/vergi"), "Vergi");
  // Muhasebecinin alt menüsü rolle birlikte kalktı (4 Aralık 2026); geri gelmedi
  assert.deepEqual(BOTTOM_NAV.accountant, []);
});

test("roller: yalnız yönetici açar; müdür ve personel açamaz; yetki tablosunda tek satır (yalnız yönetici)", () => {
  for (const role of ROLES) assert.equal(canOpen(role, "/panel/vergi"), role === "admin", role);
  const page = read("src/app/panel/vergi/page.tsx");
  assert.match(page, /await requireAdmin\((?:"\w+")?\);/);
  const satir = ROLE_PERMISSIONS.filter((p) => /^Vergi/.test(p.label));
  assert.equal(satir.length, 1, "tek satır");
  assert.deepEqual([satir[0].admin, satir[0].manager, satir[0].staff], [true, false, false]);
  assert.ok(!ROLE_PERMISSIONS.some((p) => /^Vergi, KDV, SGK/.test(p.label)), "eski satır geri gelmedi");
  assert.match(read("docs/ROLLER.md"), /Vergi \(tahmin;/, "müdürün göremediği ekranlarda");
});

test("kapsam: Türkiye'ye özel ve para ekranı; yurt dışı ya da Türk lirası olmayan şubede kapalı (sayfa kapılı)", () => {
  assert.deepEqual(EKRAN_PARA_SINIFI["/panel/vergi"], { ad: "Vergi", sinif: "para", isletmeGeneli: true });
  assert.equal(ekranParadaAcik("/panel/vergi", "KES"), false);
  assert.equal(ekranParadaAcik("/panel/vergi", "TRY"), true);
  assert.equal(tipliEkran("/panel/vergi")?.ad, "Vergi");
  assert.equal(ekranTipteAcik("/panel/vergi", { businessType: "kafe", country: "KE" }), false);
  assert.equal(ekranTipteAcik("/panel/vergi", { businessType: "kafe", country: "TR" }), true);
  const page = read("src/app/panel/vergi/page.tsx");
  assert.ok(page.includes(`tipKapisi("/panel/vergi", { admin: true })`), "sayfa tip ve para kapısından geçer");
  assert.match(page, /const PATH = "\/panel\/vergi";/);
});

test("eski modül geri gelmedi: ekranları, eylemleri, okuyucuları ve adları kodda yok", () => {
  for (const p of [
    "src/lib/tax",
    "src/lib/vat-paid.ts",
    "src/server/actions/tax.ts",
    "src/server/data/tax.ts",
    "src/server/data/vat-paid.ts",
    "src/app/panel/hatirlaticilar/nakit/vat-card.tsx",
    "src/app/panel/hatirlaticilar/nakit/vat-carry-dialog.tsx",
    "src/app/panel/gelir-gider/sgk-rate-notice.tsx",
    "src/components/panel/company-wide-notice.tsx",
  ]) {
    assert.equal(existsSync(join(root, p)), false, `${p} geri geldi`);
  }
  const bad: string[] = [];
  for (const f of [...walk("src"), ...walk("scripts")]) {
    if (f === "src/lib/assistant/knowledge-data.ts") continue;
    const src = code(read(f));
    const kurallar = [
      /lib\/tax\/|server\/(data|actions)\/tax\b|vat-paid/,
      /\b(saveTaxSettings|saveTaxOverride|saveTaxCheck|saveTaxClassifications|saveTaxFiling|deleteTaxFiling|saveTaxAdjustment|deleteTaxAdjustment|saveTaxAsset|deleteTaxAsset|setEmployerSgkRate|saveVatCarry|forgetVatPayment)\b/,
      /\b(buildTaxView|loadTaxView|loadTaxInputs|loadTaxPlanFeed|vatEstimates|vatMonthInputs|legalDueDate)\b/,
    ];
    // Eski alt sayfaların adresi yalnız yönlendirme listesinde
    if (f !== "src/lib/roles.ts") kurallar.push(/\/panel\/vergi\/(gelir-gider|demirbas|kurallar)\b/);
    for (const re of kurallar) if (re.test(src)) bad.push(`${f}: ${re.source}`);
  }
  assert.deepEqual(bad, []);
});

test("veriler silinmedi ve okunmuyor: eski vergi tabloları ve sütunları şemada; DROP'lu migration yok; sade Vergi onlara dokunmaz", () => {
  assert.ok(schema.taxAssets && schema.taxFilings && schema.taxAdjustments, "tablolar şemada");
  assert.ok("taxNotAsset" in schema.invoices, "invoices.taxNotAsset");
  assert.ok("taxDoc" in schema.fixedExpenses && "taxWithholding" in schema.fixedExpenses, "fixedExpenses.taxDoc ve taxWithholding");
  assert.ok("taxDoc" in schema.expenseCategories, "expenseCategories.taxDoc");
  for (const f of readdirSync(join(root, "drizzle")).filter((x) => x.endsWith(".sql"))) {
    const sql = read(`drizzle/${f}`);
    assert.doesNotMatch(sql, /DROP TABLE[^;]*"tax_(assets|filings|adjustments)"/i, f);
    assert.doesNotMatch(sql, /DROP COLUMN[^;]*"(tax_not_asset|tax_doc|tax_withholding)"/i, f);
  }
  // Saklı ayarlar (integration_state) yerinde: bordro ve şirket tipi aynı kayda yazar (bilinmeyen alanları koruyarak)
  assert.match(read("src/lib/bordro/settings.ts"), /export const PAYROLL_SETTINGS_KEY = "tax\.settings";/);
  assert.doesNotMatch(code(read("src/server/actions/cash-plan.ts")), /vatCarry: /);
  const yeni = [...walk("src/lib/vergi"), "src/server/data/vergi.ts", "src/server/actions/sirket-tipi.ts", ...walk("src/app/panel/vergi")];
  for (const f of yeni) assert.doesNotMatch(code(read(f)), /\b(taxAssets|taxFilings|taxAdjustments|taxDoc|taxNotAsset)\b/, `${f}: eski tabloyu okumaz`);
});
