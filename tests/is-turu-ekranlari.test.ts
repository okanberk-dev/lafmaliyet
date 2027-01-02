// Şube tipine göre ekranlar ve örtük Tuzla bağı (KP-10; docs/SUBE.md › Şube tipine göre ekranlar):
//
// sabit      Tuzla, Marina ve "Tümü" (kafe, TR) için menü ağacı, alt menü, komut paleti ve bölüm sekmeleri PR öncesiyle
//            AYNI: beklenen değer bu dalın tabanında üretildi (tests/fixtures/kp10-kafe-menu.golden.json). Şube satırı
//            profilli de (TR, kafe) profilsiz de (eski okuyucu) aynı ağacı verir.
// perakende  Kenya perakende şubesi (ev ve yaşam, KE) seçiliyken beklenen ağaç; kafeye ve Türkiye'ye özel ekranlar yok.
// birleşim   Kafe TR dışı (yalnız Türkiye ekranları kapalı) ve perakende TR (yalnız kafe ekranları kapalı).
// kapı       Gizli ekranın sayfası tipKapisi'yle "Bu şubede kullanılmıyor" der; eylemleri ekranAcikOlmali ile reddeder.
// ayarlar    Şube ayarları kartları: kafe TR'de hepsi (sayfa PR öncesiyle aynı), yabancı ve perakende şubede ilgisizler yok.
// inceleme   Maaşlar kapalı şubede Personel belgeleri ve avansların boş metni çıkmaz değil; yabancı şubede cihaz
//            seçilmediyse akşam hatırlatması Pavo demez (sayım ve hakediş: tests/is-turu-ekranlari-db.test.ts).
// bağ        Yeni TR kafe şubesi bugünkü gibi Tuzla'ya örtük bağlı; KE ya da perakende şube bağsız (kendi değeri), elle
//            bağlanabilir; Paraşüt ve komisyonda yalnız o tipteki şube (15 Aralık 2026: Türkiye ve Kenya ayrı; kayıtlı bağ
//            okunur). Boş değer her grupta güvenli (takvim, komisyon, eski kasa, Paraşüt hesabı).
//
// Çalıştırma: npx tsx --test tests/is-turu-ekranlari.test.ts

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { bottomNavFor, navTreeFor, paletSayfalari, screenFeatureOn, SECTION_TABS, sectionTabsFor, withSpares } from "../src/components/panel/nav";
import { BRANCH_FEATURE_IDS, featureInScope, kapsamSubeTipi } from "../src/lib/branch-features";
import { CALENDAR_GROUP, COMMISSION_GROUP, MODPOS_GROUP, PARASUT_GROUP, tillDeviceFor, tillDeviceGenitive } from "../src/lib/branch-settings/groups";
import { settingDependents, settingLinkError, settingLinkTargets, settingMode, settingSource } from "../src/lib/branch-settings/rules";
import { ALL_BRANCHES, type BranchRow } from "../src/lib/branches";
import { CASH_EVENING_HOUR } from "../src/lib/cash-report";
import { effectiveSettings } from "../src/lib/commission/report";
import { DEFAULT_SETTINGS } from "../src/lib/constants";
import { parasutAccounts } from "../src/lib/parasut/accounts";
import {
  ayarKartiTipteAcik,
  bolumTipteAcik,
  calisanYokMetni,
  ekranTipteAcik,
  TIPLI_AYAR_KARTLARI,
  TIPLI_EKRANLAR,
  tipliEkran,
  type SubeTipi,
  type TipliAyarKarti,
  varsayilanSubeyeOrtukBaglanir,
} from "../src/lib/sube-tipi";

import { turkceKaynak } from "./helpers/turkce-kaynak";

const read = turkceKaynak;

const ROLES = ["admin", "manager", "staff"] as const;

const tuzla: BranchRow = { id: "tuzla", name: "Tuzla", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 0, features: ["karaoke", "siparis", "garson", "yemek_karti", "site"] };
const marina: BranchRow = { id: "marina", name: "Marina", kind: "fiziksel", posSource: "asilpos", active: true, openedOn: null, sortOrder: 1, features: ["siparis", "garson", "yemek_karti", "site"] };
const online: BranchRow = { id: "online", name: "laffogato.net", kind: "online", posSource: "yok", active: true, openedOn: null, sortOrder: 2 };
/** Göçten sonra listBranches'in verdiği profil (Tuzla ve Marina: TR, TRY, kafe, tr, kendi) */
const profilli = (b: BranchRow): BranchRow => ({ ...b, country: "TR", currency: "TRY", businessType: "kafe", sector: null, locale: "tr", ownership: "kendi" });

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
const mombasa: BranchRow = { ...profilli({ ...marina, id: "mombasa", name: "Mombasa Kafe", sortOrder: 5, features: ["yemek_karti"] }), country: "KE", currency: "KES", locale: "en" };
const izmir: BranchRow = { ...profilli({ ...marina, id: "izmir", name: "İzmir Mağaza", sortOrder: 6, features: ["barkod", "stok"] }), businessType: "perakende", sector: "ev_yasam" };
const bodrum: BranchRow = profilli({ ...marina, id: "bodrum", name: "Bodrum", sortOrder: 3, features: ["yemek_karti"] });

const tree = (n: ReturnType<typeof navTreeFor>) => n.map((x) => ({ id: x.id, label: x.label, href: x.href ?? null, children: x.children?.map((c) => ({ id: c.id, label: c.label, href: c.href })) ?? null }));
const short = (n: ReturnType<typeof navTreeFor>) => n.map((x) => (x.children ? `${x.id}:${x.label}[${x.children.map((c) => c.id).join(",")}]` : `${x.id}:${x.label}`));

/** Kenar çubuğunun yaptığını yapar (sidebar.tsx): kapsamın özellikleri ve tek şube seçiliyken şubenin tipi */
function menuOf(scope: string, branches: readonly BranchRow[], role: (typeof ROLES)[number]) {
  const features = BRANCH_FEATURE_IDS.filter((f) => featureInScope(f, scope, branches));
  const tip = kapsamSubeTipi(scope, branches);
  const allowed = (i: { roles: readonly string[]; href: string }) => i.roles.includes(role) && screenFeatureOn(i.href, features, tip);
  return {
    features,
    tree: tree(navTreeFor(role, features, tip)),
    bottom: [false, true].map((assistant) => bottomNavFor(role, { assistant, features, tip }).map((i) => i.id + "|" + (i.href ?? ""))),
    // Kenar çubuğunun paleti (paletSayfalari): menü grupları, alt satır ve kapısı açıksa mağaza ekranları (KP-49)
    palette: paletSayfalari(allowed).map((i) => i.href),
    tabs: Object.fromEntries(Object.keys(SECTION_TABS).map((s) => [s, sectionTabsFor(s as keyof typeof SECTION_TABS, role, tip).map((t) => t.href)])),
  };
}

const GOLDEN = JSON.parse(read("tests/fixtures/kp10-kafe-menu.golden.json")) as Record<string, ReturnType<typeof menuOf>>;

test("sabit: Tuzla, Marina ve Tümü'nün menüsü (ağaç, alt menü, palet, sekmeler) PR öncesiyle aynı", () => {
  const setler: [string, BranchRow[]][] = [
    ["profilsiz", [tuzla, marina, online]],
    ["profilli", [tuzla, marina, online].map(profilli)],
    // Kütükte perakende ve yabancı şube varken de Tuzla, Marina ve Tümü'nün menüsü değişmez
    ["yeni şubelerle", [...[tuzla, marina, online].map(profilli), nairobi, mombasa, izmir]],
  ];
  for (const [ad, branches] of setler) {
    for (const scope of ["tuzla", "marina", ALL_BRANCHES]) {
      for (const role of ROLES) {
        const key = `${scope}:${role}`;
        assert.ok(GOLDEN[key], `taban değeri var: ${key}`);
        // Yeni şubelerle "Tümü"nün özellik listesine perakende kimlikleri eklenir (menüde karşılığı yok); menü aynı
        const { features, ...menu } = menuOf(scope, branches, role);
        const { features: tabanOzellik, ...taban } = GOLDEN[key];
        assert.deepEqual(menu, taban, `${ad} · ${key}`);
        assert.deepEqual(features.filter((f) => tabanOzellik.includes(f)), tabanOzellik, `${ad} · ${key}: kafe özellikleri`);
        if (ad !== "yeni şubelerle") assert.deepEqual(features, tabanOzellik, `${ad} · ${key}: özellikler`);
      }
    }
  }
  // Yeni TR kafe şubesi de (Bodrum) kafenin ağacını görür: yalnız özellikleri farkı (karaoke, sipariş kapalı) var
  const bodrumAgac = menuOf("bodrum", [...[tuzla, marina].map(profilli), bodrum], "admin").tree;
  assert.deepEqual(bodrumAgac, menuOf("bodrum", [tuzla, marina, { ...bodrum, country: undefined, businessType: undefined }], "admin").tree, "profil TR kafe ile profilsiz aynı");
});

test("sabit: tip verilmeyen çağrılar (Yardım, asistanın ekran listesi) bugünkü gibi", () => {
  for (const role of ROLES) assert.deepEqual(tree(navTreeFor(role)), tree(navTreeFor(role, undefined, null)), role);
  for (const e of TIPLI_EKRANLAR) {
    assert.equal(ekranTipteAcik(e.href, null), true, `Tümü: ${e.href}`);
    assert.equal(ekranTipteAcik(e.href, { country: "TR", businessType: "kafe" }), true, `kafe TR: ${e.href}`);
    assert.equal(ekranTipteAcik(e.href, {}), true, `profilsiz: ${e.href}`);
  }
  assert.equal(kapsamSubeTipi(ALL_BRANCHES, [nairobi]), null, "Tümü'de tip yok");
  assert.equal(kapsamSubeTipi("online", [online, nairobi]), null, "online kanalda tip yok");
  assert.equal(kapsamSubeTipi("yok", [nairobi]), null, "kütükte olmayan kapsam");
  assert.deepEqual(kapsamSubeTipi("nairobi", [nairobi]), { businessType: "perakende", sector: "ev_yasam", country: "KE" });
});

test("perakende KE: beklenen menü ağacı ve alt menü", () => {
  const branches = [...[tuzla, marina, online].map(profilli), nairobi];
  assert.deepEqual(short(navTreeFor("admin", menuOf("nairobi", branches, "admin").features, kapsamSubeTipi("nairobi", branches))), [
    "genel:Genel bakış",
    "bugun:Bugün",
    "onaylar:Onaylar",
    "kasa:Kasa raporu",
    "vardiya:Vardiya ayarlama",
    "kafe:Mağaza[kontrol-listeleri,hatirlaticilarim-yonetici]",
    // Mağazada (KP-23) grubun adı Katalog: kafenin Ürünler'i ve Fiyatlar'ı tipte açık (para biriminde kapalı, ekran-para.test.ts)
    // ve mağazanın Ürünler ile Ürün bul ekranları
    "menu:Katalog[urunler,fiyatlar,magaza-urunler,magaza-urun-bul]",
    // Mağazanın Sayım'ı (KP-48a), Mal kabul'ü ve Stok çıkışı (KP-49) Stok grubunda; kafenin Zayi'si perakendede kapalı (KP-49).
    // Stok özeti (KP-24a) yönetici ve müdürde (stok.onay)
    "stok:Stok[magaza-sayim,magaza-mal-kabul,magaza-stok-cikisi,magaza-stok,magaza-bolumler]",
    "satis:Satış[satislar,analiz]",
    "alis:Alış & gider[faturalar,tedarikciler,giderler]",
    "finans:Kâr & ödemeler[gelir-gider,hatirlaticilar]",
    // Kaçak raporu tipe bağlı değil (PN13): mağazada mağazanın sayımlarıyla
    "raporlar:Raporlar[rapor-subeler,rapor-iscilik,rapor-kacak,rapor-kayip]",
    "ayarlar:Ayarlar[genel-ayarlar,kullanicilar,subeler]",
    "yardim:Yardım",
  ]);
  const tip = kapsamSubeTipi("nairobi", branches);
  const f = menuOf("nairobi", branches, "staff").features;
  assert.deepEqual(short(navTreeFor("manager", f, tip)), [
    "bugun:Bugün",
    "onaylar:Onaylar",
    "kasa:Kasa raporu",
    "vardiya:Vardiya ayarlama",
    "kontrol:Kontrol listeleri",
    "menu:Katalog[magaza-urunler,magaza-urun-bul]",
    "stok:Stok[magaza-sayim,magaza-mal-kabul,magaza-stok-cikisi,magaza-stok,magaza-bolumler]",
    "raporlar:İşçilik / ciro",
    "hatirlaticilarim:Hatırlatıcılarım",
    "yardim-personel:Yardım",
  ]);
  assert.deepEqual(short(navTreeFor("staff", f, tip)), [
    "bugun:Bugün",
    "kasa:Kasa raporu",
    "vardiya:Vardiya",
    "kontrol:Kontrol listeleri",
    // Personelde Katalog'un tek öğesi (Ürün bul, KP-23) doğrudan bağlantı
    "menu:Ürün bul",
    "stok:Stok[magaza-sayim,magaza-mal-kabul,magaza-stok-cikisi]",
    "hatirlaticilarim:Hatırlatıcılarım",
    "yardim-personel:Yardım",
  ]);
  // Alt menü beş hücre kalır: Siparişler, Karaoke ve Reçeteler yerine yedekler (Zayi perakendede kapalı: KP-49); mağazada
  // Sayım (KP-48a) ilk, personelde ve müdürde Ürün bul (KP-23) ikinci, Mal kabul (KP-49) üçüncü hücreye girer, önce yedekten
  // gelen öğeler, sonra "Tümü"den önceki son bağlantı çekmecede kalır. Stok çıkışı seyrek iş: çekmecede ve komut paletinde
  assert.deepEqual(menuOf("nairobi", branches, "staff").bottom[0], ["magaza-sayim|/panel/magaza/sayim", "magaza-urun-bul|/panel/magaza/urun-bul", "magaza-mal-kabul|/panel/magaza/mal-kabul", "bugun|/panel/bugun", "kasa|/panel/kasa"]);
  assert.deepEqual(menuOf("nairobi", branches, "manager").bottom[0], ["magaza-sayim|/panel/magaza/sayim", "magaza-urun-bul|/panel/magaza/urun-bul", "magaza-mal-kabul|/panel/magaza/mal-kabul", "bugun|/panel/bugun", "onaylar|/panel/onaylar"]);
  for (const role of ["staff", "manager", "admin"] as const) for (const alt of menuOf("nairobi", branches, role).bottom) assert.equal(alt.some((x) => x.startsWith("magaza-stok-cikisi|") || x.startsWith("zayi|")), false, `${role}: alt menüde Stok çıkışı ve Zayi yok`);
  assert.deepEqual(menuOf("nairobi", branches, "admin").bottom[0], ["magaza-sayim|/panel/magaza/sayim", "genel|/panel", "bugun|/panel/bugun", "kasa|/panel/kasa", "menu|"]);
  assert.deepEqual(menuOf("nairobi", branches, "admin").bottom[1], ["magaza-sayim|/panel/magaza/sayim", "bugun|/panel/bugun", "asistan|", "kasa|/panel/kasa", "menu|"]);
  // Komut paleti: kafeye ve Türkiye'ye özel kayıtlar yok
  const palette = menuOf("nairobi", branches, "admin").palette;
  for (const href of ["/panel/zayi", "/panel/hammaddeler", "/panel/receteler", "/panel/sayim", "/panel/tutarlilik", "/panel/komisyonlar", "/panel/urunler/site", "/panel/parasut", "/panel/parasut#urun-baglantilari", "/panel/personel", "/panel/personel#sgk-oranlari", "/panel/hatirlaticilar/nakit", "/panel/siparisler", "/panel/karaoke", "/panel/karaoke/doluluk"]) {
    assert.equal(palette.includes(href), false, `palette yok: ${href}`);
  }
  // Kaçak raporu (PN13) mağazada mağazanın sayımlarıyla, şubenin para biriminde: paletde var
  assert.equal(palette.includes("/panel/raporlar/kacak"), true, "palette var: Kaçak raporu");
  // Mağaza ekranları (KP-48a, KP-49, KP-24a, KP-23) paletin sonunda: Sayım, Mal kabul, Stok çıkışı, Stok özeti, Bölümler, Ürünler, Ürün bul
  assert.deepEqual(palette.slice(-7), ["/panel/magaza/sayim", "/panel/magaza/mal-kabul", "/panel/magaza/stok-cikisi", "/panel/magaza/stok", "/panel/magaza/bolumler", "/panel/magaza/urunler", "/panel/magaza/urun-bul"]);
  for (const href of ["/panel", "/panel/bugun", "/panel/kasa", "/panel/satislar", "/panel/giderler", "/panel/faturalar", "/panel/vardiya", "/panel/kontrol", "/panel/kullanicilar", "/panel/subeler", "/panel/personel/belgeler", "/panel/personel/avans", "/panel/urunler"]) {
    assert.equal(palette.includes(href), true, `palette var: ${href}`);
  }
  // Sekmeler: Maaşlar, Nakit planı, Sayım ve Tutarlılık yok; tek kalan sekme çizilmez. Kaçak raporu mağazada var (PN13)
  assert.deepEqual(menuOf("nairobi", branches, "admin").tabs, {
    giderler: ["/panel/giderler", "/panel/harcamalar", "/panel/personel/belgeler", "/panel/personel/avans"],
    stok: [],
    raporlar: ["/panel/raporlar", "/panel/raporlar/iscilik", "/panel/raporlar/kacak", "/panel/raporlar/kayip"],
    odeme: [],
  });
});

test("perakende: İç depolar açıkken Stok grubunda Depo transferi (herkes) ve Depolar (yetkili); kapalıyken ikisi de yok", () => {
  const depolu: BranchRow = { ...nairobi, features: [...(nairobi.features ?? []), "icdepo"] };
  const branches = [...[tuzla, marina, online].map(profilli), depolu];
  const tip = kapsamSubeTipi("nairobi", branches);
  const f = menuOf("nairobi", branches, "admin").features;
  const stok = (role: (typeof ROLES)[number]) => short(navTreeFor(role, f, tip)).find((x) => x.startsWith("stok:"));
  assert.equal(stok("admin"), "stok:Stok[magaza-sayim,magaza-mal-kabul,magaza-stok-cikisi,magaza-depo-transferi,magaza-stok,magaza-bolumler,magaza-depolar]");
  assert.equal(stok("manager"), "stok:Stok[magaza-sayim,magaza-mal-kabul,magaza-stok-cikisi,magaza-depo-transferi,magaza-stok,magaza-bolumler,magaza-depolar]");
  assert.equal(stok("staff"), "stok:Stok[magaza-sayim,magaza-mal-kabul,magaza-stok-cikisi,magaza-depo-transferi]");
  // Palet: mağaza ekranlarının arasında, menünün sırasıyla
  assert.deepEqual(menuOf("nairobi", branches, "admin").palette.slice(-9), [
    "/panel/magaza/sayim",
    "/panel/magaza/mal-kabul",
    "/panel/magaza/stok-cikisi",
    "/panel/magaza/depo-transferi",
    "/panel/magaza/stok",
    "/panel/magaza/bolumler",
    "/panel/magaza/depolar",
    "/panel/magaza/urunler",
    "/panel/magaza/urun-bul",
  ]);
  assert.equal(menuOf("nairobi", branches, "staff").palette.includes("/panel/magaza/depolar"), false, "personelde Depolar yok");
  // Alt menü değişmez
  for (const role of ROLES) assert.deepEqual(menuOf("nairobi", branches, role).bottom, menuOf("nairobi", [...[tuzla, marina, online].map(profilli), nairobi], role).bottom, role);
  // Özellik kapalıyken (ya da kafede, Tümü'de) iki ekran kapalı; stok kapalıyken icdepo tek başına açmaz
  for (const href of ["/panel/magaza/depolar", "/panel/magaza/depo-transferi", "/panel/magaza/depo-transferi/12", "/panel/magaza/bolumler-arasi"]) {
    assert.equal(screenFeatureOn(href, ["stok", "icdepo"], tip), true, href);
    assert.equal(screenFeatureOn(href, ["stok"], tip), false, `${href}: icdepo kapalı`);
    assert.equal(screenFeatureOn(href, ["icdepo"], tip), false, `${href}: stok kapalı`);
    assert.equal(screenFeatureOn(href, ["stok", "icdepo"], { businessType: "kafe", country: "TR" }), false, `${href}: kafe`);
    assert.equal(screenFeatureOn(href, ["stok", "icdepo"], null), false, `${href}: Tümü`);
  }
  // Etiketler (KP-52): etiket özelliğiyle, yönetici ve müdürde
  assert.equal(screenFeatureOn("/panel/magaza/etiket", ["stok", "etiket"], tip), true);
  for (const [f, t] of [[["stok"], tip], [["etiket"], tip], [["stok", "etiket"], { businessType: "kafe", country: "TR" }], [["stok", "etiket"], null]] as const) assert.equal(screenFeatureOn("/panel/magaza/etiket", [...f], t), false, JSON.stringify([f, t]));
  // Öbür mağaza ekranları icdepo'ya bağlı değil
  for (const href of ["/panel/magaza/sayim", "/panel/magaza/mal-kabul", "/panel/magaza/stok-cikisi", "/panel/magaza/stok", "/panel/magaza/urun-bul", "/panel/magaza/bolumler", "/panel/magaza/sayim/topla"]) assert.equal(screenFeatureOn(href, ["stok"], tip), true, href);
  assert.equal(screenFeatureOn("/panel/magaza/bolumler", ["stok"], { businessType: "kafe", country: "TR" }), false, "Mağaza'nın bölümleri kafede yok");
  assert.equal(screenFeatureOn("/panel/magaza/bolumler", ["icdepo"], tip), false, "stok kapalı");
  assert.equal(screenFeatureOn("/panel/magaza/sayim/topla", ["stok"], { businessType: "kafe", country: "TR" }), false, "önceki sayımları toplama kafede yok");
});

test("birleşim: kafe TR dışı yalnız Türkiye ekranlarını, perakende TR yalnız kafe ekranlarını kapatır", () => {
  const branches = [...[tuzla, marina].map(profilli), mombasa, izmir];
  const turkiye = ["/panel/parasut", "/panel/personel", "/panel/hatirlaticilar/nakit", "/panel/komisyonlar", "/panel/vergi"];
  // Zayi & ikram (KP-49) kafenin ekranı: mağazada fire stok çıkışıyla (hasar, kayıp) yazılır. Kaçak raporu tipe bağlı değil
  // (PN13): mağazada mağazanın sayımlarıyla
  const kafe = ["/panel/menu", "/panel/hammaddeler", "/panel/receteler", "/panel/sayim", "/panel/tutarlilik", "/panel/urunler/site", "/panel/siparisler", "/panel/karaoke", "/panel/komisyonlar", "/panel/zayi"];
  assert.equal(tipliEkran("/panel/raporlar/kacak"), undefined, "Kaçak raporu tipe bağlı değil");
  assert.equal(ekranTipteAcik("/panel/raporlar/kacak", kapsamSubeTipi("izmir", branches)), true, "perakende TR'de tipte açık");
  const kapali = (id: string) => TIPLI_EKRANLAR.filter((e) => !ekranTipteAcik(e.href, kapsamSubeTipi(id, branches))).map((e) => e.href).sort();
  assert.deepEqual(kapali("mombasa"), [...turkiye].sort(), "kafe KE");
  assert.deepEqual(kapali("izmir"), [...kafe].sort(), "perakende TR");
  assert.deepEqual(kapali("nairobi"), [], "kütükte yoksa tip yok");
  assert.deepEqual(kapali("tuzla"), [], "Tuzla");
  // Kafe KE: hammadde, reçete, sayım açık; Maaşlar kapalı ama Personel belgeleri ve avanslar açık
  const t = kapsamSubeTipi("mombasa", branches);
  assert.equal(screenFeatureOn("/panel/hammaddeler", undefined, t), true);
  assert.equal(screenFeatureOn("/panel/personel#sgk-oranlari", undefined, t), false);
  assert.equal(screenFeatureOn("/panel/personel/belgeler", undefined, t), true);
  assert.equal(screenFeatureOn("/panel/personel/avans", undefined, t), true);
  assert.equal(screenFeatureOn("/panel/parasut?durum=bekleyen", undefined, t), false, "sorgulu adres");
  assert.equal(screenFeatureOn("/panel/hatirlaticilar", undefined, t), true, "Ödemeler açık, Nakit planı kapalı");
  assert.equal(screenFeatureOn("/panel/hatirlaticilar/nakit", undefined, t), false);
  // Perakende TR: Paraşüt, Maaşlar, Nakit planı açık; Kafe grubunun adı Mağaza
  const p = kapsamSubeTipi("izmir", branches);
  for (const href of ["/panel/parasut", "/panel/personel", "/panel/hatirlaticilar/nakit"]) assert.equal(screenFeatureOn(href, undefined, p), true, href);
  assert.equal(navTreeFor("admin", [], p).find((n) => n.id === "kafe")?.label, "Mağaza");
  assert.equal(navTreeFor("admin", [], t).find((n) => n.id === "kafe")?.label, "Kafe", "kafe KE'de Kafe");
  // Alt sayfa en uzun kayıtla eşleşir: Stok sayımı'nın alt ekranları sayımla birlikte kapalı
  assert.equal(tipliEkran("/panel/sayim/eldeki")?.href, "/panel/sayim");
  assert.equal(tipliEkran("/panel/personel/avans"), undefined, "Maaşlar tam adres");
  assert.equal(tipliEkran("/panel/urunler"), undefined, "Ürünler tipe bağlı değil");
});

test("alt menü yedekleri: kafe şubesinde bugünkü gibi, kapalı yedek sıraya girmez", () => {
  const items = [
    { id: "a", label: "A", icon: (() => null) as never, href: "/panel/receteler" },
    { id: "b", label: "B", icon: (() => null) as never, href: "/panel/kasa" },
  ];
  const spares = [
    { id: "s", label: "S", icon: (() => null) as never, href: "/panel/sayim" },
    { id: "z", label: "Z", icon: (() => null) as never, href: "/panel/zayi" },
    { id: "k", label: "K", icon: (() => null) as never, href: "/panel/kontrol" },
  ];
  assert.deepEqual(withSpares(items, spares, [], null).map((i) => i.id), ["a", "b"], "tip yok: süzme yok");
  // Perakendede Stok sayımı da Zayi de (KP-49) kapalı: ikisi de atlanır
  assert.deepEqual(withSpares(items, spares, [], { businessType: "perakende", country: "KE" }).map((i) => i.id), ["k", "b"], "Sayım ve Zayi kapalı yedek atlandı");
  assert.deepEqual(withSpares(items, spares, [], { businessType: "kafe", country: "TR" }).map((i) => i.id), ["a", "b"], "kafede süzme yok");
});

test("kapı: gizli ekranın sayfası tipKapisi'yle, eylemleri ekranAcikOlmali ile korunur", () => {
  const sayfalar: [string, string][] = [
    ["src/app/panel/hammaddeler/page.tsx", "/panel/hammaddeler"],
    ["src/app/panel/receteler/page.tsx", "/panel/receteler"],
    ["src/app/panel/sayim/page.tsx", "/panel/sayim"],
    ["src/app/panel/sayim/eldeki/page.tsx", "/panel/sayim/eldeki"],
    ["src/app/panel/sayim/gecmis-donem/page.tsx", "/panel/sayim/gecmis-donem"],
    ["src/app/panel/sayim/mal-girisi/page.tsx", "/panel/sayim/mal-girisi"],
    ["src/app/panel/sayim/tahmini/page.tsx", "/panel/sayim/tahmini"],
    ["src/app/panel/tutarlilik/page.tsx", "/panel/tutarlilik"],
    ["src/app/panel/komisyonlar/page.tsx", "/panel/komisyonlar"],
    ["src/app/panel/parasut/page.tsx", "/panel/parasut"],
    ["src/app/panel/personel/page.tsx", "/panel/personel"],
    ["src/app/panel/hatirlaticilar/nakit/page.tsx", "/panel/hatirlaticilar/nakit"],
    ["src/app/panel/vergi/page.tsx", "/panel/vergi"],
  ];
  for (const [file, href] of sayfalar) {
    assert.ok(read(file).includes(`tipKapisi("${href}"`), `${file} kapıyı çağırır`);
    assert.ok(tipliEkran(href), `${href} kayıtta`);
  }
  // Sarmalayıcı kapı (EkranKapisi): Zayi perakende şubede kapalı (KP-49); kapalıyken sayfanın içeriği hiç çizilmez
  const sarili: [string, string][] = [
    ["src/app/panel/zayi/page.tsx", "/panel/zayi"],
    ["src/app/panel/menu/page.tsx", "/panel/menu"],
  ];
  for (const [file, href] of sarili) {
    assert.ok(read(file).includes(`<EkranKapisi path="${href}"`), `${file} kapıyla sarılı`);
    assert.ok(tipliEkran(href), `${href} kayıtta`);
  }
  // Kayıttaki her ekranın ya kendi kapısı var ya da özelliğe / site bağına bağlı (zaten "Bu şubede kullanılmıyor" der)
  const ozellikli = ["/panel/siparisler", "/panel/karaoke", "/panel/urunler/site"];
  for (const e of TIPLI_EKRANLAR) assert.ok(ozellikli.includes(e.href) || [...sayfalar, ...sarili].some(([, h]) => h === e.href), `${e.href} kapılı`);
  assert.ok(read("src/app/panel/urunler/site/page.tsx").includes("siteScopeVisible"), "site menüsü sitesiz şubede yönlenir");

  const eylemler: [string, string, number][] = [
    ["src/server/actions/ingredients.ts", "/panel/hammaddeler", 5],
    ["src/server/actions/price-holds.ts", "/panel/hammaddeler", 3],
    ["src/server/actions/recipe-requests.ts", "/panel/receteler", 4],
    ["src/server/actions/stock.ts", "/panel/sayim", 2],
    ["src/server/actions/stok-girisi.ts", "/panel/sayim/mal-girisi", 3],
    ["src/server/actions/stock-estimate.ts", "/panel/sayim/tahmini", 2],
    ["src/server/actions/stok-defteri.ts", "/panel/sayim/eldeki", 9],
    ["src/server/actions/consistency.ts", "/panel/tutarlilik", 5],
    ["src/server/actions/parasut.ts", "/panel/parasut", 18],
    ["src/server/actions/invoice-readings.ts", "/panel/parasut", 2],
    ["src/server/actions/cash-plan.ts", "/panel/hatirlaticilar/nakit", 2],
    ["src/server/actions/commission.ts", "/panel/komisyonlar", 2],
    // Asistanın dar personel yolları (AS1-5): işe giriş, ücret değişikliği ve geri alması
    ["src/server/actions/costs.ts", "/panel/personel", 7],
    // Zayi (KP-49): perakende şubede tipte kapalı; ekranAcikOlmali para birimine de bakar (eski paraAcikOlmali'nin yerine)
    ["src/server/actions/waste.ts", "/panel/zayi", 1],
    ["src/server/actions/waste-requests.ts", "/panel/zayi", 1],
    ["src/server/actions/menu-sayfasi.ts", "/panel/menu", 1],
  ];
  for (const [file, href, n] of eylemler) {
    const src = read(file);
    assert.equal(src.split(`await ekranAcikOlmali("${href}"`).length - 1, n, `${file}: ${n} eylem`);
    // Ret attempt'in içinde: UserError kullanıcıya metin olarak döner (fırlatılmış hata değil)
    for (const m of src.matchAll(/export async function (\w+)[\s\S]*?(?=\nexport |$)/g)) {
      const body = m[0];
      const at = body.indexOf("await ekranAcikOlmali(");
      if (at >= 0) assert.ok(body.indexOf("return attempt(") >= 0 && body.indexOf("return attempt(") < at, `${file} › ${m[1]}: ret attempt içinde`);
    }
  }
  // Onaylar'ın reçete incelemesi (yönetici, Onaylar ekranı) ve sabit giderler korunmaz: ekranları her şubede açık
  const recete = read("src/server/actions/recipe-requests.ts");
  for (const fn of ["reviewRecipeChange", "approveNewProduct"]) {
    const body = recete.slice(recete.indexOf(`export async function ${fn}`)).split("\nexport ")[0];
    assert.equal(body.includes("ekranAcikOlmali"), false, fn);
  }
  const costs = read("src/server/actions/costs.ts");
  for (const fn of ["saveFixedExpense", "endFixedExpense", "deleteFixedExpense", "saveInvestment"]) {
    const body = costs.slice(costs.indexOf(`export async function ${fn}`)).split("\nexport ")[0];
    assert.equal(body.includes("ekranAcikOlmali"), false, fn);
  }
  // Bugün'ün satırları tipe göre süzülür (sayım, Paraşüt bağlantısı, fiyatsız hammadde); KP-56'dan beri aynı süzgeç para
  // birimine de bakar (yabancı para birimli mağazada Bugün parasız: tests/ekran-para.test.ts)
  assert.match(read("src/app/panel/bugun/page.tsx"), /const tasks = acik\(acikIsler\(dayTasks\(data\.facts, dilde\(bicim\.birim\)\), tip, para\)\);/);
  assert.match(read("src/app/panel/bugun/logic.ts"), /return tasks\.filter\(\(t\) => !t\.href \|\| \(ekranTipteAcik\(t\.href, tip\) && ekranParadaAcik\(t\.href, para, tip\)\)\);/);
  // Kenar çubuğu tipi kapsamdan alır ve ağaca, palete ve alt menüye verir
  const sidebar = read("src/components/panel/sidebar.tsx");
  assert.match(sidebar, /const tip = branch \? kapsamSubeTipi\(branch\.scope, branch\.branches, !!kapsam\) : null;/);
  assert.match(sidebar, /navTreeFor\(user\.role, features, tip\)/);
  assert.match(sidebar, /screenFeatureOn\(i\.href, features, tip\)/);
  assert.match(sidebar, /tip=\{tip\}/);
});

test("ayarlar: Şube ayarları kartları kafe TR'de PR öncesiyle aynı, yabancı ve perakende şubede ilgisizler yok", () => {
  const kartlar = Object.keys(TIPLI_AYAR_KARTLARI) as TipliAyarKarti[];
  const acik = (tip: SubeTipi) => kartlar.filter((k) => ayarKartiTipteAcik(k, tip)).sort();
  assert.deepEqual(acik({ country: "TR", businessType: "kafe" }), [...kartlar].sort(), "kafe TR: hepsi");
  assert.deepEqual(acik({}), [...kartlar].sort(), "profilsiz: hepsi");
  assert.deepEqual(acik({ country: "KE", businessType: "perakende", sector: "ev_yasam" }), [], "perakende KE: hiçbiri");
  assert.deepEqual(acik({ country: "KE", businessType: "kafe" }), ["faturaStok", "stokKipi"], "kafe KE");
  assert.deepEqual(acik({ country: "TR", businessType: "perakende", sector: "ev_yasam" }), ["kasaCihazi", "parasut"], "perakende TR");
  assert.equal(bolumTipteAcik("kasaWhatsapp", { country: "TR" }), true);
  assert.equal(bolumTipteAcik("kasaWhatsapp", {}), true);
  assert.equal(bolumTipteAcik("kasaWhatsapp", { country: "KE", businessType: "kafe" }), false);

  // Sayfa: tipli her kart kartAcik'la sarılı; kafe TR'de koşul doğru olduğundan kartın bugünkü koşulu değişmeden kalır
  const page = read("src/app/panel/subeler/[id]/page.tsx");
  for (const k of kartlar) assert.ok(page.includes(`kartAcik("${k}")`), `kart: ${k}`);
  // Paraşüt kartının yuvası: ülkesi TR olmayan şubede aynı yuvada bilgi kartı (KP-51 b, PN04)
  assert.match(page, /\{kartAcik\("parasut"\) \? \(\s*isletmeGeneli \? \(\s*<TurkceKart >\s*<ParasutLinkCard data=\{parasut\} \/>\s*<\/TurkceKart>\s*\) : null\s*\) : \(\s*<MuhasebeBaglantisiCard branch=\{branch\} \/>\s*\)\}/, "muhasebe kartının yuvası");
  // Banka POS kartı her şubede (yabancı şube de banka POS'unu girer); Türkiye'nin yazarkasa seçenekleri yalnız Türkiye'de
  assert.ok(page.includes(`<TillDeviceCard view={device} asilpos={tillHere} yazarkasa={kartAcik("kasaCihazi")} />`));
  assert.ok(page.includes(`const paketServisHere = tillHere && branch.posSource === "asilpos" && kartAcik("paketServis");`));
  assert.ok(page.includes(`{invoiceSource.linked && kartAcik("faturaStok") ? <StockInvoiceCard`));
  assert.ok(page.includes(`{kartAcik("stokKipi") ? <StockKipCard branchId={branch.id}`));
  assert.ok(page.includes(`{isletmeGeneli && kartAcik("komisyon") && (hasFeature(branch, "yemek_karti") || commission.link?.sharedWith.length) ? (`));
  // Öbür kartlar koşulsuz kaldı (Özellikler, kasa raporu alıcıları, kimlik, kör sayım, takvim, vardiya saatleri)
  for (const card of ["<BranchFeaturesCard ", "<CashSettingsCard ", "<BranchIdentityCard ", "<BlindCountCard", "<CalendarCard view={calendar} />", "<ShiftPresetsCard"]) {
    const line = page.split("\n").find((l) => l.includes(card));
    assert.ok(line && line.trim().startsWith("<"), `${card} koşulsuz`);
  }
  // Kasa raporunun WhatsApp metni yabancı şubede yok; Tuzla ve Marina'da bugünkü gibi
  const kasa = read("src/app/panel/kasa/page.tsx");
  assert.ok(kasa.includes(`whatsappHere: own ? bolumTipteAcik("kasaWhatsapp", own) : true,`));
  assert.ok(kasa.includes("const whatsapp = report && view.whatsappHere !== false"));
});

// ---------------------------------------------------------------- Örtük Tuzla bağı

const links = (rows: { branchId: string; sameAs: string | null }[]) => rows;
const tills = [...[tuzla, marina].map(profilli), bodrum, nairobi, mombasa, izmir];

test("bağ: yeni TR kafe şubesi bugünkü gibi Tuzla'ya örtük bağlı; KE ya da perakende şube bağsız", () => {
  assert.equal(varsayilanSubeyeOrtukBaglanir({}), true, "profilsiz şube bugünkü gibi");
  assert.equal(varsayilanSubeyeOrtukBaglanir({ country: "TR", businessType: "kafe" }), true);
  assert.equal(varsayilanSubeyeOrtukBaglanir({ country: "KE", businessType: "kafe" }), false);
  assert.equal(varsayilanSubeyeOrtukBaglanir({ country: "TR", businessType: "perakende" }), false);
  for (const g of [PARASUT_GROUP, COMMISSION_GROUP, MODPOS_GROUP, CALENDAR_GROUP]) {
    const none = links([]);
    assert.deepEqual(settingMode(g, bodrum, none), { kind: "linked", to: "tuzla", implicit: true }, `${g.id}: Bodrum (TR kafe)`);
    assert.deepEqual(settingMode(g, "bodrum", none), { kind: "linked", to: "tuzla", implicit: true }, `${g.id}: kimlikle çağrı bugünkü kural`);
    assert.deepEqual(settingMode(g, profilli(marina), none), { kind: "linked", to: "tuzla", implicit: true }, `${g.id}: Marina aynı`);
    assert.deepEqual(settingMode(g, marina, none), { kind: "linked", to: "tuzla", implicit: true }, `${g.id}: Marina profilsiz aynı`);
    assert.deepEqual(settingMode(g, profilli(tuzla), none), { kind: "own" }, `${g.id}: Tuzla kendi`);
    for (const b of [nairobi, mombasa, izmir]) {
      assert.deepEqual(settingMode(g, b, none), { kind: "own" }, `${g.id}: ${b.id} bağsız`);
      // Kaynak kendisi (boş ya da varsayılan değer); Tuzla'nın değeri okunmaz
      assert.equal(settingSource(g, b.id, none, tills).from, b.id, `${g.id}: ${b.id} kendi değerinden okur`);
      // Elle bağlanabilir: Tuzla hedefler arasında, bağ geçerli, bağlanınca Tuzla'dan okur. Paraşüt (Türkiye) ve komisyon
      // (Türkiye kafesi) tipe bağlı: o tipte olmayan şube bağlanamaz (15 Aralık 2026, Türkiye ve Kenya ayrı)
      const kart: TipliAyarKarti | null = g === PARASUT_GROUP ? "parasut" : g === COMMISSION_GROUP ? "komisyon" : null;
      if (!kart || ayarKartiTipteAcik(kart, b)) {
        assert.ok(settingLinkTargets(g, b.id, none, tills).some((t) => t.id === "tuzla"), `${g.id}: ${b.id} Tuzla'ya bağlanabilir`);
        assert.equal(settingLinkError(g, b.id, "tuzla", none, tills), null, `${g.id}: ${b.id} bağ geçerli`);
      } else {
        assert.deepEqual(settingLinkTargets(g, b.id, none, tills), [], `${g.id}: ${b.id} bağlanamaz`);
        assert.match(settingLinkError(g, b.id, "tuzla", none, tills) ?? "", new RegExp(`^${b.name} şubesinde .+ kullanılmıyor`), `${g.id}: ${b.id} bağ reddedilir`);
      }
      // Kayıtlı bağ (kural gelmeden kurulmuş) her grupta okunmaya devam eder
      const linked = links([{ branchId: b.id, sameAs: "tuzla" }]);
      assert.deepEqual(settingMode(g, b, linked), { kind: "linked", to: "tuzla", implicit: false }, `${g.id}: ${b.id} elle bağlı`);
      assert.equal(settingSource(g, b.id, linked, tills).from, "tuzla");
    }
    // Tuzla'nın ayarını kullananlar: Marina ve Bodrum (örtük), yabancı ve perakende şube değil
    assert.deepEqual(settingDependents(g, "tuzla", links([]), tills).map((b) => b.id), ["marina", "bodrum"], `${g.id}: Tuzla'ya bağlılar`);
    // Marina'nın kaynağı bugünkü gibi Tuzla
    assert.equal(settingSource(g, "marina", links([]), tills).from, "tuzla", `${g.id}: Marina Tuzla'dan okur`);
  }
});

test("bağ: boş değer her grupta güvenli (takvim, komisyon, eski kasa, Paraşüt hesabı)", () => {
  // Takvim: ayda açık gün ve rapor saati varsayılanla (gün hesabı 0'a bölmez)
  const takvim = CALENDAR_GROUP.read({}, {});
  assert.equal(takvim.openDays, DEFAULT_SETTINGS.acikGun);
  assert.ok(takvim.openDays > 0, "açık gün pozitif");
  assert.equal(takvim.eveningHour, CASH_EVENING_HOUR);
  // Komisyon: her kanal varsayılan ödeme süresiyle; eski kasa ay yedeği kapalı
  const kanallar = effectiveSettings(COMMISSION_GROUP.read({}, {}).channels);
  assert.ok(Object.values(kanallar).every((c) => c.payDays > 0), "ödeme süreleri pozitif");
  assert.equal(MODPOS_GROUP.read({}, {}).monthFallback, false);
  assert.deepEqual(PARASUT_GROUP.read({}, {}), {});
  // Paraşüt hesapları: yabancı şube hesap açmaz (listede yok, eşitlenmez); perakende TR kendi hesabıyla (bağlanana kadar
  // ayarsız: configuredParasutAccounts eşitlemeye almaz); Tuzla'nın hesabını yalnız Tuzla, Marina ve Bodrum kullanır
  const accs = parasutAccounts(links([]), tills);
  assert.deepEqual(
    accs.map((a) => [a.id, a.users]),
    [
      ["tuzla", ["tuzla", "marina", "bodrum"]],
      ["izmir", ["izmir"]],
    ],
  );
  // Var olan kurulum (Tuzla, Marina) bugünkü gibi tek hesap
  assert.deepEqual(parasutAccounts(links([]), [tuzla, marina, online]).map((a) => [a.id, a.users]), [["tuzla", ["tuzla", "marina"]]]);
});

test("inceleme: Maaşlar kapalı şubede belgeler ve avansların boş metni kişinin nereden ekleneceğini söyler", () => {
  // Kafe ve perakende Türkiye şubesi, "Tümü": bugünkü metin
  for (const tip of [null, tuzla, marina, izmir]) {
    assert.equal(calisanYokMetni("belge", tip), "Önce Maaşlar'dan çalışanları ekleyin; belgeleri burada kişi kişi girilir.");
    assert.equal(calisanYokMetni("avans", tip), "Önce Maaşlar'dan çalışanları ekleyin; avanslar burada kişi kişi tutulur.");
  }
  // Ülkesi TR olmayan şube (Maaşlar kapalı): Tümü'de Maaşlar'dan, şube seçilerek; maaşı Türkiye'nin SGK oranlarıyla
  for (const tip of [nairobi, mombasa]) {
    assert.equal(ekranTipteAcik("/panel/personel", tip), false);
    for (const ne of ["belge", "avans"] as const) {
      const m = calisanYokMetni(ne, tip);
      assert.match(m, /^Maaşlar bu şubede kullanılmıyor \(Türkiye'deki şubelerde\)\. Çalışan, Tümü görünümünde Maaşlar'dan bu şube seçilerek eklenir/);
      assert.match(m, /Türkiye'nin SGK oranlarıyla/);
    }
  }
  for (const [p, ne] of [
    ["src/app/panel/personel/belgeler/page.tsx", "belge"],
    ["src/app/panel/personel/avans/page.tsx", "avans"],
  ] as const) {
    assert.match(read(p), new RegExp(`emptyText=\\{calisanYokMetni\\("${ne}", tip\\)\\}`), p);
  }
  for (const p of ["src/app/panel/personel/belgeler/docs-board.tsx", "src/app/panel/personel/avans/advance-board.tsx"]) {
    assert.match(read(p), /title="Henüz çalışan yok" description=\{emptyText\}/, p);
  }
});

test("inceleme: yabancı şubede cihaz seçilmediyse akşam hatırlatması banka POS'u der; Türkiye şubesinde bugünkü gibi", () => {
  // Türkiye şubesi (profilli ya da profilsiz): cihaz yoksa bugünkü metin (Pavo)
  for (const b of [tuzla, marina, bodrum, izmir]) {
    assert.equal(tillDeviceFor(null, b.country), null, b.id);
    assert.equal(tillDeviceGenitive(tillDeviceFor(null, b.country)), "Pavo'nun", b.id);
  }
  // Ülkesi TR olmayan şube: "banka POS'unun"; seçilmiş cihaz her şubede seçildiği gibi
  for (const b of [nairobi, mombasa]) assert.equal(tillDeviceGenitive(tillDeviceFor(null, b.country)), "banka POS'unun", b.id);
  assert.equal(tillDeviceFor("tokenx", "KE"), "tokenx");
  assert.equal(tillDeviceFor("tokenkablo", "TR"), "tokenkablo");
  const kasa = read("src/server/bell/kasa.ts");
  assert.match(kasa, /deviceOf: \(id\) => tillDeviceFor\(devices\.get\(id\)\?\.value\.device \?\? null, branches\.find\(\(b\) => b\.id === id\)\?\.country\),/);
});
