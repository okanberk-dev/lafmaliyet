"use client";

import { useSyncExternalStore } from "react";

/**
 * Giriş sayfasındaki TR | EN düğmesi BU girişte kullanıldı mı (giriş formu bildirir: hesaba da sorulur; docs/DIL.md › Ortak
 * cihaz). Bellek sayfanındır: giriş sayfaları arasında (parola belirleme, kod adımı) durur. Giriş ve çıkış sayfayı
 * yenilemediği için oturumun kabuğu çizilince silinir (`DilSaglayici`, `kok="oturum"`): aynı sekmede sonraki kişiye geçmez
 */
let kullanildi = false;
const dinleyenler = new Set<() => void>();

const dinle = (f: () => void) => {
  dinleyenler.add(f);
  return () => {
    dinleyenler.delete(f);
  };
};

function yaz(v: boolean): void {
  if (kullanildi === v) return;
  kullanildi = v;
  dinleyenler.forEach((f) => f());
}

export const girisDiliSecildi = (): void => yaz(true);
export const girisDiliSeciminiUnut = (): void => yaz(false);

export const useGirisDiliSecildi = (): boolean =>
  useSyncExternalStore(
    dinle,
    () => kullanildi,
    () => false,
  );
