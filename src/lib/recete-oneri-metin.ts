import { katalog } from "@/lib/dil/katalog";

/** Reçete önerisinin onayını kapatan nedenler (src/lib/recipe-change.ts) */
export const receteOneriMetin = katalog("reçete önerisi nedenleri", {
  tr: {
    boyu: (boy: string) => `${boy} boyu`,
    ayniAdlaOnaylayin: (cift: string, ad: string, boy: string) => `Bu önerinin ${cift} “${ad}” adıyla eklendi; ${boy} da aynı adla onaylayın (iki boy tek ürün olarak eşleşsin)`,
    miktarHesaplanamiyor: (malzeme: string, formul: string) => `${malzeme}: miktar bugünkü ayarlarla hesaplanamıyor${formul}; öneri onaylanamaz. Ayarlar'daki ölçüyü düzeltin ya da öneriyi reddedin`,
    miktarNegatif: (malzeme: string, deger: string) => `${malzeme}: miktar bugünkü ayarlarla negatif çıkıyor (${deger}); öneri onaylanamaz. Ayarlar'daki ölçüyü düzeltin ya da öneriyi reddedin`,
    formulHatasi: (malzeme: string, formul: string, neden: string) => `${malzeme}: formül hatası (${formul}): ${neden}; öneri onaylanamaz. Ayarlar'daki ölçüyü düzeltin ya da öneriyi reddedin`,
    pasif: (adlar: string) => `${adlar} pasif; öneri onaylanamaz. Malzemeyi Hammaddeler › Pasif'ten yeniden açın ya da öneriyi reddedin`,
  },
  en: {
    boyu: (boy) => `${boy} size`,
    ayniAdlaOnaylayin: (cift, ad, boy) => `The ${cift} of this proposal was added as “${ad}”; approve the ${boy} under the same name too (so both sizes match as one product)`,
    miktarHesaplanamiyor: (malzeme, formul) => `${malzeme}: the quantity can’t be calculated with today’s settings${formul}; the proposal can’t be approved. Fix the measure in Settings or reject the proposal`,
    miktarNegatif: (malzeme, deger) => `${malzeme}: the quantity comes out negative with today’s settings (${deger}); the proposal can’t be approved. Fix the measure in Settings or reject the proposal`,
    formulHatasi: (malzeme, formul, neden) => `${malzeme}: formula error (${formul}): ${neden}; the proposal can’t be approved. Fix the measure in Settings or reject the proposal`,
    pasif: (adlar) => `${adlar}: inactive, so the proposal can’t be approved. Reactivate the ingredient in Ingredients › Inactive or reject the proposal`,
  },
});
