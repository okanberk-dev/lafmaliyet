import { connection, type NextRequest } from "next/server";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/karaoke/signature";
import { posRequestCaller } from "@/server/asilpos/ingest";
import { servePosStockIngredients } from "@/server/asilpos/stok-girisi";
import { getDb } from "@/server/db";
import { tasiniyorYaniti } from "@/server/db/tasiniyor";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Kasadan mal girişinin malzeme listesi (ST1-4b; docs/ASILPOS.md › Kasadan mal girişi): etkin malzemeler, ad, kategori ve
 * girilebilen birimler (fiyat yok); sorguda `v=2` söyleyen kasaya bugün ve dün deftere fatura kalemi girmiş malzemelerin
 * kimliği de (`faturaKalemleri`). Makine ucu: yalnız AsilPOS'un imzasıyla, oturumla açılmaz; önbelleğe alınmaz. Anahtar
 * yoksa 503, imza tutmazsa 401, şube anahtarınki değilse 409
 */
export async function GET(request: NextRequest) {
  await connection();
  try {
    const r = await servePosStockIngredients(getDb(), {
      ...(await posRequestCaller(request)),
      url: new URL(request.url),
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    });
    return Response.json(r.body, { status: r.status, headers: NO_STORE });
  } catch (e) {
    console.error("[asilpos stok] malzemeler okunamadı:", e instanceof Error ? e.message : e);
    return tasiniyorYaniti(e) ?? Response.json({ error: "server_error" }, { status: 500, headers: NO_STORE });
  }
}
