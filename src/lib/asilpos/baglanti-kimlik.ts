import { surumKarsilastir } from "@/lib/asilpos/kasa-surum";
import { BRANCH_IDENTITY_FIELDS, type BranchIdentitySetting, identityText } from "@/lib/branch-settings/groups";

/**
 * Kasanın bağlantı yanıtındaki `kimlik` alanı (TUT-1 PR-4 panel payı; docs/ASILPOS.md › Kimlik): şubenin Şube ayarları ›
 * İşletme adı ve fiş kaydından işletme adı, adres, telefon, fiş üstü ve fiş altı. Sözleşme kasanın (AsilPOS 0.14.0,
 * `server/sync/panel-kimlik.ts`): `kimlik?: { isletme?, adres?, telefon?, fisUst?, fisAlt? }`, hepsi metin. Yalnız dolu
 * alanlar gider; hiçbiri dolu değilse null (alan gitmez, kasa kendi ayarını kullanır). Değer kasanın okuyucusuyla aynı
 * kuralla temizlenir (denetim karakteri, uzunluk). Saf: veritabanına ve Next'e bağlı değil
 */
export type BaglantiKimlik = Partial<Record<keyof BranchIdentitySetting, string>>;

export function baglantiKimlik(value: Partial<Record<keyof BranchIdentitySetting, unknown>> | null): BaglantiKimlik | null {
  if (!value) return null;
  const out: BaglantiKimlik = {};
  for (const k of BRANCH_IDENTITY_FIELDS) {
    const v = identityText(k, value[k]);
    if (v !== null) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

/** Kimlik bindirmesini okuyan ilk kasa sürümü (AsilPOS 0.14.0, kasa deposunun PR 264) */
export const KIMLIK_KASA_SURUMU = "0.14.0";

/**
 * Kasa bu sürümde kimliği alır mı: bildirdiği sürüm 0.14.0'dan eskiyse false (eski kasa alanı yok sayar, fişi değişmez).
 * Sürüm bilinmiyorsa (kasa 0.13.0'dan eski ya da henüz sormadı) null: kart kesin konuşmaz
 */
export function kasaKimlikAlir(surum: string | null | undefined): boolean | null {
  if (!surum) return null;
  return surumKarsilastir(surum, KIMLIK_KASA_SURUMU) >= 0;
}
