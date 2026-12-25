import type { NextRequest } from "next/server";

import { subeDili } from "@/lib/dil";
import { hesapMarkasiOf } from "@/lib/eposta-marka";
import { todayTR } from "@/lib/reminders";
import { pdfFileName, weekParam } from "@/lib/vardiya";
import { can } from "@/lib/roles";
import { vardiyaOrtakMetin } from "@/lib/vardiya-ortak-metin";
import { getCurrentUser, kapsamKapisi } from "@/server/auth/dal";
import { kapsamliRota } from "@/server/auth/istek-tutucusu";
import { currentPhysicalBranch, gorunurSubeler } from "@/server/branch-scope";
import { getDb } from "@/server/db";
import { istekDili } from "@/server/dil";
import { renderShiftPdf } from "@/server/vardiya/pdf";
import { loadShiftPresets } from "@/server/vardiya/presets";
import { loadShiftWeek, shiftBranches } from "@/server/vardiya/store";

/**
 * Vardiya planının PDF'i (docs/VARDIYA.md › PDF): `?hafta=YYYY-AA-GG` (haftanın herhangi bir günü; yoksa bu hafta) ve
 * `?sube=` (yoksa panelde seçili şube; "Tümü"de Tuzla). Giriş yapmış herkes görebildiği şubenin (`gorunurSubeler`)
 * planını alır: yönetici her şubenin, şubesiz personel kafelerin, şubesine kilitli personel yalnız kendi
 * şubesinin. Dosya saklanmaz: her istekte kaydedilen plandan yeniden çizilir, plan değişince PDF de değişir. Tutar ya da maliyet taşımaz.
 */
export const GET = kapsamliRota(async function GET(request: NextRequest) {
  // Ret iletisi isteyenin dilinde; belgenin dili ise şubenindir
  const soz = vardiyaOrtakMetin(await istekDili());
  const user = await getCurrentUser();
  // yönetici-kapsamı: sube şube kişinin görebildiği kütükten aranır (gorunurSubeler), öbür şube "bulunamadı"
  const kapsamKapali = kapsamKapisi(user, "sube");
  if (kapsamKapali) return kapsamKapali;
  if (!user) return Response.json({ error: soz.girisGerekli }, { status: 401 });
  // Vardiya planı sahadakilerin (yönetici, müdür, personel; docs/ROLLER.md)
  if (!can(user.role, "kayit.yaz")) return Response.json({ error: soz.goremezsiniz }, { status: 403 });
  const params = request.nextUrl.searchParams;
  const { subeler, kilit: lock } = await gorunurSubeler();
  const wanted = params.get("sube");
  if (lock && wanted && wanted !== lock) return Response.json({ error: soz.subeGoremezsiniz }, { status: 403 });
  const id = lock ?? wanted ?? (await currentPhysicalBranch()).id;
  const branch = shiftBranches(subeler).find((b) => b.id === id);
  if (!branch) return Response.json({ error: soz.subeBulunamadi }, { status: 404 });
  const monday = weekParam(params.get("hafta"), todayTR());
  try {
    const db = getDb();
    const [week, presets] = await Promise.all([loadShiftWeek(db, branch, monday, { roster: false }), loadShiftPresets(branch.id, db)]);
    const dil = subeDili(branch.locale);
    const bytes = await renderShiftPdf({ presets, branchName: branch.name, monday, rows: week.rows, updated: week.updated, generatedAt: new Date(), marka: hesapMarkasiOf(subeler, user), dil });
    return new Response(bytes as Uint8Array<ArrayBuffer>, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${pdfFileName(branch.id, monday, dil)}"`,
        // Kişiye özel ve her istekte güncel: ara bellek tutmaz
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    console.error("[vardiya] PDF", e);
    return Response.json({ error: soz.pdfHazirlanamadi }, { status: 500 });
  }
});
