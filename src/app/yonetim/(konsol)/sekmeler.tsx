"use client";

import { Gauge, KeyRound, ShieldCheck, Store, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { useMetin } from "@/components/dil/dil-saglayici";
import { konsolMetin } from "@/lib/yonetim-metin";
import { cn } from "@/lib/utils";
import { KONSOL_SEKMELERI, sekmeAcik } from "@/lib/yonetim-host";

/**
 * Konsolun bölümleri: geniş ekranda (1024 px ve üstü) sol ray, dar ekranda altta sekme çubuğu. Ray AsilPOS Pano'nun
 * rayı: seçili bölümün zemini yok, simgesi turuncu, adı kalın mürekkep; alt çubukta seçili bölümün simgesi mürekkep
 * hapta. Seçim aria-current ile de söylenir (renk tek başına anlam taşımaz). Şubenin işlem sayfasında ve şube açma
 * sihirbazında Şubeler ve kasalar seçili. Kabuk bunu Suspense içinde çizer: /yonetim/sube/[id] dinamik yolunda
 * usePathname ön çizimde bilinmez (Next 16 cacheComponents; node_modules/next/dist/docs › use-pathname), o sırada
 * seçimsiz aynı liste görünür
 */
export function KonsolSekmeleri() {
  return <SekmeListesi yol={usePathname()} />;
}

/**
 * Ön çizimin yedeği: aynı bölümler, seçili bölüm yok. Türkçedir (önceden çizilir, kişiyi bilmez); sayfanın dili başkaysa
 * (boyamadan önceki betik, src/lib/dil/cerez.ts) adlar yer tutar ama görünmez
 */
export function KonsolSekmeleriYedek() {
  return (
    <div className="contents [[lang=en]_&]:invisible">
      <SekmeListesi yol={null} />
    </div>
  );
}

const SIMGE: Record<(typeof KONSOL_SEKMELERI)[number]["href"], LucideIcon> = {
  "/yonetim": Gauge,
  "/yonetim/subeler": Store,
  "/yonetim/yoneticiler": ShieldCheck,
  "/yonetim/lisans": KeyRound,
};

/** Bölümün katalogdaki adı (Türkçesi KONSOL_SEKMELERI ile aynı: tests/dil-kabuk.test.ts) */
const SEKME: Record<(typeof KONSOL_SEKMELERI)[number]["href"], keyof typeof konsolMetin.tr.sekme> = {
  "/yonetim": "genel",
  "/yonetim/subeler": "subeler",
  "/yonetim/yoneticiler": "yoneticiler",
  "/yonetim/lisans": "lisans",
};

function SekmeListesi({ yol }: { yol: string | null }) {
  const m = useMetin(konsolMetin);
  return (
    <>
      <nav aria-label={m.bolumler} className="hidden flex-col gap-0.5 p-3 lg:flex">
        <p className="px-3 pt-1 pb-2 text-[11px] font-semibold tracking-[0.08em] text-ink-mute uppercase">{m.kisa}</p>
        {KONSOL_SEKMELERI.map((s) => {
          const acik = yol !== null && sekmeAcik(s.href, yol);
          const Simge = SIMGE[s.href];
          return (
            <Link
              key={s.href}
              href={s.href}
              aria-current={acik ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none",
                acik ? "font-semibold text-ink" : "font-medium text-ink-mute hover:bg-sunken hover:text-ink",
              )}
            >
              <Simge className={cn("size-[18px] shrink-0", acik ? "text-accent" : "text-ink-mute")} strokeWidth={acik ? 2 : 1.75} aria-hidden="true" />
              <span className="truncate">{m.sekme[SEKME[s.href]].ad}</span>
            </Link>
          );
        })}
      </nav>
      <nav
        aria-label={m.bolumler}
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-card-line bg-sidebar px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] lg:hidden"
      >
        {KONSOL_SEKMELERI.map((s) => {
          const acik = yol !== null && sekmeAcik(s.href, yol);
          const Simge = SIMGE[s.href];
          return (
            <Link
              key={s.href}
              href={s.href}
              aria-current={acik ? "page" : undefined}
              aria-label={m.sekme[SEKME[s.href]].ad}
              className={cn(
                "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] leading-4 transition-colors focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none",
                acik ? "font-semibold text-ink" : "font-medium text-ink-mute hover:text-ink",
              )}
            >
              <span className={cn("flex h-7 w-12 items-center justify-center rounded-full", acik ? "bg-ink text-on-solid" : "")}>
                <Simge className="size-[18px]" strokeWidth={acik ? 2 : 1.75} aria-hidden="true" />
              </span>
              <span className="max-w-full truncate" aria-hidden="true">
                {m.sekme[SEKME[s.href]].kisa}
              </span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
