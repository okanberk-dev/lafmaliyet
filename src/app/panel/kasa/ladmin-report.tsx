import { NotebookPen } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  ladminCard,
  ladminCash,
  ladminFacts,
  ladminHeadline,
  ladminMeta,
  ladminOkc,
  ladminOuts,
  ladminPayments,
  type LadminCashOut,
  type LadminReport,
} from "@/lib/cash-ladmin";
import { diffKind, diffText, reportNo, type CashRevisionRow } from "@/lib/cash-report";
import { ANA_PARA_BICIMI } from "@/lib/para";

import { FactGrid, H3, LineList, MutedLines } from "./day-parts";

/**
 * Yöneticinin gün görünümündeki "Panelde yazılan rapor" bölümü (docs/KASA-RAPORU.md): panelde yazılan kasa raporunun
 * ayrıntısı, eski kasa kaydı bölümüyle aynı düzende: karolar (Z, fiş, ödenmez, indirim, kasa farkı, devreden), ödemeler ve
 * payları, nakit kasanın hesabı (devir zinciriyle), kart kanıtı (banka POS, yazarkasa), yazarkasanın Z'si, kasadan
 * çıkanlar, not ve künye (gönderen, sayan, sürüm, fotoğraf, e-posta). Sunucu bileşenidir ve föyü bilmez: yalnız raporu
 * okur (yönetici dalında çizilir).
 */
export function LadminReportCard({
  report,
  outs,
  photos,
  revisions,
  prev,
  next,
  waste = null,
}: {
  report: LadminReport | null;
  outs: readonly LadminCashOut[];
  photos: number;
  revisions: CashRevisionRow[];
  /** Önceki raporun ertesi güne devri (açılışın denetimi) */
  prev: { date: string; amount: number } | null;
  /** Sonraki raporun açılışı (devrin denetimi) */
  next: { date: string; openingCash: number } | null;
  /** Günün panelde girilen zayi ve ikramı (ModPOS'un ödenmez / ikram dökümünün karşılığı) */
  waste?: { ikram: string | null; zayi: string | null } | null;
}) {
  const wasteBlock = <WasteBlock waste={waste} />;
  if (!report) {
    return (
      <Card aria-label="Panelde yazılan rapor">
        <CardHeader icon={<NotebookPen />} title="Panelde yazılan rapor" description="Kasa raporu" actions={<Badge tone="gray">Rapor yok</Badge>} />
        <CardContent className="space-y-4">
          <p className="text-sm text-ink-mute">Bu gün için panelde kasa raporu girilmedi.</p>
          {wasteBlock}
        </CardContent>
      </Card>
    );
  }
  const kind = diffKind(report.cashDiff);
  const okc = ladminOkc(report);
  const outLines = ladminOuts(outs);
  return (
    <Card aria-label="Panelde yazılan rapor">
      <CardHeader
        icon={<NotebookPen />}
        title="Panelde yazılan rapor"
        description={`Kasa raporu ${reportNo(report.date)} · ${ladminHeadline(report)}`}
        actions={
          <Badge tone={kind === "even" ? "green" : "amber"} dot>
            {diffText(report.cashDiff, ANA_PARA_BICIMI)}
          </Badge>
        }
      />
      <CardContent className="space-y-4">
        <FactGrid facts={ladminFacts(report)} label="Panelde yazılan rapor özeti" />
        <div className="grid gap-5 sm:grid-cols-2">
          <LineList title="Ödemeler (Z raporu)" lines={ladminPayments(report)} />
          <LineList title="Nakit kasa" lines={ladminCash(report, prev, next)} />
          <LineList title="Kart" lines={ladminCard(report)} />
          <LineList title="Yazarkasa Z" lines={okc} />
          <LineList title="Kasadan çıkanlar" lines={outLines} />
          {wasteBlock}
          {report.note ? (
            <section aria-label="Not">
              <h3 className={H3}>Not</h3>
              <p className="pt-1.5 text-sm break-words whitespace-pre-line text-ink">{report.note}</p>
            </section>
          ) : null}
        </div>
        <MutedLines lines={ladminMeta(report, { photos, revisions })} />
      </CardContent>
    </Card>
  );
}

/** Panelde girilen zayi ve ikram (Zayi / ikram sayfası); ikisi de boşsa "girilmedi" */
function WasteBlock({ waste }: { waste: { ikram: string | null; zayi: string | null } | null }) {
  if (!waste) return null;
  return (
    <section aria-label="Zayi ve ikram">
      <h3 className={H3}>Zayi / ikram (panelde girilen)</h3>
      {waste.ikram || waste.zayi ? (
        <div className="space-y-1 pt-1.5 text-sm break-words">
          {waste.ikram ? (
            <p>
              <span className="font-medium text-ink">İkram:</span> <span className="text-ink-soft">{waste.ikram}</span>
            </p>
          ) : null}
          {waste.zayi ? (
            <p>
              <span className="font-medium text-ink">Zayi:</span> <span className="text-ink-soft">{waste.zayi}</span>
            </p>
          ) : null}
        </div>
      ) : (
        <p className="pt-1.5 text-sm text-ink-mute">Bu gün zayi ya da ikram girilmedi.</p>
      )}
    </section>
  );
}
