"use server";


import { pdfHref, type SaveWeekInput } from "@/lib/vardiya";
import type { DraftResult, DraftWeekInput } from "@/lib/vardiya-taslak";
import { requireCan } from "@/server/auth/dal";
import { staffBranchRefusal } from "@/server/branch-scope";
import { getDb } from "@/server/db";
import { istekDili } from "@/server/dil";
import { refresh } from "@/server/ekran-yenile";
import { draftShiftWeek } from "@/server/vardiya/draft";
import { notifyShiftChanges } from "@/server/vardiya/notify";
import { saveShiftWeek, shiftLogDetail } from "@/server/vardiya/store";

import { logActivity } from "./log";
import { attempt, UserError, type ActionResult } from "./util";

// Vardiya planı (docs/VARDIYA.md): haftayı yalnız yönetici kaydeder; personel planı görür ve PDF'ini alır. Kurallar
// src/lib/vardiya.ts'te (hücrenin okunuşu ekranla aynı), yazım src/server/vardiya/store.ts'te.

/** Kaydın sonucu: kaç hücre yazıldı ve silindi, planın özeti ve güncel PDF'in adresi */
export interface SaveShiftWeekResult {
  written: number;
  removed: number;
  summary: string;
  pdf: string;
  /** Kaydedilen kişilerin kayıttan sonraki yedi hücresi (aynı işlemden; asistanın Geri al'ı ve doğrulaması) */
  after: { ref: string; cells: string[] }[];
}

/**
 * Haftanın planını kaydeder: ızgaradaki her satır, hücreler ekrandaki metniyle gelir. Değişen hücre yazılır, boşaltılan
 * silinir; değişiklik yoksa hiçbir şey yazılmaz. PDF kaydedilen plandan çizildiği için kayıttan sonra kendiliğinden
 * günceldir. İşlem geçmişine şube, hafta ve özet düşer.
 */
export async function saveShiftWeekAction(input: SaveWeekInput): Promise<ActionResult<SaveShiftWeekResult>> {
  return attempt(async () => {
    // Yönetici ve müdür (yalnız şubesinin planı; kilit oturumdan: staffBranchRefusal)
    const me = await requireCan("vardiya.yaz", "sube");
    const other = await staffBranchRefusal(me, typeof input?.branchId === "string" ? input.branchId : "?");
    if (other) throw new UserError(other);
    const r = await saveShiftWeek(getDb(), me, input);
    if (r.written || r.removed) {
      await logActivity(me, "Vardiya planı kaydedildi", shiftLogDetail(r));
      // Vardiyası değişen kişilere bildirim (yanıttan sonra; kaydı yapan kendine almaz; docs/VARDIYA.md › Bildirimler)
      notifyShiftChanges(r.changes.filter((c) => c.userId !== me.id), r.branch);
      refresh();
    }
    return { written: r.written, removed: r.removed, summary: r.summaryDilli[await istekDili()], pdf: pdfHref(r.branch.id, r.monday), after: r.after };
  });
}

/**
 * Yazarak doldurma: yöneticinin metni vardiya atamalarına çevrilir ve ızgaraya **taslak** olarak döner. Hiçbir şey
 * kaydedilmez (plan yalnız saveShiftWeekAction ile yazılır); bu yüzden işlem geçmişine de düşmez. Servisin hataları
 * yöneticinin okuyacağı cümleyle döner (src/server/ai/run.ts aiErrorText).
 */
export async function draftShiftWeekAction(input: DraftWeekInput): Promise<ActionResult<DraftResult>> {
  return attempt(async () => {
    const me = await requireCan("vardiya.yaz", "sube");
    const other = await staffBranchRefusal(me, typeof input?.branchId === "string" ? input.branchId : "?");
    if (other) throw new UserError(other);
    return draftShiftWeek(getDb(), me, input);
  });
}
