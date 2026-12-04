import { branchSlotFacts, rowsOf, type BranchPriceRule } from "@/lib/prices/branch";

import { pushActor, SITE_UNREACHABLE, siteRefusalText, type PushFailure } from "./push";
import type { SiteBranchPrice, SiteMenuItem } from "./schema";

/**
 * Siteyle şube üyeliği (P5; tasarım docs/planlar/kasa-menu-panelden.md §8.1, sitenin docs/PANEL-MENU.md › Kalemin
 * şubeleri). Saf kısım: sunucu (src/server/site-menu/listed.ts) ve testler paylaşır.
 *
 * - **Yazım:** ürün kartı › Satıldığı şubeler › "Müşteri menüsünde de göster" (ana şube dışındaki site şubesi, bugün
 *   Marina) ve Menüde › "Bu şubede satılmasın / satılsın" (P10; ana şube dahil) bağlı kalemi o şubenin menüsüne koyar
 *   ya da çıkarır: `POST /api/panel/menu {id, branch, listed, actor, expect: {listed}}` (yalnız panelin anahtarı;
 *   `branch` zorunlu; `listed` tek başına gelir).
 * - **Son şube (P10):** "Bu şubede satılmasın" kalemin son şubesinde reddedilir (Tuzla, Marina ya da başka şube fark
 *   etmez): kalem hiçbir şubede kalmazdı. Her yerden kaldırmak "Menüden kaldır"ın işi (LAST_BRANCH_TEXT).
 * - **Fiyat bağı kuralı (P10):** bağlı kalemde ana şube (Tuzla) dışındaki bir şube, kendi geçerli şube fiyatı satırı
 *   yoksa tabanla (ürünün satış fiyatı) satar. Taban Tuzla'nındır: Tuzla satarken öbür şubeler onu izleyebilir; Tuzla
 *   satmazken iki şube asla aynı taban üzerinden birbirine bağlanmaz. Bu yüzden:
 *   - Tuzla'dan çıkarma, satışta kalan her öbür şubenin kendi geçerli fiyat satırı varsa yapılır (yoksa o şube
 *     Tuzla'nın fiyatıyla kalırdı ve Tuzla'nın sonraki fiyatı onu da değiştirirdi).
 *   - Tuzla satmazken bir şube eklemek (Tuzla'ya geri koyma, Marina'ya özel kaleme Tuzla, hiç satılmamış kalem
 *     dahil), satışta olan her öbür şubenin kendi geçerli fiyat satırı varken yapılır (yoksa yeni şube onun fiyatıyla
 *     satardı). Panelde Tuzla satırının olması kanıt sayılmaz (göç 0106 her bağlı kaleme Tuzla satırı açtı).
 *   Ret metni şubeyi ve yolu söyler: "Önce Marina için kendi fiyatını girin (Fiyatlar), sonra Tuzla'dan kaldırın".
 *   Şube fiyatı yazımı aynı kuralı izler (branchPriceLinkRefusal; yazım hep o şubenin kendi satırına).
 * - **Bayrak:** site okumada `writes.listed` duyurmadıysa (eski site) seçenek yok, eylem de reddeder.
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
export const ARCHIVED_LISTED_TEXT = "Bu ürün menüden kaldırılmış: şubelerin menüsü değişmez. Önce Menüye geri koyun.";

/** Ana şubenin müşteri menüsü (web ve şubesiz uygulama) buradan değişmez (P5; P10'dan beri planListed kullanmaz) */
export function homeListedText(homeName: string): string {
  return `${homeName} müşteri menüsü (web ve uygulama) buradan değişmez: ürün sitenin menüsünde durdukça ${homeName}'da da listelidir.`;
}

/** P10: kalemin son şubesinden "Bu şubede satılmasın" (hiçbir şubede kalmazdı; her yerden kaldırmak "Menüden kaldır") */
export const LAST_BRANCH_TEXT = 'Ürün başka şubede satılmıyor; tamamen kaldırmak için "Menüden kaldır"ı kullanın.';

/**
 * Fiyat bağı kuralının ret metni: `missing` kendi geçerli fiyatı olmayan şubelerin adları, `then` ardından yapılacak
 * ("Tuzla'dan kaldırın", "Tuzla menüsüne ekleyin")
 */
export function ownPriceFirstText(missing: readonly string[], then: string): string {
  return `Önce ${missing.join(" ve ")} için kendi fiyatını girin (Fiyatlar), sonra ${then}.`;
}

/**
 * Şubenin şu an (`t`) geçerli kendi fiyat satırı var mı: M ve (kalem sitede iki boyluysa) L kendi satırından. Yoksa ya
 * da bir boyu tabanı izliyorsa (L'si 0, "Taban fiyata dön" satırı) şube o boyu tabanla satar
 */
export function ownsBranchPrice(base: { priceMinor: number; priceMinorL: number }, rows: readonly BranchPriceRule[], t: number): boolean {
  if (!branchSlotFacts(base, rows, t, "M").own) return false;
  return base.priceMinorL > 0 ? branchSlotFacts(base, rows, t, "L").own : true;
}

/** Kalemi listeleyen şubelerden kendi geçerli fiyatı olanlar (ana şube hariç: Tuzla'nın fiyatı tabandır) */
export function ownPricedBranches(
  item: Pick<SiteMenuItem, "id" | "branches" | "priceMinor" | "priceMinorL">,
  rows: readonly SiteBranchPrice[],
  homeBranch: string | null,
  t: number,
): string[] {
  return (item.branches ?? []).filter((b) => b !== homeBranch && ownsBranchPrice(item, rowsOf(rows, item.id, b), t));
}

/**
 * Şube fiyatı yazımının fiyat bağı kuralı (P10): yazım hep `branch`'in kendi satırına gider, tabanı değiştirmez. Tuzla
 * kalemi satmazken yazımdan sonra `branch` tabanla satacaksa (Taban fiyata dön, L'si tabanı izleyen satır) ve satışta
 * olan başka bir şube de tabanla satıyorsa iki şube aynı taban üzerinden bağlanırdı: reddedilir. Değilse null.
 * `ownPriced`: şu an kendi geçerli fiyatı olan şubeler; `ownsAfter`: yazımdan sonra `branch`'in kendi fiyatı var mı
 */
export function branchPriceLinkRefusal(
  item: Pick<SiteMenuItem, "branches">,
  input: { branch: string; homeBranch: string | null; ownPriced: readonly string[]; ownsAfter: boolean; names?: Readonly<Record<string, string>> },
): string | null {
  const branches = item.branches;
  if (input.ownsAfter || !branches || !input.homeBranch || branches.includes(input.homeBranch)) return null;
  const onBase = branches.filter((b) => b !== input.branch && !input.ownPriced.includes(b));
  if (!onBase.length) return null;
  const name = (id: string) => input.names?.[id] ?? id;
  return `${onBase.map(name).join(" ve ")} bu ürünü tabanla (ürünün satış fiyatıyla) satıyor ve ${name(input.homeBranch)} satmıyor: ${name(input.branch)} da tabana dönerse iki şubenin fiyatı birbirine bağlanır. ${name(input.branch)} için kendi fiyatını girin ya da önce ${onBase.map(name).join(" ve ")} için kendi fiyatını girin.`;
}

export type ListedPlan =
  /** Sitede zaten öyle: istek gitmez */
  | { kind: "none" }
  /** Gönderilecek; `current` kartın gördüğü (expect) */
  | { kind: "write"; current: boolean }
  | { kind: "refuse"; error: string };

/**
 * Yazımın planı: bayrak, ana şube, kopyadaki kalem, son şube ve fiyat bağı kuralı. `item` panelin kopyasındaki kalem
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
  /** P10: kalemi listeleyen şubelerden kendi geçerli fiyat satırı olanlar (ownPricedBranches); verilmezse hiçbiri */
  ownPriced?: readonly string[];
}): ListedPlan {
  const name = (id: string) => input.names?.[id] ?? id;
  if (!input.writesListed || !input.homeBranch) return { kind: "refuse", error: LISTED_UNSUPPORTED };
  if (!input.item) return { kind: "refuse", error: "Kalem sitenin son listesinde yok; Siteyle eşitleyip tekrar deneyin." };
  // P10: menüden kaldırılmış kalemin şubeleri değişmez (önce Menüye geri koy)
  if (input.item.archived === true) return { kind: "refuse", error: ARCHIVED_LISTED_TEXT };
  const branches = input.item.branches;
  if (!branches) return { kind: "refuse", error: "Panelin site kopyası eski (kalemin şubeleri yok); Siteyle eşitleyip tekrar deneyin." };
  const current = branches.includes(input.branch);
  if (current === input.listed) return { kind: "none" };
  const home = input.homeBranch;
  const own = new Set(input.ownPriced ?? []);
  if (!input.listed) {
    const rest = branches.filter((b) => b !== input.branch);
    // Son şube: kalem hiçbir şubede kalmazdı
    if (!rest.length) return { kind: "refuse", error: LAST_BRANCH_TEXT };
    // Tuzla'dan çıkarma: kalan her şube kendi fiyatıyla satmalı (yoksa Tuzla'nın tabanıyla kalırdı)
    if (input.branch === home) {
      const missing = rest.filter((b) => b !== home && !own.has(b));
      if (missing.length) return { kind: "refuse", error: ownPriceFirstText(missing.map(name), `${name(home)}'dan kaldırın`) };
    }
    return { kind: "write", current };
  }
  // Ekleme: Tuzla satarken öbür şubeler Tuzla'nın tabanını izleyebilir. Tuzla satmazken tabanla satan bir şube varsa
  // eklenen şube (Tuzla dahil) onun fiyatına bağlanırdı
  if (!branches.includes(home)) {
    const missing = branches.filter((b) => !own.has(b));
    if (missing.length) return { kind: "refuse", error: ownPriceFirstText(missing.map(name), `${name(input.branch)} menüsüne ekleyin`) };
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
      if (failure.message) return siteRefusalText(failure, consequence)!;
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
