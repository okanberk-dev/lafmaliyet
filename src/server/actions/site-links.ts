"use server";

import { refresh } from "next/cache";

import { siteSinamaMetin } from "@/app/panel/ayarlar/site-sinama-metin";
import { currentMonthTR } from "@/lib/calc/engine";
import type { Dil } from "@/lib/dil";
import { dilli } from "@/lib/dil/hata";
import { karaokeErrorText } from "@/lib/karaoke/sync-text";
import { siteHatasi, siteHataMetin } from "@/lib/site-menu/site-hata-metin";
import { requireAdmin } from "@/server/auth/dal";
import { istekDili } from "@/server/dil";
import { syncKaraoke } from "@/server/karaoke/sync";
import { siteLinkSecret } from "@/server/site-link";
import { syncSiteMenu } from "@/server/site-menu/sync";
import { syncSiteOrders } from "@/server/site-orders/sync";
import { syncSiteSales } from "@/server/site-sales/sync";

import { logActivity } from "./log";
import { attempt, UserError } from "./util";

// Ayarlar › laffogato.net: dört bağlantıyı şimdi sınar (docs/SITE-SIPARIS.md "Bağlantıyı sınama"). Kartın "Hata"sı son
// denemenin hatasıdır ve bir sonraki başarılı çekmeye kadar kalır: bir bağlantı uzun süre çekilmediyse (sitenin ucu
// henüz yayında değilken alınmış bir 404, sabah soğuk açılışta bir zaman aşımı) eski bir hata kırmızı görünür. Bu
// düğme her birini hemen çeker; hata gerçekse kart onu yeni zamanıyla gösterir. Yalnız yönetici.

export interface SiteLinkCheck {
  key: "karaoke" | "menu" | "orders" | "sales";
  ok: boolean;
  /** Hata açıklaması, sınayanın dilinde; başarılıysa null (kayıttaki `lastError` Türkçe kalır) */
  error: string | null;
}

type Sonuc = PromiseSettledResult<{ status: string; error?: string }>;

function fromResult(key: SiteLinkCheck["key"], r: Sonuc, dil: Dil): SiteLinkCheck {
  const bilinmeyen = siteHataMetin.tr.bilinmeyen;
  const hata = (metin: string): SiteLinkCheck => ({ key, ok: false, error: siteHatasi(key === "karaoke" ? karaokeErrorText(metin, dil) : metin, dil) });
  if (r.status === "rejected") return hata(r.reason instanceof Error ? r.reason.message.slice(0, 300) : bilinmeyen);
  if (r.value.status === "error") return hata(r.value.error ?? bilinmeyen);
  return { key, ok: true, error: null };
}

export async function testSiteLinks() {
  return attempt<SiteLinkCheck[]>(async () => {
    const me = await requireAdmin("isletme");
    if (!siteLinkSecret()) throw new UserError(dilli(siteSinamaMetin, (m) => m.kurulmamis));
    const [karaoke, menu, orders, sales] = await Promise.allSettled([
      syncKaraoke("manual"),
      syncSiteMenu("manual"),
      syncSiteOrders("manual"),
      // Bu ayın satışı: geçmiş aylar her sabah ve Gelir-gider'deki "Siteden yenile" ile gelir
      syncSiteSales([currentMonthTR()]).then((r) =>
        r.status === "error" ? { status: "error", error: r.results.find((x) => x.status === "error")?.error } : r,
      ),
    ]);
    const checks: [SiteLinkCheck["key"], Sonuc][] = [["karaoke", karaoke], ["menu", menu], ["orders", orders], ["sales", sales]];
    const ok = checks.filter(([, r]) => r.status === "fulfilled" && r.value.status !== "error").length;
    // Müşteri verisi yok: yalnız kaç bağlantının çalıştığı
    await logActivity(me, "laffogato.net bağlantıları sınandı", `${ok}/${checks.length} bağlı`);
    refresh();
    const dil = await istekDili();
    return checks.map(([key, r]) => fromResult(key, r, dil));
  });
}
