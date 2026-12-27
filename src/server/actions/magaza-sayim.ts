"use server";

import { z } from "zod";

import { BOLUM_SAYISI_EN_COK } from "@/lib/perakende/depo-bolumu";
import { magazaHata } from "@/lib/perakende/hata-metin";
import { depoHataKodu, type DepoHataKodu } from "@/lib/perakende/ic-depo-metin";
import { KAPSAMLAR } from "@/lib/perakende/stok-belgesi";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { ACIK_SAYIM_VAR, ACILIS_UYGULANMIS, ACILIS_YETKI_YOK, acikSayim, belgeAc, STOK_SUBE_KAPALI } from "@/server/perakende/stok-belgesi";
import { UserError } from "@/server/user-error";

/**
 * Mağazanın Sayım aç ekranının eylemi (KP-48a): ince sarmalayıcı, kapı `requireCan("stok.say")`, asıl denetim veri katmanında
 * (belgeAc: şube, tek açık sayım, açılış sayımının yetkisi ve koşulu). Sonuç kodla döner: ekran metni şubenin dilinde yazar
 * (src/lib/perakende/sayim-metin.ts). Açık sayım varsa onun kimliği de döner (ekran oraya gider). Sayılan yer (`depo`; iç depo,
 * yoksa Mağaza) yalnız verilmişse veri katmanına gider; depo cümlesi `depo` koduyla döner (src/lib/perakende/ic-depo-metin.ts)
 */
const zGirdi = z
  .object({
    kapsam: z.enum(KAPSAMLAR),
    kategoriler: z.array(z.string()).max(50).optional(),
    acilis: z.boolean().optional(),
    depo: z.number().int().min(1).max(2_147_483_647).nullish(),
    /** Bölüm sayımı: deponun sayılacak bölümleri (`kapsam` "bolum", kategorisiz) */
    bolumler: z.array(z.number().int().min(1).max(2_147_483_647)).min(1).max(BOLUM_SAYISI_EN_COK).optional(),
  })
  .strict();

export type SayimAcmaSonucu = { ok: true; id: number } | { ok: false; kod: string; metin: string; acikId?: number | null; depo?: DepoHataKodu };

export async function magazaSayimiAc(subeId: string, girdi: unknown): Promise<SayimAcmaSonucu> {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    const p = zGirdi.safeParse(girdi);
    if (!p.success || typeof subeId !== "string") return { ok: false, kod: "genel", metin: magazaHata.tr.belge.kapsamKisa };
    const db = getDb();
    try {
      const { kapsam, kategoriler, acilis, depo, bolumler } = p.data;
      const yer = depo != null ? { depo } : {};
      const b = await belgeAc(me, subeId, kapsam === "bolum" ? { tur: "sayim", kapsam, ...(bolumler ? { bolumler } : { kategoriler, acilis }), ...yer } : { tur: "sayim", kapsam, acilis, ...yer }, db);
      return { ok: true, id: b.id };
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      if (e.message === ACIK_SAYIM_VAR) return { ok: false, kod: "acik_sayim_var", metin: e.message, acikId: await acikSayim(me, subeId, db).catch(() => null) };
      const dk = depoHataKodu(e.message);
      if (dk) return { ok: false, kod: "depo", metin: e.message, depo: dk };
      const kod = e.message === ACILIS_YETKI_YOK ? "acilis_yetki" : e.message === ACILIS_UYGULANMIS ? "acilis_uygulanmis" : e.message === STOK_SUBE_KAPALI ? "sube_kapali" : "genel";
      return { ok: false, kod, metin: e.message };
    }
  });
}
