import { katalog } from "./dil/katalog";

/** Şubenin para biriminde kapalı ekranın kartı (src/components/panel/tip-kapisi.tsx) */
export const ekranParaMetin = katalog("para biriminde kapalı ekran", {
  tr: {
    baslik: "Bu ekran bu şubenin para biriminde henüz gösterilmiyor",
    isletmeGeneli: "İşletme geneli kayıtlar Türk lirasıyla tutulur; Türk lirasıyla çalışan şubelerde açık.",
    lirayla: "Türk lirasıyla çalışan şubelerde açık.",
  },
  en: {
    baslik: "This screen isn’t available in this branch’s currency yet",
    isletmeGeneli: "Business-wide records are kept in Turkish lira; open in branches that work in Turkish lira.",
    lirayla: "Open in branches that work in Turkish lira.",
  },
});
