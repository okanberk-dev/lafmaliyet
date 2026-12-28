"use server";

import { z } from "zod";

import { magazaHata } from "@/lib/perakende/hata-metin";
import { DEPO_YOK } from "@/lib/perakende/ic-depo";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { toplamaOnizle, toplamayiYaz } from "@/server/perakende/sayim-topla";

import { attempt } from "./util";

/**
 * Önceki sayımları toplama ekranının eylemleri (docs/MAGAZA-STOK.md › Önceki sayımları toplama): ince sarmalayıcı, ikisi de
 * `stok.onay`. Asıl denetim ve girdinin şeması veri katmanında (src/server/perakende/sayim-topla.ts). `yer` null: Mağaza
 */

const zSubeId = z.string({ message: magazaHata.tr.ortak.subeSecin }).min(1, { message: magazaHata.tr.ortak.subeSecin }).max(64, { message: magazaHata.tr.ortak.subeYok });
const zYer = z.number({ message: DEPO_YOK }).int({ message: DEPO_YOK }).min(1, { message: DEPO_YOK }).max(2_147_483_647, { message: DEPO_YOK }).nullable();

/** Seçilen sayımların toplamı: yalnız okur */
export async function sayimToplamasiOnizle(subeId: string, yer: number | null, girdi: unknown) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => toplamaOnizle(me, zSubeId.parse(subeId), zYer.parse(yer), girdi, getDb()));
  });
}

/** "Stoğu topla": `oz` önizlemenin özetidir, tutmazsa hiçbir şey yazılmaz */
export async function sayimlariTopla(subeId: string, yer: number | null, girdi: unknown, oz: string) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => toplamayiYaz(me, zSubeId.parse(subeId), zYer.parse(yer), girdi, oz, getDb()));
  });
}
