"use client";

// Arc UI grafiklerinin panel sarmalayıcıları (src/components/arc/README.md). Sunucu bileşeni yalnız düz veri ve para
// biriminin kodunu (`birim`) verir; biçimleyici (`paraBicimi(birim)`), seri renkleri ve Türkçe etiketler burada, çünkü işlev
// sunucudan istemciye geçmez (P10a: Genel bakış şubenin para biriminde). Her grafik `.arc` kabında: Arc belirteçleri
// (foundation.css) yalnız onun içinde geçerli.

import { BarChart } from "@/components/arc/bar-chart/bar-chart";
import { LineChart, type LineChartSeries } from "@/components/arc/line-chart/line-chart";
import { Sparkline } from "@/components/arc/sparkline/sparkline";
import { useIstekDili } from "@/components/dil/dil-saglayici";
import { useKitBicimi, useKitMetni } from "@/components/ui/kit-dili";
import { kitMetin } from "@/components/ui/kit-metin";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { cn } from "@/lib/utils";

/** Eksen etiketi: 12 B, 1,2 Mn (charts.tsx ile aynı kısaltma); İngilizcede 12k, 1.2m */
function compactTl(v: number, dil: Dil): string {
  const { num } = ortakBicim(dil);
  const m = kitMetin(dil).grafik;
  const a = Math.abs(v);
  if (a >= 1_000_000) return m.milyon(num(v / 1_000_000, 1));
  if (a >= 1_000) return m.bin(num(v / 1_000, 0));
  return num(v, 0);
}

export interface YearPoint {
  /** YYYY-MM */
  key: string;
  /** "Ekim 2026" (ipucu) */
  label: string;
  /** "Eki" (eksen) */
  axis: string;
  revenue: number;
  expenses: number;
  profit: number;
}

/**
 * Seriler: ciro, gider, kâr (kesik çizgi). Ciro alanı yalnız eksen sıfırdan başlarken dolu: Arc alanı grafiğin dibine
 * kadar boyar, zararlı ay ekseni eksiye indirince alan sıfırın altına taşmasın
 */
const yearSeries = (area: boolean, m: typeof kitMetin.tr): LineChartSeries[] => [
  { key: "revenue", label: m.grafik.ciro, color: "var(--series-1)", area },
  { key: "expenses", label: m.grafik.giderler, color: "var(--series-2)" },
  { key: "profit", label: m.grafik.karZarar, color: "var(--series-3)", dashed: true },
];

/** Genel bakış › yıllık gelir-gider: aylık ciro, gider ve kâr (Gelir-gider tablosundan). `birim`: tutarların para birimi */
export function YearLineChart({ data, label, birim, className }: { data: YearPoint[]; label: string; birim: string; className?: string }) {
  const dil = useIstekDili();
  const m = kitMetin(dil);
  const para = ortakBicim(dil).paraBicimi(birim);
  const area = data.every((d) => d.revenue >= 0 && d.expenses >= 0 && d.profit >= 0);
  return (
    <div className={cn("arc", className)}>
      <LineChart
        label={label}
        categoryLabel={m.ay.ad}
        series={yearSeries(area, m)}
        data={data.map((d) => ({ key: d.key, label: d.label, axisLabel: d.axis, values: { revenue: d.revenue, expenses: d.expenses, profit: d.profit } }))}
        formatValue={(v) => para.tl(v)}
        formatTick={(v) => compactTl(v, dil)}
        height={260}
        emptyLabel={m.grafik.yilBos}
      />
    </div>
  );
}

export interface DayBar {
  /** YYYY-MM-DD */
  key: string;
  /** "14 Ekim Salı" (ipucu ve okuyucu) */
  label: string;
  /** "14" (eksen) */
  axis: string;
  value: number;
}

/**
 * Genel bakış › ayın günlük cirosu: kasa raporlarından her günün cirosu ve ortalama çizgisi. `birim`: tutarların para
 * birimi (işareti başlıkta; KES'te "KES")
 */
export function DailyRevenueBars({ days, label, period, birim, className }: { days: DayBar[]; label: string; period: string; birim: string; className?: string }) {
  const m = useKitMetni();
  const { num, paraBicimi } = useKitBicimi();
  const para = paraBicimi(birim);
  return (
    <div className={cn("arc", className)}>
      <BarChart
        label={label}
        period={period}
        data={days.map((d) => ({ key: d.key, label: d.label, axisLabel: d.axis, value: d.value }))}
        averageLabel={m.grafik.gunlukOrtalama}
        valueLabel={m.grafik.gununCirosu}
        categoryLabel={m.grafik.gun}
        // Para biriminin işareti ayrı birim olarak (başlıkta küçük, eksende yok): eksen etiketleri dar sütuna sığar.
        // Tanınmayan para biriminde tutar yok ("—")
        unit={para.simge}
        formatValue={(v) => (para.bilinen ? num(v, 0) : para.tl(v))}
        height={180}
      />
    </div>
  );
}

/**
 * Kısa bir dizinin çizgisi (Bugün › şubelerin son günleri); tek noktada çizilmez. `birim`: tutarların para birimi
 * (sunucudan metin; biçimleyici burada kurulur, işlev sunucudan istemciye geçmez)
 */
export function MoneySparkline({
  points,
  label,
  birim,
  value,
  change,
  tone = "accent",
  className,
}: {
  points: { label: string; value: number }[];
  label: string;
  birim: string;
  /** Başlıktaki rakam (ör. son günün cirosu) */
  value?: string;
  /** Sağdaki kısa not; ok tuşlarıyla gezerken yerini noktanın gününe bırakır */
  change?: string;
  tone?: "accent" | "success" | "warning" | "danger";
  className?: string;
}) {
  const { paraBicimi } = useKitBicimi();
  if (points.length < 2) return null;
  const para = paraBicimi(birim);
  return (
    <div className={cn("arc", className)}>
      <Sparkline
        data={points.map((p) => p.value)}
        labels={points.map((p) => p.label)}
        label={label}
        value={value}
        change={change}
        tone={tone}
        formatValue={(v) => para.tl(v)}
        width={320}
        height={40}
      />
    </div>
  );
}
