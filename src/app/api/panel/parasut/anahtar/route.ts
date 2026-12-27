import { connection, type NextRequest } from "next/server";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/karaoke/signature";
import { araciLogLine } from "@/lib/parasut/araci";
import { tasiniyorYaniti } from "@/server/db/tasiniyor";
import { serveParasutAraci } from "@/server/parasut/araci";
import { siteLinkSecret } from "@/server/site-link";

export const maxDuration = 30;

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Sitenin Paraşüt aracı ucu (docs/PARASUT.md › Site (laffogato.net) erişimi panelden alır): laffogato.net e-Arşiv ve
 * e-Fatura için Paraşüt erişim belirtecini buradan alır; refresh_token panelde kalır, yenilemeyi yalnız panel yapar.
 * Makine ucu: oturumla açılmaz, yalnız POST (öbür yöntemler 405), panel ↔ site imzası (KARAOKE_SYNC_SECRET,
 * src/lib/karaoke/signature.ts). Gövde `{"companyId":"…"}`; yanıt 200 `{ accessToken, expiresAt, companyId }`, hatalar
 * 400 `invalid`, 401 `unauthorized`, 409 `company_mismatch`, 413 `too_large`, 429 `rate_limited`, 503
 * `not_configured` / `not_connected` / `refresh_failed`, 500 `server_error`. Hepsi `Cache-Control: no-store`. Çekirdek
 * src/server/parasut/araci.ts. Belirteç günlüğe yazılmaz; beklenmeyen hatada yalnız hatanın türü yazılır.
 */
export async function POST(request: NextRequest) {
  await connection();
  try {
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > 4096) {
      console.info(araciLogLine({ status: 413, error: "too_large", matched: null, remainingMin: null }));
      return Response.json({ error: "too_large" }, { status: 413, headers: NO_STORE });
    }
    const r = await serveParasutAraci({
      secret: siteLinkSecret(),
      url: new URL(request.url),
      body: await request.text(),
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    });
    return Response.json(r.body, { status: r.status, headers: r.headers });
  } catch (e) {
    console.error(`${araciLogLine({ status: 500, error: "server_error", matched: null, remainingMin: null })} tur=${e instanceof Error ? e.name : typeof e}`);
    return tasiniyorYaniti(e) ?? Response.json({ error: "server_error" }, { status: 500, headers: NO_STORE });
  }
}
