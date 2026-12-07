import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Düğmeler: biçim AsilPOS tasarım kitinden (DESIGN.md §5.1; hepsi tam hap, devre dışı %40), renk AsilPOS'tan (kasa
 * deposu `ui/Button.tsx`: ana eylem mürekkep hap, ikonu turuncu halkada).
 * primary   mürekkep dolgu, beyaz yazı (koyuda ters: beyaz dolgu, mürekkep yazı), yumuşak gölge; solda ikon varsa
 *           turuncu dairenin içinde (AsilPOS'un ok halkası): sayfadaki tek ana eylem (kaydet, ekle)
 * secondary beyaz, koyu yazı, ince halka; solda ikon varsa gri dairede: ikincil eylem (dışa aktar, filtre)
 * outline   beyaz + ince halka, ikon dairesiz (toplu içe aktar)
 * ghost     zeminsiz: satır içi ve araç çubuğu eylemleri
 * dark      koyu mürekkep: onay ve uygula (Onayla, Filtreleri uygula)
 * accent    yumuşak turuncu zemin, koyu turuncu yazı (AsilPOS "soft"; kitin "Soft"u: Kaydet ve bitir)
 * neutral   açık gri: vazgeç
 * danger    kırmızı: geri alınamaz eylem (sil)
 */
type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "accent" | "dark" | "neutral";
type Size = "xs" | "sm" | "md" | "lg" | "icon" | "icon-sm";

const variantClass: Record<Variant, string> = {
  primary: "bg-primary font-semibold text-on-primary shadow-glow hover:bg-primary-hover dark:shadow-none",
  secondary: "bg-surface text-ink ring-1 ring-inset ring-line-strong hover:bg-sunken",
  outline: "bg-surface text-ink ring-1 ring-inset ring-line-strong hover:bg-sunken",
  ghost: "text-ink-mute hover:bg-panel hover:text-ink dark:hover:bg-surface",
  dark: "bg-ink text-on-solid hover:bg-ink/85",
  accent: "bg-accent-soft text-accent-ink hover:brightness-[0.97] dark:hover:brightness-110",
  neutral: "bg-sunken text-ink hover:bg-panel-deep",
  danger: "bg-bad text-on-solid hover:brightness-95",
};

/**
 * Soldaki ikon (metinli düğmede ilk öğe olan svg) dairenin içinde: ana düğmede turuncu daire mürekkep ikon, ikincilde gri
 * daire. md ve lg boyda 28px, sm'de 24px; düğmenin sol boşluğu daireye göre daralır. Öteki türlerde ikon düz durur.
 */
// Tailwind sınıfları kaynakta düz yazılı olmalı (derleyici metni tarar): parçalardan kurulmaz
const ICON_DOT =
  "[&>svg:first-child:not(:only-child)]:box-content [&>svg:first-child:not(:only-child)]:shrink-0 [&>svg:first-child:not(:only-child)]:rounded-full";
const iconDotVariant: Partial<Record<Variant, string>> = {
  primary: "[&>svg:first-child:not(:only-child)]:bg-accent [&>svg:first-child:not(:only-child)]:text-on-accent",
  secondary: "[&>svg:first-child:not(:only-child)]:bg-sunken",
};
const iconDotSize: Partial<Record<Size, string>> = {
  sm: "has-[>svg:first-child:not(:only-child)]:pl-1 [&>svg:first-child:not(:only-child)]:p-1",
  md: "has-[>svg:first-child:not(:only-child)]:pl-1.5 [&>svg:first-child:not(:only-child)]:p-1.5",
  lg: "has-[>svg:first-child:not(:only-child)]:pl-2 [&>svg:first-child:not(:only-child)]:p-1.5",
};

// Dokunmatik ekranda (pointer-coarse) her boyut en az 44px dokunma alanı. Kitin düğmesi 40px (md)
const sizeClass: Record<Size, string> = {
  xs: "h-7 pointer-coarse:h-11 px-3 text-xs gap-1 rounded-full",
  sm: "h-8 pointer-coarse:h-11 px-3.5 text-[13px] gap-1.5 rounded-full",
  md: "h-10 pointer-coarse:h-11 px-4 text-sm gap-2 rounded-full",
  lg: "h-11 px-5 text-[15px] gap-2 rounded-full",
  icon: "size-10 pointer-coarse:size-11 rounded-full",
  "icon-sm": "size-8 pointer-coarse:size-11 rounded-full",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(
    "inline-flex shrink-0 cursor-pointer items-center justify-center font-medium whitespace-nowrap transition-[color,background-color,box-shadow,transform,filter] active:scale-[0.98]",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas dark:focus-visible:ring-offset-panel",
    "disabled:pointer-events-none disabled:opacity-40",
    variantClass[variant],
    sizeClass[size],
    iconDotVariant[variant] && iconDotSize[size] && cn(ICON_DOT, iconDotVariant[variant], iconDotSize[size]),
    className,
  );
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />;
}

export function ButtonLink({
  href,
  variant = "outline",
  size = "md",
  className,
  children,
  prefetch,
  ...props
}: Omit<ComponentProps<typeof Link>, "href"> & {
  href: string;
  variant?: Variant;
  size?: Size;
  children: ReactNode;
}) {
  return (
    <Link href={href} prefetch={prefetch} className={buttonClass(variant, size, className)} {...props}>
      {children}
    </Link>
  );
}

const ICON_BUTTON_TONES = {
  default: "text-ink-mute hover:bg-panel hover:text-ink",
  danger: "text-bad hover:bg-bad-soft",
} as const;

/** Satır eylemi sınıfı (kitin tablo satırı sonundaki yuvarlak ikon eylemleri): 32px daire, dokunmatikte 44px */
export function iconButtonClass(tone: keyof typeof ICON_BUTTON_TONES = "default", className?: string) {
  return cn(
    "inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface ring-1 ring-inset ring-line-strong transition-colors pointer-coarse:size-11",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:pointer-events-none disabled:opacity-40",
    ICON_BUTTON_TONES[tone],
    className,
  );
}

/**
 * Satır eylemi: beyaz, yuvarlak ikon düğmesi (göz, kalem, çöp).
 * `label` hem erişilebilir ad hem ipucu olur. `tone="danger"` silme gibi eylemler için kırmızı ikon.
 */
export function IconButton({
  label,
  tone = "default",
  className,
  type = "button",
  children,
  ...props
}: ComponentProps<"button"> & { label: string; tone?: keyof typeof ICON_BUTTON_TONES }) {
  return (
    <button type={type} aria-label={label} title={label} className={iconButtonClass(tone, className)} {...props}>
      {children}
    </button>
  );
}

/** IconButton görünümünde sayfa bağlantısı (satırdan ayrıntıya git) */
export function IconLink({
  href,
  label,
  className,
  children,
  prefetch,
}: {
  href: string;
  label: string;
  className?: string;
  children: ReactNode;
  prefetch?: boolean;
}) {
  return (
    <Link href={href} prefetch={prefetch} aria-label={label} title={label} className={iconButtonClass("default", className)}>
      {children}
    </Link>
  );
}
