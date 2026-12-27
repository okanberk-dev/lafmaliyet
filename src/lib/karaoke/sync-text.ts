import { MONTH_NAMES } from "@/lib/constants";
import type { Dil } from "@/lib/dil";
import { cozHata, ikiDilde, zMetin, type DilliMetin } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";

import { karaokeOrtakMetin } from "./karaoke-ortak-metin";

/**
 * Karaoke çekmesinin hata metinleri (saf; sunucu ve testler paylaşır: tests/karaoke-baglanti.test.ts). Yönetici
 * kartında (Karaoke › Bu ay), Ayarlar › laffogato.net'te ve bar ekranının uyarı satırında yalnız yöneticiye görünür
 * (personel kısa sözü görür: freshness.ts karaokeStaleLine); docs/KARAOKE.md ›
 * Sorun giderme ne yapılacağını söyler. Menü ve satış bağlantılarının sözleriyle aynı (src/lib/site-menu/push.ts,
 * src/server/site-sales/sync.ts). Önceden sitenin her 503'ü "KARAOKE_SYNC_SECRET tanımlı değil" sayılıyordu (sitenin
 * veritabanı kısa süre okunamayınca da: yönetici gereksiz yere anahtarı değiştirip siteyi yeniden yayımlardı), ağ ve
 * biçim hataları İngilizce ham metin ya da JSON olarak yazılıyordu.
 */

export type KaraokePullFailure =
  /** Site 8 sn'de yanıt vermedi */
  | { kind: "timeout" }
  /** Siteye ulaşılamadı (ad çözülemedi, bağlantı kurulamadı) */
  | { kind: "network" }
  /** Yanıt JSON değil ya da beklenen biçimde değil */
  | { kind: "format" }
  /** Sitenin HTTP hatası; `code` gövdedeki hata kodu ({"error":"unavailable"}) */
  | { kind: "http"; status: number; code?: string | null };

export function karaokePullError(f: KaraokePullFailure): string {
  if (f.kind === "timeout") return zMetin(karaokeOrtakMetin, (m) => m.site8SaniyedeYanitVermedi);
  if (f.kind === "network") return zMetin(karaokeOrtakMetin, (m) => m.siteyeUlasilamadi);
  if (f.kind === "format") return zMetin(karaokeOrtakMetin, (m) => m.siteninYanitiOkunamadiSite);
  switch (f.status) {
    case 401:
      return zMetin(karaokeOrtakMetin, (m) => m.siteIstegiReddettiImza);
    case 404:
      return zMetin(karaokeOrtakMetin, (m) => m.sitedePanelUcuYok);
    case 400:
      return zMetin(karaokeOrtakMetin, (m) => m.siteTarihAraliginiKabul);
    case 503:
      if (f.code === "not_configured") return zMetin(karaokeOrtakMetin, (m) => m.sitedeKaraokeSyncSecret);
      if (f.code === "unavailable") return zMetin(karaokeOrtakMetin, (m) => m.siteninVeritabaniSuAnOkunamiyor);
      return zMetin(karaokeOrtakMetin, (m) => m.sitedeBaglantiKapaliYa);
    default:
      return karaokeOrtakMetin.tr.siteHttp(f.status);
  }
}

/** Sabit iletiler modül yüklenince kayıt defterine girer: saklanan hatayı okuyan ekran çekmeyi aynı süreçte çalıştırmamış olabilir */
const SABIT_HATALAR: KaraokePullFailure[] = [
  { kind: "timeout" },
  { kind: "network" },
  { kind: "format" },
  ...[400, 401, 404, 503].map((status) => ({ kind: "http" as const, status })),
  ...["not_configured", "unavailable"].map((code) => ({ kind: "http" as const, status: 503, code })),
];
SABIT_HATALAR.forEach(karaokePullError);

/**
 * Saklanan hata metni (Türkçe) okuyanın dilinde: sabit iletiler kayıt defterinden, içinde kod ya da ay geçenler
 * kalıbından. Tanınmayan metin olduğu gibi
 */
export function karaokeErrorText(text: string, dil: Dil): string {
  if (dil === "tr") return text;
  const http = /^Site yanıt vermedi \(HTTP (\d+)\)$/.exec(text); // dil-sabit: saklanan metnin kalıbı
  if (http) return karaokeOrtakMetin(dil).siteHttp(http[1]);
  const eksik = /^Site (\S+) (\d{4}) için eksik yanıt verdi$/.exec(text); // dil-sabit: saklanan metnin kalıbı
  const ay = eksik ? MONTH_NAMES.indexOf(eksik[1]) + 1 : 0; // dil-sabit: saklanan metnin ayı
  if (eksik && ay) return karaokeOrtakMetin(dil).siteIcinEksikYanit(ortakBicim(dil).monthLabel(`${eksik[2]}-${String(ay).padStart(2, "0")}`));
  return cozHata(text, dil);
}

/** Aynısı eylemin reddi için iki dilde; hata yoksa null */
export const karaokeErrorDilli = (text: string | null | undefined): DilliMetin | null => (text ? ikiDilde((dil) => karaokeErrorText(text, dil)) : null);

/** fetch'in fırlattığı hata: zaman aşımı mı, ağ mı */
export function fetchFailure(e: unknown): { kind: "timeout" } | { kind: "network" } {
  return e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") ? { kind: "timeout" } : { kind: "network" };
}

/** Hata yanıtının gövdesindeki kod ({"error":"unavailable"}); yoksa ya da okunamazsa null */
export function siteErrorCode(json: unknown): string | null {
  const code = json && typeof json === "object" ? (json as { error?: unknown }).error : undefined;
  return typeof code === "string" && code ? code.slice(0, 40) : null;
}
