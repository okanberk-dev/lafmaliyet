import { katalog } from "@/lib/dil/katalog";

/**
 * Miktarın SÖYLENEN birimi [tekil, çoğul]: ekrandaki kısaltma ("KG", "LT", "ml") okunurken harf harf çıkmasın. Anahtar
 * malzemenin kayıtlı birimi (küçük harf); burada olmayan birimin miktarı söylenmez, kişi ekrandan okur
 */
export const birimSozu = katalog<Record<string, readonly [string, string]>>("miktarın söylenen birimi", {
  tr: {
    gr: ["gram", "gram"],
    kg: ["kilo", "kilo"],
    ml: ["mililitre", "mililitre"],
    cl: ["santilitre", "santilitre"],
    lt: ["litre", "litre"],
    adet: ["adet", "adet"],
    dilim: ["dilim", "dilim"],
    paket: ["paket", "paket"],
    kutu: ["kutu", "kutu"],
    koli: ["koli", "koli"],
    şişe: ["şişe", "şişe"],
    tepsi: ["tepsi", "tepsi"],
    poşet: ["poşet", "poşet"],
    rulo: ["rulo", "rulo"],
    demet: ["demet", "demet"],
  },
  en: {
    gr: ["gram", "grams"],
    kg: ["kilo", "kilos"],
    ml: ["millilitre", "millilitres"],
    cl: ["centilitre", "centilitres"],
    lt: ["litre", "litres"],
    adet: ["piece", "pieces"],
    dilim: ["slice", "slices"],
    paket: ["pack", "packs"],
    kutu: ["box", "boxes"],
    koli: ["case", "cases"],
    şişe: ["bottle", "bottles"],
    tepsi: ["tray", "trays"],
    poşet: ["bag", "bags"],
    rulo: ["roll", "rolls"],
    demet: ["bunch", "bunches"],
  },
});
