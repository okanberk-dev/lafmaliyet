import { ALL_BRANCHES } from "@/lib/branches";

import type { PanelSize } from "./new-product";
import { pushActor, SITE_UNREACHABLE, type PushFailure } from "./push";
import { SITE_MONEY_MAX_MINOR, type SiteCategory, type SiteMenuItem } from "./schema";
import type { SiteMenuSlot } from "./slot";

/**
 * Ürünler › Yeni ürün › "Sitede de satılsın" (saf kısım; tasarım docs/planlar/menu-yonetimi.md §4.3, B2). Panel kalemi
 * önce sitede açar (POST /api/panel/menu/items, imzalı, panelin anahtarıyla), site 2xx verince aynı istekte panel
 * ürün(ler)ini açar ve kaleme bağlar (src/server/site-menu/create.ts). Kalem sitede açılınca uygulamaya, webe ve
 * AsilPOS kasalarına kendiliğinden gider.
 *
 * Bu adımda seçenek yalnız sitenin ana şubesi (`homeBranch`) için ürün açar: panelin şube seçimi "Tümü" ya da ana
 * şubeyken görünür, eylem de aynı kuralla reddeder. Öteki şubenin kendi ürününü panelden açmak sonraki adımdır
 * (docs/planlar/menu-yonetimi.md K28, docs/planlar/sube-urunleri.md).
 *
 * Tekrar güvenliği (site ile sözleşme, 29 Kasım 2026): gövdedeki `requestId` pencere açıkken sabittir. Site aynı
 * `requestId`'yi tanırsa 200 `{item, created:false}` döner; tanıyamazsa aynı adlı kalem için 409 `duplicate_name`.
 * Sonucu bilinmeyen bir denemeden (zaman aşımı, ağ hatası, 5xx) sonra gelen 409 "ürün ilk denemede açılmış" sayılır.
 */

/** Sitenin kalem açma ucu */
export const SITE_CREATE_PATH = "/api/panel/menu/items";
/** Sitedeki ad en çok bu kadar karakter (sitenin kuralı) */
export const SITE_ITEM_NAME_MAX = 120;
/** KDV seçenekleri: null = menünün varsayılanı (sitenin ayarı), ötekiler yüzde */
export const SITE_TAX_CHOICES: readonly (number | null)[] = [null, 20, 10, 1];

export interface SiteCreateBody {
  requestId: string;
  actor: string;
  name: string;
  categoryKey: string;
  /** Kuruş, KDV dahil: M ya da tek fiyat */
  priceMinor: number;
  /** Kuruş, KDV dahil: L; 0 = tek boy */
  priceMinorL: number;
  /** null = menünün varsayılanı */
  taxRatePct: number | null;
  /** Menüde hemen görünsün */
  onMenu: boolean;
}

/** Sitedeki ad: boşluklar teke iner, baştaki ve sondaki boşluk atılır */
export function cleanSiteName(name: string): string {
  return name.normalize("NFC").replace(/\s+/g, " ").trim();
}

/** Gövde, sözleşmedeki sırayla (requestId, actor, name, categoryKey, fiyatlar, KDV, onMenu) */
export function buildCreateBody(input: Omit<SiteCreateBody, "actor"> & { actor: string | null | undefined }): SiteCreateBody {
  return {
    requestId: input.requestId,
    actor: pushActor(input.actor),
    name: cleanSiteName(input.name),
    categoryKey: input.categoryKey,
    priceMinor: input.priceMinor,
    priceMinorL: input.priceMinorL,
    taxRatePct: input.taxRatePct,
    onMenu: input.onMenu,
  };
}

/** Sitenin aynı ad kuralı: Türkçe büyük / küçük harf ve boşluk farkı gözetilmez ("Fıstıklı  latte" = "FISTIKLI LATTE") */
export function siteNameKey(name: string): string {
  return cleanSiteName(name).toLocaleLowerCase("tr-TR");
}

/** Sitenin son listesinde aynı adlı kalem (istek gitmeden uyarı); yoksa null */
export function siteNameTaken(name: string, items: readonly Pick<SiteMenuItem, "id" | "name">[]): Pick<SiteMenuItem, "id" | "name"> | null {
  const key = siteNameKey(name);
  if (!key) return null;
  return items.find((i) => siteNameKey(i.name) === key) ?? null;
}

/**
 * Seçeneğin durumu: site bağı yoksa hiç görünmez (sitesi olmayan işletme, §16); bağ var ama site kalem açma ucunu,
 * kategorilerini ya da ana şubesini (`homeBranch`) duyurmadıysa (eski site, §6.5; ana şube panelin şube listesinde de
 * olmalı) yerinde tek cümle. Şube seçimi "Tümü" ya da ana şube değilse anahtar yok, yerinde "şimdilik yalnız ana
 * şube için" cümlesi; öyleyse anahtar (varsayılan açık). `homeName` panelin şube listesindeki ad.
 */
export type SiteCreateOption =
  | { kind: "hidden" }
  | { kind: "unsupported" }
  | { kind: "other-branch"; homeName: string }
  | { kind: "available"; categories: SiteCategory[]; homeName: string };

/** Şube seçimi sitede satışa izin veriyor mu: "Tümü" ya da sitenin ana şubesi */
export function siteScopeAllowed(scope: string, homeBranch: string | null): boolean {
  return homeBranch !== null && (scope === ALL_BRANCHES || scope === homeBranch);
}

export function siteCreateOption(view: {
  configured: boolean;
  writesCreate: boolean;
  categories: readonly SiteCategory[];
  homeBranch: string | null;
  scope: string;
  branches: readonly { id: string; name: string }[];
}): SiteCreateOption {
  if (!view.configured) return { kind: "hidden" };
  const home = view.homeBranch ? view.branches.find((b) => b.id === view.homeBranch) : undefined;
  if (!view.writesCreate || !view.categories.length || !home) return { kind: "unsupported" };
  if (!siteScopeAllowed(view.scope, home.id)) return { kind: "other-branch", homeName: home.name };
  return { kind: "available", categories: [...view.categories], homeName: home.name };
}

/**
 * Yeni ürün penceresinin seçeneği (Ş-E4): şube seçiciden bağımsız; pencere "Hangi şubede satılacak"ta seçilen şubelere
 * göre açar ya da nedenini yazar (src/lib/menu/branches.ts › customerMenuChoice). Okuma değil, yalnız seçeneğin koşulu
 */
export function siteCreateOptionForDialog(view: Omit<Parameters<typeof siteCreateOption>[0], "scope">): SiteCreateOption {
  return siteCreateOption({ ...view, scope: ALL_BRANCHES });
}

/** Başka şube seçiliyken seçeneğin yerindeki cümle; eylem de aynı metinle reddeder */
export function otherBranchMessage(homeName: string): string {
  return `Bu seçenek şimdilik yalnız ${homeName} için. Bu şubenin ürününü kasadan ya da telefondan (AsilPOS Uzaktan) ekleyin.`;
}

/**
 * Anahtarın etiketi (Ş-E4'ten beri "Müşteri menüsünde de göster"; eski adı "Sitede de satılsın"): müşteri yüzünün hangi
 * şubenin olduğunu söyler
 */
export function siteCreateLabel(homeName: string): string {
  return `Müşteri menüsünde de göster (${homeName}: web ve uygulama)`;
}

/** Anahtarın ve başarı bildiriminin kasa cümlesi: ürün ana şubenin kasasına da gelir */
export function siteCreateKasaNote(homeName: string): string {
  return `AsilPOS kasaları menüyü siteden aldığı için ürün ${homeName} kasasına da gelir.`;
}

/** Eski sitede seçeneğin yerindeki cümle; eylem de aynı metinle reddeder */
export const SITE_CREATE_UNSUPPORTED = "Sitede de satmak için sitenin güncel olması gerekiyor: sitenin bu sürümü panelden ürün açmayı desteklemiyor.";

/**
 * Paneldeki boy satırları: L fiyatı varsa iki boy (M yuvası Medium, L yuvası Large), yoksa tek fiyat seçilen boyda
 * (yuva M; docs/SITE-MENU.md › yuva boydan bağımsızdır)
 */
export function createRows(priceMinorL: number, singleSize: PanelSize): { slot: SiteMenuSlot; size: PanelSize }[] {
  return priceMinorL > 0
    ? [
        { slot: "M", size: "M" },
        { slot: "L", size: "L" },
      ]
    : [{ slot: "M", size: singleSize }];
}

/** Fiyat (kuruş) sitenin kuralına uyuyor mu: tam sayı, 0'dan büyük, sitenin tavanının altında */
export function validSitePrice(minor: number): boolean {
  return Number.isInteger(minor) && minor > 0 && minor <= SITE_MONEY_MAX_MINOR;
}

/** Sonucu bilinmeyen deneme: istek siteye varmış, kalem açılmış olabilir (aynı `requestId` ile yeniden denemek güvenli) */
export function isUnknownOutcome(failure: PushFailure): boolean {
  return failure.kind === "timeout" || failure.kind === "network" || (failure.kind === "http" && failure.status >= 500);
}

export const SITE_CREATE_TIMEOUT = "Site geç yanıt verdi; ürün sitede açılmış olabilir. Tekrar dene güvenlidir (aynı ürün ikinci kez açılmaz).";
export const SITE_CREATE_UNREACHABLE = `${SITE_UNREACHABLE}; ürün eklenmedi. Tekrar dene.`;

const CREATE_FIELD_LABEL: Record<string, string> = {
  requestId: "istek kimliği",
  actor: "kullanıcı adı",
  name: "sitedeki ad (1–120 karakter)",
  categoryKey: "sitenin kategorisi",
  priceMinor: "fiyat 0'dan büyük, kuruşu tam ve sitenin üst sınırının altında olmalı",
  priceMinorL: "L fiyatı kuruşu tam ve sitenin üst sınırının altında olmalı",
  taxRatePct: "KDV oranı",
  onMenu: "menüde görünme",
  desc: "açıklama",
  body: "istek gövdesi",
};

/** Kalem açılmayınca gösterilen metin (409 `duplicate_name` ayrı: duplicateMessage) */
export function createFailureMessage(failure: PushFailure): string {
  if (failure.kind === "timeout") return SITE_CREATE_TIMEOUT;
  if (failure.kind === "network" || failure.kind === "off") return SITE_CREATE_UNREACHABLE;
  switch (failure.status) {
    case 400:
      return `Site değeri kabul etmedi (${CREATE_FIELD_LABEL[failure.field ?? ""] ?? failure.field ?? "geçersiz alan"}); ürün eklenmedi.`;
    case 401:
      return "Site isteği reddetti (imza: iki projedeki KARAOKE_SYNC_SECRET aynı mı, sunucu saatleri doğru mu?); ürün eklenmedi.";
    case 403:
      return "Site bu anahtarla ürün açmaya izin vermiyor (yalnız panelin anahtarı açabilir); ürün eklenmedi.";
    case 404:
      return "Sitede ürün açma ucu yok (laffogato.net güncel değil); ürün eklenmedi.";
    case 409:
      return `Site ürünü açmadı (${failure.error ?? "çakışma"}); ürün eklenmedi.`;
    case 413:
      return "Site isteği çok büyük buldu; ürün eklenmedi.";
    default:
      return failure.status >= 500 ? SITE_CREATE_UNREACHABLE : `${SITE_UNREACHABLE} (HTTP ${failure.status}); ürün eklenmedi. Tekrar dene.`;
  }
}

/** Sitede aynı adlı kalem var (panelin kopyasında ya da sitenin 409 `duplicate_name`'i) */
export function duplicateMessage(name: string): string {
  return `Sitede aynı adla bir ürün var: ${name}. Onu bağlayın ya da başka ad yazın.`;
}

/** Kalem sitede açıldı, panel ürünü açılamadı: kalem sitede kalır (kasa ve uygulama onu satar), kurtarma yolu */
export function siteOnlyMessage(reason: string): string {
  const why = reason.trim().replace(/[.;:\s]+$/, "");
  return `Ürün sitede açıldı ama panelde açılamadı: ${why}. Ürünler › Site menüsü › Yalnız sitede'den “Panelde aç ve bağla” ile tamamlayın ya da burada Tekrar dene.`;
}

/** Kurtarma yolunun adresi: Site menüsü, Yalnız sitede sekmesi */
export const SITE_ONLY_HREF = "/panel/urunler/site?sekme=site";

/** Sitenin kendi panelinde kalemin düzenleme sayfası (görsel, açıklama, etiket) */
export function siteAdminHref(base: string, id: string): string {
  return `${base.replace(/\/+$/, "")}/admin/menu/${encodeURIComponent(id)}/duzenle`;
}

/**
 * Başarı bildirimi: hangi şubenin web ve uygulaması, yansıma süresi (webde hemen; uygulamada ve gün açıkken AsilPOS
 * kasalarında birkaç dakika içinde; kesin süre verilmez) ve görsel / açıklama için sitenin paneli. `onMenu`: kalem
 * sitede Satışta açıldı. `recovered`: ürün ilk (sonucu bilinmeyen) denemede sitede açılmıştı.
 */
export function createdNotice(name: string, opts: { onMenu: boolean; recovered: boolean; homeName: string }): { title: string; description: string } {
  const title = opts.recovered
    ? `${name} ilk denemede sitede açılmıştı; panelde de açıldı, şimdi reçetesini girin`
    : `${name} sitede de açıldı${opts.onMenu ? "" : " (menüde gizli)"}; şimdi reçetesini girin`;
  return { title, description: `${siteVisibilityText(opts.onMenu, opts.homeName)} Görsel ve açıklama için sitenin panelini açın.` };
}

/** Bildirimin yansıma cümlesi: webde hemen; uygulamada ve gün açıkken ana şubenin kasasında birkaç dakika içinde */
function siteVisibilityText(onMenu: boolean, homeName: string): string {
  return onMenu
    ? `Web ve uygulama (${homeName}): webde hemen, uygulamada birkaç dakika içinde görünür. ${siteCreateKasaNote(homeName).replace(/\.$/, "")}, gün açıkken birkaç dakika içinde.`
    : `Sitede menüye konunca web ve uygulamada (${homeName}) görünür. ${siteCreateKasaNote(homeName)}`;
}

/*
 * Ürün kartı › Site menüsü › "Sitede aç ve bağla" (docs/SITE-MENU.md › Var olan ürünü sitede açmak): seçenek
 * görünmeden önce yalnız panelde açılmış ürünü sitede açar ve var olan satır(lar)ı kaleme bağlar; yeni panel ürünü
 * açılmaz, reçete ve geçmiş yerinde kalır. Koşullar "Sitede de satılsın"ınkiyle aynı (siteCreateOption); ek olarak
 * satırların hiçbiri siteye bağlı olmamalı.
 */

/** Sitede açılacak var olan panel satırı: hangi yuvaya bağlanacağı ve panelin bugünkü fiyatı (kuruş) */
export interface ExistingSiteRow {
  productId: number;
  size: PanelSize;
  slot: SiteMenuSlot;
  priceMinor: number;
}

/**
 * Var olan ürünün sitede açılacak satırları: "Tek" yalnız kendisi (yuva M); M ya da L ise aynı adın M ve L satırları
 * birlikte (M → M yuvası, L → L yuvası), yalnız biri varsa o tek fiyat olarak M yuvasına. Fiyat panelin satış fiyatı.
 */
export function existingSiteRows(
  product: { id: number; name: string; size: string },
  products: readonly { id: number; name: string; size: string; price: number }[],
): ExistingSiteRow[] {
  const self = products.find((p) => p.id === product.id);
  const row = (p: { id: number; size: string; price: number }, slot: SiteMenuSlot): ExistingSiteRow => ({ productId: p.id, size: p.size as PanelSize, slot, priceMinor: Math.round(p.price * 100) });
  if (!self) return [];
  if (self.size !== "M" && self.size !== "L") return [row(self, "M")];
  const m = products.find((p) => p.name === self.name && p.size === "M");
  const l = products.find((p) => p.name === self.name && p.size === "L");
  return m && l ? [row(m, "M"), row(l, "L")] : [row(self, "M")];
}

/** Satırlardan biri zaten bağlıyken eylemin reddi */
export const OPEN_EXISTING_LINKED = "Bu ürün sitede zaten bir kaleme bağlı; Site menüsü kartından değiştirin.";

/** Pencerenin açıklaması: sitede satışın hangi şubenin olduğunu ve kasaya geleceğini söyler */
export function openExistingDescription(homeName: string): string {
  return `Ürün laffogato.net menüsünde açılır ve bu ürüne bağlanır (${homeName}: web ve uygulama). ${siteCreateKasaNote(homeName)} Reçete ve geçmiş yerinde kalır.`;
}

/** Kartın cümlesi (düğmenin üstünde): sitede satışın hangi şubenin olduğunu ve kasaya geleceğini söyler */
export function openExistingHint(homeName: string): string {
  return `Ürün sitede yoksa buradan açın (${homeName}: web ve uygulama). ${siteCreateKasaNote(homeName)}`;
}

/** Başarı bildirimi (var olan ürün): yansıma cümlesi "Sitede de satılsın"ınkiyle aynı */
export function openedNotice(name: string, opts: { onMenu: boolean; recovered: boolean; homeName: string }): { title: string; description: string } {
  const title = opts.recovered ? `${name} ilk denemede sitede açılmıştı; şimdi bu ürüne bağlandı` : `${name} sitede açıldı ve bu ürüne bağlandı${opts.onMenu ? "" : " (menüde gizli)"}`;
  return { title, description: `${siteVisibilityText(opts.onMenu, opts.homeName)} Görsel ve açıklama için sitenin panelini açın.` };
}

/** Kalem sitede açıldı, var olan ürüne bağlanamadı: kalem sitede kalır; Tekrar dene siteye yeniden gitmez */
export function siteOnlyLinkMessage(reason: string): string {
  const why = reason.trim().replace(/[.;:\s]+$/, "");
  return `Ürün sitede açıldı ama bu ürüne bağlanamadı: ${why}. Burada Tekrar dene ya da “Siteye bağla” ile sitedeki kaleme bağlayın (Ürünler › Site menüsü › Yalnız sitede'de de görünür).`;
}
