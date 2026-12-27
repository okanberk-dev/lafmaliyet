/**
 * Yönetim konsolu › Şubeler ve kasalar sayfasının kendi metinleri: başlığın altı ve online kanallar. Sayfanın adı
 * src/lib/yonetim-metin.ts'te, "Yeni şube" src/lib/konsol-sihirbaz-adlari-metin.ts'te, şubelerin listesi ve pencereler
 * src/components/sube-ekleme/metin.ts'te, Silinenler src/components/sube-islemleri/metin.ts'te
 */

import { katalog } from "@/lib/dil/katalog";

export const subelerMetin = katalog("konsol şubeler", {
  tr: {
    aciklama:
      "Kasayı bilgisayara kurun, ilk personeli ayarlayın ya da kasayı serbest bırakın. Kapatma, silme, kasa programı, geçiş günü ve kasa anahtarı şubenin Şube işlemleri sayfasında.",
    kanallar: { baslik: "Online kanallar", aciklama: "Kasası olmayan satış kanalları. Kapatma ve silme Şube işlemleri sayfasında." },
  },
  en: {
    aciklama:
      "Set up the till on a computer, set up the first staff or release the till. Closing, deleting, the till software, the switch-over day and the till key are on the branch’s page.",
    kanallar: { baslik: "Online channels", aciklama: "Sales channels without a till. Closing and deleting are on the branch’s page." },
  },
});
