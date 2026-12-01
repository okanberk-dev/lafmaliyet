import { ArrowRightLeft } from "lucide-react";

import { CardContent } from "@/components/ui/card";
import { dateTR } from "@/lib/format";
import { previewBackfill } from "@/server/branch-backfill";

import { BackfillPanel } from "./backfill-client";
import { SectionCard } from "./section-card";

/**
 * Ayarlar › Açılış öncesi kayıtlar (şube ayrımı 1, 2 Aralık 2026; docs/SUBE.md › Açılış öncesi kayıtlar): birden çok
 * şube varken, sonradan açılan şubenin açılış gününden önceki şubesiz (işletme geneli) kayıtları ilk şubeye toplu atama.
 * Önizleme kayıt kayıt, her satırda işaret kutusu; uygula tek işlem, Geri al toplu kimlikle. Sayfa yöneticiye açıktır.
 */
export async function BackfillCard() {
  const preview = await previewBackfill();
  const summary = preview.ok
    ? preview.items.length
      ? `${preview.items.length} şubesiz kayıt ${preview.target.name} için bekliyor (${dateTR(preview.cutoff)} öncesi)`
      : "Açılıştan önceki şubesiz kayıt yok"
    : preview.reason;
  return (
    <SectionCard
      id="acilis-oncesi"
      icon={<ArrowRightLeft />}
      title="Açılış öncesi kayıtlar"
      summary={summary}
      summaryTone={preview.ok && preview.items.length ? "warn" : undefined}
      description="İkinci şube açılmadan önce girilen ve şubesi boş kalmış (işletme geneli) giderleri, sabit giderleri, yatırımları ve ödemeleri ilk açılan şubeye toplu atayın. Her kaydı görürsünüz; ortak kalacakları işaretten çıkarın. Tümü'nün rakamı değişmez, işlem geçmişine her kayıt yazılır ve Geri al vardır."
    >
      <CardContent>
        <BackfillPanel initial={preview} />
      </CardContent>
    </SectionCard>
  );
}
