"use server";

import { z } from "zod";

import { checkStandingDraft, describeStanding, standingLabel, weekdaysText, type StandingDraft } from "@/lib/assistant/kalici-izin";
import type { OpCardState } from "@/lib/assistant/ops";
import { requireAdmin } from "@/server/auth/dal";
import { forgetMemory } from "@/server/asistan-hafiza";
import { refresh } from "@/server/ekran-yenile";
import { standingCardFor } from "@/server/kalici-izin";
import { closeStanding, createStanding } from "@/server/kalici-izin-kayit";

import { logActivity } from "./log";
import { attempt, UserError, type ActionResult } from "./util";

/*
 * Ayarlar › Asistan: izinler ve hafıza (Asistan 2, AS1-8; docs/ASISTAN-ISLEMLER.md § 1.21). Asistanın araçları değildir:
 * model çağıramaz, yalnız yöneticinin dokunuşu. Kalıcı izni yalnız burada, yöneticinin açık isteğiyle verilir (varsayılan
 * olarak hiç izin yok); her yönetici her izni tek dokunuşla kapatabilir. "Kartı aç" yalnız iznin son kartını sohbete getirir
 * (salt okur; Onayla, Vazgeç ve Geri al kartın kendi düğmeleri). Hafızanın kaydını yalnız sahibi siler.
 */

const zId = z.number({ message: "Geçersiz kayıt" }).int().positive();

/** Kalıcı izin verir (izni veren bu yönetici; iş onun adına ve onun yetkisiyle çalışır) */
export async function kaliciIzinVer(raw: StandingDraft): Promise<ActionResult<{ id: number }>> {
  return attempt(async () => {
    const me = await requireAdmin();
    const checked = checkStandingDraft(raw ?? ({} as StandingDraft));
    if (!checked.ok) throw new UserError(checked.error);
    const row = await createStanding(me.id, checked.grant);
    const g = checked.grant;
    await logActivity(
      me,
      "Asistana kalıcı izin verildi",
      `#${row.id} · ${standingLabel(g.tool)} · ${describeStanding(g.tool, g.template)} · ${weekdaysText(g.weekdays)} · ${g.days} gün · en çok ${g.maxRecords} kayıt`,
      { branchId: g.branch },
    );
    refresh();
    return { id: row.id };
  });
}

/** Kalıcı izni kapatır (her yönetici, her izni; tek dokunuş) */
export async function kaliciIzniKapat(id: number): Promise<ActionResult<{ closed: boolean }>> {
  return attempt(async () => {
    const me = await requireAdmin();
    const row = await closeStanding(zId.parse(id), "Kapatıldı", me.id);
    if (row) await logActivity(me, "Asistanın kalıcı izni kapatıldı", `#${row.id} · ${standingLabel(row.tool)}`, { branchId: row.branch });
    refresh();
    return { closed: row !== null };
  });
}

/** İznin son kartı ve durumu (yalnız izni veren; hiçbir şey yazılmaz): kart sohbete düşer */
export async function kaliciIzinKartiniAc(id: number): Promise<ActionResult<{ label: string; state: OpCardState }>> {
  return attempt(async () => {
    const me = await requireAdmin();
    const r = await standingCardFor(me, zId.parse(id));
    if (!r.ok) throw new UserError(r.message);
    return { label: r.label, state: r.state };
  });
}

/** Hafızanın kaydını siler (yalnız kendi kaydı) */
export async function hafizaKaydiniSil(id: number): Promise<ActionResult<{ deleted: boolean }>> {
  return attempt(async () => {
    const me = await requireAdmin();
    const deleted = await forgetMemory(me.id, zId.parse(id));
    refresh();
    return { deleted };
  });
}
