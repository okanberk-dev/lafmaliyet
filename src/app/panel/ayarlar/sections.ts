import { ArrowRightLeft, AudioLines, Bug, Building2, Calculator, CalendarRange, ClipboardList, Database, FileArchive, FileText, Globe, HardDriveDownload, History, Landmark, Layers, LockKeyhole, Package, Percent, QrCode, Ruler, Scale, ScanText, Store, SunMoon, Tags, Timer, Users, Utensils, type LucideIcon } from "lucide-react";

import { AYARLAR_ISLETME_BOLUMLERI, AYARLAR_KAPALI_BOLUMLER } from "@/lib/yonetici-kapsami";

/**
 * Ayarlar sayfasının bölümleri: kenardaki gezinme bu sırayla listelenir, her kart `id` olarak bunu taşır.
 * Sunucu bileşeni (kartlar) ve istemci gezinmesi aynı listeyi okusun diye ayrı, düz bir modülde. Bölümün adı okuyanın
 * dilinde, kimliğiyle: sayfa-metin.ts ayarBolumuMetin.
 */
export const SETTINGS_SECTIONS = [
  // Kullanıcı yönetimi ayrı sayfada; bu bölüm oraya giden kart
  { id: "kullanicilar", icon: Users },
  // Şube başına ayarlar (kasa raporu alıcıları, "diğer şubeyle aynı"): Şube ayarları ekranına giden kart
  { id: "sube-ayarlari", icon: Building2 },
  // Açılış öncesi şubesiz kayıtları ilk şubeye toplu atama (şube ayrımı 1; docs/SUBE.md › Açılış öncesi kayıtlar)
  { id: "acilis-oncesi", icon: ArrowRightLeft },
  // Açık / koyu tema seçimi (bu tarayıcıda saklanır; docs/KOYU-TEMA.md)
  { id: "gorunum", icon: SunMoon },
  { id: "oranlar", icon: Percent },
  { id: "olculer", icon: Ruler },
  // Personel yemek kartı: günlük tutar ve ayda gün (Maaşlar'da işaretli kişi; Faz 5)
  { id: "personel", icon: Utensils },
  { id: "qr-menu", icon: QrCode },
  // Şirket tipi (şahıs, limited, anonim; kurumda ilk kez kuruluş ve yılı; src/lib/vergi/sirket.ts, docs/VERGI.md): Vergi
  // ekranının kâr ve geçici vergi kartları buna göre. Firma geneli; kayıt bordronunkiyle aynı (`tax.settings`), kendi Kaydet'iyle
  { id: "sirket", icon: Landmark },
  // Bordronun saklı ayarları (hesap döneminin başı, asgari ücret desteği, SGK işveren payının elle değeri; eski Vergi
  // ayarları, src/lib/bordro/settings.ts): nakit planı ve hesap kuralı sürümü 3 ayları okur. Genel ayar formunun (yukarıdaki dört bölüm) hemen altında, kendi Kaydet'iyle
  { id: "bordro", icon: Calculator },
  // Ay bazlı ayarların kayıtlı değişiklikleri ve kaldırma (docs/AYARLAR.md)
  { id: "ay-degisiklikleri", icon: CalendarRange },
  // Hesap kuralı sürümü: ay bazlı, yalnız "şu aydan itibaren" (EX1 PR 8; docs/AYARLAR.md §7)
  { id: "hesap-kurali", icon: Scale },
  // Ay sonu stoğunun değerleme yöntemi: ilk giren ilk çıkar (FIFO) başlangıç ayı (docs/STOK-DEGERLEME.md)
  { id: "stok", icon: Layers },
  // Beyan edilmiş ayı kapatma ve kapalı döneme düşen kayıtlar (docs/DONEM-KAPANISI.md)
  { id: "donem", icon: LockKeyhole },
  // Aylık muhasebe paketi (.xlsx) indirmesi (docs/MUHASEBE-PAKETI.md); muhasebeciye e-posta 4 Aralık 2026'da kaldırıldı
  { id: "muhasebe", icon: FileArchive },
  // Fatura kategorileri: ad, sıra, aktif/pasif ve rol (docs/PARASUT.md › 4a); işletme geneli
  { id: "fatura-kategorileri", icon: FileText },
  // Hammadde kategorileri ve sayım grupları: ad, sıra, aktif/pasif (docs/AYARLAR.md); işletme geneli
  { id: "hammadde-kategorileri", icon: Package },
  { id: "sayim-gruplari", icon: ClipboardList },
  { id: "kategoriler", icon: Tags },
  { id: "gecmis", icon: History },
  // Zamanlanmış işlerin (Paraşüt eşitlemesi, sabah işi) son çalışması; uyarılar buraya getirir
  { id: "isler", icon: Timer },
  // Panelde oluşan hatalar (sunucu, işlem, tarayıcı, CSP) ve güvenlik politikasının kararı (docs/HATA-KAYDI.md)
  { id: "hatalar", icon: Bug },
  // laffogato.net bağlantılarının durumu (karaoke, menü, siparişler, online satışlar) ve sitenin paneli
  { id: "site", icon: Globe },
  // Kafenin kasası AsilPOS: bağlantının durumu, son ret ve günü silme, AsilPOS'a geçiş günü (docs/ASILPOS.md)
  { id: "asilpos", icon: Store },
  // Z raporu, POS fişi ve kasadan çıkan fişlerin fotoğraftan okunması (Claude): aç / kapat, günlük sınır, tutar
  { id: "foto", icon: ScanText },
  // Sesli ve yazılı asistan (ElevenLabs; docs/ASISTAN-SES.md): aç / kapat, deneme modu, roller, günlük sınır, maliyet
  { id: "asistan", icon: AudioLines },
  // Veritabanının boyutu ve kotası (Neon; %70 ve %90'da zil ve e-posta, docs/YEDEK.md › Veritabanı kotası)
  { id: "veritabani", icon: Database },
  // Elle indirilen tam yedek ve otomatik günlük yedekler (docs/YEDEK.md)
  { id: "yedek", icon: HardDriveDownload },
] as const satisfies readonly { id: string; icon: LucideIcon }[];

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

/** Şubelerle sınırlı yöneticiye kapalı bölümler ve yalnız işletme geneli onunsa açık olanlar (src/lib/yonetici-kapsami.ts) */
export const SINIRLIYA_KAPALI_BOLUMLER: readonly SettingsSectionId[] = AYARLAR_KAPALI_BOLUMLER;
export const ISLETME_BOLUMLERI: readonly SettingsSectionId[] = AYARLAR_ISLETME_BOLUMLERI;

/**
 * Bölüm kartlarının kaydırma payı: telefonda yalnızca üst çubuk (bölüm şeridi yok, bölümler akordeon), tablette
 * üst çubuk + bölüm şeridi, geniş ekranda yalnızca boşluk
 */
export const SECTION_SCROLL_MARGIN = "scroll-mt-20 sm:scroll-mt-32 lg:scroll-mt-20 xl:scroll-mt-8";
