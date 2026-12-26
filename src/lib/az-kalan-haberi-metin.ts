import { bir } from "./dil/cogul";
import { katalog } from "./dil/katalog";

/** Azalan ürün haberinin sözleri (zil, sabah e-postası, Bugün'ün mağaza kartı): src/lib/az-kalan-haberi.ts */
export const azKalanHaberMetin = katalog("azalan ürün haberi", {
  tr: {
    /** Mağazanın az kalan ürünleri ("3 ürün az kaldı") */
    magaza: (n: string) => `${n} ürün az kaldı`,
    /** Kafenin defterindeki uyarılar (bitenler ve asgari seviyenin altındakiler) */
    defter: (n: string) => `${n} malzeme azaldı ya da bitti`,
    magazaDaha: (adlar: string, n: string) => `${adlar} ve ${n} ürün daha`,
    defterDaha: (adlar: string, n: string) => `${adlar} ve ${n} malzeme daha`,
    /** Rakamın yaşı: kasanın özetinin anı */
    magazaYasi: (an: string) => `Kasanın ${an} özetine göre`,
    /** Rakamın yaşı: deftere giren son gün sonu */
    defterYasi: (gun: string) => `Son gün sonu ${gun}`,
    defterYasiYok: "Dönemde henüz gün sonu yok",
    /** Zil satırının köşesinde, günün yerinde */
    gunSonuYok: "gün sonu yok",
    kutu: "Azalan ürünler",
    subelerde: (n: string) => `${n} şubede ürün azaldı`,
    stokOzetiAc: "Stok özeti'nde aç",
    eldekiAc: "Eldeki stok'ta aç",
  },
  en: {
    magaza: (n) => `${n} ${bir(n) ? "item is" : "items are"} running low`,
    defter: (n) => `${n} ${bir(n) ? "ingredient is" : "ingredients are"} low or out`,
    magazaDaha: (adlar, n) => `${adlar} and ${n} more ${bir(n) ? "item" : "items"}`,
    defterDaha: (adlar, n) => `${adlar} and ${n} more ${bir(n) ? "ingredient" : "ingredients"}`,
    magazaYasi: (an) => `As of the till’s summary of ${an}`,
    defterYasi: (gun) => `Last end of day ${gun}`,
    defterYasiYok: "No end of day in this period yet",
    gunSonuYok: "no day-end yet",
    kutu: "Running low",
    subelerde: (n) => `Stock is running low in ${n} ${bir(n) ? "branch" : "branches"}`,
    stokOzetiAc: "Open in Stock summary",
    eldekiAc: "Open in Stock on hand",
  },
});
