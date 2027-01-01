import { BRANCH_ID_PATTERN } from "@/lib/branches";
import type { Role } from "@/lib/constants";
import { isRetiredRole } from "@/lib/roles";

import { anahtarHazir } from "./belirtec";

/*
 * Asistanın (ElevenLabs ajanı) özellik bayrağı ve ayarı (docs/ASISTAN-SES.md › Ayarlar). Saf: ayarı okuyan işlev
 * dışarıdan verilir (src/server/asistan-ses/ayar.ts), testler doğrudan çağırır.
 *
 * Araç ucu ancak üç ortam değişkeni de tanımlıysa (AGENT_TOOL_SECRET, AGENT_SESSION_SECRET, ELEVENLABS_API_KEY; iki
 * gizli değer en az 32 karakter) VE Ayarlar'da asistan açıksa çalışır; oturum ucu ayrıca ELEVENLABS_PANEL_AGENT_ID ister.
 * Değilse uç yokmuş gibi 404 döner ve hiçbir iş yapmaz. Ayarın varsayılanı KAPALI (kayıt yoksa, bozuksa ya da
 * okunamazsa kapalı).
 *
 * Ayar kaydı (integration_state `asistan.settings`): PEL-1'in `{ enabled }` kaydı aynen okunur; eksik, bilinmeyen ya da
 * bozuk her alan varsayılanına düşer (deneme modu açık, yalnız yönetici, deneme şubesi seçilmemiş).
 */

/** Ayarın integration_state anahtarı (ai.settings deseni) */
export const ASISTAN_SES_AYAR_ANAHTARI = "asistan.settings";

/** Deneme kapalıyken asistanı kullanabilecek roller: personel (staff) HİÇBİR koşulda yok */
export const ASISTAN_ROLLERI = ["admin", "manager"] as const;
export type AsistanRolu = (typeof ASISTAN_ROLLERI)[number];

/** Kişi başı günlük görüşme sınırının aralığı */
export const GUNLUK_SINIR_EN_AZ = 1;
export const GUNLUK_SINIR_EN_COK = 100;
/** Görüşme başına en çok süre (sn): ajanda ayarlı (scripts/elevenlabs-setup.ts), Ayarlar'da bilgi olarak görünür */
export const GORUSME_EN_COK_SN = 600;
/** Aylık maliyet uyarı eşiği (USD; sahibin kararı, EL1 planı §12 karar 6) */
export const AYLIK_UYARI_USD = 100;
/**
 * Sesli görüşmenin aylık tutar sınırı (USD) ve aralığı: dolunca o ay sesli görüşme açılmaz, yazılı sürer. Uyarı eşiğinden ayrı:
 * eşik haber verir, sınır kapatır
 */
export const AYLIK_TAVAN_USD = 100;
export const AYLIK_TAVAN_EN_AZ_USD = 1;
export const AYLIK_TAVAN_EN_COK_USD = 1000;
/** İşletme adının en uzun boyu */
export const ISLETME_ADI_EN_UZUN = 80;

export interface AsistanSesAyari {
  /** Asistan açık mı (varsayılan kapalı) */
  enabled: boolean;
  /** Deneme modu: yalnız yönetici ve yalnız deneme şubesinin kapsamı (varsayılan açık) */
  deneme: boolean;
  /** Deneme şubesinin kimliği (ayardan; koda gömülmez). Seçilmemişse oturum açılmaz */
  denemeSubesi: string | null;
  /** Deneme kapalıyken kullanabilecek roller (varsayılan yalnız yönetici; personel hiç) */
  roller: AsistanRolu[];
  /** Kişi başı günlük görüşme sınırı */
  gunlukSinir: number;
  /** Mikrofon (sesli görüşme) açık mı; kapalıyken yalnız yazılı (varsayılan kapalı) */
  mikrofon: boolean;
  /** 1.000 ElevenLabs kredisinin USD karşılığı (aylık maliyetin tahmini); yoksa yalnız kredi */
  binKrediUsd: number | null;
  /** Sesli görüşmenin aylık tutar sınırı (USD); yalnız asıl yönetici değiştirir */
  aylikTavanUsd: number;
  /** Asistanın kullanacağı işletme adı (dinamik değişken `isletme`); boşsa genel ifade */
  isletmeAdi: string;
}

export const VARSAYILAN_ASISTAN_SES_AYARI: Readonly<AsistanSesAyari> = Object.freeze({
  enabled: false,
  deneme: true,
  denemeSubesi: null,
  roller: ["admin"] as AsistanRolu[],
  gunlukSinir: 10,
  mikrofon: false,
  binKrediUsd: null,
  aylikTavanUsd: AYLIK_TAVAN_USD,
  isletmeAdi: "",
});

/** Kayıttaki değerden ayar: yalnız `enabled: true` açar; her alan ayrı denetlenir, bozuk alan varsayılana düşer */
export function asistanSesAyariOf(v: unknown): AsistanSesAyari {
  const d = VARSAYILAN_ASISTAN_SES_AYARI;
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ...d, roller: [...d.roller] };
  const r = v as Record<string, unknown>;
  const roller = Array.isArray(r.roller) ? ASISTAN_ROLLERI.filter((x) => (r.roller as unknown[]).includes(x)) : null;
  const sinir = r.gunlukSinir;
  const kur = r.binKrediUsd;
  const tavan = r.aylikTavanUsd;
  const ad = typeof r.isletmeAdi === "string" ? r.isletmeAdi.replace(/\s+/g, " ").trim() : "";
  return {
    enabled: r.enabled === true,
    deneme: typeof r.deneme === "boolean" ? r.deneme : d.deneme,
    denemeSubesi: typeof r.denemeSubesi === "string" && BRANCH_ID_PATTERN.test(r.denemeSubesi) ? r.denemeSubesi : null,
    roller: roller && roller.length ? roller : [...d.roller],
    gunlukSinir: typeof sinir === "number" && Number.isInteger(sinir) && sinir >= GUNLUK_SINIR_EN_AZ && sinir <= GUNLUK_SINIR_EN_COK ? sinir : d.gunlukSinir,
    mikrofon: typeof r.mikrofon === "boolean" ? r.mikrofon : d.mikrofon,
    binKrediUsd: typeof kur === "number" && Number.isFinite(kur) && kur > 0 && kur <= 1000 ? kur : null,
    aylikTavanUsd: typeof tavan === "number" && tavan >= AYLIK_TAVAN_EN_AZ_USD && tavan <= AYLIK_TAVAN_EN_COK_USD ? tavan : d.aylikTavanUsd,
    isletmeAdi: ad.length <= ISLETME_ADI_EN_UZUN ? ad : "",
  };
}

/**
 * Rol asistanı kullanabilir mi (oturum ucu ve araç kapısı aynı kuralı okur). Personel hiçbir koşulda; deneme modunda
 * yalnız yönetici; deneme kapalıyken ayardaki roller
 */
export function asistanRoluIzinli(ayar: AsistanSesAyari, rol: Role | null | undefined): boolean {
  // Personel hiçbir koşulda; kaldırılan rol (muhasebeci, 4 Aralık 2026) de, kayıtlı ayarda kalmış olsa bile
  if (!rol || rol === "staff" || isRetiredRole(rol)) return false;
  if (ayar.deneme) return rol === "admin";
  return (ayar.roller as readonly string[]).includes(rol);
}

/**
 * Belirtecin şube kapsamı deneme modunun sınırında mı: deneme kapalıysa her kapsam; açıksa yalnız deneme şubesi (seçilmemişse
 * hiçbiri; "hepsi" hiçbir zaman). Ayar sonradan değişirse eski belirteç genişlemez (araç kapısının ikinci kilidi)
 */
export function denemeKapsamindaMi(ayar: AsistanSesAyari, kapsam: "hepsi" | readonly string[]): boolean {
  if (!ayar.deneme) return true;
  if (!ayar.denemeSubesi || kapsam === "hepsi" || kapsam.length === 0) return false;
  return kapsam.every((id) => id === ayar.denemeSubesi);
}

type Env = Record<string, string | undefined>;

const dolu = (v: string | undefined) => Boolean(v?.trim());

/** Üç ortam değişkeni de hazır mı (değerleri hiçbir yere yazılmaz) */
export function asistanSesOrtamiHazir(env: Env): boolean {
  return anahtarHazir(env.AGENT_TOOL_SECRET) && anahtarHazir(env.AGENT_SESSION_SECRET) && dolu(env.ELEVENLABS_API_KEY);
}

/** Ayarlar › Asistan'ın "ortam hazır mı" satırı: yalnız var / yok (değer hiçbir yere yazılmaz) */
export function asistanSesOrtamDurumu(env: Env) {
  return {
    apiAnahtari: dolu(env.ELEVENLABS_API_KEY),
    ajanKimligi: dolu(env.ELEVENLABS_PANEL_AGENT_ID),
    webhookGizlisi: dolu(env.ELEVENLABS_WEBHOOK_SECRET),
    aracGizlisi: anahtarHazir(env.AGENT_TOOL_SECRET),
    oturumAnahtari: anahtarHazir(env.AGENT_SESSION_SECRET),
  };
}

/** Ayar okunur; uçlar kapalıysa (ortam eksik, ayar kapalı ya da okunamadı) null */
export async function asistanSesAyariOku(env: Env, ayar: () => Promise<AsistanSesAyari>): Promise<AsistanSesAyari | null> {
  if (!asistanSesOrtamiHazir(env)) return null;
  try {
    const a = await ayar();
    return a.enabled === true ? a : null;
  } catch (e) {
    console.error("[asistan-ses] ayar okunamadı; kapalı sayıldı", e instanceof Error ? e.name : "hata");
    return null;
  }
}

/** Uçlar açık mı: ortam hazır ve ayar açık. Ayar okunamazsa kapalı */
export async function asistanSesAcik(env: Env, ayar: () => Promise<AsistanSesAyari>): Promise<boolean> {
  return (await asistanSesAyariOku(env, ayar)) !== null;
}
