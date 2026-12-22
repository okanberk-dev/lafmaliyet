import { ArrowRightLeft, AudioLines, Bug, Building2, Calculator, CalendarRange, ClipboardList, Database, FileArchive, FileText, Globe, HardDriveDownload, History, Landmark, Layers, LockKeyhole, Package, Percent, QrCode, Ruler, Scale, ScanText, Store, SunMoon, Tags, Timer, Users, Utensils, type LucideIcon } from "lucide-react";

import { AYARLAR_ISLETME_BOLUMLERI, AYARLAR_KAPALI_BOLUMLER } from "@/lib/yonetici-kapsami";

/**
 * Ayarlar sayfasının bölümleri: kenardaki gezinme bu sırayla listelenir, her kart `id` olarak bunu taşır.
 * Sunucu bileşeni (kartlar) ve istemci gezinmesi aynı listeyi okusun diye ayrı, düz bir modülde.
 */
export const SETTINGS_SECTIONS = [
  // Kullanıcı yönetimi ayrı sayfada; bu bölüm oraya giden kart
  { id: "kullanicilar", label: "Kullanıcılar", icon: Users },
  // Şube başına ayarlar (kasa raporu alıcıları, "diğer şubeyle aynı"): Şube ayarları ekranına giden kart
  { id: "sube-ayarlari", label: "Şube ayarları", icon: Building2 },
  // Açılış öncesi şubesiz kayıtları ilk şubeye toplu atama (şube ayrımı 1; docs/SUBE.md › Açılış öncesi kayıtlar)
  { id: "acilis-oncesi", label: "Açılış öncesi kayıtlar", icon: ArrowRightLeft },
  // Açık / koyu tema seçimi (bu tarayıcıda saklanır; docs/KOYU-TEMA.md)
  { id: "gorunum", label: "Görünüm", icon: SunMoon },
  { id: "oranlar", label: "Oranlar", icon: Percent },
  { id: "olculer", label: "Reçete ölçüleri", icon: Ruler },
  // Personel yemek kartı: günlük tutar ve ayda gün (Maaşlar'da işaretli kişi; Faz 5)
  { id: "personel", label: "Personel yemek kartı", icon: Utensils },
  { id: "qr-menu", label: "QR menü", icon: QrCode },
  // Şirket tipi (şahıs, limited, anonim; kurumda ilk kez kuruluş ve yılı; src/lib/vergi/sirket.ts, docs/VERGI.md): Vergi
  // ekranının kâr ve geçici vergi kartları buna göre. Firma geneli; kayıt bordronunkiyle aynı (`tax.settings`), kendi Kaydet'iyle
  { id: "sirket", label: "Şirket tipi", icon: Landmark },
  // Bordronun saklı ayarları (hesap döneminin başı, asgari ücret desteği, SGK işveren payının elle değeri; eski Vergi
  // ayarları, src/lib/bordro/settings.ts): nakit planı ve hesap kuralı sürümü 3 ayları okur. Genel ayar formunun (yukarıdaki dört bölüm) hemen altında, kendi Kaydet'iyle
  { id: "bordro", label: "Personel bordrosu", icon: Calculator },
  // Ay bazlı ayarların kayıtlı değişiklikleri ve kaldırma (docs/AYARLAR.md)
  { id: "ay-degisiklikleri", label: "Ay bazlı değişiklikler", icon: CalendarRange },
  // Hesap kuralı sürümü: ay bazlı, yalnız "şu aydan itibaren" (EX1 PR 8; docs/AYARLAR.md §7)
  { id: "hesap-kurali", label: "Hesap kuralı sürümü", icon: Scale },
  // Ay sonu stoğunun değerleme yöntemi: ilk giren ilk çıkar (FIFO) başlangıç ayı (docs/STOK-DEGERLEME.md)
  { id: "stok", label: "Stok değerleme", icon: Layers },
  // Beyan edilmiş ayı kapatma ve kapalı döneme düşen kayıtlar (docs/DONEM-KAPANISI.md)
  { id: "donem", label: "Dönem kapanışı", icon: LockKeyhole },
  // Aylık muhasebe paketi (.xlsx) indirmesi (docs/MUHASEBE-PAKETI.md); muhasebeciye e-posta 4 Aralık 2026'da kaldırıldı
  { id: "muhasebe", label: "Muhasebe paketi", icon: FileArchive },
  // Fatura kategorileri: ad, sıra, aktif/pasif ve rol (docs/PARASUT.md › 4a); işletme geneli
  { id: "fatura-kategorileri", label: "Fatura kategorileri", icon: FileText },
  // Hammadde kategorileri ve sayım grupları: ad, sıra, aktif/pasif (docs/AYARLAR.md); işletme geneli
  { id: "hammadde-kategorileri", label: "Hammadde kategorileri", icon: Package },
  { id: "sayim-gruplari", label: "Sayım grupları", icon: ClipboardList },
  { id: "kategoriler", label: "Ürün kategorileri", icon: Tags },
  { id: "gecmis", label: "İşlem geçmişi", icon: History },
  // Zamanlanmış işlerin (Paraşüt eşitlemesi, sabah işi) son çalışması; uyarılar buraya getirir
  { id: "isler", label: "Günlük işler", icon: Timer },
  // Panelde oluşan hatalar (sunucu, işlem, tarayıcı, CSP) ve güvenlik politikasının kararı (docs/HATA-KAYDI.md)
  { id: "hatalar", label: "Hata kaydı", icon: Bug },
  // laffogato.net bağlantılarının durumu (karaoke, menü, siparişler, online satışlar) ve sitenin paneli
  { id: "site", label: "laffogato.net", icon: Globe },
  // Kafenin kasası AsilPOS: bağlantının durumu, son ret ve günü silme, AsilPOS'a geçiş günü (docs/ASILPOS.md)
  { id: "asilpos", label: "AsilPOS (kasa)", icon: Store },
  // Z raporu, POS fişi ve kasadan çıkan fişlerin fotoğraftan okunması (Claude): aç / kapat, günlük sınır, tutar
  { id: "foto", label: "Fotoğraftan okuma", icon: ScanText },
  // Sesli ve yazılı asistan (ElevenLabs; docs/ASISTAN-SES.md): aç / kapat, deneme modu, roller, günlük sınır, maliyet
  { id: "asistan", label: "Asistan", icon: AudioLines },
  // Veritabanının boyutu ve kotası (Neon; %70 ve %90'da zil ve e-posta, docs/YEDEK.md › Veritabanı kotası)
  { id: "veritabani", label: "Veritabanı", icon: Database },
  // Elle indirilen tam yedek ve otomatik haftalık yedekler (docs/YEDEK.md)
  { id: "yedek", label: "Yedek", icon: HardDriveDownload },
] as const satisfies readonly { id: string; label: string; icon: LucideIcon }[];

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

/** Şubelerle sınırlı yöneticiye kapalı bölümler ve yalnız işletme geneli onunsa açık olanlar (src/lib/yonetici-kapsami.ts) */
export const SINIRLIYA_KAPALI_BOLUMLER: readonly SettingsSectionId[] = AYARLAR_KAPALI_BOLUMLER;
export const ISLETME_BOLUMLERI: readonly SettingsSectionId[] = AYARLAR_ISLETME_BOLUMLERI;

/**
 * Bölüm kartlarının kaydırma payı: telefonda yalnızca üst çubuk (bölüm şeridi yok, bölümler akordeon), tablette
 * üst çubuk + bölüm şeridi, geniş ekranda yalnızca boşluk
 */
export const SECTION_SCROLL_MARGIN = "scroll-mt-20 sm:scroll-mt-32 lg:scroll-mt-20 xl:scroll-mt-8";
