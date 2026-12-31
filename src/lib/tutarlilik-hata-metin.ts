/** Tutarlılık'ın eylemlerinin iletileri (src/server/actions/consistency.ts; docs/DIL.md › Hata iletileri) */

import { katalog } from "@/lib/dil/katalog";

export const tutarlilikHata = katalog("tutarlılık hataları", {
  tr: {
    bolum: "Bölüm",
    baslik: "Başlık",
    enFazla500Malzeme: "Tek seferde en fazla 500 malzeme",
    /** Asistanın kartı: yazarken bakılır */
    bulguDegisti: "Bulgu bu arada değişti ya da silindi; kartı yeniden isteyin.",
    bulguVar: "Bu bölümde aynı başlıkla açık bir bulgu bu arada eklendi; kartı yeniden isteyin.",
  },
  en: {
    bolum: "Section",
    baslik: "Title",
    enFazla500Malzeme: "At most 500 ingredients at a time",
    bulguDegisti: "The finding changed or was deleted in the meantime; ask for the card again.",
    bulguVar: "An open finding with the same title was added to this section in the meantime; ask for the card again.",
  },
});
