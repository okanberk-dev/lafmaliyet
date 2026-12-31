// Kasanın menü ucu (docs/ASILPOS.md › Kasanın menü ucu; tasarım docs/planlar/kasa-menu-panelden.md §3, §5.1, P2): saf
// kurallar (src/lib/menu/pos-menu.ts) ve kaynaktan sabitlenen kurallar:
// - kip: `site` varsayılan, "diğer şubeyle aynı" yok; yalnız Şube ayarları'ndaki eylem yazar (P3: yönetici, site ↔ karma;
//   P6: panel kasanın raporu şartıyla, kural src/lib/menu/gecis-raporu.ts, testi tests/menu-gecis-raporu.test.ts);
// - işaret `"<n>.<p>"`, ETag karşılaştırması, sorgunun okunuşu (bilinmeyen alan ve bozuk `after` 400);
// - içerik: kategoriler, kalemler (kimlik sırası), sayfalama (2.000 sınırı); maliyet ve reçete gitmez;
// - uç: bağlantı, imza, önbelleksiz, oturumsuz; hız sınırı imzadan sonra; önce sayaç sonra içerik;
// - menü işaretini oynatması gereken her yazım yolu oynatır (satış kalemi tablolarına ve kategorilere yazan dosyalar tek
//   tek); kalemi değiştirmeyen eşitleme kalemi yazmaz; işareti oynatan yazım önce menü kilidini alır;
// - bağlantı yanıtı: `menu` yalnız eklenir; özet (`surum`) yalnız bağlantı değerlerinden hesaplanır.
// Veritabanındaki davranış (uçların kendisiyle): tests/kasa-menu-ucu-db.test.ts.
// Çalıştırma: npx tsx --test tests/kasa-menu-ucu.test.ts

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { posCostItems } from "../src/lib/asilpos/costs";
import { dagitilanBaglantilar } from "../src/lib/asilpos/baglanti-dagitim";
import { BRANCH_SETTING_GROUPS, branchSettingGroup, POS_MENU_GROUP } from "../src/lib/branch-settings/groups";
import { settingLinkError, settingMode } from "../src/lib/branch-settings/rules";
import type { Product } from "../src/lib/calc/types";
import {
  etagTutuyor,
  MENU_ISARET_DESENI,
  MENU_KAYNAGI_PANEL_SITESIZ,
  MENU_KAYNAGI_SITESIZ,
  MENU_KAYNAGI_SITESIZ_KURULU,
  MENU_KAYNAKLARI,
  menuEtag,
  menuIsaret,
  menuKaynagiMetni,
  menuKaynagiOku,
  menuKaynagiSecenekleri,
  menuKaynagiYazimHatasi,
  panelRaporsuz,
  parsePosMenuQuery,
  POS_MENU_MAX_ITEMS,
  POS_MENU_RATE,
  POS_MENU_RETRY_AFTER_S,
  posMenuContent,
  posMenuKasaKey,
  posMenuPage,
  posMenuStateKey,
  priceEpoch,
  readPosMenuMark,
  type PosMenuItem,
} from "../src/lib/menu/pos-menu";
import type { BranchMenuItem } from "../src/lib/menu/sale-items";
import { SEMA_DOSYALARI } from "./helpers/bolunmus-kaynak";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const root = join(__dirname, "..");
const read = (path: string) => yalinKaynak(path);
const walk = (dir: string): string[] =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));

const BRANCHES = [
  { id: "tuzla", name: "Tuzla", kind: "fiziksel" as const, active: true },
  { id: "marina", name: "Marina", kind: "fiziksel" as const, active: true },
];

test("kip: varsayılan site; tanınmayan değer site; grup şubenin kendisinin, 'aynı' sunulmaz, eski kaydı ve gizli alanı yok", () => {
  assert.deepEqual([...MENU_KAYNAKLARI], ["site", "karma", "panel"]);
  for (const v of [undefined, null, "", "Site", "kasa", 1, {}]) assert.equal(menuKaynagiOku(v), "site", String(v));
  assert.deepEqual(["site", "karma", "panel"].map(menuKaynagiOku), ["site", "karma", "panel"]);
  assert.deepEqual(POS_MENU_GROUP.read({}, {}), { kaynak: "site" }, "satırı olmayan şube site");
  assert.deepEqual(POS_MENU_GROUP.read({ kaynak: "karma" }, {}), { kaynak: "karma" });
  assert.deepEqual(POS_MENU_GROUP.read({ kaynak: "baska" }, {}), { kaynak: "site" });
  assert.deepEqual([POS_MENU_GROUP.id, POS_MENU_GROUP.linkable, POS_MENU_GROUP.legacyKey, POS_MENU_GROUP.legacySettings, POS_MENU_GROUP.secretFields], ["pos.menu", false, null, undefined, []]);
  assert.equal(branchSettingGroup("pos.menu"), POS_MENU_GROUP);
  assert.ok((BRANCH_SETTING_GROUPS as readonly unknown[]).includes(POS_MENU_GROUP));
  // Bir şubenin kipi öbürünü izlemez: satır olmasa da kendi ayarı, bağlama reddedilir
  assert.deepEqual(settingMode(POS_MENU_GROUP, "marina", []), { kind: "own" });
  assert.match(settingLinkError(POS_MENU_GROUP, "marina", "tuzla", [], BRANCHES) ?? "", /şube başına tutulur/);
  // Ekrandaki satır: kullanıcıya dönük adlar
  assert.equal(menuKaynagiMetni("site", true), "laffogato.net (bugünkü gibi)");
  assert.equal(menuKaynagiMetni("site", false), "Kasa (bugünkü gibi)");
  assert.equal(menuKaynagiMetni("panel", true), "Asil yönetim paneli");
  for (const k of MENU_KAYNAKLARI) for (const site of [true, false]) assert.doesNotMatch(menuKaynagiMetni(k, site), /lafmaliyet|ladmin/i);
});

test("kip: yalnız Şube ayarları'ndaki eylem ve şube ekleme (yeni sitesiz şube, DS-1) yazar (yönetici; site ↔ karma; panel raporla); tek yazım işlevi işareti aynı işlemde oynatır", () => {
  // P3'e dek kip salt okunurdu (bu test "hiçbir eylem yazmaz" diyordu). P3 (tasarım §5.1, §11.1): Şube ayarları › AsilPOS ›
  // "Menünün kaynağı" yönetici için site ↔ karma seçilebilir; panel seçilemez (P6). Yazım yine tek işlevden geçer
  const files = walk("src");
  const ACTION = "src/server/actions/menu-kaynagi.ts";
  // Kipi yazan izinli eylemler, açık liste: kip eylemi ve şube ekleme (DS-1: yeni sitesiz şube `panel` ile doğar;
  // yeniSubeKipiniYaz writeMenuKaynagi'yi sarar)
  const WRITERS = [ACTION, "src/server/actions/branches.ts"];
  // Kipi yazan tek işlev çekirdekte; onu yalnız kip eylemi ve çekirdekteki yeni şube sarmalayıcısı çağırır
  const callers = files.filter((f) => /writeMenuKaynagi\(/.test(read(f)));
  assert.deepEqual(callers.sort(), [ACTION, "src/server/asilpos/menu.ts"]);
  // Sarmalayıcıyı yalnız şube ekleme çağırır (yeni bir sarmalayıcı da bu taramaya girmeli)
  const wrapperCallers = files.filter((f) => f !== "src/server/asilpos/menu.ts" && /yeniSubeKipiniYaz\(/.test(read(f)));
  assert.deepEqual(wrapperCallers, ["src/server/actions/branches.ts"]);
  // Grubu yazan (putBranchSetting, link, unlink) başka dosya yok
  for (const f of files) {
    const src = read(f);
    if (!src.includes("POS_MENU_GROUP")) continue;
    if (f === "src/server/asilpos/menu.ts" || f === "src/lib/branch-settings/groups.ts") continue;
    assert.doesNotMatch(src, /(putBranchSetting|linkBranchSetting|unlinkBranchSetting)\([^)]*POS_MENU_GROUP/, `${f}: kipi yazıyor`);
  }
  // Genel bağ eylemi (setBranchSettingLink) grubu bulsa da yazamaz: bağlama "şube başına tutulur" diye, ayırma "zaten
  // kendi ayarı var" diye reddedilir (grup 'aynı' sunmaz)
  const server = read("src/server/branch-settings.ts");
  assert.match(server, /const err = \(dil: Dil\) => settingLinkError\(group, branchId, target, rows, branches\);\s*if \(err\("tr"\)\) throw new UserError\(/);
  assert.match(server, /if \(settingMode\(group, branch, rows\)\.kind === "own"\) throw new UserError\("Bu şubenin zaten kendi ayarı var"\);/);
  // Öbür eylem dosyalarında ve uçlarda kip yazımı (doğrudan ya da yeni şube sarmalayıcısıyla) geçmez
  for (const f of files.filter((x) => (x.startsWith("src/server/actions/") || x.startsWith("src/app/api/")) && !WRITERS.includes(x))) {
    assert.doesNotMatch(read(f), /POS_MENU_GROUP|pos\.menu|writeMenuKaynagi|yeniSubeKipiniYaz/, `${f}: kipe dokunuyor`);
  }
  // Şube ekleme kipi yalnız sarmalayıcıyla yazar: grubu ve tek yazım işlevini doğrudan anmaz
  assert.doesNotMatch(read("src/server/actions/branches.ts"), /POS_MENU_GROUP|pos\.menu|writeMenuKaynagi/);
  // Eylem: yönetici, seçilemeyen kip (panel; sitesiz şubede karma) reddedilir, önce menü kilidi, sonra yazım ve İşlem
  // geçmişi aynı işlemde
  const action = read(ACTION);
  assert.match(action, /^"use server";/);
  // P6: `panel` için kasanın raporu menü kilidinin altında, kayıttaki kiple okunur ve yazımdan önce denetlenir
  const steps = [
    'await requireAdmin("sube")',
    "const raporsuz = !site && panelRaporsuz(site, (await loadKasaDurumu(branch.id)).durum === \"kurulu\");",
    "const refused = menuKaynagiYazimHatasi(d.kaynak, site, raporsuz);",
    "if (refused) throw new UserError(refused);",
    "await lockMenu(tx);",
    "const before = (await resolveBranchSetting(POS_MENU_GROUP, branch.id, tx)).value.kaynak;",
    'if (d.kaynak === "panel") {',
    "const rapor = await readGecisRaporu(tx, branch.id);",
    "const engel = panelKipiEngeli({ mevcut: before, rapor, now: new Date() }, \"tr\");",
    "if (engel) throw new UserError(engel);",
    "await writeMenuKaynagi(tx, branch.id, d.kaynak, me.name)",
    "await logSetting(tx, me, \"Menünün kaynağı\"",
  ];
  const pos = steps.map((x) => action.indexOf(x));
  assert.ok(pos.every((i, k) => i > 0 && (k === 0 || i > pos[k - 1])), `sıra: ${steps.join(" → ")} (${pos.join(", ")})`);
  // Seçenekler: site, karma ve panel seçilebilir (panel raporla, eylemde); sitesiz şubede karma kapalı, panel yalnız kasası
  // kurulu değilken (raporsuz; DS-1)
  assert.deepEqual(menuKaynagiSecenekleri(true).map((o) => [o.kaynak, o.disabled === null]), [["site", true], ["karma", true], ["panel", true]]);
  assert.deepEqual(menuKaynagiSecenekleri(false).map((o) => [o.kaynak, o.disabled === null]), [["site", true], ["karma", false], ["panel", false]]);
  assert.equal(menuKaynagiYazimHatasi("panel", true), null);
  assert.equal(menuKaynagiYazimHatasi("panel", false), MENU_KAYNAGI_PANEL_SITESIZ);
  // Kasası kurulu sitesiz şube: panel de kapalı, karma'nın nedeni "panel'e alınır" demez (yapılamayan yol gösterilmez)
  assert.equal(menuKaynagiYazimHatasi("karma", false), MENU_KAYNAGI_SITESIZ_KURULU);
  assert.doesNotMatch(MENU_KAYNAGI_SITESIZ_KURULU, /paneline alınır/);
  assert.equal(menuKaynagiYazimHatasi("karma", true), null);
  assert.equal(menuKaynagiYazimHatasi("site", false), null);
  // DS-1: sitesiz şubenin kasası kurulu değil → panel raporsuz açık; karma yine kapalı. Siteli şubede `raporsuz` etkisiz
  assert.deepEqual(menuKaynagiSecenekleri(false, true).map((o) => [o.kaynak, o.disabled === null]), [["site", true], ["karma", false], ["panel", true]]);
  assert.equal(menuKaynagiYazimHatasi("panel", false, true), null);
  assert.equal(menuKaynagiYazimHatasi("karma", false, true), MENU_KAYNAGI_SITESIZ);
  assert.deepEqual(menuKaynagiSecenekleri(true, true), menuKaynagiSecenekleri(true), "siteli şubenin seçenekleri aynı");
  assert.deepEqual([panelRaporsuz(false, false), panelRaporsuz(false, true), panelRaporsuz(true, false), panelRaporsuz(true, true)], [true, false, false, false]);
  // Sitesiz şubenin seçeneklerinde site sözü yok (Ş-E9)
  for (const r of [false, true]) for (const o of menuKaynagiSecenekleri(false, r)) if (o.kaynak !== "karma") assert.doesNotMatch(`${o.label} ${o.text} ${o.disabled ?? ""}`, /(^|[^a-zçğıöşü])(site|uygulama|web|laffogato)/i, o.kaynak);
  assert.match(menuKaynagiSecenekleri(true)[1].text, /Kasa, panelden eklenen ürünleri de alır; sitedeki ürünler eskisi gibi siteden gelir/);
  for (const site of [true, false]) for (const o of menuKaynagiSecenekleri(site)) assert.doesNotMatch(`${o.label} ${o.text} ${o.disabled ?? ""}`, /lafmaliyet|ladmin/i);
  // Ekran: Şube ayarları kartın verisini sunucuda hesaplar (kip, kasanın bildirimi, rapor, panelin şartı) ve ayrı karta verir
  const page = read("src/app/panel/subeler/[id]/page.tsx");
  assert.match(page, /const menuGecis = asilposHere && secret \? await menuGecisGorunumu\(branch\.id, \{ site: hasFeature\(branch, "site"\) \}\) : null;/);
  assert.match(page, /<MenuKaynagiCard view=\{menuGecis\} branchName=\{branch\.name\} site=\{hasFeature\(branch, "site"\)\} \/>/);
  const card = read("src/app/panel/subeler/[id]/menu-kaynagi-card.tsx");
  assert.match(card, /setMenuKaynagi\(\{ branchId: view\.branchId, kaynak: hedef \}\)/);
  assert.match(card, /hedef === "panel" \? view\.panelEngeli : null/);
  assert.doesNotMatch(card, /writeMenuKaynagi|POS_MENU_GROUP/);
  // Yazım işlevi: grubun kilidi, aynı kipse hiçbir şey, sonra ayar ve işaret aynı işlemde
  const menu = read("src/server/asilpos/menu.ts");
  const write = menu.slice(menu.indexOf("export async function writeMenuKaynagi"), menu.indexOf("export async function loadPosMenuContent"));
  const order = ["lockGroup(tx, POS_MENU_GROUP.id)", "if (before === kaynak) return { changed: false }", "putBranchSetting(tx, POS_MENU_GROUP, branchId, { kaynak }, by)", "touchBranchMenu(tx, [branchId], now)"];
  const at = order.map((x) => write.indexOf(x));
  assert.ok(at.every((i, k) => i > 0 && (k === 0 || i > at[k - 1])), `sıra: ${order.join(" → ")}`);
});

test("işaret: \"<n>.<p>\"; fiyat anı saniye; ETag tırnaklı; If-None-Match tırnaklı, zayıf ve listede tutar", () => {
  assert.equal(menuIsaret(41, 1796436000), "41.1796436000");
  assert.equal(menuIsaret(0, 0), "0.0");
  assert.match(menuIsaret(41, 1796436000), MENU_ISARET_DESENI);
  assert.equal(priceEpoch(null), 0);
  assert.equal(priceEpoch(new Date("2026-12-06T02:00:00.900Z")), Math.floor(Date.parse("2026-12-06T02:00:00Z") / 1000));
  assert.equal(priceEpoch("2026-12-06T02:00:00Z"), Date.parse("2026-12-06T02:00:00Z") / 1000);
  assert.equal(priceEpoch("bozuk"), 0);
  assert.equal(menuEtag("41.1796436000"), '"41.1796436000"');
  assert.equal(etagTutuyor('"41.1796436000"', "41.1796436000"), true);
  assert.equal(etagTutuyor('W/"41.1796436000"', "41.1796436000"), true);
  assert.equal(etagTutuyor('"40.0", "41.1796436000"', "41.1796436000"), true);
  assert.equal(etagTutuyor("41.1796436000", "41.1796436000"), true, "tırnaksız da (bazı vekiller tırnağı atar)");
  for (const h of [null, undefined, "", "*", '"41.0"', '"41.17964360001"']) assert.equal(etagTutuyor(h, "41.1796436000"), false, String(h));
  // Saklanan durum: satır yoksa ya da bozuksa sıfırdan
  assert.deepEqual(readPosMenuMark(null), { n: 0, at: null, digest: null, p: null });
  assert.deepEqual(readPosMenuMark({ n: 7, at: "2026-12-05T09:00:00.000Z", digest: "ab12", p: 1796436000 }), { n: 7, at: "2026-12-05T09:00:00.000Z", digest: "ab12", p: 1796436000 });
  assert.deepEqual(readPosMenuMark({ n: "7", digest: "", p: -1 }), { n: 0, at: null, digest: null, p: null });
  assert.equal(posMenuStateKey("marina"), "pos_menu:marina");
  assert.equal(posMenuKasaKey("marina"), "pos_menu_kasa:marina");
  assert.deepEqual([POS_MENU_RATE.limit, POS_MENU_RATE.windowMs, POS_MENU_RETRY_AFTER_S, POS_MENU_MAX_ITEMS], [12, 60_000, 60, 2000]);
});

test("sorgu: sube, after, uygulanan, kip; bilinmeyen alan ve bozuk after 400; bozuk rapor yok sayılır", () => {
  const q = (s: string) => parsePosMenuQuery(new URL(`https://ladmin.ornek.invalid/api/panel/pos/menu${s}`));
  assert.deepEqual(q(""), { ok: true, after: null, uygulanan: null, kip: null });
  assert.deepEqual(q("?sube=marina&after=184&uygulanan=41.1796436000&kip=karma"), { ok: true, after: 184, uygulanan: "41.1796436000", kip: "karma" });
  assert.deepEqual(q("?sayfa=2"), { ok: false, field: "sayfa" });
  assert.deepEqual(q("?sube=marina&x=1"), { ok: false, field: "x" });
  for (const bad of ["", "abc", "0", "-3", "1.5", "007", "99999999999"]) assert.deepEqual(q(`?after=${bad}`), { ok: false, field: "after" }, bad);
  // Kasanın raporu katı desenle; bozuksa istek reddedilmez, rapor yazılmaz
  assert.deepEqual(q("?uygulanan=abc&kip=Panel"), { ok: true, after: null, uygulanan: null, kip: null });
  assert.deepEqual(q("?uygulanan=1.0%27%3B--&kip=site"), { ok: true, after: null, uygulanan: null, kip: "site" });
});

const item = (o: Partial<BranchMenuItem> & { id: number }): BranchMenuItem => ({
  name: `Ürün ${o.id}`,
  categoryId: 14,
  kdvRate: null,
  isService: false,
  imageKey: null,
  imageUrl: null,
  siteMenuId: null,
  rev: 1,
  onMenu: true,
  customerMenu: false,
  sortOrder: null,
  productId: o.id * 10,
  productIdL: null,
  priceMinor: 10000,
  priceMinorL: 0,
  priceFrom: null,
  updatedAt: "2026-12-01T10:00:00.000Z",
  ...o,
});

test("içerik: kimlik sırası; siteye bağlı kalemde sitenin kategorisi, değilse panelin; KDV, hizmet, sıra; maliyet alanı yok", () => {
  const content = posMenuContent({
    items: [
      item({ id: 207, name: "Karaoke saati", kdvRate: 20, isService: true, priceMinor: 45000, sortOrder: 5, rev: 3 }),
      item({ id: 184, name: "  Fıstıklı Latte ", siteMenuId: "mnu-0123", priceMinor: 19500, priceMinorL: 21500, rev: 12, categoryId: 3 }),
      item({ id: 151, name: "Balkabaklı Latte", siteMenuId: "mnu-0098", onMenu: false, sortOrder: 41, priceMinor: 18000, rev: 9 }),
      item({ id: 300, name: "Bilinmeyen", siteMenuId: "mnu-0500", categoryId: 3 }),
      item({ id: 301, name: "Kategorisiz", categoryId: null }),
    ],
    categories: [
      { id: 14, name: "Etkinlik", sortOrder: 40 },
      { id: 3, name: "Kahveler", sortOrder: 1 },
    ],
    siteItems: new Map([
      ["mnu-0123", { categoryKey: "espresso", categoryLabel: "Espresso", sortOrder: 40 }],
      ["mnu-0098", { categoryKey: "espresso", categoryLabel: "Espresso", sortOrder: 12 }],
    ]),
    siteCategories: [{ key: "sicak", label: "Sıcak" }, { key: "espresso", label: "Espresso" }],
  });
  assert.deepEqual(content.categories, [
    { key: "pc-3", name: "Kahveler", sort: 1 },
    { key: "espresso", name: "Espresso", sort: 2, siteKey: "espresso" },
    { key: "pc-14", name: "Etkinlik", sort: 40 },
    { key: "pc-0", name: "Diğer", sort: 9999 },
  ]);
  assert.deepEqual(content.items, [
    { id: "151", rev: 9, name: "Balkabaklı Latte", category: "espresso", kdv: 10, priceMinor: 18000, priceMinorL: 0, onMenu: false, sort: 41, image: null, siteMenuId: "mnu-0098", updatedAt: "2026-12-01T10:00:00.000Z" },
    { id: "184", rev: 12, name: "Fıstıklı Latte", category: "espresso", kdv: 10, priceMinor: 19500, priceMinorL: 21500, onMenu: true, sort: 40, image: null, siteMenuId: "mnu-0123", updatedAt: "2026-12-01T10:00:00.000Z" },
    { id: "207", rev: 3, name: "Karaoke saati", category: "pc-14", kdv: 20, priceMinor: 45000, priceMinorL: 0, onMenu: true, sort: 5, image: null, siteMenuId: null, service: true, updatedAt: "2026-12-01T10:00:00.000Z" },
    // Sitedeki kategorisi bilinmeyen bağlı kalem panelin kategorisinde
    { id: "300", rev: 1, name: "Bilinmeyen", category: "pc-3", kdv: 10, priceMinor: 10000, priceMinorL: 0, onMenu: true, sort: 0, image: null, siteMenuId: "mnu-0500", updatedAt: "2026-12-01T10:00:00.000Z" },
    { id: "301", rev: 1, name: "Kategorisiz", category: "pc-0", kdv: 10, priceMinor: 10000, priceMinorL: 0, onMenu: true, sort: 0, image: null, siteMenuId: null, updatedAt: "2026-12-01T10:00:00.000Z" },
  ]);
  // Bilerek gitmeyenler: maliyet, reçete, kâr, Tükendi, panelin iç kimlikleri, müşteri menüsü
  const allowed = new Set(["id", "rev", "name", "category", "kdv", "priceMinor", "priceMinorL", "onMenu", "sort", "image", "siteMenuId", "service", "updatedAt"]);
  for (const i of content.items) for (const k of Object.keys(i)) assert.ok(allowed.has(k), `beklenmeyen alan: ${k}`);
  assert.deepEqual(posMenuContent({ items: [], categories: [], siteItems: new Map(), siteCategories: [] }), { categories: [], items: [] });
});

test("sayfalama: tek yanıt; 2.000 kalemi aşan listede complete false ve nextAfter (kalem kimliği); after sürdürür", () => {
  const items: PosMenuItem[] = [3, 5, 8, 13, 21].map((id) => ({ id: String(id), rev: 1, name: `Ü${id}`, category: "pc-1", kdv: 10, priceMinor: 100, priceMinorL: 0, onMenu: true, sort: 0, image: null, siteMenuId: null, updatedAt: null }));
  assert.deepEqual(posMenuPage(items, null), { items, complete: true, nextAfter: null });
  const ilk = posMenuPage(items, null, 2);
  assert.deepEqual([ilk.items.map((i) => i.id), ilk.complete, ilk.nextAfter], [["3", "5"], false, "5"]);
  const orta = posMenuPage(items, 5, 2);
  assert.deepEqual([orta.items.map((i) => i.id), orta.complete, orta.nextAfter], [["8", "13"], false, "13"]);
  const son = posMenuPage(items, 13, 2);
  assert.deepEqual([son.items.map((i) => i.id), son.complete, son.nextAfter], [["21"], true, null]);
  // Araya giren kalem (liste değişti) atlanmaz: after kimliktir, sıra numarası değil
  assert.deepEqual(posMenuPage([...items.slice(0, 2), { ...items[0], id: "6" }, ...items.slice(2)], 5, 2).items.map((i) => i.id), ["6", "8"]);
  assert.deepEqual(posMenuPage(items, 21, 2), { items: [], complete: true, nextAfter: null });
});

test("uç: önce bağlantı, imza anahtarın şubesiyle, önbelleksiz, oturumsuz; hız sınırı imzadan sonra; önce sayaç sonra içerik", () => {
  const route = read("src/app/api/panel/pos/menu/route.ts");
  assert.match(route, /export async function GET\(request: NextRequest\) \{\s*await connection\(\);/);
  assert.match(route, /"Cache-Control": "no-store"/);
  assert.match(route, /servePosMenu\(\{\s*(?:\/\/[^\n]*\n\s*)?\.\.\.\(await posRequestCaller\(request\)\),/);
  assert.match(route, /ifNoneMatch: request\.headers\.get\("if-none-match"\)/);
  assert.match(route, /if \(rapor\) after\(\(\) => noteMenuRaporu\(getDb\(\), rapor\.branchId, rapor\.rapor\)\);/);
  assert.match(route, /Response\.json\(\{ error: "server_error" \}, \{ status: 500, headers: NO_STORE \}\)/);
  assert.doesNotMatch(route, /getCurrentUser|requireUser|requireAdmin/, "oturumla açılmaz");
  assert.deepEqual([...route.matchAll(/export async function (\w+)/g)].map((m) => m[1]), ["GET"], "yalnız GET: uç hiçbir şey yazdırmaz");
  const core = read("src/server/asilpos/menu.ts");
  const serve = core.slice(core.indexOf("export async function servePosMenu"), core.indexOf("export async function noteMenuRaporu"));
  const order = [
    "checkAsilposRequest(",
    "if (input.branchId === null) return fail(401",
    "parsePosMenuQuery(input.url)",
    "wrongBranchBody(input.url, branchId)",
    ".hit(branchId, now.getTime())",
    "readMenuDurumu(db, branchId, now)",
    "loadPosMenuContent)(db, branchId, now)",
    "reconcileMenuMark(",
    "etagTutuyor(input.ifNoneMatch, isaret)",
    "posMenuPage(content.items, q.after)",
  ];
  const at = order.map((x) => serve.indexOf(x));
  assert.ok(at.every((i, k) => i > 0 && (k === 0 || i > at[k - 1])), `sıra: ${order.map((x, k) => `${x}@${at[k]}`).join(" → ")}`);
  assert.match(serve, /durum\.kaynak === "site" \? \{ categories: \[\], items: \[\] \}/, "site kipinde içerik okunmaz, liste boş");
  assert.match(serve, /fail\(429, \{ error: "rate_limited" \}, \{ "Retry-After": String\(POS_MENU_RETRY_AFTER_S\) \}\)/);
  // Günlük satırı: yalnız şube, kip, işaret, durum ve kasanın (desenle okunmuş) raporu; değer ya da ham sorgu yok
  const logs = core.match(/console\.\w+\([^;]*\);/g) ?? [];
  for (const l of logs) assert.doesNotMatch(l, /secret|signature|searchParams/, l);
  // Uç, sitenin kopyasını yazan dosyanın anahtarlarını okur
  const sync = read("src/server/site-menu/sync.ts");
  assert.match(sync, /const STATE_KEY = "menu_sync";/);
  assert.match(sync, /const ITEMS_KEY = "menu_site_items";/);
  assert.match(core, /\["menu_site_items", "menu_sync"\]/);
});

test("menü işareti: kasaya giden alanı yazan her yol işareti aynı işlemde oynatır; satış kalemi tablolarına başka dosya yazmaz", () => {
  const files = walk("src").filter((f) => !SEMA_DOSYALARI.includes(f));
  // Satış kalemi tablolarına yazan dosyalar (ORM ya da ham SQL)
  const orm = /\.(insert|update|delete)\(s\.(saleItems|saleItemBranches|saleItemBranchPrices)\)/;
  const raw = /\b(insert into|update|delete from)\s+"?(sale_items|sale_item_branches|sale_item_branch_prices)\b/i;
  const writers = files.filter((f) => orm.test(read(f)) || raw.test(read(f)));
  assert.deepEqual(writers.sort(), ["src/server/menu/sale-items.ts"], "satış kalemine yazan yeni yol işareti de oynatmalı (touchSaleItems / touchBranchMenu)");
  // Şubenin sayacına (pos_menu:<şube>) yalnız iki dosya yazar: işaret (touchBranchMenu) ve ucun özeti
  const stateWriters = files.filter((f) => /posMenuStateKey\(/.test(read(f)) && /insert into integration_state/.test(read(f)));
  assert.deepEqual(stateWriters.sort(), ["src/server/asilpos/menu.ts", "src/server/menu/sale-items.ts"]);
  const sale = read("src/server/menu/sale-items.ts");
  // touchBranchMenu: sayaç artar, saklanan özet boşalır (yalnız n ve at kalır); şubeler sıralı
  const touch = sale.slice(sale.indexOf("export async function touchBranchMenu"), sale.indexOf("const idList"));
  assert.match(touch, /for \(const id of \[\.\.\.new Set\(branchIds\)\]\.sort\(\)\)/);
  assert.match(touch, /on conflict \(key\) do update\s+set value = jsonb_build_object\(\s*'n', case when[^,]*else 0 end \+ 1,\s*'at', \$\{at\}::text\)/);
  assert.doesNotMatch(touch, /digest/);
  // Kalem: rev ve updated_at, sonra üyesi olduğu şubeler
  const items = sale.slice(sale.indexOf("export async function touchSaleItems"), sale.indexOf("export async function touchProductMenus"));
  assert.match(items, /update sale_items set rev = rev \+ 1, updated_at = /);
  assert.match(items, /await touchBranchMenu\(tx, await saleItemBranchIds\(tx, ids\), now\);/);
  // Eşitleme: önce ve sonra imza; yalnız değişen kalem; bu eşitlemenin açtığı kalemin rev'i 1 kalır ama şubeleri
  // işaretlenir; var olan kaleme satır taşınırken hedefin önceki hâli ona dokunmadan alınır (rev'i de artsın)
  const sync = sale.slice(sale.indexOf("export async function syncSaleItems"), sale.indexOf("export async function loadBranchMenu"));
  assert.ok(sync.indexOf("const before = await menuSignatures(") > 0 && sync.indexOf("const before = await menuSignatures(") < sync.indexOf("const after = await menuSignatures("));
  assert.match(sync, /target = choice\.to;\s*(?:\/\/[^\n]*\n\s*)*if \(!before\.has\(target\) && !created\.has\(target\)\) for \(const \[k, v\] of await menuSignatures\(tx, \[target\]\)\) before\.set\(k, v\);/);
  assert.ok(sync.indexOf("before.set(k, v)") < sync.indexOf("await tx.update(s.products).set({ saleItemId: target })"), "hedefin önceki hâli satır taşınmadan önce");
  assert.match(sync, /target = opened\.id;\s*created\.add\(target\);/);
  assert.match(sync, /await touchSaleItems\(tx, changed\.filter\(\(id\) => !created\.has\(id\)\), now\);/);
  assert.match(sync, /await touchBranchMenu\(tx, await saleItemBranchIds\(tx, changed\.filter\(\(id\) => created\.has\(id\)\)\), now\);/);
  // Kalemi değiştirmeyen eşitleme (her reçete kaydı) kalemin hiçbir sütununu yazmaz: `updated_at` kasaya gider, işaret
  // oynamadan yenilenirse uç "kaçan yazım" sanır (uçtan uca: tests/kasa-menu-ucu-db.test.ts)
  const refresh = sale.slice(sale.indexOf("async function refreshItem"), sale.indexOf("export async function retireEmptySaleItems"));
  assert.match(refresh, /or\(sql`\$\{s\.saleItems\.categoryId\} is distinct from \$\{lead\.categoryId\}`, item\.siteMenuId \? undefined : ne\(s\.saleItems\.name, lead\.name\)\)/);
  assert.equal([...sale.matchAll(/updatedAt: now/g)].length, 5, "satış kalemine updated_at yazan dört yer: değişen ad ya da kategori, arşiv, yeni bağ, yeni kalem; beşincisi kalemin değil, bağdan kalan planın açtığı Tuzla şube satırı");
  assert.match(sale, /\.insert\(s\.saleItemBranches\)\s*\.values\(\{ saleItemId: targetId, branchId: AYNA_ANA_SUBE, [^}]*updatedAt: now \}\)/);
  // Satış fiyatı: her yazım yolu recordPriceChange'ten geçer (tests/fiyatlar.test.ts); o da kalemi işaretler
  const record = read("src/server/prices/record.ts");
  assert.match(record, /if \(c\.before !== null\) await touchProductMenus\(tx, \[c\.productId\], at\);/);
  assert.ok(record.indexOf("tx.insert(s.productPrices)") < record.indexOf("touchProductMenus(tx"), "geçmiş satırıyla aynı işlemde");
  // Ürün silme: kalem arşivlenir ya da bir boyu gider
  const products = read("src/server/actions/products.ts");
  assert.match(products, /await retireEmptySaleItems\(tx, \[row\.saleItemId\]\);\s*(?:\/\/[^\n]*\n\s*)*await touchSaleItems\(tx, \[row\.saleItemId\]\);/);
  // Kategori (kasaya `categories[]` ile gider): adı ya da sırası gerçekten değişen kategorinin ve silinen kategorinin
  // kalemlerinin şubeleri aynı işlemde işaretlenir; kategorilere başka dosya yazmaz
  const categoryWriters = files.filter((f) => /\.(insert|update|delete)\(s\.categories\)/.test(read(f)) || /\b(insert into|update|delete from)\s+"?categories\b/i.test(read(f)));
  assert.deepEqual(categoryWriters.sort(), ["src/server/actions/products.ts"], "kategoriye yazan yeni yol işareti de oynatmalı (touchCategoryMenus)");
  const saveCats = products.slice(products.indexOf("export async function saveCategories"), products.indexOf("export async function deleteCategory"));
  assert.match(saveCats, /if \(was && \(was\.name !== r\.name \|\| was\.sortOrder !== i \+ 1\)\) changed\.push\(r\.id\);/);
  assert.match(saveCats, /await touchCategoryMenus\(tx, changed\);\s*\}\);/, "kategori yazımıyla aynı işlemde");
  const delCat = products.slice(products.indexOf("export async function deleteCategory"));
  assert.ok(delCat.indexOf("await touchCategoryMenus(tx, [id]);") > 0 && delCat.indexOf("await touchCategoryMenus(tx, [id]);") < delCat.indexOf("await tx.delete(s.categories)"), "silmeden önce (silinince kalemin kategorisi boşalır)");
  const touchCat = sale.slice(sale.indexOf("export async function touchCategoryMenus"), sale.indexOf("async function menuSignatures"));
  assert.match(touchCat, /\.where\(inArray\(s\.saleItems\.categoryId, ids\)\);\s*await touchBranchMenu\(tx, rows\.map\(\(r\) => r\.branchId\), now\);/);
  assert.doesNotMatch(touchCat, /rev/, "kategori kalemin rev'ini artırmaz");
  // Satır açan ve bağını değiştiren her yol eşitlemeden geçer (tests/satis-kalemi.test.ts): işareti o oynatır
  for (const f of ["src/server/data/product-create.ts", "src/server/site-menu/link.ts", "src/server/site-menu/sync.ts", "src/server/actions/products.ts"]) {
    assert.match(read(f), /await syncSaleItems\(tx, /, f);
  }
});

test("kilit sırası: işareti oynatan panel yazımı ürün satırına dokunmadan önce menü kilidini alır", () => {
  // Fiyat yazımı ürün satırını, satış kalemini (rev) ve şubelerin sayaç satırlarını kilitler. Çok ürünlü yazımlar
  // (toplu değişiklik, sitenin çekmesi, bağlama) menü kilidi altındadır; tek ürünlü yazım kilidi almazsa aynı satırları
  // ters sırada isteyip kilitlenebilir (kendi satırı elinde, kalemi bekler; öbürü kalemi tutar, satırı bekler)
  const before = (src: string, lock: string, write: string, label: string) => {
    const at = [src.indexOf(lock), src.indexOf(write)];
    assert.ok(at[0] > 0 && at[1] > at[0], `${label}: önce menü kilidi (${at.join(", ")})`);
  };
  const write = read("src/server/prices/write.ts");
  const local = write.slice(write.indexOf("getDb().transaction("), write.indexOf("const pos = await recordPriceChange("));
  before(local, "await lockMenu(tx);", ".update(s.products)", "bağsız ürünün fiyatı");
  const products = read("src/server/actions/products.ts");
  const recipe = products.slice(products.indexOf("export async function saveRecipe"), products.indexOf("export async function deleteProduct"));
  const recipeTx = recipe.slice(recipe.indexOf("db.transaction(async (tx) => {"));
  before(recipeTx, "await lockMenu(tx);", "await checkRecipe(tx, data);", "reçete kaydı");
  assert.ok(recipeTx.indexOf("await lockMenu(tx);") < recipeTx.indexOf("applyPushed(tx"), "siteye giden yolda da ilk kilit");
  const del = products.slice(products.indexOf("export async function deleteProduct"), products.indexOf("export async function saveCategories"));
  before(del, "await lockMenu(tx);", "await tx.delete(s.products)", "ürün silme");
  const cats = products.slice(products.indexOf("export async function saveCategories"), products.indexOf("export async function deleteCategory"));
  before(cats, "await lockMenu(tx);", "tx.update(s.categories)", "kategoriler");
  const delCat = products.slice(products.indexOf("export async function deleteCategory"));
  before(delCat, "await lockMenu(tx);", "await touchCategoryMenus(tx, [id]);", "kategori silme");
  // Çok ürünlü yazımlar ve siteye giden yol kilidi zaten ilk iş alır
  const batch = read("src/server/prices/batch.ts");
  before(batch.slice(batch.indexOf("db.transaction(async (tx) => {")), "await lockMenu(tx);", ".update(s.products)", "toplu değişiklik");
  const push = read("src/server/site-menu/push.ts");
  assert.match(push, /export async function applyPushed\([^)]*\): Promise<SaleValues> \{\s*await lockMenu\(tx\);/);
  const sync = read("src/server/site-menu/sync.ts");
  assert.match(sync, /export async function applySiteList\(.*\): Promise<AppliedList \| null> \{\s*await lockMenu\(tx\);/);
  // İşareti oynatan işlevleri çağıran dosyalar belli: yeni bir çağıran kilit sırasını da düşünmeli. Yeni ürün açan yollar
  // (insertProduct) P3'ten beri çağıranın işleminde önce menü kilidini alır (tests/hangi-subede.test.ts)
  const files = walk("src").filter((f) => f !== "src/server/menu/sale-items.ts");
  const callers = files.filter((f) => /\b(recordPriceChange|syncSaleItems|touchSaleItems|touchProductMenus|touchCategoryMenus|touchBranchMenu)\(/.test(read(f)));
  assert.deepEqual(callers.sort(), [
    "src/server/actions/products.ts",
    "src/server/asilpos/menu.ts",
    "src/server/data/product-create.ts",
    // Mağaza kataloğunun yazımları (KP-22): yalnız mağaza şubesinin sayacı, işlemin sonunda; satış kalemine ve kafenin ürün
    // satırına dokunmaz (kilit sırası: şube satırı, ürün satırları, sonra sayaç)
    "src/server/perakende/az-kalan.ts",
    "src/server/perakende/ice-aktarma.ts",
    "src/server/perakende/katalog.ts",
    // Ürünün yerinin yazılması: şube ve depo satırı paylaşımlı, sonra yer yazanların danışma kilidi, sayaç işlemin sonunda. Ürün
    // satırını değiştirmez
    "src/server/perakende/raf-kaydi.ts",
    // Ürünün son bilinen yeri: sayım uygulanınca ve deponun ya da bölümün adı, arşivi değişince yazımın işleminden sonra (elde
    // kilit yok); stok ya da iç depolar açılıp kapanınca şube satırından sonra, işlemin sonunda. Ürün satırına dokunmaz
    "src/server/perakende/raf-yeri.ts",
    // Kayıtlı stok kodlarının noktasını temizleyen komut (docs/PERAKENDE-KATALOG.md §10.17): içe aktarmanın danışma kilidi, şube
    // satırı, ürün satırları (kimlik sırasıyla), sayaç işlemin sonunda (sıra aşağıda denetlenir)
    "src/server/perakende/stok-kodu-duzeltme.ts",
    "src/server/prices/batch.ts",
    "src/server/prices/record.ts",
    "src/server/prices/write.ts",
    "src/server/site-menu/link.ts",
    "src/server/site-menu/sync.ts",
  ]);
  for (const f of ["src/server/actions/products.ts", "src/server/prices/batch.ts", "src/server/prices/write.ts", "src/server/site-menu/link.ts", "src/server/site-menu/sync.ts"]) {
    assert.match(read(f), /await lockMenu\(tx\);/, f);
  }
  const nokta = read("src/server/perakende/stok-kodu-duzeltme.ts");
  for (const f of ["stokKoduDuzeltmeUygula", "stokKoduDuzeltmeGeriAl"]) {
    const govde = nokta.slice(nokta.indexOf(`export async function ${f}(`));
    before(govde, "await aktarmaKilidi(tx, subeId);", "await subeKilitle(tx, subeId);", `${f}: aktarma, şube`);
    before(govde, "await subeKilitle(tx, subeId);", "await kilitle(tx, subeId, ", `${f}: şube, ürünler`);
    before(govde, "await kilitle(tx, subeId, ", "await kodlariYaz(tx, subeId, ", `${f}: ürünler, yazım`);
  }
  const yazim = nokta.slice(nokta.indexOf("async function kodlariYaz("));
  assert.match(yazim, /await touchBranchMenu\(tx, \[subeId\], at\);\n\}\n$/, "sayaç yazımın son işi");
});

test("bağlantı yanıtı: menu yalnız eklenir; özet (surum) yalnız bağlantı değerlerinden, menu ve platform girmez", () => {
  const route = read("src/app/api/panel/pos/baglanti/route.ts");
  // Eski alanlar önce ve değişmeden; menu ayrı, isteğe bağlı bir anahtar
  assert.match(route, /Response\.json\(\{ ok: true, \.\.\.out, \.\.\.\(dagitim \? \{ platform: dagitim \} : \{\}\), \.\.\.\(menu \? \{ menu \} : \{\}\), \.\.\.\(modpos \? \{ modpos \} : \{\}\), \.\.\.\(ozellikler \? \{ ozellikler \} : \{\}\), \.\.\.\(kimlik \? \{ kimlik \} : \{\}\), \.\.\.\(profil \? \{ profil \} : \{\}\), \.\.\.\(stok \? \{ stok \} : \{\}\), \.\.\.\(kisiler \? \{ kisiDilleri: kisiler \} : \{\}\) \}, \{ headers: NO_STORE \}\)/);
  assert.match(route, /const out = dagitilanBaglantilar\(process\.env, \{ site, sube: uzaktanSubesi \}\);/);
  // Menü okunamazsa alan gitmez, yanıt yine döner (alan yoksa kasa kipini değiştirmez)
  assert.match(route, /const menu = await baglantiMenu\(db, branchId\);/);
  const core = read("src/server/asilpos/menu.ts");
  const alan = core.slice(core.indexOf("export async function baglantiMenu"), core.indexOf("export async function writeMenuKaynagi"));
  assert.match(alan, /try \{[\s\S]*readMenuDurumu\(db, branchId, now\)[\s\S]*\} catch \(e\) \{[\s\S]*return null;/);
  // Yalnız imzadaki kasa anahtarının şubesi (sorgudaki şube değil)
  assert.ok(route.indexOf("const branchId = caller.branchId;") < route.indexOf("baglantiMenu(db, branchId)"));
  // Özetin hesabı: yalnız `baglanti` nesnesinin JSON'u (src/lib/asilpos/baglanti-dagitim.ts); dosya menüyü hiç bilmez
  const dagitim = read("src/lib/asilpos/baglanti-dagitim.ts");
  assert.match(dagitim, /createHash\("sha256"\)\.update\(JSON\.stringify\(baglanti\)\)\.digest\("hex"\)\.slice\(0, 16\)/);
  assert.doesNotMatch(dagitim, /menu|isaret|kaynak/i);
  // Sabit girdiyle sabit özet: bağlantı değerleri aynı kaldıkça kasaların `uygulanan = guncel` raporu değişmez
  const env = { ASILPOS_CLOUD_URL: "https://uzaktan.ornek.invalid", ASILPOS_CLOUD_SECRET: "c".repeat(40), ASILPOS_SITE_URL: "https://site.ornek.invalid", ASILPOS_SITE_SECRET: "s".repeat(40) };
  const a = dagitilanBaglantilar(env, { site: true });
  assert.equal(a.surum, createHash("sha256").update(JSON.stringify(a.baglanti)).digest("hex").slice(0, 16));
  assert.match(a.surum, /^[0-9a-f]{16}$/);
  assert.deepEqual(dagitilanBaglantilar(env, { site: true }), a, "aynı girdi aynı özet");
  // Paket servis özeti de menüden bağımsız (ayrı dosyada, yalnız anahtarlardan)
  assert.doesNotMatch(read("src/lib/asilpos/paket-servis.ts"), /pos-menu|menuIsaret|baglantiMenu/);
});

test("maliyet ucu: id yalnız eklenir (bağlı ürünün satış kalemi); verilmezse yanıt eskisiyle bayt bayt aynı; bağsız ürün yine yok", () => {
  const product = (o: Partial<Product> & { id: number; name: string }): Product => ({
    categoryId: 1,
    category: "Kahve",
    size: "M",
    price: 200,
    yearEndPrice: null,
    fireOverride: null,
    note: null,
    active: true,
    showOnMenu: true,
    sortOrder: 0,
    siteMenuId: null,
    siteMenuSlot: null,
    ...o,
  } as Product);
  const rows = [
    { product: product({ id: 1, name: "Latte", size: "L", siteMenuId: "mnu-0003", siteMenuSlot: "L" }), cost: 48 },
    { product: product({ id: 2, name: "Latte", size: "M", siteMenuId: "mnu-0003", siteMenuSlot: "M" }), cost: 42.1 },
    { product: product({ id: 3, name: "Mocha", size: "Tek" }), cost: 30 },
    { product: product({ id: 4, name: "Çay", size: "Tek", siteMenuId: "mnu-0001", siteMenuSlot: "M" }), cost: 0 },
  ];
  const eski = posCostItems(rows);
  for (const i of eski) assert.deepEqual(Object.keys(i), ["siteMenuId", "slot", "name", "size", "costMinor", "active"]);
  const yeni = posCostItems(rows, new Map([["mnu-0003", 184]]));
  assert.deepEqual(yeni, [
    { siteMenuId: "mnu-0001", slot: "M", name: "Çay", size: "Tek", costMinor: 0, active: true },
    { siteMenuId: "mnu-0003", slot: "L", name: "Latte", size: "L", costMinor: 4800, active: true, id: "184" },
    { siteMenuId: "mnu-0003", slot: "M", name: "Latte", size: "M", costMinor: 4210, active: true, id: "184" },
  ]);
  // id dışındaki her şey aynı: eski kasa bilinmeyen alanı atınca gördüğü liste değişmez
  assert.deepEqual(yeni.map((i) => Object.fromEntries(Object.entries(i).filter(([k]) => k !== "id"))), eski);
  assert.doesNotMatch(JSON.stringify(yeni), /Mocha/, "bağsız ürün listeye girmez (kurulu kasanın ayrıştırıcısı siteMenuId ister)");
});
