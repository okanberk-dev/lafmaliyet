/** Yönetim konsolunun kabuğunun metinleri (üst çubuk, bölümler, kişi menüsü); sekmelerin Türkçesi src/lib/yonetim-host.ts KONSOL_SEKMELERI ile aynı */

import { katalog } from "@/lib/dil/katalog";

export const konsolMetin = katalog("konsol", {
  tr: {
    icerigeGec: "İçeriğe geç",
    cikis: "Çıkış",
    ad: "Yönetim konsolu",
    paneleGit: "Asil yönetim paneline git",
    hesapVeGorunum: (ad: string | number) => `${ad}: hesap ve görünüm`,
    bolumler: "Konsol bölümleri",
    kisa: "Konsol",
    sekme: {
      genel: { ad: "Genel durum", kisa: "Genel" },
      subeler: { ad: "Şubeler ve kasalar", kisa: "Şubeler" },
      yoneticiler: { ad: "Yöneticiler", kisa: "Yöneticiler" },
      lisans: { ad: "Lisans ve güncelleme", kisa: "Lisans" },
    },
  },
  en: {
    icerigeGec: "Skip to content",
    cikis: "Log out",
    ad: "Management console",
    paneleGit: "Go to the Asil admin panel",
    hesapVeGorunum: (ad) => `${ad}: account and appearance`,
    bolumler: "Console sections",
    kisa: "Console",
    sekme: {
      genel: { ad: "Overview", kisa: "Overview" },
      subeler: { ad: "Branches and tills", kisa: "Branches" },
      yoneticiler: { ad: "Admins", kisa: "Admins" },
      lisans: { ad: "Licence and updates", kisa: "Licence" },
    },
  },
});
