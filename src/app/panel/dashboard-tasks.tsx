// Genel bakış · "Bu ayın işleri" listesinin saf mantığı (sunucuda, tarayıcıda ve testlerde çalışır; React gerekmez).
// Seçili ay için her ay yapılan işlerin (Yardım › Her ay ne yapmalı?) durumu, bir satırlık açıklaması ve
// ilgili ekranın tam adresi. dashboard-checklist.tsx yalnızca bunları çizer.

import { uncountedCogsText, type CogsMethod, type Model } from "@/lib/calc/engine";
import type { MonthState } from "@/lib/calc/insights";
import { isSummaryRow } from "@/lib/calc/pos-paste";
import type { FieldSource } from "@/lib/calc/types";
import { missingText } from "@/lib/cash-month";
import { CASH_OUT_INVOICES_HREF, cashOutInvoiceDay, pendingCashOutSummary, type InvoiceCashOut } from "@/lib/cash-outs";
import { datasetCategories, isSeparateCategory } from "@/lib/invoice-categories";
import { asilposMonthWarnings, commonListWaitText } from "@/lib/asilpos/sales";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { boyKodu } from "@/lib/dil/birim";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { genelBakisKartMetin } from "@/lib/genel-bakis-kart-metin";
import { kayitliKategori } from "@/lib/harcama-kayit-metin";
import { subeParasi } from "@/lib/para";
import { salesSourceOf, type SalesSource } from "@/lib/sales-source";
import type { UpcomingItem } from "@/lib/reminders";
import { unreachable } from "@/lib/unreachable";

import { countStatus, defaultCountMonth } from "./sayim/logic";

/**
 * - done: yapıldı
 * - todo: yapılmalı (eksik veri, eşleşmeyen satır, yaklaşan ödeme)
 * - warn: sorun var, rakamları bozuyor (toplam satırı, geciken ödeme, Paraşüt hatası, fazla açık gün)
 * - later: henüz zamanı değil (devam eden ya da başlamamış ay)
 */
export type TaskStatus = "done" | "todo" | "warn" | "later";
export type TaskKey = "satis" | "gun" | "fatura" | "harcama" | "su" | "sayim" | "odeme";

export interface MonthTask {
  key: TaskKey;
  title: string;
  status: TaskStatus;
  /** Tek satırlık açıklama: ne durumda, neden önemli */
  detail: string;
  /** İlgili ekranın tam adresi (ay, süzgeç, bölüm) */
  href: string;
  /** Bağlantının kısa adı, ör. "Eşleştir", "Sayım gir" */
  action: string;
}

export interface PaymentFacts {
  overdue: number;
  overdueTotal: number;
  /** Bugün ve yakında (hatırlatma süresi içinde) ödenecekler */
  soon: number;
  soonTotal: number;
  unpaidInvoices: number;
  unpaidTotal: number;
  /**
   * Tedarikçilere açık faturasız borçlar (cari; debtFacts: mahsuptan sonraki net tutar) ve bunlardan gecikmiş ya da
   * yaklaşan listede zaten sayılanlar; yoksa alan yok
   */
  debts?: { count: number; total: number; overdue: number; soon: number };
}

export interface ParasutFacts {
  lastStatus: "ok" | "error" | "running" | null;
  lastRunAt: string | null;
  lastOkAt: string | null;
  message: string | null;
}

export interface MonthTaskFacts {
  month: string;
  state: MonthState;
  dim: number;
  /**
   * `asilpos`: geçiş gününden itibaren ayın kaynağı (src/lib/asilpos/sales.ts asilposMonthStatus): ay AsilPOS'tan mı geliyor,
   * gelen gün sayısı ve Satışlar bandının ilk uyarısı (eksik gün, sayılmayan gün, liste ↔ Z); geçiş günü yoksa yok
   */
  sales: {
    lines: number;
    unmatched: number;
    /**
     * Ayın satılan (satış listesi ya da laffogato.net online) ama reçetesi boş ürünleri, satış adedine göre: maliyetleri
     * ortalama oranla tahmin edilir (denetim E-47); yoksa alan yok
     */
    /** inactive: bunlardan menüde pasif olanlar (eski ayda satılıp kaldırılmış); "Reçete gir" pasifleri de listeler */
    noRecipe?: { count: number; names: string[]; unpriced: number; inactive?: number };
    summaryRows: number;
    refMonth: string | null;
    asilpos?: { source: "gecis" | "asilpos"; days: number; warning: string | null };
    /**
     * Ayın satış kaynağı (src/lib/sales-source.ts salesSourceOf; docs/planlar/ux-sade.md §10): elle yüklenmeyen ayda
     * (AsilPOS, ileride ModPOS bağlantısı) iş "yükle" demez. Yoksa eski kural (AsilPOS ayı elle değil)
     */
    source?: Pick<SalesSource, "kind" | "manual" | "missing">;
    /**
     * "Tümü"de ortak dönemi olmayan ay (bulgu 62): ModPOS'ta kalan bu şubenin listesi yok, ayın satırları liste gelince
     * sayılır (Dataset.commonLists `through` null). İş "AsilPOS … sayılıyor" demez
     */
    commonMissing?: { branch: string };
  };
  /**
   * Ayın etkin açık günü ve cirosu. `source`: elle mi kasa raporlarından mı (yoksa elle sayılır); `till`: ayın kasa
   * raporlarında eksik günler ve ay ortasında başlayıp başlamadığı (raporu olmayan ayda null)
   */
  info: {
    openDays: number | null;
    posRevenue: number | null;
    source?: { openDays: FieldSource; posRevenue: FieldSource };
    till?: { missing: string[]; partialFrom: string | null; pending?: string[] } | null;
  };
  /**
   * count: kafenin faturaları (kafe dışı hariç). review: kontrol bekleyen, henüz onaylanmamış faturalar (Paraşüt
   * eşitlemesi: kategori tahmini, tevkifat, e-faturaya göre değişen tutar); kafe dışı dahil, count'un alt kümesi değil
   */
  invoices: { count: number; goods: number; review?: number };
  /** Ayın SU GİDERİ (Gelir-gider; yoksa null) */
  water: { bill: number | null };
  /**
   * lines: kayıtlı sayım satırı + ek kalem; total: ay sonu stoğu (KDV hariç); counted / listed: sayılan ve sayılacak
   * liste kalemi (sayim/logic.ts countStatus: Stok sayımı ekranı ve Bugün ile aynı kural)
   */
  /** cogsMethod: sayım yokken mal maliyetinin yöntemi (Gelir-gider; engine.ts stockFlow); verilmezse eski kural */
  stock: { lines: number; total: number; counted: number; listed: number; cogsMethod?: CogsMethod | null };
  /** null: ödeme listesi okunamadı */
  payments: PaymentFacts | null;
  /** null: Paraşüt bağlı değil */
  parasut: ParasutFacts | null;
  /** Aylık harcamalar: her ay girilmesi gereken ama girilmemiş kategoriler; girilen kategori sayısı ve toplam */
  expenses?: { missing: string[]; entered: number; total: number };
  /**
   * Ayın kasadan faturalı alımları (denetim E-42, inceleme U4; fişin günü bu ayda): `count` faturası Faturalar'da yok,
   * Aylık harcamalar'a yazılmadı (mal maliyetine, gelir-gidere ve KDV'ye girmedi; `summary` "Migros 2.400,00 ₺ ve 1
   * alım daha"); `duplicates` Aylık harcamalar'a yazılmışken faturası sonradan geldi (iki kez sayılıyor). Okunamadıysa
   * ya da yoksa alan yok
   */
  cashOuts?: { count: number; summary: string; duplicates: number } | null;
}

/** Ödemeler kalemi faturasız borç mu (cari kayıt) */
function isDebt(i: UpcomingItem): boolean {
  switch (i.source) {
    case "cari":
      return true;
    case "invoice":
    case "reminder":
      return false;
    default:
      return unreachable(i.source);
  }
}

/**
 * Faturasız borçların sayısı ve toplamı, Ödemeler listesinin kalemlerinden (loadUpcoming: items + laterInvoices):
 * hesaptaki parayla mahsuptan sonraki net tutar; tamamen karşılananlar listede olmadığı için sayılmaz
 */
export function debtFacts(items: readonly UpcomingItem[]): { count: number; total: number } {
  const cari = items.filter((i) => isDebt(i) && (i.amount ?? 0) > 0.005);
  return { count: cari.length, total: Math.round(cari.reduce((s, i) => s + (i.amount ?? 0), 0) * 100) / 100 };
}

/** Ödemeler & hatırlatıcılar listesinden (loadUpcoming), ödenmemiş faturalardan ve faturasız borçlardan özet */
export function paymentFacts(items: UpcomingItem[], unpaid: { count: number; total: number }, debts: { count: number; total: number } = { count: 0, total: 0 }): PaymentFacts {
  const overdue = items.filter((i) => i.status === "overdue");
  const soon = items.filter((i) => i.status === "today" || i.status === "soon");
  const total = (xs: UpcomingItem[]) => xs.reduce((s, i) => s + (i.amount ?? 0), 0);
  const cari = (xs: UpcomingItem[]) => xs.filter(isDebt).length;
  return {
    overdue: overdue.length,
    overdueTotal: total(overdue),
    soon: soon.length,
    soonTotal: total(soon),
    unpaidInvoices: unpaid.count,
    unpaidTotal: unpaid.total,
    ...(debts.count ? { debts: { ...debts, overdue: cari(overdue), soon: cari(soon) } } : {}),
  };
}

/**
 * Kasadan faturalı alımların seçili aya düşenleri (fişin günü; yoksa kasanın): bekleyenler ve iki kez sayılanlar
 * (src/server/data/cash-out-invoices.ts loadCashOutInvoiceState); ikisi de yoksa null
 */
export function monthCashOuts(
  state: { pending: readonly Pick<InvoiceCashOut, "store" | "amount" | "date" | "receiptDate">[]; duplicates: readonly Pick<InvoiceCashOut, "date" | "receiptDate">[] },
  month: string,
  dil: Dil = "tr",
): MonthTaskFacts["cashOuts"] {
  const inMonth = (r: Pick<InvoiceCashOut, "date" | "receiptDate">) => cashOutInvoiceDay(r).startsWith(month);
  const pending = state.pending.filter(inMonth);
  const duplicates = state.duplicates.filter(inMonth).length;
  return pending.length || duplicates ? { count: pending.length, summary: pendingCashOutSummary(pending, ortakBicim(dil).paraBicimi(subeParasi(null).birim), dil), duplicates } : null;
}

/** Modelden seçili ayın gerçekleri; ödemeler ve Paraşüt sunucuda ayrıca okunur */
export function monthTaskFacts(
  model: Model,
  month: string,
  state: MonthState,
  refMonth: string | null,
  extra: { payments: PaymentFacts | null; parasut: ParasutFacts | null; cashOuts?: MonthTaskFacts["cashOuts"] },
  dil: Dil = "tr",
): MonthTaskFacts {
  const sales = model.monthSales(month);
  const info = model.monthInfo.get(month);
  // Satılan reçetesiz ürünler (satış listesi + online), en çok satılan önce
  const noRecipeQty = new Map<number, number>();
  for (const l of sales.noRecipe) if (l.product) noRecipeQty.set(l.product.product.id, (noRecipeQty.get(l.product.product.id) ?? 0) + l.line.qty);
  for (const x of model.onlineMonth(month)?.noRecipe ?? []) noRecipeQty.set(x.productId, (noRecipeQty.get(x.productId) ?? 0) + x.qty);
  const noRecipeProducts = [...noRecipeQty]
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => model.products.find((p) => p.product.id === id))
    .filter((p) => !!p);
  const noRecipeNames = noRecipeProducts.map((p) => `${p.product.name} · ${boyKodu(p.product.size, dil)}`);
  // Satırı olan ama maliyeti 0 çıkan ürün: reçetesi boş değil, malzemeleri fiyatsız (durumu yine "Reçete yok")
  const unpricedRecipes = noRecipeProducts.filter((p) => p.lines.length > 0).length;
  const pm = model.pnlMonth(month);
  const sheet = model.stockSheet(month);
  // Kafe dışı (karaoke box, ortak hesabı) faturalar kafenin sayısına girmez; kontrol bekleyenler hepsinden
  const monthInvoices = model.ds.invoices.filter((i) => i.date.startsWith(month));
  const cats = datasetCategories(model.ds);
  const invoices = monthInvoices.filter((i) => !isSeparateCategory(cats, i.category));
  const bill = pm.cells.get("manual:su")?.value ?? null;
  // AsilPOS'a geçildiyse ayın kaynağı: Satışlar'ın bandındaki uyarı burada da (yalnız Satışlar'da kalırsa liste yeşil görünürdü)
  const lp = model.ds.asilposSales;
  const st = lp?.months.find((x) => x.month === month) ?? null;
  return {
    month,
    state,
    dim: pm.dim,
    sales: {
      lines: sales.lines.length,
      unmatched: sales.unmatched.filter((l) => !isSummaryRow(l.line.posName)).length,
      ...(noRecipeNames.length
        ? { noRecipe: { count: noRecipeNames.length, names: noRecipeNames, unpriced: unpricedRecipes, inactive: noRecipeProducts.filter((p) => !p.product.active).length } }
        : {}),
      summaryRows: sales.lines.filter((l) => isSummaryRow(l.line.posName)).length,
      refMonth,
      ...(lp && st ? { asilpos: { source: st.source, days: st.asilpos?.days ?? 0, warning: asilposMonthWarnings(st, lp.switchDay, dil)[0] ?? null } } : {}),
      source: (({ kind, manual, missing }) => ({ kind, manual, missing }))(salesSourceOf(month, lp?.switchDay ?? model.settings.asilposGecisGunu, lp, undefined, dil)),
      ...(() => {
        const c = model.ds.commonLists?.find((x) => x.month === month && x.through === null);
        return c ? { commonMissing: { branch: c.branch } } : {};
      })(),
    },
    info: {
      openDays: info?.openDays ?? null,
      posRevenue: info?.posRevenue ?? null,
      source: info?.sources ? { openDays: info.sources.openDays, posRevenue: info.sources.posRevenue } : undefined,
      till: info?.kasa ? { missing: info.kasa.till.missing, partialFrom: info.kasa.till.partialFrom, pending: info.kasa.till.pending ?? [] } : null,
    },
    invoices: { count: invoices.length, goods: model.goodsPurchases(month), review: monthInvoices.filter((i) => i.needsReview).length },
    water: { bill },
    stock: (() => {
      const st = countStatus(sheet);
      return {
        lines: sheet.groups.reduce((n, g) => n + g.lines.filter((l) => l.qty !== null).length, 0) + sheet.extras.length,
        total: sheet.total,
        counted: st.counted,
        listed: st.total,
        cogsMethod: pm.cogsMethod,
      };
    })(),
    expenses: (() => {
      const xs = model.expenseAmounts(month);
      return {
        // Bağlı fatura kategorisinden faturası gelen ay girilmiş sayılır (Aylık harcamalar uyarısıyla aynı kural)
        missing: xs.filter((x) => model.expenseExpected(x.cat, month) && !x.entries && !x.invoices).map((x) => kayitliKategori(x.cat.name, dil)),
        entered: xs.filter((x) => x.total).length,
        total: xs.reduce((a, x) => a + x.total, 0),
      };
    })(),
    ...extra,
  };
}

const later = (state: MonthState) => state !== "closed";

/**
 * "2 satılan ürünün reçetesi boş (Pumpkin Latte · M, Pumpkin Latte · L)": en çok satılan üç ürünün adı ve boyuyla. Biri
 * reçeteli ama malzemeleri fiyatsızsa (maliyeti yine 0) "reçetesi boş ya da malzemesi fiyatsız"
 */
function noRecipeText(n: { count: number; names: string[]; unpriced: number }, dil: Dil = "tr"): string {
  const m = genelBakisKartMetin(dil);
  const { num } = ortakBicim(dil);
  const shown = n.names.slice(0, 3).join(", ");
  const more = n.names.length > 3 ? m.veUrunDaha(num(n.names.length - 3)) : "";
  return m.satilanUrunun(num(n.count), n.unpriced ? m.recetesiBosYaDa : m.recetesiBos, shown, more);
}

/** Seçili ayın işleri, Satışlar → Ödemeler sırasıyla */
export function monthTasks(f: MonthTaskFacts, dil: Dil = "tr"): MonthTask[] {
  const { monthLabel, num, tl, tarihSaat: dateTimeTR, money } = bicim(dil);
  const m = genelBakisKartMetin(dil);
  const ay = f.month;
  const label = monthLabel(ay);
  const ref = f.sales.refMonth && f.sales.refMonth !== ay ? monthLabel(f.sales.refMonth) : null;
  const notStarted = f.state === "future";
  const out: MonthTask[] = [];

  // 1. Satış raporu
  {
    const href = `/panel/satislar?ay=${ay}`;
    const s = f.sales;
    if (s.lines && s.summaryRows) {
      out.push({
        key: "satis",
        title: m.satisRaporu,
        status: "warn",
        detail: m.listedeToplamSatiriUrun(s.summaryRows),
        href: `${href}#satirlar`,
        action: m.satiriSil,
      });
    } else if (s.commonMissing && !s.lines && !notStarted) {
      // "Tümü"de ortak dönem yok (bulgu 62): Marina'nın AsilPOS satırları da ModPOS şubesinin listesi gelince sayılır
      out.push({
        key: "satis",
        title: m.satisRaporu,
        status: f.state === "running" ? "later" : "todo",
        detail: commonListWaitText(ay, s.commonMissing.branch, f.state === "running", dil),
        href,
        action: m.satislariAc,
      });
    } else if (s.asilpos?.warning && !notStarted) {
      // AsilPOS'a geçilen ayda eksik ya da sayılmayan gün, liste ↔ Z farkı: satırlar olsa da ay tamam değil
      out.push({ key: "satis", title: m.satisRaporu, status: "warn", detail: s.asilpos.warning, href, action: m.satislaraBak });
    } else if (s.lines && s.unmatched) {
      const noRecipe = s.noRecipe ? m.ayrica(noRecipeText(s.noRecipe, dil)) : "";
      out.push({
        key: "satis",
        title: m.satisRaporu,
        status: "todo",
        detail: m.posUrunuReceteyleEslesmedi(s.asilpos ? m.satir(num(s.lines)) : m.satirYuklendi(num(s.lines)), num(s.unmatched), noRecipe),
        href: `${href}&durum=eslesmeyen#satirlar`,
        action: m.eslestir,
      });
    } else if (s.lines && s.noRecipe) {
      // Satırlar ürüne bağlı ama ürünün reçetesi boş: maliyeti 0 değil, ortalama oranla tahmini (denetim E-47)
      out.push({
        key: "satis",
        title: m.satisRaporu,
        status: "todo",
        detail: m.satirUrunlereBagliAma(num(s.lines), noRecipeText(s.noRecipe, dil), s.noRecipe.unpriced ? m.receteleriniVeMalzemeFiyatlarini : m.receteleriniGirin),
        // Ürünler pasifleri ?pasif=1 olmadan göstermez: adı geçen pasif ürün listede bulunsun
        // dil-sabit: adres değeri (Ürünler süzgecinin durumu)
        href: `/panel/urunler?${new URLSearchParams({ durum: "Reçete yok", ...(s.noRecipe.inactive ? { pasif: "1" } : {}), ay })}`,
        action: m.receteGir,
      });
    } else if (s.lines) {
      const detail =
        s.asilpos?.source === "asilpos"
          ? m.asilposTanGunGeldi(num(s.asilpos.days), num(s.lines))
          : s.asilpos
            ? m.eskiKasaUrunListesi(num(s.asilpos.days), num(s.lines))
            : m.satirYuklendiHepsiReceteyle(num(s.lines));
      out.push({ key: "satis", title: m.satisRaporu, status: "done", detail, href, action: m.satislariAc });
    } else if (s.source?.kind === "modpos-baglanti") {
      // Eski kasa bağlantısının getirdiği ay (ileride): liste yüklenmez
      out.push({
        key: "satis",
        title: m.satisRaporu,
        status: notStarted || f.state === "running" ? "later" : "todo",
        detail: notStarted ? m.ayBaslamadi : `${s.source.missing}.`,
        href,
        action: m.satislariAc,
      });
    } else if (s.source ? !s.source.manual : s.asilpos?.source === "asilpos") {
      // Ayın tamamı AsilPOS'tan: liste yüklenmez, satırlar gün sonunda gelir
      out.push({
        key: "satis",
        title: m.satisRaporu,
        status: notStarted || f.state === "running" ? "later" : "todo",
        detail: notStarted
          ? m.ayBaslamadi
          : f.state === "running"
            ? m.satislarHerGunSonunda
            : m.buAyaAsilposGun,
        href: notStarted || f.state === "running" ? href : "/panel/ayarlar#asilpos",
        action: notStarted || f.state === "running" ? m.satislariAc : m.asilposABak,
      });
    } else {
      const ratio = ref ? m.karOraniSimdilikSatislarindan(ref) : "";
      out.push({
        key: "satis",
        title: m.satisRaporu,
        status: later(f.state) ? "later" : "todo",
        detail: notStarted
          ? m.ayBaslamadi
          : f.state === "running"
            ? s.asilpos
              ? m.gecisAyiGecisGununden(ratio)
              : m.eskiKasaUrunListesiArtik(ratio)
            : m.eskiKasaUrunListesiYok(ratio),
        href,
        action: m.satislariAc,
      });
    }
  }

  // 2. Açık gün ve POS cirosu (Satışlar › ay bilgileri; boşsa kasa raporlarından)
  {
    const href = `/panel/satislar?ay=${ay}#m-days`;
    const od = f.info.openDays ?? 0;
    const pos = f.info.posRevenue ?? 0;
    const title = m.acikGunVePos;
    const fromKasa = f.info.source?.openDays === "kasa" || f.info.source?.posRevenue === "kasa";
    const missing = f.info.till?.missing ?? [];
    if (od > f.dim) {
      out.push({ key: "gun", title, status: "warn", detail: m.acikGunAyinGun(od, f.dim), href, action: m.duzelt });
    } else if (fromKasa && od > 0 && f.state === "closed" && missing.length) {
      // Kapanmış ayda raporu girilmemiş gün: kasadan gelen açık gün ve ciro eksik kalır (sessizce düzeltilmez)
      out.push({
        key: "gun",
        title,
        status: "warn",
        detail: m.gununKasaRaporuYok(missing.length, missingText(missing, 5, f.info.till?.pending ?? [], dil)),
        href: `/panel/kasa?ay=${ay}`,
        action: m.kasayaBak,
      });
    } else if (fromKasa && od > 0 && pos > 0) {
      out.push({
        key: "gun",
        title,
        status: "done",
        detail:
          f.state === "running"
            ? m.kasaRaporlarindanBuguneKadar(od, tl(pos))
            : m.kasaRaporlarindanGunAcik(od, f.dim, tl(pos)),
        href,
        action: m.ayBilgileri,
      });
    } else if (od > 0 && pos > 0) {
      out.push({
        key: "gun",
        title,
        status: "done",
        detail:
          f.state === "running"
            ? m.buguneKadarGunAcik(od, tl(pos))
            : m.gunAcikPos(od, f.dim, tl(pos)),
        href,
        action: m.ayBilgileri,
      });
    } else if (od > 0) {
      out.push({ key: "gun", title, status: "todo", detail: m.gunAcikGirildiPos(od), href: `/panel/satislar?ay=${ay}#m-pos`, action: m.posCirosunuGir });
    } else {
      out.push({
        key: "gun",
        title,
        status: notStarted ? "later" : "todo",
        detail: notStarted
          ? m.ayBaslamadi
          : f.state === "running"
            ? m.buguneKadarkiAcikGun
            : m.girilmediSabitGiderlerTam,
        href,
        action: m.ayBilgileriniGir,
      });
    }
  }

  // 3. Faturalar (+ Paraşüt)
  {
    const href = `/panel/faturalar?ay=${ay}`;
    const p = f.parasut;
    const sync = p ? (p.lastOkAt ? m.parasutSonEsitleme(dateTimeTR(p.lastOkAt)) : m.parasutHenuzEsitlenmedi) : "";
    if (p?.lastStatus === "error") {
      out.push({
        key: "fatura",
        title: m.faturalar,
        status: "warn",
        detail: m.sonParasutEsitlemesiHata(p.lastRunAt ? ` (${dateTimeTR(p.lastRunAt)})` : "", f.invoices.count ? m.buAyFaturaVar(num(f.invoices.count)) : ""),
        href: "/panel/parasut",
        action: m.parasutEBak,
      });
    } else if (f.invoices.review || f.cashOuts?.count || f.cashOuts?.duplicates) {
      // Kasadan faturalı alımlar (E-42): faturası yokken mal alımı eksik, gider kaydı da varken iki kez sayılıyor;
      // ikisinde de ay kapanmış görünmesin (Bugün'ün Faturalar satırıyla aynı söz)
      const cash = f.cashOuts;
      const parts = [
        // İki sayı ayrı kümelerden (kafe dışı faturalar da kontrol bekleyebilir): "N fatura · M tanesinin" denmez
        f.invoices.review ? m.faturaKontrolBekliyorDogruysa(num(f.invoices.review)) : "",
        cash?.count ? m.kasaAlimiFaturalarDa(num(cash.count), cash.summary) : "",
        cash?.duplicates ? m.kasaAlimiIkiKez(num(cash.duplicates)) : "",
      ].filter(Boolean);
      out.push({
        key: "fatura",
        title: m.faturalar,
        status: "todo",
        detail: `${parts.join(" ")}${f.invoices.count ? m.buAyKafeFaturasi(num(f.invoices.count)) : ""}${sync}`,
        href: cash?.count || cash?.duplicates ? CASH_OUT_INVOICES_HREF : `/panel/faturalar?ay=${ay}&durum=kontrol`,
        action: m.kontrolEt,
      });
    } else if (f.invoices.count) {
      out.push({
        key: "fatura",
        title: m.faturalar,
        status: "done",
        detail: m.faturaMalAlimiKdv(num(f.invoices.count), tl(f.invoices.goods), sync),
        href,
        action: m.faturalariAc,
      });
    } else {
      out.push({
        key: "fatura",
        title: m.faturalar,
        status: later(f.state) ? "later" : "todo",
        detail: notStarted
          ? m.ayBaslamadi2(sync)
          : f.state === "running"
            ? m.buAyHenuzFatura(sync)
            : m.icinFaturaYokFaturaya(label, sync),
        href,
        action: m.faturaEkle,
      });
    }
  }

  // 3b. Aylık harcamalar (reklam, influencer, fatura dışı): yalnız kategori tanımlıysa
  if (f.expenses && (f.expenses.missing.length || f.expenses.entered) && !notStarted) {
    const e = f.expenses;
    const href = `/panel/harcamalar?ay=${ay}`;
    if (e.missing.length) {
      out.push({
        key: "harcama",
        title: m.aylikHarcamalar,
        status: later(f.state) ? "later" : "todo",
        detail: m.icinGirilmediGirilmezseO(e.missing.join(", "), label, e.entered ? m.girilen(tl(e.total)) : ""),
        href,
        action: m.harcamaGir,
      });
    } else {
      out.push({ key: "harcama", title: m.aylikHarcamalar, status: "done", detail: m.kategoriTutar(num(e.entered), tl(e.total)), href, action: m.harcamalariAc });
    }
  }

  // 4. Su faturası (Gelir-gider › SU GİDERİ): sabit gider satırı (su + buz maliyeti reçetelere dağıtılmaz; su fiyatı
  // hesabı 29 Kasım 2026'da kaldırıldı, docs/planlar/modpos-kaldirma.md)
  {
    const href = `/panel/gelir-gider?yil=${ay.slice(0, 4)}&ara=su+gideri`;
    const title = m.suFaturasi;
    if (f.water.bill !== null && f.water.bill > 0) {
      out.push({ key: "su", title, status: "done", detail: m.girildiSabitGider(tl(f.water.bill)), href, action: m.gelirGider });
    } else {
      out.push({
        key: "su",
        title,
        status: later(f.state) ? "later" : "todo",
        detail: later(f.state) ? m.faturaGelinceGelirGider : m.girilmediGelirGiderDeki,
        href,
        action: m.suFaturasiniGir,
      });
    }
  }

  // 5. Ay sonu stok sayımı
  {
    const href = `/panel/sayim?ay=${ay}`;
    const title = m.aySonuStokSayimi;
    // Tamam = listedeki her kalem sayıldı (countStatus); tek satır kaydedilmiş ay "Tamam" değil
    const complete = f.stock.listed > 0 && f.stock.counted >= f.stock.listed;
    if (complete) {
      out.push({ key: "sayim", title, status: "done", detail: m.kalemSayildiDevredenStok(num(f.stock.lines), tl(f.stock.total)), href, action: m.sayimiAc });
    } else if (f.stock.lines) {
      out.push({
        key: "sayim",
        title,
        status: "todo",
        detail: m.yarimKalemSayildiKalanlarin(num(f.stock.counted), num(f.stock.listed)),
        href,
        action: m.sayimiTamamla,
      });
    } else {
      out.push({
        key: "sayim",
        title,
        status: later(f.state) ? "later" : "todo",
        detail: later(f.state)
          ? m.ayinSonGunuKapanistan
          : m.sayimYok(uncountedCogsText(f.stock.cogsMethod ?? null, dil)),
        href,
        action: m.sayimGir,
      });
    }
  }

  // 6. Ödemeler (bugüne göre, aydan bağımsız)
  {
    const href = "/panel/hatirlaticilar";
    const title = m.odemelerBugun;
    const p = f.payments;
    // Faturasız borçlar (cari): gecikmiş ve yaklaşan listede zaten sayılanlar "dahil" diye söylenir (iki kez sayılmaz);
    // geciken ya da yaklaşan yoksa ek olarak "· 2 faturasız borç"
    const debtCount = p?.debts?.count ? m.faturasizBorc(num(p.debts.count), money(p.debts.total)) : "";
    const inside = (n: number | undefined) => (n ? m.faturasizBorcDahil(num(n)) : "");
    if (!p) {
      out.push({ key: "odeme", title, status: "later", detail: m.odemeListesiSuAn, href, action: m.odemeler });
    } else if (p.overdue) {
      out.push({
        key: "odeme",
        title,
        status: "warn",
        detail: m.odemeGeciktiOdendiyseIsaretleyin(num(p.overdue), money(p.overdueTotal), inside(p.debts?.overdue), p.soon ? m.yaklasan(num(p.soon)) : ""),
        href,
        action: m.odemelereBak,
      });
    } else if (p.soon) {
      out.push({ key: "odeme", title, status: "todo", detail: m.yaklasanOdemeGecikenYok(num(p.soon), money(p.soonTotal), inside(p.debts?.soon)), href, action: m.odemelereBak });
    } else {
      out.push({
        key: "odeme",
        title,
        status: "done",
        detail: p.unpaidInvoices
          ? m.gecikenYaDaYaklasan(num(p.unpaidInvoices), money(p.unpaidTotal), debtCount ? ` · ${debtCount}` : "")
          : m.gecikenYaDaYaklasanOdeme(debtCount ? ` · ${debtCount}` : ""),
        href: p.unpaidInvoices ? "/panel/faturalar?durum=odenmedi" : p.debts?.count ? "/panel/hatirlaticilar?kaynak=cari" : href,
        action: p.unpaidInvoices ? m.odenmemisFaturalar : p.debts?.count ? m.faturasizBorclar : m.odemeler,
      });
    }
  }

  return out;
}

/**
 * Genel bakış'ta adreste ay yokken ayın işleri kartının ayı (sahibin kararı, 4 Kasım 2026): ayın ilk 10 gününde biten
 * ayın işleri bitmediyse (`monthOpen`: taskSummary'nin açık iş sayısı, ödemeler hariç) biten ay, yoksa bu ay. Kural
 * sayım sayfasınınkiyle aynı (sayim/logic.ts defaultCountMonth): ay sonu işleri biten ay için yapılır; kartın her
 * bağlantısı bu aya gider. Sayfanın geri kalanı satış listesi olan son ayla açılır (resolveMonth); ay seçilince kart
 * da o ayı gösterir.
 */
export function defaultTaskMonth(now: Date, monthOpen: (month: string) => number): string {
  return defaultCountMonth(now, (m) => monthOpen(m) === 0);
}

/**
 * Genel bakış'ın başındaki ödeme satırı (docs/planlar/ux-sade.md K22): ay listesinden çıkan "Ödemeler · bugün" işinin
 * aynı olgularından. Gecikme varsa kırmızı tek satır (para riski, hiç katlanmaz); liste okunamadıysa nötr satır;
 * yalnız yaklaşan ödeme varsa satır yok ("Yaklaşan ödemeler" kartı zaten gösterir).
 */
export function overdueNotice(p: PaymentFacts | null, dil: Dil = "tr"): { tone: "bad"; risk: "para"; title: string } | { tone: "neutral"; title: string } | null {
  const m = genelBakisKartMetin(dil);
  const { num, money } = bicim(dil);
  if (!p) return { tone: "neutral", title: m.odemeListesiSuAnOkunamadi };
  if (p.overdue) return { tone: "bad", risk: "para", title: m.odemeGecikti(num(p.overdue), money(p.overdueTotal)) };
  return null;
}

/**
 * Özet: kaç iş bitti, kaçı açık; sıradaki iş (önce sorunlar, sonra eksikler).
 * `monthOpen`: ayın rakamlarını etkileyen açık işler. Ödemeler bugüne bağlıdır, ayın kâr/zararını değiştirmez:
 * yalnızca ödeme işi açıksa ay "eksiksiz" sayılır (kart kapanır, özet ödemeyi ayrıca söyler).
 */
export function taskSummary(tasks: MonthTask[]) {
  const count = (s: TaskStatus) => tasks.filter((t) => t.status === s).length;
  const next = tasks.find((t) => t.status === "warn") ?? tasks.find((t) => t.status === "todo") ?? null;
  const open = count("todo") + count("warn");
  const monthOpen = tasks.filter((t) => t.key !== "odeme" && (t.status === "todo" || t.status === "warn")).length;
  return {
    done: count("done"),
    todo: count("todo"),
    warn: count("warn"),
    later: count("later"),
    open,
    monthOpen,
    paymentsOpen: open - monthOpen,
    total: tasks.length,
    allDone: open === 0,
    next,
  };
}

/** Satırın hangi görünümde çizildiği: yalnızca telefonda, yalnızca geniş ekranda ya da ikisinde */
export type ChecklistView = "phone" | "wide" | "all";

export type ChecklistRow = { task: MonthTask; next: boolean; compact: boolean; view: ChecklistView };

/**
 * Telefonda ayın işleri kısa görünür: sıradaki iş (tek birincil eylem) tam kart olarak en üstte, diğer işler tek
 * satır (ad + durum rozeti, açıklama yalnız ekran okuyucuya); tek satırlar sıradaki iş varken "Diğer N iş" düğmesinin
 * arkasındadır (checklistFold). Geniş ekranda bütün kartlar açıklamalarıyla, listedeki sırasıyla görünür.
 * Sıradaki iş listenin başında değilse iki kez yer alır: başta yalnızca telefonda ("phone"), kendi yerinde yalnızca
 * geniş ekranda ("wide"). Böylece DOM sırası (ekran okuyucu, klavye odağı) her iki görünümde de görünen sırayla
 * aynıdır; CSS ile yeniden sıralama yapılmaz. Gizli kopya display: none olduğu için okunmaz, odak almaz.
 * `waiting`: tek satıra inen açık (yapılacak / sorunlu) iş sayısı; arayüz kullanmıyor (düğme yalnız sayıyı söyler),
 * tests/mobil-genel.test.ts için kalır.
 */
export function phoneChecklist(tasks: MonthTask[]) {
  const { next } = taskSummary(tasks);
  // Sıradaki iş zaten ilkse kopya gerekmez
  const lead = next !== null && tasks[0]?.key !== next.key;
  const rows: ChecklistRow[] = tasks.map((task) => {
    const isNext = task.key === next?.key;
    return { task, next: isNext, compact: !isNext, view: isNext && lead ? "wide" : "all" };
  });
  if (lead && next) rows.unshift({ task: next, next: true, compact: false, view: "phone" });
  const compact = rows.filter((r) => r.compact);
  return {
    rows,
    /** Telefonda tek satıra inen iş var mı (ayrıntı düğmesi yalnızca o zaman gösterilir) */
    toggle: compact.length > 0,
    waiting: compact.filter((r) => r.task.status === "todo" || r.task.status === "warn").length,
  };
}

/**
 * Telefonda tek satırlar "Diğer N iş" düğmesinin arkasına yalnız sıradaki iş (tam kart) varken katlanır. Sıradaki iş
 * yoksa (ayda açık iş kalmadı ya da hepsi ay sonuna kaldı) katlanınca kart boş görünürdü: bütün işler tek satır olarak
 * açık, düğme yok. `others`: düğmenin arkasındaki (tek satır) iş sayısı.
 */
export function checklistFold(rows: readonly ChecklistRow[]): { fold: boolean; others: number } {
  const others = rows.filter((r) => r.compact).length;
  return { fold: rows.some((r) => r.next) && others > 0, others };
}
