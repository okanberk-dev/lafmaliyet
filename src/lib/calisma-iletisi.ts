import { calismaIletisiMetin } from "./calisma-iletisi-metin";
import type { Dil } from "./dil";
import { hataIngilizcesi } from "./dil/hata";

/*
 * Günlük işin (job_runs.message) ve Paraşüt eşitlemesinin (parasut_sync_runs.message) iletisi zilde ve e-postada
 * (docs/DIL.md › Saklanan metin). Kayda Türkçe yazılır ve değişmez. İngilizcede bilinen ileti kataloğundan, eylem iletisi
 * hata kayıt defterinden bulunur; serbest metin (adım adları, servisin yanıtı) Türkçe kalmasın diye yerine panelin yolu yazılır.
 */

const BILINEN = new Map(Object.entries(calismaIletisiMetin.tr.bilinen).map(([k, v]) => [v, k as keyof typeof calismaIletisiMetin.tr.bilinen]));

/** İletinin okuyanın dilindeki hâli; İngilizcesi bilinmeyen ileti null (Ayarlar › Günlük işler onu Türkçe olarak işaretleyip gösterir) */
export function bilinenCalismaIletisi(ileti: string, dil: Dil): string | null {
  if (dil === "tr") return ileti;
  const k = BILINEN.get(ileti);
  return k ? calismaIletisiMetin(dil).bilinen[k] : hataIngilizcesi(ileti);
}

export const calismaIletisi = (ileti: string, dil: Dil): string => bilinenCalismaIletisi(ileti, dil) ?? calismaIletisiMetin(dil).panelde;
