"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

/*
 * Kapanmış pencerelerin yeniden açılması. Chrome, arada dokunma olmadan üst üste açılmış pencereleri tek Esc ile birlikte kapatabilir;
 * sayfa gizlenince de pencereleri aşağıdaki kanca kapatır. İki durumda da pencereler İLK AÇILIŞ SIRASIYLA açılır: React içtekinin
 * etkisini önce çalıştırır, sıraya bakılmasa onay, ait olduğu pencerenin arkasında kalırdı.
 */
let sayac = 0;
const acilisSirasi = new WeakMap<HTMLDialogElement, number>();
const kuyruk = new Map<HTMLDialogElement, () => void>();
let zamanlayici: ReturnType<typeof setTimeout> | null = null;

/** Pencere açıldı (showModal'dan hemen sonra) */
export function pencereAcildi(el: HTMLDialogElement): void {
  acilisSirasi.set(el, ++sayac);
}

export function siraylaYenidenAc(el: HTMLDialogElement, ac: () => void): void {
  kuyruk.set(el, ac);
  zamanlayici ??= setTimeout(() => {
    zamanlayici = null;
    const sirali = [...kuyruk].sort(([a], [b]) => (acilisSirasi.get(a) ?? 0) - (acilisSirasi.get(b) ?? 0));
    kuyruk.clear();
    for (const [, ac] of sirali) ac();
  }, 0);
}

/**
 * Pencere açıkken başka sayfaya geçilirse Next önceki sayfayı saklar (<Activity>): etkileri temizlenir ama belgede kalır. Açık kalan
 * modal <dialog> o zaman görünmediği hâlde yeni sayfanın bütün dokunuşlarını keser. Kanca pencereyi yalnız tarayıcıda kapatır, sayfanın
 * açık/kapalı durumuna dokunmaz; sayfa geri gelince (içeriği beklenen pencerede de: Suspense) yazılanlarla yeniden açar.
 *
 * `acik`: sayfa pencereyi şu an açık istiyor mu (gizliyken kapattıysa açılmaz). Dönen değer sayfa gizliyken ve pencere geri açılana
 * kadar doğrudur: o sırada gelen `close` olayı kişinin kapatması değildir (`onClose` bakar) ve pencerenin kendi açılış etkisi araya
 * girmez. Kapatma bir adım sonra yapılır: React'in geliştirmedeki çift çalıştırması sayfayı gizlemiş sayılmaz.
 */
export function useGizlenenPencere(pencere: RefObject<HTMLDialogElement | null>, acik = true): RefObject<boolean> {
  const gizlendi = useRef(false);
  const kapatildi = useRef(false);
  const istenen = useRef(acik);
  useLayoutEffect(() => {
    istenen.current = acik;
  }, [acik]);
  useLayoutEffect(() => {
    const el = pencere.current;
    let sayfada = true;
    if (!el || !kapatildi.current) gizlendi.current = false;
    else
      siraylaYenidenAc(el, () => {
        // Açılmayı beklerken sayfa yeniden gizlendi: sıradaki dönüş açar
        if (!sayfada) return;
        kapatildi.current = false;
        gizlendi.current = false;
        if (istenen.current && el.isConnected && !el.open) el.showModal();
      });
    return () => {
      sayfada = false;
      gizlendi.current = true;
      queueMicrotask(() => {
        if (!gizlendi.current || !el?.isConnected || !el.open) return;
        kapatildi.current = true;
        el.close();
      });
    };
  }, [pencere]);
  return gizlendi;
}
