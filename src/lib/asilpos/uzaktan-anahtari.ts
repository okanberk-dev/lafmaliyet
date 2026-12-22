// Kasaya giden AsilPOS Uzaktan anahtarı, şubeye göre (docs/ASILPOS.md › Şubenin Uzaktan anahtarı): her mağaza ve yurt dışı
// şubesi (`kimlikZorunlu`) kendi anahtarıyla (`ASILPOS_CLOUD_SECRET_<ŞUBE>`) bağlanır, kafeler ortak anahtarla. Şubenin anahtarı
// tanımlı değilse Uzaktan çifti gitmez. Saf (tests/uzaktan-anahtari.test.ts); ekrana giden `UzaktanDurumu` anahtarın değerini
// taşımaz.

import { kimlikZorunlu } from "../sube-tipi";
import { posEnv } from "./env";
import { TEL_UZAK_ADRES_ENV, TEL_UZAK_ANAHTAR_ENV, UZAK_ONCEKI_ENV } from "./eski-adlar";

type Env = Record<string, string | undefined>;

/**
 * Anahtarı sorulan şube. Ülke ve iş türü zorunlu alan: sütunları okumayı unutan çağıran derlenmez (eksik alan kafe
 * sayılır)
 */
export interface UzaktanSubesi {
  id: string;
  country: string | null | undefined;
  businessType: string | null | undefined;
}

/** Şubesiz okuma: panelin kafelere dağıttığı ortak değerler (anahtar sınamasının sürümü). Kasaya giden yanıtta kullanılmaz */
export const PANEL_GENELI = "panel";
/** null: imzanın şubesi kütükte yok (bilinmeyen şube): Uzaktan çifti gitmez */
export type UzaktanKapsami = UzaktanSubesi | null | typeof PANEL_GENELI;

/** Kasanın ayarlar dosyasında şubenin kendi anahtarının adı (kasa deposu shared/baglanti.ts SUBE_ANAHTARI_ENV) */
export const SUBE_ANAHTARI_ENV = "ASILPOS_CLOUD_SUBE_SECRET";
/** Ortak anahtarın yeni adı; şubeninki bu adın sonuna `_<ŞUBE>` */
const ORTAK_ENV = "ASILPOS_CLOUD_SECRET";
const ONCEKI_EKI = "_ONCEKI";
/** Şube anahtarının (ve değişimdeki önceki değerinin) adı; `ASILPOS_CLOUD_SECRET_ONCEKI` ortak anahtarın önceki değeridir */
const SUBE_ANAHTARI_RE = /^ASILPOS_CLOUD_SECRET_(?!ONCEKI$)[A-Z0-9]{1,32}(?:_ONCEKI)?$/;
/** Kasa ve Uzaktan bundan kısasını reddeder */
const EN_KISA = 32;

const TR_ASCII: Record<string, string> = { ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U" };

/**
 * Şubenin ortam değişkenindeki adı: büyük harf, yalnız harf ve rakam ("mağaza-2" → "MAGAZA2"). Uzaktan ve kasayla aynı
 * kural (kasa deposu shared/baglanti.ts subeEtiketi). "ONCEKI" şube adı olamaz (ortak anahtarın önceki değeri)
 */
export function subeEtiketi(branchId: string): string | null {
  const s = branchId
    .trim()
    .replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => TR_ASCII[c] ?? c)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  return /^[A-Z0-9]{1,32}$/.test(s) && s !== "ONCEKI" ? s : null;
}

/** Şubenin kendi anahtarının panelin ve Uzaktan'ın ortamındaki adı: `ASILPOS_CLOUD_SECRET_<ŞUBE>`; adı kurulamayan kimlikte null */
export function subeAnahtarAdi(branchId: string): string | null {
  const etiket = subeEtiketi(branchId);
  return etiket ? `${ORTAK_ENV}_${etiket}` : null;
}

/** Kasasına yalnız kendi anahtarı giden şube: mağaza ya da yurt dışı (`kimlikZorunlu`) */
export const kendiUzaktanAnahtari = (sube: Pick<UzaktanSubesi, "country" | "businessType">): boolean => kimlikZorunlu(sube);

/** Şube anahtarı neden gönderilmiyor: tanımlı değil, kısa, ortak anahtarla ya da başka şubeninkiyle aynı */
export type AnahtarEksigi = "yok" | "kisa" | "ortakla-ayni" | "baska-subeyle-ayni";

const dolu = (v: string | undefined) => v?.trim() ?? "";

/**
 * Şubenin panelin ortamındaki kendi anahtarı ya da neden kullanılmadığı. Ortak anahtarın (yeni ve eski adıyla, önceki
 * değeriyle birlikte) ya da başka şubenin anahtarının aynısı yazılmışsa kullanılmaz (Uzaktan da böyle değeri geçersiz sayar)
 */
function subeAnahtari(sube: UzaktanSubesi, env: Env): { ad: string | null; anahtar: string } | { ad: string | null; anahtar: null; eksik: AnahtarEksigi } {
  const ad = subeAnahtarAdi(sube.id);
  const anahtar = ad ? dolu(env[ad]) : "";
  const yok = (eksik: AnahtarEksigi) => ({ ad, anahtar: null, eksik });
  if (!anahtar) return yok("yok");
  if (anahtar.length < EN_KISA) return yok("kisa");
  if ([ORTAK_ENV, `${ORTAK_ENV}${ONCEKI_EKI}`, TEL_UZAK_ANAHTAR_ENV, UZAK_ONCEKI_ENV].some((k) => dolu(env[k]) === anahtar)) return yok("ortakla-ayni");
  const baska = Object.keys(env).some((k) => k !== ad && k !== `${ad}${ONCEKI_EKI}` && SUBE_ANAHTARI_RE.test(k) && dolu(env[k]) === anahtar);
  return baska ? yok("baska-subeyle-ayni") : { ad, anahtar };
}

/**
 * Kasaya giden Uzaktan çifti (kasanın ayarlar dosyasındaki adlarla) ya da boş. Kafede ortak çift, eski adla (kurulu kasanın
 * beyaz listesi). Mağaza ve yurt dışı şubesinde adres ve şubenin anahtarı (`ASILPOS_CLOUD_SUBE_SECRET`); o yoksa hiçbiri.
 *
 * Şubenin anahtarı kendi adıyla gider, ortak anahtarın adıyla (`TEL_UZAK_ANAHTAR_ENV`) GÖNDERİLMEZ: kasa şubesini Uzaktan'a bu
 * adla gelen anahtarda söyler. Kasa eksik çifte ve tanımadığı ada dokunmaz (kasa deposu `dagitimFarki`)
 */
export function uzaktanCifti(kapsam: UzaktanKapsami, env: Env): Record<string, string> {
  const url = posEnv("CLOUD_URL", env)?.trim();
  if (!url || kapsam === null) return {};
  if (kapsam === PANEL_GENELI || !kendiUzaktanAnahtari(kapsam)) {
    const ortak = posEnv("CLOUD_SECRET", env)?.trim();
    return ortak && ortak.length >= EN_KISA ? { [TEL_UZAK_ADRES_ENV]: url, [TEL_UZAK_ANAHTAR_ENV]: ortak } : {};
  }
  const { anahtar } = subeAnahtari(kapsam, env);
  return anahtar ? { [TEL_UZAK_ADRES_ENV]: url, [SUBE_ANAHTARI_ENV]: anahtar } : {};
}

/**
 * Ekranların gördüğü durum; anahtarın değeri yok. `ortak`: kafe, ortak anahtarla; `sube`: şubenin kendi anahtarı gidiyor;
 * `bekliyor`: şubenin anahtarı tanımlı değil ya da kullanılamıyor; `kapali`: panel Uzaktan'ı hiçbir kasaya dağıtmıyor
 */
export type UzaktanDurumu = { durum: "ortak" | "kapali" } | { durum: "sube"; ad: string | null } | { durum: "bekliyor"; ad: string | null; eksik: AnahtarEksigi };

export function uzaktanDurumu(sube: UzaktanSubesi, env: Env = process.env): UzaktanDurumu {
  if (!posEnv("CLOUD_URL", env)?.trim()) return { durum: "kapali" };
  if (!kendiUzaktanAnahtari(sube)) return { durum: dolu(posEnv("CLOUD_SECRET", env)).length >= EN_KISA ? "ortak" : "kapali" };
  const a = subeAnahtari(sube, env);
  return a.anahtar === null ? { durum: "bekliyor", ad: a.ad, eksik: a.eksik } : { durum: "sube", ad: a.ad };
}

// ---------------------------------------------------------------- Ekran metinleri (konsol, kurulum pencereleri, Hesabım)

export const UZAKTAN_BEKLENIYOR = "Uzaktan için şube anahtarı bekleniyor";

/** Tanımlı ama kullanılmayan değerin nedeni; hiç tanımlı değilse null */
export const ANAHTAR_EKSIGI_METNI: Record<AnahtarEksigi, string | null> = {
  yok: null,
  kisa: "Tanımlı değer 32 karakterden kısa, kullanılmıyor.",
  "ortakla-ayni": "Tanımlı değer kafelerin ortak anahtarıyla aynı, kullanılmıyor: şubeye ayrı bir anahtar üretin.",
  "baska-subeyle-ayni": "Tanımlı değer başka bir şubenin anahtarıyla aynı, kullanılmıyor: şubeye ayrı bir anahtar üretin.",
};
