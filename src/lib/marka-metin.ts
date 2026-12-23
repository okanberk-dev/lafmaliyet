/**
 * Mağazaya ya da yurt dışı şubesine bağlı hesabın panelde gördüğü marka metinleri (kural src/lib/eposta-marka.ts:
 * `hesapMarkasiOf`): kafenin adının geçtiği yerlerde panelin kendi adı. Kafelerin, yöneticinin ve şubesiz personelin
 * metinleri kendi kataloglarında durur ve değişmez
 */

import { katalog } from "./dil/katalog";

export const markaMetin = katalog("panelin kendi markası", {
  tr: {
    panelAdi: "Asil yönetim paneli",
    anaSayfa: (ad: string) => `${ad}, ana sayfa`,
    hataBasligi: "Bir şeyler ters gitti · Asil yönetim paneli",
    parolaBelirleyin: "Asil yönetim paneli için parolanızı belirleyin",
    kodDosyasi: (kodlar: string) => `Asil yönetim paneli kurtarma kodları\n(her kod bir kez kullanılır)\n\n${kodlar}\n`,
    kodDosyasiAdi: "asil-panel-kurtarma-kodlari.txt",
  },
  en: {
    panelAdi: "Asil admin panel",
    anaSayfa: (ad) => `${ad}, home page`,
    hataBasligi: "Something went wrong · Asil admin panel",
    parolaBelirleyin: "Set your password for the Asil admin panel",
    kodDosyasi: (kodlar) => `Asil admin panel recovery codes\n(each code is used once)\n\n${kodlar}\n`,
    kodDosyasiAdi: "asil-panel-recovery-codes.txt",
  },
});
