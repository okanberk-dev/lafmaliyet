/**
 * Yabancı şubenin ay ve yıl özetinin cümleleri (./yabanci-ay.ts). Asistanın ve Claude bağlantısının cevabı Türkçe yarıyla
 * kurulur; İngilizcesi yalnız indirilen dosyada (src/app/api/export/yabanci-kitap.ts) yazar
 */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

export const yabanciAyMetin = katalog("yabancı şubenin özeti", {
  tr: {
    karHesabi: (kar: string, ciro: string, gider: string, sonuc: string) => `${kar} = KDV hariç ciro − kayıtlı giderler = ${ciro} − ${gider} = ${sonuc}`,
    netCiro: (ciro: string, iade: string, belge: string, sonuc: string) => `Net ciro (KDV dahil) = POS cirosu ${ciro} − önceki gün iadeleri ${iade} (${belge} belge) = ${sonuc}`,
    tekSeferde: (ciro: string, bolen: string, oran: string) => `${ciro} ÷ ${bolen} (ayın cirosu tek seferde, ülkenin standart oranı ${oran})`,
    dokumden: (gun: string, ciro: string, matrah: string) => `${gun} gün kasanın KDV dökümünden (ciro ${ciro}, matrah ${matrah})`,
    oranla: (gun: string, ciro: string, bolen: string, matrah: string) => `${gun} gün ülkenin standart oranıyla (${ciro} ÷ ${bolen} = ${matrah})`,
    iadeMatrahi: (matrah: string) => ` − önceki gün iadelerinin matrahı ${matrah}`,
    kdvHaric: (nasil: string, iade: string, net: string, kdv: string) => `KDV hariç ciro = ${nasil}${iade} = ${net}; KDV ${kdv}`,
    giderler: (sabit: string, harcama: string, toplam: string, not: string) => `Kayıtlı giderler = şubenin sabit giderleri ${sabit} + aylık harcamaları ${harcama} = ${toplam}. ${not}`,
    acikGuneGore: (gun: string, ayGunu: string) => `Sabit giderler açık güne göre: ${gun} / ${ayGunu} gün`,
    gecenGuneGore: (gun: string, ayGunu: string) => `Sabit giderler ayın geçen gününe göre (açık gün kasa raporlarından): ${gun} / ${ayGunu} gün`,
    ciroYok: (ay: string, yalnizGider: boolean) =>
      `${ay} için POS cirosu girilmedi (Satışlar'daki ay bilgisi ya da kasa raporu): ${yalnizGider ? "kâr yalnız kayıtlı giderlerle bulundu, ciro sıfır sayıldı" : "kâr hesaplanmadı"}.`,
    oranYok: "Şubenin ülkesinin KDV oranı bilinmiyor: KDV hariç ciro ve kâr hesaplanmadı.",
    ayBilgisi: "Ciro ve açık gün: Satışlar'a girilen ay bilgisi",
    giderKaynagi: "Giderler: şubenin kendi sabit giderleri (açık güne göre) ve aylık harcamaları (Gelir-gider)",
    paraBirimi: (kod: string) => `Tutarlar ${kod}; para dönüşümü yok`,
    yilKari: (kar: string, oran: string) =>
      `Her ayın ${kar} = KDV hariç ciro (günün kasa KDV dökümünden; dökümü olmayan gün ülkenin oranıyla, ${oran}) − şubenin sabit giderleri ve aylık harcamaları`,
    yilOranYok: "Ülkenin KDV oranı bilinmediği için KDV hariç ciro ve kâr hesaplanmadı; ciro KDV dahil",
    yilAylari: (yil: string, sayi: string, aylar: string, sonuc: string) => `${yil}: ${sayi} ay (${aylar})${sonuc}`,
    yilSonucu: (ciro: string, gider: string, kar: string) => ` → KDV hariç ciro ${ciro} − gider ${gider} = ${kar}`,
    yilBos: (yil: string) => `${yil} yılında cirosu ya da gideri olan ay yok`,
    yilKaynagi: "Gelir-gider tablosu: ciro Satışlar'daki ay bilgisinden ya da kasa raporlarından, giderler şubenin sabit giderlerinden ve aylık harcamalarından",
  },
  en: {
    karHesabi: (kar, ciro, gider, sonuc) => `${kar} = revenue excl. VAT − recorded expenses = ${ciro} − ${gider} = ${sonuc}`,
    netCiro: (ciro, iade, belge, sonuc) => `Net revenue (incl. VAT) = POS revenue ${ciro} − refunds of earlier days ${iade} (${cogul(belge, "document", "documents")}) = ${sonuc}`,
    tekSeferde: (ciro, bolen, oran) => `${ciro} ÷ ${bolen} (the month’s revenue in one go, the country’s standard rate ${oran})`,
    dokumden: (gun, ciro, matrah) => `${cogul(gun, "day", "days")} from the till’s VAT breakdown (revenue ${ciro}, net amount ${matrah})`,
    oranla: (gun, ciro, bolen, matrah) => `${cogul(gun, "day", "days")} at the country’s standard rate (${ciro} ÷ ${bolen} = ${matrah})`,
    iadeMatrahi: (matrah) => ` − net amount of the refunds of earlier days ${matrah}`,
    kdvHaric: (nasil, iade, net, kdv) => `Revenue excl. VAT = ${nasil}${iade} = ${net}; VAT ${kdv}`,
    giderler: (sabit, harcama, toplam, not) => `Recorded expenses = the branch’s fixed expenses ${sabit} + its monthly spending ${harcama} = ${toplam}. ${not}`,
    acikGuneGore: (gun, ayGunu) => `Fixed expenses by open days: ${gun} of ${ayGunu} days`,
    gecenGuneGore: (gun, ayGunu) => `Fixed expenses by the days of the month so far (open days come from the cash reports): ${gun} of ${ayGunu} days`,
    ciroYok: (ay, yalnizGider) =>
      `No POS revenue entered for ${ay} (month details in Sales or a cash report): ${yalnizGider ? "profit uses recorded expenses only, with revenue as zero" : "profit isn’t worked out"}.`,
    oranYok: "The VAT rate of the branch’s country isn’t known: revenue excl. VAT and profit aren’t worked out.",
    ayBilgisi: "Revenue and open days: the month details entered in Sales",
    giderKaynagi: "Expenses: the branch’s own fixed expenses (by open days) and monthly spending (Income & expenses)",
    paraBirimi: (kod) => `Amounts are in ${kod}; nothing is converted`,
    yilKari: (kar, oran) =>
      `Each month’s ${kar} = revenue excl. VAT (from the till’s VAT breakdown of the day; at the country’s rate, ${oran}, on days without one) − the branch’s fixed expenses and monthly spending`,
    yilOranYok: "The country’s VAT rate isn’t known, so revenue excl. VAT and profit aren’t worked out; revenue includes VAT",
    yilAylari: (yil, sayi, aylar, sonuc) => `${yil}: ${cogul(sayi, "month", "months")} (${aylar})${sonuc}`,
    yilSonucu: (ciro, gider, kar) => ` → revenue excl. VAT ${ciro} − expenses ${gider} = ${kar}`,
    yilBos: (yil) => `No month with revenue or expenses in ${yil}`,
    yilKaynagi: "Income & expenses table: revenue comes from the month details in Sales or from the cash reports, expenses from the branch’s fixed expenses and monthly spending",
  },
});
