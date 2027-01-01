/**
 * Panelin şube görünümü ve site satışları kartlarının yazısı (docs/ASISTAN-ISLEMLER.md § 2.9). Kartınkiler isteyenin, sonuç
 * iletileri düğmeye basanın dilinde. Kartın yazacağı değerler (`args`, `before`) ve işlem geçmişinin satırı bu metinlerden gelmez.
 */

import { katalog } from "@/lib/dil/katalog";

export const gorunumKartMetin = katalog("asistan şube görünümü ve site satışları kartları", {
  tr: {
    gorunum: {
      etiket: "Şube görünümü",
      butunSubeler: "Bütün şubeler",
      hangisi: "Panelde hangi şube gösterilsin?",
      baslik: (ad: string) => `Panelde ${ad} gösterilecek`,
      geri: "Sonuç kartındaki Geri al önceki görünüme döner; üstteki şube seçicisinden de değişir.",
      tekSube: "İşletmede tek şube var; panelde değiştirilecek görünüm yok.",
      degisti: "Panelin şube görünümü bu arada değişti; kartı yeniden isteyin.",
      geriDegisti: "Panelin şube görünümü bu arada değişti; şube seçicisinden seçin.",
      subeKapali: (ad: string) => `${ad} artık seçilemiyor; görünüm değişmedi.`,
      yapildi: (ad: string) => `Panelde ${ad} gösteriliyor.`,
      geriAlindi: (ad: string) => `Panel yeniden ${ad} görünümünde.`,
    },
    site: {
      konu: "laffogato.net satışları",
      baslik: (aylar: string) => `Site satışları yeniden okunacak: ${aylar}`,
      sonOkuma: (an: string) => `son okuma ${an}`,
      okunmadi: "hiç okunmadı",
      okunacak: "siteden yeniden okunacak",
      uyari: "Okunan ay, kayıtlı olanın yerine yazılır: Gelir-gider'deki online gelir, KDV ve kâr ile tüketim ve tahmini stok değişebilir. Kasa cirosu ve kasa raporları değişmez.",
      kapanmis: (aylar: string) => `${aylar} kapanmış: sitede sonradan iptal ya da iade olduysa kapanmış ayın rakamı değişir.`,
      geri: "Kartla geri alınmaz: önceki okuma saklanmaz. Yeniden okumak için Gelir-gider › Siteden yenile.",
      yenilendi: (aylar: string) => `${aylar} satışları bu arada yenilendi; yeniden okumak isterseniz kartı yeniden isteyin.`,
      yapildi: (aylar: string) => `Siteden yeniden okundu: ${aylar}.`,
      kalan: (aylar: string) => `Okunamadı, önceki kaydı duruyor: ${aylar}`,
      okunma: "Son okuma",
    },
  },
  en: {
    gorunum: {
      etiket: "Branch view",
      butunSubeler: "All branches",
      hangisi: "Which branch should the panel show?",
      baslik: (ad) => `The panel will show ${ad}`,
      geri: "Undo on the result card goes back to the previous view; you can also change it in the branch selector at the top.",
      tekSube: "The business has only one branch; there is no view to change.",
      degisti: "The panel’s branch view changed in the meantime; ask for the card again.",
      geriDegisti: "The panel’s branch view changed in the meantime; choose it in the branch selector.",
      subeKapali: (ad) => `${ad} can no longer be chosen; the view didn’t change.`,
      yapildi: (ad) => `The panel is now showing ${ad}.`,
      geriAlindi: (ad) => `The panel is back to showing ${ad}.`,
    },
    site: {
      konu: "laffogato.net sales",
      baslik: (aylar) => `Website sales will be read again: ${aylar}`,
      sonOkuma: (an) => `last read ${an}`,
      okunmadi: "never read",
      okunacak: "will be read again from the site",
      uyari: "The month just read replaces the saved one: online income, VAT and profit in Income & expenses, consumption and estimated stock may change. Till revenue and till reports don’t change.",
      kapanmis: (aylar) => `Closed: ${aylar}. If the site had later cancellations or refunds, the closed month’s figures change.`,
      geri: "Can’t be undone from the card: the previous reading isn’t kept. To read again: Income & expenses › Refresh from the site.",
      yenilendi: (aylar) => `The sales of ${aylar} were refreshed in the meantime; ask for the card again if you still want to read them.`,
      yapildi: (aylar) => `Read again from the site: ${aylar}.`,
      kalan: (aylar) => `Couldn’t be read, the earlier record stays: ${aylar}`,
      okunma: "Last read",
    },
  },
});
