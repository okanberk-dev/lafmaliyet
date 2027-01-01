import "server-only";

// yönetici-kapsamı: kapali dosya: panel asistanı şubelerle sınırlı yöneticiye kapalı (K12)

import { OP_META } from "@/lib/assistant/op-contract";
import { isOpName, PLAN_TOOL } from "@/lib/assistant/op-specs";
import { planStepsOf, type OpCard } from "@/lib/assistant/ops";
import { isSormaSinifi, planSinifi, SORMA_SINIFI, tabloSinifi, yuksekSinif, type SormaSinifi, type SormaTablosu } from "@/lib/assistant/sorma-sinifi";

import type { OpRow } from "./store";

/*
 * Onay zincirinin sorma kapısı (docs/ASISTAN-ISLEMLER.md § 1.3a): bir kart sormadan mı, tek onayla mı, iki onayla mı yapılır.
 * Kararı burası verir, saklı karttan ve tablodan; tarayıcının gönderdiği karta ve modelin söylediğine bakılmaz
 */

/**
 * Bu işlem sormadan yapılabilir mi: kararın TEK yeri. Yalnız sınıfı "hemen" olan iş; tabloda olmayan, "birKez", "ikiKez" ve
 * "hic" iş sorulur. Tablo yanlışlıkla genişlese de yüksek riskli ya da kartla geri alınamayan iş sorulur. `tablo` yalnız
 * testte verilir
 */
export function sormadanYapilirMi(tool: unknown, tablo: SormaTablosu = SORMA_SINIFI): boolean {
  if (typeof tool !== "string" || !isOpName(tool) || !Object.hasOwn(tablo, tool)) return false;
  return tablo[tool] === "hemen" && OP_META[tool].risk !== "yuksek" && OP_META[tool].undo === "kart";
}

/**
 * Bekleyen planın onaydaki sınıfı: tablo ile kart açılırken yazılan sınıfın çok soranı. `hemen` yalnız kart da öyle açıldıysa,
 * geri alınabiliyorsa ve asistanın önerisi değilse; sınıfı yazılmamış (eski) kart en az tek onay ister
 */
export function onaySinifi(row: Pick<OpRow, "tool" | "preview">): SormaSinifi {
  const card = ((row.preview ?? {}) as { card?: Partial<OpCard> }).card ?? {};
  // Saklı sınıf kart açılırken bilinen koşulu da taşır (kapanmış aya yazan adım); tablodan düşük olamaz
  const sakli = isSormaSinifi(card.sinif) ? card.sinif : "birKez";
  if (row.tool === PLAN_TOOL) return yuksekSinif(planSinifi(planStepsOf(card).map((st) => st.tool)), sakli);
  const sinif = yuksekSinif(tabloSinifi(row.tool), sakli);
  return sinif !== "hemen" || (card.undoable === true && card.oneri !== true && sormadanYapilirMi(row.tool)) ? sinif : "birKez";
}
