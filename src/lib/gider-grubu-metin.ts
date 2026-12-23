import { katalog } from "./dil/katalog";

/** Genel bakış'ın "Para nereye gitti?" sabit gider grupları (src/lib/constants.ts PANEL_FIXED_GROUPS) ve seçimin notu */
export const giderGrubuMetin = katalog("sabit gider grupları", {
  tr: {
    kira: {
      ad: "Kira",
      model: "Sabit Giderler'deki kira satırı. Ortak gider / aidat Diğer'de sayılır.",
      panel: "Sabit Giderler'deki kira satırı. Ortak gider / aidat, grubu seçilmedikçe Diğer'de sayılır.",
    },
    personel: {
      ad: "Personel (maaş + SGK, part-time, yemek)",
      model: "Maaşlar'daki işveren maliyeti + part-time + personel yemeği. Muhasebeci Diğer'de sayılır.",
      panel: "Maaşlar'daki işveren maliyeti + part-time + personel yemeği. Muhasebeci, grubu seçilmedikçe Diğer'de sayılır.",
    },
    reklam: {
      ad: "Reklam (Instagram, influencer)",
      model: "Reklam, Instagram, influencer gibi tanıtım giderleri.",
      panel: "Reklam, Instagram, influencer gibi tanıtım giderleri.",
    },
    diger: {
      ad: "Diğer sabit giderler",
      model: "Elektrik, muhasebe, güvenlik, yazılım, ortak gider…",
      panel: "Elektrik, muhasebe, güvenlik, yazılım, ortak gider…",
    },
    secim: "Kalemin grubu Giderler'deki sabit gider penceresinden seçilir; seçilmeyen kalem adından bulunur.",
  },
  en: {
    kira: {
      ad: "Rent",
      model: "The rent row in Fixed expenses. Shared building costs count under Other.",
      panel: "The rent row in Fixed expenses. Shared building costs count under Other unless their group is selected.",
    },
    personel: {
      ad: "Staff (salary + SGK, part-time, meals)",
      model: "Employer cost in Salaries + part-time + staff meals. The accountant counts under Other.",
      panel: "Employer cost in Salaries + part-time + staff meals. The accountant counts under Other unless its group is selected.",
    },
    reklam: {
      ad: "Advertising (Instagram, influencers)",
      model: "Promotion costs such as ads, Instagram and influencers.",
      panel: "Promotion costs such as ads, Instagram and influencers.",
    },
    diger: {
      ad: "Other fixed costs",
      model: "Electricity, accounting, security, software, shared building costs…",
      panel: "Electricity, accounting, security, software, shared building costs…",
    },
    secim: "Select an item’s group in the fixed cost window under Expenses; without a selection it is found from the name.",
  },
});
