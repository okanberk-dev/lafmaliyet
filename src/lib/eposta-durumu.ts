/*
 * Yönetim konsolu › Yöneticiler › E-posta gönderimi kartının metni (sayfa src/app/yonetim/(konsol)/yoneticiler; sözleri iki
 * dilde src/lib/konsol-hesap-metin.ts). Saf: yalnız iki "var / yok" bilgisi alır (RESEND_API_KEY ve EMAIL_FROM tanımlı mı;
 * değerleri hiçbir yere yazılmaz). Türkçe adımlar docs/DEPLOY.md › E-posta gönderimini açmak'takiyle aynı
 * (tests/parola-kurtarma.test.ts ikisini karşılaştırır).
 */

import type { Dil } from "./dil";
import { epostaDurumuMetin } from "./konsol-hesap-metin";

/**
 * E-posta gönderimi kapalıyken çalışmayanlar (koddan doğrulandı: hepsi src/server/notify/resend.ts › sendEmail'e bağlı;
 * isEmailConfigured() false iken gönderilmez). Kopyala ve WhatsApp düğmeleri, zil ve telefon bildirimleri e-postasız çalışır.
 * Türkçesi; kart `epostaDurumuMetin(dil)`'i okur
 */
export const EPOSTA_KAPALIYKEN: readonly string[] = epostaDurumuMetin.tr.kapaliyken;

/** Hiçbir yerde gönderen yazmıyorken kullanılan adres (src/server/notify/resend.ts › DEFAULT_FROM ile aynı) */
const VARSAYILAN_ADRES = "bildirim@laffogato.net";
const ORNEK_GONDEREN = `L'Affogato Panel <${VARSAYILAN_ADRES}>`;

/** Açma adımları: sahibin anlayacağı dille, sırayla */
export const epostaAcmaAdimlari = (dil: Dil = "tr"): readonly string[] => epostaDurumuMetin(dil).adimlar(ORNEK_GONDEREN);
/** Türkçesi: docs/DEPLOY.md'dekiyle karşılaştırılır */
export const EPOSTA_ACMA_ADIMLARI: readonly string[] = epostaAcmaAdimlari("tr");

export interface EpostaDurumu {
  acik: boolean;
  /** Rozetin metni */
  etiket: string;
  /** Kartın tek cümlelik açıklaması */
  ozet: string;
  /** Gönderen satırı: EMAIL_FROM tanımlı mı (değeri yazılmaz) */
  gonderen: string;
}

export function epostaDurumu(o: { anahtar: boolean; gonderen: boolean }, dil: Dil = "tr"): EpostaDurumu {
  const m = epostaDurumuMetin(dil);
  return { acik: o.anahtar, etiket: o.anahtar ? m.acik : m.kapali, ozet: o.anahtar ? m.acikOzet : m.kapaliOzet, gonderen: o.gonderen ? m.gonderenVar : m.gonderenYok(VARSAYILAN_ADRES) };
}
