import { readSiteHours } from "@/server/site-hours";

import { BranchHoursCard } from "./hours-card";

/**
 * Açılış saatleri kartının okuması (sunucu): siteden, sayfanın geri kalanını beklemeden (kendi Suspense'inde; site
 * yavaşsa ya da yanıt vermezse yalnız bu kart gecikir). Site bağlantısı kurulu değilse kart yok
 */
export async function BranchHoursSection({ branchId, branchName }: { branchId: string; branchName: string }) {
  const read = await readSiteHours();
  if (read.status === "off") return null;
  if (read.status === "error") return <BranchHoursCard branchId={branchId} branchName={branchName} hours={null} error={read.message} />;
  const hours = read.branches.find((b) => b.branch === branchId) ?? null;
  return <BranchHoursCard branchId={branchId} branchName={branchName} hours={hours} error={hours ? null : "Site bu şubeyi saat listesinde göstermiyor."} />;
}
