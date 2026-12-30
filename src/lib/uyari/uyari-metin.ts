/**
 * Uyarı kodları (docs/UYARILAR.md bu dosyadan üretilir: npm run asistan:bilgi). Kod uyarının NEDENİNİ söyler (`P-101`), yanındaki
 * kayıt numarası o OLAYI; ikisi de metnin kendisindedir, fotoğrafta ve sözde de okunur. Kod yalnız kişinin kendi
 * düzeltemediği ya da sonucu belirsiz kalan uyarıya verilir ("Tutar girin" kod almaz).
 *
 * Yeni uyarı: aynı nedenin kodu varsa o kullanılır; yoksa `KODLAR`a ve iki dilde `kod`a eklenir, başlığı
 * tests/fixtures/uyari-kodlari.json'a yazılır. İlk rakam alandır: 1 veritabanı, 2 bağlantı ve sürüm, 3 kayıt kısıtı, 4 dosya,
 * 5 kasadan gelenler, 6 dış hizmetler, 7 günlük iş, 900 ve 901 tanınmayan. Verilmiş kod silinmez ve başka anlama verilmez:
 * kullanılmayan `EMEKLI_KODLAR`a taşınır.
 *
 * Bu dosya tarayıcıya da gider: adres, anahtar ve ayar adı, müşteri bilgisi yazılmaz.
 */

import { katalog } from "../dil/katalog";
import { tasiniyorMetin } from "../tasiniyor-metin";

/** bilgi: iş oldu; uyari: iş sürüyor, bir şey eksik; hata: iş yapılmadı ya da ekran açılamadı; dur: para ya da kaydın sonucu belirsiz */
export type UyariDuzeyi = "bilgi" | "uyari" | "hata" | "dur";

export interface UyariBilgisi {
  duzey: UyariDuzeyi;
  /** Uyarıyı çözebilecek kişi */
  kim: "kisi" | "yonetici" | "sahip" | "gelistirici";
  /** Geliştiriciye tek satır: hata nereden tanınır */
  teknik: string;
  /**
   * Hata kaydına yazılır mı. `denenir`: yazım aynı veritabanına gider, düşebilir; o zaman tek iz sunucu günlüğü ve kopyalanan
   * metindir. `hayir`: ya kayıt yapılamaz ya da panelin hatası değildir
   */
  kayda: "evet" | "denenir" | "hayir";
}

export const KODLAR = {
  "P-101": { duzey: "hata", kim: "sahip", teknik: "Bağlantı reddi, sınıf kota (Postgres 53000 ya da barındırıcının kota iletisi)", kayda: "hayir" },
  "P-102": { duzey: "hata", kim: "kisi", teknik: "Bağlantı reddi, sınıf dolu (Postgres 53300)", kayda: "denenir" },
  "P-103": { duzey: "hata", kim: "sahip", teknik: "Bağlantı reddi, sınıf kimlik (Postgres 28P01, 28000, 3D000)", kayda: "hayir" },
  "P-104": { duzey: "hata", kim: "sahip", teknik: "Bağlantı kurulamadı, sınıf adres (ENOTFOUND, ECONNREFUSED)", kayda: "denenir" },
  "P-105": { duzey: "hata", kim: "sahip", teknik: "TLS el sıkışması düştü, sınıf sertifika", kayda: "hayir" },
  "P-106": { duzey: "hata", kim: "sahip", teknik: "Veritabanı adresi tanımlı değil ya da çözülemedi, sınıf ayar", kayda: "hayir" },
  "P-107": { duzey: "hata", kim: "kisi", teknik: "Bağlantı zamanında yanıt vermedi ya da koptu, sınıf yanit_yok; yeniden deneme de düştü", kayda: "denenir" },
  "P-108": { duzey: "hata", kim: "kisi", teknik: "Bağlantı başka bir nedenle kabul edilmedi, sınıf baska (Postgres 57P01, 57P03, XX000)", kayda: "denenir" },
  "P-109": { duzey: "hata", kim: "sahip", teknik: "Postgres 53100 (disk dolu)", kayda: "denenir" },
  "P-110": { duzey: "hata", kim: "kisi", teknik: "Postgres 57014 (süre sınırı) ya da sunucudaki isteğin zaman aşımı (TimeoutError, AbortError)", kayda: "evet" },
  "P-111": { duzey: "hata", kim: "sahip", teknik: "Postgres 42P01, 42703 (tablo ya da sütun yok): göç uygulanmamış", kayda: "evet" },
  "P-112": { duzey: "hata", kim: "kisi", teknik: "Postgres 25006 (salt okunur veritabanı): panel yeni sunucusuna taşınıyor, yazma geri çevrildi", kayda: "hayir" },
  "P-201": { duzey: "hata", kim: "kisi", teknik: "Tarayıcı istek gitmeden önce ve düştüğünde çevrimdışıydı (navigator.onLine)", kayda: "hayir" },
  "P-202": { duzey: "hata", kim: "kisi", teknik: "İstek düştü (tarayıcının ağ hatası) ya da yanıtı panel değil aradaki sunucu verdi (502, 413, web sayfalı 504); işin yapılıp yapılmadığı bilinmez", kayda: "hayir" },
  "P-203": { duzey: "hata", kim: "kisi", teknik: "İsteğin süresi doldu: barındırmanın süre sınırı (düz metinli 504) ya da tarayıcıda (TimeoutError, AbortError)", kayda: "hayir" },
  "P-204": { duzey: "hata", kim: "kisi", teknik: "Sunucu eylemi tanımadı (UnrecognizedActionError) ya da ekranın dosyası yüklenemedi (ChunkLoadError)", kayda: "denenir" },
  "P-301": { duzey: "hata", kim: "kisi", teknik: "Postgres 23505 (benzersizlik kısıtı)", kayda: "hayir" },
  "P-302": { duzey: "hata", kim: "kisi", teknik: "Postgres 23503, silinen satır hâlâ kullanılıyor (still referenced)", kayda: "hayir" },
  "P-303": { duzey: "hata", kim: "kisi", teknik: "Postgres 23503, yazılan satırın gösterdiği kayıt yok (not present)", kayda: "hayir" },
  "P-304": { duzey: "hata", kim: "kisi", teknik: "Postgres 40001, 40P01 (eşzamanlı değişiklik, kilitlenme)", kayda: "evet" },
  "P-401": { duzey: "hata", kim: "kisi", teknik: "İndirme ucu 500 döndü; neden cümlede, ayrıntı hata kaydında", kayda: "denenir" },
  "P-900": { duzey: "hata", kim: "gelistirici", teknik: "Sunucuda tanınmayan hata (sayfa, eylem ya da uç)", kayda: "evet" },
  "P-901": { duzey: "hata", kim: "gelistirici", teknik: "Tarayıcıda tanınmayan hata; panel ekranındaysa hata kaydına gönderilir", kayda: "denenir" },
} as const satisfies Record<string, UyariBilgisi>;

export type UyariKodu = keyof typeof KODLAR;

/** Kullanılmayan kodlar ve Türkçe başlıkları: numara boş kalır, yeniden verilmez */
export const EMEKLI_KODLAR: Readonly<Record<string, string>> = {};

export const uyariKoduMu = (v: unknown): v is UyariKodu => typeof v === "string" && Object.hasOwn(KODLAR, v);

/** Kapalı veritabanının sınıfları iki öbek: bağlantı hiç kurulamadı (hiçbir şey yazılmadı) ve istek ulaşmış olabilir */
const tr = {
  kesin: (neden: string) => `Kaydedilmedi: panel veritabanına ulaşamıyor (${neden}). Önceki kayıtlarınız duruyor.`,
  belki: (neden: string) => `Panel veritabanına ulaşamıyor (${neden}); son işleminiz yapılmış olabilir. Açılınca sayfayı yenileyip bakın.`,
  gonder: (neden: string) => `Panel veritabanına ulaşamıyor (${neden}); gönderilmiş olabilir. Yeniden göndermeden önce gidip gitmediğine bakın.`,
  oku: (neden: string) => `Panel veritabanına ulaşamıyor (${neden}). Önceki kayıtlarınız duruyor.`,
  yenile: (ne: string) => `${ne}; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, yoksa yeniden deneyin.`,
  yolda: (ne: string) => `${ne}; gönderilmiş olabilir. Yeniden göndermeden önce gidip gitmediğine bakın.`,
  bolum: (ne: string) => `${ne}; işin bir bölümü yapılmış olabilir. Sayfayı yenileyip bakın.`,
};
const en = {
  kesin: (neden: string) => `Not saved: the panel can’t reach its database (${neden}). Your earlier records are safe.`,
  belki: (neden: string) => `The panel can’t reach its database (${neden}); your last change may have been saved. Reload and check once it’s back.`,
  gonder: (neden: string) => `The panel can’t reach its database (${neden}); it may have been sent. Check whether it arrived before sending again.`,
  oku: (neden: string) => `The panel can’t reach its database (${neden}). Your earlier records are safe.`,
  yenile: (ne: string) => `${ne}; it may have been saved. Reload and check, then try again if it’s missing.`,
  yolda: (ne: string) => `${ne}; it may have been sent. Check whether it arrived before sending again.`,
  bolum: (ne: string) => `${ne}; part of it may have been saved. Reload and check.`,
};

export const uyariMetin = katalog("Uyarı kodları", {
  tr: {
    /** Kodun sabit başlığı (kopyalanan metinde ve belgede), anlamı ve ne yapılacağı */
    kod: {
      "P-101": {
        baslik: "Panel veritabanına ulaşamıyor: aylık kullanım hakkı doldu",
        neden: "Veritabanı hizmetinin aylık kullanım hakkı bitti; hak yenilenene kadar panel kayıt okuyamaz ve yazamaz.",
        yap: "Panelin sahibi planı yükseltsin ya da yeni dönemi bekleyin; önceki kayıtlar duruyor.",
      },
      "P-102": {
        baslik: "Panelin veritabanı şu an çok yoğun",
        neden: "Aynı anda çok fazla bağlantı var; veritabanı yenisini kabul etmiyor.",
        yap: "Bir iki dakika bekleyip sayfayı yenileyin; sık oluyorsa panelin sahibine haber verin.",
      },
      "P-103": {
        baslik: "Panel veritabanına ulaşamıyor: giriş bilgisi kabul edilmedi",
        neden: "Veritabanı panelin kullanıcı adını, parolasını ya da veritabanı adını kabul etmiyor.",
        yap: "Panelin sahibine haber verin; panelin veritabanı ayarı düzeltilmeli.",
      },
      "P-104": {
        baslik: "Panel veritabanına ulaşamıyor: adresinde yanıt veren yok",
        neden: "Veritabanının kayıtlı adresi bulunamadı ya da orada çalışan bir sunucu yok.",
        yap: "Birkaç dakika bekleyin; açılmazsa panelin sahibine haber verin.",
      },
      "P-105": {
        baslik: "Panel veritabanına ulaşamıyor: güvenli bağlantı kurulamadı",
        neden: "Veritabanının sertifikası doğrulanamadı; panel güvenli olmayan bağlantıyı kullanmaz.",
        yap: "Panelin sahibine haber verin; bağlantı ayarı ya da sertifika düzeltilmeli.",
      },
      "P-106": {
        baslik: "Panel veritabanına ulaşamıyor: adresi tanımlı değil",
        neden: "Panelin ayarlarında veritabanının adresi yok ya da okunamıyor.",
        yap: "Panelin sahibine haber verin; panelin kurulum ayarı tamamlanmalı.",
      },
      "P-107": {
        baslik: "Panelin veritabanı zamanında yanıt vermedi",
        neden: "Bağlantı kuruldu ya da kurulmak üzereydi ama yanıt gelmedi; son işlem yapılmış da olabilir.",
        yap: "Sayfayı yenileyip kaydın yapılıp yapılmadığına bakın, yoksa yeniden deneyin.",
      },
      "P-108": {
        baslik: "Panelin veritabanı bağlantıyı kabul etmedi",
        neden: "Veritabanı yeniden başlıyor ya da kısa süre bağlantı almıyor; son işlem yapılmış da olabilir.",
        yap: "Birkaç dakika sonra sayfayı yenileyip kaydın yapılıp yapılmadığına bakın.",
      },
      "P-109": {
        baslik: "Panelin veritabanında yer kalmadı",
        neden: "Veritabanının diski dolu; yeni kayıt girilemiyor, eski kayıtlar okunuyor.",
        yap: "Panelin sahibine haber verin; yer açılana kadar yeni kayıt girilemez.",
      },
      "P-110": {
        baslik: "İşlem çok uzun sürdü ve durduruldu",
        neden: "İş kendisine tanınan süreyi aştı; bir bölümü yapılmış olabilir.",
        yap: "Sayfayı yenileyip bakın; daha küçük parçayla (daha kısa dönem, daha az satır) yeniden deneyin.",
      },
      "P-111": {
        baslik: "Panelin veritabanı henüz yeni sürüme geçmedi",
        neden: "Panel güncellendi ama veritabanındaki tablolar eski sürümde kaldı.",
        yap: "Birkaç dakika sonra yeniden deneyin; sürerse panelin sahibine haber verin.",
      },
      "P-112": {
        baslik: "Panel yeni sunucusuna taşınıyor",
        neden: "Taşınma bitene kadar kayıtlar yalnız okunur: ekranlar açılır, yeni kayıt yazılamaz.",
        yap: "Birkaç dakika sonra sayfayı yenileyip yeniden deneyin; bir saatten uzun sürerse panelin sahibine haber verin.",
      },
      "P-201": {
        baslik: "Bu cihazda internet yok",
        neden: "İstek cihazdan hiç çıkmadı; panelde hiçbir şey değişmedi.",
        yap: "Cihazın internetini açıp aynı işi yeniden yapın.",
      },
      "P-202": {
        baslik: "Panelden yanıt gelmedi",
        neden: "İstek yolda kaldı ya da yanıtı kayboldu; panel işi yapmış da olabilir.",
        yap: "Yeniden girmeden önce sayfayı yenileyip kaydın yapılıp yapılmadığına bakın.",
      },
      "P-203": {
        baslik: "Panel zamanında yanıt vermedi",
        neden: "Panel yanıt veremeden süre doldu; iş yapılmış da olabilir.",
        yap: "Sayfayı yenileyip bakın, sonra yeniden deneyin; yavaşlık sürerse panelin sahibine haber verin.",
      },
      "P-204": {
        baslik: "Açık sekme panelin eski sürümünde kaldı",
        neden: "Panel güncellendi, bu sekme güncellemeden önce açılmıştı.",
        yap: "Sayfayı yenileyin, sonra aynı işi yeniden yapın.",
      },
      "P-301": {
        baslik: "Aynı ad, numara ya da günle bir kayıt zaten var",
        neden: "Panel aynı adın, numaranın, günün ya da fotoğrafın iki kayda girilmesine izin vermiyor.",
        yap: "Var olan kaydı bulup düzenleyin ya da başka bir ad veya fotoğraf kullanın.",
      },
      "P-302": {
        baslik: "Kayıt başka yerlerde kullanıldığı için silinemiyor",
        neden: "Silmek istediğiniz kayda bağlı başka kayıtlar var.",
        yap: "Önce onu kullanan kayıtları değiştirin ya da silmek yerine pasif yapın.",
      },
      "P-303": {
        baslik: "Seçilen bir kayıt bu arada silinmiş",
        neden: "Formda seçtiğiniz ürün, tedarikçi ya da kişi başka bir ekranda silinmiş.",
        yap: "Sayfayı yenileyip yeniden seçin.",
      },
      "P-304": {
        baslik: "Aynı kaydı o anda başka bir işlem de değiştiriyordu",
        neden: "İki işlem aynı kayda aynı anda yazmak istedi, panel birini geri çevirdi.",
        yap: "Birkaç saniye sonra yeniden deneyin.",
      },
      "P-401": {
        baslik: "Dosya hazırlanamadı",
        neden: "İndirilecek dosya hazırlanırken panel ya da veritabanı durdu; nedeni cümlede yazar.",
        yap: "Yeniden deneyin; yine olursa daha kısa dönem seçin ve kodu geliştiriciye gönderin.",
      },
      "P-900": {
        baslik: "Panelin içinde tanınmayan bir sorun oldu",
        neden: "Panel bu hatanın nedenini tanımıyor; ayrıntısı kayıt numarasıyla Ayarlar › Hata kaydı'nda aranır.",
        yap: "Sayfayı yenileyip kaydın yapılıp yapılmadığına bakın; yine olursa Kopyala'ya dokunup geliştiriciye gönderin.",
      },
      "P-901": {
        baslik: "Ekran çizilirken tanınmayan bir sorun oldu",
        neden: "Hata panelin sunucusunda değil, bu cihazdaki ekranda oluştu.",
        yap: "Sayfayı yenileyin; yine olursa Kopyala'ya dokunup geliştiriciye gönderin.",
      },
    } satisfies Record<UyariKodu, { baslik: string; neden: string; yap: string }>,
    /** Ekrandaki cümleler; sonuna kodu `kodlu` ekler (cumle.ts) */
    cumle: {
      /** Eylem hiçbir şey yazmadan düştü (src/server/db/yazim-izi.ts) ve bağlantı hiç kurulamamıştı */
      kapaliKesin: {
        kota: tr.kesin("aylık kullanım hakkı doldu"),
        kimlik: tr.kesin("giriş bilgisi kabul edilmedi"),
        adres: tr.kesin("adresinde yanıt veren yok"),
        sertifika: tr.kesin("güvenli bağlantı kurulamadı"),
        ayar: tr.kesin("adresi tanımlı değil"),
      },
      kapaliBelki: {
        kota: tr.belki("aylık kullanım hakkı doldu"),
        kimlik: tr.belki("giriş bilgisi kabul edilmedi"),
        adres: tr.belki("adresinde yanıt veren yok"),
        sertifika: tr.belki("güvenli bağlantı kurulamadı"),
        ayar: tr.belki("adresi tanımlı değil"),
        dolu: tr.yenile("Panelin veritabanı şu an çok yoğun"),
        yanit_yok: tr.yenile("Veritabanı yanıt vermedi"),
        baska: tr.yenile("Veritabanı bağlantıyı kabul etmedi"),
      },
      kapaliGonder: {
        kota: tr.gonder("aylık kullanım hakkı doldu"),
        kimlik: tr.gonder("giriş bilgisi kabul edilmedi"),
        adres: tr.gonder("adresinde yanıt veren yok"),
        sertifika: tr.gonder("güvenli bağlantı kurulamadı"),
        ayar: tr.gonder("adresi tanımlı değil"),
        dolu: tr.yolda("Panelin veritabanı şu an çok yoğun"),
        yanit_yok: tr.yolda("Veritabanı yanıt vermedi"),
        baska: tr.yolda("Veritabanı bağlantıyı kabul etmedi"),
      },
      kapaliOku: {
        kota: tr.oku("aylık kullanım hakkı doldu"),
        kimlik: tr.oku("giriş bilgisi kabul edilmedi"),
        adres: tr.oku("adresinde yanıt veren yok"),
        sertifika: tr.oku("güvenli bağlantı kurulamadı"),
        ayar: tr.oku("adresi tanımlı değil"),
        dolu: "Panelin veritabanı şu an çok yoğun. Birazdan yeniden deneyin.",
        yanit_yok: "Veritabanı yanıt vermedi. Birazdan yeniden deneyin.",
        baska: "Veritabanı bağlantıyı kabul etmedi. Birazdan yeniden deneyin.",
      },
      yerYok: "Panelin veritabanında yer kalmadı: yeni kayıt girilemiyor, eskiler duruyor. Panelin sahibine haber verin.",
      uzunSurdu: "İşlem çok uzun sürdü ve durduruldu. Sayfayı yenileyip bakın; daha küçük parçayla yeniden deneyin.",
      eskiVeritabani: "Panel yeni sürüme geçti, veritabanı henüz geçmedi. Birkaç dakika sonra deneyin; sürerse sahibine haber verin.",
      /** Yazma geri çevrildi (salt okunur); cümle kasanın ve sitenin uçlarında da aynıdır */
      tasiniyor: tasiniyorMetin.tr.ileti,
      tasiniyorBelki: tr.bolum("Panel şu an yeni sunucusuna taşınıyor"),
      ayniKayit: "Kaydedilmedi: aynı ad, numara, gün ya da fotoğrafla bir kayıt zaten var.",
      ayniKayitBelki: tr.bolum("Aynı ad, numara, gün ya da fotoğrafla bir kayıt zaten var"),
      kullaniliyor: "Bu kayıt başka yerlerde kullanıldığı için silinemez",
      kullaniliyorBelki: tr.bolum("Kayıtlardan biri başka yerlerde kullanıldığı için silinemedi"),
      secilenSilinmis: "Kaydedilmedi: seçtiğiniz kayıtlardan biri bu arada silinmiş. Sayfayı yenileyin.",
      secilenSilinmisBelki: tr.bolum("Seçtiğiniz kayıtlardan biri bu arada silinmiş"),
      cakisti: "Aynı kaydı o anda başkası da değiştiriyordu; hiçbir şey yazılmadı. Yeniden deneyin.",
      cakistiBelki: tr.bolum("Aynı kaydı o anda başkası da değiştiriyordu"),
      taninmayan: "İşlem tamamlanamadı: panelin içinde bir sorun oldu. Sayfayı yenileyip kaydın yapılıp yapılmadığına bakın.",
      /** Yanıt yerine hata atan istek (src/components/ui/action-error.ts): kaydeden, gönderen ve yalnız okuyan işler */
      kayit: {
        "P-201": "Kaydedilmedi: bu cihazda internet yok. Bağlanınca yeniden deneyin.",
        "P-202": "Panelden yanıt gelmedi; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, sonra yeniden deneyin.",
        "P-203": "Panel zamanında yanıt vermedi; kayıt yapılmış olabilir. Sayfayı yenileyip bakın, sonra yeniden deneyin.",
        "P-204": "Kaydedilmedi: panel güncellendi, bu sekme eski. Sayfayı yenileyip yeniden deneyin.",
        "P-901": "İşlem tamamlanamadı: bu ekranda bir sorun oldu. Sayfayı yenileyip kaydın yapılıp yapılmadığına bakın.",
      },
      gonder: {
        "P-201": "Gönderilmedi: bu cihazda internet yok. Bağlanınca yeniden deneyin.",
        "P-202": tr.yolda("Panelden yanıt gelmedi"),
        "P-203": tr.yolda("Panel zamanında yanıt vermedi"),
        "P-204": "Gönderilmedi: panel güncellendi, bu sekme eski. Sayfayı yenileyip yeniden deneyin.",
        "P-900": tr.yolda("Panelin içinde bir sorun oldu"),
        "P-901": tr.yolda("Bu ekranda bir sorun oldu"),
      },
      oku: {
        "P-201": "Bu cihazda internet yok. Bağlanınca yeniden deneyin.",
        "P-202": "Panelden yanıt gelmedi. İnternetinizi kontrol edip yeniden deneyin.",
        "P-203": "Panel zamanında yanıt vermedi. Birazdan yeniden deneyin.",
        "P-204": "Panel güncellendi, bu sekme eski. Sayfayı yenileyip yeniden deneyin.",
        "P-900": "İşlem tamamlanamadı: panelin içinde bir sorun oldu. Sayfayı yenileyip yeniden deneyin.",
        "P-901": "İşlem tamamlanamadı: bu ekranda bir sorun oldu. Sayfayı yenileyip yeniden deneyin.",
      },
    },
    /** İndirilen dosyalar (src/server/errors/dosya.ts): "Rapor dosyası hazırlanamadı: işlem çok uzun sürdü. …" */
    dosya: {
      cumle: (dosya: string, neden: string) => `${dosya} hazırlanamadı: ${neden}. Verileriniz duruyor; yeniden deneyin.`,
      ad: { disa: "Dışa aktarım dosyası", rapor: "Rapor dosyası", paket: "Muhasebe paketi", aylik: "Aylık muhasebe dosyası" },
      neden: {
        kota: "panel veritabanına ulaşamıyor (aylık kullanım hakkı doldu)",
        kimlik: "panel veritabanına ulaşamıyor (giriş bilgisi kabul edilmedi)",
        adres: "panel veritabanına ulaşamıyor (adresinde yanıt veren yok)",
        sertifika: "panel veritabanına ulaşamıyor (güvenli bağlantı kurulamadı)",
        ayar: "panel veritabanına ulaşamıyor (adresi tanımlı değil)",
        dolu: "panelin veritabanı şu an çok yoğun",
        yanit_yok: "veritabanı yanıt vermedi",
        baska: "veritabanı bağlantıyı kabul etmedi",
        yer: "panelin veritabanında yer kalmadı",
        sure: "işlem çok uzun sürdü",
        surum: "veritabanı henüz yeni sürüme geçmedi",
        taninmayan: "panelin içinde bir sorun oldu",
      },
    },
    /** Hata ekranının öteki nedenleri; tanınmayanın metni kit-metin.ts › hata, kapalı veritabanınınki orada › kapali */
    ekran: {
      eskiSekme: { baslik: "Panel güncellendi", metin: "Bu sekme eski sürümde kaldı. Sayfayı yenileyin." },
      eskiOlabilir: { baslik: "Ekranın bir parçası yüklenemedi", metin: "Panel güncellenmiş ya da bağlantı kesilmiş olabilir. Sayfayı yenileyin." },
      internetYok: { baslik: "Bu cihazda internet yok", metin: "Bu ekran internet olmadan açılmıyor. Bağlanınca yeniden deneyin." },
      yanitYok: { baslik: "Panelden yanıt gelmedi", metin: "Kayıtlı verileriniz duruyor. İnternetinizi kontrol edip yeniden deneyin." },
      sureDoldu: { baslik: "Panel zamanında yanıt vermedi", metin: "Kayıtlı verileriniz duruyor. Birazdan yeniden deneyin." },
    },
    /** Kopyala düğmesi ve kod satırı */
    kopya: {
      kopyala: "Kopyala",
      kopyalandi: "Kopyalandı",
      kutu: "Kopyalanamadı: aşağıdaki metni seçip kendiniz kopyalayın.",
      kutuAdi: "Gönderilecek uyarı metni",
      kodSatiri: (yazi: string) => `Kod ${yazi}`,
      kayit: (no: string) => `kayıt ${no}`,
    },
  },
  en: {
    kod: {
      "P-101": {
        baslik: "The panel can’t reach its database: monthly quota used up",
        neden: "The database service’s monthly allowance has run out; until it renews, the panel can’t read or save records.",
        yap: "The panel’s owner can upgrade the plan, or wait for the new period; earlier records are safe.",
      },
      "P-102": {
        baslik: "The panel’s database is very busy right now",
        neden: "There are too many connections at the same time; the database isn’t accepting a new one.",
        yap: "Wait a minute or two and reload the page; if it happens often, tell the panel’s owner.",
      },
      "P-103": {
        baslik: "The panel can’t reach its database: sign-in refused",
        neden: "The database doesn’t accept the panel’s user name, password or database name.",
        yap: "Tell the panel’s owner; the panel’s database setting needs fixing.",
      },
      "P-104": {
        baslik: "The panel can’t reach its database: nothing answers there",
        neden: "The saved address of the database wasn’t found, or no server is running at it.",
        yap: "Wait a few minutes; if it doesn’t open, tell the panel’s owner.",
      },
      "P-105": {
        baslik: "The panel can’t reach its database: no secure connection",
        neden: "The database’s certificate couldn’t be verified; the panel won’t use an insecure connection.",
        yap: "Tell the panel’s owner; the connection setting or the certificate needs fixing.",
      },
      "P-106": {
        baslik: "The panel can’t reach its database: no address set",
        neden: "The address of the database is missing from the panel’s settings or can’t be read.",
        yap: "Tell the panel’s owner; the panel’s installation settings need completing.",
      },
      "P-107": {
        baslik: "The panel’s database didn’t answer in time",
        neden: "The connection was open or about to open but no answer came; the last action may have been done.",
        yap: "Reload the page and check whether it was saved, then try again if it’s missing.",
      },
      "P-108": {
        baslik: "The panel’s database refused the connection",
        neden: "The database is restarting or isn’t taking connections for a while; the last action may have been done.",
        yap: "Reload the page after a few minutes and check whether it was saved.",
      },
      "P-109": {
        baslik: "The panel’s database is full",
        neden: "The database’s disk is full; nothing new can be saved, earlier records can still be read.",
        yap: "Tell the panel’s owner; nothing new can be saved until space is freed.",
      },
      "P-110": {
        baslik: "This took too long and was stopped",
        neden: "The work went over the time it is allowed; part of it may have been done.",
        yap: "Reload and check; try again with a smaller part (a shorter period, fewer rows).",
      },
      "P-111": {
        baslik: "The panel’s database isn’t on the new version yet",
        neden: "The panel was updated but the tables in the database are still on the old version.",
        yap: "Try again in a few minutes; if it continues, tell the panel’s owner.",
      },
      "P-112": {
        baslik: "The panel is moving to its new server",
        neden: "Until the move is finished records can only be read: screens open, but nothing new can be saved.",
        yap: "Reload the page in a few minutes and try again; if it takes more than an hour, tell the panel’s owner.",
      },
      "P-201": {
        baslik: "This device is offline",
        neden: "The request never left the device; nothing changed in the panel.",
        yap: "Reconnect the device and do the same thing again.",
      },
      "P-202": {
        baslik: "No answer from the panel",
        neden: "The request got stuck or its answer was lost; the panel may have done the work.",
        yap: "Before entering it again, reload the page and check whether it was saved.",
      },
      "P-203": {
        baslik: "The panel didn’t answer in time",
        neden: "Time ran out before the panel could answer; the work may have been done.",
        yap: "Reload and check, then try again; if it stays slow, tell the panel’s owner.",
      },
      "P-204": {
        baslik: "This tab is on an old version of the panel",
        neden: "The panel was updated; this tab was opened before the update.",
        yap: "Reload the page, then do the same thing again.",
      },
      "P-301": {
        baslik: "A record with the same name, number or day already exists",
        neden: "The panel doesn’t allow the same name, number, day or photo in two records.",
        yap: "Find and edit the existing record, or use another name or photo.",
      },
      "P-302": {
        baslik: "The record can’t be deleted because it is used elsewhere",
        neden: "Other records depend on the one you want to delete.",
        yap: "Change the records that use it first, or make it inactive instead of deleting it.",
      },
      "P-303": {
        baslik: "Something you selected has been deleted since",
        neden: "The product, supplier or person selected on the form was deleted on another screen.",
        yap: "Reload the page and select again.",
      },
      "P-304": {
        baslik: "Something else was changing the same record",
        neden: "Two actions tried to write to the same record at once, and the panel turned one down.",
        yap: "Try again after a few seconds.",
      },
      "P-401": {
        baslik: "The file couldn’t be prepared",
        neden: "The panel or its database stopped while preparing the download; the sentence says why.",
        yap: "Try again; if it happens again, choose a shorter period and send the code to the developer.",
      },
      "P-900": {
        baslik: "Something the panel doesn’t recognise failed",
        neden: "The panel doesn’t know the cause; look the record number up in Settings › Error log for the details.",
        yap: "Reload and check whether it was saved; if it happens again, tap Copy and send it to the developer.",
      },
      "P-901": {
        baslik: "Something unrecognised failed while drawing the screen",
        neden: "The error happened on this device’s screen, not on the panel’s server.",
        yap: "Reload the page; if it happens again, tap Copy and send it to the developer.",
      },
    },
    cumle: {
      kapaliKesin: {
        kota: en.kesin("monthly quota used up"),
        kimlik: en.kesin("sign-in details refused"),
        adres: en.kesin("nothing answers at its address"),
        sertifika: en.kesin("no secure connection"),
        ayar: en.kesin("no address set"),
      },
      kapaliBelki: {
        kota: en.belki("monthly quota used up"),
        kimlik: en.belki("sign-in details refused"),
        adres: en.belki("nothing answers at its address"),
        sertifika: en.belki("no secure connection"),
        ayar: en.belki("no address set"),
        dolu: en.yenile("The panel’s database is very busy right now"),
        yanit_yok: en.yenile("The database didn’t answer"),
        baska: en.yenile("The database refused the connection"),
      },
      kapaliGonder: {
        kota: en.gonder("monthly quota used up"),
        kimlik: en.gonder("sign-in details refused"),
        adres: en.gonder("nothing answers at its address"),
        sertifika: en.gonder("no secure connection"),
        ayar: en.gonder("no address set"),
        dolu: en.yolda("The panel’s database is very busy right now"),
        yanit_yok: en.yolda("The database didn’t answer"),
        baska: en.yolda("The database refused the connection"),
      },
      kapaliOku: {
        kota: en.oku("monthly quota used up"),
        kimlik: en.oku("sign-in details refused"),
        adres: en.oku("nothing answers at its address"),
        sertifika: en.oku("no secure connection"),
        ayar: en.oku("no address set"),
        dolu: "The panel’s database is very busy right now. Try again shortly.",
        yanit_yok: "The database didn’t answer. Try again shortly.",
        baska: "The database refused the connection. Try again shortly.",
      },
      yerYok: "The panel’s database is full: nothing new can be saved, existing records are safe. Tell the panel’s owner.",
      uzunSurdu: "This took too long and was stopped. Reload and check; try again with a smaller part.",
      eskiVeritabani: "The panel was updated but its database isn’t yet. Try in a few minutes; if it continues, tell the owner.",
      tasiniyor: tasiniyorMetin.en.ileti,
      tasiniyorBelki: en.bolum("The panel is moving to its new server right now"),
      ayniKayit: "Not saved: a record with the same name, number, day or photo already exists.",
      ayniKayitBelki: en.bolum("A record with the same name, number, day or photo already exists"),
      kullaniliyor: "This record can’t be deleted because it is used elsewhere",
      kullaniliyorBelki: en.bolum("One of the records couldn’t be deleted because it is used elsewhere"),
      secilenSilinmis: "Not saved: something you selected has been deleted since. Reload the page.",
      secilenSilinmisBelki: en.bolum("Something you selected has been deleted since"),
      cakisti: "Someone else was changing the same record; nothing was saved. Try again.",
      cakistiBelki: en.bolum("Someone else was changing the same record"),
      taninmayan: "Couldn’t finish: something failed inside the panel. Reload and check whether it was saved.",
      kayit: {
        "P-201": "Not saved: this device is offline. Try again when you’re connected.",
        "P-202": "No answer from the panel; it may have been saved. Reload and check before trying again.",
        "P-203": "The panel didn’t answer in time; it may have been saved. Reload and check before trying again.",
        "P-204": "Not saved: the panel was updated and this tab is old. Reload and try again.",
        "P-901": "Couldn’t finish: something failed on this screen. Reload and check whether it was saved.",
      },
      gonder: {
        "P-201": "Not sent: this device is offline. Try again when you’re connected.",
        "P-202": en.yolda("No answer from the panel"),
        "P-203": en.yolda("The panel didn’t answer in time"),
        "P-204": "Not sent: the panel was updated and this tab is old. Reload and try again.",
        "P-900": en.yolda("Something failed inside the panel"),
        "P-901": en.yolda("Something failed on this screen"),
      },
      oku: {
        "P-201": "This device is offline. Try again when you’re connected.",
        "P-202": "No answer from the panel. Check your internet and try again.",
        "P-203": "The panel didn’t answer in time. Try again shortly.",
        "P-204": "The panel was updated and this tab is old. Reload and try again.",
        "P-900": "Couldn’t finish: something failed inside the panel. Reload and try again.",
        "P-901": "Couldn’t finish: something failed on this screen. Reload and try again.",
      },
    },
    dosya: {
      cumle: (dosya, neden) => `Couldn’t prepare ${dosya}: ${neden}. Your data is safe; try again.`,
      ad: { disa: "the export file", rapor: "the report file", paket: "the accounting package", aylik: "the monthly accounting file" },
      neden: {
        kota: "the panel can’t reach its database (monthly quota used up)",
        kimlik: "the panel can’t reach its database (sign-in details refused)",
        adres: "the panel can’t reach its database (nothing answers at its address)",
        sertifika: "the panel can’t reach its database (no secure connection)",
        ayar: "the panel can’t reach its database (no address set)",
        dolu: "the panel’s database is very busy right now",
        yanit_yok: "the database didn’t answer",
        baska: "the database refused the connection",
        yer: "the panel’s database is full",
        sure: "it took too long",
        surum: "the database isn’t on the new version yet",
        taninmayan: "something failed inside the panel",
      },
    },
    ekran: {
      eskiSekme: { baslik: "The panel was updated", metin: "This tab is on the old version. Reload the page." },
      eskiOlabilir: { baslik: "Part of this screen couldn’t load", metin: "The panel may have been updated or the connection dropped. Reload the page." },
      internetYok: { baslik: "This device is offline", metin: "This screen needs the internet. Try again when you’re connected." },
      yanitYok: { baslik: "No answer from the panel", metin: "Your saved data is safe. Check your internet and try again." },
      sureDoldu: { baslik: "The panel didn’t answer in time", metin: "Your saved data is safe. Try again shortly." },
    },
    kopya: {
      kopyala: "Copy",
      kopyalandi: "Copied",
      kutu: "Couldn’t copy: select the text below and copy it yourself.",
      kutuAdi: "Alert text to send",
      kodSatiri: (yazi) => `Code ${yazi}`,
      kayit: (no) => `record ${no}`,
    },
  },
});

export type UyariCumleleri = (typeof uyariMetin)["tr"]["cumle"];
