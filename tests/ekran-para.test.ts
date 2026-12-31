// Ekranların para birimi boyutu (P3; src/lib/ekran-para.ts; docs/SUBE.md › Şube tipine göre ekranlar › Para birimi):
//
// kayıt      src/app/panel altındaki her sayfa ve menüdeki, alt menüdeki, paletteki, sekmelerdeki her hedef sınıf kaydında.
//            Yeni sayfa sınıfsız eklenirse bu test düşer.
// tarama     "parasiz" ekranın sayfası ve KULLANDIĞI yerel kod (simge düzeyinde içe aktarma ağacı; tests/helpers/para-agaci.ts)
//            tl ailesine ulaşmaz, "₺" / " TL" yazmaz. "hazir" listesinde bugün yalnız mağazanın Ürünler, Ürün bul
//            (KP-23), Stok özeti (KP-24a) ve sayım (KP-24b) ekranları var; listedeki her ekranın ağacı tl ailesini içe aktarmaz.
// kapı       Her "para" ekranının sayfası sunucuda kapılı (EkranKapisi ya da tipKapisi); tutar yazan eylemler
//            paraAcikOlmali / ekranAcikOlmali ile reddeder.
// menü       Para birimi Türk lirası olmayan şube seçiliyken ağaç, palet, alt menü ve sekmeler para ekranı göstermez; hiç
//            ekranı kalmayan grup başlığıyla düşer. Tuzla, Marina ve "Tümü"de menü KP-10'un altınıyla aynı.
// düğmeler   Kapalı ekranın şube düğmeleri yalnız ekranın gerçekten açık olduğu şubelere götürür.
// ayarlar    Şube ayarları'nda para gösteren kart yok; kasa raporu alıcıları kartının deneme e-postası yabancı şubede yok.
// açıklar    Zil, asistan, MCP ve dışa aktarım bu kapının dışında (P5, P6, P8): bugünkü durum belgelenir.
//
// Çalıştırma: npx tsx --test tests/ekran-para.test.ts

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { before, test } from "node:test";

import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  BOTTOM_NAV,
  BOTTOM_SPARES,
  bottomNavFor,
  FEATURE_SCREENS,
  NAV_FOOTER,
  NAV_GROUPS,
  NAV_TREE,
  navTreeFor,
  paletSayfalari,
  paraAgaci,
  screenFeatureOn,
  SECTION_TABS,
  sectionTabsFor,
} from "../src/components/panel/nav";
import { BRANCH_FEATURE_IDS, featureInScope, kapsamParaBirimi, kapsamSubeTipi } from "../src/lib/branch-features";
import { ALL_BRANCHES, type BranchRow } from "../src/lib/branches";
import type { Role } from "../src/lib/constants";
import {
  anaParaBiriminde,
  EKRAN_PARA_SINIFI,
  ekranKalibi,
  ekranParadaAcik,
  ekranParaKaydi,
  ekranParaSinifi,
  PARA_HAZIR,
  PARA_KAPALI_BASLIK,
  paraKapaliHatasiMetni,
} from "../src/lib/ekran-para";
import { TIPLI_EKRANLAR } from "../src/lib/sube-tipi";
import { bulguMetni, paraAgaci as paraAgaciTara, tlIceAktaranlar } from "./helpers/para-agaci";
import { yalinKaynak } from "./helpers/yalin-kaynak";

const root = join(__dirname, "..");
const read = (p: string) => yalinKaynak(p);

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

function html<P extends object>(component: FunctionComponent<P>, props: P): string {
  return renderToStaticMarkup(createElement(component, props)).replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

let FeatureOff: typeof import("../src/components/panel/feature-off").FeatureOff;
let ekranAcikSubeler: typeof import("../src/server/ekran-tipi").ekranAcikSubeler;
let AsilposBranchCard: typeof import("../src/components/sube-islemleri/kasa-anahtari").AsilposBranchCard;
let CashSettingsCard: typeof import("../src/app/panel/kasa/cash-settings").CashSettingsCard;

before(async () => {
  ({ FeatureOff } = await import("../src/components/panel/feature-off"));
  ({ ekranAcikSubeler } = await import("../src/server/ekran-tipi"));
  ({ AsilposBranchCard } = await import("../src/components/sube-islemleri/kasa-anahtari"));
  ({ CashSettingsCard } = await import("../src/app/panel/kasa/cash-settings"));
});

// ---------------------------------------------------------------- Şubeler

const profil = { country: "TR", currency: "TRY", businessType: "kafe", sector: null, locale: "tr", ownership: "kendi" } as const;
const tuzla: BranchRow = { id: "tuzla", name: "Tuzla", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 0, features: ["karaoke", "siparis", "garson", "yemek_karti", "site"], ...profil };
const marina: BranchRow = { id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 1, features: ["siparis", "garson", "yemek_karti", "site"], ...profil };
const online: BranchRow = { id: "online", name: "laffogato.net", kind: "online", posSource: "yok", active: true, openedOn: null, sortOrder: 2 };
/** Kenya perakende (KES) */
const nairobi: BranchRow = {
  id: "nairobi",
  name: "Nairobi",
  kind: "fiziksel",
  posSource: "asilpos",
  active: true,
  openedOn: null,
  sortOrder: 4,
  features: ["barkod", "varyant", "stok", "iade", "mobilpara"],
  country: "KE",
  currency: "KES",
  businessType: "perakende",
  sector: "ev_yasam",
  locale: "en",
};
/** Kenya kafe (KES): tipte kafe ekranları açık, para biriminde kapalı */
const mombasa: BranchRow = { ...marina, id: "mombasa", name: "Mombasa", sortOrder: 5, features: ["karaoke", "siparis"], country: "KE", currency: "KES", locale: "en" };
const BRANCHES = [tuzla, marina, online, nairobi, mombasa];
const ROLES = ["admin", "manager", "staff"] as const;

/** Kenar çubuğunun yaptığını yapar (sidebar.tsx): özellikler, tip ve para birimi kapsamdan */
function menuOf(scope: string, branches: readonly BranchRow[], role: Role) {
  const features = BRANCH_FEATURE_IDS.filter((f) => featureInScope(f, scope, branches));
  const tip = kapsamSubeTipi(scope, branches);
  const para = kapsamParaBirimi(scope, branches);
  const allowed = (i: { roles: readonly string[]; href: string }) => i.roles.includes(role) && screenFeatureOn(i.href, features, tip) && ekranParadaAcik(i.href, para, tip);
  const tree = paraAgaci(navTreeFor(role, features, tip), para, tip);
  return {
    features,
    tree: tree.map((x) => ({ id: x.id, label: x.label, href: x.href ?? null, children: x.children?.map((c) => ({ id: c.id, label: c.label, href: c.href })) ?? null })),
    bottom: [false, true].map((assistant) => bottomNavFor(role, { assistant, features, tip, para }).map((i) => i.id + "|" + (i.href ?? ""))),
    // Kenar çubuğunun paleti (paletSayfalari): menü grupları, alt satır ve kapısı açıksa mağaza ekranları (KP-49)
    palette: paletSayfalari(allowed).map((i) => i.href),
    tabs: Object.fromEntries(Object.keys(SECTION_TABS).map((s) => [s, sectionTabsFor(s as keyof typeof SECTION_TABS, role, tip, para).map((t) => t.href)])),
  };
}
const short = (t: ReturnType<typeof menuOf>["tree"]) => t.map((x) => (x.children ? `${x.id}:${x.label}[${x.children.map((c) => c.id).join(",")}]` : `${x.id}:${x.label}`));

// ---------------------------------------------------------------- Kayıt

/** src/app/panel altındaki sayfaların yol kalıpları ("/panel/urunler/[id]") */
function sayfaKaliplari(): { kalip: string; dosya: string }[] {
  const out: { kalip: string; dosya: string }[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (e === "page.tsx") {
        const rel = relative(join(root, "src", "app"), d).split("\\").join("/");
        out.push({ kalip: `/${rel}`.replace(/\/\([^)]+\)/g, ""), dosya: relative(root, p).split("\\").join("/") });
      }
    }
  };
  walk(join(root, "src", "app", "panel"));
  return out.sort((a, b) => a.kalip.localeCompare(b.kalip));
}

test("kayıt: src/app/panel altındaki her sayfa sınıf kaydında, kayıtta sayfası olmayan kalıp yok", () => {
  const sayfalar = sayfaKaliplari();
  assert.ok(sayfalar.length >= 59, `sayfa sayısı ${sayfalar.length}`);
  for (const { kalip, dosya } of sayfalar) assert.ok(EKRAN_PARA_SINIFI[kalip], `${dosya} (${kalip}) sınıf kaydında yok: src/lib/ekran-para.ts EKRAN_PARA_SINIFI'na "parasiz" ya da "para" olarak ekleyin`);
  const kaliplar = new Set(sayfalar.map((s) => s.kalip));
  for (const k of Object.keys(EKRAN_PARA_SINIFI)) assert.ok(kaliplar.has(k), `${k}: kayıtta var, sayfası yok`);
});

test("kayıt: menüdeki, alt menüdeki, paletteki, sekmelerdeki ve kapılardaki her hedef bir kayda düşer", () => {
  const hedefler = new Set<string>([
    ...NAV_GROUPS.flatMap((g) => g.items.map((i) => i.href)),
    ...NAV_FOOTER.map((i) => i.href),
    ...NAV_TREE.flatMap((n) => [n.href, ...(n.children ?? []).map((c) => c.href)].filter((h): h is string => !!h)),
    ...Object.values(BOTTOM_NAV).flatMap((l) => l.map((i) => i.href).filter((h): h is string => !!h)),
    ...Object.values(BOTTOM_SPARES).flatMap((l) => l.map((i) => i.href).filter((h): h is string => !!h)),
    ...Object.values(SECTION_TABS).flatMap((l) => l.map((t) => t.href)),
    ...FEATURE_SCREENS.map((f) => f.href),
    ...TIPLI_EKRANLAR.map((e) => e.href),
    // Paletin kayıt araması (src/server/data/search.ts): ürün kartı, hammadde araması, tedarikçi
    "/panel/urunler/12",
    "/panel/hammaddeler?ara=S%C3%BCt",
    "/panel/tedarikciler/sutas",
  ]);
  for (const h of hedefler) assert.ok(ekranKalibi(h), `${h}: sınıf kaydında karşılığı yok`);
  // Kalıp çözümü: sorgu, kare, sondaki eğik çizgi; sabit bölüm [id]'den önce
  assert.equal(ekranKalibi("/panel/personel#sgk-oranlari"), "/panel/personel");
  assert.equal(ekranKalibi("/panel/kontrol/gecmis"), "/panel/kontrol/gecmis");
  assert.equal(ekranKalibi("/panel/kontrol/42"), "/panel/kontrol/[id]");
  assert.equal(ekranKalibi("/panel/kontrol/duzenle/7"), "/panel/kontrol/duzenle/[id]");
  assert.equal(ekranKalibi("/panel/urunler/fiyatlar"), "/panel/urunler/fiyatlar");
  assert.equal(ekranKalibi("/panel/urunler/12?sube=tuzla"), "/panel/urunler/[id]");
  assert.equal(ekranKalibi("/panel/kasa/"), "/panel/kasa");
  assert.equal(ekranKalibi("/panel/yok"), undefined);
  assert.equal(ekranKalibi("/panel/urunler/12/fazla"), undefined);
});

test("kayıt: sınıflar; hazır listesi Bugün ve mağazanın ürün ekranları; işletme geneli ekranlar sınıfından bağımsız kapalı", () => {
  // Kafenin ekranlarından Bugün biçimleyiciye geçti (P8; Kasa raporu P8, ötekiler P10 ile gelir). Mağazanın Ürünler ve Ürün bul
  // ekranları (KP-23) fiyatı baştan şubenin para biriminde yazar (paraBicimi; KES tam şilin)
  // Stok özeti (KP-24a): miktar ve yöneticinin stok değeri şubenin para biriminde. Sayım ekranı (KP-24b): yöneticinin farkın
  // değeri şubenin para biriminde (sayan ve müdür tutar görmez). Genel bakış, Satışlar ve Gelir-gider (P10a): kasa cirosu ve
  // şubenin kendi kayıtları şubenin para biriminde; Türkiye'nin KDV'si, bordrosu ve işletme geneli kartlar yabancı şubede düşer.
  // Sabit giderler, Aylık harcamalar, Zayi & ikram ve Kayıp önleme (P10b): şubenin kendi kayıtları şubenin para biriminde;
  // bordro, stopaj, başabaş, faturalar, işletme geneli kayıtlar ve Türk lirası reçeteli maliyet yabancı şubede düşer.
  // Onaylar ve Teslim defteri: kart ve satır kendi şubesinin para biriminde; reçete, menü fiyatı ve karaoke bölümü yabancı
  // şubede çizilmez, defterin toplamı para birimi başına.
  // Şube karşılaştırma, İşçilik / ciro ve Kaçak raporu "para" kalır (Türkiye karşılaştırması, bordro, reçete; P11, P12).
  // Kaçak raporu mağazada hazır (PN13: mağaza sınıfı, aşağıda Bugün'ün testinde)
  assert.deepEqual(PARA_HAZIR, [
    "/panel",
    "/panel/bugun",
    "/panel/onaylar",
    "/panel/kasa",
    "/panel/kasa/teslim",
    "/panel/magaza/sayim/[id]",
    "/panel/magaza/urunler",
    "/panel/magaza/urunler/yeni",
    "/panel/magaza/urunler/[id]",
    "/panel/magaza/urunler/ice-aktar",
    "/panel/magaza/urun-bul",
    "/panel/magaza/etiket",
    "/panel/magaza/stok",
    "/panel/zayi",
    "/panel/satislar",
    "/panel/giderler",
    "/panel/harcamalar",
    "/panel/gelir-gider",
    "/panel/raporlar/kayip",
  ]);
  for (const k of ["/panel/raporlar", "/panel/raporlar/iscilik", "/panel/raporlar/kacak"]) assert.equal(EKRAN_PARA_SINIFI[k].sinif, "para", `${k} P10b'de para kalır`);
  const sinif = (s: string) => Object.entries(EKRAN_PARA_SINIFI).filter(([, k]) => k.sinif === s).map(([k]) => k).sort();
  assert.deepEqual(sinif("parasiz"), [
    "/panel/hatirlaticilarim",
    "/panel/hesap",
    // Şubelerle sınırlı yöneticinin kapalı ekran yerine gördüğü sayfa (docs/ROLLER.md › Şubelerle sınırlı yönetici)
    "/panel/kapsam-disi",
    "/panel/kontrol",
    "/panel/kontrol/[id]",
    "/panel/kontrol/duzenle",
    "/panel/kontrol/duzenle/[id]",
    "/panel/kontrol/gecmis",
    "/panel/kullanicilar",
    // Mağazanın sayımı (KP-48a): kör sayım, yalnız sayılan adet
    // Mal kabul ve stok çıkışı (KP-49): yalnız okutulan adet
    // İç depolar ve depo transferi: depo adları ve okutulan adet
    // Bölümler ve bölümler arası taşıma: yalnız ürün ve adet
    "/panel/magaza/bolumler",
    "/panel/magaza/bolumler-arasi",
    "/panel/magaza/depo-transferi",
    "/panel/magaza/depo-transferi/[id]",
    "/panel/magaza/depo-transferi/yeni",
    "/panel/magaza/depolar",
    "/panel/magaza/mal-kabul",
    "/panel/magaza/mal-kabul/[id]",
    "/panel/magaza/mal-kabul/[id]/dosya",
    "/panel/magaza/mal-kabul/yeni",
    "/panel/magaza/sayim",
    "/panel/magaza/sayim/[id]/dosya",
    "/panel/magaza/sayim/topla",
    "/panel/magaza/sayim/yeni",
    "/panel/magaza/stok-cikisi",
    "/panel/magaza/stok-cikisi/[id]",
    "/panel/magaza/stok-cikisi/yeni",
    "/panel/ozel-gunler",
    "/panel/personel/belgeler",
    "/panel/sayim/tahmini",
    "/panel/sube-ekleme",
    "/panel/subeler",
    "/panel/subeler/[id]",
    "/panel/vardiya",
    "/panel/yardim",
    "/panel/yardim/personel",
  ]);
  // Şubesiz kayıtlar (cari, tedarikçi, ödemeler, alış faturası) Türk lirası sayılır: dördü işaretli. Vergi (14 Aralık 2026)
  // firma geneli: Türk lirasıyla çalışan şubelerin toplamı
  const ig = Object.entries(EKRAN_PARA_SINIFI).filter(([, k]) => k.isletmeGeneli).map(([k]) => k).sort();
  assert.deepEqual(ig, ["/panel/faturalar", "/panel/hatirlaticilar", "/panel/tedarikciler", "/panel/tedarikciler/[cari]", "/panel/vergi"]);
  for (const k of ig) assert.notEqual(EKRAN_PARA_SINIFI[k].sinif, "parasiz", `${k} tutar gösterir`);
});

test("kayıt: Tümü, online kanal ve Türk lirasıyla çalışan şubede her ekran açık; yabancı şubede yalnız parasız ve hazır", () => {
  for (const k of Object.keys(EKRAN_PARA_SINIFI)) {
    for (const para of [null, undefined, "", "TRY"]) assert.equal(ekranParadaAcik(k, para), true, `${k} · ${String(para)}`);
    // Hazır ekranlar (Bugün ve mağazanın ürün ekranları) işletme geneli değil: yabancı şubede açık
    assert.equal(ekranParadaAcik(k, "KES"), EKRAN_PARA_SINIFI[k].sinif !== "para" && !EKRAN_PARA_SINIFI[k].isletmeGeneli, `${k} · KES`);
  }
  assert.equal(anaParaBiriminde("TRY"), true);
  assert.equal(anaParaBiriminde(null), true);
  assert.equal(anaParaBiriminde("KES"), false);
  // Kayıtta olmayan adres yabancı şubede kapalı (fail-closed), Türkiye'de açık
  assert.equal(ekranParadaAcik("/panel/yeni-ekran", "KES"), false);
  assert.equal(ekranParadaAcik("/panel/yeni-ekran", "TRY"), true);
  assert.equal(ekranParadaAcik("/panel/vardiya?hafta=2026-12-07", "KES"), true);
  assert.equal(ekranParadaAcik("/panel/personel#sgk-oranlari", "KES"), false);
  assert.equal(ekranParaKaydi("/panel/personel")?.ad, "Maaşlar");
  assert.equal(paraKapaliHatasiMetni("/panel/personel"), "Maaşlar bu şubenin para biriminde henüz kullanılamıyor");
  assert.equal(PARA_KAPALI_BASLIK, "Bu ekran bu şubenin para biriminde henüz gösterilmiyor");
});

test("kayıt: Bugün mağazada parasız (KP-56 Karar 5); kafede ve tipi verilmeyen çağrıda hazır (P8: şubenin para biriminde)", () => {
  const k = EKRAN_PARA_SINIFI["/panel/bugun"];
  assert.equal(k.sinif, "hazir", "kafede Bugün tutarı şubenin para biriminde yazar");
  assert.equal(k.perakende, "parasiz", "mağazada para kartı çizilmez");
  // Mağaza sınıfı Bugün'de ve Kaçak raporunda (PN13): yenisi eklenirse sayfası bu testteki gibi taranır (Kaçak raporunun
  // mağaza bileşeni tests/kacak-magaza.test.ts'te)
  assert.deepEqual(Object.entries(EKRAN_PARA_SINIFI).filter(([, x]) => x.perakende).map(([h]) => h), ["/panel/bugun", "/panel/raporlar/kacak"]);
  assert.equal(ekranParaSinifi(k, nairobi), "parasiz");
  assert.equal(ekranParaSinifi(k, mombasa), "hazir");
  assert.equal(ekranParaSinifi(k, null), "hazir");
  assert.equal(ekranParadaAcik("/panel/bugun", "KES", nairobi), true, "Kenya mağazası");
  assert.equal(ekranParadaAcik("/panel/bugun?gun=2026-12-14", "KES", nairobi), true, "sorgulu adres");
  assert.equal(ekranParadaAcik("/panel/bugun", "KES", mombasa), true, "Kenya kafesi (P8)");
  assert.equal(ekranParadaAcik("/panel/bugun", "KES"), true, "tipi bilinmeyen çağrı: kafenin sınıfı, hazır");
  assert.equal(ekranParadaAcik("/panel/bugun", "KES", null), true, "tipi bilinmeyen çağrı: kafenin sınıfı, hazır");
  assert.equal(ekranParadaAcik("/panel/bugun", "TRY", tuzla), true);
  assert.equal(ekranParadaAcik("/panel/bugun", null, null), true, "Tümü");
  // Tipin geçerli olması başka para ekranını açmaz (mağaza sınıfı olan Bugün ve Kaçak raporu dışında)
  for (const [h, x] of Object.entries(EKRAN_PARA_SINIFI)) if (!x.perakende) assert.equal(ekranParadaAcik(h, "KES", nairobi), ekranParadaAcik(h, "KES"), `${h}: ${x.ad}`);
  // Kaçak raporu (PN13): kafede "para" (Kenya kafesinde ve tipi bilinmeyen çağrıda kapalı), mağazada hazır (Kenya mağazasında açık)
  const kacak = EKRAN_PARA_SINIFI["/panel/raporlar/kacak"];
  assert.equal(kacak.sinif, "para");
  assert.equal(kacak.perakende, "hazir");
  assert.equal(ekranParadaAcik("/panel/raporlar/kacak?ay=2026-12", "KES", nairobi), true, "Kenya mağazası");
  assert.equal(ekranParadaAcik("/panel/raporlar/kacak", "KES", mombasa), false, "Kenya kafesi");
  assert.equal(ekranParadaAcik("/panel/raporlar/kacak", "KES"), false, "tipi bilinmeyen çağrı: kafenin sınıfı");
  assert.equal(ekranParadaAcik("/panel/raporlar/kacak", "TRY", tuzla), true, "Tuzla");
  assert.equal(ekranParadaAcik("/panel/raporlar/kacak", null, null), true, "Tümü");
  // Kapılar tipi verir: sayfa kapısı (kapsamın tipi), kapalı ekranın şube düğmeleri (şubenin satırı), menü, palet ve Bugün'ün işleri
  assert.match(read("src/components/panel/tip-kapisi.tsx"), /ekranParadaAcik\(path, kapsamParaBirimi\(view\.scope, view\.branches, sinirli\), kapsamSubeTipi\(view\.scope, view\.branches, sinirli\)\)/);
  assert.match(read("src/components/panel/feature-off.tsx"), /ekranParadaAcik\(path, b\.currency, b\)/);
  // Parasız Bugün'ün mağazada çizilen parçaları tl ailesine ulaşmaz, ₺ ya da TL yazmaz (sayfanın kendisi kafede tutarı
  // şubenin para biriminde yazar: para kartları bugunKartlari'yla, tests/magaza-gunu.test.ts; hazır taraması sayfanın tamamını)
  for (const f of [
    "src/app/panel/bugun/today-magaza.tsx",
    "src/lib/perakende/magaza-gunu.ts",
    "src/app/panel/bugun/today-tasks.tsx",
    "src/app/panel/bugun/today-reminders.tsx",
    "src/app/panel/bugun/today-refresh.tsx",
  ]) assert.deepEqual(paraAgaciTara(f).map(bulguMetni), [], f);
});

// ---------------------------------------------------------------- Tarama

test("tarama: parasız ekranın sayfası ve kullandığı yerel kod tl ailesine ulaşmaz, ₺ ya da TL yazmaz", () => {
  const parasiz = Object.entries(EKRAN_PARA_SINIFI).filter(([, k]) => k.sinif === "parasiz");
  assert.ok(parasiz.length > 0);
  for (const [kalip] of parasiz) {
    const bulgular = paraAgaciTara(`src/app${kalip}/page.tsx`);
    assert.deepEqual(bulgular.map(bulguMetni), [], `${kalip} "parasiz" ama tutar yazıyor: ya "para" yapın ya da satır içi "para-ağacı: <gerekçe>" işaretiyle istisna verin`);
  }
});

test("tarama: hazır ekranın ağacı tl ailesini içe aktarmaz (kural ve tarama çalışır durumda)", () => {
  for (const kalip of PARA_HAZIR) assert.deepEqual(tlIceAktaranlar(`src/app${kalip}/page.tsx`), [], `${kalip} hazır ama tl ailesini kullanıyor`);
  // Tarama boşa çalışmıyor: para ekranının ağacında tl ailesi bulunur (Kasa raporu P8a'da, Sabit giderler P10b'de hazır
  // oldu; örnek Maaşlar)
  const maaslar = paraAgaciTara("src/app/panel/personel/page.tsx");
  assert.ok(maaslar.some((b) => b.tur === "tl"), "maaşlar: tl ailesi bulunur");
  assert.ok(tlIceAktaranlar("src/app/panel/personel/page.tsx").length > 0);
  const tedarikci = paraAgaciTara("src/app/panel/tedarikciler/page.tsx");
  assert.ok(tedarikci.some((b) => b.yol.some((y) => y.startsWith("src/components/"))), "ortak bileşendeki kullanım bulunur");
  assert.ok(paraAgaciTara("src/app/panel/yardim/page.tsx").length === 0, "Yardım'ın kural metni satır içi istisnalı");
  // Sabit örnekler (inceleme, 2. tur): "(TL)", tek başına "TL", sayıya bitişik `${n}TL` ve biçimleyicinin ad alanıyla
  // içe aktarılması bulunur; kelimenin içindeki harfler ("HTML", "TLS", "KTL", "ATLAS") bulunmaz
  for (const f of ["tl-parantez", "tl-tek", "tl-sablon"]) {
    assert.deepEqual([...new Set(paraAgaciTara(`tests/fixtures/para-agaci/${f}.tsx`).map((b) => b.tur))], ["simge"], `${f}: simge bulunur`);
  }
  assert.deepEqual([...new Set(paraAgaciTara("tests/fixtures/para-agaci/tl-ad-alani.tsx").map((b) => b.tur))], ["tl"], "ad alanıyla içe aktarılan biçimleyici");
  assert.deepEqual(tlIceAktaranlar("tests/fixtures/para-agaci/tl-ad-alani.tsx"), ["tests/fixtures/para-agaci/tl-ad-alani.tsx"]);
  assert.deepEqual(paraAgaciTara("tests/fixtures/para-agaci/tl-degil.tsx").map(bulguMetni), [], "kelime içindeki harfler simge değil");
});

test("tarama: istisnalar satır içi ve gerekçeli", () => {
  const istisnalar: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e)) for (const [i, l] of readFileSync(p, "utf8").split("\n").entries()) if (/\/\/\s*para-ağacı:/.test(l)) istisnalar.push(`${relative(root, p)}:${i + 1}: ${l.trim()}`);
    }
  };
  walk(join(root, "src"));
  // Yeni istisna bilerek eklenir: listeyi güncelleyin ve gerekçesini yazın
  assert.deepEqual(
    istisnalar.map((x) => x.split(":")[0]),
    // İçe aktarma (KP-21): Türk lirası şubesinin dosyasındaki tutardan atılan "TL" ve "₺" işaretleri (okur, biçimlemez).
    // Bugün (P8): ödemeler kartı işletme geneli Türk lirası ve yabancı şubede çizilmez; maliyet modelinden ve hakedişlerden
    // yalnız sayı ve ad okunur (bilgi ve tutar metinleri ekranda yazılmaz).
    // Kasa raporu (P8a): ModPOS (bölümler ve günden güne satırı), AsilPOS fotoğraf istemi ve e-postası (P12), site satırı
    // (iki işlev; Tuzla ve Marina) ve carinin kasadan çıkan eşlemesi (işletme geneli) Türkiye'nin.
    // Zil ve asistan (P8b-3): komisyon satırları Türkiye'nin (yabancı şubede süzgeçle düşer), maliyet modelinin satırları
    // yalnız ana para biriminde kurulur; gun_sonu'nun kaynak metni Türk lirasında bugünkü gibi "TL" yazar.
    // Genel bakış, Satışlar ve Gelir-gider (P10a): yabancı şube sayfanın başında kendi görünümüne gider (YabanciGenelBakis,
    // YabanciSatislar, YabanciGelirGider; maliyet modelinden yalnız kasa cirosu, açık gün ve şubenin kendi satırları
    // okunur). Türkiye görünümünün kartları (KDV hariç ciro ve kâr P11, bordro, işletme geneli ödemeler, nakit planı ve
    // cari, Türk lirası reçeteli maliyet, eşleştirme tablosu, AsilPOS denetimi P12, site satışı) yabancı şubede çizilmez.
    // Sabit giderler, Aylık harcamalar, Zayi & ikram ve Kayıp önleme (P10b): maliyet modelinden yalnız sabit gider kalemleri,
    // harcamalar, zayi özeti ve malzeme maliyeti okunur (motorun bordro ve komisyon metinleri yazılmaz; Kayıp önleme yabancı
    // şubede modeli yüklemez); kira stopajı oranı bordro kurallarından okunur ve yabancı şubede sıfırdır; KDV ipucunun örnek
    // tutarı ve Ödemeler'in hatırlatıcı cümlesi (asistanın sabit gider kartının Geri al'ı dahil) Türk lirasıyla, yabancı şubede
    // çizilmez ve yazılmaz.
    // Asistanın önerisi (AS1-7): İçgörüler'deki öneri ve kartı yalnız ana para birimli görünümde; kart sözleşmenin Türk
    // lirası önizlemesiyle açılır (yabancı şube önerisiz döner)
    // Asistanın "bugünün içgörüleri" okuması: kartın kendisi gibi model yalnız ana para birimli kapsamda yüklenir
    // Genel bakış'ın katalogları: Türkiye görünümünün uyarı ve fiyat kontrolü cümleleri (iki dilde birer satır)
    // Gelir-gider: motorun satır ve hücre metinlerinin çevirisi Türkiye görünümünün tablosunda
    // Açılış düzeltmesi: AsilPOS'un saklanan cümlesini tanıyan kalıp (okur, tutar yazmaz)
    // Onaylar: reçete ve menü fiyatı bölümleri Türk lirası; Reçete defteri'nin kapalı olduğu şubede çizilmez
    [
      "src/app/panel/bugun/page.tsx",
      "src/app/panel/gelir-gider/page.tsx",
      "src/app/panel/gelir-gider/page.tsx",
      "src/app/panel/gelir-gider/page.tsx",
      "src/app/panel/gelir-gider/page.tsx",
      "src/app/panel/gelir-gider/page.tsx",
      "src/app/panel/gelir-gider/page.tsx",
      "src/app/panel/gelir-gider/page.tsx",
      "src/app/panel/gelir-gider/page.tsx",
      "src/app/panel/gelir-gider/page.tsx",
      "src/app/panel/gelir-gider/page.tsx",
      "src/app/panel/giderler/expenses-client.tsx",
      "src/app/panel/giderler/gider-metin.ts",
      "src/app/panel/giderler/gider-metin.ts",
      "src/app/panel/giderler/page.tsx",
      "src/app/panel/giderler/page.tsx",
      "src/app/panel/giderler/section-totals.ts",
      "src/app/panel/harcamalar/page.tsx",
      "src/app/panel/kasa/modpos-sheet.tsx",
      "src/app/panel/kasa/page.tsx",
      "src/app/panel/onaylar/fiyat-section.tsx",
      "src/app/panel/onaylar/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/page.tsx",
      "src/app/panel/satislar/page.tsx",
      "src/app/panel/satislar/page.tsx",
      "src/app/panel/satislar/page.tsx",
      "src/app/panel/satislar/page.tsx",
      "src/app/panel/satislar/page.tsx",
      "src/app/panel/yardim/page.tsx",
      "src/app/panel/zayi/page.tsx",
      "src/lib/asilpos/acilis-duzeltmesi.ts",
      "src/lib/genel-bakis-hesap-metin.ts",
      "src/lib/genel-bakis-hesap-metin.ts",
      "src/lib/genel-bakis-hesap-metin.ts",
      "src/lib/genel-bakis-hesap-metin.ts",
      "src/lib/genel-bakis-metin.ts",
      "src/lib/genel-bakis-metin.ts",
      "src/lib/perakende/ice-aktarma.ts",
      "src/lib/photo-read/prompts.ts",
      "src/lib/site-sales/calc.ts",
      "src/lib/site-sales/calc.ts",
      "src/server/actions/branches.ts",
      "src/server/actions/cash-report.ts",
      "src/server/actions/costs.ts",
      "src/server/actions/costs.ts",
      "src/server/actions/costs.ts",
      "src/server/actions/costs.ts",
      "src/server/actions/expenses.ts",
      "src/server/actions/notifications.ts",
      "src/server/actions/notifications.ts",
      "src/server/ai/assistant/read-tools.ts",
      "src/server/assistant-reads/index.ts",
      "src/server/assistant-reads/index.ts",
      "src/server/cari/kasa.ts",
      "src/server/data/kayip-onleme.ts",
      "src/server/data/model-once.ts",
      "src/server/data/stok-defteri.ts",
      "src/server/data/today.ts",
      "src/server/data/today.ts",
    ],
    istisnalar.join("\n"),
  );
  for (const x of istisnalar) assert.match(x, /para-ağacı:\s*.{12,}/);
});

// ---------------------------------------------------------------- Kapı

test("kapı: her para ekranının sayfası sunucuda kapılı; tutar yazan eylemler para birimi kapısından geçer", () => {
  for (const [kalip, k] of Object.entries(EKRAN_PARA_SINIFI)) {
    if (k.sinif !== "para") continue;
    const src = read(`src/app${kalip}/page.tsx`);
    const dinamik = kalip.includes("[");
    const kapili = dinamik ? /tipKapisi\(`\/panel\//.test(src) : src.includes(`<EkranKapisi path="${kalip}"`) || src.includes(`tipKapisi("${kalip}"`);
    assert.ok(kapili, `${kalip}: sayfa EkranKapisi ya da tipKapisi ile kapılı değil`);
  }
  // EkranKapisi tipKapisi'yi çağırır (iki boyut, tipin metni önce); kapalıyken içerik çizilmez
  const kapi = read("src/components/panel/tip-kapisi.tsx");
  assert.ok(kapi.indexOf("ekranTipteAcik(path") < kapi.indexOf("ekranParadaAcik(path"), "tipin kartı önce");
  assert.match(kapi, /if \(!kapali\) return children;/);

  const eylemler: [string, string, number][] = [
    // Kasa raporu, Zayi & ikram ve Onaylar hazır: kasa, kapalı gün ve zayi istekleri her şubede gönderilir (aşağıda)
    // Kasadan çıkan faturalı satırın harcamaya yazılması Faturalar'ın eylemi (P10b'ye kadar Aylık harcamalar'ın kapısıyla)
    ["src/server/actions/cash-out-invoices.ts", "/panel/faturalar", 1],
    // Kaydın şubesi (inceleme, 2. tur): seçili kapsamdan bağımsız, kişinin / satırın / defterin şubesi
    // Asistanın dar personel yolları (AS1-5): işe giriş, ücret değişikliği ve geri alması da kişinin şubesiyle
    ["src/server/actions/costs.ts", "/panel/personel", 8],
    ["src/server/actions/stok-girisi.ts", "/panel/sayim/mal-girisi", 4],
    ["src/server/actions/stok-defteri.ts", "/panel/sayim/eldeki", 9],
    ["src/server/actions/stock.ts", "/panel/sayim", 1],
    ["src/server/actions/staff-docs.ts", "/panel/personel/avans", 1],
    ["src/server/actions/sale-item-branches.ts", "/panel/urunler", 1],
    ["src/server/actions/prices.ts", "/panel/urunler/fiyatlar", 3],
    ["src/server/actions/pos-marks.ts", "/panel/kasa/fiyatlar", 1],
    ["src/server/actions/invoices.ts", "/panel/faturalar", 6],
    ["src/server/actions/cari.ts", "/panel/tedarikciler", 4],
    ["src/server/actions/suppliers.ts", "/panel/tedarikciler", 2],
    // Ödemeler: seçili para birimi ve kaydın şubesi; üçüncüsü sabit giderden hatırlatıcı (P10b: yabancı şubenin kalemi olmaz)
    ["src/server/actions/reminders.ts", "/panel/hatirlaticilar", 3],
  ];
  for (const [file, href, n] of eylemler) {
    const src = read(file);
    // costs.ts kaydın yeni ve eski şubesine birlikte bakan paraYazilir'le
    const kapi = file.endsWith("costs.ts") ? "paraYazilir" : "paraAcikOlmali";
    assert.equal(src.split(`${kapi}("${href}"`).length - 1, n, `${file}: ${n} kapı`);
    assert.equal(EKRAN_PARA_SINIFI[href]?.sinif, "para", `${href} para ekranı`);
    // Ret attempt'in içinde: UserError kullanıcıya metin olarak döner
    for (const m of src.matchAll(/export async function (\w+)[\s\S]*?(?=\nexport |$)/g)) {
      const at = Math.max(m[0].indexOf("await paraAcikOlmali("), m[0].indexOf("await paraYazilir("));
      if (at >= 0) assert.ok(m[0].indexOf("return attempt(") >= 0 && m[0].indexOf("return attempt(") < at, `${file} › ${m[1]}: ret attempt içinde`);
    }
  }
  // Genel bakış, Satışlar ve Gelir-gider hazır (P10a): sınıf "hazir" olunca P3'ün para kapısı bu eylemleri reddetmez (kapı
  // kaldırıldı); Türk lirası değeri yazan eylem kendi denetimiyle reddedilir: işletme geneli Gelir-gider hücresi ve kâr
  // hedefi yabancı şubede yazılmaz, satırdan ürün açma P7'nin kuralıyla reddedilir (DB testi: tests/p10a-raporlar-db.test.ts)
  for (const [file, href] of [
    ["src/server/actions/pnl.ts", "/panel/gelir-gider"],
    ["src/server/actions/ay-sonu.ts", "/panel"],
    ["src/server/actions/sales.ts", "/panel/satislar"],
  ]) {
    assert.equal(EKRAN_PARA_SINIFI[href].sinif, "hazir", href);
    assert.equal(read(file).includes(`paraAcikOlmali("${href}"`), false, `${file}: hazır ekranın para kapısı işlevsiz`);
  }
  assert.match(read("src/server/actions/pnl.ts"), /if \(yabanciParaKapsami\(await currentBranchScope\(\), await listBranches\(\)\)\) throw new UserError\(YABANCI_PNL_HUCRESI\);/);
  // Sabit giderler, Aylık harcamalar, Zayi & ikram ve Kayıp önleme hazır (P10b): para kapısı kaldırıldı. Tutar yazan eylem
  // kaydın şubesinin para birimine bakar (ayniParaKaydi: seçili kapsamla aynı para birimi; işletme geneli kayıt yabancı
  // şubede yazılmaz) ve kesirsiz para biriminde kesri reddeder (DB testi: tests/yabanci-kayit-db.test.ts)
  for (const [file, href] of [
    ["src/server/actions/costs.ts", "/panel/giderler"],
    ["src/server/actions/expenses.ts", "/panel/harcamalar"],
    ["src/server/actions/cash-out-invoices.ts", "/panel/harcamalar"],
    ["src/server/actions/waste.ts", "/panel/zayi"],
    ["src/server/actions/waste-requests.ts", "/panel/zayi"],
  ]) {
    assert.equal(EKRAN_PARA_SINIFI[href].sinif, "hazir", href);
    const src = read(file);
    assert.equal(src.includes(`paraAcikOlmali("${href}"`) || src.includes(`paraYazilir("${href}"`), false, `${file}: hazır ekranın para kapısı işlevsiz`);
  }
  // Onaylar'a giden istekler: kasa, kasadan çıkan, fotoğraf, kapalı gün ve zayi isteği hiçbir şubede para birimiyle reddedilmez
  for (const file of ["cash-requests.ts", "cash-out-requests.ts", "closed-days.ts", "waste-requests.ts"]) {
    assert.equal(read(`src/server/actions/${file}`).includes("paraAcikOlmali"), false, `${file}: hazır ekranın para kapısı işlevsiz`);
  }
  const costs = read("src/server/actions/costs.ts");
  for (const fn of ["saveFixedExpense", "deleteFixedExpenseVersion", "saveInvestment"]) {
    assert.match(costs, new RegExp(`export async function ${fn}[\\s\\S]*?return attempt\\([\\s\\S]*?await ayniParaKaydi\\(`), `costs.ts › ${fn}`);
  }
  const expenses = read("src/server/actions/expenses.ts");
  assert.equal(expenses.split("await ayniParaKaydi(").length - 1, 6, "expenses.ts: düzeltme, şube değişikliği, yeni kayıt, geri alma, silme ve sabitten aylığa");
  for (const src of [costs, expenses]) assert.ok(src.includes("throw new UserError(KESIRSIZ_TUTAR)"), "kesirsiz para biriminde kesir reddedilir");
  assert.match(read("src/server/actions/pnl.ts"), /if \(sahibi\?\.branchId && yabanciParaKapsami\(sahibi\.branchId, await listBranches\(\)\)\) throw new UserError\(YABANCI_SABIT_HUCRESI\);/);
  assert.match(read("src/server/actions/ay-sonu.ts"), /if \(yabanciParaKapsami\(scope, branches\)\) throw new UserError\(YABANCI_KAR_HEDEFI\);/);
  assert.match(read("src/server/actions/sales.ts"), /export async function createProductForSalesLine[\s\S]*?return attempt\([\s\S]*?yabanciSatirReddi\(await yabanciSubeler\(tx\), \[scope\]\);/);
  // Tipe bağlı ekranın eylemi (ekranAcikOlmali) iki boyuta birden bakar
  const ekran = read("src/server/ekran-tipi.ts");
  assert.match(ekran, /if \(!ekranTipteAcik\(href, tip\)\) return `\$\{e\.ad\} bu şubede kullanılmıyor`;\n {2}\}\n {2}return paraKapaliHatasi\(href, branchId\);/);
});

// ---------------------------------------------------------------- Menü

test("menü: Tuzla, Marina ve Tümü'de ağaç, alt menü, palet ve sekmeler KP-10'un altınıyla aynı (yabancı şube kütükteyken de)", () => {
  const GOLDEN = JSON.parse(read("tests/fixtures/kp10-kafe-menu.golden.json")) as Record<string, ReturnType<typeof menuOf>>;
  for (const scope of ["tuzla", "marina", ALL_BRANCHES]) {
    for (const role of ROLES) {
      const { features, ...menu } = menuOf(scope, BRANCHES, role);
      const { features: taban, ...beklenen } = GOLDEN[`${scope}:${role}`];
      assert.deepEqual(menu, beklenen, `${scope}:${role}`);
      assert.deepEqual(features.filter((f) => taban.includes(f)), taban);
    }
  }
  // Ana para biriminde süzgeç aynı diziyi döner
  const t = navTreeFor("admin");
  assert.equal(paraAgaci(t, "TRY"), t);
  assert.equal(paraAgaci(t, null), t);
  assert.equal(kapsamParaBirimi(ALL_BRANCHES, BRANCHES), null);
  assert.equal(kapsamParaBirimi("online", BRANCHES), null);
  assert.equal(kapsamParaBirimi("tuzla", BRANCHES), "TRY");
  assert.equal(kapsamParaBirimi("nairobi", BRANCHES), "KES");
  assert.equal(kapsamParaBirimi("yok", BRANCHES), null);
});

test("menü: Kenya perakende (KES) seçiliyken yalnız parasız ekranlar; boş grup başlığıyla düşer", () => {
  const admin = menuOf("nairobi", BRANCHES, "admin");
  // Mağazanın Sayım'ı (KP-48a), Mal kabul'ü ve Stok çıkışı (KP-49) parasız: Stok grubu üç ekranıyla. Ürünler ve Ürün bul
  // (KP-23) hazır (şubenin para biriminde): Katalog grubu; personelde tek öğe (Ürün bul) doğrudan bağlantı. Bugün mağazada
  // parasız (KP-56: para biçimleyen kartı çizilmez): ağacın başında
  // Stok özeti (KP-24a) hazır: yönetici ve müdürün Stok grubunda (stok.onay), personelde yok
  const stok = "stok:Stok[magaza-sayim,magaza-mal-kabul,magaza-stok-cikisi]";
  const stokYetkili = "stok:Stok[magaza-sayim,magaza-mal-kabul,magaza-stok-cikisi,magaza-stok,magaza-bolumler]";
  const katalog = "menu:Katalog[magaza-urunler,magaza-urun-bul]";
  // Kasa raporu (P8a) hazır: şubenin para biriminde, Bugün'ün ardında. Genel bakış, Satışlar ve Gelir-gider (P10a) hazır ve
  // tipe bağlı değil: yöneticinin ağacında yerlerinde; Satış ve Kâr & ödemeler grupları tek öğeyle doğrudan bağlantı.
  // Sabit giderler (Giderler & maaşlar öğesi) ve Kayıp önleme (P10b) hazır ve tipe bağlı değil: Alış & gider ve Raporlar
  // grupları tek öğeyle doğrudan bağlantı (Faturalar, Tedarikçiler, Şube karşılaştırma, İşçilik / ciro "para" kalır).
  // Kaçak raporu mağazada hazır (PN13): Raporlar grubu Kaçak raporu ve Kayıp önlemeyle
  assert.deepEqual(short(admin.tree), [
    "genel:Genel bakış",
    "bugun:Bugün",
    "onaylar:Onaylar",
    "kasa:Kasa raporu",
    "vardiya:Vardiya ayarlama",
    "kafe:Mağaza[kontrol-listeleri,hatirlaticilarim-yonetici]",
    katalog,
    stokYetkili,
    "satis:Satışlar",
    "alis:Giderler & maaşlar",
    "finans:Gelir-gider",
    "raporlar:Raporlar[rapor-kacak,rapor-kayip]",
    "ayarlar:Ayarlar[kullanicilar,subeler]",
    "yardim:Yardım",
  ]);
  assert.deepEqual(short(menuOf("nairobi", BRANCHES, "manager").tree), ["bugun:Bugün", "onaylar:Onaylar", "kasa:Kasa raporu", "vardiya:Vardiya ayarlama", "kontrol:Kontrol listeleri", katalog, stokYetkili, "hatirlaticilarim:Hatırlatıcılarım", "yardim-personel:Yardım"]);
  assert.deepEqual(short(menuOf("nairobi", BRANCHES, "staff").tree), ["bugun:Bugün", "kasa:Kasa raporu", "vardiya:Vardiya", "kontrol:Kontrol listeleri", "menu:Ürün bul", stok, "hatirlaticilarim:Hatırlatıcılarım", "yardim-personel:Yardım"]);
  // Hiçbir grupta boş alt liste yok; her bağlantı mağazanın tipinde ve para biriminde açık
  for (const role of ROLES) {
    for (const n of menuOf("nairobi", BRANCHES, role).tree) {
      if (n.children) assert.ok(n.children.length > 1, `${role} ${n.id}: tek ya da boş alt liste kalmaz`);
      for (const h of [n.href, ...(n.children ?? []).map((c) => c.href)]) if (h) assert.equal(ekranParadaAcik(h, "KES", nairobi), true, `${role} ${h}`);
    }
  }
  // Palet: parasız ve hazır ekranlar (Kasa raporu P8a; Genel bakış, Satışlar ve Gelir-gider P10a: "Kâr / zarar" çapası bu
  // şubede Gelir-gider'in notuna iner); mağaza ekranları (KP-49; Ürünler ve Ürün bul KP-23) sonda
  assert.deepEqual(admin.palette, [
    "/panel",
    "/panel/bugun",
    "/panel/onaylar",
    "/panel/kasa",
    "/panel/kasa/teslim",
    "/panel/kontrol",
    "/panel/vardiya",
    "/panel/hatirlaticilarim",
    "/panel/satislar",
    "/panel/giderler",
    "/panel/harcamalar",
    "/panel/personel/belgeler",
    "/panel/gelir-gider",
    "/panel/gelir-gider#kar-zarar",
    "/panel/raporlar/kacak",
    "/panel/raporlar/kayip",
    "/panel/kullanicilar",
    "/panel/subeler",
    "/panel/yardim",
    "/panel/hesap",
    "/panel/magaza/sayim",
    "/panel/magaza/mal-kabul",
    "/panel/magaza/stok-cikisi",
    "/panel/magaza/stok",
    "/panel/magaza/bolumler",
    "/panel/magaza/urunler",
    "/panel/magaza/urun-bul",
  ]);
  // Alt menü: mağazada Sayım ilk hücrede (KP-48a), Bugün yerinde (KP-56), Kasa raporu (P8a) yerinde, Genel bakış (P10a)
  // yerinde (yedekten Vardiya gerekmez). Asistanla Genel bakış çıkar, Türkiye'deki gibi (beş hücre)
  assert.deepEqual(admin.bottom[0], ["magaza-sayim|/panel/magaza/sayim", "genel|/panel", "bugun|/panel/bugun", "kasa|/panel/kasa", "menu|"]);
  assert.deepEqual(admin.bottom[1], ["magaza-sayim|/panel/magaza/sayim", "bugun|/panel/bugun", "asistan|", "kasa|/panel/kasa", "menu|"]);
  // Personelde ve müdürde Ürün bul (KP-23) ikinci, Mal kabul (KP-49) üçüncü hücrede, Bugün (KP-56) dördüncüde, Kasa raporu
  // (P8a) beşincide; beş hücre dolu (boş hücre yok; Vardiya ve Kontrol çekmecede). Müdürde beşinci hücre Onaylar (Türk
  // lirası mağazadaki gibi): Kasa raporu çekmecede ve Bugün'ün satırında
  const magazaAlt = ["magaza-sayim|/panel/magaza/sayim", "magaza-urun-bul|/panel/magaza/urun-bul", "magaza-mal-kabul|/panel/magaza/mal-kabul", "bugun|/panel/bugun", "kasa|/panel/kasa"];
  assert.deepEqual(menuOf("nairobi", BRANCHES, "staff").bottom[0], magazaAlt);
  assert.deepEqual(menuOf("nairobi", BRANCHES, "manager").bottom[0], [...magazaAlt.slice(0, 4), "onaylar|/panel/onaylar"]);
  // Sekmeler: Giderler'de Sabit giderler, Aylık harcamalar (P10b) ve Belgeler kalır (Maaşlar ve SGK oranı "para"); Raporlar'da
  // Kaçak raporu (PN13: mağazada hazır) ve Kayıp önleme
  assert.deepEqual(admin.tabs, { giderler: ["/panel/giderler", "/panel/harcamalar", "/panel/personel/belgeler"], stok: [], raporlar: ["/panel/raporlar/kacak", "/panel/raporlar/kayip"], odeme: [] });
  assert.deepEqual(
    sectionTabsFor("giderler", "admin", null, "KES").map((t) => t.label),
    ["Sabit giderler", "Aylık harcamalar", "Belgeler"],
  );
  assert.deepEqual(sectionTabsFor("giderler", "admin", null, "TRY").length, 5);
});

test("menü: Kenya kafe (KES) seçiliyken tipte açık ama para biriminde kapalı kafe ekranları da yok", () => {
  const admin = menuOf("mombasa", BRANCHES, "admin");
  // Bugün kafede hazır (P8), Kasa raporu hazır (P8a), Genel bakış, Satışlar ve Gelir-gider hazır (P10a), Zayi & ikram, Sabit
  // giderler ve Kayıp önleme hazır (P10b): şubenin para biriminde açık. Stok grubunda Sayım ve Tutarlılık "para" kalır
  assert.deepEqual(short(admin.tree), [
    "genel:Genel bakış",
    "bugun:Bugün",
    "onaylar:Onaylar",
    "kasa:Kasa raporu",
    "vardiya:Vardiya ayarlama",
    "kafe:Kafe[kontrol-listeleri,hatirlaticilarim-yonetici]",
    "stok:Zayi & ikram",
    "satis:Satışlar",
    "alis:Giderler & maaşlar",
    "finans:Gelir-gider",
    "raporlar:Kayıp önleme",
    "ayarlar:Ayarlar[kullanicilar,subeler]",
    "yardim:Yardım",
  ]);
  // Zayi & ikram müdür ve personelin de ekranı: kayıt adetle (tutarsız), Kenya kafesinde de girilir
  for (const role of ["manager", "staff"] as const) assert.ok(short(menuOf("mombasa", BRANCHES, role).tree).includes("stok:Zayi & ikram"), role);
  for (const href of ["/panel/hammaddeler", "/panel/receteler", "/panel/sayim", "/panel/karaoke", "/panel/siparisler"]) assert.equal(admin.palette.includes(href), false, href);
  // Tipe bağlı süzgeç (KP-10) kendi başına değişmedi: tip kafe ekranlarını açık bırakır
  assert.equal(screenFeatureOn("/panel/hammaddeler", undefined, kapsamSubeTipi("mombasa", BRANCHES)), true);
  assert.equal(screenFeatureOn("/panel/hammaddeler", undefined, kapsamSubeTipi("mombasa", BRANCHES), "KES"), false);
});

test("menü: kenar çubuğu ve düzen para birimini kapsamdan alır (ağaç, palet, alt menü, kayıt araması)", () => {
  const sidebar = read("src/components/panel/sidebar.tsx");
  assert.match(sidebar, /const para = branch \? kapsamParaBirimi\(branch\.scope, branch\.branches, !!kapsam\) : null;/);
  // Tip de verilir (KP-56): mağazada Bugün parasız, açık
  assert.match(sidebar, /const agac = paraAgaci\(tree, para, tip\);/);
  assert.match(sidebar, /<SidebarNav items=\{agac\} /);
  assert.match(sidebar, /screenFeatureOn\(i\.href, features, tip\) && ekranParadaAcik\(i\.href, para, tip\)/);
  assert.match(sidebar, /para=\{para\}/);
  // Paletin kayıtları sunucuda süzülür: ürün kartı ve cari yabancı şubede istemciye hiç gitmez
  const layout = read("src/app/panel/layout.tsx");
  assert.match(layout, /const index = anaParaBiriminde\(para\) \? records : records\.filter\(\(e\) => ekranParadaAcik\(e\.href, para\)\);/);
  assert.match(read("src/components/panel/bottom-nav.tsx"), /bottomNavFor\(role, \{ assistant, features, tip, para \}\)/);
  // Parasız sayfa sekme çubuğuna para birimini verir (Personel belgeleri: Giderler sekmeleri)
  assert.match(read("src/app/panel/personel/belgeler/page.tsx"), /para=\{para\}/);
});

// ---------------------------------------------------------------- Düğmeler

test("düğmeler: kapalı ekranın şube düğmeleri yalnız ekranın açık olduğu şubelere götürür", () => {
  // Sabit giderler P10b'den beri her şubede açık; para birimine bağlı ekran örneği Maaşlar
  assert.deepEqual(ekranAcikSubeler("/panel/giderler", BRANCHES).map((b) => b.id), ["tuzla", "marina", "nairobi", "mombasa"]);
  assert.deepEqual(ekranAcikSubeler("/panel/personel", BRANCHES).map((b) => b.id), ["tuzla", "marina"]);
  assert.deepEqual(ekranAcikSubeler("/panel/vardiya", BRANCHES).map((b) => b.id), ["tuzla", "marina", "nairobi", "mombasa"]);
  // Kafe ekranı: Mombasa tipte açık ama para biriminde kapalı
  assert.deepEqual(ekranAcikSubeler("/panel/hammaddeler", BRANCHES).map((b) => b.id), ["tuzla", "marina"]);
  const out = html(FeatureOff, { title: PARA_KAPALI_BASLIK, path: "/panel/personel", on: BRANCHES.filter((b) => b.kind === "fiziksel"), locked: false, admin: true });
  assert.match(out, /Tuzla, Marina şubelerinde açık\./);
  assert.match(out, /href="\/panel\/personel\?sube=tuzla"/);
  assert.doesNotMatch(out, /Nairobi|Mombasa/);
  // Profilsiz şube satırı (para birimi okunmamış) Türk lirası sayılır: düğmesi bugünkü gibi
  const eski = html(FeatureOff, { title: "x", path: "/panel/karaoke", on: [{ id: "tuzla", name: "Tuzla" }], locked: false, admin: true });
  assert.match(eski, /Tuzla şubesinde açık/);
});

test("düğmeler: mağazanın sayfalarındaki hiçbir bağlantı şubenin para biriminde kapalı ekrana götürmez", () => {
  const tip = { businessType: "perakende", country: "KE" };
  const dosyalar = [
    ...["src/app/panel/magaza", "src/components/magaza", "src/lib/perakende", "src/app/panel/raporlar/kacak"].flatMap((d) =>
      readdirSync(join(root, d), { recursive: true })
        .map((f) => join(d, String(f)))
        .filter((f) => /\.tsx?$/.test(f) && (d !== "src/app/panel/raporlar/kacak" || f.includes("magaza"))),
    ),
    ...readdirSync(join(root, "src/app/panel/satislar"))
      .filter((f) => f.startsWith("magaza-"))
      .map((f) => `src/app/panel/satislar/${f}`),
  ];
  const kapali: string[] = [];
  let sayi = 0;
  for (const f of dosyalar) {
    for (const [, yol] of readFileSync(join(root, f), "utf8").matchAll(/["'`](\/panel(?:\/(?:[\w-]+|\$\{[^}]*\}))*\/?)(?=["'`?#])/g)) {
      const href = yol.replace(/\$\{[^}]*\}/g, "1").replace(/\/$/, "/1");
      // Ortak kök, kendisi sayfa değil
      if (href === "/panel/magaza") continue;
      sayi++;
      if (!ekranParadaAcik(href, "KES", tip)) kapali.push(`${f}: ${yol}`);
    }
  }
  assert.ok(sayi > 40, `tarama çalışıyor (${sayi} bağlantı)`);
  assert.deepEqual(kapali, []);
});

test("düğmeler: Şube ayarları'nın AsilPOS kartı para birimi başka şubede Ayarlar'a götürmez; Türk lirasında bugünkü bağlantı", () => {
  const data = { branchId: "nairobi", switchDay: null, stored: "saved", source: "panel", problem: null, envName: "X", sourceModpos: false, till: true, legacy: false } as const;
  const ciz = (d: object) => html(AsilposBranchCard as FunctionComponent<never>, { data: { ...data, ...d }, konsolUrl: null } as never);
  assert.match(ciz({ branchId: "marina" }), /href="\/panel\/ayarlar\?sube=marina#asilpos"/);
  const asil = ciz({ yabanci: { gecisUrl: "/yonetim/sube/nairobi" } });
  assert.match(asil, /href="\/yonetim\/sube\/nairobi"[^>]*>Geçiş gününü gir</);
  assert.doesNotMatch(asil, /\/panel\/ayarlar/);
  assert.match(ciz({ switchDay: "2026-12-23", yabanci: { gecisUrl: "/yonetim/sube/nairobi" } }), /href="\/yonetim\/sube\/nairobi"/);
  const oteki = ciz({ yabanci: { gecisUrl: null } });
  assert.doesNotMatch(oteki, /href=/);
});

test("AsilPOS kartı, kasası hâlâ eski kasa olan şube: denemede yazılmış Kasa raporunun sayıldığını iki yerde de söyler", () => {
  const data = { branchId: "tuzla", switchDay: null, stored: "saved", source: "panel", problem: null, envName: "X", sourceModpos: true, till: false, legacy: false } as const;
  for (const yer of ["ladmin", "konsol"]) {
    const t = html(AsilposBranchCard as FunctionComponent<never>, { data, yer, konsolUrl: null } as never);
    assert.match(t, /deneme sayılır: ürün satışları sayılmaz, Kasa raporu yazılmaz\. Yazılmış Kasa raporları kalır ve sayılır; denemeyse silin\./, yer);
    assert.doesNotMatch(t, /hiçbir hesaba girmez/, yer);
  }
});

// ---------------------------------------------------------------- Şube ayarları

test("ayarlar: Şube ayarları'nda para kartı yok; deneme e-postası Kasa raporunun açık olduğu şubede (P8a: Kenya'da da)", () => {
  const settings = { recipients: ["a@ornek.com"], emailEnabled: true };
  const tr = html(CashSettingsCard, { settings, branchId: "tuzla", emailConfigured: true } as never);
  assert.match(tr, /Deneme e-postası/);
  // Düğme Kasa raporunun kapısını izler: hazır ekran KES'te açık, kapalı ekranda (testHere false) düğme yok
  assert.equal(ekranParadaAcik("/panel/kasa", "KES"), true);
  const kapali = html(CashSettingsCard, { settings, branchId: "nairobi", emailConfigured: true, testHere: false } as never);
  assert.doesNotMatch(kapali, /Deneme e-postası/);
  assert.match(read("src/server/cash/settings-card.ts"), /testHere: ekranParadaAcik\("\/panel\/kasa", branch\?\.currency\),/);
  // Sayfa "parasiz": içe aktarma ağacında başka tutar yok (tarama testi); kart satırı koşulsuz kaldı
  assert.equal(EKRAN_PARA_SINIFI["/panel/subeler/[id]"].sinif, "parasiz");
});

// ---------------------------------------------------------------- Bu işin dışında kalanlar (belge)

test("açıklar: zil, asistan, MCP ve dışa aktarım ekran kapısının dışında (P5, P6, P8 kapatır)", () => {
  // Zil (TopActions) ve asistan (PanelAssistantGate) panel düzeninde, sayfanın kapısının dışında: yabancı şube seçiliyken
  // de çizilir; metinleri sunucu eyleminde tl ailesiyle ("₺") üretilir. Kenya'nın günü panele girmediği sürece (P12)
  // zilin kasa satırları boştur; P8 zilin ve asistanın tutar metinlerini biçimleyiciye geçirir
  const layout = read("src/app/panel/layout.tsx");
  assert.ok(layout.includes("<TopActionsWithUser />") && layout.includes("<PanelAssistantGate />"));
  assert.ok(!layout.includes("EkranKapisi"));
  // MCP ve dışa aktarım seçili şubeye bakmaz, ekran kaydını okumaz (P6: para birimine göre ayrım)
  for (const dir of ["src/lib/mcp", "src/app/api/export"]) {
    const files = readdirSync(join(root, dir), { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f));
    for (const f of files) assert.ok(!read(join(dir, f)).includes("ekranParadaAcik"), `${dir}/${f}`);
  }
});

// ---------------------------------------------------------------- Faturanın şubesi

test("faturanın şubesi: para birimi Türk lirası olmayan şube seçicide yok, yazılmaz, kendiliğinden gelen değer yok sayılır", async () => {
  const { invoiceBranchError, invoiceBranchOptions, newInvoiceBranch, tlFaturaSubesi, INVOICE_SHARED } = await import("../src/lib/invoice-branch");
  const kutuk = [
    { id: "tuzla", name: "Tuzla", active: true, sortOrder: 1, currency: "TRY" },
    { id: "marina", name: "Marina", active: true, sortOrder: 2 },
    { id: "nairobi", name: "Nairobi", active: true, sortOrder: 5, currency: "KES" },
  ];
  assert.deepEqual(invoiceBranchOptions(kutuk).map((o) => o.value), ["tuzla", "marina", INVOICE_SHARED], "seçicide KES şubesi yok");
  assert.equal(invoiceBranchError("nairobi", kutuk), paraKapaliHatasiMetni("/panel/faturalar"));
  assert.equal(invoiceBranchError("tuzla", kutuk), null);
  assert.equal(invoiceBranchError("marina", kutuk), null, "para birimi okunmamış satır Türk lirası sayılır");
  assert.equal(invoiceBranchError("yok", kutuk), "Şube bulunamadı; sayfayı yenileyin");
  // Kartın varsayılanı ve Paraşüt hesabının şubesi: KES şubesi yok sayılır, öbürleri olduğu gibi (eşitleme ve saveInvoice)
  assert.equal(tlFaturaSubesi("nairobi", kutuk), null);
  for (const v of ["tuzla", INVOICE_SHARED, null, "kutukte-yok"]) assert.equal(tlFaturaSubesi(v, kutuk), v);
  assert.deepEqual(newInvoiceBranch({ accountBranch: tlFaturaSubesi("nairobi", kutuk), supplierDefault: tlFaturaSubesi("nairobi", kutuk) }), { branchId: null, companyWide: false });
  // Eşitleme iki değeri de bu süzgeçten geçirir
  const sync = read("src/server/parasut/sync.ts");
  assert.match(sync, /const invoiceBranch = tlFaturaSubesi\(accountBranch, branches\)/);
  assert.match(sync, /tlFaturaSubesi\(supplierDefaultValue\(c\), branches\)/);
});

// ---------------------------------------------------------------- Başlıklar

test("başlıklar: açık ekranın sekmeleri ve kapalı ekranın başlığı kapalı ekrana götürmez", () => {
  // Tahmini stok parasız ve Kenya kafede (Mombasa) tipte de açık: Stok sekmeleri seçili şubenin tipini ve para birimini alır;
  // Sayım, Zayi & ikram ve Tutarlılık para biriminde kapalı, sekme kalmaz, çubuk çizilmez
  const tahmini = read("src/app/panel/sayim/tahmini/page.tsx");
  assert.match(tahmini, /<SectionTabs\s+section="stok" current="\/panel\/sayim" role=\{role\} tip=\{tip\} para=\{para\} \/>/);
  assert.equal(tahmini.match(/<Header role=\{user\.role\}[^>]*tip=\{tip\} para=\{para\} \/>/g)?.length, 3, "içeriğin her başlığı tip ve para birimini verir");
  for (const role of ["admin", "staff"] as const) assert.deepEqual(sectionTabsFor("stok", role, { businessType: "kafe", country: "KE" }, "KES"), [], `${role}: Kenya kafede Stok sekmesi yok`);
  assert.deepEqual(sectionTabsFor("stok", "admin", { businessType: "kafe", country: "TR" }, "TRY").map((t) => t.href), sectionTabsFor("stok", "admin").map((t) => t.href), "Türkiye'de bugünkü gibi");
  // Onaylar: başlık kapının dışında; "Reçete defteri" düğmesi Onaylar ve Reçete defteri açıksa (yüklenirken çizili)
  const onaylar = read("src/app/panel/onaylar/page.tsx");
  assert.match(onaylar, /<Suspense fallback=\{receteDefteri\(\)\}>\s*<ReceteDefteriDugmesi \/>/);
  assert.match(onaylar, /ekranKapaliHatasi\("\/panel\/onaylar"\), ekranKapaliHatasi\("\/panel\/receteler"\)/);
  assert.match(onaylar, /return onaylar \|\| receteler \? null : receteDefteri\(await istekDili\(\)\);/);
});
