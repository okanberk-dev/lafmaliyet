import "server-only";

import { ALL_BRANCHES, type BranchScope } from "@/lib/branches";
import type { ParaBicimi } from "@/lib/format";
import { ANA_PARA_BICIMI, kapsamParaBirimiKodu, kapsamParasi, type ParaDurumu } from "@/lib/para";

import { currentBranches, currentBranchScope } from "./branch-scope";

export { ANA_PARA_BICIMI, kapsamParasi, subeParasi } from "@/lib/para";

/**
 * Seçili şubenin para biçimi, sunucu bileşenleri ve eylemler için (P5; docs/PARA-BICIMI.md): "Tümü"de ana para birimi
 * (Türk lirası), tek şubede şubenin para birimi (`branches.currency`). `kapsam` verilirse o okunur: alanın firma kipi
 * (`areaScope`, "Tümü" döner) ana para birimini verir; yabancı para birimli şubede firma kipi yoktur.
 *
 * Fazladan veritabanı okuması yok: kapsam isteğin seçiminden (`currentBranchScope`), kütük isteğin çerez kabındaki bellekten
 * (`currentBranches`; seçimin kendisi de aynı bellekten okur). "Tümü"de kütüğe hiç bakılmaz. İstek dışında (betik, test)
 * kapsam "Tümü"dür
 */
export async function seciliPara(kapsam?: BranchScope): Promise<ParaBicimi> {
  const scope = kapsam ?? (await currentBranchScope());
  if (scope === ALL_BRANCHES) return ANA_PARA_BICIMI;
  return kapsamParasi(scope, await currentBranches());
}

/**
 * Panelin kabuğunun istemci sağlayıcısına verdiği değer (src/app/panel/layout.tsx → ParaKapsami). Reddedilmez: okuma
 * hatasında `birim: null` (bilinmiyor; istemcide tutar "—", Türk lirası varsayılmaz)
 */
export async function seciliParaDurumu(): Promise<ParaDurumu> {
  try {
    const scope = await currentBranchScope();
    if (scope === ALL_BRANCHES) return { birim: kapsamParaBirimiKodu(scope, []) };
    return { birim: kapsamParaBirimiKodu(scope, await currentBranches()) };
  } catch (e) {
    console.error("[para] seçili şubenin para birimi okunamadı; tutarlar gösterilmiyor", e);
    return { birim: null };
  }
}
