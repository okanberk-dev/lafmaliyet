"use server";

import { z } from "zod";

import { SITE_MENU_ID } from "@/lib/site-menu/schema";
import { siparisSubeleri } from "@/lib/branch-features";
import { zMetin } from "@/lib/dil/hata";
import { siparisMetin } from "@/lib/site-orders/siparis-metin";
import { isletmeDuzeyi, KAPSAM_METINLERI, kapsamliMi } from "@/lib/yonetici-kapsami";
import { requireAdmin, requireCan } from "@/server/auth/dal";
import { kafeIsiKapisi } from "@/server/branch-features";
import { listBranches } from "@/server/branches";
import { istekDili } from "@/server/dil";
import { refresh } from "@/server/ekran-yenile";
import { holdSoldOutCore, setSoldOutCore } from "@/server/site-menu/sold-out-core";

import { attempt, UserError } from "./util";

/*
 * Siparişler ekranının Tükenenler kartı (dalga 10 §2.1; docs/SITE-MENU.md › Personel: Tükendi / Satışa aç). Kurallar
 * çekirdekte (src/server/site-menu/sold-out-core.ts). Dönüşte yalnız değişti mi, metin, ürünün adı ve
 * Geri al için kalemin başka hâlde olduğu (`degismis`): fiyat yok.
 */

const zSiteMenuId = z.string().regex(SITE_MENU_ID, zMetin(siparisMetin, (m) => m.gecersizUrun));
/** Yalnız asistan kartının Geri al'ı gönderir: kalem hâlâ kartın bıraktığı hâldeyse yazılır */
const zBeklenen = z.object({ updatedAt: z.string().max(40), isaret: z.string().max(40).nullable() }).optional();
const zSet = z.object({ siteMenuId: zSiteMenuId, soldOut: z.boolean(), beklenen: zBeklenen });
const zHold = z.object({ siteMenuId: zSiteMenuId, beklenen: zBeklenen });

/** Biten ürünü sitede, uygulamada ve QR menüde "Tükendi" yapar ya da satışa açar (personel ve yönetici; onaysız) */
export async function setSoldOut(input: z.input<typeof zSet>) {
  return attempt(async () => {
    const me = await requireCan("kayit.yaz", "sube");
    const data = zSet.parse(input);
    await kafeIsiKapisi();
    // Şubelerle sınırlı yönetici: şubelerinden biri siteye bağlı olmalı; işletme geneli onun değilse müdür gibi yazar
    if (kapsamliMi(me) && !siparisSubeleri(await listBranches()).length) throw new UserError(KAPSAM_METINLERI.tr.YAZIM);
    const r = await setSoldOutCore({ id: me.id, name: me.name, role: isletmeDuzeyi(me) }, data, undefined, await istekDili());
    refresh();
    return { changed: r.changed, message: r.message, name: r.name, ...(r.degismis ? { degismis: true as const } : {}) };
  });
}

/** Yönetici: "Kapalı tut". Ürün kapalı kalır, kartın kaydı düşer; satışa artık yalnız yönetici açar */
export async function holdSoldOut(input: z.input<typeof zHold>) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const data = zHold.parse(input);
    const r = await holdSoldOutCore({ id: me.id, name: me.name, role: "admin" }, data, undefined, await istekDili());
    refresh();
    return { changed: r.changed, message: r.message, name: r.name, ...(r.degismis ? { degismis: true as const } : {}) };
  });
}
