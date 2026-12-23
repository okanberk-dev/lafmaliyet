"use client";

import { useCallback } from "react";

import { useIstekDili } from "@/components/dil/dil-saglayici";
import { hataGoster } from "@/lib/perakende/urun-metin";
import type { SubeDili } from "@/lib/sube-tipi";

/** Eylemin ret cümlesini mağaza ekranının dilinde veren işlev (`hataGoster`; eylem isteğin dilinde döndürür) */
export function useHataMetni(): (metin: string, dil: SubeDili | string | null | undefined) => string {
  const istekDil = useIstekDili();
  return useCallback((metin, dil) => hataGoster(metin, dil, istekDil), [istekDil]);
}
