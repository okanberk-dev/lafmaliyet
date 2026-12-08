import { branchFeatures } from "@/lib/branch-features";
import type { BranchRow } from "@/lib/branches";
import { isTuruOf, type IsTuru, siraliOzellikler, type SubeDili, ulkeOf, type Ulke, varsayilanProfilde, type VergiTanimi } from "@/lib/sube-tipi";

/**
 * Şube profili (KP-3; kasa deposu docs/03-ENTEGRASYON.md §4i, panelde docs/ASILPOS.md › Şube profili): şubenin ülkesi, iş
 * türü, para birimi, dili ve açık özellikleri kasaya `profil` olarak gider. Üç yanıta biner (yeni istek yok): kurulum
 * kodunun yanıtı, Yönetim konsolu hesabıyla bağlama (üst düzeyde, `site` ve `kip`'in yanında) ve 10 dakikalık bağlantı
 * sorusu (`ozellikler` ve `kimlik`'in yanında).
 *
 * Yalnız ekleme: şube varsayılan profildeyse (ülke TR, para birimi TRY, iş türü kafe, dil tr; Tuzla ve Marina) null döner
 * ve alan hiç gitmez, yanıt bayt bayt bugünkü gibi kalır. Sahiplik kasaya gitmez. `vergi` yalnız kodlu vergi kullanan
 * ülkede (KE); `sektor` yalnız perakendede. Profil `surum` özetine ve günlük satırına girmez.
 *
 * Saf: veritabanına ve Next'e bağlı değil; `tests/kasa-profili.test.ts` doğrudan çalıştırır.
 */
export interface KasaProfili {
  v: 1;
  ulke: Ulke;
  isTuru: IsTuru;
  sektor?: string;
  paraBirimi: string;
  yerel: string;
  kesir: number;
  dil: SubeDili;
  vergi?: VergiTanimi;
  ozellikler: string[];
}

/** Sözleşmenin sürümü (`v`): kasa bilinenden büyükse bilinen alanları okur */
export const KASA_PROFILI_SURUMU = 1;

export type ProfilSubesi = Pick<BranchRow, "id" | "kind" | "active" | "features" | "country" | "currency" | "businessType" | "sector" | "locale">;

export function kasaProfili(sube: ProfilSubesi | null): KasaProfili | null {
  if (sube === null || varsayilanProfilde(sube)) return null;
  const ulke = ulkeOf(sube.country);
  const isTuru = isTuruOf(sube.businessType);
  return {
    v: KASA_PROFILI_SURUMU,
    ulke: ulke.kod,
    isTuru,
    ...(isTuru === "perakende" && sube.sector ? { sektor: sube.sector } : {}),
    paraBirimi: sube.currency ?? ulke.paraBirimi,
    yerel: ulke.yerel,
    kesir: ulke.kesir,
    dil: sube.locale === "en" ? "en" : "tr",
    ...(ulke.vergi ? { vergi: { varsayilan: ulke.vergi.varsayilan, kodlar: ulke.vergi.kodlar.map((k) => ({ ...k })) } } : {}),
    // Şubede açık, tipin kataloğundaki kimlikler (kataloğun sırasıyla); kasa bilmediğini yok sayar
    ozellikler: siraliOzellikler(sube, branchFeatures(sube)),
  };
}
