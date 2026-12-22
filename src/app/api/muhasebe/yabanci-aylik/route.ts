import type { NextRequest } from "next/server";

import { BRANCH_PARAM, tumuMu } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { isMonthKey, prevMonth } from "@/lib/closed-period";
import { can } from "@/lib/roles";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { gorunurSubeler, withBranchScope } from "@/server/branch-scope";
import { YabanciAylikRet, yabanciAylikDosya } from "@/server/muhasebe/yabanci-aylik";

/**
 * Yabancı şubenin aylık muhasebe dosyası (KP-50, PN11; docs/MUHASEBE-PAKETI.md › Yabancı şubenin aylık dosyası): para
 * birimi Türk lirası olmayan TEK şubenin ayı, kasanın Z'lerinden, şubenin para biriminde (.xlsx). Yalnız yönetici
 * (`muhasebe.oku`, muhasebe paketinin yetkisi). `?sube=<kimlik>` zorunlu ve tek: "Tümü", birden çok şube ve kişinin
 * göremediği şube reddedilir (TL ile başka para tek dosyada birleşmez). Türk lirası şubesi (Tuzla, Marina) 409 alır: onun
 * dosyası muhasebe paketidir (değişmez). `?ay=YYYY-MM`; verilmezse geçen ay (iş gününe göre), bozuksa 400. Hatalar düz
 * metin (muhasebe paketinin ucu gibi)
 */
export const GET = kapsamliRota(async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  // yönetici-kapsamı: sube şube kişinin görebildiği kütükten seçilir (gorunurSubeler)
  const kapsamKapali = kapsamKapisi(user, "sube");
  if (kapsamKapali) return kapsamKapali;
  if (!user || !can(user.role, "muhasebe.oku")) return Response.json({ error: "Bu işlem için yönetici girişi gerekli" }, { status: 403 });
  const params = request.nextUrl.searchParams;
  const subeler = params.getAll(BRANCH_PARAM);
  if (subeler.length !== 1 || !subeler[0] || tumuMu(subeler[0])) {
    return metin("Aylık muhasebe dosyası tek şube içindir: şubeyi seçin. Birden çok şube ya da Tümü tek dosyada birleşmez (her şubenin para birimi ayrı).", 400);
  }
  const rawMonth = params.get("ay");
  if (rawMonth !== null && !isMonthKey(rawMonth)) return metin("Ay YYYY-AA biçiminde olmalı (ör. 2026-11).", 400);
  const month = rawMonth ?? prevMonth(businessDate().slice(0, 7));
  // Şube kapsamı: kişinin görebildiği kütük (yönetici kütüğün tamamını görür; pasif şubenin geçmiş ayı da indirilir)
  const { subeler: gorunur } = await gorunurSubeler();
  const branch = gorunur.find((b) => b.id === subeler[0]);
  if (!branch) return metin("Şube bulunamadı.", 404);
  // Ekran dışı çıktıların kaydı (src/lib/cikti-para.ts): dosya şubenin para biriminde verilir ("hazir"), kapı burada açık
  const kapali = yabanciKapsamKapali("dosya:/api/muhasebe/yabanci-aylik", branch.id, gorunur);
  if (kapali) return metin(kapali, 409);
  try {
    const file = await withBranchScope(branch.id, () => yabanciAylikDosya(branch, month));
    return new Response(file.bytes as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${file.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof YabanciAylikRet) return metin(e.message, e.status);
    console.error("[muhasebe] yabancı şubenin aylık dosyası hazırlanamadı", e);
    return metin("Aylık muhasebe dosyası (.xlsx) hazırlanamadı. Sayfayı yenileyip tekrar deneyin; sorun sürerse hata kaydına bakın.", 500);
  }
});

/** Düz metin yanıt (dosya yok) */
function metin(text: string, status: number): Response {
  return new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}
