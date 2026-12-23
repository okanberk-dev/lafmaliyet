"use client";

import { ArrowRight, ChevronDown } from "lucide-react";
import Link from "next/link";
import { useId, useState, type ComponentType } from "react";

import { useDil, useMetin } from "@/components/dil/dil-saglayici";
import { Badge } from "@/components/ui/badge";
import {
  CalendarCheckIcon,
  CaretRightIcon,
  ChartLineUpIcon,
  CoinsIcon,
  DropIcon,
  PackageIcon,
  ReceiptIcon,
  WalletIcon,
} from "@/components/icons";
import { genelBakisKartMetin } from "@/lib/genel-bakis-kart-metin";
import { cn } from "@/lib/utils";

import { checklistFold, phoneChecklist, type ChecklistView, type MonthTask, type TaskKey } from "./dashboard-tasks";
import { TASK_STYLE, taskLabel } from "./task-style";

/** Telefonda / geniş ekranda gizlenen kopyalar (phoneChecklist: DOM sırası görünen sırayla aynı kalsın diye) */
const VIEW: Record<ChecklistView, string | undefined> = { phone: "sm:hidden", wide: "max-sm:hidden", all: undefined };

/** İşin konusu: çift tonlu Phosphor ikonu (durum rozette ve ikonun kuyusunun renginde) */
const TASK_ICON: Record<TaskKey, ComponentType<{ weight?: "duotone"; className?: string }>> = {
  satis: ChartLineUpIcon,
  gun: CalendarCheckIcon,
  fatura: ReceiptIcon,
  harcama: CoinsIcon,
  su: DropIcon,
  sayim: PackageIcon,
  odeme: WalletIcon,
};

/**
 * Ayın işleri kartının listesi: her iş tek satır (konu ikonu, ad, durum, tek satırlık açıklama). Yalnız sıradaki iş
 * turuncu çerçeve ve eylem düğmesiyle öne çıkar; ötekiler satırın tamamıyla ekranına götürür. Telefonda ilk ekran
 * rakama dönsün diye kısa: sıradaki iş en üstte, diğerleri "Diğer N iş" düğmesinin arkasında, açıklamasız. Sıradaki iş
 * yoksa katlanmaz (checklistFold). Açıklama gizlendiğinde de ekran okuyucu için kalır. Sunucu HTML'i telefon
 * görünümünü CSS ile verir: ilk boyamada yer kaymaz.
 */
export function ChecklistTasks({ tasks, laterLabel }: { tasks: MonthTask[]; laterLabel: string }) {
  const m = useMetin(genelBakisKartMetin);
  const dil = useDil();
  const [more, setMore] = useState(false);
  const listId = useId();
  const { rows } = phoneChecklist(tasks);
  // Telefonda katlanan satırlar: sıradaki iş varken onun dışındakiler (geniş ekranda hepsi görünür)
  const { fold, others } = checklistFold(rows);

  return (
    <div className="px-4 pb-4">
      <ul id={listId} className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(({ task: t, next, compact, view }) => {
          const st = TASK_STYLE[t.status];
          const Icon = TASK_ICON[t.key];
          // Yalnızca telefonda açıklamasız (sm ve üstünde sınıfların etkisi yok); kapalıyken telefonda hiç görünmez
          const short = compact;
          return (
            <li key={`${t.key}-${view}`} className={cn(VIEW[view], compact && fold && !more && "max-sm:hidden")}>
              <Link
                href={t.href}
                className={cn(
                  "group flex h-full min-h-12 items-center gap-3 rounded-card bg-surface px-3 py-2.5 ring-1 ring-line transition-shadow outline-none hover:shadow-lift hover:ring-line-strong focus-visible:ring-2 focus-visible:ring-accent/50",
                  next && "ring-2 ring-accent hover:ring-accent",
                  t.status === "done" && "bg-transparent",
                )}
              >
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl [&>svg]:size-5", st.well)} aria-hidden="true">
                  <Icon weight="duotone" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-2">
                    {next ? <span className="sr-only">{m.siradakiIs} </span> : null}
                    <span className="truncate text-sm font-semibold text-ink">{t.title}</span>
                    <Badge tone={st.tone} className="shrink-0">
                      {t.status === "later" ? laterLabel : taskLabel(t.status, dil)}
                    </Badge>
                  </span>
                  <span className={cn("block truncate text-[13px] leading-5 text-ink-mute", short && "max-sm:sr-only")} title={t.detail}>
                    {t.detail}
                  </span>
                </span>
                {next ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-ink px-2.5 py-1.5 text-[13px] font-medium text-on-solid">
                    {t.action}
                    <ArrowRight size={14} aria-hidden="true" />
                  </span>
                ) : (
                  <CaretRightIcon aria-hidden="true" className="size-4 shrink-0 text-ink-quiet transition-transform group-hover:translate-x-0.5" />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      {fold ? (
        <button
          type="button"
          aria-expanded={more}
          aria-controls={listId}
          onClick={() => setMore((m) => !m)}
          className="mt-2 flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-ink-mute ring-1 ring-line transition-colors ring-inset hover:bg-sunken hover:text-ink sm:hidden"
        >
          <ChevronDown size={15} aria-hidden="true" className={cn("motion-safe:transition-transform", more && "rotate-180")} />
          {more ? m.gizle : m.digerIs(others)}
        </button>
      ) : null}
    </div>
  );
}
