/**
 * Açılış saatlerinin sözleri (docs/SUBE.md › Açılış saatleri): kart, formun denetimi (site-hours.ts) ve sitenin yanıtları
 * (src/server/site-hours.ts). Eylem hatayı Türkçe döndürür, ekran isteğin dilinde gösterir (kayıt defteri)
 */

import { hataTablosu } from "./dil/hata-kalip";
import { katalog } from "./dil/katalog";

const GUN_EN = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" } as const;

export const siteSaatMetin = katalog("açılış saatleri", {
  tr: {
    gunler: { mon: "Pazartesi", tue: "Salı", wed: "Çarşamba", thu: "Perşembe", fri: "Cuma", sat: "Cumartesi", sun: "Pazar" } as Readonly<Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", string>>,
    kart: {
      baslik: "Açılış saatleri",
      aciklama: "Sitede, uygulamada ve masa siparişinde görünen saatler. Kapanış açılıştan önceyse ertesi gün (gece yarısını geçer).",
      okunamadi: "Saatler siteden okunamadı",
      sitede: (satir: string) => ` Sitede: ${satir}`,
      kapali: "Kapalı",
      acikEtiketi: (sube: string, gun: string) => `${sube}: ${gun} açık`,
      acilis: "Açılış",
      kapanis: "Kapanış",
      varsayilanaDon: "Sitenin varsayılanına dön",
      kaydedildi: (sube: string) => `${sube}: açılış saatleri kaydedildi`,
      kaydedildiMetin: "Site ve masa siparişi hemen, uygulama birkaç dakikada yeni saati kullanır.",
      listedeYok: "Site bu şubeyi saat listesinde göstermiyor.",
    },
    kaynak: {
      panel: "Panelden girildi.",
      ayarlar: "Sitenin Ayarlar › Saatler'inde girilmiş. Saatler buradan değişir; site ve uygulama buradan alır.",
      site: (satir: string) => `Sitedeki varsayılan${satir ? `: ${satir}` : ""}. Kaydedince bu şubenin saati olur.`,
      yok: "Site bu şubenin saatini bilmiyor; masa siparişi ana şubenin saatine bakar.",
    },
  },
  en: {
    gunler: GUN_EN,
    kart: {
      baslik: "Opening hours",
      aciklama: "The hours shown on the website, in the app and for table orders. If closing is before opening, it is the next day (past midnight).",
      okunamadi: "The hours couldn’t be read from the website",
      sitede: (satir) => ` On the website: ${satir}`,
      kapali: "Closed",
      acikEtiketi: (sube, gun) => `${sube}: open on ${gun}`,
      acilis: "Opens",
      kapanis: "Closes",
      varsayilanaDon: "Go back to the website’s default",
      kaydedildi: (sube) => `${sube}: opening hours saved`,
      kaydedildiMetin: "The website and table orders use the new hours straight away, the app within a few minutes.",
      listedeYok: "The website doesn’t list the hours of this branch.",
    },
    kaynak: {
      panel: "Entered in the panel.",
      ayarlar: "Entered in the website’s settings. The hours are changed here; the website and the app take them from here.",
      site: (satir) => `The website’s default${satir ? `: ${satir}` : ""}. Once you save, these become this branch’s hours.`,
      yok: "The website doesn’t know this branch’s hours; table orders use the main branch’s hours.",
    },
  },
});

/** Formun ve sitenin retleri; günün adı metnin içinde olduğu için gün gün yazılır (her Türkçe cümlenin tek İngilizcesi) */
const gunRetleri = (gun: string, dil: "tr" | "en") =>
  dil === "tr"
    ? {
        acilisBicimi: `${gun}: açılış saati SS:DD olmalı`,
        kapanisBicimi: `${gun}: kapanış saati SS:DD olmalı`,
        open: `${gun}: açılış saati site tarafından kabul edilmedi`,
        close: `${gun}: kapanış saati site tarafından kabul edilmedi`,
        closed: `${gun}: kapalı işareti site tarafından kabul edilmedi`,
      }
    : {
        acilisBicimi: `${gun}: the opening time must be HH:MM`,
        kapanisBicimi: `${gun}: the closing time must be HH:MM`,
        open: `${gun}: the website didn’t accept the opening time`,
        close: `${gun}: the website didn’t accept the closing time`,
        closed: `${gun}: the website didn’t accept the closed setting`,
      };
const gunGun = (gunler: Readonly<Record<keyof typeof GUN_EN, string>>, dil: "tr" | "en") => ({
  mon: gunRetleri(gunler.mon, dil),
  tue: gunRetleri(gunler.tue, dil),
  wed: gunRetleri(gunler.wed, dil),
  thu: gunRetleri(gunler.thu, dil),
  fri: gunRetleri(gunler.fri, dil),
  sat: gunRetleri(gunler.sat, dil),
  sun: gunRetleri(gunler.sun, dil),
});

export const siteSaatHata = katalog("açılış saati retleri", {
  tr: {
    gun: gunGun(siteSaatMetin.tr.gunler, "tr"),
    subeYok: "Site bu şubeyi tanımıyor",
    varsayilanYok: "Site bu şubenin saatini varsayılana döndüremez",
    yanitYok: "Site yanıt vermedi; biraz sonra yeniden deneyin.",
    surumEski: "Sitenin bu sürümü şube saatlerini panele açmıyor.",
    anlasilmadi: "Sitenin yanıtı anlaşılamadı.",
    kurulmadi: "Site bağlantısı kurulu değil.",
    kabulEtmedi: "Site saati kabul etmedi.",
    imza: "Site imzayı kabul etmedi (bağlantı anahtarı farklı).",
    subeBulunamadi: "Şube bulunamadı.",
    siteyeBagliDegil: (sube: string) => `${sube} siteye bağlı değil: açılış saatleri sitede gösterilmiyor.`,
  },
  en: {
    gun: gunGun(GUN_EN, "en"),
    subeYok: "The website doesn’t recognise this branch",
    varsayilanYok: "The website can’t reset this branch’s hours to the default",
    yanitYok: "The website didn’t answer; try again in a moment.",
    surumEski: "This version of the website doesn’t give the panel access to branch hours.",
    anlasilmadi: "The website’s answer couldn’t be read.",
    kurulmadi: "The website connection isn’t set up.",
    kabulEtmedi: "The website didn’t accept the hours.",
    imza: "The website didn’t accept the signature (the connection key is different).",
    subeBulunamadi: "Branch not found.",
    siteyeBagliDegil: (sube) => `${sube} isn’t connected to the website: its opening hours aren’t shown there.`,
  },
});
hataTablosu(siteSaatHata);
