"use client";

import { useEffect } from "react";

import { KABUK_DEPOSU } from "@/lib/perakende/okutma-kabugu-adi";

/** Bağlantı yokken açılan okutma sayfası, dosyaları ve belge bilgileri telefondan silinir; bekleyen okutmalar kalır (sayim-depo.ts) */
export async function kabuguSil(): Promise<void> {
  try {
    await caches.delete(KABUK_DEPOSU);
  } catch {
    // depo kapalı
  }
}

/**
 * Giriş sayfasında: çıkış, süresi dolan ve başka yerden kapatılan oturum hep oraya düşer. Çıkış düğmesi silmez: bağlantı yokken
 * çıkılamaz, kişi oturumda kalır ve okutma sayfası açılmayı sürdürmelidir
 */
export function KabukSil() {
  useEffect(() => void kabuguSil(), []);
  return null;
}
