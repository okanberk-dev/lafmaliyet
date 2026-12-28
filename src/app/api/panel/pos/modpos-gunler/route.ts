import { after, connection, type NextRequest } from "next/server";

import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/karaoke/signature";
import { posRequestCaller } from "@/server/asilpos/ingest";
import { modposHataGunlugu, serveModposDays } from "@/server/asilpos/modpos-gunler";
import { noteModposKasa } from "@/server/asilpos/modpos-isaret";
import { getDb } from "@/server/db";
import { tasiniyorYaniti } from "@/server/db/tasiniyor";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * AsilPOS'un ModPOS dönemi (docs/ASILPOS.md › ModPOS dönemi): `?sube=marina` için geçiş gününden önceki ModPOS günleri
 * (ciro, ödeme türleri, indirim, ödenmez, fiş, Z no, KDV) ve dönemin ModPOS ürün listesi
 * `{ version: 1, now, sube, switchDay, days, urunler }`. Makine ucu: yalnız AsilPOS'un imzasıyla (ASILPOS_SYNC_SECRET),
 * oturumla açılmaz; önbelleğe alınmaz. Anahtar yoksa 503, imza tutmazsa 401, şube yoksa 400, başka şubeyse 409.
 * Her istek günlüğe tek satır düşer (`[asilpos modpos] anahtar=… sube=… durum=… gun=… kaynak=… gecis=… urun=…`; sır ve
 * kişi verisi yok). 200'den sonra (`after`, yanıtı bekletmez) kasanın son çekimi şubenin satırına yazılır
 * (integration_state › `pos_modpos_kasa:<şube>` = `{ at, gun, isaret }`; Ayarlar › ModPOS geçmişi gösterir).
 */
export async function GET(request: NextRequest) {
  await connection();
  const url = new URL(request.url);
  try {
    const r = await serveModposDays({
      // Kasanın şubesi ve anahtarı (resolvePosCaller): imza önbellekteki anahtarla tutarsa anahtarlar yeniden okunur
      ...(await posRequestCaller(request)),
      url,
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    });
    const kasa = r.kasa;
    if (kasa) after(() => noteModposKasa(getDb(), kasa.sube, kasa));
    return Response.json(r.body, { status: r.status, headers: NO_STORE });
  } catch (e) {
    // Anahtarlar okunamadıysa serveModposDays hiç çağrılmadı: günlük satırı (durum=500) burada; yazdıysa yinelenmez
    modposHataGunlugu(url, e);
    console.error("[asilpos] eski kasa dönemi okunamadı:", e);
    return tasiniyorYaniti(e) ?? Response.json({ error: "server_error" }, { status: 500, headers: NO_STORE });
  }
}
