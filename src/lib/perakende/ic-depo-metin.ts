/**
 * Mağazanın iç depolarının metinleri, şubenin diline göre (docs/MAGAZA-STOK.md › İç depolar ve depo transferi; KP-48a/49'un
 * kalıbı: src/lib/perakende/mal-kabul-metin.ts). Veri katmanı Türkçe cümle fırlatır (src/lib/perakende/ic-depo.ts); ekran onu
 * `depoHataKodu` ile koda çevirir ve şubenin dilinde yazar. Her metin iki dilde (anahtar eşliği testle); tanınmayan dil Türkçe.
 * Cümlelerde sonda nokta yok; ham kimlik (iç depo özelliğinin ya da belge türünün kodu) görünmez.
 *
 * Saf: DOM'a ve Next'e bağlı değil.
 */

import {
  ACILIS_DEPODA,
  DEPO_ACIK_BELGE,
  DEPO_AD_AYRILMIS,
  DEPO_AD_BOS,
  DEPO_AD_UZUN,
  DEPO_AD_VAR,
  DEPO_ARSIVDE,
  DEPO_COK,
  DEPO_DOLU,
  DEPO_EN_COK,
  DEPO_KAPALI,
  DEPO_KOD_EN_COK,
  DEPO_KOD_GECERSIZ,
  DEPO_KOD_VAR,
  DEPO_NOT_EN_COK,
  DEPO_NOT_UZUN,
  DEPO_YAZDIRILAMAZ,
  DEPO_YETKI_YOK,
  DEPO_YOK,
  TRANSFER_AYNI_YER,
} from "./ic-depo";
import { turkceHata } from "./hata-metin";
import { DEPO_KASA_ESKI } from "./stok-kasa";
import { katalog } from "../dil/katalog";

/** Veri katmanının depo cümlelerinin kodu (Türkçe cümle → kod; ekran metni şubenin dilinde) */
export const DEPO_HATA_KODLARI = [
  "kapali",
  "kasa_eski",
  "yok",
  "arsivde",
  "ad_var",
  "kod_var",
  "ad_ayrilmis",
  "cok",
  "dolu",
  "acik_belge",
  "ayni_yer",
  "acilis_depoda",
  "yetki_yok",
  "ad_bos",
  "ad_uzun",
  "kod_gecersiz",
  "not_uzun",
  "yazdirilamaz",
] as const;
export type DepoHataKodu = (typeof DEPO_HATA_KODLARI)[number];

/** Türkçe cümle (veri katmanının fırlattığı) → kod */
const KOD_BY_METIN: ReadonlyMap<string, DepoHataKodu> = new Map<string, DepoHataKodu>([
  [DEPO_KAPALI, "kapali"],
  [DEPO_KASA_ESKI, "kasa_eski"],
  [DEPO_YOK, "yok"],
  [DEPO_ARSIVDE, "arsivde"],
  [DEPO_AD_VAR, "ad_var"],
  [DEPO_KOD_VAR, "kod_var"],
  [DEPO_AD_AYRILMIS, "ad_ayrilmis"],
  [DEPO_COK, "cok"],
  [DEPO_DOLU, "dolu"],
  [DEPO_ACIK_BELGE, "acik_belge"],
  [TRANSFER_AYNI_YER, "ayni_yer"],
  [ACILIS_DEPODA, "acilis_depoda"],
  [DEPO_YETKI_YOK, "yetki_yok"],
  [DEPO_AD_BOS, "ad_bos"],
  [DEPO_AD_UZUN, "ad_uzun"],
  [DEPO_KOD_GECERSIZ, "kod_gecersiz"],
  [DEPO_NOT_UZUN, "not_uzun"],
  [DEPO_YAZDIRILAMAZ, "yazdirilamaz"],
]);

/** Veri katmanının cümlesi depo cümlesiyse kodu, değilse null (çağıran kendi eşlemesine düşer) */
export function depoHataKodu(metin: string | null | undefined): DepoHataKodu | null {
  return KOD_BY_METIN.get(turkceHata(metin)) ?? null;
}

export interface IcDepoMetinleri {
  hata: Record<DepoHataKodu, string>;
  // Depolar ekranı
  baslik: string;
  aciklama: string;
  yeni: string;
  bos: string;
  bosAciklama: string;
  ad: string;
  kod: string;
  not: string;
  adYerTutucu: string;
  kaydet: string;
  kaydediliyor: string;
  vazgec: string;
  duzenle: string;
  arsivle: string;
  geriAl: string;
  arsivde: string;
  /** Yetkiliye: kasanın son özetinde depodaki ürün ve adet */
  urunAdet: (urun: number, adet: number) => string;
  bosDepo: string;
  dagilimYok: string;
  sinir: (n: number) => string;
  kaydedildi: (ad: string) => string;
  arsivlendi: (ad: string) => string;
  geriAlindi: (ad: string) => string;
  genelHata: string;
  /** Stok özetinin yer süzgeci ve Ürün bul'un dağılımı */
  yer: {
    etiket: string;
    tumu: string;
    magaza: string;
    /** Süzgecin altındaki tek cümle: seçilen yerin miktarları */
    aciklama: (yer: string) => string;
    /** Ürün bul: dağılımın erişilebilir adı */
    dagilim: string;
  };
}

export const IC_DEPO_METINLERI = katalog<IcDepoMetinleri>("iç depo", {
  tr: {
    hata: {
      kapali: DEPO_KAPALI,
      kasa_eski: DEPO_KASA_ESKI,
      yok: DEPO_YOK,
      arsivde: DEPO_ARSIVDE,
      ad_var: DEPO_AD_VAR,
      kod_var: DEPO_KOD_VAR,
      ad_ayrilmis: DEPO_AD_AYRILMIS,
      cok: DEPO_COK,
      dolu: DEPO_DOLU,
      acik_belge: DEPO_ACIK_BELGE,
      ayni_yer: TRANSFER_AYNI_YER,
      acilis_depoda: ACILIS_DEPODA,
      yetki_yok: DEPO_YETKI_YOK,
      ad_bos: DEPO_AD_BOS,
      ad_uzun: DEPO_AD_UZUN,
      kod_gecersiz: DEPO_KOD_GECERSIZ,
      not_uzun: DEPO_NOT_UZUN,
      yazdirilamaz: DEPO_YAZDIRILAMAZ,
    },
    baslik: "Depolar",
    aciklama: "Mağazanın arka deposu gibi ayrı izlenen yerler. Satış her zaman Mağaza'dan düşer; ürün depolar arasında depo transferiyle taşınır.",
    yeni: "Yeni depo",
    bos: "Henüz depo yok",
    bosAciklama: "Arka depo ya da üst kat gibi ayrı izlemek istediğiniz yeri ekleyin.",
    ad: "Depo adı",
    kod: "Kod (isteğe bağlı)",
    not: "Not (isteğe bağlı)",
    adYerTutucu: "Örn. Arka depo",
    kaydet: "Kaydet",
    kaydediliyor: "Kaydediliyor…",
    vazgec: "Vazgeç",
    duzenle: "Düzenle",
    arsivle: "Arşivle",
    geriAl: "Arşivden çıkar",
    arsivde: "Arşivde",
    urunAdet: (urun, adet) => `${urun.toLocaleString("tr-TR")} ürün · ${adet.toLocaleString("tr-TR")} adet`,
    bosDepo: "Stok yok",
    dagilimYok: "Kasadan henüz gelmedi",
    sinir: (n) => `${n.toLocaleString("tr-TR")} / ${DEPO_EN_COK} depo`,
    kaydedildi: (ad) => `${ad} kaydedildi`,
    arsivlendi: (ad) => `${ad} arşivlendi`,
    geriAlindi: (ad) => `${ad} arşivden çıkarıldı`,
    genelHata: "Kaydedilemedi. Yeniden deneyin.",
    yer: {
      etiket: "Yer",
      tumu: "Tümü",
      magaza: "Mağaza",
      aciklama: (yer) => `Miktarlar yalnız ${yer} için: sayaçlar, süzgeç ve değer bu yerin stoğuyla`,
      dagilim: "Yerlere dağılım",
    },
  },
  en: {
    hata: {
      kapali: "Stockrooms are turned off for this store: turn on Stockrooms in the branch settings",
      kasa_eski: "The till's version doesn't know stockrooms: once the till is updated you can choose a stockroom and start stock transfers",
      yok: "Stockroom not found",
      arsivde: "This stockroom is archived: restore it first or choose another location",
      ad_var: "A stockroom with this name already exists (including archived ones)",
      kod_var: "A stockroom with this code already exists",
      ad_ayrilmis: "\"Shop floor\" is the name of the sales area: give the stockroom another name",
      cok: `A store can have at most ${DEPO_EN_COK} stockrooms`,
      dolu: "This stockroom still has stock: empty it with a transfer or zero it with a count first",
      acik_belge: "An open document uses this stockroom: complete, cancel or withdraw it first",
      ayni_yer: "From and To can't be the same",
      acilis_depoda: "An opening count is only done on the shop floor",
      yetki_yok: "Only admins and managers can edit stockrooms",
      ad_bos: "Enter the stockroom name",
      ad_uzun: "The stockroom name can be at most 60 characters",
      kod_gecersiz: `The code can only use letters, digits, hyphens and underscores (at most ${DEPO_KOD_EN_COK} characters)`,
      not_uzun: `The note can be at most ${DEPO_NOT_EN_COK} characters`,
      yazdirilamaz: "The stockroom details contain a non-printable character",
    },
    baslik: "Stockrooms",
    aciklama: "Places such as the back room that are tracked separately. Sales always come off the shop floor; stock moves between locations with a stock transfer.",
    yeni: "New stockroom",
    bos: "No stockrooms yet",
    bosAciklama: "Add a place you want to track separately, such as the back room or the upper floor.",
    ad: "Stockroom name",
    kod: "Code (optional)",
    not: "Note (optional)",
    adYerTutucu: "e.g. Back room",
    kaydet: "Save",
    kaydediliyor: "Saving…",
    vazgec: "Cancel",
    duzenle: "Edit",
    arsivle: "Archive",
    geriAl: "Restore",
    arsivde: "Archived",
    urunAdet: (urun, adet) => `${urun.toLocaleString("en-GB")} ${urun === 1 ? "product" : "products"} · ${adet.toLocaleString("en-GB")} ${adet === 1 ? "unit" : "units"}`,
    bosDepo: "No stock",
    dagilimYok: "Not reported by the till yet",
    sinir: (n) => `${n.toLocaleString("en-GB")} / ${DEPO_EN_COK} stockrooms`,
    kaydedildi: (ad) => `${ad} saved`,
    arsivlendi: (ad) => `${ad} archived`,
    geriAlindi: (ad) => `${ad} restored`,
    genelHata: "Couldn't save. Try again.",
    yer: {
      etiket: "Location",
      tumu: "All locations",
      magaza: "Shop floor",
      aciklama: (yer) => `Quantities for ${yer} only: the counters, filters and value use this location's stock`,
      dagilim: "Stock by location",
    },
  },
});

/** Dilin metinleri; tanınmayan dil Türkçe */
export function icDepoMetinleri(dil: string | null | undefined): IcDepoMetinleri {
  return dil === "en" ? IC_DEPO_METINLERI.en : IC_DEPO_METINLERI.tr;
}
