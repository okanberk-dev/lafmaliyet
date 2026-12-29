import { connection, type NextRequest } from "next/server";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/karaoke/signature";
import { GECIS_RAPORU_MAX_BYTES } from "@/lib/menu/gecis-raporu";
import { posRequestCaller } from "@/server/asilpos/ingest";
import { receiveMenuRaporu } from "@/server/asilpos/menu-rapor";
import { tasiniyorYaniti } from "@/server/db/tasiniyor";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Kasanın geçiş raporu (docs/ASILPOS.md › Kasanın geçiş raporu; tasarım docs/planlar/kasa-menu-panelden.md §5.3, P6):
 * kasa "Panele geçişi dene"nin özetini `{ version: 1, sube, isaret, kaynak, kip, at, engelleyen, genel, sayilar,
 * satirlar }` olarak gönderir; panel şubenin son raporunu saklar ve Şube ayarları › AsilPOS › "Menünün kaynağı"nda
 * gösterir. Makine ucu: yalnız şubenin kasa anahtarıyla imzalı istek (şube anahtardan tanınır; gövdedeki ve sorgudaki
 * `sube` denetimdir), oturumla açılmaz, önbelleğe alınmaz. Uç şubenin kipini değiştirmez. Yanıtlar: 200 `{ ok, engelleyen }`,
 * 400 `invalid` + `field`, 401, 409 `wrong_branch`, 413, 429 `rate_limited` + `Retry-After`, 503 `not_configured`, 500.
 * Çekirdek src/server/asilpos/menu-rapor.ts
 */
export async function POST(request: NextRequest) {
  await connection();
  // Gövde okunmadan: açıkça büyük gövde (imza denetimi gövdeyi yine sınırlar)
  if (Number(request.headers.get("content-length") ?? 0) > GECIS_RAPORU_MAX_BYTES) return Response.json({ error: "too_large" }, { status: 413, headers: NO_STORE });
  try {
    const body = await request.text();
    const r = await receiveMenuRaporu({
      // Kasanın şubesi ve anahtarı (resolvePosCaller): imza önbellekteki anahtarla tutarsa anahtarlar yeniden okunur
      ...(await posRequestCaller(request, body)),
      url: new URL(request.url),
      body,
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    });
    const engelleyen = typeof r.body.engelleyen === "number" ? r.body.engelleyen : "-";
    console.info(`[asilpos menu rapor] anahtar=${r.branchId ?? "-"} durum=${r.status} engelleyen=${engelleyen}${r.status === 400 ? ` alan=${String(r.body.field).replace(/[^\w.-]/g, "?")}` : ""}`);
    return Response.json(r.body, { status: r.status, headers: { ...NO_STORE, ...r.headers } });
  } catch (e) {
    console.error("[asilpos menu rapor] rapor yazılamadı:", e instanceof Error ? e.message : e);
    return tasiniyorYaniti(e) ?? Response.json({ error: "server_error" }, { status: 500, headers: NO_STORE });
  }
}
