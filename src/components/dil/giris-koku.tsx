import type { ReactNode } from "react";

import { gecerliDil } from "@/lib/dil";
import { girisDili } from "@/server/dil";

import { DilSaglayici } from "./dil-saglayici";

/**
 * Girişten önceki sayfanın kökü (Suspense'in içinde): bağlantının taşıdığı dil (`dil`, davet), yoksa bu cihazda seçilmiş
 * giriş dili, yoksa Türkçe
 */
export async function GirisKoku({ dil, children }: { dil?: string | string[] | null; children: ReactNode }) {
  const d = gecerliDil(dil) ? dil : await girisDili();
  return (
    <DilSaglayici dil={d} kok="giris">
      {children}
    </DilSaglayici>
  );
}
