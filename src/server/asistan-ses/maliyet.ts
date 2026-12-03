import { num } from "@/lib/format";

import { AYLIK_UYARI_USD } from "./bayrak";
import type { AyMaliyeti } from "./kayit";

/*
 * Ayarlar › Asistan'ın "bu ayki maliyet" kartı (docs/ASISTAN-SES.md › Ayarlar). Saf: testler doğrudan çağırır.
 *
 * Kaynak asistan_gorusmeleri'nin bu ayki toplamı (ElevenLabs'in her görüşmede bildirdiği kredi). USD tahmini: ayarda
 * "1.000 kredi = ? USD" oranı varsa kredi × oran; yoksa ElevenLabs'in görüşmelerde bildirdiği USD (hepsi bildirildiyse);
 * o da yoksa yalnız kredi ve "oran girin" notu. Tahmin aylık uyarı eşiğini (100 USD) geçince kartta uyarı.
 */

export interface MaliyetKarti {
  /** "12 görüşme · 3.450 kredi" */
  satir: string;
  /** USD tahmini (yoksa null) */
  usd: number | null;
  /** Tahminin kaynağı */
  kaynak: "oran" | "elevenlabs" | null;
  /** Eşik aşıldı mı */
  uyari: boolean;
  /** Oran yoksa ve ElevenLabs USD bildirmediyse */
  oranGerekli: boolean;
}

export function maliyetKarti(m: AyMaliyeti, binKrediUsd: number | null, esik = AYLIK_UYARI_USD): MaliyetKarti {
  const satir = `${num(m.gorusme)} görüşme · ${num(Math.round(m.kredi))} kredi`;
  let usd: number | null = null;
  let kaynak: MaliyetKarti["kaynak"] = null;
  if (binKrediUsd !== null && binKrediUsd > 0) {
    usd = (m.kredi / 1000) * binKrediUsd;
    kaynak = "oran";
  } else if (m.gorusme > 0 && m.usdsuz === 0) {
    usd = m.usd;
    kaynak = "elevenlabs";
  }
  return { satir, usd, kaynak, uyari: usd !== null && usd >= esik, oranGerekli: kaynak === null };
}
