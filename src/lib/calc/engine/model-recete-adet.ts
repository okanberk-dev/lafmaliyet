// Modelin bölümü: reçete miktarları, satış adetleri ve bunların malzeme tüketimi; zayi ve ikram kayıtları.

import { ikramTillDays, panelWasteCounts } from "../../asilpos/ikram";
import { evaluateExpression } from "../expr";
import type { RecipeItem, SalesLine, WasteEntry } from "../types";
import type { AyKurallari, TemelBolumu } from "./model-temel";

export type ReceteAdetBolumu = ReturnType<typeof receteAdetBolumu>;

/** Reçete miktarı, satış adedi, reçeteye göre tüketim, zayi ve ikram. Önbellekleri (Map) yalnız bu bölüm yazar ve okur */
export function receteAdetBolumu({ st }: AyKurallari, { ds, ingById, productById, itemsByProduct, linesByMonth }: TemelBolumu) {
  // --- Reçete miktarları (maliyetten bağımsız) -------------------------------
  const qtyCache = new Map<number, { qty: number; error: string | null }>();
  function evalQty(it: RecipeItem) {
    let r = qtyCache.get(it.id);
    if (!r) {
      if (it.qtyExpr) {
        try {
          r = { qty: evaluateExpression(it.qtyExpr, st), error: null };
        } catch (e) {
          r = { qty: it.qty ?? 0, error: e instanceof Error ? e.message : "Formül hatası" };
        }
      } else {
        r = { qty: it.qty ?? 0, error: null };
      }
      qtyCache.set(it.id, r);
    }
    return r;
  }

  // --- Satış adetleri -----------------------------------------------------------
  /** Satış satırlarının ürün başına adedi (ürünü bulunan satırlar) */
  function soldOfLines(lines: readonly SalesLine[]): Map<number, number> {
    const m = new Map<number, number>();
    for (const l of lines) {
      if (l.productId && productById.has(l.productId)) {
        m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty);
      }
    }
    return m;
  }
  const soldCache = new Map<string, Map<number, number>>();
  function soldByProduct(month: string): Map<number, number> {
    let m = soldCache.get(month);
    if (!m) {
      m = soldOfLines(linesByMonth.get(month) ?? []);
      soldCache.set(month, m);
    }
    return m;
  }

  /** Ürün başına adetlerin reçeteye göre harcadığı malzeme (fire hariç), malzemenin kendi biriminde */
  function usageOfSold(sold: ReadonlyMap<number, number>): Map<number, number> {
    const u = new Map<number, number>();
    for (const [pid, qty] of sold) {
      for (const it of itemsByProduct.get(pid) ?? []) {
        u.set(it.ingredientId, (u.get(it.ingredientId) ?? 0) + evalQty(it).qty * qty);
      }
    }
    return u;
  }

  /** Reçeteye göre bir ayda harcanan malzeme (fire hariç), malzemenin kendi biriminde */
  const usageCache = new Map<string, Map<number, number>>();
  function ingredientUsage(month: string): Map<number, number> {
    let u = usageCache.get(month);
    if (!u) {
      u = usageOfSold(soldByProduct(month));
      usageCache.set(month, u);
    }
    return u;
  }

  // --- Zayi ve ikram (personelin kaydı; geçiş gününden itibaren AsilPOS'un ikramı ve zayisi) ----------
  // AsilPOS'un gün sonu gelen günde ürün ikramı AsilPOS'tan sayılır, paneldeki o günkü ürün ikramı sayılmaz (her gün tek
  // kaynak; src/lib/asilpos/ikram.ts). AsilPOS'un "Zayi: …" satırı zayi olarak girer (kendi türüyle). Geçiş günü yoksa
  // asilposIkram yok: kayıtlar bugünkü gibi yalnız panelden
  // Gün sonu gelen (şube, gün) anahtarları (çok şube: kayıt yalnız kendi şubesinin kasasının günü geldiyse düşer)
  const asilposIkramDays = ikramTillDays(ds.asilposIkram);
  const countedWaste: WasteEntry[] = [
    ...(ds.wasteEntries ?? []).filter((w) => panelWasteCounts(w, asilposIkramDays)),
    ...(ds.asilposIkram?.lines ?? []).map(
      (l): WasteEntry => ({
        date: l.date,
        kind: l.kind,
        productId: l.productId,
        ingredientId: null,
        qty: l.qty,
        factor: 1,
        source: "asilpos",
        name: l.posName,
        menuValue: l.menuValue,
        // Hazırlanmış iptal: zayi tüketimi, ödenmez tutarında yok (recordedOffRevenue onu saymaz)
        ...(l.iptal ? { iptal: true } : {}),
      }),
    ),
  ];
  const wasteByMonth = new Map<string, WasteEntry[]>();
  for (const w of countedWaste) {
    const m = w.date.slice(0, 7);
    const list = wasteByMonth.get(m);
    if (list) list.push(w);
    else wasteByMonth.set(m, [w]);
  }
  /** Ayın sayılmayan panel kayıtları: AsilPOS'un gün sonu gelen günde girilmiş ürün ikramı */
  const notCountedOf = (month: string) => (ds.wasteEntries ?? []).filter((w) => w.date.slice(0, 7) === month && !panelWasteCounts(w, asilposIkramDays)).length;
  /**
   * Kayıtlı zayi ve ikramın malzeme tüketimi (malzemenin kendi biriminde): ürün reçetesinden (fire payı olmadan),
   * hammadde doğrudan. Satış raporu yalnız ödenen satışları taşır; bunlar ona eklenmez, ayrı gösterilir.
   */
  const recordedCache = new Map<string, Map<number, { zayi: number; ikram: number }>>();
  function recordedUsage(month: string): Map<number, { zayi: number; ikram: number }> {
    let u = recordedCache.get(month);
    if (!u) {
      u = new Map();
      const add = (id: number, kind: WasteEntry["kind"], amount: number) => {
        const cur = u!.get(id) ?? { zayi: 0, ikram: 0 };
        cur[kind] += amount;
        u!.set(id, cur);
      };
      for (const w of wasteByMonth.get(month) ?? []) {
        if (w.productId !== null && productById.has(w.productId)) {
          for (const it of itemsByProduct.get(w.productId) ?? []) add(it.ingredientId, w.kind, evalQty(it).qty * w.qty);
        } else if (w.ingredientId !== null && ingById.has(w.ingredientId)) {
          add(w.ingredientId, w.kind, w.qty * w.factor);
        }
      }
      recordedCache.set(month, u);
    }
    return u;
  }

  return { evalQty, soldByProduct, usageOfSold, ingredientUsage, countedWaste, wasteByMonth, notCountedOf, recordedUsage };
}
