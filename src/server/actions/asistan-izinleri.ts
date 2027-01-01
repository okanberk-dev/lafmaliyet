"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { isAnaAdmin, yalnizAsilYonetici } from "@/lib/asil-yonetici";
import { checkStandingDraft, describeStanding, standingLabel, type StandingDraft } from "@/lib/assistant/kalici-izin";
import { izinMetin } from "@/lib/assistant/kalici-izin-metin";
import type { OpCardState } from "@/lib/assistant/ops";
import { weekdaysText } from "@/lib/checklists";
import { dilli } from "@/lib/dil/hata";
import { izinDuragi } from "@/server/asistan-acik";
import { requireAdmin, type CurrentUser } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";
import { istekDili } from "@/server/dil";
import { refresh } from "@/server/ekran-yenile";
import { standingCardFor } from "@/server/kalici-izin";
import { closeStanding, createStanding } from "@/server/kalici-izin-kayit";

import { logActivity } from "./log";
import { attempt, UserError, type ActionResult } from "./util";

/*
 * Ayarlar › Asistan › Kalıcı izinler (docs/ASISTAN-ISLEMLER.md § 1.24). Asistanın araçları değildir: model çağıramaz, izni
 * veremez, genişletemez; yalnız asıl yöneticinin dokunuşu. "Kartı aç" yalnız iznin son kartını sohbete getirir (salt okur;
 * Onayla, Vazgeç ve Geri al kartın kendi düğmeleri).
 */

const zId = z.number().int().positive();

/** Kapı: yönetici (şubelerle sınırlı yöneticiye sınıfsız kapı kapalı), hesabı bugünkü satırdan etkin ve asıl yönetici */
async function asilKapisi(): Promise<CurrentUser & { sessionVersion: number }> {
  const me = await requireAdmin();
  const [u] = await getDb().select({ role: s.users.role, email: s.users.email, active: s.users.active, sessionVersion: s.users.sessionVersion }).from(s.users).where(eq(s.users.id, me.id)).limit(1);
  if (!u?.active || !isAnaAdmin(u)) throw new UserError(yalnizAsilYonetici("asistanIzni"));
  return { ...me, sessionVersion: u.sessionVersion };
}

/** Kalıcı izin verir: iş, izni verenin adına ve onun yetkisiyle çalışır */
export async function kaliciIzinVer(raw: StandingDraft): Promise<ActionResult<{ id: number }>> {
  return attempt(async () => {
    const me = await asilKapisi();
    const durak = await izinDuragi();
    if (durak) throw new UserError(dilli(izinMetin, (m) => (durak === "deneme" ? m.ret.denemede : m.ret.asistanKapali)));
    const checked = checkStandingDraft(raw ?? ({} as StandingDraft));
    if (!checked.ok) throw new UserError(checked.error);
    const g = checked.grant;
    const row = await createStanding(me, g);
    // Kayıt Türkçe yazılır (işlem geçmişinin kuralı)
    await logActivity(me, "Asistana kalıcı izin verildi", `#${row.id} · ${describeStanding(row.tool, row.template)} · ${weekdaysText(g.weekdays)} · ${g.days} gün · en çok ${g.maxRecords} kayıt`, { branchId: g.branch });
    refresh();
    return { id: row.id };
  });
}

/** Kalıcı izni kapatır; `closed` false ise izin zaten kapalıydı */
export async function kaliciIzniKapat(id: number): Promise<ActionResult<{ closed: boolean }>> {
  return attempt(async () => {
    const me = await asilKapisi();
    const row = await closeStanding(zId.parse(id), "kullanici", me.id);
    if (row) await logActivity(me, "Asistanın kalıcı izni kapatıldı", `#${row.id} · ${standingLabel(row.tool)}`, { branchId: row.branch });
    refresh();
    return { closed: row !== null };
  });
}

/** İznin son kartı ve bugünkü durumu (yalnız izni veren; hiçbir şey yazılmaz) */
export async function kaliciIzinKartiniAc(id: number): Promise<ActionResult<{ label: string; state: OpCardState }>> {
  return attempt(async () => {
    const me = await asilKapisi();
    const r = await standingCardFor(me, zId.parse(id), new Date(), await istekDili());
    if (!r.ok) throw new UserError(r.error);
    return { label: r.label, state: r.state };
  });
}
