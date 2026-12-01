import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";

import { MATCH_INFO_LABEL, matchInfo } from "./match-info";

/**
 * Eşleştirme açıklamasının gövdesi (ⓘ balonunun içi): başlık ve kısa cümleler. Balon bir <span> içine çizilir:
 * bloklar `block` sınıflı span'larla kurulur
 */
export function MatchInfoBody({ site }: { site: boolean }) {
  const info = matchInfo({ site });
  return (
    <span className="block space-y-1.5">
      <span className="block font-semibold">{info.title}</span>
      {info.paragraphs.map((p) => (
        <span key={p} className="block">
          {p}
        </span>
      ))}
    </span>
  );
}

/**
 * "i" düğmesi: farede üzerine gelince, klavyede odaklanınca, dokunmatikte dokununca eşleştirmenin ne işe yaradığı açılır
 * (panelin InfoTip'i: Esc, dışarı dokunma ve kaydırma kapatır; pencerenin içindeyse pencerede çizilir)
 */
export function MatchInfoTip({ site, className }: { site: boolean; className?: string }) {
  return <InfoTip wide label={MATCH_INFO_LABEL} text={<MatchInfoBody site={site} />} className={cn("align-middle", className)} />;
}
