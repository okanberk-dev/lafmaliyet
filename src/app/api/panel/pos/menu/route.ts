import { after, connection, type NextRequest } from "next/server";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/karaoke/signature";
import { posRequestCaller } from "@/server/asilpos/ingest";
import { noteMenuRaporu, servePosMenu } from "@/server/asilpos/menu";
import { getDb } from "@/server/db";
import { tasiniyorYaniti } from "@/server/db/tasiniyor";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Kasanın menü ucu (docs/ASILPOS.md › Kasanın menü ucu): şubenin satış kalemleri, o an geçerli fiyatı, kategorisi ve
 * KDV'si `{ version: 1, now, sube, kaynak, isaret, nextPriceAt, complete, imageBase, categories, items }`. Makine ucu:
 * yalnız şubenin AsilPOS anahtarıyla imzalı istek (şube anahtardan tanınır; sorgudaki `sube` yalnız denetimdir), oturumla
 * açılmaz, önbelleğe alınmaz. Koşullu: `ETag` menü işaretidir, `If-None-Match` tutuyorsa 304. Şubenin kipi `site` iken
 * (varsayılan) `items` boştur. Yanıtlar: 400 `invalid` (bilinmeyen sorgu, bozuk `after`), 401, 409 `wrong_branch`, 429
 * `rate_limited` + `Retry-After` (şube başına dakikada 12), 503 `not_configured`, 500 `server_error`. Kasanın sorguda
 * bildirdiği `uygulanan` ve `kip` yanıttan sonra (`after`) şubenin satırına yazılır. Çekirdek src/server/asilpos/menu.ts
 */
export async function GET(request: NextRequest) {
  await connection();
  try {
    const r = await servePosMenu({
      // Kasanın şubesi ve anahtarı (resolvePosCaller): imza önbellekteki anahtarla tutarsa anahtarlar yeniden okunur
      ...(await posRequestCaller(request)),
      url: new URL(request.url),
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
      ifNoneMatch: request.headers.get("if-none-match"),
    });
    const rapor = r.rapor;
    if (rapor) after(() => noteMenuRaporu(getDb(), rapor.branchId, rapor.rapor));
    const headers = { ...NO_STORE, ...r.headers };
    return r.body === null ? new Response(null, { status: r.status, headers }) : Response.json(r.body, { status: r.status, headers });
  } catch (e) {
    console.error("[asilpos] menü okunamadı:", e instanceof Error ? e.message : e);
    return tasiniyorYaniti(e) ?? Response.json({ error: "server_error" }, { status: 500, headers: NO_STORE });
  }
}
