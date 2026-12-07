import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Panel kartı (kitin kartı, DESIGN.md §4.4–4.5): gri sayfada beyaz, 18px köşe, kenarlıksız ve gölgesiz; ayrım zemin
 * tonuyla. İçinde "panel" kuyu grisidir (globals.css › İç içe yüzey), kontroller beyaz kalır.
 * `variant="surface"`: ince halkalı beyaz kart (panel içinde ikinci kat ya da form kartı).
 */
export function Card({ className, variant = "panel", ...props }: ComponentProps<"section"> & { variant?: "panel" | "surface" }) {
  return (
    <section
      className={cn(
        "flex flex-col rounded-card",
        // Koyu temada kartlar kenarlıksız, tonla ayrılır (docs/KOYU-TEMA.md)
        variant === "panel" ? "bg-panel" : "bg-surface ring-1 ring-line-strong dark:ring-0",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Kart başlığı: solda yuvarlak gri ikon kuyusu + başlık (16/600) + açıklama (+ meta satırı), sağda eylemler.
 */
export function CardHeader({
  title,
  description,
  meta,
  actions,
  className,
  icon,
  actionsClassName,
}: {
  title: ReactNode;
  description?: ReactNode;
  /** Başlığın altındaki küçük sayaç satırı, ör. "Aktif · 42" */
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
  icon?: ReactNode;
  /** Eylem kabına ek sınıf, ör. telefonda tam genişlik: "max-sm:w-full" */
  actionsClassName?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-3 px-5 pt-5 pb-4", className)}>
      <div className="flex min-w-0 items-start gap-3">
        {icon ? (
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sunken text-ink [&>svg]:size-[18px] [&>svg]:stroke-[1.75]">
            {icon}
          </div>
        ) : null}
        <div className="min-w-0">
          <h2 className="text-base leading-6 font-semibold tracking-tight text-ink">{title}</h2>
          {description ? <p className="mt-0.5 text-[13px] leading-5 text-ink-mute">{description}</p> : null}
          {meta ? <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[13px] text-ink-mute">{meta}</div> : null}
        </div>
      </div>
      {actions ? <div className={cn("flex flex-wrap items-center gap-2", actionsClassName)}>{actions}</div> : null}
    </div>
  );
}

/** Kart gövdesi. Başlıksız kullanılırsa üst boşluğu kendisi verir. */
export function CardContent({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("px-5 pb-5 first:pt-5", className)} {...props} />;
}

/** Kart içinde gri kuyu (kitin ikincil paneli #F3F2F7): grafik, liste ya da form grubunu karttan ayırır */
export function Well({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("rounded-2xl bg-sunken p-4", className)} {...props} />;
}

/** Kartın altındaki ince şerit: toplam satırı, sayfalama, not */
export function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3.5 text-[13px] text-ink-mute", className)}
      {...props}
    />
  );
}
