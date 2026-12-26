/**
 * Menünün kaynağının sözleri (docs/ASILPOS.md › Kasanın menü ucu): kip adları ve seçenekleri (pos-menu.ts), kasanın geçiş raporu
 * (gecis-raporu.ts) ve Şube ayarları'ndaki kart. İşlem geçmişine Türkçe ad yazılır. Kasadaki düğmeler Türkçede kasada yazdığı
 * gibidir (src/lib/asilpos/kasa-yollari.ts); İngilizcede düğmenin ne dediği yazılır
 */

import { hataTablosu } from "@/lib/dil/hata-kalip";
import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

import { KASA_PANELE_GECIS } from "../asilpos/kasa-yollari";

/** Kasada ne yapılacağı, cümle içinde: "kasada Yönetim › … › "Menüyü panelden almayı dene"ye basın …" */
const DENE_EN = "at the till, in its admin screen under Website and Asil panel, press “Try taking the menu from the panel” (on an older till “Try switching to the panel”; an up-to-date till also sends the report by itself)";

export const menuKaynagiMetinleri = katalog("menünün kaynağı", {
  tr: {
    kip: {
      panel: "Asil yönetim paneli",
      karmaSite: "laffogato.net ve Asil yönetim paneli (geçiş dönemi)",
      karma: "Kasa ve Asil yönetim paneli (geçiş dönemi)",
      siteSite: "laffogato.net (bugünkü gibi)",
      site: "Kasa (bugünkü gibi)",
    },
    secenek: {
      siteSite: "Kasa ürünleri ve fiyatları bugünkü gibi laffogato.net'ten alır.",
      site: "Ürünler ve fiyatlar bugünkü gibi kasada tutulur.",
      karma: "Kasa, panelden eklenen ürünleri de alır; sitedeki ürünler eskisi gibi siteden gelir. Kasa bunu güncel sürümdeyse ve gün kapalıyken uygular.",
      panelSite:
        "Kasa ürünleri ve fiyatları yalnız Asil yönetim panelinden alır. Kasa bunu gün kapalıyken uygular: güncel kasa engel yoksa kendiliğinden geçer; eski kasada yetkili kullanıcı \"Panele geç\"e basar.",
      panel: "Ürünler ve fiyatlar Asil yönetim panelinde tutulur; şubenin kasası güncel sürümdeyse menüyü buradan alır.",
    },
    sayi: {
      eslesen: "Panelle eşlenen",
      alanFarki: "Fiyatı, KDV'si, adı ya da kategorisi farklı olan",
      kasadaVar: "Kasada var, panelde yok",
      eskiSite: "Kasada kalmış eski site ürünü",
      paneldeVar: "Panelde var, kasada yok",
      cakisan: "Aynı site ürününe iki kez bağlı",
      yerel: "Yalnız kasada",
      zatenPanel: "Zaten panelden gelen",
    },
    satir: {
      eslesen: "Eşlendi",
      "alan-farki": "Bilgisi farklı",
      "kasada-var": "Kasada var, panelde yok",
      "eski-site": "Eski site ürünü",
      "panelde-var": "Kasada açılacak",
      cakisan: "İki kez bağlı",
      yerel: "Yalnız kasada",
    } as Readonly<Record<string, string>>,
    sure: { dakika: (n: number) => `${n} dakika`, saat: (n: number) => `${n} saat`, gun: (n: number) => `${n} gün` },
    kart: {
      baslik: "Menünün kaynağı",
      aciklama: (sube: string) => `${sube} kasasının ürünleri ve fiyatları nereden aldığı. Bu şubenin ayarıdır; öbür şubeyi etkilemez.`,
      secili: "Panelde seçili olan",
      gecerli: "Kasada şu an geçerli olan",
      bilinmiyorSite: "Bilinmiyor: kasa menüyü panelden hiç istemedi (menü siteden geldiği sürece istemez, ya da kasa güncel sürümde değil).",
      bilinmiyor: "Bilinmiyor: kasa menüyü panelden hiç istemedi (kasa kurulu değil ya da güncel değil).",
      ayni: "Aynı",
      bekliyorPanel: "Kasa gün kapanınca geçer (eski kasada \"Panele geç\" bekleniyor)",
      bekliyorSite: "Kasa en geç 10 dakika içinde bırakır",
      bekliyorKarma: "Kasa gün kapanınca uygular",
      sonBildirim: (an: string) => ` · son bildirim ${an}`,
      isaretGuncel: "Kasa menünün son hâlini aldı.",
      isaretEski: "Kasa menünün son hâlini henüz almadı (en geç 10 dakika).",
      /** Geçiş döneminin adı balonla: "laffogato.net ve Asil yönetim paneli (" + terim + ")" */
      karmaOnu: "laffogato.net ve Asil yönetim paneli (",
      gecisDonemi: "geçiş dönemi",
      raporOnu: "Kasanın ",
      raporTerimi: "geçiş raporu",
      raporYok:
        "Rapor yok. Şube geçiş dönemindeyken güncel kasa raporu kendiliğinden çıkarıp buraya gönderir (gün açılınca ilk menü çekiminden sonra ve en geç 20 saatte bir; eski kasada Yönetim › Site ve Asil paneli › \"Panele geçişi dene\"ye basılır). Kasa hiçbir şeyi değiştirmeden karşılaştırır.",
      engel: (_n: number) => "engel",
      engelYok: "Engel yok",
      once: (an: string, sure: string) => `${an} (${sure} önce)`,
      eski: "Eski",
      menuDegisti: "Rapordan sonra menü değişti; kasa geçmeden önce raporu yeniden çıkarır.",
      panelIcin: "Menüyü tamamen panelden almak için",
      suAn: "(şu an)",
      tamam: "Tamam",
      degisti: (sube: string, kip: string) => `${sube}: menünün kaynağı ${kip}`,
      ogrenirPanel: "Kasa en geç 10 dakika içinde öğrenir; gün kapanınca engel yoksa kendiliğinden geçer.",
      urunEkleyin: "Ürünleri Ürünler sayfasından bu şubeye ekleyin.",
      ogrenir: "Kasa en geç 10 dakika içinde öğrenir.",
    },
    eylem: {
      karma: "Geçiş dönemine al",
      karmaGeriBaslik: "Geçiş dönemine geri alınsın mı?",
      karmaGeri:
        "Kasa gün kapanınca menüyü yeniden siteden almaya başlar (panelden gelen ürünler yeniden siteye bağlanır; satırlar ve satışlar aynı kalır). Acil durumda kasada Yönetim › Site ve Asil paneli › \"Menüyü yine siteden al\" (eski kasada \"Menüyü yeniden siteden al\") hemen döner.",
      karmaBaslik: "Geçiş dönemine alınsın mı?",
      karmaMetin:
        "Kasa, panelden bu şubeye eklenen ürünleri de alır; sitedeki ürünler eskisi gibi siteden gelir. Kasa bunu güncel sürümdeyse ve gün kapalıyken uygular. Bu dönemde güncel kasa geçiş raporunu kendiliğinden çıkarıp buraya gönderir (eski kasada \"Panele geçişi dene\" ile).",
      panel: "Menüyü tamamen panelden al",
      panelBaslik: "Menünün kaynağı Asil yönetim paneli olsun mu?",
      panelSitesiz:
        "Şubenin ürünleri ve fiyatları Asil yönetim panelinde tutulur (Ürünler › Yeni ürün › Hangi şubede satılacak). Şubenin kasası henüz kurulmadı; güncel sürümle kurulan kasa menüyü buradan alır. Geri almak için \"Menüyü yine kasadan al\".",
      panelMetin:
        "Kasa bunu gün kapalıyken uygular: güncel kasa gün kapanınca raporu yeniden çıkarır ve engel yoksa kendiliğinden geçer (eski kasada yetkili kullanıcı Yönetim › Site ve Asil paneli › \"Panele geç\"e basar). Engel çıkarsa geçmez. Sonra ürünler, adlar ve fiyatlar yalnız buradan gelir. Geri almak için \"Geçiş dönemine al\".",
      site: "Menüyü yine siteden al",
      siteBaslik: "Menü yeniden yalnız siteden mi gelsin?",
      siteMetin: "Kasa panelden menü istemeyi hemen bırakır; ürünler ve fiyatlar bugünkü gibi laffogato.net'ten gelir. Panelden gelmiş ürünler kasada kalır ve satılır.",
      kasa: "Menüyü yine kasadan al",
      kasaBaslik: "Menü yeniden kasada mı tutulsun?",
      kasaMetin: "Kasa panelden menü istemeyi hemen bırakır; ürünler ve fiyatlar bugünkü gibi kasada tutulur.",
    },
  },
  en: {
    kip: {
      panel: "Asil admin panel",
      karmaSite: "laffogato.net and the Asil admin panel (transition period)",
      karma: "Till and the Asil admin panel (transition period)",
      siteSite: "laffogato.net (as today)",
      site: "Till (as today)",
    },
    secenek: {
      siteSite: "The till takes products and prices from laffogato.net, as today.",
      site: "Products and prices are kept at the till, as today.",
      karma: "The till also takes products added in the panel; products on the website still come from the website. The till applies this if it is up to date and the day is closed.",
      panelSite:
        "The till takes products and prices only from the Asil admin panel. It applies this while the day is closed: an up-to-date till switches by itself if there is no blocker; on an older till an authorised user presses “Switch to the panel”.",
      panel: "Products and prices are kept in the Asil admin panel; the branch’s till takes the menu from here if it is up to date.",
    },
    sayi: {
      eslesen: "Matched with the panel",
      alanFarki: "Different price, VAT, name or category",
      kasadaVar: "At the till, not in the panel",
      eskiSite: "Old website product left at the till",
      paneldeVar: "In the panel, not at the till",
      cakisan: "Linked twice to the same website product",
      yerel: "Only at the till",
      zatenPanel: "Already from the panel",
    },
    satir: {
      eslesen: "Matched",
      "alan-farki": "Details differ",
      "kasada-var": "At the till, not in the panel",
      "eski-site": "Old website product",
      "panelde-var": "Will be added at the till",
      cakisan: "Linked twice",
      yerel: "Only at the till",
    },
    sure: { dakika: (n) => cogul(n, "minute", "minutes"), saat: (n) => cogul(n, "hour", "hours"), gun: (n) => cogul(n, "day", "days") },
    kart: {
      baslik: "Menu source",
      aciklama: (sube) => `Where the till in ${sube} takes its products and prices from. This setting belongs to this branch; it doesn’t affect the other branches.`,
      secili: "Selected in the panel",
      gecerli: "In use at the till now",
      bilinmiyorSite: "Unknown: the till has never asked the panel for the menu (it doesn’t ask while the menu comes from the website, or the till isn’t up to date).",
      bilinmiyor: "Unknown: the till has never asked the panel for the menu (no till is set up, or it isn’t up to date).",
      ayni: "Same",
      bekliyorPanel: "The till switches when the day is closed (an older till waits for “Switch to the panel”)",
      bekliyorSite: "The till stops within 10 minutes",
      bekliyorKarma: "The till applies it when the day is closed",
      sonBildirim: (an) => ` · last report ${an}`,
      isaretGuncel: "The till has the latest version of the menu.",
      isaretEski: "The till doesn’t have the latest version of the menu yet (within 10 minutes).",
      karmaOnu: "laffogato.net and the Asil admin panel (",
      gecisDonemi: "transition period",
      raporOnu: "The till’s ",
      raporTerimi: "transition report",
      raporYok:
        "No report. While the branch is in the transition period, an up-to-date till makes the report by itself and sends it here (after the first menu update when the day opens, and at least every 20 hours; on an older till, press “Try switching to the panel” in its admin screen under Website and Asil panel). The till compares without changing anything.",
      engel: (n) => (n === 1 ? "blocker" : "blockers"),
      engelYok: "No blockers",
      once: (an, sure) => `${an} (${sure} ago)`,
      eski: "Old",
      menuDegisti: "The menu has changed since the report; the till makes the report again before it switches.",
      panelIcin: "To take the menu only from the panel",
      suAn: "(now)",
      tamam: "OK",
      degisti: (sube, kip) => `${sube}: menu source is now ${kip}`,
      ogrenirPanel: "The till finds out within 10 minutes; when the day is closed it switches by itself if there is no blocker.",
      urunEkleyin: "Add products to this branch on the Products page.",
      ogrenir: "The till finds out within 10 minutes.",
    },
    eylem: {
      karma: "Start the transition period",
      karmaGeriBaslik: "Go back to the transition period?",
      karmaGeri:
        "When the day is closed, the till starts taking the menu from the website again (products from the panel are linked to the website again; rows and sales stay the same). In an emergency, “Take the menu from the website again” in the till’s admin screen, under Website and Asil panel, goes back straight away.",
      karmaBaslik: "Start the transition period?",
      karmaMetin:
        "The till also takes products added to this branch in the panel; products on the website still come from the website. The till applies this if it is up to date and the day is closed. In this period an up-to-date till makes the transition report by itself and sends it here (on an older till, with “Try switching to the panel”).",
      panel: "Take the menu only from the panel",
      panelBaslik: "Should the Asil admin panel be the menu source?",
      panelSitesiz:
        "The branch’s products and prices are kept in the Asil admin panel (Products › New product › branches where it is sold). The branch has no till yet; a till set up with an up-to-date version takes the menu from here. To go back, use “Take the menu from the till again”.",
      panelMetin:
        "The till applies this while the day is closed: an up-to-date till makes the report again when the day is closed and switches by itself if there is no blocker (on an older till, an authorised user presses “Switch to the panel” in its admin screen, under Website and Asil panel). If there is a blocker, it doesn’t switch. After that, products, names and prices come only from here. To go back, use “Start the transition period”.",
      site: "Take the menu from the website again",
      siteBaslik: "Should the menu come only from the website again?",
      siteMetin: "The till stops asking the panel for the menu straight away; products and prices come from laffogato.net, as today. Products that came from the panel stay at the till and can be sold.",
      kasa: "Take the menu from the till again",
      kasaBaslik: "Should the menu be kept at the till again?",
      kasaMetin: "The till stops asking the panel for the menu straight away; products and prices are kept at the till, as today.",
    },
  },
});

/** Kip yazımının retleri: seçilemeyen kip ve `panel`in rapor şartı (panelKipiEngeli). Eylem Türkçesini atar, ekran okuyanın dilinde gösterir */
export const menuKaynagiRet = katalog("menünün kaynağı retleri", {
  tr: {
    panelKurulu: "Bu şubenin kasası kurulu ve ürünleri kasada; kurulu kasanın Asil yönetim paneline geçişi ayrı adımda gelecek.",
    sitesiz: "Bu şubede geçiş dönemi yok: menü doğrudan Asil yönetim paneline alınır.",
    sitesizKurulu: "Bu şubede geçiş dönemi yok.",
    onceKarma: "Önce geçiş dönemine alın (\"Geçiş dönemine al\" düğmesi): kasa karşılaştırma raporunu yalnız geçiş döneminde çıkarır.",
    raporYok: `Kasanın karşılaştırma raporu yok: ${KASA_PANELE_GECIS.dene}; rapor buraya gelir.`,
    raporKarmaDegil: `Son rapor kasa geçiş dönemindeyken çıkarılmamış: ${KASA_PANELE_GECIS.dene}.`,
    eskiDakika: (n: number) => `Kasanın son raporu ${n} dakika önce geldi; çok eski. Yeniden deneyin: ${KASA_PANELE_GECIS.dene}.`,
    eskiSaat: (n: number) => `Kasanın son raporu ${n} saat önce geldi; çok eski. Yeniden deneyin: ${KASA_PANELE_GECIS.dene}.`,
    eskiGun: (n: number) => `Kasanın son raporu ${n} gün önce geldi; çok eski. Yeniden deneyin: ${KASA_PANELE_GECIS.dene}.`,
    engelli: (n: number) => `Kasanın raporunda ${n} engel var. Önce panelde düzeltin, sonra ${KASA_PANELE_GECIS.dene}.`,
  },
  en: {
    panelKurulu: "This branch has a till and its products are kept there; moving a till that is already set up to the Asil admin panel will come as a separate step.",
    sitesiz: "This branch has no transition period: the menu moves straight to the Asil admin panel.",
    sitesizKurulu: "This branch has no transition period.",
    onceKarma: "Start the transition period first (the “Start the transition period” button): the till makes the comparison report only in the transition period.",
    raporYok: `There is no comparison report from the till: ${DENE_EN}; the report then arrives here.`,
    raporKarmaDegil: `The last report wasn’t made during the till’s transition period: ${DENE_EN}.`,
    eskiDakika: (n) => `The till’s last report arrived ${cogul(n, "minute", "minutes")} ago; it is too old. Try again: ${DENE_EN}.`,
    eskiSaat: (n) => `The till’s last report arrived ${cogul(n, "hour", "hours")} ago; it is too old. Try again: ${DENE_EN}.`,
    eskiGun: (n) => `The till’s last report arrived ${cogul(n, "day", "days")} ago; it is too old. Try again: ${DENE_EN}.`,
    engelli: (n) => `There ${n === 1 ? "is" : "are"} ${cogul(n, "blocker", "blockers")} in the till’s report. Fix them in the panel first, then ${DENE_EN}.`,
  },
});
hataTablosu(menuKaynagiRet);
