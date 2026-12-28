import { after, connection, type NextRequest } from "next/server";

import { POS_FOTO_MAX_BYTES } from "@/lib/asilpos/gun-fotografi";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/karaoke/signature";
import { afterPosDayPhoto, posDayPhotoStatus, servePosDayPhoto, type PosFotoResult } from "@/server/asilpos/gun-fotografi";
import { posKeysConfigured, posRequestCaller } from "@/server/asilpos/ingest";
import { getDb } from "@/server/db";
import { tasiniyorYaniti } from "@/server/db/tasiniyor";

const NO_STORE = { "Cache-Control": "no-store" };

/** Yanıttan sonraki okuma ve e-posta bu sürede biter (Vercel 60. saniyede keser) */
export const maxDuration = 60;

/**
 * Kasanın gün sonu fotoğrafı (GF1; sözleşme docs/ASILPOS.md › Kasanın gün sonu fotoğrafı, çekirdek
 * src/server/asilpos/gun-fotografi.ts). Kasa bilgisayarı gün sonu alındıktan sonra yazarkasanın gün sonu fişinin
 * fotoğrafını (`kasa-okc`) şubesinin anahtarıyla imzalayıp gönderir; fotoğraf panelin Kasa sayfasından eklenenle aynı
 * depoya, aynı rapora ve aynı okuma hattına girer. Makine ucu: oturumla açılmaz, önbelleğe alınmaz; şube imzanın tuttuğu
 * anahtardan bulunur (pos/gun gibi), sorgudaki ya da gövdedeki `sube` yalnız denetimdir.
 *
 * POST gövdesi JSON (en çok 3 MB; `Content-Length` sınırı aşarsa gövde okunmadan 413, başlıksız gövde de okunurken
 * kesilir). Okuma (yapay zekâ) yanıttan sonra (`after`): kasa beklemez, okuma düşse de fotoğraf saklanır.
 * GET `?date=`: o günün fotoğraf durumu. Günlüğe yalnız şube, gün, durum ve kod düşer; görsel ve ad yazılmaz.
 */
export async function POST(request: NextRequest) {
  const start = Date.now();
  await connection();
  // Anahtarlar da buranın içinde okunur: veritabanı kapalıysa yanıt 500 (kasa sonra yeniden dener), "anahtar yok"
  // (503 not_configured) değil. Panel taşınırken yazma düşerse 503 tasiniyor ve Retry-After
  try {
    if (!(await posKeysConfigured())) return Response.json({ error: "not_configured" }, { status: 503, headers: NO_STORE });
    const length = Number(request.headers.get("content-length") ?? 0);
    if (!Number.isFinite(length) || length > POS_FOTO_MAX_BYTES) return tooLarge();
    const body = await readBounded(request, POS_FOTO_MAX_BYTES);
    if (body === null) return tooLarge();
    const caller = await posRequestCaller(request, body);
    const r = await servePosDayPhoto({
      ...caller,
      url: new URL(request.url),
      body,
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    });
    logLine("POST", caller.branchId, r, Buffer.byteLength(body, "utf8"));
    const day = r.after;
    if (day) {
      const deadlineAt = start + 50_000;
      after(() => afterPosDayPhoto(getDb(), day.date, day.branchId, { deadlineAt }));
    }
    return Response.json(r.body, { status: r.status, headers: { ...NO_STORE, ...r.headers } });
  } catch (e) {
    console.error("[asilpos foto] kaydedilemedi:", e instanceof Error ? e.message : e);
    return tasiniyorYaniti(e) ?? Response.json({ error: "server_error" }, { status: 500, headers: NO_STORE });
  }
}

export async function GET(request: NextRequest) {
  await connection();
  try {
    const caller = await posRequestCaller(request);
    const r = await posDayPhotoStatus({
      ...caller,
      url: new URL(request.url),
      timestamp: request.headers.get(TIMESTAMP_HEADER),
      signature: request.headers.get(SIGNATURE_HEADER),
    });
    logLine("GET", caller.branchId, r);
    return Response.json(r.body, { status: r.status, headers: { ...NO_STORE, ...r.headers } });
  } catch (e) {
    console.error("[asilpos foto] durum okunamadı:", e instanceof Error ? e.message : e);
    return tasiniyorYaniti(e) ?? Response.json({ error: "server_error" }, { status: 500, headers: NO_STORE });
  }
}

function tooLarge() {
  return Response.json({ error: "too_large", message: "Fotoğraf 2 MB'tan büyük; küçültüp yeniden gönderin" }, { status: 413, headers: NO_STORE });
}

/** Tek günlük satırı: şube (imzanın tuttuğu anahtarın), gün, durum ve kod; görsel, ad ve requestId yazılmaz */
function logLine(method: "GET" | "POST", branchId: string | null, r: PosFotoResult, bytes?: number) {
  const date = typeof r.body.date === "string" ? r.body.date.replace(/[^0-9-]/g, "") : "-";
  console.info(`[asilpos foto] ${method} anahtar=${branchId ?? "-"} gun=${date} durum=${r.status} sonuc=${r.log}${bytes !== undefined ? ` kb=${Math.round(bytes / 1024)}` : ""}`);
}

/** Gövdeyi en çok `max` bayt okur; aşarsa okumayı keser ve null döner (Content-Length yazmayan istek de) */
async function readBounded(request: Request, max: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
