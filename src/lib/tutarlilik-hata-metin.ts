/** Tutarlılık'ın eylemlerinin iletileri (src/server/actions/consistency.ts; docs/DIL.md › Hata iletileri) */

import { katalog } from "@/lib/dil/katalog";

export const tutarlilikHata = katalog("tutarlılık hataları", {
  tr: {
    bolum: "Bölüm",
    baslik: "Başlık",
    enFazla500Malzeme: "Tek seferde en fazla 500 malzeme",
  },
  en: {
    bolum: "Section",
    baslik: "Title",
    enFazla500Malzeme: "At most 500 ingredients at a time",
  },
});
