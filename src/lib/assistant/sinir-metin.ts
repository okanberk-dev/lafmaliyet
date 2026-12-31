/** Asistanın şubelerle sınırlı yöneticiye verdiği retler (docs/ROLLER.md): asistan metni soranın dilinde alır ve iletir. Şube adı, tutar ya da kayıt sayısı taşımaz */

import { katalog } from "@/lib/dil/katalog";

export const sinirMetin = katalog("asistan: şubelerle sınırlı yönetici", {
  tr: {
    isletme: "Bu bilgi bütün işletmeyi kapsıyor; hesabınız yalnız kendi şubelerinizi görüyor. Gerekirse asıl yöneticiye başvurun.",
    kapali: "Bu iş ya da bilgi asistanda hesabınıza kapalı. Gerekirse asıl yöneticiye başvurun.",
  },
  en: {
    isletme: "This covers the whole business; your account only sees your own branches. Ask the primary admin if you need it.",
    kapali: "The assistant can’t do this for your account. Ask the primary admin if you need it.",
  },
});
