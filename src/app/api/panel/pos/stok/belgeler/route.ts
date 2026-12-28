import { connection, type NextRequest } from "next/server";

import { gunlukHatasi } from "@/lib/perakende/stok-kasa";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/karaoke/signature";
import { posRequestCaller } from "@/server/asilpos/ingest";
import { servePosStokBelgeleri } from "@/server/asilpos/stok-belgesi";
import { tasiniyorYaniti } from "@/server/db/tasiniyor";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Mağaza stok belgelerinin kasa listesi (KP-46b; sözleşme docs/MAGAZA-STOK-SOZLESME.md › Belge listesi): kasanın işi olan belgeler
 * (`kasada` sayım, `onaylandi` belge), açık belgelerin başlığı, işaret ve sayfa imleci. Makine ucu: yalnız AsilPOS'un imzasıyla,
 * oturumla açılmaz, önbelleğe alınmaz. Şube imzanın şubesidir; denetim sırası src/server/asilpos/stok-belgesi.ts
 */
export async function GET(request: NextRequest) {
  await connection();
  try {
    const r = await servePosStokBelgeleri({
      ...(await posRequestCaller(request)),
      url: new URL(request.url),
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    });
    return Response.json(r.body, { status: r.status, headers: { ...NO_STORE, ...r.headers } });
  } catch (e) {
    console.error("[asilpos stok belgeler] okunamadı:", gunlukHatasi(e));
    return tasiniyorYaniti(e) ?? Response.json({ error: "server_error" }, { status: 500, headers: NO_STORE });
  }
}
