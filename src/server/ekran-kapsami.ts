import "server-only";

import { screenBranch } from "@/lib/assistant/page-context";

import { branchScope, type BranchScopeState } from "./branch-scope";

/**
 * Açık ekranın şube kapsamı: tarayıcının gönderdiği şube (kabuğun çizdiği seçim; tanınır, etkin ve çerezdekinden
 * farklıysa), değilse çerezdeki seçim. Çerez sekmeler arasında ortaktır: başka sekmede seçici değişse de bu sekmenin
 * ekranı neyse o okunur. Yetki vermez (müdürün kilidi `branchScope`'ta geçerli kalır).
 *
 * Panel asistanının araçları ve sohbetteki fişin veri bloğu (src/server/ai/assistant/service.ts) ile asistanın fiş
 * yüklemesinin okuması (src/server/photo-read/read.ts) aynı kuralı buradan alır: fiş çipi, veri bloğu ve kart aynı şubenin
 * parasında (docs/ASISTAN-ISLEMLER.md › Fiş fotoğrafı)
 */
export async function ekranKapsami(sube: string | null | undefined): Promise<BranchScopeState> {
  const cookie = await branchScope();
  const shown = screenBranch(sube, cookie.branches);
  return shown !== null && shown !== cookie.scope ? branchScope(shown) : cookie;
}
