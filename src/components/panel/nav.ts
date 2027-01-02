import {
  AlarmClock,
  ArrowLeftRight,
  Banknote,
  BarChart3,
  BellRing,
  BookOpen,
  Boxes,
  Building2,
  CalendarClock,
  CalendarRange,
  ChartNoAxesColumn,
  ClipboardCheck,
  ClipboardList,
  Coffee,
  FileBadge,
  FileText,
  Gift,
  Globe,
  Grid3x3,
  HandCoins,
  HardDriveDownload,
  HelpCircle,
  History,
  Landmark,
  LayoutDashboard,
  LayoutGrid,
  ListChecks,
  ListTodo,
  MicVocal,
  Package,
  PackageMinus,
  Printer,
  PackagePlus,
  Percent,
  Plug,
  Receipt,
  Scale,
  Settings,
  ShoppingBag,
  Sparkles,
  Store,
  SunMoon,
  Tags,
  Truck,
  type LucideIcon,
  UserRound,
  Users,
  UtensilsCrossed,
  Wallet,
  Warehouse,
  ScanBarcode,
  ScanSearch,
} from "lucide-react";

import type { BranchFeature } from "@/lib/branch-features";
import { canOpenFor, type KapsamKisisi } from "@/lib/yonetici-kapsami";
import type { Role } from "@/lib/constants";
import { anaParaBiriminde, ekranParadaAcik } from "@/lib/ekran-para";
import {
  MAGAZA_BOLUMLER_ARASI_YOLU,
  MAGAZA_BOLUMLER_YOLU,
  MAGAZA_DEPO_TRANSFERI_YOLU,
  MAGAZA_DEPOLAR_YOLU,
  MAGAZA_ETIKET_YOLU,
  MAGAZA_MAL_KABUL_YOLU,
  MAGAZA_SAYIM_YOLU,
  MAGAZA_STOK_CIKISI_YOLU,
  MAGAZA_STOK_YOLU,
  MAGAZA_URUN_BUL_YOLU,
  MAGAZA_URUNLER_YOLU,
  magazaEkraniGorunur,
  magazaEkraniMi,
} from "@/lib/perakende/magaza-ekranlari";
import type { Dil } from "@/lib/dil";
import { ekranTipteAcik, isTuruOf, type IsTuru, type SubeTipi } from "@/lib/sube-tipi";

import { NAV_ARAMA_EN, navMetin } from "./nav-metin";

/** Ağacın ve listelerin kendi adları Türkçedir (testler ve asistan bunu okur); ekrana `navDilde` ile kişinin dilinde çıkar */
const E = navMetin.tr;

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  roles: Role[];
  /** Bu öğeyi etkin gösteren diğer yollar (aynı bölümün sekmeleri) */
  match?: string[];
  /** Komut paletinde bulunsun diye ek arama sözcükleri */
  keywords?: string;
  /** Öteki dilin adı ve arama sözcükleri (`paletDilde`): palet onları da bulur, kişinin dilindekilerin arkasına koyar */
  ote?: string;
}

/**
 * Komut paletinin ve Yardım'ın ekran listesi. Başlıklar kenar çubuğu ağacının (NAV_TREE) başlıklarıyla aynı sırada;
 * birbirine yakın ekranlar aynı öğenin altında sekme: Giderler & maaşlar = Sabit giderler + Aylık harcamalar + Maaşlar.
 * Bir ekran bir ad (29 Eki 2026, docs/planlar/ux-sade.md §3.6): etiket kenar çubuğundaki ve başlıktaki adla aynı; eski
 * ad `keywords`'te kalır, alışkanlıkla yazılan da bulunur. Kare adresli kayıtlar (ör. "Fatura kalemini hammaddeye bağla"
 * → /panel/parasut#urun-baglantilari) bir ekranın bölümünü adıyla açar; kenar çubuğuna ve telefon başlığına girmez.
 * Adresler değişmedi. Vergi, KDV, SGK grubu 27 Kasım 2026'da kaldırıldı (sahibin kararı: vergiyi muhasebeci yürütüyor);
 * 14 Aralık 2026'da sade biçimde tek ekran olarak Kâr & ödemeler'e döndü (Vergi; docs/VERGI.md; eski alt sayfaları oraya
 * yönlenir, src/lib/roles.ts RETIRED_PATHS). Kâr & ödemeler › Mutabakat 28 Kasım 2026'da kaldırıldı (sahibin isteği; eski
 * adresler Gelir-gider'e notla yönlenir, veriler silinmedi).
 */
export const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: E.genel,
    items: [
      { href: "/panel", label: E.genelBakis, icon: LayoutDashboard, roles: ["admin"], keywords: "panel özet dashboard kâr zarar başabaş" },
      {
        href: "/panel/bugun",
        label: E.bugun,
        icon: ListTodo,
        roles: ["admin", "manager", "staff"],
        keywords: "bugün yapılacaklar günün işleri liste kontrol kasa zayi sayım",
      },
      // Personelin onaya giden istekleri ve reçete önerileri (docs/ONAYLAR.md); kenar çubuğunda Bugün'ün hemen altında, tek tıkla
      {
        href: "/panel/onaylar",
        label: E.onaylar,
        icon: ClipboardCheck,
        roles: ["admin", "manager"],
        keywords: "onay bekleyen reçete değişikliği personel önerisi istek kasa düzeltme geç rapor zayi kapalı gün",
      },
      { href: "/panel/kasa", label: E.kasaRaporu, icon: Banknote, roles: ["admin", "manager", "staff"], keywords: "kasa z raporu gün sonu modpos nakit sayım eksik fazla kapanış whatsapp kafe kapalı kapalı gün tatil bayram tadilat özel gün" },
      // Kasa raporu'nun alt ekranı, yalnız yönetici (kenar çubuğunda ayrı öğesi yok; Kasa'nın ay görünümünden ve ⌘K'dan;
      // docs/KASA-RAPORU.md › Teslim defteri)
      {
        href: "/panel/kasa/teslim",
        label: E.teslimDefteri,
        icon: HandCoins,
        roles: ["admin", "manager"],
        keywords: "teslim defteri kime teslim edildi patron banka yatırıldı nakit teslim alan kasadan çıkan asilpos alıcı",
      },
    ],
  },
  {
    title: E.kafe,
    items: [
      // Uygulama siparişleri ve masa çağrıları (docs/SITE-SIPARIS.md); 6 Kas 2026'da Karaoke'den kendi ekranına
      {
        href: "/panel/siparisler",
        label: E.siparisler,
        icon: ShoppingBag,
        roles: ["admin", "manager", "staff"],
        keywords: "sipariş uygulama siparişi masa gel-al kurye laffogato.net garson çağır masa çağrısı su peçete zil bar ekranı hazır aşama tükendi tükenen satışa aç",
      },
      { href: "/panel/karaoke", label: E.karaoke, icon: MicVocal, roles: ["admin", "manager", "staff"], keywords: "karaoke rezervasyon sayaç süre alarm oda bar ekranı laffogato.net" },
      // Karaoke'nin alt ekranı, yalnız yönetici (kenar çubuğunda ayrı öğesi yok, ⌘K'da bulunur; docs/KARAOKE.md)
      {
        href: "/panel/karaoke/doluluk",
        label: E.karaokeDolulugu,
        icon: Grid3x3,
        roles: ["admin"],
        keywords: "karaoke doluluk ısı haritası boş saat dolu saat oda gelir saat başı uzatma iptal son dakika rezervasyon kaç gün önceden ay karşılaştırma",
      },
      {
        href: "/panel/kontrol",
        label: E.kontrolListeleri,
        icon: ListChecks,
        roles: ["admin", "manager", "staff"],
        keywords: "açılış kapanış kontrol listesi checklist temizlik hijyen buzdolabı sıcaklık derece haccp denetim fotoğraf mikrofon",
      },
      // Vardiya planı (docs/VARDIYA.md): yönetici haftayı yazar ve PDF'ini alır, personel görür. Yöneticinin kenar
      // çubuğunda adı "Vardiya ayarlama"; palet ve telefon başlığı iki rolde "Vardiya"
      {
        href: "/panel/vardiya",
        label: E.vardiya,
        icon: CalendarClock,
        roles: ["admin", "manager", "staff"],
        keywords: "vardiya ayarlama vardiya planı çizelge shift nöbet izin haftalık program çalışma saatleri kim çalışıyor pdf yazdır",
      },
      { href: "/panel/hatirlaticilarim", label: E.hatirlaticilarim, icon: AlarmClock, roles: ["admin", "manager", "staff"], keywords: "hatırlatma not yapılacak kişisel alarm" },
    ],
  },
  {
    title: E.menu,
    items: [
      {
        href: "/panel/urunler",
        label: E.urunlerKarlilik,
        icon: Coffee,
       
        roles: ["admin"],
        keywords: "reçete kartı fiyat marj kârlılık ürünler kâr düşük az kazandıran",
      },
      // Kasadaki menü şube şube: fiyat, menüden kaldır / geri koy (docs/ASILPOS.md › Menü sayfası)
      {
        href: "/panel/menu",
        label: E.subeMenuleri,
        icon: UtensilsCrossed,
        roles: ["admin"],
        keywords: "kasadaki menü şube menüsü fiyat değiştir menüden kaldır geri koy tuzla marina asilpos uzaktan liste",
      },
      // Ürünler'in alt ekranı (kenar çubuğunda ayrı öğesi yok, ⌘K'da bulunur)
      {
        href: "/panel/urunler/site",
        label: E.siteMenusu,
        icon: Globe,
        roles: ["admin"],
        keywords: "laffogato.net site menü eşleştirme bağlantı bağla fiyat satışta tükendi eşitle",
      },
      // Ürünler'in alt ekranı: kasada açılmış, panelde karşılığı olmayan ürünler (HER-ÜRÜN; kasa K7)
      {
        href: "/panel/urunler/kasada",
        label: E.kasadaVarPaneldeYok,
        icon: Store,
        roles: ["admin"],
        keywords: "kasa yerel ürün panele al bağla eksik ürün asilpos bitki çayı",
      },
      // Ürünler'in alt ekranı: toplu fiyat, kasaya (ModPOS) işle, fiyat geçmişi (docs/FIYATLAR.md)
      {
        href: "/panel/urunler/fiyatlar",
        label: E.fiyatlar,
        icon: Tags,
        roles: ["admin"],
        keywords: "toplu fiyat zam indirim yüzde yuvarla modpos kasa fiyat geçmişi geri al",
      },
      { href: "/panel/hammaddeler", label: E.hammaddeler, icon: Package, roles: ["admin"], keywords: "birim fiyat tedarikçi" },
      { href: "/panel/receteler", label: E.receteDefteri, icon: BookOpen, roles: ["admin", "manager", "staff"], keywords: "barista tarif öneri değişiklik" },
    ],
  },
  {
    title: E.stok,
    items: [
      {
        href: "/panel/sayim",
        label: E.stokSayimi,
        icon: ClipboardList,
       
        roles: ["admin", "manager", "staff"],
        keywords: "envanter tutarlılık fark",
      },
      { href: "/panel/zayi", label: E.zayiIkram, icon: Gift, roles: ["admin", "manager", "staff"], keywords: "zayi fire atılan bozulan ikram ödenmez personel tadım" },
      // Stok'un üçüncü sekmesi, yalnız yönetici; kendi adıyla aranır (eskiden Stok sayımı'nın eşi olarak)
      { href: "/panel/tutarlilik", label: E.tutarlilik, icon: ClipboardList, roles: ["admin"], keywords: "tutarlılık kontrolü fark sapma reçeteden fazla alım" },
    ],
  },
  {
    title: E.satis,
    items: [
      { href: "/panel/satislar", label: E.satislar, icon: Receipt, roles: ["admin"], keywords: "pos rapor" },
      // Yemek kartı ve platform komisyonunun gerçek oranı, faturadaki ücretler ve hakediş takibi (docs/KOMISYON.md)
      {
        href: "/panel/komisyonlar",
        label: E.komisyonHakedis,
        icon: Percent,
        roles: ["admin"],
        keywords: "komisyon hakediş yemek kartı pluxee sodexo multinet edenred setcard metropol yemeksepeti trendyol getir migros oran yüzde 6 erken ödeme kesinti platform",
      },
      { href: "/panel/analiz", label: E.analizSenaryo, icon: BarChart3, roles: ["admin"], keywords: "menü mühendisliği senaryo simülatör" },
    ],
  },
  {
    title: E.alisGider,
    items: [
      { href: "/panel/faturalar", label: E.faturalar, icon: FileText, roles: ["admin"], keywords: "alış tedarikçi gider" },
      {
        href: "/panel/tedarikciler",
        label: E.tedarikciler,
        icon: Truck,
        roles: ["admin"],
        keywords: "cari hesap kart unvan vergi no vkn vergi dairesi iban banka telefon borç bakiye ödeme talebi ödendi ödenmedi vade",
      },
      {
        href: "/panel/giderler",
        label: E.giderlerMaaslar,
        icon: Wallet,
       
        roles: ["admin"],
        match: ["/panel/personel", "/panel/harcamalar"],
        keywords: "kira fatura maaş sgk yatırım reklam influencer harcama nakit fatura dışı aylık gider giderler & personel sabit gider kira aidat",
      },
      // Giderler & maaşlar'ın sekmeleri ve bölümü: kenar çubuğunda tek öğenin altında, burada adıyla
      { href: "/panel/harcamalar", label: E.aylikHarcamalar, icon: Wallet, roles: ["admin"], keywords: "harcama reklam influencer nakit alım bakım fatura dışı" },
      { href: "/panel/personel", label: E.maaslar, icon: UserRound, roles: ["admin"], keywords: "personel maaş net brüt bordro çalışan işveren maliyeti" },
      { href: "/panel/personel#sgk-oranlari", label: E.sgkOrani, icon: Percent, roles: ["admin"], keywords: "sgk oranı işveren payı işsizlik prim oranı" },
      // Maaşlar'ın yanındaki iki sekme (docs/PERSONEL-BELGE.md); kenar çubuğunda ayrı öğesi yok
      {
        href: "/panel/personel/belgeler",
        label: E.personelBelgeleri,
        icon: FileBadge,
        roles: ["admin"],
        keywords: "hijyen eğitimi sağlık raporu portör muayene sgk işe giriş bildirgesi belge geçerlilik bitiş süresi doldu",
      },
      { href: "/panel/personel/avans", label: E.personelAvanslari, icon: HandCoins, roles: ["admin"], keywords: "avans borç maaştan düşme kesinti bakiye personel avansı" },
    ],
  },
  {
    // Kâr ettim mi (Gelir-gider), ne ödeyeceğim (Ödemeler), param yeter mi (Nakit planı), ne kadar vergi (Vergi)
    title: E.karOdemeler,
    items: [
      { href: "/panel/gelir-gider", label: E.gelirGider, icon: CalendarRange, roles: ["admin"], keywords: "aylık tablo kâr zarar online satış laffogato.net site uygulama ciro" },
      { href: "/panel/gelir-gider#kar-zarar", label: E.karZarar, icon: Scale, roles: ["admin"], keywords: "kâr zarar kar zarar net kâr yıl" },
      {
        href: "/panel/hatirlaticilar",
        label: E.odemeler,
        icon: BellRing,
        roles: ["admin"],
        keywords: "ödeme vade kira vergi kdv sgk maaş bildirim e-posta hatırlatma haftalık özet ödemeler & hatırlatıcılar ödeme ekle ödendi",
      },
      {
        href: "/panel/hatirlaticilar/nakit",
        label: E.nakitPlani,
        icon: ChartNoAxesColumn,
        roles: ["admin"],
        keywords: "nakit akış tahmin bakiye kalan para haftalık plan sıkışık param yeter mi",
      },
      // Sade Vergi ekranı (14 Aralık 2026; docs/VERGI.md): yalnız yönetici; kartlar kare adresiyle de açılır
      {
        href: "/panel/vergi",
        label: E.vergi,
        icon: Landmark,
        roles: ["admin"],
        keywords: "vergi kdv kâr vergisi kurumlar vergisi gelir vergisi geçici vergi muhtasar sgk beyanname vergi takvimi şirket tipi tahmin",
      },
      { href: "/panel/vergi#kdv", label: E.kdvTahmini, icon: Landmark, roles: ["admin"], keywords: "kdv ödenecek kdv devreden kdv beyannamesi kdv-2 tevkifat" },
      { href: "/panel/vergi#gecici", label: E.geciciVergi, icon: Landmark, roles: ["admin"], keywords: "geçici vergi çeyrek dönem beyanı 17'si" },
    ],
  },
  {
    // Raporlar (docs/RAPORLAR.md): dört ekran, hepsi yalnız yöneticinin; kenar çubuğunda Kâr & ödemeler'in ardından
    title: E.raporlar,
    items: [
      { href: "/panel/raporlar", label: E.subeKarsilastirma, icon: BarChart3, roles: ["admin"], keywords: "rapor şubeler yan yana ay ay kıyas ciro kâr fiş ortalama sepet kasa farkı ikram zayi" },
      { href: "/panel/raporlar/iscilik", label: E.iscilikCiro, icon: BarChart3, roles: ["admin", "manager"], keywords: "rapor işçilik maliyeti personel oranı günlük haftalık şube maaş vardiya" },
      { href: "/panel/raporlar/kacak", label: E.kacakRaporu, icon: BarChart3, roles: ["admin"], keywords: "rapor kaçak ay sonu tahmini stok sayım farkı marina fire kayıp" },
      { href: "/panel/raporlar/kayip", label: E.kayipOnleme, icon: BarChart3, roles: ["admin"], keywords: "rapor kayıp önleme kişi bazında kasa farkı iptal ikram indirim sapma" },
    ],
  },
];

/**
 * Paletin "Ayarlar" kayıtları (kenar çubuğunda Ayarlar başlığı). Yalnız paletin kaynağı: profil menüsü ayrı
 * (sidebar.tsx); kare adresli kayıtlar (Ayarlar'ın bölümleri, Paraşüt'ün ürün bağlantıları) başka yere girmez.
 */
export const NAV_FOOTER: NavItem[] = [
  { href: "/panel/parasut", label: E.parasutEntegrasyonu, icon: Plug, roles: ["admin"], keywords: "parasut fatura eşitleme muhasebe e-fatura" },
  {
    href: "/panel/parasut#urun-baglantilari",
    label: E.faturaKaleminiHammaddeyeBagla,
    icon: Plug,
    roles: ["admin"],
    keywords: "ürün hammadde bağlantısı eşleştir fatura kalemi",
  },
  { href: "/panel/ayarlar", label: E.ayarlar, icon: Settings, roles: ["admin"], keywords: "kdv komisyon qr menü yedek kategori laffogato.net bağlantı asilpos kasa geçiş günü modpos geçmişi" },
  { href: "/panel/ayarlar#gorunum", label: E.gorunumAcikKoyuTema, icon: SunMoon, roles: ["admin"], keywords: "koyu tema karanlık mod gece modu dark mode açık tema renk görünüm siyah" },
  { href: "/panel/ayarlar#oranlar", label: E.kdvVeKomisyonOranlari, icon: Percent, roles: ["admin"], keywords: "kdv oranı %10 %20 hizmet pos komisyon oranı" },
  { href: "/panel/ayarlar#gecmis", label: E.islemGecmisi, icon: History, roles: ["admin"], keywords: "kim neyi değiştirdi kayıt geçmiş log" },
  { href: "/panel/ayarlar#yedek", label: E.yedek, icon: HardDriveDownload, roles: ["admin"], keywords: "yedek indir dışa aktar xlsx çalışma kitabı" },
  { href: "/panel/kullanicilar", label: E.kullanicilarRoller, icon: Users, roles: ["admin"], keywords: "kullanıcı rol yetki personel yönetici parola iki adımlı 2fa güvenlik" },
  { href: "/panel/subeler", label: E.subeler, icon: Building2, roles: ["admin"], keywords: "şube sube marina tuzla kanal laffogato.net online kasa kaynağı modpos asilpos" },
  { href: "/panel/yardim", label: E.yardim, icon: HelpCircle, roles: ["admin"], keywords: "nasıl kullanılır" },
  { href: "/panel/hesap", label: E.hesabim, icon: UserRound, roles: ["admin", "manager", "staff"], keywords: "parola şifre e-posta iki adımlı doğrulama 2fa authenticator" },
];

export function isNavActive(item: Pick<NavItem, "href" | "match">, pathname: string) {
  if (item.href === "/panel") return pathname === "/panel";
  return [item.href, ...(item.match ?? [])].some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** AkmanOS kenar çubuğu ağacı: üst öğeler ikon karolu, alt sayfalar açılır listede */
export interface NavNode {
  id: string;
  label: string;
  icon: LucideIcon;
  href?: string;
  roles: Role[];
  /** Rolüne göre başka ad (aynı ekranı yönetici ayarlar, personel yalnız görür): navTreeFor uygular */
  labelFor?: Partial<Record<Role, string>>;
  /** Seçili şubenin iş türüne göre başka ad (KP-10: perakende şubede "Kafe" grubu "Mağaza"): navTreeFor uygular */
  labelForTur?: Partial<Record<IsTuru, string>>;
  /** Satırda canlı sayı: "orders" açık uygulama siparişi ve masa çağrısı (canlı veriden; orders-badge.tsx) */
  badge?: "orders";
  children?: { id: string; label: string; href: string; roles: Role[]; match?: string[]; badge?: "orders" }[];
}

/**
 * Ağaç (26 Eki 2026, docs/TASARIM.md "Menü ağacı"): yöneticide en sık açılan dört ekran (Genel bakış, Bugün, Onaylar,
 * Kasa raporu) tek tıkla üst düzeyde, gerisi konu başlıkları altında: işletme (Kafe, Menü, Stok), para (Satış, Alış &
 * gider, Kâr & ödemeler), Ayarlar. 29 Eki 2026 (docs/planlar/ux-sade.md §3.1): "Finans" → "Kâr & ödemeler" (Gelir-gider,
 * Ödemeler, Nakit planı); Menü'ye Fiyatlar, Kâr & ödemeler'e Nakit planı girdi. 27 Kas 2026: Vergi, KDV, SGK grubu
 * kaldırıldı (sahibin kararı: vergiyi muhasebeci yürütüyor); 14 Ara 2026: sade Vergi ekranı Kâr & ödemeler'in son
 * satırı (kendi grubu geri gelmedi). Başlık satırı yalnız grubu
 * açıp kapatır; etkin sayfanın grubu kendiliğinden açık (sidebar-nav.tsx). Personelin ağacı aynı kalır: üst düzey
 * öğeleri (Siparişler, Karaoke, Kontrol listeleri, Hatırlatıcılarım) yalnız personelde, yönetici aynı ekranları Kafe
 * altında görür. 6 Kas 2026: Siparişler (uygulama siparişleri ve masa çağrıları) personelde Bugün'ün altına, yönetici
 * Kafe'nin başına; satırında açık sayısı. Personelin görebildiği düğümlerin sırası değişmez (tests/kenar-cubugu.test.ts personelin ağacını olduğu gibi
 * sabitler). Adresler değişmedi, yalnız gruplama. 22 Kas 2026: Vardiya (docs/VARDIYA.md) iki rolde üst düzeyde, Kasa
 * raporu'nun altında; yöneticide adı "Vardiya ayarlama", personelde "Vardiya" (`labelFor`). 26 Kas 2026: Raporlar
 * (docs/RAPORLAR.md; Şube karşılaştırma, İşçilik / ciro, Kaçak raporu, Kayıp önleme) Kâr & ödemeler'in ardından, yalnız
 * yöneticide.
 */
export const NAV_TREE: NavNode[] = [
  { id: "genel", label: E.genelBakis, icon: LayoutDashboard, href: "/panel", roles: ["admin"] },
  // Günün işleri (docs/BUGUN.md); personelde ağacın ilk öğesi ve girişte açılan ekran
  { id: "bugun", label: E.bugun, icon: ListTodo, href: "/panel/bugun", roles: ["admin", "manager", "staff"] },
  // Personelin istekleri ve reçete önerileri (docs/ONAYLAR.md); yalnız yönetici, Bugün'ün hemen altında
  { id: "onaylar", label: E.onaylar, icon: ClipboardCheck, href: "/panel/onaylar", roles: ["admin", "manager"] },
  // Uygulama siparişleri ve masa çağrıları (6 Kas 2026): personelin üst düzey öğesi, Bugün'ün hemen altında; yönetici
  // Kafe altında görür. Satırda açık sipariş + çağrı sayısı
  { id: "siparisler", label: E.siparisler, icon: ShoppingBag, href: "/panel/siparisler", roles: ["manager", "staff"], badge: "orders" },
  // Personelin üst düzey öğesi; yönetici Kafe altında görür
  { id: "karaoke", label: E.karaoke, icon: MicVocal, href: "/panel/karaoke", roles: ["manager", "staff"] },
  // Gün sonu kasa raporu: iki rolde de üst düzeyde, tek tıkla
  { id: "kasa", label: E.kasaRaporu, icon: Banknote, href: "/panel/kasa", roles: ["admin", "manager", "staff"] },
  // Vardiya planı (22 Kas 2026, sahibin isteği: "vardiya ayarlama diye ayrı sekme"; docs/VARDIYA.md): iki rolde üst
  // düzeyde, tek tıkla. Yönetici planı yazar (adı "Vardiya ayarlama"), personel yalnız görür ("Vardiya")
  { id: "vardiya", label: E.vardiya, labelFor: { admin: E.vardiyaAyarlama, manager: E.vardiyaAyarlama }, icon: CalendarClock, href: "/panel/vardiya", roles: ["admin", "manager", "staff"] },
  // Açılış ve kapanış listeleri (docs/KONTROL-LISTELERI.md); personelde üst düzeyde, yönetici Kafe altında görür
  { id: "kontrol", label: E.kontrolListeleri, icon: ListChecks, href: "/panel/kontrol", roles: ["manager", "staff"] },
  {
    // Kafenin günlük işleyişi: uygulama siparişleri, karaoke odası, açılış / kapanış, kişisel hatırlatıcılar. Özel günler
    // 4 Aralık 2026'da kaldırıldı (L5): kafe kapalı günler Kasa raporu'nda, eski adres oraya yönlenir
    id: "kafe",
    label: E.kafe,
    // Perakende şube seçiliyken (KP-10) grupta yalnız Kontrol listeleri ve Hatırlatıcılarım kalır; adı "Mağaza"
    labelForTur: { perakende: E.magaza },
    icon: Store,
    roles: ["admin"],
    children: [
      { id: "siparisler-yonetici", label: E.siparisler, href: "/panel/siparisler", roles: ["admin", "manager", "staff"], badge: "orders" },
      { id: "karaoke-yonetici", label: E.karaoke, href: "/panel/karaoke", roles: ["admin", "manager", "staff"] },
      { id: "kontrol-listeleri", label: E.kontrolListeleri, href: "/panel/kontrol", roles: ["admin", "manager", "staff"] },
      { id: "hatirlaticilarim-yonetici", label: E.hatirlaticilarim, href: "/panel/hatirlaticilarim", roles: ["admin", "manager", "staff"] },
    ],
  },
  {
    id: "menu",
    label: E.menu,
    // Mağazada (KP-23) grupta kafenin ekranları kapalı (tipte ve para biriminde); kalan Ürünler ve Ürün bul "Katalog" altında.
    // Personelde tek öğe kalır (Ürün bul) ve grup doğrudan ona bağlanır
    labelForTur: { perakende: E.katalog },
    icon: Coffee,
    roles: ["admin", "manager", "staff"],
    children: [
      { id: "urunler", label: E.urunlerKarlilik, href: "/panel/urunler", roles: ["admin"] },
      { id: "kasa-menusu", label: E.subeMenuleri, href: "/panel/menu", roles: ["admin"] },
      // Toplu fiyat ve kasaya işleme (docs/FIYATLAR.md); Ürünler'in alt adresi ama kendi satırı (activeChildOf)
      { id: "fiyatlar", label: E.fiyatlar, href: "/panel/urunler/fiyatlar", roles: ["admin"] },
      { id: "hammaddeler", label: E.hammaddeler, href: "/panel/hammaddeler", roles: ["admin"] },
      { id: "receteler", label: E.receteDefteri, href: "/panel/receteler", roles: ["admin", "manager", "staff"] },
      // Mağazanın kataloğu (KP-23): yalnız tek perakende şubesi seçiliyken ve stok açıkken (magazaEkraniAcik); kafede ve
      // "Tümü"de yok. Ürünler katalog.yonet (yönetici, müdür), Ürün bul katalog.yonet ya da stok.say (personel de)
      { id: "magaza-urunler", label: E.urunler, href: MAGAZA_URUNLER_YOLU, roles: ["admin", "manager"] },
      { id: "magaza-urun-bul", label: E.urunBul, href: MAGAZA_URUN_BUL_YOLU, roles: ["admin", "manager", "staff"] },
      { id: "magaza-etiket", label: E.etiketler, href: MAGAZA_ETIKET_YOLU, roles: ["admin", "manager"] },
    ],
  },
  {
    id: "stok",
    label: E.stok,
    icon: Boxes,
    roles: ["admin", "manager", "staff"],
    children: [
      { id: "sayim", label: E.stokSayimi, href: "/panel/sayim", roles: ["admin", "manager", "staff"] },
      { id: "zayi", label: E.zayiIkram, href: "/panel/zayi", roles: ["admin", "manager", "staff"] },
      { id: "tutarlilik", label: E.tutarlilik, href: "/panel/tutarlilik", roles: ["admin"] },
      // Mağazanın sayımı (KP-48a): yalnız tek perakende şubesi seçiliyken ve stok açıkken (magazaEkraniAcik); kafede ve
      // "Tümü"de yok, Stok sekmelerine de girmez (treeTabs)
      { id: "magaza-sayim", label: E.sayim, href: MAGAZA_SAYIM_YOLU, roles: ["admin", "manager", "staff"] },
      // Mal kabul ve stok çıkışı (KP-49): sayımla aynı kapı; perakende şubede Zayi yok (tipte kapalı), Stok grubu bunlar ve Stok özeti
      { id: "magaza-mal-kabul", label: E.malKabul, href: MAGAZA_MAL_KABUL_YOLU, roles: ["admin", "manager", "staff"] },
      { id: "magaza-stok-cikisi", label: E.stokCikisi, href: MAGAZA_STOK_CIKISI_YOLU, roles: ["admin", "manager", "staff"] },
      // Depo transferi ve Depolar: ayrıca İç depolar özelliği açıkken (depoEkraniAcik); Depolar yalnız stok.onay
      {
        id: "magaza-depo-transferi",
        label: E.depoTransferi,
        href: MAGAZA_DEPO_TRANSFERI_YOLU,
        roles: ["admin", "manager", "staff"],
        // Bölümler arası taşıma transfer listesinden açılır; menüde satırı yok
        match: [MAGAZA_BOLUMLER_ARASI_YOLU],
      },
      // Stok özeti (KP-24a): kasanın son bildirdiği stok; stok.onay (yönetici, müdür), personel açmaz (kör sayım)
      { id: "magaza-stok", label: E.stokOzeti, href: MAGAZA_STOK_YOLU, roles: ["admin", "manager"] },
      // Bölümler: Mağaza'nın ve depoların bölümleri, üç boyutlu görünümle; İç depolar kapalıyken de açık (Mağaza'nınkiler)
      { id: "magaza-bolumler", label: E.bolumler, href: MAGAZA_BOLUMLER_YOLU, roles: ["admin", "manager"] },
      { id: "magaza-depolar", label: E.depolar, href: MAGAZA_DEPOLAR_YOLU, roles: ["admin", "manager"] },
    ],
  },
  {
    // Gelen para: satış listesi, yemek kartı / platform kesintisi, menü mühendisliği
    id: "satis",
    label: E.satis,
    icon: Receipt,
    roles: ["admin"],
    children: [
      { id: "satislar", label: E.satislar, href: "/panel/satislar", roles: ["admin"] },
      { id: "komisyonlar", label: E.komisyonHakedis, href: "/panel/komisyonlar", roles: ["admin"] },
      { id: "analiz", label: E.analizSenaryo, href: "/panel/analiz", roles: ["admin"] },
    ],
  },
  {
    // Giden para: alış faturaları, cari hesaplar, sabit giderler ve maaşlar
    id: "alis",
    label: E.alisGider,
    icon: Truck,
    roles: ["admin"],
    children: [
      { id: "faturalar", label: E.faturalar, href: "/panel/faturalar", roles: ["admin"] },
      { id: "tedarikciler", label: E.tedarikciler, href: "/panel/tedarikciler", roles: ["admin"] },
      // Sabit giderler, Aylık harcamalar ve Maaşlar tek satırın sekmeleri (SECTION_TABS.giderler)
      { id: "giderler", label: E.giderlerMaaslar, href: "/panel/giderler", roles: ["admin"], match: ["/panel/personel", "/panel/harcamalar"] },
    ],
  },
  {
    // Kâr ve ödemeler: aylık tablo (kâr ettim mi), ödemeler (ne ödeyeceğim), nakit planı (param yeter mi), vergi (ne kadar vergi)
    id: "finans",
    label: E.karOdemeler,
    icon: Scale,
    roles: ["admin"],
    children: [
      { id: "gelir-gider", label: E.gelirGider, href: "/panel/gelir-gider", roles: ["admin"] },
      { id: "hatirlaticilar", label: E.odemeler, href: "/panel/hatirlaticilar", roles: ["admin"] },
      { id: "nakit", label: E.nakitPlani, href: "/panel/hatirlaticilar/nakit", roles: ["admin"] },
      { id: "vergi", label: E.vergi, href: "/panel/vergi", roles: ["admin"] },
    ],
  },
  {
    // Raporlar (docs/RAPORLAR.md): şubeler yan yana, işçilik / ciro, Marina'nın kaçağı, kişi bazında kayıp önleme;
    // sekmeleri bu gruptan türer (SECTION_TABS.raporlar)
    id: "raporlar",
    label: E.raporlar,
    icon: BarChart3,
    roles: ["admin", "manager"],
    children: [
      { id: "rapor-subeler", label: E.subeKarsilastirma, href: "/panel/raporlar", roles: ["admin"] },
      { id: "rapor-iscilik", label: E.iscilikCiro, href: "/panel/raporlar/iscilik", roles: ["admin", "manager"] },
      { id: "rapor-kacak", label: E.kacakRaporu, href: "/panel/raporlar/kacak", roles: ["admin"] },
      { id: "rapor-kayip", label: E.kayipOnleme, href: "/panel/raporlar/kayip", roles: ["admin"] },
    ],
  },
  // Personelde üst düzeyde; yönetici Kafe altında görür
  { id: "hatirlaticilarim", label: E.hatirlaticilarim, icon: AlarmClock, href: "/panel/hatirlaticilarim", roles: ["manager", "staff"] },
  {
    id: "ayarlar",
    label: E.ayarlar,
    icon: Settings,
    roles: ["admin"],
    children: [
      { id: "genel-ayarlar", label: E.genelAyarlar, href: "/panel/ayarlar", roles: ["admin"] },
      { id: "kullanicilar", label: E.kullanicilarRoller, href: "/panel/kullanicilar", roles: ["admin"] },
      // Şube açma ve kasa kurma Yönetim konsolunda (28 Kas 2026, K-C; docs/SUBE.md › Şube ekleme): menüde ve palette yok
      { id: "subeler", label: E.subeler, href: "/panel/subeler", roles: ["admin"] },
      { id: "parasut", label: E.parasutEntegrasyonu, href: "/panel/parasut", roles: ["admin"] },
    ],
  },
  { id: "yardim", label: E.yardim, icon: HelpCircle, href: "/panel/yardim", roles: ["admin"] },
  // Personelin kendi Yardım'ı (yönetici bölümleri gönderilmez); ağacın en altında
  { id: "yardim-personel", label: E.yardim, icon: HelpCircle, href: "/panel/yardim/personel", roles: ["manager", "staff"] },
];

/** Bölüm sekmesi; `roles`: sekmeyi kimin gördüğü (sayfanın kendi yetkisiyle aynı) */
export interface SectionTab {
  href: string;
  label: string;
  roles: readonly Role[];
}

/** Sekmede kısa ad: başlık zaten "Stok", sekme "Sayım" der */
const TAB_LABELS: Record<string, string> = {
  "/panel/sayim": E.sayim,
  // Raporlar'ın sekmeleri kısaltılmış adla (390 px'te kaydırmasız; sekme yalnız kısaltır)
  "/panel/raporlar": E.subeler,
  "/panel/raporlar/iscilik": E.iscilik,
  "/panel/raporlar/kacak": E.kacak,
};

/** Kenar çubuğundaki bir grubun alt sayfaları, aynı sırada ve aynı rollerle */
function treeTabs(id: string): SectionTab[] {
  return (NAV_TREE.find((n) => n.id === id)?.children ?? []).filter((c) => !magazaEkraniMi(c.href)).map((c) => ({ href: c.href, label: TAB_LABELS[c.href] ?? c.label, roles: c.roles }));
}

/**
 * Bölüm içi sekmeler: aynı menü öğesinin altındaki ekranlar. Stok ve Raporlar sekmeleri kenar çubuğunun grubundan türer
 * (denetim E-56, 27 Eki 2026): menüye eklenen ya da çıkan sayfa sekmelerde de aynı sırayla görünür; telefonda (kenar çubuğu gizli) sayfalar arasında hamburger menü açmadan
 * geçilir. Giderler'in sekmeleri kenar çubuğunda tek öğedir (Giderler & maaşlar), o yüzden elle. Ödemeler ile Nakit
 * planı kenar çubuğunda iki ayrı satır, sekmeyle de birbirine bağlı (docs/planlar/ux-sade.md K7).
 */
export const SECTION_TABS: Record<"giderler" | "stok" | "odeme" | "raporlar", readonly SectionTab[]> = {
  giderler: [
    { href: "/panel/giderler", label: E.sabitGiderler, roles: ["admin"] },
    { href: "/panel/harcamalar", label: E.aylikHarcamalar, roles: ["admin"] },
    { href: "/panel/personel", label: E.maaslar, roles: ["admin"] },
    { href: "/panel/personel/belgeler", label: E.belgeler, roles: ["admin"] },
    { href: "/panel/personel/avans", label: E.avanslar, roles: ["admin"] },
  ],
  stok: treeTabs("stok"),
  // Şubeler · İşçilik · Kaçak · Kayıp önleme (docs/RAPORLAR.md)
  raporlar: treeTabs("raporlar"),
  odeme: [
    { href: "/panel/hatirlaticilar", label: E.odemeler, roles: ["admin"] },
    { href: "/panel/hatirlaticilar/nakit", label: E.nakitPlani, roles: ["admin"] },
  ],
};

/**
 * Kişinin açabildiği sekmeler (personel Tutarlılık'ı görmez; `tip` verilirse seçili şubenin tipinde kapalı ekran da yok,
 * KP-10: yabancı şubede Maaşlar ve Nakit planı; `para` verilirse şubenin para biriminde kapalı ekran da yok, P3,
 * src/lib/ekran-para.ts; tip para biriminin sınıfına da girer: Kaçak raporu yabancı para birimli mağazada açık, PN13); tek
 * sekme kalırsa sekme çubuğu çizilmez (boş dizi)
 */
export function sectionTabsFor(section: keyof typeof SECTION_TABS, role: Role, tip?: SubeTipi | null, para?: string | null): SectionTab[] {
  const tabs = SECTION_TABS[section].filter((t) => t.roles.includes(role) && ekranTipteAcik(t.href, tip) && ekranParadaAcik(t.href, para, tip));
  return tabs.length > 1 ? tabs : [];
}

/**
 * Şube özelliğine bağlı ekranlar (şube kapsamı B6; src/lib/branch-features.ts, docs/SUBE.md › Şube özellikleri): seçili
 * kapsamda özelliklerinden hiçbiri açık değilse ekran menüde (kenar çubuğu, çekmece, alt menü, komut paleti) yoktur;
 * adresiyle açılırsa "Bu şubede kullanılmıyor" der. Alt sayfalar da (Karaoke › Doluluk) aynı kurala uyar. Siparişler
 * uygulama siparişi ya da garson çağırdan biri açıkken görünür (ikisi tek ekranda)
 */
export const FEATURE_SCREENS: readonly { href: string; any: readonly BranchFeature[] }[] = [
  { href: "/panel/siparisler", any: ["siparis", "garson"] },
  { href: "/panel/karaoke", any: ["karaoke"] },
  { href: "/panel/komisyonlar", any: ["yemek_karti"] },
];

/**
 * Ekran seçili kapsamın özellikleriyle (`on`), seçili şubenin tipiyle (`tip`, KP-10; src/lib/sube-tipi.ts
 * TIPLI_EKRANLAR) ve para birimiyle (`para`, P3; src/lib/ekran-para.ts) görünür mü. `on` verilmezse özelliğe göre, `tip`
 * verilmezse (Tümü, online kanal) tipe göre, `para` verilmezse para birimine göre süzme yok (Yardım, asistanın ekran listesi)
 */
export function screenFeatureOn(href: string, on?: readonly BranchFeature[], tip?: SubeTipi | null, para?: string | null): boolean {
  // Mağaza ekranları (KP-48a) yalnız tek perakende şubesinde, stok açıkken; tip ya da özellik verilmezse (Tümü, Yardım,
  // asistanın listesi) yok. Depolar ve Depo transferi ayrıca İç depolar, Etiketler etiket özelliğini ister
  if (magazaEkraniMi(href)) return magazaEkraniGorunur(href, on, tip) && ekranParadaAcik(href, para, tip);
  if (!ekranTipteAcik(href, tip)) return false;
  // Tip para biriminin sınıfına da girer (KP-56): Bugün yabancı para birimli mağazada parasız, açık
  if (!ekranParadaAcik(href, para, tip)) return false;
  if (!on) return true;
  const path = href.split(/[?#]/)[0];
  const rule = FEATURE_SCREENS.find((r) => path === r.href || path.startsWith(`${r.href}/`));
  return !rule || rule.any.some((f) => on.includes(f));
}

/**
 * Ağacı role (ve verilirse seçili kapsamın şube özelliklerine ve tek şube seçiliyse o şubenin tipine, `screenFeatureOn`)
 * göre süzer; tek alt sayfası kalan grup doğrudan o sayfaya bağlanır. Tip verilmezse (Tümü) ya da kafe Türkiye şubesinde
 * ağaç bugünküyle aynı (tests/is-turu-ekranlari.test.ts)
 */
export function navTreeFor(role: Role, features?: readonly BranchFeature[], tip?: SubeTipi | null): NavNode[] {
  const tur = tip ? isTuruOf(tip.businessType) : null;
  return NAV_TREE.filter((n) => n.roles.includes(role) && (!n.href || screenFeatureOn(n.href, features, tip)))
    .map((n) => (n.labelFor?.[role] ? { ...n, label: n.labelFor[role] } : n))
    .map((n) => (tur && n.labelForTur?.[tur] ? { ...n, label: n.labelForTur[tur] } : n))
    .map((n) => (n.children ? { ...n, children: n.children.filter((c) => c.roles.includes(role) && screenFeatureOn(c.href, features, tip)) } : n))
    .map((n) => (n.children && n.children.length === 1 ? { ...n, label: n.children[0].label, href: n.children[0].href, children: undefined } : n))
    .filter((n) => n.href || n.children?.length);
}

/**
 * Ağacın para birimi süzgeci (P3; src/lib/ekran-para.ts): navTreeFor'un (rol, özellik ve tip süzülmüş) ağacından seçili
 * şubenin para biriminde kapalı ekranları atar; aynı kuralla tek alt sayfası kalan grup doğrudan o sayfaya bağlanır, hiç
 * ekranı kalmayan grup (başlığıyla) düşer. Süzgeçler değişmeli olduğundan sonuç, iki koşulu birlikte uygulayan tek
 * süzgeçle aynıdır. `tip` seçili şubenin tipi: mağazada Bugün parasız (KP-56; ekranParadaAcik). "Tümü"de ve ana para
 * birimli şubede (Tuzla, Marina) ağaç olduğu gibi döner (aynı dizi)
 */
export function paraAgaci(tree: NavNode[], para: string | null | undefined, tip?: SubeTipi | null): NavNode[] {
  if (anaParaBiriminde(para)) return tree;
  return tree
    .map((n) => (n.children ? { ...n, children: n.children.filter((c) => ekranParadaAcik(c.href, para, tip)) } : n))
    .map((n) => (n.children && n.children.length === 1 ? { ...n, label: n.children[0].label, href: n.children[0].href, children: undefined } : n))
    .filter((n) => (n.children ? n.children.length > 0 : !!n.href && ekranParadaAcik(n.href, para, tip)));
}

/**
 * Şubelerle sınırlı yöneticinin ağacı (docs/ROLLER.md › Şubelerle sınırlı yönetici): yalnız ona açık sınıflı ekranlar
 * (`canOpenFor`); kişi null ise (kapsamsız hesap) ağaç olduğu gibi
 */
export function kapsamAgaci(tree: NavNode[], kisi: KapsamKisisi | null): NavNode[] {
  if (!kisi) return tree;
  return tree
    .map((n) => (n.children ? { ...n, children: n.children.filter((c) => canOpenFor(kisi, c.href)) } : n))
    .filter((n) => (n.children ? n.children.length > 0 : !!n.href && canOpenFor(kisi, n.href)));
}

export function pathMatches(pathname: string, href: string, match: string[] = []) {
  if (href === "/panel") return pathname === "/panel";
  return [href, ...match].some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Etkin sayfanın grubu: kenar çubuğunda kendiliğinden açık durur. Sayfa üst düzeyde ya da menüde değilse undefined */
export function activeGroupOf(items: NavNode[], pathname: string): string | undefined {
  return items.find((i) => i.children?.some((c) => pathMatches(pathname, c.href, c.match)))?.id;
}

/** Grubun etkin alt öğesi: adresle eşleşenlerden en uzun href (Fiyatlar'da Ürünler, Nakit planı'nda Ödemeler yanmaz) */
export function activeChildOf(children: NonNullable<NavNode["children"]>, pathname: string): string | undefined {
  return children.filter((c) => pathMatches(pathname, c.href, c.match)).sort((a, b) => b.href.length - a.href.length)[0]?.id;
}

/**
 * Sayfa başlığının bağlam satırı: rolün ağacında bu adresi açan grubun adı; üst düzey ekranda ya da ağaçta yoksa undefined.
 * `isTuru` seçili şubenin iş türü: grubun menüdeki adıyla aynı (mağazada "Mağaza", `labelForTur`)
 */
export function groupLabelOf(pathname: string, role: Role, isTuru?: string | null): string | undefined {
  const tree = navTreeFor(role);
  const id = activeGroupOf(tree, pathname);
  const grup = tree.find((n) => n.id === id);
  return (isTuru ? grup?.labelForTur?.[isTuruOf(isTuru)] : undefined) ?? grup?.label;
}

/**
 * Başlığın üstündeki bağlam satırı (page-header.tsx): grubun adı. Grubun giriş ekranı grubun adını taşıyorsa
 * ("Ayarlar") satır yok: başlığı bir kez daha yazmaz.
 */
export function contextLineOf(pathname: string, role: Role, title: string, isTuru?: string | null): string | undefined {
  const group = groupLabelOf(pathname, role, isTuru);
  return group === title ? undefined : group;
}

/** `contextLineOf`, ekranın dilinde: grubun çevrilmiş adı başlıkla aynıysa satır çizilmez */
export const baglamSatiri =
  (dil: Dil = "tr", isTuru?: string | null) =>
  (pathname: string, role: Role, title: string): string | undefined => {
    const satir = contextLineOf(pathname, role, title, isTuru);
    const ad = satir && navAdi(satir, dil);
    return ad === title ? undefined : ad;
  };

/**
 * Kenar çubuğunun kaydırma kutusunda etkin sayfanın satırı görünmüyorsa kutunun ne kadar kaydırılacağı (artı: aşağı),
 * görünüyorsa 0 (sidebar-nav.tsx). Satır kenara yapışmasın diye `pad` kadar pay kalır; kutudan uzun satırda üst kenar
 * esastır. Listenin sonundaki grupların satırları 900 px yüksek dizüstünde kutunun altında kalabilir.
 */
export function revealDelta(box: { top: number; bottom: number }, item: { top: number; bottom: number }, pad = 8): number {
  const up = item.top - (box.top + pad);
  if (up < 0) return up;
  const down = item.bottom - (box.bottom - pad);
  return down > 0 ? Math.min(down, up) : 0;
}

/**
 * Kenar çubuğundaki tek vurgunun yeri: fare (yoksa klavye odağı) bir öğenin üstündeyse o öğe, değilse etkin sayfa.
 * `pointed` yalnız fareyle ve klavyeyle dolar; fareyle tıklamanın odağı ve dokunmatik "üstüne gelme" saymaz
 * (sidebar-nav.tsx): tıklama sırasında vurgu yer değiştirmez.
 */
export function navLit(key: string, active: boolean, pointed: string | null): boolean {
  return pointed === null ? active : pointed === key;
}

/**
 * Başka bir bölüme gidilince önceki etkin grubun açıklığı sabitlenir: kendiliğinden kapanıp alttaki satırları
 * yukarı kaydırmaz (tıklanan öğe imlecin altından kaçmaz). Kullanıcının açtığı ya da kapattığı grup olduğu gibi kalır.
 */
export function keepGroupOpen(toggled: Record<string, boolean>, previous: string | null | undefined): Record<string, boolean> {
  if (!previous || previous in toggled) return toggled;
  return { ...toggled, [previous]: true };
}

/** Bağlantı bulunulan ekranı mı açıyor (adres değişmeyecek): çekmece o zaman hemen kapanır, yoksa geçiş bitince */
export function isSamePage(href: string | null | undefined, pathname: string): boolean {
  if (href == null) return false;
  const trim = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
  return trim(href.split(/[?#]/)[0] || pathname) === trim(pathname);
}

/**
 * ⌘K'nın kare adresli kaydı bulunulan ekranın bir bölümünü mü açıyor (yol aynı; adreste sorgu yok ya da bugünküyle
 * aynı): öyleyse "#bölüm", değilse null. Next'in yönlendiricisi adresi pushState ile değiştirir; o yol hashchange
 * göndermez, :target'ı güncellemez: kapalı bölüm (Maaşlar'ın SGK oranları, telefonda Ayarlar'ın kartları) açılmaz,
 * takvim satırının halkası çıkmaz. Bu kayıtta palet tarayıcının kendi çapa gezinmesini kullanır (command-palette.tsx); zilin satırı da (notifications.tsx).
 * Sorgusuz kayıt sayfanın süzgecini korur, sayfadaki bir #bölüm bağlantısı gibi.
 */
export function samePageHash(href: string, current: { pathname: string; search: string }): string | null {
  const at = href.indexOf("#");
  if (at < 0 || at === href.length - 1 || !isSamePage(href, current.pathname)) return null;
  const q = href.indexOf("?");
  const search = q < 0 || q > at ? "" : href.slice(q, at);
  return search === "" || search === current.search ? href.slice(at) : null;
}

/**
 * Telefon ve tabletteki alt menü (lg altında), beş öğe. Yönetici: dört sık ekran + "Tümü" (çekmeceyi açar, her şey
 * orada; ayda bir açılan Satışlar ve Faturalar da; kenar çubuğundaki Menü grubuyla karışmasın diye "Menü" değil). Personel: günün beş ekranı; Zayi, Sayım ve Hatırlatıcılarım
 * çekmecede (üst çubuktaki menü düğmesi), Sayım Zayi'nin Stok sekmelerinde de; ay sonu sayımı gerektiği gün Bugün'de satır olarak çıkar. `badge: "overdue"` öğesinde
 * gecikmiş ödeme sayısı, `badge: "orders"` öğesinde (Siparişler) açık uygulama siparişi ve masa çağrısı sayısı görünür.
 */
export interface BottomNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Yoksa öğe bağlantı değil, düğmedir: çekmeceyi açar ya da (`action: "assistant"`) panel asistanını açıp kapatır */
  href?: string;
  /** Bağlantısız öğenin işi: "assistant" panel asistanı; yoksa çekmece ("Tümü") */
  action?: "assistant";
  match?: string[];
  /** "overdue": gecikmiş ödeme sayısı (kırmızı); "orders": açık uygulama siparişi ve masa çağrısı (turuncu) */
  badge?: "overdue" | "orders";
}

export const BOTTOM_NAV: Record<Role, BottomNavItem[]> = {
  admin: [
    { id: "genel", label: E.genelBakis, icon: LayoutDashboard, href: "/panel" },
    { id: "bugun", label: E.bugun, icon: ListTodo, href: "/panel/bugun" },
    { id: "kasa", label: E.kasa, icon: Banknote, href: "/panel/kasa" },
    { id: "odemeler", label: E.odemeler, icon: BellRing, href: "/panel/hatirlaticilar", badge: "overdue" },
    { id: "menu", label: E.tumu, icon: LayoutGrid },
  ],
  // Günün işleri; Zayi, Sayım ve Hatırlatıcılarım çekmece menüde (Stok grubunda; Zayi ve ay sonu sayımı Bugün'de satır
  // olarak da, Hatırlatıcılarım zilde de), Hesabım profil menüsünde. Siparişler 6 Kas 2026'da Zayi'nin yerine geldi
  // (uygulama siparişleri ve masa çağrıları Karaoke'den kendi ekranına taşındı; satırda açık sayısı)
  staff: [
    { id: "bugun", label: E.bugun, icon: ListTodo, href: "/panel/bugun" },
    { id: "siparisler", label: E.siparisler, icon: ShoppingBag, href: "/panel/siparisler", badge: "orders" },
    { id: "karaoke", label: E.karaoke, icon: MicVocal, href: "/panel/karaoke" },
    { id: "kasa", label: E.kasa, icon: Banknote, href: "/panel/kasa" },
    { id: "receteler", label: E.receteler, icon: BookOpen, href: "/panel/receteler" },
  ],
  // Müdür: personelinki gibi günün beş ekranı (çekmece üst çubuktaki düğmeden); Onaylar Karaoke'nin, Zayi Reçeteler'in yerinde
  manager: [
    { id: "bugun", label: E.bugun, icon: ListTodo, href: "/panel/bugun" },
    { id: "siparisler", label: E.siparisler, icon: ShoppingBag, href: "/panel/siparisler", badge: "orders" },
    { id: "onaylar", label: E.onaylar, icon: ClipboardCheck, href: "/panel/onaylar" },
    { id: "kasa", label: E.kasa, icon: Banknote, href: "/panel/kasa" },
    { id: "zayi", label: E.zayi, icon: Gift, href: "/panel/zayi" },
  ],
  // Muhasebeci 4 Aralık 2026'da kaldırıldı (docs/ROLLER.md): oturumu tanınmaz, menüsü yok
  accountant: [],
};

/**
 * Seçili şubede kullanılmayan ekranın (Siparişler, Karaoke; perakende şubede Reçeteler de, KP-10; `screenFeatureOn`) alt
 * menüdeki yedeği: personelin beş hücresi beş kalır, boşalan hücreye çekmecedeki günlük ekranlar sırayla girer (Zayi &
 * ikram, Kontrol listeleri, Vardiya). Yöneticinin ve müdürün Vardiya ve Kontrol yedekleri yalnız para birimi Türk lirası
 * olmayan şubede girer (P3, src/lib/ekran-para.ts: Genel bakış, Bugün, Kasa ve Ödemeler orada kapalı); Türkiye
 * şubelerinde yöneticinin öğelerinden hiçbiri kapanmaz
 */
export const BOTTOM_SPARES: Record<Role, BottomNavItem[]> = {
  admin: [
    { id: "vardiya", label: E.vardiya, icon: CalendarClock, href: "/panel/vardiya" },
    { id: "kontrol", label: E.kontrol, icon: ListChecks, href: "/panel/kontrol" },
  ],
  staff: [
    { id: "zayi", label: E.zayi, icon: Gift, href: "/panel/zayi" },
    { id: "kontrol", label: E.kontrol, icon: ListChecks, href: "/panel/kontrol" },
    // Üçüncü yedek yalnız üç öğesi birden kapalı şubede (perakende, KP-10: Siparişler, Karaoke ve Reçeteler) girer
    { id: "vardiya", label: E.vardiya, icon: CalendarClock, href: "/panel/vardiya" },
  ],
  manager: [
    { id: "kontrol", label: E.kontrol, icon: ListChecks, href: "/panel/kontrol" },
    { id: "receteler", label: E.receteler, icon: BookOpen, href: "/panel/receteler" },
    { id: "vardiya", label: E.vardiya, icon: CalendarClock, href: "/panel/vardiya" },
  ],
  accountant: [],
};

/**
 * Özelliği kapalı (ya da seçili şubenin tipinde, KP-10, ya da para biriminde, P3, kapalı) ekranın öğesi yerinde yedekle
 * değişir (yedek kalmazsa öğe düşer; kapalı yedek sıraya girmez); `features`, `tip` ve `para` yoksa süzme yok
 */
export function withSpares(items: readonly BottomNavItem[], spares: readonly BottomNavItem[], features?: readonly BranchFeature[], tip?: SubeTipi | null, para?: string | null): BottomNavItem[] {
  const on = (i: BottomNavItem) => !i.href || screenFeatureOn(i.href, features, tip, para);
  const queue = spares.filter((sp) => !items.some((i) => i.href === sp.href) && on(sp));
  return items.flatMap((i) => (on(i) ? [i] : queue.length ? [queue.shift()!] : []));
}

/** Mağazanın Sayım öğesi (KP-48a): perakende şubesinde alt menünün ilk hücresi */
export const MAGAZA_SAYIM_TAB: BottomNavItem = { id: "magaza-sayim", label: E.sayim, icon: ScanBarcode, href: MAGAZA_SAYIM_YOLU };
/** Mağazanın Mal kabul öğesi (KP-49): personelin ve müdürün alt menüsünde Sayım'ın yanında */
export const MAGAZA_MAL_KABUL_TAB: BottomNavItem = { id: "magaza-mal-kabul", label: E.malKabul, icon: PackagePlus, href: MAGAZA_MAL_KABUL_YOLU };
/** Mağazanın Ürün bul öğesi (KP-23): personelin ve müdürün alt menüsünde Sayım'dan sonra (rafta fiyat ve stok sorusu) */
export const MAGAZA_URUN_BUL_TAB: BottomNavItem = { id: "magaza-urun-bul", label: E.urunBul, icon: ScanSearch, href: MAGAZA_URUN_BUL_YOLU };

/**
 * Komut paletinin mağaza ekranları (KP-49; docs/MAGAZA-STOK.md › Mal kabul ve stok çıkışı ekranları). NAV_GROUPS'ta değil:
 * Yardım'ın ve asistanın ekran listesi NAV_GROUPS'tan kurulur ve kafede bugünkü gibi kalmalı. Palet bunları screenFeatureOn
 * kapısıyla ekler (`paletSayfalari`): kapı yalnız tek perakende şubesinde, stok açıkken açık; kafede ve "Tümü"de liste aynı
 */
export const MAGAZA_PALETI: readonly NavItem[] = [
  { href: MAGAZA_SAYIM_YOLU, label: E.sayim, icon: ScanBarcode, roles: ["admin", "manager", "staff"], keywords: "mağaza stok sayımı barkod okut say" },
  { href: MAGAZA_MAL_KABUL_YOLU, label: E.malKabul, icon: PackagePlus, roles: ["admin", "manager", "staff"], keywords: "mağaza mal kabul gelen ürün ithalat tedarikçi fatura koli barkod okut" },
  { href: MAGAZA_STOK_CIKISI_YOLU, label: E.stokCikisi, icon: PackageMinus, roles: ["admin", "manager", "staff"], keywords: "mağaza stok çıkışı hasar kayıp iade numune barkod okut" },
  // Depo transferi ve Depolar: yalnız İç depolar özelliği açıkken (screenFeatureOn › depoEkraniAcik)
  { href: MAGAZA_DEPO_TRANSFERI_YOLU, label: E.depoTransferi, icon: ArrowLeftRight, roles: ["admin", "manager", "staff"], keywords: "mağaza depo transferi aktar taşı arka depo raf" },
  // Stok özeti (KP-24a): yalnız stok.onay
  { href: MAGAZA_STOK_YOLU, label: E.stokOzeti, icon: Boxes, roles: ["admin", "manager"], keywords: "mağaza stok özeti kalan tükenen eksi bakiye son sayım değer" },
  { href: MAGAZA_BOLUMLER_YOLU, label: E.bolumler, icon: LayoutGrid, roles: ["admin", "manager"], keywords: "mağaza bölümler raf koridor depo bölümü 3d üç boyutlu görünüm plan" },
  { href: MAGAZA_DEPOLAR_YOLU, label: E.depolar, icon: Warehouse, roles: ["admin", "manager"], keywords: "mağaza depolar iç depo arka depo yer arşiv" },
  // Ürünler ve Ürün bul (KP-23)
  { href: MAGAZA_URUNLER_YOLU, label: E.urunler, icon: Tags, roles: ["admin", "manager"], keywords: "mağaza katalog ürün fiyat indirim barkod kategori vergi kodu toplu" },
  { href: MAGAZA_URUN_BUL_YOLU, label: E.urunBul, icon: ScanSearch, roles: ["admin", "manager", "staff"], keywords: "mağaza ürün bul fiyat stok renk ebat çeşit barkod okut raf" },
  { href: MAGAZA_ETIKET_YOLU, label: E.etiketler, icon: Printer, roles: ["admin", "manager"], keywords: "mağaza etiket bas yazdır raf etiketi ürün etiketi barkod rulo a4 fiyat" },
];

/** Komut paletinin ekranları: menü grupları, alt satır ve (kapı açıksa) mağaza ekranları, bu sırayla */
export function paletSayfalari(allowed: (i: NavItem) => boolean): NavItem[] {
  return [...NAV_GROUPS.flatMap((g) => g.items.filter(allowed)), ...NAV_FOOTER.filter(allowed), ...MAGAZA_PALETI.filter(allowed)];
}

/**
 * Mağaza şubesinde (tek perakende şubesi, stok açık; magazaEkraniAcik) Sayım alt menünün başına girer: mağazada günün işi
 * sayımdır. Personelde ve müdürde Ürün bul (KP-23) ikinci, Mal kabul (KP-49) üçüncü hücreye girer: rafta fiyat ve stok sorusu
 * günün en sık işi, gelen koli her gün okutulur; yöneticinin hücreleri
 * (Genel bakış, Bugün, Kasa) daha sık iş olduğundan onda Mal kabul ve Stok çıkışı çekmecede (Stok grubu). Stok çıkışı seyrek
 * iştir: hiçbir rolün alt menüsünde değil, çekmecede ve komut paletinde. Hücre sayısı rolün hücre sayısını aşmaz: aşarsa önce
 * yedekten (BOTTOM_SPARES) gelen son öğe, kalmazsa çekmeceyi açan "Tümü"den önceki son bağlantı çıkar; boş hücre olmaz
 * (ızgara öğe sayısı kadar). Kafede ve "Tümü"de liste olduğu gibi döner
 */
function magazaninSayimi(role: Role, items: BottomNavItem[], opts: { features?: readonly BranchFeature[]; tip?: SubeTipi | null; para?: string | null }): BottomNavItem[] {
  if (!BOTTOM_NAV[role].length || !screenFeatureOn(MAGAZA_SAYIM_YOLU, opts.features, opts.tip, opts.para)) return items;
  // yönetici-kapsamı: sube müdür ve personelin alt menüsü
  const malKabul = role !== "admin" && screenFeatureOn(MAGAZA_MAL_KABUL_YOLU, opts.features, opts.tip, opts.para);
  // yönetici-kapsamı: sube müdür ve personelin alt menüsü
  const urunBul = role !== "admin" && screenFeatureOn(MAGAZA_URUN_BUL_YOLU, opts.features, opts.tip, opts.para);
  const basa = [MAGAZA_SAYIM_TAB, ...(urunBul ? [MAGAZA_URUN_BUL_TAB] : []), ...(malKabul ? [MAGAZA_MAL_KABUL_TAB] : [])];
  const out = [...basa, ...items.filter((i) => !basa.some((b) => b.href === i.href))];
  const yedek = new Set(BOTTOM_SPARES[role].map((s) => s.href));
  while (out.length > BOTTOM_NAV[role].length) {
    let i = out.length - 1;
    if (basa.length > 1) while (i >= basa.length && !yedek.has(out[i].href)) i--;
    if (basa.length === 1 || i < basa.length) {
      i = out.length - 1;
      while (i > 0 && !out[i].href) i--;
    }
    if (i <= 0) break;
    out.splice(i, 1);
  }
  return out;
}

/**
 * Panel asistanının alt menü sekmesi (docs/ASISTAN.md › Telefonda). Telefonda sağ alttaki yüzen düğme yoktur; asistan
 * alt menünün ortasındaki bu sekmeden açılır. Yöneticide ve müdürde (AS1-6), asistan bu kurulumda açıkken (ASISTAN_KAPALI
 * değil): bottomNavFor.
 */
export const ASSISTANT_TAB: BottomNavItem = { id: "asistan", label: E.asistan, icon: Sparkles, action: "assistant" };

/**
 * Rolün alt menüsü. Yönetici ve asistan açıkken beş öğe yine beş kalır (390 px'te hücre başına 78 px; altıncı öğe
 * 360 px'te "Genel bakış"ı keser, 60 px hücre): Asistan ortaya girer, Genel bakış çubuktan çıkar. Neden Genel bakış:
 * öğelerden yalnız onun her ekranda tek dokunuşluk ikinci yolu var (üst çubuktaki L'Af karosu ana sayfaya, yani Genel
 * bakış'a gider; çekmecede de durur); Bugün, Kasa ve Ödemeler'in (gecikmiş rozeti) başka tek dokunuşluk yolu yok.
 * Giriş de zaten Genel bakış'ta açılır. Müdürde (AS1-6) Asistan yine ortaya girer, sondaki öğe çıkar (öntanımlı Zayi: çekmecede
 * ve Bugün'ün satırında da var); beş öğe kalır. Personelin alt menüsü değişmez.
 */
export function bottomNavFor(role: Role, opts: { assistant?: boolean; features?: readonly BranchFeature[]; tip?: SubeTipi | null; para?: string | null } = {}): BottomNavItem[] {
  const items = magazaninSayimi(role, withSpares(BOTTOM_NAV[role], BOTTOM_SPARES[role], opts.features, opts.tip, opts.para), opts);
  if (role === "manager" && opts.assistant) return [...items.slice(0, 2), ASSISTANT_TAB, ...items.slice(2)].slice(0, BOTTOM_NAV.manager.length);
  // yönetici-kapsamı: sube asistan sekmesi sınırlı yöneticide yazılı kanalı açıksa (layout › kanalAcik)
  if (role !== "admin" || !opts.assistant) return items;
  const rest = items.filter((i) => i.id !== "genel");
  const out = [...rest.slice(0, 2), ASSISTANT_TAB, ...rest.slice(2)];
  // Genel bakış zaten yoksa (P10a'ya dek yabancı para birimli mağazada öyleydi: yerinde Vardiya; bugün Genel bakış her
  // kapsamda açık, kural savunma) beşi aşan hücre yedekten gelen son öğedir: hücre sayısı yine beş, boş hücre yok.
  // Genel bakış varsa o çıkar, liste aynı
  if (out.length > BOTTOM_NAV[role].length) {
    const yedek = new Set(BOTTOM_SPARES[role].map((s) => s.href));
    const i = out.findLastIndex((x) => !!x.href && yedek.has(x.href));
    if (i >= 0) out.splice(i, 1);
  }
  return out;
}

/**
 * Alt menüde etkin öğe: asistan açıksa "Asistan"; çekmece açıksa "Tümü"; değilse adresle eşleşen öğe; hiçbiri
 * eşleşmiyorsa (Ürünler, Ayarlar gibi çekmecedeki bir ekran) "Tümü". Ana sayfa (`/panel`, Genel bakış) çubukta
 * değilse (yönetici, asistan açık: bottomNavFor) orada hiçbir öğe etkin değildir: girişten sonraki ilk ekranda çekmece
 * kapalıyken "Tümü" yanmasın. Çekmeceyi açan öğesi olmayan listede eşleşme yoksa null.
 */
export function bottomNavActive(items: BottomNavItem[], pathname: string, menuOpen = false, assistantOpen = false): string | null {
  const assistant = items.find((i) => i.action === "assistant");
  if (assistantOpen && assistant) return assistant.id;
  const menu = items.find((i) => !i.href && !i.action);
  if (menuOpen && menu) return menu.id;
  const hit = items.find((i) => i.href && pathMatches(pathname, i.href, i.match));
  if (hit) return hit.id;
  const home = (pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname) === "/panel";
  return home ? null : (menu?.id ?? null);
}

/** Alt menüdeki "Ödemeler" rozeti: zildeki ödeme bildirimlerinden gecikmiş olanlar */
export function overdueCount(items: { group?: string; kind: string; overdue?: number }[] | null | undefined): number {
  // Zile sığmayan ödemelerin özet satırı içindeki gecikmiş sayısını taşır (src/lib/bell-payments.ts; bulgu 96)
  return (items ?? []).reduce((n, i) => n + (i.group === "odeme" && i.kind === "danger" ? (i.overdue ?? 1) : 0), 0);
}

/** Rozette gösterilecek metin (9'dan fazlası "9+") */
export function badgeText(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 9 ? "9+" : String(Math.floor(n));
}

/**
 * Telefonun üst çubuğundaki kısa başlıklar; listede olmayan ekran menüdeki adını alır. Bir ekran bir ad
 * (docs/planlar/ux-sade.md §3.6): üst çubuk yalnız kısaltır, başka ad koymaz.
 */
const SHORT_TITLES: Record<string, string> = {
  "/panel": E.genelBakis,
  "/panel/urunler": E.urunler,
  "/panel/urunler/site": E.siteMenusu,
  "/panel/urunler/kasada": E.kasadaVar,
  "/panel/urunler/fiyatlar": E.fiyatlar,
  "/panel/giderler": E.sabitGiderler,
  "/panel/personel": E.maaslar,
  "/panel/personel/belgeler": E.belgeler,
  "/panel/personel/avans": E.avanslar,
  "/panel/harcamalar": E.harcamalar,
  "/panel/hatirlaticilar": E.odemeler,
  "/panel/hatirlaticilar/nakit": E.nakitPlani,
  "/panel/sayim": E.stokSayimi,
  // Mağazanın sayımı (KP-48a), mal kabulü ve stok çıkışı (KP-49)
  [MAGAZA_SAYIM_YOLU]: E.sayim,
  [MAGAZA_MAL_KABUL_YOLU]: E.malKabul,
  [MAGAZA_STOK_CIKISI_YOLU]: E.stokCikisi,
  [MAGAZA_STOK_YOLU]: E.stokOzeti,
  // İç depolar ve depo transferi
  [MAGAZA_BOLUMLER_YOLU]: E.bolumler,
  [MAGAZA_DEPOLAR_YOLU]: E.depolar,
  [MAGAZA_DEPO_TRANSFERI_YOLU]: E.depoTransferi,
  // Mağazanın Ürünler ve Ürün bul ekranları (KP-23)
  [MAGAZA_URUNLER_YOLU]: E.urunler,
  [MAGAZA_URUN_BUL_YOLU]: E.urunBul,
  [MAGAZA_ETIKET_YOLU]: E.etiketler,
  // Stok sayımı'nın alt ekranı (yalnız Marina; docs/STOK-TAHMINI.md)
  "/panel/sayim/tahmini": E.tahminiStok,
  "/panel/tutarlilik": E.tutarlilik,
  "/panel/kullanicilar": E.kullanicilar,
  "/panel/parasut": E.parasut,
  "/panel/onaylar": E.onaylar,
  "/panel/kontrol/gecmis": E.kontrolGecmisi,
  "/panel/kasa/fiyatlar": E.kasadakiFiyatlar,
  "/panel/kasa/teslim": E.teslimDefteri,
  "/panel/kontrol/duzenle": E.listeleriDuzenle,
  "/panel/karaoke/doluluk": E.doluluk,
  "/panel/komisyonlar": E.komisyonlar,
  // Eski adres: menüde yok, asıl yönetici Yönetim konsoluna yönlenir, öteki yönetici tek cümle görür (K-C)
  "/panel/sube-ekleme": E.subeEkleme,
};

/**
 * Üst çubuk başlığı: en uzun eşleşen yol kazanır (/panel/urunler/12 → "Ürünler"). `taninmayan`: menüde olmayan adresin
 * başlığı; mağazaya ya da yurt dışı şubesine bağlı hesapta panelin kendi adı (sidebar.tsx)
 */
export function mobileTitleFor(pathname: string, taninmayan = "L'Affogato"): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const known = new Map<string, string>();
  for (const item of [...NAV_GROUPS.flatMap((g) => g.items), ...NAV_FOOTER]) known.set(item.href, item.label);
  for (const [href, label] of Object.entries(SHORT_TITLES)) known.set(href, label);
  let best: { href: string; label: string } | null = null;
  for (const [href, label] of known) {
    const hit = href === "/panel" ? path === "/panel" : path === href || path.startsWith(`${href}/`);
    if (hit && (!best || href.length > best.href.length)) best = { href, label };
  }
  return best?.label ?? taninmayan;
}

// ---------------------------------------------------------------- Dil (docs/DIL.md)

/** Türkçe ad → katalogdaki anahtarı (adlar tekil) */
const ANAHTAR = new Map(Object.entries(navMetin.tr).map(([k, tr]) => [tr as string, k as keyof typeof navMetin.tr]));

/** Ekranın adı kişinin dilinde (`NAV_TREE`'nin, sekmelerin, telefon başlığının adı); tanınmayan ad olduğu gibi */
export const navAdi = (ad: string, dil: Dil): string => {
  const k = dil === "en" ? ANAHTAR.get(ad) : undefined;
  return k ? navMetin.en[k] : ad;
};

/** Ağaç ya da liste kişinin dilinde; Türkçede dizinin kendisi */
export function navDilde<T extends { label: string; children?: { label: string }[] }>(liste: T[], dil: Dil): T[] {
  if (dil === "tr") return liste;
  return liste.map((n) => ({ ...n, label: navAdi(n.label, dil), ...(n.children ? { children: n.children.map((c) => ({ ...c, label: navAdi(c.label, dil) })) } : {}) }));
}

/** Paletin sayfaları: ad ve sözcükler kişinin dilinde, ötekininkiler `ote`'de (iki dilli ekip ikisini de yazar) */
export function paletDilde(sayfalar: readonly NavItem[], dil: Dil): NavItem[] {
  return sayfalar.map((s) => {
    const k = ANAHTAR.get(s.label);
    const en = { ad: navAdi(s.label, "en"), arama: k && NAV_ARAMA_EN[k] };
    return dil === "en" ? { ...s, label: en.ad, keywords: en.arama, ote: [s.label, s.keywords].filter(Boolean).join(" ") } : { ...s, ote: [en.ad, en.arama].filter(Boolean).join(" ") };
  });
}
