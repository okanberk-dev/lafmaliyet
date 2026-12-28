/**
 * Hatanın nedeni (saf; sunucu ve tarayıcı kullanır; docs/UYARILAR.md). Hatanın koduna, adına ve türüne bakar; ilk tutan
 * kazanır. İletisi yalnız burada, bilinen kalıpla karşılaştırmak için okunur: ekrana, bildirime ve kopyalanan metne hiç
 * taşınmaz (içinde müşteri bilgisi, adres, anahtar olabilir). Cümleler: cumle.ts. Testler: tests/uyari-siniflandir.test.ts
 */

import { TASINIYOR_KODU } from "../tasiniyor-metin";
import { kapaliSinifi, type KapaliSinifi } from "../veritabani-kapali";
import { uyariKoduMu, type UyariKodu } from "./uyari-metin";

export const KAPALI_KODLARI = {
  kota: "P-101",
  dolu: "P-102",
  kimlik: "P-103",
  adres: "P-104",
  sertifika: "P-105",
  ayar: "P-106",
  yanit_yok: "P-107",
  baska: "P-108",
} as const satisfies Record<KapaliSinifi, UyariKodu>;

/** Bağlantının hiç kurulamadığı sınıflar: istek veritabanına ulaşmadı. Ötekilerde ulaşmış, yanıtı düşmüş olabilir */
const ULASMADI: ReadonlySet<KapaliSinifi> = new Set(["kota", "kimlik", "adres", "sertifika", "ayar"]);

type Alanlar = { code?: unknown; name?: unknown; message?: unknown; detail?: unknown; digest?: unknown; syscall?: unknown; cause?: unknown };

/** Hata ve nedenleri (drizzle postgres hatasını `cause`ta taşır); kendine dönen zincir durur */
function zincir(e: unknown): Alanlar[] {
  const out: Alanlar[] = [];
  for (let cur = e; cur && typeof cur === "object" && out.length < 6 && !out.includes(cur as Alanlar); cur = (cur as Alanlar).cause) out.push(cur as Alanlar);
  return out;
}

const metni = (v: unknown): string => (typeof v === "string" ? v : "");

// ---------------------------------------------------------------- Kayıt numarası

export { uyariDigesti, yeniKayitNo } from "./kayit-no";

export interface KodVeKayit {
  kod: UyariKodu;
  kayit: string | null;
}

/**
 * Hatanın `digest`'i: bizim biçimimiz, kapalı veritabanınınki, taşınmanınki (sabittir, olayın numarası yoktur) ya da Next'in
 * kendi sayısı; hiçbiri değilse null
 */
export function digestOku(digest: unknown): KodVeKayit | null {
  if (typeof digest !== "string") return null;
  if (digest === TASINIYOR_KODU) return { kod: "P-112", kayit: null };
  const sinif = kapaliSinifi(digest);
  if (sinif) return { kod: KAPALI_KODLARI[sinif], kayit: digest.slice(digest.lastIndexOf("-") + 1) };
  const bizim = /^(P-\d{3})\.(\d{1,12})$/.exec(digest);
  if (bizim) return uyariKoduMu(bizim[1]) ? { kod: bizim[1], kayit: bizim[2] } : null;
  // Next: iletinin ve yığının özeti; kendi hatalarında sonuna kendi kodunu ekler ("2801426190@E394")
  const next = /^(\d{1,12})(?:@E\d+)?$/.exec(digest);
  return next ? { kod: "P-900", kayit: next[1] } : null;
}

// ---------------------------------------------------------------- Sunucuda yakalanan hata

export interface SunucuHatasi {
  kod: UyariKodu;
  /** Kapalı veritabanının sınıfı (kodu P-10x) */
  kapali: KapaliSinifi | null;
  /** Düşen sorgu hiçbir şey yazmadı: ya veritabanına hiç ulaşmadı ya da veritabanı onu geri çevirdi */
  kesinYazilmadi: boolean;
}

const kesin = (kod: UyariKodu): SunucuHatasi => ({ kod, kapali: null, kesinYazilmadi: true });
const belirsiz = (kod: UyariKodu): SunucuHatasi => ({ kod, kapali: null, kesinYazilmadi: false });

/** Postgres'in kendi kodu (SQLSTATE) */
function pgHatasi(e: Alanlar): SunucuHatasi | null {
  switch (e.code) {
    case "53100":
      return belirsiz("P-109");
    case "57014":
      return belirsiz("P-110");
    case "42P01":
    case "42703":
      return belirsiz("P-111");
    case "25006":
      return kesin("P-112");
    case "40001":
    case "40P01":
      return kesin("P-304");
    case "23505":
      return kesin("P-301");
    // ON DELETE RESTRICT'li bağda Postgres 18 ve sonrası 23001 verir, 17 ve öncesi 23503 (tests/kullanilan-kayit-db.test.ts)
    case "23001":
      return kesin("P-302");
    case "23503": {
      const metin = `${metni(e.message)} ${metni(e.detail)}`;
      if (/still referenced|on table .+ violates .+ on table/i.test(metin)) return kesin("P-302");
      if (/not present|insert or update on table/i.test(metin)) return kesin("P-303");
      return null;
    }
    default:
      return null;
  }
}

const sureDoldu = (e: Alanlar): boolean => e.name === "TimeoutError" || e.name === "AbortError";

/**
 * Eylemin ya da ucun yakaladığı hata. Kapalı veritabanı yalnız veritabanı katmanının işaretinden okunur
 * (src/server/db/kapali.ts): aynı ağ kodu başka bir hizmetten de gelir
 */
export function sunucuHatasi(e: unknown): SunucuHatasi {
  const halkalar = zincir(e);
  for (const h of halkalar) {
    const kapali = kapaliSinifi(h.digest);
    if (!kapali) continue;
    // Açık bağlantının okuması ya da yazması düştüyse sınıfı ne olursa olsun istek gitmişti
    const gitmisti = halkalar.some((x) => x.syscall === "read" || x.syscall === "write");
    return { kod: KAPALI_KODLARI[kapali], kapali, kesinYazilmadi: ULASMADI.has(kapali) && !gitmisti };
  }
  for (const h of halkalar) {
    const pg = pgHatasi(h);
    if (pg) return pg;
  }
  return belirsiz(halkalar.some(sureDoldu) ? "P-110" : "P-900");
}

// ---------------------------------------------------------------- Tarayıcıda yakalanan hata

/** Tarayıcıların ağ hatası iletileri: Chrome "Failed to fetch", Firefox "NetworkError when…", Safari "Load failed" */
const AG_ILETISI = /^(?:failed to fetch|fetch failed|load failed|networkerror|network (?:error|request failed)|the network connection was lost|the internet connection appears|error in input stream)/i;

/** Yarıda kesilen yanıta React'in dediği (yayındaki kodda iletinin yerine numarası yazar) */
const YARIDA_KESILDI = /^(?:Connection closed\.|Minified React error #412\b)/;

/** İstek düştü ya da yanıtı yarıda kesildi */
export function agHatasi(e: unknown): boolean {
  if (parcaHatasi(e)) return false;
  return (e instanceof TypeError && AG_ILETISI.test(e.message)) || (e instanceof Error && YARIDA_KESILDI.test(e.message));
}

/**
 * Eyleme panel değil aradaki sunucu yanıt verdi (barındırma, ağ geçidi: 502, 504, 413). Next yanıtı kendi biçiminde bulmazsa
 * ilk cümleyi atar; yanıt düz metinse iletisi yanıtın kendisidir: barındırmanın sayfası (başlık, büyük harfli kodu, istek
 * numarası) ya da durumun adı. Panelin işi bitirip bitirmediği bilinmez. Next'in kendisiyle: tests/uyari-yabanci-yanit.test.ts
 */
const BARINDIRMA_SAYFASI = /^[^\n]+\n\s*([A-Z]+(?:_[A-Z]+)+)\s*\n/;
const GECIT_SOZU = /^(?:An unexpected response was received from the server\.|(?:bad gateway|service unavailable|request entity too large|payload too large)\b)/i;
/** Süre sınırı yalnız düz metinli yanıttan okunur; web sayfası gelirse Next nedenini söylemez */
const GECIT_SURESI = /^(?:gateway time-?out|upstream request timeout)\b/i;

function yabanciYanit(e: unknown): UyariKodu | null {
  if (!(e instanceof Error) || e.name !== "Error") return null;
  const kod = BARINDIRMA_SAYFASI.exec(e.message)?.[1];
  if (kod?.endsWith("_TIMEOUT") || GECIT_SURESI.test(e.message)) return "P-203";
  return kod || GECIT_SOZU.test(e.message) ? "P-202" : null;
}

/** Ekranın dosyası (betik parçası) yüklenemedi: çoğu zaman sekme eski, dosya yeni sürümde yok; bağlantı da kesilmiş olabilir */
function parcaHatasi(e: unknown): boolean {
  const { name, message } = (e ?? {}) as Alanlar;
  return name === "ChunkLoadError" || /dynamically imported module|importing a module script failed|loading (?:css )?chunk/i.test(metni(message));
}

/** Sunucu bu sekmenin eylemini tanımadı: panel yeniden yayınlanmış, istek hiçbir şey yapmadı */
const eskiEylem = (e: unknown): boolean => (e as Alanlar | null)?.name === "UnrecognizedActionError";

/** Bu cihaz şu an çevrimdışı mı; tarayıcı bilmiyorsa hayır */
export const cevrimdisi = (): boolean => typeof navigator !== "undefined" && navigator.onLine === false;

export interface TarayiciHatasi extends KodVeKayit {
  kapali: KapaliSinifi | null;
}

const sade = (kod: UyariKodu, kayit: string | null = null): TarayiciHatasi => ({ kod, kayit, kapali: null });

/** Sunucuda oluşup tarayıcıya yalnız numarasıyla gelen hata; numarası yoksa null */
function numarali(e: unknown): TarayiciHatasi | null {
  const digest = (e as Alanlar | null)?.digest;
  if (typeof digest !== "string" || !digest) return null;
  return { ...(digestOku(digest) ?? { kod: "P-900" as const, kayit: null }), kapali: kapaliSinifi(digest) };
}

/**
 * Yanıt yerine hata atan eylem (src/components/ui/action-error.ts). `gitmedi`: cihaz istek gitmeden önce de, düştüğünde de
 * çevrimdışıydı; yalnız o zaman hiçbir şeyin yazılmadığı kesindir
 */
export function istekHatasi(e: unknown, { gitmedi }: { gitmedi: boolean }): TarayiciHatasi {
  if (eskiEylem(e)) return sade("P-204");
  const sunucudan = numarali(e);
  if (sunucudan) return sunucudan;
  if (agHatasi(e)) return sade(gitmedi ? "P-201" : "P-202");
  if (sureDoldu((e ?? {}) as Alanlar)) return sade("P-203");
  return sade(yabanciYanit(e) ?? "P-901");
}

export interface EkranHatasi extends TarayiciHatasi {
  /** P-204'te sekmenin eski olduğu kesin mi (dosyanın yüklenememesi bağlantıdan da olabilir) */
  kesin: boolean;
}

/** Hata ekranına düşen hata (src/components/panel/error-view.tsx) */
export function ekranHatasi(e: unknown, { cevrimici }: { cevrimici: boolean }): EkranHatasi {
  if (!eskiEylem(e) && parcaHatasi(e)) return { ...sade(cevrimici ? "P-204" : "P-201"), kesin: false };
  return { ...istekHatasi(e, { gitmedi: !cevrimici }), kesin: true };
}
