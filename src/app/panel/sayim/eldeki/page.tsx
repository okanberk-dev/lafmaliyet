import { Boxes, FileClock, History, Lock, PackageOpen, Unlink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { tipKapisi } from "@/components/panel/tip-kapisi";
import { BranchChooser } from "@/components/panel/branch-chooser";
import { LineAiSlot, ScanAllLinesButton } from "@/components/panel/line-ai";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import { Terim } from "@/components/ui/terim";
import { dateTimeTR, monthLabel, num, tl } from "@/lib/format";
import { countGroupName } from "@/lib/ingredient-lists";
import type { NamedList } from "@/lib/named-list";
import { dayAblativeTR, dayMonthTR } from "@/lib/reminders";
import { isLineAiKind } from "@/lib/invoice-line-ai";
import { invoiceToStockText } from "@/lib/stok-defteri/kabul";
import { negativeBalanceBadge, type StockLedgerKip } from "@/lib/stok-defteri/mal-girisi";
import { LEDGER_ALERT_LABEL, ledgerAlertStatus, ledgerAlertText, type LedgerAlert } from "@/lib/stok-defteri/uyari";
import { staffAlertRows, stockLedgerAudience, type StaffAlertRow } from "@/lib/stok-defteri/gorunum";
import { adminActor } from "@/lib/roles";
import {
  invoiceIdOfRef,
  lastSealedNote,
  LEDGER_MOVE_LABEL,
  moveHistory,
  moveSourceText,
  onHandValue,
  openingAdditionConfirmText,
  openingIncomplete,
  openingViewNote,
  PENDING_ENTRY_ACTION,
  PENDING_ENTRY_LABEL,
  pendingEntryCount,
  pendingTotals,
  resealConfirmText,
  resealStateText,
  sealButtonIssue,
  sealConfirmText,
  sealStateText,
  STOCK_LEDGER_PATH,
  STOCK_PERIOD_PATH,
  untrackedNoticeText,
  untrackedNoticeTitle,
  type InvoiceInfo,
  type LedgerResealState,
  type LedgerSealState,
  type OnHandLine,
  type OpeningExtra,
  type PendingEntry,
  type PendingSale,
  type RecipelessLine,
} from "@/lib/stok-defteri";
import { acikAdres } from "@/lib/yonetici-kapsami";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope, currentBranchView, currentPhysicalBranch, gorunurSubeler } from "@/server/branch-scope";
import { loadLedgerView, type LedgerView } from "@/server/data/stok-defteri";
import { ekranAcikSubeler } from "@/server/ekran-tipi";
import { lineAiPage, type LineAiPage } from "@/server/invoice-line-ai";

import {
  AcceptInvoiceButton,
  AddOpeningButton,
  PullInvoicesButton,
  ResealLedgerButton,
  SealLedgerButton,
  StartLedgerButton,
  StopLedgerButton,
  UndoZeroFillButton,
  ZeroRemainingButton,
} from "./ledger-actions";

export const metadata: Metadata = { title: "Eldeki stok" };
// Bekleyen girişler'deki "Öner" ve "Hepsini tara" bu sayfanın sunucu eylemiyle yapay zekâ çağırır (Haiku 20 sn + Opus 30 sn)
export const maxDuration = 60;

/** Tek cümle, 100 harfi geçmez (docs/planlar/ux-sade.md §8) */
// TERİM-1: "sürekli stok" açıklama balonlu (src/lib/terimler.ts)
const DESCRIPTION = (
  <>
    Şubenin <Terim ad="sürekli stok">sürekli stoğu</Terim>: başlangıç sayımı, faturayla giren ve satışla düşen malzeme.
  </>
);

/**
 * Başlık ve Stok sekmeleri (Stok sayımı'nın alt ekranı: sekmede Sayım seçili). Rol bilinmeden (yükleniyor) personelin
 * sekmeleri çizilir; yöneticinin sekmeleri içerik gelince eklenir.
 */
function Header({ role, meta, actions }: { role: "admin" | "staff"; meta?: ReactNode; actions?: ReactNode }) {
  return (
    <PageHeader
      path={STOCK_LEDGER_PATH}
      role={role}
      title="Eldeki stok"
      description={DESCRIPTION}
      meta={meta}
      actions={actions}
      tabs={<SectionTabs section="stok" current="/panel/sayim" role={role} />}
    />
  );
}

/**
 * Eldeki stok (docs/STOK-DEFTERI.md; tasarım docs/planlar/surekli-stok.md §6, §11.1): seçili şubenin sürekli stok
 * defteri. Yalnız yönetici; eldeki stok = başlangıç sayımı + faturayla giren (ST1-3) − satış düşüşü (satış × satış
 * günündeki reçete, fire, zayi, ikram, iptal, online; ST1-2). Girmeyen kalem ve faturalar Bekleyenler'de. Defter açılmamış
 * şubede "Sürekli stoğu başlat" (yalnız en son tam sayımdan), açıksa "Durdur". `?malzeme=<id>` malzemenin hareket
 * geçmişini açar (§11.2). "Dönem mührü" kartı (ST1-6 dilim 2b): Dönemi mühürle düğmesi ve onay penceresi, şubenin son
 * mühürlü dönemi; yalnız yönetici ve yalnız tek şube seçiliyken (Tümü'de önce şube sorulur).
 */
export default function StockLedgerPage({ searchParams }: PageProps<"/panel/sayim/eldeki">) {
  return (
    <Suspense
      fallback={
        <>
          <Header role="staff" />
          <PageSkeleton rows={10} />
        </>
      }
    >
      <StockLedgerContent searchParams={searchParams} />
    </Suspense>
  );
}

async function StockLedgerContent({ searchParams }: { searchParams: PageProps<"/panel/sayim/eldeki">["searchParams"] }) {
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  // yönetici-kapsamı: sube görünüm düzeyi
  const kapali = await tipKapisi("/panel/sayim/eldeki", { admin: user.role === "admin" });
  if (kapali) {
    return (
      <>
        <PageHeader path="/panel/sayim/eldeki" role={user.role} title="Eldeki stok" />
        {kapali}
      </>
    );
  }
  const raw = (await searchParams).malzeme;
  const focus = Number(Array.isArray(raw) ? raw[0] : raw);
  // Görünüm kuralı tek yerde (src/lib/stok-defteri/gorunum.ts): asistanın stok araçları da aynı işleve sorar
  if (stockLedgerAudience(user.realRole) !== "admin") {
    // Personelin görünümü (ST1-5b, K9): yalnız biten ve azalan malzemelerin adı ve durumu; miktar, asgari seviye, değer ve
    // "kaç gün" sunucuda süzülür, personelin yanıtına hiç gitmez
    const branch = await currentPhysicalBranch();
    const view = await loadLedgerView(branch.id);
    const rows = staffAlertRows(view);
    return (
      <>
        <Header role={user.role} />
        <StaffAlerts branchName={branch.name} rows={rows} open={view.periods.some((p) => p.status === "acik")} />
      </>
    );
  }
  // Defter şube başına (K8): seçili fiziksel şube; "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa şube sorulur
  // Şube sorusu kişinin görebildiği şubelerle (KP-56 kural b, `gorunurSubeler`): şubesiz personele mağaza ve yurt dışı
  // şubesinin düğmesi çıkmaz; görebildiği tek şube kalınca soru hiç sorulmaz. Yönetici, müdür ve kilitli personelde bugünkü gibi
  const [branch, g, scope, stockView] = await Promise.all([currentPhysicalBranch(), gorunurSubeler(), currentBranchScope(), currentBranchView("stok_degeri")]);
  const branches = g.kutuk;
  // Sorulan şubeler ekranın açık olduğu şubeler (`ekranAcikSubeler`, sayfanın kapısıyla aynı kural): kafe ekranı olan stok
  // sayfası mağazanın düğmesini kimseye (yönetici dahil) göstermez; düğme "bu şubede kullanılmıyor" kartına götürüyordu
  const tills = ekranAcikSubeler(STOCK_LEDGER_PATH, g.subeler);
  if (tills.length > 1 && !tills.some((b) => b.id === scope)) {
    return (
      <>
        <Header role="admin" />
        <BranchChooser title="Hangi şubenin stoğu?" description="Sürekli stok şube başına tutulur. Şubeyi seçin." path={STOCK_LEDGER_PATH} branches={tills} />
      </>
    );
  }
  // Mühür durumu (Dönem mührü kartı) yalnız bu sayfada istenir: kapatan sayım, engelin ön denetimi, bekleyen kayıtlar
  const view = await loadLedgerView(branch.id, new Date(), { seal: true });
  const { current, opening, lines, start, outflows } = view;
  // Fatura kalemine yapay zekâ önerisi (ST1-AI): bağlanmamış, çarpanı ya da birimi bekleyen kalemlerin saklı önerileri (istek gitmez)
  const lineAi = await lineAiPage([...new Set(view.pending.filter((e) => isLineAiKind(e.kind)).map((e) => e.key))]);
  const waiting = pendingEntryCount(view.pending) + (outflows?.pending.length ?? 0);
  const focused = Number.isInteger(focus) && focus > 0 ? (lines.find((l) => l.ingredientId === focus) ?? null) : null;
  const name = view.branch?.name ?? branch.name;
  const open = current?.status === "acik";
  const canStart = !open && start.month !== null && start.issue === null;
  // Açılış Stok değeri alanının şube kipiyle okunur (§6.3); kişinin Stok sayımı ekranı firma genelindeyse orada başka tutar
  const viewNote = openingViewNote(stockView, branches.filter((b) => b.active).length);
  // Dönem mührü (ST1-6 dilim 2b): yalnız yönetici. Bu dal zaten yalnız yöneticinin (adminActor: müdür ve personel "staff"
  // düzeyindedir, yukarıdaki personel dalında kalır; öteki yalnız-yönetici ekranları gibi tek kapı `user.role`); eylem ayrıca
  // requireAdmin. Kapatan sayım varken kart Malzemeler'in üstünde (yapılacak iş), yoksa en altta
  const lastSealed = lastSealedNote(view.periods);
  const sealCard = view.seal || lastSealed ? <SealCard branchId={branch.id} name={name} seal={view.seal} lastSealed={lastSealed} reseal={view.reseal} /> : null;
  // Sayım mühürden sonra değiştiyse (6-3b) kart da yapılacak iştir: Malzemeler'in üstünde
  const sealDue = view.seal?.closingMonth != null || view.reseal !== null;

  const startCard = !open ? (
    <Card>
      <CardHeader
        icon={<PackageOpen />}
        title={current ? `${name}: yeniden başlat` : `${name}: sürekli stok açık değil`}
        description="Defter şubenin en son tam sayımından açılır; o günden sonra satış ve faturalarla yürür. Başlangıçtan önceki hiçbir kayıt değişmez."
        actions={
          canStart && start.month && start.startsOn ? (
            <StartLedgerButton
              branchId={branch.id}
              month={start.month}
              title={`${name}: ${monthLabel(start.month)} sayımından başlatılsın mı?`}
              description={
                <>
                  Defter {dayAblativeTR(start.startsOn)} itibaren yazar; açılış değeri şubenin Stok sayımı tutarıdır (Yalnız şube görünümü, {tl(start.value, 2)}).{viewNote ? ` ${viewNote}` : ""} Başlangıç geri
                  alınamaz: daha eski bir ay seçilemez, yeniden başlatmak için daha yeni bir tam sayım gerekir. Stok sayımı, Gelir-gider ve kapalı aylar
                  değişmez.
                </>
              }
            />
          ) : undefined
        }
      />
      <CardContent className="space-y-3 text-[13px] text-ink-mute">
        {canStart && start.month && start.startsOn ? (
          <p>
            Başlangıç: <span className="font-medium text-ink">{monthLabel(start.month)} sayımı</span> (şubenin en son tam sayımı) · açılış değeri{" "}
            <span className="tabular text-ink">{tl(start.value, 2)}</span> (Yalnız şube görünümü) · defter {dayAblativeTR(start.startsOn)} itibaren.
            {viewNote ? <span className="mt-1 block">{viewNote}</span> : null}
          </p>
        ) : (
          <>
            <Notice tone="neutral" size="sm" title="Şimdi başlatılamaz" text={start.issue ?? "Şubenin tam bir sayımı yok."} />
            {/* Eksik sayım (ST1-5a): kalan kalemleri sayın ya da yönetici onayıyla 0 sayın (geri alınabilir) */}
            {start.incomplete && start.incomplete.counted > 0 && start.incomplete.missing > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[12px]">
                  Kalan {num(start.incomplete.missing)} kalem gerçekten stokta yoksa 0 sayabilirsiniz; sonradan boşa döndürülebilir.
                </p>
                <ZeroRemainingButton
                  branchId={branch.id}
                  month={start.incomplete.month}
                  monthName={monthLabel(start.incomplete.month)}
                  missing={start.incomplete.missing}
                  names={start.incomplete.names}
                />
              </div>
            ) : null}
          </>
        )}
        {start.zeroFill ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-note px-4 py-3">
            <p className="text-[12px]">
              <span className="font-medium text-ink">{monthLabel(start.zeroFill.month)} sayımında {num(start.zeroFill.count)} kalem 0 sayıldı</span> · {start.zeroFill.by ?? "yönetici"} ·{" "}
              {dateTimeTR(start.zeroFill.at)}. Yanlışsa sürekli stok başlamadan boşa döndürebilirsiniz.
            </p>
            <UndoZeroFillButton branchId={branch.id} fillId={start.zeroFill.id} />
          </div>
        ) : null}
      </CardContent>
    </Card>
  ) : null;

  const meta =
    current && opening ? (
      <span className="tabular">
        {/* Durdurulan dönemin rakamları durdurulduğu günde biter (periodEnd): başlık da o günü yazar */}
        {monthLabel(opening.month)} sayımından beri · {dayMonthTR(opening.startsOn)} – {current.status === "durduruldu" && view.through && view.through >= opening.startsOn ? dayMonthTR(view.through) : "bugün"}
        {current.status === "durduruldu" ? " · durduruldu" : ""}
        {waiting > 0 ? (
          <>
            {" · "}
            <a href="#bekleyenler" className="underline decoration-ink/30 underline-offset-2 hover:decoration-ink">
              {num(waiting)} bekleyen
            </a>
          </>
        ) : null}
      </span>
    ) : undefined;

  return (
    <>
      <Header
        role="admin"
        meta={meta}
        actions={
          <>
            {open && view.invoiceFlow.linked ? <PullInvoicesButton branchId={branch.id} /> : null}
            <ButtonLink href={STOCK_PERIOD_PATH} variant="secondary">
              Geçmiş dönem
            </ButtonLink>
            {open ? <StopLedgerButton branchId={branch.id} branchName={name} /> : null}
          </>
        }
      />
      <div className="space-y-4">
        {current?.status === "durduruldu" ? (
          <Notice
            tone="neutral"
            title="Sürekli stok durduruldu"
            text={`${current.stoppedAt ? dateTimeTR(current.stoppedAt) : ""}${current.stoppedBy ? ` · ${current.stoppedBy}` : ""}. Dönem okunur kaldı; yeniden başlatmak için daha yeni bir tam sayım gerekir.`}
          />
        ) : null}
        {startCard}
        {current && opening ? (
          <>
            <InflowNotice view={view} branchId={branch.id} />
            <OutflowNotices view={view} branchId={branch.id} branchName={name} />
            {openingIncomplete(opening, view.addition) ? (
              <Notice
                tone="warn"
                size="sm"
                title={`${monthLabel(opening.month)} sayımı artık tam değil`}
                text="Başlatıldıktan sonra sayımdan kalem silinmiş ya da listeye kalem eklenmiş: sayılmayan kalem defterde yok."
              />
            ) : null}
            {focused ? <HistoryCard line={focused} invoices={new Map(Object.entries(view.invoiceInfo).map(([id, info]) => [Number(id), info]))} /> : null}
            {view.recipeless.length ? <RecipelessCard lines={view.recipeless} countGroups={view.countGroups} /> : null}
            {view.alerts.length ? <AlertsNotice alerts={view.alerts} /> : null}
            {sealDue ? sealCard : null}
            <LinesCard lines={lines} countGroups={view.countGroups} extras={opening.extras} openingValue={opening.value} viewNote={viewNote} kip={view.kip} thresholds={view.thresholds} />
            {waiting > 0 || view.pending.length ? (
              <div id="bekleyenler" className="space-y-4">
                {view.pending.length ? <PendingEntriesCard entries={view.pending} branchId={branch.id} lineAi={lineAi} acik={(href) => acikAdres(user, href) !== null} /> : null}
                {outflows?.pending.length ? <PendingCard pending={outflows.pending} /> : null}
              </div>
            ) : null}
            {!sealDue ? sealCard : null}
          </>
        ) : null}
      </div>
    </>
  );
}

/**
 * Dönem mührü (yalnız yönetici; ST1-6 dilim 2b, docs/STOK-DEFTERI.md › Dönem mührü): Dönemi mühürle düğmesi (kapatan tam sayım
 * yoksa ya da engel varsa basılamaz, nedeni ve ne yapılacağı açıklamada; engel varken kendiliğinden mühür vaat edilmez), sayımın
 * ne zaman kesinleşip günlük işin ne zaman kendiliğinden mühürleyeceği ve şubenin son mühürlü dönemi (hangi aylar, ne zaman,
 * elle mi kendiliğinden mi). Rakam yok (pencerede yalnız bekleyen kayıtların sayısı). Personel ve müdür bu kartı görmez
 */
function SealCard({
  branchId,
  name,
  seal,
  lastSealed,
  reseal,
}: {
  branchId: string;
  name: string;
  seal: LedgerSealState | null;
  lastSealed: string | null;
  reseal: LedgerResealState | null;
}) {
  const confirm = seal?.closingMonth ? sealConfirmText({ branch: name, state: { ...seal, closingMonth: seal.closingMonth } }) : null;
  const resealConfirm = reseal ? resealConfirmText({ branch: name, state: reseal }) : null;
  return (
    <Card>
      <CardHeader
        icon={<Lock />}
        title="Dönem mührü"
        description={seal ? sealStateText(seal) : "Açık sürekli stok yok: mühürlenecek dönem yok."}
        actions={
          seal ? (
            <SealLedgerButton
              branchId={branchId}
              branchName={name}
              periodId={seal.periodId}
              closingMonth={seal.closingMonth}
              issue={sealButtonIssue(seal)}
              title={confirm?.title ?? ""}
              lines={confirm?.lines ?? []}
            />
          ) : undefined
        }
      />
      {lastSealed || reseal ? (
        <CardContent className="space-y-3 text-[13px] text-ink-mute">
          {lastSealed ? (
            <p>
              Son mühürlü dönem: <span className="text-ink">{lastSealed}</span>
            </p>
          ) : null}
          {/* "Sayım mühürden sonra değişti" (ST1-6 dilim 6-3b): saklı özet bugünkü sayımla karşılaştırılır; kendiliğinden yeniden mühür yok */}
          {reseal && resealConfirm ? (
            <div className="flex flex-wrap items-start justify-between gap-3">
              <Notice tone="warn" size="sm" title="Sayım mühürden sonra değişti" text={resealStateText(reseal)} />
              <ResealLedgerButton
                branchId={branchId}
                branchName={name}
                periodId={reseal.periodId}
                changeKey={reseal.key}
                issue={reseal.issue}
                title={resealConfirm.title}
                lines={resealConfirm.lines}
              />
            </div>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}

/** Kalem satırının durum rozetleri (eksi bakiye, yeniden sayılmalı). Eksinin rengi ve açıklaması şubenin stok kipine göre (§9.1) */
function LineBadges({ line, kip, threshold }: { line: OnHandLine; kip: StockLedgerKip; threshold: number | null }) {
  const minus = negativeBalanceBadge(kip);
  // Asgari seviye (ST1-5b, §11.3): eldeki ≤ asgari "Azaldı", sıfır "Bitti" (eksi bakiyenin kendi rozeti var)
  const status = line.recount ? "yeterli" : ledgerAlertStatus(line.qty, threshold);
  const asgari = threshold !== null ? `${num(threshold / line.factor, line.factor >= 1000 ? 2 : 1)} ${line.countUnit}` : null;
  return (
    <>
      {line.qty < -1e-9 ? (
        <Badge tone={minus.tone} dot title={minus.title}>
          {minus.label}
        </Badge>
      ) : status === "bitti" ? (
        <Badge tone="red" dot title={asgari ? `Asgari seviye ${asgari}` : "Eldeki sıfır"}>
          {LEDGER_ALERT_LABEL.bitti}
        </Badge>
      ) : status === "azaldi" ? (
        <Badge tone="amber" dot title={`Asgari seviye ${asgari}`}>
          {LEDGER_ALERT_LABEL.azaldi}
        </Badge>
      ) : null}
      {line.recount ? (
        <Badge tone="amber" dot title={line.held ? "Birimi sayımdan sonra değişti: satış düşüşü yeniden sayılınca başlar" : "Birimi sayımdan sonra değişti"}>
          Yeniden sayılmalı
        </Badge>
      ) : null}
    </>
  );
}

const countText = (qty: number, l: Pick<OnHandLine, "countUnit">) => `${num(qty, 3)} ${l.countUnit}`;
const qtyText = (l: OnHandLine) => countText(l.countQty, l);
const historyHref = (id: number) => `${STOCK_LEDGER_PATH}?malzeme=${id}#gecmis`;

/** Malzemenin adı: hareket geçmişine bağlantı */
function LineName({ line, className }: { line: OnHandLine; className?: string }) {
  return (
    <Link href={historyHref(line.ingredientId)} className={`font-medium underline decoration-ink/20 underline-offset-2 hover:decoration-ink ${className ?? ""}`}>
      {line.name}
    </Link>
  );
}
const lastText = (l: OnHandLine) => (l.last ? `${dayMonthTR(l.last.date)} · ${LEDGER_MOVE_LABEL[l.last.kind]}` : "–");
/** Ağırlıklı ortalama birim maliyet, sayım biriminde (eldeki katmanların miktar ağırlıklı ortalaması; çıkış yine FIFO) */
const avgText = (l: OnHandLine) => (l.avgUnitCost !== null ? `${tl(l.avgUnitCost * l.factor, 2)} / ${l.countUnit}` : "–");
/** Son girişin birim fiyatı, sayım biriminde ("~": faturası bulunamadı, tahmini); tarihi ve türü ipucunda */
const lastEntryText = (l: OnHandLine) => (l.lastEntry ? `${l.lastEntry.estimated ? "~" : ""}${tl(l.lastEntry.unitCost * l.factor, 2)} / ${l.countUnit}` : "–");
const lastEntryTitle = (l: OnHandLine) => (l.lastEntry ? `${dayMonthTR(l.lastEntry.date)} · ${LEDGER_MOVE_LABEL[l.lastEntry.kind]}` : undefined);

/**
 * Malzemeler ve izlenmeyen kalemler; toplam açılış değeriyle (Stok sayımı tutarı, Yalnız şube görünümü) yan yana.
 * `viewNote`: kişinin Stok sayımı ekranı firma genelindeyse oradaki tutarın neden farklı olabileceği
 */
function LinesCard({
  lines,
  countGroups,
  extras,
  openingValue,
  viewNote,
  kip,
  thresholds,
}: {
  lines: OnHandLine[];
  countGroups: NamedList;
  extras: OpeningExtra[];
  openingValue: number;
  viewNote: string | null;
  kip: StockLedgerKip;
  thresholds: Record<number, number>;
}) {
  const total = onHandValue(lines, { extras });
  // Gruplar ilk görüldükleri sırayla, aynı adlı grup tek: açılışa sonradan eklenen (Açılışa ekle, yeniden mühür) satırlar sondadır
  const groups: { name: string; lines: OnHandLine[] }[] = [];
  const byName = new Map<string, OnHandLine[]>();
  for (const l of lines) {
    const g = byName.get(l.group);
    if (g) g.push(l);
    else {
      const fresh = [l];
      byName.set(l.group, fresh);
      groups.push({ name: countGroupName(countGroups, l.group), lines: fresh });
    }
  }
  return (
    <Card>
      <CardHeader
        icon={<Boxes />}
        title="Malzemeler"
        description={
          <>
            Eldeki = başlangıç + giren − düşen; miktar sayım biriminde, değer KDV hariç ve <Terim ad="FIFO">ilk giren ilk çıkar (FIFO)</Terim> ile (en eski alım önce çıkar). <Terim ad="ortalama maliyet">Ort. maliyet</Terim> yalnız bilgi içindir. Malzemeye dokunun: hareket geçmişi.
          </>
        }
        meta={
          <>
            <span className="tabular">{num(lines.length)} malzeme</span>
            <span className="tabular">· toplam {tl(total, 2)}</span>
          </>
        }
      />
      <CardContent className="px-3 sm:px-5">
        {/* Geniş ekranda tablo, telefonda kart (docs/TASARIM.md §6) */}
        <TableWrap className="-mx-2 max-md:hidden">
          <Table>
            <THead>
              <tr>
                <TH>Malzeme</TH>
                <TH numeric>Başlangıç</TH>
                <TH numeric>Giren</TH>
                <TH numeric>Düşen</TH>
                <TH numeric>Eldeki</TH>
                <TH numeric>Ort. maliyet</TH>
                <TH numeric>Son giriş</TH>
                <TH>Son hareket</TH>
                <TH numeric>Değer</TH>
              </tr>
            </THead>
            {groups.map((g) => (
              <tbody key={g.name}>
                <tr>
                  <th colSpan={9} scope="colgroup" className="px-2 pt-4 pb-1 text-left text-[12px] font-medium text-ink-mute">
                    {g.name}
                  </th>
                </tr>
                {g.lines.map((l) => (
                  <TR key={l.ingredientId}>
                    <TD>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <LineName line={l} />
                        <LineBadges line={l} kip={kip} threshold={thresholds[l.ingredientId] ?? null} />
                      </span>
                    </TD>
                    <TD numeric className="text-ink-mute">{countText(l.openingCountQty, l)}</TD>
                    <TD numeric className="text-ink-mute">{l.inCountQty > 1e-9 ? countText(l.inCountQty, l) : "–"}</TD>
                    <TD numeric className="text-ink-mute">{l.outCountQty > 1e-9 ? countText(-l.outCountQty, l) : "–"}</TD>
                    <TD numeric>{qtyText(l)}</TD>
                    <TD numeric className="text-ink-mute">{avgText(l)}</TD>
                    <TD numeric className="text-ink-mute" title={lastEntryTitle(l)}>
                      {lastEntryText(l)}
                    </TD>
                    <TD className="text-ink-mute">{lastText(l)}</TD>
                    <TD numeric>{tl(l.value, 2)}</TD>
                  </TR>
                ))}
              </tbody>
            ))}
            {extras.length ? (
              <tbody>
                <tr>
                  <th colSpan={9} scope="colgroup" className="px-2 pt-4 pb-1 text-left text-[12px] font-medium text-ink-mute">
                    İzlenmeyen kalemler (değeri açılışa girer, hareket görmez)
                  </th>
                </tr>
                {extras.map((e, i) => (
                  <TR key={`${e.name}:${i}`}>
                    <TD>
                      <span className="font-medium">{e.name}</span> <span className="text-ink-mute">· {e.reason === "su" ? "su ve buz" : "listede olmayan"}</span>
                    </TD>
                    <TD numeric className="text-ink-mute">{`${num(e.qty, 3)} ${e.unit}`}</TD>
                    <TD numeric className="text-ink-mute">–</TD>
                    <TD numeric className="text-ink-mute">–</TD>
                    <TD numeric>{`${num(e.qty, 3)} ${e.unit}`}</TD>
                    <TD numeric className="text-ink-mute">–</TD>
                    <TD numeric className="text-ink-mute">–</TD>
                    <TD className="text-ink-mute">–</TD>
                    <TD numeric>{tl(e.value, 2)}</TD>
                  </TR>
                ))}
              </tbody>
            ) : null}
            <tfoot>
              <TFootRow>
                <TD>Toplam</TD>
                <TD />
                <TD />
                <TD />
                <TD />
                <TD />
                <TD />
                <TD className="text-ink-mute">Açılış (Stok sayımı tutarı, Yalnız şube) {tl(openingValue, 2)}</TD>
                <TD numeric>{tl(total, 2)}</TD>
              </TFootRow>
            </tfoot>
          </Table>
        </TableWrap>
        <div className="md:hidden">
          {groups.map((g) => (
            <section key={g.name} className="pt-3">
              <h3 className="text-[12px] font-medium text-ink-mute">{g.name}</h3>
              <ul className="divide-y divide-line-strong/70">
                {g.lines.map((l) => (
                  <li key={l.ingredientId} className="flex items-start justify-between gap-3 py-3">
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <LineName line={l} className="text-ink" />
                        <LineBadges line={l} kip={kip} threshold={thresholds[l.ingredientId] ?? null} />
                      </span>
                      <span className="block text-[12px] text-ink-mute tabular">
                        Başlangıç {countText(l.openingCountQty, l)}
                        {l.inCountQty > 1e-9 ? ` · giren ${countText(l.inCountQty, l)}` : ""}
                        {l.outCountQty > 1e-9 ? ` · düşen ${countText(l.outCountQty, l)}` : ""}
                      </span>
                      <span className="block text-[12px] text-ink-mute tabular">
                        Ort. maliyet {avgText(l)} · son giriş {lastEntryText(l)}
                      </span>
                      <span className="block text-[12px] text-ink-mute">{lastText(l)}</span>
                    </span>
                    <span className="shrink-0 text-right tabular">
                      <span className="block text-ink">{qtyText(l)}</span>
                      <span className="block text-[12px] text-ink-mute">{tl(l.value, 2)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {extras.length ? (
            <section className="pt-3">
              <h3 className="text-[12px] font-medium text-ink-mute">İzlenmeyen kalemler</h3>
              <ul className="divide-y divide-line-strong/70">
                {extras.map((e, i) => (
                  <li key={`${e.name}:${i}`} className="flex items-start justify-between gap-3 py-3">
                    <span className="min-w-0 font-medium text-ink">{e.name}</span>
                    <span className="shrink-0 text-right tabular">
                      <span className="block text-ink">{`${num(e.qty, 3)} ${e.unit}`}</span>
                      <span className="block text-[12px] text-ink-mute">{tl(e.value, 2)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <p className="flex justify-between border-t border-line-strong py-3 text-[13px] font-medium text-ink tabular">
            <span>Toplam</span>
            <span>{tl(total, 2)}</span>
          </p>
          <p className="pb-3 text-[12px] text-ink-mute">Açılış (Stok sayımı tutarı, Yalnız şube) {tl(openingValue, 2)}</p>
        </div>
        {viewNote ? <p className="pb-3 text-[12px] text-ink-mute">{viewNote}</p> : null}
      </CardContent>
    </Card>
  );
}

/**
 * Reçetesi olmayan sayılan malzemeler (ST1-5a): satış bunlardan düşmez, eldeki stok sayımdaki miktarda sabit kalır. Liste kapalı
 * gelir (`<details>`); reçete yazılınca (ürün kartı) satıştan düşmeye başlar
 */
function RecipelessCard({ lines, countGroups }: { lines: RecipelessLine[]; countGroups: NamedList }) {
  return (
    <Card>
      <CardContent className="px-5 py-4 text-[13px]">
        <details>
          <summary className="cursor-pointer font-medium text-ink">
            Reçetesi olmayan sayılan malzemeler ({num(lines.length)}) <span className="font-normal text-ink-mute">· satışla düşmez</span>
          </summary>
          <p className="mt-2 text-[12px] text-ink-mute">
            Bu malzemeler hiçbir ürünün reçetesinde yok: satış stoktan bir şey düşmez, eldeki miktar sayımda kaldığı gibi durur (ambalaj, taşıyıcı, yan ürün
            olabilir). Satışla tükenmesini istiyorsanız ilgili ürünün reçetesine ekleyin; eklenince geçmiş günler de düşer.
          </p>
          <ul className="mt-2 divide-y divide-line-strong/70">
            {lines.map((l) => (
              <li key={l.ingredientId} className="flex items-start justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block font-medium text-ink">{l.name}</span>
                  <span className="block text-[12px] text-ink-mute">{countGroupName(countGroups, l.group)}</span>
                </span>
                <span className="shrink-0 tabular text-ink">{countText(l.countQty, l)}</span>
              </li>
            ))}
          </ul>
        </details>
      </CardContent>
    </Card>
  );
}

/**
 * Çıkışların uyarıları: gün sonu gelmeyen günler (o günlerin satışı düşmedi), başlangıç sayımında olmayan malzemeler,
 * birimi değiştiği için düşüşü bekleyen malzemeler. Online sipariş yalnız siteye bağlı şubede anılır. Açılış ayının sayımına
 * sonradan eklenip sayılan kalem varsa (yalnız yöneticinin sayfası, açık ve donmuş açılışlı dönem) bildirim bunu söyler ve
 * "Açılışa ekle" düğmesini taşır (docs/STOK-DEFTERI.md §10d)
 */
function OutflowNotices({ view, branchId, branchName }: { view: LedgerView; branchId: string; branchName: string }) {
  const o = view.outflows;
  if (!o) return null;
  const held = view.lines.filter((l) => l.held > 0);
  const addition = view.addition;
  const confirm = addition?.lines.length ? openingAdditionConfirmText({ branch: branchName, state: addition }) : null;
  return (
    <>
      {o.missingDays.length ? (
        <Notice
          tone="warn"
          size="sm"
          title={`${num(o.missingDays.length)} günün gün sonu gelmedi`}
          text={`${o.missingDays
            .slice(0, 6)
            .map((d) => dayMonthTR(d))
            .join(", ")}${o.missingDays.length > 6 ? "…" : ""}: o günlerin satışı düşmedi, stok olduğundan fazla görünür. Gün sonu gelince kendiliğinden düşer.`}
        />
      ) : null}
      {view.untracked.length || addition?.lines.length ? (
        <Notice
          tone="neutral"
          size="sm"
          title={untrackedNoticeTitle(view)}
          text={untrackedNoticeText({ untracked: view.untracked, addition })}
          action={
            addition && confirm ? (
              <AddOpeningButton branchId={branchId} branchName={branchName} periodId={addition.periodId} addKey={addition.key} title={confirm.title} lines={confirm.lines} />
            ) : undefined
          }
        />
      ) : null}
      {held.length ? (
        <Notice
          tone="warn"
          size="sm"
          title="Birimi değişen malzemelerde düşüş bekliyor"
          text={`${held.map((l) => l.name).join(", ")}: birimi sayımdan sonra başka aileye çevrildi; eski birimdeki sayımla yeni birimdeki reçete karıştırılmaz. Yeniden sayılınca düşüş başlar.`}
        />
      ) : null}
      <p className="text-[12px] text-ink-mute">
        {o.lastDay ? `Son gün sonu ${dayMonthTR(o.lastDay)}.` : "Dönemde henüz gün sonu gelmedi."}
        {o.skipped.service > 0 ? ` Hizmet satırları (${num(o.skipped.service)} adet) stok düşmez.` : ""}
        {o.skipped.legacy > 0 ? ` Eski ürün satırları (${num(o.skipped.legacy)} adet) stok düşmez.` : ""}
        {o.online ? ` Online siparişler (kasadan geçmeyen ${num(o.online.orders)} sipariş) günlere bölünerek düşer.` : ""}
      </p>
    </>
  );
}

const PENDING_LABEL: Record<PendingSale["kind"], string> = { eslesmedi: "Ürüne bağlı değil", recetesiz: "Reçetesi boş" };

/** Bekleyen satışlar (§7.1): ürüne bağlanınca ya da reçete yazılınca açık dönemde geçmiş günler de düşer */
function PendingCard({ pending }: { pending: PendingSale[] }) {
  const total = pendingTotals(pending);
  const shown = pending.slice(0, 20);
  return (
    <Card>
      <CardHeader
        icon={<Unlink />}
        title="Bekleyen satışlar"
        description="Stoktan düşemeyen satır: ürüne bağlanınca ya da reçetesi yazılınca geçmiş günleriyle birlikte düşer."
        meta={
          <span className="tabular">
            {num(total.names)} ad · {num(total.qty, 2)} adet
          </span>
        }
      />
      <CardContent className="space-y-2 text-[13px]">
        <ul className="divide-y divide-line-strong/70">
          {shown.map((p) => (
            <li key={`${p.kind}:${p.name}`} className="flex items-start justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block font-medium text-ink">{p.name}</span>
                <span className="block text-[12px] text-ink-mute">
                  {PENDING_LABEL[p.kind]} · {p.first === p.last ? dayMonthTR(p.first) : `${dayMonthTR(p.first)} – ${dayMonthTR(p.last)}`}
                </span>
              </span>
              <span className="shrink-0 tabular text-ink">{num(p.qty, 2)} adet</span>
            </li>
          ))}
        </ul>
        {pending.length > shown.length ? <p className="text-[12px] text-ink-mute">{num(pending.length - shown.length)} ad daha.</p> : null}
        <p className="text-[12px] text-ink-mute">
          Ürüne bağlamak için <NoticeLink href="/panel/satislar">Satışlar</NoticeLink>; reçete için ürün kartı.
        </p>
      </CardContent>
    </Card>
  );
}

/** Malzemenin hareket geçmişi (§11.2): gün gün hareketler, yürüyen bakiye, kalan FIFO katmanları */
function HistoryCard({ line, invoices }: { line: OnHandLine; invoices: ReadonlyMap<number, InvoiceInfo> }) {
  const rows = moveHistory(line);
  return (
    <Card id="gecmis">
      <CardHeader
        icon={<History />}
        title={`${line.name}: hareket geçmişi`}
        description="Gün gün hareketler ve yürüyen bakiye (sayım biriminde); değer KDV hariç, FIFO."
        actions={<NoticeLink href={STOCK_LEDGER_PATH}>Kapat</NoticeLink>}
      />
      <CardContent className="space-y-3 px-3 sm:px-5">
        {line.recount ? (
          <Notice tone="warn" size="sm" title="Yeniden sayılmalı" text={`Birimi sayımdan sonra değişti; ${num(line.held)} hareket bakiyeye katılmadı.`} />
        ) : null}
        <TableWrap className="-mx-2">
          <Table>
            <THead>
              <tr>
                <TH>Gün</TH>
                <TH>Hareket</TH>
                <TH numeric>Miktar</TH>
                <TH numeric>Bakiye</TH>
                <TH numeric>Değer</TH>
              </tr>
            </THead>
            <tbody>
              {rows.map((r, i) => (
                <TR key={`${r.date}:${r.kind}:${r.ref ?? ""}:${i}`}>
                  <TD className="whitespace-nowrap">{dayMonthTR(r.date)}</TD>
                  <TD>
                    <span className="block">{LEDGER_MOVE_LABEL[r.kind]}</span>
                    <span className="block text-[12px] text-ink-mute">
                      {moveSourceText(r.ref, invoices)}
                      <InvoiceLink refKey={r.ref} invoices={invoices} />
                      {r.short > 1e-9 ? ` · ${num(r.short, 3)} ${line.countUnit} eksik partiden` : ""}
                    </span>
                  </TD>
                  <TD numeric>{countText(r.qty, line)}</TD>
                  <TD numeric>{countText(r.balance, line)}</TD>
                  <TD numeric>{tl(r.value, 2)}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
        {line.layers.length ? (
          <div className="text-[12px] text-ink-mute">
            <p className="font-medium text-ink-soft">Kalan partiler (en eski önce)</p>
            <ul className="tabular">
              {line.layers.map((l, i) => (
                <li key={i}>
                  {countText(l.qty / (line.factor || 1), line)} · {tl(l.unitCost * (line.factor || 1), 2)} / {line.countUnit}
                  {l.estimated ? " · tahmini fiyat" : ""} · {moveSourceText(l.kind === "baslangic" ? null : l.ref, invoices)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** Fatura kaynağının Faturalar'daki listesine bağlantı (ay ve tedarikçi süzgeciyle; var olan adres kalıbı) */
function InvoiceLink({ refKey, invoices }: { refKey: string | null; invoices: ReadonlyMap<number, InvoiceInfo> }) {
  const id = invoiceIdOfRef(refKey);
  const info = id !== null ? invoices.get(id) : undefined;
  if (!info) return null;
  return (
    <>
      {" · "}
      <Link
        href={`/panel/faturalar?ay=${info.date.slice(0, 7)}&ara=${encodeURIComponent(info.supplier)}#fatura-listesi`}
        className="underline decoration-ink/20 underline-offset-2 hover:decoration-ink"
      >
        {dayMonthTR(info.date)} tarihli fatura
      </Link>
    </>
  );
}

/**
 * Fatura girişinin özeti (§8.1): kaç faturadan kaç giriş, kaç iade; girmeyen kalem ve şubesi seçilmemiş fatura Bekleyenler'de.
 * Faturası olmayan alım (elle girilen kalemsiz fatura, market alımı) stoğa girmez: mal girişi sonraki adımda
 */
function InflowNotice({ view, branchId }: { view: LedgerView; branchId: string }) {
  const f = view.inflows;
  if (!f) return null;
  const waiting = pendingEntryCount(view.pending);
  const flow = view.invoiceFlow;
  return (
    <Notice
      tone="neutral"
      size="sm"
      title={f.entries || f.refunds ? `${num(f.invoices)} fatura stoğa girdi` : "Dönemde faturayla giren mal yok"}
      text={`Şubenin faturalarında hammaddeye bağlı kalemler kendi tarihinde ve kendi birim maliyetiyle yeni parti olarak girer${f.entries ? ` (${num(f.entries)} giriş${f.refunds ? `, ${num(f.refunds)} iade` : ""})` : ""}. Bağlı olmayan kalem, şubesi seçilmemiş fatura ve kalemi olmayan fatura Bekleyenler'de${waiting ? ` (${num(waiting)} bekleyen)` : ""}; çözülünce kendi gününe girer.`}
    >
      Kalemi olmayan alım (nakit, market) stoğa girmez; gelen mal girilmeyen kalemde eldeki miktar olduğundan düşük, eksi de görünebilir. Gelir-gider ve Stok
      sayımı bu ekrandan etkilenmez.
      {f.dropped > 0 ? ` ${num(f.dropped)} kalemin tutarı geçersiz olduğu için girmedi.` : ""}
      {flow.linked ? (
        <>
          {" "}
          Faturayla stok girişi şimdi <span className="font-medium">{invoiceToStockText(flow.state.on, flow.state.since, dayAblativeTR)}</span>
          {flow.state.next ? `; ${dayAblativeTR(flow.state.next.from)} itibaren ${flow.state.next.on ? "açılacak" : "kapanacak"}` : ""}: şube ayarlarından değiştirilir.{" "}
          <NoticeLink href={`/panel/subeler/${encodeURIComponent(branchId)}#stok-fatura`}>Şube ayarları</NoticeLink>
          {flow.lastPull ? ` · Son fatura çekimi ${dateTimeTR(flow.lastPull)} (günde bir kez kendiliğinden; “Faturaları şimdi çek” ile hemen).` : ""}
        </>
      ) : null}
    </Notice>
  );
}

/** Bekleyen girişler (§8.2, §8.3): türü, nedeni ve çözümü için var olan ekrana bağlantı; geç gelen fatura yalnız bilgidir */
function PendingEntriesCard({ entries, branchId, lineAi, acik }: { entries: PendingEntry[]; branchId: string; lineAi: LineAiPage; acik: (href: string) => boolean }) {
  const work = pendingEntryCount(entries);
  const shown = entries.slice(0, 40);
  const acceptable = entries.filter((e) => e.kind === "kabul").length;
  // "Hepsini tara": ekrandaki, önerisi olmayan ve yok sayılmamış kalemler (aynı ürün iki türde görünse de bir kez)
  const dismissed = new Set(lineAi.dismissed);
  const scan = [...new Set(shown.filter((e) => isLineAiKind(e.kind) && !lineAi.items[e.key] && !dismissed.has(e.key)).map((e) => e.key))];
  return (
    <Card>
      <CardHeader
        icon={<FileClock />}
        title={<Terim ad="bekleyen girişler">Bekleyen girişler</Terim>}
        description="Faturada olup stoğa girmeyen kalem ve faturalar, nedeniyle birlikte. Çözülünce kendi gününe girer; “Stoğa ekle bekliyor” olanları siz eklersiniz."
        meta={<span className="tabular">{num(work)} bekleyen{entries.length > work ? ` · ${num(entries.length - work)} bilgi` : ""}</span>}
        actions={
          acceptable > 1 || scan.length ? (
            <>
              <ScanAllLinesButton keys={scan} state={lineAi.state} usedToday={lineAi.usedToday} cap={lineAi.cap} />
              {acceptable > 1 ? <AcceptInvoiceButton branchId={branchId} invoiceId={null} count={acceptable} /> : null}
            </>
          ) : undefined
        }
      />
      <CardContent className="space-y-2 text-[13px]">
        <ul className="divide-y divide-line-strong/70">
          {shown.map((e, i) => {
            // Çözümün ekranı kişiye kapalıysa (Paraşüt işletme genelinin) satır kalır, bağlantısı çizilmez
            const cozum = PENDING_ENTRY_ACTION[e.kind];
            const action = cozum && acik(cozum.href) ? cozum : null;
            return (
              <li key={`${e.kind}:${e.title}:${i}`} className="flex flex-col gap-1 py-2.5">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Badge tone={e.info ? "gray" : "amber"} dot>
                    {PENDING_ENTRY_LABEL[e.kind]}
                  </Badge>
                  <span className="font-medium text-ink">{e.title}</span>
                </span>
                <span className="text-[12px] text-ink-mute">
                  {e.reason}
                  {e.lines > 0 ? ` (${num(e.lines)} kalem${e.invoices > 1 ? `, ${num(e.invoices)} fatura` : ""})` : ""}
                </span>
                {action ? (
                  <span className="text-[12px]">
                    <NoticeLink href={e.kind === "elle" ? `${action.href}?fatura=${encodeURIComponent(e.key)}` : action.href}>{action.label}</NoticeLink>
                  </span>
                ) : null}
                {e.kind === "kabul" ? (
                  <span>
                    <AcceptInvoiceButton branchId={branchId} invoiceId={Number(e.key)} />
                  </span>
                ) : null}
                {isLineAiKind(e.kind) ? (
                  <LineAiSlot key={`${e.key}:${lineAi.items[e.key]?.text ?? ""}`} productKey={e.key} initial={lineAi.items[e.key] ?? null} state={lineAi.state} dismissed={dismissed.has(e.key)} hammaddelerAcik={acik("/panel/hammaddeler")} />
                ) : null}
              </li>
            );
          })}
        </ul>
        {entries.length > shown.length ? <p className="text-[12px] text-ink-mute">{num(entries.length - shown.length)} satır daha.</p> : null}
      </CardContent>
    </Card>
  );
}

/**
 * Azalan ve biten kalemler (ST1-5b, §11.3): eldeki miktar asgari seviyede ya da altında, ya da bitti. Asgari seviye Tahmini
 * stok'taki kritik eşikle aynı kayıttır (şube ve malzeme başına; Stok sayımı › Tahmini stok'tan girilir). Faturasız şubede
 * giriş kaydı olmayan kalem uyarı vermez (§9.1)
 */
function AlertsNotice({ alerts }: { alerts: LedgerAlert[] }) {
  const done = alerts.filter((a) => a.status === "bitti").length;
  const low = alerts.length - done;
  const shown = alerts.slice(0, 8);
  return (
    <Notice
      tone="warn"
      size="sm"
      title={[done ? `${num(done)} malzeme bitti` : null, low ? `${num(low)} malzeme azaldı` : null].filter(Boolean).join(" · ")}
      text={`${shown.map((a) => `${a.name} (${ledgerAlertText(a, true).toLocaleLowerCase("tr")})`).join(", ")}${alerts.length > shown.length ? ` ve ${num(alerts.length - shown.length)} malzeme daha` : ""}. Asgari seviye Tahmini stok'taki kritik eşiktir.`}
    />
  );
}

/** Personelin Eldeki stok'u (ST1-5b): biten ve azalan malzemeler; rakam yok */
function StaffAlerts({ branchName, rows, open }: { branchName: string; rows: StaffAlertRow[]; open: boolean }) {
  if (!open) return <Notice tone="neutral" title={`${branchName}: sürekli stok açık değil`} text="Ay sonu sayımını Stok sayımı ekranından girin." />;
  if (!rows.length) return <Notice tone="good" title={`${branchName}: azalan malzeme yok`} text="Biten ya da asgari seviyeye inen malzeme olunca burada görünür." />;
  return (
    <Card>
      <CardHeader icon={<PackageOpen />} title={`${branchName}: azalan malzemeler`} description="Biten ve asgari seviyeye inen malzemeler. Yöneticinize haber verin." />
      <CardContent>
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.name} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span className="text-ink">{r.name}</span>
              <Badge tone={r.status === "bitti" ? "red" : "amber"} dot>
                {LEDGER_ALERT_LABEL[r.status]}
              </Badge>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
