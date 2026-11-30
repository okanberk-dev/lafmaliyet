"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { hasFeature } from "@/lib/branch-features";
import { POS_MENU_GROUP } from "@/lib/branch-settings/groups";
import { BRANCH_ID_MAX } from "@/lib/branches";
import { MENU_KAYNAKLARI, menuKaynagiMetni, menuKaynagiYazimHatasi } from "@/lib/menu/pos-menu";
import { requireAdmin } from "@/server/auth/dal";
import { writeMenuKaynagi } from "@/server/asilpos/menu";
import { logSetting, resolveBranchSetting } from "@/server/branch-settings";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";
import { lockMenu } from "@/server/site-menu/sync";

import { attempt, UserError } from "./util";

const input = z.object({ branchId: z.string().trim().min(1).max(BRANCH_ID_MAX), kaynak: z.enum(MENU_KAYNAKLARI) });

/**
 * Şube ayarları › AsilPOS › "Menünün kaynağı" (tasarım docs/planlar/kasa-menu-panelden.md §5.1; P3): yalnız yönetici,
 * `site` ↔ `karma`. `panel` bu ekrandan seçilmez (geçiş ekranı ve kasanın raporu şartı, P6); sitesi olmayan şube `karma`
 * alamaz (yalnız `panel`). Tek işlem: önce menü kilidi (kilit sırası, src/server/menu/sale-items.ts), sonra kip ve
 * şubenin menü işareti (writeMenuKaynagi), İşlem geçmişi şubesiyle. Kip aynıysa hiçbir şey yazılmaz. Kasa yeni kipi
 * bağlantı sorusundan ya da menü ucundan öğrenir, güncel sürümdeyse gün kapalıyken uygular
 */
export async function setMenuKaynagi(raw: z.input<typeof input>) {
  return attempt(async () => {
    const me = await requireAdmin();
    const d = input.parse(raw);
    const branch = (await listBranches()).find((b) => b.id === d.branchId);
    if (!branch || branch.kind !== "fiziksel") throw new UserError("Şube bulunamadı; sayfayı yenileyin");
    const site = hasFeature(branch, "site");
    const refused = menuKaynagiYazimHatasi(d.kaynak, site);
    if (refused) throw new UserError(refused);
    const r = await getDb().transaction(async (tx) => {
      await lockMenu(tx);
      // Kip yalnız bu eylemden yazılır ve o da menü kilidi altında: okunan eski değer yazıma dek değişmez
      const before = (await resolveBranchSetting(POS_MENU_GROUP, branch.id, tx)).value.kaynak;
      const w = await writeMenuKaynagi(tx, branch.id, d.kaynak, me.name);
      if (w.changed) await logSetting(tx, me, "Menünün kaynağı", `${branch.name}: ${menuKaynagiMetni(before, site)} → ${menuKaynagiMetni(d.kaynak, site)}`, branch.id);
      return w;
    });
    if (r.changed) refresh();
    return { changed: r.changed, kaynak: d.kaynak };
  });
}
