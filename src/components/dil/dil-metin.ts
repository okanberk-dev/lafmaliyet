/** Dil seçiminin metinleri (docs/DIL.md). Dillerin adı her dilde kendi dilindedir */

import type { Dil } from "@/lib/dil";
import { katalog } from "@/lib/dil/katalog";

export const DIL_ADI: Readonly<Record<Dil, string>> = { tr: "Türkçe", en: "English" };

export const dilMetin = katalog("dil seçimi", {
  tr: {
    dil: "Dil",
    varsayilan: "Varsayılan (şubeye göre)",
    varsayilanKisa: "Varsayılan",
    kart: "Panelin sizin gördüğünüz dili; başka kimsenin ekranı değişmez.",
    varsayilanNe: (ad: string) => `Varsayılan şu an: ${ad}. Mağaza ekranları seçili şubenin dilinde açılır.`,
    varsayilanSonra: "Kalan ekranlar çevrilince İngilizce olacak.",
    kalanTurkce: "Bazı ekranlar henüz Türkçe.",
    kaydedildi: "Dil değişti",
    girisDili: "Bu sayfanın dili",
    soru: "Bu hesapta Türkçe kullanılsın mı?",
    soruNot: "Giriş sayfasında Türkçeyi seçtiniz. Dili sonra Hesabım'dan değiştirebilirsiniz.",
    evet: "Evet",
    hayir: "Hayır",
    alan: "Dil",
    kisininDili: (kisi: string) => `${kisi}: dil`,
    subenin: "Şubenin dili",
    alanNot: "Kişinin panelde ve kasada gördüğü dil. Varsayılan: bugünkü gibi.",
    kasaGuncel: "AsilPOS bu şubede güncellenince kasada da uygulanır.",
    konsolNot: "Panelin ve konsolun bu kişiye görünen dili. Varsayılan şu an Türkçe.",
    konsolIngilizce: "Şubeleri İngilizce: kalan ekranlar çevrilince Varsayılan İngilizce olacak.",
  },
  en: {
    dil: "Language",
    varsayilan: "Default (by branch)",
    varsayilanKisa: "Default",
    kart: "The language you see in the panel; nobody else’s screen changes.",
    varsayilanNe: (ad) => `Default is currently: ${ad}. Store screens open in the chosen branch’s language.`,
    varsayilanSonra: "English after the remaining screens are translated.",
    kalanTurkce: "Some screens are still in Turkish.",
    kaydedildi: "Language changed",
    girisDili: "Language of this page",
    soru: "Use English for your account?",
    soruNot: "You chose English on the sign-in page. You can change the language later in My account.",
    evet: "Yes",
    hayir: "No",
    alan: "Language",
    alanNot: "The language this person sees in the panel and on the till. Default: as it is today.",
    kisininDili: (kisi) => `${kisi}: language`,
    subenin: "Branch language",
    kasaGuncel: "Applies on the till once AsilPOS is updated at this branch.",
    konsolNot: "The language this person sees in the panel and the console. Default is currently Turkish.",
    konsolIngilizce: "Their branches are in English: Default will become English after the remaining screens are translated.",
  },
});
