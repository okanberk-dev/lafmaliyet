"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Pencere açıkken başka sayfaya geçilirse Next önceki sayfayı saklar (<Activity>): etkileri temizlenir ama belgede kalır. Açık kalan
 * modal <dialog> o zaman görünmediği hâlde yeni sayfanın bütün dokunuşlarını keser. Kanca pencereyi yalnız tarayıcıda kapatır, sayfanın
 * açık/kapalı durumuna dokunmaz: sayfaya dönünce pencerenin kendi açılış etkisi onu yazılanlarla yeniden açar.
 *
 * Dönen değer doğruyken gelen `close` olayı kişinin kapatması değildir; `onClose` bakar. Kapatma bir adım sonra yapılır: React'in
 * geliştirmedeki çift çalıştırması sayfayı gizlemiş sayılmaz.
 */
export function useGizlenenPencere(pencere: RefObject<HTMLDialogElement | null>): RefObject<boolean> {
  const gizlendi = useRef(false);
  useLayoutEffect(() => {
    const el = pencere.current;
    gizlendi.current = false;
    return () => {
      gizlendi.current = true;
      queueMicrotask(() => {
        if (gizlendi.current && el?.isConnected && el.open) el.close();
      });
    };
  }, [pencere]);
  return gizlendi;
}
