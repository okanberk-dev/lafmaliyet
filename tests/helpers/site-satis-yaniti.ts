// Sitenin satış ucunun (`/api/panel/sales`) sahte yanıtı: ayın kafe cirosu kuruşla verilir, öteki kanallar boştur.

import { monthRange, SITE_SALES_VERSION } from "../../src/lib/site-sales/schema";

export function siteSatisYaniti(ay: string, netMinor: number) {
  const sifir = { grossMinor: 0, discountMinor: 0, deliveryMinor: 0, refundedMinor: 0, netMinor: 0, kdvMinor: 0, unknownKdvNetMinor: 0 };
  return {
    version: SITE_SALES_VERSION,
    now: new Date().toISOString(),
    ...monthRange(ay),
    closed: false,
    cafe: { orders: 4, ...sifir, grossMinor: netMinor, netMinor, lines: [] },
    shop: { orders: 0, ...sifir },
    karaoke: { bookings: 0, collectedMinor: 0, refundedMinor: 0, netMinor: 0, refundPendingMinor: 0, kdvMinor: 0, unknownKdvNetMinor: 0 },
    manual: { orders: 0, grossMinor: 0, netMinor: 0 },
    counter: { orders: 0, grossMinor: 0, netMinor: 0 },
  };
}
