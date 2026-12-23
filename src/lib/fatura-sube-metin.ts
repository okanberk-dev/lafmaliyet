/** Faturanın şubesini seçmenin retleri (Faturalar; Tahmini stok › Bu şubeye gelen faturalar) */

import { hatalariKaydet } from "@/lib/dil/hata";
import { katalog } from "@/lib/dil/katalog";

export const faturaSubeMetin = katalog("faturanın şubesi", {
  tr: {
    subeYok: "Şube bulunamadı; sayfayı yenileyin",
    faturaYok: "Faturalar bulunamadı; silinmiş olabilir. Sayfayı yenileyin.",
  },
  en: {
    subeYok: "Branch not found; refresh the page",
    faturaYok: "Invoices not found; they may have been deleted. Refresh the page.",
  },
});
hatalariKaydet(faturaSubeMetin);
