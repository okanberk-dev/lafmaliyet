// yönetici-kapsamı: kapali dosya: panel asistanı ve sesli asistan şubelerle sınırlı yöneticiye kapalı (K12)
import { KartReddi } from "@/lib/assistant/ask";
import { onizlemeMetin } from "@/lib/assistant/onizleme-metin";
import { OP_META } from "@/lib/assistant/op-contract";
import type { OpCard } from "@/lib/assistant/ops";
import { type OpName, TEK_BASINA } from "@/lib/assistant/op-specs";
import { ALL_BRANCHES } from "@/lib/branches";
import type { Dil } from "@/lib/dil";

/*
 * Sesten gelen kart isteğinin ek denetimleri (docs/ASISTAN-SES.md › Sesle iş yapma). Ses kanalı hiçbir izni genişletmez, yalnız daraltır:
 *
 * - Maaş, ücret ve vardiya işinin kartı sesle açılmaz; kişiye bağlı tutar taşıyan başka kart da (maaşın nakit tahmini gibi).
 *   Tek kartta ve çok adımlı planın her adımında aynı denetim.
 * - Panelin şube görünümü sesle değişmez: görüşme tek şubeye bağlıdır, şube değişince açık kart ve birinci onay düşer.
 * - Deneme modunda kayıt yalnız deneme şubesine ya da işletme geneline yazılır; işletme geneli en az bir kez sorulur.
 *
 * Kanalı istemci söyler, kanıt değildir: bu denetim yetki değil, tutarın konuşmaya çıkmasını önleyen kilittir.
 */

export interface SesKanali {
  kanal?: "ses";
  /** Deneme modunun şubesi: başka şubenin kaydına kart açılmaz */
  yalnizSube?: string;
}

/** Önizlemeden önce: ücret işi ve görüşmenin bağlı olduğu şube görünümü */
export function sesIsDenetimi(name: OpName, ctx: SesKanali, dil: Dil): void {
  if (ctx.kanal === "ses" && TEK_BASINA.has(name)) throw new KartReddi(onizlemeMetin(dil).red.sesGorunum);
  if (ctx.kanal === "ses" && OP_META[name].moneyPersonal) throw new KartReddi(onizlemeMetin(dil).red.sesUcret);
}

/** Önizlemeden sonra: kişiye bağlı satır ve deneme şubesi */
export function sesKartDenetimi(card: Pick<OpCard, "lines" | "money">, subeler: readonly (string | null | undefined)[], ctx: SesKanali, dil: Dil): void {
  const { red } = onizlemeMetin(dil);
  if (ctx.kanal === "ses" && (card.lines.some((l) => l.personal) || card.money?.some((m) => m.personal))) throw new KartReddi(red.sesUcret);
  const { yalnizSube } = ctx;
  if (yalnizSube !== undefined && subeler.some((x) => x !== null && x !== undefined && x !== ALL_BRANCHES && x !== yalnizSube)) throw new KartReddi(red.denemeSubesi);
}

/** Deneme modunda işletme geneline yazan iş kendiliğinden yapılmaz */
export const denemedeOrtak = (branch: string | null, ctx: SesKanali): boolean => ctx.yalnizSube !== undefined && branch !== ctx.yalnizSube;
