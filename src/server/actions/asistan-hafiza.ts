"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { clearMemory, forgetMemory } from "@/server/asistan-hafiza";
import { requireAdmin } from "@/server/auth/dal";

import { attempt } from "./util";

/*
 * Ayarlar › Asistan'daki hafıza listesinin düğmeleri (docs/ASISTAN-ISLEMLER.md § 1.21). Asistanın araçları değildir: model
 * silemez, yalnız kişinin dokunuşu. Kişi oturumdan okunur, istemci kimlik göndermez; başkasının kaydında hiçbir satır
 * silinmez. Asistan şubelerle sınırlı yöneticide kapalıdır: kapı sınıfsız, eylemler ona da kapanır. İşlem geçmişine yazılmaz
 * (kişisel tercih, işletme kaydı değil).
 */

/** Tek kaydı siler; `deleted` 0 ise kayıt kişinin değil ya da zaten yok */
export async function hafizaKaydiniSil(id: number) {
  return attempt(async () => {
    const me = await requireAdmin();
    const deleted = await forgetMemory(me.id, z.number().int().positive().parse(id));
    refresh();
    return { deleted };
  });
}

/** Kişinin bütün hafızasını siler */
export async function hafizayiTemizle() {
  return attempt(async () => {
    const me = await requireAdmin();
    const deleted = await clearMemory(me.id);
    refresh();
    return { deleted };
  });
}
