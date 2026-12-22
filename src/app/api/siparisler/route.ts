import { connection, type NextRequest } from "next/server";
import { z } from "zod";

import { siteErrorFor } from "@/lib/staff-errors";
import { can, READ_ONLY_TEXT } from "@/lib/roles";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { magazaHesabinaKapali } from "@/server/branch-features";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { currentBranches } from "@/server/branch-scope";
import { ensureOrdersFresh } from "@/server/site-orders/sync";
import { siparisSubeleri } from "@/lib/branch-features";
import { kapsamliMi } from "@/lib/yonetici-kapsami";

export const maxDuration = 30;

const bodySchema = z.object({
  /** Son çekme bundan eskiyse site sorulur (ms); 0 = "Yenile" düğmesi */
  maxAgeMs: z.number().int().min(0).max(2 * 60 * 60_000),
});

/** "Yenile" düğmesi bile siteyi bundan sık sormaz (art arda basılırsa); son çekme hatalıysa hemen dener */
const MANUAL_MIN_MS = 10_000;

/**
 * Bar ekranının isteği (docs/SITE-SIPARIS.md): ekran açılınca ya da öne gelince (son çekme bir dakikadan eskiyse),
 * arka planda birkaç dakikada bir (ping kaçtıysa diye) ve "Yenile" ile laffogato.net'in açık siparişleri yeniden
 * çekilir; ekran sonucu canlı uçtan (/api/canli) alır. Sunucu eylemi değil uç: site 8 saniye bekletse de ekrandaki
 * öteki eylemler (sayaç, uzatma) sıraya girmez. Oturum gerekir (personel ve yönetici); hatanın ayrıntısı yalnız
 * yöneticiye döner.
 */
export const POST = kapsamliRota(async function POST(request: NextRequest) {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  const me = await getCurrentUser();
  // yönetici-kapsamı: sube şubelerinden biri siteye bağlıysa (sipariş ya da masa çağrısı açık)
  const kapsamKapali = kapsamKapisi(me, "sube") ?? (me && kapsamliMi(me) && !siparisSubeleri(await currentBranches()).length ? kapsamKapisi(me) : null);
  if (kapsamKapali) return kapsamKapali;
  if (!me) return Response.json({ error: "Giriş gerekli" }, { status: 401, headers });
  // Siteyle eşitleme yazar: yazamayan rol (`kayit.yaz` yok) reddedilir
  if (!can(me.role, "kayit.yaz")) return Response.json({ error: READ_ONLY_TEXT }, { status: 403, headers });
  // Mağazaya ya da yurt dışı şubesine kilitli hesap: siteye bağlı şubesi yok
  const magazada = await magazaHesabinaKapali();
  if (magazada) return Response.json({ error: magazada }, { status: 403, headers });
  let maxAgeMs: number;
  try {
    maxAgeMs = bodySchema.parse(await request.json()).maxAgeMs;
  } catch {
    return Response.json({ error: "Geçersiz istek" }, { status: 400, headers });
  }
  const r = await ensureOrdersFresh(Math.max(maxAgeMs, MANUAL_MIN_MS), { manual: maxAgeMs === 0 });
  // Hatanın ayrıntısı (anahtar adı, imza, sitenin sürümü) yalnız yöneticiye; personele sabit metin (E-64)
  return Response.json(r.status === "error" ? { status: "error", error: siteErrorFor(me.role, r.error) } : { status: r.status }, { headers });
});
