/**
 * Rollerin erişebildiği ekranlar ve yapabildikleri: TEK KAYNAK (docs/ROLLER.md). proxy.ts (sayfa yönlendirmesi), giriş
 * sonrası yönlendirme, menü ve alt menü ekran listelerine (`canOpen`), sayfalar ve sunucu eylemleri yetenek tablosuna
 * (`can`; src/server/auth/dal.ts › requireCan) bakar. Testler (tests/roller.test.ts) menüdeki her öğenin rolüyle buradaki
 * kuralın aynı olduğunu ve her sunucu eyleminin bir yetki kapısından geçtiğini denetler. Asıl yetki yine her sayfada ve
 * her sunucu eyleminde ayrıca denetlenir.
 *
 * Üç rol (src/lib/constants.ts › ROLES):
 * - Yönetici (admin): her şey.
 * - Müdür (manager): şubesinin günlük işletmesi; şubesine KİLİTLİ (hesabında şube zorunlu). Personelin her ekranı, kasa
 *   raporlarının rakamları ve onaysız düzeltme, Onaylar (şubesinin istekleri), vardiya yazma, Teslim defteri, şubesinin
 *   günü ve İşçilik / ciro. Maaş ve kişisel ücret, Paraşüt, ayarlar, kullanıcılar, yedek, anahtarlar ve öteki
 *   şubeler yok.
 * - Personel (staff): günün işleri (değişmedi).
 * Muhasebeci (accountant) rolü 4 Aralık 2026'da KALDIRILDI (sahibin kararı: "Sistemi muhasebeciye vermek istemiyorum").
 * Değer veritabanında okunur kalır (eski hesaplar, İşlem geçmişi) ama hiçbir şey açmaz: yeni hesaba verilemez
 * (`ASSIGNABLE_ROLES`), oturumu tanınmaz (`isRole`), giriş reddedilir; var olan hesaplar göçle pasif yapıldı
 * (drizzle/0120_muhasebeci_kaldir.sql; silinmedi). docs/ROLLER.md › Muhasebeci rolü kaldırıldı.
 * Varsayılan KAPALI: tabloda olmayan her şey yalnız yöneticinin.
 */

import type { Role } from "./constants";
import type { Dil } from "./dil";
import { genelBakisHesapMetin } from "./genel-bakis-hesap-metin";

// ---------------------------------------------------------------- Yetenekler (eylem düzeyi)

/**
 * Eylem düzeyi yetenekler: rol → yapabildikleri. Sayfa ve eylemler `requireCan(yetenek)` (src/server/auth/dal.ts),
 * istemci ve saf kurallar `can(rol, yetenek)` ile sorar. Yeni bir yetenek eklenince satırı burada yazılır; rol listesinde
 * olmayan her rol için KAPALIDIR.
 */
export const CAPABILITIES = {
  /** İş kaydı yazmak (kasa raporu, zayi, sayım, kontrol listesi, sipariş aşaması …): her yazan eylemin tabanı */
  "kayit.yaz": ["admin", "manager", "staff"],
  /**
   * Şubenin günlük işletmesini doğrudan yönetmek: kasa raporunu onaysız düzeltmek ve silmek, kilitli ya da eski güne
   * yazmak, kasadan çıkanı ve zayi / ikramı doğrudan, kafe kapalı günü işaretlemek
   */
  "isletme.yonet": ["admin", "manager"],
  /** Kasa raporlarının rakamları ve geçmişi (fark, devir, beklenen nakit, yazarkasa kümülatifi; kör kasa yok) */
  "kasa.rakam": ["admin", "manager"],
  /**
   * Karaoke tutarları (ön ödeme; Kasa raporunun site satırı): kasa e-postasının kitlesiyle aynı. Müdür ve personel
   * görmez, online toplamı herkes görür (docs/ROLLER.md › Müdür)
   */
  "karaoke.tutar": ["admin"],
  /** Personelin isteklerini onaylamak ya da reddetmek (Onaylar; müdür yalnız şubesininkileri, reçete önerisi hariç) */
  onay: ["admin", "manager"],
  /** Vardiya planını yazmak (müdür şubesinin) */
  "vardiya.yaz": ["admin", "manager"],
  /** Şubenin işletme raporları: Bugün'ün şube günü (ciro, kasa farkı, geçen hafta), İşçilik / ciro */
  "rapor.sube": ["admin", "manager"],
  /** Muhasebe ekranları: faturalar, gelir-gider, aylık harcamalar, muhasebe paketinin indirmesi */
  "muhasebe.oku": ["admin"],
  /**
   * Kasadan çıkanın bütün gider kategorileri (maaş, kira, reklam): seçmek ve satırda adını görmek. Müdür personelin
   * kategorilerini seçer (malzeme, bakım, temizlik); öbür satırın yalnız türünü ve tutarını görür, kategori adını ve
   * satırın metnini görmez (kasadan ödenen maaş ve avans kişisel ücrettir; `ownerRowAmountOnly`)
   */
  "kategori.tum": ["admin"],
  /** Maaşlar ve kişisel ücretler: Maaşlar, avanslar, personel belgeleri */
  maas: ["admin"],
  /** Yönetim: ayarlar, kullanıcılar, Paraşüt, yedek, anahtarlar, şube ayarları, Claude bağlantısı, tam dışa aktarım */
  yonetim: ["admin"],
  /** Bütün şubeleri görmek ve seçmek (müdür ve şubesi seçilmiş personel şubesine kilitli) */
  // yönetici-kapsamı: muaf rolün yeteneği; sınırlı yöneticide "Tümü" şubelerinin toplamı (kisiKumesi)
  "sube.tumu": ["admin"],
  /**
   * Perakende kataloğu (KP-20; docs/PERAKENDE-KATALOG.md): mağaza şubesinin ürünlerini okumak ve yazmak. Müdür yalnız kendi
   * şubesinin; alış maliyeti yalnız yöneticide. Mağazanın rol × ekran × eylem tablosu: src/lib/perakende/magaza-yetkileri.ts
   * (KP-56; müdürün ürün ve fiyatı sahibe soruldu, S13: "yalnız yönetici" derse buradan müdür çıkar)
   */
  "katalog.yonet": ["admin", "manager"],
  /**
   * Mağaza stok belgesi (KP-46a; docs/MAGAZA-STOK.md): sayım, mal kabul ve stok çıkışı belgesi açmak, okutmak, sayımı bitirmek,
   * mal kabulü tamamlamak. Yalnız perakende şubede ve stok açıkken; müdür ve personel yalnız kendi şubesinin belgesine
   * (şubesiz personel hiçbir belgeye). Sayan beklenen miktarı görmez (kör sayım). Tablo: src/lib/perakende/magaza-yetkileri.ts.
   * İç depolar açıkken belgenin yerini seçmek ve depo transferini açıp okutup tamamlamak da (toplam stok değişmez)
   */
  "stok.say": ["admin", "manager", "staff"],
  /**
   * Mağaza stok belgesinin yetkili işleri (KP-46a): sayımın onayı ve sayılmayanlar kararı ("Değiştirme" ya da "Sıfırla"),
   * saymaya devam, iptal, onaylı belgeyi geri çekmek, stok çıkışını tamamlamak, beklenen miktarı ve farkı görmek. İç depoları
   * (Depolar) eklemek, düzenlemek, arşivlemek ve transferde kaynakta bilinenden fazlası uyarısını görmek de
   */
  "stok.onay": ["admin", "manager"],
} as const satisfies Record<string, readonly Role[]>;

export type Capability = keyof typeof CAPABILITIES;

/** Bu rol bu yeteneğe sahip mi (tabloda olmayan rol için hayır) */
export function can(role: Role | null | undefined, cap: Capability): boolean {
  return !!role && (CAPABILITIES[cap] as readonly Role[]).includes(role);
}

/**
 * Yönetici mi: `requireAdmin`in (src/server/auth/dal.ts) kuralı. Yalnız yöneticinin eylemine giden düğme ekranda da buna
 * bakar: müdür kasanın rakamlarını yöneticinin düzeyinde okusa da (`cashAudience`) o düğmeleri görmez (Kasa raporunun
 * "Kümülatifi temizle"si ve "Banka POS'a yaz"ı; tests/kasa-mudur-dugmeleri.test.ts)
 */
// yönetici-kapsamı: muaf rol tanımı
export function isAdmin(role: Role | null | undefined): boolean {
  // yönetici-kapsamı: muaf rol tanımı; kapsamı çağıran sorar
  return role === "admin";
}

/**
 * Kaldırılan roller: değeri veritabanında okunur kalır (eski hesap, İşlem geçmişi), hiçbir şey açmaz. Muhasebeci
 * (accountant) 4 Aralık 2026'da kaldırıldı; hesapları göçle pasif yapıldı (drizzle/0120_muhasebeci_kaldir.sql)
 */
export const RETIRED_ROLES: readonly Role[] = ["accountant"];

/** Kaldırılan bir rol mü (oturumu tanınmaz, giriş reddedilir, hesap yeniden aktif yapılamaz) */
export function isRetiredRole(role: string | null | undefined): boolean {
  return !!role && (RETIRED_ROLES as readonly string[]).includes(role);
}

/** Kaldırılan rolün yeni hesaba, rol değişikliğine ya da eski hesabı yeniden aktif yapmaya yanıtı (sunucu eylemleri) */
export const RETIRED_ROLE_REFUSAL = "Muhasebeci rolü kaldırıldı: yönetici, müdür ya da personel seçin";

/** Yeni hesaba ve rol değişikliğine verilebilen roller (Kullanıcılar & roller, Yönetim konsolu, sunucu eylemleri) */
export const ASSIGNABLE_ROLES = ["admin", "manager", "staff"] as const satisfies readonly Role[];
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

/**
 * Oturum açabilen bilinen bir rol mü (oturum çerezi ve veritabanı satırı için). Kaldırılan rol (muhasebeci) değil: eski
 * çerezi tanınmaz, kişi giriş ekranına döner
 */
export function isRole(v: unknown): v is Role {
  return v === "admin" || v === "manager" || v === "staff";
}

/**
 * Hesabı şubesine kilitli olabilen roller: personel (şubesi seçiliyse) ve müdür (şube ZORUNLU; şubesi yoksa ya da pasifse
 * oturum açılmaz, src/server/auth/dal.ts). Kilit oturumdan okunur (src/server/branch-scope.ts › lockedBranch); eylemlere
 * gelen `role` değerine güvenilmez.
 */
// yönetici-kapsamı: muaf rol listesi
export const BRANCH_ROLES: readonly Role[] = ["manager", "staff"];

/**
 * Müdür şubesine kilitli olmak ZORUNDA (docs/ROLLER.md): şubesi yoksa (veritabanı kısıtı bunu zaten engeller) ya da şubesi
 * pasife alındıysa hesabı kullanılmaz. Oturumu yok sayılır, girişi reddedilir (src/server/auth/dal.ts,
 * src/server/actions/auth.ts) ve bildirim almaz (src/server/notify/reachable.ts aynı kuralı sorguda söyler). Personelde
 * şube pasife alınınca kilit kalkar ("Tümü"); müdürde kalkarsa öteki şubeleri görürdü, o yüzden kapalı.
 */
export function managerWithoutBranch(u: { role: string; branchId: string | null; branchActive: boolean | null }): boolean {
  // yönetici-kapsamı: muaf müdürün kuralı
  return u.role === "manager" && (!u.branchId || u.branchActive !== true);
}

/**
 * Kişinin müdürü olduğu şube; müdür değilse (yönetici, personel) ya da şubesi yoksa null. Onaylar'ın kuralıyla aynı ölçü
 * (src/server/staff-requests/branch.ts › reviewBranchRefusal): gerçek rol müdür ve hesabının şubesi. Kişi oturumdan gelir;
 * şubesi pasif müdürün oturumu zaten açılmaz (`managerWithoutBranch`)
 */
export function managedBranch(me: { role: Role; realRole?: Role; branchId?: string | null }): string | null {
  // yönetici-kapsamı: muaf müdürün kuralı
  return realRoleOf(me) === "manager" && me.branchId ? me.branchId : null;
}

/** Hesabında şube zorunlu olan roller (Kullanıcılar & roller, davet ve veritabanı kısıtı users_manager_branch_ck) */
export const BRANCH_REQUIRED_ROLES: readonly Role[] = ["manager"];

/**
 * Çekirdeklerin (kasa, zayi, kasadan çıkan, kapalı gün, istekler) iki düzeyi: "admin" doğrudan yazar, "staff" kurallara ve
 * onaya bağlı. Müdür çekirdeğe "admin" düzeyinde girer, şubesi oturumdan kilitli kalır. Okuma düzeyi için `cashAudience`.
 */
export function opsLevel(role: Role): "admin" | "staff" {
  return can(role, "isletme.yonet") ? "admin" : "staff";
}

/** Kasa okumalarının (DTO, kör kasa, fotoğraf) düzeyi: rakamları gören rol "admin" DTO'sunu alır */
export function cashAudience(role: Role): "admin" | "staff" {
  return can(role, "kasa.rakam") ? "admin" : "staff";
}

/**
 * Müdürün personel gibi kullandığı ekranların çekirdek düzeyi (karaoke, kontrol listesi, sayım, reçete önerisi, sipariş,
 * özel gün, kasadaki fiyatlar): yalnız yönetici "admin", öteki her rol "staff" (varsayılan kapalı)
 */
// yönetici-kapsamı: muaf düzey tanımı; kapsamı çağıran sorar
export function adminLevel(role: Role): "admin" | "staff" {
  // yönetici-kapsamı: muaf düzey tanımı; kapsamı çağıran sorar
  return role === "admin" ? "admin" : "staff";
}

/** Çekirdeğe giden kişi: düzeyi (`role`) ve gerçek rolü (`realRole`) */
export type Actor<T extends { role: Role }> = Omit<T, "role" | "realRole"> & { role: "admin" | "staff"; realRole: Role };

/**
 * Çekirdeğe giden kişi: rolü çekirdeğin iki düzeyinden birine çevrilmiş (`opsLevel` ya da `adminLevel`). Çekirdekler
 * "admin" | "staff" bekler; gerçek rol eylemin kapısında (requireCan) denetlenmiştir, şube kilidi oturumdan okunur.
 * Gerçek rol `realRole`'de kalır: düzey yazım yolunu seçer, yalnız yöneticinin olanlara (bütün kategoriler, başkasının
 * yüklediği fotoğraf, tedarikçi ödemesine bağlı satır) çekirdek gerçek role bakar (`realRoleOf`; docs/ROLLER.md).
 */
export function asActor<T extends { role: Role }>(me: T, level: "admin" | "staff"): Actor<T> {
  return { ...me, role: level, realRole: (me as { realRole?: Role }).realRole ?? me.role };
}

/**
 * Çekirdekteki kişinin gerçek rolü: `asActor`'ın yazdığı `realRole`; elle kurulan kişide (AsilPOS eşitlemesi, fatura
 * eşleme, testler) düzeyin kendisi. Müdür "admin" düzeyinde yazar ama yöneticinin yetkileri onda yoktur.
 */
export function realRoleOf(actor: { role: Role; realRole?: Role }): Role {
  return actor.realRole ?? actor.role;
}

/**
 * Başkasının yüklediği fotoğrafı bir kayda (kasa raporu, kasadan çıkan, AsilPOS gün sonu) bağlayabilir mi: yalnız gerçek
 * yönetici; "admin" düzeyindeki müdür yalnız onayladığı isteğin tuttuğu fotoğrafı (`held`), öbür her yolda kendi
 * yüklediğini. Fotoğrafta şube yok: müdür öteki şubenin bağsız fotoğrafını kendi kaydına bağlayıp okuyamasın
 * (docs/ROLLER.md › Müdür). Şubelerle sınırlı yönetici (`subeKapsami` dolu) de müdür gibi: bağsız fotoğrafın şubesi yok
 */
// yönetici-kapsamı: sube kural gövdede: sınırlı yönetici müdür gibi
export function linksAnyPhoto(actor: { role: Role; realRole?: Role; subeKapsami?: readonly string[] | null }, held = false): boolean {
  // yönetici-kapsamı: sube sınırlı yönetici yalnız kendi yüklediğini ve onayladığı isteğinkini bağlar
  return (realRoleOf(actor) === "admin" && !Array.isArray(actor.subeKapsami)) || (actor.role === "admin" && held);
}

/**
 * Yöneticinin kategorisindeki (maaş, kira, avans) kasadan çıkan satırını yalnız türü ve tutarıyla mı görür: kasanın
 * rakamlarını okuyan ama bütün kategorileri görmeyen rol (müdür). Satırın yeri, açıklaması, fişin bilgileri ve
 * fotoğrafı gitmez: serbest metin kişinin adını ve ücretini taşır ("Ayşe · Kasım avansı"; docs/ROLLER.md › Kararlar).
 * Personel değişmedi: o satırın metnini düzeltme isteği açar (docs/KASA-RAPORU.md); yönetici tümünü görür
 */
export function ownerRowAmountOnly(role: Role): boolean {
  return can(role, "kasa.rakam") && !can(role, "kategori.tum");
}

/** Müdürün personel gibi kullandığı ekranların eylemleri: yalnız yönetici "admin" düzeyinde (`adminLevel`) */
export function adminActor<T extends { role: Role }>(me: T): Actor<T> {
  // yönetici-kapsamı: muaf düzey tanımı; kapsamı çağıran sorar
  return asActor(me, adminLevel(me.role));
}

/** Şubenin günlük işletmesi (kasa, zayi, kasadan çıkan, kapalı gün, onay): müdür "admin" düzeyinde (`opsLevel`) */
export function opsActor<T extends { role: Role }>(me: T): Actor<T> {
  return asActor(me, opsLevel(me.role));
}

/**
 * ADMIN_2FA_REQUIRED=1 iken iki adımlının zorunlu olduğu roller (src/lib/admin-security.ts; varsayılan herkeste isteğe
 * bağlı): rakam gören her rol (yönetici, müdür). Yeni cihaz uyarısı da bunlarda (zorunluluktan bağımsız). Personel
 * ortak tablette sırayla girer; onda her zaman isteğe bağlı.
 */
export const TWO_FACTOR_ROLES: readonly Role[] = ["admin", "manager"];

// ---------------------------------------------------------------- Ekranlar

/**
 * Personelin girebildiği ekranlar (alt sayfaları dahil). Maliyet, alış fiyatı, kâr, maaş ve ayar ekranları yok; günün
 * işlerini (Bugün; yönetici bilgisi yüklenmez) görür, reçete defterinde değişiklik önerir (yönetici onaylar), uygulama
 * siparişlerini ve masa çağrılarını (Siparişler; tükenen ürün dahil), karaoke sayacını ve bar ekranını, gün sonu kasa raporunu ve ModPOS'ta değişecek satış fiyatlarını
 * (Kasadaki fiyatlar), açılış / kapanış kontrol listelerini ve son 7 günün geçmişini, zayi / ikram kaydını, stok
 * sayımını, kendi Yardım'ını ve kendi hatırlatıcılarını kullanır; vardiya planını görür (yazamaz). Önemli
 * düzeltmeler isteğe döner, yönetici Onaylar'da karar verir (docs/ONAYLAR.md). Personel yolunun altındaki yönetici
 * ekranları (Karaoke doluluğu, Kontrol listelerini düzenleme) ADMIN_ONLY_PATHS'te; sayfa ve eylemler ayrıca
 * requireAdmin ile denetlenir.
 */
export const STAFF_PATHS = [
  "/panel/bugun",
  "/panel/siparisler",
  "/panel/karaoke",
  "/panel/kasa",
  "/panel/kontrol",
  "/panel/vardiya",
  "/panel/zayi",
  "/panel/receteler",
  "/panel/hatirlaticilarim",
  "/panel/sayim",
  "/panel/yardim/personel",
  "/panel/hesap",
] as const;

/**
 * Personel yolunun altında yalnız yöneticinin ekranı: proxy personeli buraya sokmaz, sayfa ve eylemleri ayrıca
 * requireAdmin ile denetler. canOpen önce buna bakar. Karaoke doluluğu tutar gösterir; kontrol listelerini düzenlemek
 * yöneticinin işidir (Geçmiş personele de açık); Teslim defteri bütün teslimleri ve alanlarını gösterir (Kasa raporu
 * personele açık, defteri değil).
 */
export const ADMIN_ONLY_PATHS = ["/panel/karaoke/doluluk", "/panel/kontrol/duzenle", "/panel/kasa/teslim"] as const;

/**
 * Müdürün personelin ekranlarına EK olarak girdikleri: Onaylar (şubesinin istekleri; reçete önerileri yöneticinin), İşçilik /
 * ciro (yalnız şubesi). Personel yolunun altındaki yönetici ekranlarından Teslim defteri müdüre açık (şubesinin teslimleri);
 * Karaoke doluluğu (tutar) ve Kontrol listelerini düzenleme (şablonlar şubeler arası ortak olabilir) yöneticinin kalır.
 * Genel bakış, Şube karşılaştırma, Kaçak ve Kayıp önleme açılmadı: işletme geneli kâr, kira, maaş ve öteki şubeleri bir
 * arada gösteriyorlar (docs/ROLLER.md › Kararlar).
 */
export const MANAGER_EXTRA_PATHS = ["/panel/onaylar", "/panel/raporlar/iscilik"] as const;

/**
 * Mağaza ekranları (KP-48a: sayım; KP-49: mal kabul ve çıkış): personel ve müdür girer, yalnız kendi şubesinde (uçlar ve veri
 * katmanı şubeyi denetler). Menüde yalnız perakende şubesinde görünür (src/lib/perakende/magaza-ekranlari.ts). Personelin
 * ekran listesine (STAFF_PATHS, rol tablosu ve ipucu) girmez: kafenin personel ekranları ve Yardım'ı bugünkü gibi kalır;
 * mağazanın tablosu src/lib/perakende/magaza-yetkileri.ts'te (KP-56)
 */
export const MAGAZA_PATHS = ["/panel/magaza"] as const;

/**
 * Mağazanın Ürünler ekranı (KP-23; katalog.yonet), Stok özeti (KP-24a; stok.onay), Depolar ve Mağaza'nın bölümleri (stok.onay), Etiketler (katalog.yonet): yönetici ve müdür;
 * personel Ürün bul'u ve Depo transferi'ni açar, Ürünler'i, Stok özeti'ni, Depolar'ı, bölümler sayfasını ve Etiketler'i açmaz (kör sayım; proxy kendi ana
 * ekranına götürür, sayfa da `requireCan` ister)
 */
export const MAGAZA_YONETIM_PATHS = ["/panel/magaza/urunler", "/panel/magaza/stok", "/panel/magaza/depolar", "/panel/magaza/bolumler", "/panel/magaza/etiket"] as const;

/** Personel yolunun altında müdüre de kapalı olanlar (ADMIN_ONLY_PATHS'ten Teslim defteri müdüre açık) */
export const MANAGER_CLOSED_PATHS = ["/panel/karaoke/doluluk", "/panel/kontrol/duzenle"] as const;

/**
 * Rolün açık yolları ve onların altında kapalı olanlar (kapalı olan önce gelir); yönetici her yere. Kaldırılan rol
 * (muhasebeci) hiçbir panel adresini açamaz
 */
const ROLE_PATHS: Record<Exclude<Role, "admin">, { open: readonly string[]; closed: readonly string[] }> = {
  staff: { open: [...STAFF_PATHS, ...MAGAZA_PATHS], closed: [...ADMIN_ONLY_PATHS, ...MAGAZA_YONETIM_PATHS] },
  manager: { open: [...STAFF_PATHS, ...MANAGER_EXTRA_PATHS, ...MAGAZA_PATHS], closed: MANAGER_CLOSED_PATHS },
  accountant: { open: [], closed: [] },
};

/** Rolün açabildiği panel yolları (alt sayfaları dahil; `closed` hariç). Yönetici için null: her yer */
export function rolePaths(role: Role): { open: readonly string[]; closed: readonly string[] } | null {
  // yönetici-kapsamı: muaf rolün yolları; sınırlı yöneticide canOpenFor
  return role === "admin" ? null : (ROLE_PATHS[role] ?? null);
}

/**
 * Personelin girişte açılan ve izinsiz bir adrese gidince döndüğü ekran: Bugün (günün işleri; ay sonu sayımı da orada
 * satır olarak çıkar). Ana ekrana eklenmiş uygulama /panel'den açılır, proxy personeli buraya götürür.
 */
export const STAFF_HOME = "/panel/bugun";

/**
 * Rolün girişte açılan ve izinsiz bir adrese gidince döndüğü ekran (müdür personel gibi Bugün'de açılır). Kaldırılan
 * rolün (muhasebeci) oturumu zaten tanınmaz; yine de buraya düşerse giriş ekranı
 */
export function homeFor(role: Role): string {
  // yönetici-kapsamı: muaf ana ekran; sınırlı yöneticide de Genel bakış açık
  if (role === "admin") return "/panel";
  if (isRetiredRole(role)) return "/giris";
  return STAFF_HOME;
}

/** Adres yol parçası sınırında eşleşir: "/panel/sayim" ve "/panel/sayim/…" evet, "/panel/sayimlar" hayır */
function under(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * Kaldırılan ekranların eski adresleri ve gidecekleri ekran: yer iminden, eski bildirimden ya da e-postadan gelen istek
 * 404 yerine yaşayan bir ekrana gider. proxy.ts oturumdan önce yönlendirir (geçici, 307); eski sorgu ve çapa düşer.
 * - Hızlı sayım ve Mal siparişi (26 Eki 2026, sahibin isteği: "Hızlı sayım ile mal siparişi kısmını kaldır, normal sayım
 *   olsun"): aylık Stok sayımı.
 * - Eski Vergi bölümünün alt sayfaları (Vergi kârı, Demirbaş, Muhasebeci; 27 Kasım 2026'da kaldırıldı): sade Vergi
 *   ekranı (`/panel/vergi`, 14 Aralık 2026, sahibin isteği: "basit bir şekilde geri gelsin"). Vergi ekranının kendisi
 *   artık sayfadır, yönlenmez; eski `?kaldirildi=vergi` notu kalktı (eski bağlantıda not çıkmaz).
 * - Kâr & ödemeler › Mutabakat (banka ve tedarikçi ekstresi, POS hakediş) ve sekmeleri (28 Kasım 2026, sahibin isteği;
 *   yüklenen ekstreler silinmedi): Kâr & ödemeler'in ana ekranı Gelir-gider, kısa notla (`?kaldirildi=mutabakat`).
 * - Satış tahmini (Kasım 2026'da kaldırıldı): ana ekran.
 * - Kafe › Özel günler (4 Aralık 2026, L5; satırlar silinmedi): Kasa raporu'nun kapalı günler bölümü (`#kapali-gunler`:
 *   yönetici ve müdürde İleri tarihli kapalı günler, personelde Kapalı gün bildirimlerim). Her rol Kasa raporu'nu açar;
 *   sayfa da (src/app/panel/ozel-gunler/page.tsx) aynı yere yönlendirir.
 * - Muhasebe (muhasebecinin ana ekranı; 4 Aralık 2026, muhasebeci rolü kaldırıldı): paketin indirmesi Ayarlar › Muhasebe
 *   paketi'nde (yalnız yönetici; öteki rolü proxy kendi ana ekranına götürür).
 */
export const RETIRED_PATHS: readonly { path: string; target: string }[] = [
  { path: "/panel/hizli-sayim", target: "/panel/sayim" },
  { path: "/panel/mal-siparisi", target: "/panel/sayim" },
  { path: "/panel/vergi/gelir-gider", target: "/panel/vergi" },
  { path: "/panel/vergi/demirbas", target: "/panel/vergi" },
  { path: "/panel/vergi/kurallar", target: "/panel/vergi" },
  { path: "/panel/mutabakat", target: "/panel/gelir-gider?kaldirildi=mutabakat" },
  { path: "/panel/tahmin", target: "/panel" },
  { path: "/panel/ozel-gunler", target: "/panel/kasa#kapali-gunler" },
  { path: "/panel/muhasebe", target: "/panel/ayarlar#muhasebe" },
];

/** Kaldırılan bir ekranın (ya da alt sayfasının) adresiyse gidilecek ekran (sorgusuyla), değilse null */
export function retiredRedirect(pathname: string): string | null {
  return RETIRED_PATHS.find((r) => under(pathname, r.path))?.target ?? null;
}

/** Kaldırılan bölümün notu (`?kaldirildi=`): yönlendirilen ekranın başındaki kısa açıklama */
export const REMOVED_NOTICES: Readonly<Record<string, { title: string; text: string }>> = {
  mutabakat: genelBakisHesapMetin.tr.kaldirilanMutabakat,
};

/** Sorgudaki `kaldirildi` değerinin notu; bilinmeyen değerde null */
export function removedNotice(value: string | string[] | null | undefined, dil: Dil = "tr"): { title: string; text: string } | null {
  const key = Array.isArray(value) ? value[0] : value;
  return key && Object.hasOwn(REMOVED_NOTICES, key) ? (dil === "en" && key === "mutabakat" ? genelBakisHesapMetin.en.kaldirilanMutabakat : REMOVED_NOTICES[key]) : null;
}

/** Kaldırılan ekranın notunun sorgu adı (yönlendirmede rolün ana ekranına taşınır) */
export const REMOVED_PARAM = "kaldirildi";

/**
 * Bu rol bu panel adresini açabilir mi (panel dışı adreslere karışmaz). Tanınmayan rol hiçbir panel adresini açamaz
 * (varsayılan kapalı).
 */
export function canOpen(role: Role, pathname: string): boolean {
  if (!under(pathname, "/panel")) return true;
  // yönetici-kapsamı: muaf rolün yolları; sınırlı yöneticide canOpenFor
  if (role === "admin") return true;
  const rule = rolePaths(role);
  if (!rule) return false;
  if (rule.closed.some((p) => under(pathname, p))) return false;
  return rule.open.some((p) => under(pathname, p));
}

/**
 * Ekranın çizeceği bir bağlantı: rol hedefi açabiliyorsa adresin kendisi, açamıyorsa null (sorgu ve çapa yola girmez).
 * Ekran rolün açamadığı ekrana bağlantı çizmez; tıklayan kendi ana ekranına dönerdi (proxy). Örnek: müdür vardiya
 * planını yazar ama Şube ayarları'nı ve Ayarlar'ı açamaz (src/lib/vardiya.ts › shiftGridLinks).
 */
export function openableHref(role: Role, href: string): string | null {
  return canOpen(role, href.split(/[?#]/, 1)[0]) ? href : null;
}

/**
 * Personelin rolü tek cümlede: Kullanıcılar & roller'deki rol seçicinin açıklaması. Yardım'daki "Personele hesap
 * açmak" da aynı ekranları sayar; ikisi STAFF_PATHS'le birlikte güncellenir (tests/personel-yetkileri.test.ts).
 */
export const STAFF_ROLE_HINT =
  "Bugün, kasa raporu ve kasadaki fiyatlar, açılış / kapanış listeleri ve son 7 günü, zayi ve ikram, stok sayımı, reçete defteri (öneri), uygulama siparişleri, masa çağrıları ve tükenen ürün, karaoke ve bar ekranı, vardiya planı, yardım; önemli düzeltmeler yöneticinin onayıyla; maliyet, maaş ve kâr görmez";


/** Müdürün rolü tek cümlede (rol seçicinin açıklaması) */
export const MANAGER_ROLE_HINT =
  "Şubesinin günlük işletmesi: personelin her ekranı, kasa raporlarının rakamları ve onaysız düzeltme, personelin isteklerini onaylama, vardiya yazma, teslim defteri, şubesinin günü ve işçilik / ciro; şubesine kilitli (şube zorunlu); maaş, Paraşüt, ayarlar ve kullanıcılar yok";

/** Yöneticinin rolü tek cümlede */
export const ADMIN_ROLE_HINT = "Her şey (maliyet, kâr, ayarlar, reçete onayı dahil)";

/** Rol seçicinin açıklamaları (Kullanıcılar & roller) */
export const ROLE_HINTS: Record<AssignableRole, string> = {
  admin: ADMIN_ROLE_HINT,
  manager: MANAGER_ROLE_HINT,
  staff: STAFF_ROLE_HINT,
};

/**
 * Kullanıcılar & roller'deki yetki tablosu. `paths`: satırın anlattığı personel ekranları; personelin her ekranı
 * tabloda bir satırda geçer (tests/personel-yetkileri.test.ts), ekran eklenince tablo eskimesin. Müdür sütunu ekran ve
 * yetenek kuralıyla aynıdır (tests/roller.test.ts): müdür personelin her satırını yapar. `id`: satırın İngilizcesinin ve
 * mağazadaki sözünün anahtarı (src/lib/rol-yetki-metin.ts); yeni satır orada da yazılır.
 */
const YETKI_SATIRLARI = [
  { id: "bugun", label: "Bugün: günün işleri (kasa raporu, açılış ve kapanış listeleri, zayi, ay sonu sayımı)", admin: true, manager: true, staff: true, paths: ["/panel/bugun"] },
  {
    id: "siparisler",
    label: "Siparişler: uygulama siparişlerinin aşaması (Hazırlanıyor, Hazır, Teslim edildi), masa çağrısında Gördüm, tükenen ürünü işaretleme; iade ve iptal sitenin panelinde",
    admin: true,
    manager: true,
    staff: true,
    paths: ["/panel/siparisler"],
  },
  { id: "karaoke", label: "Karaoke ve bar ekranı: oda sayacı, rezervasyonlar (personel tutarları görmez)", admin: true, manager: true, staff: true, paths: ["/panel/karaoke"] },
  {
    id: "kasa",
    label:
      "Gün sonu kasa raporu; Z raporu ve fişler fotoğraftan, kasadan çıkanlar; eski kasada değişecek satış fiyatları; ertesi gün kasa düzeltmesi, kilitli ve eski güne ekleme, 14 güne kadar geç rapor, silme ve fotoğraf kaldırma isteği, dünü “kafe kapalıydı” diye bildirme (yönetici onaylar)",
    admin: true,
    manager: true,
    staff: true,
    paths: ["/panel/kasa"],
  },
  { id: "kontrol", label: "Açılış ve kapanış kontrol listeleri; son 7 günün geçmişi (salt okunur)", admin: true, manager: true, staff: true, paths: ["/panel/kontrol"] },
  { id: "vardiya", label: "Vardiya planı: haftanın vardiyalarını görme ve PDF'ini alma (planı yönetici ve müdür yazar)", admin: true, manager: true, staff: true, paths: ["/panel/vardiya"] },
  { id: "zayi", label: "Zayi ve ikram kaydı; 14 güne kadar geç kayıt ve başkasının kaydını silme isteği (yönetici onaylar)", admin: true, manager: true, staff: true, paths: ["/panel/zayi"] },
  { id: "receteler", label: "Reçete defteri; değişiklik ve yeni ürün önerisi, önerirken satış fiyatı (yönetici onaylar)", admin: true, manager: true, staff: true, paths: ["/panel/receteler"] },
  { id: "sayim", label: "Stok sayımı; sayım listesine kalem ekleme (Listeye ekle)", admin: true, manager: true, staff: true, paths: ["/panel/sayim"] },
  { id: "hatirlaticilarim", label: "Kendi hatırlatıcıları ve bildirimleri", admin: true, manager: true, staff: true, paths: ["/panel/hatirlaticilarim"] },
  { id: "hesap", label: "Kendi parolası ve iki adımlı doğrulama", admin: true, manager: true, staff: true, paths: ["/panel/hesap"] },
  { id: "yardim", label: "Yardım: kendi ekranlarının anlatımı (yönetici bölümleri gönderilmez)", admin: true, manager: true, staff: true, paths: ["/panel/yardim/personel"] },
  { id: "kasaRakamlari", label: "Kasa raporlarının rakamları ve geçmişi: fark, devir, beklenen nakit, yazarkasa Z'si (müdür şubesinin)", admin: true, manager: true, staff: false },
  { id: "kasaDuzeltme", label: "Kasa raporunu onaysız düzeltme ve silme, kilitli ya da eski güne yazma, kafe kapalı günü işaretleme ve ileri tarihli kapalı günler (müdür şubesinin)", admin: true, manager: true, staff: false },
  { id: "onaylar", label: "Personelin isteklerini onaylama (Onaylar; müdür yalnız şubesininkileri)", admin: true, manager: true, staff: false },
  { id: "vardiyaYazma", label: "Vardiya planını yazma (müdür şubesinin)", admin: true, manager: true, staff: false },
  { id: "teslimDefteri", label: "Teslim defteri: ayın teslimleri ve kimin aldığı (müdür şubesinin)", admin: true, manager: true, staff: false },
  { id: "subeninGunu", label: "Şubenin günü (ciro, kasa farkı, geçen hafta) ve İşçilik / ciro (müdür yalnız şubesinin; kişi başı ücret yok; mağazada bugün Kasa raporu'nda)", admin: true, manager: true, staff: false },
  { id: "giderler", label: "Faturalar, gelir-gider, aylık harcamalar ve muhasebe paketinin indirmesi", admin: true, manager: false, staff: false },
  { id: "butunSubeler", label: "Bütün şubeler (müdür şubesine kilitli)", admin: true, manager: false, staff: false },
  { id: "receteOnayi", label: "Reçeteyi doğrudan düzenleme; reçete önerilerini onaylama", admin: true, manager: false, staff: false },
  { id: "raporlar", label: "Genel bakış, şube karşılaştırma, kaçak ve kayıp önleme raporları", admin: true, manager: false, staff: false },
  { id: "urunMaliyeti", label: "Ürün maliyeti, fiyat değiştirme ve kârlılık", admin: true, manager: false, staff: false },
  { id: "hammaddeFiyatlari", label: "Hammadde fiyatları", admin: true, manager: false, staff: false },
  { id: "satislar", label: "Satışlar, komisyon ve analiz", admin: true, manager: false, staff: false },
  { id: "maaslar", label: "Maaşlar, kişisel ücretler, avanslar ve personel belgeleri; sabit giderleri düzenleme", admin: true, manager: false, staff: false },
  { id: "odemeler", label: "Ödemeler, hatırlatıcılar, e-posta bildirimleri", admin: true, manager: false, staff: false },
  { id: "vergi", label: "Vergi (tahmin): KDV, kâr vergisi, geçici vergi, maaş vergileri ve vergi takvimi; şirket tipi", admin: true, manager: false, staff: false },
  { id: "listeDuzenleme", label: "Kontrol listelerini düzenleme, 7 günden eski geçmiş, karaoke doluluğu", admin: true, manager: false, staff: false },
  { id: "sistem", label: "Paraşüt, ayarlar, yedek, tam dışa aktarım, kullanıcı yönetimi, Claude bağlantısı", admin: true, manager: false, staff: false },
] as const satisfies readonly YetkiSatiri[];

type YetkiSatiri<Id extends string = string> = { id: Id; label: string; paths?: readonly string[] } & Record<AssignableRole, boolean>;
export type YetkiId = (typeof YETKI_SATIRLARI)[number]["id"];
export const ROLE_PERMISSIONS: readonly YetkiSatiri<YetkiId>[] = YETKI_SATIRLARI;

/**
 * Vardiyada çalışan ve sahada uyarı alan roller (vardiya planının kişileri, kontrol listesi ve karaoke uyarısının
 * personel alıcıları): personel ve müdür
 */
export const SHIFT_ROLES: readonly Role[] = ["manager", "staff"];

export const isShiftRole = (role: Role | string): boolean => (SHIFT_ROLES as readonly string[]).includes(role);

/** Salt okunur hesabın yazma denemesine yanıt (veri uçları; sunucu eylemleri requireCan ile ana ekrana gönderir) */
export const READ_ONLY_TEXT = "Hesabınız salt okunur: bu işlemi yapamazsınız.";
