"use client";

/**
 * Anı okuyanın saatiyle ve şubenin yerel biçimiyle yazar (KP-48a; tarih istemcide biçimlenir: sunucunun saat dilimi
 * telefonunkinden farklı olabilir)
 */
export function Zaman({ iso, yerel, saatli = true }: { iso: string; yerel: string; saatli?: boolean }) {
  const d = new Date(iso);
  const metin = Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString(yerel, saatli ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", year: "numeric" });
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {metin}
    </time>
  );
}
