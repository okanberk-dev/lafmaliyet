import { connection, type NextRequest } from "next/server";

import { POS_STOK_GIRIS_MAX_BYTES } from "@/lib/asilpos/stok-girisi";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/karaoke/signature";
import { posRequestCaller } from "@/server/asilpos/ingest";
import { receivePosStockEntry } from "@/server/asilpos/stok-girisi";
import { tasiniyorYaniti } from "@/server/db/tasiniyor";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Kasadan mal girişi (ST1-4b; docs/ASILPOS.md › Kasadan mal girişi): faturasız gelen mal şubenin stok defterine yazılır.
 * Makine ucu: yalnız AsilPOS'un imzasıyla; tutar alınmaz; aynı `anahtar` ikinci kayıt açmaz. Denetim sırası ve yanıtlar
 * src/server/asilpos/stok-girisi.ts › receivePosStockEntry. Günlüğe tek satır (anahtarın şubesi, durum, kalem sayısı)
 */
export async function POST(request: NextRequest) {
  await connection();
  if (Number(request.headers.get("content-length") ?? 0) > POS_STOK_GIRIS_MAX_BYTES) return Response.json({ error: "too_large" }, { status: 413, headers: NO_STORE });
  try {
    const body = await request.text();
    const r = await receivePosStockEntry({
      ...(await posRequestCaller(request, body)),
      url: new URL(request.url),
      body,
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    });
    const kayit = typeof r.body.kayit === "number" ? r.body.kayit : "-";
    console.info(`[asilpos stok giris] anahtar=${r.branchId ?? "-"} durum=${r.status} kayit=${kayit}${r.status === 400 ? ` alan=${String(r.body.field).replace(/[^\w.-]/g, "?")}` : ""}`);
    return Response.json(r.body, { status: r.status, headers: { ...NO_STORE, ...r.headers } });
  } catch (e) {
    console.error("[asilpos stok giris] yazılamadı:", e instanceof Error ? e.message : e);
    return tasiniyorYaniti(e) ?? Response.json({ error: "server_error" }, { status: 500, headers: NO_STORE });
  }
}
