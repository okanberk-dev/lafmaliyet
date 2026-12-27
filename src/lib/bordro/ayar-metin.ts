/**
 * Ayarlar › Personel bordrosu'nun sözleri: kart (payroll-settings-card.tsx), değerin sorunu, değişiklik satırı ve "nereden
 * itibaren etkili" cümlesi (settings.ts). İşlem geçmişine her zaman Türkçesi yazılır
 */

import { katalog } from "../dil/katalog";

export const bordroAyariMetin = katalog("bordro ayarı", {
  tr: {
    kart: {
      aciklama: "Yasal bordronun üç ayarı; işletme geneli, bütün şubeler aynı değerleri kullanır.",
      ozet: (gun: string, oran: string, destek: boolean) => `Dönem başı ${gun} · SGK işveren ${oran}${destek ? " · asgari ücret desteği" : ""}`,
      vazgec: "Vazgeç",
      kaydet: "Kaydet",
      kaydediliyor: "Kaydediliyor…",
      degisiklikYok: "Değişiklik yok",
      kaydedildiNe: "Nakit planı ve hesap kuralı sürümü 3'teki açık aylar yeni ayarla hesaplanır.",
      donem: "Hesap döneminin başı",
      donemIpucu: "İşe başlama günü (vergi levhası). Bordro bu aydan önce hesaplanmaz; yıl içi birikimli matrah en erken bu aydan başlar.",
      sgk: "SGK işveren payı (%)",
      sgkIpucu: (tablo: string, enAz: string, enCok: string) => `Boş bırakılırsa kural tablosundan: ${tablo}. Elle değer ${enAz} ile ${enCok} (indirimsiz yasal oran) arasında.`,
      destek: "Asgari ücret desteği",
      destekAciklama: "Şartlı destek nakit planındaki SGK priminden düşülür (kişi başına günlük tutar × 30). Gelir-gider'i değiştirmez.",
      dusulur: "Düşülür",
      dusulmez: "Düşülmez",
    },
    sorun: {
      okunamadi: "Bordro ayarları okunamadı; sayfayı yenileyin",
      gun: "Hesap döneminin başı geçerli bir gün olmalı",
      erken: "Hesap döneminin başı 2000'den önce olamaz",
      gec: (yil: string) => `Hesap döneminin başı ${yil} sonundan sonra olamaz`,
      destek: "Asgari ücret desteği evet ya da hayır olmalı",
      oran: "SGK işveren payı bir oran olmalı",
      oranOrnek: "SGK işveren payı bir oran olmalı (ör. 19,75)",
      enCok: (oran: string) => `SGK işveren payı en çok ${oran} olabilir (indirimsiz yasal oran)`,
      degismez: "SGK işveren payı elle değiştirilemez",
      enAz: (oran: string) => `SGK işveren payı ${oran}'dan küçük olamaz; yüzde olarak yazın (ör. %19,75 için 19,75)`,
    },
    degisiklik: {
      donem: (once: string, sonra: string) => `Hesap döneminin başı: ${once} → ${sonra}`,
      destek: (once: boolean, sonra: boolean) => `Asgari ücret desteği: ${once ? "evet" : "hayır"} → ${sonra ? "evet" : "hayır"}`,
      sgk: (once: string, sonra: string) => `SGK işveren payı (bordro): ${once} → ${sonra}`,
      tablodan: "kural tablosundan",
    },
    etki: {
      acik: (ay: string) =>
        `Hesap döneminin başı ve SGK işveren payı ${ay} itibaren personel giderini (hesap kuralı sürümü 3 ayları) ve nakit planını değiştirir; asgari ücret desteği yalnız nakit planını.`,
      acikYok: "Hesap kuralı sürümü 3'te açık ay yok: bu ayarlar bugün yalnız nakit planını değiştirir; sürüm 3 girilince o aydan itibaren personel giderini de.",
      degismez: "Sürüm 1 ve 2 ayları ve kapalı aylar değişmez",
      kapali: (ay: string) => `; kapanmış sürüm 3 aylarının (son: ${ay}) personel rakamını değiştirecek kayıt reddedilir.`,
    },
    /** Kapanmış sürüm 3 ayını değiştirecek ayarın reddi (src/lib/calc/legal-lock.ts) */
    kilit: (kisi: string, ay: string) =>
      `${ay} kapalı ve o ayın personel gideri yasal bordrodan (hesap kuralı sürümü 3, yıl içi birikimli matrahla) hesaplandı; ` +
      `bu bordro ayarı kapalı ayın personel rakamını değiştirirdi (${kisi}). Hesap döneminin başı ya da SGK işveren payı değişecekse önce dönemi ` +
      `açın (Ayarlar › Dönem kapanışı); asgari ücret desteği kapalı aylara dokunmaz.`,
  },
  en: {
    kart: {
      aciklama: "Three settings of the statutory payroll; they are business-wide, so every branch uses the same values.",
      ozet: (gun, oran, destek) => `Period starts ${gun} · employer social security ${oran}${destek ? " · minimum wage support" : ""}`,
      vazgec: "Cancel",
      kaydet: "Save",
      kaydediliyor: "Saving…",
      degisiklikYok: "No changes",
      kaydedildiNe: "The cash plan and the open months on calculation rule version 3 are worked out with the new setting.",
      donem: "Start of the accounting period",
      donemIpucu: "The day the business started (on the tax certificate). Payroll isn’t worked out before this month; the tax base that adds up over the year starts no earlier than this month.",
      sgk: "Employer social security, SGK (%)",
      sgkIpucu: (tablo, enAz, enCok) => `If you leave it empty, the rule table is used: ${tablo}. A value entered by hand must be between ${enAz} and ${enCok} (the legal rate without the discount).`,
      destek: "Minimum wage support",
      destekAciklama: "The support has conditions; it is taken off the social security premium in the cash plan (the amount per person per day × 30). It doesn’t change Income & expenses.",
      dusulur: "Taken off",
      dusulmez: "Not taken off",
    },
    sorun: {
      okunamadi: "The payroll settings couldn’t be read; refresh the page",
      gun: "The start of the accounting period must be a valid date",
      erken: "The start of the accounting period can’t be before 2000",
      gec: (yil) => `The start of the accounting period can’t be after the end of ${yil}`,
      destek: "Minimum wage support must be yes or no",
      oran: "Employer social security must be a rate",
      oranOrnek: "Employer social security must be a rate (for example 19.75)",
      enCok: (oran) => `Employer social security can be ${oran} at most (the legal rate without the discount)`,
      degismez: "Employer social security can’t be changed by hand",
      enAz: (oran) => `Employer social security can’t be less than ${oran}; enter it as a percentage (for example 19.75 for 19.75%)`,
    },
    degisiklik: {
      donem: (once, sonra) => `Start of the accounting period: ${once} → ${sonra}`,
      destek: (once, sonra) => `Minimum wage support: ${once ? "yes" : "no"} → ${sonra ? "yes" : "no"}`,
      sgk: (once, sonra) => `Employer social security (payroll): ${once} → ${sonra}`,
      tablodan: "from the rule table",
    },
    etki: {
      acik: (ay) =>
        `From ${ay}, the start of the accounting period and employer social security change the staff cost (months on calculation rule version 3) and the cash plan; minimum wage support changes only the cash plan.`,
      acikYok: "There is no open month on calculation rule version 3: today these settings change only the cash plan; once version 3 is set, they also change the staff cost from that month.",
      degismez: "Months on versions 1 and 2 and closed months don’t change",
      kapali: (ay) => `; a change that would alter the staff figure of a closed month on version 3 (latest: ${ay}) is refused.`,
    },
    kilit: (kisi, ay) =>
      `${ay} is closed and that month’s staff cost was worked out from the statutory payroll (calculation rule version 3, with the tax base added up over the year); ` +
      `this payroll setting would change the staff figure of a closed month (${kisi}). To change the start of the accounting period or employer social security, first reopen ` +
      `the period (Settings › Period closing); minimum wage support doesn’t touch closed months.`,
  },
});
