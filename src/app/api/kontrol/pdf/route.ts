import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";

import { BRANCH_PARAM, tumuMu, kapsamAdi } from "@/lib/branches";
import { buildMonthReport, monthPdfName } from "@/lib/checklist-month";
import { listeAyMetin } from "@/lib/checklist-month-metin";
import { checklistDay } from "@/lib/checklists";
import { isMonthKey, monthLastDay } from "@/lib/closed-period";
import { closedDaysIn, closedRowApplies } from "@/lib/closed-days";
import { subeDili } from "@/lib/dil";
import { hesapMarkasiOf } from "@/lib/eposta-marka";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { currentBranchScope, withBranchScope, adresKapsami } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { renderChecklistMonthPdf } from "@/server/checklists/month-pdf";
import { loadChecklistHistory } from "@/server/data/checklists";
import { getDb, schema as s } from "@/server/db";
import { istekDili } from "@/server/dil";

/**
 * Kontrol listelerinin aylık PDF'i (docs/KONTROL-LISTELERI.md › Aylık PDF): `?ay=YYYY-MM` (yoksa bu ay) ve `?sube=`
 * (yoksa panelde seçili şube; "hepsi" bütün şubeler). Yalnız yönetici. Ayın bugüne kadarki günleri, her gün o gün
 * beklenen listeler (o şubenin ve bütün şubelerin listeleri): madde madde yanıt, işaretleyen, saat, fotoğraf; eksik
 * günler. Dosya saklanmaz: her istekte kayıtlardan yeniden çizilir.
 */
export const GET = kapsamliRota(async function GET(request: NextRequest) {
  const dil = await istekDili();
  const m = listeAyMetin(dil);
  const user = await getCurrentUser();
  // yönetici-kapsamı: sube `?sube=` kişinin şubelerinden biri ya da kümesi (adresKapsami)
  const kapsamKapali = kapsamKapisi(user, "sube");
  if (kapsamKapali) return kapsamKapali;
  // yönetici-kapsamı: sube rol kapısı; kapsam yukarıda ve adresKapsami'nda
  if (!user || user.role !== "admin") return Response.json({ error: m.buIslemIcinYonetici }, { status: 403 });
  const params = request.nextUrl.searchParams;
  const now = new Date();
  const today = checklistDay(now);
  const raw = params.get("ay");
  const month = raw && isMonthKey(raw) && raw <= today.slice(0, 7) ? raw : today.slice(0, 7);
  const branches = await listBranches();
  const wanted = params.get(BRANCH_PARAM);
  const scope = wanted ? await adresKapsami(wanted, branches) : await currentBranchScope();
  const branchName = kapsamAdi(scope, branches);
  // Belge şubenin dilinde (ret iletileri isteyenin dilinde); bütün şubeler Türkçe
  const belgeDili = subeDili(branches.find((b) => b.id === scope)?.locale);
  const from = `${month}-01`;
  const last = monthLastDay(month);
  const to = last < today ? last : today;
  try {
    const [days, closedRows] = await Promise.all([
      withBranchScope(scope, () => loadChecklistHistory(from, to, "admin", now, belgeDili)),
      getDb()
        .select({ kind: s.specialDays.kind, dateFrom: s.specialDays.dateFrom, dateTo: s.specialDays.dateTo, branchId: s.specialDays.branchId })
        .from(s.specialDays)
        .where(eq(s.specialDays.kind, "kapali")),
    ]);
    // Kapalı gün şubenin (docs/SUBE.md › Kapalı gün): bütün şubelerde yalnız işletme geneli kapalı günler
    const closedDays = closedDaysIn(
      // yönetici-kapsamı: genel bütün şubelerin kapalı günü okunur
      closedRows.filter((r) => (tumuMu(scope) ? r.branchId == null : closedRowApplies(r, scope))),
      from,
      to,
    );
    const report = buildMonthReport({ month, branch: branchName, days, closedDays }, belgeDili);
    const bytes = await renderChecklistMonthPdf(report, now, hesapMarkasiOf(branches, user), belgeDili);
    return new Response(bytes as Uint8Array<ArrayBuffer>, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${monthPdfName(month, tumuMu(scope) ? null : scope, belgeDili)}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    console.error("[kontrol] aylık PDF", e);
    return Response.json({ error: m.pdfHazirlanamadiBirazSonra }, { status: 500 });
  }
});
