import "server-only";

import { branchHoursOf, hoursResponseOf, siteFieldMessage, type BranchHours, type WeeklyHours } from "@/lib/site-hours";
import { signedSiteFetch, siteLinkSecret, siteUrl } from "@/server/site-link";

/*
 * Sitenin şube saatleri ucu (`GET/POST {site}/api/panel/hours`, imza `signedSiteFetch`, anahtar KARAOKE_SYNC_SECRET;
 * sözleşme src/lib/site-hours.ts). Panel saat kopyası tutmaz. Hata iletisi kullanıcıya gider: anahtar ve gövde yazılmaz.
 */

export type HoursRead = { status: "ok"; branches: BranchHours[] } | { status: "off" } | { status: "error"; message: string };

const SITE_DOWN = "Site yanıt vermedi; biraz sonra yeniden deneyin.";

/** Bütün şubelerin saati; site bağlı değilse `off`, okunamazsa `error` (sayfa yine açılır) */
export async function readSiteHours(): Promise<HoursRead> {
  const secret = siteLinkSecret();
  if (!secret) return { status: "off" };
  try {
    const res = await signedSiteFetch(secret, new URL("/api/panel/hours", siteUrl()));
    if (res.status === 404) return { status: "error", message: "Sitenin bu sürümü şube saatlerini panele açmıyor." };
    if (!res.ok) return { status: "error", message: SITE_DOWN };
    const branches = hoursResponseOf(await res.json().catch(() => null));
    return branches ? { status: "ok", branches } : { status: "error", message: "Sitenin yanıtı anlaşılamadı." };
  } catch {
    return { status: "error", message: SITE_DOWN };
  }
}

export type HoursWrite = { ok: true; changed: boolean; hours: BranchHours | null } | { ok: false; error: string };

/** Şubenin saatini yazar (`null`: sitenin varsayılanına döner). Yanıt 400'se alanın iletisi */
export async function writeSiteHours(branch: string, weeklyHours: WeeklyHours | null, actor: string): Promise<HoursWrite> {
  const secret = siteLinkSecret();
  if (!secret) return { ok: false, error: "Site bağlantısı kurulu değil." };
  const body = JSON.stringify({ branch, weeklyHours, actor: actor.slice(0, 80) });
  let res: Response;
  try {
    res = await signedSiteFetch(secret, new URL("/api/panel/hours", siteUrl()), { method: "POST", body });
  } catch {
    return { ok: false, error: SITE_DOWN };
  }
  const json = (await res.json().catch(() => null)) as { ok?: unknown; changed?: unknown; hours?: unknown; field?: unknown } | null;
  if (res.ok && json?.ok === true) return { ok: true, changed: json.changed === true, hours: branchHoursOf(json.hours) };
  if (res.status === 400 || res.status === 403) return { ok: false, error: siteFieldMessage(json?.field) ?? "Site saati kabul etmedi." };
  if (res.status === 401) return { ok: false, error: "Site imzayı kabul etmedi (bağlantı anahtarı farklı)." };
  if (res.status === 404) return { ok: false, error: "Sitenin bu sürümü şube saatlerini panele açmıyor." };
  return { ok: false, error: SITE_DOWN };
}
