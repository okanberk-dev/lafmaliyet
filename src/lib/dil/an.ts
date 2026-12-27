/**
 * Bir anın İstanbul'daki günü ve saati okuyanın dilinde (docs/DIL.md, 'Sayı ve tarih'): işlem geçmişi, hata kaydı, günlük
 * işler ve yedek. Saat iki dilde aynı yazılır. İstanbul UTC+3, yaz saati yok
 */

import type { Dil } from "./index";
import { ortakBicim } from "./ortak-bicim";

const TR_OFFSET_MS = 3 * 3600_000;
const yerel = (an: Date | string) => new Date(new Date(an).getTime() + TR_OFFSET_MS).toISOString();

/** "2026-11-25" */
export const anGunu = (an: Date | string): string => yerel(an).slice(0, 10);
/** "09:15" */
export const anSaati = (an: Date | string): string => yerel(an).slice(11, 16);

export interface AnBicimi {
  /** "20 Eki" / "20 Oct" */
  gunAyKisa: (an: Date | string) => string;
  /** "25 Kasım" / "25 November" */
  gunAy: (an: Date | string) => string;
  /** "12 Ekim 2026" / "12 October 2026" */
  gunAyYil: (an: Date | string) => string;
  /** "23 Kasım 2026 Pazartesi" / "Monday 23 November 2026" */
  uzunGun: (an: Date | string) => string;
}

export function anBicimi(dil: Dil): AnBicimi {
  const b = ortakBicim(dil);
  const gunAyYil = (an: Date | string) => b.uzunTarih(anGunu(an));
  return {
    gunAyKisa: (an) => `${Number(anGunu(an).slice(8))} ${b.monthShort(anGunu(an).slice(0, 7))}`,
    gunAy: (an) => gunAyYil(an).slice(0, -5),
    gunAyYil,
    uzunGun: (an) => (dil === "en" ? `${b.gunAdi(anGunu(an))} ${gunAyYil(an)}` : `${gunAyYil(an)} ${b.gunAdi(anGunu(an))}`),
  };
}
