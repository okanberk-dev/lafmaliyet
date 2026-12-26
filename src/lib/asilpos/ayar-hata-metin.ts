import { cogul } from "../dil/cogul";
import { hataTablosu } from "../dil/hata-kalip";
import { katalog } from "../dil/katalog";

/**
 * AsilPOS bağlantısının eylemlerinin iletileri (geçiş günü, gün silme, anahtar sınama, kasa anahtarı, kasanın güncellemesi;
 * src/server/actions/asilpos.ts, kasa-guncelleme.ts, branch-settings.ts › saveAsilposSecret). Eylem Türkçesini fırlatır,
 * İngilizcesi kayıt defterinden okunur (docs/DIL.md › Hatalar); işlem geçmişi Türkçe kalır
 */
export const asilposAyarHata = katalog("AsilPOS bağlantısı retleri", {
  tr: {
    yalnizYonetici: "Bu işlemi yalnız yönetici yapabilir",
    gecis: {
      kasasiDegil: (sube: string) => `${sube} şubesinin kasası AsilPOS değil; geçiş günü yalnız kasası AsilPOS olan şubeye yazılır (Ayarlar › Şubeler › kasa kaynağı)`,
    },
    gun: {
      kaydiYok: "Bu günün AsilPOS kaydı yok (silinmiş olabilir); sayfayı yenileyin",
      yenidenGonderildi: (z: number) => `Bu gün bu arada Z ${z} ile yeniden gönderildi; sayfayı yenileyip yeniden bakın`,
    },
    sinama: {
      dagitilmiyor: "Panel kasalara Uzaktan ve site anahtarı dağıtmıyor (ASILPOS_CLOUD_* ve ASILPOS_SITE_* tanımlı değil)",
      ucYok: "Sınanacak uç yok",
    },
    anahtar: {
      kisa: (enAz: number) => `Anahtar en az ${enAz} karakter olmalı`,
      uzun: "Anahtar çok uzun",
      kasasiDegil: "AsilPOS anahtarı yalnız kasası AsilPOS olan (ya da AsilPOS kurulumu yapılmış) şubede saklanır (Ayarlar › Şubeler › kasa kaynağı)",
      baskaSubenin: (sube: string) => `Bu anahtar ${sube} şubesinin AsilPOS anahtarı; her şubenin kasası kendi anahtarını kullanır, yeni bir anahtar üretin`,
      siteninki: "Bu, sitenin anahtarı (KARAOKE_SYNC_SECRET); AsilPOS için ayrı bir anahtar üretin",
      yok: "Bu şubede panelde saklanan AsilPOS anahtarı yok",
    },
    kasa: {
      anlasilamadi: "Kasa anlaşılamadı",
      listedeYok: "Bu kasa AsilPOS Merkez'in listesinde yok; listeyi yenileyin.",
      eslesmiyor: "Bu kasa panelde bir şubeyle eşleşmiyor; işlem AsilPOS Merkez'den.",
      eskiKurulum: "Bu, şubenin eski kurulumu (aynı şubede daha yakın zamanda görülen kasa var); işlem yapılmaz.",
      panelAnahtariYok: (envAdi: string) => `Panelde ${envAdi} tanımlı değil; kasa güncellemesi buradan yapılamıyor.`,
      zamanAsimi: "AsilPOS Uzaktan zamanında yanıt vermedi; işlem yapılmış olabilir: liste yenilendi, denetleyip gerekirse yeniden deneyin.",
      baglanilamadi: "AsilPOS Uzaktan'a bağlanılamadı.",
      okunamadi: "AsilPOS Uzaktan'ın yanıtı okunamadı.",
      ucYok: "AsilPOS Uzaktan bu ucu tanımıyor (güncel değil); kasa güncellemesi Uzaktan güncellenince buradan yapılır.",
      yanitYok: "AsilPOS Uzaktan yanıt vermedi (bağlantı yok).",
      yanitVermedi: (http: number) => `AsilPOS Uzaktan yanıt vermedi (${http}).`,
    },
    /** Kasanın adını ürüne bağlama (AsilPOS kartının penceresi; src/server/actions/sales.ts matchAsilposName) */
    esleme: {
      secilmedi: "Bir ürün ya da HİZMET seçin",
      satirDegismis: "Bu AsilPOS satırı bu arada değişmiş; sayfayı yenileyin.",
      hizmet: (ad: string) =>
        `“${ad}” AsilPOS'tan hizmet (karaoke) olarak geliyor; gün sonları onu hep HİZMET yazar, burada ürüne bağlanamaz. Değiştirmek için kalemin hizmet işaretini AsilPOS'ta kaldırın.`,
      satisKalemi: (ad: string, urun: string) =>
        `“${ad}” kasadan panelin satış kalemiyle geliyor ve ${urun} ürününe bağlı; gün sonları onu hep bu ürüne yazar. Kalıcı değiştirmek için Ürünler'de kalemin satırını (boyunu ya da kalemini) düzeltin.`,
      siteKalemi: (ad: string, urun: string) =>
        `“${ad}” AsilPOS'tan sitenin kalemiyle geliyor ve ${urun} ürününe bağlı; gün sonları onu hep bu ürüne yazar. Kalıcı değiştirmek için kalemin bağlantısını Ürünler › Site menüsü'nden düzeltin.`,
      yabanciSube: (sube: string, para: string | null) =>
        `${sube} başka para birimiyle (${para ?? "bilinmeyen"}) çalışıyor; satışları paneldeki ürünlere bağlanmaz, kasanın gönderdiği kimlikle şubenin kataloğuna bağlanır.`,
    },
    // Kasa ucunun hata kodları
    uc: {
      not_configured: "AsilPOS Uzaktan'da panelin anahtarı tanımlı değil; kasa güncellemesi buradan yapılamıyor.",
      panel_key_invalid: "AsilPOS Uzaktan'daki panel anahtarı geçersiz (bir kasa anahtarıyla aynı).",
      unauthorized: "AsilPOS Uzaktan panelin imzasını kabul etmedi (anahtarlar iki projede aynı mı?).",
      forbidden: "AsilPOS Uzaktan isteği reddetti.",
      replay: "Bu istek zaten işlendi; liste yenilendi, denetleyip gerekirse yeniden deneyin.",
      not_found: "Kasa ya da sürüm bulunamadı; liste yenilendi.",
      license_inactive: "Bu kasanın lisansı aktif değil; işlem yapılmaz (AsilPOS Merkez'de lisans).",
      pin_changed: "Sabitleme bu arada değişti; liste yenilendi, yeniden bakıp deneyin.",
      not_pinned: "Bu kasanın sürümü zaten sabit değil.",
    },
  },
  en: {
    yalnizYonetici: "Only an administrator can do this",
    gecis: {
      kasasiDegil: (sube) => `${sube}’s till isn’t AsilPOS; a switch-over day is only saved for a branch whose till is AsilPOS (Settings › Branches › till source)`,
    },
    gun: {
      kaydiYok: "There is no AsilPOS record for this day (it may have been deleted); refresh the page",
      yenidenGonderildi: (z) => `This day was sent again with Z ${z} in the meantime; refresh the page and look again`,
    },
    sinama: {
      dagitilmiyor: "The panel doesn’t give the tills a remote or site key (ASILPOS_CLOUD_* and ASILPOS_SITE_* aren’t set)",
      ucYok: "There is nothing to test",
    },
    anahtar: {
      kisa: (enAz) => `The key must be at least ${cogul(enAz, "character", "characters")}`,
      uzun: "The key is too long",
      kasasiDegil: "An AsilPOS key is only kept for a branch whose till is AsilPOS (or that has been set up with AsilPOS) (Settings › Branches › till source)",
      baskaSubenin: (sube) => `This is ${sube}’s AsilPOS key; each branch’s till uses its own key, so create a new one`,
      siteninki: "This is the site’s key (KARAOKE_SYNC_SECRET); create a separate key for AsilPOS",
      yok: "This branch has no AsilPOS key kept in the panel",
    },
    kasa: {
      anlasilamadi: "The till wasn’t recognised",
      listedeYok: "This till isn’t on AsilPOS Merkez’s list; refresh the list.",
      eslesmiyor: "This till doesn’t match a branch in the panel; it can only be managed from AsilPOS Merkez.",
      eskiKurulum: "This is the branch’s old installation (a till of the same branch was seen more recently); nothing was done.",
      panelAnahtariYok: (envAdi) => `${envAdi} isn’t set in the panel; tills can’t be updated from here.`,
      zamanAsimi: "The remote console didn’t answer in time and may have done it anyway: the list was refreshed, check it and try again if needed.",
      baglanilamadi: "The remote console couldn’t be reached.",
      okunamadi: "The remote console’s answer couldn’t be read.",
      ucYok: "The remote console doesn’t support this yet (it is out of date); tills can be updated from here once it is updated.",
      yanitYok: "The remote console didn’t answer (no connection).",
      yanitVermedi: (http) => `The remote console didn’t answer (${http}).`,
    },
    esleme: {
      secilmedi: "Choose a product or Service",
      satirDegismis: "This AsilPOS line changed in the meantime; refresh the page.",
      hizmet: (ad) => `“${ad}” comes from AsilPOS as a service (karaoke); ends of day always record it as a service, so it can’t be linked to a product here. To change that, remove the item’s service mark in AsilPOS.`,
      satisKalemi: (ad, urun) =>
        `“${ad}” comes from the till with the panel’s own item and is linked to ${urun}; ends of day always record it under that product. To change it for good, correct the item’s line (its size or item) in Products.`,
      siteKalemi: (ad, urun) => `“${ad}” comes from AsilPOS with the site’s item and is linked to ${urun}; ends of day always record it under that product. To change it for good, correct the item’s link in Products › Site menu.`,
      yabanciSube: (sube, para) => `${sube}’s currency is different (${para ?? "unknown"}); its sales aren’t linked to the panel’s products but to the branch’s own catalogue, by the ID the till sends.`,
    },
    uc: {
      not_configured: "The panel’s key isn’t set in the remote console; tills can’t be updated from here.",
      panel_key_invalid: "The panel key in the remote console isn’t valid (it is the same as a till’s key).",
      unauthorized: "The remote console didn’t accept the panel’s signature (are the keys the same in both projects?).",
      forbidden: "The remote console refused the request.",
      replay: "This request was already handled; the list was refreshed, check it and try again if needed.",
      not_found: "The till or the version wasn’t found; the list was refreshed.",
      license_inactive: "This till’s licence isn’t active; nothing was done (licence in AsilPOS Merkez).",
      pin_changed: "The pinned version changed in the meantime; the list was refreshed, look again and retry.",
      not_pinned: "This till isn’t pinned to a version.",
    },
  },
});

hataTablosu(asilposAyarHata);
