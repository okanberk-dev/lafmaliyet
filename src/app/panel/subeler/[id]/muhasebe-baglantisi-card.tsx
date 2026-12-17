import { PlugZap } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import type { BranchRow } from "@/lib/branches";
import { subeParaBirimi } from "@/lib/para";
import { ulkeOf } from "@/lib/sube-tipi";

/** Kartın başlığı (testler ve belge bu adla arar) */
export const MUHASEBE_BAGLANTISI_BASLIGI = "Fatura ve muhasebe bağlantısı";

/**
 * Şube ayarları › Fatura ve muhasebe bağlantısı (KP-51 b, PN04; sahibin kararı S-07): Paraşüt kartının açılmadığı şubede
 * (`ayarKartiTipteAcik("parasut")`: ülkesi TR olmayan şube; Paraşüt Türkiye'nin muhasebe yazılımıdır) aynı yerde düz bilgi
 * kartı. Bağlantı yok ve zorunlu değil; ülkenin adı ve para birimi şubenin profilinden (sabit yazılmaz). Eylem, uyarı ya
 * da ayar yok: Türkiye şubesinde kart hiç çizilmez, sayfa bugünkü gibi
 */
export function MuhasebeBaglantisiCard({ branch }: { branch: Pick<BranchRow, "country" | "currency"> }) {
  const ulke = ulkeOf(branch.country).ad.tr;
  const birim = subeParaBirimi(branch);
  return (
    <Card id="muhasebe-baglantisi" className="scroll-mt-20">
      <CardHeader icon={<PlugZap />} title={MUHASEBE_BAGLANTISI_BASLIGI} description="Faturaların ve muhasebe kayıtlarının bir muhasebe yazılımına aktarılması." />
      <div className="space-y-2 px-5 pb-5">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <Badge tone="gray" dot>
            Bağlı değil
          </Badge>
          <span className="text-ink-soft">İsteğe bağlı.</span>
        </p>
        <p className="text-[13px] leading-5 text-pretty text-ink-mute">
          Paraşüt Türkiye&apos;deki şubeler içindir; {ulke} şubesinde ({birim}) kurulmaz ve {ulke} için hazır bir bağlantı henüz yok. Bağlantı
          zorunlu değil: şubenin satışları ve giderleri panelde kendi para biriminde tutulur. Vergi idaresine satış bildirimi bu
          bağlantıdan ayrıdır.
        </p>
      </div>
    </Card>
  );
}
