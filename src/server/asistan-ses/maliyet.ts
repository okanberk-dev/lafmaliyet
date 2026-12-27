import { asistanAyarMetin } from "@/lib/asistan-ses/ayar-metin";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { dayTR } from "@/lib/format";

import { AYLIK_UYARI_USD } from "./bayrak";
import type { AyMaliyeti, KirilimSatiri } from "./kayit";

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

export function maliyetKarti(m: AyMaliyeti, binKrediUsd: number | null, esik = AYLIK_UYARI_USD, dil: Dil = "tr"): MaliyetKarti {
  const { num } = ortakBicim(dil);
  const satir = asistanAyarMetin(dil).maliyet.satir(num(m.gorusme), num(Math.round(m.kredi)));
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

/** Eşiğe yakınlık: tahmin eşiğin bu oranını geçince (ya da ay sonu tahmini eşiği geçecekse) "yakın" */
export const ESIGE_YAKIN_ORAN = 0.8;

export interface KirilimKalemi {
  /** Gün (YYYY-MM-DD), kişinin adı ya da kanal ("sesli" | "yazili" | "bilinmiyor") */
  ad: string;
  gorusme: number;
  kredi: number;
  /** USD tahmini (kartla aynı kural; bilinmiyorsa null) */
  usd: number | null;
}

export interface MaliyetKirilimi {
  /** En yeni gün önce; yalnız görüşme olan günler */
  gunler: KirilimKalemi[];
  /** Krediye göre çoktan aza */
  kisiler: KirilimKalemi[];
  /** Sesli, yazılı (ve kanalı bilinmeyen) */
  kanallar: KirilimKalemi[];
  esik: {
    usd: number;
    /** Bu ayki tahminin eşiğe oranı (0,42 = %42); tahmin yoksa null */
    oran: number | null;
    /** Ayın geçen günlerinin ortalamasıyla ay sonu tahmini (USD); tahmin yoksa null */
    aySonu: number | null;
    durum: "asildi" | "yakin" | "uzak" | null;
  };
}

interface Toplam {
  gorusme: number;
  kredi: number;
  usd: number;
  usdsuz: number;
}

/** Kartın kuralıyla USD: oran varsa kredi × oran; yoksa ElevenLabs'in bildirdiği (hepsi bildirildiyse); yoksa null */
function usdTahmini(t: Toplam, binKrediUsd: number | null): number | null {
  if (binKrediUsd !== null && binKrediUsd > 0) return (t.kredi / 1000) * binKrediUsd;
  if (t.gorusme > 0 && t.usdsuz === 0) return t.usd;
  return null;
}

function topla(satirlar: readonly KirilimSatiri[], anahtar: (s: KirilimSatiri) => string): Map<string, Toplam> {
  const m = new Map<string, Toplam>();
  for (const s of satirlar) {
    const k = anahtar(s);
    const t = m.get(k) ?? { gorusme: 0, kredi: 0, usd: 0, usdsuz: 0 };
    t.gorusme += s.gorusme;
    t.kredi += s.kredi;
    t.usd += s.usd;
    t.usdsuz += s.usdsuz;
    m.set(k, t);
  }
  return m;
}

const kalemler = (m: Map<string, Toplam>, binKrediUsd: number | null): KirilimKalemi[] =>
  [...m.entries()].map(([ad, t]) => ({ ad, gorusme: t.gorusme, kredi: t.kredi, usd: usdTahmini(t, binKrediUsd) }));

const KANAL_SIRASI = ["sesli", "yazili", "bilinmiyor"];

/**
 * Bu ayki maliyetin günlük, kişi ve kanal kırılımı ve 100 USD eşiğine yakınlık (Ayarlar › Asistan). Saf: satırlar
 * asistan_gorusmeleri'nden (kayit.ts › ayKirilimSatirlari), yeni dış çağrı yok
 */
export function maliyetKirilimi(satirlar: readonly KirilimSatiri[], binKrediUsd: number | null, now: Date, esik = AYLIK_UYARI_USD, dil: Dil = "tr"): MaliyetKirilimi {
  const gunler = kalemler(topla(satirlar, (s) => s.gun), binKrediUsd).sort((a, b) => (a.ad < b.ad ? 1 : a.ad > b.ad ? -1 : 0));
  const kisiler = kalemler(topla(satirlar, (s) => s.kisi?.trim() || asistanAyarMetin(dil).maliyet.kisiBilinmiyor), binKrediUsd).sort((a, b) => b.kredi - a.kredi || (a.ad < b.ad ? -1 : 1));
  const kanallar = kalemler(topla(satirlar, (s) => s.kanal ?? "bilinmiyor"), binKrediUsd).sort((a, b) => KANAL_SIRASI.indexOf(a.ad) - KANAL_SIRASI.indexOf(b.ad));
  const genel = [...topla(satirlar, () => "ay").values()][0] ?? { gorusme: 0, kredi: 0, usd: 0, usdsuz: 0 };
  const usd = usdTahmini(genel, binKrediUsd);
  // Ayın geçen günleri (bugün dahil, İstanbul) ve ayın gün sayısı
  const [y, m, d] = dayTR(now).split("-").map(Number);
  const ayGunu = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const aySonu = usd === null ? null : (usd / d) * ayGunu;
  const durum = usd === null ? null : usd >= esik ? "asildi" : usd >= esik * ESIGE_YAKIN_ORAN || (aySonu !== null && aySonu >= esik) ? "yakin" : "uzak";
  return { gunler, kisiler, kanallar, esik: { usd: esik, oran: usd === null ? null : usd / esik, aySonu, durum } };
}
