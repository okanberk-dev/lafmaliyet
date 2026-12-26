import "server-only";

import type { ReactNode } from "react";

import type { BranchScope } from "@/lib/branches";
import { sayfaIsYeri } from "@/server/ekran-tipi";

import { IsYeriSaglayici } from "./is-yeri";

/**
 * Sayfanın iş yeri (docs/DIL.md › Mağazanın sözü): içindeki istemci bileşenleri örneklerini `useIsYeri()` ile seçer. Sayfanın
 * Suspense'i içinde durur (seçili şubeyi çerezden okur). `kapsam`: sayfa verisini `withBranchScope(k, …)` ile okuyorsa aynı
 */
export async function SayfaIsYeri({ kapsam, children }: { kapsam?: BranchScope; children?: ReactNode }) {
  return <IsYeriSaglayici deger={await sayfaIsYeri(kapsam)}>{children}</IsYeriSaglayici>;
}
