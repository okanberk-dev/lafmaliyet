import type { Dil } from "./index";

/** Miktar biriminin ekrandaki İngilizcesi; ölçü kısaltmaları (KG, LT, gr, ml) iki dilde aynıdır. Kayıtta birim değişmez */
const EN: Readonly<Record<string, string>> = { adet: "pcs", ADET: "PCS", DİLİM: "SLICES", dilim: "slices", PAKET: "PACKS", KUTU: "BOXES", KOLİ: "CASES", ŞİŞE: "BOTTLES", TEPSİ: "TRAYS", POŞET: "BAGS", RULO: "ROLLS", DEMET: "BUNCHES" };

export const birimAdi = (unit: string, dil: Dil): string => (dil === "en" ? (EN[unit] ?? unit) : unit);

const TR: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(EN).map(([tr, en]) => [en, tr]));

/** Kutuya yazılan birimin kayıttaki adı: İngilizce karşılığı yazılan bilinen birim Türkçe adıyla saklanır ("PCS" → "ADET") */
export const birimKaydi = (yazilan: string, dil: Dil): string => (dil === "en" ? (TR[yazilan] ?? yazilan) : yazilan);
