import type { Dil } from "./dil";
import { tarihEN } from "./dil/tarih";
import { longDateTR } from "./reminders";
import { MONTH_NAMES } from "./takvim";

const duz = (s: string) => s.replaceAll("\u00a0", " ");
const iki = (n: number) => String(n).padStart(2, "0");
const AYLAR: Record<Dil, readonly string[]> = { tr: MONTH_NAMES, en: Array.from({ length: 12 }, (_, i) => tarihEN.ay(`2000-${iki(i + 1)}-01`)) };

/** Haftanın günleri, uzunu önce: "Cuma" "Cumartesi"nin başıdır */
const GUNLER = (dil: Dil) =>
  Array.from({ length: 7 }, (_, i) => longDateTR(`2000-01-0${i + 1}`, dil).split(" ").at(dil === "en" ? 0 : -1)!).sort((a, b) => b.length - a.length);

/** Uzun günün düzenli ifadesi, cümlenin içinde aramak için (`gomuluCevir`); günün geçerliliğine `uzunGunOku` bakar */
export function uzunGunKalibi(dil: Dil = "tr"): string {
  const [ay, gun] = [`(?:${AYLAR[dil].join("|")})`, `(?:${GUNLER(dil).join("|")})`];
  return dil === "en" ? `${gun}\\s\\d{1,2}\\s${ay}` : `\\d{1,2}\\s${ay}\\s${gun}`;
}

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
    // Ayda olmayan gün ("31 Kasım") sonraki aya kaymaz
    if (new Date(Date.UTC(yil, ay - 1, Number(g))).getUTCMonth() !== ay - 1) continue;
    const d = `${yil}-${iki(ay)}-${iki(Number(g))}`;
    if (duz(longDateTR(d, dil)) === duz(metin)) return d;
  }
  return null;
}
