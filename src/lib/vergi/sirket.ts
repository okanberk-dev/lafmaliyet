/**
 * Şirket tipi (firma geneli, tek değer; şube başına değil): Ayarlar › Şirket tipi ve Vergi ekranındaki seçim. Saklandığı
 * yer bordronun ayar kaydıdır (`integration_state` › `tax.settings`; src/lib/bordro/settings.ts PAYROLL_SETTINGS_KEY):
 * - `companyType`: "sahis" | "limited" | "anonim" | null (seçilmedi);
 * - `firstActivity`: eski Vergi bölümünün alanı, "ilk" (ilk kez kuruldu) | "devir" (devir, birleşme ya da tür
 *   değişikliği) | null (sorulmadı); asgari kurumlar vergisi muafiyetini belirler;
 * - `foundedYear`: kuruluş yılı (ilk kez kurulan şirketin muaf ilk 3 hesap döneminin başı); yoksa hesap döneminin başının
 *   yılı.
 * Göç yok. Bozuk alan null'a düşer: panel tipi uydurmaz, eski modülün kurum varsayımı da sürmez. Kayıt bordronun yazım
 * deseniyle birleştirilir: bilinmeyen alanlar ve bordro alanları korunur (mergeSirketAyari). Limited ile anonim vergide
 * aynı yoldan hesaplanır; ad yalnız metinde değişir. Şahıs şirketi tek sahip varsayılır. Saf modül;
 * tests/vergi-sade.test.ts.
 */

import type { Dil } from "../dil";
import { sirketMetin } from "./sirket-metin";

export const SIRKET_TIPLERI = ["sahis", "limited", "anonim"] as const;
export type SirketTipi = (typeof SIRKET_TIPLERI)[number];
export type IlkKurulus = "ilk" | "devir";

/** Türkçe adlar (Vergi ekranının kartları, kartlar.ts); okuyanın dilinde `sirketMetin(dil)` */
export const SIRKET_TIPI_ADLARI: Record<SirketTipi, string> = sirketMetin.tr.ad;
export const SECILMEDI = sirketMetin.tr.secilmedi;

export interface SirketAyari {
  companyType: SirketTipi | null;
  firstActivity: IlkKurulus | null;
  foundedYear: number | null;
}

export const BOS_SIRKET_AYARI: SirketAyari = { companyType: null, firstActivity: null, foundedYear: null };

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const isTip = (v: unknown): v is SirketTipi => typeof v === "string" && (SIRKET_TIPLERI as readonly string[]).includes(v);
const isIlk = (v: unknown): v is IlkKurulus => v === "ilk" || v === "devir";
/** Kuruluş yılının sınırı (kayıtta): 1900 ile 2100 arasında tam sayı */
const isYil = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1900 && v <= 2100;

/** Kurumlar vergisi mükellefi mi (limited, anonim) */
export const kurumMu = (t: SirketTipi | null): t is "limited" | "anonim" => t === "limited" || t === "anonim";

/** Kayıttan okunan değer: bozuk ya da eksik alan null */
export function parseSirketAyari(v: unknown): SirketAyari {
  const o = isObj(v) ? v : {};
  return {
    companyType: isTip(o.companyType) ? o.companyType : null,
    firstActivity: isIlk(o.firstActivity) ? o.firstActivity : null,
    foundedYear: isYil(o.foundedYear) ? o.foundedYear : null,
  };
}

/** Asgari kurumlar vergisinin muaf dönemlerinin başladığı yıl: kuruluş yılı, yoksa hesap döneminin başının yılı */
export function kurulusYiliOf(a: SirketAyari, periodStart: string): number {
  return a.foundedYear ?? Number(periodStart.slice(0, 4));
}

/** Ekrandan gelen değerler; `firstActivity` ve `foundedYear` yalnız kurumda okunur */
export interface SirketAyariInput {
  companyType: SirketTipi | null;
  firstActivity?: IlkKurulus | null;
  foundedYear?: number | null;
}

/**
 * Ekrandan gelen değerlerin sorunu (sade Türkçe), yoksa null. `today` YYYY-MM-DD. Şirket tipi üç seçenekten biri ya da
 * seçilmedi; kurumda soru evet / hayır / yanıtsız; kuruluş yılı 1900 ile bu yıl arasında ve "evet" yanıtıyla gerekli.
 * Gönderilmeyen (undefined) yıl `before`'daki kayıtlı değerdir (sirketAyariOf)
 */
export function sirketAyariSorunu(input: unknown, today: string, before: SirketAyari = BOS_SIRKET_AYARI, dil: Dil = "tr"): string | null {
  const m = sirketMetin(dil).sorun;
  if (!isObj(input)) return m.okunamadi;
  const { companyType, firstActivity, foundedYear } = input;
  if (companyType !== null && !isTip(companyType)) return m.tip;
  if (!kurumMu(companyType)) return null;
  if (firstActivity !== undefined && firstActivity !== null && !isIlk(firstActivity)) return m.ilk;
  if (foundedYear !== undefined && foundedYear !== null) {
    const buYil = Number(today.slice(0, 4));
    if (typeof foundedYear !== "number" || !Number.isInteger(foundedYear)) return m.yil;
    if (foundedYear < 1900) return m.yilErken;
    if (foundedYear > buYil) return m.yilGec(buYil);
  }
  // "Evet" yanıtı yılla gelir; eski Vergi kaydından kalan yılsız "ilk" ise hesap döneminin başının yılıyla sürer (kurulusYiliOf)
  const yil = foundedYear === undefined ? before.foundedYear : foundedYear;
  if (firstActivity === "ilk" && yil === null) return m.yilGerekli;
  return null;
}

/**
 * Ekrandan gelen (doğrulanmış) değerlerin ayarı. Şahısta ya da seçilmediğinde soru ve yıl kayıtlı hâliyle kalır (şirket
 * yeniden kuruma dönerse yanıt kaybolmasın); kurumda verilen yanıt yazılır, verilmeyen (undefined) kayıtlı kalır.
 * "Devir" yanıtında yıl gereksizdir, kayıtlı kalır
 */
export function sirketAyariOf(input: SirketAyariInput, before: SirketAyari): SirketAyari {
  if (!kurumMu(input.companyType)) return { ...before, companyType: input.companyType };
  return {
    companyType: input.companyType,
    firstActivity: input.firstActivity === undefined ? before.firstActivity : input.firstActivity,
    foundedYear: input.foundedYear === undefined ? before.foundedYear : input.foundedYear,
  };
}

/** Saklı kayda yazılacak değer: öbür alanlar (bordro ayarları, eski Vergi alanları) olduğu gibi kalır; yalnız üç alan değişir */
export function mergeSirketAyari(stored: unknown, next: SirketAyari): Record<string, unknown> {
  const o = isObj(stored) ? stored : {};
  return { ...o, companyType: next.companyType, firstActivity: next.firstActivity, foundedYear: next.foundedYear };
}

/**
 * Değişen alanlar ("Şirket tipi: Seçilmedi → Limited şirket"); değişmeyen alan yazılmaz. İşlem geçmişine Türkçesi yazılır,
 * kaydeden kişiye kendi dilindeki gösterilir
 */
export function sirketAyariDegisiklikleri(before: SirketAyari, after: SirketAyari, dil: Dil = "tr"): string[] {
  const { ad, secilmedi, degisiklik: m } = sirketMetin(dil);
  const tip = (t: SirketTipi | null) => (t ? ad[t].replace(/ \(.*\)$/, "") : secilmedi);
  const ilk = (v: IlkKurulus | null) => (v === "ilk" ? m.evet : v === "devir" ? m.hayir : m.yanitsiz);
  const yil = (v: number | null) => (v === null ? m.yok : String(v));
  const out: string[] = [];
  if (before.companyType !== after.companyType) out.push(m.tip(tip(before.companyType), tip(after.companyType)));
  if (before.firstActivity !== after.firstActivity) out.push(m.ilk(ilk(before.firstActivity), ilk(after.firstActivity)));
  if (before.foundedYear !== after.foundedYear) out.push(m.yil(yil(before.foundedYear), yil(after.foundedYear)));
  return out;
}
