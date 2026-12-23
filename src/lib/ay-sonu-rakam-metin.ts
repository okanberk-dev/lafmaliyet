/**
 * Genel bakış'ın "Ay sonu tahmini kâr/zarar" rakamı: ipucu, tahmin yokken alt satırı ve dökümü (src/lib/calc/ay-sonu-text.ts).
 * Ay sonu tahmini kartının kendisi (blokları, uyarıları, gün gün listesi) henüz yalnız Türkçe
 */

import { katalog } from "./dil/katalog";

/** Tahmin edilen giderin nereden geldiği (src/lib/calc/ay-sonu.ts `estimates[].source`): Türkçesi motorun yazdığı */
const KAYNAK_EN: Readonly<Record<string, string>> = {
  "geçen ayın tutarı; bu ay daha az girildi": "last month’s amount; less entered this month",
  "geçen ayın tutarı; bu ay girilmedi": "last month’s amount; not entered this month",
  "geçen ayın tutarı; bu ay yazılmadı": "last month’s amount; not written this month",
};

export const aySonuRakamMetin = katalog("ay sonu rakamı", {
  tr: {
    bilgi: "Böyle giderse: bugüne kadarki Gelir-gider kârı + kalan günlerin cirosu × katkı payı − ayın kalan sabit gideri. Ayrıntısı Ay sonu tahmini kartında.",
    baslik: (ay: string) => `${ay} ay sonu tahmini`,
    erken: (n: number, sube: boolean) => (n > 0 ? `Henüz erken: ${n} günlük kasa verisi var` : sube ? "Henüz erken: bu şubede kasa verisi yok" : "Henüz erken: kasa verisi yok"),
    oranYok: "Henüz erken: maliyet oranı için veri az",
    aciklama: "Böyle giderse: bugüne kadarki Gelir-gider kârı + kalan günlerin cirosu × katkı payı − ayın kalan sabit gideri − henüz girilmemiş giderlerin tahmini.",
    kasaVerisiAz: "Kasa verisi az: tahmin için en az 14 kasa günü gerekiyor.",
    oranIcinVeriAz: "Maliyet oranı için bu ay en az 7 açık gün ya da geçen ayın Gelir-gider'i gerekiyor.",
    personel: "Personel",
    faturalar: "Faturalar",
    kira: "Kira",
    genel: "İşletme genel giderleri",
    ciroKdvHaric: "Ciro (KDV hariç)",
    urunMaliyeti: "Ürün maliyeti",
    komisyon: "Kart ve platform komisyonu",
    sabitGiderler: "Sabit giderler",
    gelmemisKomisyon: "Gelmemiş komisyon faturaları",
    gecenAyinOraniyla: "geçen ayın oranıyla",
    buguneKadar: "Bugüne kadar",
    kalanGun: (n: number) => `Kalan ${n} gün`,
    kalanCiro: "Kalan günlerin cirosu (KDV hariç)",
    ortanca: "son 4 haftanın aynı günlerinin ortancası",
    degiskenMaliyet: (oran: string) => `Değişken maliyet ${oran}`,
    kalanSabitGider: "Ayın kalan sabit gideri",
    tahminEdilenler: "Tahmin edilen kalemler",
    tahminiKarZarar: "Tahmini kâr / zarar",
    kaynak: (motorun: string) => motorun,
  },
  en: {
    bilgi: "At this rate: the Income & expenses profit so far + revenue of the remaining days × contribution margin − the month’s remaining fixed costs. Details are in the Month-end estimate card.",
    baslik: (ay) => `${ay} month-end estimate`,
    erken: (n, sube) => (n > 0 ? `Too early: till data for ${n} ${n === 1 ? "day" : "days"}` : sube ? "Too early: no till data in this branch" : "Too early: no till data"),
    oranYok: "Too early: not enough data for a cost ratio",
    aciklama: "At this rate: the Income & expenses profit so far + revenue of the remaining days × contribution margin − the month’s remaining fixed costs − the estimate for expenses not entered yet.",
    kasaVerisiAz: "Not enough till data: the estimate needs at least 14 till days.",
    oranIcinVeriAz: "The cost ratio needs at least 7 open days this month, or last month’s Income & expenses.",
    personel: "Staff",
    faturalar: "Invoices",
    kira: "Rent",
    genel: "General business expenses",
    ciroKdvHaric: "Revenue (excl. VAT)",
    urunMaliyeti: "Product cost",
    komisyon: "Card and platform commission",
    sabitGiderler: "Fixed costs",
    gelmemisKomisyon: "Commission invoices not received yet",
    gecenAyinOraniyla: "at last month’s rate",
    buguneKadar: "So far",
    kalanGun: (n) => `Remaining ${n} ${n === 1 ? "day" : "days"}`,
    kalanCiro: "Revenue of the remaining days (excl. VAT)",
    ortanca: "median of the same weekdays in the last 4 weeks",
    degiskenMaliyet: (oran) => `Variable costs ${oran}`,
    kalanSabitGider: "Remaining fixed costs of the month",
    tahminEdilenler: "Estimated items",
    tahminiKarZarar: "Estimated profit / loss",
    kaynak: (motorun) => KAYNAK_EN[motorun] ?? motorun,
  },
});
