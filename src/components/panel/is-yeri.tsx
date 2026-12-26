"use client";

import { createContext, type ReactNode, use } from "react";

import type { IsYeri } from "@/lib/branch-features";

/**
 * Sayfanın iş yeri (docs/DIL.md › Mağazanın sözü): örnekler ve yer tutucular kafede bugünkü gibi, mağazada kafeye özgü söz
 * olmadan. Sağlayıcı sayfadadır, kabukta değil (para-sayfasi.tsx'teki neden); verilmeyen yerde kafe
 */
const Kapsam = createContext<IsYeri>("kafe");

export function IsYeriSaglayici({ deger, children }: { deger: IsYeri; children?: ReactNode }) {
  return <Kapsam value={deger}>{children}</Kapsam>;
}

export const useIsYeri = (): IsYeri => use(Kapsam);
