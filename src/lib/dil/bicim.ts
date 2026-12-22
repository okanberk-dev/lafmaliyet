/**
 * Sayı, tutar, yüzde ve tarihin dile göre yazımı ve okunuşu (docs/DIL.md; docs/PARA-BICIMI.md). Türkçe biçim
 * `src/lib/format.ts` ile `src/lib/calc`'ın işlevlerinin KENDİSİDİR (aynı nesneler): Türkçe gören kişide hiçbir çıktı
 * değişmez. İngilizcede sayı "1,250.50", yüzde "25.4%", ay "December 2026"; tarih gg.aa.yyyy, saat 24'lük ve para
 * işaretinin yeri iki dilde aynıdır.
 *
 * Bir sayfanın gösterimi ve sayı kutuları AYNI dilden okunur: "1,250.50" gören kişi "1,500" yazınca 1500 kaydedilir. İki
 * türlü okunabilen yazım ("1,5") tahmin edilmez, `belirsiz` döner ve kişiye sorulur. Dosya, yapıştırma ve fotoğraf
 * okuyucuları bunu kullanmaz: girdileri kişinin yazımı değil, belgedir (`parseNumberTR`).
 */

import { money, tl, tl2, tlUnit, type ParaBicimi } from "../format";

import type { Dil } from "./index";
import { ORTAK_EN, ORTAK_TR, type OrtakBicim } from "./ortak-bicim";

export { belirsizMi, sayiYa, type BelirsizSayi, type OkunanSayi, type OrtakBicim } from "./ortak-bicim";

export interface Bicim extends OrtakBicim {
  tl: ParaBicimi["tl"];
  money: ParaBicimi["money"];
  tl2: ParaBicimi["tl2"];
  tlUnit: ParaBicimi["tlUnit"];
}

const TR: Bicim = Object.freeze<Bicim>({ ...ORTAK_TR, tl, money, tl2, tlUnit });

const enLira = ORTAK_EN.paraBicimi("TRY");
const EN: Bicim = Object.freeze<Bicim>({ ...ORTAK_EN, tl: enLira.tl, money: enLira.money, tl2: enLira.tl2, tlUnit: enLira.tlUnit });

/** Dilin biçimi; tanınmayan dil Türkçe */
export const bicim = (dil: Dil | string | null | undefined): Bicim => (dil === "en" ? EN : TR);
