import { Boxes, ReceiptText } from "lucide-react";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { tipKapisi } from "@/components/panel/tip-kapisi";
import { BranchChooser } from "@/components/panel/branch-chooser";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs, SectionTabsSkeleton } from "@/components/panel/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { SegmentedLinks } from "@/components/ui/segmented";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import type { BranchRow } from "@/lib/branches";
import type { SubeTipi } from "@/lib/sube-tipi";
import { dateTR, monthLabel, monthShort, num } from "@/lib/format";
import { addDays, dayAblativeTR, dayMonthTR, shiftMonth } from "@/lib/reminders";
import { siteBranchOf } from "@/lib/site-sales/calc";
import {
  daysLeftText,
  LEAD_DAY_CHOICES,
  MIN_AVG_DAYS,
  parseLeadDays,
  receiptListNote,
  receiptsElsewhereText,
  SAFETY_DAYS,
  STOCK_ESTIMATE_OTHER_BRANCH,
  STOCK_ESTIMATE_PATH,
  stockQty,
  thresholdInputValue,
  type EstimateOnlineSummary,
  type SkippedRows,
  type StockEstimateLine,
} from "@/lib/stock-estimate";
import { INVOICE_SHARED } from "@/lib/invoice-branch";
import { cn } from "@/lib/utils";
import { adminActor } from "@/lib/roles";
import { requireCan } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { seciliParaBirimi, seciliSubeTipi } from "@/server/ekran-tipi";
import { loadReceiptInvoices, loadStockEstimate, pickStockBranch, type ReceiptList } from "@/server/data/stock-estimate";
import { readBranchSalesState, type BranchSalesSyncState } from "@/server/site-sales/sync";

import { OnlineRefresh } from "./online-refresh";
import { ReceiptChoice } from "./receipt-choice";
import { ThresholdInput } from "./threshold-input";

export const metadata: Metadata = { title: "Tahmini stok" };

/** Tek cümle, şube adıyla birlikte 100 harfi geçmez (docs/planlar/ux-sade.md §8) */
const DESCRIPTION = "Son sayımdan beri gelen mal, AsilPOS ve online satış, zayi ve ikramla hesaplanan stok.";

/**
 * Başlık ve Stok sekmeleri (ekran Stok sayımı'nın alt ekranı: sekmede Sayım seçili). Yüklenirken (`yukleniyor`) rol,
 * şubenin tipi ve para birimi bilinmez: sekme yerine aynı boyda iskelet (SectionTabsSkeleton; tipsiz çizilen sekmeler
 * Kenya şubesinde bir an kapalı ekranları gösteriyordu); sekmeler içerik gelince.
 */
function Header({
  role,
  meta,
  branch,
  tip,
  para,
  yukleniyor = false,
}: {
  role: "admin" | "staff";
  meta?: ReactNode;
  branch?: string;
  tip?: SubeTipi | null;
  para?: string | null;
  yukleniyor?: boolean;
}) {
  return (
    <PageHeader
      path={STOCK_ESTIMATE_PATH}
      role={role}
      title="Tahmini stok"
      description={branch ? `${branch} · ${DESCRIPTION}` : DESCRIPTION}
      meta={meta}
      // Seçili şubenin tipinde ya da para biriminde kapalı sekme yok (KP-10, P3): Kenya'da Sayım, Zayi & ikram ve Tutarlılık
      // kapalı, sekme kalmayınca çubuk çizilmez
      tabs={yukleniyor ? <SectionTabsSkeleton /> : <SectionTabs section="stok" current="/panel/sayim" role={role} tip={tip} para={para} />}
    />
  );
}

/**
 * Tahmini stok (docs/STOK-TAHMINI.md): seçili şubenin (Tuzla ve Marina aynı kuralla, kendi verisiyle), AsilPOS'a geçildiyse.
 * "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa önce şube sorulur (Stok sayımı gibi). İki rol açar (Stok sayımı'nın alt
 * ekranı); eşik, eşik önerisi, online siparişleri yenileme ve faturanın şubesi yalnız yöneticide. Ekranda para yok: tutar,
 * fiyat ve fatura tutarı gösterilmez. `?tedarik=` eşik önerisinin tedarik süresidir (gün; LEAD_DAY_CHOICES).
 */
export default function StockEstimatePage({ searchParams }: PageProps<"/panel/sayim/tahmini">) {
  return (
    <Suspense
      fallback={
        <>
          <Header role="staff" yukleniyor />
          <PageSkeleton rows={10} />
        </>
      }
    >
      <StockEstimateContent searchParams={searchParams} />
    </Suspense>
  );
}

async function StockEstimateContent({ searchParams }: { searchParams: PageProps<"/panel/sayim/tahmini">["searchParams"] }) {
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  // yönetici-kapsamı: sube görünüm düzeyi
  const kapali = await tipKapisi("/panel/sayim/tahmini", { admin: user.role === "admin" });
  if (kapali) {
    return (
      <>
        <PageHeader path="/panel/sayim/tahmini" role={user.role} title="Tahmini stok" />
        {kapali}
      </>
    );
  }
  const [tip, para] = await Promise.all([seciliSubeTipi(), seciliParaBirimi()]);
  const leadDays = parseLeadDays((await searchParams).tedarik);
  // yönetici-kapsamı: sube görünüm düzeyi
  const admin = user.role === "admin";
  // Şube: seçili şube; "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa sorulur. Şubesine kilitli personelin
  // seçimi zaten kendi şubesidir (docs/SUBE.md › Personel hesabının şubesi): başka şubenin stoğunu görmez
  const pick = await pickStockBranch(undefined, { ekran: STOCK_ESTIMATE_PATH });
  if ("ask" in pick) {
    return (
      <>
        <Header role={user.role} tip={tip} para={para} />
        <BranchChooser
          title="Hangi şubenin tahmini stoğu?"
          description="Tahmini stok şube başına hesaplanır. Şubeyi seçin; tahmin o şubenin sayımı, satışı ve faturalarıyla açılır."
          path={STOCK_ESTIMATE_PATH}
          params={{ tedarik: String(leadDays) }}
          branches={pick.tills}
        />
      </>
    );
  }
  const branchId = pick.id;
  const data = await loadStockEstimate(branchId, undefined, undefined, { leadDays });
  if (!data) {
    return (
      <>
        <Header role={user.role} branch={pick.name} tip={tip} para={para} />
        <Notice
          tone="neutral"
          title={STOCK_ESTIMATE_OTHER_BRANCH}
          text={`${pick.name} AsilPOS'a geçmedi (ya da geçiş günü seçilmedi). Satışlar AsilPOS'tan gün gün gelmeye başlayınca tahmin açılır.`}
        />
      </>
    );
  }
  const { estimate, today, asilposFrom } = data;
  // Faturanın şubesi kartı yalnız yöneticide ve tahmin başladıysa (dönemin faturaları)
  const siteBranch = siteBranchOf(branchId);
  const [receipts, branches, onlineState] = await Promise.all([
    // Şubenin (şube ayrımı parça 5): şubenin ve şubesi seçilmemiş faturalar, öbürü sayı olarak
    admin && estimate.from ? loadReceiptInvoices(estimate.from, today, undefined, undefined, branchId) : Promise.resolve<ReceiptList>({ invoices: [], total: 0, unassigned: 0 }),
    admin ? listBranches() : Promise.resolve<BranchRow[]>([]),
    admin && estimate.online?.missingMonths.length && siteBranch ? readBranchSalesState(siteBranch) : Promise.resolve<BranchSalesSyncState | null>(null),
  ]);
  const physical = branches.filter((b) => b.active && b.kind === "fiziksel").map((b) => ({ id: b.id, name: b.name }));
  // Sayaç bütün dönemden (liste en çok 100 faturayı gösterir; bulgu 42)
  const unassigned = receipts.unassigned;
  const listNote = receiptListNote(receipts.invoices.length, receipts.total, receipts.unassigned);
  const elsewhereNote = receiptsElsewhereText(receipts.elsewhere);
  const meta =
    estimate.from !== null
      ? `${estimate.lastDay ? `Son gün sonu ${dayMonthTR(estimate.lastDay)}` : "Henüz gün sonu gelmedi"} · bugünün satışı gün sonuyla gelir`
      : undefined;
  // Tahmin hiç başlamadıysa hangi sayımla başlayacağı: AsilPOS'un sayıldığı ilk günü kapsayan ay ya da bitmiş son ay
  const firstMonth = addDays(asilposFrom, -1).slice(0, 7);
  const lastFinished = shiftMonth(today.slice(0, 7), -1);
  const startMonth = lastFinished > firstMonth ? lastFinished : firstMonth;
  const online = estimate.online;
  const skipped = estimate.unmatched.lines + estimate.noRecipe.lines + (online?.unmatched.lines ?? 0);
  // Ortalama yeterli günden: "kaç gün yeter" ve eşik önerisi var
  const hasAverage = estimate.avgDays >= MIN_AVG_DAYS;
  const leadHref = (n: number) => `${STOCK_ESTIMATE_PATH}?tedarik=${n}`;

  return (
    <>
      <Header role={user.role} meta={meta} branch={pick.name} tip={tip} para={para} />
      <div className="space-y-4">
        {estimate.counts.tahmin === 0 ? (
          <Notice
            tone="neutral"
            title={`Tahmin ${monthLabel(startMonth)} sayımı girilince başlar`}
            text={
              asilposFrom > today
                ? `AsilPOS'un satışı ${dayAblativeTR(asilposFrom)} itibaren sayılacak; ay sonu sayımı tahminin başlangıcıdır.`
                : `AsilPOS'un satışı ${dayAblativeTR(asilposFrom)} beri gün gün geliyor; ay sonu sayımı tahminin başlangıcıdır.`
            }
          />
        ) : null}
        {admin && unassigned > 0 ? (
          <Notice
            tone="neutral"
            title={`${num(unassigned)} faturanın şubesi seçilmedi`}
            text="Bu şubeye gelen faturayı seçin; seçilmeyen fatura tahmine girmez. Faturalar'daki “Şubesi seçilmemiş” kutusu da aynı seçimdir."
            action={<NoticeLink href="#faturalar">Faturalara git</NoticeLink>}
          />
        ) : null}
        {admin && estimate.missingDays.length ? (
          <Notice tone="neutral" title={`${num(estimate.missingDays.length)} günün AsilPOS gün sonu gelmedi`} text="O günlerin satışı tahmine girmedi; stok olduğundan fazla görünür.">
            <p>
              {estimate.missingDays.map((d) => dayMonthTR(d)).join(", ")}. AsilPOS&apos;ta Kasa › Geçmiş günler&apos;de o günün Z raporundan Gönder&apos;e basın.
            </p>
          </Notice>
        ) : null}
        {admin && online?.missingMonths.length ? (
          <Notice
            tone="neutral"
            title={`Online siparişler alınmadı: ${online.missingMonths.map(monthLabel).join(", ")}`}
            text="O ayların kasadan geçmeyen online siparişi düşülmedi; stok olduğundan fazla görünür."
            action={<OnlineRefresh months={online.missingMonths.slice(-6)} branchId={branchId} />}
          >
            <p>
              Günlük iş bu ayı ve önceki iki ayı her sabah laffogato.net&apos;ten alır; Gelir-gider&apos;deki Siteden yenile de alır.
              {onlineState?.lastError ? ` Son deneme: ${onlineState.lastError}` : ""}
            </p>
          </Notice>
        ) : null}
        {admin && skipped ? (
          <Notice tone="neutral" title={`${num(skipped)} satır tüketime girmedi`} text="Ürüne bağlı olmayan ya da reçetesi boş: malzemesi düşülmedi, stok fazla görünür.">
            {estimate.unmatched.lines ? <p>{skippedText("Ürüne bağlı değil", estimate.unmatched)} Ayarlar › AsilPOS (kasa)&apos;da bağlanır.</p> : null}
            {online?.unmatched.lines ? <p>{skippedText("Online, panel ürününe bağlı değil", online.unmatched)} Ürünler › Site menüsü&apos;nde bağlanır.</p> : null}
            {estimate.noRecipe.lines ? <p>{skippedText("Reçetesi boş", estimate.noRecipe)} Ürünler & kârlılık&apos;ta reçete yazılır.</p> : null}
          </Notice>
        ) : null}

        <Card>
          <CardHeader
            icon={<Boxes />}
            title="Malzemeler"
            description="Rakamlar tahminidir; gerçek stok ay sonu sayımıdır."
            meta={
              <>
                <span className="tabular">{num(estimate.lines.length)} malzeme</span>
                {estimate.critical.length ? (
                  <Badge tone="red" dot>
                    {num(estimate.critical.length)} kritik
                  </Badge>
                ) : null}
                {estimate.counts["sayim-yok"] ? <span className="tabular">· {num(estimate.counts["sayim-yok"])} sayım yok</span> : null}
              </>
            }
          />
          <CardContent className="px-3 sm:px-5">
            {estimate.counts.tahmin ? (
              <div className="space-y-3 pb-3 text-[13px] text-ink-mute">
                {online ? <p>{onlineText(online)}</p> : null}
                {admin ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <span className="font-medium text-ink">Eşik önerisi · tedarik süresi</span>
                    <SegmentedLinks label="Tedarik süresi" value={String(estimate.leadDays)} options={LEAD_DAY_CHOICES.map((n) => ({ value: String(n), label: `${n} gün`, href: leadHref(n) }))} />
                    <span className="basis-full">
                      {hasAverage
                        ? `Öneri = son ${num(estimate.avgWindow)} günün günlük kullanımı × (${num(estimate.leadDays)} gün tedarik + ${num(SAFETY_DAYS)} gün emniyet). Kendiliğinden yazılmaz: Öneri'ye dokunup Kaydet'e basın.`
                        : `Kaç gün yeteceği ve eşik önerisi için son ${num(estimate.avgWindow)} günde en az ${num(MIN_AVG_DAYS)} gün sonu gerekir.`}
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}
            {/* Geniş ekranda tablo, telefonda kart (docs/TASARIM.md §6) */}
            <TableWrap className="-mx-2 max-md:hidden">
              <Table>
                <THead>
                  <tr>
                    <TH>Malzeme</TH>
                    <TH numeric>Son sayım</TH>
                    <TH numeric>Gelen</TH>
                    <TH numeric>Satış</TH>
                    {online ? <TH numeric>Online</TH> : null}
                    <TH numeric>Zayi ve ikram</TH>
                    <TH numeric>Tahmini</TH>
                    <TH numeric>Yeter</TH>
                    <TH>Kritik eşik</TH>
                  </tr>
                </THead>
                <tbody>
                  {estimate.lines.map((l) => (
                    <TR key={l.ingredientId}>
                      <TD>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{l.name}</span>
                          <StatusBadge line={l} />
                        </span>
                      </TD>
                      <TD numeric>{countText(l)}</TD>
                      <TD numeric>{signed(l.purchased, l, "+")}</TD>
                      <TD numeric>{signed(l.sold, l, "−")}</TD>
                      {online ? <TD numeric>{signed(l.online, l, "−")}</TD> : null}
                      <TD numeric>{signed(l.wasted, l, "−")}</TD>
                      <TD numeric>
                        <EstimateValue line={l} />
                      </TD>
                      <TD numeric>
                        <DaysLeft line={l} />
                      </TD>
                      <TD>{admin ? <Threshold line={l} branchId={branchId} /> : thresholdText(l)}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            </TableWrap>
            <ul className="divide-y divide-line-strong/70 md:hidden">
              {estimate.lines.map((l) => (
                <li key={l.ingredientId} className="space-y-2 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium text-ink">{l.name}</span>
                      <StatusBadge line={l} />
                    </span>
                    <span className="shrink-0 text-right">
                      <EstimateValue line={l} />
                      {l.daysLeft !== null ? (
                        <span className="block text-[12px] text-ink-mute">
                          <DaysLeft line={l} /> yeter
                        </span>
                      ) : null}
                    </span>
                  </div>
                  {l.status === "tahmin" ? (
                    <p className="text-[13px] text-ink-mute tabular">
                      Sayım {countText(l)} · gelen {signed(l.purchased, l, "+")} · satış {signed(l.sold, l, "−")}
                      {online ? ` · online ${signed(l.online, l, "−")}` : ""} · zayi ve ikram {signed(l.wasted, l, "−")}
                    </p>
                  ) : null}
                  <div className="flex items-center gap-2 text-[13px] text-ink-mute">
                    <span>Kritik eşik</span>
                    {admin ? <Threshold line={l} branchId={branchId} /> : <span className="text-ink tabular">{thresholdText(l)}</span>}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        {admin && estimate.from ? (
          <Card id="faturalar" className="scroll-mt-20">
            <CardHeader
              icon={<ReceiptText />}
              title="Bu şubeye gelen faturalar"
              description="Faturanın şubesi: bu şubeye geleni seçin. Seçim Faturalar'daki şubeyle aynıdır; fatura o şubenin görünümüne geçer."
              meta={<span className="tabular">{`${dayAblativeTR(estimate.from)} bugüne · ${num(receipts.total)} fatura`}</span>}
            />
            <CardContent className="px-3 sm:px-5">
              {receipts.invoices.length ? (
                <ul className="divide-y divide-line-strong/70">
                  {/* Şubesi seçilmeyenler önce (sunucu sıralar), sonra şubesi ya da işletme geneli seçilmişler; ikisi de en yeni önce */}
                  {receipts.invoices.map((inv) => (
                    <li key={inv.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                      <span className="min-w-0">
                        <span className="block font-medium text-ink">
                          {inv.supplier} <span className="font-normal text-ink-mute tabular">· {dateTR(inv.date)}</span>
                        </span>
                        <span className="block text-[13px] text-ink-mute">
                          {inv.items.join(", ")}
                          {inv.more ? ` ve ${num(inv.more)} kalem daha` : ""}
                        </span>
                      </span>
                      <ReceiptChoice invoiceId={inv.id} label={`${inv.supplier} ${dateTR(inv.date)}`} value={inv.companyWide ? INVOICE_SHARED : inv.branchId} branches={physical} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="pb-1 text-[13px] text-ink-mute">Bu dönemde hammaddeye bağlı kalemi olan fatura yok.</p>
              )}
              {listNote ? <p className="border-t border-line-strong/70 pt-3 pb-1 text-[13px] text-ink-mute">{listNote}</p> : null}
              {elsewhereNote ? <p className="border-t border-line-strong/70 pt-3 pb-1 text-[13px] text-ink-mute">{elsewhereNote}</p> : null}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </>
  );
}

/** "Online: kasadan geçmeyen 34 sipariş düşüldü · kasada ödenen 5 sipariş AsilPOS satışında sayıldı · bu ayın kaydı 9 Aralık gününe kadar." */
function onlineText(o: EstimateOnlineSummary): string {
  const parts = [`Online: kasadan geçmeyen ${num(o.orders)} sipariş düşüldü`];
  if (o.tillOrders) parts.push(`kasada ödenen ${num(o.tillOrders)} sipariş AsilPOS satışında sayıldı`);
  if (o.through) parts.push(`bu ayın kaydı ${dayMonthTR(o.through)} gününe kadar`);
  return `${parts.join(" · ")}.`;
}

/** "Ürüne bağlı değil (2 satır, 4 adet): PUMPKIN LATTE, TADIM." */
function skippedText(head: string, s: SkippedRows): string {
  const rest = s.names > s.top.length ? ` ve ${num(s.names - s.top.length)} ad daha` : "";
  return `${head} (${num(s.lines)} satır, ${num(s.qty, 1)} adet): ${s.top.join(", ")}${rest}.`;
}

/** Sayılan miktar ve ayı: "10 LT · Kas" */
function countText(l: StockEstimateLine): string {
  if (l.counted === null || !l.countMonth) return "–";
  return `${stockQty(l.counted, l)} · ${monthShort(l.countMonth)}`;
}

/** Hareket: "+12 LT", "−2,1 LT"; tahmin yoksa ya da hareket yoksa "–" */
function signed(v: number | null, l: StockEstimateLine, sign: "+" | "−"): string {
  if (v === null || Math.abs(v) < 1e-9) return "–";
  const text = stockQty(Math.abs(v), l);
  // Eksi alış (iade fazla) ve eksi zayi olmaz; alışta eksi işaretle yazılır
  return v < 0 ? `−${text}` : `${sign}${text}`;
}

function thresholdText(l: StockEstimateLine): string {
  return l.threshold === null ? "Yok" : stockQty(l.threshold, l);
}

function StatusBadge({ line }: { line: StockEstimateLine }) {
  if (line.critical)
    return (
      <Badge tone="red" dot>
        Kritik
      </Badge>
    );
  if (line.status === "sayim-yok") return <Badge tone="gray">Sayım yok</Badge>;
  if (line.status === "asilpos-oncesi") return <Badge tone="gray">Sayım AsilPOS&apos;tan önce</Badge>;
  return null;
}

/** Tahmini miktar: "≈ 16,8 LT"; kritikse kırmızı ve kalın, tahmin yoksa "–" */
function EstimateValue({ line }: { line: StockEstimateLine }) {
  if (line.estimate === null) return <span className="text-ink-quiet">–</span>;
  return (
    <span className={cn("font-semibold tabular", line.critical ? "text-bad" : "text-ink")}>
      ≈ {line.estimate < 0 ? `−${stockQty(-line.estimate, line)}` : stockQty(line.estimate, line)}
    </span>
  );
}

/** Kaç gün yeter: "≈ 4 gün"; eşiğin altındaysa ya da 3 günden azsa kırmızı; bilinmiyorsa "–" */
function DaysLeft({ line }: { line: StockEstimateLine }) {
  if (line.daysLeft === null) return <span className="text-ink-quiet">–</span>;
  return <span className={cn("tabular", line.critical || line.daysLeft < 3 ? "font-medium text-bad" : "text-ink")}>{daysLeftText(line.daysLeft)}</span>;
}

function Threshold({ line, branchId }: { line: StockEstimateLine; branchId: string }) {
  const initial = thresholdInputValue(line.threshold, line.factor);
  const suggestion = line.suggestedThreshold !== null ? thresholdInputValue(line.suggestedThreshold, line.factor) : null;
  return <ThresholdInput key={initial} branchId={branchId} ingredientId={line.ingredientId} name={line.name} unit={line.unit} initial={initial} suggestion={suggestion} />;
}
