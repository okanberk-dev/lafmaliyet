/*
 * Asıl yöneticinin hesap kilidinin kademesi ve kilit e-postasının sınırı (docs/planlar/yonetim-konsolu.md › Güvenlik;
 * uygulayan src/server/auth/giris-korumalari.ts). Hesap kilidi 5 hatalı denemede başlar; asıl yöneticide kilit
 * tekrarlandıkça süresi büyür: 15 dakika, 1 saat, sonra her seferinde 6 saat. Önceki kilidin bitişinden bu yana
 * KILIT_SERI_SAAT saat geçtiyse ya da arada başarılı giriş olduysa (kilit alanı boşalır) yeniden 15 dakikadan başlar.
 * Böylece parolayı deneyen biri günde yaklaşık 480 yerine birkaç on deneme yapabilir. Öteki hesaplar bugünkü gibi
 * 15 dakika. Saf modül.
 */

import type { Dil } from "./dil";
import { guvenlikEpostaMetin } from "./hesap-eposta-metin";

/** Kilidin kademeleri (dakika): birinci, ikinci, üçüncü ve sonraki kilitler */
export const KILIT_KADEMELERI_DK = [15, 60, 360] as const;

/** Önceki kilidin bitişinden bu kadar saat sonra seri sıfırlanır */
export const KILIT_SERI_SAAT = 24;

/** Kilit e-postası asıl yöneticiye en çok bu aralıkla gider (dakika) */
export const KILIT_EPOSTA_ARALIK_DK = 60;

/** `seri`: bu kilit kaçıncı (1'den); kademeleri aşınca son kademe */
export function kilitDakikasi(seri: number): number {
  const i = Math.min(Math.max(Math.trunc(seri) - 1, 0), KILIT_KADEMELERI_DK.length - 1);
  return KILIT_KADEMELERI_DK[i];
}

/** Sürenin sözü: bir saatin altı dakika, tam saatler saat ("15 dakika", "1 saat", "6 saat") */
export function kilitSuresiMetni(dakika: number): string {
  return kilitSuresi(dakika, "tr");
}

/** Aynı söz okuyanın dilinde (kilit e-postası) */
export function kilitSuresi(dakika: number, dil: Dil): string {
  const m = guvenlikEpostaMetin(dil).kilit;
  return dakika >= 60 && dakika % 60 === 0 ? m.saat(dakika / 60) : m.dakika(dakika);
}

/**
 * Kilidin kalan süresinin sözü. Bir saate kadar dakika (en az 1; bugünkü "N dakika sonra yeniden deneyin" sözü aynı
 * kalır), üstü yukarı yuvarlanmış saat
 */
export function kalanSureMetni(until: Date, now: number = Date.now()): string {
  const dk = Math.max(1, Math.ceil((until.getTime() - now) / 60_000));
  return dk <= 60 ? `${dk} dakika` : `${Math.ceil(dk / 60)} saat`;
}
