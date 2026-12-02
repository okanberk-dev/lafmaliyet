import { ALL_BRANCHES, sortBranches, type BranchRow, type BranchScope } from "@/lib/branches";
import { isCountedPosDay, type SwitchDays } from "@/lib/pos/tills";

/**
 * "Bu şubenin ModPOS'u var mı?" sorusunun tek yeri (docs/arsiv/MODPOS-API.md › Hangi şubede görünür; sahibin sözü, 28 Kasım
 * 2026: "Marina için ModPOS artık yok, tamamen AsilPOS'a geçtik"). Ekranlar, zil, e-posta, Yardım, asistanın kılavuzu
 * ve sabah işi kendi başına `posSource`'a bakıp dallanmaz; buradan sorar. Saf: veritabanına ve Next'e bağlı değil
 * (ModPOS'la canlı bağlantı 29 Kasım 2026'da kaldırıldı; docs/planlar/modpos-kaldirma.md › C5: şube düzeyi yalnız
 * kayıtlı eski değeri olan şubede doğru döner, ModPOS yeniden seçilemez.)
 *
 * İki düzey var:
 *
 * - **Şube düzeyi** (`hasModpos`, `modposBranches`): şubenin kasası bugün ModPOS mu. Kütükten okunur (açık, fiziksel,
 *   kasa programı ModPOS); şube türü ve kasa programı yalnız Yönetim konsolunda değişir. ModPOS'a ait kart, yönerge ve
 *   uyarı bu kurala göre görünür. Firma geneli yerler (Yardım, asistanın kılavuzu) hiçbir açık şube ModPOS'ta değilse ModPOS'u hiç anmaz, en az biri ModPOS'taysa hangi şube
 *   için olduğunu adıyla söyler ("Tuzla için").
 * - **Gün düzeyi** (`isModposDay`): şubenin o günü ModPOS günü mü. AsilPOS'a geçen şubenin geçiş gününden önceki günleri
 *   ModPOS günüdür: o günlerin ModPOS verisi (föy, kasa raporu, satış listesi) raporlarda aynen kalır, hiçbir şey silinmez.
 */

type Row = Pick<BranchRow, "id" | "name" | "kind" | "posSource" | "active"> & Partial<Pick<BranchRow, "sortOrder">>;

/** Şubenin kasası bugün ModPOS mu: açık, fiziksel ve kasa programı ModPOS (kütük) */
export function hasModpos(branch: Pick<BranchRow, "kind" | "posSource" | "active"> | null | undefined): boolean {
  return !!branch && branch.active && branch.kind === "fiziksel" && branch.posSource === "modpos";
}

/** Kasası ModPOS olan açık şubeler; sıra numarası varsa kütüğün sırasıyla (sıra, sonra ad), yoksa verildiği sırayla */
export function modposBranches<T extends Row>(branches: readonly T[]): T[] {
  const out = branches.filter(hasModpos);
  return out.every((b) => typeof b.sortOrder === "number") ? sortBranches(out as (T & { sortOrder: number })[]) : out;
}

/** ModPOS'lu açık şubelerin adları (kütüğün sırasıyla); hiçbiri yoksa boş */
export function modposNames(branches: readonly Row[]): string[] {
  return modposBranches(branches).map((b) => b.name);
}

/** Adların okunuşu: "Tuzla", "Tuzla ve Kadıköy", "Tuzla, Kadıköy ve Moda" */
export function namesText(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ve ${names.at(-1)}`;
}

/** Firma geneli metnin ekinde hangi şube için olduğu: "Tuzla için"; hiçbir şube ModPOS'ta değilse null */
export function modposForText(names: readonly string[]): string | null {
  return names.length ? `${namesText(names)} için` : null;
}

/**
 * Seçili kapsamda ModPOS'lu şube var mı (Ayarlar'ın gezinmesi, şube seçiliyken yönergeler): "Tümü"de herhangi bir açık
 * şube, tek şube seçiliyken o şube. Bilinmeyen kapsam (online kanal, kapalı şube) ModPOS'suzdur
 */
export function modposInScope(branches: readonly Row[], scope: BranchScope): boolean {
  if (scope === ALL_BRANCHES) return branches.some(hasModpos);
  return hasModpos(branches.find((b) => b.id === scope));
}

/**
 * Şubenin bu günü ModPOS günü mü: kasası ModPOS olan şubede her gün; AsilPOS'a geçen şubede geçiş gününden önceki
 * günler (geçmiş ModPOS verisi). Geçiş günü girilmemiş AsilPOS şubesinin günleri eski kurala göre ModPOS sayılır
 * (AsilPOS'tan gelenler deneme; docs/ASILPOS.md › Geçiş günü). Şubesi verilmeyen eski kayıt Tuzla'nındır
 */
export function isModposDay(switchDays: SwitchDays, branchId: string | null | undefined, day: string): boolean {
  return !isCountedPosDay(switchDays, branchId, day);
}

/**
 * Şubelerin `from` gününden itibaren en az bir ModPOS günü var mı (dönem raporlarının "ModPOS …" notu): ModPOS'lu şube
 * hep; AsilPOS'a geçen şube yalnız dönem geçiş gününden önce başlıyorsa
 */
export function hasModposDaysFrom(branches: readonly Pick<BranchRow, "id" | "kind">[], switchDays: SwitchDays, from: string): boolean {
  return branches.some((b) => b.kind === "fiziksel" && isModposDay(switchDays, b.id, from));
}
