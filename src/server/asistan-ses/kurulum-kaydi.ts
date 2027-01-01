import { createHash } from "node:crypto";

import { AYAR_GRUPLARI, SOZCUK_EN_COK, type AyarGrubu } from "./ajan-ayarlari";
import type { KullanilanModeller } from "./kurulum";

/*
 * Son kurulumun kaydı (integration_state `asistan.kurulum`; göç yok; docs/ASISTAN-SES.md › Kurulum). Kimlik ve gizli değer
 * ekrana çıkmaz: kart yalnız zamanı, yapanı, kullanılan modelleri ve uygulanamayan ayarları gösterir. Saf: yalnız ayrıştırma;
 * okuma ve yazma kurulum-sunucu.ts'te.
 */

/** Kaydın integration_state anahtarı */
export const KURULUM_KAYDI_ANAHTARI = "asistan.kurulum";
/** Aynı anda iki kurulumu engelleyen kilidin anahtarı */
export const KURULUM_KILIDI_ANAHTARI = "asistan.kurulum.kilit";

export interface KurulumKaydi {
  /** Kod tarafındaki kurulumun imzası (kurulum-tanimi.ts) */
  imza: string;
  /** Kurulan ajan; ortamdaki kimlik değişirse kayıt geçmez */
  ajanKimligi: string;
  /** ISO */
  zaman: string;
  kisi: string;
  /** Görüşme dilinin tarayıcıdan seçilmesi ajanda açık (geri okunarak doğrulandı) */
  dilSecimi: boolean;
  kullanilan: KullanilanModeller | null;
  uygulanamayan: AyarGrubu[];
  /** AGENT_TOOL_SECRET'ın tek yönlü özeti (değerin kendisi değil): ortamdaki değer değişince ajan panele bağlanamaz */
  gizliOzeti: string | null;
  /** Kurulumun yazdığı dinleme sözcükleri: ajandaki ötekiler elle eklenmiştir */
  sozcukler: string[];
}

/** Araç gizli değerinin tek yönlü özeti (sha256); değer yoksa null */
export function gizliOzetiOf(deger: string | undefined): string | null {
  return deger ? createHash("sha256").update(`asistan-kurulum:arac-gizlisi:${deger}`).digest("hex") : null;
}

const metin = (v: unknown, enUzun = 200): string | null => (typeof v === "string" && v && v.length <= enUzun ? v : null);

/** Kayıttaki değer; zorunlu alanı eksik ya da bozuksa null (hiç kurulmamış gibi) */
export function kurulumKaydiOf(v: unknown): KurulumKaydi | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const imza = metin(r.imza);
  const ajanKimligi = metin(r.ajanKimligi);
  const zaman = metin(r.zaman);
  if (!imza || !ajanKimligi || !zaman || Number.isNaN(Date.parse(zaman))) return null;
  const k = r.kullanilan && typeof r.kullanilan === "object" && !Array.isArray(r.kullanilan) ? (r.kullanilan as Record<string, unknown>) : null;
  return {
    imza,
    ajanKimligi,
    zaman,
    kisi: metin(r.kisi) ?? "",
    dilSecimi: r.dilSecimi === true,
    kullanilan: k && { llm: metin(k.llm), yedek: metin(k.yedek), ...(k.yedekHizmetin === true ? { yedekHizmetin: true as const } : {}), tts: metin(k.tts), dinleme: metin(k.dinleme), saklamaGun: typeof k.saklamaGun === "number" ? k.saklamaGun : null },
    uygulanamayan: Array.isArray(r.uygulanamayan) ? AYAR_GRUPLARI.filter((g) => (r.uygulanamayan as unknown[]).includes(g)) : [],
    gizliOzeti: metin(r.gizliOzeti),
    sozcukler: Array.isArray(r.sozcukler) ? r.sozcukler.filter((x): x is string => metin(x) !== null).slice(0, SOZCUK_EN_COK) : [],
  };
}

export type KurulumDurumu = "kurulmadi" | "guncel" | "guncellemeVar";

/** Ortamdaki araç gizli değeri son kurulumdan sonra değişti mi; özeti olmayan eski kayıtta bilinmez, değişmedi sayılır */
export const gizliDegistiMi = (kayit: KurulumKaydi | null, gizliOzeti: string | null): boolean => Boolean(kayit?.gizliOzeti && gizliOzeti && kayit.gizliOzeti !== gizliOzeti);

/** Kartın durumu: ElevenLabs'e sorulmaz, yalnız kayıt, kodun imzası ve araç gizli değerinin özeti */
export function kurulumDurumuOf(kayit: KurulumKaydi | null, imza: string, ajanKimligi: string | undefined, gizliOzeti: string | null = null): KurulumDurumu {
  if (!kayit || kayit.ajanKimligi !== ajanKimligi?.trim()) return "kurulmadi";
  return kayit.imza === imza && !gizliDegistiMi(kayit, gizliOzeti) ? "guncel" : "guncellemeVar";
}
