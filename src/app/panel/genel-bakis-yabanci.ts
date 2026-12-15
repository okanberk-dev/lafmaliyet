// Genel bakış › yabancı para birimli şube (P10a, 15 Aralık 2026; src/lib/yabanci-rapor.ts, docs/PARA-BICIMI.md › P10a).
// O şubede çizilen iki kartın dökümü, şubenin para biçimiyle: POS cirosu ve günlük ortalama ciro (KDV dahil, kasa
// raporlarından). Türkiye görünümünün dökümleri (dashboard-breakdowns.ts) KDV hariç ciroyu ve Türk KDV'sini yazar; burada
// yok. Saf fonksiyonlar: sayfa sunucuda `dashboard(model, ay)` sonucundan kurar.

import type { BreakdownRow } from "@/lib/breakdown";
import type { DashboardData } from "@/lib/calc/insights";
import { monthLabel, num, type ParaBicimi } from "@/lib/format";

import type { CardBreakdown } from "./dashboard-breakdowns";

const satisHref = (month: string) => `/panel/satislar?ay=${month}`;

/** POS cirosu (KDV dahil): ayın kasa cirosu; açık gün, indirim, Z toplamı ve ödenmez bilgi satırı. KDV ayrımı yok (P11) */
export function yabanciPosDokumu(d: Pick<DashboardData, "month" | "info">, para: ParaBicimi): CardBreakdown {
  const pos = d.info?.posRevenue ?? 0;
  const info: BreakdownRow[] = [];
  if (d.info?.openDays) info.push({ key: "gun", label: "Açık gün", display: `${num(d.info.openDays)} gün`, amount: 0, href: satisHref(d.month) });
  if (d.info?.discounts) info.push({ key: "indirim", label: "Yönetici indirimleri", sub: "KDV dahil; cirodan düşülmüş", display: para.tl(d.info.discounts), amount: 0 });
  // Z toplamından düşülen ödenmez (docs/KASA-RAPORU.md › Ciro ve ödenmez): Türkiye görünümündeki kuralla aynı
  const offInPos = d.info?.sources?.posRevenue === "kasa" ? (d.info.kasa?.till.offInPos ?? 0) : 0;
  if (offInPos) info.push({ key: "z-toplami", label: "Z toplamları (ödenmez dahil)", sub: "Kasanın ham toplamı", display: para.tl(d.info!.kasa!.till.zTotalSum ?? pos + offInPos), amount: 0 });
  if (d.info?.offRevenue) {
    info.push({
      key: "odenmez",
      label: "Ödenmez / ikram",
      sub: offInPos ? "KDV dahil; ciroya girmez: Z toplamından düşüldü" : "KDV dahil; ciroya girmez",
      display: offInPos ? `− ${para.tl(offInPos)}` : para.tl(d.info.offRevenue),
      amount: 0,
    });
  }
  return {
    title: `${monthLabel(d.month)} POS cirosu`,
    description: "Kasa raporlarının cirosu, KDV dahil: indirimler düşülmüş, ödenmez / ikram hariç. KDV hariç ciro bu şubede henüz hesaplanmıyor.",
    groups: pos
      ? [
          { key: "pos", rows: [{ key: "pos", label: "POS cirosu (KDV dahil)", amount: pos, href: satisHref(d.month) }] },
          { key: "bilgi", label: "Ay bilgileri", apart: true, noSubtotal: true, rows: info },
        ]
      : [],
    total: pos,
    totalLabel: "POS cirosu (KDV dahil)",
    order: "given",
    empty: "Bu ay POS cirosu yok; kasa raporları girildikçe gelir.",
  };
}

/** Günlük ortalama ciro: POS cirosu ÷ açık gün (KDV dahil) */
export function yabanciGunlukDokumu(d: Pick<DashboardData, "month" | "info" | "monthState" | "dailyPosAvg">, para: ParaBicimi): CardBreakdown {
  const openDays = d.info?.openDays ?? 0;
  return {
    title: `${monthLabel(d.month)} günlük ortalama ciro`,
    description: `POS cirosu ÷ açık gün (KDV dahil).${d.monthState === "running" ? " Ay sürüyor: açık gün bugüne kadar geçen gün sayısıdır." : ""}`,
    groups:
      d.dailyPosAvg !== null
        ? [
            {
              key: "hesap",
              noSubtotal: true,
              rows: [
                { key: "pos", label: "POS cirosu (KDV dahil)", display: para.tl(d.info?.posRevenue ?? 0), amount: 0, href: satisHref(d.month) },
                { key: "gun", label: d.monthState === "running" ? "Açık gün (bugüne kadar)" : "Açık gün", display: `${num(openDays)} gün`, amount: 0 },
              ],
            },
          ]
        : [],
    totalLabel: "Günlük ortalama ciro",
    totalDisplay: para.tl(d.dailyPosAvg),
    order: "given",
    shares: false,
    empty: "Açık gün ve POS cirosu gelince hesaplanır (kasa raporları).",
  };
}
