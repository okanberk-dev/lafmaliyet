import "server-only";

import { headers } from "next/headers";

import { actionErrorEntry } from "@/lib/error-log";
import { kapaliSinifi } from "@/lib/veritabani-kapali";

import { reportError } from "./store";

/** Eylemin çağrıldığı sayfa: Referer (yalnız yolu kayda girer; src/lib/error-log.ts cleanPath) */
async function callerPage(): Promise<string | null> {
  try {
    return (await headers()).get("referer");
  } catch {
    return null;
  }
}

/**
 * `attempt()`'in yakaladığı beklenmeyen hata hata kaydına (docs/HATA-KAYDI.md).
 * `digest`: ekranda yazan kod ve numara ("P-900.483920"); kapalı veritabanının hatası kendi kodunu taşır (kaydın kapısı ona
 * bakar: store.ts), üstüne yazılmaz. Beklenmez, fırlatmaz; eylemin yanıtı gecikmez.
 */
export function reportActionError(err: unknown, digest?: string): void {
  void reportError(async () => {
    const e = actionErrorEntry(err, await callerPage());
    return e && digest && !kapaliSinifi(e.digest) ? { ...e, digest } : e;
  });
}
