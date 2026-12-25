import type { AsilposSalesMonth } from "@/lib/calc/types";
import { periodKasa, salesMonthKasa } from "@/lib/asilpos/kasa";
import { kasaAdi } from "@/lib/asilpos/kasa-adi";
import type { Dil } from "./dil";

import { genelBakisHesapMetin } from "./genel-bakis-hesap-metin";

/*
 * Ayın ürün satışlarının kaynağı, tek yerden (docs/planlar/ux-sade.md §10, K20): ekranların hiçbiri "satış = ay sonunda
 * elle yüklenen ModPOS raporu" varsaymaz; satış verisi yokken söylenen her metin `missing`'i, Satışlar'ın eski kasa notu ve
 * Genel bakış'ın "Satış raporu" işi `manual`'ı okur. MK4-c: eski kasa ürün listesi artık yüklenmez; yüklenmiş aylar
 * salt okunur durur (`manual` "ayın kaynağı eski kasa listesi" demek, yüklemek değil). Bugün `salesMonthKasa` üstüne kurulur (ModPOS raporu, AsilPOS, geçiş ayı).
 *
 * ModPOS bağlantısı (API) geldiğinde (docs/planlar/KALAN-ISLER.md "ModPOS bağlantısı"): bağlantının yazdığı aylar
 * `connectedMonths` olarak verilir, o aylar "ModPOS bağlantısı" olur ve bütün ekranlar kendiliğinden ona döner. Aynı ay
 * için elle yüklenmiş rapor varsa hangisinin sayılacağı bağlantı PR'ının kararıdır; bu modül yalnız etiketi ayırır.
 * Bugün hiçbir çağıran `connectedMonths` vermez. Saf; yalnız yönetici ekranları içe aktarır (personel dosyaları değil).
 */

export type SalesSourceKind = "modpos-rapor" | "asilpos" | "gecis" | "modpos-baglanti";

export interface SalesSource {
  kind: SalesSourceKind;
  /** Kısa ad: "ModPOS raporu" · "AsilPOS" · "ModPOS raporu + AsilPOS" · "ModPOS bağlantısı" */
  label: string;
  /** Başlığın altındaki tek satır (PageHeader `meta`): "Satışlar: eski kasa raporu (salt okunur)" … */
  line: string;
  /** Satış verisi yokken durum (cümle, sonda nokta yok): "Bu ayın eski kasa ürün listesi yok ve artık yüklenmez" … */
  missing: string;
  /** Ayın kaynağı eski kasa ürün listesi mi (Genel bakış'ın "Satış raporu" işi, düğme etiketleri; liste artık yüklenmez) */
  manual: boolean;
}

/**
 * Ayın satış kaynağı. Öncelik: ModPOS bağlantısı > AsilPOS / geçiş > ModPOS raporu. `connectedMonths`: ileride ModPOS
 * bağlantısının getirdiği aylar (açılıştan bu yana bütün aylar ondan okunur)
 */
export function salesSourceOf(
  month: string,
  switchDay: string | null,
  asilposSales: { months: readonly AsilposSalesMonth[] } | undefined,
  connectedMonths?: ReadonlySet<string>,
  dil: Dil = "tr",
): SalesSource {
  const m = genelBakisHesapMetin(dil);
  if (connectedMonths?.has(month)) {
    return {
      kind: "modpos-baglanti",
      label: m.eskiKasaBaglantisi,
      line: m.satislarEskiKasaBaglantisi,
      missing: m.eskiKasaBaglantisiBu,
      manual: false,
    };
  }
  const kasa = salesMonthKasa(month, switchDay, asilposSales, dil);
  if (kasa.source === "asilpos") {
    return { kind: "asilpos", label: "AsilPOS", line: m.satislarAsilposHerGece, missing: m.asilposGunSonlariHer, manual: false };
  }
  if (kasa.source === "gecis") {
    // Geçiş ayı: geçiş gününden önceki günlerin eski kasa listesi (yüklenmişse), sonrası AsilPOS'tan gelir
    return {
      kind: "gecis",
      label: m.eskiKasaRaporuAsilpos,
      line: m.satislar(kasa.long),
      missing: m.gecisGunundenOncekiGunlerin,
      manual: true,
    };
  }
  return {
    kind: "modpos-rapor",
    label: m.eskiKasaRaporu,
    line: m.satislarEskiKasaRaporu,
    missing: m.buAyinEskiKasa,
    manual: true,
  };
}

/**
 * Birden çok ayın satış kaynağı (Gelir-gider'in yıl tablosu): ayların hepsi aynı türdense sonuncusu, karışıksa (geçiş
 * ayı ya da iki kasalı yıl) sonuncusu "Satışlar: ModPOS / AsilPOS" satırıyla (`periodKasa`, tablonun etiketleriyle aynı)
 */
export function periodSalesSource(
  months: readonly string[],
  switchDay: string | null,
  asilposSales: { months: readonly AsilposSalesMonth[] } | undefined,
  connectedMonths?: ReadonlySet<string>,
  dil: Dil = "tr",
): SalesSource {
  const sources = months.map((m) => salesSourceOf(m, switchDay, asilposSales, connectedMonths, dil));
  const last = sources.at(-1);
  if (!last) throw new Error("periodSalesSource: ay yok");
  if (sources.every((s) => s.kind === last.kind)) return last;
  return { ...last, line: genelBakisHesapMetin(dil).satislar(kasaAdi(periodKasa(months, switchDay).both, dil)) };
}
