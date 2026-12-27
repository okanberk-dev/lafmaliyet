import { anaParaSubesi, tumuMu, type BranchRow, type BranchScope } from "@/lib/branches";
import { branchPriceAt, BRANCH_PRICE_MAX_AHEAD_MS, BRANCH_PRICE_PAST_SLACK_MS, ownBranchPriceAt, type BranchPriceRule, type BranchPriceSet, type SlotPrices } from "@/lib/prices/branch";
import { SITE_MONEY_MAX_MINOR } from "@/lib/site-menu/schema";
import type { Dil } from "@/lib/dil";
import { kararHata } from "@/lib/karar-hata-metin";
import { fromMinor, toMinor } from "@/lib/site-menu/slot";
import { paraBirimiAdi } from "@/lib/yabanci-rapor";

/**
 * "Hangi şubede satılacak" (Ş-E4; tasarım docs/planlar/kasa-menu-panelden.md §2.4, §2.5, §8.1; P3). Saf modül: Yeni ürün,
 * ürün kartının "Satıldığı şubeler" kartı, Ürünler listesinin şube kapsamı, Fiyatlar › Şube fiyatı ve sunucu yazımı
 * (src/server/menu/sale-items.ts) aynı kuralları okur.
 *
 * - **Üyelik** satış kaleminindir (`sale_item_branches`): satırı olan ve `on_menu` açık şubede kalem menüdedir. Satır
 *   silinmez; şubeden çıkarmak `on_menu = false`'tur (kasa "kaldırıldı"yı satırdan okur).
 * - **Bağlı kalem** (laffogato.net'te de olan): şubeleri sitenin durumunu izler; sitede kalıcı şube bilgisi gelene dek
 *   (§8.1) panelde değiştirilmez. Bağsız kalemin şubesi ve şube fiyatı yalnız panelde yazılır.
 * - **Şubesiz** kalem: hiçbir şubenin menüsünde değil (geçişten önce açılmış bağsız ürünler; tasarım §2.3 madde 4).
 *   Ürünler listesinde şube seçiliyken de "Şubesiz" etiketiyle görünür: geçişte listede görünen hiçbir ürün kaybolmasın
 *   (P3 kararı; yönetici şubesini seçince yalnız o şubenin listesinde kalır). Liste yalnız satılabilen (açık, fiziksel)
 *   şube seçiliyken süzülür; online kanalda bugünkü gibi hepsi, sitesiz şubede siteye bağlı ürünler de (`inBranchList`).
 */

/**
 * Menünün fiyatı ana para biriminde (P10c; docs/PARA-BICIMI.md › P10c): ürünün satış fiyatı (taban) ve panelin şube fiyatı
 * satırları Türk lirasıdır, şubenin kasası ise yalnız kendi para birimindeki fiyatı satar (P9). Para birimi ana para birimi
 * olmayan şube kalemin menüsüne panelden alınmaz (P5-Ş1 tabanı ona kendi fiyatı diye yazardı), ona şube fiyatı yazılmaz ve
 * fiyat sabitlenmez; para dönüşümü yok. Şubeden çıkarmak ve anı gelmemiş satırı iptal serbest. Ret metni; ana para
 * birimindeki şubede null. Yeni ürün penceresi ve ürün kartı böyle şubeyi önermez (üye olduğu şube çıkarılabilsin diye
 * kartta kalır)
 */
export function yabanciMenuSubesiHatasi(b: Pick<BranchRow, "name" | "currency">, dil: Dil = "tr"): string | null {
  if (anaParaSubesi(b)) return null;
  return kararHata(dil).yabanciMenuSubesi(b.name, paraBirimiAdi(b.currency, dil));
}

/**
 * Ürün kartının şube listeleri ("Satıldığı şubeler", "Menüde"; P10c): ana para birimindeki şubeler; yabancı para birimli
 * şube yalnız kalem orada menüdeyse listede kalır (çıkarılabilsin). Yabancı şube yokken liste olduğu gibi
 */
export function urunKartiSubeleri<T extends Pick<BranchRow, "id" | "currency">>(branches: readonly T[], uyelik: readonly { branchId: string; onMenu: boolean }[]): T[] {
  return branches.filter((b) => anaParaSubesi(b) || uyelik.some((r) => r.branchId === b.id && r.onMenu));
}

/**
 * Ürün kartında yabancı para birimli şubenin fiyatı: yalnız yürürlükteki kendi fiyatı, şubenin para biriminde; yoksa null.
 * Taban Türk lirasıdır, o şubede satılmaz: kendi L'si yoksa tek boy (kasanın menüsüyle aynı kural, src/lib/menu/sale-items.ts
 * › branchMenu `ownPricesOnly`)
 */
export function yabanciSubeFiyati(ikiBoy: boolean, rows: readonly BranchPriceRule[], t: number): (SlotPrices & { from: string }) | null {
  const own = ownBranchPriceAt(rows, t);
  return own && { M: fromMinor(own.priceMinor), L: ikiBoy ? fromMinor(own.priceMinorL) : 0, from: own.from };
}

/** Kalemin şubedeki satırı (ekranların okuduğu kısmı) */
export interface MembershipRow {
  branchId: string;
  onMenu: boolean;
  customerMenu: boolean;
}

/** Bir ürün satırının (boyun) kalemi ve kalemin şubeleri */
export interface ItemMembership {
  saleItemId: number | null;
  /** Kalem laffogato.net'e bağlı (şubeleri sitenin durumunu izler) */
  bound: boolean;
  branches: MembershipRow[];
}

/** Hiçbir şubenin menüsünde olmayan kalemin etiketi ve süzgecinin adı */
export const UNASSIGNED_LABEL = "Şubesiz";

/** Bağlı kalemin şubeleri neden değişmez (kartta ve eylemin hatasında aynı metin; eski site) */
export const BOUND_BRANCHES_TEXT = kararHata.tr.bagliUrununSubeleri;

/**
 * Bağlı kalemin şubeleri, site şube şube yazımı duyurduysa (P5): ana şubenin yeri bugünkü gibi sitenin; öbür site
 * şubelerinde "Müşteri menüsünde de göster" (uygulama, masa QR'ı ve kasası; kasalar menüyü siteden alır)
 */
export function boundBranchesListedText(homeName: string, others: string): string {
  return `Bu ürün laffogato.net menüsüne bağlı. ${homeName}'daki yeri (web ve uygulama) sitenin durumunu izler, buradan değişmez. ${others} için "Müşteri menüsünde de göster": uygulamada (şube ${others}) ve ${others} masa QR'ında görünür, kasası menüyü siteden aldığı için ${others} kasasına da gider.`;
}

/**
 * Menüsünü panelden de alan (`karma`) bir şubenin menüsündeki bağsız ürün siteye bağlanmaz (tasarım §4.2 madde 4, R5):
 * kasada panelden gelmiş ürünün sitedeki ikizi açılırdı. Şube `panel` kipine geçince serbest
 */
export function karmaLinkBlockedText(branchNames: string): string {
  return `Bu ürün ${branchNames} kasasına Asil yönetim panelinden gidiyor (menünün kaynağı geçiş dönemi): siteye bağlanırsa kasada ikizi açılır. Önce o şubenin menüsünden çıkarın.`;
}

/** "Tümü"de şube seçilmeden yeni ürün açılmaz */
export const NEW_PRODUCT_BRANCHES_REQUIRED = "Hangi şubede satılacağını seçin";

/** Kalemin menüsünde olduğu şubeler (on_menu açık), verilen sırayla */
export function menuBranchIds(m: Pick<ItemMembership, "branches">): string[] {
  return m.branches.filter((b) => b.onMenu).map((b) => b.branchId);
}

/** Hiçbir şubenin menüsünde değil (satırı yok ya da hepsi kaldırılmış) */
export function isUnassigned(m: Pick<ItemMembership, "branches">): boolean {
  return menuBranchIds(m).length === 0;
}

/**
 * Ürünler listesinin kapsamı: yalnız satılabilen (açık, fiziksel) bir şube seçiliyken liste süzülür. "Tümü", online kanal
 * (laffogato.net: kasası ve menüsü yok, satışı siteye bağlı ürünlerin kendisi) ve bilinmeyen kimlik listeyi süzmez
 * (bugünkü gibi hepsi, sütunda şubeler). `site`: şubenin `site` özelliği açık mı
 */
export type ProductListScope = { kind: "all" } | { kind: "branch"; id: string; site: boolean };

export function productListScope(
  scope: BranchScope,
  branches: readonly { id: string; kind: string; active: boolean; site: boolean }[],
): ProductListScope {
  if (tumuMu(scope)) return { kind: "all" };
  const b = branches.find((x) => x.id === scope && x.kind === "fiziksel" && x.active);
  return b ? { kind: "branch", id: b.id, site: b.site } : { kind: "all" };
}

/**
 * Ürünler listesinde görünür mü: süzülmeyen kapsamda her ürün; şube seçiliyken o şubenin menüsündeki ürünler ve Şubesiz
 * ürünler (etiketiyle). Öbür şubenin menüsündeki ürün görünmez. `site` özelliği olmayan şubede siteye bağlı ürünler de
 * görünür: bağlı kalemin şubeleri sitenin durumunu izler ve sitede kalıcı şube bilgisi yok (tasarım §8.1); geri doldurma
 * onları yalnız site şubelerine üye yaptı (göç 0106 madde 3), geçişte listede görünen hiçbir ürün kaybolmasın
 */
export function inBranchList(m: Pick<ItemMembership, "branches"> & { bound?: boolean }, scope: ProductListScope): boolean {
  if (scope.kind === "all") return true;
  if (isUnassigned(m) || menuBranchIds(m).includes(scope.id)) return true;
  return !scope.site && m.bound === true;
}

/** "Şubesiz" süzgeci yalnız yöneticiye (Ürünler zaten yalnız yöneticinin; başka ekran listeyi açarsa aynı kural) */
export function canFilterUnassigned(role: string | null | undefined): boolean {
  // yönetici-kapsamı: isletme Ürünler işletme geneli ekranı
  return role === "admin";
}

/** Yeni ürün penceresinin varsayılan seçimi: seçili şube satılabilen şubelerdense o, değilse ("Tümü") boş */
export function defaultNewProductBranches(scope: BranchScope, branches: readonly { id: string }[]): string[] {
  return !tumuMu(scope) && branches.some((b) => b.id === scope) ? [scope] : [];
}

/**
 * Yeni ürünün şubeleri (sunucu): verilen liste tekilleşir, satılabilen şubelerde olmalı ve en az biri seçilmeli.
 * Eski istemci (alan yok; ürün kartının "Ürünü kopyala"sı da) şube seçimiyle açar: seçili şube satılabilen bir şubeyse
 * o, "Tümü"de şubesiz (bugünkü davranış). Alan yokken yeni satır var olan bir kaleme (aynı adın öbür boyu) girerse
 * kalemin üyeliği devralınır, hiçbir şube eklenmez (src/server/data/product-create.ts › insertProduct `inheritIfJoined`)
 */
export function resolveNewProductBranches(
  given: readonly string[] | null | undefined,
  scope: BranchScope,
  branches: readonly { id: string }[],
): { ok: true; branches: string[] } | { ok: false; error: string } {
  if (given === undefined || given === null) return { ok: true, branches: defaultNewProductBranches(scope, branches) };
  const ids = [...new Set(given)];
  if (!ids.length) return { ok: false, error: NEW_PRODUCT_BRANCHES_REQUIRED };
  const unknown = ids.find((id) => !branches.some((b) => b.id === id));
  if (unknown) return { ok: false, error: "Seçilen şubelerden biri açık bir şube değil; sayfayı yenileyin" };
  return { ok: true, branches: branches.filter((b) => ids.includes(b.id)).map((b) => b.id) };
}

/**
 * "Müşteri menüsünde de göster" (bugünkü "Sitede de satılsın"ın yeni adı): ürün laffogato.net'te de açılır (uygulama,
 * masa QR'ı, Tuzla'da web) ve seçilen site şubelerinin kasasına gider. Yalnız seçilen şubelerden biri `site` özelliği
 * açık şubeyse görünür. Site kalemi şubesiyle açmayı duyurduysa (`createBranches`, P5; tasarım §8.1) her site şubesi
 * için açılır: yalnız Marina seçiliyse kalem sitede yalnız Marina'da listelenir (web menüsünde ve şubesiz uygulamada
 * görünmez). Duyurmadıysa (eski site) yalnız sitenin ana şubesi seçiliyken açılır; ana şube dışındaki site şubesi için
 * kapalı, nedeni yazılı. `siteBranches`: kalemin sitede listeleneceği şubeler (seçim sırasıyla); `face`: adlarıyla
 */
export type CustomerMenuChoice =
  | { kind: "hidden" }
  | { kind: "available"; siteBranches: string[]; face: { home: string | null; others: string[] } }
  | { kind: "blocked"; reason: string };

export function customerMenuChoice(input: {
  selected: readonly string[];
  /** Satılabilen şubeler, `site` özelliğiyle */
  branches: readonly { id: string; name: string; site: boolean }[];
  /** Sitenin ana şubesi (siteye yazım yalnız onun için); bilinmiyorsa null */
  homeBranch: string | null;
  /** Site kalem açmada `branches` alıyor (`writes.createBranches`); verilmezse false (eski site) */
  createBranches?: boolean;
}): CustomerMenuChoice {
  const siteSelected = input.branches.filter((b) => b.site && input.selected.includes(b.id));
  if (!siteSelected.length) return { kind: "hidden" };
  const home = input.homeBranch ? siteSelected.find((b) => b.id === input.homeBranch) : undefined;
  if (input.createBranches && input.homeBranch) {
    return {
      kind: "available",
      siteBranches: siteSelected.map((b) => b.id),
      face: { home: home?.name ?? null, others: siteSelected.filter((b) => b.id !== input.homeBranch).map((b) => b.name) },
    };
  }
  if (home) return { kind: "available", siteBranches: [home.id], face: { home: home.name, others: [] } };
  const names = siteSelected.map((b) => b.name).join(" ve ");
  return { kind: "blocked", reason: customerMenuBlockedText(names) };
}

/** Ana şube dışındaki site şubesinde seçeneğin yerindeki cümle (eski site: kalem açmada `branches` yok) */
export function customerMenuBlockedText(names: string): string {
  return `${names} için müşteri menüsüne (uygulama, masa QR'ı) yazım için laffogato.net'in güncel olması gerekiyor. Ürün yalnız seçilen şubelerin kasasına gider.`;
}

// ---------------------------------------------------------------- Bağsız kalemin şube fiyatı

export type PanelBranchPricePlan =
  | { kind: "write"; row: { priceMinor: number | null; priceMinorL: number; effectiveFrom: string }; before: SlotPrices; after: SlotPrices }
  /** Şubenin o andaki fiyatı zaten bu */
  | { kind: "none" }
  | { kind: "refuse"; error: string };

const at = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.NaN;
};
const slots = (p: { priceMinor: number; priceMinorL: number }): SlotPrices => ({ M: fromMinor(p.priceMinor), L: fromMinor(p.priceMinorL) });

/**
 * Bağsız kalemin bir şubedeki fiyatı (satırın sahibi panel; tasarım §2.2). Sitenin şube fiyatıyla aynı kural
 * (src/lib/prices/branch.ts › branchPriceAt): satır bir andan sonrakinin anına dek geçerli, `priceMinor` null "tabana
 * dön", `priceMinorL` 0 "taban L". Her şube satır alabilir (Tuzla dahil: bağsız kalemde taban sitenin fiyatı değil,
 * panelin fiyatıdır). Değişmeyen boy şubenin o andaki kendi değerini taşır. Reddedilir: 0 ya da eksi fiyat, tavan üstü,
 * tek boylu kaleme L, geçmişte (5 dakikadan eski) ya da 90 günden ileri an.
 */
export function planPanelBranchPrice(input: {
  /** Kalemin tabanı, kuruş (M ya da tek satırı; L yoksa 0) */
  base: { priceMinor: number; priceMinorL: number };
  /** Kalemin bu şubedeki satırları */
  rows: readonly BranchPriceRule[];
  effectiveFrom: string;
  set: BranchPriceSet;
  now: Date;
}): PanelBranchPricePlan {
  const { base, rows, effectiveFrom, set } = input;
  const t = at(effectiveFrom);
  if (!Number.isFinite(t)) return { kind: "refuse", error: "Geçerlilik tarihini ve saatini seçin" };
  if (t < input.now.getTime() - BRANCH_PRICE_PAST_SLACK_MS) return { kind: "refuse", error: "Geçerlilik geçmişte olamaz: satılmış ürünün fiyatı değişmez" };
  if (t > input.now.getTime() + BRANCH_PRICE_MAX_AHEAD_MS) return { kind: "refuse", error: "Geçerlilik en çok 90 gün ileride olabilir" };
  const current = branchPriceAt(base, rows, t);
  let own: BranchPriceRule | null = null;
  for (const r of rows) if (at(r.effectiveFrom) <= t && (!own || at(r.effectiveFrom) > at(own.effectiveFrom))) own = r;
  const ownRow = own && own.priceMinor !== null ? own : null;
  let priceMinor: number | null;
  let priceMinorL: number;
  if ("base" in set) {
    priceMinor = null;
    priceMinorL = 0;
  } else {
    if (set.M === undefined && set.L === undefined) return { kind: "none" };
    if (set.L !== undefined && !(base.priceMinorL > 0)) return { kind: "refuse", error: "Ürün tek boy: L fiyatı yok" };
    for (const v of [set.M, set.L]) {
      if (v === undefined) continue;
      if (!(Number.isFinite(v) && toMinor(v) >= 1)) return { kind: "refuse", error: "Şube fiyatı 0 ya da eksi olamaz" };
      if (toMinor(v) > SITE_MONEY_MAX_MINOR) return { kind: "refuse", error: "Fiyat üst sınırı aşıyor" };
    }
    priceMinor = set.M !== undefined ? toMinor(set.M) : (ownRow?.priceMinor ?? current.priceMinor);
    priceMinorL = set.L !== undefined ? toMinor(set.L) : ownRow ? ownRow.priceMinorL : 0;
  }
  const before = slots(current);
  const after = slots(branchPriceAt(base, [{ priceMinor, priceMinorL, effectiveFrom }], t));
  if (toMinor(after.M) === toMinor(before.M) && toMinor(after.L) === toMinor(before.L)) return { kind: "none" };
  return { kind: "write", row: { priceMinor, priceMinorL, effectiveFrom: new Date(t).toISOString() }, before, after };
}
