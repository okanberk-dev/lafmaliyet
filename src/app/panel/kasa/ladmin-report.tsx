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
import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { kasaGunMetin } from "./gun-metin";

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
  const dil = useDil();
  const m = useMetin(kasaGunMetin);
  const wasteBlock = <WasteBlock waste={waste} />;
  if (!report) {
    return (
      <Card aria-label={m.ladminReport.paneldeYazilanRapor}>
        <CardHeader icon={<NotebookPen />} title={m.ladminReport.paneldeYazilanRapor} description={m.ladminReport.kasaRaporu} actions={<Badge tone="gray">{m.ladminReport.raporYok}</Badge>} />
        <CardContent className="space-y-4">
          <p className="text-sm text-ink-mute">{m.ladminReport.buGunIcinPanelde}</p>
          {wasteBlock}
        </CardContent>
      </Card>
    );
  }
  const kind = diffKind(report.cashDiff);
  const okc = ladminOkc(report, dil);
  const outLines = ladminOuts(outs, dil);
  return (
    <Card aria-label={m.ladminReport.paneldeYazilanRapor}>
      <CardHeader
        icon={<NotebookPen />}
        title={m.ladminReport.paneldeYazilanRapor}
        description={m.ladminReport.kasaRaporu2(reportNo(report.date), ladminHeadline(report, dil))}
        actions={
          <Badge tone={kind === "even" ? "green" : "amber"} dot>
            {diffText(report.cashDiff, ANA_PARA_BICIMI, dil)}
          </Badge>
        }
      />
      <CardContent className="space-y-4">
        <FactGrid facts={ladminFacts(report, dil)} label={m.ladminReport.paneldeYazilanRaporOzeti} />
        <div className="grid gap-5 sm:grid-cols-2">
          <LineList title={m.ladminReport.odemelerZRaporu} lines={ladminPayments(report, dil)} />
          <LineList title={m.ladminReport.nakitKasa} lines={ladminCash(report, prev, next, dil)} />
          <LineList title={m.ladminReport.kart} lines={ladminCard(report, dil)} />
          <LineList title={m.ladminReport.yazarkasaZ} lines={okc} />
          <LineList title={m.ladminReport.kasadanCikanlar} lines={outLines} />
          {wasteBlock}
          {report.note ? (
            <section aria-label={m.ladminReport.not}>
              <h3 className={H3}>{m.ladminReport.not}</h3>
              <p className="pt-1.5 text-sm break-words whitespace-pre-line text-ink">{report.note}</p>
            </section>
          ) : null}
        </div>
        <MutedLines lines={ladminMeta(report, { photos, revisions }, dil)} />
      </CardContent>
    </Card>
  );
}

/** Panelde girilen zayi ve ikram (Zayi / ikram sayfası); ikisi de boşsa "girilmedi" */
function WasteBlock({ waste }: { waste: { ikram: string | null; zayi: string | null } | null }) {
  const m = useMetin(kasaGunMetin);
  if (!waste) return null;
  return (
    <section aria-label={m.ladminReport.zayiVeIkram}>
      <h3 className={H3}>{m.ladminReport.zayiIkramPaneldeGirilen}</h3>
      {waste.ikram || waste.zayi ? (
        <div className="space-y-1 pt-1.5 text-sm break-words">
          {waste.ikram ? (
            <p>
              <span className="font-medium text-ink">{m.ladminReport.ikram}</span> <span className="text-ink-soft">{waste.ikram}</span>
            </p>
          ) : null}
          {waste.zayi ? (
            <p>
              <span className="font-medium text-ink">{m.ladminReport.zayi}</span> <span className="text-ink-soft">{waste.zayi}</span>
            </p>
          ) : null}
        </div>
      ) : (
        <p className="pt-1.5 text-sm text-ink-mute">{m.ladminReport.buGunZayiYa}</p>
      )}
    </section>
  );
}
