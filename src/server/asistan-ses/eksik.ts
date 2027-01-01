import { OP_INPUTS, type OpName } from "@/lib/assistant/op-specs";
import { SESE_KAPALI_ALANLAR } from "@/lib/asistan-ses/op-araclari";
import { soyleMetin } from "@/lib/asistan-ses/soyle-metin";
import { konusuGizli, tutarli } from "@/lib/asistan-ses/soylenen";
import type { Dil } from "@/lib/dil";
import { cleanName, foldName } from "@/lib/mcp/answers/common";

/*
 * Sesle istenen işte girdinin eksiği (saf; docs/ASISTAN-SES.md › Sesle iş yapma). Önizlemenin yalın hatasını
 * (`ToolInputError`) model okur: alan adı, araç adı ve "kullanıcıya sor" taşır. O metin sesle konuşan kişiye gitmez; ajana
 * alanların adı, kişiye kendi dilinde doğal bir soru gider. Kişiye yazılmış neden `KartReddi`dir ve buraya gelmez.
 */

/** Şemanın bulduğu alanlar ya da önizlemenin model için yazdığı metin */
export type EksikNedeni = { alanlar: readonly string[]; metin?: string } | { metin: string };

// dil-sabit-blok: model için yazılmış Türkçe metni okur
const EKSIK_SOZU = /gerek|eksik|veril(?:ir|medi)|verin|sor(?![\p{L}])/iu;
const YOK_SOZU = /bulunamadı|(?<!\p{L})yok(?!\p{L})/iu;

const gecer = (metin: string, alan: string) => new RegExp(`(?<![\\p{L}\\p{N}_])${alan}(?![\\p{L}\\p{N}_])`, "u").test(metin);

export function eksikBilgi(arac: OpName, girdi: Readonly<Record<string, unknown>>, neden: EksikNedeni, dil: Dil): { alanlar: string[]; soyle: string } {
  const m = soyleMetin(dil);
  const sorular = m.eksikSoru as Readonly<Record<string, string>>;
  // Ajanda olmayan alan istenmez; "not" ayrıca cümlede sözcük olarak geçer
  const sema = Object.keys(OP_INPUTS[arac].shape as object).filter((a) => !SESE_KAPALI_ALANLAR.has(a));
  const soru = (alanlar: readonly string[]): string => {
    const alan = alanlar.find((a) => Object.hasOwn(sorular, `${arac}_${a}`) || Object.hasOwn(sorular, a));
    return alan ? (sorular[`${arac}_${alan}`] ?? sorular[alan]) : m.eksik;
  };
  const metin = neden.metin ?? "";

  if ("alanlar" in neden) {
    // Yolu olmayan kural iletisi ("Ya bir ürün ya bir hammadde verin") alanı sözle anar
    const bulunan = neden.alanlar.filter((a) => sema.includes(a));
    const alanlar = bulunan.length ? bulunan : sema.filter((a) => gecer(foldName(metin), foldName(a)));
    return { alanlar, soyle: soru(alanlar) };
  }

  const anilan = sema.filter((a) => gecer(metin, a));
  const eksik = EKSIK_SOZU.test(metin) ? anilan.filter((a) => girdi[a] === undefined) : [];
  if (eksik.length) return { alanlar: eksik, soyle: soru(eksik) };
  if (YOK_SOZU.test(metin)) {
    // Adı söylenir: yanlış duyulan ad ancak böyle anlaşılır
    const alan = sema.find((a) => typeof girdi[a] === "string" && girdi[a] && metin.includes(`“${cleanName(girdi[a], 60)}”`));
    const ad = alan && !konusuGizli(arac) ? cleanName(String(girdi[alan]), 60) : "";
    return { alanlar: alan ? [alan] : [], soyle: ad && !tutarli(ad) ? m.adYok(ad) : m.kayitYok };
  }
  return { alanlar: anilan, soyle: m.uymadi };
}
