import { katalog } from "@/lib/dil/katalog";

/** Geçmiş ay onayı (K18; docs/TEDARIKCILER.md): işlemin kapanmış aylara etkisi ve onay penceresinin düğmeleri */
export const gecmisAyMetin = katalog("geçmiş ay onayı", {
  tr: {
    kategoriDegisir: (ay: string, tutar: string) => `${ay} gideri: ${tutar} başka kategoriye geçer (geçmiş ay; toplam değişmez)`,
    giderAzalir: (ay: string, tutar: string) => `${ay} gideri ${tutar} azalır (geçmiş ay)`,
    giderArtar: (ay: string, tutar: string) => `${ay} gideri ${tutar} artar (geçmiş ay)`,
    biliyorum: (aylar: string) => `${aylar} kapanmış rakamlarının değişeceğini biliyorum`,
    vazgec: "Vazgeç",
    bekleyin: "Bekleyin…",
  },
  en: {
    kategoriDegisir: (ay, tutar) => `${ay} expenses: ${tutar} moves to another category (past month; the total stays the same)`,
    giderAzalir: (ay, tutar) => `${ay} expenses go down by ${tutar} (past month)`,
    giderArtar: (ay, tutar) => `${ay} expenses go up by ${tutar} (past month)`,
    biliyorum: (aylar) => `I understand that the closed figures of ${aylar} will change`,
    vazgec: "Cancel",
    bekleyin: "Please wait…",
  },
});
