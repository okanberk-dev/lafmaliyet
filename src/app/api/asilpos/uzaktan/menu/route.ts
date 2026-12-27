import { connection, type NextRequest } from "next/server";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/karaoke/signature";
import { tasiniyorMetin } from "@/lib/tasiniyor-metin";
import { serveUzaktanMenu } from "@/server/asilpos/uzaktan-fiyat";
import { tasiniyorYaniti } from "@/server/db/tasiniyor";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * AsilPOS Uzaktan'ın fiyat ucu (P7-a; docs/ASILPOS.md › Uzaktan'ın fiyat ucu): `oku` şubenin kalemlerini ve fiyatlarını,
 * `fiyat` bir kalemin şubedeki fiyatını Hemen ya da bir andan yazar. Makine ucu: yalnız Uzaktan'ın panel anahtarıyla
 * (`ASILPOS_UZAKTAN_PANEL_SECRET`) imzalı istek; oturumla açılmaz, önbelleğe alınmaz. Çekirdek
 * src/server/asilpos/uzaktan-fiyat.ts
 */
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  await connection();
  try {
    const r = await serveUzaktanMenu({
      method: request.method,
      url: new URL(request.url),
      body: await request.text(),
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
      contentLength: request.headers.get("content-length"),
    });
    return Response.json(r.body, { status: r.status, headers: NO_STORE });
  } catch (e) {
    console.error("[asilpos uzaktan-fiyat] işlenemedi:", e instanceof Error ? e.message : e);
    return tasiniyorYaniti(e, { error: tasiniyorMetin.tr.ileti, code: "tasiniyor" }) ?? Response.json({ error: "İşlem tamamlanamadı; tekrar deneyin", code: "server_error" }, { status: 500, headers: NO_STORE });
  }
}

export function GET() {
  return Response.json({ error: "Yalnız POST", code: "method_not_allowed" }, { status: 405, headers: NO_STORE });
}
