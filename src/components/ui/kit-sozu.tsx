"use client";

import type { ReactNode } from "react";

import { useKitMetni } from "./kit-dili";
import type { kitMetin } from "./kit-metin";

/*
 * Sunucuda da çizilen parçaların (Notice, tablo başlığı, etkinlik satırı) dile bağlı sözleri: sunucu bileşeni bağlamı
 * okuyamaz, sözü bu küçük istemci bileşenleri yazar
 */

type Kit = typeof kitMetin.tr;

/** Kitin tek sözü */
export function KitSozu({ k }: { k: { [K in keyof Kit]: Kit[K] extends string ? K : never }[keyof Kit] }): string {
  return useKitMetni()[k];
}

/** Tablo başlığının sıralama sözü (ekran okuyucuya) */
export function SiralaSozu({ yon }: { yon: "artan" | "azalan" | "yok" }): string {
  return useKitMetni().sirala[yon];
}

/** Katlanan uyarıların sayısı: "+2 uyarı daha" */
export function KatlananSozu({ n, sessiz }: { n: number; sessiz: boolean }): string {
  const m = useKitMetni();
  return sessiz ? m.notDaha(n) : m.uyariDaha(n);
}

/** Uyarı kümesinin kabı; adı verilmemişse "Uyarılar" */
export function UyariKumesi({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  const m = useKitMetni();
  return (
    <section aria-label={label ?? m.uyarilar} className={className}>
      {children}
    </section>
  );
}

/** Satırın önem noktası; adı verilmemişse rengine göre */
export function OnemNoktasi({ acil, label, className }: { acil: boolean; label?: string; className?: string }) {
  const m = useKitMetni();
  return <span role="img" aria-label={label ?? (acil ? m.acil : m.onemli)} className={className} />;
}
