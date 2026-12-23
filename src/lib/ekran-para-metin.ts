/** Şubenin para biriminde kapalı ekranın kartı ve eylem reddi (src/lib/ekran-para.ts) */

import { katalog } from "@/lib/dil/katalog";

export const ekranParaMetin = katalog("ekran para", {
  tr: {
    paraKapali: "Bu ekran bu şubenin para biriminde henüz gösterilmiyor",
    isletmeGeneli: "İşletme geneli kayıtlar Türk lirasıyla tutulur; Türk lirasıyla çalışan şubelerde açık.",
    lirali: "Türk lirasıyla çalışan şubelerde açık.",
    eylem: (ekran: string) => `${ekran} bu şubenin para biriminde henüz kullanılamıyor`,
  },
  en: {
    paraKapali: "This screen is not available in this branch’s currency yet",
    isletmeGeneli: "Business-wide records are kept in Turkish lira; open in branches that work in Turkish lira.",
    lirali: "Open in branches that work in Turkish lira.",
    // Ekranın adı kayıtta yalnız Türkçe durur
    eylem: () => "This cannot be used in this branch’s currency yet",
  },
});
