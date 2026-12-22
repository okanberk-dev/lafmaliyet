"use client";

import { useSayfaDili } from "@/components/dil/dil-saglayici";

import { girisMetin } from "./giris-metin";

/** Giriş çerçevesinin sabit yazıları: çerçeve önceden çizilir (Türkçe), sayfa başka dildeyse açılınca o dile geçer */
export function KabukYazisi({ k }: { k: "panel" | "konsolAdi" | "ortakCihaz" }): string {
  return girisMetin(useSayfaDili())[k];
}
