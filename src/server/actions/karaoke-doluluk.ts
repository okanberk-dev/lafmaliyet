"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { dilli, zMetin } from "@/lib/dil/hata";
import type { HistoryRun } from "@/lib/karaoke/history";
import { karaokeOrtakMetin } from "@/lib/karaoke/karaoke-ortak-metin";
import { hoursText, monthsRange } from "@/lib/karaoke/occupancy-text";
import { karaokeErrorDilli } from "@/lib/karaoke/sync-text";
import { requireAdmin } from "@/server/auth/dal";
import { karaokeBranchId } from "@/server/branches";
import { kapsamKaydiKapisi, kapsamliKisiOf } from "@/server/kapsam-kosulu";
import { importKaraokeHistory } from "@/server/karaoke/history";
import { readKaraokeHours, writeKaraokeHours } from "@/server/karaoke/occupancy";

import { logActivity } from "./log";
import { attempt, UserError, type ActionResult } from "./util";

// Karaoke doluluk haritası (yalnız yönetici; docs/KARAOKE.md › Doluluk haritası): oda saatleri ve geçmişin siteden
// alınması. Personel bu ekranı açamaz; eylemler de yöneticiyi ayrıca denetler.

const hoursSchema = z
  .object({
    open: z.number().int().min(5, zMetin(karaokeOrtakMetin, (m) => m.acilisAraligi)).max(23, zMetin(karaokeOrtakMetin, (m) => m.acilisAraligi)),
    close: z.number().int().min(6, zMetin(karaokeOrtakMetin, (m) => m.kapanisEnGec)).max(29, zMetin(karaokeOrtakMetin, (m) => m.kapanisEnGec)),
  })
  .refine((v) => v.close > v.open, zMetin(karaokeOrtakMetin, (m) => m.kapanisSonra));

/** Oda saatleri: doluluk bu saatlere göre hesaplanır (değişiklik geçmiş aylara da uygulanır) */
export async function saveKaraokeHours(input: z.input<typeof hoursSchema>): Promise<ActionResult> {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    // Şubelerle sınırlı yönetici: oda onun şubesinde olmalı
    if (kapsamliKisiOf(me)) kapsamKaydiKapisi(await karaokeBranchId(), me);
    const data = hoursSchema.parse(input);
    const before = await readKaraokeHours();
    if (before.saved && before.hours.open === data.open && before.hours.close === data.close) return null;
    await writeKaraokeHours(data, me.name);
    await logActivity(me, "Karaoke oda saatleri", `${hoursText(before.hours)} → ${hoursText(data)}`);
    refresh();
    return null;
  });
}

/** Siteden geçmiş rezervasyonlar: en çok 45 sn (sayfanın süresi 60 sn); süre yetmezse kalanı "Devam et" ile */
export async function importKaraokeHistoryNow(): Promise<ActionResult<HistoryRun>> {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    // Şubelerle sınırlı yönetici: oda onun şubesinde olmalı
    if (kapsamliKisiOf(me)) kapsamKaydiKapisi(await karaokeBranchId(), me);
    const r = await importKaraokeHistory({ deadline: Date.now() + 45_000 });
    if (r.status === "off") throw new UserError(dilli(karaokeOrtakMetin, (m) => m.laffogatoNetBaglantisiKurulmamis));
    // Hata da durumu (son deneme) değiştirir: sayfa yenilenir
    refresh();
    if (r.status === "error" && !r.read.length) throw new UserError(karaokeErrorDilli(r.error) ?? dilli(karaokeOrtakMetin, (m) => m.gecmisAlinamadi));
    if (r.read.length) {
      const what = r.reread ? "Karaoke geçmişi siteden yeniden alındı" : "Karaoke geçmişi siteden alındı"; // dil-sabit: işlem geçmişi Türkçe
      const detail = `${monthsRange(r.read, "tr")} · ${r.reservations} rezervasyon (${r.created} yeni, ${r.updated} güncellenen)${r.error ? ` · ${r.error}` : ""}`; // dil-sabit: işlem geçmişi Türkçe
      await logActivity(me, what, detail);
    }
    return r;
  });
}
