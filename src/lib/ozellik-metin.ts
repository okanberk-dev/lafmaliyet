/**
 * Şube özelliklerinin ekrandaki sözleri (docs/DIL.md; docs/SUBE.md › Şube özellikleri): Şube ayarları › Özellikler kartı ve
 * özelliği açıp kapatmanın retleri. Özelliğin Türkçe adı ve açıklaması kendi yerinde (branch-features.ts BRANCH_FEATURES,
 * sube-tipi.ts OZELLIK_KATALOGU); çevrilen ad yalnız gösterilir: kayda, karşılaştırmaya ve işlem geçmişine kimlik ve Türkçe ad
 */

import { hataTablosu } from "./dil/hata-kalip";
import { katalog } from "./dil/katalog";

export const ozellikMetin = katalog("özellikler", {
  tr: {
    grupAcik: (n: number) => `${n} açık`,
    bugunCalisiyor: "Bugün çalışıyor",
    acildi: (ozellik: string, sube: string) => `${ozellik} ${sube} şubesinde açıldı`,
    kapatildi: (ozellik: string, sube: string) => `${ozellik} ${sube} şubesinde kapatıldı`,
    baskaSubede: (sube: string) => `${sube} şubesinde açık; yalnız bir şubede olabilir. Önce oradan kapatın.`,
    baslik: "Özellikler",
    aciklama: "Şubede kullanılan işler. Kapalı olanın menüsü, ekranı ve bildirimi bu şube seçiliyken görünmez.",
    siradakiler: "“Bugün çalışıyor” yazmayanların seçimi saklanır; özellik kasaya eklenince bu şubede kendiliğinden açılır.",
  },
  en: {
    grupAcik: (n) => `${n} on`,
    bugunCalisiyor: "Works today",
    acildi: (ozellik, sube) => `${ozellik} turned on in ${sube}`,
    kapatildi: (ozellik, sube) => `${ozellik} turned off in ${sube}`,
    baskaSubede: (sube) => `On in ${sube}; only one branch can have it. Turn it off there first.`,
    baslik: "Features",
    aciklama: "What this branch uses. The menu item, screen and notifications of a feature that is off are hidden while this branch is selected.",
    siradakiler: "Where it doesn’t say “Works today”, your choice is saved; the feature turns on in this branch by itself once the till has it.",
  },
});

/** Özelliği açıp kapatmanın retleri (branch-features.ts featureChangeError, src/server/branch-features.ts); Türkçesi atılır, eylem isteğin diline çevirir */
export const ozellikRet = katalog("özellik retleri", {
  tr: {
    onlineKanal: "Online kanalın şube özelliği yok",
    kilitli: "Bu özellik panelden değiştirilemez",
    tipteYok: "Bu özellik bu şube türünde yok",
    subede: (ozellik: string, sube: string) => `${ozellik} ${sube} şubesinde açık; önce oradan kapatın (yalnız bir şubede olabilir)`,
    baskaSubede: (ozellik: string) => `${ozellik} başka bir şubede açık (yalnız bir şubede olabilir)`,
  },
  en: {
    onlineKanal: "The online channel has no branch features",
    kilitli: "This feature can’t be changed in the panel",
    tipteYok: "This type of branch doesn’t have this feature",
    // Türkçesinde iki ad yan yana olduğu için çözülürken yanlış yerden ayrılabilir: tek şubelik özelliğin adı tek sözcüktür
    subede: (ozellik, sube) => {
      const [ad, ...kalan] = `${ozellik} ${sube}`.split(" ");
      return `${ad} is on in ${kalan.join(" ")}; turn it off there first (only one branch can have it)`;
    },
    baskaSubede: (ozellik) => `${ozellik} is on in another branch (only one branch can have it)`,
  },
});
hataTablosu(ozellikRet);

/** Özelliklerin İngilizce açıklaması, kimliğiyle; Türkçesi listelerin kendisinde. Listede olan her kimliğin karşılığı vardır (tests/dil-sube-ayar.test.ts) */
export const OZELLIK_ACIKLAMA_EN: Readonly<Record<string, string>> = {
  karaoke: "The karaoke room: bookings, room timer, alarm and staff email. Only one branch can have it.",
  siparis: "Cafe orders from laffogato.net (app and web), with their alert sound and notification.",
  garson: "Table calls from the QR code on the table, with their alert sound and notification.",
  yemek_karti: "The Commissions & payouts screen, its warnings and its section in the morning email.",
  barkod: "Products are sold by scanning their barcode.",
  varyant: "Options of the same product, such as colour and size, are tracked with their own stock.",
  stok: "Product stock that goes down with sales and up with returns.",
  malkabul: "Incoming products are scanned into stock with a phone or a scanner.",
  sayim: "Products on the shelf are counted; the difference is recorded as a stock correction.",
  iade: "Sold products are returned with their receipt.",
  magazakredisi: "The value of a return is given to the customer as credit for their next purchase.",
  mobilpara: "Payment by M-Pesa: the transaction code is typed at the till; automatic confirmation comes later.",
  haricikart: "Card payments are taken on a terminal that isn’t connected to the till, and entered at the till as card.",
  musteri: "Sales are saved with the customer’s name and contact details.",
  kurumsal: "Sales to companies, with an invoice and at wholesale prices.",
  siparis_telefon: "Orders taken by phone or WhatsApp are opened at the till.",
  kurye: "Orders are sent to the customer by courier.",
  kampanya: "Discounts with a rule, such as “buy 4, pay for 3”.",
  kupon: "Discount coupons used with a code.",
  set: "Several products sold as a set at one price.",
  hediyefisi: "A receipt without prices, for returns and exchanges.",
  hediyekarti: "Gift cards with a balance are sold and used to pay.",
  sadakat: "Customers collect points when they shop and spend them later.",
  etiket: "Shelf labels with prices and product labels with barcodes are printed.",
  pazaryeri: "Orders and stock of the store on a marketplace.",
  onlineteslim: "Online orders are picked up in the store.",
  transfer: "Products are moved from one branch’s stock to another’s.",
  icdepo: "Places such as the store’s stockroom are tracked separately; products move between them by transfer.",
};
