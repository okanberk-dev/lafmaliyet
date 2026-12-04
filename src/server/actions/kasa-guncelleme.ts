"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { KURULUM_ID, simdiGuncelleMetni } from "@/lib/asilpos/kasa-guncelleme";
import { logActivity } from "@/server/actions/log";
import { attempt } from "@/server/actions/util";
import { kasaUcunaGonder } from "@/server/asilpos/kasa-guncelleme";
import { requireAnaAdmin } from "@/server/auth/dal";
import { UserError } from "@/server/user-error";

/*
 * Yönetim konsolu › Lisans ve güncelleme › Kasaların güncellemesi (O1; docs/ASILPOS.md › Konsoldan kasa güncellemesi):
 * AsilPOS Merkez'in "Şimdi güncelle", "Sürümü sabitle" ve "Sabitlemeyi kaldır"ı, panelin imzalı isteğiyle
 * (src/server/asilpos/kasa-guncelleme.ts; kasa ucu api/_panel-kasa.ts). Yalnız asıl yönetici, yalnız konsol oturumuyla
 * (requireAnaAdmin). Kasa ucu lisansı, kurulumu, sürümün kanalda olduğunu ve menü kipi / göç uyumunu kendisi denetler;
 * kasa yeni sürümü yalnız gün kapalıyken kurar. Her işlem panelin işlem geçmişine ve Uzaktan › Geçmiş'e yazılır.
 */

const kurulum = z.string().regex(KURULUM_ID, "Kasa anlaşılamadı");
const ad = z.string().trim().max(80).optional();

/** "Şimdi güncelle": kasa bir sonraki bağlantısında güncellemeyi alır, gün kapalıyken kurar */
export async function kasaSimdiGuncelle(input: { kurulum: string; ad?: string }) {
  return attempt(async () => {
    const me = await requireAnaAdmin("kasaGuncelleme");
    const d = z.object({ kurulum, ad }).parse(input);
    const r = await kasaUcunaGonder("simdi-guncelle", { kurulum: d.kurulum });
    if (!r.ok) throw new UserError(r.error);
    const m = simdiGuncelleMetni(r.body);
    await logActivity(me, "Kasaya güncelleme istendi (konsol)", `${d.ad || d.kurulum} · ${m.metin}`.slice(0, 500), { branchId: null });
    refresh();
    if (!m.ok) throw new UserError(m.metin);
    return { metin: m.metin };
  });
}

/** "Sürümü sabitle": kasaya "Bu sürümde kalsın" komutu (kanalın son 10 sürümünden biri); kasa bağlanınca uygular */
export async function kasaSurumuSabitle(input: { kurulum: string; build: number; ad?: string; surum?: string }) {
  return attempt(async () => {
    const me = await requireAnaAdmin("kasaGuncelleme");
    const d = z.object({ kurulum, build: z.number().int().positive(), ad, surum: z.string().trim().max(40).optional() }).parse(input);
    const r = await kasaUcunaGonder("sabitle", { kurulum: d.kurulum, build: d.build });
    if (!r.ok) throw new UserError(r.error);
    const metin = `Sabitleme kasaya gönderildi${d.surum ? ` (${d.surum})` : ""}: kasa bir sonraki bağlantısında uygular; o sürümde değilse gün kapalıyken o sürümü kurar.`;
    await logActivity(me, "Kasanın sürümü sabitlendi (konsol)", `${d.ad || d.kurulum} · ${d.surum ?? `derleme ${d.build}`}`, { branchId: null });
    refresh();
    return { metin };
  });
}

/** "Sabitlemeyi kaldır": kasa olağan güncellemeye döner. `at`: ekranın gördüğü sabitleme (arada yenisi konduysa reddedilir) */
export async function kasaSabitlemeyiKaldir(input: { kurulum: string; at: number; ad?: string }) {
  return attempt(async () => {
    const me = await requireAnaAdmin("kasaGuncelleme");
    const d = z.object({ kurulum, at: z.number().int().nonnegative(), ad }).parse(input);
    const r = await kasaUcunaGonder("sabit-kaldir", { kurulum: d.kurulum, at: d.at });
    if (!r.ok) throw new UserError(r.error);
    await logActivity(me, "Kasanın sürüm sabitlemesi kaldırıldı (konsol)", d.ad || d.kurulum, { branchId: null });
    refresh();
    return { metin: "Sabitleme kaldırıldı: kasa olağan güncellemeye döner." };
  });
}
