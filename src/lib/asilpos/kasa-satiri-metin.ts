/**
 * AsilPOS Merkez'in kasa satırında Türkçe gelen sözler okuyanın dilinde: lisansın durumu, son sürümün neden gönderilmediği,
 * kasadaki güncelleme, sabitleyen. Türkçeleri kasa deposunun kendi cümleleridir (shared/lisans.ts, api/_merkez.ts
 * `updateStatusLabel`, shared/menu-kipi-uyumu.ts, shared/profil.ts), İngilizceleri kasanın sözlüğündeki gibi. Okuyan
 * işlevler: kasa-satiri.ts
 */

import { cogul } from "@/lib/dil/cogul";
import { katalog } from "@/lib/dil/katalog";

type Metin = string | number;

export const kasaSatiriMetin = katalog("merkez kasa satırı", {
  tr: {
    panel: "Asil yönetim paneli",
    lisans: {
      etkin: "Lisans etkin",
      bitiyor: (tarih: Metin, gun: Metin) => `Lisans ${tarih} tarihinde bitiyor: ${gun} gün kaldı`,
      etkinTarih: (tarih: Metin) => `Lisans ${tarih} tarihine kadar etkin`,
      deneme: (gun: Metin) => `Deneme süresi: ${gun} gün kaldı`,
      neden: { sure: "Lisansın süresi doldu", pasif: "Lisans pasif", deneme: "Deneme süresi bitti" },
      uyari: (neden: Metin, gun: Metin) => `${neden}: ${gun} gün sonra yeni satış kapanacak`,
      cevrimdisi: (neden: Metin) => `${neden}: kasa Merkez'e ulaşamıyor, satış sürüyor. İnternet gelince lisans denetlenir`,
      kapali: (neden: Metin) => `${neden}: yeni satış kapalı. Kayıtlar ve raporlar açık`,
    },
    guncelleme: {
      guncel: "Güncel",
      gunSonunda: "Gün sonunda kurulacak",
      simdi: "Şimdi kuruluyor",
      secim: "Kasada seçim bekliyor",
      kuruldu: "Kuruldu",
      indiriliyor: "İndiriliyor",
      gunKapaninca: "Gün kapanınca kurulacak",
      kuruluyor: "Kuruluyor",
      deneniyor: "Yeni sürüm deneniyor",
      dondu: "Sorun çıktı, eski sürüme döndü",
      hata: "Sorun çıktı",
      kapali: "Güncelleme kapalı",
      bilinmiyor: "Durum bilinmiyor",
    },
    engel: {
      panelMenu: (surum: Metin) => `Son sürüm ${surum} menünün Asil yönetim panelinden alınmasını bilmiyor; bu dükkânın menüsü bozulmasın diye o sürüm gönderilmez. Daha yeni bir sürüm çıkınca gönderilebilir`,
      // Kiplerin kodu ("karma") yalnız Türkçe cümlede: ekranda adları geçmez
      kip: (surum: Metin, kipler: Metin) => `Son sürüm ${surum} bu kasanın menü kaynağını (${kipler}) bilmiyor; bu dükkânın menüsü bozulmasın diye o sürüm gönderilmez. Daha yeni bir sürüm çıkınca gönderilebilir`,
      profil: (surum: Metin) => `Son sürüm ${surum} bu dükkânın şube profilini (ülke, para birimi, vergi) bilmiyor; tutarlar ve vergi yanlış görünmesin diye o sürüm gönderilmez. Daha yeni bir sürüm çıkınca gönderilebilir`,
      genel: "Son sürüm bu dükkâna gönderilmiyor.",
    },
  },
  en: {
    panel: "the Asil admin panel",
    lisans: {
      etkin: "Licence active",
      bitiyor: (tarih, gun) => `The licence ends on ${tarih}: ${cogul(Number(gun), "day", "days")} left`,
      etkinTarih: (tarih) => `Licence active until ${tarih}`,
      deneme: (gun) => `Trial period: ${cogul(Number(gun), "day", "days")} left`,
      neden: { sure: "The licence has expired", pasif: "The licence is inactive", deneme: "The trial period has ended" },
      uyari: (neden, gun) => `${neden}: new sales close in ${cogul(Number(gun), "day", "days")}`,
      cevrimdisi: (neden) => `${neden}: the till can’t reach AsilPOS Merkez, so sales go on. The licence is checked when the internet is back`,
      kapali: (neden) => `${neden}: new sales are closed. Records and reports stay open`,
    },
    guncelleme: {
      guncel: "Up to date",
      gunSonunda: "Installs after the end of day",
      simdi: "Installing now",
      secim: "Waiting for a choice at the till",
      kuruldu: "Installed",
      indiriliyor: "Downloading",
      gunKapaninca: "Installs once the day is closed",
      kuruluyor: "Installing",
      deneniyor: "Trying the new version",
      dondu: "Something went wrong; it went back to the old version",
      hata: "Something went wrong",
      kapali: "Updates are off",
      bilinmiyor: "Status not known",
    },
    engel: {
      panelMenu: (surum) => `The latest version ${surum} doesn’t support a menu that comes from the Asil admin panel, so it isn’t sent to this shop and its menu stays intact. A newer version can be sent when it comes out.`,
      kip: (surum) => `The latest version ${surum} doesn’t support this till’s menu source, so it isn’t sent to this shop and its menu stays intact. A newer version can be sent when it comes out.`,
      profil: (surum) => `The latest version ${surum} doesn’t support this shop’s branch profile (country, currency, tax), so it isn’t sent and amounts and tax stay correct. A newer version can be sent when it comes out.`,
      genel: "The latest version isn’t sent to this shop.",
    },
  },
});
