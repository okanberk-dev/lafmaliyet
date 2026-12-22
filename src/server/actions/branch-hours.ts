"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { hasFeature } from "@/lib/branch-features";
import { BRANCH_ID_MAX } from "@/lib/branches";
import { HOUR_DAY_LABEL, HOUR_DAYS, HOUR_TIME, weeklyHoursError, type BranchHours, type WeeklyHours } from "@/lib/site-hours";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { kapsamKaydiKapisi } from "@/server/kapsam-kosulu";
import { writeSiteHours } from "@/server/site-hours";

import { logActivity } from "./log";
import { attempt, UserError, type ActionResult } from "./util";

/*
 * Şube sayfası › Açılış saatleri (docs/SUBE.md › Açılış saatleri): yalnız yönetici, yalnız siteye bağlı şubede. Saat
 * siteye yazılır (tek kaynak site; panelde kopya yok); işlem geçmişine "Açılış saatleri" satırı.
 */

const zTime = z.string().regex(HOUR_TIME, "Saat SS:DD olmalı");
const zDay = z.object({ open: zTime, close: zTime, closed: z.boolean() }).strict();
const input = z
  .object({
    branchId: z.string().min(1).max(BRANCH_ID_MAX),
    weeklyHours: z.object(Object.fromEntries(HOUR_DAYS.map((d) => [d, zDay])) as Record<(typeof HOUR_DAYS)[number], typeof zDay>).strict().nullable(),
  })
  .strict();

const summary = (w: WeeklyHours | null) =>
  w ? HOUR_DAYS.map((d) => `${HOUR_DAY_LABEL[d].slice(0, 3)} ${w[d].closed ? "kapalı" : `${w[d].open}-${w[d].close}`}`).join(", ") : "sitenin varsayılanı";

export async function saveBranchHours(raw: z.input<typeof input>): Promise<ActionResult<{ changed: boolean; hours: BranchHours | null }>> {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    const d = input.parse(raw);
    kapsamKaydiKapisi(d.branchId, me);
    const branch = (await listBranches()).find((b) => b.id === d.branchId);
    if (!branch) throw new UserError("Şube bulunamadı.");
    if (!hasFeature(branch, "site")) throw new UserError(`${branch.name} siteye bağlı değil: açılış saatleri sitede gösterilmiyor.`);
    if (d.weeklyHours) {
      const bad = weeklyHoursError(d.weeklyHours);
      if (bad) throw new UserError(bad.message);
    }
    const r = await writeSiteHours(branch.id, d.weeklyHours, me.name);
    if (!r.ok) throw new UserError(r.error);
    if (r.changed) {
      await logActivity(me, "Açılış saatleri", `${branch.name}: ${summary(d.weeklyHours)}`, { branchId: branch.id });
      refresh();
    }
    return { changed: r.changed, hours: r.hours };
  });
}
