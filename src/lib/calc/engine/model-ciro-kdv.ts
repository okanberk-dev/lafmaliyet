// Modelin bölümü: ayın KDV hariç kasa cirosu ve KDV'si, önceki gün iadeleri, yabancı para birimli şubenin KDV'si.

import { kurus, sumKurus } from "../../money";
import type { Month } from "../types";
import { sum } from "./yardimcilar";
import type { AyIadesi, UlkeKdvDokumu } from "./model-tanimlari";
import type { AyKurallari, TemelBolumu } from "./model-temel";
import type { SatislarBolumu } from "./model-satislar";

export type CiroKdvBolumu = ReturnType<typeof ciroKdvBolumu>;

/** Ayın KDV hariç cirosu (posNet) ve iadeleri (iadeOf). Önbelleği yok */
export function ciroKdvBolumu(
  { stOf, tekKurus }: AyKurallari,
  { ds, monthInfo, linesByMonth }: TemelBolumu,
  { monthSales }: SatislarBolumu,
) {
  /**
   * Ayın kasa cirosunun KDV hariç tutarı ve KDV'si (Gelir-gider'in AYLIK CİRO (KDV hariç)'i; hesap
   * sözleşmesi, 23 Kasım 2026). Ciro kasadan geliyor ve ayda AsilPOS'un şubesinin günü varsa gün gün (`byDay`): AsilPOS
   * gününün KDV'si AsilPOS'un kendi dökümünden (z.vat; yeniden hesaplanmaz), ModPOS günü günün oranıyla (satış KDV'si,
   * %10) ayrı ayrı kuruşa yuvarlanır, ay günlerin toplamıdır (Marina Kasım: 30.576,15; ay toplamından 30.576,14 olurdu).
   * Öteki şubelerin günleri ve elle yazılan ciro bugünkü gibi ay toplamından: HİZMET satırları (karaoke) hizmet KDV'siyle,
   * gerisi satış KDV'siyle. AsilPOS'un dökümü hizmeti zaten kendi oranıyla taşır: o günlerin HİZMET satırları bir daha
   * ayrılmaz. Ciro yoksa null.
   *
   * Yabancı para birimli şubede (P11, `ds.yabanciKdv`) oran Ayarlar'dan değil şubenin ülkesinden: yabanciPosNet. Türkiye'nin
   * yolu (aşağıdaki) ona hiç girmez.
   *
   * Önceki gün iadeleri (PN05): iadeli ayda KDV hariç ciro ve KDV iadenin matrahı ve KDV'si kadar düşer (`iade`; iadeOf).
   * Satışın günleri ve ülke dökümü (`ulke`) değişmez: iade ayrı belgedir, asıl günün Z'si ve dökümü olduğu gibi kalır
   * (hesap sözleşmesi §5). İadesiz ayda sonuç satisPosNet'in kendisidir (aynı nesne)
   */
  function posNet(month: string): { net: number; vat: number; byDay: boolean; ulke?: UlkeKdvDokumu; iade?: AyIadesi } | null {
    const z = satisPosNet(month);
    const iade = z ? iadeOf(month) : null;
    if (!z || !iade || iade.base === null || iade.vat === null) return z;
    // Net ciro = Z − iade (hesap sözleşmesi §5): matrah iadenin matrahı kadar, KDV iadenin KDV'si kadar düşer. İki sayı
    // kuruşa yuvarlanır ve toplamları net ciroyu tutar (net + KDV = Z − iade)
    const net = kurus(z.net - iade.base);
    return { ...z, net, vat: kurus(monthInfo.get(month)!.posRevenue! - iade.total - net), iade };
  }

  /**
   * Ayın önceki gün iadeleri (PN05; ay bilgisinin `kasa.till.iade`'si, src/lib/cash-month.ts ayIadesiOf). Şube şube: yalnız
   * cirosu kasadan gelen şubenin iadesi sayılır (Z'si sayılan günlerin iadesi o cironun yanındadır). Ciro elle yazıldıysa iade
   * düşülmez: elle yazılan her zaman geçerlidir ve iadeyi içerip içermediği bilinmez. Kasa raporları ay ortasında başlayıp
   * toplamı uygulanmayan şubenin (kasaValues `sums`) cirosu boştur, iadesi de sayılmaz. "Tümü"de (ay bilgisinin `byBranch`'i)
   * birleşik ayın kaynağı bir şube elle yazınca "manual" olur ve birleşik kasa ayı cirosu sayılmayan şubenin iadesini de
   * taşır: ikisine de bakılmaz, şubelerin kendi ayları toplanır ("Tümü" = Σ şube, şube görünümüyle aynı iade).
   *
   * İadenin ayı iadenin yapıldığı gündür (gövde o günündür; asıl satışın ayı ve beyanı değişmez). Matrah: dökümü tutan
   * günler dökümden, öteki günler günün oranıyla ayrı ayrı kuruşa (Türkiye'de Ayarlar'ın satış KDV'si: dökümsüz satış
   * gününün oranı; yabancı şubede ülkenin oranı, posNet'in dökümsüz günüyle aynı). Ülkenin oranı bilinmiyorsa ve dökümsüz
   * iade varsa matrah yok (null)
   */
  function iadeOf(month: string): AyIadesi | null {
    const info = monthInfo.get(month);
    if (!info || info.posRevenue === null) return null;
    const subeler = info.byBranch ? Object.values(info.byBranch) : [info];
    const list = subeler.flatMap((m) => (m.sources?.posRevenue === "kasa" && m.posRevenue !== null && m.kasa?.till.iade ? [m.kasa.till.iade] : []));
    if (!list.length) return null;
    const count = list.reduce((a, t) => a + t.count, 0);
    const total = sumKurus(list.map((t) => t.total));
    const days = list.flatMap((t) => t.days);
    const oran = ds.yabanciKdv ? ds.yabanciKdv.oran : stOf(month).kdv;
    if (oran === null && days.length) return { count, total, base: null, vat: null };
    const base = sumKurus([...list.map((t) => t.known.base), ...days.map((d) => kurus(d / (1 + (oran ?? 0))))]);
    return { count, total, base, vat: kurus(total - base) };
  }

  /** Satışın (Z'nin) KDV hariç tutarı ve KDV'si, iadeden önce (posNet'in gövdesi; yukarıdaki açıklama) */
  function satisPosNet(month: string): { net: number; vat: number; byDay: boolean; ulke?: UlkeKdvDokumu } | null {
    const info = monthInfo.get(month);
    const revenue = info?.posRevenue ?? null;
    if (revenue === null) return null;
    if (ds.yabanciKdv) return yabanciPosNet(revenue, info, ds.yabanciKdv.oran);
    const service = Math.min(Math.max(revenue, 0), monthSales(month).serviceRevenue);
    const dv = info?.kasa?.till.dayVat;
    const sm = stOf(month);
    // Sürüm 2: ciro KDV hariç kuruşa yuvarlanır, KDV = ciro − net (ikisinin toplamı ciroyu tutar); gün gün yolda da aynı kural
    const tek = tekKurus(month);
    if (!dv || info?.sources?.posRevenue !== "kasa") {
      const net = (revenue - service) / (1 + sm.kdv) + service / (1 + sm.kdvHizmet);
      return tek ? { net: kurus(net), vat: kurus(revenue - kurus(net)), byDay: false } : { net, vat: revenue - net, byDay: false };
    }
    const r2 = tek ? kurus : (v: number) => Math.round(v * 100) / 100;
    // AsilPOS'un dökümü bilinen günlerin HİZMET satırları (AsilPOS'un ay satırları) o dökümün içinde
    const lafService = dv.known.days ? sum((linesByMonth.get(month) ?? []).filter((l) => l.asilpos && l.isService).map((l) => l.revenue)) : 0;
    const rest = Math.max(0, revenue - dv.known.revenue);
    const restService = Math.min(rest, Math.max(0, service - lafService));
    const daysNet = sum(dv.days.map((d) => r2(d / (1 + sm.kdv))));
    // Öteki şubelerin cirosu ("Tümü"de): ay toplamından
    const other = Math.max(0, rest - sum(dv.days));
    const net = r2(dv.known.base + daysNet + other / (1 + sm.kdv) - restService * (1 / (1 + sm.kdv) - 1 / (1 + sm.kdvHizmet)));
    return { net, vat: r2(revenue - net), byDay: true };
  }

  /**
   * Yabancı para birimli şubenin KDV hariç cirosu (P11; kasa deposunun hesap sözleşmesi §6). Günün KDV'si kasanın
   * dökümüdür (z.vat; yeniden hesaplanmaz): dökümün Σ(matrah + KDV)'si günün cirosunu ±0,01 tutuyorsa matrah oradan
   * (src/lib/cash-month.ts dayVatOf, Türkiye'deki kural). Dökümsüz ya da tutmayan gün ülkenin standart oranıyla
   * (`oran`; Kenya %16): kuruşa yuvarlanmış gün cirosu ÷ (1 + oran), ay günlerin toplamıdır. Ciro ay bilgisinden (elle)
   * geliyorsa ya da gün gün döküm yoksa ayın tamamı aynı oranla bir kez. Hizmet (karaoke) ayrımı yok: Türkiye'nin hizmet
   * KDV'si (%20) bu şubeye uygulanmaz, ülkenin standart oranı hizmete de uygulanır (kasanın dökümü hizmetin kendi kodunu
   * zaten taşır; panelin bu ülke için ayrı hizmet oranı yok). Hesap her ayda iki ondalıkla (hesap kuralı sürümüne
   * bakmadan: yeni yol, eski ay yok). `oran` null: ülkenin oranı bilinmiyor, KDV hariç ciro hesaplanmaz (null); Ayarlar'ın
   * Türk oranı asla uygulanmaz
   */
  function yabanciPosNet(revenue: number, info: Month | undefined, oran: number | null): { net: number; vat: number; byDay: boolean; ulke: UlkeKdvDokumu } | null {
    if (oran === null) return null;
    const dv = info?.kasa?.till.dayVat;
    if (!dv || info?.sources?.posRevenue !== "kasa") {
      const net = kurus(revenue / (1 + oran));
      return { net, vat: kurus(revenue - net), byDay: false, ulke: { oran, ayToplami: true, dokum: { gun: 0, ciro: 0, matrah: 0, kdv: 0 }, oranla: { gun: 0, ciro: revenue, matrah: net } } };
    }
    const daysNet = sumKurus(dv.days.map((d) => kurus(d / (1 + oran))));
    // Günlere düşmeyen kuruş artığı (ay cirosu günlerin kuruşa yuvarlanmış toplamıdır; tek şubede ~0): oranla
    const other = Math.max(0, revenue - dv.known.revenue - sum(dv.days));
    const oranlaNet = kurus(daysNet + other / (1 + oran));
    const net = kurus(dv.known.base + oranlaNet);
    return {
      net,
      vat: kurus(revenue - net),
      byDay: true,
      ulke: {
        oran,
        ayToplami: false,
        dokum: { gun: dv.known.days, ciro: dv.known.revenue, matrah: dv.known.base, kdv: dv.known.vat },
        oranla: { gun: dv.days.length, ciro: kurus(Math.max(0, revenue - dv.known.revenue)), matrah: oranlaNet },
      },
    };
  }

  return { posNet, iadeOf };
}
