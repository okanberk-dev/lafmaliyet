"use client";

import { useEffect } from "react";

import { KABUK_DEPOSU } from "@/lib/perakende/okutma-kabugu";

/** Bağlantı yokken açılan okutma sayfası, dosyaları ve belge bilgileri telefondan silinir; bekleyen okutmalar kalır (sayim-depo.ts) */
export async function kabuguSil(): Promise<void> {
  try {
    await caches.delete(KABUK_DEPOSU);
  } catch {
    // depo kapalı
  }
}

/** Giriş sayfasında: süresi dolan ya da başka yerden kapatılan oturumda çıkış düğmesine basılmaz */
export function KabukSil() {
  useEffect(() => void kabuguSil(), []);
  return null;
}
