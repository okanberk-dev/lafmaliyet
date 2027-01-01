import type { AsistanSesAyari } from "./bayrak";

/*
 * Sesli görüşmenin aylık tutar sınırı (docs/ASISTAN-SES.md › Harcama). Saf: bu ayın toplamı dışarıdan verilir (kayit.ts ›
 * sesAyToplami). Sınır dolunca oturum ucu sesli görüşme açmaz, yazılı açar; köprü de durur. Tutarı bilinmeyen görüşme
 * sıfır sayılmaz: kredisi orana, o da yoksa süresi dakika tahminine çevrilir, kaydı hiç gelmeyen görüşme ortalama sayılır.
 */

/** Sesli görüşmenin dakikası, tutar ve kredi oranı bilinmiyorsa (ElevenLabs'in dakika ücreti ve dil modeli, yukarı yuvarlak) */
export const SES_DAKIKA_USD = 0.1;
/** Görüşme kaydı (webhook) hiç gelmemiş görüşme: üç dakika sayılır */
export const KAYITSIZ_GORUSME_USD = 0.3;

export interface SesAyToplami {
  /** ElevenLabs'in bildirdiği tutarların toplamı */
  usd: number;
  /** Tutarı bildirilmeyen görüşmelerin kredisi */
  kredi: number;
  /** Tutarı bildirilmeyen görüşmelerin süresi (sn) */
  usdsuzSn: number;
  /** Onların kredisi de bilinmeyenlerinin süresi (sn) */
  kredisizSn: number;
  /** Açılmış ama görüşme kaydı gelmemiş sesli oturum sayısı */
  kayitsiz: number;
  /** Sesten yazılı asistana giden soruların yapay zekâ tutarı */
  kopruUsd: number;
}

const dakika = (sn: number) => (sn / 60) * SES_DAKIKA_USD;

export function sesHarcamasi(t: SesAyToplami, binKrediUsd: number | null): number {
  const bilinmeyen = binKrediUsd !== null ? (t.kredi / 1000) * binKrediUsd + dakika(t.kredisizSn) : dakika(t.usdsuzSn);
  return t.usd + bilinmeyen + t.kayitsiz * KAYITSIZ_GORUSME_USD + t.kopruUsd;
}

export const tavanDoldu = (t: SesAyToplami, ayar: Pick<AsistanSesAyari, "binKrediUsd" | "aylikTavanUsd">): boolean => sesHarcamasi(t, ayar.binKrediUsd) >= ayar.aylikTavanUsd;
