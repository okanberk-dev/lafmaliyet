"use server";

import { z } from "zod";

import { magazaHata } from "@/lib/perakende/hata-metin";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { depoArsivle, depoGeriAl, depoKaydet, depolariListele } from "@/server/perakende/ic-depo";

import { attempt } from "./util";

/**
 * Mağazanın iç depolarının sunucu eylemleri (docs/MAGAZA-STOK.md › İç depolar ve depo transferi): ince sarmalayıcı. Kapı burada
 * `requireCan("stok.onay", "sube")` (yönetici, müdür; src/lib/roles.ts), asıl kural veri katmanında (src/server/perakende/ic-depo.ts):
 * şube kapsamı, İç depolar özelliği, ad ve kod tekilliği, 50 sınırı, arşiv kuralı. Hata cümlesi veri katmanının Türkçe cümlesidir;
 * ekran onu koda çevirip şubenin dilinde yazar (src/lib/perakende/ic-depo-metin.ts › depoHataKodu). Depo transferi belge
 * eylemlerini kullanır (src/server/actions/stok-belgesi.ts)
 */

const zSubeId = z.string({ message: magazaHata.tr.ortak.subeSecin }).min(1, { message: magazaHata.tr.ortak.subeSecin }).max(64, { message: magazaHata.tr.ortak.subeYok });

/** Şubenin bütün depoları (arşivdekiler dahil) ve kasanın son özetinden ürün ve adet sayısı */
export async function magazaDepolariListele(subeId: string) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => depolariListele(me, zSubeId.parse(subeId), getDb()));
  });
}

/** Yeni depo (`id` yok) ya da adını, kodunu, notunu güncelle */
export async function magazaDepoKaydet(subeId: string, girdi: unknown) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => depoKaydet(me, zSubeId.parse(subeId), girdi, getDb()));
  });
}

/** Depoyu arşivle (içinde stok ya da açık belgesi yokken) */
export async function magazaDepoArsivle(subeId: string, id: number) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => depoArsivle(me, zSubeId.parse(subeId), id, getDb()));
  });
}

/** Arşivdeki depoyu geri getir */
export async function magazaDepoGeriAl(subeId: string, id: number) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.onay", "sube");
    return attempt(() => depoGeriAl(me, zSubeId.parse(subeId), id, getDb()));
  });
}
