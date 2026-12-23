import { katalog } from "@/lib/dil/katalog";

/** Bildirim gelmeyen cihazda arka plandaki sekmenin notu (src/lib/live-poll.ts › hiddenTabNote) */
export const canliYoklamaMetin = katalog("canliYoklama", {
  tr: {
    arkadaCalar: "Bildirim yokken bilgisayarda arka plandaki sekmede yeni sipariş ve rezervasyon zili 10 dakikaya kadar gecikebilir; telefonda arka plandaki sekme çalmaz.",
    arkadaCalmaz: "Bildirim yokken arka plandaki sekme yeni rezervasyonu ve siparişi ancak öne gelince duyurur.",
  },
  en: {
    arkadaCalar: "Without notifications, a background tab on a computer can ring up to 10 minutes late for new orders and bookings; on a phone, a background tab doesn’t ring.",
    arkadaCalmaz: "Without notifications, a background tab only tells you about new bookings and orders once you return to it.",
  },
});
