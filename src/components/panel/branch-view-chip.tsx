import { yabanciParaKapsami } from "@/lib/branches";
import { showViewChip, type ViewArea, viewChipText } from "@/lib/branch-view";
import type { Dil } from "@/lib/dil";
import { getCurrentUser } from "@/server/auth/dal";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { currentBranchScope, currentBranchView, staffBranchLock } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";

import { BranchViewChipClient } from "./branch-view-chip-client";

/**
 * Ekranın şube görünümü çipi (şube ayrımı D; docs/SUBE.md › Şube ayrımı): alanın ekranında, tek şube seçiliyken
 * "Marina görünümü · Firma geneline geç" ya da "Firma geneli · Marina seçili · Yalnız Marina'yı göster". Düğme kişinin
 * Hesabım'daki tercihini o alan için değiştirir (`saveBranchView`), sayfa yeniden çizilir. Bütün ekranlar için bağlantı
 * Hesabım › Şube görünümü. "Tümü"de, tek şube açıkken, bütün şubeleri görmeyen rolde ve şubesine kilitli hesapta yok
 * (`showViewChip`). "Bu ekran firma geneli" notu (CompanyWideNotice) yalnız Vergi'nin sekmelerinde kalmıştı; Vergi bölümü
 * 27 Kasım 2026'da kaldırılınca not da kalktı.
 * Sunucu bileşeni: seçimi ve tercihi kendisi okur (sayfanın okuması başka kapsamla sarılı olsa da).
 */
export async function BranchViewChip({ area, className, dil = "tr" }: { area: ViewArea; className?: string; dil?: Dil }) {
  const [user, scope, branches, lock] = await Promise.all([getCurrentUser(), currentBranchScope(), listBranches(), staffBranchLock()]);
  // yönetici-kapsamı: kapali şube görünümü çipi kapsamlı yöneticide yok (seçimi kümedir; docs/SUBE.md)
  if (!user || kapsamliMi(user)) return null;
  const activeBranches = branches.filter((b) => b.active).length;
  if (!showViewChip({ scope, activeBranches, role: user.role, locked: lock !== null || user.role === "manager", yabanci: yabanciParaKapsami(scope, branches) })) return null;
  const branch = branches.find((b) => b.id === scope);
  if (!branch) return null;
  const mode = await currentBranchView(area);
  return <BranchViewChipClient area={area} mode={mode} text={viewChipText(area, mode, branch.name, dil)} className={className} dil={dil} />;
}
