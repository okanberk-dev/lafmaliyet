"use client";

import { ArrowLeft, BookOpen } from "lucide-react";
import { useEffect } from "react";

import { useSayfaDili } from "@/components/dil/dil-saglayici";
import { ButtonLink } from "@/components/ui/button";
import { kitMetin } from "@/components/ui/kit-metin";
import type { Dil } from "@/lib/dil";
import { markaMetin } from "@/lib/marka-metin";

/** Sekmenin adı: önceden çizilen sayfanınki kök düzenin Türkçe adıdır, Türkçede ona dokunulmaz (null) */
export const bulunamadiSekmesi = (dil: Dil): string | null => (dil === "tr" ? null : `${kitMetin(dil).adres.yok} · ${markaMetin(dil).panelAdi}`);

/** Bulunamayan adresin metni, düğmeleri ve sekmenin adı: sayfa önceden çizilir, dili tarayıcıda sayfanın dilinden gelir */
export function Bulunamadi() {
  const dil = useSayfaDili();
  const m = kitMetin(dil).adres;
  useEffect(() => {
    const ad = bulunamadiSekmesi(dil);
    if (!ad) return;
    const onceki = document.title;
    document.title = ad;
    return () => {
      // Sonraki sayfa adını çoktan yazdıysa ona dokunulmaz
      if (document.title === ad) document.title = onceki;
    };
  }, [dil]);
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
