import { anahtarHazir } from "./belirtec";

/*
 * Asistanın (ElevenLabs ajanı) özellik bayrağı (docs/ASISTAN-SES.md › Açma ve kapama). Saf: ayarı okuyan işlev
 * dışarıdan verilir (src/server/asistan-ses/ayar.ts), testler doğrudan çağırır.
 *
 * Uçlar ancak üç ortam değişkeni de tanımlıysa (AGENT_TOOL_SECRET, AGENT_SESSION_SECRET, ELEVENLABS_API_KEY; iki
 * gizli değer en az 32 karakter) VE Ayarlar'da asistan açıksa çalışır. Değilse uç yokmuş gibi 404 döner ve hiçbir iş
 * yapmaz. Ayarın varsayılanı KAPALI (kayıt yoksa, bozuksa ya da okunamazsa kapalı). Ayarlar ekranı PEL-2'de.
 */

/** Ayarın integration_state anahtarı (ai.settings deseni) */
export const ASISTAN_SES_AYAR_ANAHTARI = "asistan.settings";

export interface AsistanSesAyari {
  /** Asistan açık mı (varsayılan kapalı) */
  enabled: boolean;
}

export const VARSAYILAN_ASISTAN_SES_AYARI: AsistanSesAyari = { enabled: false };

/** Kayıttaki değerden ayar: yalnız `enabled: true` açar */
export function asistanSesAyariOf(v: unknown): AsistanSesAyari {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ...VARSAYILAN_ASISTAN_SES_AYARI };
  return { enabled: (v as Record<string, unknown>).enabled === true };
}

type Env = Record<string, string | undefined>;

/** Üç ortam değişkeni de hazır mı (değerleri hiçbir yere yazılmaz) */
export function asistanSesOrtamiHazir(env: Env): boolean {
  return anahtarHazir(env.AGENT_TOOL_SECRET) && anahtarHazir(env.AGENT_SESSION_SECRET) && Boolean(env.ELEVENLABS_API_KEY?.trim());
}

/** Uçlar açık mı: ortam hazır ve ayar açık. Ayar okunamazsa kapalı */
export async function asistanSesAcik(env: Env, ayar: () => Promise<AsistanSesAyari>): Promise<boolean> {
  if (!asistanSesOrtamiHazir(env)) return false;
  try {
    return (await ayar()).enabled === true;
  } catch (e) {
    console.error("[asistan-ses] ayar okunamadı; kapalı sayıldı", e instanceof Error ? e.name : "hata");
    return false;
  }
}
