/**
 * Şubeler ve Şube ayarları eylemlerinin iletileri (src/server/actions/branch-settings.ts, branch-hours.ts ve branches.ts'in
 * panelden ulaşılan yanı). Eylem Türkçesini fırlatır, İngilizcesi kayıt defterinden okunur (docs/DIL.md › Hatalar); işlem
 * geçmişi Türkçe kalır
 */

import { hataTablosu } from "./dil/hata-kalip";
import { katalog } from "./dil/katalog";

const tabanTR = (ad: string) => ({
  yok: `${ad} tutarını yazın`,
  tamSayi: `${ad} tam sayı olmalı`,
  enAz: (enAz: string) => `${ad} en az ${enAz}`,
  cokBuyuk: `${ad} çok büyük`,
});
const tabanEN = (ad: string, baslik: string) => ({
  yok: `Enter ${ad}`,
  tamSayi: `${baslik} must be a whole number`,
  enAz: (enAz: string) => `${baslik} must be at least ${enAz}`,
  cokBuyuk: `${baslik} is too large`,
});

export const subeAyarHata = katalog("şube ayarı retleri", {
  tr: {
    takvim: {
      gunYok: "Açık gün sayısını yazın",
      tamGun: "Tam gün yazın",
      enAzGun: "En az 1 gün",
      enFazlaGun: "En fazla 31 gün",
      saatSecin: "Saati seçin",
      enErken: (saat: string) => `En erken ${saat}:00`,
      enGec: (saat: string) => `En geç ${saat}:00`,
    },
    cihaz: {
      sicilUzun: "Sicil no en çok 40 karakter",
      bankaUzun: "Banka adı en çok 60 karakter",
    },
    kimlik: {
      isletme: (enCok: string) => `İşletme adı en çok ${enCok} karakter`,
      adres: (enCok: string) => `Adres en çok ${enCok} karakter`,
      telefon: (enCok: string) => `Telefon en çok ${enCok} karakter`,
      fisUst: (enCok: string) => `Fiş üstü en çok ${enCok} karakter`,
      fisAlt: (enCok: string) => `Fiş altı en çok ${enCok} karakter`,
    },
    taban: {
      madde: tabanTR("Madde tabanı"),
      stok: tabanTR("Stok farkı tabanı"),
      turkLirasi: (sube: string) => `${sube} Türk lirasıyla çalışıyor: haftalık özeti işletme geneli özettir, tabanı şubeye göre değişmez`,
    },
    fatura: {
      baglantiYok: "Bu şubede fatura bağlantısı yok; ayar yalnız şubeye fatura geliyorsa değişir.",
      cokIleri: "En çok bir yıl sonrası için tarih seçilebilir.",
    },
    saat: { bicim: "Saat SS:DD olmalı" },
    sube: {
      silinenlerde: (sube: string) => `${sube} Silinenler'de: önce geri alın`,
      adKullanilamaz: "Bu ad kullanılamıyor; başka bir ad seçin",
      adVar: "Bu adda bir şube zaten var",
      adSilinenlerde: "Bu ad Silinenler'deki bir şubede: önce geri alın ya da kalıcı silin",
      epostaGecersiz: "E-posta adresi geçersiz",
    },
  },
  en: {
    takvim: {
      gunYok: "Enter the number of open days",
      tamGun: "Enter whole days",
      enAzGun: "At least 1 day",
      enFazlaGun: "At most 31 days",
      saatSecin: "Choose the time",
      enErken: (saat) => `${saat}:00 at the earliest`,
      enGec: (saat) => `${saat}:00 at the latest`,
    },
    cihaz: {
      sicilUzun: "The serial number can have at most 40 characters",
      bankaUzun: "The bank name can have at most 60 characters",
    },
    kimlik: {
      isletme: (enCok) => `The business name can have at most ${enCok} characters`,
      adres: (enCok) => `The address can have at most ${enCok} characters`,
      telefon: (enCok) => `The phone number can have at most ${enCok} characters`,
      fisUst: (enCok) => `The receipt header can have at most ${enCok} characters`,
      fisAlt: (enCok) => `The receipt footer can have at most ${enCok} characters`,
    },
    taban: {
      madde: tabanEN("the smallest amount", "The smallest amount"),
      stok: tabanEN("the smallest stock difference", "The smallest stock difference"),
      turkLirasi: (sube) => `${sube} works in Turkish lira: its weekly summary covers the whole business, so the smallest amount doesn’t differ by branch`,
    },
    fatura: {
      baglantiYok: "This branch has no invoice connection; the setting only changes when invoices reach the branch.",
      cokIleri: "The date can be at most one year ahead.",
    },
    saat: { bicim: "The time must be HH:MM" },
    sube: {
      silinenlerde: (sube) => `${sube} is in Deleted branches: restore it first`,
      adKullanilamaz: "This name can’t be used; choose another name",
      adVar: "A branch with this name already exists",
      adSilinenlerde: "A branch in Deleted branches has this name: restore it or delete it for good first",
      epostaGecersiz: "The email address isn’t valid",
    },
  },
});
hataTablosu(subeAyarHata);
