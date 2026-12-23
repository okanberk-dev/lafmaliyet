import { katalog } from "./dil/katalog";

/** Raporu eksik günlerin listesi (src/lib/cash-month.ts missingText): "5, 12, 20 Kasım ve 3 gün daha" */
export const eksikGunMetin = katalog("eksik günler", {
  tr: {
    onayBekliyor: " (onay bekliyor)",
    gunDaha: (liste: string, n: number) => `${liste} ve ${n} gün daha`,
  },
  en: {
    onayBekliyor: " (waiting for approval)",
    gunDaha: (liste, n) => `${liste} and ${n} more ${n === 1 ? "day" : "days"}`,
  },
});
