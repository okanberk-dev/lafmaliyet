/**
 * Onaylar'ın mağazada ve yurt dışı şubesinde boş durumu, şubenin dilinde (desen src/lib/perakende/stok-ozeti-metin.ts): reçete
 * bölümü orada çizilmez, bekleyen istek yokken sayfa boş kalmasın. Tanınmayan dil Türkçe; İngilizcede Türkçe harf yok
 * (tests/onay-kuyrugu.test.ts). Kartların ortak metni burada değil.
 *
 * Saf: veritabanına ve Next'e bağlı değil.
 */

import type { SubeDili } from "../sube-tipi";

export interface OnaylarBosMetni {
  baslik: string;
  aciklama: string;
}

const METINLER: Readonly<Record<SubeDili, OnaylarBosMetni>> = {
  tr: {
    baslik: "Onay bekleyen istek yok",
    aciklama: "Personelin kasa raporu düzeltmesi, geç rapor, kasadan çıkan ve kapalı gün istekleri burada karara bağlanır.",
  },
  en: {
    baslik: "No requests waiting for approval",
    aciklama: "Staff requests about the cash report land here: corrections, late reports, cash taken out and closed days.",
  },
};

export function onaylarBosMetni(dil: string | null | undefined): OnaylarBosMetni {
  return dil === "en" ? METINLER.en : METINLER.tr;
}
