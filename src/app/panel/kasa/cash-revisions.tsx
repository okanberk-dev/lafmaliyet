import { Badge } from "@/components/ui/badge";
import { yazarDilinde } from "@/lib/asilpos/otomatik-not";
import { changeLine, historyOf, stampTR, type CashReportFields, type CashRevisionRow } from "@/lib/cash-report";
import { genitive } from "@/lib/recipe-change";
import { cn } from "@/lib/utils";

import { useKasaParasi } from "./kasa-parasi";
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kasaGunMetin } from "./gun-metin";

/**
 * Raporun düzeltme geçmişi ("Değişiklikler"), en yeni önce: her gönderimde kim, ne zaman, hangi alan neyden neye.
 * İş günü kapandıktan sonra (ertesi gün 05:00'ten sonra) kasa alanı değişen düzeltme "Ertesi gün" rozetiyle. Not gibi
 * metin alanlarının içeriği yazılmaz ("Not değişti"). Önceki sürüm yoksa (hiç düzeltilmemiş ya da bu özellikten önceki
 * rapor) görünmez. Personelin onaylanan düzeltme önerisi "23 Ekim 10:05 · Ayşe · Mehmet'in önerisi" diye görünür
 * (`proposedBy`: sürüme göre önerenler). Saf bileşen: personelin kayıtlı raporunda ve yöneticinin gün ayrıntısında aynı.
 */
export function CashRevisions({
  report,
  revisions,
  proposedBy,
  className,
  birim,
}: {
  report: CashReportFields & { revision: number; cashDiff: number; countedByName: string | null; submittedByName: string; createdAt: string; updatedAt: string };
  revisions: CashRevisionRow[];
  /** Onaylanan düzeltme önerilerinin önerenleri, sürüme göre */
  proposedBy?: Record<number, string>;
  className?: string;
  /** Tutarların para birimi (Onaylar'ın kartı isteğin şubesininkini verir; Kasa raporu sayfasında sayfanınki) */
  birim?: string | null;
}) {
  const dil = useDil();
  const m = useMetin(kasaGunMetin);
  const para = useKasaParasi(birim);
  if (report.revision <= 1 || !revisions.length) return null;
  const h = historyOf(report, revisions, para, proposedBy ? new Map(Object.entries(proposedBy).map(([k, v]) => [Number(k), v])) : undefined, dil);
  if (!h.entries.length) return null;
  return (
    <section aria-label={m.cashRevisions.degisiklikler} className={className}>
      <h3 className="border-b border-line pb-1 text-[13px] font-semibold text-ink-soft">{m.cashRevisions.degisiklikler}</h3>
      <ol className="divide-y divide-line">
        {h.entries.map((e) => (
          <li key={e.revision} className="py-2">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span className="font-medium text-ink tabular">
                {stampTR(e.at, dil)} · {yazarDilinde(e.by, dil)}
                {e.proposedBy ? m.cashRevisions.onerisi(genitive(e.proposedBy, dil)) : ""}
              </span>
              {e.late ? <Badge tone="amber">{m.cashRevisions.ertesiGun}</Badge> : null}
            </p>
            <ul className="mt-0.5 space-y-0.5 text-[13px] leading-5 text-ink-soft">
              {e.changes.length ? (
                e.changes.map((c) => (
                  <li key={c.key} className={cn("break-words", e.late && c.sensitive && "font-medium text-warn")}>
                    {changeLine(c, undefined, dil)}
                  </li>
                ))
              ) : (
                <li className="text-ink-mute">{m.cashRevisions.degisiklikYokYenidenGonderildi}</li>
              )}
            </ul>
          </li>
        ))}
        <li className="py-2 text-[13px] text-ink-mute tabular">
          {m.cashRevisions.ilkGonderim(stampTR(h.first.at, dil), h.first.by ? ` · ${yazarDilinde(h.first.by, dil)}` : "")}
        </li>
      </ol>
    </section>
  );
}
