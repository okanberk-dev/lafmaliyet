"use server";

import { z } from "zod";

import { magazaHata } from "@/lib/perakende/hata-metin";
import { requireCan } from "@/server/auth/dal";
import { tutucuyla } from "@/server/auth/istek-tutucusu";
import { getDb } from "@/server/db";
import { barkodDuzeltmesiniGeriAl, barkodDuzeltmesiniOnizle, barkoduDuzelt, duzeltmeUrunleri } from "@/server/perakende/barkod-duzeltme";

import { attempt, kesinSonuc } from "./util";

/**
 * Yanlış okutulan barkodu belgede düzeltmenin sunucu eylemleri (docs/MAGAZA-STOK.md › Barkodu düzeltme): ince sarmalayıcı. Yetki
 * elle adet düzeltmesininki (`stok.say`); şube, belgenin durumu ve ürün veri katmanında denetlenir
 */

const zBelgeId = z.number({ message: magazaHata.tr.belge.sec }).int({ message: magazaHata.tr.belge.yok }).min(1, { message: magazaHata.tr.belge.yok }).max(2_147_483_647, { message: magazaHata.tr.belge.yok });

/** Doğru ürünü arama: barkod, stok kodu ya da ad (stok ve fiyat yok) */
export async function magazaDuzeltmeUrunleri(belgeId: number, arama: string) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => duzeltmeUrunleri(me, zBelgeId.parse(belgeId), arama, getDb()));
  });
}

/** Kaç adet geçer, ürünün belgedeki adedi kaçtan kaça çıkar */
export async function magazaBarkodDuzeltmesiniOnizle(belgeId: number, girdi: { kod: string; urunId: number }) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return attempt(() => barkodDuzeltmesiniOnizle(me, zBelgeId.parse(belgeId), girdi, getDb()));
  });
}

/** Kodun belgedeki bütün okutmalarını ürüne geçirir. Yanıtı kaybolan istek aynı `id` ile yeniden gönderilir, iki kez işlemez */
export async function magazaBarkoduDuzelt(belgeId: number, girdi: { id: string; kod: string; urunId: number; okutma: number; adet: number }) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return kesinSonuc(() => barkoduDuzelt(me, zBelgeId.parse(belgeId), girdi, getDb()));
  });
}

/** Düzeltmeyi geri alır: okutmaları yeniden bilinmeyen barkod olur */
export async function magazaBarkodDuzeltmesiniGeriAl(belgeId: number, girdi: { duzeltmeId: string; id: string }) {
  return tutucuyla(async () => {
    const me = await requireCan("stok.say", "sube");
    return kesinSonuc(() => barkodDuzeltmesiniGeriAl(me, zBelgeId.parse(belgeId), girdi, getDb()));
  });
}
