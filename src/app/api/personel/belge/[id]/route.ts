import { connection, type NextRequest } from "next/server";

import { cozHata } from "@/lib/dil/hata";
import { contentDisposition } from "@/lib/documents";
import { belgeOrtakMetin } from "@/lib/staff-docs-metin";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { istekDili } from "@/server/dil";
import { DOC_NOT_FOUND_TEXT, readStaffDocFile } from "@/server/staff-docs";
import { UserError, userErrorMetni } from "@/server/user-error";

/**
 * Personel belgesinin dosyası (yalnız yönetici; docs/PERSONEL-BELGE.md):
 * - GET /api/personel/belge/{id}          → tarayıcı içinde açılır
 * - GET /api/personel/belge/{id}?indir=1  → indirme
 * Depoya hiçbir zaman yönlendirmez. Tarayıcı saklamaz (no-store): ortak bilgisayarda yönetici çıkış yaptıktan sonra
 * personel geçmişten sağlık raporunu açamasın. Fotoğraf belge olarak açılırsa hiçbir şey çalıştırmaz (CSP sandbox); PDF
 * tarayıcının kendi görüntüleyicisinde açılır (sandbox onu da kapatırdı).
 */
export const GET = kapsamliRota(async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await connection();
  const dil = await istekDili();
  const m = belgeOrtakMetin(dil);
  const me = await getCurrentUser();
  // yönetici-kapsamı: sube kişinin şubesi belge okunurken denetlenir (readStaffDocFile); başka şubeninki bulunamadı
  const kapsamKapali = kapsamKapisi(me, "sube");
  if (kapsamKapali) return kapsamKapali;
  if (!me) return Response.json({ error: m.oturumKapanmis }, { status: 401 });
  // yönetici-kapsamı: sube müdür ve personele kapalı uç
  if (me.role !== "admin") return Response.json({ error: m.yoneticiGirisiGerekli }, { status: 403 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return Response.json({ error: cozHata(DOC_NOT_FOUND_TEXT, dil) }, { status: 404 });
  try {
    const file = await readStaffDocFile(getDb(), id, dil);
    if (!file) return Response.json({ error: cozHata(DOC_NOT_FOUND_TEXT, dil) }, { status: 404 });
    const pdf = file.contentType === "application/pdf";
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": file.contentType,
        "Content-Length": String(file.bytes.length),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        ...(pdf ? {} : { "Content-Security-Policy": "default-src 'none'; sandbox" }),
        "Content-Disposition": contentDisposition(request.nextUrl.searchParams.get("indir") ? "attachment" : "inline", file.fileName),
      },
    });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: userErrorMetni(e, dil) }, { status: 503 });
    console.error("[personel-belge] okunamadı", id, e instanceof Error ? e.message : e);
    return Response.json({ error: m.belgeAcilamadi }, { status: 500 });
  }
});
