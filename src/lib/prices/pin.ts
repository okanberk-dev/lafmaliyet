import { money, numPossessive } from "@/lib/format";
import { branchPriceAt, OPTION_MENU_ITEM_IDS, type BranchPriceRule, type SlotPrices } from "@/lib/prices/branch";
import { fromMinor } from "@/lib/site-menu/slot";

/**
 * Bugünkü fiyatları şubeye sabitle (Fiyatlar › Şube fiyatı; docs/FIYATLAR.md › Sabitleme). Sahibin kararı (3 Aralık
 * 2026): "Marina'da fiyatlar olduğu gibi kalsın". Kendi fiyatı olmayan şube tabanı (Tuzla'nın fiyatını) izler; Tuzla'nın
 * fiyatı değişince o da değişir. Sabitleme tabanı izleyen her boyu, şubenin **bugünkü** fiyatıyla şubenin kendi satırına
 * yazar ("Hemen"): fiyat değişmez, yalnız artık Tuzla'yı izlemez. Geri alma kalemi sabitlemeden önceki hâline döndürür
 * (yeni satır: önceki satırın değerleri, satır yoksa "tabana dön"); yürürlükteki satır silinmez, sitenin kuralı.
 * Saf modül: sunucu (src/server/prices/pin.ts), ekran ve testler paylaşır.
 */

/** Sabitleme satırı: şubenin bugünkü fiyatı, kuruş (tek boyda L 0) */
export interface PinRow {
  priceMinor: number;
  priceMinorL: number;
}

const at = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY;
};

/** `t` anında geçerli satır (anı gelmiş en son satır; branchPriceAt'in kuralı) */
function ruleAt<T extends BranchPriceRule>(rows: readonly T[], t: number): T | null {
  let best: T | null = null;
  for (const r of rows) {
    if (at(r.effectiveFrom) > t) continue;
    if (!best || at(r.effectiveFrom) > at(best.effectiveFrom)) best = r;
  }
  return best;
}

/**
 * Şubede `t` anında tabanı izleyen boy var mı; varsa o anki fiyatı taşıyan satır, yoksa null. M kendi satırı yoksa ya
 * da satır "tabana dön"se (priceMinor null) izler; L kalem iki boyluyken M izliyorsa ya da satırın L'si 0 ise ("taban L")
 * izler. Satır şubenin o anki iki boyunu da taşır: yazıldığı an fiyat değişmez.
 */
export function pinRow(base: { priceMinor: number; priceMinorL: number }, rows: readonly BranchPriceRule[], t: number): PinRow | null {
  const hasL = base.priceMinorL > 0;
  const rule = ruleAt(rows, t);
  const mFollows = !rule || rule.priceMinor === null;
  const lFollows = hasL && (mFollows || rule!.priceMinorL === 0);
  if (!mFollows && !lFollows) return null;
  const p = branchPriceAt(base, rows, t);
  return { priceMinor: p.priceMinor, priceMinorL: hasL ? p.priceMinorL : 0 };
}

/** Sabitlenecek kalem (ekranın önizlemesi ve sunucunun yazımı aynı listeyi kurar) */
export interface PinCandidate<K> {
  key: K;
  name: string;
  /** Şubenin bugünkü fiyatı, TL (sabitlemeden sonra da bu) */
  price: SlotPrices;
  row: PinRow;
}

/**
 * Şubenin sabitlenecek kalemleri: şubede satılan (`sold`), seçenek olmayan ve tabanı izleyen boyu olan kalemler, adına
 * göre. `sold` verilmezse satılıyor sayılır (bağsız kalemler: şubenin menüsündeki satır).
 */
export function pinCandidates<K>(
  items: readonly { key: K; name: string; siteMenuId?: string; base: { priceMinor: number; priceMinorL: number }; rows: readonly BranchPriceRule[]; sold?: boolean }[],
  t: number,
): PinCandidate<K>[] {
  const out: PinCandidate<K>[] = [];
  for (const i of items) {
    if (i.sold === false) continue;
    if (i.siteMenuId && OPTION_MENU_ITEM_IDS.includes(i.siteMenuId)) continue;
    const row = pinRow(i.base, i.rows, t);
    if (!row) continue;
    out.push({ key: i.key, name: i.name, price: { M: fromMinor(row.priceMinor), L: fromMinor(row.priceMinorL) }, row });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

/** Önizlemede görülen fiyat sunucudakiyle aynı mı (kuruş kuruş): değilse o kalem yazılmaz (bu arada fiyat değişti) */
export function samePin(seen: SlotPrices, row: PinRow): boolean {
  return Math.round(seen.M * 100) === row.priceMinor && Math.round(seen.L * 100) === row.priceMinorL;
}

/** Geri alma planı: kalemin sabitlemeden önceki satırını yeni bir anda yeniden yazmak, atlamak ya da yok */
export type UnpinPlan =
  /** `row` şimdi yazılır: sabitlemeden önceki satırın değerleri (satır yoksa ya da tabana dönmüşse priceMinor null) */
  | { kind: "revert"; row: { priceMinor: number | null; priceMinorL: number } }
  /** Sabitlemeden sonra şubenin fiyatı yeniden yazılmış (ya da satır sitede yok): dokunulmaz */
  | { kind: "skip"; reason: string };

/**
 * Bir kalemin sabitlemesinin geri alınması (`pinAt`: sabitleme satırının anı, `now`: geri alma anı). Sabitleme satırı şu an
 * hâlâ geçerli satırsa sabitlemeden önceki satır (`pinAt`'ten önce geçerli olan) yeniden yazılır: şube sabitlemeden
 * önceki gibi tabanı izler (ya da yalnız L'si). Arada başka satır yürürlüğe girdiyse o fiyat korunur. Anı gelmemiş
 * (planlı) satırlar olduğu gibi kalır.
 */
export function unpinPlan(rows: readonly BranchPriceRule[], pinAt: string, now: number): UnpinPlan {
  const pinMs = at(pinAt);
  const pin = rows.find((r) => at(r.effectiveFrom) === pinMs);
  if (!pin) return { kind: "skip", reason: "Sabitleme satırı yok (sayfayı yenileyin)" };
  if (ruleAt(rows, now) !== pin) return { kind: "skip", reason: "Sabitlemeden sonra fiyatı değişmiş; dokunulmadı" };
  const prev = ruleAt(
    rows.filter((r) => r !== pin),
    pinMs,
  );
  if (!prev || prev.priceMinor === null) return { kind: "revert", row: { priceMinor: null, priceMinorL: 0 } };
  return { kind: "revert", row: { priceMinor: prev.priceMinor, priceMinorL: prev.priceMinorL } };
}

/** Onay penceresinin ve İşlem geçmişinin özeti: "42 kalem (3'ü yalnız panelde)" */
export function pinCountText(site: number, panel: number): string {
  return `${site + panel} kalem${panel ? ` (${numPossessive(panel)} yalnız panelde)` : ""}`;
}

/** Bir kalemin fiyatı: "205 ₺" ya da "205 ₺ / 225 ₺" */
export const pinPriceText = (p: SlotPrices) => `${money(p.M)}${p.L > 0 ? ` / ${money(p.L)}` : ""}`;

// ---------------------------------------------------------------- Son sabitleme (geri almanın kaydı)

/** Şubenin son sabitlemesi (integration_state › `sube_fiyat_sabitleme:<şube>`): geri alma bununla kalemleri bulur */
export interface PinRecord {
  /** Sabitleme satırlarının anı (hepsi aynı an) */
  at: string;
  by: string;
  /** Siteye bağlı kalemler (site kimliği) */
  siteIds: string[];
  /** Bağsız kalemler (panelin kalem kimliği) */
  panelIds: number[];
  /** Geri alındıysa anı */
  undoneAt?: string | null;
}

export const pinRecordKey = (branchId: string) => `sube_fiyat_sabitleme:${branchId}`;

/** Kayıt okunamazsa null (bozuk kayıt geri alma önermez) */
export function parsePinRecord(value: unknown): PinRecord | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.at !== "string" || !Number.isFinite(Date.parse(v.at))) return null;
  const siteIds = Array.isArray(v.siteIds) ? v.siteIds.filter((x): x is string => typeof x === "string") : [];
  const panelIds = Array.isArray(v.panelIds) ? v.panelIds.filter((x): x is number => Number.isInteger(x)) : [];
  return {
    at: v.at,
    by: typeof v.by === "string" ? v.by : "",
    siteIds,
    panelIds,
    undoneAt: typeof v.undoneAt === "string" ? v.undoneAt : null,
  };
}
