import { connection, type NextRequest } from "next/server";

import { GOVDE_EN_COK, gunlukHatasi } from "@/lib/perakende/stok-kasa";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/karaoke/signature";
import { posRequestCaller } from "@/server/asilpos/ingest";
import { receivePosStokBildirimi } from "@/server/asilpos/stok-belgesi";
import { tasiniyorYaniti } from "@/server/db/tasiniyor";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Kasanın "uygulandı" bildirimi: onaylı belgenin kasanın defterine yazılan ve yazılmayan satırları, yeni bakiyeler (KP-46b;
 * sözleşme docs/MAGAZA-STOK-SOZLESME.md › Bildirimler `uygulandi`). Makine ucu: yalnız AsilPOS'un imzasıyla, oturumla açılmaz,
 * önbelleğe alınmaz; şube imzanın şubesidir, aynı tekrar anahtarı ikinci kayıt açmaz. Denetim sırası ve yanıtlar
 * src/server/asilpos/stok-belgesi.ts
 */
export async function POST(request: NextRequest) {
  await connection();
  if (Number(request.headers.get("content-length") ?? 0) > GOVDE_EN_COK.uygulandi) return Response.json({ error: "too_large" }, { status: 413, headers: NO_STORE });
  try {
    const body = await request.text();
    const r = await receivePosStokBildirimi("uygulandi", {
      ...(await posRequestCaller(request, body)),
      url: new URL(request.url),
      body,
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    });
    return Response.json(r.body, { status: r.status, headers: { ...NO_STORE, ...r.headers } });
  } catch (e) {
    console.error("[asilpos stok uygulandi] yazılamadı:", gunlukHatasi(e));
    return tasiniyorYaniti(e) ?? Response.json({ error: "server_error" }, { status: 500, headers: NO_STORE });
  }
}
