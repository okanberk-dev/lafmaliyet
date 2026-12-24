"use client";

import { useRouter } from "next/navigation";
import { Fragment, type ReactNode } from "react";

/**
 * İçindekini bağlantıyla her gelişte baştan kurar. Next son gezilen sayfaları açık tutar (cacheComponents): aynı adrese yeniden
 * gelince bileşen eski durumuyla döner, sunucunun yeni okuduğu değerler ilk durumunu onlardan alan ekrana işlemez. Tarayıcının
 * geri ve ileri düğmesinde ekran bırakıldığı gibi kalır (node_modules/next/dist/docs › use-router › bfcacheId)
 */
export function HerGeliste({ children }: { children: ReactNode }) {
  const { bfcacheId } = useRouter();
  return <Fragment key={bfcacheId}>{children}</Fragment>;
}
