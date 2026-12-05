import { money } from "@/lib/format";
import { branchPriceAt, branchSlotFacts, type BranchPriceRule } from "@/lib/prices/branch";
import { fromMinor, type SiteMenuSlot } from "@/lib/site-menu/slot";

/**
 * Bağlanan ürünün şube fiyatı, saf kurallar (sunucu: src/server/site-menu/link-prices.ts; docs/SUBE.md › Hangi şubede
 * satılacak: şubeye eklerken fiyat › Bağlanırken). Bağsız ürünün şube fiyatı panelin satırıdır; bağlı ürününki sitenin
 * (bağlanınca panelin satırı okunmaz). Sahibin kuralı "Marina fiyatları şimdiki gibi kalsın": ana şube dışındaki üye
 * şubenin panelde kendi fiyatı varsa, bağlamadan önce o şubenin bugünkü fiyatı sitede kendi satırı olur.
 */

/** Kuruş, boy boy (tek boyda L 0) */
export interface SlotMinor {
  priceMinor: number;
  priceMinorL: number;
}

/**
 * Şubenin paneldeki kendi fiyatı: `t` anında geçerli satır kendi fiyatıysa (priceMinor dolu) şubenin o anki fiyatı
 * (kasanın okuduğu, branchPriceAt: L'si tabanı izleyen satırda tabanın L'si); satır yoksa ya da "tabana dön"se null
 * (şube tabanı izliyor: bağlamada taşınacak fiyatı yok, davranış eskisi gibi)
 */
export function panelOwnPrice(base: SlotMinor, rows: readonly BranchPriceRule[], t: number): SlotMinor | null {
  if (!branchSlotFacts(base, rows, t, "M").own) return null;
  const p = branchPriceAt(base, rows, t);
  return { priceMinor: p.priceMinor, priceMinorL: p.priceMinorL };
}

export interface CarryPlan {
  /** Bağlandıktan sonra şubenin fiyatı (kuruş): taşınan boylarda panelin, öbür boylarda sitenin bugünkü fiyatı */
  want: SlotMinor;
  /** Siteye yazılacak satır; site şubede zaten bu fiyatı kendi satırıyla gösteriyorsa null (yazım gerekmez) */
  row: SlotMinor | null;
  /** Yazım geri alınırsa yazılacak satır: sitenin `t` anındaki kuralı (priceMinor null: "tabana dön") */
  undo: { priceMinor: number | null; priceMinorL: number };
}

/**
 * Sitedeki kalemin bir şubesine yazılacak satır. `carried`: panelden taşınan boylar (sitenin yuvası → kuruş). Taşınan
 * boy sitede şubenin kendi satırı olur (tabanı izlemez: Tuzla'nın fiyatı sonra değişince şube değişmez); taşınmayan boy
 * sitenin bugünkü değerinde kalır (L'si tabanı izliyorsa izlemeye devam eder). Site zaten aynısını gösteriyorsa yazılmaz
 */
export function planCarry(siteBase: SlotMinor, siteRows: readonly BranchPriceRule[], carried: Partial<Record<SiteMenuSlot, number>>, t: number): CarryPlan {
  const hasL = siteBase.priceMinorL > 0;
  const m = branchSlotFacts(siteBase, siteRows, t, "M");
  const l = hasL ? branchSlotFacts(siteBase, siteRows, t, "L") : null;
  const want = { priceMinor: carried.M ?? m.priceMinor, priceMinorL: l ? (carried.L ?? l.priceMinor) : 0 };
  const okM = m.priceMinor === want.priceMinor && (carried.M === undefined || m.own);
  const okL = !l || (l.priceMinor === want.priceMinorL && (carried.L === undefined || l.own));
  const undo = m.own ? { priceMinor: m.priceMinor, priceMinorL: l?.own ? l.priceMinor : 0 } : { priceMinor: null, priceMinorL: 0 };
  if (okM && okL) return { want, row: null, undo };
  return { want, row: { priceMinor: want.priceMinor, priceMinorL: l ? (carried.L !== undefined || l.own ? want.priceMinorL : 0) : 0 }, undo };
}

/** Sitedeki satırın "Kim"i: Fiyatlar › Geçmiş'te nereden geldiği görünür */
export const carryActor = (by: string) => `${by} (siteye bağlanırken)`;
/** Bağlama kurulamayınca yazılan satırı geri alan satırın "Kim"i */
export const carryUndoActor = (by: string) => `${by} (siteye bağlanırken, geri alındı)`;

/** "Marina: 120 ₺" ya da "Marina: M 120 ₺, L 140 ₺" */
export function carryPriceText(branchName: string, price: SlotMinor): string {
  return price.priceMinorL > 0
    ? `${branchName}: M ${money(fromMinor(price.priceMinor))}, L ${money(fromMinor(price.priceMinorL))}`
    : `${branchName}: ${money(fromMinor(price.priceMinor))}`;
}

const tail = (s: string) => s.trim().replace(/[.;\s]+$/, "");

/**
 * Şubenin satırı siteye yazılamadı (`reason`: yazımın hata metni); bağlantı kurulmadı. `left`: aynı kalemin önceden
 * yazılan satırı geri alınamadıysa sitede kalan fiyatlar
 */
export function carryFailedText(price: string, reason: string, left: readonly string[] = []): string {
  const head = `Bağlantı kurulmadı: ürünün şubedeki kendi fiyatı (${price}) siteye yazılamadı (${tail(reason)}). Bağlansaydı şube taban fiyattan satardı.`;
  return left.length ? `${head} ${carryUndoFailedText(left)}` : `${head} Hiçbir fiyat değişmedi; biraz sonra tekrar deneyin.`;
}

/** Şube siteye bağlı değil: kendi fiyatı siteye yazılamaz, bağlanırsa taban fiyata düşerdi */
export function carryNoSiteText(price: string): string {
  return `Bağlantı kurulmadı: ürünün şubedeki kendi fiyatı (${price}) siteye yazılamaz, şube siteye bağlı değil; bağlansaydı şube taban fiyattan satardı. Önce o şubenin fiyatını tabana döndürün ya da ürünü o şubeden çıkarın, sonra bağlayın.`;
}

/** Sitenin listesi şube satırlarını göndermedi (kanıt yok) ya da ana şubesini duyurmadı */
export function carryUnknownText(price: string): string {
  return `Bağlantı kurulmadı: sitenin şube fiyatları okunamadı, ürünün şubedeki kendi fiyatı (${price}) siteye taşınamaz. Siteyle eşitleyip tekrar deneyin.`;
}

/** Yazımdan sonra kilit altındaki denetim tutmadı: şubenin fiyatı panelde ya da sitede bu sırada değişti */
export function carryChangedText(price: string): string {
  return `Bağlantı kurulmadı: ürünün şube fiyatı bu sırada değişti (${price}). Sayfayı yenileyip tekrar deneyin.`;
}

/** Yazılan satır geri alınamadı: sitede kalan fiyat ve yapılacak iş (iletinin sonuna) */
export function carryUndoFailedText(prices: readonly string[]): string {
  return `Sitede yazılan şube fiyatı geri alınamadı (${prices.join("; ")} kaldı); Fiyatlar › Şube fiyatı'ndan düzeltin.`;
}
