import { money } from "@/lib/format";
import type { Dil } from "@/lib/dil";
import { AYNA_ANA_SUBE, AYNA_YAN_AN_MS } from "@/lib/menu/site-aynasi";
import { branchPriceAt, branchSlotFacts, effectiveFromText, effectiveText, type BranchPriceRule } from "@/lib/prices/branch";
import { planMetin } from "@/lib/site-menu/plan-metin";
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

/** Bağlanınca kalkan ileri tarihli şube fiyatı satırı (KALANLAR §4 #11 c) */
export interface DroppedPlan {
  branchName: string;
  /** ISO an */
  effectiveFrom: string;
  priceMinor: number | null;
  priceMinorL: number;
  /**
   * Bölünmede yalnız bu boyun planı uygulanmaz (slotLostPlans): satır kalan boyla yerinde kalır; `priceMinor` boyun o
   * andan sonraki fiyatı (null: taban). Yoksa satırın kendisi kalkar
   */
  slot?: SiteMenuSlot;
  /**
   * Sitenin kendi planı (siteKeepers): ürün → bu satırın o ürüne istediği fiyatı aynı anda kendi satırıyla veren site
   * hedefleri (`kalem:yuva`). Ürün bunlardan birine bağlanırsa plan sitenin satırıyla yine uygulanır (keptBySite)
   */
  keptOn?: Record<number, string[]>;
}

/** Sitenin kalemleri (taban, Tuzla'nın fiyatı) ve şube satırları: önizlemede sitenin kopyası, bağlamada taze liste */
export interface SiteSide {
  items: readonly { id: string; priceMinor: number; priceMinorL: number }[];
  rows: readonly { id: string; branch: string; priceMinor: number | null; priceMinorL: number; effectiveFrom: string; appliedAt?: string | null }[];
}

/** Ana şubenin L'si boş satırı L'yi değiştirmez: önceki işlenmemiş planın L'si sürer (site planları tabana sırayla işler), yoksa taban */
const oncekiAnaL = (side: SiteSide, r: SiteSide["rows"][number], base: number) =>
  side.rows
    .filter((x) => x.id === r.id && x.branch === r.branch && !x.appliedAt && x.priceMinor !== null && x.priceMinorL > 0 && Date.parse(x.effectiveFrom) < Date.parse(r.effectiveFrom))
    .sort((a, b) => Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom))
    .at(-1)?.priceMinorL ?? base;

/**
 * Sitenin kendi planı (KALANLAR §4 11b N2): panelin bir satırı `at` anında bir boya `intent` fiyatını istiyor (kuruş;
 * null: taban). Bir site kaleminin aynı şubede aynı anda (aynanın yan anı dahil) kendi satırı varsa ve o satır bir yuvaya
 * aynı fiyatı veriyorsa, ürün o yuvaya bağlanınca plan sitenin satırıyla yine uygulanır (bağlı kalemin şube fiyatı
 * sitenin satırlarının aynasıdır): "kalkar" ya da "uygulanmaz" denmez. Örnek: bağ kalkınca sitenin "yarın tabana dön"
 * planı panelde birleşme satırı oldu, ürün aynı kaleme yeniden bağlanıyor. "Taban" bağlandıktan sonra sitenin tabanıdır.
 * Ana şubenin (Tuzla) satırı aynalanmaz ama tutar: sitedeki planı anı gelince tabana işler ve kasaya kopyadan gider
 * (src/lib/menu/ana-sube-plani.ts); L'si boş satırın L'si önceki planınkidir (oncekiAnaL). Yalnız ileri tarihli an
 * sorulur, işlenmiş satırın öyle bir anı yoktur. Döner: hedefler (`kalem:yuva`)
 */
export function siteKeepers(side: SiteSide, branch: string, at: string, intent: number | null): string[] {
  const t = Date.parse(at);
  const out = new Set<string>();
  for (const r of side.rows) {
    if (r.branch !== branch || !(Math.abs(Date.parse(r.effectiveFrom) - t) <= AYNA_YAN_AN_MS)) continue;
    const item = side.items.find((i) => i.id === r.id);
    if (!item) continue;
    for (const slot of item.priceMinorL > 0 ? (["M", "L"] as const) : (["M"] as const)) {
      const base = slot === "L" ? item.priceMinorL : item.priceMinor;
      const bosL = branch === AYNA_ANA_SUBE ? oncekiAnaL(side, r, base) : base;
      const site = r.priceMinor === null ? base : slot === "M" ? r.priceMinor : r.priceMinorL > 0 ? r.priceMinorL : bosL;
      if ((intent ?? base) === site) out.add(`${r.id}:${slot}`);
    }
  }
  return [...out];
}

/**
 * Plan, satırlarının bağlanacağı hedeflerde sitenin kendi satırıyla yine uygulanıyor (siteKeepers): her bağlantının
 * hedefi (`kalem:yuva`) planın o ürün için tuttuğu hedeflerden. Hedefi bilinmeyen bağlantı (yeni açılacak site kalemi)
 * tutmaz. Kalkan satırda bütün satırların, bölünmede bağlanan satırın bağlantısı verilir
 */
export function keptBySite(p: DroppedPlan, links: readonly { productId: number; target?: string | null }[]): boolean {
  const kept = p.keptOn;
  return !!kept && links.length > 0 && links.every((l) => !!l.target && (kept[l.productId] ?? []).includes(l.target));
}

/** Bağlantının hedefi (`kalem:yuva`); yuva bilinmiyorsa null */
export const linkTarget = (l: { siteMenuId: string; slot?: SiteMenuSlot | null }) => (l.slot ? `${l.siteMenuId}:${l.slot}` : null);

const planPrice = (p: Pick<DroppedPlan, "priceMinor" | "priceMinorL" | "slot">, dil: Dil) =>
  p.slot
    ? `${p.slot} ${p.priceMinor === null ? planMetin(dil).tabanaDonus : money(fromMinor(p.priceMinor))}`
    : p.priceMinor === null
      ? planMetin(dil).tabanaDonus
      : p.priceMinorL > 0
        ? `M ${money(fromMinor(p.priceMinor))}, L ${money(fromMinor(p.priceMinorL))}`
        : money(fromMinor(p.priceMinor));

/**
 * Bölünmede (iki boylu bağsız kalemin yalnız bir boyu bağlanır) bağlanan boyun uygulanmayacak ileri tarihli şube
 * fiyatları (KALANLAR §4 #11 c): satırlar kalan boyla kalemde kalır (src/server/menu/sale-items.ts › keepLoneLPrices), bağlı
 * boyun şube fiyatı sitenindir. Yalnız o boyu değiştiren planlar (branchSlotFacts › planned; L'si tabanı izlemeye devam
 * eden satır L için değişiklik değildir). `rows`: kalemin bütün satırları (şube adıyla), `t` an (ms)
 */
export function slotLostPlans(
  base: { priceMinor: number; priceMinorL: number },
  rows: readonly (BranchPriceRule & { branchName: string })[],
  t: number,
  slot: SiteMenuSlot,
): DroppedPlan[] {
  return [...new Set(rows.map((r) => r.branchName))].flatMap((branchName) =>
    branchSlotFacts(
      base,
      rows.filter((r) => r.branchName === branchName),
      t,
      slot,
    ).planned.map((x) => ({ branchName, effectiveFrom: x.effectiveFrom, priceMinor: x.priceMinor, priceMinorL: 0, slot })),
  );
}

/** Bölünmede bağlanan boyun planlarının cümlesi (slotLostPlans); `when`: "uygulanmaz" (önizleme) ya da "uygulanmayacak" (sonuç) */
const splitSentence = (plans: readonly DroppedPlan[], when: string) =>
  `Bağlanan boyun ${plans.length} ileri tarihli şube fiyatı ${when} (${plansList(plans)}): bağlı boyun şube fiyatı sitenindir; panelde kalan boyun planı yerinde kalır.`;

/**
 * Bağlanınca kalkan ileri tarihli şube fiyatları (KALANLAR §4 #11 c, 11b N1): bağlı kalemin şube fiyatı sitenindir, panelin
 * satırı okunmaz ve panelden iptal edilemezdi (tasarım §2.4; sale-items.ts › dropFuturePrices). Sonuç iletisi ve
 * İşlem geçmişi kaç satırın kalktığını ve hangileri olduğunu söyler; yoksa null
 */
export function droppedPlansText(plans: readonly DroppedPlan[]): string | null {
  if (!plans.length) return null;
  const whole = plans.filter((p) => !p.slot);
  const part = plans.filter((p) => p.slot);
  return [
    whole.length ? `${whole.length} ileri tarihli şube fiyatı kalktı (${plansList(whole)}): bağlı ürünün şube fiyatı sitenindir, panelde planlanan fiyat uygulanmazdı.` : null,
    part.length ? splitSentence(part, "uygulanmayacak") : null,
    "Gerekirse Fiyatlar'dan yeniden planlayın.",
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * "Bağlantıyı kaldır"da panelde kalan sitenin planı (sunucu: src/server/menu/sale-items.ts › sitePlansKeptOnUnlink,
 * adoptSitePlans): bağ kalkınca sitenin planladığı ileri tarihli şube fiyatları panelin satırı olur, günü gelince
 * uygulanır ve Fiyatlar'dan iptal edilebilir. Onay penceresi önceden, sonuç iletisi ve İşlem geçmişi sonra söyler; yoksa
 * null. `dil`: ekranda okuyanın dili; geçmişin kaydı Türkçe
 */
export function keptPlansText(plans: readonly Pick<DroppedPlan, "branchName" | "effectiveFrom" | "priceMinor" | "priceMinorL" | "slot">[], dil: Dil = "tr"): string | null {
  return plans.length ? planMetin(dil).kalir(plans.length, plansList(plans, dil)) : null;
}

/** "Marina: 7 Aralık 05:00 130 ₺; Tuzla: …" (şube adına, sonra ana göre) */
function plansList(plans: readonly Pick<DroppedPlan, "branchName" | "effectiveFrom" | "priceMinor" | "priceMinorL" | "slot">[], dil: Dil = "tr"): string {
  return [...plans]
    .sort((a, b) => a.branchName.localeCompare(b.branchName, "tr") || Date.parse(a.effectiveFrom) - Date.parse(b.effectiveFrom))
    .map((p) => `${p.branchName}: ${dil === "tr" ? effectiveText(p.effectiveFrom) : effectiveFromText(p.effectiveFrom, dil)} ${planPrice(p, dil)}`)
    .join("; ");
}

/**
 * Bağlama penceresinin fiyat önizlemesi (sunucu: src/server/site-menu/link-prices.ts › linkPricePreview; ürün kartı
 * siteye gitmeden kurar). Bağlamanın kendi denetimi (homeOwnRefusals) ve iletisi (droppedPlansText) yine geçerlidir
 */
export interface LinkPricePreview {
  /** Ana şube (Tuzla) ve kalemin satırlarında yürürlükteki kendi fiyatı (kuruş, satır satır; kendi fiyatı olan satırlar) */
  home: { name: string; own: { productId: number; minor: number }[] } | null;
  /** Kalemin ileri tarihli şube fiyatları (bütün satırları: panelin ve önceki site bağından kalanlar) */
  plans: DroppedPlan[];
  /** Kalem bölünürse (yalnız bu ürün bağlanır) bu boyun uygulanmayacak ileri tarihli şube fiyatları (slotLostPlans) */
  split: DroppedPlan[];
  /** Kalemde başka satır yok: bağlanınca kalem bağ alır, ileri tarihli satırlar kalkar */
  alone: boolean;
}

/**
 * Önizlemenin cümleleri. `links`: bağlanacak satırlar, sitenin o yuvadaki fiyatı (kuruş) ve biliniyorsa hedefi
 * (`kalem:yuva`; sitenin kendi planı aynı fiyatı veriyorsa o plan söylenmez, keptBySite); `whole`: kalemin bütün
 * satırları birlikte bağlanıyor ("Sitede aç ve bağla"). Ana şubenin kendi fiyatı sitenin fiyatından farklıysa bağlama
 * reddedilir (bad); kalem bağ alacaksa ileri tarihli satırların kalkacağı söylenir (warn)
 */
export interface LinkPreviewNote {
  tone: "bad" | "warn";
  title: string;
  text: string;
}

export function linkPreviewNotes(p: LinkPricePreview, links: readonly { productId: number; siteMinor: number; target?: string | null }[], whole: boolean): LinkPreviewNote[] {
  const out: LinkPreviewNote[] = [];
  for (const l of links) {
    const own = p.home?.own.find((x) => x.productId === l.productId);
    if (!p.home || !own || own.minor === l.siteMinor) continue;
    const ownText = money(fromMinor(own.minor));
    out.push({
      tone: "bad",
      title: `${p.home.name} şubesinin kendi fiyatı sitedekinden farklı`,
      text: `${p.home.name} şubesinin paneldeki kendi fiyatı (${ownText}) sitedeki fiyattan (${money(fromMinor(l.siteMinor))}) farklı: bu hâliyle bağlanmaz, ${p.home.name} kasada ${ownText} fiyatıyla satmaya devam eder. Önce o şubenin fiyatını tabana döndürün ya da sitedeki fiyatı ${ownText} yapın.`,
    });
  }
  const plans = p.plans.filter((x) => !keptBySite(x, links));
  const split = p.split.filter((x) => !keptBySite(x, links));
  if (whole || p.alone) {
    if (plans.length) out.push({ tone: "warn", title: "İleri tarihli şube fiyatları kalkar", text: `Bağlanınca ${plans.length} ileri tarihli şube fiyatı kalkar (${plansList(plans)}): bağlı ürünün şube fiyatı sitenindir.` });
  } else if (split.length) {
    out.push({ tone: "warn", title: "Bağlanan boyun ileri tarihli şube fiyatları uygulanmaz", text: splitSentence(split, "uygulanmaz") });
  }
  return out;
}

/** Bağsız kalemin satırları ve ileri tarihli şube fiyatları (Eşleştirme'nin toplu önizlemesi; sunucu futurePlanGroups) */
export interface PlanGroup {
  rowIds: number[];
  plans: DroppedPlan[];
  /** Kalem bölünürse (yalnız o satır bağlanır) satırın boyunun uygulanmayacak ileri tarihli şube fiyatları (slotLostPlans) */
  split: { productId: number; plans: DroppedPlan[] }[];
}

/**
 * Seçili öneriler bağlanınca kalkacak ileri tarihli şube fiyatları (KALANLAR §4 #11 c; bağlamanın kendi hesabı
 * src/server/site-menu/link.ts › droppedPlans): kalemin bütün satırları bağlanıyorsa (aynı ya da ayrı site kalemlerine:
 * ikinci satır eski kalemi kendi site kalemine bağlar) kalem bağ alır, satırları kalkar; yalnız bir kısmı bağlanıyorsa
 * kalem bölünür, satırlar kalan boyla kalır ve bağlanan boyun planları uygulanmaz (`slot`'lu satırlar). Hedef kalemin
 * aynı anda aynı fiyatı veren kendi planı olan satır söylenmez (keptBySite; yuvası verilmeyen bağlantıda bilinmez)
 */
export function bulkDroppedPlans(groups: readonly PlanGroup[], links: readonly { productId: number; siteMenuId: string; slot?: SiteMenuSlot | null }[]): DroppedPlan[] {
  const to = new Map(links.map((l) => [l.productId, linkTarget(l)]));
  const linkOf = (productId: number) => ({ productId, target: to.get(productId) ?? null });
  return groups.flatMap((g) => {
    if (!g.rowIds.length) return [];
    if (g.rowIds.every((id) => to.has(id))) return g.plans.filter((p) => !keptBySite(p, g.rowIds.map(linkOf)));
    return g.split.filter((x) => to.has(x.productId)).flatMap((x) => x.plans.filter((p) => !keptBySite(p, [linkOf(x.productId)])));
  });
}

/** Toplu bağlamadan önce söylenecek uyarı (bulkDroppedPlans); kalkacak satır yoksa null */
export function bulkPlansNote(plans: readonly DroppedPlan[]): LinkPreviewNote | null {
  if (!plans.length) return null;
  const whole = plans.filter((p) => !p.slot);
  const part = plans.filter((p) => p.slot);
  return {
    tone: "warn",
    title: whole.length ? "İleri tarihli şube fiyatları kalkar" : "Bağlanan boyun ileri tarihli şube fiyatları uygulanmaz",
    text: [
      whole.length ? `Seçilenler bağlanırsa ${whole.length} ileri tarihli şube fiyatı kalkar (${plansList(whole)}): bağlı ürünün şube fiyatı sitenindir.` : null,
      part.length ? splitSentence(part, "uygulanmaz") : null,
      "Gerekirse bağladıktan sonra Fiyatlar'dan yeniden planlayın.",
    ]
      .filter(Boolean)
      .join(" "),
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
 * Ana şubenin (Tuzla) panelde yürürlükteki kendi fiyatı (elle girilmiş ya da bağdan kalan planın) sitenin fiyatından
 * farklı (KALANLAR §4 #11 a): bağlı kalemde ana şubenin fiyatı sitedeki fiyatın kendisidir, bağlansaydı o fiyat ezilirdi. `slot`: iki boylu
 * üründe hangi boy (tek boyda null)
 */
export function carryHomeText(branchName: string, ownMinor: number, siteMinor: number, slot: SiteMenuSlot | null = null): string {
  const own = money(fromMinor(ownMinor));
  const which = slot ? `${slot} ` : "";
  return `Bağlantı kurulmadı: ürünün ${branchName} şubesindeki kendi ${which}fiyatı (${own}) sitedeki fiyattan (${money(fromMinor(siteMinor))}) farklı. ${branchName} sitenin ana şubesi, fiyatı sitedeki fiyatın kendisidir: bağlansaydı sitedeki fiyattan satardı. Kasada ${own} fiyatıyla satmaya devam ediyor. Önce Fiyatlar › Şube fiyatı'ndan o şubenin fiyatını tabana döndürün ya da sitedeki fiyatı ${own} yapın, sonra bağlayın.`;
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
