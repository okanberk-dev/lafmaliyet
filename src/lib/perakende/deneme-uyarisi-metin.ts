/**
 * Deneme sürerken stok ekranının uyarı metinleri, mağaza ekranlarının dilinde: kişinin seçimi, yoksa şubenin dili
 * (docs/DIL.md). Hangisinin yazılacağı ./deneme-uyarisi.ts
 */

import { katalog } from "../dil/katalog";

export const denemeUyarisiMetni = katalog("deneme sürerken stok uyarısı", {
  tr: {
    /** Stok özeti, sayımın onay adımı ve denemede uygulanmış belge; anahtar DenemeUyarisi */
    uyari: { bekle: "Denemeyi henüz bitirmeyin: stoğu koruyan kasa sürümünü bekleyin" },
    /** Denemede uygulanmış mal kabul, stok çıkışı ve depo transferinin notu; ardından uyarı yazılır */
    belge: "Kasa bu belgeyi deneme kipinde uyguladı: yeniden girmeyin.",
  },
  en: {
    uyari: { bekle: "Don't finish the trial yet: wait for the till version that keeps the stock" },
    belge: "The till applied this document in training mode: don't enter it again.",
  },
});
