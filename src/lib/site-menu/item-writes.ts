import { pushActor, SITE_UNREACHABLE, siteRefusalText, type PushFailure } from "./push";
import type { SiteCategory, SiteMenuItem } from "./schema";

/**
 * Ürün kartından kalemin menüdeki yeri (P10; tasarım docs/planlar/kasa-menu-panelden.md §8.3 M-C2 ve M-E1,
 * docs/planlar/menu-yonetimi.md §6.1; sitenin docs/PANEL-MENU.md › "Menüden kaldır" ve "Kalemin kategorisi"). Saf kısım:
 * sunucu (src/server/site-menu/item-writes.ts) ve testler paylaşır.
 *
 * - **Menüden kaldır / Menüye geri koy:** bağlı kalemde önce sitede `POST /api/panel/menu {id, archived, actor}`
 *   (`archived` tek başına gelir, `expect` okunmaz; yalnız panelin anahtarı). Site her şubede, uygulamada, webde ve
 *   kasalarda kaldırır; şube satırları, fiyatlar ve geçmiş satışlar yerinde kalır. Sitede ürün silinmez.
 * - **Menü kategorisi:** bağlı kalemde `POST /api/panel/menu {id, categoryKey, actor, expect: {categoryKey}}` (sitenin
 *   kategorilerinden biri; kalem yeni kategorinin sonuna düşer).
 * - **Bayrak:** site okumada `writes.archive` / `writes.category` duyurmadıysa (eski site) düğme kapalı, nedeni yazılı;
 *   eylem de siteye gitmeden reddeder.
 *
 * Bağsız (yalnız panelde) kalemde aynı eylemler panelin kendi verisine yazar (src/server/menu/sale-items.ts ›
 * setSaleItemMenuRemoved; ad ve kategori ürünün kendi adı ve kategorisidir).
 */

/** Sitenin yazma ucu (fiyat, durum, ad ve şubeyle aynı uç) */
export const SITE_ITEM_WRITE_PATH = "/api/panel/menu";

export const ARCHIVE_UNSUPPORTED = "Menüden kaldırmak için sitenin güncel olması gerekiyor (laffogato.net bunu henüz desteklemiyor ya da menü çekilmedi).";
export const CATEGORY_UNSUPPORTED =
  "Menü kategorisini buradan değiştirmek için sitenin güncel olması gerekiyor (laffogato.net bunu henüz desteklemiyor ya da menü çekilmedi).";

/**
 * Bağlı kalemi menüye geri koymanın sonucu (sitenin kuralı): site kalemi bütün şubelerinde yeniden satışa açar ve sitede
 * Tükendi yapılmışsa onu da kaldırır; panelin Tükendi kaydı (Siparişler › Tükenenler) ayrıdır, korunur
 */
export const RESTORE_NOTE =
  "Menüye geri koyunca ürün sitenin bütün şubelerinde yeniden satışa açılır (sitede Tükendi yapılmışsa o da kalkar); panelde Tükendi yaptıklarınız korunur.";

/** Kaldırılmamış bağlı kalemde sitenin menü bayrağı her şubede kapalı (`onMenu: false`): kart bunu bir satırla söyler */
export const SITE_CLOSED_NOTE =
  "Bu ürün sitede şu an her şubede kapalı (sitenin menü bayrağı kapalı). Menüden kaldırıp geri koyarsanız bütün şubelerde satışa açılır.";

/** Onay penceresinin metni: ne olur, ne değişmez, nasıl geri alınır */
export function archiveConfirmText(name: string, opts: { bound: boolean; branches: string }): string {
  const where = opts.bound ? "uygulamada, webde, masa QR'ında ve bütün kasalarda" : `${opts.branches || "şubelerin"} kasasında`;
  const back = opts.bound ? RESTORE_NOTE : `İstediğiniz an "Menüye geri koy" ile eskisi gibi döner.`;
  return `${name} menüden kalkar: ${where} satılmaz. Geçmiş satışlar, maliyet ve raporlar değişmez; ürün panelde kalır. ${back}`;
}

/** Bağlı kalemi menüye geri koymanın onay metni */
export function restoreConfirmText(name: string): string {
  return `${name} menüye döner: uygulamada, webde, masa QR'ında ve kasalarda yeniden satılır. ${RESTORE_NOTE}`;
}

/**
 * "Bu şubede satılmasın" onay metni (P10, tek şubeden kaldır). Bağlı üründe o şubenin müşteri yüzleri (ana şubede web ve
 * şube söylemeyen uygulama da) ve kasası; bağsız üründe yalnız o şubenin kasası. Öbür şubeler etkilenmez, geri alınabilir.
 * `geri`: geri almanın yeri (ekranın düğmesi); verilmezse ürün kartınınki
 */
export function branchOffConfirmText(name: string, branchName: string, opts: { bound: boolean; home: boolean; geri?: string }): string {
  const where = !opts.bound
    ? `${branchName} kasasında`
    : opts.home
      ? `${branchName} kasasında, webde, şube seçilmemiş uygulamada ve ${branchName} masa QR'ında`
      : `${branchName} kasasında, uygulamada (şube ${branchName}) ve ${branchName} masa QR'ında`;
  return `${name} ${where} satılmaz; öbür şubelerde satılmaya devam eder. Fiyat, geçmiş satışlar ve raporlar değişmez. İstediğiniz an ${opts.geri ?? `aynı yerden "Bu şubede satılsın" ile`} geri gelir.`;
}

export interface ArchiveBody {
  id: string;
  archived: boolean;
  actor: string;
}

/** Gövde, sözleşmedeki sırayla (id, archived, actor); `expect` gönderilmez (site okumaz) */
export function buildArchiveBody(input: { id: string; archived: boolean; actor: string | null | undefined }): ArchiveBody {
  return {
    id: input.id,
    archived: input.archived,
    actor: pushActor(input.actor),
  };
}

export type ItemWritePlan<B> =
  /** Sitede zaten öyle: istek gitmez */
  { kind: "none" } | { kind: "write"; body: B } | { kind: "refuse"; error: string };

/** Kopyadaki kalem menüden kaldırılmış mı (eski sitede alan yok: hayır) */
export const isArchived = (item: Pick<SiteMenuItem, "archived"> | null | undefined): boolean => item?.archived === true;

/** Menüden kaldır / geri koy planı: bayrak, kopyadaki kalem ve şimdiki durum */
export function planArchive(input: {
  item: Pick<SiteMenuItem, "id" | "archived"> | null;
  archived: boolean;
  writesArchive: boolean;
  actor: string | null | undefined;
}): ItemWritePlan<ArchiveBody> {
  if (!input.writesArchive) return { kind: "refuse", error: ARCHIVE_UNSUPPORTED };
  if (!input.item)
    return {
      kind: "refuse",
      error: "Kalem sitenin son listesinde yok; Siteyle eşitleyip tekrar deneyin.",
    };
  if (isArchived(input.item) === input.archived) return { kind: "none" };
  return {
    kind: "write",
    body: buildArchiveBody({
      id: input.item.id,
      archived: input.archived,
      actor: input.actor,
    }),
  };
}

/** Menüden kaldırma yazılamayınca metin. `archived`: istenen (true: kaldır, false: geri koy) */
export function archiveFailureMessage(failure: PushFailure, archived: boolean, sameName?: string | null): string {
  const consequence = archived ? "ürün menüde kaldı" : "ürün menüye dönmedi";
  if (failure.kind === "off") return `Site bağlantısı kurulmamış (KARAOKE_SYNC_SECRET); ${consequence}.`;
  if (failure.kind === "network") return `${SITE_UNREACHABLE}; ${consequence}. Tekrar deneyin.`;
  if (failure.kind === "timeout")
    return "Site 8 saniyede yanıt vermedi; değişiklik sitede yapılmış olabilir. Panel siteyi hemen yeniden okuyor: birazdan sayfayı yenileyip bakın.";
  switch (failure.status) {
    case 409:
      if (failure.error === "duplicate_name")
        return `Sitede bu adı taşıyan başka bir ürün var${sameName ? ` (${sameName})` : ""}; ${consequence}. Önce birinin adını değiştirin.`;
      return `Site değişikliği kabul etmedi (${failure.error ?? "çakışma"}); ${consequence}.`;
    case 404:
      if (failure.error === "not_found") return "Bu ürünün bağlı olduğu kalem sitede yok; bağlantıyı kaldırın ya da yeniden bağlayın.";
      return `Sitede panel menü ucu yok (laffogato.net güncel değil); ${consequence}.`;
    case 400:
      if (failure.message) return siteRefusalText(failure, consequence)!;
      if (failure.field === "id") return `Bu kalem menüden kaldırılamaz (sitenin seçenek kalemi: şurup, ekstra shot, bitkisel süt); ${consequence}.`;
      if (failure.field === "archived" || failure.field === "body") return `Site bu isteği tanımadı (laffogato.net güncel değil); ${consequence}.`;
      return `Site değeri kabul etmedi (${failure.field ?? "geçersiz alan"}); ${consequence}.`;
    case 401:
      return `Site isteği reddetti (imza: iki projedeki KARAOKE_SYNC_SECRET aynı mı, sunucu saatleri doğru mu?); ${consequence}.`;
    case 403:
      return `Site bu anahtarla menüden kaldırmaya izin vermiyor (yalnız panelin anahtarı); ${consequence}.`;
    case 503:
      return `Sitede bağlantı kapalı ya da veritabanı okunamadı; ${consequence}. Tekrar deneyin.`;
    default:
      return `${SITE_UNREACHABLE} (HTTP ${failure.status}); ${consequence}. Tekrar deneyin.`;
  }
}

export interface CategoryBody {
  id: string;
  categoryKey: string;
  actor: string;
  expect?: { categoryKey: string };
}

/** Gövde, sözleşmedeki sırayla (id, categoryKey, actor, expect); `expect` panelin kopyasındaki kategori */
export function buildCategoryBody(input: { id: string; categoryKey: string; actor: string | null | undefined; expectKey: string | null }): CategoryBody {
  const body: CategoryBody = {
    id: input.id,
    categoryKey: input.categoryKey,
    actor: pushActor(input.actor),
  };
  if (input.expectKey) body.expect = { categoryKey: input.expectKey };
  return body;
}

/** Kategori taşıma planı: bayrak, sitenin kategorileri (bilinmeyen anahtar gitmez) ve kopyadaki kalem */
export function planCategory(input: {
  item: Pick<SiteMenuItem, "id" | "categoryKey"> | null;
  categoryKey: string;
  categories: readonly SiteCategory[];
  writesCategory: boolean;
  actor: string | null | undefined;
}): ItemWritePlan<CategoryBody> {
  if (!input.writesCategory) return { kind: "refuse", error: CATEGORY_UNSUPPORTED };
  if (!input.categories.some((c) => c.key === input.categoryKey))
    return {
      kind: "refuse",
      error: "Bu kategori sitenin listesinde yok; Siteyle eşitleyip tekrar deneyin.",
    };
  if (!input.item)
    return {
      kind: "refuse",
      error: "Kalem sitenin son listesinde yok; Siteyle eşitleyip tekrar deneyin.",
    };
  if (input.item.categoryKey === input.categoryKey) return { kind: "none" };
  return {
    kind: "write",
    body: buildCategoryBody({
      id: input.item.id,
      categoryKey: input.categoryKey,
      actor: input.actor,
      expectKey: input.item.categoryKey || null,
    }),
  };
}

/** Kategori yazılamayınca metin */
export function categoryFailureMessage(failure: PushFailure): string {
  const consequence = "kategori değişmedi";
  if (failure.kind === "off") return `Site bağlantısı kurulmamış (KARAOKE_SYNC_SECRET); ${consequence}.`;
  if (failure.kind === "network") return `${SITE_UNREACHABLE}; ${consequence}. Tekrar deneyin.`;
  if (failure.kind === "timeout")
    return "Site 8 saniyede yanıt vermedi; değişiklik sitede yapılmış olabilir. Panel siteyi hemen yeniden okuyor: birazdan sayfayı yenileyip bakın.";
  switch (failure.status) {
    case 409:
      if (failure.error === "stale")
        return `Bu ürünün kategorisi sitede bu arada değişti; ${consequence}. Güncel durum panele yüklendi: bakıp yeniden deneyin.`;
      return `Site değişikliği kabul etmedi (${failure.error ?? "çakışma"}); ${consequence}.`;
    case 404:
      if (failure.error === "not_found") return "Bu ürünün bağlı olduğu kalem sitede yok; bağlantıyı kaldırın ya da yeniden bağlayın.";
      return `Sitede panel menü ucu yok (laffogato.net güncel değil); ${consequence}.`;
    case 400:
      if (failure.message) return siteRefusalText(failure, consequence)!;
      if (failure.field === "categoryKey") return `Site bu kategoriyi tanımadı; ${consequence}. Siteyle eşitleyip yeniden deneyin.`;
      if (failure.field === "body") return `Site bu isteği tanımadı (laffogato.net güncel değil); ${consequence}.`;
      return `Site değeri kabul etmedi (${failure.field ?? "geçersiz alan"}); ${consequence}.`;
    case 401:
      return `Site isteği reddetti (imza: iki projedeki KARAOKE_SYNC_SECRET aynı mı, sunucu saatleri doğru mu?); ${consequence}.`;
    case 403:
      return `Site bu anahtarla kategori değiştirmeye izin vermiyor (yalnız panelin anahtarı); ${consequence}.`;
    case 503:
      return `Sitede bağlantı kapalı ya da veritabanı okunamadı; ${consequence}. Tekrar deneyin.`;
    default:
      return `${SITE_UNREACHABLE} (HTTP ${failure.status}); ${consequence}. Tekrar deneyin.`;
  }
}

/**
 * Kategori penceresinin uyarısı (sitenin belgesi: "panelin onay penceresi bunu söylemelidir"): uygulamadaki seçenekler
 * (süt, şurup, shot) kategoriye göre gelir; tatlı ve atıştırmalıkta hiç yoktur
 */
export const CATEGORY_OPTIONS_NOTE =
  "Uygulamada ürünün seçenekleri (süt, şurup, ekstra shot gibi) kategoriye göre gelir: yeni kategoride seçenekler değişebilir; tatlı ve atıştırmalık kategorilerinde seçenek yoktur. Kasada ürün yeni kategorinin sonunda görünür.";
