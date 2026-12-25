/**
 * Satılan malın maliyeti nasıl hesaplandı: yöntemin adı ve bir cümlelik açıklaması (model.ts › stockFlow `info`). Motor
 * Türkçesini yazar; Gelir-gider, dışa aktarma ve asistan onu okur. Ay sonu kartı İngilizce okuyana aynı cümleyi
 * `malMaliyetiAciklamasi` ile kurar: tutarlar ve oranlar motorun yazdıkları, yalnız sözler ve ayraçlar değişir
 */

import { MONTH_NAMES } from "../../constants";
import type { Dil } from "../../dil";
import { ayracEN, geriOku, yuzdeEN } from "../../dil/geri-oku";
import { katalog } from "../../dil/katalog";
import { ortakBicim } from "../../dil/ortak-bicim";

export const malMaliyetiMetin = katalog("mal maliyeti", {
  tr: {
    yontem: {
      sayim: "sayım",
      dagitim: "sayım aralığına dağıtıldı (tahmini)",
      tahmin: "reçeteye göre tahmini",
      sube: "şubenin satışından reçeteye göre",
    },
    dayanakOran: (malzeme: string) => `satış listesi yok: KDV hariç ciro × son satış ayının maliyet oranı ${malzeme}`,
    dayanakYok: "satış listesi ve ciro yok: 0",
    dayanakRecete: (tuketim: string) => `reçeteye göre tüketim (fire hariç) ${tuketim}`,
    odenmezMaliyeti: (tutar: string) => ` + ödenmezlerin tahmini malzeme maliyeti ${tutar}`,
    sube: (ad: string, dayanak: string, fire: string | number, odenmez: string) =>
      `${ad}: şubenin satışından reçeteye göre: ${dayanak} × (1 + %${fire} fire)${odenmez}. Faturalar ve stok devri işletme genelinde, şubeye bölünmez; sayımlı mal maliyeti için Tümü'ne geçin.`,
    sayim: (acilis: string, alinan: string, kapanis: string) => `Sayım: açılış ${acilis} + alınan ${alinan} − ay sonu sayımı ${kapanis}.`,
    dagitim: (aralik: string, toplam: string, acilis: string, alinan: string, sonAy: string, kapanis: string, pay: string, devir: string) =>
      `Sayım aralığına dağıtıldı (tahmini): ${aralik} toplam mal maliyeti ${toplam} (açılış ${acilis} + alınan ${alinan} − ${sonAy} sayımı ${kapanis}), ayların reçeteye göre tüketimi oranında; bu ayın payı ${pay}.${devir}`,
    devir: " Devreden mal tahminidir: açılış + alınan − dağıtılan maliyet.",
    tahmin: (dayanak: string, fire: string | number, odenmez: string) =>
      `Reçeteye göre tahmini: ${dayanak} × (1 + %${fire} fire)${odenmez}. Tahmini devreden mal: açılış + alınan − tahmini maliyet. Ay sonu sayımı girilince gerçek hesaba döner.`,
  },
  en: {
    yontem: {
      sayim: "counted",
      dagitim: "spread over the count period (estimate)",
      tahmin: "estimated by recipe",
      sube: "by recipe, from the branch’s sales",
    },
    dayanakOran: (malzeme) => `no sales list: revenue excl. VAT × cost ratio of the last month with sales ${malzeme}`,
    dayanakYok: "no sales list or revenue: 0",
    dayanakRecete: (tuketim) => `usage by recipe (excl. waste) ${tuketim}`,
    odenmezMaliyeti: (tutar) => ` + estimated ingredient cost of no-charge items ${tutar}`,
    sube: (ad, dayanak, fire, odenmez) =>
      `${ad}: by recipe, from the branch’s sales: ${dayanak} × (1 + ${fire}% waste)${odenmez}. Invoices and stock carried over belong to the whole business and aren’t split between branches; switch to All branches for the counted cost of goods.`,
    sayim: (acilis, alinan, kapanis) => `Counted: opening ${acilis} + bought ${alinan} − month-end count ${kapanis}.`,
    dagitim: (aralik, toplam, acilis, alinan, sonAy, kapanis, pay, devir) =>
      `Spread over the count period (estimate): ${aralik} total cost of goods ${toplam} (opening ${acilis} + bought ${alinan} − ${sonAy} count ${kapanis}), in proportion to each month’s usage by recipe; this month’s share is ${pay}.${devir}`,
    devir: " Stock carried over is an estimate: opening + bought − spread cost.",
    tahmin: (dayanak, fire, odenmez) =>
      `Estimated by recipe: ${dayanak} × (1 + ${fire}% waste)${odenmez}. Estimated stock carried over: opening + bought − estimated cost. It becomes the real figure once the month-end count is entered.`,
  },
});

/** "Temmuz 2026" → "July 2026"; ay adı değilse olduğu gibi */
function ayEN(ay: string): string {
  const [ad, yil] = ay.split(" ");
  const i = MONTH_NAMES.indexOf(ad as (typeof MONTH_NAMES)[number]);
  return i < 0 || !/^\d{4}$/.test(yil ?? "") ? ay : ortakBicim("en").monthLabel(`${yil}-${String(i + 1).padStart(2, "0")}`);
}

/** Motorun açıklaması okuyanın dilinde; tanınmayan cümle İngilizce okuyana yazılmaz (null) */
export function malMaliyetiAciklamasi(info: string | null, dil: Dil): string | null {
  if (!info || dil === "tr") return info;
  const { tr, en } = malMaliyetiMetin;
  const dayanak = (s: string): string | null => {
    if (s === tr.dayanakYok) return en.dayanakYok;
    const oran = geriOku(tr.dayanakOran, s);
    if (oran) return en.dayanakOran(ayracEN(oran[0]));
    const recete = geriOku(tr.dayanakRecete, s);
    return recete && en.dayanakRecete(ayracEN(recete[0]));
  };
  const odenmez = (s: string): string | null => {
    if (!s) return "";
    const t = geriOku(tr.odenmezMaliyeti, s);
    return t && en.odenmezMaliyeti(ayracEN(t[0]));
  };
  const sube = geriOku(tr.sube, info);
  if (sube) {
    const [d, o] = [dayanak(sube[1]), odenmez(sube[3])];
    return d === null || o === null ? null : en.sube(sube[0], d, sube[2], o);
  }
  const tahmin = geriOku(tr.tahmin, info);
  if (tahmin) {
    const [d, o] = [dayanak(tahmin[0]), odenmez(tahmin[2])];
    return d === null || o === null ? null : en.tahmin(d, tahmin[1], o);
  }
  const sayim = geriOku(tr.sayim, info);
  if (sayim) return en.sayim(ayracEN(sayim[0]), ayracEN(sayim[1]), ayracEN(sayim[2]));
  const dag = geriOku(tr.dagitim, info);
  if (!dag || (dag[7] && dag[7] !== tr.devir)) return null;
  const aralik = dag[0].split(" – ").map(ayEN).join(" – ");
  return en.dagitim(aralik, ayracEN(dag[1]), ayracEN(dag[2]), ayracEN(dag[3]), ayEN(dag[4]), ayracEN(dag[5]), yuzdeEN(dag[6]), dag[7] ? en.devir : "");
}
