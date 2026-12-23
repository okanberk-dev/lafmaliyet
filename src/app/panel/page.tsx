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

import { DilKoku } from "@/components/dil/dil-koku";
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
import { ParaStatBreakdown } from "@/components/ui/stat-breakdown";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { ALL_BRANCHES, BRANCH_PARAM, branchViewNote, type BranchScope, tumuMu } from "@/lib/branches";
import { sharedRecordsNote } from "@/lib/branch-view";
import type { AySonu } from "@/lib/calc/ay-sonu";
import { approx, AY_SONU_STAT_INFO, aySonuBreakdown, aySonuNotes, aySonuTitle, BREAK_EVEN_STANDARD_NOTE, roundTl } from "@/lib/calc/ay-sonu-text";
import { shiftMonth, type ProductStatus } from "@/lib/calc/engine";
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
import { numPossessive, type ParaBicimi } from "@/lib/format";
import { panelFlowInfo } from "@/lib/fixed-expense-choices";
import { salesMonthKasa } from "@/lib/asilpos/kasa";
import { commonListSourceLine, commonListText } from "@/lib/asilpos/sales";
import { basabasMetin } from "@/lib/basabas-metin";
import { kurus } from "@/lib/money";
import { longDateTR } from "@/lib/reminders";
import { sameBranchBasis } from "@/lib/same-branches";
import { salesSourceOf } from "@/lib/sales-source";
import { holdAlert } from "@/lib/price-hold";
import type { Role } from "@/lib/constants";
import { removedNotice } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { businessDate } from "@/lib/cash-report";
import { yabanciKapsamKapali } from "@/lib/cikti-para";
import { ekranParadaAcik } from "@/lib/ekran-para";
import { ekranTipteAcik } from "@/lib/sube-tipi";
import { kdvHaricNotu, oranYazisi, subeYeri, yabanciKar, yabanciParada } from "@/lib/yabanci-rapor";
import { bilinmeyenMaliyetMetni, yabanciBrutNotu, type YabanciBrutMarj } from "@/lib/yabanci-brut-marj";
import { acikAdres, kapaliAdresler, kapsamliMi, yoneticiSubeyiGorur, type KapsamKisisi } from "@/lib/yonetici-kapsami";
import { requireAdmin } from "@/server/auth/dal";
import { seciliPara } from "@/server/para";
import { areaScope, currentBranchScope, paraKutugu } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { aySonuScopeOf, loadAySonu } from "@/server/data/ay-sonu";
import { availableMonths, loadModel, monthParam, resolveMonth } from "@/server/data/dataset";
import { loadCashOutInvoiceState, scopeCashOutInvoiceState } from "@/server/data/cash-out-invoices";
import { loadAreaCashPlan } from "@/server/data/cash-plan";
import { tillRows } from "@/server/data/cash-reports";
import { asistanOnerisiniAc, asistanOnerisiniKapat } from "@/server/actions/asistan-onerisi";
import { onerileriSec } from "@/server/asistan-onerisi";
import { loadIcgoruler } from "@/server/data/icgoruler";
import { ensureInsightSummary, insightSummaryOn, loadInsightSummary } from "@/server/icgoru-ozeti";
import { loadPriceAlerts } from "@/server/data/price-alerts";
import { pendingHoldSummary } from "@/server/data/price-holds";
import { loadStockAlert } from "@/server/data/stock-estimate";
import { getDb, schema as s } from "@/server/db";
import { seciliSubeTipi } from "@/server/ekran-tipi";
import { brutMarjNotta, yabanciBrutMarjlari } from "@/server/perakende/brut-marj";
import { cariAlerts } from "@/lib/cari/match";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { genelBakisDokumMetin } from "@/lib/genel-bakis-dokum-metin";
import { genelBakisHesapMetin } from "@/lib/genel-bakis-hesap-metin";
import { genelBakisMetin } from "@/lib/genel-bakis-metin";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { loadUpcoming } from "@/server/notify/digest";
import { parasutAccountForScope } from "@/server/parasut/accounts";
import { isParasutConfigured } from "@/server/parasut/config";

import { AySonuCard } from "./ay-sonu-card";
import { ProfitTargetButton } from "./ay-sonu-hedef";
import { DashboardAlerts } from "./dashboard-alerts";
import { DashboardCashPlan } from "./dashboard-cash-plan";
import { IcgoruKarti } from "./icgoruler-card";
import { actualProfitBreakdown, breakEvenBreakdown, dailyAvgBreakdown, grossProfitBreakdown, netProfitBreakdown, netSalesBreakdown, posRevenueBreakdown, withComparison, type CardBreakdown, posKomisyonuNotu } from "./dashboard-breakdowns";
import { CategoriesPanel } from "./dashboard-categories";
import { DashboardChecklist } from "./dashboard-checklist";
import { differs, FixedReconcile, fixedBreakdownText } from "./dashboard-fixed";
import { Meter, MoneyFlow, type FlowRow } from "./dashboard-flow";
import { monthDays } from "./dashboard-daily";
import { CountUp } from "./dashboard-number";
import { DashboardPayments } from "./dashboard-payments";
import { DashboardTabs, type DashboardTab } from "./dashboard-tabs";
import { yabanciGunlukDokumu, yabanciKarDokumu, yabanciNetSatisDokumu, yabanciPosDokumu } from "./genel-bakis-yabanci";
import { StockAlertCard } from "./stock-alert-card";
import { debtFacts, defaultTaskMonth, monthCashOuts, monthTaskFacts, monthTasks, overdueNotice, paymentFacts, taskSummary, type MonthTask, type ParasutFacts } from "./dashboard-tasks";
import { SystemBanner } from "./system-banner";
import { menuAverages, productHref } from "./urunler/logic";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => genelBakisMetin(dil).genelBakis);

export default function DashboardPage({ searchParams }: PageProps<"/panel">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DilKoku>
        <DilliSayfa searchParams={searchParams} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa({ searchParams }: { searchParams: PageProps<"/panel">["searchParams"] }) {
  const dil = await istekDili();
  const m = genelBakisMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path="/panel" title={m.genelBakis} description={m.yukleniyor} dil={dil} />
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
function Change({ g, prevMonth, prevValue, basis, para, dil = "tr" }: { g: number | null; prevMonth: string; prevValue: number | null | undefined; basis?: string; para: ParaBicimi; dil?: Dil }) {
  const m = genelBakisMetin(dil);
  const { monthLabel, pct } = ortakBicim(dil);
  if (g === null) return null;
  return (
    <span className="inline-flex" title={`${monthLabel(prevMonth)}: ${para.tl(prevValue)}${basis ? ` (${basis})` : ""}`}>
      <GrowthPill value={g}>
        {g >= 0.0005 ? "+" : ""}
        {pct(g, Math.abs(g) >= 1 ? 0 : 1)}
        <span className="sr-only"> {m.ayinaGore(monthLabel(prevMonth))}</span>
      </GrowthPill>
    </span>
  );
}

/**
 * Uyarının ve işin götürdüğü ekran kişiye açık mı: şubelerle sınırlı yöneticide işletme geneli ekrana (ürün kataloğu, hammaddeler, cari)
 * götüren satır çizilmez; öbür hesaplarda her satır
 */
function satirAcik(me: KapsamKisisi, href: string | null | undefined): boolean {
  return !kapsamliMi(me) || !href || acikAdres(me, href) !== null;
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
  const me = await requireAdmin("sube");
  const dil = await istekDili();
  const m = genelBakisMetin(dil);
  const dok = genelBakisDokumMetin(dil);
  const { num, monthLabel, pct, monthShort } = ortakBicim(dil);
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): Paraşüt, nakit planı, onay bekleyen fiyat, zam ve cari kartları işletme genelinindir,
  // yalnız bütün Türk lirası şubeleri onunsa; öbür hesaplarda hep true
  const ortak = yoneticiSubeyiGorur(me, null);
  // Ekranın para birimi kapısı (P3; src/lib/ekran-para.ts): P10a'dan beri yabancı para birimli şubede de açık ("hazir")
  const kapali = await tipKapisi("/panel", { admin: true });
  if (kapali) {
    return (
      <>
        <PageHeader path="/panel" title={m.genelBakis} dil={dil} />
        {kapali}
      </>
    );
  }
  // Seçili kapsamın para biçimi (P10a; docs/PARA-BICIMI.md): "Tümü", online kanal ve Türk lirası şubesinde bugünkü tl
  // ailesinin kendisi (çıktı aynı). Yabancı para birimli şubede (Kenya) Türkiye'nin KDV'siyle, bordrosuyla ve işletme
  // geneli Türk lirası kayıtlarıyla kurulan kartlar çizilmez: o şubenin kısa görünümü (src/lib/yabanci-rapor.ts)
  const { birim } = await seciliPara();
  const para = ortakBicim(dil).paraBicimi(birim);
  if (yabanciParada(para.birim)) return <YabanciGenelBakis searchParams={searchParams} para={para} role={me.role} />;
  const sp = await searchParams;
  const removed = removedNotice(sp.kaldirildi, dil);
  const scope = await currentBranchScope();
  // "Yaklaşan ödemeler" kartı, ayın işlerinin ödeme olguları ve cari uyarıları Ödemeler ve faturalar alanının kapsamıyla
  // (Bugün, zil ve Ödemeler gibi; denetim 21 Kasım #27, şube ayrımı parça 4): şube kipinde o şubenin ve işletme genelinin
  // ödemeleri ve faturaları, firma kipinde ve "Tümü"de bütün şubelerin
  // şube-ayrımı: alan.odemeler
  const paymentsArea = tumuMu(scope) ? scope : await areaScope("odemeler");
  // Modele bağlı olmayan okumalar baştan başlar (G1: önceden modelden sonra sırayla bekleniyordu): kritik stok ve onay
  // bekleyen fiyatlar
  const stockAlertP = loadStockAlert({ dil }).catch((e: unknown) => {
    console.error("[tahmini-stok]", e);
    return null;
  });
  const holdP = pendingHoldSummary(scope).catch(() => null);
  const [model, upcoming, branchPayments, parasut, cashOutState, till, branchRows] = await Promise.all([
    // para-ağacı: Türkiye görünümü; motorun bilgi metinleri (bordro, yemek kartı, komisyon, işletme geneli) Türk lirasıyla yazılır, yabancı şube YabanciGenelBakis'e gider
    loadModel(),
    loadPayments(),
    tumuMu(paymentsArea) ? Promise.resolve(null) : loadPayments(paymentsArea),
    ortak ? loadParasut() : Promise.resolve(null),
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
  const shownPayments = tumuMu(paymentsArea) ? upcoming : branchPayments;
  const month = resolveMonth(sp.ay, model);
  const months = availableMonths(model);
  const d = dashboard(model, month, undefined, dil);
  const branchNote = model.ds.branchView ? branchViewNote(model.ds.branchView, { sharedHidden: Boolean(model.ds.sharedCostsHidden) }, dil) : null;
  // "Bu ayın işleri" kartı eşleşmeyen POS ürünlerini ve ödenmemiş faturaları zaten gösterir: uyarılarda tekrarlanmaz
  // (bildirimlerde alerts() olduğu gibi kalır)
  // Hammadde zammı yüzünden fiyatı hedefin altına düşen ürünler (Ürünler sayfasındaki zam bölümüne götürür) ve 6
  // haftalık nakit planı (model ve ödemeler paylaşılır; yüklenemezse kart görünmez, sayfa açılır)
  const priceAlertsP = ortak ? loadPriceAlerts(model).catch(() => null) : Promise.resolve(null);
  const [priceAlerts, cashPlan, stockAlert, aySonu] = await Promise.all([
    priceAlertsP,
    // Nakit planı alanı (şube ayrımı parça 4; Nakit planı sayfası gibi): firma kipinde ve "Tümü"de firmanın planı (bütün
    // şubelerin modeli ve ödemeleri; ikinci kez okunmaz), şube kipinde şubenin nakit akışı
    upcoming && ortak
      ? Promise.all([
          // şube-ayrımı: alan.nakit
          areaScope("nakit"),
          model.ds.branchView ? null : model,
        ])
          // Şube kipinde alan seçili şubeyse sayfanın şube modeli ve ödemeleri yeniden okunmaz (G1); ödemeler yalnız
          // Ödemeler alanının kapsamı da aynıysa
          .then(([area, firmModel]) =>
            // para-ağacı: nakit planı Türkiye'nin ekranı (işletme geneli Türk lirası ödemelerle); kart yabancı şubede çizilmez
            loadAreaCashPlan(area, {
              model: firmModel ?? undefined,
              upcoming,
              own: !tumuMu(scope) && area === scope ? { scope, model, upcoming: paymentsArea === area ? (branchPayments ?? undefined) : undefined } : undefined,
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
  const zam = priceAlerts ? priceAlert(priceAlerts.changes, priceAlerts.actionable, priceAlerts.loss.totalLoss, para, dil) : null;
  // Paraşüt faturasında %40'tan fazla farklı gelen, onay bekleyen fiyatlar (Hammaddeler › Onay bekleyen fiyatlar)
  const hold = holdAlert((await holdP)?.items ?? [], para, dil);
  // Cari hesap: faturası 45 gündür gelmeyen alımlar ve faturası gelmiş olabilecek faturasız alımlar (§6.7). Faturasız
  // borç firmanın ("İşletme geneli"): Ödemeler alanının şube kipinde uyarı yok, firma kipinde ve "Tümü"de var
  // para-ağacı: cari işletme geneli Türk lirası kayıt; uyarı yabancı şubede çizilmez
  const cari = upcoming && tumuMu(paymentsArea) ? cariAlerts(upcoming.cari, dil) : [];
  // para-ağacı: uyarılar Türkiye'nin ürün, reçete, hammadde, fatura ve bordro kayıtlarından; yabancı şubede çizilmez
  const alertItems = [...(hold ? [hold] : []), ...(zam ? [zam] : []), ...cari, ...alerts(model, month, dil).filter((a) => (!a.href || !/durum=(eslesmeyen|odenmedi)/.test(a.href)) && satirAcik(me, a.href))];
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
  const mk = salesMonthKasa(month, st.asilposGecisGunu, model.ds.asilposSales, dil);

  const t = d.theoretical;
  const purchases = model.goodsPurchases(month);

  // Satışlar'ın banka POS komisyonu (kasa kartı olan ayda; süren ayda listenin günleriyle, metin söyler)
  const salesPos = model.salesPosCommission(month);
  // Süren ayda kısa satış listesi: sabit gider grupları listenin günlerine düşen payla
  const listNote = t?.listPeriod
    ? m.satisListesiAyinGununun(listDaysText(t.listPeriod, dil), t.listPeriod.of, dil === "tr" ? numPossessive(t.listPeriod.days) : num(t.listPeriod.days), t.listPeriod.short ? ` ${commonListText(month, t.listPeriod.short, t.listPeriod.through, dil)}` : "")
    : "";
  // "Tümü"nün dönemi şubelerin en kısa listesiyle (bulgu 62): ayın satırları bir şubenin listesi olmadığı için sayılmıyorsa
  const commonMissing = model.ds.commonLists?.find((c) => c.month === month && c.through === null) ?? null;
  // Başlığın kaynak satırı: ortak dönemi olmayan ayda "AsilPOS … itibaren" değil, liste gelince sayıldığı
  const ownSource = salesSourceOf(month, st.asilposGecisGunu, model.ds.asilposSales, undefined, dil);
  const salesSource = commonMissing ? { ...ownSource, line: commonListSourceLine(commonMissing.branch, dil) } : ownSource;
  // "Para nereye gitti?": sabit giderin 4 grubu (Kira, Personel, Reklam, Diğer) + varsa bu aya özel giderler; online
  // satış (laffogato.net) net satışın içinde: kâr-zarardaki gibi ModPOS + online
  const waterfall: FlowRow[] = t
    ? [
        {
          label: m.satislarNetCiro,
          value: t.netSales,
          // Tek satıra sığsın (telefonda kesilmesin): KDV hariç olduğu kartın başlığında yazar
          sub: t.online ? `${mk.short} ${para.tl(t.posNetSales)} + laffogato.net ${para.tl(t.online.revenue)}` : m.urunSatislari1Kdv,
          info: t.online ? m.veLaffogatoNetOnline(mk.report, mk.source === "modpos" ? m.satisListesi : m.satislari) : undefined,
          sign: 1,
        },
        { label: m.indirimler, value: -t.discountsNet, sub: m.yoneticiIndirimleriKdvHaric, sign: -1 },
        { label: m.malzemeAmbalaj, value: -t.material, sub: t.online ? m.satilanHerUrunRecete : m.satilanHerUrunReceteMaliyeti, sign: -1 },
        {
          label: m.kartPosKomisyonu,
          value: -t.commission,
          // Kasa kartı olan ayda Gelir-gider'in banka POS komisyonunun kuralı (engine salesPosCommission; süren ayda liste kısaysa
          // listenin günleriyle); yoksa satış raporunun ürün başına tahmini (yemek kartı dahil; E-43)
          sub: salesPos
            ? m.kartSubeninPosOrani(salesPos.period ? m.listeninGunleri : "")
            : model.salesCommissionIsPnl(month)
              ? m.ciroBankaKartiPayi(num(st.komisyon * 100, 1), num(model.bankShareOf(month).rate * 100, 1))
              : m.ciroKartliOran(num(st.komisyon * 100, 1), num(model.cardShareOf(month).rate * 100, 1)),
          // para-ağacı: POS komisyonu "Para nereye gitti?" kartında (KDV hariç); kart yabancı şubede çizilmez
          info: salesPos ? posKomisyonuNotu(salesPos, dil) : model.salesCommissionIsPnl(month) ? dok.gelirGiderDekiBanka : dok.satisRaporununTahminiKartli,
          sign: -1,
        },
        ...t.fixedFlow.map((l) => ({
          label: l.label,
          value: -l.amount,
          // Tek kalem grubun adıyla aynıysa ("Kira") alt satır tekrar etmesin
          sub: l.items.length === 1 && l.items[0] === l.label ? "" : l.items.join(", "),
          sign: -1,
          // Balon panelin metnini gösterir (grubu seçilmedikçe; seçim sabit gider penceresinde); satırın `hint`'i modelde
          info: `${panelFlowInfo(l, dil)}${listNote}`,
          edited: l.overridden,
        })),
      ]
    : [];

  const showBreakEven = !!d.dailyAvg && d.breakEvenProgress !== null;

  // Önceki ayla karşılaştırma (aynı metrik, aynı hesap). Süren ayın toplamları tam bir ayla kıyaslanmaz;
  // günlük ortalama iki ayda da aynı temelde (POS ÷ açık gün ya da liste ÷ açık gün) kıyaslanır.
  const prevMonth = shiftMonth(month, -1);
  const prev = dashboard(model, prevMonth, undefined, dil);
  const pt = prev.theoretical;
  const fullMonths = d.monthState === "closed";
  const daily = dailyChange(d, prev);
  // "Tümü"de önceki ayın 1'inden sonra açılan şube büyüme sayılmaz (bulgu 65): POS cirosu ve günlük ortalama iki ayda da
  // açık şubelerle, şubeye bölünemeyen rakamların (net satış, brüt ve net kâr) rozeti yok; ipucu yeni şubeyi söyler
  const same = model.ds.branchView ? null : sameBranchBasis(model.monthInfo, month, branchRows, dil);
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
  const changeNote = (x: number | null) => (x !== null ? (same ? same.note : m.rozetAyinaGoreDegisim(monthLabel(prevMonth))) : (same?.noBadge ?? ""));
  const dailyBasis = same
    ? m.posCirosuAcikGun(same.kept.join(", "))
    : daily.basis === "pos"
      ? m.posCirosuAcikGun2
      : daily.basis === "list"
        ? m.satisListesiAcikGun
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
      const dm = m === month ? d : dashboard(model, m, undefined, dil);
      // para-ağacı: ayın işleri Türkiye'nin aylık işleri (eşleştirme, fatura, harcama, su, sayım, ödeme); yabancı şubede çizilmez
      const all = monthTasks(monthTaskFacts(model, m, dm.monthState, dm.refMonth, { payments, parasut, cashOuts: cashOutState ? monthCashOuts(cashOutState, m, dil) : null }, dil), dil);
      hit = { state: dm.monthState, tasks: all.filter((t) => t.key !== "odeme" && satirAcik(me, t.href)) };
      taskCache.set(m, hit);
    }
    return hit;
  };
  // Kartın ayı: ay seçildiyse o; yoksa ayın ilk 10 gününde işleri bitmemiş biten ay, değilse bu ay (defaultTaskMonth).
  // Sayfanın rakamları satış listesi olan son ayla açılır; kart ve bağlantıları kendi ayını izler
  const taskMonth = monthParam(sp.ay) ?? defaultTaskMonth(new Date(), (m) => taskSummary(tasksOf(m).tasks).monthOpen);
  const { state: taskState, tasks } = tasksOf(taskMonth);
  // para-ağacı: ödemeler işletme geneli Türk lirası; geciken ödeme satırı yabancı şubede çizilmez
  const paymentNotice = overdueNotice(payments, dil);
  const shownAlerts = alertItems;

  // Reçeteye göre kârın düştüğü sabit gider (süren ayda kısa satış listesinde listenin günlerine düşen pay dahil)
  const fm = t?.fixedBreakdown ?? d.fixedMonth;
  // para-ağacı: sabit gider dökümü net kâr kartının (KDV hariç, bordro dahil); kart yabancı şubede çizilmez
  const fixedText = fixedBreakdownText(fm, dil);
  const netTip = t
    ? m.brutKarIndirimlerKdv(t.online ? m.laffogatoNetOnlineSatisi : "", t.listPeriod
          ? m.satisListesiGunleriniKapsiyor(listDaysText(t.listPeriod, dil), t.listPeriod.short ? ` ${commonListText(month, t.listPeriod.short, t.listPeriod.through, dil)}` : "")
          : "", differs(t.netProfit, t.netProfitStandard) ? m.sabitGider(fixedText) : "", d.profitBasis.invoices
          ? m.faturayaGoreDegerGelir
          : m.gelirGiderEGore, changeNote(g.net))
    : "";

  // Ürünler ekranı kişiye açık mı: değilse sekmelerde, kartlarda ve dökümde ürün ve kategori adı bağlantısız
  const urunlerAcik = satirAcik(me, "/panel/urunler");
  const tabs: DashboardTab[] = [
    { value: "kategori", label: m.kategoriler, content: <CategoriesTab urunlerAcik={urunlerAcik} d={d} target={st.hedefMaliyet} menu={menuAverageRow(model.products.filter((p) => p.product.active), dil)} dil={dil} /> },
    ...(d.hasSales
      ? [
          {
            value: "karli",
            label: m.enKarliUrunler,
            short: m.enKarli,
            content: (
              <ProductRank
                month={month}
                urunlerAcik={urunlerAcik}
                icon={<Trophy />}
                title={m.enCokKarGetiren}
                description={m.birimKarAyinSatis}
                columns={[{ label: m.satis, numeric: true }, { label: m.toplamKar, numeric: true }]}
                rows={d.topProducts.map((x) => ({
                  id: x.p.product.id,
                  name: x.p.key,
                  cells: [m.adet(num(x.qty)), <span key="v" className="font-semibold">{para.tl(x.profit)}</span>],
                }))} dil={dil}
              />
            ),
          },
          {
            value: "satan",
            label: m.enCokSatan,
            short: m.cokSatan,
            content: (
              <ProductRank
                month={month}
                urunlerAcik={urunlerAcik}
                icon={<Flame />}
                title={m.enCokSatan}
                description={m.satisAdedineGore}
                columns={[{ label: m.marj, numeric: true }, { label: m.satis, numeric: true }]}
                rows={d.bestSellers.map((x) => ({
                  id: x.p.product.id,
                  name: x.p.key,
                  cells: [pct(x.p.margin), <span key="v" className="font-semibold">{m.adet(num(x.qty))}</span>],
                }))} dil={dil}
              />
            ),
          },
          {
            value: "zayif",
            label: m.enAzKarli,
            short: m.azKarli,
            content: (
              <ProductRank
                month={month}
                urunlerAcik={urunlerAcik}
                icon={<TrendingDown />}
                title={m.satilanlarIcindeEnDusuk}
                description={m.fiyatiniGozdenGecirin}
                columns={[{ label: m.durum, bare: true }, { label: m.fiyat, numeric: true }, { label: m.onerilenFiyat, numeric: true }, { label: m.marj, numeric: true }]}
                rows={d.weakest.map((x) => ({
                  id: x.p.product.id,
                  name: x.p.key,
                  cells: [
                    <StatusBadge key="s" status={x.p.status} />,
                    para.tl(x.p.price),
                    <span key="o" className={cn(x.p.price < x.p.suggestedPrice && "text-bad")}>
                      {para.tl(x.p.suggestedPrice)}
                    </span>,
                    <span key="v" className="font-semibold">
                      {pct(x.p.margin)}
                    </span>,
                  ],
                }))} dil={dil}
              />
            ),
          },
        ]
      : []),
    { value: "gider", label: m.enBuyukGiderler, short: m.giderler, content: <ExpensesTab month={month} items={d.topExpenses} total={d.breakEven.fixed} expenses={d.breakEven.expensesTotal} para={para} dil={dil} /> },
  ];

  return (
    <>
      <PageHeader
        path="/panel"
        title={m.genelBakis}
        description={
          <>
            {monthLabel(month)}
            {d.monthState === "running" ? m.devamEdiyor : d.monthState === "future" ? m.baslamadi : ""}
            {d.info?.openDays ? m.acikGun(d.info.openDays) : ""}
            {d.hasSales ? m.urunSatildi(num(d.sales.qty)) : ""}
            {t?.listPeriod ? m.satisListesi2(listDaysText(t.listPeriod, dil)) : ""}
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
              <a href={`/api/export?ay=${month}&${BRANCH_PARAM}=${encodeURIComponent(scope)}`} download className={buttonClass("secondary")} aria-label={m.calismaKitabiniDisaAktar(monthLabel(month))}>
                <Download size={16} aria-hidden="true" />
                <span className="max-[420px]:hidden">{m.disaAktar}</span>
                <span className="min-[421px]:hidden">{m.aktar}</span>
              </a>
            )}
          </>
        } dil={dil}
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
        {commonMissing ? <Notice tone="neutral" size="sm" title={m.tumuDeSatislarSubelerin} text={commonListText(month, commonMissing.branch, null, dil)} /> : null}
        {paymentNotice ? (
          <Notice
            {...paymentNotice}
            size={paymentNotice.tone === "neutral" ? "sm" : "md"}
            action={paymentNotice.tone === "bad" ? <NoticeLink href="/panel/hatirlaticilar">{m.odemelereBak}</NoticeLink> : undefined}
          />
        ) : null}

        {/* 1. Metrikler (AkmanOS statistic-cards: rakam sayılır, yanında önceki aya göre rozet) */}
        <div className={cn("grid grid-cols-2 gap-3 lg:gap-6 xl:grid-cols-4", KPI_LABELS)}>
          {t ? (
            <>
              <ParaStatBreakdown
                birim={para.birim}
                // para-ağacı: net satış Türk KDV'siyle ve satış listesinin Türk lirası ürünleriyle; yabancı şubede kendi net satış kartı (yabanciNetSatisDokumu, ülkenin oranı)
                {...withComparison(netSalesBreakdown(model, d, urunlerAcik, dil), { month: prevMonth, value: pt?.netSales, growth: g.netSales }, para, dil)}>
                {/* Ekranın tek mor vurgusu: ayın cirosu (kit, DESIGN.md §2.1; sayfada ana eylem düğmesi yok) */}
                <Stat
                  compact
                  accent
                  icon={<Receipt />}
                  label={m.netSatis}
                  info={m.urunSatislari1KdvKasaniza(mk.report, t.online ? m.laffogatoNetOnlineSatisiKafe : "", changeNote(g.netSales))}
                  value={<CountUp value={t.netSales} birim={para.birim} />}
                  badge={<Change para={para} g={g.netSales} prevMonth={prevMonth} prevValue={pt?.netSales} dil={dil} />}
                  sub={
                    // Dar kartta iki satıra iner: satır "·"dan kırılır, ad tutarından ayrılmaz
                    t.online ? (
                      <>
                        <span className="whitespace-nowrap">{`${mk.short} ${para.tl(t.posNetSales)}`}</span> ·{" "}
                        <span className="whitespace-nowrap">laffogato.net {para.tl(t.online.revenue)}</span>
                      </>
                    ) : (
                      m.kdvDahil(para.tl(d.sales.revenue))
                    )
                  }
                />
              </ParaStatBreakdown>
              <ParaStatBreakdown
                birim={para.birim}
                // para-ağacı: brüt kâr Türk KDV'siyle ve Türk lirası reçetelerle; kart yabancı şubede çizilmez
                {...withComparison(grossProfitBreakdown(model, d, dil), { month: prevMonth, value: pt?.grossProfit, growth: g.gross }, para, dil)}>
                <Stat
                  compact
                  icon={<Coins />}
                  label={m.brutKar}
                  info={m.netSatisMalzemeAmbalaj(t.online ? m.laffogatoNetOnlineSatisiReceteye : "", changeNote(g.gross))}
                  value={<CountUp value={t.grossProfit} birim={para.birim} />}
                  badge={<Change para={para} g={g.gross} prevMonth={prevMonth} prevValue={pt?.grossProfit} dil={dil} />}
                  sub={m.marjKiraVePersonel(pct(t.grossProfit / t.netSales))}
                />
              </ParaStatBreakdown>
              <ParaStatBreakdown
                birim={para.birim}
                // para-ağacı: net kâr Türk lirası mal maliyeti ve bordroyla; yabancı şubede kayıtlı giderlerle kâr kartı (yabanciKarDokumu)
                {...withComparison(netProfitBreakdown(model, d, dil), { month: prevMonth, value: pt?.netProfit, growth: g.net }, para, dil)}>
                <Stat
                  compact
                  icon={t.netProfit < 0 ? <TrendingDown /> : <TrendingUp />}
                  label={m.netKarZarar}
                  info={netTip}
                  value={<CountUp value={t.netProfit} birim={para.birim} />}
                  badge={<Change para={para} g={g.net} prevMonth={prevMonth} prevValue={pt?.netProfit} dil={dil} />}
                  tone={t.netProfit < 0 ? "bad" : "good"}
                  sub={
                    <>
                      {/* Standart aylık sabit giderle net kâr (her ay aynı sabit gider; o ayın Gelir-gider'inden farklıysa) */}
                      {differs(t.netProfit, t.netProfitStandard) ? (
                        <span className="flex flex-wrap items-center gap-x-1.5">
                          {m.standartSabitGiderle}
                          <Signed value={t.netProfitStandard} className="whitespace-nowrap">
                            {para.tl(t.netProfitStandard)}
                          </Signed>
                          <InfoTip text={fixedText} />
                        </span>
                      ) : null}
                      {d.actual.hasRevenue ? (
                        <span className="block">
                          {d.profitBasis.title}:{" "}
                          <Signed value={d.actual.profit} className="whitespace-nowrap">
                            {para.tl(d.actual.profit)}
                          </Signed>
                        </span>
                      ) : null}
                    </>
                  }
                />
              </ParaStatBreakdown>
            </>
          ) : (
            <>
              <ParaStatBreakdown
                birim={para.birim}
                // para-ağacı: döküm KDV hariç ciroyu ve Türk KDV'sini yazar; yabancı şubede yabanciPosDokumu
                {...withComparison(posRevenueBreakdown(model, d, dil), { month: prevMonth, value: prevPos, growth: g.pos, basis: same ? m.yalniz(same.kept.join(", ")) : undefined }, para, dil)}>
                <Stat
                  compact
                  icon={<Receipt />}
                  label={m.posCirosuKdvDahil}
                  info={g.pos !== null ? changeNote(g.pos).trim() : undefined}
                  value={<CountUp value={d.info?.posRevenue ?? null} birim={para.birim} />}
                  badge={<Change para={para} g={g.pos} prevMonth={prevMonth} prevValue={prevPos} basis={same ? m.yalniz(same.kept.join(", ")) : undefined} dil={dil} />}
                  sub={d.info?.openDays ? m.gunde(d.info.openDays, d.info.sources?.posRevenue === "kasa" ? m.kasaRaporlarindan : "") : null}
                />
              </ParaStatBreakdown>
              <ParaStatBreakdown
                birim={para.birim}
                // para-ağacı: Türkiye görünümünün dökümü (satış listesi temeli); yabancı şubede yabanciGunlukDokumu
                {...withComparison(dailyAvgBreakdown(d, dil), { month: prevMonth, value: prevDaily, growth: g.daily, basis: dailyBasis }, para, dil)}>
                <Stat
                  compact
                  icon={<CalendarDays />}
                  label={m.gunlukOrtalamaCiro}
                  info={m.posCirosuAcikGunKdv(g.daily !== null ? (same ? same.note : m.rozetAyinaGoreIki(monthLabel(prevMonth), dailyBasis)) : (same?.noBadge ?? ""))}
                  value={<CountUp value={d.dailyAvg} birim={para.birim} />}
                  badge={<Change para={para} g={g.daily} prevMonth={prevMonth} prevValue={prevDaily} basis={dailyBasis} dil={dil} />}
                  sub={m.kdvDahil2}
                />
              </ParaStatBreakdown>
              <ThirdStat
                para={para}
                d={d}
                aySonu={aySonu}
                // para-ağacı: Gelir-gider'in kârı (mal maliyeti ve bordroyla) ya da ay sonu tahmini; yabancı şubede kayıtlı giderlerle kâr kartı
                breakdown={d.monthState === "closed" ? actualProfitBreakdown(model, d, dil) : aySonuStatBreakdown(d, aySonu, dil)} dil={dil}
              />
            </>
          )}
          <ParaStatBreakdown
                birim={para.birim}
                // para-ağacı: başabaş KDV hariç brüt kâr oranı ve bordroyla; kart yabancı şubede çizilmez
                {...breakEvenBreakdown(model, d, dil)}>
            <Stat
              compact
              icon={<Target />}
              label={basabasMetin(dil).olaganBirAydaGunluk}
              // Toplam paranteze alınır: (A + B − C) ÷ oran ÷ gün (dökümle aynı)
              info={m.zararEtmemekIcinGereken(d.breakEven.expensesTotal || d.onlineCover ? "(" : "", para.tl(d.fixedStandardTotal), d.breakEven.expensesTotal ? m.herAyGirilenHarcamalar(para.tl(d.breakEven.expensesTotal)) : "", d.onlineCover ? m.laffogatoNetOnlineSatisinin(monthLabel(d.onlineCover.month), para.tl(d.onlineCover.grossProfit)) : "", d.breakEven.expensesTotal || d.onlineCover ? ")" : "", d.refMonth ? `${monthLabel(d.refMonth)} ` : "", pct(d.grossRatio), st.acikGun, d.breakEven.sharedHidden ? m.isletmeGeneliSabitGiderler : d.breakEven.shared > 0 ? m.isletmeGeneliSabitGiderlerSubenin(para.tl(d.breakEven.shared)) : "", BREAK_EVEN_STANDARD_NOTE)}
              value={<CountUp value={d.breakEvenDaily} birim={para.birim} />}
              sub={
                showBreakEven ? (
                  <>
                    {m.gunlukOrtalama} <span className="whitespace-nowrap">{para.tl(d.dailyAvg)}</span> {m.basabasaGore}
                    <span className="whitespace-nowrap">{pct(d.breakEvenProgress, 0)}</span>
                  </>
                ) : null
              }
            >
              {showBreakEven && d.breakEvenProgress !== null ? <Progress value={d.breakEvenProgress} tone={progressTone(d.breakEvenProgress)} /> : null}
            </Stat>
          </ParaStatBreakdown>
        </div>

        {/* 1b. Süren ayın ay sonu tahmini (docs/AY-SONU-TAHMINI.md): seçili ay ne olursa olsun bu ayın, tam genişlik; online
            kanal seçiliyken yok. Zil ve haftalık özet #ay-sonu-tahmini'ne bağlanır */}
        {aySonu ? (
          // para-ağacı: ay sonu tahmini Türkiye bordrosu ve mal maliyetiyle kurulur (ülkeye göre bordro yok); kart ve kâr hedefi yabancı şubede çizilmez
          <AySonuCard data={aySonu} role="admin" acik={(href) => acikAdres(me, href)} place="genel-bakis" actions={ortak || model.ds.branchView ? <ProfitTargetButton {...aySonuScopeOf(model)} amount={aySonu.target?.amount ?? null} dil={dil} /> : undefined} />
        ) : null}

        {/* 2. Uyarılar + maliyet göstergesi. Yan yana yalnız geniş ekranda: 1024'te kenar çubuğuyla içerik ~750 px
            kalır, 5/12'lik maliyet kartı 270 px'e iner ve "ürün “Düşük kâr”" kutuları sözcük sözcük kırılırdı */}
        <div className="grid grid-cols-1 gap-4 lg:gap-6 xl:grid-cols-12">
          <div className="flex min-w-0 flex-col gap-4 lg:gap-6 xl:col-span-7">
            {stockAlert ? <StockAlertCard data={stockAlert} dil={dil} /> : null}
            {shownPayments ? (
              // para-ağacı: ödemeler işletme geneli Türk lirası; kart yabancı şubede çizilmez
              <DashboardPayments
                items={shownPayments.items}
                {...(shownPayments.sharedHiddenDue > 0 ? { note: sharedRecordsNote(shownPayments.sharedHiddenDue, dil), noteHref: `/panel/hatirlaticilar?${BRANCH_PARAM}=${ALL_BRANCHES}` } : {})}
              />
            ) : null}
            {cashPlan?.view.plan.hasData ? (
              // para-ağacı: nakit planı Türkiye'nin ekranı (işletme geneli Türk lirası); kart yabancı şubede çizilmez
              <DashboardCashPlan plan={cashPlan.view.plan} flow={cashPlan.flow} dil={dil} />
            ) : null}
            {/* İçgörüler kendi Suspense'inde: "Tümü"de şube modelleri kurulurken sayfanın geri kalanı beklemez */}
            <Suspense fallback={null}>
              <IcgoruBolumu model={model} till={till} priceAlerts={priceAlertsP} birim={para.birim} ozetli />
            </Suspense>
            {
              // para-ağacı: uyarılar Türkiye'nin ürün, reçete, fatura ve bordro kayıtlarından; kart yabancı şubede çizilmez
              <DashboardAlerts items={shownAlerts} className="flex-1" />
            }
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
            para={para}
            urunlerAcik={urunlerAcik} dil={dil}
          />
        </div>

        {/* Ayın işleri: eksik veri ve sıradaki iş (rakamların ve uyarıların altında; açık iş yoksa tek satıra kapanır) */}
        <DashboardChecklist month={taskMonth} state={taskState} tasks={tasks} dil={dil} />
        {/* 3. Para nereye gitti + reçete/fatura karşılaştırması (yan yana xl'de: 1024'te kartlar 330 px'e iner) */}
        {t ? (
          <div className="grid grid-cols-1 gap-4 lg:gap-6 xl:grid-cols-2">
            <WaterfallCard month={month} t={t} rows={waterfall} para={para} dil={dil} />
            <Card>
              <CardHeader
                icon={<Scale />}
                title={m.receteyeGoreMiFaturaya}
                description={
                  d.profitBasis.invoices
                    ? m.aradakiFarkFireIkram
                    : m.faturalarIsletmeGenelindeSubeye
                }
              />
              <CardContent className="@container flex flex-1 flex-col gap-4">
                {/* Telefonda da yan yana (iki tutar birlikte okunur); çok dar ekranda alt alta */}
                <div className="grid grid-cols-1 gap-2.5 @[18rem]:grid-cols-2 sm:gap-3">
                  <Well className="p-3 sm:p-3.5">
                    <p className="text-xs font-medium text-ink-mute">{m.receteyeGoreMaliyet}</p>
                    <p className="mt-1 text-lg font-semibold tracking-tight whitespace-nowrap text-ink tabular sm:text-xl">{para.tl(t.material)}</p>
                    <p className="text-xs text-ink-mute">{m.maliyetOrani(pct(d.recipeCostRatio))}</p>
                  </Well>
                  {!d.profitBasis.invoices ? (
                    // Şube seçili: işletmenin bütün mal alımı şubenin satışına bölünmez (bulgu 64)
                    <Well className="p-3 sm:p-3.5">
                      <p className="text-xs font-medium text-ink-mute">{m.faturayaGoreAlim}</p>
                      <p className="mt-1 text-lg font-semibold tracking-tight text-ink sm:text-xl">{m.tumuNde}</p>
                      <p className="text-xs text-ink-mute">
                        {m.isletmeGeneliSubeyeBolunmez}
                        <InfoTip className="ml-1.5 align-middle" text={d.profitBasis.sharedNote ?? ""} />
                      </p>
                    </Well>
                  ) : (
                    <Well className="p-3 sm:p-3.5">
                      <p className="text-xs font-medium text-ink-mute">{m.faturayaGoreAlim}</p>
                      <p className="mt-1 text-lg font-semibold tracking-tight whitespace-nowrap text-ink tabular sm:text-xl">{para.tl(purchases)}</p>
                      <p className="text-xs text-ink-mute">
                        {/* ⓘ oranla birlikte kırılır: dar kutuda tek başına alt satıra düşmez */}
                        {m.maliyetOrani2}
                        <span className="whitespace-nowrap">
                          {pct(d.invoiceCostRatio)}
                          <InfoTip
                            className="ml-1.5 align-middle"
                            text={m.faturaylaAlinanMalKdv}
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
                          {m.farkAlinanHarcanan}
                          <InfoTip text={m.faturaylaAlinanMalReceteye} />
                        </span>
                      }
                      value={<span className="font-semibold whitespace-nowrap">{para.tl(purchases - t.material)}</span>}
                    />
                  ) : null}
                  <KeyValue
                    label={m.karZararReceteyeGore}
                    value={
                      <Signed value={t.netProfit} className="font-semibold whitespace-nowrap">
                        {para.tl(t.netProfit)}
                      </Signed>
                    }
                  />
                  <KeyValue
                    label={m.karZarar(d.profitBasis.label)}
                    value={
                      <Signed value={d.actual.profit} className="font-semibold whitespace-nowrap">
                        {para.tl(d.actual.profit)}
                      </Signed>
                    }
                  />
                  {d.info?.offRevenue ? (
                    <KeyValue
                      label={
                        <span className="inline-flex items-center gap-1.5">
                          {m.odenmezIkram}
                          <InfoTip text={m.ciroDisiSatislarMalzemesi} />
                        </span>
                      }
                      value={
                        <>
                          <span className="whitespace-nowrap">{para.tl(d.info.offRevenue)}</span>
                          <span className="block text-xs whitespace-nowrap text-ink-mute">{m.maliyet(para.tl((d.info.offRevenue / (1 + st.kdv)) * d.sales.avgCostRatio))}</span>
                        </>
                      }
                    />
                  ) : null}
                </div>
                <div className="mt-auto flex flex-wrap gap-2">
                  <ButtonLink href={`/panel/tutarlilik?ay=${month}`} variant="secondary">
                    {m.tutarlilik}
                  </ButtonLink>
                  <ButtonLink href={`/panel/sayim?ay=${month}`} variant="ghost">
                    {m.stokSayimiGir}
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
                  title={m.aylikGelirGider(year)}
                  description={
                    <span className="inline-flex items-center gap-1.5">
                      {d.profitBasis.invoices ? m.gelirGiderTablosundanFaturaya : m.gelirGiderTablosundanMal}
                      <InfoTip text={m.kiraVePersonelGibi} />
                    </span>
                  }
                  actions={
                    <ButtonLink href={`/panel/gelir-gider?yil=${year}`} variant="secondary" size="sm">
                      {m.tabloyuAc} <ArrowRight size={15} aria-hidden="true" />
                    </ButtonLink>
                  }
                />
                <CardContent className="space-y-3">
                  <YearTotals totals={yearSum} para={para} dil={dil} />
                  {/* Telefonda dar iç boşluk: grafiğin lejantı tek satıra sığar, eksen etiketinin üstüne binmez */}
                  <Well className="p-3 sm:p-4">
                    <YearLineChart
                      label={m.aylikGelirGider(year)}
                      birim={para.birim}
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
        {days.length > 1 ? <DailyRevenueCard month={month} days={days} birim={para.birim} dil={dil} /> : null}

        {/* 6. Ayrıntı listeleri tek kartta */}
        <DashboardTabs label={m.ayrintiListesi} tabs={tabs} />
      </div>
    </>
  );
}

/**
 * Yabancı para birimli şubenin Genel bakış'ı (P10a; src/lib/yabanci-rapor.ts, docs/PARA-BICIMI.md › P10a ve P11). Tutarlar
 * şubenin para biriminde (`para`; KES tam şilin). Çizilenler şubenin kendi kaydıdır: ayın POS cirosu ve günlük ortalaması
 * (kasa raporlarından, KDV dahil; önceki aya göre rozet), net satış (KDV hariç: kasanın gün dökümü, dökümsüz günde
 * ülkenin standart oranı; P11), kayıtlı giderlerle kâr / zarar (KDV hariç ciro − şubenin sabit giderleri ve aylık
 * harcamaları; Gelir-gider'in kâr satırıyla aynı sayı, `yabanciKar`; P11), mağazada brüt marj (PN12: kataloğun alış
 * fiyatıyla, maliyeti bilinmeyen satış ayrı; yalnız perakende şubede ve alış maliyetini gören rolde; YabanciBrutMarjKarti),
 * kasa içgörüleri ve ayın günlük cirosu. Ülkenin KDV oranı bilinmiyorsa (`model.ds.yabanciKdv.oran` null) net satış, kâr ve
 * brüt marj çizilmez, not P10a'daki gibi. Düşenler ve nedenleri:
 * - Motorun brüt kârı, motorun net kârı, başabaş, ay sonu tahmini ve kâr hedefi, "Para nereye gitti?", reçete/fatura kartı,
 *   yıl grafiği, maliyet hedefi: Türkiye'nin bordrosuyla, Türk lirası mal maliyeti ve stok devriyle, Türk lirası fiyatlı ürün
 *   reçeteleriyle kurulur (ay sonu tahmini ülkeye göre bordro ister; başabaş mal maliyeti ve bordro).
 * - Yaklaşan ödemeler, geciken ödeme satırı, nakit planı, cari uyarıları: işletme geneli Türk lirası kayıtlar.
 * - Uyarılar, Ayın işleri ve ürün sekmeleri: Türkiye'nin ürün, reçete, hammadde, fatura, sayım ve bordro kayıtlarına bakar;
 *   bağlantıları bu şubede kapalı ekranlara gider. Kritik stok kartı yalnız Marina'nın.
 * - İçgörülerin yapay zekâ özeti: içgörü metinlerinden Türkiye görünümünde yazılır; burada yalnız kurallı içgörüler.
 *   Götürdüğü ekran bu şubede kapalı olan içgörü (ödenmez ve ikram → Zayi & ikram, P10b) düşer.
 * - Satış kaynağı satırı: Türkiye kasalarının AsilPOS geçişini anlatır (yabancı şubenin AsilPOS günü P12'den beri kabul
 *   edilir; satırın o şubeye göre metni ayrı iş).
 * Ay seçimi ve dışa aktarımın kapısı (P6) Türkiye görünümündeki gibi.
 */
async function YabanciGenelBakis({ searchParams, para, role }: { searchParams: PageProps<"/panel">["searchParams"]; para: ParaBicimi; role: Role }) {
  const dil = await istekDili();
  const m = genelBakisMetin(dil);
  const hm = genelBakisHesapMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  const sp = await searchParams;
  const removed = removedNotice(sp.kaldirildi, dil);
  const scope = await currentBranchScope();
  const [model, till, branchRows] = await Promise.all([
    // para-ağacı: modelden yalnız ayın kasa cirosu, açık günü, KDV hariç cirosu (ülkenin oranıyla) ve şubenin kendi sabit gider ve harcama hücreleri okunur; motorun Türk lirası metinleri (bordro, yemek kartı, komisyon) bu görünümde yazılmaz
    loadModel(),
    // Günlük ciro grafiği ve içgörüler: ay bilgisinin okuduğu kasa satırları (okunamazsa ikisi de çizilmez)
    tillRows().catch(() => null),
    listBranches().catch(() => []),
  ]);
  // Dışa aktarım dosyasının kapısı (P6; src/lib/cikti-para.ts): başka para birimli şubede bağlantı yerine metin
  const exportKapali = yabanciKapsamKapali("dosya:/api/export", scope, branchRows);
  const month = resolveMonth(sp.ay, model);
  const months = availableMonths(model);
  const d = dashboard(model, month, undefined, dil);
  const days = till && d.info?.sources?.posRevenue === "kasa" ? monthDays(till, month) : [];
  // Önceki ayla karşılaştırma: POS cirosu yalnız bitmiş ayda, günlük ortalama iki ayda da POS cirosu ÷ açık gün
  const prevMonth = shiftMonth(month, -1);
  const prev = dashboard(model, prevMonth, undefined, dil);
  const gPos = d.monthState === "closed" ? growthOf(d.info?.posRevenue, prev.info?.posRevenue) : null;
  const gDaily = growthOf(d.dailyPosAvg, prev.dailyPosAvg);
  const dailyBasis = m.posCirosuAcikGun2;
  // KDV hariç ciro ve kayıtlı giderlerle kâr (P11): ülkenin oranı biliniyorsa. Net satışın rozeti POS cirosununki gibi
  // yalnız bitmiş ayda; kâr Gelir-gider'in kâr satırıyla aynı hesap (yabanciKar)
  const oran = model.ds.yabanciKdv?.oran ?? null;
  const pm = model.pnlMonth(month);
  const pos = model.posNet(month);
  const kar = yabanciKar(pm);
  const prevNet = model.pnlMonth(prevMonth).revenueNet;
  const gNet = d.monthState === "closed" ? growthOf(pm.revenueNet, prevNet) : null;
  // Brüt marj (PN12): mağazanın kataloğunun alış fiyatıyla; ülkenin oranı biliniyorsa, perakende şubede, alış maliyetini
  // gören rolde ve ayda satış satırı varsa (src/server/perakende/brut-marj.ts)
  const brut = (await yabanciBrutMarjlari(role, scope, branchRows, model.ds, [month]))?.get(month) ?? null;
  // Önceki gün iadeli ayda (PN05) not iadenin cirodan düştüğünü söyler; iadesiz ayda bugünkü gibi
  const not = kdvHaricNotu("genel-bakis", subeYeri(scope, branchRows, dil), para.birim, oran, Boolean(pm.iade), brutMarjNotta(role, scope, branchRows), dil);
  return (
    <>
      <PageHeader
        path="/panel"
        title={m.genelBakis}
        description={
          <>
            {monthLabel(month)}
            {d.monthState === "running" ? m.devamEdiyor : d.monthState === "future" ? m.baslamadi : ""}
            {d.info?.openDays ? m.acikGun(d.info.openDays) : ""}
          </>
        }
        // Satış kaynağı satırı yok: Türkiye kasalarının AsilPOS geçişini anlatır (yabancı şubenin günü P12'den beri kabul edilir; metni ayrı iş)
        actions={
          <>
            <MonthPicker months={months} value={month} />
            {exportKapali ? (
              <KapaliDosya metin={exportKapali} />
            ) : (
              <a href={`/api/export?ay=${month}&${BRANCH_PARAM}=${encodeURIComponent(scope)}`} download className={buttonClass("secondary")} aria-label={m.calismaKitabiniDisaAktar(monthLabel(month))}>
                <Download size={16} aria-hidden="true" />
                <span className="max-[420px]:hidden">{m.disaAktar}</span>
                <span className="min-[421px]:hidden">{m.aktar}</span>
              </a>
            )}
          </>
        } dil={dil}
      />

      <div className="space-y-4 lg:space-y-6">
        {removed ? <Notice tone="neutral" size="sm" live="polite" title={removed.title} text={removed.text} /> : null}
        <Suspense fallback={null}>
          <SystemBanner />
        </Suspense>
        <Notice tone="neutral" size="sm" title={not.title} text={not.text} />

        <div className={cn("grid grid-cols-2 gap-3 lg:gap-6", oran !== null && "xl:grid-cols-4", oran !== null && KPI_LABELS)}>
          <ParaStatBreakdown birim={para.birim} {...withComparison(yabanciPosDokumu(d, para, oran !== null, dil), { month: prevMonth, value: prev.info?.posRevenue, growth: gPos }, para, dil)}>
            <Stat
              compact
              accent
              icon={<Receipt />}
              label={m.posCirosuKdvDahil}
              info={m.kasaRaporlarininCirosuIndirimler(gPos !== null ? m.rozetAyinaGoreDegisim(monthLabel(prevMonth)) : "")}
              value={<CountUp value={d.info?.posRevenue ?? null} birim={para.birim} />}
              badge={<Change para={para} g={gPos} prevMonth={prevMonth} prevValue={prev.info?.posRevenue} dil={dil} />}
              sub={d.info?.openDays ? m.gunde(d.info.openDays, d.info.sources?.posRevenue === "kasa" ? m.kasaRaporlarindan : "") : null}
            />
          </ParaStatBreakdown>
          {oran !== null ? (
            <ParaStatBreakdown birim={para.birim} {...withComparison(yabanciNetSatisDokumu(d, pos, pm.revenue, para, dil), { month: prevMonth, value: prevNet, growth: gNet }, para, dil)}>
              <Stat
                compact
                icon={<Receipt />}
                label={m.netSatisKdvHaric}
                info={m.posCirosuKdvGunun(pm.iade ? m.oncekiGunIadeleriIadenin : "", oranYazisi(oran, dil), gNet !== null ? m.rozetAyinaGoreDegisim(monthLabel(prevMonth)) : "")}
                value={<CountUp value={pm.revenueNet} birim={para.birim} />}
                badge={<Change para={para} g={gNet} prevMonth={prevMonth} prevValue={prevNet} dil={dil} />}
                // Önceki gün iadeli ayda (PN05) KDV dahil karşılığı net ciro (POS cirosu − iade)
                sub={pm.revenue !== null ? (pm.iade ? m.kdvDahilIadeDusulmus(para.tl(kurus(pm.revenue - pm.iade.total))) : m.kdvDahil(para.tl(pm.revenue))) : null}
              />
            </ParaStatBreakdown>
          ) : null}
          <ParaStatBreakdown birim={para.birim} {...withComparison(yabanciGunlukDokumu(d, para, dil), { month: prevMonth, value: prev.dailyPosAvg, growth: gDaily, basis: dailyBasis }, para, dil)}>
            <Stat
              compact
              icon={<CalendarDays />}
              label={m.gunlukOrtalamaCiro}
              info={m.posCirosuAcikGunKdv(gDaily !== null ? m.rozetAyinaGoreIki(monthLabel(prevMonth), dailyBasis) : "")}
              value={<CountUp value={d.dailyPosAvg} birim={para.birim} />}
              badge={<Change para={para} g={gDaily} prevMonth={prevMonth} prevValue={prev.dailyPosAvg} basis={dailyBasis} dil={dil} />}
              sub={m.kdvDahil2}
            />
          </ParaStatBreakdown>
          {oran !== null ? (
            <ParaStatBreakdown birim={para.birim} {...yabanciKarDokumu(model, d, kar, dil)}>
              <Stat
                compact
                icon={kar.kar !== null && kar.kar < 0 ? <TrendingDown /> : <TrendingUp />}
                label={hm.karZararKayitliGiderlerle}
                info={m.kdvHaricCiroSubenin(hm.malStogununDegisimiVe)}
                value={<CountUp value={kar.kar} birim={para.birim} />}
                tone={kar.kar === null ? "default" : kar.kar < 0 ? "bad" : "good"}
                sub={hm.malStogununDegisimiVe}
              />
            </ParaStatBreakdown>
          ) : null}
        </div>

        {brut ? <YabanciBrutMarjKarti month={month} brut={brut} para={para} iadeli={Boolean(pm.iade)} dil={dil} /> : null}

        {/* Kasa içgörüleri (ciro, fiş, ödenmez / ikram, kasa farkı) şubenin para biriminde; modele bağlı olanlar (zayi,
            personel / ciro, ürün maliyeti) Türkiye'nin bordrosu ve reçeteleriyle kurulduğu için verilmez */}
        <Suspense fallback={null}>
          <IcgoruBolumu till={till} birim={para.birim} ozetli={false} />
        </Suspense>

        {days.length > 1 ? <DailyRevenueCard month={month} days={days} birim={para.birim} dil={dil} /> : null}
      </div>
    </>
  );
}

/**
 * Yabancı mağazanın ayının brüt marjı (PN12, K-12a; src/lib/yabanci-brut-marj.ts): maliyeti bilinen satışın KDV hariç cirosu,
 * alış fiyatı × adet, brüt kâr ve marj; maliyeti bilinmeyen satış ayrı satırda, cirodaki payıyla (brüt kâra maliyetsiz
 * girmez). Tutarlar şubenin para biriminde
 */
function YabanciBrutMarjKarti({ month, brut, para, iadeli, dil = "tr" }: { month: string; brut: YabanciBrutMarj; para: ParaBicimi; iadeli: boolean; dil?: Dil }) {
  const m = genelBakisMetin(dil);
  const hm = genelBakisHesapMetin(dil);
  const { monthLabel, pct } = ortakBicim(dil);
  const bos = <span className="text-ink-mute">–</span>;
  return (
    <Card>
      <CardHeader
        icon={<Coins />}
        title={`${hm.brutKarAlisFiyatiyla} · ${monthLabel(month)}`}
        description={
          <span className="inline-flex items-center gap-1.5">
            {m.magazaninKatalogundakiAlisFiyatlariyla}
            <InfoTip text={yabanciBrutNotu(iadeli, dil)} />
          </span>
        }
      />
      <CardContent>
        <Well className="divide-y divide-line px-3 sm:px-4">
          <KeyValue label={m.satisKdvHaricAlis} value={para.tl(brut.bilinen.net)} />
          <KeyValue label={m.malMaliyetiAlisFiyati} value={para.tl(brut.bilinen.maliyet)} />
          <KeyValue strong label={hm.brutKarAlisFiyatiyla} value={brut.brut === null ? bos : para.tl(brut.brut)} />
          <KeyValue label={m.brutMarj} value={brut.marj === null ? bos : pct(brut.marj)} />
          <KeyValue label={m.maliyetiBilinmeyenSatisKdv} value={para.tl(brut.bilinmeyen.ciro)} />
        </Well>
        <p className="mt-3 text-xs leading-5 text-pretty text-ink-mute">{bilinmeyenMaliyetMetni(brut, para.tl, dil)}</p>
      </CardContent>
    </Card>
  );
}

/**
 * Ayın her açık gününün kasa cirosu (KDV dahil, ödenmez / ikram hariç) Arc çubuk grafiğinde; çizgi ve başlık açık
 * günlerin ortalaması, çubuğa gelince o günün cirosu. Satırlar ay bilgisinin okuduğu satırlar (tillRows): toplam ayın POS
 * cirosu
 */
function DailyRevenueCard({ month, days, birim, dil = "tr" }: { month: string; days: { date: string; revenue: number }[]; birim: string; dil?: Dil }) {
  const m = genelBakisMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  return (
    <Card>
      <CardHeader
        icon={<ChartNoAxesColumn />}
        title={m.gunlukCiro(monthLabel(month))}
        description={
          <span className="inline-flex items-center gap-1.5">
            {m.kasaRaporlarindanKdvDahil(days.length)}
            <InfoTip text={m.herAcikGununZ} />
          </span>
        }
        actions={
          <ButtonLink href={`/panel/kasa?ay=${month}`} variant="secondary" size="sm">
            {m.kasa} <ArrowRight size={15} aria-hidden="true" />
          </ButtonLink>
        }
      />
      <CardContent>
        <Well className="p-3 sm:p-4">
          <DailyRevenueBars
            label={m.gunlukCiro(monthLabel(month))}
            period={monthLabel(month)}
            birim={birim}
            days={days.map((x) => ({ key: x.date, label: longDateTR(x.date, dil), axis: String(Number(x.date.slice(8))), value: x.revenue }))}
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
// para-ağacı: Gelir-gider'in kârı (mal maliyeti ve bordroyla) ya da ay sonu tahmini; Türkiye görünümünün kartı
function ThirdStat({ d, aySonu, breakdown, para, dil = "tr" }: { d: DashboardData; aySonu: AySonu | null; breakdown: CardBreakdown; para: ParaBicimi; dil?: Dil }) {
  const m = genelBakisMetin(dil);
  if (d.monthState === "closed") {
    const has = d.actual.hasRevenue || d.actual.expenses > 0;
    return (
      <ParaStatBreakdown birim={para.birim} {...breakdown}>
        <Stat
          compact
          icon={d.actual.profit < 0 ? <TrendingDown /> : <TrendingUp />}
          label={m.karZarar2(d.profitBasis.label)}
          info={m.ayBittiTahminYerine(d.profitBasis.invoices ? "" : m.subeSeciliykenMalMaliyeti)}
          value={<CountUp value={has ? d.actual.profit : null} birim={para.birim} />}
          tone={!has ? "default" : d.actual.profit < 0 ? "bad" : "good"}
          sub={
            // Dokunmatikte satır yüksekliğini büyütmeden görünmez kenarla 44px dokunma alanı
            <Link
              href={`/panel/gelir-gider?yil=${d.month.slice(0, 4)}`}
              className="relative hover:text-ink hover:underline pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-3.5 pointer-coarse:after:content-['']"
            >
              {m.gelirGiderTablosundan}
            </Link>
          }
        />
      </ParaStatBreakdown>
    );
  }
  // Kartla aynı rakam: orta tahmin, 100 ₺'ye yuvarlı ("≈")
  const own = aySonu && aySonu.month === d.month ? aySonu : null;
  const mid = own?.profit ? roundTl(own.profit.mid) : null;
  const early = own && !own.profit ? aySonuNotes(own).find((n) => n.code === "erken" || n.code === "oran-yok") : undefined;
  return (
    <ParaStatBreakdown birim={para.birim} {...breakdown}>
      <Stat
        compact
        icon={mid !== null && mid < 0 ? <TrendingDown /> : <TrendingUp />}
        label={m.aySonuTahminiKar}
        info={AY_SONU_STAT_INFO}
        value={mid === null ? <CountUp value={null} birim={para.birim} /> : <>≈ <CountUp value={mid} birim={para.birim} /></>}
        tone={mid === null ? "default" : mid < 0 ? "bad" : "good"}
        sub={
          own?.profit ? (
            // Dar kartta iki satıra iner: "·"dan kırılır
            <>
              <span className="whitespace-nowrap">{m.temkinli(approx(own.profit.low))}</span> · <span className="whitespace-nowrap">{m.iyimser(approx(own.profit.high))}</span>
            </>
          ) : d.monthState === "future" ? (
            m.ayBaslamadi
          ) : early ? (
            early.title
          ) : (
            m.kasasiOlanSubedeHesaplanir
          )
        }
      />
    </ParaStatBreakdown>
  );
}

/** Süren ayın "Ay sonu tahmini kâr/zarar" rakamının dökümü: kartın dökümüyle aynı (aySonuBreakdown, §12.5) */
function aySonuStatBreakdown(d: DashboardData, aySonu: AySonu | null, dil: Dil = "tr"): CardBreakdown {
  const m = genelBakisMetin(dil);
  if (aySonu && aySonu.month === d.month) return { ...aySonuBreakdown(aySonu), order: "given", shares: false };
  return {
    title: aySonuTitle(d.month),
    description: AY_SONU_STAT_INFO,
    groups: [],
    empty: d.monthState === "future" ? m.ayBaslamadi2 : m.tahminYalnizSurenAy,
  };
}

// para-ağacı: maliyet hedefi Türk lirası fiyatlı reçetelerden ve KDV hariç net satıştan; Türkiye görünümünün kartı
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
  para,
  urunlerAcik,
 dil = "tr" }: {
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
  para: ParaBicimi;
  /** Ürünler ekranı kişiye açık mı: değilse sayılar bağlantısız */
  urunlerAcik: boolean;
 dil?: Dil }) {
  const m = genelBakisMetin(dil);
  const { pct, num, monthShort, monthLabel } = ortakBicim(dil);
  const gaugeTone = recipeRatio === null ? "brand" : recipeRatio > target + 0.1 ? "bad" : recipeRatio > target ? "warn" : "brand";
  const segTone = (m: YearMonth): "good" | "bad" | "empty" => (!m.active ? "empty" : m.profit < 0 ? "bad" : "good");
  const profitMonths = months.filter((m) => segTone(m) === "good").length;
  const lossMonths = months.filter((m) => segTone(m) === "bad").length;
  return (
    <Card className={className}>
      <CardHeader icon={<Percent />} title={m.maliyetHedefi} description={m.malzemeMaliyetiNetSatis(pct(target, 0))} />
      <CardContent className="space-y-5">
        <Well className="pt-5">
          {recipeRatio !== null ? (
            <Gauge value={recipeRatio} target={target} display={pct(recipeRatio)} label={m.receteyeGoreMaliyetOrani} tone={gaugeTone} />
          ) : (
            <p className="py-6 text-center text-sm text-ink-mute">{m.satisVerisiGelinceBu}</p>
          )}
          <div className="mt-4 grid grid-cols-2 divide-x divide-line border-t border-line pt-3 text-center">
            <div>
              <p className="text-xs text-ink-mute">{m.hedef}</p>
              <p className="text-sm font-semibold text-ink tabular">{pct(target, 0)}</p>
            </div>
            <div>
              <p className="text-xs text-ink-mute">{m.faturayaGore}</p>
              {basis.invoices ? (
                <p className="text-sm font-semibold text-ink tabular">{pct(invoiceRatio)}</p>
              ) : (
                // Şube seçili: faturalar işletme genelinde, şubenin satışına bölünmez (bulgu 64)
                <p className="text-sm font-semibold text-ink">
                  {m.tumuNde}
                  <InfoTip className="ml-1.5 align-middle" text={basis.sharedNote ?? ""} />
                </p>
              )}
            </div>
          </div>
        </Well>

        <div>
          <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-ink">
            {m.fiyatKontrolu}
            <InfoTip text={m.hedefMaliyetOraniOnerilen(num(target * 100))} />
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <CountLink href={urunlerAcik ? "/panel/urunler?durum=Düşük kâr" : null} value={lowCount} label={m.urunDusukKar} tone="bad" />
            <CountLink href={urunlerAcik ? "/panel/urunler?durum=Dikkat" : null} value={attentionCount} label={m.urunDikkat} tone="warn" />
          </div>
        </div>

        <div className="border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
              {m.karZarar3(year)}
              <InfoTip text={m.herAyGelirGider(basis.invoices ? m.faturayaGore2 : m.malMaliyetiSubeninSatisindan)} />
            </h3>
            <p className="flex items-center gap-1.5">
              <Badge tone="green" className="tabular">
                {m.ayKar(profitMonths)}
              </Badge>
              <Badge tone="red" className="tabular">
                {m.ayZarar(lossMonths)}
              </Badge>
            </p>
          </div>
          <SegmentStrip
            className="mt-3"
            activeKey={month}
            showLabels
            segments={months.map((x) => ({
              key: x.month,
              tone: segTone(x),
              short: monthShort(x.month),
              // Renk tek başına anlam taşımasın: ipucu ve ekran okuyucu metni kâr/zarar ve seçili ayı da söyler
              label: `${monthLabel(x.month)}: ${x.active ? `${x.profit < 0 ? m.zarar : m.kar} ${para.tl(Math.abs(x.profit))}` : x.missingRevenue ? m.ciroGirilmedi : x.future ? m.henuzBaslamadi : m.veriYok}${
                x.month === month ? m.seciliAy : ""
              }`,
            }))}
          />
        </div>
      </CardContent>
    </Card>
  );
}

/** Sayı ve gittiği liste; `href` null: ekran kişiye kapalı, yalnız sayı */
function CountLink({ href, value, label, tone }: { href: string | null; value: number; label: string; tone: "bad" | "warn" }) {
  const sayi = (
    <span className="min-w-0">
      <span className={cn("block text-2xl leading-7 font-semibold tracking-tight tabular", value ? (tone === "bad" ? "text-bad" : "text-warn") : "text-ink")}>{value}</span>
      <span className="text-xs text-ink-mute">{label}</span>
    </span>
  );
  if (href === null) return <div className="rounded-card bg-surface px-3.5 py-3 ring-1 ring-line">{sayi}</div>;
  return (
    <Link
      href={href}
      className="group flex items-center justify-between gap-2 rounded-card bg-surface px-3.5 py-3 ring-1 ring-line transition-shadow outline-none hover:ring-line-strong focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      {sayi}
      <ArrowRight size={16} className="shrink-0 text-ink-quiet transition-colors group-hover:text-ink" aria-hidden="true" />
    </Link>
  );
}

// para-ağacı: "Para nereye gitti?" KDV hariç net satıştan ve bordrolu sabit giderden; Türkiye görünümünün kartı
function WaterfallCard({ month, t, rows, para, dil = "tr" }: { month: string; t: Theoretical; rows: FlowRow[]; para: ParaBicimi; dil?: Dil }) {
  const m = genelBakisMetin(dil);
  const { monthLabel, pct } = ortakBicim(dil);
  const loss = t.netProfit < 0;
  const f = t.fixedBreakdown;
  return (
    <Card>
      <CardHeader
        icon={<Wallet />}
        title={m.paraNereyeGitti(monthLabel(month))}
        description={
          <>
            {m.kdvHaricMalzemeMaliyeti}
            <InfoTip
              className="ml-1.5"
              text={m.sabitGiderler4Grupta}
            />
          </>
        }
      />
      <CardContent className="flex flex-1 flex-col gap-3">
        <MoneyFlow rows={rows} netSales={t.netSales} netProfit={t.netProfit} />
        <FixedReconcile f={f} dil={dil} />
        <div className="rounded-card bg-panel-deep px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <span className="flex min-w-0 items-center gap-2.5 text-sm font-semibold text-ink">
              <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-[3px]", loss ? "bg-bad" : "bg-lime")} />
              {m.netKarZarar2(monthLabel(month))}
            </span>
            <span className="flex items-baseline gap-1.5">
              <Signed value={t.netProfit} className={cn("text-lg font-semibold tracking-tight", !loss && "text-good")}>
                {para.tl(t.netProfit)}
              </Signed>
              <span className="text-xs text-ink-mute tabular" title={m.netSatisaOrani}>
                {pct(t.netSales ? t.netProfit / t.netSales : null, 0)}
              </span>
            </span>
          </div>
          {differs(t.netProfit, t.netProfitStandard) ? (
            <p className="mt-1 flex flex-wrap items-center justify-between gap-x-3 text-xs text-ink-mute">
              <span>{m.standartAylikSabitGiderle}</span>
              <Signed value={t.netProfitStandard} className="font-medium whitespace-nowrap">
                {para.tl(t.netProfitStandard)}
              </Signed>
            </p>
          ) : null}
        </div>
        <p className="text-xs text-ink-mute">{m.vergiVeTekSeferlik}</p>
      </CardContent>
    </Card>
  );
}

/**
 * "Bütün menü" alt satırının ortalamaları: basit ortalama (her ürün bir oy),
 * reçetesi olmayan ürün katılmaz (Ürünler listesinin alt satırıyla aynı kural: menuAverages).
 */
function menuAverageRow(products: { status: ProductStatus; costRatio: number; margin: number; unitProfit: number }[], dil: Dil = "tr") {
  const m = genelBakisMetin(dil);
  const avg = menuAverages(products);
  const reciped = products.filter((p) => p.status !== m.receteYok);
  return {
    count: avg.count,
    margin: avg.margin,
    costRatio: avg.costRatio,
    unitProfit: reciped.length ? reciped.reduce((a, p) => a + p.unitProfit, 0) / reciped.length : null,
  };
}

// para-ağacı: kategori marjları Türk lirası fiyatlı ürünlerden; Türkiye görünümünün sekmesi
function CategoriesTab({ d, target, menu, urunlerAcik, dil = "tr" }: { d: DashboardData; target: number; menu: ReturnType<typeof menuAverageRow>; urunlerAcik: boolean; dil?: Dil }) {
  const m = genelBakisMetin(dil);
  const { monthShort, monthLabel } = ortakBicim(dil);
  const other = d.categoryMonthIsOther && d.categoryMonth;
  return (
    <CategoriesPanel
      urunlerAcik={urunlerAcik}
      cats={d.categories}
      target={target}
      menu={menu}
      salesMonth={other ? `${monthShort(d.categoryMonth!)} ${d.categoryMonth!.slice(0, 4)}` : null}
      description={m.ortDegerlerMenudekiUrunlerin(!d.categoryMonth
          ? m.satisVerisiYok
          : other
            ? m.urunSatisRaporuYok(monthLabel(d.month), monthLabel(d.categoryMonth))
            : m.satisAdediVeSatis(monthLabel(d.categoryMonth)))}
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
  urunlerAcik,
 dil = "tr" }: {
  icon: ReactNode;
  title: string;
  description: string;
  /** `bare`: telefon listesinde etiketsiz (rozet kendini anlatır) */
  columns: { label: string; numeric?: boolean; bare?: boolean }[];
  rows: { id: number; name: string; cells: ReactNode[] }[];
  month: string;
  /** Ürünler ekranı kişiye açık mı: değilse ürün adı bağlantısız */
  urunlerAcik: boolean;
 dil?: Dil }) {
  const m = genelBakisMetin(dil);
  return (
    <>
      <CardHeader
        icon={icon}
        title={title}
        description={description}
        actions={
          <ButtonLink href={`/panel/analiz?ay=${month}`} variant="secondary" size="sm">
            <ChartScatter size={15} aria-hidden="true" />
            {m.butunUrunler}
          </ButtonLink>
        }
      />
      {rows.length ? (
        <>
          {/* Telefon: sıra + ürün adı + asıl değer (son sütun) bir satırda, diğer sütunlar altında etiketleriyle.
              Asıl değerin adı listenin üstünde bir kez görünür (tablo başlığı gibi); ekran okuyucu her satırda okur. */}
          <div className="mx-4 flex items-end justify-between gap-3 border-b border-line pb-1.5 text-xs font-medium text-ink-mute sm:hidden" aria-hidden="true">
            <span className="pl-8">{m.urun}</span>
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
                      {urunlerAcik ? (
                        <Link href={productHref(r.id, month)} className="flex min-h-11 min-w-0 items-center text-[15px] font-medium text-pretty text-ink hover:underline">
                          {r.name.replaceAll("|", " · ")}
                        </Link>
                      ) : (
                        <span className="flex min-h-11 min-w-0 items-center text-[15px] font-medium text-pretty text-ink">{r.name.replaceAll("|", " · ")}</span>
                      )}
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
                  <TH>{m.urun}</TH>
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
                      {urunlerAcik ? (
                        <Link href={productHref(r.id, month)} className="inline-flex min-h-9 items-center font-medium pointer-coarse:min-h-11 text-ink hover:underline">
                          {r.name.replaceAll("|", " · ")}
                        </Link>
                      ) : (
                        <span className="inline-flex min-h-9 items-center font-medium text-ink pointer-coarse:min-h-11">{r.name.replaceAll("|", " · ")}</span>
                      )}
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
          title={m.veriYok2}
          description={m.buAyMenudekiUrunlerle}
          action={
            <ButtonLink href={`/panel/satislar?ay=${month}`} variant="secondary" size="sm">
              {m.satislaraGit}
            </ButtonLink>
          }
        />
      )}
      {rows.length ? <CardFooter>{m.ilkUrunButunMenunun(rows.length)}</CardFooter> : null}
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

function ExpensesTab({ month, items, total, expenses, para, dil = "tr" }: { month: string; items: { name: string; amount: number }[]; total: number; expenses: number; para: ParaBicimi; dil?: Dil }) {
  const m = genelBakisMetin(dil);
  const { pct, monthLabel } = ortakBicim(dil);
  const top = items.slice(0, TOP_EXPENSES);
  const rest = items.slice(TOP_EXPENSES);
  const restSum = rest.reduce((s, e) => s + e.amount, 0);
  const share = (v: number) => (total > 0 ? pct(v / total, 0) : "–");
  return (
    <>
      <CardHeader
        icon={<Wallet />}
        title={m.enBuyukAylikGider}
        description={
          <>
            {m.standartAylikSabitGider(monthLabel(month))}{expenses ? m.veHerAyGirilen : ""}{" "}
            <span className="font-medium whitespace-nowrap text-ink tabular">{para.tl(total)}</span> {m.yuzdeToplamdakiPayi}
          </>
        }
        actions={
          <ButtonLink href="/panel/giderler" variant="secondary" size="sm">
            {m.sabitGiderler} <ArrowRight size={15} aria-hidden="true" />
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
                      <span className="font-semibold text-ink tabular">{para.tl(e.amount)}</span>
                      <span className="ml-1.5 inline-block min-w-9 text-right text-xs text-ink-mute tabular">{share(e.amount)}</span>
                    </span>
                  </div>
                  <Meter value={e.amount / top[0].amount} index={i} />
                </li>
              ))}
            </ul>
            {rest.length ? (
              <p className="mt-4 flex items-baseline justify-between gap-3 border-t border-line pt-3 text-sm text-ink-mute">
                <span className="min-w-0">{m.digerKalem(rest.length)}</span>
                <span className="shrink-0 whitespace-nowrap">
                  <span className="font-medium text-ink tabular">{para.tl(restSum)}</span>
                  <span className="ml-1.5 inline-block min-w-9 text-right text-xs tabular">{share(restSum)}</span>
                </span>
              </p>
            ) : null}
          </Well>
        ) : (
          <EmptyState
            title={m.giderKalemiYok}
            description={m.sabitGiderleriVePersoneli}
            action={
              <ButtonLink href="/panel/giderler" variant="primary" size="sm">
                {m.giderEkle}
              </ButtonLink>
            }
          />
        )}
      </CardContent>
    </>
  );
}

/** Yıl grafiğinin üstünde: veri olan ayların toplam cirosu, gideri ve kâr/zararı */
// para-ağacı: Gelir-gider'in KDV hariç yıl toplamları; Türkiye görünümünün kartı
function YearTotals({ totals, para, dil = "tr" }: { totals: YearTotalsData; para: ParaBicimi; dil?: Dil }) {
  const m = genelBakisMetin(dil);
  const { revenueNet: revenue, expenses, profit } = totals;
  const cells = [
    { label: m.ciroKdvHaric, value: <span className="whitespace-nowrap">{para.tl(revenue)}</span> },
    { label: m.giderler, value: <span className="whitespace-nowrap">{para.tl(expenses)}</span> },
    {
      label: m.karZarar4,
      value: (
        <Signed value={profit} className="whitespace-nowrap">
          {para.tl(profit)}
        </Signed>
      ),
    },
  ];
  return (
    <div>
      <p className="mb-1.5 text-xs text-ink-mute">
        {m.ayinToplami(totals.counted.length)}
        {totals.missingRevenue.length ? ` · ${totals.missingRevenue.map((r) => missingRevenueText(r, dil)).join(" · ")}` : ""}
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
 * bekletmez. Okunamazsa kart çizilmez. `birim` seçili kapsamın para birimi (tutarlar şubenin para biriminde, P8/P10a).
 * `ozetli`: günlük yapay zekâ özeti okunur ve yazılır (Türkiye görünümü); yabancı şubede özet yok
 */
async function IcgoruBolumu({ birim, ozetli, ...yukle }: NonNullable<Parameters<typeof loadIcgoruler>[0]> & { birim: string; ozetli: boolean }) {
  const icgoruler = await loadIcgoruler(yukle).catch((e: unknown) => {
    console.error("[icgoruler]", e);
    return null;
  });
  if (!icgoruler) return null;
  if (!ozetli) {
    // Yabancı para birimli şube (P10a): götürdüğü ekran o şubede kapalı olan not düşer (ör. ödenmez ve ikram oranı →
    // Zayi & ikram, P10b'ye dek kapalı); ölü bağlantı çizilmez
    const tip = await seciliSubeTipi();
    const items = icgoruler.items.filter((x) => ekranTipteAcik(x.href, tip) && ekranParadaAcik(x.href, birim, tip));
    return <IcgoruKarti items={items} veri={icgoruler.veri} birim={birim} ozet={null} />;
  }
  // Günlük yapay zekâ özeti (AI1 Katman 2, docs/ICGORULER.md › Günlük özet): bugünkü kayıt varsa kartta; yoksa sayfa
  // gönderildikten sonra bir kez yazılır (ayar, anahtar ve aylık tutar sınırı izin verirse), sonraki açılışta görünür
  const [me, scope, acik] = await Promise.all([requireAdmin("sube"), currentBranchScope(), insightSummaryOn()]);
  // Özet kapsamın kimliğiyle saklanır ve öbür yöneticilerle paylaşılır: şubelerle sınırlı yöneticide ne okunur ne yazılır (kurallı
  // içgörüler yine onun şubelerinden)
  const on = acik && !kapsamliMi(me);
  // Asistanın önerileri (AS1-7, docs/ASISTAN-ISLEMLER.md § 1.20): kişiye günde en çok 3, kapatılan 7 gün gelmez; okunamazsa
  // düşer. Asistan şubelerle sınırlı yöneticide kapalı: içgörü önerisiz çizilir, kaydı da tutulmaz
  const gosterilen = await onerileriSec(me, icgoruler.items);
  const day = businessDate();
  // Ayar kapatılınca bugünkü kayıtlı özet de gizlenir (yalnız kurallı içgörüler)
  const ozet = on ? await loadInsightSummary(scope, day).catch(() => null) : null;
  if (on && !ozet && icgoruler.items.length) {
    const scopeName = icgoruler.branchNames.length === 1 ? icgoruler.branchNames[0] : genelBakisMetin.tr.tumu;
    const items = icgoruler.items;
    // yönetici-kapsamı: kapali günlük özet sınırlı yöneticinin isteğinde yazılmaz (yukarıda `on`)
    after(() =>
      ensureInsightSummary({ scope, scopeName, day, items, userId: me.id ?? null })
        .then((r) => {
          if (r === "hata") console.error("[icgoru-ozeti] yazılamadı");
        })
        .catch((e: unknown) => console.error("[icgoru-ozeti]", e)),
    );
  }
  // para-ağacı: öneri yalnız ana para birimli görünümde (yabancı şube yukarıda önerisiz döner); kart sözleşmenin Türk lirası önizlemesiyle açılır
  const oneriEylemleri = gosterilen.some((x) => x.oneri) ? { ac: asistanOnerisiniAc, kapat: asistanOnerisiniKapat } : undefined;
  return (
    <IcgoruKarti
      items={gosterilen}
      veri={icgoruler.veri}
      birim={birim}
      kapaliAdresler={kapaliAdresler(me, gosterilen)}
      ozet={ozet?.text ?? null}
      oneriEylemleri={oneriEylemleri}
    />
  );
}
