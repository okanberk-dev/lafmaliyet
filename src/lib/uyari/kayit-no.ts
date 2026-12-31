import type { UyariKodu } from "./uyari-metin";

/** Altı haneli kayıt numarası: sözle söylenir, aynı günün hatalarında karışmayacak kadar seyrek yinelenir */
export function yeniKayitNo(): string {
  const r = new Uint32Array(1);
  crypto.getRandomValues(r);
  return String(100_000 + (r[0] % 900_000));
}

/**
 * Hata kaydının `digest` sütununa yazılan biçim (süzgeci: src/lib/error-log.ts › sanitizeEntry). Metin kataloğu bu dosyaya
 * girmez: tarayıcı hatalarını gönderen kod her sayfada yüklenir
 */
export const uyariDigesti = (kod: UyariKodu, kayit: string): string => `${kod}.${kayit}`;
