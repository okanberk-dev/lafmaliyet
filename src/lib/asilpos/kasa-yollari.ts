/**
 * Panelin kullanıcıya söylediği AsilPOS (kasa) menü yolları, TEK KAYNAK (M-A3). Yollar kasanın kendi ekranlarındaki
 * adlarla birebir aynıdır (kasa deposu `src/components/admin/sections.ts`, `IntegrationAdmin`, `OkcAdmin`, `SettingsAdmin`);
 * kasada bir ekranın adı değişirse yalnız burası değişir. tests/gorunen-adlar.test.ts her "Yönetim › …" yolunun burada
 * olduğunu ve eski adların (Entegrasyon, "Site ve lafmaliyet") geri gelmediğini sınar.
 *
 * Yalnız görünen metin: ekran adı değişse de iç adlar, uç yolları ve kasa sözleşmesi aynen kalır (docs/ASILPOS.md).
 * Saf modül: istemcide de okunur. Buradakiler kasanın Türkçe adlarıdır; İngilizce adı cümleyi kuran katalogda yazılır
 * (kasanın kendi İngilizcesiyle).
 */

/** Kasanın Yönetim bölümleri (kenar çubuğundaki adlarıyla). dil-sabit-blok: kasanın Türkçe ekran adları */
export const KASA_YONETIM = {
  siteVePanel: "Site ve Asil paneli",
  /** Aynı ekran, siteye bağlı olmayan kasada (kasa `SITESIZ.entegrasyon`: etiket "Asil paneli") */
  siteVePanelSitesiz: "Asil paneli",
  yazarkasa: "Yazarkasa POS",
  paketPlatformlari: "Paket platformları",
  baglantiBilgileri: "Bağlantı bilgileri",
  ayarlarVeYedek: "Ayarlar ve yedek",
  musteriEkrani: "Müşteri ekranı",
  personel: "Personel",
  hataKaydi: "Hata kaydı",
  /** Etiket yazıcısının ekranı, yalnız mağaza kasasında */
  etiket: "Etiket",
  urunler: "Ürünler",
} as const;

/** `Yönetim › <bölüm>`. dil-sabit-blok: kasanın Türkçe ekran adları */
export const yonetimYolu = (bolum: keyof typeof KASA_YONETIM, ...alt: string[]): string => ["Yönetim", KASA_YONETIM[bolum], ...alt].join(" › ");

/** Kasanın Yönetim bölümlerinin adları (test için: yeni yol bu listeden çıkamaz) */
export const KASA_YONETIM_ADLARI: readonly string[] = Object.values(KASA_YONETIM);

/** Site ve Asil paneli ekranındaki kartlardan: günlük satış, Z ve maliyetin gittiği yer (giden kutusu burada). dil-sabit-blok: kasanın Türkçe ekran adları */
export const KASA_GIDEN_KUTUSU_KARTI = "Asil yönetim paneli · günlük satış, Z ve maliyet";

/** Banka POS gün sonunun elle alındığı ve doğrulandığı yer (Yazarkasa POS › Gün sonu (banka) kartı). dil-sabit-blok: kasanın Türkçe ekran adları */
export const KASA_BANKA_GUN_SONU = yonetimYolu("yazarkasa", "Gün sonu (banka)");

/** Kasanın şube kimliği alanı: gün sonu yanlış şubeye yazılmasın diye panelin beklediği şubeyle aynı olmalı. dil-sabit-blok: kasanın Türkçe ekran adları */
export const KASA_SUBE_KIMLIGI = yonetimYolu("ayarlarVeYedek", "Şube kimliği");

/**
 * Giden kutusunun ve son günün durumunun görüldüğü yer. Her şubede söylenir ve kasa bu ekranı siteye bağlı olmayan şubede
 * "Asil paneli" diye gösterir: iki adı birlikte yazarız (çağıran cümle "…kutusu" + "na bakın" diye ek getirir). dil-sabit-blok: kasanın Türkçe ekran adları
 */
export const KASA_GIDEN_KUTUSU = `${yonetimYolu("siteVePanel")} (siteye bağlı olmayan kasada ${yonetimYolu("siteVePanelSitesiz")}) ekranındaki giden kutusu`;

/** Mağaza kasasında ürün listesini hemen alan düğme; gün kapalıyken de çalışır. dil-sabit-blok: kasanın Türkçe ekran adları */
export const KASA_MENUYU_YENILE = yonetimYolu("urunler", "Menüyü yenile");

/** Menünün kaynağı kartı: geçiş dönemindeki deneme ve panele geçiş düğmeleri */
/**
 * Kasanın menü geçişi düğmeleri: kasa 0.11.0'dan (TERİM-1) beri yeni adlarıyla; eski kasa sürümünde parantezdeki adla
 * görünür. Kasa 0.12.0'dan (GEÇ-OTO) beri geçiş dönemindeki rapor ve gün kapanınca geçiş kendiliğindendir; düğmeler kalır.
 * dil-sabit-blok: kasanın Türkçe ekran adları
 */
export const KASA_MENU_DUGMELERI = {
  dene: "Menüyü panelden almayı dene",
  deneEski: "Panele geçişi dene",
  gec: "Menüyü tamamen panelden al",
  gecEski: "Panele geç",
  siteyeDon: "Menüyü yine siteden al",
  siteyeDonEski: "Menüyü yeniden siteden al",
} as const;

const D = KASA_MENU_DUGMELERI;

/** Geçişin iki adımı, kasadaki yoluyla. dil-sabit-blok: kasanın Türkçe ekran adları */
export const KASA_PANELE_GECIS = {
  dene: `kasada ${yonetimYolu("siteVePanel")} › "${D.dene}"ye basın (eski kasada "${D.deneEski}"; güncel kasa raporu kendiliğinden de gönderir)`,
  gec: `${yonetimYolu("siteVePanel")} › "${D.gec}" (eski kasada "${D.gecEski}")`,
} as const;
