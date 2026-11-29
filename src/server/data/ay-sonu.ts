import "server-only";

import { aySonuOf, type AySonu } from "@/lib/calc/ay-sonu";
import type { Model } from "@/lib/calc/engine";
import { businessDate } from "@/lib/cash-report";

/**
 * Süren ayın ay sonu tahmini (docs/planlar/ay-sonu-tahmini.md, docs/AY-SONU-TAHMINI.md): sayfanın zaten kurduğu modelden,
 * ek sorgu olmadan. "Bugün" iş günüdür (05:00'te döner, src/lib/cash-report.ts › businessDate): online satışın kalan
 * payının günü ondan. Online kanal seçiliyken ya da kapsamda açık fiziksel şube yokken null (kart çizilmez).
 *
 * Erişim çağıranın kapısındadır: Genel bakış `requireAdmin()`, Gelir-gider `requireCan("muhasebe.oku")`; model rolün
 * `personal` seçeneğiyle kurulur (muhasebeciye kişisiz). Hedef kâr (§9) sonraki adımda: şimdilik hedef yok
 */
export async function loadAySonu(model: Model, opts: { now?: Date } = {}): Promise<AySonu | null> {
  return aySonuOf(model, { today: businessDate(opts.now ?? new Date()), target: null });
}
