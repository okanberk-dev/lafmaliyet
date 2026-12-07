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

/**
 * AsilPOS'un nokta matrisi (asilpos.com'un zemini: 8 px aralıklı noktalar, bir köşeden yayılan ışık; globals.css
 * `.asil-dots`). Yalnız süs: kabın içinde mutlak konumlu, ekran okuyucuya ve tıklamaya kapalı. Kap `relative isolate`
 * (ya da `overflow-hidden`) olmalı. `tone="paper"`: gece zemininde (koyu kart, `ACCENT_CARD`) açık noktalar. `glow`
 * ışığın çıktığı köşe.
 */
export function AsilDots({
  tone = "ink",
  glow = "top-right",
  className,
}: {
  tone?: "ink" | "paper";
  glow?: "top-right" | "bottom-right" | "top-left";
  className?: string;
}) {
  return <span aria-hidden="true" data-tone={tone} data-glow={glow} className={cn("asil-dots pointer-events-none absolute inset-0 -z-10", className)} />;
}

/**
 * Büyük "A": işaretin noktaları nokta matrisinin yanan noktaları olarak (asilpos.com'un nokta nokta çizilmiş A'sı).
 * İşaretin her noktası `cell` px'lik bir göz: 8 px'te tek nokta, 16 px'te 2 × 2 nokta; noktalar `.asil-dots`
 * ızgarasıyla aynı 8 px aralıkta. Zemin ızgarası kabın sağ üstünden döşenir: işaret kabın sağına ve üstüne 8'in katı
 * uzaklıkta konunca yanan noktalar zeminin noktalarının üstüne oturur. Çizgi noktaları turuncu. Yalnız süs.
 */
export function AsilPosMatrix({ cell = 16, className }: { cell?: 8 | 16; className?: string }) {
  const n = cell / 8;
  const size = 9 * cell;
  const dots = ASILPOS_DOTS.flatMap(([x, y, bar]) => {
    const i = (x - 2) / 4;
    const j = (y - 2) / 4;
    return Array.from({ length: n * n }, (_, k) => ({ cx: i * cell + 4 + 8 * (k % n), cy: j * cell + 4 + 8 * Math.floor(k / n), bar }));
  });
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true" className={cn("pointer-events-none shrink-0", className)}>
      {dots.map(({ cx, cy, bar }) => (
        <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={1.5} fill={bar ? "#ff5a1f" : "currentColor"} />
      ))}
    </svg>
  );
}

/** Ad'ın baş harfleri: iki sözcükten birer, tek sözcükte bir harf (Türkçe büyük harf: i → İ) */
export function initialsOf(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toLocaleUpperCase("tr-TR"))
      .join("") || "?"
  );
}

const AVATAR_SIZE = {
  sm: { box: "size-9", text: "text-[13px]", dots: "w-[9px]", gap: "gap-[3px]" },
  lg: { box: "size-[76px]", text: "text-[26px]", dots: "w-[17px]", gap: "gap-1.5" },
} as const;

/**
 * AsilPOS avatarı (profil menüsü, Hesabım): fotoğraf yok, gece karosunda (AsilPOS karosunun zemini) açık baş harfler ve
 * altında "A" işaretinin üç turuncu çizgi noktası. İki temada aynı; koyu yüzeyde ince açık çizgiyle ayrılır. Büyük boyda
 * karonun içinde soluk nokta matrisi. Süs: adı yanında yazan yerde kullanılır (`aria-hidden`).
 */
export function AsilAvatar({ name, size = "sm", className }: { name: string; size?: keyof typeof AVATAR_SIZE; className?: string }) {
  const s = AVATAR_SIZE[size];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative isolate flex shrink-0 flex-col items-center justify-center overflow-hidden rounded-full bg-[radial-gradient(120%_120%_at_50%_18%,#2a2f33_0%,#0d1012_55%,#050607_100%)] text-[#eef0ec] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1),0_1px_2px_rgb(13_16_18/0.25)]",
        s.box,
        s.gap,
        className,
      )}
    >
      {size === "lg" ? <AsilDots tone="paper" glow="top-left" /> : null}
      <span className={cn("leading-none font-semibold tracking-tight", s.text)}>{initialsOf(name)}</span>
      <svg viewBox="0 0 14 3" className={cn("h-auto shrink-0", s.dots)}>
        <circle cx={1.5} cy={1.5} r={1.5} fill="#ff5a1f" />
        <circle cx={7} cy={1.5} r={1.5} fill="#ff5a1f" />
        <circle cx={12.5} cy={1.5} r={1.5} fill="#ff5a1f" />
      </svg>
    </span>
  );
}
