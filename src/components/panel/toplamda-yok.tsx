import { toplamdaYokSubeler } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { requireUser } from "@/server/auth/dal";
import { branchScope, gorunurKutuk } from "@/server/branch-scope";

import { ToplamdaYokSatiri } from "./toplamda-yok-satiri";

/**
 * "Tümü"nün başlığının altında tek satır: toplamın dışında kalan şubeler ("Toplamda yok: Nairobi (Kenya şilini)";
 * docs/PARA-BICIMI.md). "Tümü" yalnız ana para birimini topladığından yabancı para birimli açık şube toplamda yoktur; adı o
 * şubeyi seçerek aynı ekranı, orada kapalıysa Genel bakış'ı açar (`?sube=`). Tek şube seçiliyken, böyle bir şube yokken ve yönetici olmayanda hiçbir şey
 * çizilmez. Kişinin görmediği şubenin adı yazılmaz (`gorunurKutuk`)
 */
export async function ToplamdaYok({ path, dil = "tr" }: { path: string; dil?: Dil }) {
  const user = await requireUser("sube");
  // yönetici-kapsamı: sube satır yalnız kişinin gördüğü şubeleri adıyla yazar
  if (user.role !== "admin") return null;
  const view = await branchScope();
  const disarida = toplamdaYokSubeler(view.scope, await gorunurKutuk(view.branches));
  return <ToplamdaYokSatiri path={path} dil={dil} subeler={disarida} />;
}
