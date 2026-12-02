import { posEnv } from "@/lib/asilpos/env";
import { siteBagli } from "@/lib/branch-features";
import type { BranchRow } from "@/lib/branches";

/**
 * Menü işaretinin taşıyıcıları, saf kurallar (P4; tasarım docs/planlar/kasa-menu-panelden.md §3.5 tetik A ve B, §6.1).
 * Panel bir şubenin menü işaretini oynatınca (src/server/menu/sale-items.ts › touchBranchMenu) yanıttan sonra iki yere
 * haber verir (src/server/asilpos/menu-isareti-tasiyici.ts):
 *
 * - **A, site:** `POST {LAFFOGATO_URL}/api/panel/menu/mark {branch}`; panelin site anahtarıyla (KARAOKE_SYNC_SECRET),
 *   menü ucunun imzasıyla (src/lib/karaoke/signature.ts). Yalnız siteye bağlı şubede (`siteBagli`).
 * - **B, AsilPOS Uzaktan:** `POST {ASILPOS_CLOUD_URL}/api/uzaktan/menu-isareti {sube, isaret}`; ayrı anahtarla
 *   (`ASILPOS_UZAKTAN_PANEL_SECRET`, en az 32 karakter), aynı imza kuralıyla (Uzaktan `api/uzaktan.ts` › `verifyPush`).
 *   Anahtar tanımsız, kısa ya da kasaların ortak anahtarıyla aynıysa B kapalıdır: hiçbir istek gitmez.
 *
 * İkisi de yalnız hızlandırır; kasa değişikliği yine 10 dakikalık bağlantı sorusundan öğrenir (tetik C).
 */

type Env = Readonly<Record<string, string | undefined>>;

/** Panelden Uzaktan'a giden menü işaretinin anahtarı (Uzaktan'ın Vercel projesindekiyle aynı değer) */
export const UZAKTAN_PANEL_ANAHTARI_ENV = "ASILPOS_UZAKTAN_PANEL_SECRET";
/** Anahtarın en kısa boyu (iki uçta da aynı kural) */
export const ISARET_ANAHTARI_MIN = 32;

/** Sitenin işaret ucu (site S1) */
export const SITE_ISARET_YOLU = "/api/panel/menu/mark";
/** Uzaktan'ın işaret ucu (kasa K3) */
export const UZAKTAN_ISARET_YOLU = "/api/uzaktan/menu-isareti";

/** Bir istek en çok bu kadar bekler; yanıt yoksa "zaman_asimi" sayılır ve yutulur */
export const TASIYICI_ZAMAN_ASIMI_MS = 5_000;
/** İlk gönderimden önceki bekleme: aynı yazımın (ya da aynı anda gelen yazımların) dokunuşları tek gönderimde birleşir */
export const TASIYICI_BIRLESTIRME_MS = 1_000;
/**
 * Aynı şube için iki gönderim turu arası en az bu kadar (sunucu örneği başına). Art arda yazımda son değişiklik de taşınır:
 * aralık dolunca o anki işaret gönderilir. Kasa zaten işaret başına bir kez ve en sık 60 sn'de bir çeker
 */
export const TASIYICI_ARALIK_MS = 10_000;
/**
 * Bir yazımın `after`'ı en çok bu kadar bekler: yalnız kendi dokunuşunu taşıyan turu bekler, o tur bu süreyi aşarsa
 * bırakır (tur yine sürer; kasa değişikliği en geç bağlantı sorusundan öğrenir). Süren tur (≤ 5 sn) + aralık (≤ 10 sn) +
 * kendi turu (≤ 5 sn) ~20 sn edebilir; bu sınır `after`'ı rotaların 30/60 sn sınırından uzak tutar
 */
export const TASIYICI_BEKLEME_SINIRI_MS = 15_000;

/** Uzaktan'ın kabul ettiği şube kimliği (kasa `api/_menu-isareti.ts` › `MENU_SUBE_RE`) */
const UZAKTAN_SUBE_RE = /^[a-z0-9-]{1,24}$/;

/**
 * B'nin anahtarı: tanımlı, en az 32 karakter ve kasaların ortak anahtarından (ASILPOS_CLOUD_SECRET) farklıysa; değilse
 * null (B kapalı). Uzaktan kasanın anahtarıyla aynı değeri zaten reddeder (503 `panel_key_invalid`); boşuna istek gitmez
 */
export function uzaktanPanelAnahtari(env: Env = process.env): string | null {
  const v = (env[UZAKTAN_PANEL_ANAHTARI_ENV] ?? "").trim();
  if (v.length < ISARET_ANAHTARI_MIN) return null;
  const kasa = (posEnv("CLOUD_SECRET", env as Record<string, string | undefined>) ?? "").trim();
  return kasa && kasa === v ? null : v;
}

/** Şubenin hangi taşıyıcısı açık. Fiziksel ve etkin olmayan şubede (online kanal, kapalı şube) hiçbiri */
export function isaretHedefleri(
  b: Pick<BranchRow, "id" | "kind" | "active"> & { features?: readonly string[] | null },
  o: { siteAnahtari: boolean; uzaktanAnahtari: boolean },
): { site: boolean; uzaktan: boolean } {
  if (b.kind !== "fiziksel" || !b.active) return { site: false, uzaktan: false };
  return { site: o.siteAnahtari && siteBagli(b), uzaktan: o.uzaktanAnahtari && UZAKTAN_SUBE_RE.test(b.id) };
}

/** Sitenin işaret ucunun gövdesi (site `chooseBranch`: `branch`) */
export const siteIsaretGovdesi = (branchId: string) => JSON.stringify({ branch: branchId });
/** Uzaktan'ın işaret ucunun gövdesi (kasa `menuIsareti`: `sube`, `isaret`) */
export const uzaktanIsaretGovdesi = (branchId: string, isaret: string) => JSON.stringify({ sube: branchId, isaret });

/** Bir hedefin sonucu: HTTP durumu, "zaman_asimi", "ag_hatasi" ya da gönderilmedi ("-": kapalı ya da işaret aynı) */
export type HedefSonucu = string;

/**
 * Turun tek günlük satırı: şube, işaret, iki hedefin durumu. Anahtar, adres ve gövde yazılmaz. Her hedef ya başarılı
 * (2xx) ya da gönderilmedi ise bilgi, değilse uyarı düzeyi
 */
export function tasiyiciSatiri(o: { sube: string; isaret: string; site: HedefSonucu; uzaktan: HedefSonucu }): { uyari: boolean; satir: string } {
  const iyi = (s: string) => s === "-" || /^2\d\d$/.test(s);
  return { uyari: !iyi(o.site) || !iyi(o.uzaktan), satir: `[asilpos menu-isareti] sube=${o.sube} isaret=${o.isaret} site=${o.site} uzaktan=${o.uzaktan}` };
}
