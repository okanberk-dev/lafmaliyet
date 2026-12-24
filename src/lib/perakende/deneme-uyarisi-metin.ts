/**
 * Deneme sürerken stok ekranının uyarı metinleri, mağaza ekranlarının dilinde: kişinin seçimi, yoksa şubenin dili
 * (docs/DIL.md). Hangisinin yazılacağı ./deneme-uyarisi.ts
 */

import { katalog } from "../dil/katalog";

export const denemeUyarisiMetni = katalog("deneme sürerken stok uyarısı", {
  tr: {
    /** Sayımın onay adımı (`bekle` stok özetinde ve denemede uygulanmış belgede de); anahtar DenemeUyarisi */
    uyari: {
      bekle: "Denemeyi henüz bitirmeyin: stoğu koruyan kasa sürümünü bekleyin",
      kalir: "Deneme bitince bu sayım kalır; yalnız deneme satışları silinir",
    },
    /** Denemede uygulanmış mal kabul, stok çıkışı ve depo transferinin notu; ardından uyarı yazılır */
    belge: "Kasa bu belgeyi deneme kipinde uyguladı: yeniden girmeyin.",
    /** Aynı belgede `kalir` */
    belgeKalir: "Deneme bitince bu belge kalır; yalnız deneme satışları silinir",
    /** Aynı belgede ve sayımda `yolda` */
    yolda: "Kasa gerçek kullanıma geçti: bu belgeyi yeniden girmeyin. Kasanın bildirimi gelince gerçek stok olarak görünür",
    /** Denemede uygulanıp gerçek stok olan belge; {an} o günün tarihi */
    gercekOldu: "Deneme sırasında girildi, {an} tarihinden beri gerçek stok",
  },
  en: {
    uyari: {
      bekle: "Don't finish the trial yet: wait for the till version that keeps the stock",
      kalir: "This count stays when the trial ends; only trial sales are deleted",
    },
    belge: "The till applied this document in training mode: don't enter it again.",
    belgeKalir: "This document stays when the trial ends; only trial sales are deleted",
    yolda: "The till is in real use now: don't enter this document again. It will show as real stock once the till reports it",
    gercekOldu: "Entered during the trial, real stock since {an}",
  },
});
