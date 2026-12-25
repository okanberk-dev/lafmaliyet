import type { Dil } from "./index";

/** Miktar biriminin ekrandaki İngilizcesi [tekil, çoğul]; ölçü kısaltmaları (KG, LT, gr, ml) iki dilde aynıdır. Kayıtta birim değişmez */
const EN: Readonly<Record<string, readonly [string, string]>> = {
  adet: ["pc", "pcs"],
  ADET: ["PC", "PCS"],
  dilim: ["slice", "slices"],
  DİLİM: ["SLICE", "SLICES"],
  PAKET: ["PACK", "PACKS"],
  KUTU: ["BOX", "BOXES"],
  KOLİ: ["CASE", "CASES"],
  ŞİŞE: ["BOTTLE", "BOTTLES"],
  TEPSİ: ["TRAY", "TRAYS"],
  POŞET: ["BAG", "BAGS"],
  RULO: ["ROLL", "ROLLS"],
  DEMET: ["BUNCH", "BUNCHES"],
};

/** `miktar`: birimin önünde yazılan sayı (biçimlenmiş hâliyle); "1" ise İngilizcesi tekil. Miktarsız yerde (alanın adı) çoğul */
export const birimAdi = (unit: string, dil: Dil, miktar?: string | number): string => (dil === "en" ? (EN[unit]?.[String(miktar) === "1" ? 0 : 1] ?? unit) : unit);

/** "1 SLICE", "2 SLICES"; Türkçede "1 DİLİM" */
export const miktarBirimi = (miktar: string, unit: string, dil: Dil): string => `${miktar} ${birimAdi(unit, dil, miktar)}`;

/** Ürünün boy kodu ("M", "L") iki dilde aynı; tek boylu ürünün kodu ("Tek") İngilizcede yazıyla */
export const boyKodu = (size: string, dil: Dil = "tr"): string => (dil === "en" && size === "Tek" ? "One size" : size);

/** Boyuyla yazılmış ürün adı ("Kek Tek"): ad menüdeki gibi, boyun kodu dilde */
export const boyluUrunAdi = (ad: string, dil: Dil): string => (dil === "en" ? ad.replace(/ Tek$/, ` · ${boyKodu("Tek", dil)}`) : ad);

const TR: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(EN).flatMap(([tr, en]) => en.map((ad) => [ad, tr])));

/** Kutuya yazılan birimin kayıttaki adı: İngilizce karşılığı yazılan bilinen birim Türkçe adıyla saklanır ("PCS" → "ADET") */
export const birimKaydi = (yazilan: string, dil: Dil): string => (dil === "en" ? (TR[yazilan] ?? yazilan) : yazilan);
