"use client";

import { useId, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";

import { useBicim, useMetin } from "@/components/dil/dil-saglayici";
import { menuSinifiMetin } from "@/lib/menu-sinifi-metin";

import { grafikMetin } from "./charts-metin";

// AsilPOS'un grafik sırası: 1 marka turuncusu #ff5a1f (ciro) · 2 mürekkep #0d1012 (gider) · 3 yeşil #0f7a45 (kâr).
// Seriler ayrıca işaret türüyle (sütun / çizgi), lejant ve ipucuyla ayrılır; yalnız renge yaslanılmaz.
// Renkler globals.css değişkenlerinden (--viz-*): açık temada yukarıdaki değerler, koyu temada turuncu #FF5A1F,
// mavi-gri #7E8FA3, yeşil #3EE08A; ızgara çok soluk, eksen yazısı küçük gri (docs/KOYU-TEMA.md). SVG özniteliği ve
// satır içi stil var(--…) okur; renkle hesap yapan yer (ör. "#rrggbb" + saydamlık) bunları kullanmasın.
export const SERIES = ["var(--viz-1)", "var(--viz-2)", "var(--viz-3)"] as const;
const AXIS = "var(--viz-axis)";
const MUTED = "var(--viz-muted)";
const INK = "var(--viz-ink)";
const DOT = "var(--viz-dot)";
const FONT = { fontSize: 12, fontFamily: "var(--font-geist-sans), sans-serif" };
/**
 * Noktalı ızgara (AsilPOS'un nokta matrisi; Arc grafikleriyle aynı): sıfır boylu, yuvarlak uçlu kesikler 6 px arayla
 * nokta olur. Çizgiden az mürekkep, veri öne çıkar
 */
const DOTTED_GRID = { stroke: "var(--viz-grid-dot)", strokeWidth: 1.5, strokeDasharray: "0 6", strokeLinecap: "round" } as const;

/** Grafik ipucu: Arc grafiklerinin ipucuyla aynı kart (yükseltilmiş yüzey, saç teli, 14 px köşe, hizalı rakamlar) */
function TipBox({ title, rows }: { title?: ReactNode; rows: { color?: string; label: ReactNode; value: ReactNode }[] }) {
  return (
    <div className="min-w-44 rounded-[14px] border border-line bg-surface px-3 py-2.5 text-[13px] shadow-float">
      {title ? <p className="mb-1 text-xs font-medium text-ink-soft">{title}</p> : null}
      {rows.map((r, i) => (
        <div key={i} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-2 text-ink-soft">
            {r.color ? <span className="inline-block h-[3px] w-2.5 rounded-full" style={{ background: r.color }} /> : null}
            {r.label}
          </span>
          <span className="font-medium text-ink tabular">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Eksen etiketlerinde komşu değerleri ayırt edecek kadar ondalık (₺/gr gibi küçük birimlerde 4'e kadar) */
function tickDigits(values: number[]): number {
  if (!values.length) return 2;
  const max = Math.max(...values.map(Math.abs));
  const span = Math.max(...values) - Math.min(...values) || max;
  if (!(span > 0)) return 2;
  return Math.min(4, Math.max(max >= 100 ? 0 : 2, Math.ceil(-Math.log10(span / 4))));
}

/**
 * Tek serili yatay çubuk grafik (kategori marjı, gider dağılımı): her çubuk soluk bir rayda, ucu yuvarlak, soldan sağa
 * koyulaşan turuncu. Ray ölçeği taşır: ızgara ve eksen çizgisi yok, rakam çubuğun ucunda
 */
export function HBarChart({
  data,
  format = "money",
  height,
  valueLabel,
}: {
  data: { label: string; value: number; sub?: string }[];
  format?: "money" | "percent";
  height?: number;
  valueLabel?: string;
}) {
  const soz = useMetin(grafikMetin);
  const { pct, tl } = useBicim();
  const fmt = (v: number) => (format === "percent" ? pct(v) : tl(v));
  const h = height ?? Math.max(160, data.length * 34 + 30);
  const fill = `hbar${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <div style={{ height: h }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 72, bottom: 4, left: 4 }} barCategoryGap={8}>
          <defs>
            <linearGradient id={fill} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" style={{ stopColor: SERIES[0], stopOpacity: 0.55 }} />
              <stop offset="1" style={{ stopColor: SERIES[0], stopOpacity: 1 }} />
            </linearGradient>
          </defs>
          <XAxis type="number" hide domain={[0, "dataMax"]} />
          <YAxis type="category" dataKey="label" width={130} tickLine={false} axisLine={false} tick={{ fill: INK, ...FONT }} />
          <Tooltip
            cursor={{ fill: "var(--viz-cursor)" }}
            content={({ active, payload }) =>
              active && payload?.length ? (
                <TipBox
                  title={(payload[0].payload as { label: string }).label}
                  rows={[{ color: SERIES[0], label: valueLabel ?? soz.deger, value: fmt(payload[0].value as number) }]}
                />
              ) : null
            }
          />
          <Bar dataKey="value" fill={`url(#${fill})`} barSize={18} radius={9} background={{ fill: "var(--viz-track)", radius: 9 }} isAnimationActive={false}>
            <LabelList dataKey="value" position="right" formatter={(v) => fmt(Number(v))} style={{ fill: INK, ...FONT, fontWeight: 500, fontVariantNumeric: "tabular-nums" }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Menü mühendisliği: x = satış payı, y = birim kâr; dörtte bir bölgeler sınıfı gösterir */
export function MenuMatrix({
  points,
  popThreshold,
  avgCm,
}: {
  points: { name: string; mix: number; cm: number; qty: number; cls: string }[];
  popThreshold: number;
  avgCm: number;
}) {
  const soz = useMetin(grafikMetin);
  const sinif = useMetin(menuSinifiMetin);
  const { num, pct, tl } = useBicim();
  const maxMix = Math.max(popThreshold * 2, ...points.map((p) => p.mix)) * 1.08;
  const cms = points.map((p) => p.cm);
  const minCm = Math.min(0, ...cms);
  const maxCm = Math.max(avgCm * 1.5, ...cms) * 1.08;
  return (
    <div className="h-[420px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 16, right: 20, bottom: 28, left: 8 }}>
          <CartesianGrid {...DOTTED_GRID} />
          <ReferenceArea x1={popThreshold} x2={maxMix} y1={avgCm} y2={maxCm} fill={SERIES[0]} fillOpacity={0.06} label={{ value: sinif.star.label, position: "insideTopRight", fill: MUTED, fontSize: 12 }} />
          <ReferenceArea x1={popThreshold} x2={maxMix} y1={minCm} y2={avgCm} fill={SERIES[1]} fillOpacity={0.06} label={{ value: sinif.plowhorse.label, position: "insideBottomRight", fill: MUTED, fontSize: 12 }} />
          <ReferenceArea x1={0} x2={popThreshold} y1={avgCm} y2={maxCm} fill={SERIES[2]} fillOpacity={0.05} label={{ value: sinif.puzzle.label, position: "insideTopLeft", fill: MUTED, fontSize: 12 }} />
          <ReferenceArea x1={0} x2={popThreshold} y1={minCm} y2={avgCm} fill="var(--viz-4)" fillOpacity={0.06} label={{ value: sinif.dog.label, position: "insideBottomLeft", fill: MUTED, fontSize: 12 }} />
          <XAxis
            type="number"
            dataKey="mix"
            domain={[0, maxMix]}
            tickFormatter={(v) => pct(v, 0)}
            tick={{ fill: MUTED, ...FONT }}
            tickLine={false}
            axisLine={{ stroke: AXIS }}
            label={{ value: soz.satisPayiAdet, position: "insideBottom", offset: -16, fill: MUTED, fontSize: 12 }}
          />
          <YAxis
            type="number"
            dataKey="cm"
            domain={[minCm, maxCm]}
            tickFormatter={(v) => `${num(v, 0)} ₺`}
            tick={{ fill: MUTED, ...FONT }}
            tickLine={false}
            axisLine={false}
            width={64}
          />
          <ZAxis range={[70, 70]} />
          <ReferenceLine x={popThreshold} stroke={AXIS} />
          <ReferenceLine y={avgCm} stroke={AXIS} />
          <Tooltip
            cursor={false}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as { name: string; mix: number; cm: number; qty: number; cls: string };
              return (
                <TipBox
                  title={p.name}
                  rows={[
                    { label: soz.birimKar, value: tl(p.cm, 1) },
                    { label: soz.satis, value: soz.adetPay(num(p.qty), pct(p.mix)) },
                    { label: soz.sinif, value: p.cls },
                  ]}
                />
              );
            }}
          />
          <Scatter data={points} fill={SERIES[0]} stroke={DOT} strokeWidth={2} isAnimationActive={false} />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Tek serili basamaklı çizgi (fiyat geçmişi), altında turuncudan saydama inen alan */
export function PriceLine({ data, valueLabel }: { data: { label: string; value: number }[]; valueLabel?: string }) {
  const soz = useMetin(grafikMetin);
  const { num, tlUnit } = useBicim();
  const digits = tickDigits(data.map((d) => d.value));
  const fill = `price${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 16, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: SERIES[0], stopOpacity: 0.22 }} />
              <stop offset="1" style={{ stopColor: SERIES[0], stopOpacity: 0 }} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} {...DOTTED_GRID} />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: AXIS }} tick={{ fill: MUTED, ...FONT }} />
          <YAxis tickLine={false} axisLine={false} tick={{ fill: MUTED, ...FONT }} width={64} tickFormatter={(v) => num(v, digits)} domain={["auto", "auto"]} />
          <Tooltip
            cursor={{ stroke: AXIS }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <TipBox title={label} rows={[{ color: SERIES[0], label: valueLabel ?? soz.birimMaliyet, value: tlUnit(payload[0].value as number) }]} />
              ) : null
            }
          />
          <Area
            type="stepAfter"
            dataKey="value"
            stroke={SERIES[0]}
            strokeWidth={2}
            fill={`url(#${fill})`}
            dot={{ r: 4, fill: SERIES[0], stroke: DOT, strokeWidth: 2 }}
            activeDot={{ r: 5, fill: SERIES[0], stroke: DOT, strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
