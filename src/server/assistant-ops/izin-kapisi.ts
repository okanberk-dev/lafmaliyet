import "server-only";

// yönetici-kapsamı: kapali dosya: panel asistanı şubelerle sınırlı yöneticiye kapalı (K12)

import { standingToolRefusal } from "@/lib/assistant/kalici-izin";
import { OP_META } from "@/lib/assistant/op-contract";
import { isOpName, PLAN_TOOL } from "@/lib/assistant/op-specs";
import { planStepsOf, type OpCard } from "@/lib/assistant/ops";
import { isSormaSinifi, planSinifi, SORMA_SINIFI, tabloSinifi, yuksekSinif, type SormaSinifi, type SormaTablosu } from "@/lib/assistant/sorma-sinifi";
import { kaliciIzinBaglami } from "@/server/kalici-izin-baglami";

import type { OpRow } from "./store";

/*
 * Onay zincirinin sorma kapısı (docs/ASISTAN-ISLEMLER.md § 1.3a): bir kart sormadan mı, tek onayla mı, iki onayla mı yapılır.
 * Kararı burası verir, saklı karttan ve tablodan; tarayıcının gönderdiği karta ve modelin söylediğine bakılmaz.
 *
 * Kalıcı iznin kapısı da burada (§ 1.24): kart açılırken (plan.ts) ve onaylanırken (confirm.ts) aynı liste yeniden sorulur.
 * Koşucunun denetiminden ayrı ikinci kattır: koşucu yanılsa bile izin dışı bir iş açılamaz ve onaylanamaz. Bağlam kapalıyken
 * (olağan istek) hiçbir kartı etkilemez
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
 * Bu iş kalıcı izinle (sabah, sözsüz ve dokunuşsuz) yapılabilir mi: kararın TEK yeri. Sohbetin sorusundan ayrıdır: izni asıl
 * yönetici Ayarlar'da iş iş, sınırıyla önceden vermiştir; sohbette iki kez sorulan vardiya kopyası bu yüzden izne açık olabilir
 * ve sohbette yine iki kez sorulur. Liste STANDING_TOOLS; yüksek riskli, kartla geri alınmayan ve asistanın hiç yapamadığı
 * ("hic") ya da sınıfı yazılmamış iş listede kalsa da geçmez. `tablo` yalnız testte verilir
 */
export function kaliciIzinleYapilirMi(tool: unknown, tablo: SormaTablosu = SORMA_SINIFI): boolean {
  if (typeof tool !== "string" || !isOpName(tool) || !Object.hasOwn(tablo, tool)) return false;
  return standingToolRefusal(tool) === null && tabloSinifi(tool, tablo) !== "hic";
}

/**
 * Kart kalıcı izinle açılabilir mi. İzinli kart yalnız koşucunun bağlamında, kendi izniyle ve listedeki işle açılır; bağlam
 * açıkken izinsiz (olağan) kart da açılamaz
 */
export function izinKartiAcilir(tool: string, standing: { id: number } | undefined): boolean {
  const izin = kaliciIzinBaglami();
  if (!izin && !standing) return true;
  return !!izin && izin.standingId === standing?.id && kaliciIzinleYapilirMi(tool);
}

/** Bağlam açıkken yalnız bu iznin, bu kişinin kartı ve listedeki iş onaylanır */
export function izinKartiOnaylanir(row: Pick<OpRow, "standingId" | "userId" | "tool">): boolean {
  const izin = kaliciIzinBaglami();
  return !izin || (row.standingId === izin.standingId && row.userId === izin.userId && kaliciIzinleYapilirMi(row.tool));
}

/**
 * Bekleyen planın onaydaki sınıfı: tablo ile kart açılırken yazılan sınıfın çok soranı. `hemen` yalnız kart da öyle açıldıysa,
 * geri alınabiliyorsa, asistanın önerisi ve kalıcı iznin kartı değilse; sınıfı yazılmamış (eski) kart en az tek onay ister.
 * Kalıcı iznin bekleyen kartı sınırı aşmış ya da karar isteyen iştir: her zaman kişiye sorulur
 */
export function onaySinifi(row: Pick<OpRow, "tool" | "preview"> & Partial<Pick<OpRow, "standingId">>): SormaSinifi {
  const card = ((row.preview ?? {}) as { card?: Partial<OpCard> }).card ?? {};
  // Saklı sınıf kart açılırken bilinen koşulu da taşır (kapanmış aya yazan adım); tablodan düşük olamaz
  const sakli = isSormaSinifi(card.sinif) ? card.sinif : "birKez";
  if (row.tool === PLAN_TOOL) return yuksekSinif(planSinifi(planStepsOf(card).map((st) => st.tool)), sakli);
  const sinif = yuksekSinif(tabloSinifi(row.tool), sakli);
  return sinif !== "hemen" || (card.undoable === true && card.oneri !== true && !row.standingId && sormadanYapilirMi(row.tool)) ? sinif : "birKez";
}
