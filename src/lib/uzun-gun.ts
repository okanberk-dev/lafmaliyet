import type { Dil } from "./dil";
import { tarihEN } from "./dil/tarih";
import { longDateTR } from "./reminders";
import { MONTH_NAMES } from "./takvim";

const duz = (s: string) => s.replaceAll("\u00a0", " ");
const iki = (n: number) => String(n).padStart(2, "0");
const AYLAR: Record<Dil, readonly string[]> = { tr: MONTH_NAMES, en: Array.from({ length: 12 }, (_, i) => tarihEN.ay(`2000-${iki(i + 1)}-01`)) };

/**
 * Saklanan uzun günün tarihi: "24 Kasım Salı" (İngilizcede "Tuesday 24 November") → o gün ve haftanın gününü taşıyan bir tarih
 * (yılı metinde yok: takvim 28 yılda bir yinelenir). Metin başka biçimdeyse null
 */
export function uzunGunOku(metin: string, dil: Dil = "tr"): string | null {
  const parca = duz(metin).split(" ");
  const [g, ayAdi] = dil === "en" ? parca.slice(1) : parca;
  const ay = AYLAR[dil].indexOf(ayAdi ?? "") + 1;
  if (!ay || !/^\d{1,2}$/.test(g)) return null;
  for (let yil = 2000; yil < 2028; yil++) {
    const d = `${yil}-${iki(ay)}-${iki(Number(g))}`;
    if (duz(longDateTR(d, dil)) === duz(metin)) return d;
  }
  return null;
}
