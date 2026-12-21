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
import { DEPO_KASA_ESKI } from "./stok-kasa";
import type { SubeDili } from "../sube-tipi";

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
  return KOD_BY_METIN.get(metin ?? "") ?? null;
}

export interface IcDepoMetinleri {
  hata: Record<DepoHataKodu, string>;
}

export const IC_DEPO_METINLERI: Readonly<Record<SubeDili, IcDepoMetinleri>> = {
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
  },
};

/** Dilin metinleri; tanınmayan dil Türkçe */
export function icDepoMetinleri(dil: string | null | undefined): IcDepoMetinleri {
  return dil === "en" ? IC_DEPO_METINLERI.en : IC_DEPO_METINLERI.tr;
}
