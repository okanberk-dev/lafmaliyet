"use client";

import { ChevronDown, Monitor, Moon, Sun } from "lucide-react";
import { useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";

import { AsilAvatar } from "@/components/brand";
import { dilMetin } from "@/components/dil/dil-metin";
import { useMetin } from "@/components/dil/dil-saglayici";
import { HesapDili } from "@/components/dil/dil-secimi";
import type { Dil } from "@/lib/dil";
import { temaAdi, temaMetin } from "@/lib/tema-metin";
import { konsolMetin } from "@/lib/yonetim-metin";
import { Dialog } from "@/components/ui/dialog";
import { readThemePref, saveThemePref, THEME_EVENT, THEME_KEY, THEME_OPTIONS, type ThemePref } from "@/lib/theme";
import { cn } from "@/lib/utils";

/*
 * Konsolun kabuğundaki istemci parçaları (kabuk: layout.tsx): görünüm seçimi ve dar ekranda kişi menüsü. Görünüm seçimi
 * panelinkiyle aynı depoyu kullanır (src/lib/theme.ts; seçim bu adreste ayrı saklanır), panelin kabuk bileşeni
 * alınmaz. Çıkış formu ve panel bağlantısı sunucuda çizilip menüye çocuk olarak gelir.
 */

const SIMGE = { sistem: Monitor, acik: Sun, koyu: Moon } as const;

function izle(degisti: () => void) {
  const depo = (e: StorageEvent) => {
    if (e.key === THEME_KEY || e.key === null) degisti();
  };
  window.addEventListener(THEME_EVENT, degisti);
  window.addEventListener("storage", depo);
  return () => {
    window.removeEventListener(THEME_EVENT, degisti);
    window.removeEventListener("storage", depo);
  };
}

/** Sunucuda ve hidrasyonda seçim bilinmez: o an hiçbir seçenek işaretli değil */
const sunucudaSecim = () => null;

function useGorunum(): ThemePref | null {
  return useSyncExternalStore(izle, readThemePref, sunucudaSecim);
}

/**
 * Görünüm: Sistem · Açık · Koyu (radyo grubu, ok tuşlarıyla). `kisa`: üst çubukta yalnız simgeler (adlar ekran
 * okuyucuda ve ipucunda); menüde adlarıyla
 */
export function GorunumSecimi({ kisa, className }: { kisa?: boolean; className?: string }) {
  const m = useMetin(temaMetin);
  const secim = useGorunum();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const simdiki = THEME_OPTIONS.findIndex((o) => o.value === secim);

  const tus = (e: KeyboardEvent<HTMLDivElement>) => {
    const adim = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!adim) return;
    e.preventDefault();
    const sonraki = (Math.max(0, simdiki) + adim + THEME_OPTIONS.length) % THEME_OPTIONS.length;
    saveThemePref(THEME_OPTIONS[sonraki]!.value);
    refs.current[sonraki]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={m.gorunum} onKeyDown={tus} className={cn("inline-grid grid-cols-3 gap-0.5 rounded-full bg-sunken p-0.5", className)}>
      {THEME_OPTIONS.map((o, i) => {
        const Simge = SIMGE[o.value];
        const acik = secim === o.value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={acik}
            aria-label={kisa ? temaAdi(o.value, m) : undefined}
            title={kisa ? temaAdi(o.value, m) : undefined}
            tabIndex={acik || (simdiki < 0 && i === 0) ? 0 : -1}
            onClick={() => saveThemePref(o.value)}
            className={cn(
              "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full text-[13px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none",
              kisa ? "min-w-11" : "px-3",
              acik ? "bg-ink text-on-solid" : "text-ink-mute hover:text-ink",
            )}
          >
            <Simge className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            {kisa ? null : <span>{temaAdi(o.value, m)}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Dar ekranda (1024 px altı) kişi menüsü: adın baş harfleri; açılınca ad, e-posta, görünüm, dil, panel bağlantısı ve Çıkış
 * (telefonda alttan açılan pencere)
 */
export function KisiMenusu({ ad, email, dil, children }: { ad: string; email: string; dil: Dil | null; children: ReactNode }) {
  const m = useMetin(konsolMetin);
  const tema = useMetin(temaMetin);
  const dilM = useMetin(dilMetin);
  const [acik, setAcik] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setAcik(true)}
        aria-haspopup="dialog"
        aria-expanded={acik}
        aria-label={m.hesapVeGorunum(ad)}
        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full py-1 pr-2 pl-1 text-ink-mute transition-colors hover:bg-sunken hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none"
      >
        <AsilAvatar name={ad} />
        <ChevronDown className="size-4" aria-hidden="true" />
      </button>
      <Dialog open={acik} onClose={() => setAcik(false)} title={ad} description={email} size="sm">
        <div className="space-y-5">
          <div>
            <p className="mb-2 text-[13px] font-medium text-ink-mute">{tema.gorunum}</p>
            <GorunumSecimi className="w-full" />
          </div>
          <div>
            <p className="mb-2 text-[13px] font-medium text-ink-mute">{dilM.dil}</p>
            <HesapDili deger={dil} konsol className="flex w-full" />
          </div>
          <div className="flex flex-col gap-2">{children}</div>
        </div>
      </Dialog>
    </>
  );
}
