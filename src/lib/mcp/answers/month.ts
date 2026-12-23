/*
 * ay_ozeti: bir ayın cirosu, giderleri ve kârı Genel bakış ve Gelir-gider'deki hesapla (dashboard, pnlMonth); yıl
 * verilirse yılın ayları (yearTrend). Saf; tests/claude-araclar.test.ts. Rakamlar ekranlarla aynı yoldan gelir, burada
 * ikinci bir hesap yoktur: yalnız yuvarlanır ve hesap satırlarına yazılır.
 */

import { daysInMonth, uncountedCogsSummary, uncountedCogsText, yearMonths, type Model } from "../../calc/engine";
import { aySonuOf, type AySonu } from "../../calc/ay-sonu";
import { aySonuBreakdown, aySonuHeader, aySonuNotes, cutoffDate, roundTl } from "../../calc/ay-sonu-text";
import { BREAK_EVEN_STANDARD_LABEL } from "../../calc/break-even-label";
import { alerts, dashboard, missingRevenueText, yearTotals, yearTrend } from "../../calc/insights";
import { businessDate } from "../../cash-report";
import { kasaMonthLine, missingSentence } from "../../cash-month";
import { monthKasa, periodKasa } from "../../asilpos/kasa";
import { cleanName, monthLabel, num, panelUrl, pct, pctNum, r2, r2n, tl } from "./common";
import { ANA_PARA_BICIMI } from "@/lib/para";

export interface MonthSummary {
  ay: string;
  ayAdi: string;
  durum: "suruyor" | "bitti" | "gelecek";
  acikGun: number | null;
  ayinGunSayisi: number;
  /**
   * Faturaya göre (Gelir-gider); ne POS cirosu ne online satış varsa null. POS cirosu girilmemişse (yalnız laffogato.net
   * online satışı) ciro, kâr ve marj null, giderler ve online satış durur: panel de o ayın kârını saymaz
   */
  gerceklesen: {
    ciroKdvDahil: number | null;
    ciroKdvHaric: number | null;
    onlineKdvHaric: number | null;
    toplamCiroKdvHaric: number | null;
    malMaliyeti: number;
    malAlimi: number;
    acilisStok: number;
    kapanisStok: number;
    personel: number;
    faturalar: number;
    kira: number;
    genel: number;
    komisyon: number;
    toplamGider: number;
    kar: number | null;
    karMarjiYuzde: number | null;
  } | null;
  /** Reçeteye göre (Genel bakış); satış listesi olmayan ayda null */
  teorik: {
    netSatis: number;
    /** laffogato.net online satışı (netSatis'in içinde, KDV hariç) ve brüt kârı; çekilmemiş ayda null */
    onlineNetSatis: number | null;
    onlineBrutKar: number | null;
    malzeme: number;
    komisyon: number;
    brutKar: number;
    indirim: number;
    sabitGider: number;
    netKar: number;
  } | null;
  /**
   * Yalnız süren ay: Genel bakış ve Gelir-gider'deki Ay sonu tahmini kartıyla aynı hesap (aySonuOf; docs/AY-SONU-TAHMINI.md).
   * Tahminler 100 ₺'ye yuvarlı; "erken"de kâr ve kalan ciro null (başabaş yine olabilir)
   */
  tahmin: {
    durum: "tahmin" | "erken";
    kalite: "iyi" | "az-veri" | null;
    /** Gelir-gider'de sayılan son gün (YYYY-MM-DD) */
    kesimGunu: string;
    kalanGun: number;
    /** Gelir-gider'in bu ayki KÂR / ZARAR'ı (KDV hariç) */
    buguneKadarKar: number;
    aySonuKar: { temkinli: number; orta: number; iyimser: number } | null;
    aySonuCiroKdvHaric: number | null;
    kalanCiroKdvDahil: number | null;
    /** Bu ayın başabaş kasa cirosu (KDV dahil): bugüne kadar yapılan + kalan günlerde kârı sıfırlayan ciro */
    basaBasKdvDahil: number | null;
    /** Kalan günlerde günde en az (KDV dahil); başabaş karşılandıysa 0, gün kalmadıysa ya da hesaplanamazsa null */
    gundeEnAzKdvDahil: number | null;
    /** Tahmine giren kasa günü (son 8 hafta, açılış günü hariç) */
    dayanakGun: number;
    notlar: string[];
  } | null;
  basaBas: { gunlukCiroKdvDahil: number | null; gunlukOrtalama: number | null; ilerlemeYuzde: number | null };
  enCokKazandiran: { ad: string; boy: string; adet: number; kar: number }[];
  uyarilar: string[];
  hesap: string[];
  kaynak: string[];
  veriOlanAylar: string[];
  panelAdresi: string;
  gelirGiderAdresi: string;
}

const STATE = { running: "suruyor", closed: "bitti", future: "gelecek" } as const;

/** Verisi olan aylar: ay bilgisi, satış listesi, fatura, sayım */
export function dataMonths(model: Model): string[] {
  const set = new Set<string>([...model.monthInfo.keys(), ...model.salesMonths]);
  for (const i of model.ds.invoices) set.add(i.date.slice(0, 7));
  for (const c of model.ds.stockCounts) set.add(c.month);
  return [...set].sort();
}

/** KDV böleni, iki ondalıkla ("1,10") */
const kdvText = (rate: number) => num(1 + rate, 2, 2);

/** JSON okunaklı kalsın: bölünmez boşluk düz boşluk (tarihler "20 Kasım") */
const plainSpace = (text: string) => text.replace(/\u00a0/g, " ");

/** `tahmin` alanı: kartın rakamları, tahminler 100 ₺'ye yuvarlı */
function aySonuSummary(a: AySonu): NonNullable<MonthSummary["tahmin"]> {
  const be = a.breakEven;
  return {
    durum: a.state,
    kalite: a.quality,
    kesimGunu: cutoffDate(a),
    kalanGun: a.remaining.days,
    buguneKadarKar: r2(a.todate.profit),
    aySonuKar: a.profit ? { temkinli: roundTl(a.profit.low), orta: roundTl(a.profit.mid), iyimser: roundTl(a.profit.high) } : null,
    aySonuCiroKdvHaric: a.revenueEnd ? roundTl(a.revenueEnd.mid) : null,
    kalanCiroKdvDahil: a.profit && a.remaining.kasa ? roundTl(a.remaining.kasa.mid) : null,
    basaBasKdvDahil: be ? roundTl(be.kasaMonth) : null,
    gundeEnAzKdvDahil: be ? (be.covered ? 0 : be.perDay === null ? null : roundTl(be.perDay)) : null,
    dayanakGun: a.basis.observed,
    notlar: aySonuNotes(a).map((n) => plainSpace(n.title)),
  };
}

/** Ay sonu tahmininin hesap satırları: kartın dökümünün bölümleri (aySonuBreakdown) ve başabaş */
function aySonuHesap(a: AySonu): string[] {
  const out: string[] = [];
  const b = aySonuBreakdown(a);
  if (a.profit && b.groups.length) {
    const parts = b.groups.map((g) => {
      const v = g.rows.reduce((x, row) => x + row.amount, 0);
      return `${g.label} ${v < 0 ? "−" : "+"} ${tl(Math.abs(v))}`;
    });
    out.push(
      `Ay sonu tahmini (${aySonuHeader(a).description}) = ${parts.join(", ")} ≈ ${tl(roundTl(a.profit.mid))} (KDV hariç; temkinli ≈ ${tl(roundTl(a.profit.low))}, iyimser ≈ ${tl(roundTl(a.profit.high))}). Kalan günlerin cirosu her şubenin son 4 haftasındaki aynı günlerin ortancası`,
    );
  }
  const be = a.breakEven;
  if (be) {
    out.push(
      be.covered
        ? `Bu ayın başabaş kasa cirosu ≈ ${tl(roundTl(be.kasaMonth))} (KDV dahil): bugüne kadar ${tl(be.done)} yapıldı, sabit giderler karşılandı`
        : `Bu ayın başabaş kasa cirosu ≈ ${tl(roundTl(be.kasaMonth))} (KDV dahil): bugüne kadar ${tl(be.done)}, kalan ≈ ${tl(roundTl(be.remaining))}${
            be.perDay !== null ? `; kalan ${num(a.remaining.days)} günde günde en az ≈ ${tl(roundTl(be.perDay))}` : ""
          }`,
    );
  }
  return out.map(plainSpace);
}

export function monthSummary(model: Model, month: string, ctx: { base: string; now?: Date }): MonthSummary {
  // Ayın ayarı (docs/AYARLAR.md): KDV, komisyon ve fire sonradan değişse de geçmiş ay kendi değeriyle
  const st = model.settingsAt(month);
  // Ayın kasası (metinler; geçiş günü boşken ve öncesinde ModPOS, sonra AsilPOS; denetim E-39)
  const mk = monthKasa(month, st.asilposGecisGunu);
  const d = dashboard(model, month);
  const pm = model.pnlMonth(month);
  const info = d.info;
  const label = monthLabel(month);
  const dim = daysInMonth(month);
  const hesap: string[] = [];
  const kaynak: string[] = [];
  const uyarilar: string[] = [];

  // Panelin kuralı: POS cirosu girilmemiş ayın kârı sayılmaz (Genel bakış'ta hasRevenue; yıl toplamında yearTotals:
  // Gelir-gider kartları, Genel bakış ve yearSummary aynı). Yalnız laffogato.net online satışı olan ay (her ayın 1'i, kasa raporları gecikince) %100 marjlı ya da
  // faturalar gelince büyük zararda görünmesin: ciro ve kâr null, giderler ve online satış yerinde
  const hasPos = pm.revenue !== null;
  let gerceklesen: MonthSummary["gerceklesen"] = null;
  if (hasPos || pm.site) {
    const total = pm.revenueTotalNet ?? 0;
    gerceklesen = {
      ciroKdvDahil: r2n(pm.revenue),
      ciroKdvHaric: r2n(pm.revenueNet),
      onlineKdvHaric: r2n(pm.site?.total),
      toplamCiroKdvHaric: hasPos ? r2(total) : null,
      malMaliyeti: r2(pm.cogs),
      malAlimi: r2(pm.purchases),
      acilisStok: r2(pm.opening),
      kapanisStok: r2(pm.closing),
      personel: r2(pm.sections.personel),
      faturalar: r2(pm.sections.faturalar),
      kira: r2(pm.sections.kira),
      genel: r2(pm.sections.genel),
      komisyon: r2(pm.sections.komisyon),
      toplamGider: r2(pm.expenses),
      kar: hasPos ? r2(pm.profit) : null,
      karMarjiYuzde: hasPos && total ? pctNum(pm.profit / total) : null,
    };
    if (pm.revenue !== null) {
      const ciroNet = pm.revenueNet ?? 0;
      hesap.push(`Kâr = KDV hariç ciro − giderler = ${tl(total)} − ${tl(pm.expenses)} = ${tl(pm.profit)}`);
      const service = pm.serviceRevenue;
      // AsilPOS'un şubesinin ayında KDV gün gün (engine.ts posNet): AsilPOS günü kendi dökümüyle, öteki günler günün
      // oranıyla, ay günlerin toplamı; ay toplamının formülü o rakamı vermez (Marina Kasım: 30.576,15, ay toplamından ,14)
      const pos = model.posNet(month)?.byDay
        ? `${tl(pm.revenue)} gün gün (AsilPOS günü kendi KDV dökümüyle, öteki günler ÷ ${kdvText(st.kdv)}${service > 0 ? `, hizmet ÷ ${kdvText(st.kdvHizmet)}` : ""}; ay günlerin toplamı)`
        : service > 0
          ? `(${tl(pm.revenue)} − ${tl(service)} hizmet) ÷ ${kdvText(st.kdv)} + ${tl(service)} ÷ ${kdvText(st.kdvHizmet)}`
          : `${tl(pm.revenue)} ÷ ${kdvText(st.kdv)}`;
      // Önceki gün iadeli ay (PN05; engine.ts posNet): iadenin matrahı KDV hariç cirodan düşülmüş; iadesiz ayda cümle bugünkü gibi
      const iade = pm.iade ? ` − önceki gün iadeleri ${tl(pm.iade.total)} (KDV dahil, ${num(pm.iade.count)} belge; matrahı ${tl(pm.iade.base)})` : "";
      hesap.push(`KDV hariç ciro = ${pos}${iade} = ${tl(ciroNet)} (${mk.long}${pm.site ? `; laffogato.net online ${tl(pm.site.total)} ayrıca eklendi, toplam ${tl(total)}` : "; online satış yok"})`);
    } else if (pm.site) {
      hesap.push(`laffogato.net online satışı ${tl(pm.site.total)} (KDV hariç); POS cirosu girilmediği için kâr hesaplanmadı`);
    }
    hesap.push(
      `Giderler = mal maliyeti ${tl(pm.cogs)} + personel ${tl(pm.sections.personel)} + faturalar ${tl(pm.sections.faturalar)} + kira ${tl(pm.sections.kira)} + genel ${tl(pm.sections.genel)} + komisyon ${tl(pm.sections.komisyon)}`,
    );
    hesap.push(`Mal maliyeti = açılış stoğu ${tl(pm.opening)} + alınan mal ${tl(pm.purchases)} − kapanış stoğu ${tl(pm.closing)}`);
    if (pm.prorationDays > 0 && pm.prorationDays < dim) {
      hesap.push(
        pm.prorationDays === pm.openDays
          ? `Sabit giderler açık güne göre: ${num(pm.openDays)} / ${num(dim)} gün`
          : `Sabit giderler ayın geçen gününe göre (açık gün kasa raporlarından): ${num(pm.prorationDays)} / ${num(dim)} gün`,
      );
    }
  } else if (pm.expenses > 0) {
    hesap.push(`Şimdiye kadarki giderler ${tl(pm.expenses)} (ciro girilince kâr hesaplanır)`);
  }
  if (!hasPos) uyarilar.push(`${label} için POS cirosu girilmedi (Satışlar'daki ay bilgisi ya da kasa raporu): faturaya göre kâr hesaplanmadı.`);

  const t = d.theoretical;
  const teorik = t
    ? {
        netSatis: r2(t.netSales),
        // laffogato.net online satışı (KDV hariç, reçeteye göre); çekilmemiş ayda null
        onlineNetSatis: t.online ? r2(t.online.revenue) : null,
        onlineBrutKar: t.online ? r2(t.online.grossProfit) : null,
        malzeme: r2(t.material),
        komisyon: r2(t.commission),
        brutKar: r2(t.grossProfit),
        indirim: r2(t.discountsNet),
        sabitGider: r2(t.fixedTotal),
        netKar: r2(t.netProfit),
      }
    : null;
  if (t) {
    hesap.push(
      `Reçeteye göre net kâr = brüt kâr ${tl(t.grossProfit)} (net satış ${tl(t.netSales)}${
        t.online ? ` = ${mk.short} ${tl(t.posNetSales)} + laffogato.net online ${tl(t.online.revenue)}` : ""
      } − malzeme ${tl(t.material)} − komisyon ${tl(t.commission)}) − indirim ${tl(t.discountsNet)} − sabit gider ${tl(t.fixedTotal)} = ${tl(t.netProfit)}`,
    );
    if (t.listPeriod) {
      hesap.push(
        `Satış listesi ayın ${num(t.listPeriod.of)} gününün ${num(t.listPeriod.days)}'ini kapsıyor (${t.listPeriod.from} – ${t.listPeriod.through}): indirim o günlerin kasa raporlarından, sabit gider ve online satış o günlere düşen payla`,
      );
    }
  } else {
    uyarilar.push(`${label} için ürün satış listesi yok: reçeteye göre kâr hesaplanamadı.`);
  }

  // Ay sonu tahmini yalnız süren ay için (kartla aynı hesap); online kanalda ya da kasası olan şube yokken yok
  const a = month === model.currentMonth ? aySonuOf(model, { today: businessDate(ctx.now ?? new Date()), target: null }) : null;
  const tahmin = a ? aySonuSummary(a) : null;
  if (a) hesap.push(...aySonuHesap(a));
  if (d.breakEvenDaily !== null) {
    const be = d.breakEven;
    const parts = [`${tl(be.standard)} standart aylık sabit gider`];
    if (be.expensesTotal) parts.push(`+ ${tl(be.expensesTotal)} her ay girilen harcamalar`);
    if (be.onlineCover) parts.push(`− ${tl(be.onlineCover.grossProfit)} laffogato.net online brüt kârı (${monthLabel(be.onlineCover.month)})`);
    hesap.push(
      `${BREAK_EVEN_STANDARD_LABEL} = ${parts.length > 1 ? `(${parts.join(" ")})` : parts[0]} ÷ ${pct(d.grossRatio)} brüt kâr oranı ÷ ayda ${num(st.acikGun)} açık gün = ${tl(d.breakEvenDaily)} (KDV dahil; standart bir ayın planlama rakamı, bu ayın kalan günleri için tahmin.gundeEnAzKdvDahil)`,
    );
  }

  // Kaynaklar: ay bilgisi elle mi kasa raporlarından mı (kasa grubu: Month.sources, Month.kasa.till)
  kaynak.push(kasaMonthLine(info, ANA_PARA_BICIMI) ?? "Ciro ve açık gün: Satışlar'a girilen ay bilgisi");
  if (info?.kasa?.till.missing.length || info?.kasa?.till.closed?.length) kaynak.push(missingSentence(info.kasa.till));
  kaynak.push("Giderler: faturalar (Paraşüt ve elle girilen), sabit giderler ve personel açık güne göre, aylık harcamalar (Gelir-gider)");
  kaynak.push(pm.site ? `laffogato.net online satışı ${monthLabel(month)} için çekildi` : "laffogato.net online satışı bu ay için yok");
  if (d.refMonth && d.refMonth !== month) kaynak.push(`Brüt kâr oranı ${monthLabel(d.refMonth)} satış listesinden`);

  if (!model.stockSheet(month).hasData && pm.revenue !== null) uyarilar.push(`${label} sayımı girilmedi: ${uncountedCogsText(pm.cogsMethod)}.`);
  for (const a of alerts(model, month).slice(0, 5)) uyarilar.push(cleanName(a.title, 120));

  return {
    ay: month,
    ayAdi: label,
    durum: STATE[d.monthState],
    acikGun: info?.openDays ?? null,
    ayinGunSayisi: dim,
    gerceklesen,
    teorik,
    tahmin,
    basaBas: { gunlukCiroKdvDahil: r2n(d.breakEvenDaily), gunlukOrtalama: r2n(d.dailyAvg), ilerlemeYuzde: pctNum(d.breakEvenProgress) },
    enCokKazandiran: d.topProducts.map((x) => ({ ad: cleanName(x.p.product.name), boy: x.p.product.size, adet: x.qty, kar: r2(x.profit) })),
    uyarilar,
    hesap,
    kaynak,
    veriOlanAylar: dataMonths(model),
    panelAdresi: panelUrl(ctx.base, `/panel?ay=${month}`),
    gelirGiderAdresi: panelUrl(ctx.base, `/panel/gelir-gider?yil=${month.slice(0, 4)}`),
  };
}

export interface YearSummary {
  yil: number;
  aylar: { ay: string; ayAdi: string; ciroKdvHaric: number; gider: number; kar: number | null; ciroGirildi: boolean }[];
  /** Yalnız cirosu girilmiş aylar (Gelir-gider'in yıl toplamı gibi) */
  toplam: { ciroKdvHaric: number; gider: number; kar: number };
  hesap: string[];
  kaynak: string[];
  panelAdresi: string;
}

export function yearSummary(model: Model, year: number, ctx: { base: string }): YearSummary {
  const rows = yearTrend(model, year);
  const active = rows.filter((r) => r.active);
  // Yıl toplamı Gelir-gider kartlarıyla ve Genel bakış'la aynı kuraldan (yearTotals: bu aya kadar, cirosu girilmiş aylar)
  const yt = yearTotals(model, year);
  const toplam = { ciroKdvHaric: r2(yt.revenueNet), gider: r2(yt.expenses), kar: r2(yt.profit) };
  const months = yearMonths(year);
  const hesap = [
    `Her ayın kârı = KDV hariç ciro (${periodKasa(months, model.settings.asilposGecisGunu).both} + laffogato.net online) − giderler (Gelir-gider)`,
    active.length
      ? `Yıl toplamı cirosu girilmiş ${num(active.length)} ay: ${active.map((r) => monthLabel(r.month)).join(", ")} → ciro ${tl(toplam.ciroKdvHaric)} − gider ${tl(toplam.gider)} = ${tl(toplam.kar)}`
      : `${year} yılında cirosu girilmiş ay yok`,
  ];
  const missing = yt.missingRevenue.map((r) => missingRevenueText(r));
  return {
    yil: year,
    aylar: rows.map((r, i) => ({
      ay: months[i],
      ayAdi: monthLabel(months[i]),
      ciroKdvHaric: r2(r.revenueNet),
      gider: r2(r.expenses),
      kar: r.active ? r2(r.profit) : null,
      ciroGirildi: r.active,
    })),
    toplam,
    hesap,
    kaynak: [
      "Gelir-gider tablosu: ciro Satışlar'daki ay bilgisinden ya da kasa raporlarından, giderler faturalardan ve sabit giderlerden",
      ...(missing.length ? [`Gideri olup cirosu girilmemiş aylar kâra girmedi: ${missing.join("; ")}`] : []),
      ...(yt.uncounted.length ? [`Ay sonu sayımı olmayan aylar: ${uncountedCogsSummary((m) => model.pnlMonth(m).cogsMethod, yt.uncounted)}`] : []),
    ],
    panelAdresi: panelUrl(ctx.base, `/panel/gelir-gider?yil=${year}`),
  };
}
