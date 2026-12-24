import { katalog } from "@/lib/dil/katalog";

/*
 * Mağazanın geçiş günü onayı (switch.ts switchEffects, iş türü perakende): kafenin listesi mağazada olmayan işleri
 * (hammadde, yemek kartı, eski kasa, tahmini stok) anlatır; mağazanınki yalnız mağazada olanı söyler.
 */
export const gecisMetin = katalog("geçiş günü", {
  tr: {
    magazaEtkileri: [
      "Satışlar ve Kasa raporu bu günden itibaren AsilPOS'un gün sonlarından gelir.",
      "AsilPOS'tan gelen bu günden önceki günler deneme sayılır, hiçbir toplama girmez.",
      "Kasadaki fiyatlar mağazanın kataloğundan gelir: fiyat panelde değişince kasa yenisini kendisi alır.",
      "Gün sonra değiştirilirse hiçbir kayıt silinmez, yalnız hangi günlerin sayıldığı değişir: ileri alınırsa aradaki günler deneme olur, geriye alınırsa toplamlara girer. Kapanmış bir ayın günlerini değiştiren gün kaydedilmez.",
    ] as readonly string[],
  },
  en: {
    magazaEtkileri: [
      "Sales and the Cash report come from AsilPOS's end of day from this day on.",
      "Days from AsilPOS before this day count as a trial and enter no total.",
      "Prices at the till come from the store's catalogue: when a price changes in the panel, the till picks up the new one by itself.",
      "If you change the day later, no record is deleted; only which days count changes: a later day turns the days in between into a trial, an earlier day adds them to the totals. A day that would change a closed month isn't saved.",
    ],
  },
});
