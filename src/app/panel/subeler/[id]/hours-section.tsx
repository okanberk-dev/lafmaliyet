import { cozHata } from "@/lib/dil/hata";
import { siteSaatMetin } from "@/lib/site-saat-metin";
import { istekDili } from "@/server/dil";
import { readSiteHours } from "@/server/site-hours";

import { BranchHoursCard } from "./hours-card";

/**
 * Açılış saatleri kartının okuması (sunucu): siteden, sayfanın geri kalanını beklemeden (kendi Suspense'inde; site
 * yavaşsa ya da yanıt vermezse yalnız bu kart gecikir). Site bağlantısı kurulu değilse kart yok
 */
export async function BranchHoursSection({ branchId, branchName }: { branchId: string; branchName: string }) {
  const [dil, read] = await Promise.all([istekDili(), readSiteHours()]);
  if (read.status === "off") return null;
  if (read.status === "error") return <BranchHoursCard branchId={branchId} branchName={branchName} hours={null} error={cozHata(read.message, dil)} />;
  const hours = read.branches.find((b) => b.branch === branchId) ?? null;
  return <BranchHoursCard branchId={branchId} branchName={branchName} hours={hours} error={hours ? null : siteSaatMetin(dil).kart.listedeYok} />;
}
