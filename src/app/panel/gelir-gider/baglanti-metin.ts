/** Gelir-gider satırlarının kaynak bağlantıları (row-links.ts; Genel bakış'ın dökümü de kullanır) */

import { katalog } from "@/lib/dil/katalog";

export const gelirGiderBaglanti = katalog("gelir-gider bağlantıları", {
  tr: {
    linkFaturalar: (ay: string | number) => `Faturalar · ${ay}`,
    linkSatislar: (ay: string | number) => `Satışlar · ${ay}`,
    linkHarcamalar: (ay: string | number) => `Aylık harcamalar · ${ay}`,
    linkSayim: (ay: string | number) => `Stok sayımı · ${ay}`,
    linkMaaslar: "Maaşlar",
    linkSabit: "Sabit giderler",
  },
  en: {
    linkFaturalar: (ay) => `Invoices · ${ay}`,
    linkSatislar: (ay) => `Sales · ${ay}`,
    linkHarcamalar: (ay) => `Monthly spending · ${ay}`,
    linkSayim: (ay) => `Stock count · ${ay}`,
    linkMaaslar: "Payroll",
    linkSabit: "Fixed expenses",
  },
});
