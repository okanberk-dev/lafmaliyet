"use client";

import type { ReactNode } from "react";

import { useDil } from "@/components/dil/dil-saglayici";

/** Ondalık kısım yazımın dilinden: Türkçede virgülden, İngilizcede noktadan sonrası ("12,500 ₺"nin 500'ü ondalık değildir) */
const ONDALIK = { tr: /^(.*\d)(,\d+)(\D*)$/, en: /^(.*\d)(\.\d+)(\D*)$/ };

/**
 * Büyük rakam: koyu temada kuruş / ondalık kısmı küçük ve soluk ("11.516" büyük, ",77" küçük gri; docs/KOYU-TEMA.md).
 * Yalnız düz metin bölünür ("11.516,77 ₺", "%26,7"); ondalıksız rakam ve React öğesi olduğu gibi döner. Açık temada
 * metin tek parça çizilir: parçalara bölmek virgülün harf aralığını (kerning) değiştirip açık temayı kaydırıyordu. Bu
 * yüzden iki kopya var, her temada biri `display: none` (ekran okuyucu ve kopyalama yalnız görüneni alır).
 */
export function Figure({ children }: { children: ReactNode }) {
  const dil = useDil();
  if (typeof children !== "string") return children;
  const m = ONDALIK[dil].exec(children);
  if (!m) return children;
  return (
    <>
      <span className="dark:hidden">{children}</span>
      <span className="hidden dark:inline">
        {m[1]}
        <span className="text-[0.62em] font-normal tracking-normal text-ink-faint">{m[2]}</span>
        {m[3]}
      </span>
    </>
  );
}
