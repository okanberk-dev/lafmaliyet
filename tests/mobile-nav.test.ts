// Telefon kabuğu: alt menü öğeleri, etkin öğe, gecikmiş ödeme rozeti ve üst çubuk başlığı
// (src/components/panel/nav.ts, bottom-nav.tsx, sidebar.tsx).
// Çalıştırma: npx tsx --test tests/mobile-nav.test.ts

import assert from "node:assert/strict";
import { test } from "node:test";

import { ASSISTANT_TAB, badgeText, BOTTOM_NAV, bottomNavActive, bottomNavFor, mobileTitleFor, NAV_TREE, navTreeFor, overdueCount } from "../src/components/panel/nav";
import { canOpen, STAFF_PATHS } from "../src/lib/roles";

test("yönetici alt menüsü: Genel bakış, Bugün, Kasa, Ödemeler, Tümü (Satışlar ve Faturalar çekmecede; kenar çubuğunun Menü grubuyla karışmasın diye 'Tümü')", () => {
  assert.deepEqual(
    BOTTOM_NAV.admin.map((i) => i.label),
    ["Genel bakış", "Bugün", "Kasa", "Ödemeler", "Tümü"],
  );
  assert.deepEqual(
    BOTTOM_NAV.admin.map((i) => i.href ?? null),
    ["/panel", "/panel/bugun", "/panel/kasa", "/panel/hatirlaticilar", null],
  );
  assert.equal(BOTTOM_NAV.admin.find((i) => i.id === "odemeler")?.badge, "overdue");
});

test("personel alt menüsü günün işleri; hepsi personelin açabildiği ekran (src/lib/roles.ts STAFF_PATHS)", () => {
  assert.deepEqual(
    BOTTOM_NAV.staff.map((i) => [i.label, i.href]),
    [
      ["Bugün", "/panel/bugun"],
      // 6 Kas 2026: Siparişler (uygulama siparişleri ve masa çağrıları) Zayi'nin yerine; Zayi çekmecede ve Bugün'de satır
      ["Siparişler", "/panel/siparisler"],
      ["Karaoke", "/panel/karaoke"],
      ["Kasa", "/panel/kasa"],
      ["Reçeteler", "/panel/receteler"],
    ],
  );
  assert.equal(BOTTOM_NAV.staff.find((i) => i.id === "siparisler")?.badge, "orders", "açık sipariş ve masa çağrısı sayısı");
  for (const item of BOTTOM_NAV.staff) assert.ok(canOpen("staff", item.href!), item.href);
  // Alt menüde olmayanlar: Hatırlatıcılarım (çekmece menü ve zil), Hesabım (profil menüsü), Sayım (çekmece; ay sonunda
  // Bugün'de satır ve telefon bildirimi), Kontrol listeleri (çekmece; açılış ve kapanış Bugün'de satır, zilde
  // "bekliyor"), Yardım (çekmecenin en altı ve profil menüsü), Zayi
  // (çekmecenin Stok grubu; Bugün'de satır), Vardiya (çekmece; Bugün'ün "Vardiyada: …" satırı, docs/VARDIYA.md)
  assert.deepEqual(
    STAFF_PATHS.filter((p) => !BOTTOM_NAV.staff.some((i) => i.href === p)).sort(),
    // Özel günler 4 Aralık 2026'da kaldırıldı (L5): personelin yolu değil, eski adres Kasa raporu'na yönlenir
    ["/panel/hatirlaticilarim", "/panel/hesap", "/panel/kontrol", "/panel/sayim", "/panel/vardiya", "/panel/yardim/personel", "/panel/zayi"],
  );
  // Beş öğe: 390 px'te hücre başına 78 px
  assert.equal(BOTTOM_NAV.staff.length, 5);
  assert.equal(BOTTOM_NAV.admin.length, 5);
});

test("panel asistanı alt menüde: yalnız yönetici ve asistan açıkken, ortada; beş öğe kalır, Genel bakış üst çubuğun karosunda", () => {
  // Yönetici + asistan: Bugün · Kasa · Asistan · Ödemeler · Tümü (docs/ASISTAN.md › Telefonda)
  const admin = bottomNavFor("admin", { assistant: true });
  assert.deepEqual(
    admin.map((i) => i.label),
    ["Bugün", "Kasa", "Asistan", "Ödemeler", "Tümü"],
  );
  assert.equal(admin.length, 5, "390 px'te hücre başına 78 px");
  assert.equal(admin[2], ASSISTANT_TAB);
  assert.equal(ASSISTANT_TAB.action, "assistant");
  assert.equal(ASSISTANT_TAB.href, undefined, "bağlantı değil, asistanı açan düğme");
  assert.equal(admin.find((i) => i.id === "odemeler")?.badge, "overdue", "gecikmiş rozeti çubukta kalır");
  // Asistan kapalıysa (ASISTAN_KAPALI) yöneticinin çubuğu değişmez
  assert.deepEqual(bottomNavFor("admin"), BOTTOM_NAV.admin);
  assert.deepEqual(bottomNavFor("admin", { assistant: false }), BOTTOM_NAV.admin);
  // Personel: asistan istense de sekme yok, çubuk bayt bayt aynı
  assert.deepEqual(bottomNavFor("staff", { assistant: true }), BOTTOM_NAV.staff);
  assert.equal(
    bottomNavFor("staff", { assistant: true }).some((i) => i.action === "assistant"),
    false,
  );
  // Genel bakış çekmecede de var (çubuktan çıkınca kaybolmaz)
  assert.ok(NAV_TREE.some((n) => n.href === "/panel"));
});

test("panel asistanı müdürün alt menüsünde (AS1-6): ortada, beş öğe kalır; sondaki Zayi çekmecede ve Bugün'de", () => {
  const m = bottomNavFor("manager", { assistant: true });
  assert.deepEqual(
    m.map((i) => i.label),
    ["Bugün", "Siparişler", "Asistan", "Onaylar", "Kasa"],
  );
  assert.equal(m[2], ASSISTANT_TAB);
  assert.equal(m.length, BOTTOM_NAV.manager.length);
  // Asistan kapalıysa müdürün çubuğu değişmez
  assert.deepEqual(bottomNavFor("manager"), BOTTOM_NAV.manager);
  assert.deepEqual(bottomNavFor("manager", { assistant: false }), BOTTOM_NAV.manager);
  // Zayi çekmecede kalır
  assert.ok(NAV_TREE.some((n) => n.href === "/panel/zayi" || (n.children ?? []).some((c) => c.href === "/panel/zayi")));
});

test("etkin öğe asistanla: açıkken Asistan, kapalıyken adres; Tümü yine çekmece", () => {
  const admin = bottomNavFor("admin", { assistant: true });
  assert.equal(bottomNavActive(admin, "/panel/kasa", false, true), "asistan");
  assert.equal(bottomNavActive(admin, "/panel/kasa", true, true), "asistan");
  assert.equal(bottomNavActive(admin, "/panel/kasa"), "kasa");
  assert.equal(bottomNavActive(admin, "/panel/kasa", true), "menu", "asistan sekmesi çekmece sayılmaz");
  // Genel bakış çubukta değil: ana sayfada (girişten sonraki ilk ekran) hiçbir öğe etkin değil, çekmece kapalıyken
  // "Tümü" yanmaz; çekmece açıkken Tümü, asistan açıkken Asistan. Çekmecedeki öteki ekranlar "Tümü"
  assert.equal(bottomNavActive(admin, "/panel"), null);
  assert.equal(bottomNavActive(admin, "/panel/"), null);
  assert.equal(bottomNavActive(admin, "/panel", true), "menu");
  assert.equal(bottomNavActive(admin, "/panel", false, true), "asistan");
  assert.equal(bottomNavActive(admin, "/panel/urunler"), "menu");
  // Sekmesi olmayan listede asistan açık olsa da etkisiz
  assert.equal(bottomNavActive(BOTTOM_NAV.staff, "/panel/bugun", false, true), "bugun");
  assert.equal(bottomNavActive(BOTTOM_NAV.admin, "/panel", false, true), "genel");
});

test("her alt menü bağlantısı kenar çubuğunda da var (çekmecede kaybolan ekran yok)", () => {
  const hrefs = new Set(NAV_TREE.flatMap((n) => [n.href, ...(n.children ?? []).map((c) => c.href)]).filter(Boolean));
  hrefs.add("/panel/hesap"); // profil menüsünde
  for (const item of [...BOTTOM_NAV.admin, ...BOTTOM_NAV.staff]) {
    if (item.href) assert.ok(hrefs.has(item.href), item.href);
  }
});

test("etkin öğe: adres eşleşmesi, alt sayfalar, çekmecedeki ekranlar Menü'yü yakar", () => {
  const admin = BOTTOM_NAV.admin;
  assert.equal(bottomNavActive(admin, "/panel"), "genel");
  assert.equal(bottomNavActive(admin, "/panel/bugun"), "bugun");
  assert.equal(bottomNavActive(admin, "/panel/kasa"), "kasa");
  // Çubuktan çıkan Satışlar ve Faturalar çekmecede: "Menü"
  assert.equal(bottomNavActive(admin, "/panel/satislar"), "menu");
  assert.equal(bottomNavActive(admin, "/panel/faturalar"), "menu");
  assert.equal(bottomNavActive(admin, "/panel/hatirlaticilar"), "odemeler");
  // "/panel" yalnızca tam eşleşir: başka her ekran Genel bakış'ı yakmaz
  assert.equal(bottomNavActive(admin, "/panel/urunler"), "menu");
  assert.equal(bottomNavActive(admin, "/panel/urunler/12"), "menu");
  assert.equal(bottomNavActive(admin, "/panel/ayarlar"), "menu");
  // Benzer önekler karışmaz
  assert.equal(bottomNavActive(admin, "/panel/satislar-arsiv"), "menu");
  // Çekmece açıkken Menü etkin
  assert.equal(bottomNavActive(admin, "/panel/satislar", true), "menu");
});

test("personelde Menü öğesi yok: eşleşmeyen adres hiçbir öğeyi yakmaz", () => {
  const staff = BOTTOM_NAV.staff;
  assert.equal(bottomNavActive(staff, "/panel/bugun"), "bugun");
  // Sayım çekmecede (ay sonunda Bugün'de satır): hiçbir öğe yanmaz
  assert.equal(bottomNavActive(staff, "/panel/sayim"), null);
  assert.equal(bottomNavActive(staff, "/panel/receteler"), "receteler");
  assert.equal(bottomNavActive(staff, "/panel/hesap"), null);
  assert.equal(bottomNavActive(staff, "/panel/kasa"), "kasa");
  assert.equal(bottomNavActive(staff, "/panel/karaoke"), "karaoke");
  assert.equal(bottomNavActive(staff, "/panel/hatirlaticilarim"), null);
  assert.equal(bottomNavActive(staff, "/panel/zayi"), null, "Zayi çekmecede");
  assert.equal(bottomNavActive(staff, "/panel/siparisler"), "siparisler");
  assert.equal(bottomNavActive(staff, "/panel/tutarlilik"), null);
  assert.equal(bottomNavActive(staff, "/panel/bugun", true), "bugun");
});

test("gecikmiş ödeme sayısı yalnızca ödeme grubundaki 'danger' bildirimleri sayar", () => {
  assert.equal(overdueCount(null), 0);
  assert.equal(overdueCount([]), 0);
  assert.equal(
    overdueCount([
      { group: "odeme", kind: "danger" },
      { group: "odeme", kind: "warning" },
      { group: "odeme", kind: "info" },
      { group: "uyari", kind: "danger" },
      { group: "odeme", kind: "danger" },
      { kind: "danger" },
    ]),
    2,
  );
});

test("rozet metni: 0 ya da geçersizse yok, 9'dan fazlası 9+", () => {
  assert.equal(badgeText(0), null);
  assert.equal(badgeText(-1), null);
  assert.equal(badgeText(Number.NaN), null);
  assert.equal(badgeText(1), "1");
  assert.equal(badgeText(9), "9");
  assert.equal(badgeText(10), "9+");
  assert.equal(badgeText(120), "9+");
});

test("üst çubuk başlığı: kısa adlar, alt sayfalar, bilinmeyen ekran", () => {
  assert.equal(mobileTitleFor("/panel"), "Genel bakış");
  assert.equal(mobileTitleFor("/panel/"), "Genel bakış");
  assert.equal(mobileTitleFor("/panel/satislar"), "Satışlar");
  assert.equal(mobileTitleFor("/panel/faturalar"), "Faturalar");
  assert.equal(mobileTitleFor("/panel/hatirlaticilar"), "Ödemeler");
  assert.equal(mobileTitleFor("/panel/urunler"), "Ürünler");
  assert.equal(mobileTitleFor("/panel/urunler/42"), "Ürünler");
  assert.equal(mobileTitleFor("/panel/urunler/fiyatlar"), "Fiyatlar");
  assert.equal(mobileTitleFor("/panel/karaoke/doluluk"), "Doluluk");
  assert.equal(mobileTitleFor("/panel/komisyonlar"), "Komisyonlar");
  assert.equal(mobileTitleFor("/panel/karaoke"), "Karaoke");
  assert.equal(mobileTitleFor("/panel/giderler"), "Sabit giderler");
  assert.equal(mobileTitleFor("/panel/gelir-gider"), "Gelir-gider");
  // Sade Vergi (14 Aralık 2026) tek ekran: eski alt sayfaları ona yönlenir, başlığı da Vergi
  assert.equal(mobileTitleFor("/panel/vergi"), "Vergi");
  assert.equal(mobileTitleFor("/panel/vergi/kurallar"), "Vergi");
  assert.equal(mobileTitleFor("/panel/personel"), "Maaşlar");
  assert.equal(mobileTitleFor("/panel/harcamalar"), "Harcamalar");
  assert.equal(mobileTitleFor("/panel/hatirlaticilar/nakit"), "Nakit planı");
  assert.equal(mobileTitleFor("/panel/sayim"), "Stok sayımı");
  assert.equal(mobileTitleFor("/panel/tutarlilik"), "Tutarlılık");
  assert.equal(mobileTitleFor("/panel/receteler"), "Reçete defteri");
  assert.equal(mobileTitleFor("/panel/hesap"), "Hesabım");
  assert.equal(mobileTitleFor("/panel/ayarlar"), "Ayarlar");
  assert.equal(mobileTitleFor("/panel/karaoke"), "Karaoke");
  assert.equal(mobileTitleFor("/panel/hatirlaticilarim"), "Hatırlatıcılarım");
  assert.equal(mobileTitleFor("/panel/onaylar"), "Onaylar");
  // Özel günler kaldırıldı (L5): menüde yok, başlığı da yok (adres Kasa raporu'na yönlenir)
  assert.equal(mobileTitleFor("/panel/ozel-gunler"), "L'Affogato");
  assert.equal(mobileTitleFor("/panel/kasa"), "Kasa raporu");
  assert.equal(mobileTitleFor("/panel/yardim/personel"), "Yardım");
  assert.equal(mobileTitleFor("/panel/bugun"), "Bugün");
  // Kontrol listeleri: liste sayfası menünün adını alır, yönetici alt sayfaları kısa adını
  assert.equal(mobileTitleFor("/panel/kontrol"), "Kontrol listeleri");
  assert.equal(mobileTitleFor("/panel/kontrol/7"), "Kontrol listeleri");
  assert.equal(mobileTitleFor("/panel/kontrol/gecmis"), "Kontrol geçmişi");
  assert.equal(mobileTitleFor("/panel/kontrol/duzenle"), "Listeleri düzenle");
  assert.equal(mobileTitleFor("/panel/kontrol/duzenle/2"), "Listeleri düzenle");
  assert.equal(mobileTitleFor("/panel/bilinmeyen"), "L'Affogato");
});

test("Onaylar yöneticide üst düzeyde, Bugün'ün hemen altında; personelin Yardım'ı çekmecede, en altta; Özel günler hiçbir ağaçta yok", () => {
  const adminIds = navTreeFor("admin").map((n) => n.id);
  assert.equal(adminIds.indexOf("onaylar"), adminIds.indexOf("bugun") + 1);
  // Menü grubunda artık yok (tek yerde)
  assert.ok(!NAV_TREE.find((n) => n.id === "menu")?.children?.some((c) => c.href === "/panel/onaylar"));
  const staffTree = navTreeFor("staff");
  assert.ok(!staffTree.some((n) => n.href === "/panel/onaylar"));
  assert.equal(staffTree.at(-1)?.href, "/panel/yardim/personel");
  // Özel günler 4 Aralık 2026'da kaldırıldı (L5): hiçbir rolün ağacında (alt öğe dahil) yok
  const hrefs = (role: "admin" | "manager" | "staff") => navTreeFor(role).flatMap((n) => [n.href, ...(n.children ?? []).map((c) => c.href)]);
  for (const role of ["admin", "manager", "staff"] as const) assert.ok(!hrefs(role).includes("/panel/ozel-gunler"), role);
  // Yöneticinin ağacında personelin Yardım'ı yok
  assert.ok(!navTreeFor("admin").some((n) => n.href === "/panel/yardim/personel"));
});
