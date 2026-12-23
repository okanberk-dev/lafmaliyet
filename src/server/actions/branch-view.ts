"use server";

import { eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";

import { BRANCH_VIEW_LOCKED, bulkViewPatch, parseBranchView, VIEW_AREA_KEYS, VIEW_MODES, viewAreasFor } from "@/lib/branch-view";
import { dilli, zMetin } from "@/lib/dil/hata";
import { can } from "@/lib/roles";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { requireUser } from "@/server/auth/dal";
import { getDb, schema as s } from "@/server/db";

import { canliEylemMetin } from "./canli-hata-metin";
import { attempt, UserError } from "./util";

const input = z.union([
  z.object({ area: z.enum(VIEW_AREA_KEYS, { message: zMetin(canliEylemMetin, (m) => m.gorunum.ekran) }), mode: z.enum(VIEW_MODES, { message: zMetin(canliEylemMetin, (m) => m.gorunum.gorunum) }) }).strict(),
  z.object({ all: z.enum(["sube", "firma", "varsayilan"], { message: zMetin(canliEylemMetin, (m) => m.gorunum.secim) }) }).strict(),
]);

/**
 * Şube görünümü tercihini yazar (Hesabım › Şube görünümü ve ekranın çipi; docs/SUBE.md › Şube ayrımı). Yalnız kişinin
 * kendi satırı (`users.branch_view`): tek alan `{ area, mode }` ya da toplu `{ all }` ("Hepsi yalnız şube", "Hepsi firma
 * geneli", "Varsayılanlara dön"). Bütün şubeleri görmeyen hesap (müdür, personel) reddedilir: onda her ekran zaten
 * yalnız kendi şubesi. Oturum sürümü
 * değişmez; sayfa yeniden çizilir (`refresh`)
 */
export async function saveBranchView(raw: unknown) {
  return attempt(async () => {
    const me = await requireUser("kendi");
    // yönetici-kapsamı: kendi kişinin kendi tercihi; tek şubeli sınırlı yönetici kilitlidir (her ekran zaten kendi şubesi)
    if (!can(me.role, "sube.tumu") || (kapsamliMi(me) && me.subeKapsami!.length < 2)) throw new UserError(BRANCH_VIEW_LOCKED);
    const data = input.parse(raw);
    const db = getDb();
    let next: unknown;
    if ("area" in data) {
      if (!viewAreasFor(me.role).includes(data.area)) throw new UserError(dilli(canliEylemMetin, (m) => m.gorunum.hesaptaYok));
      const [row] = await db
        .update(s.users)
        .set({ branchView: sql`${s.users.branchView} || jsonb_build_object(${data.area}::text, ${data.mode}::text)` })
        .where(eq(s.users.id, me.id))
        .returning({ v: s.users.branchView });
      next = row?.v;
    } else {
      const patch = bulkViewPatch(data.all, me.role);
      const [row] = await db
        .update(s.users)
        .set({ branchView: patch ? sql`${s.users.branchView} || ${JSON.stringify(patch)}::jsonb` : sql`'{}'::jsonb` })
        .where(eq(s.users.id, me.id))
        .returning({ v: s.users.branchView });
      next = row?.v;
    }
    refresh();
    return { prefs: parseBranchView(next) };
  });
}
