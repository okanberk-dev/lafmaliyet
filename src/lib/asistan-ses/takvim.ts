import { businessDate, DAY_TURN_HOUR } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { addDays, todayTR } from "@/lib/reminders";

/*
 * Görüşmenin takvimi (docs/ASISTAN-SES.md › Takvim): dil modeli günü ve ayı hesaplarken yanılıyor; oturum ucu her
 * görüşmenin başında hazır takvimi üretir, tarayıcı dinamik değişkenle ajana verir, istem günü buradan aldırır. Saf.
 *
 * "Bugün" İŞ GÜNÜDÜR (gece 05.00'te döner; src/lib/cash-report.ts › businessDate): asistanın gün sonu, vardiya, satış ve
 * kıyas araçları tarih verilmeyince iş gününü okur; gece 01.00'de "bugün ne sattık" diyen kişi de bitmemiş günü sorar. Ay da
 * aynı günden gelir: ayın ilk gecesi "bu ay" biten aydır. Gece yarısı ile 05.00 arasında takvim gününün değiştiği ayrıca
 * söylenir (hatırlatıcıların günü takvim günüdür).
 */

/** Dinamik değişkenin adı (sistem isteminde `{{takvim}}`) */
export const TAKVIM_DEGISKENI = "takvim";
/** Takvim gönderilmeyen görüşmede ajanın gördüğü yazı (ajandaki yer tutucu): gün uydurmasın. dil-sabit: ajan okur */
export const TAKVIM_YOK = "Takvim bu görüşmede gelmedi: gün, ay ya da yıl söylemeden ve araca tarih vermeden önce kişiye tarihi sor.";

/** Önümüzdeki ve geçen gün sayısı */
const GUN_SAYISI = 7;
/** Bu ayla birlikte ay sayısı */
const AY_SAYISI = 13;

/** dil-sabit-blok: ajan okur */
const SOZ = {
  tr: {
    yerel: "tr-TR",
    saat: `${String(DAY_TURN_HOUR).padStart(2, "0")}.00`,
    bugun: "bugün",
    dun: "dün",
    oncekiGun: "önceki gün",
    yarin: "yarın",
    obur: "öbür gün",
    onumuzdeki: "Önümüzdeki günler",
    gecen: "Geçen günler",
    buAy: "Bu ay",
    gecenAy: "geçen ay",
    aylar: "Aylar",
    gece: (gun: string, saat: string) => `Saat gece ${saat} olmadı, iş günü sürüyor, "bugün" biten takvim günüdür. Takvimde gün ${gun}; hatırlatıcıların günü takvim günüdür.`,
  },
  en: {
    yerel: "en-GB",
    saat: `${String(DAY_TURN_HOUR).padStart(2, "0")}:00`,
    bugun: "today",
    dun: "yesterday",
    oncekiGun: "the day before yesterday",
    yarin: "tomorrow",
    obur: "the day after tomorrow",
    onumuzdeki: "Coming days",
    gecen: "Past days",
    buAy: "This month",
    gecenAy: "last month",
    aylar: "Months",
    gece: (gun: string, saat: string) => `It is before ${saat} at night: the business day is still running, so "today" is the calendar day that has just ended. On the calendar it is ${gun}; reminders use the calendar day.`,
  },
} as const;

const utc = (gun: string) => new Date(`${gun}T00:00:00Z`);

/** Görüşmenin takvimi: bugün, dün, yarın, önümüzdeki ve geçen 7 gün, son 13 ay */
export function gorusmeTakvimi(now: Date, dil: Dil = "tr"): string {
  const m = SOZ[dil];
  const gunAdi = new Intl.DateTimeFormat(m.yerel, { weekday: "long", timeZone: "UTC" });
  const ayAdi = new Intl.DateTimeFormat(m.yerel, { month: "long", timeZone: "UTC" });
  const gun = (t: string) => `${gunAdi.format(utc(t))} ${t}`;
  const bugun = businessDate(now);
  const gunler = (yon: 1 | -1) => Array.from({ length: GUN_SAYISI }, (_, i) => gun(addDays(bugun, yon * (i + 1)))).join(", ");
  const [yil, ay] = bugun.split("-").map(Number);
  const aylar = Array.from({ length: AY_SAYISI }, (_, i) => {
    const t = new Date(Date.UTC(yil, ay - 1 - i, 1)).toISOString().slice(0, 7);
    return { t, ad: `${ayAdi.format(utc(`${t}-01`))} ${t.slice(0, 4)}` };
  });
  const takvimGunu = todayTR(now);
  return [
    `${m.bugun} = ${gun(bugun)}; ${m.dun} = ${gun(addDays(bugun, -1))}; ${m.oncekiGun} = ${gun(addDays(bugun, -2))}; ${m.yarin} = ${gun(addDays(bugun, 1))}; ${m.obur} = ${gun(addDays(bugun, 2))}.`,
    `${m.onumuzdeki}: ${gunler(1)}.`,
    `${m.gecen}: ${gunler(-1)}.`,
    `${m.buAy} = ${aylar[0].ad} (${aylar[0].t}); ${m.gecenAy} = ${aylar[1].ad} (${aylar[1].t}).`,
    `${m.aylar}: ${aylar.map((a) => `${a.ad} = ${a.t}`).join(", ")}.`,
    ...(takvimGunu === bugun ? [] : [m.gece(gun(takvimGunu), m.saat)]),
  ].join(" ");
}
