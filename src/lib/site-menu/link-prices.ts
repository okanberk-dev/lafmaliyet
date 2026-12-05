import { money } from "@/lib/format";
import { branchPriceAt, branchSlotFacts, effectiveText, type BranchPriceRule } from "@/lib/prices/branch";
import { fromMinor, type SiteMenuSlot } from "@/lib/site-menu/slot";

/**
 * Bağlanan ürünün şube fiyatı, saf kurallar (sunucu: src/server/site-menu/link-prices.ts; docs/SUBE.md › Hangi şubede
 * satılacak: bağlanırken fiyat). Bağsız ürünün şube fiyatı panelin satırıdır; bağlı ürününki sitenin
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
  /** Sitenin şubede `t` anındaki fiyatı (kuruş): denetim tutmazsa iletide panelinkiyle yan yana */
  site: SlotMinor;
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
  const site = { priceMinor: m.priceMinor, priceMinorL: l ? l.priceMinor : 0 };
  const want = { priceMinor: carried.M ?? m.priceMinor, priceMinorL: l ? (carried.L ?? l.priceMinor) : 0 };
  const okM = m.priceMinor === want.priceMinor && (carried.M === undefined || m.own);
  const okL = !l || (l.priceMinor === want.priceMinorL && (carried.L === undefined || l.own));
  const undo = m.own ? { priceMinor: m.priceMinor, priceMinorL: l?.own ? l.priceMinor : 0 } : { priceMinor: null, priceMinorL: 0 };
  if (okM && okL) return { want, site, row: null, undo };
  return { want, site, row: { priceMinor: want.priceMinor, priceMinorL: l ? (carried.L !== undefined || l.own ? want.priceMinorL : 0) : 0 }, undo };
}

/**
 * Geri almanın satırı, sitenin taze satırlarından: yazılan satırdan (`at`, ms) önceki son kural yeniden yazılır (kendi
 * fiyatıysa o, yoksa ya da "tabana dön"se "tabana dön"; L 0 tabanı izler). Plan anındaki kural yerine taze satırlar:
 * arada geriye tarihli bir satır yazıldıysa geri alma onu ezmez
 */
export function undoRow(siteRows: readonly BranchPriceRule[], at: number): { priceMinor: number | null; priceMinorL: number } {
  const prev = siteRows.filter((r) => Date.parse(r.effectiveFrom) < at).sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom)).at(-1);
  return prev && prev.priceMinor !== null ? { priceMinor: prev.priceMinor, priceMinorL: prev.priceMinorL } : { priceMinor: null, priceMinorL: 0 };
}

/** Bağlanınca kalkan ileri tarihli panel şube fiyatı satırı (KALANLAR §4 #11 c) */
export interface DroppedPlan {
  branchName: string;
  /** ISO an */
  effectiveFrom: string;
  priceMinor: number | null;
  priceMinorL: number;
}

const planPrice = (p: DroppedPlan) =>
  p.priceMinor === null ? "taban fiyata dönüş" : p.priceMinorL > 0 ? `M ${money(fromMinor(p.priceMinor))}, L ${money(fromMinor(p.priceMinorL))}` : money(fromMinor(p.priceMinor));

/**
 * Bağlanınca kalkan ileri tarihli panel şube fiyatları (KALANLAR §4 #11 c): bağlı kalemin şube fiyatı sitenindir, panelin
 * satırı okunmaz ve panelden iptal edilemezdi (tasarım §2.4; sale-items.ts › dropFuturePanelPrices). Sonuç iletisi ve
 * İşlem geçmişi kaç satırın kalktığını ve hangileri olduğunu söyler; yoksa null
 */
export function droppedPlansText(plans: readonly DroppedPlan[]): string | null {
  if (!plans.length) return null;
  return `${plans.length} ileri tarihli şube fiyatı kalktı (${plansList(plans)}): bağlı ürünün şube fiyatı sitenindir, panelde planlanan fiyat uygulanmazdı. Gerekirse Fiyatlar'dan yeniden planlayın.`;
}

/** "Marina: 7 Aralık 05:00 130 ₺; Tuzla: …" (şube adına, sonra ana göre) */
function plansList(plans: readonly DroppedPlan[]): string {
  return [...plans]
    .sort((a, b) => a.branchName.localeCompare(b.branchName, "tr") || Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom))
    .map((p) => `${p.branchName}: ${effectiveText(p.effectiveFrom)} ${planPrice(p)}`)
    .join("; ");
}

/**
 * Bağlama penceresinin fiyat önizlemesi (sunucu: src/server/site-menu/link-prices.ts › linkPricePreview; ürün kartı
 * siteye gitmeden kurar). Bağlamanın kendi denetimi (homeOwnRefusals) ve iletisi (droppedPlansText) yine geçerlidir
 */
export interface LinkPricePreview {
  /** Ana şube (Tuzla) ve kalemin satırlarında elle girilmiş yürürlükteki fiyatı (kuruş, satır satır; kendi fiyatı olan satırlar) */
  home: { name: string; own: { productId: number; minor: number }[] } | null;
  /** Kalemin ileri tarihli panel şube fiyatları */
  plans: DroppedPlan[];
  /** Kalemde başka satır yok: bağlanınca kalem bağ alır, ileri tarihli satırlar kalkar */
  alone: boolean;
}

/**
 * Önizlemenin cümleleri. `links`: bağlanacak satırlar ve sitenin o yuvadaki fiyatı (kuruş); `whole`: kalemin bütün
 * satırları birlikte bağlanıyor ("Sitede aç ve bağla"). Ana şubenin elle fiyatı sitenin fiyatından farklıysa bağlama
 * reddedilir (bad); kalem bağ alacaksa ileri tarihli satırların kalkacağı söylenir (warn)
 */
export interface LinkPreviewNote {
  tone: "bad" | "warn";
  title: string;
  text: string;
}

export function linkPreviewNotes(p: LinkPricePreview, links: readonly { productId: number; siteMinor: number }[], whole: boolean): LinkPreviewNote[] {
  const out: LinkPreviewNote[] = [];
  for (const l of links) {
    const own = p.home?.own.find((x) => x.productId === l.productId);
    if (!p.home || !own || own.minor === l.siteMinor) continue;
    const ownText = money(fromMinor(own.minor));
    out.push({
      tone: "bad",
      title: `${p.home.name} şubesinin elle girilmiş fiyatı sitedekinden farklı`,
      text: `${p.home.name} şubesinde panelde elle girilmiş fiyat (${ownText}) sitedeki fiyattan (${money(fromMinor(l.siteMinor))}) farklı: bu hâliyle bağlanmaz, ${p.home.name} kasada ${ownText} fiyatıyla satmaya devam eder. Önce o şubenin fiyatını tabana döndürün ya da sitedeki fiyatı ${ownText} yapın.`,
    });
  }
  if (p.plans.length && (whole || p.alone)) {
    out.push({ tone: "warn", title: "İleri tarihli şube fiyatları kalkar", text: `Bağlanınca ${p.plans.length} ileri tarihli şube fiyatı kalkar (${plansList(p.plans)}): bağlı ürünün şube fiyatı sitenindir.` });
  }
  return out;
}

/** Bağsız kalemin satırları ve ileri tarihli panel şube fiyatları (Eşleştirme'nin toplu önizlemesi; sunucu futurePlanGroups) */
export interface PlanGroup {
  rowIds: number[];
  plans: DroppedPlan[];
}

/**
 * Seçili öneriler bağlanınca kalkacak ileri tarihli şube fiyatları (KALANLAR §4 #11 c; bağlamanın kendi hesabı
 * src/server/site-menu/link.ts › droppedPlans): kalemin bütün satırları aynı site kalemine bağlanıyorsa kalem bağ alır,
 * satırları kalkar; yalnız bir kısmı bağlanıyorsa kalem bölünür, satırlar kalan boyla kalır
 */
export function bulkDroppedPlans(groups: readonly PlanGroup[], links: readonly { productId: number; siteMenuId: string }[]): DroppedPlan[] {
  const to = new Map(links.map((l) => [l.productId, l.siteMenuId]));
  return groups.flatMap((g) => {
    const ids = new Set(g.rowIds.map((id) => to.get(id)));
    return ids.size === 1 && !ids.has(undefined) ? g.plans : [];
  });
}

/** Toplu bağlamadan önce söylenecek uyarı (bulkDroppedPlans); kalkacak satır yoksa null */
export function bulkPlansNote(plans: readonly DroppedPlan[]): LinkPreviewNote | null {
  if (!plans.length) return null;
  return {
    tone: "warn",
    title: "İleri tarihli şube fiyatları kalkar",
    text: `Seçilenler bağlanırsa ${plans.length} ileri tarihli şube fiyatı kalkar (${plansList(plans)}): bağlı ürünün şube fiyatı sitenindir. Gerekirse bağladıktan sonra Fiyatlar'dan yeniden planlayın.`,
  };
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
 * Geri alınmayan satır: `failed` geri alma yazılamadı (`price` sitede kalan); `stale` sitede bu arada başka bir satır
 * yazıldı, geri alma onu ezmesin diye yazılmadı (`price` sitenin şimdiki fiyatı); `unread` site yeniden okunamadı, satırın
 * sitede olup olmadığı bilinmiyor (`price` yazılan)
 */
export interface UndoLeft {
  kind: "failed" | "stale" | "unread";
  price: string;
}

/**
 * Şubenin satırı siteye yazılamadı (`reason`: yazımın hata metni); bağlantı kurulmadı. `left`: aynı kalemin önceden
 * yazılan satırı geri alınmadıysa ne kaldığı
 */
export function carryFailedText(price: string, reason: string, left: readonly UndoLeft[] = []): string {
  const head = `Bağlantı kurulmadı: ürünün şubedeki kendi fiyatı (${price}) siteye yazılamadı (${tail(reason)}). Bağlansaydı şube taban fiyattan satardı.`;
  return left.length ? `${head} ${carryUndoFailedText(left)}` : `${head} Hiçbir fiyat değişmedi; biraz sonra tekrar deneyin.`;
}

/** Şube siteye bağlı değil: kendi fiyatı siteye yazılamaz, bağlanırsa taban fiyata düşerdi */
export function carryNoSiteText(price: string): string {
  return `Bağlantı kurulmadı: ürünün şubedeki kendi fiyatı (${price}) siteye yazılamaz, şube siteye bağlı değil; bağlansaydı şube taban fiyattan satardı. Önce o şubenin fiyatını tabana döndürün ya da ürünü o şubeden çıkarın, sonra bağlayın.`;
}

/**
 * Ana şubenin (Tuzla) panelde elle girilmiş yürürlükteki fiyatı sitenin fiyatından farklı (KALANLAR §4 #11 a): bağlı
 * kalemde ana şubenin fiyatı sitedeki fiyatın kendisidir, bağlansaydı elle girilen fiyat ezilirdi. `slot`: iki boylu
 * üründe hangi boy (tek boyda null)
 */
export function carryHomeText(branchName: string, ownMinor: number, siteMinor: number, slot: SiteMenuSlot | null = null): string {
  const own = money(fromMinor(ownMinor));
  const which = slot ? `${slot} ` : "";
  return `Bağlantı kurulmadı: ürünün ${branchName} şubesinde panelde elle girilmiş ${which}fiyatı (${own}) sitedeki fiyattan (${money(fromMinor(siteMinor))}) farklı. ${branchName} sitenin ana şubesi, fiyatı sitedeki fiyatın kendisidir: bağlansaydı sitedeki fiyattan satardı. Kasada ${own} fiyatıyla satmaya devam ediyor. Önce Fiyatlar › Şube fiyatı'ndan o şubenin fiyatını tabana döndürün ya da sitedeki fiyatı ${own} yapın, sonra bağlayın.`;
}

/** Sitenin listesi şube satırlarını göndermedi (kanıt yok) ya da ana şubesini duyurmadı */
export function carryUnknownText(price: string): string {
  return `Bağlantı kurulmadı: sitenin şube fiyatları okunamadı, ürünün şubedeki kendi fiyatı (${price}) siteye taşınamaz. Siteyle eşitleyip tekrar deneyin.`;
}

/**
 * Yazımdan sonra kilit altındaki denetim tutmadı: şubenin fiyatı panelde ya da sitede bu sırada değişti. Bağlama tek
 * işlem olduğundan istekteki hiçbir ürün bağlanmaz (Öneriler'de de); `label` hangi ürün
 */
export function carryChangedText(label: string, panel: string, site: string): string {
  return `Bağlantı kurulmadı: ${label} ürününün şube fiyatı bu sırada değişti (panelde ${panel}; sitede ${site}); hiçbir ürün bağlanmadı. Sayfayı yenileyip tekrar deneyin.`;
}

/**
 * Şube fiyatı siteye yazılan istek kilit altında artık bağlanamıyor: `reason` süzgecin nedeni (ör. yuva bu arada başka
 * ürüne bağlandı); yoksa ürünün şubeleri ya da şubedeki kendi fiyatı bu sırada değişti (satır artık gerekmiyor)
 */
export function carryGoneText(label: string, reason: string | null): string {
  const why = reason ? `${label} bu sırada bağlanamaz oldu (${tail(reason)})` : `${label} ürününün şubeleri ya da şubedeki kendi fiyatı bu sırada değişti`;
  return `Bağlantı kurulmadı: ${why}; hiçbir ürün bağlanmadı. Sayfayı yenileyip tekrar deneyin.`;
}

/** Kilit altındaki yeniden planın reddi (ör. şube bu arada siteden ayrıldı): hangi ürün ve hiçbir ürünün bağlanmadığı */
export function carryAbortText(label: string, refusal: string): string {
  return `${refusal.replace(/^Bağlantı kurulmadı:/, `Bağlantı kurulmadı (${label}):`)} Hiçbir ürün bağlanmadı.`;
}

/** Yazılan satır geri alınmadı: ne kaldığı ve yapılacak iş (iletinin sonuna) */
export function carryUndoFailedText(left: readonly UndoLeft[]): string {
  const of = (kind: UndoLeft["kind"]) => left.filter((x) => x.kind === kind).map((x) => x.price);
  const parts: string[] = [];
  const failed = of("failed");
  const stale = of("stale");
  const unread = of("unread");
  if (failed.length) parts.push(`Sitede yazılan şube fiyatı geri alınamadı (${failed.join("; ")} kaldı); Fiyatlar › Şube fiyatı'ndan düzeltin.`);
  if (stale.length) parts.push(`Sitede yazılan şube fiyatı geri alınmadı: sitede bu arada başka bir fiyat yazıldı (şimdi ${stale.join("; ")}); doğru değilse Fiyatlar › Şube fiyatı'ndan düzeltin.`);
  if (unread.length) parts.push(`Sitede yazılan şube fiyatı geri alınmadı: site okunamadı (${unread.join("; ")} kalmış olabilir); Fiyatlar › Şube fiyatı'ndan bakın.`);
  return parts.join(" ");
}
