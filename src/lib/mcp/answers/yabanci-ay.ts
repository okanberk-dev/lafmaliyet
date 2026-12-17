/*
 * ay_ozeti'nin yabancı para birimli şubedeki karşılığı (PN08; docs/PARA-BICIMI.md › PN08). Türkiye'nin cevabı
 * (month.ts › monthSummary, yearSummary) Türk lirası mal maliyeti, bordro, reçeteye göre kâr, ay sonu tahmini ve başabaşla
 * kurulur; yabancı şubede bunlar ekranlarda da yoktur (P10a, P11). Burada yalnız o şubenin Genel bakış ve Gelir-gider
 * ekranlarının gösterdiği rakamlar, aynı yoldan: POS cirosu (Z), önceki gün iadeleri (PN05), KDV hariç ciro ve KDV (motorun
 * posNet'i, ülkenin oranıyla), şubenin kendi sabit giderleri ve aylık harcamaları, kayıtlı giderlerle kâr (`yabanciKar`).
 * Ülkenin oranı bilinmiyorsa KDV hariç ciro ve kâr null (ekranlar kâr kartını ve satırını çizmez; `kdvOrani` null).
 * Tutarlar şubenin para biriminde (`para`, varsayılansız); para dönüşümü yok. Toplamlar tamsayı kuruşta (sumKurus). Saf;
 * tests/asistan-yabanci-para.test.ts.
 */

import { daysInMonth, yearMonths, type Model } from "../../calc/engine";
import { dashboard } from "../../calc/insights";
import { kasaMonthLine, missingSentence } from "../../cash-month";
import type { ParaBicimi } from "../../format";
import { kurus, sumKurus } from "../../money";
import { kdvHaricNotu, oranYazisi, YABANCI_KAR_ETIKETI, YABANCI_KAR_NOTU, yabanciKar, type YabanciKar } from "../../yabanci-rapor";
import { dataMonths } from "./month";
import { monthLabel, num, panelUrl, pctNum } from "./common";

/** Yabancı şubenin ay özeti (Genel bakış ve Gelir-gider'in rakamları) */
export interface YabanciAyOzeti {
  ay: string;
  ayAdi: string;
  durum: "suruyor" | "bitti" | "gelecek";
  /** Tutarların para birimi (ISO kodu) */
  paraBirimi: string;
  /** Şubenin ülkesinin standart KDV oranı (0,16 = %16); bilinmiyorsa null: KDV hariç ciro ve kâr verilmez (ekranlarda da yok) */
  kdvOrani: number | null;
  acikGun: number | null;
  ayinGunSayisi: number;
  /** Ne ciro ne gider varsa null */
  gerceklesen: {
    /** POS cirosu (Z, KDV dahil); girilmemişse null */
    ciroKdvDahil: number | null;
    /** Önceki gün iadeleri (PN05): yalnız iadeli ayda */
    iade?: { belge: number; tutarKdvDahil: number };
    /** Net ciro (KDV dahil) = Z − iade: yalnız iadeli ayda */
    netCiroKdvDahil?: number;
    /** KDV hariç ciro; ciro yoksa ya da ülkenin oranı bilinmiyorsa null */
    ciroKdvHaric: number | null;
    kdv: number | null;
    sabitGiderler: number;
    aylikHarcamalar: number;
    toplamGider: number;
    /**
     * Kayıtlı giderlerle kâr (YABANCI_KAR_ETIKETI; Genel bakış'ın kartıyla aynı sayı). Ciro girilmemiş giderli ayda yalnız
     * giderlerle (eksi gider); ülkenin oranı bilinmiyorsa ya da hesaplanamazsa null
     */
    kar: number | null;
    karMarjiYuzde: number | null;
  } | null;
  /** Ekranın notu: neyin nasıl hesaplandığı, neyin bu şubede olmadığı */
  not: { baslik: string; metin: string };
  uyarilar: string[];
  hesap: string[];
  kaynak: string[];
  veriOlanAylar: string[];
  panelAdresi: string;
  gelirGiderAdresi: string;
}

const STATE = { running: "suruyor", closed: "bitti", future: "gelecek" } as const;

/** JSON okunaklı kalsın: bölünmez boşluk düz boşluk */
const duz = (s: string) => s.replace(/[  ]/g, " ");

/**
 * Ülkenin KDV böleni, oranın ondalığıyla: en az iki, en çok dört ondalık ("1,16"; %16,5'te "1,165"). Motor tam böleni
 * kullanır (engine.ts yabanciPosNet: ÷ (1 + oran)); yazı onu yuvarlamaz
 */
const bolen = (oran: number) => num(1 + oran, 4, 2);

/**
 * Kayıtlı giderlerle kâr (`yabanciKar`) bu cevapta: ülkenin oranı bilinmiyorsa null. Genel bakış kâr kartını, Gelir-gider kâr
 * satırını o zaman hiç çizmez; `yabanciKar` cirosuz ayda eksi gideri verir, burada da verilmez
 */
const karOf = (k: YabanciKar, oran: number | null) => (oran === null ? null : k.kar);

/**
 * Ayın özeti. `yer` notun yeri ("Kenya şubesinde"; src/lib/yabanci-rapor.ts › subeYeri), `para` şubenin para birimi.
 * `brutEkranda`: şubenin ekranı brüt marjı çizer (PN12, mağaza; brutMarjEkranda): cevap onu vermez, not nerede olduğunu söyler
 */
export function yabanciAySummary(model: Model, month: string, ctx: { base: string }, para: ParaBicimi, yer: string, brutEkranda = false): YabanciAyOzeti {
  const t = (v: number | null | undefined) => duz(para.tl(v));
  const d = dashboard(model, month);
  const pm = model.pnlMonth(month);
  const pos = model.posNet(month);
  const k = yabanciKar(pm);
  const oran = model.ds.yabanciKdv?.oran ?? null;
  const info = d.info;
  const label = monthLabel(month);
  const dim = daysInMonth(month);
  const hesap: string[] = [];
  const kaynak: string[] = [];
  const uyarilar: string[] = [];

  let gerceklesen: YabanciAyOzeti["gerceklesen"] = null;
  if (pm.revenue !== null || k.gider !== 0) {
    const iade = pm.revenue !== null && pm.iade ? pm.iade : undefined;
    const kar = karOf(k, oran);
    gerceklesen = {
      ciroKdvDahil: pm.revenue === null ? null : kurus(pm.revenue),
      ...(iade ? { iade: { belge: iade.count, tutarKdvDahil: kurus(iade.total) }, netCiroKdvDahil: sumKurus([pm.revenue!, -iade.total]) } : {}),
      ciroKdvHaric: k.ciro === null ? null : kurus(k.ciro),
      kdv: pos ? kurus(pos.vat) : null,
      sabitGiderler: k.sabit,
      aylikHarcamalar: k.harcama,
      toplamGider: k.gider,
      kar,
      karMarjiYuzde: kar !== null && k.ciro ? pctNum(kar / k.ciro) : null,
    };
    if (kar !== null && k.ciro !== null) hesap.push(`${YABANCI_KAR_ETIKETI} = KDV hariç ciro − kayıtlı giderler = ${t(k.ciro)} − ${t(k.gider)} = ${t(kar)}`);
    if (pm.revenue !== null && iade) {
      hesap.push(`Net ciro (KDV dahil) = POS cirosu ${t(pm.revenue)} − önceki gün iadeleri ${t(iade.total)} (${num(iade.count)} belge) = ${t(sumKurus([pm.revenue, -iade.total]))}`);
    }
    if (pm.revenue !== null && pos && oran !== null) {
      const u = pos.ulke;
      // Ne dökümlü ne oranla gün varsa (günü olmayan kasa dökümü) parça cümlesi boş kalırdı: ayın toplamı cümlesi
      const nasil =
        !u || u.ayToplami || (!u.dokum.gun && !u.oranla.gun)
          ? `${t(pm.revenue)} ÷ ${bolen(oran)} (ayın cirosu tek seferde, ülkenin standart oranı ${oranYazisi(oran)})`
          : [
              u.dokum.gun ? `${num(u.dokum.gun)} gün kasanın KDV dökümünden (ciro ${t(u.dokum.ciro)}, matrah ${t(u.dokum.matrah)})` : null,
              u.oranla.gun ? `${num(u.oranla.gun)} gün ülkenin standart oranıyla (${t(u.oranla.ciro)} ÷ ${bolen(oran)} = ${t(u.oranla.matrah)})` : null,
            ]
              .filter((x): x is string => x !== null)
              .join(" + ");
      const iadeMatrahi = iade && iade.base !== null ? ` − önceki gün iadelerinin matrahı ${t(iade.base)}` : "";
      hesap.push(`KDV hariç ciro = ${nasil}${iadeMatrahi} = ${t(pos.net)}; KDV ${t(pos.vat)}`);
    }
    hesap.push(`Kayıtlı giderler = şubenin sabit giderleri ${t(k.sabit)} + aylık harcamaları ${t(k.harcama)} = ${t(k.gider)}. ${YABANCI_KAR_NOTU}`);
    if (pm.prorationDays > 0 && pm.prorationDays < dim) {
      hesap.push(
        pm.prorationDays === pm.openDays
          ? `Sabit giderler açık güne göre: ${num(pm.openDays)} / ${num(dim)} gün`
          : `Sabit giderler ayın geçen gününe göre (açık gün kasa raporlarından): ${num(pm.prorationDays)} / ${num(dim)} gün`,
      );
    }
  }
  // Ciro girilmemiş ay: giderli ve oran biliniyorsa kâr yalnız giderlerle (Genel bakış'ın kartı ve Gelir-gider'in hücresi
  // aynı sayıyı gösterir), yoksa kâr yok. Ülkenin oranı bilinmiyorsa kâr hiç verilmez (ekranlar kâr kartını çizmez)
  if (pm.revenue === null) {
    const yalnizGider = gerceklesen?.kar !== null && gerceklesen?.kar !== undefined;
    uyarilar.push(`${label} için POS cirosu girilmedi (Satışlar'daki ay bilgisi ya da kasa raporu): ${yalnizGider ? "kâr yalnız kayıtlı giderlerle bulundu, ciro sıfır sayıldı" : "kâr hesaplanmadı"}.`);
  }
  if (oran === null && gerceklesen) uyarilar.push("Şubenin ülkesinin KDV oranı bilinmiyor: KDV hariç ciro ve kâr hesaplanmadı.");

  const ekran = kdvHaricNotu("genel-bakis", yer, para.birim, oran, Boolean(pm.iade), brutEkranda && "ekranda");
  kaynak.push(duz(kasaMonthLine(info, para) ?? "Ciro ve açık gün: Satışlar'a girilen ay bilgisi"));
  if (info?.kasa?.till.missing.length || info?.kasa?.till.closed?.length) kaynak.push(missingSentence(info.kasa.till));
  kaynak.push("Giderler: şubenin kendi sabit giderleri (açık güne göre) ve aylık harcamaları (Gelir-gider)");
  kaynak.push(`Tutarlar ${para.kod || para.birim}; para dönüşümü yok`);

  return {
    ay: month,
    ayAdi: label,
    durum: STATE[d.monthState],
    paraBirimi: para.kod || para.birim,
    kdvOrani: oran,
    acikGun: info?.openDays ?? null,
    ayinGunSayisi: dim,
    gerceklesen,
    not: { baslik: ekran.title, metin: ekran.text },
    uyarilar,
    hesap,
    kaynak,
    veriOlanAylar: dataMonths(model),
    panelAdresi: panelUrl(ctx.base, `/panel?ay=${month}`),
    gelirGiderAdresi: panelUrl(ctx.base, `/panel/gelir-gider?yil=${month.slice(0, 4)}`),
  };
}

/** Yabancı şubenin yıl özeti (Gelir-gider'in yabancı tablosu) */
export interface YabanciYilOzeti {
  yil: number;
  paraBirimi: string;
  /** Şubenin ülkesinin standart KDV oranı; bilinmiyorsa null: KDV hariç ciro ve kâr verilmez (Gelir-gider kâr satırını çizmez) */
  kdvOrani: number | null;
  /** Gelir-gider'in sütunları: bu aya kadar, cirosu, gideri ya da açık günü olan aylar */
  aylar: { ay: string; ayAdi: string; ciroKdvDahil: number | null; ciroKdvHaric: number | null; gider: number; kar: number | null }[];
  /** Ayların toplamı (boş hücre sayılmaz; hepsi boşsa null) */
  toplam: { ciroKdvDahil: number | null; ciroKdvHaric: number | null; gider: number; kar: number | null };
  not: { baslik: string; metin: string };
  hesap: string[];
  kaynak: string[];
  panelAdresi: string;
}

export function yabanciYilSummary(model: Model, year: number, ctx: { base: string }, para: ParaBicimi, yer: string, brutEkranda = false): YabanciYilOzeti {
  const t = (v: number | null | undefined) => duz(para.tl(v));
  const current = model.currentMonth;
  const oran = model.ds.yabanciKdv?.oran ?? null;
  // Gelir-gider'in yabancı tablosuyla aynı sütunlar (src/app/panel/gelir-gider/page.tsx › YabanciGelirGider)
  const aktif = yearMonths(year)
    .map((m) => ({ m, c: model.pnlMonth(m) }))
    .filter(({ m, c }) => m <= current && (c.revenue !== null || c.expenses !== 0 || (c.info?.openDays ?? null) !== null));
  const aylar = aktif.map(({ m, c }) => {
    const k = yabanciKar(c);
    return { ay: m, ayAdi: monthLabel(m), ciroKdvDahil: c.revenue === null ? null : kurus(c.revenue), ciroKdvHaric: k.ciro === null ? null : kurus(k.ciro), gider: k.gider, kar: karOf(k, oran) };
  });
  const topla = (xs: (number | null)[]) => {
    const dolu = xs.filter((v): v is number => v !== null);
    return dolu.length ? sumKurus(dolu) : null;
  };
  const toplam = {
    ciroKdvDahil: topla(aylar.map((a) => a.ciroKdvDahil)),
    ciroKdvHaric: topla(aylar.map((a) => a.ciroKdvHaric)),
    gider: sumKurus(aylar.map((a) => a.gider)),
    kar: topla(aylar.map((a) => a.kar)),
  };
  const iadeli = aktif.some(({ c }) => c.iade);
  const ekran = kdvHaricNotu("gelir-gider", yer, para.birim, oran, iadeli, brutEkranda && "ekranda");
  const hesap = [
    oran !== null
      ? `Her ayın ${YABANCI_KAR_ETIKETI} = KDV hariç ciro (günün kasa KDV dökümünden; dökümü olmayan gün ülkenin oranıyla, ${oranYazisi(oran)}) − şubenin sabit giderleri ve aylık harcamaları`
      : "Ülkenin KDV oranı bilinmediği için KDV hariç ciro ve kâr hesaplanmadı; ciro KDV dahil",
    aylar.length
      ? `${year}: ${num(aylar.length)} ay (${aylar.map((a) => a.ayAdi).join(", ")})${
          toplam.kar !== null && toplam.ciroKdvHaric !== null ? ` → KDV hariç ciro ${t(toplam.ciroKdvHaric)} − gider ${t(toplam.gider)} = ${t(toplam.kar)}` : ""
        }`
      : `${year} yılında cirosu ya da gideri olan ay yok`,
  ];
  return {
    yil: year,
    paraBirimi: para.kod || para.birim,
    kdvOrani: oran,
    aylar,
    toplam,
    not: { baslik: ekran.title, metin: ekran.text },
    hesap,
    kaynak: [
      "Gelir-gider tablosu: ciro Satışlar'daki ay bilgisinden ya da kasa raporlarından, giderler şubenin sabit giderlerinden ve aylık harcamalarından",
      `Tutarlar ${para.kod || para.birim}; para dönüşümü yok`,
    ],
    panelAdresi: panelUrl(ctx.base, `/panel/gelir-gider?yil=${year}`),
  };
}
