import type { ReactNode } from "react";

import { AsilPosMark } from "@/components/brand";
import { GirisDili } from "@/components/dil/dil-secimi";

import type { EpostaMarkasi } from "@/lib/eposta-marka";

import { KabukYazisi } from "./kabuk-yazisi";

/**
 * Giriş ve parola belirleme sayfalarının çerçevesi (29 Kasım 2026, AsilPOS'un renkleri): sis zemin (koyuda sitenin gecesi),
 * üstte çok hafif turuncu hale; gece karosunda AsilPOS işareti (ürünün yüzü; AsilPOS Uzaktan'ın girişi gibi) ve altında ad, ortada saç telli kart, altta kısa not. Telefonda
 * kart üstten başlar, büyük ekranda ortalanır. `ad`: işaretin altındaki ad (Yönetim konsolunun girişi "Yönetim
 * konsolu" der). `dilDugmesi`: girişten önceki sayfalarda TR | EN (bu cihazın giriş dili; docs/DIL.md)
 */
export function AuthShell({ children, ad = "panel", dilDugmesi = false }: { children: ReactNode; ad?: "panel" | "konsolAdi"; dilDugmesi?: boolean }) {
  return (
    <div className="group/giris relative isolate flex min-h-dvh flex-col items-center bg-canvas px-4 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:justify-center sm:py-12">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[60vh] bg-[radial-gradient(60%_70%_at_50%_0%,rgb(255_90_31/0.10),transparent_72%)] dark:bg-[radial-gradient(60%_70%_at_50%_0%,rgb(255_90_31/0.14),transparent_72%)]" />
      <header className="mb-7 flex flex-col items-center gap-3">
        <span role="img" aria-label="AsilPOS" className="flex size-16 items-center justify-center rounded-[20px] bg-[radial-gradient(120%_120%_at_50%_18%,#2a2f33_0%,#0d1012_55%,#050607_100%)] shadow-[0_1px_2px_rgb(13_16_18/0.22),0_16px_32px_-14px_rgb(13_16_18/0.5),inset_0_0_0_1px_rgb(255_255_255/0.08)] dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1)]">
          <AsilPosMark className="size-[58%] text-[#eef0ec]" r={1.7} />
        </span>
        <p className="text-sm font-semibold text-ink-mute">
          <KabukYazisi k={ad} />
        </p>
        {dilDugmesi ? <GirisDili /> : null}
      </header>
      <main className="w-full max-w-[460px]">{children}</main>
      <footer className="mt-6 flex flex-col items-center gap-0.5 text-center text-[13px] text-ink-mute">
        <p>
          <KabukYazisi k="ortakCihaz" />
        </p>
        <a href="https://laffogato.net" className="inline-flex min-h-11 items-center px-1 font-semibold text-ink underline underline-offset-2 group-has-[[data-marka=asil]]/giris:hidden">
          laffogato.net
        </a>
      </footer>
    </div>
  );
}

/**
 * Hesabı bilinen giriş sayfası (davet, parola yenileme, iki adımlı kurulum): mağazaya ya da yurt dışı şubesine bağlı hesapta
 * çerçevenin altındaki kafe sitesi bağlantısı gizlenir. Çerçeve önceden çizilir, hesabı bilmez: işareti sayfanın içi koyar
 */
export function HesapMarkasi({ marka }: { marka: EpostaMarkasi }) {
  return marka === "asil" ? <span hidden data-marka="asil" /> : null;
}
