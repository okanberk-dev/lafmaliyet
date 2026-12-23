import { Store } from "lucide-react";
import Link from "next/link";

import { MoneySparkline } from "@/components/panel/arc-charts";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { GrowthPill } from "@/components/ui/misc";
import { diffMatters, paymentShares, type BranchDayRow, type BranchDaySummary, type Payments } from "@/lib/branch-day";
import { bugunMetin } from "@/lib/bugun-metin";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { tarihEN } from "@/lib/dil/tarih";
import type { ParaBicimi } from "@/lib/format";
import { longDateTR } from "@/lib/reminders";
import { cn } from "@/lib/utils";

/** Ödeme türünün rengi; renk tek başına anlam taşımaz, her dilimin yanında adı ve tutarı yazar */
const PAYMENT_COLOR: Record<keyof Payments, string> = {
  card: "bg-info",
  cash: "bg-brass-500",
  mealCard: "bg-bordo-600",
  online: "bg-ink-soft",
  other: "bg-ink-quiet",
};

const signedPct = (g: number, dil: Dil) => `${g >= 0.0005 ? "+" : ""}${ortakBicim(dil).pct(g, Math.abs(g) >= 1 ? 0 : 1)}`;

/** "Perşembe" → "geçen perşembe" ("last Thursday") */
const lastWeekLabel = (day: string, dil: Dil) => bugunMetin(dil).gecen(dil === "en" ? tarihEN.uzunGun(day).split(" ")[0] : (longDateTR(day, dil).split(" ")[2]?.toLocaleLowerCase("tr-TR") ?? "hafta"));

function Change({ value, day, before, para, dil = "tr" }: { value: number | null; day: string; before: number | null; para: ParaBicimi; dil?: Dil }) {
  const m = bugunMetin(dil);
  if (value === null) return null;
  return (
    <span title={`${lastWeekLabel(day, dil)}: ${para.tl(before)}`} className="inline-flex">
      <GrowthPill value={value}>
        {signedPct(value, dil)}
        <span className="sr-only"> {m.gununeGore(lastWeekLabel(day, dil))}</span>
      </GrowthPill>
    </span>
  );
}

function BranchLine({ row, day, para, dil = "tr" }: { row: BranchDayRow; day: string; para: ParaBicimi; dil?: Dil }) {
  const m = bugunMetin(dil);
  const href = `/panel/kasa?gun=${day}&sube=${encodeURIComponent(row.id)}`;
  if (row.revenue === null) {
    return (
      <li>
        <Link href={href} className="flex items-center justify-between gap-3 px-2 py-2.5 hover:bg-surface">
          <span className="min-w-0 truncate text-sm font-medium text-ink">{row.name}</span>
          <Badge tone="amber" dot>
            {m.gunSonuYok}
          </Badge>
        </Link>
      </li>
    );
  }
  const facts = [
    row.receipts !== null ? m.fis(row.receipts) : null,
    row.avgReceipt !== null ? m.ortalama(para.tl(row.avgReceipt)) : null,
    row.source === "asilpos" ? m.asilposGunSonu2 : row.source === "modpos" ? m.eskiKasaKaydindan : null,
  ].filter(Boolean);
  return (
    <li>
      <Link href={href} className="flex flex-col gap-1 px-2 py-2.5 hover:bg-surface">
        <span className="flex items-center justify-between gap-3">
          <span className="min-w-0 truncate text-sm font-medium text-ink">{row.name}</span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="text-sm font-semibold tabular text-ink">{para.tl(row.revenue)}</span>
            <Change value={row.change} day={day} before={row.lastWeek} para={para} dil={dil} />
          </span>
        </span>
        <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-ink-mute">
          <span>{facts.join(" · ")}</span>
          {diffMatters(row.cashDiff) ? (
            <Badge tone={row.cashDiff < 0 ? "red" : "amber"}>
              {m.kasaFarki(row.cashDiff < 0 ? m.eksik : m.fazla)} {para.tl(Math.abs(row.cashDiff))}
            </Badge>
          ) : null}
        </span>
      </Link>
    </li>
  );
}

/**
 * Bugün · "Şubelerde dün / bugün" (yalnız yönetici; docs/BUGUN.md). Design Lab'in "Şube günlük ciro özeti"nden B (şube
 * satırları, gün sonu ve kasa durumu) ile C'nin (büyük toplam, ödeme dağılımı) birleşimi. Gün: bütün şubeler bugünü
 * kapattıysa bugün, yoksa dün (src/lib/branch-day.ts pickDay). Satır o şubenin o günkü kasasına götürür. `para`: verinin
 * okunduğu kapsamın biçimi (loadBranchDay'in kapsamı, `seciliPara(await areaScope("karsilastirma"))`; sayfanın seçimi değil)
 */
export function TodayBranches({ data, para, dil = "tr" }: { data: BranchDaySummary; para: ParaBicimi; dil?: Dil }) {
  const m = bugunMetin(dil);
  const { pct } = ortakBicim(dil);
  const shares = paymentShares(data.payments, dil);
  const reported = data.rows.length - data.missing;
  // Son sekiz günün çizgisi (Arc sparkline): gün sonu gelmeyen gün çizilmez, eksik şubeli gün adında söylenir
  const trend = data.trend.flatMap((p) => (p.revenue === null ? [] : [{ label: `${longDateTR(p.day, dil)}${p.missing ? m.subeEksik(p.missing) : ""}`, value: p.revenue }]));
  const trendAvg = trend.length ? trend.reduce((a, p) => a + p.value, 0) / trend.length : null;
  return (
    <Card>
      <CardHeader
        icon={<Store />}
        title={data.isToday ? m.subelerdeBugun : m.subelerdeDun}
        description={longDateTR(data.day, dil)}
        actions={
          <ButtonLink href={`/panel/kasa?gun=${data.day}`} variant="secondary" size="sm" className="pointer-coarse:h-11">
            {m.kasa}
          </ButtonLink>
        }
      />
      <CardContent className="flex flex-col gap-4 px-3 pb-4 sm:px-5 sm:pb-5">
        <div className="px-2">
          <p className="text-[13px] text-ink-mute">
            {data.missing ? m.subeninCirosu(reported, data.rows.length) : data.rows.length > 1 ? m.subeninCirosu2(data.rows.length) : m.ciro}
          </p>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-3xl font-semibold tracking-tight tabular text-ink">{para.tl(data.revenue)}</span>
            {data.change !== null ? (
              <GrowthPill value={data.change}>
                {signedPct(data.change, dil)} {lastWeekLabel(data.day, dil)}
              </GrowthPill>
            ) : null}
          </div>
          {data.receipts ? <p className="mt-1 text-xs text-ink-mute tabular">{m.fisOdenmezIkramHaric(data.receipts)}</p> : null}
          {trend.length > 1 && trendAvg !== null ? <MoneySparkline className="mt-3" label={m.sonGun(trend.length)} birim={para.birim} change={m.ortalama(para.tl(trendAvg))} points={trend} /> : null}
        </div>

        {shares.length ? (
          <div className="px-2">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-panel-deep" role="img" aria-label={shares.map((p) => `${p.label} ${pct(p.share, 0)}`).join(", ")}>
              {shares.map((p) => (
                <div key={p.key} className={PAYMENT_COLOR[p.key]} style={{ width: `${p.share * 100}%` }} />
              ))}
            </div>
            <ul className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
              {shares.map((p) => (
                <li key={p.key} className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-ink-mute">
                    <span className={cn("size-2 shrink-0 rounded-full", PAYMENT_COLOR[p.key])} aria-hidden />
                    <span className="truncate">{p.label}</span>
                  </span>
                  <span className="tabular text-ink">
                    {para.tl(p.value)} <span className="text-ink-mute">{pct(p.share, 0)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <ul className="flex flex-col divide-y divide-line">
          {data.rows.map((r) => (
            <BranchLine key={r.id} row={r} day={data.day} para={para} dil={dil} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
