import { DEFAULT_BRANCH_ID } from "@/lib/branches";
import { businessDate, DAY_TURN_HOUR } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { tarihEN } from "@/lib/dil/tarih";
import { ablativeTR, money, timeAblative } from "@/lib/format";
import { addDays, dayMonthTR, isCalendarDate } from "@/lib/reminders";
import { pushActor, pushFailureMessage, siteRefusalText, type PushFailure } from "@/lib/site-menu/push";
import { SITE_MONEY_MAX_MINOR, type SiteBranchPrice, type SiteMenuItem } from "@/lib/site-menu/schema";
import { fromMinor, toMinor, type SiteMenuSlot } from "@/lib/site-menu/slot";
import type { SiteMarkerKind } from "@/lib/site-menu/view";

/**
 * Şube fiyatı (hesap sözleşmesi §8 "ladmin (LM-5)"; sitenin docs/PANEL-MENU.md "Şube fiyatı"; panel tarafı
 * docs/FIYATLAR.md › Şube fiyatı). Saf modül: Fiyatlar ekranı, sunucu yazımı ve testler paylaşır.
 *
 * Sitenin kalemindeki fiyat **tabandır** (Tuzla'nın ve kendi fiyatı olmayan her şubenin). Bir şubenin kendi fiyatı
 * sitede eklenen, silinmeyen bir satırdır: "25 Kasım 05:00'ten Marina'da latte 205 / 225 ₺". Satır kendi anından sonraki
 * satırın anına dek geçerlidir; `priceMinor: null` "o andan sonra yine taban", `priceMinorL: 0` "taban L". Anı
 * gelmemiş satır geri alınabilir (iptal). Panel satırları sitenin okumasından (`branchPrices`) alır, yazımı tek tek
 * gönderir (bir kalemin M ve L'si tek gövdede); site `writes.branchPrice` duyurmadıysa önermez.
 *
 * "Eski fiyattan satılanlar" ve değişikliğin durumu yalnız AsilPOS gün sonunun `lines[].listPrices`'ından (satılan
 * parçaların dondurulan liste fiyatları) çıkar; `revenue / qty` liste fiyatı değildir (indirim, mutlu saat, ek), ondan
 * hiçbir şey çıkarılmaz. Liste fiyatı olmayan gün (eski AsilPOS) "Bilinmiyor"dur.
 */

/** Sitenin ana şubesi: fiyatı kalemin kendisidir, şube fiyatı yazılmaz (sitenin HOME_BRANCH'ı) */
export const HOME_BRANCH_ID = DEFAULT_BRANCH_ID;
/** Seçenek kalemleri (şurup, ekstra shot, alternatif süt): her şubede sitenin tabanı, şubeye göre fiyatlanmaz */
export const OPTION_MENU_ITEM_IDS: readonly string[] = ["mnu-0080", "mnu-0081", "mnu-0082"];
/** Türkiye 2016'dan beri yaz saati uygulamaz: İstanbul hep UTC+3 */
export const TR_OFFSET = "+03:00";
/** Yeni satırın anı en çok bu kadar geçmişte olabilir (iki sunucunun saat farkı; sitenin kuralı) */
export const BRANCH_PRICE_PAST_SLACK_MS = 5 * 60_000;
/** En çok bu kadar ileride */
export const BRANCH_PRICE_MAX_AHEAD_MS = 90 * 86_400_000;

/**
 * Şube fiyatı yazılabilen şubeler: açık, fiziksel, ana şube dışı (online kanalın menüsü sitenin tabanıdır). `home`: site
 * ana şubeye de zamanlı satır kabul ediyorsa (`writes.homeBranchPrice`, site #337) Tuzla da yazılır
 */
export function branchPriceTargets<T extends { id: string; kind: string; active: boolean }>(branches: readonly T[], opts: { home?: boolean } = {}): T[] {
  return branches.filter((b) => b.active && b.kind === "fiziksel" && (opts.home === true || b.id !== HOME_BRANCH_ID));
}

/**
 * Fiyatlar › Şube fiyatı, Eski fiyattan satılanlar ve Geçmiş'in okuduğu şubeler: açık, fiziksel, ana şube (Tuzla) dahil
 * ve başta. Sol menüde hangi şube seçiliyse o açılır (pickViewBranch); Tuzla "taban" diye gizlenmez (sahibin kuralı:
 * Tuzla ve Marina aynı davranır)
 */
export function branchViewList<T extends { id: string; kind: string; active: boolean }>(branches: readonly T[]): T[] {
  const list = branches.filter((b) => b.active && b.kind === "fiziksel");
  return [...list.filter((b) => b.id === HOME_BRANCH_ID), ...list.filter((b) => b.id !== HOME_BRANCH_ID)];
}

/**
 * Sekmenin şubesi: panelin seçili şubesi listedeyse o; değilse ("Tümü", online kanal) ana şube (Tuzla), o da yoksa ilki.
 * Önceden yalnız yazılabilen şubelerden seçiliyordu: Tuzla seçiliyken ilk hedefe, Marina'ya düşüyordu
 */
export function pickViewBranch<T extends { id: string }>(branches: readonly T[], wanted: string | string[] | undefined): T | null {
  return branches.find((b) => b.id === wanted) ?? branches.find((b) => b.id === HOME_BRANCH_ID) ?? branches[0] ?? null;
}

export interface BranchPriceRule {
  priceMinor: number | null;
  priceMinorL: number;
  effectiveFrom: string;
}

const at = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
};

/** `t` anında geçerli satır: anı gelmiş en son satır */
function ruleAt<T extends BranchPriceRule>(rows: readonly T[], t: number): T | null {
  let best: T | null = null;
  for (const r of rows) {
    if (at(r.effectiveFrom) > t) continue;
    if (!best || at(r.effectiveFrom) > at(best.effectiveFrom)) best = r;
  }
  return best;
}

/**
 * Kalemin şubedeki fiyatı (kuruş), sitenin `priceAtBranch`'ıyla aynı kural: satır yoksa ya da null ise taban; satırın
 * L'si 0 ise taban L; kalem sitede tek boysa L yok (0). `from`: geçerli satırın anı, taban geçerliyse null.
 */
export function branchPriceAt(
  base: { priceMinor: number; priceMinorL: number },
  rows: readonly BranchPriceRule[],
  t: number,
): { priceMinor: number; priceMinorL: number; from: string | null } {
  const baseL = base.priceMinorL > 0 ? base.priceMinorL : 0;
  const rule = ruleAt(rows, t);
  if (!rule || rule.priceMinor === null) return { priceMinor: base.priceMinor, priceMinorL: baseL, from: null };
  return { priceMinor: rule.priceMinor, priceMinorL: baseL > 0 ? (rule.priceMinorL > 0 ? rule.priceMinorL : baseL) : 0, from: rule.effectiveFrom };
}

/**
 * Şubenin `t` anında yürürlükteki KENDİ fiyatı (kuruş; tabansız): satır yoksa ya da "Taban fiyata dön" (null) satırı
 * yürürlükteyse null. L, satırın L'si (0: kendi L'si yok, tabanı izlerdi). Tabanın para birimiyle satamayan (para birimi
 * ana para birimi olmayan) şubenin menüsü okur (src/lib/menu/sale-items.ts › branchMenu `ownPricesOnly`)
 */
export function ownBranchPriceAt(rows: readonly BranchPriceRule[], t: number): { priceMinor: number; priceMinorL: number; from: string } | null {
  const rule = ruleAt(rows, t);
  if (!rule || rule.priceMinor === null) return null;
  return { priceMinor: rule.priceMinor, priceMinorL: rule.priceMinorL > 0 ? rule.priceMinorL : 0, from: rule.effectiveFrom };
}

/**
 * Bir boyun bir şubedeki durumu (asistanın fiyat kartı; docs/ASISTAN-ISLEMLER.md › 2.1): şu anki fiyatı (kuruş), şubenin
 * kendi satırı mı yoksa tabanı mı izliyor (`own`), kendi satırının anı ve anı gelmemiş (planlı) satırlarda bu boyun
 * fiyatı. L, satırın L'si 0 ise tabanı izler; "Taban fiyata dön" satırı (priceMinor null) tabanı izletir. Tabanı
 * değiştiren kart, `own` şubede fiyatı değiştirmez.
 */
export interface BranchSlotFacts {
  priceMinor: number;
  own: boolean;
  from: string | null;
  planned: { effectiveFrom: string; priceMinor: number | null }[];
}

export function branchSlotFacts(base: { priceMinor: number; priceMinorL: number }, rows: readonly BranchPriceRule[], t: number, slot: SiteMenuSlot): BranchSlotFacts {
  const rule = ruleAt(rows, t);
  const p = branchPriceAt(base, rows, t);
  const ownRule = (r: BranchPriceRule | null) => r !== null && r.priceMinor !== null && (slot === "M" || (base.priceMinorL > 0 && r.priceMinorL > 0));
  const own = ownRule(rule);
  const priceMinor = slot === "L" ? p.priceMinorL : p.priceMinor;
  // Planlı satırlardan yalnız bu boyu değiştirenler (L'si tabanı izlemeye devam eden satır L için değişiklik değildir)
  const planned: BranchSlotFacts["planned"] = [];
  let prev: number | null = own ? priceMinor : null;
  for (const r of rows.filter((x) => at(x.effectiveFrom) > t && at(x.effectiveFrom) !== Number.POSITIVE_INFINITY).sort((a, b) => at(a.effectiveFrom) - at(b.effectiveFrom))) {
    const value = ownRule(r) ? (slot === "L" ? r.priceMinorL : (r.priceMinor as number)) : null;
    if (value !== prev) planned.push({ effectiveFrom: r.effectiveFrom, priceMinor: value });
    prev = value;
  }
  return { priceMinor, own, from: own ? p.from : null, planned };
}

/**
 * Bir kalemin bir şubedeki satırları, eskiden yeniye. Ana şubenin (Tuzla) sitede tabana işlenmiş satırı (`appliedAt`,
 * site #337) artık tabandır: hesaba girmez, sonradan elle yazılan taban onu ezer
 */
export function rowsOf<T extends { id: string; branch: string; effectiveFrom: string; appliedAt?: string | null }>(rows: readonly T[], id: string, branch: string): T[] {
  return rows
    .filter((r) => r.id === id && r.branch === branch && !(branch === HOME_BRANCH_ID && r.appliedAt))
    .sort((a, b) => at(a.effectiveFrom) - at(b.effectiveFrom));
}

/**
 * Kalemin bir şubedeki ham satırları (`appliedAt`'li Tuzla satırı dahil): kopyanın o kalem ve şubedeki satırlarını
 * yenileyen yazımın yedeği bununla kurulur (rowsOf'la kurulsaydı işlenmiş satırlar kopyadan düşerdi)
 */
export function storedRowsOf<T extends { id: string; branch: string }>(rows: readonly T[], id: string, branch: string): T[] {
  return rows.filter((r) => r.id === id && r.branch === branch);
}

// ---------------------------------------------------------------- Tuzla (taban) değişince etkilenen şubeler

/** Sitenin kalemi şubede satılıyor mu: menüden kaldırılmamış ve `branches` şubeyi içeriyor (eski site: yalnız ana şube) */
export function siteSellsAt(item: { archived?: boolean; branches?: readonly string[] }, branchId: string): boolean {
  return item.archived !== true && (item.branches ? item.branches.includes(branchId) : branchId === HOME_BRANCH_ID);
}

/** Tuzla dışında kalemi satan bir şube ve kalemin o şubedeki satırları (rowsOf) */
export interface HomeOther {
  id: string;
  name: string;
  rows: BranchPriceRule[];
}

/** Kalemi satan öteki şubeler (açık, fiziksel, Tuzla dışı): Tuzla'nın fiyatı değişince etkilenebilecekler */
export function homeOthers(
  item: { id: string; archived?: boolean; branches?: readonly string[] },
  rows: readonly SiteBranchPrice[],
  branches: readonly { id: string; name: string; kind: string; active: boolean }[],
): HomeOther[] {
  return branches
    .filter((b) => b.active && b.kind === "fiziksel" && b.id !== HOME_BRANCH_ID && siteSellsAt(item, b.id))
    .map((b) => ({ id: b.id, name: b.name, rows: rowsOf(rows, item.id, b.id).map((r) => ({ priceMinor: r.priceMinor, priceMinorL: r.priceMinorL, effectiveFrom: r.effectiveFrom })) }));
}

/** Tuzla'nın yeni fiyatının değiştirdiği boylar: verilen ve o anki fiyattan farklı (L yalnız kalem iki boyluysa) */
export function homeChangedSlots(current: { priceMinor: number; priceMinorL: number }, set: BranchPriceSet): SiteMenuSlot[] {
  if ("base" in set) return [];
  const out: SiteMenuSlot[] = [];
  if (set.M !== undefined && toMinor(set.M) !== current.priceMinor) out.push("M");
  if (set.L !== undefined && current.priceMinorL > 0 && toMinor(set.L) !== current.priceMinorL) out.push("L");
  return out;
}

/** Tuzla'nın fiyatı değişince değişecek şube: `now` o anda tabanı izliyor (yoksa planlı satırla tabana dönecek), `after` o andaki yeni fiyatı */
export interface HomeFollower {
  id: string;
  name: string;
  now: boolean;
  after: SlotPrices;
}

/**
 * Tuzla'nın fiyatı (taban) `at` anında değişirse fiyatı da değişecek şubeler (kasanın Uzaktan ucuyla aynı kural,
 * src/server/asilpos/uzaktan-fiyat.ts › tabanYaz): değişen boylardan birinde o anda kendi fiyatı yok ya da sonradan
 * planlı bir satırla tabana dönecek. Fiyatlar › Şube fiyatı penceresi bunları adıyla gösterir ve onay ister; sunucu
 * onaysız yazımı reddeder.
 */
export function homeFollowers(input: {
  base: { priceMinor: number; priceMinorL: number };
  others: readonly HomeOther[];
  slots: readonly SiteMenuSlot[];
  at: number;
  /** Yeni taban (kuruş) */
  next: { priceMinor: number; priceMinorL: number };
}): HomeFollower[] {
  if (!input.slots.length) return [];
  const out: HomeFollower[] = [];
  for (const b of input.others) {
    const facts = input.slots.map((slot) => branchSlotFacts(input.base, b.rows, input.at, slot));
    if (!facts.some((f) => !f.own || f.planned.some((p) => p.priceMinor === null))) continue;
    out.push({ id: b.id, name: b.name, now: facts.some((f) => !f.own), after: slotsOf(branchPriceAt(input.next, b.rows, input.at)) });
  }
  return out;
}

/** Onaysız Tuzla yazımının ret metni (sunucu) ve pencerenin onay sorusu: etkilenen şubeler adıyla */
export function homeFollowersText(followers: readonly { name: string }[], homeName: string): string {
  const names = followers.map((f) => f.name).join(", ");
  return `${names} şubesinde bu ürünün kendi fiyatı yok: ${homeName} fiyatı değişirse ${names} şubesinde de değişir. Pencerede onaylayıp yeniden kaydedin.`;
}

/**
 * Tuzla'nın ileri anlı satırında yalnız L değişiyorsa M satırda bugünkü değerinde sabitlenir (satırın M'si boş olamaz):
 * arada Tuzla'nın M'si Hemen ile değişirse satırın anında site eski M'yi tabana geri yazar. Uyarı metni ya da null
 */
export function homePinnedNote(input: { set: BranchPriceSet; hemen: boolean; seedM: number; when: string }): string | null {
  if (input.hemen || "base" in input.set || input.set.M !== undefined || input.set.L === undefined) return null;
  return `Satır M fiyatını da ${money(input.seedM)} olarak taşır: ${input.when} M yeniden ${money(input.seedM)} olur. Arada M'yi değiştirecekseniz M'yi de bu pencerede yazın.`;
}

/** Tuzla'da Hemen yazılırken anı gelmemiş Tuzla satırları: anları gelince tabanı yeniden yazar. Uyarı metni ya da null */
export function homePlannedNote(rows: readonly BranchPriceRule[], now: number): string | null {
  const future = rows.filter((r) => at(r.effectiveFrom) > now && r.priceMinor !== null).sort((a, b) => at(a.effectiveFrom) - at(b.effectiveFrom));
  if (!future.length) return null;
  const first = future[0];
  return `Planlanan ${effectiveText(first.effectiveFrom)} fiyatı (${money(fromMinor(first.priceMinor as number))}) anı gelince bu fiyatın yerine geçer${future.length > 1 ? ` (${future.length} planlı satır)` : ""}.`;
}

// ---------------------------------------------------------------- Geçerlilik

/** İş günü D'nin başı (D 05:00 İstanbul, ms); iş günü [D 05:00, D+1 05:00) (Kasa raporunun 05:00 kuralı) */
export function dayStartMs(date: string): number {
  return Date.parse(`${date}T${String(DAY_TURN_HOUR).padStart(2, "0")}:00:00${TR_OFFSET}`);
}

/** "Yarın 05:00" seçeneği ve "Başka an"ın ilk değeri: sonraki iş günü 05:00 İstanbul (gece 05:00'ten önce iş günü dündür: aynı sabah 05:00) */
export function defaultEffectiveFrom(now: Date = new Date()): string {
  return `${addDays(businessDate(now), 1)}T${String(DAY_TURN_HOUR).padStart(2, "0")}:00:00${TR_OFFSET}`;
}

/** Anın İstanbul'daki yerel değeri, saat alanı için ("2026-11-25T05:00") */
export function effectiveLocalValue(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + 3 * 3_600_000).toISOString().slice(0, 16);
}

/** "25 Kas 05:00" (İstanbul) */
export function effectiveText(iso: string): string {
  const local = effectiveLocalValue(iso);
  return local ? `${dayMonthTR(local.slice(0, 10))} ${local.slice(11, 16)}` : iso;
}

/** "25 Kasım 05:00'ten", "25 Kasım 10:00'dan" (İstanbul; ek saatin okunuşuna göre). İngilizcede ek yok ("25 November 05:00"): "from" cümlesindedir */
export function effectiveFromText(iso: string, dil: Dil = "tr"): string {
  const local = effectiveLocalValue(iso);
  if (dil === "en") return local ? `${tarihEN.gunAy(local.slice(0, 10))} ${local.slice(11, 16)}` : iso;
  return local ? `${dayMonthTR(local.slice(0, 10))} ${timeAblative(local.slice(11, 16))}` : ablativeTR(iso);
}

/**
 * Ekrandaki "Geçerlilik" (yerel saat, "2026-11-25T05:00") → siteye giden an (`+03:00` ile; site UTC saklar). Yeni satır
 * en çok 5 dakika geçmişte (saat farkı), en çok 90 gün ileride olabilir (sitenin kuralı).
 */
export function parseEffectiveLocal(text: string, now: Date = new Date()): { ok: true; iso: string } | { ok: false; error: string } {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(text.trim());
  if (!m || !isCalendarDate(m[1]) || Number(m[2]) > 23 || Number(m[3]) > 59) return { ok: false, error: "Geçerlilik tarihini ve saatini seçin" };
  const iso = `${m[1]}T${m[2]}:${m[3]}:00${TR_OFFSET}`;
  const t = Date.parse(iso);
  if (t < now.getTime() - BRANCH_PRICE_PAST_SLACK_MS) return { ok: false, error: "Geçerlilik geçmişte olamaz: satılmış ürünün fiyatı değişmez" };
  if (t > now.getTime() + BRANCH_PRICE_MAX_AHEAD_MS) return { ok: false, error: "Geçerlilik en çok 90 gün ileride olabilir" };
  return { ok: true, iso };
}

/**
 * Formlardaki "Geçerlilik" seçimi (P7-b): Hemen, Yarın 05:00 (sonraki iş günü başı; gece 05:00'ten önce aynı sabah) ya da
 * başka bir an (saat alanı). Varsayılan "Hemen" (sahibin kararı, 3 Ara: fiyat değiştirince hemen geçerli olsun; Tuzla ve
 * Marina aynı); "Yarın 05:00" gün içinde satılmış ürünün fiyatını değiştirmemek için seçilir. Seçim formda açıkça görünür;
 * "Hemen" kaydetme anında hesaplanır.
 */
export type EffectiveMode = "hemen" | "yarin" | "baska";

/** "Yarın 05:00 (4 Ara)"; gece 05:00'ten önce "Bugün 05:00 (3 Ara)" (İstanbul) */
export function nextDayStartLabel(now: Date = new Date()): string {
  const local = effectiveLocalValue(defaultEffectiveFrom(now)).slice(0, 10);
  const today = new Date(now.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
  const day = dayMonthTR(local).replace(/^(\d+)\s(\S{3})\S*$/u, "$1 $2");
  return `${local === today ? "Bugün" : "Yarın"} 05:00 (${day})`;
}

/** Seçimin anı: Hemen şimdiki an (saniyeye yuvarlı), Yarın 05:00 sonraki iş günü başı, Başka an saat alanından (sınırlarıyla) */
export function resolveEffective(mode: EffectiveMode, custom: string, now: Date = new Date()): { ok: true; iso: string; hemen: boolean } | { ok: false; error: string } {
  if (mode === "hemen") return { ok: true, iso: new Date(Math.floor(now.getTime() / 1000) * 1000).toISOString(), hemen: true };
  if (mode === "yarin") return { ok: true, iso: defaultEffectiveFrom(now), hemen: false };
  const r = parseEffectiveLocal(custom, now);
  return r.ok ? { ...r, hemen: false } : r;
}

/** Bildirimdeki geçerlilik: "hemen" ya da "4 Aralık 05:00'ten" */
export const effectiveChoiceText = (e: { iso: string; hemen: boolean }) => (e.hemen ? "hemen" : effectiveFromText(e.iso));

// ---------------------------------------------------------------- Yazım

export interface BranchPriceBody {
  id: string;
  branch: string;
  actor: string;
  branchPrice: { priceMinor: number | null; priceMinorL: number; effectiveFrom: string } | { effectiveFrom: string; cancel: true };
}

/** Şubenin yeni fiyatı: boy boy TL (verilmeyen boy değişmez) ya da "tabana dön" */
export type BranchPriceSet = { M?: number; L?: number } | { base: true };

/** Bir kalemin şubedeki iki boyu, TL (L yoksa 0) */
export interface SlotPrices {
  M: number;
  L: number;
}

export type BranchPricePlan =
  | { kind: "push"; body: BranchPriceBody; before: SlotPrices; after: SlotPrices }
  /** Şubenin o andaki fiyatı zaten bu */
  | { kind: "none" }
  | { kind: "refuse"; error: string };

const slotsOf = (p: { priceMinor: number; priceMinorL: number }): SlotPrices => ({ M: fromMinor(p.priceMinor), L: fromMinor(p.priceMinorL) });

/**
 * Şube fiyatı yazımının gövdesi (bir kalem, M ve L birlikte; sitenin sözleşmesindeki sırayla id, branch, actor,
 * branchPrice). Değişmeyen boy şubenin o anda geçerli kendi değerini taşır: kendi L'si yoksa 0 (taban L); kendi satırı
 * yokken yalnız L değişirse M o anki fiyatında sabitlenir (satırın M'si boş olamaz; boş "tabana dön" demektir).
 * Reddedilir: ana şube (site `writes.homeBranchPrice` duyurmadıysa; duyurduysa Tuzla'da tabana dönüş), seçenek kalemi, tek
 * boylu kaleme L, 0 ya da tavan üstü fiyat.
 */
export function planBranchPrice(input: {
  item: Pick<SiteMenuItem, "id" | "priceMinor" | "priceMinorL">;
  rows: readonly BranchPriceRule[];
  branch: string;
  effectiveFrom: string;
  set: BranchPriceSet;
  actor: string;
  /** Site ana şubeye zamanlı satır kabul ediyor (`writes.homeBranchPrice`); yoksa Tuzla reddedilir */
  homeTimed?: boolean;
}): BranchPricePlan {
  const { item, rows, branch, effectiveFrom, set } = input;
  if (branch === HOME_BRANCH_ID) {
    if (!input.homeTimed) return { kind: "refuse", error: "Site Tuzla için ileri tarihli fiyatı henüz kabul etmiyor; Tuzla'nın fiyatı Hemen seçimiyle değişir" };
    if ("base" in set) return { kind: "refuse", error: "Tuzla'nın fiyatı tabanın kendisidir; tabana dönülmez, yeni fiyat yazın" };
  }
  if (OPTION_MENU_ITEM_IDS.includes(item.id)) return { kind: "refuse", error: "Seçenek fiyatı şubeye göre değişmez (her şubede sitenin tabanı)" };
  const t = at(effectiveFrom);
  const current = branchPriceAt(item, rows, t);
  const own = ruleAt(rows, t);
  const ownRow = own && own.priceMinor !== null ? own : null;
  const before = slotsOf(current);
  let priceMinor: number | null;
  let priceMinorL: number;
  if ("base" in set) {
    priceMinor = null;
    priceMinorL = 0;
  } else {
    if (set.M === undefined && set.L === undefined) return { kind: "none" };
    if (set.L !== undefined && !(item.priceMinorL > 0)) return { kind: "refuse", error: "Kalem sitede tek boy: L fiyatı yalnız sitede açılır" };
    for (const v of [set.M, set.L]) {
      if (v === undefined) continue;
      if (!(toMinor(v) >= 1)) return { kind: "refuse", error: "Şube fiyatı 0 olamaz" };
      if (toMinor(v) > SITE_MONEY_MAX_MINOR) return { kind: "refuse", error: `Fiyat sitenin üst sınırını (${money(fromMinor(SITE_MONEY_MAX_MINOR))}) aşıyor` };
    }
    priceMinor = set.M !== undefined ? toMinor(set.M) : (ownRow?.priceMinor ?? current.priceMinor);
    priceMinorL = set.L !== undefined ? toMinor(set.L) : ownRow ? ownRow.priceMinorL : 0;
  }
  const after = slotsOf(branchPriceAt(item, [{ priceMinor, priceMinorL, effectiveFrom }], t));
  if (toMinor(after.M) === toMinor(before.M) && toMinor(after.L) === toMinor(before.L)) return { kind: "none" };
  return {
    kind: "push",
    body: { id: item.id, branch, actor: pushActor(input.actor), branchPrice: { priceMinor, priceMinorL, effectiveFrom } },
    before,
    after,
  };
}

/**
 * "Değiştir" penceresinin alanları: şubenin Geçerlilik anındaki fiyatı (TL; bugünkü değil, arada planlı satır olabilir).
 * Geçerlilik okunamazsa bugünkü fiyat.
 */
export function branchDialogSeed(item: { base: SlotPrices; rows: readonly BranchPriceRule[] }, effectiveFrom: string): SlotPrices {
  const t = Date.parse(effectiveFrom);
  return slotsOf(branchPriceAt({ priceMinor: toMinor(item.base.M), priceMinorL: toMinor(item.base.L) }, item.rows, Number.isFinite(t) ? t : Date.now()));
}

/**
 * "Değiştir" penceresinin gönderdiği değişiklik: yalnız kullanıcının yazdığı boy (null: alana dokunulmadı). Dokunulmayan
 * boy gönderilmez; planBranchPrice onu şubenin o andaki kendi değeriyle (kendi L'si yoksa taban L) taşır. Önceden dolu
 * değer gönderilseydi taban L'yi izleyen boy sabitlenir, planlı satırın L'si ezilirdi.
 */
export function branchDialogSet(input: { toBase: boolean; hasL: boolean; M: number | null; L: number | null }): BranchPriceSet {
  if (input.toBase) return { base: true };
  return { ...(input.M !== null ? { M: input.M } : {}), ...(input.hasL && input.L !== null ? { L: input.L } : {}) };
}

/** Anı gelmemiş satırın geri alınması (iptal) */
export function cancelBranchBody(input: { id: string; branch: string; effectiveFrom: string; actor: string }): BranchPriceBody {
  return { id: input.id, branch: input.branch, actor: pushActor(input.actor), branchPrice: { effectiveFrom: input.effectiveFrom, cancel: true } };
}

const BRANCH_FIELD: Record<string, string> = {
  branch: "Site bu şubeye zamanlı fiyat yazdırmıyor (Tuzla için site güncel değil)",
  id: "Seçenek fiyatı şubeye göre değişmez",
  branchPrice: "şube fiyatı başka bir alanla birlikte gönderilemez",
  "branchPrice.priceMinor": "M fiyatı 0'dan büyük, kuruşu tam ve sitenin üst sınırının altında olmalı (Tuzla'da tabana dönülmez)",
  "branchPrice.priceMinorL": "L fiyatı kuruşu tam ve sitenin üst sınırının altında olmalı",
  "branchPrice.effectiveFrom": "Geçerlilik 5 dakikadan eski ya da 90 günden ileri olamaz",
  "branchPrice.cancel": "iptal fiyatla birlikte gönderilemez",
};

/**
 * Şube fiyatı yazımı olmayınca gösterilen metin. Sitenin 409 `stale`'i: yazımda o anda şubenin başka fiyatlı satırı var,
 * iptalde satır artık yok ya da yürürlüğe girdi; ötekiler taban yazımının metinleri (pushFailureMessage).
 */
export function branchFailureMessage(failure: PushFailure, consequence: string, cancel = false): string {
  if (failure.kind === "http") {
    if (failure.status === 409 && failure.error === "stale") {
      return cancel
        ? `Satır yürürlüğe girmiş ya da sitede yok; ${consequence}. Panel sitenin satırlarını yeniledi.`
        : `Bu kalemin şubede aynı anda başka bir fiyatı var; ${consequence}. Önce o satırı iptal edin ya da başka bir an seçin.`;
    }
    if (failure.status === 403) return `Site şube fiyatı yazımını reddetti (panelin anahtarı değil mi?); ${consequence}.`;
    const refused = siteRefusalText(failure, consequence);
    if (refused) return refused;
    if (failure.status === 400 && failure.field && BRANCH_FIELD[failure.field]) return `${BRANCH_FIELD[failure.field]}; ${consequence}.`;
  }
  return pushFailureMessage(failure, consequence);
}

// ---------------------------------------------------------------- Toplu değişiklik

/**
 * Toplu değişikliğin şube görünümü: siteye bağlı satırın bugünkü fiyatı şubenin "Geçerlilik" anındaki fiyatı (yuvasının),
 * öteki satırlar olduğu gibi (önizlemede engellenir, src/lib/prices/bulk.ts blockReason `branch`).
 */
export function branchBulkRows<T extends { price: number; siteMenuId?: string | null; siteMenuSlot?: SiteMenuSlot | null }>(
  rows: readonly T[],
  ctx: { items: Readonly<Record<string, { priceMinor: number; priceMinorL: number }>>; rows: readonly SiteBranchPrice[]; branch: string; at: number },
): T[] {
  return rows.map((r) => {
    const base = r.siteMenuId ? ctx.items[r.siteMenuId] : undefined;
    if (!base || !r.siteMenuId || !r.siteMenuSlot) return r;
    const p = branchPriceAt(base, rowsOf(ctx.rows, r.siteMenuId, ctx.branch), ctx.at);
    const minor = r.siteMenuSlot === "M" ? p.priceMinor : p.priceMinorL;
    return minor > 0 ? { ...r, price: fromMinor(minor) } : r;
  });
}

/** Toplu değişiklikte şube fiyatının engeli (taban engellerinden önce): yalnız siteye bağlı, seçenek olmayan ürün */
export function branchBlockReason(row: { site: SiteMarkerKind | null; siteMenuId?: string | null }): string | null {
  if (row.site !== "linked" && row.site !== "pending" && row.site !== "broken" && row.site !== "missing") return "Şube fiyatı yalnız siteye bağlı üründe değişir";
  if (row.siteMenuId && OPTION_MENU_ITEM_IDS.includes(row.siteMenuId)) return "Seçenek fiyatı şubeye göre değişmez (her şubede sitenin tabanı)";
  return null;
}

// ---------------------------------------------------------------- Eski fiyattan satılanlar ve durum

/** Bir boyun taban fiyatının zamanla değişimi (TL): panelin fiyat geçmişi (product_prices) ve bugünkü site tabanı */
export interface BaseTimeline {
  current: number;
  changes: { at: number; before: number | null; after: number }[];
}

/** Bir kalemin fiyat kaynakları: iki boyun tabanı ve kalemin o şubedeki satırları */
export interface PriceSources {
  base: { M: BaseTimeline; L: BaseTimeline };
  rows: readonly BranchPriceRule[];
}

/** AsilPOS gün sonunun bir satırı (pos_daily_sales): listPrices yoksa (eski AsilPOS) null */
export interface BranchSaleRow {
  date: string;
  siteMenuId: string;
  slot: SiteMenuSlot;
  qty: number;
  listPrices: { price: number; qty: number }[] | null;
}

/** Tabanın `t` anındaki fiyatı: `t`'den önceki son değişiklik; yoksa ilk değişikliğin öncesi; o da yoksa bugünkü */
export function baseAt(tl: BaseTimeline, t: number): number {
  const sorted = [...tl.changes].sort((a, b) => a.at - b.at);
  let price: number | null = null;
  for (const c of sorted) if (c.at <= t) price = c.after;
  if (price !== null) return price;
  const first = sorted[0];
  return first && first.before !== null ? first.before : (sorted.length ? first.after : tl.current);
}

/** Panelin eşitlemede yazdığı taban değişikliği sitenin işlemesinden en çok bu kadar sonra gelir (foldHomeRows) */
const FOLD_SYNC_SLACK_MS = 86_400_000;

/**
 * Sitede tabana işlenmiş Tuzla satırları (`appliedAt`, site #337) tabanın zaman çizgisinde: taban satırın anında
 * değişti (panelin fiyat geçmişi onu eşitleme anında yazar). Panelin aynı değerli değişikliği (satırın anı ile
 * işlenmesinden bir gün sonrası arasında) düşer, satırın anında değişiklik eklenir. Satırın L'si 0 ise L değişmez.
 * Böylece Eski fiyattan satılanlar satırın anı ile eşitleme arasındaki satışları doğru sınıflar (Tuzla ve tabanı
 * izleyen şubeler)
 */
export function foldHomeRows(base: PriceSources["base"], homeRows: readonly SiteBranchPrice[]): PriceSources["base"] {
  const applied = homeRows.filter((r) => r.branch === HOME_BRANCH_ID && r.appliedAt && r.priceMinor !== null).sort((a, b) => at(a.effectiveFrom) - at(b.effectiveFrom));
  if (!applied.length) return base;
  const fold = (tl: BaseTimeline, slot: SiteMenuSlot): BaseTimeline => {
    if (slot === "L" && !(tl.current > 0) && !tl.changes.length) return tl;
    let changes = [...tl.changes].sort((a, b) => a.at - b.at);
    for (const r of applied) {
      const value = slot === "M" ? (r.priceMinor as number) : r.priceMinorL > 0 ? r.priceMinorL : null;
      const t = at(r.effectiveFrom);
      if (value === null || !Number.isFinite(t)) continue;
      const after = fromMinor(value);
      const before = baseAt({ current: tl.current, changes }, t - 1);
      const until = Math.max(t, Date.parse(r.appliedAt as string)) + FOLD_SYNC_SLACK_MS;
      const synced = changes.findIndex((c) => c.at >= t && c.at <= until && sameTl(c.after, after));
      if (synced >= 0) changes = changes.filter((_, i) => i !== synced);
      changes = [...changes, { at: t, before, after }].sort((a, b) => a.at - b.at);
    }
    return { current: tl.current, changes };
  };
  return { M: fold(base.M, "M"), L: fold(base.L, "L") };
}

/**
 * Tuzla'nın Eski fiyattan satılanlar satırları: sitenin Tuzla satırları (işlenmiş dahil) ve tabanın `since`'ten sonraki
 * değişiklikleri (Hemen, Toplu değiştir, siteden gelen; Tuzla'nın fiyatı tabandır). Aynı anda satırı olan değişiklik
 * eklenmez. Durumu ve önce/sonra fiyatı branchChangeReports kaynaklardan hesaplar
 */
export function homeReportRows(rows: readonly SiteBranchPrice[], bases: ReadonlyMap<string, PriceSources["base"]>, since: number): SiteBranchPrice[] {
  const out = rows.filter((r) => r.branch === HOME_BRANCH_ID);
  const seen = new Set(out.map((r) => `${r.id}|${at(r.effectiveFrom)}`));
  for (const [id, base] of bases) {
    for (const t of [...base.M.changes, ...base.L.changes].map((c) => c.at)) {
      if (!(t >= since) || seen.has(`${id}|${t}`)) continue;
      seen.add(`${id}|${t}`);
      const iso = new Date(t).toISOString();
      out.push({ id, branch: HOME_BRANCH_ID, priceMinor: toMinor(baseAt(base.M, t)), priceMinorL: 0, effectiveFrom: iso, createdAt: iso });
    }
  }
  return out;
}

/** Boyun şubedeki fiyatı `t` anında (TL; L yoksa 0) */
export function slotPriceAt(src: PriceSources, slot: SiteMenuSlot, t: number): number {
  const p = branchPriceAt({ priceMinor: toMinor(baseAt(src.base.M, t)), priceMinorL: toMinor(baseAt(src.base.L, t)) }, src.rows, t);
  return fromMinor(slot === "M" ? p.priceMinor : p.priceMinorL);
}

/** (from, to) aralığında fiyatın değişebildiği anlar: şube satırları ve tabanın değişiklikleri */
function changesBetween(src: PriceSources, slot: SiteMenuSlot, from: number, to: number): number[] {
  const out = [...src.rows.map((r) => at(r.effectiveFrom)), ...src.base.M.changes.map((c) => c.at), ...(slot === "L" ? src.base.L.changes.map((c) => c.at) : [])];
  return out.filter((t) => t > from && t < to);
}

const sameTl = (a: number, b: number) => toMinor(a) === toMinor(b);

export type ChangeStatus = { kind: "bekliyor" } | { kind: "uygulandi"; day: string } | { kind: "uygulanmadi"; day: string } | { kind: "bilinmiyor" };

export interface BranchChangeReport {
  siteMenuId: string;
  slot: SiteMenuSlot;
  effectiveFrom: string;
  createdAt: string;
  /** Değişiklikten hemen önceki ve sonraki fiyat (TL) */
  before: number;
  after: number;
  /** Anı gelmedi (iptal edilebilir) */
  future: boolean;
  status: ChangeStatus;
}

/**
 * Şubenin fiyat değişikliklerinin durumu, boy boy (yalnız değişen boy), yeniden eskiye. Değişikliğin penceresi kendi
 * anından o boyun fiyatını değiştiren sonraki ana dek (şube satırı ya da izlenen tabanın değişikliği; yalnız öteki boyu
 * değiştiren satır kesmez); içine düşen gün sonu satırları (anı içeren geçiş günü dahil) sırayla:
 * - yeni fiyatla satılan ilk gün: **Uygulandı · gün**
 * - yoksa, anından sonra başlayan tam bir günde yalnız başka fiyat: **Uygulanmadı** (gün: ilk böyle gün). Geçiş
 *   gününün eski fiyatı sayılmaz (anından önce satılmış olabilir)
 * - yoksa liste fiyatı olmayan satır (eski AsilPOS): **Bilinmiyor**
 * - yoksa (satış yok ya da an gelmedi): **Bekliyor**
 * Ciro ve adetten hiçbir şey çıkarılmaz.
 */
export function branchChangeReports(input: {
  rows: readonly SiteBranchPrice[];
  sources: ReadonlyMap<string, PriceSources>;
  sales: readonly BranchSaleRow[];
  now: number;
}): BranchChangeReport[] {
  const out: BranchChangeReport[] = [];
  for (const r of input.rows) {
    const src = input.sources.get(r.id);
    if (!src) continue;
    const t = at(r.effectiveFrom);
    for (const slot of ["M", "L"] as const) {
      const before = slotPriceAt(src, slot, t - 1);
      const after = slotPriceAt(src, slot, t);
      if (sameTl(before, after) || !(after > 0)) continue;
      // Pencere bu boyun fiyatını değiştiren sonraki anda biter (öteki boyu değiştiren satır kesmez)
      const end =
        changesBetween(src, slot, t, Number.POSITIVE_INFINITY)
          .sort((a, b) => a - b)
          .find((x) => !sameTl(slotPriceAt(src, slot, x - 1), slotPriceAt(src, slot, x))) ?? Number.POSITIVE_INFINITY;
      const days = input.sales
        .filter((s) => s.siteMenuId === r.id && s.slot === slot && dayStartMs(addDays(s.date, 1)) > t && dayStartMs(s.date) < end)
        .sort((a, b) => a.date.localeCompare(b.date));
      let status: ChangeStatus = { kind: "bekliyor" };
      if (t <= input.now) {
        let oldDay: string | null = null;
        let unknown = false;
        for (const d of days) {
          if (!d.listPrices) {
            unknown = true;
            continue;
          }
          const atNew = d.listPrices.some((p) => p.qty > 0 && sameTl(p.price, after));
          if (atNew) {
            status = { kind: "uygulandi", day: d.date };
            break;
          }
          if (dayStartMs(d.date) >= t && d.listPrices.some((p) => p.qty > 0)) oldDay ??= d.date;
        }
        if (status.kind === "bekliyor") status = oldDay ? { kind: "uygulanmadi", day: oldDay } : unknown ? { kind: "bilinmiyor" } : status;
      }
      out.push({ siteMenuId: r.id, slot, effectiveFrom: r.effectiveFrom, createdAt: r.createdAt, before, after, future: t > input.now, status });
    }
  }
  return out.sort((a, b) => at(b.effectiveFrom) - at(a.effectiveFrom) || a.siteMenuId.localeCompare(b.siteMenuId) || a.slot.localeCompare(b.slot));
}

export function statusText(s: ChangeStatus): string {
  if (s.kind === "uygulandi") return `Uygulandı · ${dayMonthTR(s.day)}`;
  return s.kind === "uygulanmadi" ? "Uygulanmadı" : s.kind === "bilinmiyor" ? "Bilinmiyor" : "Bekliyor";
}

export interface OldPriceSale {
  date: string;
  siteMenuId: string;
  slot: SiteMenuSlot;
  /** Satıldığı liste fiyatı ve adedi */
  price: number;
  qty: number;
  /** Olması gereken fiyat: günün başında geçerli olan (gün içinde değiştiyse günün sonundaki) */
  expected: number;
  /** (olması gereken − satılan) × adet; eksi: pahalıya satılmış */
  loss: number;
}

/**
 * Eski fiyattan satılanlar: gün sonu satırının liste fiyatlarından, o gün geçerli fiyatlardan hiçbiri olmayanlar. Gün
 * içinde fiyat değiştiyse (şube satırı ya da tabanın değişikliği) o gün geçiş günüdür, iki fiyat da doğrudur. Liste
 * fiyatı olmayan satır (eski AsilPOS) sayılmaz. Yeniden eskiye.
 */
export function oldPriceSales(input: { sales: readonly BranchSaleRow[]; sources: ReadonlyMap<string, PriceSources> }): OldPriceSale[] {
  const out: OldPriceSale[] = [];
  for (const s of input.sales) {
    const src = input.sources.get(s.siteMenuId);
    if (!src || !s.listPrices) continue;
    const s0 = dayStartMs(s.date);
    const s1 = dayStartMs(addDays(s.date, 1));
    const accepted = [slotPriceAt(src, s.slot, s0), ...changesBetween(src, s.slot, s0, s1).map((t) => slotPriceAt(src, s.slot, t))];
    const expected = slotPriceAt(src, s.slot, s1 - 1);
    for (const p of s.listPrices) {
      if (!(p.qty > 0) || accepted.some((a) => sameTl(a, p.price))) continue;
      out.push({ date: s.date, siteMenuId: s.siteMenuId, slot: s.slot, price: p.price, qty: p.qty, expected, loss: fromMinor(Math.round((toMinor(expected) - toMinor(p.price)) * p.qty)) });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.siteMenuId.localeCompare(b.siteMenuId) || a.slot.localeCompare(b.slot) || a.price - b.price);
}
