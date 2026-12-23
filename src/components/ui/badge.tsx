import type { ReactNode } from "react";

import type { ProductStatus } from "@/lib/calc/engine";
import type { Dil } from "@/lib/dil";
import { urunDurumuMetin } from "@/lib/urun-durumu-metin";
import { cn } from "@/lib/utils";

export type Tone = "green" | "amber" | "red" | "blue" | "gray" | "coffee" | "violet" | "orange" | "solid";

/**
 * Kitin durum hapı (DESIGN.md §2.4, §5.4): açık zemin, koyu ton yazı, 11px; `dot` ile başında 6px nokta.
 * green başarı · amber uyarı · red tehlike · gray nötr · violet ayrı tür (AsilPOS'un çevrim içi moru; vurgunun turuncusu
 * yalnız düğme ve etkin durumda) · blue bilgi.
 */
const toneClass: Record<Tone, string> = {
  green: "bg-good-soft text-good-ink",
  amber: "bg-warn-soft text-warn-ink",
  red: "bg-bad-soft text-bad-ink",
  blue: "bg-info-soft text-info",
  gray: "bg-sunken text-ink-mute",
  coffee: "bg-brass-100 text-brass-800",
  violet: "bg-bordo-50 text-bordo-800",
  orange: "bg-brass-100 text-brass-800",
  solid: "bg-ink text-on-solid",
};

const dotClass: Record<Tone, string> = {
  green: "bg-success",
  amber: "bg-brass-500",
  red: "bg-bad",
  blue: "bg-info",
  gray: "bg-ink-quiet",
  coffee: "bg-brass-700",
  violet: "bg-bordo-600",
  orange: "bg-brass-500",
  solid: "bg-on-solid",
};

export function Badge({
  tone = "gray",
  dot,
  className,
  children,
  title,
}: {
  tone?: Tone;
  /** Başına durum noktası koyar (renk tek başına anlam taşımasın diye metinle birlikte) */
  dot?: boolean;
  className?: string;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-[11px] leading-4 font-medium whitespace-nowrap",
        toneClass[tone],
        className,
      )}
    >
      {dot ? <span className={cn("size-1.5 rounded-full", dotClass[tone])} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export const STATUS_TONE: Record<ProductStatus, Tone> = {
  İyi: "green",
  Dikkat: "amber",
  "Düşük kâr": "red",
  "Reçete yok": "gray",
};

/** Ürünün maliyet durumu; adı ekranın dilinde (verilmezse Türkçe), tonu durumun kendisinden */
export function StatusBadge({ status, dil = "tr" }: { status: ProductStatus; dil?: Dil }) {
  return (
    <Badge tone={STATUS_TONE[status]} dot>
      {urunDurumuMetin(dil)[status]}
    </Badge>
  );
}
