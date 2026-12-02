import { pushActor, SITE_UNREACHABLE, type PushFailure } from "./push";
import type { SiteMenuItem } from "./schema";

/**
 * Siteyle şube üyeliği (P5; tasarım docs/planlar/kasa-menu-panelden.md §8.1, sitenin docs/PANEL-MENU.md › Kalemin
 * şubeleri). Saf kısım: sunucu (src/server/site-menu/listed.ts) ve testler paylaşır.
 *
 * - **Yazım:** ürün kartı › Satıldığı şubeler › "Müşteri menüsünde de göster" (ana şube dışındaki site şubesi, bugün
 *   Marina) ve Menüde › "Bu şubede satılmasın / satılsın" (P10; ana şube dahil) bağlı kalemi o şubenin menüsüne koyar
 *   ya da çıkarır: `POST /api/panel/menu {id, branch, listed, actor, expect: {listed}}` (yalnız panelin anahtarı;
 *   `branch` zorunlu; `listed` tek başına gelir).
 * - **Ana şube (Tuzla, P10):** web ve şubesiz uygulama onun listesidir. Kalem başka bir şubede de satılıyorsa Tuzla'dan
 *   çıkarılabilir (fiyat değişmez: Tuzla'nın fiyatı taban, öbür şube kendi satırıyla ya da tabanla satmaya devam eder).
 *   Yalnız Tuzla'da satılan kalem Tuzla'dan çıkarılmaz: her yerden kaldırmak "Menüden kaldır"ın işi. Tuzla'ya geri koyma
 *   (`homeReturn`: panelde kalemin Tuzla satırı var, yani daha önce orada satıldı) tek şubeli kalem kuralına takılmaz:
 *   Tuzla tabanla satar, öbür şubenin fiyatı yerinde kalır. Tuzla'da hiç satılmamış tek şubeli kaleme (Marina'ya özel
 *   kalem) Tuzla eklemek bugünkü gibi reddedilir (fiyatın şube satırına taşınması henüz yok).
 * - **Bayrak:** site okumada `writes.listed` duyurmadıysa (eski site) seçenek yok, eylem de reddeder.
 * - **Tek şubeli kalem** (§8.1): yalnız bir şubede satılan bağlı kalemin fiyatı sitede tabandadır. Ana şube dışındaki
 *   tek şubenin kalemi başka bir şubeye eklenirse ilk şubenin fiyatı o şubenin satırına taşınmalıdır; o adım henüz yok,
 *   panel bu yazımı reddeder (bugün iki şubede olamaz: Tuzla buradan değişmez).
 */

/** Sitenin yazma ucu (fiyat ve durumla aynı uç) */
export const SITE_LISTED_PATH = "/api/panel/menu";

export interface ListedBody {
  id: string;
  branch: string;
  listed: boolean;
  actor: string;
  /** Kartın gördüğü (panelin kopyasındaki) durum: sitede bu arada değiştiyse site yazmaz, 409 `stale` */
  expect?: { listed: boolean };
}

/** Gövde, sözleşmedeki sırayla (id, branch, listed, actor, expect) */
export function buildListedBody(input: { id: string; branch: string; listed: boolean; actor: string | null | undefined; expect?: boolean }): ListedBody {
  const body: ListedBody = { id: input.id, branch: input.branch, listed: input.listed, actor: pushActor(input.actor) };
  if (input.expect !== undefined) body.expect = { listed: input.expect };
  return body;
}

/** Eski sitede (bayrak yok) seçeneğin yerindeki ve eylemin reddindeki cümle */
export const LISTED_UNSUPPORTED = "Müşteri menüsünü şube şube değiştirmek için sitenin güncel olması gerekiyor (laffogato.net bunu henüz desteklemiyor ya da menü çekilmedi).";

/** Menüden kaldırılmış kalemde şube şube menü değişmez (P10) */
export const ARCHIVED_LISTED_TEXT = "Bu ürün menüden kaldırılmış: şubelerin menüsü değişmez. Önce Menüye geri koyun; ürün eski şubelerinde döner.";

/** Ana şubenin müşteri menüsü (web ve şubesiz uygulama) buradan değişmez (P5; P10'dan beri planListed kullanmaz) */
export function homeListedText(homeName: string): string {
  return `${homeName} müşteri menüsü (web ve uygulama) buradan değişmez: ürün sitenin menüsünde durdukça ${homeName}'da da listelidir.`;
}

/** P10: yalnız ana şubede satılan kalem oradan tek başına çıkarılmaz (her şubeden kaldırmak "Menüden kaldır"ın işi) */
export function homeOnlyText(homeName: string): string {
  return `Bu ürün yalnız ${homeName}'da satılıyor: ${homeName}'dan çıkarınca hiçbir şubede kalmaz. Her yerden kaldırmak için "Menüden kaldır"ı kullanın.`;
}

/** Ana şube dışındaki tek şubenin kalemi başka şubeye eklenemez (fiyatın şube satırına taşınması henüz yok) */
export function singleBranchMoveText(onlyName: string): string {
  return `Bu ürün yalnız ${onlyName}'da satılıyor ve sitedeki fiyatı ${onlyName}'nın fiyatı (taban). Başka şubeye eklemek için önce fiyatın ${onlyName} satırına taşınması gerekir; bu adım henüz yok.`;
}

/**
 * Yalnız bir şubede (ana şube dışında) satılan bağlı kalemin fiyatı tabandır (§8.1): o şube için şube fiyatı yazılmaz.
 * Kalemin şube listesi `branches`; değilse null (yazılabilir)
 */
export function singleBranchPriceRefusal(
  item: Pick<SiteMenuItem, "branches">,
  branch: string,
  homeBranch: string | null,
  branchName: string,
  /**
   * Şubenin şu an geçerli kendi fiyat satırı var (P10: Tuzla'dan çıkarılmış kalemde Marina kendi satırıyla satar; tabanı
   * değiştirmek onun fiyatını değiştirmez, şube fiyatı yazılabilir)
   */
  ownRow = false,
): string | null {
  if (ownRow || !item.branches || item.branches.length !== 1 || item.branches[0] !== branch || branch === homeBranch) return null;
  return `Bu ürün yalnız ${branchName}'da satılıyor: sitedeki fiyatı ${branchName}'nın fiyatıdır (taban). Fiyatı ürünün satış fiyatından değiştirin; şube fiyatı yazılmaz.`;
}

export type ListedPlan =
  /** Sitede zaten öyle: istek gitmez */
  | { kind: "none" }
  /** Gönderilecek; `current` kartın gördüğü (expect) */
  | { kind: "write"; current: boolean }
  | { kind: "refuse"; error: string };

/**
 * Yazımın planı: bayrak, ana şube, kopyadaki kalem ve tek şubeli kalem kuralı. `item` panelin kopyasındaki kalem
 * (ana şubenin okuması; `branches` kalemi listeleyen şubeler). Kopyada `branches` yoksa (eski kopya) reddedilir:
 * neyin değiştiği bilinmeden yazılmaz.
 */
export function planListed(input: {
  item: (Pick<SiteMenuItem, "id" | "branches"> & Partial<Pick<SiteMenuItem, "archived">>) | null;
  branch: string;
  listed: boolean;
  homeBranch: string | null;
  writesListed: boolean;
  /** Şube adları (metinler için); yoksa kimlik */
  names?: Readonly<Record<string, string>>;
  /** P10: panelde kalemin ana şube satırı var (kalem daha önce Tuzla'da satıldı): Tuzla'ya geri koyma serbest */
  homeReturn?: boolean;
}): ListedPlan {
  const name = (id: string) => input.names?.[id] ?? id;
  if (!input.writesListed || !input.homeBranch) return { kind: "refuse", error: LISTED_UNSUPPORTED };
  if (!input.item) return { kind: "refuse", error: "Kalem sitenin son listesinde yok; Siteyle eşitleyip tekrar deneyin." };
  // P10: menüden kaldırılmış kalemin şubeleri değişmez (geri konunca eski şubelerinde döner)
  if (input.item.archived === true) return { kind: "refuse", error: ARCHIVED_LISTED_TEXT };
  const branches = input.item.branches;
  if (!branches) return { kind: "refuse", error: "Panelin site kopyası eski (kalemin şubeleri yok); Siteyle eşitleyip tekrar deneyin." };
  const current = branches.includes(input.branch);
  if (current === input.listed) return { kind: "none" };
  if (input.branch === input.homeBranch) {
    // Tuzla'dan çıkarma: kalem başka bir şubede kalmalı
    if (!input.listed && !branches.some((b) => b !== input.homeBranch)) return { kind: "refuse", error: homeOnlyText(name(input.homeBranch)) };
    // Tuzla'ya ekleme: Marina'ya özel kalemin tabanı Marina'nın fiyatıdır; yalnız daha önce Tuzla'da satılmışsa döner
    if (input.listed && branches.length === 1 && !input.homeReturn) return { kind: "refuse", error: singleBranchMoveText(name(branches[0]!)) };
    return { kind: "write", current };
  }
  if (input.listed && branches.length === 1 && branches[0] !== input.homeBranch && branches[0] !== input.branch) {
    return { kind: "refuse", error: singleBranchMoveText(name(branches[0])) };
  }
  return { kind: "write", current };
}

/** Yazımdan sonraki şube listesi (yanıt okunamazsa gönderilenden; sıra korunur, yeni şube sona) */
export function branchesAfter(before: readonly string[], branch: string, listed: boolean): string[] {
  const rest = before.filter((b) => b !== branch);
  return listed ? [...rest, branch] : rest;
}

/**
 * Yazım olmayınca gösterilen metin. `branchName`: "Marina". Zaman aşımında istek siteye varmış olabilir: panel yanıttan
 * sonra siteyi yeniden okur.
 */
export function listedFailureMessage(failure: PushFailure, branchName: string): string {
  const consequence = `${branchName} müşteri menüsü değişmedi`;
  if (failure.kind === "off") return `Site bağlantısı kurulmamış (KARAOKE_SYNC_SECRET); ${consequence}.`;
  if (failure.kind === "network") return `${SITE_UNREACHABLE}; ${consequence}. Tekrar deneyin.`;
  if (failure.kind === "timeout") return `Site 8 saniyede yanıt vermedi; değişiklik sitede yapılmış olabilir. Panel siteyi hemen yeniden okuyor: birazdan sayfayı yenileyip bakın.`;
  switch (failure.status) {
    case 409:
      if (failure.error === "stale") return `Bu ürünün ${branchName} menüsündeki yeri sitede bu arada değişti; güncel durum panele yüklendi: bakıp yeniden deneyin.`;
      return `Site değişikliği kabul etmedi (${failure.error ?? "çakışma"}); ${consequence}.`;
    case 404:
      if (failure.error === "not_found") return "Bu ürünün bağlı olduğu kalem sitede yok; bağlantıyı kaldırın ya da yeniden bağlayın.";
      return `Sitede panel menü ucu yok (laffogato.net güncel değil); ${consequence}.`;
    case 400:
      if (failure.field === "branch") return `Site şubeyi tanımadı; ${consequence}.`;
      if (failure.field === "id") return `Bu kalem şubeye göre listelenemez (sitenin seçenek kalemi); ${consequence}.`;
      return `Site değeri kabul etmedi (${failure.field ?? "geçersiz alan"}); ${consequence}.`;
    case 401:
      return `Site isteği reddetti (imza: iki projedeki KARAOKE_SYNC_SECRET aynı mı, sunucu saatleri doğru mu?); ${consequence}.`;
    case 403:
      return `Site bu anahtarla şube menüsünü değiştirmeye izin vermiyor (yalnız panelin anahtarı); ${consequence}.`;
    case 503:
      return `Sitede bağlantı kapalı ya da veritabanı okunamadı; ${consequence}. Tekrar deneyin.`;
    default:
      return `${SITE_UNREACHABLE} (HTTP ${failure.status}); ${consequence}. Tekrar deneyin.`;
  }
}

/**
 * Kalem açmada (`branches` ile) sitenin istenmeyen şubede de listelediği şubeler: yanıtın `item.branches`'ı
 * istenenlerden fazlaysa ya da `otherBranchesClosed: false` geldiyse ve şubeler okunamadıysa düzeltilmeli
 * (sitenin "P5 için" maddesi). Döner: fazla şubeler; şubeler okunamadı ve site kapatamadığını söylediyse null
 * (bilinmiyor: düzeltilmiş sayılmaz)
 */
export function extraCreateBranches(requested: readonly string[], item: Pick<SiteMenuItem, "branches"> | null, otherBranchesClosed: boolean | null): string[] | null {
  if (!item?.branches) return otherBranchesClosed === false ? null : [];
  const want = new Set(requested);
  return item.branches.filter((b) => !want.has(b));
}

/** Kalem sitede açıldı ama fazla şubeden çıkarılamadı: panelde ürün açılmadı, Tekrar dene aynı isteği gönderir */
export function createBranchesUnsettledMessage(extraNames: string): string {
  return `Ürün sitede açıldı ama ${extraNames} menüsünden çıkarılamadı (orada da görünebilir); panelde ürün açılmadı. Tekrar dene: aynı ürün ikinci kez açılmaz, site eksik şubeyi kapatır.`;
}
