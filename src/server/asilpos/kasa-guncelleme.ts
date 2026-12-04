import "server-only";

import { kasaListesiOku, kasaUcuHatasi, PANEL_KASA_YOLU, PANEL_KASA_ZAMAN_ASIMI_MS, yenilemeli, type KasaIslemi, type KasaListesi } from "@/lib/asilpos/kasa-guncelleme";
import { signedRequest } from "@/lib/karaoke/signature";
import { uzaktanPanelAnahtari, UZAKTAN_PANEL_ANAHTARI_ENV } from "@/lib/menu/isaret-tasiyici";
import { uzaktanKoku } from "@/lib/yonetim-host";

/*
 * Panel → AsilPOS Uzaktan'ın kasa ucu (O1; kasa api/_panel-kasa.ts): `POST /api/uzaktan/panel/kasa` `{ islem, kurulum?,
 * build?, at? }`, menü işaretiyle aynı anahtar (`ASILPOS_UZAKTAN_PANEL_SECRET`) ve imza (src/lib/karaoke/signature.ts:
 * yöntem, yol, sorgu, gövdenin özeti; x-laf-timestamp, x-laf-signature). İşlem isteğinin imzası kasada tek kullanımlık:
 * her çağrı yeni zaman damgasıyla imzalanır, aynı istek yeniden gönderilmez (ikincisi 409 `replay` olurdu). Anahtar ve
 * imza hiçbir yere yazılmaz; günlüğe yalnız işlem, durum ve süre.
 */

type Env = Readonly<Record<string, string | undefined>>;

/** `yenile`: kasanın durumu ekrandakinden farklı olabilir, eylem listeyi yeniletir (lib `yenilemeli`) */
export type KasaUcuYaniti = { ok: true; status: number; body: Record<string, unknown> } | { ok: false; status: number; error: string; yenile: boolean };

export interface KasaUcuDeps {
  env?: Env;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

/** Kasa ucuna tek imzalı istek. Anahtar yoksa, ağ düşerse ya da süre dolarsa `ok: false` (fırlatmaz) */
export async function kasaUcunaGonder(islem: KasaIslemi, alanlar: { kurulum?: string; build?: number; at?: number } = {}, deps: KasaUcuDeps = {}): Promise<KasaUcuYaniti> {
  const env = deps.env ?? process.env;
  const anahtar = uzaktanPanelAnahtari(env);
  if (!anahtar) return { ok: false, status: 0, error: `Panelde ${UZAKTAN_PANEL_ANAHTARI_ENV} tanımlı değil; kasa güncellemesi buradan yapılamıyor.`, yenile: false };
  const url = new URL(`${uzaktanKoku(env)}${PANEL_KASA_YOLU}`);
  const body = JSON.stringify({ islem, ...alanlar });
  const req = signedRequest(anahtar, "POST", url, body, (deps.now ?? Date.now)());
  const started = Date.now();
  let res: Response;
  try {
    res = await (deps.fetchImpl ?? fetch)(url, { ...req, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(PANEL_KASA_ZAMAN_ASIMI_MS) });
  } catch (e) {
    const zaman = (e as Error)?.name === "TimeoutError" || (e as Error)?.name === "AbortError";
    console.warn(`[kasa-guncelleme] ${islem} ${zaman ? "zaman_asimi" : "ag_hatasi"} ${Date.now() - started}ms`);
    return { ok: false, status: 0, error: zaman ? "AsilPOS Uzaktan zamanında yanıt vermedi; işlem yapılmış olabilir: liste yenilendi, denetleyip gerekirse yeniden deneyin." : "AsilPOS Uzaktan'a bağlanılamadı.", yenile: yenilemeli(0, zaman) };
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  console.info(`[kasa-guncelleme] ${islem} ${res.status} ${Date.now() - started}ms`);
  if (!res.ok || !json || typeof json !== "object") return { ok: false, status: res.status, error: kasaUcuHatasi(res.status, json), yenile: yenilemeli(res.status) };
  return { ok: true, status: res.status, body: json as Record<string, unknown> };
}

/** Konsolun listesi; okunamazsa nedeni */
export async function kasaListesi(deps: KasaUcuDeps = {}): Promise<{ ok: true; liste: KasaListesi } | { ok: false; error: string }> {
  const r = await kasaUcunaGonder("liste", {}, deps);
  if (!r.ok) return r;
  const liste = kasaListesiOku(r.body);
  return liste ? { ok: true, liste } : { ok: false, error: "AsilPOS Uzaktan'ın yanıtı okunamadı." };
}
