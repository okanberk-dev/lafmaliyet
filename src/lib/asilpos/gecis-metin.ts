import { cogul } from "../dil/cogul";
import { katalog } from "../dil/katalog";

/** AsilPOS'a geçiş günü okuyanın dilinde (switch.ts; docs/ASILPOS.md › Geçiş günü, docs/DIL.md). Günler biçimlenmiş metin gelir */
export const gecisGunuMetin = katalog("AsilPOS'a geçiş günü", {
  tr: {
    sorun: {
      gecersiz: "Geçerli bir gün seçin",
      erken: (gun: string) => `Geçiş günü en erken ${gun} olabilir`,
      gec: (gun: number) => `Geçiş günü en çok ${gun} gün ileride olabilir`,
    },
    /** İşlem geçmişinin ve bildirimin cümlesi; `sube` birden çok kasada */
    degisti: (sube: string | null, once: string, sonra: string) => `${sube ? `${sube}: ` : ""}AsilPOS'a geçiş günü: ${once} → ${sonra}`,
    yok: "yok",
    yokEskiKasa: "yok (eski kasa geçerli)",
  },
  en: {
    sorun: {
      gecersiz: "Choose a valid day",
      erken: (gun) => `The switch-over day can’t be before ${gun}`,
      gec: (gun) => `The switch-over day can be at most ${cogul(gun, "day", "days")} ahead`,
    },
    degisti: (sube, once, sonra) => `${sube ? `${sube}: ` : ""}Switch-over day to AsilPOS: ${once} → ${sonra}`,
    yok: "none",
    yokEskiKasa: "none (the old till still counts)",
  },
});
