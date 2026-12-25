/** Şube karşılaştırmanın satır adları (src/lib/sube-karsilastirma.ts) ve Kayıp önleme'nin ölçü adları (src/lib/kayip-onleme.ts) */

import { katalog } from "./dil/katalog";

export const raporSatirMetin = katalog("rapor satırları", {
  tr: {
    satir: {
      ciro: { ad: "Ciro (KDV dahil)", ipucu: "Gelir-gider'in kasa cirosu: KDV dahil, ödenmez / ikram hariç" },
      "acik-gun": { ad: "Açık gün", ipucu: "Gelir-gider'in açık günü" },
      gunluk: { ad: "Açık gün başına ciro", ipucu: "Ciro ÷ açık gün" },
      fis: { ad: "Fiş sayısı", ipucu: "Kasa satırlarındaki fiş (adisyon) sayısı; yazılmayan gün sayılmaz" },
      sepet: { ad: "Ortalama sepet", ipucu: "Fişi bilinen günlerin cirosu ÷ fiş sayısı" },
      "kasa-farki": { ad: "Kasa farkı", ipucu: "Kasa raporlarının kasa farkı toplamı (eksik eksi, fazla artı)" },
      ikram: { ad: "Ödenmez / ikram (Z)", ipucu: "Z'deki ödenmez / ikram tutarı, menü fiyatıyla" },
      "ikram-oran": { ad: "Ödenmez / ciro", ipucu: "Ödenmez / ikram ÷ ciro (KDV dahil)" },
      indirim: { ad: "İndirim (Z)", ipucu: "Z'deki indirim toplamı; girilmeyen gün sayılmaz" },
      zayi: { ad: "Zayi (malzeme maliyeti)", ipucu: "Zayi & ikram'ın ay özeti: kayıtlı zayinin malzeme maliyeti, KDV hariç" },
      "ikram-maliyet": { ad: "İkram (malzeme maliyeti)", ipucu: "Zayi & ikram'ın ay özeti: ikramın malzeme maliyeti, KDV hariç" },
      "ciro-net": { ad: "Ciro (KDV hariç)", ipucu: "Gelir-gider'in kâra giren cirosu" },
      mal: { ad: "Mal maliyeti", ipucu: "Gelir-gider: şubenin satışından reçeteye göre" },
      "mal-oran": { ad: "Mal maliyeti / ciro", ipucu: "Mal maliyeti ÷ ciro (KDV hariç)" },
      iscilik: { ad: "İşçilik", ipucu: "Gelir-gider'in personel giderleri (işveren maliyeti)" },
      "iscilik-oran": { ad: "İşçilik / ciro", ipucu: "İşçilik ÷ ciro (KDV hariç)" },
      gider: { ad: "Giderler (mal dahil)", ipucu: "Gelir-gider'in toplam gideri; işletme geneli giderler şubeye bölünmez" },
      kar: { ad: "Kâr / zarar", ipucu: "Gelir-gider: ciro (KDV hariç) − giderler" },
      "kar-oran": { ad: "Kâr / ciro", ipucu: "Kâr ÷ ciro (KDV hariç)" },
    },
    olcu: { cashDiff: "Kasa farkı", iptal: "İptal", ikram: "İkram / ödenmez", discount: "İndirim" },
    /** Cümle ortasında */
    olcuIc: { cashDiff: "kasa farkı", iptal: "iptal", ikram: "ikram / ödenmez", discount: "indirim" },
  },
  en: {
    satir: {
      ciro: { ad: "Revenue (incl. VAT)", ipucu: "Till revenue in Income & expenses: incl. VAT, excluding no charge / comp" },
      "acik-gun": { ad: "Open days", ipucu: "Open days in Income & expenses" },
      gunluk: { ad: "Revenue per open day", ipucu: "Revenue ÷ open days" },
      fis: { ad: "Number of receipts", ipucu: "Number of receipts (bills) on the till lines; days without a number aren’t counted" },
      sepet: { ad: "Average receipt", ipucu: "Revenue of days with a known number of receipts ÷ number of receipts" },
      "kasa-farki": { ad: "Cash difference", ipucu: "Total cash difference of the cash reports (minus is short, plus is over)" },
      ikram: { ad: "No charge / comp (Z)", ipucu: "No charge / comp amount on the Z report, at menu prices" },
      "ikram-oran": { ad: "No charge / revenue", ipucu: "No charge / comp ÷ revenue (incl. VAT)" },
      indirim: { ad: "Discounts (Z)", ipucu: "Total discounts on the Z report; days without an entry aren’t counted" },
      zayi: { ad: "Waste (ingredient cost)", ipucu: "Month summary in Waste & comps: ingredient cost of recorded waste, excl. VAT" },
      "ikram-maliyet": { ad: "Comps (ingredient cost)", ipucu: "Month summary in Waste & comps: ingredient cost of comps, excl. VAT" },
      "ciro-net": { ad: "Revenue (excl. VAT)", ipucu: "The revenue that counts towards profit in Income & expenses" },
      mal: { ad: "Cost of goods", ipucu: "Income & expenses: by recipe from the branch’s sales" },
      "mal-oran": { ad: "Cost of goods / revenue", ipucu: "Cost of goods ÷ revenue (excl. VAT)" },
      iscilik: { ad: "Labour", ipucu: "Staff costs in Income & expenses (employer cost)" },
      "iscilik-oran": { ad: "Labour / revenue", ipucu: "Labour ÷ revenue (excl. VAT)" },
      gider: { ad: "Expenses (goods included)", ipucu: "Total expenses in Income & expenses; business-wide expenses aren’t split between branches" },
      kar: { ad: "Profit / loss", ipucu: "Income & expenses: revenue (excl. VAT) − expenses" },
      "kar-oran": { ad: "Profit / revenue", ipucu: "Profit ÷ revenue (excl. VAT)" },
    },
    olcu: { cashDiff: "Cash difference", iptal: "Cancellations", ikram: "Comp / no charge", discount: "Discounts" },
    olcuIc: { cashDiff: "cash difference", iptal: "cancellations", ikram: "comp / no charge", discount: "discounts" },
  },
});
