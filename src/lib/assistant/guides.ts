/*
 * Asistanın YAPMADIĞI işlerin rehberi (saf; docs/ASISTAN-ISLEMLER.md › Rehber konuları ve Hariç;
 * tests/asistan-islemleri.test.ts). Riskli, silmeli, toplu, şifre onayı isteyen ya da asistanın hiç önermediği
 * (hariç) işlerde asistan işi kendisi yapmaya çalışmaz: "şu ekrana gidin, şunu yapın" der, ekranın bağlantısını ve kısa
 * adımları verir. Bu liste `islem_rehberi` aracının tek kaynağıdır. Her girdi yapılandırılmıştır: konu, neden asistanın
 * yapmadığı, panel yolu (gerçek bir ekran; testte src/app/panel altındaki sayfayla ve # bölümünün kaynaktaki kimliğiyle
 * karşılaştırılır) ve adım adım yönerge. `actions` geliştiricinin izidir (hangi eylemler); asistana gitmez.
 */

import { foldName } from "@/lib/mcp/answers/common";
import { modposForText } from "@/lib/modpos/kapsam";

/** `rehber`: riskli iş, asistan yol gösterir; `haric`: asistanın hiç önermediği iş (istenirse yalnız ekran ve adımlar) */
export type GuideKind = "rehber" | "haric";

export interface OpGuide {
  /** Kısa kimlik (test ve belge için) */
  id: string;
  kind: GuideKind;
  /** Konu (kısa) */
  topic: string;
  /** Aranan sözcükler */
  keywords: readonly string[];
  /** Neden asistan yapmıyor */
  why: string;
  /** Panel yolu (bağlantı; /panel ile başlar, # bölümü olabilir) */
  path: string;
  /** Adım adım yönerge (kısa, ekrandaki adlarla) */
  steps: readonly string[];
  /** Şifre onayı ister (asistan sohbette parola istemez) */
  password?: true;
  /** Asistanın bunun yerine yapabildiği güvenli yol (varsa) */
  instead?: string;
  /** Kapsanan eylemler (geliştirici izi; asistana gitmez) */
  actions?: readonly string[];
  /**
   * Yalnız ModPOS'lu şube varken (firma geneli kural, src/lib/modpos/kapsam.ts): hiçbir açık şubenin kasası ModPOS
   * değilse rehber hiç bulunmaz, varsa konunun sonunda hangi şube için olduğu yazar (`guidesFor`)
   */
  kasa?: "modpos";
}

export const OP_GUIDES: readonly OpGuide[] = [
  // ---------------------------------------------------------------- Silme, geri al, toplu (§3.2)
  {
    id: "silme",
    kind: "rehber",
    topic: "Silme (fatura, gider, kasadan çıkan, kayıt, hatırlatıcı, ürün, hammadde, tedarikçi…)",
    keywords: ["sil", "silme", "kaldır", "kaldir", "temizle", "yok et"],
    why: "Sahibin kuralı: silme hiçbir durumda asistanla yapılmaz.",
    path: "/panel",
    steps: [
      "Kaydın ekranını açın (fatura: Faturalar, gider: Aylık harcamalar, kasadan çıkan: Kasa, ürün: Ürünler…).",
      "Satırdaki ⋯ ya da Düzenle › Sil'e basın ve onaylayın.",
      "Yanlışlıkla sildiyseniz bildirimdeki Geri al'a 15 dakika içinde basın.",
      "Silmek yerine pasif yapmak ya da bitiş ayı vermek çoğu zaman daha güvenlidir (sabit gider, maaş, ürün).",
    ],
    actions: ["deleteInvoice", "deleteExpenseEntry", "deleteCashOut", "deleteCashReport", "deleteSupplierEntry", "deleteIngredient", "deleteProduct", "deleteReminder", "deleteUserReminder", "deleteWasteEntry"],
  },
  {
    id: "geri-al-jetonu",
    kind: "rehber",
    topic: "Silinen ya da değiştirilen kaydı geri almak (bildirimdeki Geri al)",
    keywords: ["geri al", "geri getir", "silineni geri", "yanlışlıkla sildim", "undo"],
    why: "Geri alma bilgisi tarayıcıdaki bildirimde durur, 15 dakika geçerlidir; asistanın elinde olmaz.",
    path: "/panel/hatirlaticilar#son-odenenler",
    steps: [
      "Silme ya da değişiklikten sonra ekranın altında çıkan bildirimdeki Geri al'a 15 dakika içinde basın.",
      "Ödendi işaretini geri almak için Ödemeler › Son ödenenler › kalem › Geri al (30 gün).",
      "Süre geçtiyse kaydı ilgili ekranda yeniden girin.",
    ],
    actions: ["restoreSupplierEntry", "restoreCashOut", "undoCashOutConversion", "restoreExpenseEntry", "restoreInvoice", "restoreSupplier", "unignoreParasutBill", "undoRecentPaid"],
  },
  {
    id: "toplu-fiyat",
    kind: "rehber",
    topic: "Toplu fiyat değişikliği ve geri alması",
    keywords: ["toplu", "hepsi", "bütün ürünler", "tüm ürünler", "zam yap", "yüzde", "fiyatları artır"],
    why: "Toplu işlem asistanla yapılmaz; müşteriye görünen bütün fiyatları birden değiştirir.",
    path: "/panel/urunler/fiyatlar",
    steps: [
      "Ürünler › Fiyatlar'ı açın, ürünleri kategoriye ya da ada göre süzün.",
      "% ya da ₺ olarak artışı ve yuvarlamayı seçin.",
      "Önizleme'de yeni fiyatları kontrol edin, Uygula'ya basın.",
      "Geri almak için Fiyat geçmişi › toplu değişiklik › Geri al.",
    ],
    instead: "Tek ürünün tek boyunun fiyatını asistan onay kartıyla değiştirebilir (urun_fiyati_degistir).",
    actions: ["applyBulkPrices", "undoPriceBatch"],
  },
  {
    id: "sube-fiyati",
    kind: "rehber",
    topic: "Bir şubenin kendi fiyatı (şube fiyatı)",
    keywords: ["şube fiyatı", "sube fiyati", "marina fiyatı", "marina'da fiyat", "şubeye özel fiyat", "taban fiyata dön", "geçerlilik"],
    why: "Şube fiyatı sitede geçerlilik anıyla yazılır, silinmez; yanlış an ya da şube müşteriye görünen fiyatı değiştirir. Asistanın fiyat kartı yalnız tabanı değiştirir.",
    path: "/panel/urunler/fiyatlar",
    steps: [
      "Ürünler › Fiyatlar'ı açın, Şube fiyatı sekmesine geçin; sol menüde seçili şube açılır (Tuzla dahil).",
      "Kalemin satırında Değiştir'e basın; M ve L'yi yazın (ya da Taban fiyata dön'ü seçin).",
      "Geçerlilik'te Hemen (varsayılan), Yarın 05:00 ya da Başka an'ı seçin ve kaydedin.",
      "Anı gelmemiş değişikliği aynı sekmede İptal ile geri alın.",
    ],
    instead: "Tabanı (Tuzla ve kendi fiyatı olmayan şubeler) asistan onay kartıyla değiştirebilir; kart kendi fiyatı olan şubeyi ayrıca gösterir.",
    actions: ["setBranchPrice", "cancelBranchPriceRow", "applyBranchPrices"],
  },
  {
    id: "odenmedi",
    kind: "rehber",
    topic: "Faturayı ödenmedi yapmak (ödeme geri alma)",
    keywords: ["ödenmedi", "odenmedi", "ödemeyi geri al", "yanlışlıkla ödendi", "ödenmemiş yap"],
    why: "Ödeme dağıtımlarını siler; geri alma yolu Son ödenenler'dir.",
    path: "/panel/hatirlaticilar#son-odenenler",
    steps: ["Ödemeler › Son ödenenler bölümünü açın.", "Kalemi bulun › Geri al'a basın (30 gün içinde)."],
    actions: ["setInvoicePayment(unpaid)", "undoRecentPaid"],
  },
  {
    id: "coklu-donem",
    kind: "rehber",
    topic: "Birden çok dönemi birden ödendi yapmak",
    keywords: ["dönemleri", "hepsini ödendi", "şu tarihe kadar", "geçmiş aylar ödendi"],
    why: "Çok dönem kapatmak toplu işlem sayılır.",
    path: "/panel/hatirlaticilar",
    steps: ["Ödemeler › hatırlatıcının satırı › Ödendi.", "Pencerede “şu tarihe kadar hepsi” seçeneğini ve günü seçin › Kaydet."],
    instead: "Yalnız bu dönemi asistan onay kartıyla ödendi yapabilir (hatirlatici_odendi).",
    actions: ["markReminderDone(through)"],
  },
  {
    id: "hatirlatici-yeniden-ac",
    kind: "rehber",
    topic: "Kapalı tek seferlik hatırlatıcıyı yeniden açmak",
    keywords: ["hatırlatıcıyı aç", "hatırlatıcıyı yeniden aç", "kapalı hatırlatıcı", "ödemeyi yeniden aç"],
    why: "Ödendi kaydını kalıcı siler.",
    path: "/panel/hatirlaticilar",
    steps: ["Ödemeler › kapalı hatırlatıcılar listesini açın.", "Satır › Aç'a basın; ödendi kaydının silineceğini kontrol edin."],
    instead: "Açık bir hatırlatıcıyı asistan onay kartıyla düzenleyebilir (hatirlatici_duzenle), erteleyebilir ya da kapatabilir (hatirlatici_islemi).",
    actions: ["setReminderActive(true)"],
  },
  {
    id: "baskasina-hatirlatici",
    kind: "rehber",
    topic: "Hatırlatıcıyı başka bir kişiye atamak",
    keywords: ["başkasına hatırlatıcı", "kişiye ata", "personele hatırlat", "kime"],
    why: "Kayıt o kişinin olur; atayan onu sonradan göremez ve silemez.",
    path: "/panel/hatirlaticilarim",
    steps: ["Hatırlatıcılarım › Ekle.", "“Kime” alanından kişiyi seçin, başlığı ve günü yazın › Kaydet."],
    instead: "Kullanıcının kendi hatırlatıcısını asistan onay kartıyla kurabilir, erteleyebilir ya da tamamlayabilir (hatirlaticim_islemi).",
    actions: ["saveUserReminder(forUserId)"],
  },
  // ---------------------------------------------------------------- Ödeme, tedarikçi, fatura
  {
    id: "cari-kasa-dagitim",
    kind: "rehber",
    topic: "Kasadan tedarikçi ödemesi, elle dağıtım, ödeme ya da borç düzeltme, borçlara sayma",
    keywords: ["kasadan ödeme", "dağıtım", "borçlara say", "neye sayıldı", "ödeme düzelt", "borç ekle", "borç düzelt", "faturası geldi", "bağı kaldır", "ödemeye çevir"],
    why: "Kasa raporuna Teslim satırı açar; kalem seçimi görsel bir karar; geçmiş ay onayı isteyebilir.",
    path: "/panel/tedarikciler",
    steps: [
      "Tedarikçiler › tedarikçiyi açın.",
      "Ödeme ekle (ya da Borç ekle) › Kasadan seçeneğini, kalemleri ve ayı pencerede seçin.",
      "Dağıtım için “Borçlara say” / “Neye sayıldı”, fatura bağı için “Faturası geldi” / “Bağı kaldır” düğmeleri.",
      "Pencerede kalemleri kontrol edip Kaydet'e basın.",
    ],
    instead: "Kasadan olmayan tek bir ödemeyi (tedarikci_odemesi_ekle), bu ayın faturasız tek alımını (tedarikci_borcu_ekle) ve hesaptaki alımın ödendisini (faturasiz_alim_odendi) asistan onay kartıyla hazırlayabilir.",
    actions: ["saveSupplierPayment(kasa)", "applySupplierCredit", "setPaymentAllocation", "removeAllocations", "fixAllocatedDrift", "linkDebtsToInvoice", "unlinkDebts", "convertCashOutToPayment"],
  },
  {
    id: "tedarikci-karti",
    kind: "rehber",
    topic: "Tedarikçi kartı (IBAN, unvan, diğer adlar) ve geçmiş faturaları alma",
    keywords: ["iban", "unvan", "tedarikçi kartı", "vergi no", "geçmiş faturalar", "diğer ad"],
    why: "IBAN değişikliği dolandırıcılık yoludur; ad değişikliği faturaları taşır; geçmişi almak toplu işlemdir.",
    path: "/panel/tedarikciler",
    steps: ["Tedarikçiler › tedarikçi › Kart.", "Alanı değiştirin › Kaydet.", "IBAN'ı tedarikçiyi telefonla arayarak doğrulayın."],
    actions: ["saveSupplier", "importSupplierHistory"],
  },
  {
    id: "fatura",
    kind: "rehber",
    topic: "Fatura ekleme ya da düzenleme",
    keywords: ["fatura ekle", "fatura düzenle", "fatura tutarı", "fatura gir", "kdv oranı"],
    why: "Borç, KDV, cari dağıtım ve aynı numara denetimi; Paraşüt'ten gelen faturanın kilitli alanları.",
    path: "/panel/faturalar",
    steps: ["Faturalar › Fatura ekle (ya da satır › Düzenle).", "Tedarikçi, tarih, tutar ve KDV'yi girin › Kaydet."],
    instead: "Tek faturayı ödendi işaretlemeyi (fatura_odendi), vadesini, kategorisini, şubesini ve kontrol edildi işaretini (fatura_islemi) asistan onay kartıyla hazırlayabilir.",
    actions: ["saveInvoice"],
  },
  // ---------------------------------------------------------------- Kasa
  {
    id: "kasa-gecmis-gun",
    kind: "rehber",
    topic: "Geçmiş güne ya da raporu girilmiş güne kasadan çıkan; kasadan çıkan düzeltme",
    keywords: ["dünkü kasa", "geçmiş gün", "kasadan çıkan düzelt", "kasa satırı", "dünkü harcama"],
    why: "Kapanmış günün raporunu ve devir zincirini değiştirir.",
    path: "/panel/kasa",
    steps: ["Kasa › günü seçin.", "Kasadan çıkanlar › satır › Düzenle (ya da Ekle).", "Raporun farkını ve devri yeniden kontrol edin."],
    instead: "Bugünün kasasına, raporu henüz girilmemişse yeni satırı asistan onay kartıyla hazırlayabilir (kasadan_cikan_ekle).",
    actions: ["saveCashOut(id≠null)", "saveCashOut(geçmiş gün)"],
  },
  {
    id: "kasa-raporu",
    kind: "rehber",
    topic: "Kasa raporu gönderme ya da düzeltme, ÖKC, kasa ve fotoğraf onayları, fiş ekleme",
    keywords: ["kasa raporu", "rapor gönder", "kasa farkı düzelt", "fiş fotoğrafı", "z fotoğrafı", "kasa onayı", "fiş ekle"],
    why: "Sayım ve fotoğraf gerekir, e-posta gider, devir zinciri bozulabilir, kanıt kaldırılabilir.",
    path: "/panel/kasa",
    steps: [
      "Kasa › günü seçin › formu doldurun (sayılan nakit, Banka POS, kasadan çıkanlar).",
      "Fotoğrafı ekleyin › Gönder.",
      "Personelin istekleri için Onaylar › Kasa: kartta farkı ve fotoğrafı kontrol edip Onayla / Reddet.",
    ],
    instead: "Gün sonu rakamlarını (Z, kasa farkı, ödeme türleri) asistan gun_sonu ve kasa_raporlari ile gösterebilir.",
    actions: ["submitCashReport", "reviewCashRequest", "reviewCashOutRequest", "reviewPhotoRemoval", "attachCashOutReceipt"],
  },
  {
    id: "kapali-gun",
    kind: "rehber",
    topic: "Kapalı gün işaretlemek",
    keywords: ["kapalı gün", "kafe kapalıydı", "tatil", "açmadık", "ileri tarihli kapalı gün", "bayram", "tadilat"],
    why: "Açık gün sayısını ve ortalamaları değiştirir; personel isteklerini onaylar ya da geri alır.",
    path: "/panel/kasa",
    steps: [
      "Geçmiş gün: Kasa › raporsuz günü açın, “Kafe kapalıydı”ya basın, kısa not yazın › Kaydet.",
      "İleri tarih: Kasa raporu › günden güne › İleri tarihli kapalı günler › Kapalı gün ekle (yarından itibaren, en çok 14 gün).",
    ],
    actions: ["saveSpecialDay(kapali)", "saveClosedDayAhead", "deleteClosedDayAhead", "markClosedDay", "reviewClosedDay"],
  },
  // ---------------------------------------------------------------- Menü, satış, reçete
  {
    id: "recete",
    kind: "rehber",
    topic: "Reçeteyi doğrudan değiştirmek",
    keywords: ["reçete", "recete", "gramaj", "reçeteyi değiştir"],
    why: "Bütün reçete satırlarını yeniden yazar, siteye yazar, çakışmada seçim ister.",
    path: "/panel/urunler",
    steps: ["Ürünler › ürünü açın › Reçete.", "Satırın miktarını değiştirin › Kaydet; çakışma çıkarsa hangisinin kalacağını seçin."],
    actions: ["saveRecipe"],
    instead: "Tek satırlık değişikliği (bir hammaddenin miktarı ya da yeni hammadde satırı) asistan öneri kartıyla açabilir (recete_degisikligi_oner); reçete hemen değişmez, öneri Onaylar'a düşer.",
  },
  {
    id: "site-bagla",
    kind: "rehber",
    topic: "Ürünü siteye bağlamak, siteden ürün açmak, yeni ürünü sitede de açmak, site menüsünü eşitlemek",
    keywords: ["siteye bağla", "site menüsü", "siteyle eşitle", "site bağlantısı", "siteden ürün", "sitede de satılsın", "kasaya yansımadı"],
    why: "Panel fiyatının üzerine sitenin fiyatı yazılır; bağlantı Tükendi'yi ve AsilPOS eşleşmesini değiştirir. Sitede açılan ürün uygulamaya, webe ve kasalara gider.",
    path: "/panel/urunler/site",
    steps: [
      "Ürünler › Site menüsü'nü açın.",
      "Bağla › kalemi ve boyu seçin › fiyat farkını kontrol edin.",
      "Toplu eşitleme için Siteyle eşitle / Öneriler.",
      "Yeni ürünü kasaya da göndermek için Ürünler › Yeni ürün'de “Sitede de satılsın”ı açık bırakın.",
    ],
    actions: ["linkProductToSite", "createProductsFromSite", "createProductOnSite", "syncSiteMenuNow", "linkSuggestedProducts", "unlinkProductFromSite", "testSiteLinks"],
  },
  {
    id: "kasa-menusu",
    kind: "rehber",
    topic: "Bir şubenin kasadaki menüsünü görmek, fiyat değiştirmek, ürünü menüden kaldırmak ya da geri koymak",
    keywords: ["kasadaki menü", "şubenin menüsü", "tuzla menüsü", "marina menüsü", "menüden kaldır", "menüye geri koy", "menüde fiyat değiştir", "menü gelmiyor"],
    why: "Şube menüleri sayfası, şubenin kasasında satılan ürünleri gösterir; kasanın listeyi en son ne zaman aldığı da üstte yazar.",
    path: "/panel/menu",
    steps: [
      "Menü › Şube menüleri › üstten şubeyi seçin. Liste kasadaki gibi kategori kategoridir; arama kutusuyla ya da kategori seçerek bulun.",
      "Fiyat: ürünün fiyatına dokunun › M ve L fiyatını yazın › ürün iki şubede satılıyorsa \"Yalnız Tuzla\" ya da \"İki şubede de\" seçin › Kaydet.",
      "Fiyat hemen geçerli olur, kasa gün açıkken birkaç dakika içinde alır. Fiyat yarıdan çok değişiyorsa ekran kaydetmeden önce bir kez daha sorar.",
      "Kaldırma: çöp kutusu › Menüden kaldır. Geri almak için en alttaki \"Menüde olmayanlar\" › Geri koy.",
      "Kasada olup listede olmayan ürün varsa üstteki nottan \"Panele al\" ile açın.",
    ],
    actions: ["setMenuItemPrice"],
  },
  {
    id: "urun-gorseli",
    kind: "rehber",
    topic: "Ürünün kasadaki görselini (fotoğrafını) vermek ya da kaldırmak",
    keywords: ["ürün görseli", "ürün fotoğrafı", "kasadaki görsel", "görsel ekle", "fotoğraf ekle", "kasada fotoğraf"],
    why: "Görsel kasalardaki ürün kartında görünür; yalnız laffogato.net'teki bir görselin adresi verilir ve adres açılıp denetlenir.",
    path: "/panel/urunler",
    steps: [
      "Ürünler › ürünü açın › Menüde kartı › Kasadaki görsel.",
      "Görsel ver / Değiştir › laffogato.net'teki görselin adresini yapıştırın › Kaydet. Kaldır: elle verilen görsel kalkar, siteye bağlı üründe sitedeki fotoğraf döner.",
    ],
    actions: ["setProductImage"],
  },
  {
    id: "satis-eslestir",
    kind: "rehber",
    topic: "Satış satırını ya da AsilPOS adını ürünle eşleştirmek",
    keywords: ["eşleştir", "eşleşmeyen", "satış satırı", "asilpos adı", "pos adı", "ürüne bağla"],
    why: "Bütün aylardaki aynı adlı satırlara uygulanır; bağlanan satırlar geri dönmez.",
    path: "/panel/satislar",
    steps: [
      "Satışlar › ayı seçin.",
      "Satış satırları (ya da AsilPOS ay toplamı › eşleşmeyen ad) › satırın ürün seçicisinden ürünü ya da HİZMET'i seçin. i düğmesi ne işe yaradığını anlatır.",
      "Menüde yoksa aynı pencereden “Yeni ürün aç” (reçetesiz açılır), siteli şubede “Panelde ürün aç (siteden)” seçin.",
      "Menüden kalkmış ürün için “Eski ürün: tahmini maliyetle bırak” seçin. “Eşleşmeyi kaldır” geri alır.",
      "Ret metni çıkarsa ürünü Site menüsü'nden düzeltin.",
    ],
    instead: "Eşleşmeyen AsilPOS adlarını asistan asilpos_durumu ile listeleyebilir.",
    actions: ["setLineMatch", "matchAsilposName", "applyLineMatches", "applyAsilposMatches", "setLegacyMatch", "createProductForSalesLine", "openSiteProductForSalesLine"],
  },
  {
    id: "ciro-satis",
    kind: "rehber",
    topic: "Ayın cirosu, açık gün, elle satış satırı",
    keywords: ["ciroyu değiştir", "ay bilgileri", "açık gün sayısı", "elle satır"],
    why: "Ciroyu ve kârı doğrudan değiştirir; şube çerezden gelir; toplu ya da silmeli işler.",
    path: "/panel/satislar",
    steps: ["Satışlar › ayı ve şubeyi seçin.", "Ay bilgileri / Satır ekle › Kaydet. (Eski kasa ürün listesi artık yüklenmez; yüklenmiş aylar salt okunur durur.)"],
    actions: ["setMonthField", "saveMonthInfo", "saveLine"],
  },
  {
    id: "onay-kararlari",
    kind: "rehber",
    topic: "Personelin isteklerine karar (reçete önerisi, yeni ürün, zayi, kasa düzeltme, karaoke)",
    keywords: ["onayla", "reddet", "istek", "öneri", "onaylar", "personelin isteği"],
    why: "Başkasının isteğine verilen kararın karşı eylemi yok; görsel karşılaştırma gerekir.",
    path: "/panel/onaylar",
    steps: ["Onaylar › istek kartını açın.", "Farkı, maliyeti ya da fotoğrafı kontrol edin.", "Onayla ya da Reddet (gerekirse not yazın)."],
    instead: "Bekleyen istekleri asistan bekleyen_isler ile listeleyebilir.",
    actions: ["reviewRecipeChange", "approveNewProduct", "reviewWasteRequest", "reviewCashRequest"],
  },
  {
    id: "kontrol-maddesi-kaldir",
    kind: "rehber",
    topic: "Kontrol listesinden madde kaldırmak",
    keywords: ["maddeyi kaldır", "kontrol maddesi", "listeden çıkar"],
    why: "Ekranda adı “Kaldır”; silme gibi algılanır.",
    path: "/panel/kontrol/duzenle",
    steps: ["Kontrol listeleri › Düzenle › listeyi açın.", "Madde › Kaldır."],
    instead: "Madde eklemeyi, düzeltmeyi, sırasını değiştirmeyi ve kaldırılmış maddeyi geri eklemeyi asistan onay kartıyla yapabilir (kontrol_listesi_islemi).",
    actions: ["setChecklistItemActive(false)"],
  },
  // ---------------------------------------------------------------- Hammadde, Paraşüt, stok
  {
    id: "alinan-miktar",
    kind: "rehber",
    topic: "Alınan miktarı elle yazmak (Tutarlılık)",
    keywords: ["alınan miktar", "tutarlılık", "sapma"],
    why: "Satır elle yazılınca Paraşüt eşitlemesi artık üzerine yazmaz; geri alınamaz.",
    path: "/panel/tutarlilik",
    steps: ["Tutarlılık › ayı seçin.", "Kalemin “Alınan” hücresine miktarı yazın › Kaydet.", "Not: bundan sonra Paraşüt bu satırı güncellemez."],
    instead: "O ay hiç alınmayan malzemeye 'Alım yok (0)' yazmayı asistan onay kartıyla hazırlayabilir (hammadde_islemi).",
    actions: ["setPurchaseQty"],
  },
  {
    id: "hammadde-birimi",
    kind: "rehber",
    topic: "Hammaddenin birimi, sayım birimi ya da fiyat kaynağı",
    keywords: ["birim", "sayım birimi", "fiyat kaynağı", "kg", "lt", "litre", "gram"],
    why: "Stok değerini 1000 kat bozabilir, sayım listesini değiştirir.",
    path: "/panel/hammaddeler",
    steps: ["Hammaddeler › satır › Düzenle.", "Birimi ya da sayım birimini seçin › Kaydet."],
    instead: "Hammaddenin paket fiyatını (hammadde_fiyati_degistir), adını, kategorisini, tedarikçisini, notunu, tahmini işaretini ve aktifliğini (hammadde_islemi) asistan onay kartıyla değiştirebilir; yeni hammaddeyi de açabilir (hammadde_ac).",
    actions: ["saveIngredient"],
  },
  {
    id: "parasut-esitle",
    kind: "rehber",
    topic: "Paraşüt'ü eşitlemek, toplu ürün bağlamak, kategori kuralı, bağlantı silmek",
    keywords: ["paraşüt eşitle", "şimdi eşitle", "kategori kuralı", "önerilenleri bağla", "parasut"],
    why: "Ağır ve geniş etkili, önizlenemez; fiyatları kendiliğinden değiştirebilir.",
    path: "/panel/parasut",
    steps: ["Paraşüt › Şimdi eşitle.", "Kategori kuralları ya da Ürün → hammadde bağlantıları bölümünde değiştirin."],
    instead: "Tek bir Paraşüt ürününü asistan onay kartıyla hammaddeye bağlayabilir (parasut_urun_bagla) ya da hammadde değil diye işaretleyebilir (parasut_hammadde_degil).",
    actions: ["runParasutSync", "readParasutLines", "saveCategoryRule", "saveProductLinks", "deleteProductLink"],
  },
  {
    id: "stok-ekler",
    kind: "rehber",
    topic: "Sayımda “Listede olmayanlar” ve karaoke geçmişini almak",
    keywords: ["listede olmayan", "sayım ekleri", "karaoke geçmişi"],
    why: "Bütün listeyi yazar ve silme içerir; geçmişi almak toplu içe aktarmadır.",
    path: "/panel/sayim",
    steps: ["Sayım › Listede olmayanlar › satırları düzenleyin › Kaydet.", "Karaoke geçmişi için Karaoke › Doluluk."],
    actions: ["saveStockExtras", "importKaraokeHistory"],
  },
  {
    id: "stok-transfer-kip",
    kind: "rehber",
    topic: "Şubeler arası stok transferi ve şubenin stok kipi (faturalı / faturasız)",
    keywords: ["transfer", "şubeler arası", "stok kipi", "faturasız", "faturalı"],
    why: "Transfer iki şubenin stok defterini birden değiştirir (her satır iki kayıt; iptali iki şubedeki satırı birlikte kapatır); kip eksi stok uyarısının dilini ve mal girişi formunun faturalı uyarısını değiştirir.",
    path: "/panel/sayim/mal-girisi",
    steps: ["Mal girişi › tür Transfer › giren şube › malzeme ve miktar › Kaydet.", "Stok kipi için Şubeler › şube › Stok kipi › Faturalı, Faturasız ya da Varsayılan."],
    actions: ["addStockTransfer", "saveStockLedgerKip"],
  },
  {
    id: "ozet-tabani",
    kind: "rehber",
    topic: "Başka para birimli şubenin haftalık özet tabanı",
    keywords: ["haftalık özet tabanı", "özet tabanı", "en küçük tutar", "haftalık özet eşiği"],
    why: "Şubenin haftalık özetine hangi tutarın madde olarak gireceğini değiştirir; tutar şubenin parasıyla yazılır, çevrilmez. Yalnız yönetici, yalnız para birimi Türk lirası olmayan şubede.",
    path: "/panel/subeler",
    steps: ["Şubeler › şube › Haftalık özetin tabanı › tutarlı madde (ve stok farkı) › Kaydet.", "Boş bırakılırsa bugünkü sayılar geçer (100, stok farkında 500)."],
    actions: ["saveOzetTabani"],
  },
  {
    id: "stok-duzeltme-iptal",
    kind: "rehber",
    topic: "Tutarlı mal girişi, stok düzeltmesi ve stok kaydını iptal etmek",
    keywords: ["stok düzeltme", "mal girişi iptal", "stok kaydı iptal", "tutarlı giriş", "birden çok malzeme", "fire düzeltme"],
    why: "Tutar FIFO değerini, düzeltme eldeki miktarı değiştirir; iptal nedenle yapılır ve mühürlü dönemde yapılamaz. Asistan yalnız tek malzemenin tutarsız girişini kartla yazar.",
    path: "/panel/sayim/mal-girisi",
    steps: [
      "Mal girişi › tür Mal girişi ya da Düzeltme › gün › malzemeler, miktar ve (yönetici) tutar › Kaydet.",
      "İptal için Son kayıtlar › kayıt › İptal › nedeni yazın (yalnız yönetici; mühürlü dönemdeki kayıt iptal edilmez).",
    ],
    actions: ["voidStockEntry"],
    instead: "Faturasız gelen tek malzemeyi asistan onay kartıyla yazabilir (mal_girisi_ekle); tutar girilmez, son alış fiyatıyla değerlenir.",
  },
  // ---------------------------------------------------------------- Personel, muhasebe
  {
    id: "personel-kategori",
    kind: "rehber",
    topic: "Personel ve maaş listesi, gider kategorileri, sabit gideri aylığa çevirmek",
    keywords: ["maaş", "personel ekle", "kategori ekle", "sabit gider", "aylığa çevir"],
    why: "Bütün listeyi yazar, silme içerir, geçmiş ayları değiştirir.",
    path: "/panel/personel",
    steps: [
      "Personel › kişi › net maaş › “şu aydan itibaren” › Kaydet.",
      "Kategoriler için Aylık harcamalar › Kategoriler ya da Ayarlar › Ürün kategorileri.",
    ],
    actions: ["saveStaff", "saveExpenseCategory", "saveCategories", "convertFixedToMonthly"],
    instead: "Tek kişinin işe girişini, ücret değişikliğini (bu aydan itibaren ya da yalnız bu ay) ve son çalıştığı ayı asistan onay kartıyla hazırlayabilir (personel_ise_giris, personel_ucret_degistir, personel_bitis_ayi); kategoriler ekrandan. Tek bir sabit gideri açar, bir aydan itibaren değiştirir ya da bitirir (giderler_islemi).",
  },
  {
    id: "sabit-gider-gecmis",
    kind: "rehber",
    topic: "Sabit giderin geçmiş aylardaki tutarı, kiranın resmi tutarı ve ev sahibi türü",
    keywords: ["sabit giderin geçmiş", "bütün aylar", "resmi kira", "ev sahibi türü"],
    why: "Geçmiş ayların kârını ya da kira stopajını değiştirir.",
    path: "/panel/giderler",
    steps: [
      "Sabit giderler › kalemin satırına tıklayın.",
      "Tutarı yazın; Yeni tutar hangi aydan itibaren? sorusunda geçmiş ayı ya da Bütün aylar'ı seçin › Kaydet. Resmi kira ve ev sahibi türü aynı pencerededir.",
      "Yanlış tutar değişikliği: Geçmiş › değişikliğin satırı › Geri al.",
    ],
    actions: ["saveFixedExpense(effectiveFrom geçmiş)"],
    instead: "Bu aydan ya da ileri bir aydan itibaren tutarı, adı, bölümü, notu ve bitiş ayını asistan onay kartıyla yazabilir; yeni sabit gider ve yatırım da açar (giderler_islemi).",
  },
  {
    id: "ay-kaydi-bosalt",
    kind: "rehber",
    topic: "Gelir-gider hücresini, hakedişi, ay notunu ya da nakit bakiyesini boşaltmak",
    keywords: ["hücreyi boşalt", "hakedişi boşalt", "ay notunu sil", "nakit bakiyesini kaldır"],
    why: "Boşaltmak kaydı siler; asistan kayıt silmez.",
    path: "/panel/gelir-gider",
    steps: [
      "Gelir-gider › ay › satırın hücresi › tutarı boş bırakın › Kaydet.",
      "Hakediş için Komisyon ve hakediş › kanal › ay; bakiye için Ödemeler › Nakit planı.",
    ],
    actions: ["setPnlCell(null)", "saveChannelMonth(boş)", "setMonthNote(null)", "saveCashBalance(null)"],
    instead: "Yeni tutarı ya da notu asistan onay kartıyla yazabilir (ay_islemi; bakiye için nakit_plani_islemi).",
  },
  {
    id: "gider-duzelt",
    kind: "rehber",
    topic: "Gider kaydını düzeltmek",
    keywords: ["harcama düzelt", "gider düzelt", "gideri değiştir"],
    why: "Kasaya ya da cari borca bağlı kayıtta tutar başka ekrandan düzeltilir; geçmiş ayı değiştirir.",
    path: "/panel/harcamalar",
    steps: ["Aylık harcamalar › kaydı bulun › Düzenle.", "Tutarı ya da kategoriyi değiştirin › Kaydet."],
    instead: "Yeni gider kaydını asistan onay kartıyla hazırlayabilir (harcama_ekle); sabit gideri de değiştirebilir (giderler_islemi).",
    actions: ["saveExpenseEntry(id≠null)"],
  },
  // ---------------------------------------------------------------- Operasyon
  {
    id: "siparis-masa",
    kind: "rehber",
    topic: "Online sipariş aşaması ve masa çağrısı",
    keywords: ["sipariş aşaması", "siparişi hazır", "masa çağrısı", "gördüm"],
    why: "Müşteriye dönük ve geri alınamaz; yanlış siparişe dokunma riski var.",
    path: "/panel/siparisler",
    steps: ["Siparişler › sipariş kartı › aşama düğmesi.", "Masa çağrıları › Gördüm."],
    actions: ["advanceSiteOrder", "ackTableCall"],
  },
  {
    id: "karaoke",
    kind: "rehber",
    topic: "Karaoke rezervasyonu ve köşk bloğu",
    keywords: ["karaoke", "rezervasyon", "köşk"],
    why: "Halka açık site takvimine yazar, misafirin kişisel verisi, misafire e-posta gider.",
    path: "/panel/karaoke",
    steps: ["Karaoke › Elle ekle.", "Günü, saati ve kişi sayısını girin › Kaydet."],
    instead: "Rezervasyonsuz grubun sayacını asistan onay kartıyla başlatabilir; süren oturumu uzatabilir ya da bitirebilir (karaoke_islemi).",
    actions: ["addDeskKaraoke", "removeDeskKaraoke"],
  },
  {
    id: "karaoke-gelmedi",
    kind: "rehber",
    topic: "Karaoke misafiri gelmedi",
    keywords: ["gelmedi", "karaoke misafiri", "gelmeyen"],
    why: "Misafirin gelmediğini yalnız odanın başındaki bilir; süre 30 dakikadır ve yöneticilere bildirim gider.",
    path: "/panel/karaoke",
    steps: ["Karaoke › süren rezervasyonun kartı › Gelmedi (başlangıçtan sonraki 30 dakikada).", "Geri almak için bugünün listesi › Geri al: personel aynı sürede, yönetici rezervasyonun bitişine kadar."],
    actions: ["markKaraokeNoShow", "undoKaraokeNoShow"],
  },
  {
    id: "sabah-epostasi",
    kind: "rehber",
    topic: "Sabah e-postasını şimdi göndermek",
    keywords: ["sabah e-postası", "şimdi gönder", "özet e-posta"],
    why: "Birden çok alıcıya gider, geri alınamaz.",
    path: "/panel/hatirlaticilar",
    steps: ["Ödemeler › E-posta bildirimleri bölümü.", "Şimdi gönder."],
    actions: ["runDigestNow"],
  },
  {
    id: "cihaz-bildirim",
    kind: "rehber",
    topic: "Bu cihazın bildirim konuları",
    keywords: ["bildirim konuları", "telefon bildirimi", "anlık bildirim"],
    why: "Cihaza özgü; ayar tarayıcının kendisinde durur.",
    path: "/panel/hatirlaticilarim",
    steps: ["Hatırlatıcılarım › cihaz bildirimleri kartı.", "Konuların anahtarlarını açın ya da kapatın."],
    actions: ["setPushTopics"],
  },
  // ---------------------------------------------------------------- Ayarlar, AsilPOS, şube, hesap
  {
    id: "ayarlar",
    kind: "rehber",
    topic: "Ayarlar (oranlar, FIFO başlangıcı, personel bordrosu)",
    keywords: ["ayar", "oran", "fifo", "yemek kartı günlüğü", "bordro", "sgk işveren payı", "hesap dönemi", "asgari ücret desteği"],
    why: "Geçmiş aylar dahil bütün hesapları değiştirir.",
    path: "/panel/ayarlar#oranlar",
    steps: ["Ayarlar › ilgili bölüm (Oranlar, Stok değerleme, Personel bordrosu (#bordro)).", "Alanı değiştirin › Kaydet."],
    actions: ["saveSettings", "saveStockValuationStart", "savePayrollSettings"],
    instead:
      "Ay bazlı tek bir genel ayarı (satış KDV'si, POS komisyonu, kartlı satış oranı, fire payı, yemek kartı, alış KDV'leri) asistan onay kartıyla bir aydan itibaren ya da yalnız o ay için değiştirebilir (aylik_ayar_degistir); kapsam söylenmediyse sorar.",
  },
  {
    id: "fatura-kategorileri",
    kind: "rehber",
    topic: "Fatura kategorisi eklemek, adını ya da sırasını değiştirmek, pasif yapmak",
    keywords: ["fatura kategorisi ekle", "fatura kategorileri", "kategori adını değiştir", "kategoriyi pasif yap", "kafe dışı kategori", "ortak hesabı"],
    why: "Bütün faturaların listesini ve raporların satır adlarını değiştirir; silme içerir.",
    path: "/panel/ayarlar#fatura-kategorileri",
    steps: [
      "Ayarlar › Fatura kategorileri › adı yazın, okla sıralayın ya da anahtarla pasif yapın › Kaydet.",
      "Yeni kategori için Ekle › ad ve yerini (gider, mal alışı, kafe dışı, ortak hesabı) seçin › Kaydet. Yeri sonradan değişmez.",
      "Kullanılan kategori silinmez, pasif yapılır; eski faturalar yerinde kalır.",
    ],
    instead: "Tek faturanın kategorisini asistan onay kartıyla değiştirebilir (fatura_islemi).",
    actions: ["saveInvoiceCategories", "deleteInvoiceCategory"],
  },
  {
    id: "hammadde-kategorileri",
    kind: "rehber",
    topic: "Hammadde kategorisi ya da sayım grubu eklemek, adını ya da sırasını değiştirmek, pasif yapmak",
    keywords: ["hammadde kategorisi ekle", "hammadde kategorileri", "malzeme kategorisi", "sayım grubu ekle", "sayım grupları", "sayım grubunun adını değiştir"],
    why: "Bütün hammaddelerin ve sayım listesinin başlıklarını değiştirir; silme içerir.",
    path: "/panel/ayarlar#hammadde-kategorileri",
    steps: [
      "Ayarlar › Hammadde kategorileri ya da Sayım grupları › adı yazın, okla sıralayın ya da anahtarla pasif yapın › Kaydet.",
      "Yeni satır için Ekle › adı yazın › Kaydet. Yeni kategori hammadde formunda da yazılabilir; listenin sonuna eklenir.",
      "Bir malzemenin kategorisi ve sayım grubu Hammaddeler › malzeme kartında seçilir; kullanılan satır silinmez, pasif yapılır.",
    ],
    actions: ["saveIngredientList", "deleteIngredientListItem"],
  },
  {
    id: "sirket-tipi",
    kind: "rehber",
    topic: "Şirket tipi (şahıs, limited, anonim)",
    keywords: ["şirket tipi", "şahıs şirketi", "limited şirket", "anonim şirket", "kuruluş yılı"],
    why: "Vergi ekranının kâr ve geçici vergi kartlarını değiştirir; asistan vergi rakamı üretmez.",
    path: "/panel/ayarlar#sirket",
    steps: ["Ayarlar › Şirket tipi.", "Tipi seçin; limited ve anonimde ilk kez kuruluş sorusunu ve kuruluş yılını yanıtlayın › Kaydet."],
    actions: ["saveCompanyType"],
  },
  {
    id: "islem-gecmisi",
    kind: "rehber",
    topic: "İşlem geçmişinde eski kayıtları aramak ve CSV indirmek",
    keywords: ["işlem geçmişi", "eski kayıtlar", "kim değiştirdi", "kim sildi", "değişiklik geçmişi", "işlem geçmişi csv"],
    why: "Kişi adları ve e-postalarıyla bütün denetim kaydını tarar; asistan işlem geçmişini okumaz, kişi kayıtlarını sohbete taşımaz.",
    path: "/panel/ayarlar#gecmis",
    steps: [
      "Ayarlar › İşlem geçmişi: son 60 kayıt; arama, tür ve kişi süzgeçleri bunların içinde çalışır.",
      "Daha eskisi için Daha eski kayıtlar › aralığı seçin (bu hafta, bu ay, geçen ay ya da en çok 366 günlük özel aralık), tür, kişi ve aranacak sözcük › Ara.",
      "Kayıtlar 50'şer gelir; Daha fazla sonrakini ekler. Görünen listeyi CSV indir yalnız yüklenen satırları indirir.",
    ],
    actions: ["eskiIslemKayitlari"],
  },
  {
    id: "ay-kapat-on-kontrol",
    kind: "rehber",
    topic: "Ayı kapatmadan önce ayın açık işleri (dönem kapanışı)",
    keywords: ["dönem kapanışı", "dönemi kapat", "ay kapanışı", "ayını kapat", "ayın açık işleri"],
    why: "Ayı kapatmak o ayın kayıtlarını kilitler ve stok sayımını kesinleştirir (ay yeniden açılsa da geri alınmaz); asistan ayı kapatmaz.",
    path: "/panel/ayarlar#donem",
    steps: [
      "Ayarlar › Dönem kapanışı › Kapatılacak ay › Ayı kapat.",
      "Pencere ayın açık işlerini şube şube gösterir (sayım en üstte); satırın bağlantısıyla eksiği o şube ve ay seçili tamamlayın.",
      "Eksik kalmadıysa Ayı kapat; yine de kapatmak isterseniz Yine de kapat. Gerekirse ay Yeniden aç ile gerekçe yazılarak açılır.",
    ],
    actions: ["periodPrecheck"],
  },
  {
    id: "ay-yeniden-ac",
    kind: "rehber",
    topic: "Kapalı ayı yeniden açmak (dönem kapanışı)",
    keywords: ["ayı yeniden aç", "ayını yeniden aç", "dönemi yeniden aç", "ayını aç", "dönemi aç", "kapalı ay", "kapalı dönem"],
    why: "Beyan edilmiş ayın rakamı değişebilir; asistan ay açmaz.",
    path: "/panel/ayarlar#donem",
    steps: [
      "Ayarlar › Dönem kapanışı › kapalı ayın satırı › Yeniden aç (bütün şubeleri gören yönetici).",
      "Gerekçeyi yazıp onaylayın. Karar bekleyen kayıtlar o aya girer, ayın kayıtları yeniden düzeltilebilir.",
      "Yalnız bir geç kalan kayıt için ayı açmanız gerekmez: aynı karttaki “Kapalı döneme düşenler”de Bu aya al ya da Kapalı aya işle.",
    ],
    actions: ["reopenPeriod", "decideHeldRecord"],
  },
  {
    id: "asilpos-gunu-sil",
    kind: "rehber",
    topic: "AsilPOS gününü silmek (409 / z_conflict onarımı)",
    keywords: ["asilpos günü", "z_conflict", "409", "gün sonu sil", "asilpos kaydını sil", "reddedildi"],
    why: "Silme ve şifre onayı ister; asistan parola istemez.",
    path: "/panel/ayarlar#asilpos",
    steps: [
      "Ayarlar › AsilPOS › Durum ve onarım.",
      "“Bu günün AsilPOS kaydını sil”e basın, parolanızı ekranda girin.",
      "AsilPOS'ta Kasa › Geçmiş günler › o günün Z raporu › Gönder.",
    ],
    password: true,
    instead: "Retleri ve gelmeyen günleri asistan asilpos_durumu ile gösterebilir.",
    actions: ["deleteAsilposDay"],
  },
  // Şube açma, kapatma, silme, tür, kasa programı, kasa kurma, kasa anahtarı, geçiş günü ve yönetici hesapları yalnız
  // Yönetim konsolunda (docs/planlar/yonetim-konsolu.md › K-C). Asistanın bağlantıları yalnız /panel'e gider (safeHref):
  // yol ladmin › Şubeler (orada asıl yöneticiye "Yönetim konsolunu aç" bağlantısı), adımlar konsolu anar
  {
    id: "sube",
    kind: "rehber",
    topic: "Şube açmak, düzenlemek, kapatmak ya da silmek",
    keywords: ["şube aç", "yeni şube", "şube ekle", "şube düzenle", "şube kapat", "şube sil", "kasa programı"],
    why: "Yapısal ayar: kalıcı kimlik, POS oranı, kasa kaynağı. Açmak, kapatmak, silmek, tür ve kasa programı yalnız asıl yöneticide, Yönetim konsolunda.",
    path: "/panel/subeler",
    steps: [
      "Yeni şube: Yönetim konsolu › Şubeler ve kasalar › Yeni şube (yalnız asıl yönetici, konsolun kendi girişiyle).",
      "Kapatmak, silmek, tür ya da kasa programı: Yönetim konsolu › Şubeler ve kasalar › şubenin satırı › Şube işlemleri.",
      "Kaydı olan şubeyi silmek: önce kapatın; Şube işlemleri › Şubeyi sil › kayıtları indirin, şubenin adını yazın, Silinenler'e taşıyın. Geri almak ya da kalıcı silmek: Şubeler ve kasalar › Silinenler › Geri al / Kalıcı sil.",
      "Adı, açılış günü, POS oranı ya da e-postası: Asil yönetim paneli › Şubeler › satır › değiştirin › Kaydet (her yönetici).",
    ],
    actions: ["createBranch", "updateBranch", "deleteBranch", "moveBranchToTrash", "restoreBranch", "purgePreview", "purgeBranch"],
  },
  {
    id: "kasa-kur",
    kind: "rehber",
    topic: "Şubenin kasasını bilgisayara kurmak (AsilPOS kurulum bağlantısı)",
    keywords: ["kasa kur", "bilgisayara kur", "kurulum bağlantısı", "asilpos kur", "kasayı kur"],
    why: "Bağlantı kasanın eşitleme anahtarını verir ve e-postayla gider; yalnız asıl yönetici, Yönetim konsolunda gönderir.",
    path: "/panel/subeler",
    steps: [
      "Yönetim konsolu › Şubeler ve kasalar › şubenin satırı › Bilgisayara kur.",
      "Şubenin e-postasını denetleyin › Bağlantıyı gönder (şubede kurulu kasa varsa önce onay sorulur).",
      "Bağlantıyı kasa bilgisayarında açın, inen dosyayı çalıştırın; kasa şubeye kendiliğinden bağlanır.",
    ],
    actions: ["sendBranchInstall"],
  },
  {
    id: "kasa-serbest",
    kind: "rehber",
    topic: "Şubenin kasasını serbest bırakmak (bilgisayar değişiyor)",
    keywords: ["kasayı serbest bırak", "serbest bırak", "kasa değiştir", "yeni bilgisayar", "zaten kurulu", "kurulu bir kasa var"],
    why: "Kasası kurulu şube kasada seçilemez; serbest bırakınca eski kasa Asil yönetim paneli bağlantısını kaybeder. Yalnız asıl yönetici, Yönetim konsolunda, parolayla.",
    path: "/panel/subeler",
    steps: [
      "Yönetim konsolu › Şubeler ve kasalar › şubenin satırı › Kasayı serbest bırak (yalnız kasası kurulu şubede görünür).",
      "Şubenin adını yazın, parolanızı girin › Kasayı serbest bırak. Kasa anahtarı yenilenir, bekleyen kurulum bağlantıları iptal olur.",
      "Yeni bilgisayarda kasa açılışında Asil yönetim paneli girişiyle şubeyi seçin ya da Bilgisayara kur ile yeni bağlantı gönderin.",
    ],
    password: true,
    actions: ["releaseBranchTill"],
  },
  {
    id: "kasa-guncelleme",
    kind: "haric",
    topic: "Kasaya güncelleme göndermek ya da kasanın sürümünü sabitlemek",
    keywords: ["kasayı güncelle", "kasa güncellemesi", "şimdi güncelle", "sürümü sabitle", "sabitlemeyi kaldır", "kasa sürümü"],
    why: "Canlı kasaya yeni sürüm ya da sabit sürüm gönderir. Yalnız asıl yönetici, Yönetim konsolunda.",
    path: "/panel/ayarlar",
    steps: [
      "Yönetim konsolu › Lisans ve güncelleme › Kasaların güncellemesi › kasanın satırı. Her düğme kendi parolanızı ister.",
      "Şimdi güncelle: kasa yeni sürümü yalnız gün kapalıyken kurar. Sürümü sabitle: kasa seçilen sürümde kalır; Sabitlemeyi kaldır ile olağan güncellemeye döner.",
      "Eşleşmemiş kasada ve şubenin eski kurulumunda düğme yoktur; sabitlemeyle kasadakinden eski sürüme inilmez (geri dönüş kasanın Sürüm kartında).",
    ],
    actions: ["kasaSimdiGuncelle", "kasaSurumuSabitle", "kasaSabitlemeyiKaldir"],
  },
  {
    id: "ilk-personel",
    kind: "rehber",
    topic: "Şubenin ilk personelini (patron, müdür, barista PIN'leri) ayarlamak",
    keywords: ["ilk personel", "patron pin", "müdür pin", "barista pin", "kasa pin", "personel pin"],
    why: "PIN'ler kasaya şifreli gider ve kasa onaylayınca panelden silinir; düz PIN hiçbir yerde görünmez. Yalnız asıl yönetici, Yönetim konsolunda.",
    path: "/panel/subeler",
    steps: [
      "Yönetim konsolu › Şubeler ve kasalar › şubenin satırı › İlk personeli ayarla (yeni şubede formun İlk personel bölümü).",
      "Patron, Müdür ve Barista için ad ve 4-6 rakamlı PIN yazın (üçü farklı; 1111 gibi örnek PIN'ler olmaz) › Kaydet.",
      "Kasa şubeye bağlanınca hesaplar bu PIN'lerle açılır; satırda durum \"teslim edildi\" olur.",
    ],
    actions: ["saveBranchStaff"],
  },
  {
    id: "kasa-anahtari",
    kind: "rehber",
    topic: "Kasa anahtarını döndürmek ya da silmek, AsilPOS'a geçiş günü",
    keywords: ["kasa anahtarı", "asilpos anahtarı", "anahtarı değiştir", "anahtarı sil", "eski anahtar", "geçiş günü"],
    why: "Anahtar kasanın gün sonu gönderiminin güven köküdür; geçiş günü geçmiş ayların kaynağını değiştirir. Yalnız asıl yönetici, Yönetim konsolunda.",
    path: "/panel/subeler",
    steps: [
      "Yönetim konsolu › Şubeler ve kasalar › şubenin satırı › Şube işlemleri.",
      "AsilPOS'a geçiş günü kartında günü seçin › onay penceresinde etkileri okuyun › Kaydet.",
      "AsilPOS bağlantısı kartında yeni anahtarı yazın ya da Paneldeki anahtarı sil; parolanızı ekranda girin.",
      "Asil yönetim panelinde bu kartlar salt okunur: Şubeler › şube › Ayarlar ve Ayarlar › AsilPOS durumu gösterir.",
    ],
    password: true,
    actions: ["saveAsilposSwitchDay", "saveAsilposSecret"],
  },
  {
    id: "kullanicilar",
    kind: "rehber",
    topic: "Kullanıcılar (yetki, aktiflik, kilit, oturumları kapatma)",
    keywords: ["kullanıcı", "yetki", "kilit", "personel hesabı", "hesabı kapat", "oturumlarını kapat", "yönetici ekle", "yöneticilik"],
    why: "Yetki ve erişim; kimi şifre onayı ister, kimi gizli bağlantı döndürür. Yönetici hesaplarını yalnız asıl yönetici Yönetim konsolunda yönetir.",
    path: "/panel/kullanicilar",
    steps: [
      "Kullanıcılar › kişiyi açın (müdür, personel).",
      "Düzenle / Aktif anahtarı / Kilidi aç (önce İşlem geçmişine bakın).",
      "Parola istenirse ekranda girin.",
      "Yönetici satırları salt okunur: yönetici hesaplarını asıl yönetici Yönetim konsolu › Yöneticiler'de yönetir.",
    ],
    password: true,
    actions: ["saveUser", "setUserActive", "createUser", "deleteUser", "unlockUser", "signOutUserEverywhere"],
  },
  {
    id: "hesabim",
    kind: "rehber",
    topic: "Kendi hesabı: parola, iki adımlı doğrulama, oturumlar",
    keywords: ["parola", "şifre", "iki adımlı", "totp", "oturum", "hesabım", "kurtarma kodu"],
    why: "Şifre onayı ister ve gizli bilgi döndürür; asistan sohbette parola istemez, görmez.",
    path: "/panel/hesap",
    steps: ["Hesabım'ı açın.", "Parola / İki adımlı doğrulama / Oturumlar bölümünden işlemi seçin.", "Parolanızı yalnız ekrandaki alana girin."],
    password: true,
    actions: ["changePasswordAction", "updateProfile", "signOutOtherSessions", "beginTotpSetup", "disableTotp", "regenerateRecoveryCodes"],
  },
  {
    id: "kendi-dili",
    kind: "rehber",
    topic: "Panelin dilini değiştirmek (Türkçe / English)",
    keywords: ["dil", "ingilizce", "türkçe", "english", "language"],
    why: "Kişinin kendi ekran tercihi; yalnız kendisi seçer.",
    path: "/panel/hesap#dil",
    steps: ["Hesabım'ı açın.", "Dil kartında Türkçe ya da English'i seçin; panel hemen o dilde çizilir."],
    actions: ["kisiDiliniKaydet", "dilOnerisiniYanitla", "konsolDiliniKaydet", "konsolDilOnerisiniYanitla"],
  },
  {
    id: "claude-baglantisi",
    kind: "rehber",
    topic: "Claude bağlantısını kaldırmak",
    keywords: ["claude bağlantısı", "bağlı uygulama", "mcp", "bağlantıyı kaldır"],
    why: "Entegrasyon erişimi; hepsini birden kaldırmak toplu işlem.",
    path: "/panel/hesap#bagli-uygulamalar",
    steps: ["Hesabım › Bağlı uygulamalar.", "Uygulamanın satırında Kaldır."],
    actions: ["revokeConnection", "revokeAllConnections"],
  },
  // ---------------------------------------------------------------- Hariç (§4): asistan hiç önermez; istenirse ekran
  {
    id: "giris-parola-akisi",
    kind: "haric",
    topic: "Giriş, çıkış, parola sıfırlama",
    keywords: ["giriş yap", "çıkış yap", "oturumu kapat", "parolamı unuttum", "parola sıfırla", "giriş kodu"],
    why: "Oturumsuz giriş ve parola akışları; asistan oturumun içinde çalışır, çıkış sohbeti koparır.",
    path: "/panel/hesap",
    steps: [
      "Çıkış için menüdeki adınız › Çıkış.",
      "Parola değiştirmek için Hesabım › Parola.",
      "Parolayı unuttuysanız giriş ekranındaki “Parolamı unuttum”.",
      "Asıl yönetici: Yönetim konsolu girişindeki “Parolamı unuttum” parola kurtarma koduyla da açılır; kodlar Yönetim konsolu › Yöneticiler › Parola kurtarma kodları'nda oluşturulur.",
    ],
    actions: [
      "loginAction",
      "verifyLoginCodeAction",
      "cancelLoginCodeAction",
      "logoutAction",
      "setPasswordWithToken",
      "requestPasswordReset",
      "konsolParolaDegistir",
      "konsolParolaKodlariniOlustur",
      "yonetimParolaKurtarAction",
    ],
  },
  {
    id: "iki-adim-kurulum",
    kind: "haric",
    topic: "İki adımlı doğrulama kurulumu ya da bir kullanıcının iki adımlısını sıfırlamak",
    keywords: ["iki adımlıyı sıfırla", "authenticator", "doğrulama uygulaması", "2fa"],
    why: "Kurtarma kodu taşır; güvenlik düşürme sosyal mühendislikle istenebilir.",
    path: "/panel/hesap",
    steps: [
      "Kendi hesabınız için Hesabım › İki adımlı doğrulama › İki adımlı doğrulamayı aç (asıl yönetici Yönetim konsolu › Yöneticiler › İki adımlı doğrulama kartından da açar, kapatır).",
      "Kapatmak parolanın yanında doğrulama uygulamasındaki kodu ya da bir kurtarma kodunu ister.",
      "Başka kullanıcı için Kullanıcılar › kişi › İki adımlıyı sıfırla; yöneticininkini yalnız asıl yönetici Yönetim konsolu › Yöneticiler'de, kendi parolasıyla sıfırlar.",
    ],
    password: true,
    actions: [
      "confirmTotpSetup",
      "cancelTotpSetup",
      "resetUserTwoFactor",
      "konsolIkiAdimBaslat",
      "konsolIkiAdimOnayla",
      "konsolIkiAdimVazgec",
      "konsolIkiAdimKapat",
      "konsolKurtarmaKodlari",
    ],
  },
  {
    id: "yonetici-subeleri",
    kind: "haric",
    topic: "Bir yöneticinin gördüğü şubeler, şubeye yönetici eklemek",
    keywords: ["şubeye yönetici", "yöneticinin şubeleri", "yöneticiyi sınırla", "gördüğü şubeler"],
    why: "Yetki ve erişim: yöneticinin hangi şubeleri göreceğini yalnız asıl yönetici, Yönetim konsolunda, kendi parolasıyla değiştirir.",
    path: "/panel/kullanicilar",
    steps: [
      "Yeni yönetici: Yönetim konsolu › Şubeler ve kasalar › şubenin satırı › Şube işlemleri › Şubenin yöneticileri › Yönetici ekle.",
      "Var olan yönetici: Yönetim konsolu › Yöneticiler › İşlemler › Şubeleri değiştir; ikisi de kendi parolanızı ister.",
    ],
    password: true,
    actions: ["yoneticiKapsaminiKaydet", "subeyiYoneticiyeEkle", "yoneticiyiSubedenCikar", "yoneticiyiSubeyleSinirla", "subeyeYoneticiDavetEt"],
  },
  {
    id: "asistan-kalici-izin",
    kind: "haric",
    topic: "Asistana kalıcı izin: bir işi her seferinde sormadan yapması",
    keywords: ["kalıcı izin", "sormadan yap", "her hafta kendin yap", "her sabah kendin yap", "otomatik yap", "onaysız yap"],
    why: "Asistan izni kendine veremez, süresini uzatamaz ve sınırını genişletemez; izni yalnız asıl yönetici Ayarlar'da verir ve kapatır. Yalnız üç iş için verilebilir: vardiya haftasını boş hücrelere kopyalamak, bir ürünü Tükendi yapmak, Tükendi ürünü yeniden satışa açmak.",
    path: "/panel/ayarlar#asistan",
    steps: ["Ayarlar › Asistan › Kalıcı izinler › Yeni izin.", "İşi, günleri ve sınırları seçin › İzni ver.", "Kapatmak için aynı yerde Kapat; son çalışmanın kartı Kartı aç ile gelir."],
    actions: ["kaliciIzinVer", "kaliciIzniKapat", "kaliciIzinKartiniAc"],
    instead: "Asistan bu işlerin her birini şimdi, bir kereliğine yapabilir; vardiyada iki kez sorar.",
  },
  {
    id: "davet-baglantisi",
    kind: "haric",
    topic: "Davet ya da parola sıfırlama bağlantısı göndermek",
    keywords: ["davet", "davet bağlantısı", "erişim bağlantısı", "giriş bağlantısı gönder"],
    why: "Bağlantı hesabı ele geçirme yetkisidir; dışarı e-posta gider.",
    path: "/panel/kullanicilar",
    steps: ["Kullanıcılar › kişi › Erişim.", "Bağlantıyı oluşturun ya da e-postayla gönderin (yönetici için yalnız asıl yönetici, Yönetim konsolu › Yöneticiler'de, parolayla)."],
    password: true,
    actions: ["createAccessLink", "emailAccess"],
  },
  {
    id: "yedek",
    kind: "haric",
    topic: "Yedek almak",
    keywords: ["yedek", "yedekle", "yedeği indir", "veriyi indir"],
    why: "Bütün veriyi dışarı çıkarır ve şifre onayı ister.",
    path: "/panel/ayarlar#yedek",
    steps: ["Ayarlar › Yedek.", "Yedeği indir'e basın, parolanızı ekranda girin."],
    password: true,
    actions: ["prepareBackupDownload"],
  },
  {
    id: "oauth-onay",
    kind: "haric",
    topic: "Claude'u ya da başka bir uygulamayı panele bağlamak (erişim onayı)",
    keywords: ["claude'u bağla", "uygulama bağla", "erişim izni", "oauth"],
    why: "Dış erişim yetkisi ve parola; onay yalnız onay sayfasında verilir.",
    path: "/panel/hesap#bagli-uygulamalar",
    steps: ["Bağlantıyı Claude'dan başlatın; panelin onay sayfası açılır.", "İzinleri okuyup onaylayın.", "Bağlı uygulamalar Hesabım › Bağlı uygulamalar'da görünür."],
    actions: ["approveConnection", "denyConnection"],
  },
  {
    id: "parasut-ayarlari",
    kind: "haric",
    topic: "Paraşüt bağlantı ayarları (anahtar, firma, bağlantıyı kesmek; şube başına Paraşüt hesabı)",
    keywords: ["paraşüt anahtarı", "paraşüt bağlantısını kes", "client secret", "paraşüt ayarları", "marina paraşüt", "ayrı paraşüt hesabı", "paraşüt tuzla ile aynı"],
    why: "Gizli anahtar ve entegrasyon ayarı; ayrı hesabın faturaları o şubenin olur.",
    path: "/panel/parasut",
    steps: [
      "Şubeler aynı Paraşüt firmasındaysa bir şey yapmayın (Tuzla ile aynı). Ayrı firma için Ayarlar › Şube ayarları › şube › Paraşüt hesabı › “Tuzla ile aynı”yı kapatın.",
      "Paraşüt ekranında o şubeyi seçin › Bağlantı kartı › bilgileri girin › Kaydet › Paraşüt hesabını bağla.",
      "Ayrı hesabın faturaları şubenin olsun mu: Bağlantı kartındaki “Faturalar … şubesinin” anahtarı.",
    ],
    actions: ["disconnectParasut", "saveParasutSettings", "setParasutInvoiceScope"],
  },
  {
    id: "kasa-eposta",
    kind: "haric",
    topic: "Kasa raporu e-posta alıcıları, deneme e-postası ve şube ayarları (diğer şubeyle aynı)",
    keywords: ["kasa e-postası", "kasa alıcıları", "rapor kime gidiyor", "deneme e-postası", "şube ayarları", "diğer şubeyle aynı", "tuzla ile aynı"],
    why: "Alıcılar kasa ve ön ödeme bilgisini kimin göreceğini belirler; şube başına tutulur.",
    path: "/panel/subeler",
    steps: [
      "Ayarlar › Şube ayarları (ya da Kasa › Rapor alıcıları kartı).",
      "Şubeyi açın; “Tuzla ile aynı”yı açık bırakın ya da kapatıp alıcıları ayrı düzenleyin › Kaydet; Deneme e-postası ile sınayın.",
      "Son raporu AsilPOS yazdıysa deneme, gün sonu e-postasının aynısıdır; konusunda [Deneme] yazar.",
    ],
    actions: ["updateCashSettings", "sendCashTestEmail", "setBranchSettingLink"],
  },
  {
    id: "sube-ozellik",
    kind: "haric",
    topic: "Şube özellikleri: karaoke, uygulama siparişi, garson çağır, yemek kartı",
    keywords: ["şube özelliği", "bu şubede kullanılmıyor", "karaoke hangi şubede", "karaokeyi taşı", "garson çağır kapat", "sipariş gelmesin", "yemek kartı yok"],
    why: "Kapalı özelliğin menüsü, ekranı ve bildirimi o şubede kaybolur; şubenin bütün personelini etkiler.",
    path: "/panel/subeler",
    steps: [
      "Ayarlar › Şube ayarları › şubeyi açın › Özellikler kartı.",
      "Anahtarı açın ya da kapatın (hemen kaydedilir). Karaoke yalnız bir şubede açık olabilir: önce açık olduğu şubeden kapatın.",
    ],
    actions: ["setBranchFeature"],
  },
  {
    id: "bildirim-ayarlari",
    kind: "haric",
    topic: "E-posta bildirimi alıcıları, haftalık özet ve bildirim testleri",
    keywords: ["alıcı ekle", "bildirim alıcısı", "haftalık özet", "bildirim ayarı", "test bildirimi"],
    why: "Alıcı eklemek veri sızdırma yolu olur; testler dışarı e-posta gönderir.",
    path: "/panel/hatirlaticilar",
    steps: ["Ödemeler › E-posta bildirimleri bölümü.", "Alıcı ekleyin ya da kapatın; haftalık özeti açıp kapatın › Kaydet."],
    actions: ["addRecipient", "setRecipientActive", "deleteRecipient", "saveNotificationSettings", "sendTestNotification", "saveWeeklyEnabled", "sendWeeklySample", "previewWeekly", "previewDigest"],
  },
  {
    id: "oran-kurallari",
    kind: "haric",
    topic: "Komisyon, personel oranları, SGK, karaoke saatleri, fotoğraf okuma ayarı",
    keywords: ["komisyon oranı", "sgk oranı", "karaoke saatleri", "fotoğraf okuma", "personel oranı"],
    why: "Sistem geneli oran ve kurallar; geçmiş dahil bütün hesapları etkiler.",
    path: "/panel/komisyonlar",
    steps: [
      "Komisyon: Komisyonlar › kanal ayarları.",
      "Personel ve SGK oranları: Maaşlar › SGK oranları.",
      "Karaoke saatleri: Karaoke › Doluluk › Saatler; fotoğraf okuma: Ayarlar › Fotoğraf.",
    ],
    actions: ["saveCommissionSettings", "saveStaffRates", "saveKaraokeHours", "updatePhotoReading"],
  },
  {
    id: "sube-saatleri",
    kind: "haric",
    topic: "Şubenin açılış saatlerini değiştirmek",
    keywords: ["açılış saati", "kapanış saati", "çalışma saatleri", "saatler", "kaçta açılıyor"],
    why: "Saat siteye yazılır (müşteri sitesi, uygulama, masa siparişi); entegrasyon ayarı.",
    path: "/panel/subeler",
    steps: ["Şubeler › şube › Açılış saatleri: her gün açık ya da kapalı, açılış ve kapanış saati, Kaydet.", "Kapanış açılıştan önceyse gece yarısını geçer (10:00 - 02:00)."],
    actions: ["saveBranchHours"],
  },
  {
    id: "cihaz-anahtari",
    kind: "haric",
    topic: "Bu cihazda anlık bildirimi açmak ya da kapatmak",
    keywords: ["bildirimleri aç", "push", "bu cihaz"],
    why: "Cihaz ve tarayıcı anahtarları; asistan bilemez.",
    path: "/panel/hatirlaticilarim",
    steps: ["Hatırlatıcılarım › cihaz bildirimleri kartı.", "Bildirimleri aç / kapat; tarayıcının iznini verin."],
    actions: ["savePushSubscription", "deletePushSubscription", "sendTestPush"],
  },
  {
    id: "vardiya-taslak",
    kind: "haric",
    topic: "Vardiya haftasını yapay zekâyla taslak hazırlatmak",
    keywords: ["vardiya taslağı", "haftayı doldur", "otomatik vardiya"],
    why: "Yapay zekâ içinde yapay zekâ çağrısı (maliyet).",
    path: "/panel/vardiya",
    steps: ["Vardiya › haftayı seçin › Taslak hazırla.", "Taslağı kontrol edin › Kaydet."],
    instead: "Asistan haftayı kendisi onay kartıyla yazabilir: tek kişi (vardiya_hucre_yaz), birden çok kişi (vardiya_hafta_yaz) ya da geçen haftadan kopya (vardiya_hafta_kopyala).",
    actions: ["draftShiftWeekAction"],
  },
  {
    id: "personel-istekleri",
    kind: "haric",
    topic: "Personelin istekleri (kasa düzeltme, geç rapor, kapalı gün, zayi silme, fotoğraf kaldırma)",
    keywords: ["personel isteği gönder", "geç rapor isteği", "düzeltme isteği"],
    why: "Bu istekleri yalnız personel gönderebilir; yönetici onları Onaylar'da karara bağlar.",
    path: "/panel/onaylar",
    steps: ["Personel isteği kendi ekranından gönderir.", "Yönetici Onaylar'da kartı açıp Onayla / Reddet."],
    actions: ["requestCashOutChange", "requestPhotoRemoval", "requestCashCorrection", "requestCashDelete", "requestLateCashReport", "requestClosedDay", "requestLateWaste", "requestWasteDelete", "requestKaraokeTimerDelete", "saveStaffSpecialDay", "deleteStaffSpecialDay", "withdrawStaffRequest"],
  },
  {
    id: "stok-donem-muhru",
    kind: "haric",
    topic: "Stok dönemini mühürlemek",
    keywords: ["dönemi mühürle", "stok dönemini mühürle", "dönem mührü", "yeniden mühürle"],
    why: "Mühür sayım farkını ve dönemin hareketlerini dondurur, yeni dönemi açar; geri alınamaz, stok değerini sabitler. Asistan mühürlemez, yalnız yolu anlatır.",
    path: "/panel/sayim/eldeki",
    steps: [
      "Stok sayımı › Eldeki stok › şubeyi seçin (Tuzla ya da Marina) › Dönem mührü kartı › Dönemi mühürle (yalnız yönetici).",
      "Onay penceresi kapanacak günleri ve dönemde bekleyen giriş, satış ve gün sonu sayısını söyler; bunlar sayım farkına girer, o döneme sonradan yazılmaz.",
      "Mühürden sonra o günlere stok hareketi yazılamaz, kayıtları iptal edilemez, personel o ayın sayımını değiştiremez; mühür ekrandan geri alınamaz.",
      "Sayım mühürden sonra düzeltilirse kart uyarır; Yeniden mühürle (yalnız yönetici, şubenin son mühürlü dönemi) yalnız değişen kalemlerin sayım farkını ve sonraki açılışı düzeltir, eski hareketler değişmez.",
      "Sayım eksikse ya da transfer maliyeti okunamıyorsa (engel) düğme kapalı, neden kartta; engel o transfer iptal edilince kalkar. Yoksa ertesi ayın 11'i sabahı kendiliğinden mühürlenir; sonuç Ayarlar › Günlük işler'de.",
    ],
    actions: ["sealStockLedger", "resealStockLedger"],
  },
  {
    id: "stok-acilisa-ekle",
    kind: "haric",
    topic: "Sürekli stokun açılışına eksik kalemleri eklemek",
    keywords: ["açılışa ekle", "açılışa eksik kalem", "açılışa kalem ekle", "başlangıç sayımında olmayan", "izlenmeyen malzeme"],
    why: "Ekleme dondurulmuş açılışın değerini artırır ve ekrandan geri alınamaz. Asistan eklemez, yalnız yolu anlatır.",
    path: "/panel/sayim/eldeki",
    steps: [
      "Önce kalemi açılış ayının sayımında sayın: Stok sayımı › o ay › Listeye ekle › miktarı girip kaydedin (boş bırakılan kalem eklenmez).",
      "Stok sayımı › Eldeki stok › şubeyi seçin › \"Başlangıç sayımında olmayan malzemeler izlenmiyor\" bildirimi › Açılışa ekle (yalnız yönetici).",
      "Onay penceresi hangi kalemlerin, hangi miktarla ve kaç TL ile ekleneceğini söyler; açılıştaki eski satırlar değişmez.",
      "Eklenen kalemin dönem başından beri satış, fatura, mal girişi ve zayi hareketleri kendiliğinden işler; ekleme ekrandan geri alınamaz.",
      "Önceki dönemi mühürlü dönemde düğme çıkmaz: açılış önceki dönemin mührüyle gelir; o ayın sayımını düzeltip önceki dönemi Yeniden mühürleyin.",
    ],
    actions: ["addToStockLedgerOpening"],
  },
  {
    id: "yeni-urun-onerisi",
    kind: "haric",
    topic: "Yeni ürün önerisi (personel akışı)",
    keywords: ["yeni ürün öner", "ürün önerisi"],
    why: "Personelin akışı; yönetici ürünü doğrudan Ürünler'de açar.",
    path: "/panel/urunler",
    steps: ["Ürünler › Yeni ürün.", "Adı, boyu, fiyatı ve reçeteyi girin › Kaydet."],
    actions: ["proposeNewProduct", "addProposalIngredient"],
  },
];

/**
 * Her işte geçen fiiller ve dolgu sözcükler: tek başına rehber seçtirmez. "Mühürle" de neyin mühürleneceğini söylemez
 * ("kasayı mühürle" stok dönemi değildir): dönem mührü yalnız "dönemi mühürle" gibi tam anahtarla bulunur
 */
const STOP = new Set(["degistir", "degistirmek", "duzelt", "duzeltmek", "yap", "yapmak", "ekle", "eklemek", "istiyorum", "nasil", "lutfen", "bunu", "sunu", "icin", "olarak", "bir", "sey", "var", "mi", "misin", "muhurle", "muhurlemek"]);

const words = (s: string) =>
  foldName(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !STOP.has(w));

/** Harf ve rakam dışı her şey tek boşluk, başta ve sonda birer boşluk: anahtar sözcük başında aranır */
const duz = (s: string) => ` ${foldName(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(" ")} `;

/** Ayın kendi adı "ayı" demektir: "Kasım'ı yeniden aç", "Kasım 2026'yı kapat" ayın rehberini bulur */
const AY_ADI = / (?:ocak|subat|mart|nisan|mayis|haziran|temmuz|agustos|eylul|ekim|kasim|aralik)(?:i|u)?(?: 20\d\d)?(?: (?:i|u|yi|yu))?(?= )/g;

/**
 * Konuya göre en ilgili rehberler: anahtar sözcük sözcük başından geçerse 3 ("ayı yeniden aç", "faturayı yeniden aç"ta geçmez), konu ya da anahtar sözcüklerde geçen her sorgu
 * sözcüğü 1 (ilk 5 harfiyle: "silmek" "silme"yi bulur; her işte geçen fiiller sayılmaz). En iyinin yarısından az puan
 * alan düşer (gürültü); hiç eşleşme yoksa boş.
 */
export function searchGuides(query: string, limit = 3, guides: readonly OpGuide[] = OP_GUIDES): OpGuide[] {
  const q = foldName(query);
  const qWords = words(query);
  const qAll = q.split(/[^\p{L}\p{N}]+/u);
  const metinler = [duz(query), duz(query).replace(AY_ADI, " ayi")];
  const scored = guides.map((g, order) => {
    let score = 0;
    for (const k of g.keywords) {
      const f = foldName(k);
      // Kısa anahtar ("lt", "kg", "sil") yalnız ayrı sözcük olarak: "düzelt"in içindeki "lt" saymaz
      if (f.length < 4 ? qAll.includes(f) : metinler.some((t) => t.includes(duz(k).trimEnd()))) score += 3;
    }
    const hay = words(`${g.topic} ${g.keywords.join(" ")}`);
    for (const w of qWords) {
      const stem = w.slice(0, 5);
      if (hay.some((h) => h === w || (stem.length >= 4 && h.startsWith(stem)))) score += 1;
    }
    return { g, score, order };
  });
  const top = Math.max(0, ...scored.map((x) => x.score));
  return scored
    .filter((x) => x.score > 0 && x.score * 2 >= top)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map((x) => x.g);
}

/**
 * Kurulumun rehberleri (firma geneli kural, src/lib/modpos/kapsam.ts): ModPOS'a ait rehber hiçbir açık şube ModPOS'ta
 * değilse çıkar, varsa konunun sonunda şubelerin adı ("… (Tuzla için)"). `names` null: kütük okunamadı, liste olduğu gibi
 */
export function guidesFor(names: readonly string[] | null, guides: readonly OpGuide[] = OP_GUIDES): OpGuide[] {
  if (names === null) return [...guides];
  const forText = modposForText(names);
  return guides.flatMap((g) => (g.kasa !== "modpos" ? [g] : forText ? [{ ...g, topic: `${g.topic} (${forText})` }] : []));
}

/** Bir rehberin markdown bağlantısı: [Ekran adı](/panel/...) için yol; ad verilmezse konu */
export const guideLink = (g: Pick<OpGuide, "path" | "topic">, label?: string) => `[${label ?? g.topic}](${g.path})`;
