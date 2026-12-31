/**
 * Bildirim balonlarının (sonner) yeri: saf fonksiyon (tests/toast-layout.test.ts).
 *
 * - Telefonda panelde (sm altı, alt menü varken) altta, alt menünün hemen üstünde: "Geri al" başparmağın
 *   yetiştiği yerde durur.
 * - Bir modal pencere açıkken üstte, ekranın kenarına yakın: tek satırlık bildirim telefonda alttan açılan sayfanın
 *   üstünde kalan şeride sığar (pencere ekranın en çok %92'si). Kodlu uyarı şeritten uzundur ve kapatılana kadar durur:
 *   pencere onun altından başlar (pencereAlani), başlığı ve Kapat ✕ düğmesi görünür kalır.
 * - Ekran klavyesi açıkken ya da altta yüzen bir çubuk (kaydetme çubuğu, sayım çubuğu) varken üstte, üst çubuğun
 *   altında: klavyenin arkasında kalmaz, çubuğun düğmelerini örtmez.
 * - Kodlu uyarı (docs/UYARILAR.md) telefonda da üstte: kapatılana kadar durduğu için altta dururken yüzen "Ekle" düğmesini,
 *   hatırlatmayı ya da işaretlenmemiş bir çubuğu da sürekli örterdi.
 * - Tablette (lg altı) üst çubuğun (56px) altında, masaüstünde üstte 24px.
 */

export interface ToastScene {
  /** sm altı (640px) */
  phone: boolean;
  /** lg altı (1024px): telefon ve tablet kabuğunda üst çubuk görünür */
  belowLg: boolean;
  /** Panel kabuğu (alt menü ve üst çubuk) sayfada mı */
  shell: boolean;
  /** Açık modal pencere (<dialog>) var mı */
  modal: boolean;
  /** Ekran klavyesi açık mı (bottom-nav.tsx, html[data-keyboard]) */
  keyboard: boolean;
  /** Altta yüzen çubuk ([data-floating-bar], [data-bottom-bar]) var mı */
  bottomBar: boolean;
  /** Açık bildirimlerden biri uyarı kodu taşıyor mu (kapatılana kadar durur; uyari-eslikcisi.tsx) */
  coded: boolean;
}

export interface ToastLayout {
  position: "top-center" | "bottom-center";
  offset: { top?: string; bottom?: string; left: string; right: string };
}

const SIDE = "16px";
/** Alt menü 64px + ana ekran çubuğu, üstünde 12px boşluk */
export const ABOVE_NAV_OFFSET = "calc(4rem + env(safe-area-inset-bottom, 0px) + 12px)";
/** Telefon ve tablette üst çubuk 56px, altında 8px */
export const BELOW_TOPBAR_OFFSET = "calc(64px + env(safe-area-inset-top, 0px))";
/** Modal pencere açıkken: ekranın üst kenarı */
export const SCREEN_EDGE_OFFSET = "calc(8px + env(safe-area-inset-top, 0px))";

export function toastLayout(s: ToastScene): ToastLayout {
  if (s.modal) {
    return { position: "top-center", offset: { top: s.phone ? SCREEN_EDGE_OFFSET : "16px", left: SIDE, right: SIDE } };
  }
  if (s.shell && s.phone && !s.keyboard && !s.bottomBar && !s.coded) {
    return { position: "bottom-center", offset: { bottom: ABOVE_NAV_OFFSET, left: SIDE, right: SIDE } };
  }
  if (s.shell && s.belowLg) {
    return { position: "top-center", offset: { top: BELOW_TOPBAR_OFFSET, left: SIDE, right: SIDE } };
  }
  return { position: "top-center", offset: { top: s.phone ? SIDE : "24px", left: SIDE, right: SIDE } };
}

/**
 * Hata bildiriminin içeriği ekran okuyucuya hemen okunur (`role="alert"`); başarı, haber ve sarı uyarı bölgenin sırasını bekler
 * (sonner'ın bölgesi `aria-live="polite"`). sonner rol vermez, türü karta `data-type` yazar; aynı id başka tür alabilir
 */
export function hataRolleri(kap: ParentNode): void {
  for (const kart of kap.querySelectorAll<HTMLElement>("[data-sonner-toast]")) {
    const icerik = kart.querySelector("[data-content]");
    if (kart.dataset.type === "error") {
      if (icerik?.getAttribute("role") !== "alert") icerik?.setAttribute("role", "alert");
    } else icerik?.removeAttribute("role");
  }
}

/** Pencereye en az bu kadar yükseklik kalır (başlığı, bir alanı ve düğmeleri: 14rem) */
const PENCERE_EN_AZ = 224;
/** Alttan açılan sayfanın üstünde bıraktığı pay (dialog.tsx: `calc(var(--vvh) - 0.5rem)`) */
const UST_PAY = 8;

/**
 * Telefonda pencere açıkken kodlu kart: pencerenin görünür alan saydığı yükseklik (`--vvh`), px. Sayfa ekranın altına yaslıdır ve
 * boyu bundan bulunur: kısalınca kartın altından başlar, başlığı ve Kapat ✕ görünür kalır. `kartAlti`: kartın alt kenarı;
 * `gorunur`: görünür alanın yüksekliği (ekran klavyesi açıkken küçülür). Kart çok uzunsa (kopya kutusu) pencere
 * PENCERE_EN_AZ'ın altına inmez, kart üstüne biner. İki parmakla yakınlaştırılmışken (`olcek`) görünür alan küçülür ama klavye
 * değildir: null, pencere son ölçüsünde kalır (bottom-nav.tsx'in kuralı)
 */
export const pencereAlani = (kartAlti: number, gorunur: number, olcek = 1): number | null =>
  olcek > 1.01 ? null : Math.round(Math.min(gorunur, Math.max(gorunur - kartAlti, PENCERE_EN_AZ + UST_PAY)));
