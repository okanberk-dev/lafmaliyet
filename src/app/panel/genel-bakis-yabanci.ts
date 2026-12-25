// Genel bakış › yabancı para birimli şube (P10a, 15 Aralık 2026; src/lib/yabanci-rapor.ts, docs/PARA-BICIMI.md › P10a,
// P11). O şubede çizilen kartların dökümü, şubenin para biçimiyle: POS cirosu ve günlük ortalama ciro (KDV dahil, kasa
// raporlarından), net satış (KDV hariç: kasanın gün dökümü, dökümsüz günde ülkenin oranı; P11) ve kayıtlı giderlerle kâr
// (P11). Türkiye görünümünün dökümleri (dashboard-breakdowns.ts) Türk KDV'sini, mal maliyetini ve bordroyu yazar; burada
// yok. Saf fonksiyonlar: sayfa sunucuda `dashboard(model, ay)` ve motorun ayından kurar.

import { withRemainder, type BreakdownGroup, type BreakdownRow } from "@/lib/breakdown";
import type { Model, UlkeKdvDokumu } from "@/lib/calc/engine";
import type { DashboardData } from "@/lib/calc/insights";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { type ParaBicimi } from "@/lib/format";
import { genelBakisDokumMetin } from "@/lib/genel-bakis-dokum-metin";
import { genelBakisHesapMetin } from "@/lib/genel-bakis-hesap-metin";
import { oranYazisi, yabanciGiderSatiriMi, type YabanciKar } from "@/lib/yabanci-rapor";

import { dokumSatirAdi, type CardBreakdown } from "./dashboard-breakdowns";
import { rowLink } from "./gelir-gider/row-links";

const satisHref = (month: string) => `/panel/satislar?ay=${month}`;
const gelirGiderHref = (month: string) => `/panel/gelir-gider?yil=${month.slice(0, 4)}`;

/** POS cirosu (KDV dahil): ayın kasa cirosu; açık gün, indirim, Z toplamı ve ödenmez bilgi satırı. KDV ayrımı Net satış kartında (P11) */
export function yabanciPosDokumu(d: Pick<DashboardData, "month" | "info">, para: ParaBicimi, kdvHaric = false, dil: Dil = "tr"): CardBreakdown {
  const m = genelBakisDokumMetin(dil);
  const { num, monthLabel } = ortakBicim(dil);
  const pos = d.info?.posRevenue ?? 0;
  const info: BreakdownRow[] = [];
  if (d.info?.openDays) info.push({ key: "gun", label: m.acikGun, display: m.gun(num(d.info.openDays)), amount: 0, href: satisHref(d.month) });
  if (d.info?.discounts) info.push({ key: "indirim", label: m.yoneticiIndirimleri, sub: m.kdvDahilCirodanDusulmus, display: para.tl(d.info.discounts), amount: 0 });
  // Z toplamından düşülen ödenmez (docs/KASA-RAPORU.md › Ciro ve ödenmez): Türkiye görünümündeki kuralla aynı
  const offInPos = d.info?.sources?.posRevenue === "kasa" ? (d.info.kasa?.till.offInPos ?? 0) : 0;
  if (offInPos) info.push({ key: "z-toplami", label: m.zToplamlariOdenmezDahil, sub: m.kasaninHamToplami, display: para.tl(d.info!.kasa!.till.zTotalSum ?? pos + offInPos), amount: 0 });
  if (d.info?.offRevenue) {
    info.push({
      key: "odenmez",
      label: m.odenmezIkram,
      sub: offInPos ? m.kdvDahilCiroyaGirmez : m.kdvDahilCiroyaGirmez2,
      display: offInPos ? `− ${para.tl(offInPos)}` : para.tl(d.info.offRevenue),
      amount: 0,
    });
  }
  return {
    title: m.posCirosu(monthLabel(d.month)),
    description: m.kasaRaporlarininCirosuKdv(kdvHaric ? m.kdvHaricTutariNet : m.kdvHaricCiroBu),
    groups: pos
      ? [
          { key: "pos", rows: [{ key: "pos", label: m.posCirosuKdvDahil, amount: pos, href: satisHref(d.month) }] },
          { key: "bilgi", label: m.ayBilgileri, apart: true, noSubtotal: true, rows: info },
        ]
      : [],
    total: pos,
    totalLabel: m.posCirosuKdvDahil,
    order: "given",
    empty: m.buAyPosCirosuYok,
  };
}

/** Günlük ortalama ciro: POS cirosu ÷ açık gün (KDV dahil) */
export function yabanciGunlukDokumu(d: Pick<DashboardData, "month" | "info" | "monthState" | "dailyPosAvg">, para: ParaBicimi, dil: Dil = "tr"): CardBreakdown {
  const m = genelBakisDokumMetin(dil);
  const { monthLabel, num } = ortakBicim(dil);
  const openDays = d.info?.openDays ?? 0;
  return {
    title: m.gunlukOrtalamaCiro(monthLabel(d.month)),
    description: m.posCirosuAcikGun(d.monthState === "running" ? m.aySuruyorAcikGun : ""),
    groups:
      d.dailyPosAvg !== null
        ? [
            {
              key: "hesap",
              noSubtotal: true,
              rows: [
                { key: "pos", label: m.posCirosuKdvDahil, display: para.tl(d.info?.posRevenue ?? 0), amount: 0, href: satisHref(d.month) },
                { key: "gun", label: d.monthState === "running" ? m.acikGunBuguneKadar : m.acikGun, display: m.gun(num(openDays)), amount: 0 },
              ],
            },
          ]
        : [],
    totalLabel: m.gunlukOrtalamaCiro2,
    totalDisplay: para.tl(d.dailyPosAvg),
    order: "given",
    shares: false,
    empty: m.acikGunVePos,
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
  dil: Dil = "tr",
): CardBreakdown {
  const m = genelBakisDokumMetin(dil);
  const { num, monthLabel } = ortakBicim(dil);
  const u = pos?.ulke;
  const oran = u ? oranYazisi(u.oran, dil) : "";
  const info: BreakdownRow[] = !u
    ? []
    : u.ayToplami
      ? [{ key: "ay", label: m.ayBilgisinden, sub: m.ayinCirosuTekSeferde(oran), display: para.tl(revenue), amount: 0, href: satisHref(d.month) }]
      : [
          {
            key: "dokum",
            label: m.kasaninKdvDokumunden,
            sub: u.dokum.gun ? m.kdvDahilMatrah(para.tl(u.dokum.ciro), para.tl(u.dokum.matrah)) : m.dokumuGelenGunYok,
            display: m.gun(num(u.dokum.gun)),
            amount: 0,
          },
          {
            key: "oranla",
            label: m.ulkeninOraniyla(oran),
            sub: u.oranla.gun ? m.kdvDahilHerGun(para.tl(u.oranla.ciro), oran) : m.dokumsuzGunYok,
            display: m.gun(num(u.oranla.gun)),
            amount: 0,
          },
        ];
  return {
    title: m.netSatisKdvHaric(monthLabel(d.month)),
    description: m.posCirosuKdvDahilKdv(oran ? ` (${oran})` : ""),
    groups:
      pos && revenue !== null
        ? [
            {
              key: "hesap",
              rows: [
                { key: "pos", label: m.posCirosuKdvDahil, amount: revenue, href: satisHref(d.month) },
                ...(pos.iade ? [{ key: "iade", label: m.oncekiGunIadeleri, sub: m.iadeBelgesiKdvDahilIadenin(num(pos.iade.count)), amount: -pos.iade.total }] : []),
                { key: "kdv", label: !u ? m.kdv2 : u.dokum.gun ? m.kdvKasaninDokumuVe(oran) : m.kdv(oran), amount: -pos.vat },
              ],
            },
            ...(info.length ? [{ key: "bilgi", label: m.nasilBulundu, apart: true, noSubtotal: true, rows: info }] : []),
          ]
        : [],
    total: pos?.net ?? 0,
    totalLabel: m.netSatisKdvHaric2,
    order: "given",
    shares: false,
    empty: m.buAyPosCirosuYok,
  };
}

/**
 * Kâr / zarar (kayıtlı giderlerle; P11, src/lib/yabanci-rapor.ts yabanciKar): KDV hariç ciro − şubenin sabit giderleri −
 * aylık harcamaları, satır satır (Gelir-gider tablosunun gider satırları, aynı adlarla). Mal stoğunun değişimi ve bordro
 * dahil değil. `k` sayfanın kartıyla aynı hesap (aynı ay)
 */
export function yabanciKarDokumu(model: Pick<Model, "pnlMonth" | "pnlRowDefs" | "ds">, d: Pick<DashboardData, "month">, k: YabanciKar, dil: Dil = "tr"): CardBreakdown {
  const m = genelBakisDokumMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  const month = d.month;
  const pm = model.pnlMonth(month);
  const fixedNames = new Map(model.ds.fixedExpenses.map((f) => [`fixed:${f.id}`, f.name]));
  const satirlar = model
    .pnlRowDefs([month])
    .filter((def) => yabanciGiderSatiriMi(def.key))
    .map((def) => ({ key: def.key, label: dokumSatirAdi(def, fixedNames, dil), amount: -((pm.cells.get(def.key)?.value as number | null | undefined) ?? 0), href: rowLink(def.key, month, {}, dil)?.href ?? gelirGiderHref(month) }))
    .filter((r) => r.amount !== 0)
    // Önce en büyük gider
    .sort((a, b) => a.amount - b.amount);
  const grup = (key: string, label: string, onEk: string, toplam: number): BreakdownGroup => ({
    key,
    label,
    rows: withRemainder(
      satirlar.filter((r) => r.key.startsWith(onEk)),
      -toplam,
      m.digerTablodaAyriSatiri,
      `${key}:diger`,
    ),
  });
  const has = k.kar !== null;
  return {
    title: m.karZararKayitliGiderlerle(monthLabel(month)),
    description: m.gelirGiderTablosundakiSonucKdvHaric(genelBakisHesapMetin(dil).malStogununDegisimiVe),
    groups: has
      ? [
          { key: "gelir", label: m.gelir, rows: [{ key: "revenueNet", label: m.ciroKdvHaric, amount: k.ciro ?? 0, href: satisHref(month) }] },
          ...(k.sabit ? [grup("sabit", m.sabitGiderler, "fixed:", k.sabit)] : []),
          ...(k.harcama ? [grup("harcama", m.aylikHarcamalar, "expense:", k.harcama)] : []),
        ]
      : [],
    total: k.kar ?? 0,
    totalLabel: genelBakisHesapMetin(dil).karZararKayitliGiderlerle,
    order: "given",
    shares: false,
    empty: m.buAyKdvHaric,
  };
}
