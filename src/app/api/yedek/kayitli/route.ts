import { connection, type NextRequest } from "next/server";

import { parseAutoBackupName } from "@/lib/backup/auto";
import { sizeText } from "@/lib/backup/format";
import { yedekDurumuMetin } from "@/lib/backup/yedek-metin";
import { contentDisposition } from "@/lib/documents";
import { logActivity } from "@/server/actions/log";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { openStoredBackupHandle } from "@/server/backup/auto";
import { backupStore } from "@/server/backup/store";
import { istekDili } from "@/server/dil";

/**
 * Saklanan otomatik yedeğin indirilmesi (yalnız yönetici, docs/YEDEK.md › Otomatik günlük yedek):
 * GET /api/yedek/kayitli?t=<bağlantı>. Bağlantıyı Ayarlar › Yedek'te parola onayından sonra
 * prepareStoredBackupDownload verir (iki dakika, yalnız o kişi; dosya adı bağlantının içinde mühürlü, istekten
 * okunmaz). Deponun adresi hiçbir yere çıkmaz: dosya buradan geçer. İndirme işlem geçmişine yazılır.
 */
export const maxDuration = 60;

export const GET = kapsamliRota(async function GET(request: NextRequest) {
  await connection();
  const user = await getCurrentUser();
  // yönetici-kapsamı: kapali kapsamlı yöneticiye kapalı (sınıfsız uç)
  const kapsamKapali = kapsamKapisi(user);
  if (kapsamKapali) return kapsamKapali;
  const m = yedekDurumuMetin(await istekDili()).indirme;
  // yönetici-kapsamı: kapali yedek bütün veritabanı; kapsamKapisi önce reddeder
  if (!user || user.role !== "admin") return Response.json({ error: m.yonetici }, { status: 403 });
  const name = openStoredBackupHandle(request.nextUrl.searchParams.get("t") ?? "", user.id);
  if (!name) return Response.json({ error: m.sureDoldu }, { status: 403 });
  const store = backupStore();
  let bytes: Uint8Array | null;
  try {
    bytes = store ? await store.get(name) : null;
  } catch (e) {
    console.error("[yedek] saklanan yedek okunamadı", e);
    return Response.json({ error: m.okunamadi }, { status: 500 });
  }
  if (!bytes) return Response.json({ error: m.bulunamadi }, { status: 404 });
  await logActivity(user, "Otomatik yedek indirildi", `${parseAutoBackupName(name)?.day ?? name} · ${sizeText(bytes.byteLength, "tr")}`);
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/gzip",
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": contentDisposition("attachment", name),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
