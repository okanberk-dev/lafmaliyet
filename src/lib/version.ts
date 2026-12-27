import pkg from "../../package.json";

import type { Dil } from "./dil";
import { surumMetin } from "./surum-metin";

/**
 * Asil yönetim panelinin sürümü: package.json'daki `version` (tek yer). Sürüm notları SURUM-NOTLARI.md'dedir;
 * kuralı AGENTS.md › Sürüm ve sürüm notları söyler. Yalnız Ayarlar sayfasının altında görünür.
 */
export const PANEL_VERSION: string = pkg.version;

/**
 * Yayına giren commit'in ilk yedi hanesi; sunucu söylemiyorsa "". Vercel `VERCEL_GIT_COMMIT_SHA`, Coolify
 * `SOURCE_COMMIT` verir (ikisi de yoksa satır yalnız sürümü yazar).
 */
export function panelCommit(env: Record<string, string | undefined> = process.env): string {
  const sha = (env.VERCEL_GIT_COMMIT_SHA || env.SOURCE_COMMIT || "").trim();
  return /^[0-9a-f]{7,40}$/i.test(sha) ? sha.slice(0, 7).toLowerCase() : "";
}

/** "Asil yönetim paneli 0.2.0 (6540111)" ya da commit bilinmiyorsa "Asil yönetim paneli 0.2.0" */
export function formatPanelVersion(version: string, commit: string, dil: Dil = "tr"): string {
  const { panel } = surumMetin(dil);
  return commit ? `${panel} ${version} (${commit})` : `${panel} ${version}`;
}
