import type { ReactNode } from "react";

import type { Dil } from "@/lib/dil";
import { istekDili } from "@/server/dil";

import { DilSaglayici } from "./dil-saglayici";

/**
 * Çevrilmiş bölümün kökü (sunucu): istek anında çizilen bölümün (Suspense'in içi) en dışına konur, içindeki istemci
 * bileşenleri dili buradan okur. `dil` verilmezse isteğin dili; mağaza ekranı `magazaDili(sube)` verir. `kok` yalnız kabuk
 * adalarında ve girişten önceki sayfalarda (dil-saglayici.tsx)
 */
export async function DilKoku({ children, dil, kok }: { children: ReactNode; dil?: Dil; kok?: "oturum" | "giris" }) {
  const istek = await istekDili();
  return (
    <DilSaglayici dil={dil ?? istek} istek={istek} kok={kok}>
      {children}
    </DilSaglayici>
  );
}
