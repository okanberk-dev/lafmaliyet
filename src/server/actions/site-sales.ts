"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { currentMonthTR } from "@/lib/calc/engine";
import { dilli, ikiDilde } from "@/lib/dil/hata";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { monthLabel } from "@/lib/format";
import { gelirGiderKural } from "@/lib/gelir-gider-kural-metin";
import { karaokeOrtakMetin } from "@/lib/karaoke/karaoke-ortak-metin";
import { siteHatasi } from "@/lib/site-menu/site-hata-metin";
import { requireAdmin } from "@/server/auth/dal";
import { istekDili } from "@/server/dil";
import { SITE_SALES_FIRST_MONTH, syncSiteSales } from "@/server/site-sales/sync";

import { logActivity } from "./log";
import { attempt, UserError, zMonth } from "./util";

// laffogato.net'in online satışları (docs/SITE-SATIS.md): Gelir-gider'deki "Siteden yenile". Yalnız yönetici.

/**
 * Verilen ayları siteden yeniden çeker (en çok 3 ay; bu aydan ileri ve sitenin online siparişlerinden önceki ay
 * olmaz). Çekilemeyen ayın önceki kaydı olduğu gibi kalır; hata kişinin dilinde döner.
 */
export async function refreshSiteSales(months: string[]) {
  return attempt(async () => {
    const me = await requireAdmin("isletme");
    const list = [...new Set(z.array(zMonth).min(1).max(3).parse(months))];
    const current = currentMonthTR();
    if (list.some((m) => m > current)) throw new UserError(dilli(gelirGiderKural, (m) => m.ileriAySatisi));
    if (list.some((m) => m < SITE_SALES_FIRST_MONTH)) throw new UserError(ikiDilde((dil) => gelirGiderKural(dil).onlineSatisOncesi(ortakBicim(dil).monthLabel(SITE_SALES_FIRST_MONTH))));
    const r = await syncSiteSales(list);
    if (r.status === "off") throw new UserError(dilli(karaokeOrtakMetin, (m) => m.laffogatoNetBaglantisiKurulmamis));
    const ok = r.results.filter((x) => x.status === "ok").map((x) => x.month);
    if (ok.length) await logActivity(me, "laffogato.net online satışları çekildi", ok.map((m) => monthLabel(m)).join(", "));
    refresh();
    const failed = r.results.filter((x): x is Extract<typeof x, { status: "error" }> => x.status === "error");
    if (failed.length && !ok.length) throw new UserError(ikiDilde((dil) => failed.map((x) => `${ortakBicim(dil).monthLabel(x.month)}: ${siteHatasi(x.error, dil)}`).join(" · ")));
    const dil = await istekDili();
    return { ok: ok.map(ortakBicim(dil).monthLabel), failed: failed.map((x) => ({ month: x.month, error: siteHatasi(x.error, dil) })) };
  });
}
