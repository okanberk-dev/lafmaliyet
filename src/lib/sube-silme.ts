/**
 * Şube silme ve Silinenler (docs/SUBE.md › Şube işlemleri › Silme; sunucu src/server/actions/branches.ts deleteBranch,
 * moveBranchToTrash, restoreBranch). Saf: veritabanına ve Next'e bağlı değil, tests/sube-silme.test.ts doğrudan çalıştırır.
 *
 * - Hiç kaydı olmayan şube hemen silinir (yanlış açılan kayıt).
 * - Kaydı olan şube önce kapatılır, sonra adı yazılarak Silinenler'e taşınır: kütükte kalır (kapalı + `deletedAt`), hiçbir
 *   listede, seçicide ve kasada görünmez, para tutarları "Tümü"den düşer. Kayıtları durur, `SILINENLER_GUN` gün içinde geri
 *   alınabilir. Süre dolunca kendiliğinden silinmez: Silinenler "kalıcı silinebilir" der, kalıcı silmeyi asıl yönetici adı
 *   yazarak yapar (süre dolmadan da, aynı onayla).
 */

import { FIXED_BRANCH_IDS, type BranchRow } from "./branches";
import { monthTitle } from "./closed-period";
import { VARSAYILAN_DIL, type Dil } from "./dil";
import { subeSilmeMetin } from "./sube-silme-metin";

/** Silinenler'deki şubenin kayıtlarının kesin durduğu süre (gün); dolunca ekran "kalıcı silinebilir" der */
export const SILINENLER_GUN = 30;

const GUN_MS = 86_400_000;

/** Silme kartının yolu: sabit kayıt silinmez; kaydı yoksa hemen silinir; kaydı varsa Silinenler'e taşınır */
export type SilmeYolu = "sabit" | "hemen" | "tasima";

/** Şubenin silme yolu (kayıt sayısı çağırandan: src/server/branches.ts branchUsageCount) */
export function silmeYolu(branch: Pick<BranchRow, "id">, kayitSayisi: number): SilmeYolu {
  if (FIXED_BRANCH_IDS.includes(branch.id)) return "sabit";
  return kayitSayisi > 0 ? "tasima" : "hemen";
}

/** Kapalı olmayan şube taşınmaz: önce kapatılır (kapatma kasa ve kurulum kodlarını ele alır) */
export const ONCE_KAPATIN = "Önce şubeyi kapatın";
/** Yazılan ad şubenin adıyla aynı değil */
export const AD_TUTMUYOR = subeSilmeMetin.tr.adTutmuyor;

/**
 * Yazılan ad şubenin adı mı: baştaki ve sondaki boşluk ile Türkçe büyük-küçük harf farkı yok sayılır ("  kAŞ " = "Kaş";
 * "ISPARTA" = "Isparta", "İzmir" = "izmir"). Ortadaki boşluklar ve harfler tam aynı olmalı
 */
export function adOnayiTutar(yazilan: string | null | undefined, ad: string): boolean {
  if (typeof yazilan !== "string") return false;
  const kat = (v: string) => v.trim().toLocaleLowerCase("tr-TR");
  return kat(yazilan).length > 0 && kat(yazilan) === kat(ad);
}

/** Silinenler'e taşınabilir mi; değilse kullanıcının göreceği neden (sıra: sabit, zaten silinmiş, açık şube) */
export function tasimaHatasi(branch: Pick<BranchRow, "id" | "name" | "active" | "deletedAt">): string | null {
  if (FIXED_BRANCH_IDS.includes(branch.id)) return `${branch.name} silinemez`;
  if (branch.deletedAt) return `${branch.name} zaten Silinenler'de`;
  if (branch.active) return ONCE_KAPATIN;
  return null;
}

/**
 * Kalıcı silinebilir mi (docs/SUBE.md › Kalıcı silme): yalnız Silinenler'deki, sabit olmayan şube (açık şube Silinenler'de
 * olamaz: veritabanı da denetler). Engeller ayrıca: src/server/sube-kalici-silme.ts
 */
export function kaliciSilmeHatasi(branch: Pick<BranchRow, "id" | "name" | "active" | "deletedAt">): string | null {
  if (FIXED_BRANCH_IDS.includes(branch.id)) return `${branch.name} silinemez`;
  if (!branch.deletedAt || branch.active) return `${branch.name} Silinenler'de değil: kalıcı silmeden önce Silinenler'e taşıyın`;
  return null;
}

/**
 * Silinenler'den geri alınabilir mi: şube Silinenler'de olmalı ve aynı adda silinmemiş başka şube olmamalı (adlar
 * benzersiz; geri alınan şube kapalı kalır, yeniden açma bugünkü kapatma/açma akışıyla)
 */
export function geriAlmaHatasi(branch: Pick<BranchRow, "id" | "name" | "deletedAt">, others: readonly Pick<BranchRow, "id" | "name" | "deletedAt">[]): string | null {
  if (!branch.deletedAt) return `${branch.name} Silinenler'de değil`;
  const ayni = others.find((b) => b.id !== branch.id && !b.deletedAt && b.name.localeCompare(branch.name, "tr", { sensitivity: "base" }) === 0);
  if (ayni) return `“${ayni.name}” adında başka bir şube var: önce onu yeniden adlandırın`;
  return null;
}

/**
 * Kapanmış ay değişmez (docs/DONEM-KAPANISI.md): Silinenler'deki şube "Tümü"nün para okumasından düşer, kapanışta saklanan
 * sağlama tutmaz olurdu. Şubenin kapanmış ayda para kaydı varsa taşınmaz; Silinenler'deyken kapanan ay onsuz mühürlendiği
 * için geri alınmaz ve kayıtları kalıcı silinmez (aylar: src/server/sube-kapali-ay.ts). Yol: ayı açmak ya da beklemek
 */
export function KAPALI_AY_ENGELI(aylar: readonly string[], is: "tasima" | "geri-alma" | "kalici-silme" = "tasima"): string {
  const adlar = aylar.map((a) => monthTitle(a)).join(", ");
  const yol = { tasima: " ya da şubeyi kapalı bırakın", "geri-alma": ", sonra geri alın", "kalici-silme": " ya da şubeyi Silinenler'de bırakın" }[is];
  return `Bu şubenin kapanmış ayda kaydı var (${adlar}) ve kapanmış ay değişmez: önce ${aylar.length > 1 ? "o ayları" : "o ayı"} Ayarlar › Dönem kapanışı'ndan açın${yol}`;
}

/**
 * Faturası olan şube Silinenler'e taşınmaz ve kalıcı silinmez: fatura tedarikçinin carisine ve işletmenin vergisine bağlıdır,
 * "Tümü"de kalır; şubenin cirosu düşüp faturası kalsaydı "Tümü"nün kârı yanlış çıkardı
 */
export const FATURA_ENGELI = {
  /** Şubeye yazılmış fatura */
  sube: (n: number) => `Bu şubeye yazılmış ${n} fatura var: önce faturaların şubesini değiştirin (başka şube ya da işletme geneli)`,
  /** Şubenin kendi Paraşüt hesabından gelmiş fatura: hesabı ekrandan değişmez */
  parasut: (n: number) => `${n} fatura bu şubenin Paraşüt hesabından geldi: faturanın kaynağı değişmez, şube kapalı kalır`,
};

/** Silinenler'e taşınalı kaç gün oldu (tam gün, aşağı yuvarlanır; gelecekteki tarih 0) */
export function silinenGecenGun(deletedAt: Date, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - deletedAt.getTime()) / GUN_MS));
}

/** Kayıtların kesin durduğu sürenin kalan günü (0: süre doldu, kalıcı silinebilir) */
export function silinenKalanGun(deletedAt: Date, now: Date = new Date()): number {
  return Math.max(0, SILINENLER_GUN - silinenGecenGun(deletedAt, now));
}

/** Süre doldu mu (ekran "kalıcı silinebilir" der; kalıcı silme süre dolmadan da aynı onayla yapılır) */
export function silinenSuresiDoldu(deletedAt: Date, now: Date = new Date()): boolean {
  return silinenKalanGun(deletedAt, now) === 0;
}

/** Silinenler satırının süre metni, okuyanın dilinde: "29 gün kaldı" ya da "Kalıcı silinebilir" */
export function silinenSureMetni(deletedAt: Date, now: Date = new Date(), dil: Dil = VARSAYILAN_DIL): string {
  const m = subeSilmeMetin(dil);
  const kalan = silinenKalanGun(deletedAt, now);
  return kalan === 0 ? m.silinebilir : m.kaldi(kalan);
}

/** Yeni şubenin kimliği ya da adı Silinenler'deki bir şubeyle çakışıyorsa (createBranch) */
export const SILINENLERDE_CAKISMA = (ne: "kimlik" | "ad") => `Bu ${ne} Silinenler'deki bir şubede: önce geri alın ya da kalıcı silin`;
