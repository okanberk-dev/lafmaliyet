import { ChevronDown } from "lucide-react";

import { CheckCircleIcon, ListChecksIcon } from "@/components/icons";
import { Card } from "@/components/ui/card";
import type { MonthState } from "@/lib/calc/insights";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { genelBakisKartMetin } from "@/lib/genel-bakis-kart-metin";
import { cn } from "@/lib/utils";

import { ChecklistTasks } from "./dashboard-checklist-tasks";
import { taskSummary, type MonthTask } from "./dashboard-tasks";
import { TASK_BAR } from "./task-style";

/**
 * Genel bakış · "{Ay Yıl} işleri": seçili ay için her ay yapılan işlerin (satış raporu, ay bilgileri, faturalar, su
 * faturası, stok sayımı) durumu. Başlık ayı adıyla söyler: adreste ay yokken kartın ayı ayın ilk 10 gününde işleri
 * bitmemiş biten ay, değilse bu ay (dashboard-tasks.ts defaultTaskMonth); sayfanın rakamları satış listesi olan son ay.
 * Ödemeler bu listede değil (bugüne bağlı; gecikme varsa sayfanın başında tek satır, page.tsx). Her satır ilgili
 * ekranın tam yerine götürür; sıradaki iş (önce sorunlar, sonra eksikler) çerçeve ve eylem düğmesiyle tek birincil eylem
 * olarak öne çıkar. Sayfada metriklerin, ay sonu tahmininin ve uyarıların altında durur. Açık iş yoksa kart tek satıra
 * kapanır (<details>; JavaScript'siz de açılıp kapanır). Telefonda sıradaki iş tam kart, diğerleri "Diğer N iş" arkasında
 * (dashboard-checklist-tasks.tsx).
 */
export function DashboardChecklist({ month, state, tasks, className, dil = "tr" }: { month: string; state: MonthState; tasks: MonthTask[]; className?: string; dil?: Dil }) {
  const m = genelBakisKartMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  const s = taskSummary(tasks);
  const laterLabel = state === "running" ? m.aySonunda : state === "future" ? m.ayBaslamadi3 : m.sonra;
  // Açıklama (sonda nokta yok); geniş ekranda nokta ve ek cümle, telefonda yerine aynı satırda ilerleme
  const description = s.allDone
    ? s.later
      ? m.simdilikYapilacakIsYok(s.later, state === "running" ? m.aySonunda2 : m.sonra2)
      : m.ayinButunIsleriTamam
    : m.isBekliyor(s.open, s.warn ? m.sorun(s.warn) : "");
  const progress = (
    <span className="font-medium whitespace-nowrap text-ink tabular">
      {m.tamam(s.done, s.total)}
    </span>
  );

  return (
    <Card className={className}>
      {/* key: ay değişince kartın açık/kapalı durumu o ayın durumuna göre yeniden kurulur */}
      <details key={month} open={s.monthOpen > 0} className="group/cl">
        <summary className="flex cursor-pointer list-none flex-wrap items-start justify-between gap-x-4 gap-y-2 rounded-card px-4 pt-4 pb-3 outline-none focus-visible:ring-2 focus-visible:ring-accent/50 [&::-webkit-details-marker]:hidden">
          {/* Telefonda başlık bloğu satırın kalanını alır (ok sağında kalır), ilerleme açıklamanın satırında (§13: kart ≤ 300 px) */}
          <span className="flex min-w-0 items-start gap-3 max-sm:flex-1 max-sm:basis-0">
            <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl [&>svg]:size-5", s.allDone ? "bg-good-soft text-good-ink" : "bg-accent-soft text-accent-ink")}>
              {s.allDone ? <CheckCircleIcon weight="duotone" /> : <ListChecksIcon weight="duotone" />}
            </span>
            <span className="min-w-0">
              <span role="heading" aria-level={2} className="block text-base leading-6 font-semibold tracking-tight text-ink">
                {m.isleri(monthLabel(month))}
              </span>
              <span className="mt-0.5 block text-[13px] leading-5 text-pretty text-ink-mute">
                {description}
                <span className="sm:hidden"> · {progress}</span>
              </span>
            </span>
          </span>
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-2 text-[13px] text-ink-mute max-sm:hidden">
              <span aria-hidden="true" className="flex gap-1">
                {tasks.map((t) => (
                  <span key={t.key} className={cn("h-1.5 w-3.5 rounded-full", TASK_BAR[t.status])} />
                ))}
              </span>
              {progress}
            </span>
            <span className="flex size-8 items-center justify-center rounded-full text-ink-mute transition-colors group-hover/cl:bg-sunken group-hover/cl:text-ink">
              <ChevronDown size={16} aria-hidden="true" className="transition-transform group-open/cl:rotate-180" />
              <span className="sr-only">{m.listeyiAcKapat}</span>
            </span>
          </span>
        </summary>
        <ChecklistTasks tasks={tasks} laterLabel={laterLabel} />
      </details>
    </Card>
  );
}
