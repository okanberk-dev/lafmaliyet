import { withRemainder, type BreakdownGroup, type BreakdownRow } from "@/lib/breakdown";
import { posCommissionNote, uncountedCogsText, type Model, type SalesPosCommission } from "@/lib/calc/engine";
import { expensePlanSub, listDaysText, listShareFactor, type DashboardData, type FixedLine, type FixedMonthBreakdown } from "@/lib/calc/insights";
import { numPossessive, type ParaBicimi } from "@/lib/format";
import { monthKasa, salesMonthKasa, type MonthKasa } from "@/lib/asilpos/kasa";
import { dayRangeTR } from "@/lib/asilpos/sales";
import { basabasMetin } from "@/lib/basabas-metin";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { boyKodu } from "@/lib/dil/birim";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { genelBakisDokumMetin } from "@/lib/genel-bakis-dokum-metin";
import { kayitliKategori } from "@/lib/harcama-kayit-metin";
import { kurus } from "@/lib/money";
import { siteGross } from "@/lib/site-sales/calc";

import { pnlRowLabel, sentenceCase } from "./gelir-gider/breakdowns";
import { rowLink } from "./gelir-gider/row-links";
import { productHref } from "./urunler/logic";

/**
 * Genel bakış'taki özet kartlarının dökümü (karta dokununca açılan pencere). Saf fonksiyonlar: sayfa sunucuda
 * `dashboard(model, ay)` sonucundan kurar, kartın gösterdiği rakamla aynı hesap ve aynı ay. Toplamlar kartın
 * rakamını tutar (fark varsa "Diğer" kalemi); oran ve ortalama kartlarında girdiler bilgi satırı olarak yazılır.
 */

/** Kartın dökümü: `StatBreakdown`a olduğu gibi verilir (başlık, açıklama, bölümler, toplam) */
export interface CardBreakdown {
  title: string;
  description: string;
  groups: BreakdownGroup[];
  total?: number;
  totalLabel?: string;
  totalDisplay?: string;
  hideTotal?: boolean;
  order?: "amount" | "given";
  shares?: boolean;
  empty?: string;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** Kuruş altı farklar yok sayılır (kartlardaki kuralla aynı: 1 ₺'den küçük fark yok) */
const differs = (a: number, b: number) => Math.abs(a - b) >= 1;
const safeDiv = (a: number, b: number) => (b ? a / b : 0);
/** "%10": ayarlardaki oran (0,1) yazı olarak */
const rate = (v: number, dil: Dil = "tr") => {
  const { num } = ortakBicim(dil);
  return dil === "tr" ? `%${num(v * 100, 1)}` : `${num(v * 100, 1)}%`;
};

/**
 * Komisyon satırının alt yazısı, kasa kartı olan ayda (SalesPosCommission): ay bitince ya da liste kasaya yetişince
 * Gelir-gider'le aynı tutar; süren ayda liste kısaysa listenin günleri ve Gelir-gider'in tutarı. Kasa kartı yoksa null
 */
export function salesPosSub(spc: SalesPosCommission | null, dil: Dil = "tr"): string | null {
  const m = genelBakisDokumMetin(dil);
  const { money } = bicim(dil);
  if (!spc) return null;
  if (!spc.period) return m.kartSubeninPosOrani;
  return m.kartSubeninPosOraniYemek(dayRangeTR(spc.period.from, spc.period.through, dil), money(spc.month.amount));
}

/** Satış listesinin KDV hariç hesabı: ürünler satış KDV'siyle, HİZMET satırları (karaoke) hizmet KDV'siyle */
const salesNetSub = (model: Model, d: DashboardData, dil: Dil = "tr") =>
  {
  const m = genelBakisDokumMetin(dil);
  const { tl } = bicim(dil);
  return m.kdvDahil1Kdv(tl(d.sales.revenue), rate(model.settingsAt(d.month).kdv, dil), d.sales.serviceRevenue ? m.hizmetPayi(tl(d.sales.serviceRevenue), rate(model.settingsAt(d.month).kdvHizmet, dil)) : "");
};

/**
 * POS cirosunun KDV hariç hesabı (gelir-gider tablosuyla aynı, engine.ts posNet): hizmet payı varsa kendi oranıyla;
 * AsilPOS'un şubesinin ayında gün gün (AsilPOS günü kendi KDV dökümüyle, öteki günler günün oranıyla, ay günlerin toplamı)
 */
const posNetSub = (model: Model, pm: { month: string; revenue: number | null; serviceRevenue: number; iade?: { total: number; base: number | null } }, dil: Dil = "tr") => {
  const m = genelBakisDokumMetin(dil);
  const { tl } = bicim(dil);
  const service = pm.serviceRevenue ? m.hizmetOrani(rate(model.settingsAt(pm.month).kdvHizmet, dil)) : "";
  // Önceki gün iadeli ay (PN05): KDV hariç cirodan iadenin matrahı düşülür (KDV dahil tutarı değil; iadesiz ayda cümle
  // bugünkü gibi). Türkiye'de matrah hep bilinir (oran Ayarlar'dan)
  const iade = pm.iade && pm.iade.base !== null ? m.oncekiGunIadelerininMatrahi(tl(pm.iade.base), tl(pm.iade.total)) : "";
  if (model.posNet(pm.month)?.byDay) return m.posCirosuGunGun(tl(pm.revenue ?? 0), rate(model.settingsAt(pm.month).kdv, dil), service, iade);
  return pm.serviceRevenue
    ? m.posCirosuHizmetKaraoke(tl(pm.revenue ?? 0), tl(pm.serviceRevenue), rate(model.settingsAt(pm.month).kdvHizmet, dil), rate(model.settingsAt(pm.month).kdv, dil), iade)
    : m.posCirosu1Kdv(tl(pm.revenue ?? 0), rate(model.settingsAt(pm.month).kdv, dil), iade);
};
/** Önce en büyük gider (eksi tutarlar) / önce en büyük tutar */
const costFirst = (rows: BreakdownRow[]) => [...rows].sort((a, b) => a.amount - b.amount);
const biggestFirst = (rows: BreakdownRow[]) => [...rows].sort((a, b) => b.amount - a.amount);

/** Gelir-gider satırının adı dökümde: Türkçede tablonun adı; İngilizcede kalıp satırlar katalogdan, yazılan adlar olduğu gibi */
export function dokumSatirAdi(def: Parameters<typeof pnlRowLabel>[0], fixedNames: ReadonlyMap<string, string>, dil: Dil = "tr"): string {
  if (dil === "tr") return pnlRowLabel(def, fixedNames, dil);
  const m = genelBakisDokumMetin(dil);
  const ad = m.satirAdi(def.key);
  if (ad) return ad;
  if (def.key.startsWith("stopaj:")) return m.stopajSatiri;
  if (def.key.startsWith("commission:")) return m.komisyonSatiri(def.key.slice("commission:".length));
  return pnlRowLabel(def, fixedNames, dil);
}

/** "Kart / POS komisyonu" satırının balonu (kasa kartı olan ay): Türkçesi motorun notu */
export function posKomisyonuNotu(spc: SalesPosCommission, dil: Dil = "tr"): string {
  const m = genelBakisDokumMetin(dil);
  const motorun = posCommissionNote(spc);
  return spc.period ? m.posKomisyonuGunler(motorun, dayRangeTR(spc.period.from, spc.period.through, dil), bicim(dil).money(spc.month.amount)) : m.posKomisyonuAyni(motorun);
}

// ---------------------------------------------------------------- Bağlantılar

/**
 * Genel bakış'ın "Kart / POS komisyonu" satış raporunun tahminidir: ciro × komisyon × kartlı oran (yemek kartı dahil).
 * Gelir-gider'in banka POS komisyonu yalnız banka kartı payıyla (denetim E-43); iki rakam kasa raporu olan ayda ayrışır
 */
export const POS_COMMISSION_SALES_NOTE = genelBakisDokumMetin.tr.satisRaporununTahminiKartli;
/**
 * Sürüm 2 (tek kuruş politikası), kasa kartı olmayan ay: Satışlar'ın komisyonu Gelir-gider'in banka POS komisyonunun ciro
 * payıdır, iki rakam eşittir (`model.salesCommissionIsPnl`)
 */
export const POS_COMMISSION_SALES_NOTE_PNL = genelBakisDokumMetin.tr.gelirGiderDekiBanka;

const salesHref = (month: string, durum?: string) => `/panel/satislar?ay=${month}${durum ? `&durum=${durum}#satirlar` : ""}`;
/** Gelir-gider: ayın yılı; telefondaki tek ay görünümü de o ayla açılır (month-view.tsx ile aynı adres) */
const pnlHref = (month: string) => `/panel/gelir-gider?yil=${month.slice(0, 4)}&ay=${month}`;
/**
 * Gider kaleminin kaynağı, Gelir-gider tablosundakiyle aynı (rowLink): personel, sabit gider, aylık harcama, faturalar,
 * komisyon. POS komisyonu ve kaynağı olmayan satırlar Gelir-gider tablosunda (POS komisyonu orada düzeltilir)
 */
function lineHref(key: string, month: string): string {
  return (key === "commission:pos" ? null : rowLink(key, month, {}, "tr")?.href) ?? pnlHref(month);
}

// ---------------------------------------------------------------- Ürün satışları

interface SalesItem {
  key: string;
  label: string;
  href?: string;
  qty: number;
  net: number;
  gross: number;
}

interface SalesBucket {
  key: string;
  label: string;
  note?: string;
  items: Map<string, SalesItem>;
}

/**
 * Ayın satış satırları kategori kategori, kategoride ürün ürün (aynı ürünün POS satırları birleşir). Ürün kartına
 * bağlanmamış satırlar ve hizmetler (karaoke vb.) ayrı bölüm; hepsi birlikte ayın net satışını tutar. `urunlerAcik` false:
 * Ürünler ekranı kişiye kapalı, ürün satırı bağlantısız
 */
function salesBuckets(d: DashboardData, urunlerAcik = true, dil: Dil = "tr"): SalesBucket[] {
  const m = genelBakisDokumMetin(dil);
  const buckets = new Map<string, SalesBucket>();
  for (const l of d.sales.lines) {
    const pc = l.product;
    const where = l.line.isService
      ? { key: "hizmet", label: m.hizmetler, item: `pos:${l.line.posName}`, name: l.line.posName, href: salesHref(d.month, "hizmet") }
      : l.legacy
        ? { key: "eski", label: m.eskiUrunlerTahminiMaliyet, item: `pos:${l.line.posName}`, name: l.line.posName, href: salesHref(d.month, "eski") }
        : l.perakende
        ? { key: "magaza", label: m.magazaUrunleriTahminiMaliyet, item: `pos:${l.line.posName}`, name: l.line.posName, href: salesHref(d.month, "magaza") }
        : !l.matched || !pc
        ? { key: "eslesmeyen", label: m.menuyleEslesmeyen, item: `pos:${l.line.posName}`, name: l.line.posName, href: salesHref(d.month, "eslesmeyen") }
        : {
            key: `kategori:${pc.category?.id ?? 0}`,
            label: pc.category?.name ?? m.kategorisiz,
            item: `urun:${pc.product.id}`,
            name: pc.product.size ? `${pc.product.name} · ${boyKodu(pc.product.size, dil)}` : pc.product.name,
            href: urunlerAcik ? productHref(pc.product.id, d.month) : undefined,
          };
    let b = buckets.get(where.key);
    if (!b) {
      const note =
        where.key === "eslesmeyen"
          ? m.urunKartinaBaglanmamisPos
          : where.key === "eski"
            ? m.menudeOlmayanEskiUrunler
            : undefined;
      b = { key: where.key, label: where.label, note, items: new Map() };
      buckets.set(where.key, b);
    }
    const it = b.items.get(where.item) ?? { key: where.item, label: where.name, href: where.href, qty: 0, net: 0, gross: 0 };
    b.items.set(where.item, { ...it, qty: it.qty + l.line.qty, net: it.net + l.net, gross: it.gross + l.grossProfit });
  }
  return [...buckets.values()];
}

/** Online satışın Gelir-gider'deki üç satırı (KDV hariç), listenin dönemine düşen payla */
function onlineRows(d: DashboardData, dil: Dil = "tr"): BreakdownRow[] {
  const m = genelBakisDokumMetin(dil);
  const { num } = ortakBicim(dil);
  const o = d.theoretical?.online;
  if (!o) return [];
  const share = o.share < 1 ? m.ayinBuguneKadarkiSatisinin(dil === "tr" ? numPossessive(o.share * 100) : num(o.share * 100)) : "";
  const href = pnlHref(d.month);
  return [
    { key: "online:cafe", label: m.kafeOnlineSiteUygulama, sub: m.kdvHaric(share), amount: o.cafe, href },
    { key: "online:shop", label: m.magazaOnline, sub: m.kdvHaric(share), amount: o.shop, href },
    { key: "online:karaoke", label: m.karaokeOnOdemeli, sub: m.kdvHaric(share), amount: o.karaoke, href },
    // Yalnız sıfır olan atlanır: satırlar net satışı kuruşu kuruşuna tutsun
  ].filter((r) => Math.abs(r.amount) >= 0.005);
}

/** Net satış: kategori kategori, ürün ürün (KDV hariç); online satış ayrı bölüm */
export function netSalesBreakdown(model: Model, d: DashboardData, urunlerAcik = true, dil: Dil = "tr"): CardBreakdown {
  const m = genelBakisDokumMetin(dil);
  const { monthLabel, tl, num } = bicim(dil);
  const t = d.theoretical;
  const online = onlineRows(d, dil);
  const mk = salesKasaOf(model, d.month, dil);
  return {
    title: m.netSatis(monthLabel(d.month)),
    description: m.urunSatislari1Kdv(mk.report, rate(model.settingsAt(d.month).kdv, dil), d.sales.serviceRevenue ? m.hizmetSatirlariKaraoke1(rate(model.settingsAt(d.month).kdvHizmet, dil)) : "", tl(d.sales.revenue), urunlerAcik ? m.uruneDokununcaUrunKarti : "", t?.online ? m.laffogatoNetOnlineSatisi : ""),
    groups: t
      ? [
          ...salesBuckets(d, urunlerAcik, dil).map((b) => ({
            key: b.key,
            label: b.label,
            note: b.note,
            rows: [...b.items.values()].map((i) => ({ key: i.key, label: i.label, sub: m.adet(num(i.qty)), amount: i.net, href: i.href })),
          })),
          ...(online.length ? [{ key: "online", label: m.laffogatoNetOnline, note: m.uygulamaVeWebSiparisleri(mk.both), rows: online }] : []),
        ]
      : [],
    total: t?.netSales,
    totalLabel: m.netSatis2,
    empty: m.buAyUrunSatis,
  };
}

/** Brüt kârın üç kalemi: net satış − malzeme / ambalaj − kart / POS komisyonu */
function grossRows(model: Model, d: DashboardData, dil: Dil = "tr"): BreakdownRow[] {
  const m = genelBakisDokumMetin(dil);
  const { tl, num } = bicim(dil);
  const t = d.theoretical!;
  // Ayın ayarı (komisyon): oran sonradan değişse de geçmiş ay kendi değeriyle (docs/AYARLAR.md)
  const st = model.settingsAt(d.month);
  const o = t.online;
  return [
    { key: "net", label: o ? m.netSatis3(salesKasaOf(model, d.month, dil).short) : m.netSatis2, sub: salesNetSub(model, d, dil), amount: t.posNetSales, href: salesHref(d.month) },
    ...(o ? [{ key: "online", label: m.onlineSatisLaffogatoNet, sub: m.kafeMagazaKaraokeKdv, amount: o.revenue, href: pnlHref(d.month) }] : []),
    {
      key: "malzeme",
      label: m.malzemeAmbalaj,
      sub: m.satilanHerUrunRecete(d.sales.unmatched.length || d.sales.noRecipe.length || d.sales.perakende.length
          ? m.ortalamaMaliyetOraniyla([d.sales.unmatched.length ? m.eslesmeyenSatirlar : "", d.sales.noRecipe.length ? m.recetesiBosUrunler : "", d.sales.perakende.length ? m.magazaUrunleri : ""].filter(Boolean).join(m.veAyrac))
          : "", o
          ? `; laffogato.net ${tl(o.material)}${o.estimatedCost > 0 ? m.veMagazaKolileriOrtalama(o.noRecipe ? m.menuyeBagliOlmayanSatirlar : m.menuyeBagliOlmayanSatirlar2, num(o.avgCostRatio * 100, 1)) : ""}`
          : ""),
      amount: -t.material,
    },
    {
      key: "komisyon",
      label: m.kartPosKomisyonu,
      // Kasa kartı olan ayda Gelir-gider'in banka POS komisyonunun kuralı (engine salesPosCommission): ay bitince aynı tutar,
      // süren ayda liste kasa raporlarından kısaysa listenin günleriyle. Yoksa satış raporunun tahmini: kartlı oran yemek
      // kartını da içerir (Gelir-gider'in banka POS komisyonu yalnız banka kartı payıyla)
      sub:
        salesPosSub(model.salesPosCommission(d.month), dil) ??
        (model.salesCommissionIsPnl(d.month)
          ? m.gelirGiderInBanka(rate(st.komisyon, dil), rate(model.bankShareOf(d.month).rate, dil))
          : m.ciroKartliOranYemek(rate(st.komisyon, dil), rate(model.cardShareOf(d.month).rate, dil))),
      amount: -t.commission,
    },
  ];
}

/** Brüt kâr: net satış − malzeme − komisyon; altta (toplama girmeden) aynı kâr kategori kategori */
export function grossProfitBreakdown(model: Model, d: DashboardData, dil: Dil = "tr"): CardBreakdown {
  const m = genelBakisDokumMetin(dil);
  const { tl, pct, monthLabel } = bicim(dil);
  const t = d.theoretical;
  const byCategory = t
    ? biggestFirst([
        ...salesBuckets(d, undefined, dil).map((b) => {
          const items = [...b.items.values()];
          const net = sum(items.map((i) => i.net));
          const gross = sum(items.map((i) => i.gross));
          return { key: b.key, label: b.label, sub: m.netSatisMarj(tl(net), pct(safeDiv(gross, net))), amount: gross };
        }),
        ...(t.online
          ? [{ key: "online", label: m.laffogatoNetOnline, sub: m.netSatisMarj(tl(t.online.revenue), pct(safeDiv(t.online.grossProfit, t.online.revenue))), amount: t.online.grossProfit }]
          : []),
      ])
    : [];
  return {
    title: m.brutKar(monthLabel(d.month)),
    description: m.netSatisMalzemeVe(t ? m.marj(pct(safeDiv(t.grossProfit, t.netSales))) : ""),
    groups: t
      ? [
          { key: "hesap", rows: grossRows(model, d, dil) },
          { key: "kategori", label: m.kategorilereGore, apart: true, rows: byCategory },
        ]
      : [],
    total: t?.grossProfit,
    totalLabel: m.brutKar2,
    order: "given",
    shares: false,
    empty: m.buAyUrunSatis,
  };
}

// ---------------------------------------------------------------- Sabit giderler

/** Kalemin alt satırı: elle düzeltildiyse ya da açık gün oranıyla standarttan farklıysa */
function lineSub(l: FixedLine, f: FixedMonthBreakdown, dil: Dil = "tr"): string | undefined {
  const m = genelBakisDokumMetin(dil);
  const { tl } = bicim(dil);
  if (l.key.startsWith("expense:")) return m.aylikHarcamalarBuAy;
  if (l.overridden) return m.gelirGiderDeElle;
  if (f.basis === "month" && differs(l.computed, l.standard)) {
    return f.prorationBasis === "takvim" ? m.standartAyinGunu(tl(l.standard), f.prorationDays, f.dim) : m.standartGunAcik(tl(l.standard), f.prorationDays, f.dim);
  }
  return undefined;
}

/**
 * Bu ay düşülen sabit giderler, sabit gider grupları (Kira, Personel, Reklam, Diğer, bu aya özel) bölüm bölüm,
 * kalem kalem, eksi tutarla. Her bölüm "Para nereye gitti?" kartındaki tutarı tutar.
 */
function fixedGroups(f: FixedMonthBreakdown, dil: Dil = "tr"): BreakdownGroup[] {
  const m = genelBakisDokumMetin(dil);
  // Süren ayda satış listesi ayın bir kısmını kapsıyorsa kalemler o günlere düşen payla (gruplar da öyle)
  const k = listShareFactor(f);
  const note = f.listShare ? m.ayinTutariGunSatis(f.listShare.days, f.listShare.of) : undefined;
  return f.flow.map((fl) => {
    const rows: BreakdownRow[] =
      fl.key === "extras"
        ? f.manualRows.map((r) => ({ key: r.key, label: dil === "tr" ? sentenceCase(r.label) : r.label, sub: note, amount: -r.amount * k, href: pnlHref(f.month) }))
        : f.lines.filter((l) => l.group === fl.key).map((l) => ({ key: l.key, label: l.label, sub: note ?? lineSub(l, f, dil), amount: -l.value * k, href: lineHref(l.key, f.month) }));
    return { key: `sabit:${fl.key}`, label: fl.label, rows: withRemainder(costFirst(rows), -fl.amount, m.diger, `sabit:${fl.key}:diger`) };
  });
}

/**
 * Standart aylık sabit gider (Sabit giderler + Maaşlar, bir aylık) gruplar satır satır; aylık harcamalar standarda girmez.
 * Toplam her zaman `d.fixedStandardTotal`ı tutar.
 */
function standardRows(d: DashboardData, sign: 1 | -1, dil: Dil = "tr"): BreakdownRow[] {
  const m = genelBakisDokumMetin(dil);
  const f = d.fixedMonth;
  const rows = f.flow
    .filter((fl) => fl.key !== "extras")
    .map((fl) => {
      const names = f.lines
        .filter((l) => l.group === fl.key && !l.key.startsWith("expense:") && l.standard > 0)
        .sort((a, b) => b.standard - a.standard)
        .map((l) => (l.key.startsWith("personnel:") ? m.maasSgk : l.label))
        .filter((n, i, xs) => xs.indexOf(n) === i);
      // Tek kalem grubun adıyla aynıysa ("Kira") alt satır tekrar etmesin ("Para nereye gitti?" kartındaki gibi)
      const same = names.length === 1 && names[0] === fl.label;
      return {
        key: `standart:${fl.key}`,
        label: fl.label,
        sub: names.length && !same ? names.slice(0, 3).join(", ") + (names.length > 3 ? "…" : "") : undefined,
        amount: sign * fl.standard,
        href: fl.key === "personel" ? "/panel/personel" : "/panel/giderler",
      };
    });
  return withRemainder(sign < 0 ? costFirst(rows) : biggestFirst(rows), sign * d.fixedStandardTotal, m.diger, "standart:diger");
}

/**
 * Olağan bir ayın başabaşına standart sabit giderle birlikte giren, her ay girilen harcamalar (Aylık harcamalar,
 * denetim E-13): kategori kategori, tutarın ayıyla. Yoksa grup yok
 */
function expensePlanGroup(d: DashboardData, sign: 1 | -1, dil: Dil = "tr"): BreakdownGroup[] {
  const m = genelBakisDokumMetin(dil);
  const xs = d.breakEven.expenses;
  if (!xs.length) return [];
  const rows: BreakdownRow[] = xs.map((x) => ({
    key: `harcama:${x.cat.id}`,
    label: kayitliKategori(x.cat.name, dil),
    sub: expensePlanSub(x, dil),
    amount: sign * x.amount,
    href: `/panel/harcamalar?ay=${x.from}`,
  }));
  return [{ key: "harcama", label: m.herAyGirilenHarcamalar, rows: sign < 0 ? costFirst(rows) : biggestFirst(rows) }];
}

/** Net kâr / zarar: brüt kâr − indirimler − bu ayın sabit giderleri; karttaki iki karşılaştırma toplamın altında */
export function netProfitBreakdown(model: Model, d: DashboardData, dil: Dil = "tr"): CardBreakdown {
  const m = genelBakisDokumMetin(dil);
  const { monthLabel, num, tl } = bicim(dil);
  const t = d.theoretical;
  if (!t) return { title: m.netKarZarar(monthLabel(d.month)), description: "", groups: [], empty: m.buAyUrunSatis };
  const f = t.fixedBreakdown;
  const compare: BreakdownRow[] = [];
  if (d.actual.hasRevenue) {
    compare.push({
      key: "fatura",
      label: d.profitBasis.invoices ? m.faturayaGoreGelirGider : m.gelirGiderEGore,
      sub: d.profitBasis.invoices ? m.ciroAlinanMalinMaliyeti : m.ciroSubeninSatisindanReceteye,
      amount: d.actual.profit,
      display: tl(d.actual.profit),
      href: pnlHref(d.month),
    });
  }
  return {
    title: m.netKarZarar(monthLabel(d.month)),
    description: m.brutKarIndirimlerO(t.online ? m.laffogatoNetOnlineSatisiDahil : "", t.listPeriod ? m.satisListesiGunleriniKapsiyor(listDaysText(t.listPeriod, dil), t.listPeriod.of, dil === "tr" ? numPossessive(t.listPeriod.days) : num(t.listPeriod.days)) : ""),
    groups: [
      { key: "brut", label: m.brutKar2, rows: grossRows(model, d, dil) },
      {
        key: "indirim",
        label: m.indirimler,
        rows: [
          {
            key: "indirim",
            label: m.yoneticiIndirimleriKdvHaric,
            sub: t.listPeriod ? m.kdvDahil(listDaysText(t.listPeriod, dil), tl(t.listPeriod.discounts)) : m.kdvDahil2(tl(d.info?.discounts ?? 0)),
            amount: -t.discountsNet,
            href: salesHref(d.month),
          },
        ],
      },
      ...fixedGroups(f, dil),
      { key: "karsilastirma", label: m.karsilastirma, apart: true, noSubtotal: true, rows: compare },
    ],
    total: t.netProfit,
    totalLabel: m.netKarZarar2,
    order: "given",
    shares: false,
  };
}

// ---------------------------------------------------------------- Satış listesi olmayan ay

/** Ayın kasası (metinler; denetim E-39): geçiş günü boşken ve öncesinde "Patron (ModPOS)", sonra "AsilPOS" */
const kasaOf = (model: Model, month: string, dil: Dil = "tr") => monthKasa(month, model.settings.asilposGecisGunu, undefined, dil);

/** Ürün satışlarının kasası: geçiş ayında modelin saydığı bölünmeyle (ModPOS listesinin son günü, AsilPOS'un sayılan günleri) */
function salesKasaOf(model: Model, month: string, dil: Dil = "tr") {
  return salesMonthKasa(month, model.settings.asilposGecisGunu, model.ds.asilposSales, dil);
}

/** POS cirosu kartının açıklaması: ModPOS ayında bugünkü metin; AsilPOS (ya da geçiş) ayında gün sonlarının cirosu */
function posRevenueText(mk: MonthKasa, dil: Dil = "tr"): string {
  const m = genelBakisDokumMetin(dil);
  return mk.source === "modpos"
    ? m.eskiKasaCiroRaporu
    : m.gunSonlarininCirosuKdv(mk.long);
}

/**
 * POS cirosu dökümünün laffogato.net bölümü (docs/SITE-SATIS.md): uygulama ve web kafe siparişleri, mağaza kolileri ve
 * ön ödemeli karaoke, KDV dahil. Kasadan geçmediği için POS cirosunun toplamına girmez (`apart`), kendi ara toplamıyla
 * ayrı durur; altında kasada ödenen ve panelden elle girilen siparişler bilgi satırı olur. Ay siteden hiç çekilmediyse
 * bölüm yok (0 değil: docs/SITE-SATIS.md › Kâr-zarar).
 */
function onlineGroups(model: Model, month: string, dil: Dil = "tr"): BreakdownGroup[] {
  const m = genelBakisDokumMetin(dil);
  const { num, tl } = bicim(dil);
  const rec = model.siteSales(month);
  if (!rec) return [];
  const g = siteGross(rec, model.settingsAt(month).kdv, model.settingsAt(month).kdvHizmet);
  const rows: BreakdownRow[] = [
    { key: "kafe", label: m.kafeOnlineSiteUygulama, sub: m.siparis(num(rec.cafe.orders)), amount: rec.cafe.netMinor / 100 },
    { key: "magaza", label: m.magazaOnline, sub: m.siparisKargoDahil(num(rec.shop.orders)), amount: rec.shop.netMinor / 100 },
    { key: "karaoke", label: m.karaokeOnOdemeli, sub: m.rezervasyon(num(rec.karaoke.bookings)), amount: rec.karaoke.netMinor / 100 },
  ];
  const info: BreakdownRow[] = [
    { key: "online-kdv", label: m.bununKdvSi, sub: m.kafeVeMagazaKaraoke(rate(model.settingsAt(month).kdv, dil), rate(model.settingsAt(month).kdvHizmet, dil)), display: tl(g.vat), amount: 0 },
    ...(g.refunded ? [{ key: "online-iade", label: m.iadeEdilen, sub: m.tutardanDusulmus, display: tl(g.refunded), amount: 0 }] : []),
    ...(rec.counter?.orders
      ? [{ key: "online-kasa", label: m.kasadaOdenenUygulamaSiparisi, sub: m.posCirosundaVarEklenmedi, display: tl(rec.counter.netMinor / 100), amount: 0 }]
      : []),
    ...(rec.manual.orders
      ? [{ key: "online-elle", label: m.paneldenElleGirilenSiparis, sub: m.posCirosundaVarEklenmedi, display: tl(rec.manual.netMinor / 100), amount: 0 }]
      : []),
  ];
  return [
    { key: "online", label: m.laffogatoNetOnlineKdv, note: m.kasadanGecmezPosCirosuna, apart: true, rows },
    { key: "online-bilgi", label: m.laffogatoNetAyrintisi, apart: true, noSubtotal: true, rows: info },
  ];
}

/** POS cirosu: KDV hariç ciro + KDV; ayın indirim, ikram ve açık gün bilgisi toplamın altında */
export function posRevenueBreakdown(model: Model, d: DashboardData, dil: Dil = "tr"): CardBreakdown {
  const m = genelBakisDokumMetin(dil);
  const { num, tl, monthLabel } = bicim(dil);
  const pos = d.info?.posRevenue ?? 0;
  // Gelir-gider tablosunun hesabı: hizmet (karaoke) payı varsa kendi KDV oranıyla
  const pm = model.pnlMonth(d.month);
  const net = pm.revenueNet ?? 0;
  const info: BreakdownRow[] = [];
  if (d.info?.openDays) info.push({ key: "gun", label: m.acikGun, display: m.gun(num(d.info.openDays)), amount: 0, href: salesHref(d.month) });
  if (d.info?.discounts) info.push({ key: "indirim", label: m.yoneticiIndirimleri, sub: m.kdvDahilCirodanDusulmus, display: tl(d.info.discounts), amount: 0 });
  // Z toplamından düşülen ödenmez (docs/KASA-RAPORU.md › Ciro ve ödenmez): ciro Patron › Ciro raporuyla aynı kalsın
  const offInPos = d.info?.sources?.posRevenue === "kasa" ? (d.info.kasa?.till.offInPos ?? 0) : 0;
  if (offInPos) info.push({ key: "z-toplami", label: m.zToplamlariOdenmezDahil, sub: m.kasaninHamToplami, display: tl(d.info!.kasa!.till.zTotalSum ?? pos + offInPos), amount: 0 });
  if (d.info?.offRevenue)
    info.push({
      key: "odenmez",
      label: m.odenmezIkram,
      sub: offInPos ? m.kdvDahilCiroyaGirmez : m.kdvDahilCiroyaGirmez2,
      display: offInPos ? `− ${tl(offInPos)}` : tl(d.info.offRevenue),
      amount: 0,
    });
  return {
    title: m.posCirosu(monthLabel(d.month)),
    description: posRevenueText(kasaOf(model, d.month, dil), dil),
    groups: pos
      ? [
          {
            key: "pos",
            rows: [
              { key: "net", label: m.ciroKdvHaric, sub: posNetSub(model, pm, dil), amount: net, href: salesHref(d.month) },
              {
                key: "kdv",
                label: m.kdv(pm.serviceRevenue ? m.ve(rate(model.settingsAt(d.month).kdv, dil), rate(model.settingsAt(d.month).kdvHizmet, dil)) : rate(model.settingsAt(d.month).kdv, dil)),
                // Önceki gün iadeli ayda (PN05) KDV hariç ciro ve KDV iade düşülmüş: POS cirosu (Z) = net + KDV + iade
                amount: pm.iade ? kurus(pos - net - pm.iade.total) : pos - net,
              },
              ...(pm.iade
                ? [{ key: "iade", label: m.oncekiGunIadeleri, sub: m.iadeBelgesiKdvDahil(num(pm.iade.count), tl(kurus(pos - pm.iade.total))), amount: pm.iade.total }]
                : []),
            ],
          },
          ...onlineGroups(model, d.month, dil),
          { key: "bilgi", label: m.ayBilgileri, apart: true, noSubtotal: true, rows: info },
        ]
      : [],
    total: pos,
    totalLabel: m.posCirosuKdvDahil,
    order: "given",
    empty: m.buAyPosCirosu,
  };
}

/** Günlük ortalama ciro (satış listesi yokken): POS cirosu ÷ açık gün */
export function dailyAvgBreakdown(d: DashboardData, dil: Dil = "tr"): CardBreakdown {
  const m = genelBakisDokumMetin(dil);
  const { monthLabel, tl, num } = bicim(dil);
  const openDays = d.info?.openDays ?? 0;
  return {
    title: m.gunlukOrtalamaCiro(monthLabel(d.month)),
    description: m.posCirosuAcikGun(d.monthState === "running" ? m.aySuruyorAcikGun : ""),
    groups:
      d.dailyAvg !== null
        ? [
            {
              key: "hesap",
              noSubtotal: true,
              rows: [
                { key: "pos", label: m.posCirosuKdvDahil, display: tl(d.info?.posRevenue ?? 0), amount: 0, href: salesHref(d.month) },
                { key: "gun", label: d.monthState === "running" ? m.acikGunBuguneKadar : m.acikGun, display: m.gun(num(openDays)), amount: 0 },
              ],
            },
          ]
        : [],
    totalLabel: m.gunlukOrtalamaCiro2,
    totalDisplay: tl(d.dailyAvg),
    order: "given",
    shares: false,
    empty: m.acikGunSayisiGirilince,
  };
}

/** Gelir-gider bölümleri (tablodaki sırayla); satılan mal maliyeti ayrıca */
const pnlSectionsOf = (m: typeof genelBakisDokumMetin.tr) =>
  [
  { key: "personel", label: m.personelGiderleri },
  { key: "faturalar", label: m.faturalar },
  { key: "kira", label: m.kira },
  { key: "genel", label: m.isletmeGenelGiderleri },
  { key: "komisyon", label: m.komisyonGiderleri },
] as const;

/**
 * Bitmiş ayın faturaya göre kâr / zararı, Gelir-gider tablosunun satırlarından: ciro (KDV hariç), satılan mal
 * maliyeti (mal alışları + stok devri) ve bölüm bölüm giderler, eksi tutarla, büyük gider önce. Şube seçiliyken mal
 * maliyeti şubenin satışından reçeteye göre tek satır: işletme geneli faturalar şubenin mal maliyetine yazılmaz (bulgu 64;
 * önceden faturalar satır satır yazılıyor, farkı "Diğer" artı tutarla kapatıyordu).
 */
export function actualProfitBreakdown(model: Model, d: DashboardData, dil: Dil = "tr"): CardBreakdown {
  const m = genelBakisDokumMetin(dil);
  const { tl, monthLabel } = bicim(dil);
  const month = d.month;
  const pm = model.pnlMonth(month);
  const defs = model.pnlRowDefs([month]).filter((r) => r.kind !== "total");
  const value = (key: string) => (pm.cells.get(key)?.value as number | null | undefined) ?? 0;
  // Satır adları Gelir-gider tablosundaki gibi: tedarikçi ve sabit gider adı girildiği gibi, diğerleri cümle düzeninde
  const fixedNames = new Map(model.ds.fixedExpenses.map((f) => [`fixed:${f.id}`, f.name]));
  const rowsOf = (section: string): BreakdownRow[] =>
    defs
      .filter((r) => r.section === section)
      .map((r) => ({ key: r.key, label: dokumSatirAdi(r, fixedNames, dil), sub: r.sub, amount: -value(r.key), href: lineHref(r.key, month) }));
  const cogsRows = !d.profitBasis.invoices
    ? [{ key: "total:cogs", label: m.malMaliyetiReceteyeGore, sub: m.malMaliyetiYontemi(model.pnlValue(pm, "total:cogs").info ?? undefined, uncountedCogsText(pm.cogsMethod, dil)), amount: -pm.cogs, href: `/panel/gelir-gider?yil=${month.slice(0, 4)}` }]
    : withRemainder(
        costFirst([
          ...rowsOf("mal"),
          {
            key: "stock:change",
            label: m.stokDevri,
            sub: m.oncekiAydanDevirAy(tl(pm.opening), tl(pm.closing)),
            amount: -(pm.opening - pm.closing),
            href: `/panel/sayim?ay=${month}`,
          },
        ]),
        -pm.cogs,
        m.digerTablodaAyriSatiri,
        "cogs:other",
      );
  const expenses: BreakdownGroup[] = [
    { key: "cogs", label: m.satilanMalMaliyeti, rows: cogsRows },
    ...pnlSectionsOf(m).map(({ key, label }) => ({
      key,
      label,
      rows: withRemainder(costFirst(rowsOf(key)), -pm.sections[key], m.digerTablodaAyriSatiri, `${key}:other`),
    })),
  ].sort((a, b) => sum(a.rows.map((r) => r.amount)) - sum(b.rows.map((r) => r.amount)));
  const has = d.actual.hasRevenue || d.actual.expenses > 0;
  return {
    title: m.karZarar(monthLabel(month), d.profitBasis.label),
    description: d.profitBasis.invoices
      ? m.gelirGiderTablosundakiSonuc
      : m.gelirGiderTablosundakiSonucKdv,
    groups: has
      ? [
          {
            key: "gelir",
            label: m.gelir,
            rows: [
              { key: "revenueNet", label: m.ciroKdvHaric, sub: posNetSub(model, pm, dil), amount: pm.revenueNet ?? 0, href: salesHref(month) },
              // laffogato.net online satışı (KDV hariç): ay çekildiyse ayrı satırlar (docs/SITE-SATIS.md)
              ...(pm.site
                ? [
                    { key: "site:cafe", label: m.kafeOnlineSiteUygulama, sub: m.laffogatoNetKdvHaric, amount: pm.site.cafe, href: "/panel/gelir-gider" },
                    { key: "site:shop", label: m.magazaOnline, sub: m.laffogatoNetKdvHaric, amount: pm.site.shop, href: "/panel/gelir-gider" },
                    { key: "site:karaoke", label: m.karaokeOnOdemeli, sub: m.laffogatoNetKdvHaric, amount: pm.site.karaoke, href: "/panel/gelir-gider" },
                  ]
                : []),
            ],
          },
          ...expenses,
        ]
      : [],
    total: d.actual.profit,
    totalLabel: m.karZarar2,
    order: "given",
    shares: false,
    empty: m.buAyGelirGider,
  };
}

/**
 * Olağan bir ayda günlük başabaş = standart aylık sabit gider ÷ brüt kâr oranı ÷ ayda açık gün (adı
 * BREAK_EVEN_STANDARD_LABEL; bu ayın kalan günlerinin başabaşı Ay sonu tahmini kartında). Girdiler bilgi satırı, sabit
 * gider grupları satır satır; seçili ayın temposu (günlük ortalama, başabaşa göre) toplamın altında.
 */
export function breakEvenBreakdown(model: Model, d: DashboardData, dil: Dil = "tr"): CardBreakdown {
  const m = genelBakisDokumMetin(dil);
  const { num, tl, pct, monthLabel } = bicim(dil);
  const st = model.settings;
  const bas = basabasMetin(dil);
  const ref = d.refMonth ? model.monthSales(d.refMonth) : null;
  const cover = d.onlineCover;
  const monthly = d.breakEven.monthly;
  const exp = d.breakEven.expensesTotal > 0;
  const progress = d.breakEvenProgress;
  const lp = d.theoretical?.listPeriod;
  const tempo: BreakdownRow[] =
    d.dailyAvg && progress !== null
      ? [
          {
            key: "ortalama",
            label: m.gunlukOrtalamaCiro2,
            sub: d.hasSales ? (lp ? m.satisListesiIndirimOncesi(listDaysText(lp, dil), num(lp.openDays)) : m.satisListesiIndirimOncesiAcik) : m.posCirosuAcikGun2,
            display: tl(d.dailyAvg),
            amount: 0,
          },
          { key: "ilerleme", label: m.basabasaGore, display: pct(progress, 0), amount: 0, tone: progress >= 1 ? "good" : progress > 0.85 ? "warn" : "bad" },
        ]
      : [];
  return {
    title: bas.olaganBirAydaGunluk,
    description: m.olaganBirAydaZarar(exp || cover ? "(" : "", exp ? m.herAyGirilenHarcamalar2 : "", cover ? m.laffogatoNetOnlineSatisin : "", exp || cover ? ")" : "", d.refMonth ? m.brutKarOraniSatislarindan(monthLabel(d.refMonth)) : "", cover ? m.onlineSatisLaffogatoNetSabit(monthLabel(cover.month)) : "", d.breakEven.sharedHidden
        ? m.subeSeciliIsletmeGeneli
        : d.breakEven.shared > 0
          ? m.subeSeciliIsletmeGeneliSabit(tl(d.breakEven.shared))
          : "", bas.buStandartBirAyin),
    groups: [
      { key: "sabit", label: m.standartAylikSabitGider, rows: standardRows(d, 1, dil) },
      ...expensePlanGroup(d, 1, dil),
      {
        key: "hesap",
        label: m.hesap,
        noSubtotal: true,
        rows: [
          {
            key: "oran",
            label: m.brutKarOrani,
            sub: ref ? m.brutKarCiroKdv(monthLabel(ref.month), tl(ref.grossProfit), tl(ref.revenue)) : m.urunSatisRaporuOlan,
            display: pct(d.grossRatio),
            amount: 0,
            tone: ref ? undefined : "warn",
          },
          ...(cover
            ? [
                {
                  key: "online",
                  label: m.laffogatoNetOnlineBrut,
                  sub: m.receteyeGoreSabitGiderden(monthLabel(cover.month)),
                  display: tl(cover.grossProfit),
                  amount: 0,
                  href: pnlHref(cover.month),
                },
              ]
            : []),
          {
            key: "aylik",
            label: bas.olaganBirAydaBasabas,
            sub: m.brutKarOrani2(exp || cover ? "(" : "", exp ? m.sabitGiderAylikHarcamalar : m.sabitGider, cover ? m.laffogatoNetBrutKari : "", exp || cover ? ")" : ""),
            display: tl(monthly),
            amount: 0,
          },
          { key: "gun", label: m.aydaAcikGun, sub: m.subeAyarlari, display: m.gun(num(st.acikGun)), amount: 0, href: "/panel/ayarlar#sube-ayarlari" },
        ],
      },
      { key: "tempo", label: m.temposu(monthLabel(d.month)), apart: true, noSubtotal: true, rows: tempo },
    ],
    totalLabel: bas.olaganBirAydaGunluk,
    totalDisplay: tl(d.breakEvenDaily),
    order: "given",
    shares: false,
  };
}

// ---------------------------------------------------------------- Önceki ay

/**
 * Karttaki büyüme rozetinin karşılığı (rozetin üzerine gelince görünen önceki ay tutarı kartın düğmesinin altında
 * kalır): önceki ayın aynı rakamı ve değişim, toplamın altında ayrı bölüm. Karşılaştırma yoksa döküm aynen döner. Tutar
 * seçili kapsamın para biçimiyle (`para`; P10a: yabancı şubenin kartlarında da kullanılır)
 */
export function withComparison(b: CardBreakdown, c: { month: string; value: number | null | undefined; growth: number | null; basis?: string }, para: ParaBicimi, dil: Dil = "tr"): CardBreakdown {
  const m = genelBakisDokumMetin(dil);
  const { monthLabel, pct } = ortakBicim(dil);
  if (c.growth === null || c.value === null || c.value === undefined || !b.groups.length) return b;
  const g = c.growth;
  return {
    ...b,
    groups: [
      ...b.groups,
      {
        key: "onceki-ay",
        label: m.oncekiAylaKarsilastirma,
        apart: true,
        noSubtotal: true,
        rows: [
          { key: "onceki", label: monthLabel(c.month), sub: c.basis, amount: c.value, display: para.tl(c.value) },
          {
            key: "degisim",
            label: m.degisim,
            display: `${g >= 0.0005 ? "+" : ""}${pct(g, Math.abs(g) >= 1 ? 0 : 1)}`,
            amount: 0,
            tone: g >= 0.0005 ? "good" : g <= -0.0005 ? "bad" : undefined,
          },
        ],
      },
    ],
  };
}
