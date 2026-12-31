import "server-only";

// yönetici-kapsamı: kapali dosya: panel asistanı şubelerle sınırlı yöneticiye kapalı (K12)

import { standingToolRefusal } from "@/lib/assistant/kalici-izin";
import { OP_META } from "@/lib/assistant/op-contract";
import { isOpName } from "@/lib/assistant/op-specs";
import { SORMA_SINIFI, type SormaTablosu } from "@/lib/assistant/sorma-sinifi";
import { kaliciIzinBaglami } from "@/server/kalici-izin-baglami";

import type { OpRow } from "./store";

/*
 * Kalıcı iznin onay zincirindeki kapısı (docs/ASISTAN-ISLEMLER.md § 1.24): kart açılırken (plan.ts) ve onaylanırken
 * (confirm.ts) aynı liste yeniden sorulur. Koşucunun denetiminden ayrı ikinci kattır: koşucu yanılsa bile izin dışı bir
 * iş açılamaz ve onaylanamaz. Bağlam kapalıyken (olağan istek) hiçbir kartı etkilemez
 */

/**
 * Bu işlem sormadan yapılabilir mi: kararın TEK yeri. Yalnız sınıfı "hemen" olan iş; tabloda olmayan, "ikiKez" ve "hic" iş
 * sorulur. Tablo yanlışlıkla genişlese de yüksek riskli ya da kartla geri alınamayan iş sorulur. `tablo` yalnız testte verilir
 */
export function sormadanYapilirMi(tool: unknown, tablo: SormaTablosu = SORMA_SINIFI): boolean {
  if (typeof tool !== "string" || !isOpName(tool) || !Object.hasOwn(tablo, tool)) return false;
  return tablo[tool] === "hemen" && OP_META[tool].risk !== "yuksek" && OP_META[tool].undo === "kart";
}

/**
 * Kart kalıcı izinle açılabilir mi. İzinli kart yalnız koşucunun bağlamında, kendi izniyle ve listedeki işle açılır; bağlam
 * açıkken izinsiz (olağan) kart da açılamaz
 */
export function izinKartiAcilir(tool: string, standing: { id: number } | undefined): boolean {
  const izin = kaliciIzinBaglami();
  if (!izin && !standing) return true;
  return !!izin && izin.standingId === standing?.id && sormadanYapilirMi(tool) && standingToolRefusal(tool) === null;
}

/** Bağlam açıkken yalnız bu iznin, bu kişinin kartı ve listedeki iş onaylanır */
export function izinKartiOnaylanir(row: Pick<OpRow, "standingId" | "userId" | "tool">): boolean {
  const izin = kaliciIzinBaglami();
  return !izin || (row.standingId === izin.standingId && row.userId === izin.userId && sormadanYapilirMi(row.tool) && standingToolRefusal(row.tool) === null);
}
