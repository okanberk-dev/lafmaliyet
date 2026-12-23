/**
 * Gün ve ay adlarının İngilizce yazımı: Türkçe karşılıkları `reminders.ts`, `takvim.ts` ve `cash-requests.ts`'teki
 * `…TR` işlevleridir; o işlevler son parametrede dil alır ve İngilizcede buraya gelir (docs/DIL.md, 'Sayı ve tarih').
 * Girdi hep "YYYY-MM-DD" (ayda "YYYY-MM"); ek (hâl) İngilizcede yoktur, "on" ve "from" cümlenin kendisindedir.
 */

const AYLAR = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const GUNLER = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const NBSP = "\u00a0";

const gun = (date: string) => Number(date.slice(8, 10));
const ay = (date: string) => AYLAR[Number(date.slice(5, 7)) - 1];
const ayKisa = (date: string) => ay(date).slice(0, 3);
const haftaninGunu = (date: string) => GUNLER[new Date(`${date.slice(0, 10)}T00:00:00Z`).getUTCDay()];

export const tarihEN = Object.freeze({
  /** "October" */
  ay,
  /** "Oct" */
  ayKisa,
  /** "October 2026" */
  ayYil: (month: string) => `${ay(month)} ${month.slice(0, 4)}`,
  /** "20 October": gün ile ay bölünmez */
  gunAy: (date: string) => `${gun(date)}${NBSP}${ay(date)}`,
  /** "Tuesday 20 October" */
  uzunGun: (date: string) => `${haftaninGunu(date)} ${gun(date)} ${ay(date)}`,
  /** "Tue 20 Oct" */
  kisaGun: (date: string) => `${haftaninGunu(date).slice(0, 3)} ${gun(date)} ${ayKisa(date)}`,
  /** "Wednesday 28 October", "16–20 November", "27 June – 13 September" */
  aralik: (from: string, to: string) =>
    from === to
      ? `${haftaninGunu(from)} ${gun(from)} ${ay(from)}`
      : from.slice(0, 7) === to.slice(0, 7)
        ? `${gun(from)}–${gun(to)} ${ay(to)}`
        : `${gun(from)} ${ay(from)} – ${gun(to)} ${ay(to)}`,
  /** "Sat 25 Oct", "16–20 Nov", "30 Oct – 2 Nov" */
  kisaAralik: (from: string, to: string) =>
    from === to
      ? `${haftaninGunu(from).slice(0, 3)} ${gun(from)} ${ayKisa(from)}`
      : from.slice(0, 7) === to.slice(0, 7)
        ? `${gun(from)}–${gun(to)} ${ayKisa(to)}`
        : `${gun(from)} ${ayKisa(from)} – ${gun(to)} ${ayKisa(to)}`,
});
