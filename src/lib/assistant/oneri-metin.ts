/** Asistanın önerisi (oneri.ts; İçgörüler kartındaki şerit, sohbete düşen kart ve ret metinleri) */

import { cogul } from "@/lib/dil/cogul";
import { hataTablosu } from "@/lib/dil/hata-kalip";
import { katalog } from "@/lib/dil/katalog";

export const oneriMetin = katalog("asistan önerisi", {
  tr: {
    baslik: "Asistanın önerisi",
    ret: {
      susturuldu: (gun: number) => `Bu öneriyi kapattınız; ${gun} gün içinde yeniden gelmez. Fiyatı Ürünler ekranından ya da asistana yazarak değiştirebilirsiniz.`,
      uygulandi: (gun: number) => `Bu öneriyi onayladınız; ${gun} gün içinde yeniden gelmez. Fiyatı Ürünler ekranından ya da asistana yazarak değiştirebilirsiniz.`,
      fiyatDegisti: (gun: number) => `Bu ürünün fiyatı öneriden sonra değişti; öneri ${gun} gün içinde yeniden gelmez. Fiyatı Ürünler ekranından ya da asistana yazarak değiştirebilirsiniz.`,
      sinirDoldu: (n: number) => `Bugünkü öneri sınırı doldu (${n} öneri); yarın yeniden gelir.`,
      acilamadi: "Öneri açılamadı; hiçbir şey değişmedi. Yeniden deneyin.",
      guncelDegil: "Öneri güncel değil: ürünün fiyatı ya da maliyeti bu arada değişti. Sayfayı yenileyin; hiçbir şey değişmedi.",
      yalnizYoneticiAcar: "Asistanın önerilerini yalnız yönetici açar.",
      yalnizYoneticiKapatir: "Asistanın önerilerini yalnız yönetici kapatır.",
      kapatilamadi: "Öneri kapatılamadı; yeniden deneyin.",
    },
    /** Motorun tek satırı (calc/icgoruler.ts fiyatOnerisi) */
    fiyat: (urun: string, eski: string, yeni: string) => `${urun} fiyatı ${eski} → ${yeni}`,
    neden: {
      zam: "Önerilen fiyat zammı fiyata yansıtır: zamdan önceki maliyet oranını korur.",
      hedef: "Önerilen fiyat hedef maliyet oranını tutturan fiyattır (ürün kartındaki önerilen fiyat).",
    },
    soru: (oneri: string) => `Asistanın önerisini aç: ${oneri}`,
    yanit: (oneri: string, neden: string, gun: number) =>
      `Asistanın önerisi: ${oneri}. ${neden} Kartı kontrol edin; Onayla'ya basmadıkça hiçbir şey değişmez. Başka bir fiyat isterseniz yazın, yeni kart hazırlarım. Vazgeç'e basarsanız bu öneri ${gun} gün gelmez.`,
  },
  en: {
    baslik: "Suggestion from the assistant",
    ret: {
      susturuldu: (gun) => `You closed this suggestion; it won’t come back for ${cogul(gun, "day", "days")}. You can change the price on the Products screen or by asking the assistant.`,
      uygulandi: (gun) => `You approved this suggestion; it won’t come back for ${cogul(gun, "day", "days")}. You can change the price on the Products screen or by asking the assistant.`,
      fiyatDegisti: (gun) => `This product’s price changed after the suggestion; it won’t come back for ${cogul(gun, "day", "days")}. You can change the price on the Products screen or by asking the assistant.`,
      sinirDoldu: (n) => `Today’s suggestion limit is reached (${cogul(n, "suggestion", "suggestions")}); they come back tomorrow.`,
      acilamadi: "The suggestion couldn’t be opened; nothing has changed. Please try again.",
      guncelDegil: "The suggestion is out of date: the product’s price or cost changed in the meantime. Refresh the page; nothing has changed.",
      yalnizYoneticiAcar: "Only an admin opens the assistant’s suggestions.",
      yalnizYoneticiKapatir: "Only an admin closes the assistant’s suggestions.",
      kapatilamadi: "The suggestion couldn’t be closed; please try again.",
    },
    fiyat: (urun, eski, yeni) => `${urun} price ${eski} → ${yeni}`,
    neden: {
      zam: "The suggested price passes the price rise on: it keeps the cost ratio from before the rise.",
      hedef: "The suggested price is the one that meets the target cost ratio (the suggested price on the product card).",
    },
    soru: (oneri) => `Open the assistant’s suggestion: ${oneri}`,
    yanit: (oneri, neden, gun) =>
      `Suggestion from the assistant: ${oneri}. ${neden} Check the card; nothing changes unless you press Approve. If you want a different price, type it and I’ll prepare a new card. If you press Cancel, this suggestion won’t come back for ${cogul(gun, "day", "days")}.`,
  },
});

/** Retler Türkçe döner; okuyanın diline eylem ya da ekran çevirir (docs/DIL.md › Hata katmanı) */
export const oneriHataTablosu = hataTablosu(katalog("asistan önerisi retleri", { tr: oneriMetin.tr.ret, en: oneriMetin.en.ret }));
