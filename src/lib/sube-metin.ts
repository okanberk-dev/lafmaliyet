/** Yazımın şubesiyle ilgili ret metinleri (formBranch) */

import { katalog } from "@/lib/dil/katalog";

export const subeMetin = katalog("sube", {
  tr: {
    branches: {
      kasasi: "kasası",
      kasasina: "kasasına",
      stogu: "stoğu",
      sayimina: "sayımına",
      kanalininOlmazSayfayiYenileyin: (b: string | number, has: string | number) => `${b} kanalının ${has} olmaz; sayfayı yenileyin`,
      formunSubesiBulunamadiYa: "Formun şubesi bulunamadı ya da kapalı; sayfayı yenileyin",
      hesabinizSubesindeYazamazsiniz: (x: string | number, name: string | number, to: string | number) => `Hesabınız ${x} şubesinde; ${name} ${to} yazamazsınız`,
      hangiSubeyeYazilsinSubeyi: "Hangi şubeye yazılsın? Şubeyi seçin",
      subeSecimiBaskaSekmede: "Şube seçimi başka sekmede değişti; sayfayı yenileyin",
      kanalininKasaSatisiYok: (name: string | number) => `${name} kanalının kasa satışı yok; şube seçiciden şubeyi seçin`,
      zayisi: "zayisi",
      zayisine: "zayisine",
      kontrolListesi: "kontrol listesi",
      kontrolListesine: "kontrol listesine",
      hesabinizSubesindeIsletmeGeneline: (x: string | number) => `Hesabınız ${x} şubesinde; işletme geneline yazamazsınız`,
      satisina: "satışına",
      giderine: "giderine",
      buKayitSubesininHesabiniz: (branchId: string | number, lock: string | number) => `Bu kayıt ${branchId} şubesinin; hesabınız ${lock} şubesinde`,
    },
    donem: {
      kapali: (ay: string) => `${ay} dönemi kapalı; bu ayın kayıtları değiştirilemez. Değiştirmek için Ayarlar › Dönem kapanışı'ndan dönemi açın.`,
    },
    gorunmeyen: {
      yazilmaz: (ad: string) => `${ad} mağaza ya da yurt dışı şubesi; hesabınız bu şubeye bağlı değil, yazamazsınız`,
      kaydi: (ad: string) => `Bu kayıt ${ad} şubesinin; hesabınız bu şubeye bağlı değil`,
    },
  },
  en: {
    branches: {
      kasasi: "till",
      kasasina: "till",
      stogu: "stock",
      sayimina: "count",
      kanalininOlmazSayfayiYenileyin: (b, has) => `${b} is a channel and has no ${has}; refresh the page`,
      formunSubesiBulunamadiYa: "The form’s branch wasn’t found or is closed; refresh the page",
      hesabinizSubesindeYazamazsiniz: (x, name, to) => `Your account belongs to the ${x} branch; you can’t write to ${name}’s ${to}`,
      hangiSubeyeYazilsinSubeyi: "Which branch should this go to? Choose the branch",
      subeSecimiBaskaSekmede: "The branch selection changed in another tab; refresh the page",
      kanalininKasaSatisiYok: (name) => `${name} is a channel without till sales; choose the branch in the branch selector`,
      zayisi: "waste",
      zayisine: "waste",
      kontrolListesi: "checklist",
      kontrolListesine: "checklist",
      hesabinizSubesindeIsletmeGeneline: (x) => `Your account belongs to the ${x} branch; you can’t write to the whole business`,
      satisina: "sales",
      giderine: "expenses",
      buKayitSubesininHesabiniz: (branchId, lock) => `This record belongs to the ${branchId} branch; your account is at ${lock}`,
    },
    donem: {
      kapali: (ay) => `${ay} is closed; its records can’t be changed. To change them, open the period in Settings › Period closing.`,
    },
    gorunmeyen: {
      yazilmaz: (ad) => `${ad} is a store or a branch abroad; your account isn’t linked to it, so you can’t write there`,
      kaydi: (ad) => `This record belongs to the ${ad} branch; your account isn’t linked to it`,
    },
  },
});
