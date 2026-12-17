// Genel bakış › yabancı para birimli şube (P10a, 15 Aralık 2026; src/lib/yabanci-rapor.ts, docs/PARA-BICIMI.md › P10a,
// P11). O şubede çizilen kartların dökümü, şubenin para biçimiyle: POS cirosu ve günlük ortalama ciro (KDV dahil, kasa
// raporlarından), net satış (KDV hariç: kasanın gün dökümü, dökümsüz günde ülkenin oranı; P11) ve kayıtlı giderlerle kâr
// (P11). Türkiye görünümünün dökümleri (dashboard-breakdowns.ts) Türk KDV'sini, mal maliyetini ve bordroyu yazar; burada
// yok. Saf fonksiyonlar: sayfa sunucuda `dashboard(model, ay)` ve motorun ayından kurar.

import { withRemainder, type BreakdownGroup, type BreakdownRow } from "@/lib/breakdown";
import type { Model, UlkeKdvDokumu } from "@/lib/calc/engine";
import type { DashboardData } from "@/lib/calc/insights";
import { monthLabel, num, type ParaBicimi } from "@/lib/format";
import { oranYazisi, YABANCI_KAR_ETIKETI, YABANCI_KAR_NOTU, yabanciGiderSatiriMi, type YabanciKar } from "@/lib/yabanci-rapor";

import type { CardBreakdown } from "./dashboard-breakdowns";
import { pnlRowLabel } from "./gelir-gider/breakdowns";
import { rowLink } from "./gelir-gider/row-links";

const satisHref = (month: string) => `/panel/satislar?ay=${month}`;
const gelirGiderHref = (month: string) => `/panel/gelir-gider?yil=${month.slice(0, 4)}`;

/** POS cirosu (KDV dahil): ayın kasa cirosu; açık gün, indirim, Z toplamı ve ödenmez bilgi satırı. KDV ayrımı Net satış kartında (P11) */
export function yabanciPosDokumu(d: Pick<DashboardData, "month" | "info">, para: ParaBicimi, kdvHaric = false): CardBreakdown {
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
    description: `Kasa raporlarının cirosu, KDV dahil: indirimler düşülmüş, ödenmez / ikram hariç. ${kdvHaric ? "KDV hariç tutarı Net satış kartında." : "KDV hariç ciro bu şubede henüz hesaplanmıyor."}`,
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

/**
 * Net satış (KDV hariç; P11): ayın POS cirosu − KDV (iadeli ayda POS cirosu − önceki gün iadeleri − KDV; PN05). KDV günün kasa dökümünden (matrah), dökümü olmayan ya da cirosunu
 * tutmayan günde ülkenin standart oranıyla; ay günlerin toplamı (engine.ts posNet › yabanciPosNet). Ay bilgisiyle girilen
 * ciroda ayın tamamı oranla bir kez. Bilgi satırları kaç günün dökümden, kaç günün oranla bulunduğunu söyler.
 *
 * Önceki gün iadeleri (PN05): iadeli ayda POS cirosu (Z, satışın cirosu) ile KDV arasında iade ayrı satırdır (KDV dahil,
 * eksi); KDV satırı iadenin KDV'si düşülmüş KDV'dir (posNet). Satırlar net satışı tutar: Z − iade − KDV = KDV hariç ciro.
 * İadesiz ayda döküm bugünkü gibi
 */
export function yabanciNetSatisDokumu(
  d: Pick<DashboardData, "month">,
  pos: { net: number; vat: number; ulke?: UlkeKdvDokumu; iade?: { count: number; total: number } } | null,
  revenue: number | null,
  para: ParaBicimi,
): CardBreakdown {
  const u = pos?.ulke;
  const oran = u ? oranYazisi(u.oran) : "";
  const info: BreakdownRow[] = !u
    ? []
    : u.ayToplami
      ? [{ key: "ay", label: "Ay bilgisinden", sub: `Ayın cirosu tek seferde ÷ (1 + ${oran})`, display: para.tl(revenue), amount: 0, href: satisHref(d.month) }]
      : [
          {
            key: "dokum",
            label: "Kasanın KDV dökümünden",
            sub: u.dokum.gun ? `KDV dahil ${para.tl(u.dokum.ciro)} · matrah ${para.tl(u.dokum.matrah)}` : "Dökümü gelen gün yok",
            display: `${num(u.dokum.gun)} gün`,
            amount: 0,
          },
          {
            key: "oranla",
            label: `Ülkenin oranıyla (${oran})`,
            sub: u.oranla.gun ? `KDV dahil ${para.tl(u.oranla.ciro)}, her gün ÷ (1 + ${oran}) ayrı ayrı` : "Dökümsüz gün yok",
            display: `${num(u.oranla.gun)} gün`,
            amount: 0,
          },
        ];
  return {
    title: `${monthLabel(d.month)} net satış (KDV hariç)`,
    description: `POS cirosu (KDV dahil) − KDV. Günün KDV'si kasanın KDV dökümünden; dökümü olmayan günde ülkenin standart oranıyla${oran ? ` (${oran})` : ""}. Ay günlerin toplamıdır; Gelir-gider'deki "Aylık ciro (KDV hariç)" ile aynı.`,
    groups:
      pos && revenue !== null
        ? [
            {
              key: "hesap",
              rows: [
                { key: "pos", label: "POS cirosu (KDV dahil)", amount: revenue, href: satisHref(d.month) },
                ...(pos.iade ? [{ key: "iade", label: "Önceki gün iadeleri", sub: `${num(pos.iade.count)} iade belgesi, KDV dahil; iadenin yapıldığı ayda düşülür`, amount: -pos.iade.total }] : []),
                { key: "kdv", label: !u ? "KDV" : u.dokum.gun ? `KDV (kasanın dökümü ve ${oran})` : `KDV (${oran})`, amount: -pos.vat },
              ],
            },
            ...(info.length ? [{ key: "bilgi", label: "Nasıl bulundu", apart: true, noSubtotal: true, rows: info }] : []),
          ]
        : [],
    total: pos?.net ?? 0,
    totalLabel: "Net satış (KDV hariç)",
    order: "given",
    shares: false,
    empty: "Bu ay POS cirosu yok; kasa raporları girildikçe gelir.",
  };
}

/**
 * Kâr / zarar (kayıtlı giderlerle; P11, src/lib/yabanci-rapor.ts yabanciKar): KDV hariç ciro − şubenin sabit giderleri −
 * aylık harcamaları, satır satır (Gelir-gider tablosunun gider satırları, aynı adlarla). Mal stoğunun değişimi ve bordro
 * dahil değil. `k` sayfanın kartıyla aynı hesap (aynı ay)
 */
export function yabanciKarDokumu(model: Pick<Model, "pnlMonth" | "pnlRowDefs" | "ds">, d: Pick<DashboardData, "month">, k: YabanciKar): CardBreakdown {
  const month = d.month;
  const pm = model.pnlMonth(month);
  const fixedNames = new Map(model.ds.fixedExpenses.map((f) => [`fixed:${f.id}`, f.name]));
  const satirlar = model
    .pnlRowDefs([month])
    .filter((def) => yabanciGiderSatiriMi(def.key))
    .map((def) => ({ key: def.key, label: pnlRowLabel(def, fixedNames), amount: -((pm.cells.get(def.key)?.value as number | null | undefined) ?? 0), href: rowLink(def.key, month)?.href ?? gelirGiderHref(month) }))
    .filter((r) => r.amount !== 0)
    // Önce en büyük gider
    .sort((a, b) => a.amount - b.amount);
  const grup = (key: string, label: string, onEk: string, toplam: number): BreakdownGroup => ({
    key,
    label,
    rows: withRemainder(
      satirlar.filter((r) => r.key.startsWith(onEk)),
      -toplam,
      "Diğer (tabloda ayrı satırı yok)",
      `${key}:diger`,
    ),
  });
  const has = k.kar !== null;
  return {
    title: `${monthLabel(month)} kâr / zarar (kayıtlı giderlerle)`,
    description: `Gelir-gider tablosundaki sonuç: KDV hariç ciro − şubenin sabit giderleri − aylık harcamaları. ${YABANCI_KAR_NOTU}`,
    groups: has
      ? [
          { key: "gelir", label: "Gelir", rows: [{ key: "revenueNet", label: "Ciro (KDV hariç)", amount: k.ciro ?? 0, href: satisHref(month) }] },
          ...(k.sabit ? [grup("sabit", "Sabit giderler", "fixed:", k.sabit)] : []),
          ...(k.harcama ? [grup("harcama", "Aylık harcamalar", "expense:", k.harcama)] : []),
        ]
      : [],
    total: k.kar ?? 0,
    totalLabel: YABANCI_KAR_ETIKETI,
    order: "given",
    shares: false,
    empty: "Bu ay KDV hariç ciro ya da kayıtlı gider yok.",
  };
}
