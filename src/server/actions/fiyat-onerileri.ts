"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { dilli } from "@/lib/dil/hata";
import { onayMetin } from "@/lib/onaylar-metin";
import { requireAdmin } from "@/server/auth/dal";
import { getDb } from "@/server/db";
import { fiyatOnerisiOkundu } from "@/server/fiyat-onerileri";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

/*
 * Onaylar › Fiyat önerileri (docs/ASISTAN-SES.md › Fiyat önerisi): asistanın yazdığı öneriyi yönetici "okundu" yapar.
 * Fiyata DOKUNMAZ: fiyat ürünün sayfasında mevcut akışla değişir (kart oraya bağlantı verir). Yalnız yönetici.
 */

const okunduSchema = z.object({ id: z.number().int().positive(), surum: z.number().int().positive() });

export async function markFiyatOnerisiOkundu(input: z.input<typeof okunduSchema>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const { id, surum } = okunduSchema.parse(input);
    const ok = await fiyatOnerisiOkundu(getDb(), { id, surum, userId: me.id, userName: me.name }, new Date());
    if (!ok) throw new UserError(dilli(onayMetin, (m) => m.buOneriDegistiYa));
    await logActivity(me, "Fiyat önerisi okundu", `#${id}`);
    refresh();
    return null;
  });
}
