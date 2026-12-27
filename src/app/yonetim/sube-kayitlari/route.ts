import type { NextRequest } from "next/server";

import { BRANCH_ID_PATTERN } from "@/lib/branches";
import { todayTR } from "@/lib/reminders";
import { disaAktarmaDosyaAdi } from "@/lib/sube-disa-aktarma";
import { logActivity } from "@/server/actions/log";
import { getYonetimUser } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { getBranch } from "@/server/branches";
import { getDb } from "@/server/db";
import { istekDili } from "@/server/dil";
import { subeKayitlariAkisi } from "@/server/sube-disa-aktarma";

import { subeKayitlariMetin } from "./metin";

/** Büyük şubenin dosyası uzun sürebilir (akış: süre boyunca yazılır, bellekte toplanmaz) */
export const maxDuration = 60;

const metin = (body: string, status: number) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/**
 * Şubenin kayıtlarını indir (docs/SUBE.md › Şube işlemleri › Dışa aktarma): `GET /yonetim/sube-kayitlari?id=<şube>` →
 * `sube-<id>-<YYYY-MM-DD>.json`. Silmeden önce Şube işlemleri sayfasının ilk adımı; Silinenler'deki şube de indirilir.
 * Yalnız asıl yönetici, konsol oturumuyla (getYonetimUser; panel oturumu geçmez). Konsol adresinde (yonetim.laffogato.net)
 * `/yonetim` altı açık yoldur (src/lib/yonetim-host.ts › konsolYolu); proxy oturumsuz isteği girişe gönderir. Başka bir
 * siteden açılan istek reddedilir (tarayıcının `Sec-Fetch-Site` başlığı; biten indirme işlem geçmişine yazılır).
 * Dosya akışla yazılır (src/server/sube-disa-aktarma.ts); sırlar dosyaya girmez (src/lib/sube-disa-aktarma.ts).
 * Ret sözleri kişinin dilinde (dil oturumdan okunur: rota sarılı); dosya ve işlem geçmişi Türkçe (docs/DIL.md)
 */
export const GET = kapsamliRota(async function GET(request: NextRequest) {
  const me = await getYonetimUser();
  const m = subeKayitlariMetin(await istekDili());
  if (!me) return metin(m.yalnizAsil, 403);
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return metin(m.yalnizKonsol, 403);
  const id = request.nextUrl.searchParams.get("id") ?? "";
  if (!BRANCH_ID_PATTERN.test(id)) return metin(m.subeYok, 404);
  const db = getDb();
  const branch = await getBranch(db, id);
  if (!branch) return metin(m.subeYok, 404);
  const now = new Date();
  // İşlem geçmişine dosyanın tamamı yazılınca: yarıda kesilen indirme "indirildi" sayılmaz
  // dil-sabit: işlem geçmişi
  const kaydet = () => logActivity(me, "Şube kayıtları indirildi", `${branch.name} (${id})${branch.deletedAt ? " · Silinenler'de" : ""}`, { branchId: null });
  return new Response(subeKayitlariAkisi(db, id, now, kaydet), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${disaAktarmaDosyaAdi(id, todayTR(now))}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
