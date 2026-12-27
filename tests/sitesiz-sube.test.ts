// DS-1 (Ş-E9 panel payı; docs/planlar/disariya-satis.md §0, §2, §5): sitesiz şube seçiliyken panelin ekranlarında site,
// uygulama, web ve laffogato sözü geçmez; yeni sitesiz şube menünün kaynağı `panel` ile doğar; kasanın kurulum yanıtına
// `site` ve `kip` eklenir (yalnız ekleme). Tuzla ve Marina (siteli) seçiliyken ekranlar ve kip bugünkü gibi.
//
// Tarama: istemci bileşenleri iki kapsamla HTML'e çizilir (sitesiz şubede yasak söz yok; siteli şubede aynı bileşen site
// sözünü taşır: karşılaştırma boşa geçmesin). Sunucu sayfaları (Ürünler, ürün kartı, Site menüsü, Siparişler) veritabanı
// ister: onların kapısı kaynaktan denetlenir (kapalı kapsamda site bloğu çizilmez). Eylem, kart verisi ve kurulum yanıtı
// gerçek veritabanında: tests/menu-gecis-raporu-db.test.ts, tests/kasa-acilis-db.test.ts.
// Çalıştırma: npx tsx --test tests/sitesiz-sube.test.ts

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, test } from "node:test";

import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { siparisSubeleri, siteBagli, siteScopeVisible } from "../src/lib/branch-features";
import { ALL_BRANCHES, DEFAULT_BRANCHES } from "../src/lib/branches";
import type { MenuGecisView } from "../src/lib/menu/gecis-raporu";
import { customerMenuChoice } from "../src/lib/menu/branches";
import { MENU_KAYNAGI_PANEL_SITESIZ, MENU_KAYNAGI_SITESIZ, MENU_KAYNAGI_SITESIZ_KURULU, menuKaynagiSecenekleri, yeniSubeMenuKaynagi } from "../src/lib/menu/pos-menu";
import { POS_PRICE_REMINDER, POS_PRICE_REMINDER_SITESIZ, priceReminder, SHARED_ITEM_LABEL, SHARED_ITEM_TITLE, SHARED_PRICE_NOTE } from "../src/lib/prices/pos";
import { soldSourceTexts } from "../src/app/panel/urunler/logic";

import { turkceKaynak } from "./helpers/turkce-kaynak";

const require = createRequire(import.meta.url);
const stub = (id: string, exports: unknown) => {
  const p = require.resolve(id);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeJS.Module;
};
stub("server-only", {});
stub("next/navigation", {
  useRouter: () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }),
  usePathname: () => "/panel",
  useSearchParams: () => new URLSearchParams(""),
  redirect: () => {
    throw new Error("redirect");
  },
});

const read = turkceKaynak;

/** Ş-E9'un yasak sözleri: "site" (sitede, siteye, Sitedeki…), "uygulama", "web", "laffogato"; sözcük başında */
const YASAK = /(^|[^a-zçğıöşüA-ZÇĞİÖŞÜ])(site|uygulama|web|laffogato)/i;

/** Ekranda okunan metin: etiketler atılır, görünen ve okunan öznitelikler (title, aria-label, placeholder) kalır */
function ekranMetni(markup: string): string {
  const attrs = [...markup.matchAll(/\s(?:title|aria-label|placeholder)="([^"]*)"/g)].map((m) => m[1]);
  const text = markup.replace(/<[^>]+>/g, " ");
  return [text, ...attrs]
    .join(" ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

function html<P extends object>(component: FunctionComponent<P>, props: P): string {
  return ekranMetni(renderToStaticMarkup(createElement(component, props)));
}

function yasakYok(text: string, where: string) {
  const m = text.match(YASAK);
  assert.equal(m, null, `${where}: "${m?.[2]}" geçiyor → …${m ? text.slice(Math.max(0, (m.index ?? 0) - 60), (m.index ?? 0) + 60) : ""}…`);
}

const SITESIZ = { id: "kadikoy", name: "Kadıköy", kind: "fiziksel" as const, active: true, features: ["yemek_karti"] };
const BRANCHES = [...DEFAULT_BRANCHES.map((b) => ({ ...b, active: true })), SITESIZ];

let ProductBranchesCard: typeof import("../src/app/panel/urunler/[id]/branches-card").ProductBranchesCard;
let MenuKaynagiCard: typeof import("../src/app/panel/subeler/[id]/menu-kaynagi-card").MenuKaynagiCard;
let FeatureOff: typeof import("../src/components/panel/feature-off").FeatureOff;

before(async () => {
  ({ ProductBranchesCard } = await import("../src/app/panel/urunler/[id]/branches-card"));
  ({ MenuKaynagiCard } = await import("../src/app/panel/subeler/[id]/menu-kaynagi-card"));
  ({ FeatureOff } = await import("../src/components/panel/feature-off"));
});

// ---------------------------------------------------------------- Kural

test("siteScopeVisible: yalnız sitesiz fiziksel şube seçiliyken kapalı; Tuzla, Marina, Tümü ve online kanal bugünkü gibi", () => {
  assert.equal(siteScopeVisible(ALL_BRANCHES, BRANCHES), true, "Tümü");
  assert.equal(siteScopeVisible("tuzla", BRANCHES), true, "Tuzla siteli");
  assert.equal(siteScopeVisible("marina", BRANCHES), true, "Marina siteli");
  assert.equal(siteScopeVisible("online", BRANCHES), true, "online kanal");
  assert.equal(siteScopeVisible("kadikoy", BRANCHES), false, "sitesiz şube");
  assert.equal(siteScopeVisible("yok-boyle", BRANCHES), true, "kütükte olmayan kapsam bugünkü gibi");
  // Tek soru siteBagli: özelliği okunmamış satır (eski okuyucu) site bağı taşımaz
  assert.equal(siteScopeVisible("bodrum", [{ id: "bodrum", kind: "fiziksel", active: true, features: null }]), false);
  assert.ok(BRANCHES.filter((b) => b.kind === "fiziksel").every((b) => siteScopeVisible(b.id, BRANCHES) === siteBagli(b)));
});

test("yeni şubenin ilk kipi: sitesiz fiziksel şube panel; siteli şube ve online kanal yazılmaz (varsayılan site kalır)", () => {
  assert.equal(yeniSubeMenuKaynagi({ kind: "fiziksel", site: false }), "panel");
  assert.equal(yeniSubeMenuKaynagi({ kind: "fiziksel", site: true }), null);
  assert.equal(yeniSubeMenuKaynagi({ kind: "online", site: false }), null);
  // Şube ekleme eylemi yeni satırın özelliğiyle (sütunun varsayılanı, 0102) ve şube satırıyla aynı işlemde yazar
  const action = read("src/server/actions/branches.ts");
  const create = action.slice(action.indexOf("export async function createBranch("), action.indexOf("async function assertBranchEmailFree("));
  const steps = [
    "const kip = await db.transaction(async (tx) => {",
    ".insert(s.branches)",
    ".returning({ id: s.branches.id, kind: s.branches.kind, active: s.branches.active, features: s.branches.features });",
    "return yeniSubeKipiniYaz(tx, { id: row.id, kind: row.kind, site: siteBagli(row) }, me.name);",
    'if (kip) await logActivity(me, "Menünün kaynağı"',
  ];
  const at = steps.map((x) => create.indexOf(x));
  assert.ok(at.every((i, k) => i > 0 && (k === 0 || i > at[k - 1])), `sıra: ${steps.join(" → ")} (${at.join(", ")})`);
  // Yazım kip eyleminin tek yazım işlevinden geçer (kilit, ayar, menü işareti); başka eylem dosyası çağırmaz
  const menu = read("src/server/asilpos/menu.ts");
  assert.match(menu, /export async function yeniSubeKipiniYaz\([\s\S]*?const kip = yeniSubeMenuKaynagi\(branch\);\s*if \(!kip\) return null;\s*await writeMenuKaynagi\(tx, branch\.id, kip, by\);/);
  assert.equal(action.split("yeniSubeKipiniYaz(").length - 1, 1, "yalnız şube eklemede");
});

test("kurulum yanıtı: site ve kip üst düzeyde, yalnız ekleme; bağlantı listesine (kasanın ayarlar dosyası) girmez", () => {
  const kurulum = read("src/server/asilpos/kurulum.ts");
  assert.match(kurulum, /return \{ site: siteBagli\(branch\), \.\.\.\(menu \? \{ kip: menu\.kaynak \} : \{\}\) \};/);
  assert.match(kurulum, /body: \{ ok: true, sube: \{ id: branch\.id, ad: branch\.name \}, baglanti, \.\.\.\(personel \? \{ personel \} : \{\}\), \.\.\.kipi, \.\.\.kimlik, \.\.\.kurulumProfili\(branch\) \}/);
  // Kip okunamazsa alan gitmez, kod harcanmış olsa da yanıt döner (baglantiMenu hata fırlatmaz)
  assert.match(read("src/server/asilpos/menu.ts"), /export async function baglantiMenu[\s\S]*?catch \(e\) \{[\s\S]*?return null;/);
  const acilis = read("src/server/asilpos/acilis.ts");
  // TUT-1 PR-4: kimlik DS-1 alanlarının ardından, yalnız ekleme (üst düzey isletme yok)
  assert.match(acilis, /const kipi = await kurulumKipi\(db, branch\);[\s\S]*?const kimlik = await kurulumKimligi\(db, branch\.id\);\s*return \{ status: 200, body: \{ ok: true, sube: \{ id: branch\.id, ad: branch\.name \}, baglanti, \.\.\.\(personel \? \{ personel \} : \{\}\), \.\.\.kipi, \.\.\.kimlik, \.\.\.kurulumProfili\(branch\) \} \};/);
  // KP-3: profil en sonda, yalnız varsayılan dışı şubede (kurulumProfili varsayılan profilde boş nesne; tests/kasa-profili.test.ts)
  assert.match(kurulum, /export function kurulumProfili\(branch: ProfilSubesi\): \{ profil\?: KasaProfili \} \{\s*const profil = kasaProfili\(branch\);\s*return profil \? \{ profil \} : \{\};\s*\}/);
  // Kurulum bağlantıları (kasanın beyaz listesindeki adlar) değişmedi: yeni alan oraya girmez
  assert.doesNotMatch(read("src/lib/asilpos/kurulum.ts"), /\bkip\b|out\.site|SITE_KIP/);

  // Bugünkü kasanın okuması (kasa deposu server/sync/kurulum-kodu.ts › readRedeemAnswer): yalnız ok, sube, baglanti;
  // bilinmeyen üst düzey alan atılır. Aynı okumanın kopyası: yeni yanıt eski kasada aynı sonucu verir
  const oku = (json: Record<string, unknown>) => {
    const sube = json.sube as { id: string; ad: string };
    return json.ok === true && sube ? { sube: { id: sube.id, ad: sube.ad.trim() }, edits: { ...(json.baglanti as Record<string, string>) } } : null;
  };
  const eski = { ok: true, sube: { id: "kadikoy", ad: "Kadıköy" }, baglanti: { LAFMALIYET_URL: "https://ladmin.ornek.invalid", LAFMALIYET_SYNC_SECRET: "x".repeat(40) } };
  assert.deepEqual(oku({ ...eski, site: false, kip: "panel" }), oku(eski));
});

test("menünün kaynağı: sitesiz şube kasası kurulu değilse panel raporsuz; kurulu kasada bugünkü gibi kapalı; siteli şube aynı", () => {
  const panel = (site: boolean, raporsuz: boolean) => menuKaynagiSecenekleri(site, raporsuz).find((o) => o.kaynak === "panel")!;
  assert.equal(panel(false, true).disabled, null);
  assert.notEqual(panel(false, false).disabled, null);
  assert.deepEqual(menuKaynagiSecenekleri(true, true), menuKaynagiSecenekleri(true, false), "Tuzla ve Marina'nın seçenekleri raporsuzluktan etkilenmez");
  // Eylem ve kart aynı kuralı çağırır
  const action = read("src/server/actions/menu-kaynagi.ts");
  assert.match(action, /const raporsuz = !site && panelRaporsuz\(site, \(await loadKasaDurumu\(branch\.id\)\)\.durum === "kurulu"\);/);
  assert.match(action, /if \(d\.kaynak === "panel" && raporsuz\) \{[\s\S]*?\} else if \(d\.kaynak === "panel"\) \{\s*const rapor = await readGecisRaporu\(tx, branch\.id\);/);
  assert.match(read("src/server/asilpos/menu-rapor.ts"), /opts\.site \? Promise\.resolve\(null\) : loadKasaDurumu\(branchId, db, now\)/, "siteli şubede kasa durumu okunmaz");
});

// ---------------------------------------------------------------- Tarama: istemci bileşenleri

const view = (o: Partial<MenuGecisView> = {}): MenuGecisView => ({
  branchId: "kadikoy",
  kaynak: "site",
  isaret: "0.0",
  kasa: null,
  rapor: null,
  panelEngeli: null,
  raporsuz: true,
  now: "2026-12-01T10:00:00.000Z",
  ...o,
});

test("tarama: Şube ayarları › Menünün kaynağı sitesiz şubede site sözü taşımaz (her kipte, kasa kurulu ya da değil)", () => {
  for (const kaynak of ["site", "panel"] as const) {
    for (const raporsuz of [true, false]) {
      const kasa = kaynak === "panel" ? { uygulanan: "0.0", kip: "panel" as const, at: "2026-12-01T09:00:00.000Z" } : null;
      yasakYok(html(MenuKaynagiCard, { view: view({ kaynak, raporsuz, kasa }), branchName: "Kadıköy", site: false }), `kip ${kaynak}, raporsuz ${raporsuz}`);
    }
  }
  // Raporsuzken "Menüyü tamamen panelden al" (eski adı "Panel'e al") açık; kasa kuruluyken kapalı ve nedeni yazılı
  const acik = renderToStaticMarkup(createElement(MenuKaynagiCard, { view: view(), branchName: "Kadıköy", site: false }));
  assert.match(acik, /<button[^>]*>Menüyü tamamen panelden al<\/button>/, "panel düğmesi açık");
  const kapali = renderToStaticMarkup(createElement(MenuKaynagiCard, { view: view({ raporsuz: false }), branchName: "Kadıköy", site: false }));
  assert.match(kapali, /<button[^>]*disabled=""[^>]*>Menüyü tamamen panelden al<\/button>/, "kasa kurulu: kapalı");
  // Karşılaştırma: siteli şubenin kartı bugünkü gibi site sözünü ve geçiş raporunu taşır
  const siteli = html(MenuKaynagiCard, { view: view({ branchId: "marina", raporsuz: false, panelEngeli: "Önce geçiş dönemine alın" }), branchName: "Marina", site: true });
  assert.match(siteli, /laffogato\.net \(bugünkü gibi\)/);
  assert.match(siteli, /Kasanın geçiş raporu/);
});

test("tarama: ürün kartı › Satıldığı şubeler sitesiz şube seçiliyken site sözü taşımaz; siteli kapsamda aynı", () => {
  const info = (o: { bound: boolean; customerSwitch: boolean; siteVisible?: boolean }) => ({
    productId: 1,
    saleItemId: 1,
    name: "Latte",
    bound: o.bound,
    siteVisible: o.siteVisible,
    customerSwitch: o.customerSwitch,
    homeName: "Tuzla",
    base: { M: 190, L: 0 },
    defaultEffective: "2026-12-02T02:00:00.000Z",
    now: "2026-12-01T10:00:00.000Z",
    branches: [
      { id: "tuzla", name: "Tuzla", member: true, onMenu: true, customerMenu: true, customerListed: null, price: { M: 190, L: 0, from: null }, rows: [] },
      { id: "marina", name: "Marina", member: true, onMenu: true, customerMenu: false, customerListed: o.customerSwitch && o.siteVisible !== false ? true : null, price: null, rows: [] },
      { id: "kadikoy", name: "Kadıköy", member: true, onMenu: true, customerMenu: false, customerListed: null, price: { M: 190, L: 0, from: null }, rows: [] },
    ],
  });
  for (const bound of [true, false]) {
    yasakYok(html(ProductBranchesCard, { info: info({ bound, customerSwitch: false, siteVisible: false }) }), `sitesiz kapsam, bağlı ${bound}`);
  }
  // Siteli kapsam (bugünkü): bağlı üründe ve "Müşteri menüsünde" satırında site sözü var
  assert.match(html(ProductBranchesCard, { info: info({ bound: true, customerSwitch: true }) }), /laffogato\.net'e bağlı ürün/);
  assert.match(html(ProductBranchesCard, { info: info({ bound: false, customerSwitch: false }) }), /hayır \(siteye bağlı değil\)/);
});

/** "Satıldığı şubeler"in tek şubelik kartı; `satir` kartın yalnız şube satırının metni (fiyat, düğmeler, anahtar) */
type KartSubesi = Parameters<typeof ProductBranchesCard>[0]["info"]["branches"][number];
const kart = (sube: Partial<KartSubesi>, o: { bound?: boolean; L?: number } = {}) => ({
  info: {
    productId: 1,
    saleItemId: 1,
    name: "Latte",
    bound: o.bound ?? false,
    siteVisible: false,
    base: { M: 190, L: o.L ?? 0 },
    defaultEffective: "2026-12-02T02:00:00.000Z",
    now: "2026-12-01T10:00:00.000Z",
    branches: [{ id: "x", name: "X", member: true, onMenu: true, customerMenu: false, customerListed: null, price: null, rows: [], ...sube }],
  },
});
const satir = (...a: Parameters<typeof kart>) => html(ProductBranchesCard, kart(...a)).replace(/^.*şubede menüde/, "").trim();
const DUN = "2026-11-30T02:00:00.000Z";
/** Anı gelmemiş satırlar: yarın M fiyatı (kendi L'si yok), öbür gün "tabana dön" */
const planli = (priceMinor: number) => [
  { priceMinor, priceMinorL: 0, effectiveFrom: "2026-12-02T02:00:00.000Z" },
  { priceMinor: null, priceMinorL: 0, effectiveFrom: "2026-12-03T02:00:00.000Z" },
];

test("ürün kartı › Satıldığı şubeler: para birimi başka şubede lira tabanı ve fiyat düğmesi yok, kendi fiyatı kendi para biriminde", () => {
  const mombasa = { id: "mombasa", name: "Mombasa", para: "KES" };
  // Fiyatı yok; oradan çıkarma anahtarı açık
  assert.equal(satir(mombasa), "Mombasa fiyat girilmemiş Menüde Latte Mombasa menüsünde Menüde");
  assert.doesNotMatch(renderToStaticMarkup(createElement(ProductBranchesCard, kart(mombasa))), /role="switch"[^>]* disabled=""/);
  // Kendi fiyatı; tabanın L'si (220 ₺) ne fiyatta ne planlı satırda
  const kendi = satir({ ...mombasa, price: { M: 450, L: 0, from: DUN }, rows: planli(48_000) }, { L: 220 });
  assert.match(kendi, /^Mombasa 450 KES 30 Kasım 05:00'ten 2 Aralık 05:00 480 KES İptal 3 Aralık 05:00 kendi fiyatı biter İptal Menüde /);
  assert.doesNotMatch(kendi, /₺|taban|220/);
  assert.match(satir({ ...mombasa, price: { M: 450, L: 520, from: DUN } }, { L: 220 }), /^Mombasa 450 KES \/ 520 KES /);
});

test("ürün kartı › Satıldığı şubeler: Türk lirası şubelerinin satırı bugünkü gibi (taban, tabandan gelen L, okunamayan fiyat, düğme)", () => {
  const tuzla = { id: "tuzla", name: "Tuzla", price: { M: 190, L: 220, from: null } };
  assert.equal(satir(tuzla, { L: 220 }), "Tuzla 190 ₺ / 220 ₺ taban Şube fiyatı Menüde Latte Tuzla menüsünde Menüde");
  const marina = satir({ name: "Marina", price: { M: 205, L: 220, from: DUN }, rows: planli(21_000) }, { L: 220 });
  assert.match(marina, /^Marina 205 ₺ \/ 220 ₺ 30 Kasım 05:00'ten 2 Aralık 05:00 210 ₺ \/ 220 ₺ İptal 3 Aralık 05:00 tabana döner İptal Şube fiyatı Menüde /);
  assert.equal(satir({ name: "Marina" }, { bound: true }), "Marina — Menüde Latte Marina menüsünde Menüde");
});

test("tarama: Siparişler'in 'bu şubede kullanılmıyor' ekranı site sözü taşımaz", () => {
  const on = BRANCHES.filter((b) => b.kind === "fiziksel" && b.id !== "kadikoy").map((b) => ({ id: b.id, name: b.name }));
  for (const admin of [true, false]) yasakYok(html(FeatureOff, { title: "Siparişler bu şubede kullanılmıyor", path: "/panel/siparisler", on, locked: false, admin }), `yönetici ${admin}`);
  const page = read("src/app/panel/siparisler/page.tsx");
  const m = page.match(/if \(!site\) return <PageHeader [^>]*description="([^"]+)"/);
  assert.ok(m);
  yasakYok(m[1], "Siparişler açıklaması");
  // Sitesiz şubede siteye istek gitmez: kapı, Tükenenler ve sipariş okumasından önce
  const content = page.slice(page.indexOf("async function SiparislerContent()"));
  const gate = content.indexOf("if (!siteScopeVisible(scoped.scope, scoped.branches)) {");
  assert.ok(gate > 0 && gate < content.indexOf("loadSoldOut()") && gate < content.indexOf("siteLinkSecret()"));
  assert.match(content.slice(gate, content.indexOf("loadSoldOut()")), /<SiparislerHeader role=\{user\.role\} site=\{false\} \/>/);
});

test("tarama: metinler (satış adedinin kaynağı, fiyat bildirimi, Yeni ürün'ün müşteri menüsü) sitesiz kapsamda site sözü taşımaz", () => {
  for (const kasa of ["Eski kasa", "AsilPOS", "Eski kasa / AsilPOS"]) {
    for (const t of Object.values(soldSourceTexts(false, kasa))) yasakYok(t, `satış kaynağı ${kasa}`);
    // Siteli kapsamda metin bugünküyle bayt bayt aynı
    assert.deepEqual(soldSourceTexts(true, kasa), {
      inReport: "satış raporunda ve laffogato.net online siparişlerinde",
      kasaPlus: `${kasa} ve laffogato.net online`,
      fromReport: `Satış raporundan (${kasa}) ve laffogato.net online siparişlerinden`,
    });
  }
  for (const site of [true, false]) {
    for (const posPending of [true, false]) {
      for (const kasa of ["Eski kasa", "AsilPOS"] as const) {
        const r = { site, posPending, kasa };
        const t = priceReminder(r, { siteVisible: false });
        if (t) yasakYok(t, JSON.stringify(r));
        assert.equal(priceReminder(r, { siteVisible: true }), priceReminder(r), "siteli kapsamda bugünkü bildirim");
      }
    }
  }
  assert.equal(priceReminder({ site: false, posPending: true, kasa: "AsilPOS" }, { siteVisible: false }), POS_PRICE_REMINDER_SITESIZ);
  // Ortak (siteye bağlı) ürün: yazım öbür şubelere de gitti; bildirim yan etkiyi site sözü geçmeden söyler (inceleme bulgusu)
  assert.equal(priceReminder({ site: true, posPending: true, kasa: "Eski kasa" }, { siteVisible: false }), `${SHARED_PRICE_NOTE} ${POS_PRICE_REMINDER}`);
  assert.equal(priceReminder({ site: true, posPending: false, kasa: "AsilPOS" }, { siteVisible: false }), SHARED_PRICE_NOTE);
  assert.equal(priceReminder({ site: true, posPending: false, kasa: "Eski kasa" }, { siteVisible: false }), SHARED_PRICE_NOTE);
  assert.equal(priceReminder({ site: false, posPending: false, kasa: "Eski kasa" }, { siteVisible: false }), null, "bağsız üründe ortaklık sözü yok");
  for (const t of [SHARED_PRICE_NOTE, SHARED_ITEM_LABEL, SHARED_ITEM_TITLE]) yasakYok(t, "ortak ürün metni");
  // Yeni ürün: sitesiz kapsamda hiçbir şube "site şubesi" sayılmaz → müşteri menüsü seçeneği ve cümlesi yok
  const branches = BRANCHES.filter((b) => b.kind === "fiziksel").map((b) => ({ id: b.id, name: b.name, site: false }));
  for (const selected of [["kadikoy"], ["marina"], ["tuzla", "marina", "kadikoy"]]) {
    for (const createBranches of [true, false]) assert.deepEqual(customerMenuChoice({ selected, branches, homeBranch: "tuzla", createBranches }), { kind: "hidden" });
  }
});

// ---------------------------------------------------------------- Tarama: sunucu sayfalarının kapısı

test("sunucu sayfaları: Ürünler, ürün kartı ve Site menüsü kapalı kapsamda site bloğunu çizmez", () => {
  const list = read("src/app/panel/urunler/page.tsx");
  assert.match(list, /const siteVisible = siteScopeVisible\(scope, branchList\);/);
  // Site menüsü düğmesi yalnız görünürken; başlığındaki laffogato.net metinleri bloğun içinde
  const open = list.indexOf("{siteVisible ? (");
  const close = list.indexOf(") : null}", open);
  assert.ok(open > 0 && list.indexOf('href="/panel/urunler/site"') > open && list.indexOf('href="/panel/urunler/site"') < close);
  const disarida = (list.slice(0, open) + list.slice(close))
    .split("\n")
    .filter((l) => !/^\s*(\/\/|\*|\/\*\*|\{\/\*)/.test(l))
    .join("\n");
  assert.doesNotMatch(disarida, /laffogato\.net/, "kapının dışında laffogato.net metni yok (yalnız yorumlarda)");
  assert.match(list, /site: siteVisible && \(site\.configured \|\| link\) \?/, "satırın site işareti");
  assert.match(list, /const newSite: NewProductSite \| null = !siteVisible \|\| siteOption\.kind === "hidden" \? null :/, "Yeni ürün'ün müşteri menüsü");
  assert.match(list, /site: siteVisible && hasFeature\(b, "site"\)/, "Yeni ürün'ün şubeleri");
  assert.match(list, /siteConfigured=\{siteVisible && site\.configured\}\s*siteVisible=\{siteVisible\}/);
  assert.match(list, /salesMissing=\{[^}]*\}\s*siteVisible=\{siteVisible\}/, "zam önerisinin bildirimi");

  const card = read("src/app/panel/urunler/[id]/page.tsx");
  assert.match(card, /const siteVisible = siteScopeVisible\(scope, branchList\);/);
  assert.match(card, /site=\{\s*siteVisible\s*\?\s*\{/, "site kartı yalnız görünürken");
  assert.match(card, /listed: siteVisible && siteLinks\.configured && siteLinks\.state\.writesListed/);
  assert.match(card, /siteVisible: ctx\.siteVisible,/);
  const editor = read("src/app/panel/urunler/[id]/recipe-editor.tsx");
  assert.match(editor, /const siteVisible = site !== null;/);
  assert.match(editor, /siteVisible && saved\.site\?\.visibility \?/);
  assert.match(editor, /siteVisible && saved\.site && forced\.length \?/);
  // Site kartı ve site notları zaten `site` verilmezse çizilmez
  assert.match(editor, /\{site && \(site\.configured \|\| site\.link\) \? \(/);

  const siteMenu = read("src/app/panel/urunler/site/page.tsx");
  assert.match(siteMenu, /if \(!siteScopeVisible\(kapsam, subeler\)\) redirect\("\/panel\/urunler"\);/);
  assert.ok(siteMenu.indexOf('redirect("/panel/urunler")') < siteMenu.indexOf("syncSiteMenu("), "siteye istek gitmeden döner");
});

test("sitesiz kapsamda ortak (siteye bağlı) ürün: yazım öbür şubelere gider, liste, ürün kartı ve bildirim bunu site sözü geçmeden söyler", () => {
  // Liste: sitesiz şubede bağlı ürün görünür (inBranchList); site işareti yerine "Ortak" işareti
  const list = read("src/app/panel/urunler/page.tsx");
  assert.match(list, /shared: !siteVisible && !!link,/);
  const table = read("src/app/panel/urunler/products-table.tsx");
  assert.match(table, /\{r\.shared && !r\.site && !compact \? <SharedMark \/> : null\}/, "geniş satır");
  assert.match(table, /\{r\.shared && !r\.site \? <SharedMark \/> : null\}/, "telefon kartı");
  assert.match(table, /<Badge tone="gray" title=\{SHARED_ITEM_TITLE\}>\s*\{SHARED_ITEM_LABEL\}\s*<\/Badge>/);
  // Fiyat hücresi ve zam önerisi priceReminder'ı siteVisible ile çağırır: ortak üründe SHARED_PRICE_NOTE (yukarıda)
  assert.match(table, /priceReminder\(res\.data, \{ siteVisible \}\)/);
  assert.match(read("src/app/panel/urunler/price-impact-panel.tsx"), /priceReminder\(r\.data, \{ siteVisible \}\)/);
  // Ürün kartı: sayfa ortaklığı verir; onay penceresi (Menüde pasif yap, sil) ve kayıt bildirimi yan etkiyi söyler
  assert.match(read("src/app/panel/urunler/[id]/page.tsx"), /shared=\{!siteVisible && !!link\}/);
  const editor = read("src/app/panel/urunler/[id]/recipe-editor.tsx");
  const pasif = editor.match(/\{active && showOnMenu && !site && shared \? "([^"]+)" : null\}/);
  const sil = editor.match(/\{!site && shared \? "([^"]+)" : null\}/);
  const kayit = editor.match(/!siteVisible && saved\.site\?\.visibility \? `([^`]+)` : null,/);
  const zorla = editor.match(/!siteVisible && saved\.site && forced\.length \? `([^`]+)` : null,/);
  for (const [m, where] of [[pasif, "pasif onayı"], [sil, "silme onayı"], [kayit, "kayıt bildirimi"], [zorla, "kendiliğinden değişen anahtarlar"]] as const) {
    assert.ok(m, where);
    assert.match(m[1], /ortak/i, `${where}: yan etki söyleniyor`);
    yasakYok(m[1].replace(/\$\{[^}]*\}/g, " "), where);
  }
  assert.match(pasif![1], /Tükendi/);
});

test("Siparişler: 'bu şubede kullanılmıyor' ekranı sitesiz şubeyi 'açık olduğu şubeler' arasında saymaz (garson açılmış olsa da)", () => {
  const branches = [
    { id: "tuzla", name: "Tuzla", kind: "fiziksel", active: true, features: ["site", "siparis", "garson"] },
    { id: "marina", name: "Marina", kind: "fiziksel", active: true, features: ["site", "garson"] },
    { id: "kadikoy", name: "Kadıköy", kind: "fiziksel", active: true, features: ["yemek_karti", "garson", "siparis"] },
    { id: "eski", name: "Eski", kind: "fiziksel", active: false, features: ["site", "siparis"] },
  ] as const satisfies readonly { id: string; name: string; kind: "fiziksel"; active: boolean; features: readonly string[] }[];
  assert.deepEqual(siparisSubeleri(branches).map((b) => b.id), ["tuzla", "marina"]);
  const page = read("src/app/panel/siparisler/page.tsx");
  assert.match(page, /const acik = siparisSubeleri\(scoped\.branches\);/);
});

test("menünün kaynağı: kasası kurulu sitesiz şubede karma'nın nedeni kapalı panel yolunu göstermez", () => {
  const neden = (raporsuz: boolean) => menuKaynagiSecenekleri(false, raporsuz).find((o) => o.kaynak === "karma")!.disabled;
  assert.equal(neden(true), MENU_KAYNAGI_SITESIZ, "panel açıkken: menü panele alınır");
  assert.equal(neden(false), MENU_KAYNAGI_SITESIZ_KURULU, "kasa kurulu: yalnız geçiş dönemi yok");
  assert.equal(menuKaynagiSecenekleri(false, false).find((o) => o.kaynak === "panel")!.disabled, MENU_KAYNAGI_PANEL_SITESIZ);
  yasakYok(MENU_KAYNAGI_SITESIZ_KURULU, "karma nedeni");
  // Siteli şube (Tuzla, Marina): karma açık, değişmedi
  for (const r of [true, false]) assert.equal(menuKaynagiSecenekleri(true, r).find((o) => o.kaynak === "karma")!.disabled, null);
});
