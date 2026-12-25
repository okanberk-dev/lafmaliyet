import { katalog } from "./dil/katalog";

/** Para biriminin kuralları (src/lib/para.ts) */
export const paraMetin = katalog("para", {
  tr: {
    kesirsizTutar: "Bu şubenin para biriminde küsurat yok: tutarı tam yazın",
    baskaParaKaydi: "Bu kayıt başka bir para biriminde tutuluyor; tutar burada yazılmaz. Yazmak için şube seçiciden kaydın şubesini seçin.",
    yabanciIsletmeGeneli: "İşletme geneli kayıtlar Türk lirasıyla tutulur; bu şubede yazılmaz. Yazmak için şube seçiciden Tümü'yü seçin.",
  },
  en: {
    kesirsizTutar: "This branch’s currency has no decimals: enter a whole amount",
    baskaParaKaydi: "This record is kept in another currency; the amount can’t be entered here. To enter it, choose the record’s branch in the branch selector.",
    yabanciIsletmeGeneli: "Business-wide records are kept in Turkish lira and can’t be entered at this branch. To enter one, choose All branches in the branch selector.",
  },
});
