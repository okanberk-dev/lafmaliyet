/**
 * Mağazanın Stok özeti ekranının metinleri, şubenin diline göre (KP-24a; desen src/lib/perakende/urun-metin.ts). Her metin
 * iki dilde; tanınmayan dil Türkçe; İngilizcede Türkçe harf yok (tests/magaza-stok-ozeti.test.ts tarar). Başlıklarda sonda
 * nokta yok. Tutar şubenin para biriminde (fiyatMetni › paraBicimi), an şubenin saat diliminde, sayı şubenin yerel biçimiyle.
 * İndirilen listenin (.xlsx; src/lib/perakende/stok-ozeti-kitap.ts) başlıkları da buradan, şubenin dilinde.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import { katalog } from "../dil/katalog";

import { MAGAZA_AZ_ESIGI_EN_AZ, MAGAZA_AZ_ESIGI_EN_COK } from "./az-kalan";
import { STOK_DOSYA_EN_COK, type StokDurumu, type StokSuzgeci } from "./stok-ozeti";

export interface StokOzetiMetinleri {
  baslik: string;
  aciklama: (sube: string) => string;
  tumuSecili: string;
  kafeSubesi: string;
  stokKapali: string;
  subesiz: string;
  /** Veri katmanı reddederse (İngilizce mağazada; Türkçede veri katmanının cümlesi) */
  acilamadi: string;
  // Özet
  ozetYok: string;
  ozetYokAciklama: string;
  gercekYok: string;
  gercekYokAciklama: string;
  denemeYok: string;
  denemeYokAciklama: string;
  sekmeEtiket: string;
  sekme: { gercek: string; deneme: string };
  denemeNotu: string;
  kasaOzeti: (an: string, neden: string) => string;
  neden: Record<string, string>;
  disarida: (n: number) => string;
  ozetteOlmayan: (n: number) => string;
  /** `kategori`: yalnız kategori sayıldı, `bolum`: yalnız bölümler sayıldı */
  sonSayim: (an: string, kategori: boolean, bolum?: boolean) => string;
  sonSayimYok: string;
  sonSayimiAc: string;
  acilisYapildi: string;
  acilisYok: string;
  /** Mağaza'da eksiye düşen `n` ürün, `depoda` tanesi iç depoda; ne yapılacağıyla */
  eksiUyarisi: (n: number, depoda: number) => string;
  /** Aynı uyarı, kasayı bekleyen belge varken: `cumle` (./bekleyen-belge.ts), `kalan`: ondan sonra da eksi kalacak ürün, `depoda`: bunlardan iç depoda olanlar, `depoyaGelen`: malı bekleyen belgeyle iç depoya girecekler */
  eksiBekleyen: (n: number, cumle: string, kalan: number, depoda: number, depoyaGelen?: number) => string;
  eksiListesi: string;
  depoTransferi: string;
  // Sayaçlar
  sayac: { urun: string; kalan: string; tukenen: string; eksi: string };
  bilinmeyenSayisi: (n: number) => string;
  arsivSayisi: (n: number) => string;
  // Değer (yalnız yönetici)
  degerBaslik: string;
  degerAciklama: string;
  maliyetsiz: (n: number) => string;
  /** Tutarın yerine: stoktaki hiçbir ürünün alış maliyeti yok (`adet` null: metre ya da kg'lı ürün var, adetle toplanmaz) */
  degerYok: string;
  degerHesaplanamaz: (n: number, adet: number | null) => string;
  eksiDegerde: (n: number) => string;
  degerSutun: string;
  satirMaliyetsiz: string;
  satirEksi: string;
  // Liste
  suzgecEtiket: string;
  suzgec: Record<StokSuzgeci, string>;
  /** Az kalan süzgeci seçiliyken: mağazanın varsayılan eşiği ve ürünün kendi eşiği */
  azAciklama: (esik: number) => string;
  /** Satırda ürüne geçen eşik (az kalan süzgecinde ve eşiği varsayılandan farklı üründe); 0: hiç az kalan sayılmaz */
  satirEsigi: (esik: number) => string;
  /** Mağazanın varsayılan az kalan eşiği (yazan: Ürünler'i yöneten) */
  azVarsayilan: {
    etiket: string;
    aciklama: string;
    kaydet: string;
    kaydediliyor: string;
    gecersiz: string;
    /** Kutunun altında: ürünün kendi eşiği nereden yazılır */
    urunIpucu: string;
  };
  durum: Record<StokDurumu, string>;
  araEtiket: string;
  araYerTutucu: string;
  ara: string;
  temizle: string;
  urunSayisi: (n: number) => string;
  sayfa: (s: number, t: number) => string;
  onceki: string;
  sonraki: string;
  bos: string;
  bosAciklama: string;
  bilinmeyen: (id: number) => string;
  bilinmeyenAciklama: string;
  arsiv: string;
  skuKisa: string;
  miktarSutun: string;
  // İndirme (başlıktaki düğme; dosya src/lib/perakende/stok-ozeti-kitap.ts)
  indir: string;
  indiriliyor: string;
  /** İndirme reddedilince (liste sınırdan uzun, özet yok, öteki ret) */
  indirHatasi: { cok_buyuk: string; ozet_yok: string; genel: string };
  dosya: {
    /** Dosya adının eki ("stok-ozeti"); deneme özetinde ayrıca `denemeEki` */
    adEki: string;
    denemeEki: string;
    /** İlk satır: neyin listesi (ürün sayısı, şube, süzgeç, arama, seçiliyse yer); deneme özetinde başta `deneme` */
    baslik: (urun: number, sube: string, suzgec: string, arama: string, yer?: string | null) => string;
    deneme: string;
    sutun: { urun: string; nitelik: string; barkod: string; sku: string; miktar: string; birim: string; durum: string; esik: string; an: string; deger: (para: string) => string; maliyet: (para: string) => string };
  };
}

const NEDEN_TR: Record<string, string> = { gun_sonu: "gün sonu", belge: "belge uygulaması", deneme_bitti: "deneme bitti" };
const NEDEN_EN: Record<string, string> = { gun_sonu: "end of day", belge: "document applied", deneme_bitti: "training ended" };

const sayi = (n: number, yerel: string) => n.toLocaleString(yerel);
/** İngilizcede sayı ve sözün tekili ya da çoğulu ("1 product", "2 products"; mal kabulün metinleriyle aynı kural) */
const cogul = (n: number, tek: string, cok: string) => `${sayi(n, "en-GB")} ${n === 1 ? tek : cok}`;

/** Eksiye düşen ürünlerin bir kısmı iç depodayken (ya da oraya girecekken) malı hiçbir yerde görünmeyen `n` ürüne ne yapılacağı */
const caresizTr = (n: number) => (n > 0 ? ` Kalan ${sayi(n, "tr-TR")} ürün için gelen malın mal kabulünü tamamlayın ya da ürünleri sayın.` : "");
const caresizEn = (n: number) => (n > 0 ? ` For the other ${n === 1 ? "product" : cogul(n, "product", "products")}, complete the goods receipt for what arrived, or count ${n === 1 ? "the product" : "them"}.` : "");

const TR: StokOzetiMetinleri = {
  baslik: "Stok özeti",
  aciklama: (sube) => `${sube} mağazasında kasanın son bildirdiği stok: kalan, tükenen ve eksiye düşen ürünler.`,
  tumuSecili: "Stok özeti tek mağazada açılır: üstten mağazayı seçin.",
  kafeSubesi: "Bu şube mağaza değil: stok özeti yalnız mağaza şubesinde tutulur.",
  stokKapali: "Bu mağazada stok kapalı: şube ayarlarında Stok özelliğini açın.",
  subesiz: "Hesabınızda şube yok: mağaza ekranları yalnız şubesi seçilmiş hesapla açılır. Yöneticiden şubenizi seçmesini isteyin.",
  acilamadi: "Stok özeti açılamadı: sayfayı yenileyin.",
  ozetYok: "Kasa henüz stok özeti göndermedi",
  ozetYokAciklama: "Kasa stok özetini gün sonunda ve bir sayımı ya da mal kabulü uyguladığında gönderir; ilk özet gelince burada görünür.",
  gercekYok: "Kasa henüz gerçek stok özeti göndermedi",
  gercekYokAciklama: "Yalnız kasanın deneme kipindeki özeti var: Deneme kipi sekmesinde görünür, gerçek stoğa karışmaz.",
  denemeYok: "Kasanın deneme kipinde özeti yok",
  denemeYokAciklama: "Kasa gerçek stok özeti gönderince deneme kipinin özeti silinir. Gerçek stok sekmesinde kasanın son özeti görünür.",
  sekmeEtiket: "Hangi özet",
  sekme: { gercek: "Gerçek stok", deneme: "Deneme kipi" },
  denemeNotu: "Kasanın deneme kipindeki özeti: gerçek stok değildir, gerçek özete karışmaz.",
  kasaOzeti: (an, neden) => `Kasanın stok özeti en son: ${an} (${neden})`,
  neden: NEDEN_TR,
  disarida: (n) => `Kasada ${sayi(n, "tr-TR")} stoklu ürün bu mağazanın ürünleriyle eşleşmedi: özete girmedi.`,
  ozetteOlmayan: (n) => `${sayi(n, "tr-TR")} ürün kasanın son özetinde yok (özetten sonra eklenmiş olabilir).`,
  sonSayim: (an, kategori, bolum) => `Son sayım: ${an}${bolum ? " (bölüm sayımı)" : kategori ? " (kategori sayımı)" : ""}`,
  sonSayimYok: "Henüz onaylanmış sayım yok",
  sonSayimiAc: "Sayımı aç",
  acilisYapildi: "Açılış sayımı yapıldı",
  acilisYok: "Açılış sayımı henüz yapılmadı",
  eksiUyarisi: (n, depoda) =>
    depoda
      ? `Mağaza'da ${sayi(n, "tr-TR")} ürün eksiye düştü; ${depoda < n ? `${sayi(depoda, "tr-TR")} ürün ` : n > 1 ? "hepsi " : ""}iç depoda var. Satış hep Mağaza'nın stoğundan düşer ve durmaz: iç depodaki ürünleri depo transferiyle Mağaza'ya taşıyın.${caresizTr(n - depoda)}`
      : `Mağaza'da ${sayi(n, "tr-TR")} ürün eksiye düştü. Satış durmaz: gelen malın mal kabulünü tamamlayın ya da ürünleri sayın.`,
  eksiBekleyen: (n, cumle, kalan, depoda, depoyaGelen = 0) => {
    const bas = `Mağaza'da ${sayi(n, "tr-TR")} ürün eksiye düştü. ${cumle}.`;
    const caresiz = kalan - depoda - depoyaGelen;
    if (depoyaGelen)
      return [
        bas,
        `Kasa uygulayınca ${depoyaGelen === n ? "" : `iç depoya girecek ${sayi(depoyaGelen, "tr-TR")} ürünü `}depo transferiyle Mağaza'ya taşıyın.`,
        ...(depoda ? [`Şimdiden iç depoda olan ${sayi(depoda, "tr-TR")} ürünü de depo transferiyle taşıyın.`] : []),
      ].join(" ") + caresizTr(caresiz);
    if (depoda) return `${bas} Ondan sonra da eksi kalan ${sayi(depoda, "tr-TR")} ürün iç depoda var: depo transferiyle Mağaza'ya taşıyın.${caresizTr(caresiz)}`;
    return kalan ? `${bas} Ondan sonra da eksi kalan ${sayi(kalan, "tr-TR")} ürün için gelen malın mal kabulünü tamamlayın ya da ürünleri sayın.` : bas;
  },
  eksiListesi: "Eksiye düşenleri göster",
  depoTransferi: "Depo transferi",
  sayac: { urun: "Ürün", kalan: "Stokta", tukenen: "Tükenen", eksi: "Eksiye düşen" },
  bilinmeyenSayisi: (n) => `${sayi(n, "tr-TR")} bilinmeyen ürün`,
  arsivSayisi: (n) => `${sayi(n, "tr-TR")} arşivdeki ürün`,
  degerBaslik: "Stoğun değeri",
  degerAciklama: "Alış maliyetiyle, stokta olan ürünler. Yalnız yönetici görür.",
  maliyetsiz: (n) => `Maliyeti girilmemiş ${sayi(n, "tr-TR")} ürün değere girmedi.`,
  degerYok: "Hesaplanamadı",
  degerHesaplanamaz: (n, adet) => `Stoktaki ${sayi(n, "tr-TR")} ürünün${adet === null ? "" : ` (${sayi(adet, "tr-TR")} adet)`} alış maliyeti girilmemiş. Alış maliyeti girilince değer hesaplanır.`,
  eksiDegerde: (n) => `Eksiye düşen ${sayi(n, "tr-TR")} ürün değere katılmadı.`,
  degerSutun: "Değer",
  satirMaliyetsiz: "Maliyet yok",
  satirEksi: "Değere katılmaz",
  suzgecEtiket: "Stok durumu",
  suzgec: { tumu: "Tümü", az: "Az kalan", tukenen: "Tükenen", eksi: "Eksiye düşen" },
  azAciklama: (esik) => `Stokta ${sayi(esik, "tr-TR")} ya da daha az kalan ürünler; kendi eşiği yazılmış ürün kendi eşiğiyle. Tükenenler kendi süzgecinde.`,
  satirEsigi: (esik) => (esik > 0 ? `Az kalan eşiği: ${sayi(esik, "tr-TR")}` : "Az kalan sayılmaz"),
  azVarsayilan: {
    etiket: "Mağazanın az kalan eşiği",
    aciklama: "Kendi eşiği yazılmamış ürün stokta bu kadar ya da daha az kalınca az kalan sayılır.",
    kaydet: "Kaydet",
    kaydediliyor: "Kaydediliyor…",
    gecersiz: `${MAGAZA_AZ_ESIGI_EN_AZ} ile ${MAGAZA_AZ_ESIGI_EN_COK} arasında tam sayı yazın.`,
    urunIpucu: "Tek ürünün eşiği ürünün sayfasındaki Az kalan eşiği alanından, çok ürününki Ürünler listesindeki toplu işlemden yazılır.",
  },
  durum: { kalan: "Stokta", tukenen: "Tükendi", eksi: "Eksiye düştü" },
  araEtiket: "Ürün ara",
  araYerTutucu: "Ad, barkod ya da stok kodu",
  ara: "Ara",
  temizle: "Aramayı temizle",
  urunSayisi: (n) => `${sayi(n, "tr-TR")} ürün`,
  sayfa: (s, t) => `Sayfa ${s} / ${t}`,
  onceki: "Önceki",
  sonraki: "Sonraki",
  bos: "Bu süzgeçte ürün yok",
  bosAciklama: "Aramayı ya da süzgeci değiştirin.",
  bilinmeyen: (id) => `Bilinmeyen ürün (#${id})`,
  bilinmeyenAciklama: "Kasanın özetinde var, bu mağazanın ürünlerinde yok",
  arsiv: "Arşivde",
  skuKisa: "Stok kodu",
  miktarSutun: "Miktar",
  indir: "Listeyi indir",
  indiriliyor: "Liste hazırlanıyor…",
  indirHatasi: {
    cok_buyuk: `Liste ${sayi(STOK_DOSYA_EN_COK, "tr-TR")} satırdan uzun: indirmek için süzgeçle ya da aramayla daraltın.`,
    ozet_yok: "Kasa henüz stok özeti göndermedi: indirilecek liste yok.",
    genel: "Liste indirilemedi: sayfayı yenileyip yeniden deneyin.",
  },
  dosya: {
    adEki: "stok-ozeti",
    denemeEki: "deneme",
    baslik: (urun, sube, suzgec, arama, yer) => [`Stok özeti: ${sube}`, yer, suzgec, arama ? `arama "${arama}"` : null, `${sayi(urun, "tr-TR")} ürün`].filter(Boolean).join(" · "),
    deneme: "DENEME KİPİ: kasanın deneme kipindeki özeti, gerçek stok değildir",
    sutun: {
      urun: "Ürün",
      nitelik: "Nitelikler",
      barkod: "Barkod",
      sku: "Stok kodu",
      miktar: "Miktar",
      birim: "Birim",
      durum: "Durum",
      esik: "Az kalan eşiği",
      an: "Özetin anı",
      deger: (para) => `Değer (${para})`,
      maliyet: (para) => `Alış maliyeti (${para})`,
    },
  },
};

const EN: StokOzetiMetinleri = {
  baslik: "Stock summary",
  aciklama: (sube) => `Stock last reported by the till at ${sube}: in stock, sold out and below zero.`,
  tumuSecili: "The stock summary is for one store at a time: choose the store at the top.",
  kafeSubesi: "This branch isn't a store: the stock summary is only kept for store branches.",
  stokKapali: "Stock is turned off for this store: turn on Stock in the branch settings.",
  subesiz: "Your account has no branch: store screens open only for an account with a branch. Ask an administrator to set your branch.",
  acilamadi: "The stock summary could not be opened: reload the page.",
  ozetYok: "The till has not sent a stock summary yet",
  ozetYokAciklama: "The till sends its stock summary at the end of the day and when it applies a count or a receipt; the first one will show here.",
  gercekYok: "The till has not sent a live stock summary yet",
  gercekYokAciklama: "There is only a summary from the till's training mode: see the Training mode tab. It is kept apart from live stock.",
  denemeYok: "No training-mode summary from the till",
  denemeYokAciklama: "The training-mode summary is cleared when the till sends a live stock summary. See the Live stock tab for the till's latest summary.",
  sekmeEtiket: "Which summary",
  sekme: { gercek: "Live stock", deneme: "Training mode" },
  denemeNotu: "Summary from the till's training mode: this is not live stock and it is kept apart from it.",
  kasaOzeti: (an, neden) => `Till's latest stock summary: ${an} (${neden})`,
  neden: NEDEN_EN,
  disarida: (n) => `${cogul(n, "stocked item on the till did not", "stocked items on the till did not")} match this store's products and ${n === 1 ? "is" : "are"} not in the summary.`,
  ozetteOlmayan: (n) => `${cogul(n, "product is", "products are")} not in the till's latest summary (${n === 1 ? "it" : "they"} may have been added after it).`,
  sonSayim: (an, kategori, bolum) => `Last count: ${an}${bolum ? " (section count)" : kategori ? " (category count)" : ""}`,
  sonSayimYok: "No approved count yet",
  sonSayimiAc: "Open the count",
  acilisYapildi: "Opening count done",
  acilisYok: "Opening count not done yet",
  eksiUyarisi: (n, depoda) => {
    const bas = cogul(n, "product is", "products are") + " below zero on the Shop floor";
    if (!depoda) return `${bas}. Sales don't stop: complete the goods receipt for what arrived, or count ${n === 1 ? "the product" : "them"}.`;
    return `${bas}; ${depoda === n ? (n === 1 ? "it is" : "all of them are") : `${sayi(depoda, "en-GB")} of them ${depoda === 1 ? "is" : "are"}`} in the stockroom. Sales always come out of the Shop floor stock and don't stop: move the stockroom items to the Shop floor with a stock transfer.${caresizEn(n - depoda)}`;
  },
  eksiBekleyen: (n, cumle, kalan, depoda, depoyaGelen = 0) => {
    const bas = `${cogul(n, "product is", "products are")} below zero on the Shop floor. ${cumle}.`;
    const caresiz = kalan - depoda - depoyaGelen;
    const onu = (x: number) => (x === 1 ? "it" : "them");
    if (depoyaGelen)
      return [
        bas,
        `After that, ${depoyaGelen === n ? "" : `${cogul(depoyaGelen, "product", "products")} will be in the stockroom: `}move ${onu(depoyaGelen)} to the Shop floor with a stock transfer.`,
        ...(depoda ? [`${cogul(depoda, "product is", "products are")} already in the stockroom: move ${onu(depoda)} with a stock transfer too.`] : []),
      ].join(" ") + caresizEn(caresiz);
    if (depoda) return `${bas} After that, ${cogul(depoda, "product is", "products are")} still below zero and in the stockroom: move ${depoda === 1 ? "it" : "them"} to the Shop floor with a stock transfer.${caresizEn(caresiz)}`;
    return kalan ? `${bas} After that, ${cogul(kalan, "product is", "products are")} still below zero: complete the goods receipt for what arrived, or count ${kalan === 1 ? "the product" : "them"}.` : bas;
  },
  eksiListesi: "Show products below zero",
  depoTransferi: "Stock transfers",
  sayac: { urun: "Products", kalan: "In stock", tukenen: "Sold out", eksi: "Below zero" },
  bilinmeyenSayisi: (n) => cogul(n, "unknown product", "unknown products"),
  arsivSayisi: (n) => cogul(n, "archived product", "archived products"),
  degerBaslik: "Stock value",
  degerAciklama: "At purchase cost, items in stock. Only administrators see this.",
  maliyetsiz: (n) => `${cogul(n, "product without a purchase cost is", "products without a purchase cost are")} not in the value.`,
  degerYok: "Can't be worked out",
  degerHesaplanamaz: (n, adet) => `${cogul(n, "product", "products")} in stock${adet === null ? "" : ` (${cogul(adet, "unit", "units")})`} ${n === 1 ? "has" : "have"} no purchase cost. The value is worked out once costs are entered.`,
  eksiDegerde: (n) => `${cogul(n, "product below zero is", "products below zero are")} left out of the value.`,
  degerSutun: "Value",
  satirMaliyetsiz: "No cost",
  satirEksi: "Not in value",
  suzgecEtiket: "Stock status",
  suzgec: { tumu: "All", az: "Low stock", tukenen: "Sold out", eksi: "Below zero" },
  azAciklama: (esik) => `Products with ${sayi(esik, "en-GB")} or fewer left; a product with its own threshold uses that. Sold-out products have their own filter.`,
  satirEsigi: (esik) => (esik > 0 ? `Low-stock threshold: ${sayi(esik, "en-GB")}` : "Never counted as low"),
  azVarsayilan: {
    etiket: "Store's low-stock threshold",
    aciklama: "A product without its own threshold counts as low stock at this many left or fewer.",
    kaydet: "Save",
    kaydediliyor: "Saving…",
    gecersiz: `Enter a whole number from ${MAGAZA_AZ_ESIGI_EN_AZ} to ${MAGAZA_AZ_ESIGI_EN_COK}.`,
    urunIpucu: "Set one product's threshold in the Low-stock threshold field on its page, or many at once with a bulk change in the Products list.",
  },
  durum: { kalan: "In stock", tukenen: "Sold out", eksi: "Below zero" },
  araEtiket: "Search products",
  araYerTutucu: "Name, barcode or SKU",
  ara: "Search",
  temizle: "Clear search",
  urunSayisi: (n) => cogul(n, "product", "products"),
  sayfa: (s, t) => `Page ${s} of ${t}`,
  onceki: "Previous",
  sonraki: "Next",
  bos: "No products in this filter",
  bosAciklama: "Change the search or the filter.",
  bilinmeyen: (id) => `Unknown product (#${id})`,
  bilinmeyenAciklama: "In the till's summary but not in this store's products",
  arsiv: "Archived",
  skuKisa: "SKU",
  miktarSutun: "Quantity",
  indir: "Download list",
  indiriliyor: "Preparing the list…",
  indirHatasi: {
    cok_buyuk: `The list is longer than ${sayi(STOK_DOSYA_EN_COK, "en-GB")} rows: narrow it with a filter or a search to download it.`,
    ozet_yok: "The till has not sent a stock summary yet: there is no list to download.",
    genel: "The list could not be downloaded: reload the page and try again.",
  },
  dosya: {
    adEki: "stock-summary",
    denemeEki: "training",
    baslik: (urun, sube, suzgec, arama, yer) => [`Stock summary: ${sube}`, yer, suzgec, arama ? `search "${arama}"` : null, cogul(urun, "product", "products")].filter(Boolean).join(" · "),
    deneme: "TRAINING MODE: summary from the till's training mode, not live stock",
    sutun: {
      urun: "Product",
      nitelik: "Attributes",
      barkod: "Barcode",
      sku: "SKU",
      miktar: "Quantity",
      birim: "Unit",
      durum: "Status",
      esik: "Low-stock threshold",
      an: "Summary time",
      deger: (para) => `Value (${para})`,
      maliyet: (para) => `Purchase cost (${para})`,
    },
  },
};

export const stokOzetiMetin = katalog<StokOzetiMetinleri>("stok özeti", { tr: TR, en: EN });

/** Dilin metinleri; tanınmayan dil Türkçe */
export function stokOzetiMetinleri(dil: string | null | undefined): StokOzetiMetinleri {
  return stokOzetiMetin(dil);
}

/** Sekme başlığı (seçili şubenin dilinde) */
export function stokOzetiSayfaBasligi(sube: { locale?: string | null } | null | undefined): string {
  return stokOzetiMetinleri(sube?.locale === "en" ? "en" : "tr").baslik;
}
