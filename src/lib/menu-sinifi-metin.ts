/** Menü mühendisliğinin dört sınıfı (src/lib/calc/insights.ts menuClassInfo) ve matrisinin yazıları (src/components/charts.tsx) */

import { katalog } from "./dil/katalog";

export const menuSinifiMetin = katalog("menü sınıfları", {
  tr: {
    star: { label: "Yıldız", advice: "Çok satıyor, çok kazandırıyor. Kalitesini ve yerini koruyun." },
    plowhorse: { label: "Beygir", advice: "Çok satıyor ama az kazandırıyor. Küçük zam ya da maliyet düşürme deneyin." },
    puzzle: { label: "Bilmece", advice: "Kazandırıyor ama az satıyor. Öne çıkarın, tanıtın, öneri olarak sunun." },
    dog: { label: "Zayıf", advice: "Az satıyor, az kazandırıyor. Menüden çıkarmayı ya da yenilemeyi düşünün." },
  },
  en: {
    star: { label: "Star", advice: "Sells a lot and earns a lot. Protect its quality and its place." },
    plowhorse: { label: "Plough horse", advice: "Sells a lot but earns little. Try a small price rise or a lower cost." },
    puzzle: { label: "Puzzle", advice: "Earns well but sells little. Feature it, promote it, offer it as a suggestion." },
    dog: { label: "Dog", advice: "Sells little and earns little. Consider taking it off the menu or reworking it." },
  },
});
