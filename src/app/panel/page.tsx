import { and, desc, eq, ne } from "drizzle-orm";
import {
  ArrowRight,
  CalendarDays,
  ChartColumn,
  ChartNoAxesColumn,
  ChartScatter,
  Coins,
  Download,
  Flame,
  Percent,
  Receipt,
  Scale,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  Wallet,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { Suspense, type ReactNode } from "react";

import { DailyRevenueBars, YearLineChart } from "@/components/panel/arc-charts";
import { KapaliDosya } from "@/components/panel/kapali-dosya";
import { MonthPicker } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { SalesSourceLine } from "@/components/panel/sales-source-line";
import { tipKapisi } from "@/components/panel/tip-kapisi";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { buttonClass, ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, Well } from "@/components/ui/card";
import { Gauge } from "@/components/ui/gauge";
import { EmptyState, GrowthPill, InfoTip, KeyValue, PageSkeleton, Progress, progressTone, SegmentStrip, Signed, Stat } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { StatBreakdown } from "@/components/ui/stat-breakdown";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { ALL_BRANCHES, BRANCH_PARAM, branchViewNote, type BranchScope } from "@/lib/branches";
import { sharedRecordsNote } from "@/lib/branch-view";
import type { AySonu } from "@/lib/calc/ay-sonu";
import { approx, AY_SONU_STAT_INFO, aySonuBreakdown, aySonuNotes, aySonuTitle, BREAK_EVEN_STANDARD_LABEL, BREAK_EVEN_STANDARD_NOTE, roundTl } from "@/lib/calc/ay-sonu-text";
import { posCommissionNote, shiftMonth, type ProductStatus } from "@/lib/calc/engine";
import {
  alerts,
  dailyChange,
  dashboard,
  listDaysText,
  missingRevenueText,
  unpaidSummary,
  yearTotals,
  yearTrend,
  type DashboardData,
  type MonthState,
  type ProfitBasis,
  type YearTotals as YearTotalsData,
} from "@/lib/calc/insights";
import { priceAlert } from "@/lib/calc/price-impact";
import { monthLabel, monthShort, num, numPossessive, pct, tl } from "@/lib/format";
import { salesMonthKasa } from "@/lib/asilpos/kasa";
import { commonListSourceLine, commonListText } from "@/lib/asilpos/sales";
import { longDateTR } from "@/lib/reminders";
import { sameBranchBasis } from "@/lib/same-branches";
import { salesSourceOf } from "@/lib/sales-source";
import { holdAlert } from "@/lib/price-hold";
import { removedNotice } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { businessDate } from "@/lib/cash-report";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { requireAdmin } from "@/server/auth/dal";
import { areaScope, currentBranchScope, paraKutugu } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { aySonuScopeOf, loadAySonu } from "@/server/data/ay-sonu";
import { availableMonths, loadModel, monthParam, resolveMonth } from "@/server/data/dataset";
import { loadCashOutInvoiceState, scopeCashOutInvoiceState } from "@/server/data/cash-out-invoices";
import { loadAreaCashPlan } from "@/server/data/cash-plan";
import { tillRows } from "@/server/data/cash-reports";
import { loadIcgoruler } from "@/server/data/icgoruler";
import { ensureInsightSummary, insightSummaryOn, loadInsightSummary } from "@/server/icgoru-ozeti";
import { loadPriceAlerts } from "@/server/data/price-alerts";
import { pendingHoldSummary } from "@/server/data/price-holds";
import { loadStockAlert } from "@/server/data/stock-estimate";
import { getDb, schema as s } from "@/server/db";
import { cariAlerts } from "@/lib/cari/match";
import { ANA_PARA_BICIMI } from "@/lib/para";
import { loadUpcoming } from "@/server/notify/digest";
import { parasutAccountForScope } from "@/server/parasut/accounts";
import { isParasutConfigured } from "@/server/parasut/config";

import { AySonuCard } from "./ay-sonu-card";
import { ProfitTargetButton } from "./ay-sonu-hedef";
import { DashboardAlerts } from "./dashboard-alerts";
import { DashboardCashPlan } from "./dashboard-cash-plan";
import { IcgoruKarti } from "./icgoruler-card";
import {
  actualProfitBreakdown,
  breakEvenBreakdown,
  dailyAvgBreakdown,
  grossProfitBreakdown,
  netProfitBreakdown,
  netSalesBreakdown,
  POS_COMMISSION_SALES_NOTE,
  POS_COMMISSION_SALES_NOTE_PNL,
  posRevenueBreakdown,
  withComparison,
  type CardBreakdown,
} from "./dashboard-breakdowns";
import { CategoriesPanel } from "./dashboard-categories";
import { DashboardChecklist } from "./dashboard-checklist";
import { differs, FixedReconcile, fixedBreakdownText } from "./dashboard-fixed";
import { Meter, MoneyFlow, type FlowRow } from "./dashboard-flow";
import { monthDays } from "./dashboard-daily";
import { CountUp } from "./dashboard-number";
import { DashboardPayments } from "./dashboard-payments";
import { DashboardTabs, type DashboardTab } from "./dashboard-tabs";
import { StockAlertCard } from "./stock-alert-card";
import { debtFacts, defaultTaskMonth, monthCashOuts, monthTaskFacts, monthTasks, overdueNotice, paymentFacts, taskSummary, type MonthTask, type ParasutFacts } from "./dashboard-tasks";
import { SystemBanner } from "./system-banner";
import { menuAverages, productHref } from "./urunler/logic";

export const metadata: Metadata = { title: "Genel bakış" };

export default function DashboardPage({ searchParams }: PageProps<"/panel">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path="/panel" title="Genel bakış" description="Yükleniyor…" />
          <PageSkeleton />
        </>
      }
    >
      <DashboardContent searchParams={searchParams} />
    </Suspense>
  );
}

type Theoretical = NonNullable<DashboardData["theoretical"]>;
type YearMonth = ReturnType<typeof yearTrend>[number];

/** Önceki aya göre değişim oranı; karşılaştırılacak değer yoksa ya da 0 ise null */
function growthOf(cur: number | null | undefined, before: number | null | undefined): number | null {
  if (cur === null || cur === undefined || before === null || before === undefined) return null;
  if (!Number.isFinite(cur) || !Number.isFinite(before) || before === 0) return null;
  return (cur - before) / Math.abs(before);
}

/** AkmanOS büyüme rozeti: önceki aya göre % değişim (olumlu limon, olumsuz kırmızı, nötr gri) */
function Change({ g, prevMonth, prevValue, basis }: { g: number | null; prevMonth: string; prevValue: number | null | undefined; basis?: string }) {
  if (g === null) return null;
  return (
    <span className="inline-flex" title={`${monthLabel(prevMonth)}: ${tl(prevValue)}${basis ? ` (${basis})` : ""}`}>
      <GrowthPill value={g}>
        {g >= 0.0005 ? "+" : ""}
        {pct(g, Math.abs(g) >= 1 ? 0 : 1)}
        <span className="sr-only"> ({monthLabel(prevMonth)} ayına göre)</span>
      </GrowthPill>
    </span>
  );
}

/**
 * Ödemeler (liste, hatırlatıcılar, ayarlar); okunamazsa sayfa yine açılır ("Bu ayın işleri" bunu
 * söyler). Şubesiz okuma işletmenindir: nakit planı kartı onu paylaşır (ikinci kez okunmaz). `branch` tek şube
 * verilirse hatırlatıcılar o şubenin ve işletme genelinin olanlarıyla (docs/SUBE.md › Ödemeler; Bugün'deki kartla aynı)
 */
async function loadPayments(branch?: BranchScope): Promise<Awaited<ReturnType<typeof loadUpcoming>> | null> {
  try {
    return await loadUpcoming(undefined, { branch });
  } catch {
    return null;
  }
}

/**
 * Paraşüt bağlıysa son eşitleme; bağlı değilse null. Seçili şubenin Paraşüt hesabının (şube başına hesap; "Tümü":
 * varsayılan hesap) eşitlemesi
 */
async function loadParasut(): Promise<ParasutFacts | null> {
  try {
    const account = await parasutAccountForScope();
    if (!(await isParasutConfigured(account))) return null;
    const db = getDb();
    const runs = s.parasutSyncRuns;
    const [[last], [ok]] = await Promise.all([
      // Tedarikçi geçmişi (tek tedarikçi, elle) eşitleme sayılmaz
      db
        .select({ status: runs.status, startedAt: runs.startedAt, message: runs.message })
        .from(runs)
        .where(and(ne(runs.trigger, "history"), eq(runs.account, account)))
        .orderBy(desc(runs.startedAt))
        .limit(1),
      db
        .select({ startedAt: runs.startedAt, finishedAt: runs.finishedAt })
        .from(runs)
        .where(and(eq(runs.status, "ok"), ne(runs.trigger, "history"), eq(runs.account, account)))
        .orderBy(desc(runs.startedAt))
        .limit(1),
    ]);
    return {
      lastStatus: last?.status ?? null,
      lastRunAt: last?.startedAt.toISOString() ?? null,
      lastOkAt: ok ? (ok.finishedAt ?? ok.startedAt).toISOString() : null,
      message: last?.message ?? null,
    };
  } catch {
    return null;
  }
}

async function DashboardContent({ searchParams }: { searchParams: PageProps<"/panel">["searchParams"] }) {
  await requireAdmin();
  // Ekranın para birimi kapısı (P3; src/lib/ekran-para.ts): Türk lirası olmayan şubede kapalı
  const kapali = await tipKapisi("/panel", { admin: true });
  if (kapali) {
    return (
      <>
        <PageHeader path="/panel" title="Genel bakış" />
        {kapali}
      </>
    );
  }
  const sp = await searchParams;
  const removed = removedNotice(sp.kaldirildi);
  const scope = await currentBranchScope();
  // "Yaklaşan ödemeler" kartı, ayın işlerinin ödeme olguları ve cari uyarıları Ödemeler ve faturalar alanının kapsamıyla
  // (Bugün, zil ve Ödemeler gibi; denetim 21 Kasım #27, şube ayrımı parça 4): şube kipinde o şubenin ve işletme genelinin
  // ödemeleri ve faturaları, firma kipinde ve "Tümü"de bütün şubelerin
  // şube-ayrımı: alan.odemeler
  const paymentsArea = scope === ALL_BRANCHES ? ALL_BRANCHES : await areaScope("odemeler");
  // Modele bağlı olmayan okumalar baştan başlar (G1: önceden modelden sonra sırayla bekleniyordu): kritik stok ve onay
  // bekleyen fiyatlar
  const stockAlertP = loadStockAlert().catch((e: unknown) => {
    console.error("[tahmini-stok]", e);
    return null;
  });
  const holdP = pendingHoldSummary(scope).catch(() => null);
  const [model, upcoming, branchPayments, parasut, cashOutState, till, branchRows] = await Promise.all([
    loadModel(),
    loadPayments(),
    paymentsArea === ALL_BRANCHES ? Promise.resolve(null) : loadPayments(paymentsArea),
    loadParasut(),
    // Kasadan faturalı alımlar (E-42): ayın işlerinde Faturalar'ı açık tutar; seçili şubenin kasasından çıkanlar
    // (docs/SUBE.md › Ödemeler). Okunamazsa liste onsuz
    Promise.all([loadCashOutInvoiceState(), paraKutugu(scope)])
      .then(([state, branches]) => scopeCashOutInvoiceState(state, scope, branches))
      .catch(() => null),
    // Günlük ciro grafiği: ay bilgisinin okuduğu kasa satırları (seçili şubeyle; okunamazsa kart çizilmez)
    tillRows().catch(() => null),
    // Aydan aya rozetler "Tümü"de aynı şubelerle: şubelerin açılış günleri (src/lib/same-branches.ts; okunamazsa ilk verisi)
    listBranches().catch(() => []),
  ]);
  // Dışa aktarım dosyasının kapısı (P6; src/lib/cikti-para.ts): başka para birimli şubede bağlantı yerine metin
  const exportKapali = yabanciKapsamKapali("dosya:/api/export", scope, branchRows);
  // Ekrandaki ödeme listesi (kart, gecikme satırı, ayın işleri): alanın kapsamının (şube kipinde şubenin)
  const shownPayments = paymentsArea === ALL_BRANCHES ? upcoming : branchPayments;
  const month = resolveMonth(sp.ay, model);
  const months = availableMonths(model);
  const d = dashboard(model, month);
  const branchNote = model.ds.branchView ? branchViewNote(model.ds.branchView, { sharedHidden: Boolean(model.ds.sharedCostsHidden) }) : null;
  // "Bu ayın işleri" kartı eşleşmeyen POS ürünlerini ve ödenmemiş faturaları zaten gösterir: uyarılarda tekrarlanmaz
  // (bildirimlerde alerts() olduğu gibi kalır)
  // Hammadde zammı yüzünden fiyatı hedefin altına düşen ürünler (Ürünler sayfasındaki zam bölümüne götürür) ve 6
  // haftalık nakit planı (model ve ödemeler paylaşılır; yüklenemezse kart görünmez, sayfa açılır)
  const priceAlertsP = loadPriceAlerts(model).catch(() => null);
  const [priceAlerts, cashPlan, stockAlert, aySonu] = await Promise.all([
    priceAlertsP,
    // Nakit planı alanı (şube ayrımı parça 4; Nakit planı sayfası gibi): firma kipinde ve "Tümü"de firmanın planı (bütün
    // şubelerin modeli ve ödemeleri; ikinci kez okunmaz), şube kipinde şubenin nakit akışı
    upcoming
      ? Promise.all([
          // şube-ayrımı: alan.nakit
          areaScope("nakit"),
          model.ds.branchView ? null : model,
        ])
          // Şube kipinde alan seçili şubeyse sayfanın şube modeli ve ödemeleri yeniden okunmaz (G1); ödemeler yalnız
          // Ödemeler alanının kapsamı da aynıysa
          .then(([area, firmModel]) =>
            loadAreaCashPlan(area, {
              model: firmModel ?? undefined,
              upcoming,
              own: scope !== ALL_BRANCHES && area === scope ? { scope, model, upcoming: paymentsArea === area ? (branchPayments ?? undefined) : undefined } : undefined,
            }),
          )
          .catch(() => null)
      : null,
    // Kıyas kartı: son kapanmış günün cirosu ve dün / geçen hafta / geçen ay kıyası (seçili şubeyle; okunamazsa çizilmez)
    // Kritik stok (Marina, tahmini; docs/STOK-TAHMINI.md): yalnız Marina ya da "Tümü" seçiliyken okunur, okunamazsa çizilmez
    stockAlertP,
    // Süren ayın ay sonu tahmini (docs/AY-SONU-TAHMINI.md): seçili ay ne olursa olsun bu ayın; online kanalda yok.
    // Hesaplanamazsa kart çizilmez, sayfa açılır
    loadAySonu(model).catch((e: unknown) => {
      console.error("[ay-sonu]", e);
      return null;
    }),
  ]);
  const zam = priceAlerts ? priceAlert(priceAlerts.changes, priceAlerts.actionable, priceAlerts.loss.totalLoss, ANA_PARA_BICIMI) : null;
  // Paraşüt faturasında %40'tan fazla farklı gelen, onay bekleyen fiyatlar (Hammaddeler › Onay bekleyen fiyatlar)
  const hold = holdAlert((await holdP)?.items ?? [], ANA_PARA_BICIMI);
  // Cari hesap: faturası 45 gündür gelmeyen alımlar ve faturası gelmiş olabilecek faturasız alımlar (§6.7). Faturasız
  // borç firmanın ("İşletme geneli"): Ödemeler alanının şube kipinde uyarı yok, firma kipinde ve "Tümü"de var
  const cari = upcoming && paymentsArea === ALL_BRANCHES ? cariAlerts(upcoming.cari) : [];
  const alertItems = [...(hold ? [hold] : []), ...(zam ? [zam] : []), ...cari, ...alerts(model, month).filter((a) => !a.href || !/durum=(eslesmeyen|odenmedi)/.test(a.href))];
  const year = Number(month.slice(0, 4));
  const yearMonths = yearTrend(model, year);
  const trend = yearMonths.filter((x) => x.active);
  // Yıl toplamı Gelir-gider kartlarıyla ve Claude'la aynı kuraldan (bu aya kadar, cirosu girilmiş aylar)
  const yearSum = yearTotals(model, year);
  // Ayın ayarı (docs/AYARLAR.md): KDV, komisyon ve fire sonradan değişse de geçmiş ay kendi değeriyle
  const st = model.settingsAt(month);
  // Ayın günlük cirosu (Arc çubuk grafiği): yalnız ayın POS cirosu kasa raporlarından geliyorsa; günlerin toplamı o ciro
  const days = till && d.info?.sources?.posRevenue === "kasa" ? monthDays(till, month) : [];
  // Ayın kasası (ürün satışlarının metinleri; geçiş günü boşken ve öncesinde "ModPOS", sonra "AsilPOS", geçiş ayında
  // modelin saydığı bölünmeyle; denetim E-39)
  const mk = salesMonthKasa(month, st.asilposGecisGunu, model.ds.asilposSales);

  const t = d.theoretical;
  const purchases = model.goodsPurchases(month);

  // Satışlar'ın banka POS komisyonu (kasa kartı olan ayda; süren ayda listenin günleriyle, metin söyler)
  const salesPos = model.salesPosCommission(month);
  // Süren ayda kısa satış listesi: sabit gider grupları listenin günlerine düşen payla
  const listNote = t?.listPeriod
    ? ` Satış listesi ${listDaysText(t.listPeriod)} (ayın ${t.listPeriod.of} gününün ${numPossessive(t.listPeriod.days)}): tutar o günlere düşen pay.${
        t.listPeriod.short ? ` ${commonListText(month, t.listPeriod.short, t.listPeriod.through)}` : ""
      }`
    : "";
  // "Tümü"nün dönemi şubelerin en kısa listesiyle (bulgu 62): ayın satırları bir şubenin listesi olmadığı için sayılmıyorsa
  const commonMissing = model.ds.commonLists?.find((c) => c.month === month && c.through === null) ?? null;
  // Başlığın kaynak satırı: ortak dönemi olmayan ayda "AsilPOS … itibaren" değil, liste gelince sayıldığı
  const ownSource = salesSourceOf(month, st.asilposGecisGunu, model.ds.asilposSales);
  const salesSource = commonMissing ? { ...ownSource, line: commonListSourceLine(commonMissing.branch) } : ownSource;
  // "Para nereye gitti?": sabit giderin 4 grubu (Kira, Personel, Reklam, Diğer) + varsa bu aya özel giderler; online
  // satış (laffogato.net) net satışın içinde: kâr-zarardaki gibi ModPOS + online
  const waterfall: FlowRow[] = t
    ? [
        {
          label: "Satışlar (net ciro)",
          value: t.netSales,
          // Tek satıra sığsın (telefonda kesilmesin): KDV hariç olduğu kartın başlığında yazar
          sub: t.online ? `${mk.short} ${tl(t.posNetSales)} + laffogato.net ${tl(t.online.revenue)}` : "Ürün satışları ÷ (1 + KDV)",
          info: t.online ? `${mk.report} ${mk.source === "modpos" ? "satış listesi" : "satışları"} ve laffogato.net online satışı (kafe, mağaza, karaoke; Gelir-gider'deki gibi), KDV hariç.` : undefined,
          sign: 1,
        },
        { label: "İndirimler", value: -t.discountsNet, sub: "Yönetici indirimleri (KDV hariç)", sign: -1 },
        { label: "Malzeme + ambalaj", value: -t.material, sub: t.online ? "Satılan her ürün × reçete maliyeti (laffogato.net dahil)" : "Satılan her ürün × reçete maliyeti", sign: -1 },
        {
          label: "Kart / POS komisyonu",
          value: -t.commission,
          // Kasa kartı olan ayda Gelir-gider'in banka POS komisyonunun kuralı (engine salesPosCommission; süren ayda liste kısaysa
          // listenin günleriyle); yoksa satış raporunun ürün başına tahmini (yemek kartı dahil; E-43)
          sub: salesPos
            ? `Kart × şubenin POS oranı (yemek kartı hariç)${salesPos.period ? ", listenin günleri" : ""}`
            : model.salesCommissionIsPnl(month)
              ? `Ciro × %${num(st.komisyon * 100, 1)} × banka kartı payı %${num(model.bankShareOf(month).rate * 100, 1)} (yemek kartı hariç)`
              : `Ciro × %${num(st.komisyon * 100, 1)} × kartlı oran %${num(model.cardShareOf(month).rate * 100, 1)}`,
          info: salesPos ? posCommissionNote(salesPos) : model.salesCommissionIsPnl(month) ? POS_COMMISSION_SALES_NOTE_PNL : POS_COMMISSION_SALES_NOTE,
          sign: -1,
        },
        ...t.fixedFlow.map((l) => ({
          label: l.label,
          value: -l.amount,
          // Tek kalem grubun adıyla aynıysa ("Kira") alt satır tekrar etmesin
          sub: l.items.length === 1 && l.items[0] === l.label ? "" : l.items.join(", "),
          sign: -1,
          info: `${l.hint}${listNote}`,
          edited: l.overridden,
        })),
      ]
    : [];

  const showBreakEven = !!d.dailyAvg && d.breakEvenProgress !== null;

  // Önceki ayla karşılaştırma (aynı metrik, aynı hesap). Süren ayın toplamları tam bir ayla kıyaslanmaz;
  // günlük ortalama iki ayda da aynı temelde (POS ÷ açık gün ya da liste ÷ açık gün) kıyaslanır.
  const prevMonth = shiftMonth(month, -1);
  const prev = dashboard(model, prevMonth);
  const pt = prev.theoretical;
  const fullMonths = d.monthState === "closed";
  const daily = dailyChange(d, prev);
  // "Tümü"de önceki ayın 1'inden sonra açılan şube büyüme sayılmaz (bulgu 65): POS cirosu ve günlük ortalama iki ayda da
  // açık şubelerle, şubeye bölünemeyen rakamların (net satış, brüt ve net kâr) rozeti yok; ipucu yeni şubeyi söyler
  const same = model.ds.branchView ? null : sameBranchBasis(model.monthInfo, month, branchRows);
  const g = same
    ? {
        netSales: null,
        gross: null,
        net: null,
        pos: fullMonths ? (same.pos?.growth ?? null) : null,
        daily: same.daily?.growth ?? null,
      }
    : {
        netSales: t && pt && fullMonths ? growthOf(t.netSales, pt.netSales) : null,
        gross: t && pt && fullMonths ? growthOf(t.grossProfit, pt.grossProfit) : null,
        net: t && pt && fullMonths ? growthOf(t.netProfit, pt.netProfit) : null,
        pos: fullMonths ? growthOf(d.info?.posRevenue, prev.info?.posRevenue) : null,
        daily: daily.growth,
      };
  // Rozetin önceki ay değeri (aynı şubelerle kıyasta o şubelerin)
  const prevPos = same ? same.pos?.prev : prev.info?.posRevenue;
  const prevDaily = same ? same.daily?.prev : daily.previous;
  const changeNote = (x: number | null) => (x !== null ? (same ? same.note : ` Rozet: ${monthLabel(prevMonth)} ayına göre değişim.`) : (same?.noBadge ?? ""));
  const dailyBasis = same
    ? `POS cirosu ÷ açık gün, yalnız ${same.kept.join(", ")}`
    : daily.basis === "pos"
      ? "POS cirosu ÷ açık gün"
      : daily.basis === "list"
        ? "satış listesi ÷ açık gün"
        : undefined;

  // Ayın işleri: satış raporu, ay bilgileri, faturalar, su, sayım (ödemeler işi listeden çıkar, K22: gecikme varsa
  // sayfanın başında tek kırmızı satır; ödemeler zaten Bugün'de, alt menü rozetinde ve "Yaklaşan ödemeler"de)
  const payments = shownPayments
    ? paymentFacts(shownPayments.items, unpaidSummary(model.ds.invoices), debtFacts([...shownPayments.items, ...shownPayments.laterInvoices]))
    : null;
  const taskCache = new Map<string, { state: MonthState; tasks: MonthTask[] }>();
  const tasksOf = (m: string) => {
    let hit = taskCache.get(m);
    if (!hit) {
      const dm = m === month ? d : dashboard(model, m);
      const all = monthTasks(monthTaskFacts(model, m, dm.monthState, dm.refMonth, { payments, parasut, cashOuts: cashOutState ? monthCashOuts(cashOutState, m) : null }));
      hit = { state: dm.monthState, tasks: all.filter((t) => t.key !== "odeme") };
      taskCache.set(m, hit);
    }
    return hit;
  };
  // Kartın ayı: ay seçildiyse o; yoksa ayın ilk 10 gününde işleri bitmemiş biten ay, değilse bu ay (defaultTaskMonth).
  // Sayfanın rakamları satış listesi olan son ayla açılır; kart ve bağlantıları kendi ayını izler
  const taskMonth = monthParam(sp.ay) ?? defaultTaskMonth(new Date(), (m) => taskSummary(tasksOf(m).tasks).monthOpen);
  const { state: taskState, tasks } = tasksOf(taskMonth);
  const paymentNotice = overdueNotice(payments);
  const shownAlerts = alertItems;

  // Reçeteye göre kârın düştüğü sabit gider (süren ayda kısa satış listesinde listenin günlerine düşen pay dahil)
  const fm = t?.fixedBreakdown ?? d.fixedMonth;
  const netTip = t
    ? `Brüt kâr${t.online ? " (laffogato.net online satışı dahil)" : ""} − indirimler (KDV hariç) − o ayın Gelir-gider sabit giderleri (gün oranı + bu aya özel giderler), reçeteye göre.${
        t.listPeriod
          ? ` Satış listesi ${listDaysText(t.listPeriod)} günlerini kapsıyor: indirim o günlerin kasa raporlarından, sabit gider ve laffogato.net online satışı o günlere düşen payla.${
              t.listPeriod.short ? ` ${commonListText(month, t.listPeriod.short, t.listPeriod.through)}` : ""
            }`
          : ""
      }${differs(t.netProfit, t.netProfitStandard) ? ` Sabit gider: ${fixedBreakdownText(fm)}` : ""} ${
        d.profitBasis.invoices
          ? "Faturaya göre değer Gelir-gider tablosundan gelir; stok sayımı olmayan ayda mal maliyeti tahminidir (sayım aralığına dağıtılır ya da reçeteye göre)."
          : "Gelir-gider'e göre değer Gelir-gider tablosundan gelir; şube seçiliyken mal maliyeti şubenin satışından reçeteye göre (faturalar işletme genelinde, şubeye bölünmez)."
      }${changeNote(g.net)}`
    : "";

  const tabs: DashboardTab[] = [
    { value: "kategori", label: "Kategoriler", content: <CategoriesTab d={d} target={st.hedefMaliyet} menu={menuAverageRow(model.products.filter((p) => p.product.active))} /> },
    ...(d.hasSales
      ? [
          {
            value: "karli",
            label: "En kârlı ürünler",
            short: "En kârlı",
            content: (
              <ProductRank
                month={month}
                icon={<Trophy />}
                title="En çok kâr getiren"
                description="Birim kâr × ayın satış adedi; birim kâr bugünkü fiyat ve ayarlarla"
                columns={[{ label: "Satış", numeric: true }, { label: "Toplam kâr", numeric: true }]}
                rows={d.topProducts.map((x) => ({
                  id: x.p.product.id,
                  name: x.p.key,
                  cells: [`${num(x.qty)} adet`, <span key="v" className="font-semibold">{tl(x.profit)}</span>],
                }))}
              />
            ),
          },
          {
            value: "satan",
            label: "En çok satan",
            short: "Çok satan",
            content: (
              <ProductRank
                month={month}
                icon={<Flame />}
                title="En çok satan"
                description="Satış adedine göre"
                columns={[{ label: "Marj", numeric: true }, { label: "Satış", numeric: true }]}
                rows={d.bestSellers.map((x) => ({
                  id: x.p.product.id,
                  name: x.p.key,
                  cells: [pct(x.p.margin), <span key="v" className="font-semibold">{`${num(x.qty)} adet`}</span>],
                }))}
              />
            ),
          },
          {
            value: "zayif",
            label: "En az kârlı",
            short: "Az kârlı",
            content: (
              <ProductRank
                month={month}
                icon={<TrendingDown />}
                title="Satılanlar içinde en düşük marj"
                description="Fiyatını gözden geçirin"
                columns={[{ label: "Durum", bare: true }, { label: "Fiyat", numeric: true }, { label: "Önerilen fiyat", numeric: true }, { label: "Marj", numeric: true }]}
                rows={d.weakest.map((x) => ({
                  id: x.p.product.id,
                  name: x.p.key,
                  cells: [
                    <StatusBadge key="s" status={x.p.status} />,
                    tl(x.p.price),
                    <span key="o" className={cn(x.p.price < x.p.suggestedPrice && "text-bad")}>
                      {tl(x.p.suggestedPrice)}
                    </span>,
                    <span key="v" className="font-semibold">
                      {pct(x.p.margin)}
                    </span>,
                  ],
                }))}
              />
            ),
          },
        ]
      : []),
    { value: "gider", label: "En büyük giderler", short: "Giderler", content: <ExpensesTab month={month} items={d.topExpenses} total={d.breakEven.fixed} expenses={d.breakEven.expensesTotal} /> },
  ];

  return (
    <>
      <PageHeader
        path="/panel"
        title="Genel bakış"
        description={
          <>
            {monthLabel(month)}
            {d.monthState === "running" ? " · devam ediyor" : d.monthState === "future" ? " · başlamadı" : ""}
            {d.info?.openDays ? ` · ${d.info.openDays} açık gün` : ""}
            {d.hasSales ? ` · ${num(d.sales.qty)} ürün satıldı` : ""}
            {t?.listPeriod ? ` · satış listesi ${listDaysText(t.listPeriod)}` : ""}
          </>
        }
        meta={<SalesSourceLine source={salesSource} />}
        actions={
          <>
            <MonthPicker months={months} value={month} />
            {/* Dosya indiren rota: düz bağlantı (istemci yönlendirmesi rotayı iki kez istemesin) */}
            {/* Telefonda kısa ad: ay seçici ile aynı satıra sığar. Dosya ekranın şube seçimiyle (şube kapsamı C P1-9; Ayarlar'daki
                tam yedek seçicisiz, Tümü) */}
            {/* Başka para birimli şubede dosya kapalı (P6): `download` bağlantısı ucun açıklamasını göstermez, metin çizilir */}
            {exportKapali ? (
              <KapaliDosya metin={exportKapali} />
            ) : (
              <a href={`/api/export?ay=${month}&${BRANCH_PARAM}=${encodeURIComponent(scope)}`} download className={buttonClass("secondary")} aria-label={`${monthLabel(month)} çalışma kitabını dışa aktar (.xlsx)`}>
                <Download size={16} aria-hidden="true" />
                <span className="max-[420px]:hidden">Dışa aktar</span>
                <span className="min-[421px]:hidden">Aktar</span>
              </a>
            )}
          </>
        }
      />

      <div className="space-y-4 lg:space-y-6">
        {/* Kaldırılan bölümün eski adresinden gelindi (`?kaldirildi=`, src/lib/roles.ts REMOVED_NOTICES; rolün ana ekranına taşınan not) */}
        {removed ? <Notice tone="neutral" size="sm" live="polite" title={removed.title} text={removed.text} /> : null}
        {/* Günlük işler çalışmadıysa ya da hata verdiyse kırmızı şerit (yalnız canlıda; kendi başına yüklenir) */}
        <Suspense fallback={null}>
          <SystemBanner />
        </Suspense>
        {/* Şube seçili (soldaki seçici): rakamlar o şubenin; ödemeler ve nakit planı işletmenin (docs/SUBE.md) */}
        {branchNote ? (
          <Notice tone="neutral" size="sm" title={branchNote.title}>
            {branchNote.text}
          </Notice>
        ) : null}
        {commonMissing ? <Notice tone="neutral" size="sm" title="Tümü'de satışlar şubelerin ortak döneminden" text={commonListText(month, commonMissing.branch, null)} /> : null}
        {paymentNotice ? (
          <Notice
            {...paymentNotice}
            size={paymentNotice.tone === "neutral" ? "sm" : "md"}
            action={paymentNotice.tone === "bad" ? <NoticeLink href="/panel/hatirlaticilar">Ödemelere bak</NoticeLink> : undefined}
          />
        ) : null}

        {/* 1. Metrikler (AkmanOS statistic-cards: rakam sayılır, yanında önceki aya göre rozet) */}
        <div className={cn("grid grid-cols-2 gap-3 lg:gap-6 xl:grid-cols-4", KPI_LABELS)}>
          {t ? (
            <>
              <StatBreakdown {...withComparison(netSalesBreakdown(model, d), { month: prevMonth, value: pt?.netSales, growth: g.netSales })}>
                {/* Ekranın tek mor vurgusu: ayın cirosu (kit, DESIGN.md §2.1; sayfada ana eylem düğmesi yok) */}
                <Stat
                  compact
                  accent
                  icon={<Receipt />}
                  label="Net satış"
                  info={`${mk.report} ürün satışları ÷ (1 + KDV)${
                    t.online ? " + laffogato.net online satışı (kafe, mağaza, karaoke; KDV hariç, Gelir-gider'deki gibi)" : ""
                  }. Kasanıza kalan gerçek gelir.${changeNote(g.netSales)}`}
                  value={<CountUp value={t.netSales} />}
                  badge={<Change g={g.netSales} prevMonth={prevMonth} prevValue={pt?.netSales} />}
                  sub={
                    // Dar kartta iki satıra iner: satır "·"dan kırılır, ad tutarından ayrılmaz
                    t.online ? (
                      <>
                        <span className="whitespace-nowrap">{`${mk.short} ${tl(t.posNetSales)}`}</span> ·{" "}
                        <span className="whitespace-nowrap">laffogato.net {tl(t.online.revenue)}</span>
                      </>
                    ) : (
                      `${tl(d.sales.revenue)} KDV dahil`
                    )
                  }
                />
              </StatBreakdown>
              <StatBreakdown {...withComparison(grossProfitBreakdown(model, d), { month: prevMonth, value: pt?.grossProfit, growth: g.gross })}>
                <Stat
                  compact
                  icon={<Coins />}
                  label="Brüt kâr"
                  info={`Net satış − malzeme/ambalaj − POS komisyonu${t.online ? " (laffogato.net online satışı reçeteye göre malzemesiyle dahil)" : ""}. Kira ve personel öncesi kâr.${changeNote(g.gross)}`}
                  value={<CountUp value={t.grossProfit} />}
                  badge={<Change g={g.gross} prevMonth={prevMonth} prevValue={pt?.grossProfit} />}
                  sub={`Marj ${pct(t.grossProfit / t.netSales)} · kira ve personel öncesi`}
                />
              </StatBreakdown>
              <StatBreakdown {...withComparison(netProfitBreakdown(model, d), { month: prevMonth, value: pt?.netProfit, growth: g.net })}>
                <Stat
                  compact
                  icon={t.netProfit < 0 ? <TrendingDown /> : <TrendingUp />}
                  label="Net kâr / zarar"
                  info={netTip}
                  value={<CountUp value={t.netProfit} />}
                  badge={<Change g={g.net} prevMonth={prevMonth} prevValue={pt?.netProfit} />}
                  tone={t.netProfit < 0 ? "bad" : "good"}
                  sub={
                    <>
                      {/* Standart aylık sabit giderle net kâr (her ay aynı sabit gider; o ayın Gelir-gider'inden farklıysa) */}
                      {differs(t.netProfit, t.netProfitStandard) ? (
                        <span className="flex flex-wrap items-center gap-x-1.5">
                          Standart sabit giderle:
                          <Signed value={t.netProfitStandard} className="whitespace-nowrap">
                            {tl(t.netProfitStandard)}
                          </Signed>
                          <InfoTip text={fixedBreakdownText(fm)} />
                        </span>
                      ) : null}
                      {d.actual.hasRevenue ? (
                        <span className="block">
                          {d.profitBasis.title}:{" "}
                          <Signed value={d.actual.profit} className="whitespace-nowrap">
                            {tl(d.actual.profit)}
                          </Signed>
                        </span>
                      ) : null}
                    </>
                  }
                />
              </StatBreakdown>
            </>
          ) : (
            <>
              <StatBreakdown {...withComparison(posRevenueBreakdown(model, d), { month: prevMonth, value: prevPos, growth: g.pos, basis: same ? `yalnız ${same.kept.join(", ")}` : undefined })}>
                <Stat
                  compact
                  icon={<Receipt />}
                  label="POS cirosu (KDV dahil)"
                  info={g.pos !== null ? changeNote(g.pos).trim() : undefined}
                  value={<CountUp value={d.info?.posRevenue ?? null} />}
                  badge={<Change g={g.pos} prevMonth={prevMonth} prevValue={prevPos} basis={same ? `yalnız ${same.kept.join(", ")}` : undefined} />}
                  sub={d.info?.openDays ? `${d.info.openDays} günde${d.info.sources?.posRevenue === "kasa" ? " · kasa raporlarından" : ""}` : null}
                />
              </StatBreakdown>
              <StatBreakdown {...withComparison(dailyAvgBreakdown(d), { month: prevMonth, value: prevDaily, growth: g.daily, basis: dailyBasis })}>
                <Stat
                  compact
                  icon={<CalendarDays />}
                  label="Günlük ortalama ciro"
                  info={`POS cirosu ÷ açık gün (KDV dahil).${g.daily !== null ? (same ? same.note : ` Rozet: ${monthLabel(prevMonth)} ayına göre, iki ayda da ${dailyBasis}.`) : (same?.noBadge ?? "")}`}
                  value={<CountUp value={d.dailyAvg} />}
                  badge={<Change g={g.daily} prevMonth={prevMonth} prevValue={prevDaily} basis={dailyBasis} />}
                  sub="KDV dahil"
                />
              </StatBreakdown>
              <ThirdStat d={d} aySonu={aySonu} breakdown={d.monthState === "closed" ? actualProfitBreakdown(model, d) : aySonuStatBreakdown(d, aySonu)} />
            </>
          )}
          <StatBreakdown {...breakEvenBreakdown(model, d)}>
            <Stat
              compact
              icon={<Target />}
              label={BREAK_EVEN_STANDARD_LABEL}
              // Toplam paranteze alınır: (A + B − C) ÷ oran ÷ gün (dökümle aynı)
              info={`Zarar etmemek için gereken günlük ciro (KDV dahil): ${d.breakEven.expensesTotal || d.onlineCover ? "(" : ""}standart aylık sabit gider ${tl(d.fixedStandardTotal)}${
                d.breakEven.expensesTotal ? ` + her ay girilen harcamalar ${tl(d.breakEven.expensesTotal)}` : ""
              }${d.onlineCover ? ` − ${monthLabel(d.onlineCover.month)} laffogato.net online satışının brüt kârı ${tl(d.onlineCover.grossProfit)}` : ""}${d.breakEven.expensesTotal || d.onlineCover ? ")" : ""} ÷ ${d.refMonth ? `${monthLabel(d.refMonth)} ` : ""}brüt kâr oranı (brüt kâr ÷ ciro, ${pct(d.grossRatio)}) ÷ ayda açık gün (${st.acikGun}, Şube ayarları).${d.breakEven.sharedHidden ? " İşletme geneli sabit giderler şubenin başabaşına girmez (Tümü'de sayılır)." : d.breakEven.shared > 0 ? ` İşletme geneli sabit giderler (${tl(d.breakEven.shared)}) şubenin başabaşına girmez; Tümü'de bir kez sayılır.` : ""} ${BREAK_EVEN_STANDARD_NOTE}`}
              value={<CountUp value={d.breakEvenDaily} />}
              sub={
                showBreakEven ? (
                  <>
                    Günlük ortalama <span className="whitespace-nowrap">{tl(d.dailyAvg)}</span> · başabaşa göre{" "}
                    <span className="whitespace-nowrap">{pct(d.breakEvenProgress, 0)}</span>
                  </>
                ) : null
              }
            >
              {showBreakEven && d.breakEvenProgress !== null ? <Progress value={d.breakEvenProgress} tone={progressTone(d.breakEvenProgress)} /> : null}
            </Stat>
          </StatBreakdown>
        </div>

        {/* 1b. Süren ayın ay sonu tahmini (docs/AY-SONU-TAHMINI.md): seçili ay ne olursa olsun bu ayın, tam genişlik; online
            kanal seçiliyken yok. Zil ve haftalık özet #ay-sonu-tahmini'ne bağlanır */}
        {aySonu ? <AySonuCard data={aySonu} role="admin" place="genel-bakis" actions={<ProfitTargetButton {...aySonuScopeOf(model)} amount={aySonu.target?.amount ?? null} />} /> : null}

        {/* 2. Uyarılar + maliyet göstergesi. Yan yana yalnız geniş ekranda: 1024'te kenar çubuğuyla içerik ~750 px
            kalır, 5/12'lik maliyet kartı 270 px'e iner ve "ürün “Düşük kâr”" kutuları sözcük sözcük kırılırdı */}
        <div className="grid grid-cols-1 gap-4 lg:gap-6 xl:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-4 lg:gap-6 xl:col-span-7">
            {stockAlert ? <StockAlertCard data={stockAlert} /> : null}
            {shownPayments ? (
              <DashboardPayments
                items={shownPayments.items}
                {...(shownPayments.sharedHiddenDue > 0 ? { note: sharedRecordsNote(shownPayments.sharedHiddenDue), noteHref: `/panel/hatirlaticilar?${BRANCH_PARAM}=${ALL_BRANCHES}` } : {})}
              />
            ) : null}
            {cashPlan?.view.plan.hasData ? <DashboardCashPlan plan={cashPlan.view.plan} flow={cashPlan.flow} /> : null}
            {/* İçgörüler kendi Suspense'inde: "Tümü"de şube modelleri kurulurken sayfanın geri kalanı beklemez */}
            <Suspense fallback={null}>
              <IcgoruBolumu model={model} till={till} priceAlerts={priceAlertsP} />
            </Suspense>
            <DashboardAlerts items={shownAlerts} className="flex-1" />
          </div>
          <CostCard
            className="xl:col-span-5"
            recipeRatio={d.recipeCostRatio}
            invoiceRatio={d.invoiceCostRatio}
            basis={d.profitBasis}
            target={st.hedefMaliyet}
            lowCount={d.lowProfitCount}
            attentionCount={d.attentionCount}
            year={year}
            month={month}
            months={yearMonths}
          />
        </div>

        {/* Ayın işleri: eksik veri ve sıradaki iş (rakamların ve uyarıların altında; açık iş yoksa tek satıra kapanır) */}
        <DashboardChecklist month={taskMonth} state={taskState} tasks={tasks} />
        {/* 3. Para nereye gitti + reçete/fatura karşılaştırması (yan yana xl'de: 1024'te kartlar 330 px'e iner) */}
        {t ? (
          <div className="grid grid-cols-1 gap-4 lg:gap-6 xl:grid-cols-2">
            <WaterfallCard month={month} t={t} rows={waterfall} />
            <Card>
              <CardHeader
                icon={<Scale />}
                title="Reçeteye göre mi, faturaya göre mi?"
                description={
                  d.profitBasis.invoices
                    ? "Aradaki fark fire, ikram, stokta bekleyen mal ya da reçetede eksik malzemeyi gösterir."
                    : "Faturalar işletme genelinde, şubeye bölünmez: karşılaştırma Tümü seçiliyken."
                }
              />
              <CardContent className="@container flex flex-1 flex-col gap-4">
                {/* Telefonda da yan yana (iki tutar birlikte okunur); çok dar ekranda alt alta */}
                <div className="grid grid-cols-1 gap-2.5 @[18rem]:grid-cols-2 sm:gap-3">
                  <Well className="p-3 sm:p-3.5">
                    <p className="text-xs font-medium text-ink-mute">Reçeteye göre maliyet</p>
                    <p className="mt-1 text-lg font-semibold tracking-tight whitespace-nowrap text-ink tabular sm:text-xl">{tl(t.material)}</p>
                    <p className="text-xs text-ink-mute">Maliyet oranı {pct(d.recipeCostRatio)}</p>
                  </Well>
                  {!d.profitBasis.invoices ? (
                    // Şube seçili: işletmenin bütün mal alımı şubenin satışına bölünmez (bulgu 64)
                    <Well className="p-3 sm:p-3.5">
                      <p className="text-xs font-medium text-ink-mute">Faturaya göre alım</p>
                      <p className="mt-1 text-lg font-semibold tracking-tight text-ink sm:text-xl">Tümü&apos;nde</p>
                      <p className="text-xs text-ink-mute">
                        İşletme geneli, şubeye bölünmez
                        <InfoTip className="ml-1.5 align-middle" text={d.profitBasis.sharedNote ?? ""} />
                      </p>
                    </Well>
                  ) : (
                    <Well className="p-3 sm:p-3.5">
                      <p className="text-xs font-medium text-ink-mute">Faturaya göre alım</p>
                      <p className="mt-1 text-lg font-semibold tracking-tight whitespace-nowrap text-ink tabular sm:text-xl">{tl(purchases)}</p>
                      <p className="text-xs text-ink-mute">
                        {/* ⓘ oranla birlikte kırılır: dar kutuda tek başına alt satıra düşmez */}
                        Maliyet oranı{" "}
                        <span className="whitespace-nowrap">
                          {pct(d.invoiceCostRatio)}
                          <InfoTip
                            className="ml-1.5 align-middle"
                            text="Faturayla alınan mal (KDV hariç) ÷ net satış (laffogato.net online dahil). Stok sayımı yoksa ay içinde alınan her şey o ayın maliyeti sayılır."
                          />
                        </span>
                      </p>
                    </Well>
                  )}
                </div>
                <div className="divide-y divide-line">
                  {d.profitBasis.invoices ? (
                    <KeyValue
                      label={
                        <span className="inline-flex items-center gap-1.5">
                          Fark (alınan − harcanan)
                          <InfoTip text="Faturayla alınan mal − reçeteye göre satışlarda harcanan malzeme. Artı değer: fire, ikram, stokta bekleyen mal ya da reçetede eksik malzeme." />
                        </span>
                      }
                      value={<span className="font-semibold whitespace-nowrap">{tl(purchases - t.material)}</span>}
                    />
                  ) : null}
                  <KeyValue
                    label="Kâr/zarar · reçeteye göre"
                    value={
                      <Signed value={t.netProfit} className="font-semibold whitespace-nowrap">
                        {tl(t.netProfit)}
                      </Signed>
                    }
                  />
                  <KeyValue
                    label={`Kâr/zarar · ${d.profitBasis.label}`}
                    value={
                      <Signed value={d.actual.profit} className="font-semibold whitespace-nowrap">
                        {tl(d.actual.profit)}
                      </Signed>
                    }
                  />
                  {d.info?.offRevenue ? (
                    <KeyValue
                      label={
                        <span className="inline-flex items-center gap-1.5">
                          Ödenmez / ikram
                          <InfoTip text="Ciro dışı satışlar: malzemesi harcanıyor ama geliri yok. Tahmini maliyet = tutar ÷ (1+KDV) × ortalama maliyet oranı." />
                        </span>
                      }
                      value={
                        <>
                          <span className="whitespace-nowrap">{tl(d.info.offRevenue)}</span>
                          <span className="block text-xs whitespace-nowrap text-ink-mute">maliyet ≈ {tl((d.info.offRevenue / (1 + st.kdv)) * d.sales.avgCostRatio)}</span>
                        </>
                      }
                    />
                  ) : null}
                </div>
                <div className="mt-auto flex flex-wrap gap-2">
                  <ButtonLink href={`/panel/tutarlilik?ay=${month}`} variant="secondary">
                    Tutarlılık
                  </ButtonLink>
                  <ButtonLink href={`/panel/sayim?ay=${month}`} variant="ghost">
                    Stok sayımı gir
                  </ButtonLink>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : null}

        {/* 4. Yıl grafiği (ay sonu tahmini yukarıdaki kartta) */}
        {trend.length ? (
          <div className="grid grid-cols-1 gap-4">
            {trend.length ? (
              <Card>
                <CardHeader
                  icon={<ChartColumn />}
                  title={`${year} aylık gelir-gider`}
                  description={
                    <span className="inline-flex items-center gap-1.5">
                      {d.profitBasis.invoices ? "Gelir-gider tablosundan, faturaya göre" : "Gelir-gider tablosundan, mal maliyeti reçeteye göre"}
                      <InfoTip text="Kira ve personel gibi aylık giderler ayın gün oranıyla bölünür; açık gün kasa raporlarından geliyorsa kapalı gün kirayı ve maaşı düşürmez. Ciro KDV hariç." />
                    </span>
                  }
                  actions={
                    <ButtonLink href={`/panel/gelir-gider?yil=${year}`} variant="secondary" size="sm">
                      Tabloyu aç <ArrowRight size={15} aria-hidden="true" />
                    </ButtonLink>
                  }
                />
                <CardContent className="space-y-3">
                  <YearTotals totals={yearSum} />
                  {/* Telefonda dar iç boşluk: grafiğin lejantı tek satıra sığar, eksen etiketinin üstüne binmez */}
                  <Well className="p-3 sm:p-4">
                    <YearLineChart
                      label={`${year} aylık gelir-gider`}
                      data={trend.map((x) => ({
                        key: x.month,
                        label: monthLabel(x.month),
                        axis: monthShort(x.month),
                        revenue: Math.round(x.revenueNet),
                        expenses: Math.round(x.expenses),
                        profit: Math.round(x.profit),
                      }))}
                    />
                  </Well>
                </CardContent>
              </Card>
            ) : null}
          </div>
        ) : null}

        {/* 5. Ayın günlük cirosu (kasa raporlarından; ay POS cirosunu kasadan almıyorsa çizilmez) */}
        {days.length > 1 ? <DailyRevenueCard month={month} days={days} /> : null}

        {/* 6. Ayrıntı listeleri tek kartta */}
        <DashboardTabs label="Ayrıntı listesi" tabs={tabs} />
      </div>
    </>
  );
}

/**
 * Ayın her açık gününün kasa cirosu (KDV dahil, ödenmez / ikram hariç) Arc çubuk grafiğinde; çizgi ve başlık açık
 * günlerin ortalaması, çubuğa gelince o günün cirosu. Satırlar ay bilgisinin okuduğu satırlar (tillRows): toplam ayın POS
 * cirosu
 */
function DailyRevenueCard({ month, days }: { month: string; days: { date: string; revenue: number }[] }) {
  return (
    <Card>
      <CardHeader
        icon={<ChartNoAxesColumn />}
        title={`${monthLabel(month)} günlük ciro`}
        description={
          <span className="inline-flex items-center gap-1.5">
            Kasa raporlarından, KDV dahil · {days.length} açık gün
            <InfoTip text="Her açık günün Z toplamı, ödenmez / ikram hariç (rapor yoksa kasanın gün sonu). Günlerin toplamı ayın POS cirosu; yatay çizgi ortalama." />
          </span>
        }
        actions={
          <ButtonLink href={`/panel/kasa?ay=${month}`} variant="secondary" size="sm">
            Kasa <ArrowRight size={15} aria-hidden="true" />
          </ButtonLink>
        }
      />
      <CardContent>
        <Well className="p-3 sm:p-4">
          <DailyRevenueBars
            label={`${monthLabel(month)} günlük ciro`}
            period={monthLabel(month)}
            days={days.map((x) => ({ key: x.date, label: longDateTR(x.date), axis: String(Number(x.date.slice(8))), value: x.revenue }))}
          />
        </Well>
      </CardContent>
    </Card>
  );
}

/**
 * Satış listesi olmayan ayın üçüncü rakamı: süren ayda Ay sonu tahmini kartının orta tahmini (aynı rakam, aynı döküm;
 * docs/planlar/ay-sonu-tahmini.md §12.1, §12.5), bitmiş ayda Gelir-gider'deki gerçek (faturaya göre) sonuç. Dökümü sayfa
 * kurar (bitmiş ayda Gelir-gider satırları, süren ayda tahminin dökümü).
 */
function ThirdStat({ d, aySonu, breakdown }: { d: DashboardData; aySonu: AySonu | null; breakdown: CardBreakdown }) {
  if (d.monthState === "closed") {
    const has = d.actual.hasRevenue || d.actual.expenses > 0;
    return (
      <StatBreakdown {...breakdown}>
        <Stat
          compact
          icon={d.actual.profit < 0 ? <TrendingDown /> : <TrendingUp />}
          label={`Kâr / zarar (${d.profitBasis.label})`}
          info={`Ay bitti; tahmin yerine gerçekleşen sonuç: Gelir-gider tablosunda KDV hariç ciro − satılan malın maliyeti − giderler.${
            d.profitBasis.invoices ? "" : " Şube seçiliyken mal maliyeti şubenin satışından reçeteye göre (faturalar işletme genelinde)."
          } Ürün satışları gelince reçeteye göre kâr da hesaplanır.`}
          value={<CountUp value={has ? d.actual.profit : null} />}
          tone={!has ? "default" : d.actual.profit < 0 ? "bad" : "good"}
          sub={
            // Dokunmatikte satır yüksekliğini büyütmeden görünmez kenarla 44px dokunma alanı
            <Link
              href={`/panel/gelir-gider?yil=${d.month.slice(0, 4)}`}
              className="relative hover:text-ink hover:underline pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-3.5 pointer-coarse:after:content-['']"
            >
              Gelir-gider tablosundan
            </Link>
          }
        />
      </StatBreakdown>
    );
  }
  // Kartla aynı rakam: orta tahmin, 100 ₺'ye yuvarlı ("≈")
  const own = aySonu && aySonu.month === d.month ? aySonu : null;
  const mid = own?.profit ? roundTl(own.profit.mid) : null;
  const early = own && !own.profit ? aySonuNotes(own).find((n) => n.code === "erken" || n.code === "oran-yok") : undefined;
  return (
    <StatBreakdown {...breakdown}>
      <Stat
        compact
        icon={mid !== null && mid < 0 ? <TrendingDown /> : <TrendingUp />}
        label="Ay sonu tahmini kâr/zarar"
        info={AY_SONU_STAT_INFO}
        value={mid === null ? <CountUp value={null} /> : <>≈ <CountUp value={mid} /></>}
        tone={mid === null ? "default" : mid < 0 ? "bad" : "good"}
        sub={
          own?.profit ? (
            // Dar kartta iki satıra iner: "·"dan kırılır
            <>
              <span className="whitespace-nowrap">Temkinli {approx(own.profit.low)}</span> · <span className="whitespace-nowrap">İyimser {approx(own.profit.high)}</span>
            </>
          ) : d.monthState === "future" ? (
            "Ay başlamadı"
          ) : early ? (
            early.title
          ) : (
            "Kasası olan şubede hesaplanır"
          )
        }
      />
    </StatBreakdown>
  );
}

/** Süren ayın "Ay sonu tahmini kâr/zarar" rakamının dökümü: kartın dökümüyle aynı (aySonuBreakdown, §12.5) */
function aySonuStatBreakdown(d: DashboardData, aySonu: AySonu | null): CardBreakdown {
  if (aySonu && aySonu.month === d.month) return { ...aySonuBreakdown(aySonu), order: "given", shares: false };
  return {
    title: aySonuTitle(d.month),
    description: AY_SONU_STAT_INFO,
    groups: [],
    empty: d.monthState === "future" ? "Ay başlamadı." : "Tahmin yalnız süren ay için ve kasası olan şubede yapılır.",
  };
}

function CostCard({
  className,
  recipeRatio,
  invoiceRatio,
  basis,
  target,
  lowCount,
  attentionCount,
  year,
  month,
  months,
}: {
  className?: string;
  recipeRatio: number | null;
  invoiceRatio: number | null;
  basis: ProfitBasis;
  target: number;
  lowCount: number;
  attentionCount: number;
  year: number;
  month: string;
  months: YearMonth[];
}) {
  const gaugeTone = recipeRatio === null ? "brand" : recipeRatio > target + 0.1 ? "bad" : recipeRatio > target ? "warn" : "brand";
  const segTone = (m: YearMonth): "good" | "bad" | "empty" => (!m.active ? "empty" : m.profit < 0 ? "bad" : "good");
  const profitMonths = months.filter((m) => segTone(m) === "good").length;
  const lossMonths = months.filter((m) => segTone(m) === "bad").length;
  return (
    <Card className={className}>
      <CardHeader icon={<Percent />} title="Maliyet hedefi" description={`Malzeme maliyeti ÷ net satış · hedef ${pct(target, 0)}`} />
      <CardContent className="space-y-5">
        <Well className="pt-5">
          {recipeRatio !== null ? (
            <Gauge value={recipeRatio} target={target} display={pct(recipeRatio)} label="Reçeteye göre maliyet oranı" tone={gaugeTone} />
          ) : (
            <p className="py-6 text-center text-sm text-ink-mute">Satış verisi gelince bu ayın maliyet oranı burada görünür.</p>
          )}
          <div className="mt-4 grid grid-cols-2 divide-x divide-line border-t border-line pt-3 text-center">
            <div>
              <p className="text-xs text-ink-mute">Hedef</p>
              <p className="text-sm font-semibold text-ink tabular">{pct(target, 0)}</p>
            </div>
            <div>
              <p className="text-xs text-ink-mute">Faturaya göre</p>
              {basis.invoices ? (
                <p className="text-sm font-semibold text-ink tabular">{pct(invoiceRatio)}</p>
              ) : (
                // Şube seçili: faturalar işletme genelinde, şubenin satışına bölünmez (bulgu 64)
                <p className="text-sm font-semibold text-ink">
                  Tümü&apos;nde
                  <InfoTip className="ml-1.5 align-middle" text={basis.sharedNote ?? ""} />
                </p>
              )}
            </div>
          </div>
        </Well>

        <div>
          <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-ink">
            Fiyat kontrolü
            <InfoTip text={`Hedef maliyet oranı %${num(target * 100)}. Önerilen fiyat maliyetin hedef orana denk geldiği, 5 ₺'ye yuvarlanmış fiyattır.`} />
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <CountLink href="/panel/urunler?durum=Düşük kâr" value={lowCount} label="ürün “Düşük kâr”" tone="bad" />
            <CountLink href="/panel/urunler?durum=Dikkat" value={attentionCount} label="ürün “Dikkat”" tone="warn" />
          </div>
        </div>

        <div className="border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
              {year} kâr / zarar
              <InfoTip text={`Her ay Gelir-gider tablosundaki (${basis.invoices ? "faturaya göre" : "mal maliyeti şubenin satışından reçeteye göre"}) kâr ya da zarar. Gri: POS cirosu yok, kâr/zarar sayılmaz. Çerçeveli parça seçili ay.`} />
            </h3>
            <p className="flex items-center gap-1.5">
              <Badge tone="green" className="tabular">
                {profitMonths} ay kâr
              </Badge>
              <Badge tone="red" className="tabular">
                {lossMonths} ay zarar
              </Badge>
            </p>
          </div>
          <SegmentStrip
            className="mt-3"
            activeKey={month}
            showLabels
            segments={months.map((m) => ({
              key: m.month,
              tone: segTone(m),
              short: monthShort(m.month),
              // Renk tek başına anlam taşımasın: ipucu ve ekran okuyucu metni kâr/zarar ve seçili ayı da söyler
              label: `${monthLabel(m.month)}: ${m.active ? `${m.profit < 0 ? "zarar" : "kâr"} ${tl(Math.abs(m.profit))}` : m.missingRevenue ? "ciro girilmedi" : m.future ? "henüz başlamadı" : "veri yok"}${
                m.month === month ? " (seçili ay)" : ""
              }`,
            }))}
          />
        </div>
      </CardContent>
    </Card>
  );
}

function CountLink({ href, value, label, tone }: { href: string; value: number; label: string; tone: "bad" | "warn" }) {
  return (
    <Link
      href={href}
      className="group flex items-center justify-between gap-2 rounded-2xl bg-surface px-3.5 py-3 ring-1 ring-line transition-shadow outline-none hover:ring-line-strong focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <span className="min-w-0">
        <span className={cn("block text-2xl leading-7 font-semibold tracking-tight tabular", value ? (tone === "bad" ? "text-bad" : "text-warn") : "text-ink")}>
          {value}
        </span>
        <span className="text-xs text-ink-mute">{label}</span>
      </span>
      <ArrowRight size={16} className="shrink-0 text-ink-quiet transition-colors group-hover:text-ink" aria-hidden="true" />
    </Link>
  );
}

function WaterfallCard({ month, t, rows }: { month: string; t: Theoretical; rows: FlowRow[] }) {
  const loss = t.netProfit < 0;
  const f = t.fixedBreakdown;
  return (
    <Card>
      <CardHeader
        icon={<Wallet />}
        title={`${monthLabel(month)}: para nereye gitti?`}
        description={
          <>
            KDV hariç. Malzeme maliyeti reçetelere göre hesaplanır.
            <InfoTip
              className="ml-1.5"
              text="Sabit giderler 4 grupta: Kira, Personel (maaş + SGK, part-time, yemek), Reklam ve Diğer. Tutarlar o ayın Gelir-gider değerleri; Gelir-gider tablosunun bölümleri farklı, toplam aynı."
            />
          </>
        }
      />
      <CardContent className="flex flex-1 flex-col gap-3">
        <MoneyFlow rows={rows} netSales={t.netSales} netProfit={t.netProfit} />
        <FixedReconcile f={f} />
        <div className="rounded-2xl bg-panel-deep px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="flex min-w-0 items-center gap-2.5 text-sm font-semibold text-ink">
              <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-[3px]", loss ? "bg-bad" : "bg-lime")} />
              {monthLabel(month)} net kâr / zarar
            </span>
            <span className="flex items-baseline gap-1.5">
              <Signed value={t.netProfit} className={cn("text-lg font-semibold tracking-tight", !loss && "text-good")}>
                {tl(t.netProfit)}
              </Signed>
              <span className="text-xs text-ink-mute tabular" title="Net satışa oranı">
                {pct(t.netSales ? t.netProfit / t.netSales : null, 0)}
              </span>
            </span>
          </div>
          {differs(t.netProfit, t.netProfitStandard) ? (
            <p className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-xs text-ink-mute">
              <span>Standart aylık sabit giderle</span>
              <Signed value={t.netProfitStandard} className="font-medium whitespace-nowrap">
                {tl(t.netProfitStandard)}
              </Signed>
            </p>
          ) : null}
        </div>
        <p className="text-xs text-ink-mute">Vergi ve tek seferlik yatırımlar hariç.</p>
      </CardContent>
    </Card>
  );
}

/**
 * "Bütün menü" alt satırının ortalamaları: basit ortalama (her ürün bir oy),
 * reçetesi olmayan ürün katılmaz (Ürünler listesinin alt satırıyla aynı kural: menuAverages).
 */
function menuAverageRow(products: { status: ProductStatus; costRatio: number; margin: number; unitProfit: number }[]) {
  const avg = menuAverages(products);
  const reciped = products.filter((p) => p.status !== "Reçete yok");
  return {
    count: avg.count,
    margin: avg.margin,
    costRatio: avg.costRatio,
    unitProfit: reciped.length ? reciped.reduce((a, p) => a + p.unitProfit, 0) / reciped.length : null,
  };
}

function CategoriesTab({ d, target, menu }: { d: DashboardData; target: number; menu: ReturnType<typeof menuAverageRow> }) {
  const other = d.categoryMonthIsOther && d.categoryMonth;
  return (
    <CategoriesPanel
      cats={d.categories}
      target={target}
      menu={menu}
      salesMonth={other ? `${monthShort(d.categoryMonth!)} ${d.categoryMonth!.slice(0, 4)}` : null}
      description={`Ort. değerler menüdeki ürünlerin basit ortalaması. ${
        !d.categoryMonth
          ? "Satış verisi yok."
          : other
            ? `${monthLabel(d.month)} ürün satış raporu yok; satış adedi ve satış ağırlıklı marj ${monthLabel(d.categoryMonth)} satışlarından.`
            : `Satış adedi ve satış ağırlıklı marj ${monthLabel(d.categoryMonth)} satışlarına göredir.`
      } Marj ve kâr bugünkü fiyat ve ayarlarla; aydan yalnız satış adedi.`}
    />
  );
}

function ProductRank({
  icon,
  title,
  description,
  columns,
  rows,
  month,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  /** `bare`: telefon listesinde etiketsiz (rozet kendini anlatır) */
  columns: { label: string; numeric?: boolean; bare?: boolean }[];
  rows: { id: number; name: string; cells: ReactNode[] }[];
  month: string;
}) {
  return (
    <>
      <CardHeader
        icon={icon}
        title={title}
        description={description}
        actions={
          <ButtonLink href={`/panel/analiz?ay=${month}`} variant="secondary" size="sm">
            <ChartScatter size={15} aria-hidden="true" />
            Bütün ürünler
          </ButtonLink>
        }
      />
      {rows.length ? (
        <>
          {/* Telefon: sıra + ürün adı + asıl değer (son sütun) bir satırda, diğer sütunlar altında etiketleriyle.
              Asıl değerin adı listenin üstünde bir kez görünür (tablo başlığı gibi); ekran okuyucu her satırda okur. */}
          <div className="mx-4 flex items-end justify-between gap-3 border-b border-line pb-1.5 text-xs font-medium text-ink-mute sm:hidden" aria-hidden="true">
            <span className="pl-8">Ürün</span>
            <span>{columns[columns.length - 1]?.label}</span>
          </div>
          <ol className="divide-y divide-line px-4 pb-2 sm:hidden" aria-label={title}>
            {rows.map((r, i) => {
              const last = r.cells.length - 1;
              return (
                <li key={r.id} className="flex gap-3 py-2.5">
                  <span className="w-5 shrink-0 pt-2.5 text-right text-[13px] text-ink-mute tabular">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <Link href={productHref(r.id, month)} className="flex min-h-11 min-w-0 items-center text-[15px] font-medium text-pretty text-ink hover:underline">
                        {r.name.replace("|", " · ")}
                      </Link>
                      <span className="shrink-0 pt-2 text-right text-[15px] whitespace-nowrap text-ink tabular">
                        <span className="sr-only">{columns[last]?.label}: </span>
                        {r.cells[last]}
                      </span>
                    </div>
                    {last > 0 ? (
                      <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
                        {r.cells.slice(0, last).map((cell, j) => (
                          <div key={columns[j]?.label ?? j} className="flex items-center gap-1.5">
                            <dt className={columns[j]?.bare ? "sr-only" : "text-ink-mute"}>{columns[j]?.label}</dt>
                            <dd className="text-ink tabular">{cell}</dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
          <TableWrap className="max-sm:hidden">
            <Table>
              <THead>
                <tr>
                  <TH className="w-10">#</TH>
                  <TH>Ürün</TH>
                  {columns.map((c) => (
                    <TH key={c.label} numeric={c.numeric}>
                      {c.label}
                    </TH>
                  ))}
                </tr>
              </THead>
              <tbody>
                {rows.map((r, i) => (
                  <TR key={r.id}>
                    <TD className="text-ink-mute tabular">{i + 1}</TD>
                    <TD className="py-1">
                      <Link href={productHref(r.id, month)} className="inline-flex min-h-9 items-center font-medium pointer-coarse:min-h-11 text-ink hover:underline">
                        {r.name.replace("|", " · ")}
                      </Link>
                    </TD>
                    {r.cells.map((cell, j) => (
                      <TD key={j} numeric={columns[j]?.numeric}>
                        {cell}
                      </TD>
                    ))}
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        </>
      ) : (
        <EmptyState
          title="Veri yok"
          description="Bu ay menüdeki ürünlerle eşleşen satış yok. Ürün adlarının eşleşmesine Satışlar'dan bakın."
          action={
            <ButtonLink href={`/panel/satislar?ay=${month}`} variant="secondary" size="sm">
              Satışlara git
            </ButtonLink>
          }
        />
      )}
      {rows.length ? <CardFooter>İlk {rows.length} ürün. Bütün menünün sıralaması ve grupları Analiz &amp; senaryo sayfasında.</CardFooter> : null}
    </>
  );
}

/** Kaç gider kalemi tek tek listelensin; kalanı tek satırda toplanır */
/**
 * KPI ızgarasında rakamlar aynı satırdan başlar: en uzun etiket telefonda 3 satıra kadar (360-430 px), 640-767 px'te ve
 * dört sütunda (1280-1680 px) 2 satır, aradaki iki sütunda tek satır (30 Eki ölçümü, eski adla "Zarar etmemek için…");
 * o satırdaki etiketlere aynı en az yükseklik. 29 Kasım: yeni adlar ("Olağan bir ayda günlük başabaş", "Ay sonu tahmini
 * kâr/zarar") 390 px'te 2 satır; 360 px'te 3 satıra inebildiği için sınıf değişmedi. İki sütunda yalnız ikinci satır
 * (başabaş ve komşusu): üst satır uzamaz
 */
const KPI_LABELS =
  "max-sm:[&>:nth-child(n+3)_[data-stat-label]]:min-h-[3lh] sm:max-md:[&>:nth-child(n+3)_[data-stat-label]]:min-h-[2lh] xl:[&_[data-stat-label]]:min-h-[2lh]";

const TOP_EXPENSES = 6;

function ExpensesTab({ month, items, total, expenses }: { month: string; items: { name: string; amount: number }[]; total: number; expenses: number }) {
  const top = items.slice(0, TOP_EXPENSES);
  const rest = items.slice(TOP_EXPENSES);
  const restSum = rest.reduce((s, e) => s + e.amount, 0);
  const share = (v: number) => (total > 0 ? pct(v / total, 0) : "–");
  return (
    <>
      <CardHeader
        icon={<Wallet />}
        title="En büyük aylık gider kalemleri"
        description={
          <>
            {monthLabel(month)} standart aylık sabit gider{expenses ? " ve her ay girilen harcamalar" : ""}{" "}
            <span className="font-medium whitespace-nowrap text-ink tabular">{tl(total)}</span> · yüzde: toplamdaki payı
          </>
        }
        actions={
          <ButtonLink href="/panel/giderler" variant="secondary" size="sm">
            Sabit giderler <ArrowRight size={15} aria-hidden="true" />
          </ButtonLink>
        }
      />
      <CardContent>
        {top.length ? (
          <Well>
            <ul className="space-y-3.5">
              {top.map((e, i) => (
                <li key={`${e.name}-${i}`}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                    {/* Telefonda uzun kalem adı alt satıra geçer (kısaltılmaz) */}
                    <span className="min-w-0 text-pretty break-words text-ink sm:truncate" title={e.name}>
                      {e.name}
                    </span>
                    <span className="shrink-0 whitespace-nowrap">
                      <span className="font-semibold text-ink tabular">{tl(e.amount)}</span>
                      <span className="ml-1.5 inline-block min-w-9 text-right text-xs text-ink-mute tabular">{share(e.amount)}</span>
                    </span>
                  </div>
                  <Meter value={e.amount / top[0].amount} index={i} />
                </li>
              ))}
            </ul>
            {rest.length ? (
              <p className="mt-4 flex items-baseline justify-between gap-3 border-t border-line pt-3 text-sm text-ink-mute">
                <span className="min-w-0">Diğer {rest.length} kalem</span>
                <span className="shrink-0 whitespace-nowrap">
                  <span className="font-medium text-ink tabular">{tl(restSum)}</span>
                  <span className="ml-1.5 inline-block min-w-9 text-right text-xs tabular">{share(restSum)}</span>
                </span>
              </p>
            ) : null}
          </Well>
        ) : (
          <EmptyState
            title="Gider kalemi yok"
            description="Sabit giderleri ve personeli girince en büyük kalemler burada sıralanır."
            action={
              <ButtonLink href="/panel/giderler" variant="primary" size="sm">
                Gider ekle
              </ButtonLink>
            }
          />
        )}
      </CardContent>
    </>
  );
}

/** Yıl grafiğinin üstünde: veri olan ayların toplam cirosu, gideri ve kâr/zararı */
function YearTotals({ totals }: { totals: YearTotalsData }) {
  const { revenueNet: revenue, expenses, profit } = totals;
  const cells = [
    { label: "Ciro (KDV hariç)", value: <span className="whitespace-nowrap">{tl(revenue)}</span> },
    { label: "Giderler", value: <span className="whitespace-nowrap">{tl(expenses)}</span> },
    {
      label: "Kâr / zarar",
      value: (
        <Signed value={profit} className="whitespace-nowrap">
          {tl(profit)}
        </Signed>
      ),
    },
  ];
  return (
    <div>
      <p className="mb-1.5 text-xs text-ink-mute">
        {totals.counted.length} ayın toplamı
        {totals.missingRevenue.length ? ` · ${totals.missingRevenue.map(missingRevenueText).join(" · ")}` : ""}
      </p>
      {/* Telefonda üç tutar yan yana sığmaz: alt alta, etiket solda tutar sağda */}
      <dl className="grid grid-cols-1 gap-1.5 sm:grid-cols-3 sm:gap-2">
        {cells.map((c) => (
          <div key={c.label} className="flex min-w-0 items-baseline justify-between gap-3 rounded-xl bg-surface px-3 py-2 sm:block">
            <dt className="truncate text-xs text-ink-mute">{c.label}</dt>
            <dd className="text-sm font-semibold text-ink tabular sm:mt-0.5 sm:text-base">{c.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * İçgörüler (AI1-a, docs/ICGORULER.md): kurallarla, yapay zekâsız; seçili şubeye uyar, "Tümü"de şube şube ayrı. Kendi
 * Suspense sınırında yüklenir: "Tümü"de her şubenin modeli ve zam okuması ayrıca kurulduğu için Genel bakış'ın geri kalanını
 * bekletmez. Okunamazsa kart çizilmez
 */
async function IcgoruBolumu(props: NonNullable<Parameters<typeof loadIcgoruler>[0]>) {
  const icgoruler = await loadIcgoruler(props).catch((e: unknown) => {
    console.error("[icgoruler]", e);
    return null;
  });
  if (!icgoruler) return null;
  // Günlük yapay zekâ özeti (AI1 Katman 2, docs/ICGORULER.md › Günlük özet): bugünkü kayıt varsa kartta; yoksa sayfa
  // gönderildikten sonra bir kez yazılır (ayar, anahtar ve aylık tutar sınırı izin verirse), sonraki açılışta görünür
  const [me, scope, on] = await Promise.all([requireAdmin(), currentBranchScope(), insightSummaryOn()]);
  const day = businessDate();
  // Ayar kapatılınca bugünkü kayıtlı özet de gizlenir (yalnız kurallı içgörüler)
  const ozet = on ? await loadInsightSummary(scope, day).catch(() => null) : null;
  if (on && !ozet && icgoruler.items.length) {
    const scopeName = icgoruler.branchNames.length === 1 ? icgoruler.branchNames[0] : "Tümü";
    const items = icgoruler.items;
    after(() =>
      ensureInsightSummary({ scope, scopeName, day, items, userId: me.id ?? null })
        .then((r) => {
          if (r === "hata") console.error("[icgoru-ozeti] yazılamadı");
        })
        .catch((e: unknown) => console.error("[icgoru-ozeti]", e)),
    );
  }
  // Genel bakış yabancı para birimli şubede kapalı (P10a'ya dek): içgörüler Türk lirası
  return <IcgoruKarti items={icgoruler.items} veri={icgoruler.veri} birim={ANA_PARA_BICIMI.birim} ozet={ozet?.text ?? null} />;
}
