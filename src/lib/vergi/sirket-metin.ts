/**
 * Şirket tipinin sözleri (docs/VERGI.md): Ayarlar › Şirket tipi kartı, iki ekranın ortak formu
 * (src/components/panel/sirket-tipi-formu.tsx), değerin sorunu ve değişiklik satırı (sirket.ts). İşlem geçmişine her zaman
 * Türkçesi yazılır
 */

import { katalog } from "../dil/katalog";

export const sirketMetin = katalog("şirket tipi", {
  tr: {
    ad: {
      sahis: "Şahıs şirketi (gelir vergisi)",
      limited: "Limited şirket (kurumlar vergisi)",
      anonim: "Anonim şirket (kurumlar vergisi)",
    },
    secilmedi: "Seçilmedi",
    ilkKurulus: "Şirket ilk kez mi kuruldu (devir ya da tür değişikliği değil)?",
    kart: {
      aciklama: "Vergi ekranının kâr vergisi ve geçici vergi kartları buna göre hesaplanır; firma geneli, bütün şubeler aynı.",
      ozet: (tip: string, yil: number) => `${tip} · kuruluş ${yil}`,
      vazgec: "Vazgeç",
      kaydet: "Kaydet",
      kaydediliyor: "Kaydediliyor…",
    },
    form: {
      tip: "Şirket tipi",
      degisiklikYok: "Değişiklik yok",
      kaydedildiNe: "Vergi ekranının kâr ve geçici vergi kartları yeni tiple hesaplanır.",
      sahis: "Kâr gelir vergisi tarifesiyle vergilenir; yıllık beyan Mart'ta. Tek sahip varsayılır.",
      limited: "Kâr kurumlar vergisiyle (%25) vergilenir; yıllık beyan Nisan'da.",
      anonim: "Vergide limitedle aynı hesaplanır; ad yalnız metinde değişir.",
      secilmedi: "Kâr vergisi ve geçici vergi kartları rakam göstermez.",
      ilk: "Evet, ilk kez kuruldu",
      ilkIpucu: "Asgari kurumlar vergisinden kuruluş yılı dahil ilk 3 hesap dönemi muaf.",
      devir: "Hayır: devir, birleşme ya da tür değişikliği",
      devirIpucu: "Asgari kurumlar vergisi muafiyeti yok.",
      yanitsiz: "Yanıt yoksa kartta muafiyet “bilinmiyor” yazar.",
      yil: "Kuruluş yılı",
      yilIpucu: "Muaf üç hesap dönemi bu yıldan sayılır.",
    },
    sorun: {
      okunamadi: "Şirket tipi okunamadı; sayfayı yenileyin",
      tip: "Şirket tipi şahıs, limited ya da anonim olmalı",
      ilk: "İlk kez kuruluş sorusu evet ya da hayır olmalı",
      yil: "Kuruluş yılı bir yıl olmalı (ör. 2026)",
      yilErken: "Kuruluş yılı 1900'den önce olamaz",
      yilGec: (yil: number) => `Kuruluş yılı ${yil}'den sonra olamaz`,
      yilGerekli: "İlk kez kurulan şirketin kuruluş yılını yazın",
    },
    degisiklik: {
      tip: (once: string, sonra: string) => `Şirket tipi: ${once} → ${sonra}`,
      ilk: (once: string, sonra: string) => `Şirket ilk kez kuruldu: ${once} → ${sonra}`,
      yil: (once: string, sonra: string) => `Kuruluş yılı: ${once} → ${sonra}`,
      evet: "evet",
      hayir: "hayır (devir ya da tür değişikliği)",
      yanitsiz: "yanıtsız",
      yok: "yok",
    },
  },
  en: {
    ad: {
      sahis: "Sole proprietorship (şahıs şirketi), income tax",
      limited: "Limited company (limited şirket), corporate tax",
      anonim: "Joint-stock company (anonim şirket), corporate tax",
    },
    secilmedi: "Not chosen",
    ilkKurulus: "Is the company newly founded (not a takeover or a change of type)?",
    kart: {
      aciklama: "The profit tax and provisional tax cards on the Tax screen are worked out with it; it is company-wide, the same for every branch.",
      ozet: (tip, yil) => `${tip} · founded ${yil}`,
      vazgec: "Cancel",
      kaydet: "Save",
      kaydediliyor: "Saving…",
    },
    form: {
      tip: "Company type",
      degisiklikYok: "No changes",
      kaydedildiNe: "The profit tax and provisional tax cards on the Tax screen are worked out with the new type.",
      sahis: "Profit is taxed with the income tax bands; the yearly return is in March. One owner is assumed.",
      limited: "Profit is taxed with corporate tax (25%); the yearly return is in April.",
      anonim: "Taxed the same way as a limited company; only the name in the text changes.",
      secilmedi: "The profit tax and provisional tax cards show no figures.",
      ilk: "Yes, newly founded",
      ilkIpucu: "Exempt from minimum corporate tax for the first 3 accounting periods, the founding year included.",
      devir: "No: a takeover, a merger or a change of type",
      devirIpucu: "No exemption from minimum corporate tax.",
      yanitsiz: "Without an answer, the card says the exemption is “not known”.",
      yil: "Year founded",
      yilIpucu: "The three exempt accounting periods count from this year.",
    },
    sorun: {
      okunamadi: "The company type couldn’t be read; refresh the page",
      tip: "The company type must be a sole proprietorship, a limited company or a joint-stock company",
      ilk: "Answer yes or no to whether the company is newly founded",
      yil: "The year founded must be a year (for example 2026)",
      yilErken: "The year founded can’t be before 1900",
      yilGec: (yil) => `The year founded can’t be after ${yil}`,
      yilGerekli: "Enter the year the new company was founded",
    },
    degisiklik: {
      tip: (once, sonra) => `Company type: ${once} → ${sonra}`,
      ilk: (once, sonra) => `Newly founded company: ${once} → ${sonra}`,
      yil: (once, sonra) => `Year founded: ${once} → ${sonra}`,
      evet: "yes",
      hayir: "no (a takeover or a change of type)",
      yanitsiz: "no answer",
      yok: "none",
    },
  },
});
