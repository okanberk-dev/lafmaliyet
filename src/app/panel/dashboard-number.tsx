"use client";

import { ParaCounter } from "@/components/ui/animated-counter";

/**
 * Genel bakış rakamları için kayan rakamlı sayaç (components/ui/animated-counter): değer değişince (ay, şube)
 * her basamak kendi çarkında döner; yazı seçili şubenin para biçimiyle aynı (`birim`; TRY "12.500 ₺", KES "5.260 KES").
 * Ekran okuyucu yalnızca son değeri duyar; sunucu HTML'i ve hareket azaltma tercihinde rakam hareketsiz yazılır. Değer
 * yoksa "–".
 */
export function CountUp({ value, birim }: { value: number | null | undefined; birim: string }) {
  return <ParaCounter value={value} birim={birim} />;
}
