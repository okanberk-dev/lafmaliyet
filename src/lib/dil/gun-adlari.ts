/**
 * Gün ve ay adları kişinin dilinde (docs/DIL.md). Türkçesi `src/lib/reminders.ts`'in işlevlerinin kendisidir: Türkçe gören
 * kişide çıktı değişmez. İngilizcede gün adı öndedir ("Friday 23 October"), ekin yerini "in", "on", "from" alır.
 */

import { dayAblativeTR, dayLocativeTR, dayMonthTR, longDateTR, monthLocativeTR, monthShortTR, monthTitleTR } from "../reminders";

import type { Dil } from "./index";
import { ortakBicim } from "./ortak-bicim";

const EN = ortakBicim("en");

/** "23 Ekim" / "23 October" */
export const gunAy = (date: string, dil: Dil): string => (dil === "tr" ? dayMonthTR(date) : EN.uzunTarih(date).replace(/ \d{4}$/, "").replace(" ", "\u00a0"));
/** "23 Ekim Cuma" / "Friday 23 October" */
export const uzunGun = (date: string, dil: Dil): string => (dil === "tr" ? longDateTR(date) : `${EN.gunAdi(date)} ${gunAy(date, dil)}`);
/** Takvim karosu: "Eki" / "Oct" */
export const kisaAy = (date: string, dil: Dil): string => (dil === "tr" ? monthShortTR(date) : EN.monthShort(date.slice(0, 7)));
/** "Ekim 2026" / "October 2026" */
export const ayBasligi = (month: string, dil: Dil): string => (dil === "tr" ? monthTitleTR(month) : EN.monthLabel(month));
/** Ayın yılsız adı, "-de" ekiyle: "Ekim'de" / "in October" */
export const ayda = (month: string, dil: Dil): string => (dil === "tr" ? monthLocativeTR(month) : `in ${EN.monthLabel(month).replace(/ \d{4}$/, "")}`);
/** "23 Ekim'de" / "on 23 October" */
export const gunde = (date: string, dil: Dil): string => (dil === "tr" ? dayLocativeTR(date) : `on ${gunAy(date, dil)}`);
/** "23 Ekim'den" / "from 23 October" */
export const gunden = (date: string, dil: Dil): string => (dil === "tr" ? dayAblativeTR(date) : `from ${gunAy(date, dil)}`);
