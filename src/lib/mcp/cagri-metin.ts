/** Hesabım › Son sorular satırlarının sözleri (src/lib/mcp/oauth.ts `callSummary`, `whenLabel`) */

import { katalog } from "../dil/katalog";

type Sozluk = Record<string, string>;
interface CagriMetinleri {
  bugun: (saat: string) => string;
  dun: (saat: string) => string;
  arac: Sozluk;
  aralik: Sozluk;
  siralama: Sozluk;
  sonrasi: (gun: string) => string;
  bitis: (gun: string) => string;
  yil: (y: number) => string;
  buAy: string;
  urun: (n: number) => string;
  son30: string;
  butunTedarikciler: string;
  borcaGore: string;
  gun45: string;
  nakitPlani: string;
}

export const cagriMetin = katalog<CagriMetinleri>("Claude bağlantısının soruları", {
  tr: {
    bugun: (saat) => `Bugün ${saat}`,
    dun: (saat) => `Dün ${saat}`,
    arac: {
      ay_ozeti: "Ay özeti",
      urun_karliligi: "Ürün kârlılığı",
      zam_etkisi: "Zam etkisi",
      tedarikci_ozeti: "Tedarikçi",
      odemeler: "Ödemeler",
      kasa_raporlari: "Kasa raporları",
      ara: "Arama",
      zayi_ikram: "Zayi ve ikram",
      karaoke_ozeti: "Karaoke",
      hammadde_fiyat_gecmisi: "Hammadde fiyat geçmişi",
    },
    aralik: { gecikmis: "gecikenler", hafta: "bu hafta", ay: "bu ay", "45gun": "45 gün" },
    siralama: { toplam_kar: "toplam kâr", birim_kar: "birim kâr", marj: "marj", adet: "adet", zarar: "en az kâr" },
    sonrasi: (gun) => `${gun} sonrası`,
    bitis: (gun) => `bitiş ${gun}`,
    yil: (y) => `${y} yılı`,
    buAy: "bu ay",
    urun: (n) => `${n} ürün`,
    son30: "son 30 gün",
    butunTedarikciler: "bütün tedarikçiler",
    borcaGore: "borca göre",
    gun45: "45 gün",
    nakitPlani: "nakit planı",
  },
  en: {
    bugun: (saat) => `Today ${saat}`,
    dun: (saat) => `Yesterday ${saat}`,
    arac: {
      ay_ozeti: "Month summary",
      urun_karliligi: "Product profitability",
      zam_etkisi: "Effect of price rises",
      tedarikci_ozeti: "Supplier",
      odemeler: "Payments",
      kasa_raporlari: "Till reports",
      ara: "Search",
      zayi_ikram: "Waste and comps",
      karaoke_ozeti: "Karaoke",
      hammadde_fiyat_gecmisi: "Ingredient price history",
    },
    aralik: { gecikmis: "overdue", hafta: "this week", ay: "this month", "45gun": "45 days" },
    siralama: { toplam_kar: "total profit", birim_kar: "profit per item", marj: "margin", adet: "quantity", zarar: "lowest profit" },
    sonrasi: (gun) => `from ${gun}`,
    bitis: (gun) => `until ${gun}`,
    yil: (y) => `year ${y}`,
    buAy: "this month",
    urun: (n) => `${n} ${n === 1 ? "product" : "products"}`,
    son30: "last 30 days",
    butunTedarikciler: "all suppliers",
    borcaGore: "by debt",
    gun45: "45 days",
    nakitPlani: "cash plan",
  },
});
