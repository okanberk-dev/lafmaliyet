import { katalog } from "@/lib/dil/katalog";

/*
 * AsilPOS'un otomatik raporunun notu personelin ekranında (src/lib/asilpos/otomatik-not.ts). Not kayda Türkçe yazılır
 * (src/lib/asilpos/gun-sonu.ts autoNote; WhatsApp ve e-posta da Türkçe); buradaki Türkçe yarı o cümlelerin aynısıdır.
 * `yazar`: otomatik raporun göndereni (gun-sonu.ts ASILPOS_AUTO_BY). `acilisDuzeltildi`: kasanın kendi cümlesi
 * (`z.openingCorrection`; acilis-duzeltmesi.ts).
 */
export const otomatikNotMetin = katalog("otomatik not", {
  tr: {
    yazar: "AsilPOS (otomatik)",
    yazildi: "AsilPOS gün sonundan otomatik yazıldı.",
    acilisDevirden: (tutar: string, az: boolean) => `Açılış önceki raporun devrinden ${tutar} ${az ? "az" : "fazla"}; AsilPOS'taki açılış yazıldı.`,
    acilisBeklenenden: (tutar: string, az: boolean, beklenen: string) => `Açılış AsilPOS'ta beklenenden ${tutar} ${az ? "az" : "fazla"} (beklenen ${beklenen})`,
    acilisNedeni: "; neden:",
    neden: "Neden (AsilPOS):",
    acilisNotu: "Açılış notu (AsilPOS):",
    duzeltme: "Düzeltme (AsilPOS):",
    acilisDuzeltildi: (ilk: string, son: string) => `Açılış ${ilk} yazılmıştı, ${son} olarak düzeltildi`,
    kapanisNotu: "Kapanış notu (AsilPOS):",
    bankaPosGelmedi: "Banka POS henüz gelmedi; yönetici ilgileniyor.",
    yazarkasaGelmedi: "Yazarkasa belgeleri henüz gelmedi; yönetici ilgileniyor.",
  },
  en: {
    yazar: "AsilPOS (automatic)",
    yazildi: "Written automatically from the AsilPOS end of day.",
    acilisDevirden: (tutar, az) => `The opening cash is ${tutar} ${az ? "less" : "more"} than the previous report’s carry-over; the opening in AsilPOS was used.`,
    acilisBeklenenden: (tutar, az, beklenen) => `The opening cash is ${tutar} ${az ? "less" : "more"} than AsilPOS expected (expected ${beklenen})`,
    acilisNedeni: "; reason:",
    neden: "Reason (AsilPOS):",
    acilisNotu: "Opening note (AsilPOS):",
    duzeltme: "Correction (AsilPOS):",
    acilisDuzeltildi: (ilk, son) => `The opening was entered as ${ilk} and corrected to ${son}`,
    kapanisNotu: "Closing note (AsilPOS):",
    bankaPosGelmedi: "The card terminal total hasn’t arrived yet; an admin is looking into it.",
    yazarkasaGelmedi: "The cash register documents haven’t arrived yet; an admin is looking into it.",
  },
});
