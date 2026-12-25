"use client";

import type { ReactNode } from "react";

import { yukleniyorMetin } from "@/lib/dil/yukleniyor-metin";

import { useSayfaDili } from "./dil-saglayici";

/**
 * Suspense iskeletinin dış kabı. İskelet önceden çizilir ve kişiyi bilmez: ekran okuyucudaki adı sunucuda Türkçe, sayfa
 * içi geçişte sayfanın dilinde (`<html lang>`). Adres çubuğundan açılışta React iskelete dokunmadan içerik gelir; o kopyanın
 * adını boyamadan önceki betik düzeltir (src/lib/dil/cerez.ts › DIL_SCRIPT)
 */
export function Yukleniyor({ className, children }: { className?: string; children?: ReactNode }) {
  return (
    <div aria-busy="true" aria-label={yukleniyorMetin(useSayfaDili()).etiket} className={className}>
      {children}
    </div>
  );
}
