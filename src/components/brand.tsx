import { cn } from "@/lib/utils";

import { LAF_BEAN, LAF_LETTERS, LAF_VIEWBOX } from "./laf-paths";

type Tone = "duo" | "ink" | "green" | "cream" | "night";

const TONES: Record<Tone, { letters: string; bean: string }> = {
  duo: { letters: "#211c18", bean: "#c9a24a" },
  ink: { letters: "currentColor", bean: "currentColor" },
  green: { letters: "#1d6d56", bean: "#c9a24a" },
  cream: { letters: "#fbf8f4", bean: "#e8c877" },
  /** Gece karosunda (giriş): krem harf, AsilPOS turuncusu çekirdek */
  night: { letters: "#fbf6f1", bean: "#ff5a1f" },
};

/** L'Af işareti: L + kahve çekirdeği kesme işareti + A + f (laffogato.net logosu) */
export function LafMark({ tone = "duo", className, title }: { tone?: Tone; className?: string; title?: string }) {
  const c = TONES[tone];
  return (
    <svg
      viewBox={LAF_VIEWBOX}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={cn("h-8 w-auto", className)}
    >
      <path fillRule="evenodd" d={LAF_LETTERS} fill={c.letters} />
      <path fillRule="evenodd" d={LAF_BEAN} fill={c.bean} />
    </svg>
  );
}

/** Uygulama ikonu gibi: yeşil karo, krem harfler, pirinç çekirdek */
export function LafTile({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-xl bg-[radial-gradient(circle_at_30%_20%,#23876a,#1d6d56_55%,#0c3b2d)] shadow-[inset_0_1px_0_rgb(255_255_255/0.18)]",
        className,
      )}
    >
      <LafMark tone="cream" className="h-[58%] w-auto" />
    </span>
  );
}

export function Wordmark({ className, sub }: { className?: string; sub?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <LafTile />
      <span className="leading-tight">
        <span className="block font-display text-[17px] font-bold tracking-tight text-ink">L&apos;Affogato</span>
        {sub ? <span className="block text-[11px] font-medium text-ink-mute">{sub}</span> : null}
      </span>
    </span>
  );
}

/**
 * AsilPOS'un işareti (asilpos.com; AsilPOS kasa deposunun `src/lib/imza.ts` ASILPOS_ISARET ve
 * `src/components/AsilPosLogo.tsx`): 9 × 9 nokta ızgarasında sivri tepeli "A", çizgisi marka turuncusu. Noktalar ve
 * oranlar kasadakiyle bayt bayt aynı: iki program aynı logoyu çizer.
 */
const ASILPOS_DOTS: readonly (readonly [number, number, 1?])[] = [
  [18, 2],
  [14, 6], [18, 6], [22, 6],
  [14, 10], [18, 10], [22, 10],
  [10, 14], [14, 14], [22, 14], [26, 14],
  [10, 18], [14, 18], [22, 18], [26, 18],
  [6, 22], [10, 22], [14, 22, 1], [18, 22, 1], [22, 22, 1], [26, 22], [30, 22],
  [6, 26], [10, 26], [26, 26], [30, 26],
  [2, 30], [6, 30], [30, 30], [34, 30],
  [2, 34], [6, 34], [30, 34], [34, 34],
];

export function AsilPosMark({ className, r = 1.6 }: { className?: string; r?: number }) {
  return (
    <svg viewBox="0 0 36 36" aria-hidden="true" className={cn("shrink-0 overflow-visible", className)}>
      {ASILPOS_DOTS.map(([x, y, bar]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={bar ? "#ff5a1f" : "currentColor"} />
      ))}
    </svg>
  );
}

/**
 * AsilPOS karosu: sitenin ve AsilPOS Uzaktan'ın uygulama simgesi (gece zemini #050607, açık noktalar, turuncu çizgi);
 * iki temada aynı, koyu yüzeyde kaybolmasın diye ince açık çizgi. Ürünün kendi yüzünde (kenar çubuğu, üst çubuk,
 * giriş) L'Af karosunun yerinde; işaret karonun ~%62'si, köşe kenarın ~%22'si (kasadaki `AsilPosKaro` oranları).
 */
export function AsilPosTile({ className, title }: { className?: string; title?: string }) {
  return (
    <span
      role={title ? "img" : undefined}
      aria-label={title}
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-[8px] bg-[#050607] text-[#eef0ec] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1),0_1px_2px_rgb(13_16_18/0.25)]",
        className,
      )}
    >
      <AsilPosMark className="size-[62%]" />
    </span>
  );
}
