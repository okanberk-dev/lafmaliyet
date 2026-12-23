/** Paraşüt bağlantısının, Paraşüt ekranı dışından da görülen iletileri (Sayım › Eldeki stok: "Şimdi çek") */

import { hatalariKaydet } from "@/lib/dil/hata";
import { katalog } from "@/lib/dil/katalog";

export const parasutHata = katalog("Paraşüt hataları", {
  tr: {
    ayarEksik: (alanlar: string) => `Paraşüt bağlantı ayarları eksik: ${alanlar}. Paraşüt entegrasyonu › Bağlantı kartından girin.`,
    firmaNo: "Firma numarası",
    suruyor: "Paraşüt eşitlemesi zaten sürüyor; bir iki dakika sonra yeniden deneyin.",
  },
  en: {
    ayarEksik: (alanlar) => `Paraşüt connection settings are missing: ${alanlar}. Enter them in Paraşüt integration, on the connection card.`,
    firmaNo: "Company number",
    suruyor: "A Paraşüt sync is already running; try again in a minute or two.",
  },
});
hatalariKaydet(parasutHata);
