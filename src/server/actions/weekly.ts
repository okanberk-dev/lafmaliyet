"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { anaParaSubesi, tillBranches } from "@/lib/branches";
import { dilli, ikiDilde } from "@/lib/dil/hata";
import { epostaMarkasi } from "@/lib/eposta-marka";
import { odemelerHata } from "@/lib/odemeler-hata-metin";
import { epostaNedeni } from "@/lib/staff-errors";
import { haftalikDurumMetin } from "@/lib/weekly/durum-metin";
import { weeklyPreviewNote } from "@/lib/notify-recipients";
import { KAPSAM_METINLERI, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requireAdmin } from "@/server/auth/dal";
import { iletiDiliOf, istekDili } from "@/server/dil";
import { selectedBranchRow } from "@/server/branch-scope";
import { renderWeekly } from "@/server/notify/weekly-template";
import { isEmailConfigured } from "@/server/notify/resend";
import { buildForeignWeekly, buildWeekly } from "@/server/weekly/collect";
import { saveWeeklySettings, sendWeeklySampleTo, WEEKLY_ALL_FAILED_TEXT } from "@/server/weekly/send";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

/*
 * Haftalık özetin ayarı, önizlemesi ve örneği (Ödemeler & hatırlatıcılar › E-posta bildirimleri › Haftalık özet;
 * docs/HAFTALIK-OZET.md). Yalnız yönetici; saat requireAdmin()'den sonra okunur. Ayar bütün şubelerindir (yabancı şubelerin
 * özetini de açıp kapar): şubelerle sınırlı yöneticiye kapalı; önizleme ve örnek işletme geneli onunsa, yabancı şubesinin
 * önizlemesi o şube onunsa.
 */

/** Açık / kapalı (yalnız haftalık özet; hatırlatma e-postalarının anahtarı ayrı) */
export async function saveWeeklyEnabled(enabled: boolean) {
  return attempt(async () => {
    const me = await requireAdmin();
    const on = z.boolean().parse(enabled);
    await saveWeeklySettings({ enabled: on, by: me.name, at: new Date().toISOString() });
    await logActivity(me, "Haftalık özet", on ? "açık" : "kapalı");
    refresh();
    return null;
  });
}

/**
 * Önizleme: pazartesi gidecek e-posta bugünkü verilerle; gönderilmez, hiçbir şey yazılmaz. Haftalık özetin şube grubu
 * yok (firmaya gider, bütün şubeler; buildWeekly "Tümü"yle okur): şube seçiliyken önizleme bunu not olarak söyler (şube
 * ayrımı parça 6). Başka para birimli kasa seçiliyken o şubenin ayrı özeti (PN09; buildForeignWeekly, şubenin parasıyla);
 * kasası olmayan yabancı şubenin özeti yok
 */
export async function previewWeekly() {
  return attempt(async () => {
    const me = await requireAdmin("sube");
    // Önizleme gidecek e-postanın dilinde: bakan yöneticinin iletilerinin dili
    const [branch, dil, epostaDili] = await Promise.all([selectedBranchRow(), istekDili(), iletiDiliOf(me.id)]);
    if (branch && !anaParaSubesi(branch)) {
      if (!tillBranches([branch]).length) throw new UserError(dilli(odemelerHata, (m) => m.haftalikOzetYok(branch.name)));
      const { summary, allFailed, ozetDilde } = await buildForeignWeekly(new Date(), branch, { budgetMs: 6_000 });
      if (allFailed) throw new UserError(WEEKLY_ALL_FAILED_TEXT);
      const { subject, html } = renderWeekly(await ozetDilde(epostaDili), { today: summary.week.day, sube: branch.name, marka: epostaMarkasi(branch), dil: epostaDili });
      return { subject, html, items: summary.items.length, failed: summary.failed.map((f) => haftalikDurumMetin(dil).kaynak[f]), empty: summary.items.length === 0, note: weeklyPreviewNote(branch.name, true, dil) };
    }
    // İşletme geneli özet Türk lirası şubelerinin hepsini ve işletme genelini taşır: şubelerle sınırlı yönetici yalnız onlar onunsa
    if (!yoneticiSubeyiGorur(me, null)) throw new UserError(KAPSAM_METINLERI.tr.API);
    const { summary, allFailed, ozetDilde } = await buildWeekly(new Date(), { budgetMs: 6_000 });
    if (allFailed) throw new UserError(WEEKLY_ALL_FAILED_TEXT);
    const { subject, html } = renderWeekly(await ozetDilde(epostaDili), { today: summary.week.day, dil: epostaDili });
    return { subject, html, items: summary.items.length, failed: summary.failed.map((f) => haftalikDurumMetin(dil).kaynak[f]), empty: summary.items.length === 0, note: weeklyPreviewNote(branch?.name ?? null, false, dil) };
  });
}

/** Örneği bana gönder: yalnız tıklayan yöneticinin adresine; haftanın asıl gönderimini etkilemez */
export async function sendWeeklySample() {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    if (!isEmailConfigured()) throw new UserError(dilli(odemelerHata, (m) => m.ePostaKurulmamis));
    const r = await sendWeeklySampleTo(me, new Date());
    // Gidemeyen örneğin satırı da "Son gönderimler"de görünsün
    refresh();
    if (!r.ok) throw new UserError(ikiDilde((d) => epostaNedeni(r.error, d)));
    await logActivity(me, "Haftalık özet örneği", `${r.items} madde → ${r.to}`);
    return { to: r.to, items: r.items };
  });
}
