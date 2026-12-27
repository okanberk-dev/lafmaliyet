"use client";

import { useEffect } from "react";

/**
 * Pencere sayfadan kalktı ve odak onu açan öğeye verildi (o öğe kaldıysa): `window`'a gönderilir. Okutma kutusu odağı bununla
 * geri alır (components/barkod/okutma-kutusu.tsx): sunucuyu beklerken düğmesi kapanan pencerede odak zaten boşluktadır,
 * kapanışta odağın kaçtığını bildiren olay gelmez
 */
export const PENCERE_KAPANDI = "pencere-kapandi";

export const pencereKapandi = () => window.dispatchEvent(new Event(PENCERE_KAPANDI));

/** `ui/dialog.tsx` kullanmayan pencerenin (panel araması, telefon menüsü, asistan) içine konur: pencere sayfadan kalkınca haber verir */
export function PencereKapaninca() {
  useEffect(() => () => queueMicrotask(pencereKapandi), []);
  return null;
}
