"use client";

import { Check, ChevronDown } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

import { useKitMetni } from "@/components/ui/kit-dili";
import { cn } from "@/lib/utils";

/**
 * Sihirbaz (AsilPOS kiti › Wizard): üstte numaralı adımlar, ortada etkin adımın alanları, yanda canlı "Özet" ve
 * "Zorunlu alanlar x/y". Çok adımlı oluşturma pencereleri için (Kullanıcı ekle, Yeni ürün).
 *
 * Adımlar tek formun parçalarıdır: etkin olmayan adımın alanları gizli ama yerinde (yazılanlar kaybolmaz, gönderimin
 * denetimi aynı kalır). Altbilgide "İleri" (formun varsayılan düğmesi: Enter bir sonraki adıma geçer) yalnız etkin
 * adıma bakar; bitirme düğmesi her adımdan basılır (kit: "Kaydet ve bitir" "İleri" kadar görünür), eksik alan varsa
 * o alanın adımına götürür (`reveal`). Telefonda adımlar aynı şerit, Özet katlanır (kit: Özet paneli daraltılabilir).
 */
export interface WizardStep {
  id: string;
  title: string;
  /** "İsteğe bağlı" etiketi: hangi adımın atlanabileceği yazılır (kit) */
  optional?: boolean;
}

export interface Wizard {
  index: number;
  step: WizardStep;
  first: boolean;
  last: boolean;
  /** Adıma geç (ilk alanı odaklanır; dokunmatikte klavye açılmasın diye adımın başlığı) */
  go: (n: number) => void;
  next: () => void;
  back: () => void;
  /** Bir alanın adımına geçip o alanı odaklar (gönderimde eksik bulunan alan) */
  reveal: (elementId: string) => void;
  /**
   * Adım az önce (400 ms içinde) değişti mi: bitirme gönderimi o arada gelirse yok sayılır. Sondan bir önceki adımda
   * "İleri" kalkınca altbilgi yeniden dizilir; çift dokunuşun ikincisi bitirme düğmesine düşüp adımı görmeden kaydederdi.
   */
  settling: () => boolean;
  /** Sihirbaz gövdesinin işareti (`data-wizard-root`): etki adımın panelini bununla bulur */
  rootId: string;
}

const FIELD = "input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea:not(:disabled)";
/** Adım değişince bitirme gönderiminin yok sayıldığı süre (ms) */
const SETTLE_MS = 400;

export function useWizard(steps: readonly WizardStep[]): Wizard {
  const [raw, setRaw] = useState(0);
  // Odaklanacak öğe ve her istekte artan sayaç (aynı adımda kalınsa da etki çalışsın)
  const [focus, setFocus] = useState<{ target: string | null; tick: number }>({ target: null, tick: 0 });
  const rootId = useId();
  const movedAt = useRef(0);
  const index = Math.max(0, Math.min(raw, steps.length - 1));

  const go = useCallback(
    (n: number) => {
      movedAt.current = performance.now();
      setRaw(Math.max(0, Math.min(n, steps.length - 1)));
      setFocus((f) => ({ target: null, tick: f.tick + 1 }));
    },
    [steps.length],
  );

  const reveal = useCallback(
    (elementId: string) => {
      const el = document.getElementById(elementId);
      const id = el?.closest<HTMLElement>("[data-wizard-step]")?.dataset.wizardStep;
      const n = steps.findIndex((s) => s.id === id);
      if (n >= 0) setRaw(n);
      setFocus((f) => ({ target: elementId, tick: f.tick + 1 }));
    },
    [steps],
  );

  const stepId = steps[index]?.id ?? "";
  useEffect(() => {
    if (!focus.tick) return;
    const raf = requestAnimationFrame(() => {
      // Alanı odakla: adım şeridi olmayan pencerede de (aynı form düzenlemede tek sayfa)
      if (focus.target) {
        document.getElementById(focus.target)?.focus();
        return;
      }
      const root = document.querySelector<HTMLElement>(`[data-wizard-root="${CSS.escape(rootId)}"]`);
      if (!root) return;
      const panel = root.querySelector<HTMLElement>(`[data-wizard-step="${CSS.escape(stepId)}"]`);
      if (!panel) return;
      // Dokunmatikte alan odaklanınca klavye açılır: başlık odaklanır (ekran okuyucu adımı okur), alan seçilmez
      const coarse = window.matchMedia("(pointer: coarse)").matches;
      const heading = panel.querySelector<HTMLElement>("[data-wizard-heading]");
      const target = coarse ? heading : (panel.querySelector<HTMLElement>(FIELD) ?? heading);
      target?.focus({ preventScroll: coarse });
      // Pencerenin kayan gövdesi adımın başına döner
      panel.closest<HTMLElement>(".overflow-y-auto")?.scrollTo({ top: 0 });
    });
    return () => cancelAnimationFrame(raf);
  }, [focus, stepId, rootId]);

  return {
    index,
    step: steps[index]!,
    first: index === 0,
    last: index === steps.length - 1,
    go,
    next: () => go(index + 1),
    back: () => go(index - 1),
    reveal,
    settling: () => performance.now() - movedAt.current < SETTLE_MS,
    rootId,
  };
}

/** Gönderen düğme "İleri" mi (formun varsayılan düğmesi; Enter da onu basar) */
export function isNextSubmit(e: { nativeEvent: Event }): boolean {
  const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
  return submitter?.value === "next";
}

/**
 * Adım şeridi: geçilen adım turuncu onaylı, etkin koyu, sıradaki gri; her adıma dokunulabilir. Telefonda dört ve daha çok
 * adımda yalnız etkin adımın başlığı yazar ve sütunu geniştir (ötekiler numara; başlıkları ekran okuyucuda kalır).
 */
export function WizardSteps({ steps, index, onSelect }: { steps: readonly WizardStep[]; index: number; onSelect: (n: number) => void }) {
  const m = useKitMetni();
  const compact = steps.length > 3;
  const vars = {
    "--wizard-cols": `repeat(${steps.length}, minmax(0, 1fr))`,
    "--wizard-cols-sm": steps.map((_, i) => (compact && i === index ? "minmax(0, 2.6fr)" : "minmax(0, 1fr)")).join(" "),
  } as CSSProperties;
  return (
    <nav aria-label={m.sihirbaz.adimlar}>
      <ol className="grid grid-cols-(--wizard-cols-sm) gap-2 sm:grid-cols-(--wizard-cols) sm:gap-3" style={vars}>
        {steps.map((s, i) => {
          const done = i < index;
          const on = i === index;
          return (
            <li key={s.id} className="min-w-0">
              <button
                type="button"
                onClick={() => onSelect(i)}
                aria-current={on ? "step" : undefined}
                className="group flex w-full min-w-0 cursor-pointer flex-col gap-2 rounded-xl pb-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/50 pointer-coarse:min-h-11"
              >
                <span aria-hidden="true" className={cn("h-1 w-full rounded-full transition-colors", done || on ? "bg-accent" : "bg-sunken group-hover:bg-panel-deep")} />
                <span className="flex min-w-0 items-start gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold tabular transition-colors",
                      done ? "bg-accent text-on-accent" : on ? "bg-ink text-on-solid" : "bg-sunken text-ink-mute",
                    )}
                  >
                    {done ? <Check size={14} strokeWidth={2.5} /> : i + 1}
                  </span>
                  <span className={cn("min-w-0 pt-0.5", compact && !on && "max-sm:sr-only")}>
                    <span className={cn("block text-[13px] leading-[18px] text-pretty", on ? "font-semibold text-ink" : "font-medium text-ink-soft")}>
                      <span className="sr-only">{m.sihirbaz.adimNo(i + 1)}</span>
                      {s.title}
                      {done ? <span className="sr-only"> {m.sihirbaz.gecildi}</span> : null}
                    </span>
                    {s.optional ? <span className="block text-[11px] leading-4 text-ink-mute">{m.sihirbaz.istege}</span> : null}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export interface SummaryRow {
  label: string;
  /** Boşsa "—" yazılır */
  value?: ReactNode;
}

/** Zorunlu alan sayacı: hepsi doluysa yeşil */
function RequiredCount({ filled, total }: { filled: number; total: number }) {
  const ok = filled >= total;
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[12px] font-medium tabular", ok ? "bg-good-soft text-good-ink" : "bg-surface text-ink-mute")}>
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", ok ? "bg-success" : "bg-ink-quiet")} />
      {Math.min(filled, total)}/{total}
    </span>
  );
}

function SummaryList({ rows }: { rows: readonly SummaryRow[] }) {
  return (
    <dl className="divide-y divide-line text-[13px]">
      {rows.map((r) => {
        const empty = r.value === undefined || r.value === null || r.value === "";
        return (
          <div key={r.label} className="flex items-baseline justify-between gap-3 py-2">
            <dt className="shrink-0 text-ink-mute">{r.label}</dt>
            <dd className={cn("min-w-0 text-right break-words", empty ? "text-ink-quiet" : "font-medium text-ink")}>{empty ? "—" : r.value}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/**
 * Canlı özet: yazılanlar alan alan ve "Zorunlu alanlar x/y". Geniş ekranda formun yanında hep açık; telefonda formun
 * altında katlı satır (dokununca açılır).
 */
export function WizardSummary({ rows, filled, total }: { rows: readonly SummaryRow[]; filled: number; total: number }) {
  const m = useKitMetni();
  return (
    <>
      <aside aria-label={m.sihirbaz.ozet} className="rounded-card bg-panel p-4 max-sm:hidden">
        <h3 className="text-sm font-semibold text-ink">{m.sihirbaz.ozet}</h3>
        <div className="mt-2">
          <SummaryList rows={rows} />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-3 text-[13px] text-ink-mute">
          {m.sihirbaz.zorunlular}
          <RequiredCount filled={filled} total={total} />
        </div>
      </aside>
      <details className="group/s rounded-card bg-panel sm:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-card px-4 py-2 text-sm font-semibold text-ink outline-none select-none focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
          {m.sihirbaz.ozet}
          <span className="ml-auto flex items-center gap-2 text-[13px] font-normal text-ink-mute">
            {m.sihirbaz.zorunlu}
            <RequiredCount filled={filled} total={total} />
            <ChevronDown size={16} aria-hidden="true" className="motion-safe:transition-transform group-open/s:rotate-180" />
          </span>
        </summary>
        <div className="px-4 pb-2">
          <SummaryList rows={rows} />
        </div>
      </details>
    </>
  );
}

/** Basılı tutulan Enter'in tekrarı formu göndermez (adımları peş peşe geçip bitirmesin); çok satırlı alanda serbest */
function holdEnter(e: KeyboardEvent<HTMLDivElement>) {
  if (e.key === "Enter" && e.repeat && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
}

/**
 * Telefonda çok adımlı sihirbazın sayacı ("Adım 3 / 7" ve adımın adı, altında ilerleme çubuğu): yedi adımlık şeridin
 * numaraları 390 px'te 44 px'ten dar kalır. Adımlar arasında Geri ve İleri ile gidilir; şerit geniş ekranda kalır
 */
function WizardCounter({ steps, index }: { steps: readonly WizardStep[]; index: number }) {
  const m = useKitMetni();
  return (
    <div className="space-y-2" aria-hidden="true">
      <p className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="font-semibold text-ink">{steps[index]?.title}</span>
        <span className="text-ink-mute tabular">
          {m.sihirbaz.adim} {index + 1} / {steps.length}
        </span>
      </p>
      <span className="flex gap-1">
        {steps.map((s, i) => (
          <span key={s.id} className={cn("h-1 flex-1 rounded-full", i <= index ? "bg-accent" : "bg-sunken")} />
        ))}
      </span>
    </div>
  );
}

/**
 * Sihirbazın gövdesi: adım şeridi, solda adım, yanda özet; adım değişince ekran okuyucuya duyurulur. `phoneCounter`:
 * telefonda şerit yerine sayaç (altıdan çok adımlı sayfa sihirbazı; şeridin numaraları dokunmaya dar kalır)
 */
export function WizardLayout({
  wizard,
  steps,
  summary,
  phoneCounter,
  children,
}: {
  wizard: Wizard;
  steps: readonly WizardStep[];
  summary?: ReactNode;
  phoneCounter?: boolean;
  children: ReactNode;
}) {
  const m = useKitMetni();
  return (
    <div data-wizard-root={wizard.rootId} onKeyDown={holdEnter} className="space-y-5">
      {phoneCounter ? (
        <>
          <div className="max-sm:hidden">
            <WizardSteps steps={steps} index={wizard.index} onSelect={wizard.go} />
          </div>
          <div className="sm:hidden">
            <WizardCounter steps={steps} index={wizard.index} />
          </div>
        </>
      ) : (
        <WizardSteps steps={steps} index={wizard.index} onSelect={wizard.go} />
      )}
      <div className={cn("grid gap-4", summary ? "sm:grid-cols-[minmax(0,1fr)_14rem] sm:items-start sm:gap-6" : undefined)}>
        <div className="min-w-0">{children}</div>
        {summary}
      </div>
      <p className="sr-only" aria-live="polite">
        {m.sihirbaz.adimToplam(wizard.index + 1, steps.length, wizard.step.title)}
      </p>
    </div>
  );
}

/** Bir adımın alanları: etkin değilse gizli (alanlar yerinde kalır) */
export function WizardPanel({ id, title, active, className, children }: { id: string; title: string; active: boolean; className?: string; children: ReactNode }) {
  return (
    <section data-wizard-step={id} hidden={!active} aria-label={title} className={className}>
      <h3 data-wizard-heading tabIndex={-1} className="sr-only">
        {title}
      </h3>
      {children}
    </section>
  );
}
