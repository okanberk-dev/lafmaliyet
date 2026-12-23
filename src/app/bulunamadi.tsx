"use client";

import { ArrowLeft, BookOpen } from "lucide-react";

import { useSayfaDili } from "@/components/dil/dil-saglayici";
import { ButtonLink } from "@/components/ui/button";
import { kitMetin } from "@/components/ui/kit-metin";

/** Bulunamayan adresin metni ve düğmeleri: sayfa önceden çizilir, dili tarayıcıda sayfanın dilinden gelir */
export function Bulunamadi() {
  const m = kitMetin(useSayfaDili()).adres;
  return (
    <>
      <h1 className="font-display text-3xl font-bold tracking-tight text-balance text-ink">{m.yok}</h1>
      <p className="max-w-sm text-pretty text-ink-mute">{m.yokMetni}</p>
      <div className="mt-2 flex w-full max-w-xs flex-col gap-2 sm:w-auto sm:max-w-none sm:flex-row">
        <ButtonLink href="/panel" variant="primary" size="lg">
          <ArrowLeft size={16} aria-hidden="true" /> {m.panele}
        </ButtonLink>
        <ButtonLink href="/menu" variant="secondary" size="lg">
          <BookOpen size={16} aria-hidden="true" /> {m.menuye}
        </ButtonLink>
      </div>
    </>
  );
}
