"use server";

import { z } from "zod";

import { KAPSAMLAR } from "@/lib/perakende/stok-belgesi";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { ACIK_SAYIM_VAR, ACILIS_UYGULANMIS, ACILIS_YETKI_YOK, acikSayim, belgeAc, STOK_SUBE_KAPALI } from "@/server/perakende/stok-belgesi";
import { UserError } from "@/server/user-error";

/**
 * Mağazanın Sayım aç ekranının eylemi (KP-48a): ince sarmalayıcı, kapı `requireCan("stok.say")`, asıl denetim veri katmanında
 * (belgeAc: şube, tek açık sayım, açılış sayımının yetkisi ve koşulu). Sonuç kodla döner: ekran metni şubenin dilinde yazar
 * (src/lib/perakende/sayim-metin.ts). Açık sayım varsa onun kimliği de döner (ekran oraya gider)
 */
const zGirdi = z
  .object({
    kapsam: z.enum(KAPSAMLAR),
    kategoriler: z.array(z.string()).max(50).optional(),
    acilis: z.boolean().optional(),
  })
  .strict();

export type SayimAcmaSonucu = { ok: true; id: number } | { ok: false; kod: string; metin: string; acikId?: number | null };

export async function magazaSayimiAc(subeId: string, girdi: unknown): Promise<SayimAcmaSonucu> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    const p = zGirdi.safeParse(girdi);
    if (!p.success || typeof subeId !== "string") return { ok: false, kod: "genel", metin: "Sayımın kapsamını seçin" };
    const db = getDb();
    try {
      const { kapsam, kategoriler, acilis } = p.data;
      const b = await belgeAc(me, subeId, kapsam === "bolum" ? { tur: "sayim", kapsam, kategoriler, acilis } : { tur: "sayim", kapsam, acilis }, db);
      return { ok: true, id: b.id };
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      if (e.message === ACIK_SAYIM_VAR) return { ok: false, kod: "acik_sayim_var", metin: e.message, acikId: await acikSayim(me, subeId, db).catch(() => null) };
      const kod = e.message === ACILIS_YETKI_YOK ? "acilis_yetki" : e.message === ACILIS_UYGULANMIS ? "acilis_uygulanmis" : e.message === STOK_SUBE_KAPALI ? "sube_kapali" : "genel";
      return { ok: false, kod, metin: e.message };
    }
  });
}
