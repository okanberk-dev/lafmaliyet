import "./konsol.css";

import { ExternalLink, LogOut } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { HesapDili } from "@/components/dil/dil-secimi";
import { DilSorusu } from "@/components/dil/dil-sorusu-sunucu";
import { AsilPosTile } from "@/components/brand";
import { konsolMetin } from "@/lib/yonetim-metin";
import { buttonClass } from "@/components/ui/button";
import { panelBaglantilari, YONETIM_YOLU } from "@/lib/yonetim-host";
import { yonetimCikisAction } from "@/server/actions/yonetim-giris";
import { requireYonetim } from "@/server/auth/dal";
import { istekDili } from "@/server/dil";

import { GorunumSecimi, KisiMenusu } from "./kabuk";
import { KonsolSekmeleri as Sekmeler, KonsolSekmeleriYedek } from "./sekmeler";

export const metadata: Metadata = {
  // dil-sabit: Türkçe kalıp; çevrilmiş sayfa başlığını kendi dilinde tam verir (sayfaBasligi, src/server/dil.ts)
  title: { default: "Yönetim konsolu", template: "%s · Yönetim konsolu" },
  robots: { index: false, follow: false },
};

/**
 * Yönetim konsolunun kabuğu (docs/planlar/yonetim-konsolu.md › K-A, › 10 Aralık 2026): panelin kabuğunu (menü,
 * asistan, şube seçici) almaz. AsilPOS Pano dili: üstte ince çubuk (AsilPOS işareti, "Yönetim konsolu"; sağda kişi,
 * görünüm, "Asil yönetim paneline git" ve Çıkış), geniş ekranda solda bölümlerin rayı; 1024 px altında üst şerit, kişi
 * menüsü ve altta sekme çubuğu. Kişi satırı requireYonetim ister; sayfalar da ayrıca ister (layout sayfa geçişinde
 * yeniden koşmaz, ona güvenilmez).
 */
export default function KonsolLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-component="yonetim-kabuk" className="min-h-dvh bg-background text-foreground">
      <Suspense fallback={null}>
        <IcerigeGec />
      </Suspense>
      <header className="sticky top-0 z-40 border-b border-card-line bg-sidebar pt-[env(safe-area-inset-top)]">
        <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6 lg:px-5">
          <Link
            href={YONETIM_YOLU}
            className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-full focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none"
          >
            <AsilPosTile className="size-8" />
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[15px] font-semibold tracking-tight text-ink">
                {/* Ad istek anında gelir; satırın yeri boşken de aynı */}
                <Suspense fallback={<>&nbsp;</>}>
                  <KonsolAdi />
                </Suspense>
              </span>
              <span className="block truncate text-[11px] font-medium text-ink-mute max-sm:hidden">AsilPOS</span>
            </span>
          </Link>
          <Suspense fallback={<div aria-hidden className="h-9 w-16 animate-pulse rounded-full bg-sunken lg:w-96" />}>
            <DilKoku kok="oturum">
              <Kisi />
            </DilKoku>
          </Suspense>
        </div>
      </header>
      <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="lg:min-h-[calc(100dvh-3.5rem)] lg:border-r lg:border-card-line lg:bg-sidebar">
          <div className="lg:sticky lg:top-14 lg:max-h-[calc(100dvh-3.5rem)] lg:overflow-y-auto">
            {/* Dinamik yolda (/yonetim/sube/[id]) usePathname ön çizimde bilinmez: Suspense olmadan derleme durur */}
            <Suspense fallback={<KonsolSekmeleriYedek />}>
              <KonsolSekmeleri />
            </Suspense>
          </div>
        </aside>
        <main
          id="icerik"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1120px] min-w-0 px-4 pt-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] outline-none sm:px-6 lg:px-8 lg:pt-8 lg:pb-12"
        >
          <Suspense fallback={null}>
            <KisininDilSorusu />
          </Suspense>
          {children}
        </main>
      </div>
    </div>
  );
}

/** Önceden çizilen bölümde dile bağlı metin durmaz (docs/DIL.md › Çizim kuralları) */
async function IcerigeGec() {
  return (
    <a
      href="#icerik"
      className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:rounded-full focus:bg-ink focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-on-solid"
    >
      {konsolMetin(await istekDili()).icerigeGec}
    </a>
  );
}

/** Konsolun girişinde dil düğmesini kullanan kişiye bir kez (docs/DIL.md) */
async function KisininDilSorusu() {
  return <DilSorusu kisi={await requireYonetim()} konsol />;
}

async function KonsolSekmeleri() {
  return (
    <DilKoku>
      <Sekmeler />
    </DilKoku>
  );
}

async function KonsolAdi() {
  return konsolMetin(await istekDili()).ad;
}

/**
 * Kişinin adı, görünüm, panele bağlantı ve konsoldan çıkış (yalnız konsol çerezi silinir). Geniş ekranda üst çubukta
 * yan yana; dar ekranda adın baş harfleri bir menü açar, içinde aynı bağlantı ve aynı Çıkış formu
 */
async function Kisi() {
  const m = konsolMetin(await istekDili());
  const me = await requireYonetim();
  const ladmin = panelBaglantilari().ladmin;
  const panelBaglantisi = (genis: boolean) => (
    <a href={ladmin} className={buttonClass("ghost", "sm", genis ? undefined : "w-full justify-start")}>
      <ExternalLink className="size-3.5" aria-hidden />
      {m.paneleGit}
    </a>
  );
  const cikis = (genis: boolean) => (
    <form action={yonetimCikisAction}>
      <button type="submit" className={buttonClass("secondary", "sm", genis ? undefined : "w-full")}>
        <LogOut className="size-3.5" aria-hidden />
        {m.cikis}
      </button>
    </form>
  );
  return (
    <>
      <div className="hidden min-w-0 items-center gap-2 lg:flex">
        <span className="max-w-[14rem] truncate text-[13px] text-ink-mute" title={me.email}>
          {me.name}
        </span>
        <GorunumSecimi kisa />
        <HesapDili deger={me.locale ?? null} konsol varsayilanli={false} kisa />
        {panelBaglantisi(true)}
        {cikis(true)}
      </div>
      <div className="lg:hidden">
        <KisiMenusu ad={me.name} email={me.email} dil={me.locale ?? null}>
          {panelBaglantisi(false)}
          {cikis(false)}
        </KisiMenusu>
      </div>
    </>
  );
}
