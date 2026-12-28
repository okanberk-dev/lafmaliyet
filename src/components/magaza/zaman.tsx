"use client";

import { useSaatDilimi } from "@/components/dil/dil-saglayici";

/**
 * Anı şubenin saat dilimiyle ve yerel biçimiyle yazar (KP-48a; docs/MAGAZA-STOK.md › Mağazanın saati). Sayım gününden ve
 * saatinden tanınır: sunucunun saatiyle (UTC) yazılsaydı gece sayılan bir önceki günün sayımı görünürdü
 */
export function Zaman({ iso, yerel, saatli = true }: { iso: string; yerel: string; saatli?: boolean }) {
  const timeZone = useSaatDilimi();
  const d = new Date(iso);
  const metin = Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString(yerel, saatli ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone } : { day: "numeric", month: "short", year: "numeric", timeZone });
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {metin}
    </time>
  );
}
