/**
 * Okuyucu katmanının kullanıcıya görünen metinleri, şubenin diline göre (KP-47a; perakende ekranları şubenin `dil`iyle
 * konuşur, plan KP-48). Ekran okuyucusunun okuduğu ad ve yer tutucu dahil her metin iki dilde. Düz cümleler
 * BARKOD_METINLERI'nde, ad, kod ya da sayı alan cümleler (telefonla okutma) BARKOD_KALIPLARI'nda; `barkodMetinleri`
 * ikisini birlikte verir.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { katalog } from "../dil/katalog";
import type { SubeDili } from "../sube-tipi";

import type { KameraHatasi } from "./kamera";

export interface BarkodMetinleri {
  /** Okutma kutusunun erişilebilir adı */
  kutuAdi: string;
  /** Okutma kutusunun yer tutucusu */
  yerTutucu: string;
  /** Ekran klavyesini açan düğme (elle yazmak için) */
  klavyeAc: string;
  /** Ekran klavyesini kapatan düğme (okutmaya dön) */
  klavyeKapat: string;
  /** Sağlama hanesi tutmadı */
  saglamaHatasi: string;
  /** Okunan metin barkod olamaz */
  gecersizHata: string;
  /** Kamerayla okutma (KP-47b): okutma kutusunun yanındaki düğme ve pencerenin başlığı */
  kameraAc: string;
  /** Kamera penceresini kapatan düğme */
  kameraKapat: string;
  kameraAciliyor: string;
  /** Kamera açık, barkod aranıyor */
  kameraAriyor: string;
  /** Okunan kodun önündeki söz ("Okundu: 869…") */
  kameraOkundu: string;
  /** Sekme gizlenince kamera kapanır */
  kameraDuraklatildi: string;
  /** Belgenin güvenlik başlığı okuyucuya izin vermiyor: sayfa yeniden yükleniyor */
  kameraYenileniyor: string;
  /** Sayfa kamera için yenilendi: ses ve kamera bir dokunuşla açılır */
  kameraDokunun: string;
  /** Yenilenen sayfada kamerayı (ve sesi) başlatan düğme */
  kameraBaslat: string;
  kameraYeniden: string;
  kameraFenerAc: string;
  kameraFenerKapat: string;
  /** Kameranın görüntüsünün erişilebilir adı */
  kameraGoruntu: string;
  /** Kamera açılamadı: izin verilmedi */
  kameraHataIzin: string;
  /** Cihazda kamera yok */
  kameraHataYok: string;
  /** Güvenli olmayan (http) adres */
  kameraHataGuvensiz: string;
  /** Kamera başka uygulamada açık */
  kameraHataMesgul: string;
  /** Tarayıcı kamerayı ya da okumayı desteklemiyor */
  kameraHataDesteklenmiyor: string;
  /** Okuyucu (doldurucu) yüklenemedi */
  kameraHataYuklenemedi: string;
  /** Başka bir nedenle açılamadı */
  kameraHataAcilmadi: string;
  /** Açık kamera kendiliğinden kapandı (telefon araması, başka uygulama) */
  kameraHataDurdu: string;
  // Telefonla okutma: kamera görünümü, liste, adet, tek seferlik okutma, cihaz seçeneği (docs/BARKOD.md › Kamerayla okutma)
  /** Alt çubuk: okutmayı durdur (görüntü açık kalır) */
  kameraDuraklat: string;
  kameraSurdur: string;
  /** Kullanıcı duraklattı */
  kameraBekletildi: string;
  /** Uzun süre okutma olmadı, kamera kapandı */
  kameraBosta: string;
  /** Pencerenin listesi boş */
  kameraListeBos: string;
  /** Pencerenin listesinin erişilebilir adı */
  kameraListe: string;
  /** Tuş takımının başlığı */
  kameraAdet: string;
  kameraAdetSifir: string;
  kameraSil: string;
  kameraTamam: string;
  kameraVazgec: string;
  kameraGeriAl: string;
  /** Geri alınan satırın işareti */
  kameraGeriAlindi: string;
  /** Katalogda olmayan barkodun satır işareti */
  kameraBilinmeyen: string;
  /** Tek seferlik okutma: ürün aranıyor */
  kameraAraniyor: string;
  /** Arama bağlantı hatasıyla bitti ya da çok uzun sürdü */
  kameraAramaHatasi: string;
  kameraYenidenOkut: string;
  /** Ürünler: okutulan kodu listede ara (stok kodu) */
  kameraListedeAra: string;
  /** Ürün formunun Barkod alanının yanındaki kamera düğmesi */
  kameraBarkodAlani: string;
  /** Cihaz seçeneği: okutma ekranlarında kamera kendiliğinden açılır */
  kameraTercih: string;
  kameraTercihAciklama: string;
  /** Cihaz seçeneğiyle dokunuşsuz açılan pencere: ses kilitli, kamera ve ses bir dokunuşla açılır (sayfa yenilenmedi) */
  kameraBaslatDokunun: string;
  /** Ürün formu: kamera için sayfanın yenilenmesine onay */
  kameraYenilemeOnayi: string;
  kameraYenileVeAc: string;
}

/** Ad, kod ya da sayı alan cümleler (telefonla okutma); sayılar şubenin biçiminde */
export interface BarkodKaliplari {
  /** Yakınlaştırma düğmesinin erişilebilir adı */
  kameraYakinlik: (n: number) => string;
  /** Sonuç satırı ve ekran okuyucusu: "Bath towel Grey, adet 3" */
  kameraSonuc: (ad: string, n: number) => string;
  kameraAzalt: (ad: string) => string;
  kameraArtir: (ad: string) => string;
  /** Adede dokununca tuş takımı açılır */
  kameraAdetDugmesi: (ad: string, n: number) => string;
  kameraAdetCok: (n: number) => string;
  /** Sayımda katalogda olmayan barkod sayıldı */
  kameraBilinmeyenSayim: (kod: string) => string;
  /** Mal kabulde, çıkışta ya da aktarmada katalogda olmayan barkod: belge tamamlanamaz */
  kameraBilinmeyenFis: (kod: string) => string;
  /** Fişte arşivdeki ürün: belge tamamlanamaz */
  kameraArsivFis: (ad: string) => string;
}

export const BARKOD_METINLERI = katalog<BarkodMetinleri>("barkod", {
  tr: {
    kutuAdi: "Barkod okut",
    yerTutucu: "Okutun ya da kodu yazıp Enter'a basın",
    klavyeAc: "Klavyeyle yaz",
    klavyeKapat: "Okutmaya dön",
    saglamaHatasi: "Barkod okunamadı, yeniden okutun",
    gecersizHata: "Bu bir barkod değil, yeniden okutun",
    kameraAc: "Kamerayla okut",
    kameraKapat: "Kapat",
    kameraAciliyor: "Kamera açılıyor…",
    kameraAriyor: "Barkodu çerçevenin içine tutun",
    kameraOkundu: "Okundu",
    kameraDuraklatildi: "Kamera duraklatıldı",
    kameraYenileniyor: "Sayfa yenileniyor, kamera birazdan açılır…",
    kameraDokunun: "Sayfa yenilendi. Kamerayı ve okutma sesini açmak için dokunun",
    kameraBaslat: "Kamerayı başlat",
    kameraYeniden: "Yeniden dene",
    kameraFenerAc: "Feneri aç",
    kameraFenerKapat: "Feneri kapat",
    kameraGoruntu: "Kameranın görüntüsü",
    kameraHataIzin: "Kameraya izin verilmedi. Tarayıcının site ayarlarından kameraya izin verin ya da okuyucuyla okutun",
    kameraHataYok: "Bu cihazda kamera bulunamadı. Okuyucuyla okutun ya da kodu yazın",
    kameraHataGuvensiz: "Kamera yalnız güvenli (https) adreste açılır",
    kameraHataMesgul: "Kamera başka bir uygulamada açık. O uygulamayı kapatıp yeniden deneyin",
    kameraHataDesteklenmiyor: "Bu tarayıcı kamerayla okutmayı desteklemiyor. Okuyucuyla okutun ya da kodu yazın",
    kameraHataYuklenemedi: "Kamera okuyucusu yüklenemedi. Bağlantıyı denetleyip yeniden deneyin",
    kameraHataAcilmadi: "Kamera açılamadı, yeniden deneyin",
    kameraHataDurdu: "Kamera durdu. Yeniden deneyin",
    kameraDuraklat: "Duraklat",
    kameraSurdur: "Sürdür",
    kameraBekletildi: "Okutma duraklatıldı. Sürdür'e dokunun",
    kameraBosta: "Bir süredir okutma yok, kamera kapatıldı. Sürdür'e dokunun",
    kameraListeBos: "Okuttuğunuz ürünler burada görünür",
    kameraListe: "Son okutmalar",
    kameraAdet: "Adet",
    kameraAdetSifir: "0 yazarsanız okutma geri alınır",
    kameraSil: "Sil",
    kameraTamam: "Tamam",
    kameraVazgec: "Vazgeç",
    kameraGeriAl: "Geri al",
    kameraGeriAlindi: "Geri alındı",
    kameraBilinmeyen: "Bilinmeyen barkod",
    kameraAraniyor: "Aranıyor…",
    kameraAramaHatasi: "Ürün aranamadı: bağlantıyı denetleyip yeniden okutun",
    kameraYenidenOkut: "Yeniden okut",
    kameraListedeAra: "Listede ara",
    kameraBarkodAlani: "Barkodu kamerayla okut",
    kameraTercih: "Bu cihazda kamerayla okut",
    kameraTercihAciklama: "Okutma ekranları açılınca kamera kendiliğinden açılır",
    kameraBaslatDokunun: "Kamerayı ve okutma sesini açmak için dokunun",
    kameraYenilemeOnayi: "Kamerayı açmak için sayfa bir kez yenilenecek. Yazdıklarınız korunur; fiyatları yeniden yazarsınız",
    kameraYenileVeAc: "Yenile ve aç",
  },
  en: {
    kutuAdi: "Scan barcode",
    yerTutucu: "Scan, or type the code and press Enter",
    klavyeAc: "Type with keyboard",
    klavyeKapat: "Back to scanning",
    saglamaHatasi: "Couldn't read the barcode. Scan it again",
    gecersizHata: "That isn't a barcode. Scan again",
    kameraAc: "Scan with camera",
    kameraKapat: "Close",
    kameraAciliyor: "Starting the camera…",
    kameraAriyor: "Hold the barcode inside the frame",
    kameraOkundu: "Scanned",
    kameraDuraklatildi: "Camera paused",
    kameraYenileniyor: "Reloading the page, the camera opens in a moment…",
    kameraDokunun: "The page was reloaded. Tap to start the camera and the scan sound",
    kameraBaslat: "Start camera",
    kameraYeniden: "Try again",
    kameraFenerAc: "Turn on the torch",
    kameraFenerKapat: "Turn off the torch",
    kameraGoruntu: "Camera view",
    kameraHataIzin: "Camera access was not allowed. Allow the camera in the browser's site settings, or use the scanner",
    kameraHataYok: "No camera was found on this device. Use the scanner or type the code",
    kameraHataGuvensiz: "The camera only opens on a secure (https) address",
    kameraHataMesgul: "The camera is open in another app. Close that app and try again",
    kameraHataDesteklenmiyor: "This browser can't scan with the camera. Use the scanner or type the code",
    kameraHataYuklenemedi: "The camera scanner couldn't load. Check the connection and try again",
    kameraHataAcilmadi: "The camera couldn't start. Try again",
    kameraHataDurdu: "The camera stopped. Try again",
    kameraDuraklat: "Pause",
    kameraSurdur: "Resume",
    kameraBekletildi: "Scanning is paused. Tap Resume",
    kameraBosta: "No scans for a while, so the camera was turned off. Tap Resume",
    kameraListeBos: "Items you scan appear here",
    kameraListe: "Recent scans",
    kameraAdet: "Quantity",
    kameraAdetSifir: "Enter 0 to undo the scan",
    kameraSil: "Delete",
    kameraTamam: "Done",
    kameraVazgec: "Cancel",
    kameraGeriAl: "Undo",
    kameraGeriAlindi: "Undone",
    kameraBilinmeyen: "Unknown barcode",
    kameraAraniyor: "Looking it up…",
    kameraAramaHatasi: "Couldn't look the product up. Check the connection and scan again",
    kameraYenidenOkut: "Scan again",
    kameraListedeAra: "Search the list",
    kameraBarkodAlani: "Scan the barcode with the camera",
    kameraTercih: "Scan with the camera on this device",
    kameraTercihAciklama: "The camera opens by itself on scanning screens",
    kameraBaslatDokunun: "Tap to start the camera and the scan sound",
    kameraYenilemeOnayi: "The page will reload once to start the camera. What you typed is kept, except prices",
    kameraYenileVeAc: "Reload and start",
  },
});

const trSayi = (n: number) => n.toLocaleString("tr-TR");
const enSayi = (n: number) => n.toLocaleString("en-GB");

export const BARKOD_KALIPLARI = katalog<BarkodKaliplari>("barkod kalıpları", {
  tr: {
    kameraYakinlik: (n) => `Yakınlaştırma: ${trSayi(n)}×`,
    kameraSonuc: (ad, n) => `${ad}, adet ${trSayi(n)}`,
    kameraAzalt: (ad) => `${ad}: bir azalt`,
    kameraArtir: (ad) => `${ad}: bir artır`,
    kameraAdetDugmesi: (ad, n) => `${ad}: adet ${trSayi(n)}, değiştirmek için dokunun`,
    kameraAdetCok: (n) => `En çok ${trSayi(n)} yazılabilir`,
    kameraBilinmeyenSayim: (kod) => `${kod} katalogda yok. Yine de sayıldı: ürün eklenince kendiliğinden eşleşir; yanlış okutulduysa geri alın`,
    kameraBilinmeyenFis: (kod) => `${kod} katalogda yok. Bu satır dururken belge tamamlanamaz: ürün eklenince kendiliğinden eşleşir; yanlış okutulduysa geri alın`,
    kameraArsivFis: (ad) => `${ad} arşivde. Bu satır dururken belge tamamlanamaz`,
  },
  en: {
    kameraYakinlik: (n) => `Zoom: ${enSayi(n)}×`,
    kameraSonuc: (ad, n) => `${ad}, quantity ${enSayi(n)}`,
    kameraAzalt: (ad) => `${ad}: one fewer`,
    kameraArtir: (ad) => `${ad}: one more`,
    kameraAdetDugmesi: (ad, n) => `${ad}: quantity ${enSayi(n)}, tap to change`,
    kameraAdetCok: (n) => `The most you can enter is ${enSayi(n)}`,
    kameraBilinmeyenSayim: (kod) => `${kod} isn't in the catalogue. It was counted anyway and is matched automatically once the product is added; undo it if it was scanned by mistake`,
    kameraBilinmeyenFis: (kod) => `${kod} isn't in the catalogue. The document can't be completed while this line is on it: it is matched automatically once the product is added; undo the scan if it was a mistake`,
    kameraArsivFis: (ad) => `${ad} is archived. The document can't be completed while this line is on it`,
  },
});

/** Düz cümleler ve kalıplar birlikte (her çağrıda yeni nesne kurulmaz) */
const TUM: Readonly<Record<SubeDili, BarkodMetinleri & BarkodKaliplari>> = {
  tr: { ...BARKOD_METINLERI.tr, ...BARKOD_KALIPLARI.tr },
  en: { ...BARKOD_METINLERI.en, ...BARKOD_KALIPLARI.en },
};

/** Dilin metinleri ve kalıpları; tanınmayan dil Türkçe */
export function barkodMetinleri(dil: string | null | undefined): BarkodMetinleri & BarkodKaliplari {
  return dil === "en" ? TUM.en : TUM.tr;
}

/** Kameranın açılamama nedeninin metni (kamera.ts › KameraHatasi) */
export function kameraHataMetni(neden: KameraHatasi, dil: string | null | undefined): string {
  const m = barkodMetinleri(dil);
  const tablo: Record<KameraHatasi, string> = {
    izin: m.kameraHataIzin,
    yok: m.kameraHataYok,
    guvensiz: m.kameraHataGuvensiz,
    mesgul: m.kameraHataMesgul,
    desteklenmiyor: m.kameraHataDesteklenmiyor,
    yuklenemedi: m.kameraHataYuklenemedi,
    acilmadi: m.kameraHataAcilmadi,
    durdu: m.kameraHataDurdu,
  };
  return tablo[neden];
}

/** Okunamayan okutmanın metni */
export function okunamadiMetni(neden: "saglama" | "gecersiz", dil: string | null | undefined): string {
  const m = barkodMetinleri(dil);
  return neden === "saglama" ? m.saglamaHatasi : m.gecersizHata;
}
