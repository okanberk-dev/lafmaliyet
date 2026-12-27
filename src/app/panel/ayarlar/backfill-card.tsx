import { ArrowRightLeft } from "lucide-react";

import { CardContent } from "@/components/ui/card";
import { onizlemeMetni } from "@/lib/branch-backfill-dil";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { previewBackfill } from "@/server/branch-backfill";

import { acilisOncesiKartMetin } from "./acilis-oncesi-metin";
import { BackfillPanel } from "./backfill-client";
import { SectionCard } from "./section-card";

/**
 * Ayarlar › Açılış öncesi kayıtlar (şube ayrımı 1, 2 Aralık 2026; docs/SUBE.md › Açılış öncesi kayıtlar): birden çok
 * şube varken, sonradan açılan şubenin açılış gününden önceki şubesiz (işletme geneli) kayıtları ilk şubeye toplu atama.
 * Önizleme kayıt kayıt, her satırda işaret kutusu; uygula tek işlem, Geri al toplu kimlikle. Sayfa yöneticiye açıktır.
 */
export async function BackfillCard({ dil = "tr" }: { dil?: Dil }) {
  const m = acilisOncesiKartMetin(dil);
  const preview = onizlemeMetni(await previewBackfill(), dil);
  const summary = preview.ok
    ? preview.items.length
      ? m.bekliyor(preview.items.length, preview.target.name, bicim(dil).tarih(preview.cutoff))
      : m.yok
    : preview.reason;
  return (
    <SectionCard
      id="acilis-oncesi"
      icon={<ArrowRightLeft />}
      title={m.baslik}
      summary={summary}
      summaryTone={preview.ok && preview.items.length ? "warn" : undefined}
      description={m.aciklama}
    >
      <CardContent>
        <BackfillPanel initial={preview} />
      </CardContent>
    </SectionCard>
  );
}
