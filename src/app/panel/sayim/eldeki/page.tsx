import { Boxes, FileClock, History, Lock, PackageOpen, Unlink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { KapaliEkran, tipKapisi } from "@/components/panel/tip-kapisi";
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
import { countGroupName } from "@/lib/ingredient-lists";
import type { NamedList } from "@/lib/named-list";
import { daysLeftText, yeterGun } from "@/lib/stock-estimate";
import { dayAblativeTR, dayMonthTR } from "@/lib/reminders";
import { isLineAiKind } from "@/lib/invoice-line-ai";
import { invoiceToStockText } from "@/lib/stok-defteri/kabul";
import { negativeBalanceBadge, type StockLedgerKip } from "@/lib/stok-defteri/mal-girisi";
import { ledgerAlertStatus, ledgerAlertText, type LedgerAlert } from "@/lib/stok-defteri/uyari";
import { staffAlertRows, stockLedgerAudience, type StaffAlertRow } from "@/lib/stok-defteri/gorunum";
import { adminActor } from "@/lib/roles";
import {
  invoiceIdOfRef,
  lastSealedNote,
  ledgerMoveLabel,
  moveHistory,
  moveSourceText,
  onHandValue,
  openingAdditionConfirmText,
  openingIncomplete,
  openingViewNote,
  pendingEntryAction,
  pendingEntryLabel,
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
import { loadStockEstimate } from "@/server/data/stock-estimate";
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
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { bicim } from "@/lib/dil/bicim";
import { birimAdi, miktarBirimi } from "@/lib/dil/birim";
import { DilKoku } from "@/components/dil/dil-koku";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { odemeKartiMetin } from "@/lib/odeme-karti-metin";
import { eldekiMetin } from "./metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => eldekiMetin(dil).sayfa.eldekiStok);
// Bekleyen girişler'deki "Öner" ve "Hepsini tara" bu sayfanın sunucu eylemiyle yapay zekâ çağırır (Haiku 20 sn + Opus 30 sn)
export const maxDuration = 60;

/** Tek cümle, 100 harfi geçmez (docs/planlar/ux-sade.md §8) */
// TERİM-1: "sürekli stok" açıklama balonlu (src/lib/terimler.ts)
const DESCRIPTION = (m: typeof eldekiMetin.tr) => (
  <>
    {m.sayfa.subenin}{" "}
    {/* dil-sabit: sözlük anahtarı */}
    <Terim ad="sürekli stok">{m.sayfa.surekliStogu}</Terim>{m.sayfa.baslangicSayimiFaturaylaGiren}
  </>
);

/**
 * Başlık ve Stok sekmeleri (Stok sayımı'nın alt ekranı: sekmede Sayım seçili). Rol bilinmeden (yükleniyor) personelin
 * sekmeleri çizilir; yöneticinin sekmeleri içerik gelince eklenir.
 */
async function Header({ role, meta, actions }: { role: "admin" | "staff"; meta?: ReactNode; actions?: ReactNode }) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  return (
    <PageHeader
      dil={dil}
      path={STOCK_LEDGER_PATH}
      role={role}
      title={m.sayfa.eldekiStok}
      description={DESCRIPTION(m)}
      meta={meta}
      actions={actions}
      tabs={<SectionTabs dil={dil} section="stok" current="/panel/sayim" role={role} />}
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
    <Suspense fallback={<PageSkeleton rows={10} />}>
      <DilKoku>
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
      </DilKoku>
    </Suspense>
  );
}

async function StockLedgerContent({ searchParams }: { searchParams: PageProps<"/panel/sayim/eldeki">["searchParams"] }) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  const { monthLabel, tl, num, tarihSaat: dateTimeTR } = bicim(dil);
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  // yönetici-kapsamı: sube görünüm düzeyi
  const kapali = await tipKapisi("/panel/sayim/eldeki", { admin: user.role === "admin" });
  if (kapali) {
    return <KapaliEkran path="/panel/sayim/eldeki" baslik={<PageHeader dil={dil} path="/panel/sayim/eldeki" role={user.role} title={m.sayfa.eldekiStok} />} kart={kapali} />;
  }
  const raw = (await searchParams).malzeme;
  const focus = Number(Array.isArray(raw) ? raw[0] : raw);
  // Görünüm kuralı tek yerde (src/lib/stok-defteri/gorunum.ts): asistanın stok araçları da aynı işleve sorar
  if (stockLedgerAudience(user.realRole) !== "admin") {
    // Personelin görünümü (ST1-5b, K9): yalnız biten ve azalan malzemelerin adı ve durumu; miktar, asgari seviye, değer ve
    // "kaç gün" sunucuda süzülür, personelin yanıtına hiç gitmez
    const branch = await currentPhysicalBranch();
    const view = await loadLedgerView(branch.id, new Date(), { dil });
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
        <BranchChooser title={m.sayfa.hangiSubeninStogu} description={m.sayfa.surekliStokSubeBasina} path={STOCK_LEDGER_PATH} branches={tills} />
      </>
    );
  }
  // Mühür durumu (Dönem mührü kartı) yalnız bu sayfada istenir: kapatan sayım, engelin ön denetimi, bekleyen kayıtlar
  const view = await loadLedgerView(branch.id, new Date(), { seal: true, dil });
  const { current, opening, lines, start, outflows } = view;
  // "Kaç gün yeter" (Eldeki sütununun altında): günlük kullanım Tahmini stok'un hesabından; defter açık değilken ve kullanım okunamazsa yazılmaz
  const kullanim = new Map<number, number | null>();
  if (current?.status === "acik") {
    const tahmin = await loadStockEstimate(branch.id).catch((e: unknown) => {
      console.error("Eldeki stok: günlük kullanım okunamadı", e);
      return null;
    });
    for (const l of tahmin?.estimate.lines ?? []) kullanim.set(l.ingredientId, l.dailyUse);
  }
  // Fatura kalemine yapay zekâ önerisi (ST1-AI): bağlanmamış, çarpanı ya da birimi bekleyen kalemlerin saklı önerileri (istek gitmez)
  const lineAi = await lineAiPage([...new Set(view.pending.filter((e) => isLineAiKind(e.kind)).map((e) => e.key))]);
  const waiting = pendingEntryCount(view.pending) + (outflows?.pending.length ?? 0);
  const focused = Number.isInteger(focus) && focus > 0 ? (lines.find((l) => l.ingredientId === focus) ?? null) : null;
  const name = view.branch?.name ?? branch.name;
  const open = current?.status === "acik";
  const canStart = !open && start.month !== null && start.issue === null;
  // Açılış Stok değeri alanının şube kipiyle okunur (§6.3); kişinin Stok sayımı ekranı firma genelindeyse orada başka tutar
  const viewNote = openingViewNote(stockView, branches.filter((b) => b.active).length, dil);
  // Dönem mührü (ST1-6 dilim 2b): yalnız yönetici. Bu dal zaten yalnız yöneticinin (adminActor: müdür ve personel "staff"
  // düzeyindedir, yukarıdaki personel dalında kalır; öteki yalnız-yönetici ekranları gibi tek kapı `user.role`); eylem ayrıca
  // requireAdmin. Kapatan sayım varken kart Malzemeler'in üstünde (yapılacak iş), yoksa en altta
  const lastSealed = lastSealedNote(view.periods, dil);
  const sealCard = view.seal || lastSealed ? <SealCard branchId={branch.id} name={name} seal={view.seal} lastSealed={lastSealed} reseal={view.reseal} /> : null;
  // Sayım mühürden sonra değiştiyse (6-3b) kart da yapılacak iştir: Malzemeler'in üstünde
  const sealDue = view.seal?.closingMonth != null || view.reseal !== null;

  const startCard = !open ? (
    <Card>
      <CardHeader
        icon={<PackageOpen />}
        title={current ? m.sayfa.yenidenBaslat(name) : m.sayfa.surekliStokAcikDegil(name)}
        description={m.sayfa.defterSubeninEnSon}
        actions={
          canStart && start.month && start.startsOn ? (
            <StartLedgerButton
              branchId={branch.id}
              month={start.month}
              title={m.sayfa.sayimindanBaslatilsinMi(name, monthLabel(start.month))}
              description={
                <>
                  {m.sayfa.defterItibarenYazarAcilis(dayAblativeTR(start.startsOn, dil), tl(start.value, 2), viewNote ? ` ${viewNote}` : "")}
                </>
              }
            />
          ) : undefined
        }
      />
      <CardContent className="space-y-3 text-[13px] text-ink-mute">
        {canStart && start.month && start.startsOn ? (
          <p>
            {m.sayfa.baslangic}{" "}<span className="font-medium text-ink">{m.sayfa.sayimi(monthLabel(start.month))}</span>{" "}{m.sayfa.subeninEnSonTam}{" "}
            <span className="tabular text-ink">{tl(start.value, 2)}</span>{" "}{m.sayfa.yalnizSubeGorunumuDefter(dayAblativeTR(start.startsOn, dil))}
            {viewNote ? <span className="mt-1 block">{viewNote}</span> : null}
          </p>
        ) : (
          <>
            <Notice tone="neutral" size="sm" title={m.sayfa.simdiBaslatilamaz} text={start.issue ?? m.sayfa.subeninTamBirSayimi} />
            {/* Eksik sayım (ST1-5a): kalan kalemleri sayın ya da yönetici onayıyla 0 sayın (geri alınabilir) */}
            {start.incomplete && start.incomplete.counted > 0 && start.incomplete.missing > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[12px]">
                  {m.sayfa.kalanKalemGercektenStokta(num(start.incomplete.missing))}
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
              <span className="font-medium text-ink">{m.sayfa.sayimindaKalem0Sayildi(monthLabel(start.zeroFill.month), num(start.zeroFill.count))}</span>{" "}{m.sayfa.yanlissaSurekliStokBaslamadan(start.zeroFill.by ?? m.sayfa.yonetici, dateTimeTR(start.zeroFill.at))}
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
        {m.sayfa.sayimindanBeri(monthLabel(opening.month), dayMonthTR(opening.startsOn, dil), current.status === "durduruldu" && view.through && view.through >= opening.startsOn ? dayMonthTR(view.through, dil) : m.sayfa.bugun, current.status === "durduruldu" ? m.sayfa.durduruldu : "")}
        {waiting > 0 ? (
          <>
            {" · "}
            <a href="#bekleyenler" className="underline decoration-ink/30 underline-offset-2 hover:decoration-ink">
              {m.sayfa.bekleyen(num(waiting))}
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
              {m.sayfa.gecmisDonem}
            </ButtonLink>
            {open ? <StopLedgerButton branchId={branch.id} branchName={name} /> : null}
          </>
        }
      />
      <div className="space-y-4">
        {current?.status === "durduruldu" ? (
          <Notice
            tone="neutral"
            title={m.sayfa.surekliStokDurduruldu}
            text={m.sayfa.donemOkunurKaldiYeniden(current.stoppedAt ? dateTimeTR(current.stoppedAt) : "", current.stoppedBy ? ` · ${current.stoppedBy}` : "")}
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
                title={m.sayfa.sayimiArtikTamDegil(monthLabel(opening.month))}
                text={m.sayfa.baslatildiktanSonraSayimdanKalem}
              />
            ) : null}
            {focused ? <HistoryCard line={focused} invoices={new Map(Object.entries(view.invoiceInfo).map(([id, info]) => [Number(id), info]))} /> : null}
            {view.recipeless.length ? <RecipelessCard lines={view.recipeless} countGroups={view.countGroups} /> : null}
            {view.alerts.length ? <AlertsNotice alerts={view.alerts} /> : null}
            {sealDue ? sealCard : null}
            <LinesCard lines={lines} countGroups={view.countGroups} extras={opening.extras} openingValue={opening.value} viewNote={viewNote} kip={view.kip} thresholds={view.thresholds} kullanim={kullanim} />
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
async function SealCard({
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
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  const confirm = seal?.closingMonth ? sealConfirmText({ branch: name, state: { ...seal, closingMonth: seal.closingMonth } }, dil) : null;
  const resealConfirm = reseal ? resealConfirmText({ branch: name, state: reseal }, dil) : null;
  return (
    <Card>
      <CardHeader
        icon={<Lock />}
        title={m.sayfa.donemMuhru}
        description={seal ? sealStateText(seal, dil) : m.sayfa.acikSurekliStokYok}
        actions={
          seal ? (
            <SealLedgerButton
              branchId={branchId}
              branchName={name}
              periodId={seal.periodId}
              closingMonth={seal.closingMonth}
              issue={sealButtonIssue(seal, dil)}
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
              {m.sayfa.sonMuhurluDonem}{" "}<span className="text-ink">{lastSealed}</span>
            </p>
          ) : null}
          {/* "Sayım mühürden sonra değişti" (ST1-6 dilim 6-3b): saklı özet bugünkü sayımla karşılaştırılır; kendiliğinden yeniden mühür yok */}
          {reseal && resealConfirm ? (
            <div className="flex flex-wrap items-start justify-between gap-3">
              <Notice tone="warn" size="sm" title={m.sayfa.sayimMuhurdenSonraDegisti} text={resealStateText(reseal, dil)} />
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
async function LineBadges({ line, kip, threshold }: { line: OnHandLine; kip: StockLedgerKip; threshold: number | null }) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  const { num } = ortakBicim(dil);
  const minus = negativeBalanceBadge(kip, dil);
  // Asgari seviye (ST1-5b, §11.3): eldeki ≤ asgari "Azaldı", sıfır "Bitti" (eksi bakiyenin kendi rozeti var)
  const status = line.recount ? "yeterli" : ledgerAlertStatus(line.qty, threshold);
  const asgari = threshold !== null ? `${miktarBirimi(num(threshold / line.factor, line.factor >= 1000 ? 2 : 1), line.countUnit, dil)}` : null;
  return (
    <>
      {line.qty < -1e-9 ? (
        <Badge tone={minus.tone} dot title={minus.title}>
          {minus.label}
        </Badge>
      ) : status === "bitti" ? (
        <Badge tone="red" dot title={asgari ? m.sayfa.asgariSeviye(asgari) : m.sayfa.eldekiSifir}>
          {odemeKartiMetin(dil).bitti}
        </Badge>
      ) : status === "azaldi" ? (
        <Badge tone="amber" dot title={m.sayfa.asgariSeviye(asgari ?? "")}>
          {odemeKartiMetin(dil).azaldi}
        </Badge>
      ) : null}
      {line.recount ? (
        <Badge tone="amber" dot title={line.held ? m.sayfa.birimiSayimdanSonraDegisti : m.sayfa.birimiSayimdanSonraDegisti2}>
          {m.sayfa.yenidenSayilmali}
        </Badge>
      ) : null}
    </>
  );
}

const countText = (qty: number, l: Pick<OnHandLine, "countUnit">, dil: Dil) => {
  const { num } = ortakBicim(dil);
  return `${miktarBirimi(num(qty, 3), l.countUnit, dil)}`;
};
const qtyText = (l: OnHandLine, dil: Dil) => countText(l.countQty, l, dil);
const historyHref = (id: number) => `${STOCK_LEDGER_PATH}?malzeme=${id}#gecmis`;

/** Malzemenin adı: hareket geçmişine bağlantı */
function LineName({ line, className }: { line: OnHandLine; className?: string }) {
  return (
    <Link href={historyHref(line.ingredientId)} className={`font-medium underline decoration-ink/20 underline-offset-2 hover:decoration-ink ${className ?? ""}`}>
      {line.name}
    </Link>
  );
}
const lastText = (l: OnHandLine, dil: Dil) => (l.last ? `${dayMonthTR(l.last.date, dil)} · ${ledgerMoveLabel(dil)[l.last.kind]}` : "–");
/** Ağırlıklı ortalama birim maliyet, sayım biriminde (eldeki katmanların miktar ağırlıklı ortalaması; çıkış yine FIFO) */
const avgText = (l: OnHandLine, dil: Dil) => {
  const { tl } = bicim(dil);
  return (l.avgUnitCost !== null ? `${tl(l.avgUnitCost * l.factor, 2)} / ${birimAdi(l.countUnit, dil)}` : "–");
};
/** Son girişin birim fiyatı, sayım biriminde ("~": faturası bulunamadı, tahmini); tarihi ve türü ipucunda */
const lastEntryText = (l: OnHandLine, dil: Dil) => {
  const { tl } = bicim(dil);
  return (l.lastEntry ? `${l.lastEntry.estimated ? "~" : ""}${tl(l.lastEntry.unitCost * l.factor, 2)} / ${birimAdi(l.countUnit, dil)}` : "–");
};
const lastEntryTitle = (l: OnHandLine, dil: Dil) => (l.lastEntry ? `${dayMonthTR(l.lastEntry.date, dil)} · ${ledgerMoveLabel(dil)[l.lastEntry.kind]}` : undefined);

/**
 * Malzemeler ve izlenmeyen kalemler; toplam açılış değeriyle (Stok sayımı tutarı, Yalnız şube görünümü) yan yana.
 * `viewNote`: kişinin Stok sayımı ekranı firma genelindeyse oradaki tutarın neden farklı olabileceği
 */
async function LinesCard({
  lines,
  countGroups,
  extras,
  openingValue,
  viewNote,
  kip,
  thresholds,
  kullanim,
}: {
  lines: OnHandLine[];
  countGroups: NamedList;
  extras: OpeningExtra[];
  openingValue: number;
  viewNote: string | null;
  kip: StockLedgerKip;
  thresholds: Record<number, number>;
  /** Malzemenin günlük kullanımı, kendi biriminde (Tahmini stok); bilinmiyorsa null ya da yok */
  kullanim: ReadonlyMap<number, number | null>;
}) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  const { num, tl } = bicim(dil);
  // Yeniden sayılması gereken kalemin miktarı güvenilir değil
  const yeter = (l: OnHandLine) => daysLeftText(l.recount ? null : yeterGun(l.qty, kullanim.get(l.ingredientId)), dil);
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
      groups.push({ name: countGroupName(countGroups, l.group, dil), lines: fresh });
    }
  }
  return (
    <Card>
      <CardHeader
        icon={<Boxes />}
        title={m.sayfa.malzemeler}
        description={
          <>
            {m.sayfa.eldekiBaslangicGirenDusen}{" "}<Terim ad="FIFO">{m.sayfa.ilkGirenIlkCikar}</Terim>{" "}{m.sayfa.ileEnEskiAlim}{" "}{/* dil-sabit: sözlük anahtarı */}<Terim ad="ortalama maliyet">{m.sayfa.ortMaliyet}</Terim>{" "}{m.sayfa.yalnizBilgiIcindirMalzemeye}
          </>
        }
        meta={
          <>
            <span className="tabular">{m.sayfa.malzeme(num(lines.length))}</span>
            <span className="tabular">{m.sayfa.toplam(tl(total, 2))}</span>
          </>
        }
      />
      <CardContent className="px-3 sm:px-5">
        {/* Geniş ekranda tablo, telefonda kart (docs/TASARIM.md §6) */}
        <TableWrap className="-mx-2 max-md:hidden">
          <Table>
            <THead>
              <tr>
                <TH>{m.sayfa.malzeme2}</TH>
                <TH numeric>{m.sayfa.baslangic2}</TH>
                <TH numeric>{m.sayfa.giren}</TH>
                <TH numeric>{m.sayfa.dusen}</TH>
                <TH numeric>
                  {m.sayfa.eldeki}
                  <span className="block text-[12px] font-normal whitespace-normal">{m.sayfa.kacGunYeter}</span>
                </TH>
                <TH numeric>{m.sayfa.ortMaliyet}</TH>
                <TH numeric>{m.sayfa.sonGiris}</TH>
                <TH>{m.sayfa.sonHareket}</TH>
                <TH numeric>{m.sayfa.deger}</TH>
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
                    <TD numeric className="text-ink-mute">{countText(l.openingCountQty, l, dil)}</TD>
                    <TD numeric className="text-ink-mute">{l.inCountQty > 1e-9 ? countText(l.inCountQty, l, dil) : "–"}</TD>
                    <TD numeric className="text-ink-mute">{l.outCountQty > 1e-9 ? countText(-l.outCountQty, l, dil) : "–"}</TD>
                    <TD numeric>
                      {qtyText(l, dil)}
                      {yeter(l) !== "–" ? <span className="block text-[12px] whitespace-normal text-ink-mute">{yeter(l)}</span> : null}
                    </TD>
                    <TD numeric className="text-ink-mute">{avgText(l, dil)}</TD>
                    <TD numeric className="text-ink-mute" title={lastEntryTitle(l, dil)}>
                      {lastEntryText(l, dil)}
                    </TD>
                    <TD className="text-ink-mute">{lastText(l, dil)}</TD>
                    <TD numeric>{tl(l.value, 2)}</TD>
                  </TR>
                ))}
              </tbody>
            ))}
            {extras.length ? (
              <tbody>
                <tr>
                  <th colSpan={9} scope="colgroup" className="px-2 pt-4 pb-1 text-left text-[12px] font-medium text-ink-mute">
                    {m.sayfa.izlenmeyenKalemlerDegeriAcilisa}
                  </th>
                </tr>
                {extras.map((e, i) => (
                  <TR key={`${e.name}:${i}`}>
                    <TD>
                      <span className="font-medium">{e.name}</span> <span className="text-ink-mute">· {e.reason === "su" ? m.sayfa.suVeBuz : m.sayfa.listedeOlmayan}</span>
                    </TD>
                    <TD numeric className="text-ink-mute">{`${miktarBirimi(num(e.qty, 3), e.unit, dil)}`}</TD>
                    <TD numeric className="text-ink-mute">–</TD>
                    <TD numeric className="text-ink-mute">–</TD>
                    <TD numeric>{`${miktarBirimi(num(e.qty, 3), e.unit, dil)}`}</TD>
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
                <TD>{m.sayfa.toplam2}</TD>
                <TD />
                <TD />
                <TD />
                <TD />
                <TD />
                <TD />
                <TD className="text-ink-mute">{m.sayfa.acilisStokSayimiTutari(tl(openingValue, 2))}</TD>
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
                        {m.sayfa.baslangic3(countText(l.openingCountQty, l, dil), l.inCountQty > 1e-9 ? m.sayfa.giren2(countText(l.inCountQty, l, dil)) : "", l.outCountQty > 1e-9 ? m.sayfa.dusen2(countText(l.outCountQty, l, dil)) : "")}
                      </span>
                      <span className="block text-[12px] text-ink-mute tabular">
                        {m.sayfa.ortMaliyetSonGiris(avgText(l, dil), lastEntryText(l, dil))}
                      </span>
                      {yeter(l) !== "–" ? <span className="block text-[12px] text-ink-mute tabular">{m.sayfa.gunYeter(yeter(l))}</span> : null}
                      <span className="block text-[12px] text-ink-mute">{lastText(l, dil)}</span>
                    </span>
                    <span className="shrink-0 text-right tabular">
                      <span className="block text-ink">{qtyText(l, dil)}</span>
                      <span className="block text-[12px] text-ink-mute">{tl(l.value, 2)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {extras.length ? (
            <section className="pt-3">
              <h3 className="text-[12px] font-medium text-ink-mute">{m.sayfa.izlenmeyenKalemler}</h3>
              <ul className="divide-y divide-line-strong/70">
                {extras.map((e, i) => (
                  <li key={`${e.name}:${i}`} className="flex items-start justify-between gap-3 py-3">
                    <span className="min-w-0 font-medium text-ink">{e.name}</span>
                    <span className="shrink-0 text-right tabular">
                      <span className="block text-ink">{`${miktarBirimi(num(e.qty, 3), e.unit, dil)}`}</span>
                      <span className="block text-[12px] text-ink-mute">{tl(e.value, 2)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <p className="flex justify-between border-t border-line-strong py-3 text-[13px] font-medium text-ink tabular">
            <span>{m.sayfa.toplam2}</span>
            <span>{tl(total, 2)}</span>
          </p>
          <p className="pb-3 text-[12px] text-ink-mute">{m.sayfa.acilisStokSayimiTutari(tl(openingValue, 2))}</p>
        </div>
        {viewNote ? <p className="pb-3 text-[12px] text-ink-mute">{viewNote}</p> : null}
        <p className="pb-3 text-[12px] text-ink-mute">{m.sayfa.kacGunYeterNotu}</p>
      </CardContent>
    </Card>
  );
}

/**
 * Reçetesi olmayan sayılan malzemeler (ST1-5a): satış bunlardan düşmez, eldeki stok sayımdaki miktarda sabit kalır. Liste kapalı
 * gelir (`<details>`); reçete yazılınca (ürün kartı) satıştan düşmeye başlar
 */
async function RecipelessCard({ lines, countGroups }: { lines: RecipelessLine[]; countGroups: NamedList }) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  const { num } = ortakBicim(dil);
  return (
    <Card>
      <CardContent className="px-5 py-4 text-[13px]">
        <details>
          <summary className="cursor-pointer font-medium text-ink">
            {m.sayfa.recetesiOlmayanSayilanMalzemeler(num(lines.length))}{" "}<span className="font-normal text-ink-mute">{m.sayfa.satislaDusmez}</span>
          </summary>
          <p className="mt-2 text-[12px] text-ink-mute">
            {m.sayfa.buMalzemelerHicbirUrunun}
          </p>
          <ul className="mt-2 divide-y divide-line-strong/70">
            {lines.map((l) => (
              <li key={l.ingredientId} className="flex items-start justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block font-medium text-ink">{l.name}</span>
                  <span className="block text-[12px] text-ink-mute">{countGroupName(countGroups, l.group, dil)}</span>
                </span>
                <span className="shrink-0 tabular text-ink">{countText(l.countQty, l, dil)}</span>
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
async function OutflowNotices({ view, branchId, branchName }: { view: LedgerView; branchId: string; branchName: string }) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  const { num } = ortakBicim(dil);
  const o = view.outflows;
  if (!o) return null;
  const held = view.lines.filter((l) => l.held > 0);
  const addition = view.addition;
  const confirm = addition?.lines.length ? openingAdditionConfirmText({ branch: branchName, state: addition }, dil) : null;
  return (
    <>
      {o.missingDays.length ? (
        <Notice
          tone="warn"
          size="sm"
          title={m.sayfa.gununGunSonuGelmedi(num(o.missingDays.length))}
          text={m.sayfa.oGunlerinSatisiDusmedi(o.missingDays
            .slice(0, 6)
            .map((d) => dayMonthTR(d, dil))
            .join(", "), o.missingDays.length > 6 ? "…" : "")}
        />
      ) : null}
      {view.untracked.length || addition?.lines.length ? (
        <Notice
          tone="neutral"
          size="sm"
          title={untrackedNoticeTitle(view, dil)}
          text={untrackedNoticeText({ untracked: view.untracked, addition }, dil)}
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
          title={m.sayfa.birimiDegisenMalzemelerdeDusus}
          text={m.sayfa.birimiSayimdanSonraBaska(held.map((l) => l.name).join(", "))}
        />
      ) : null}
      <p className="text-[12px] text-ink-mute">
        {o.lastDay ? m.sayfa.sonGunSonu(dayMonthTR(o.lastDay, dil)) : m.sayfa.donemdeHenuzGunSonu}
        {o.skipped.service > 0 ? m.sayfa.hizmetSatirlariAdetStok(num(o.skipped.service)) : ""}
        {o.skipped.legacy > 0 ? m.sayfa.eskiUrunSatirlariAdet(num(o.skipped.legacy)) : ""}
        {o.online ? m.sayfa.onlineSiparislerKasadanGecmeyen(num(o.online.orders)) : ""}
      </p>
    </>
  );
}

const PENDING_LABEL = (m: typeof eldekiMetin.tr): Record<PendingSale["kind"], string> => ({ eslesmedi: m.sayfa.uruneBagliDegil, recetesiz: m.sayfa.recetesiBos });

/** Bekleyen satışlar (§7.1): ürüne bağlanınca ya da reçete yazılınca açık dönemde geçmiş günler de düşer */
async function PendingCard({ pending }: { pending: PendingSale[] }) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  const { num } = ortakBicim(dil);
  const total = pendingTotals(pending);
  const shown = pending.slice(0, 20);
  return (
    <Card>
      <CardHeader
        icon={<Unlink />}
        title={m.sayfa.bekleyenSatislar}
        description={m.sayfa.stoktanDusemeyenSatirUrune}
        meta={
          <span className="tabular">
            {m.sayfa.adAdet(num(total.names), num(total.qty, 2))}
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
                  {PENDING_LABEL(m)[p.kind]} · {p.first === p.last ? dayMonthTR(p.first, dil) : `${dayMonthTR(p.first, dil)} – ${dayMonthTR(p.last, dil)}`}
                </span>
              </span>
              <span className="shrink-0 tabular text-ink">{m.sayfa.adet(num(p.qty, 2))}</span>
            </li>
          ))}
        </ul>
        {pending.length > shown.length ? <p className="text-[12px] text-ink-mute">{m.sayfa.adDaha(num(pending.length - shown.length))}</p> : null}
        <p className="text-[12px] text-ink-mute">
          {m.sayfa.uruneBaglamakIcin}{" "}<NoticeLink href="/panel/satislar">{m.sayfa.satislar}</NoticeLink>{m.sayfa.receteIcinUrunKarti}
        </p>
      </CardContent>
    </Card>
  );
}

/** Malzemenin hareket geçmişi (§11.2): gün gün hareketler, yürüyen bakiye, kalan FIFO katmanları */
async function HistoryCard({ line, invoices }: { line: OnHandLine; invoices: ReadonlyMap<number, InvoiceInfo> }) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  const { num, tl } = bicim(dil);
  const rows = moveHistory(line);
  return (
    <Card id="gecmis">
      <CardHeader
        icon={<History />}
        title={m.sayfa.hareketGecmisi(line.name)}
        description={m.sayfa.gunGunHareketlerVe}
        actions={<NoticeLink href={STOCK_LEDGER_PATH}>{m.sayfa.kapat}</NoticeLink>}
      />
      <CardContent className="space-y-3 px-3 sm:px-5">
        {line.recount ? (
          <Notice tone="warn" size="sm" title={m.sayfa.yenidenSayilmali} text={m.sayfa.birimiSayimdanSonraDegisti3(num(line.held))} />
        ) : null}
        <TableWrap className="-mx-2">
          <Table>
            <THead>
              <tr>
                <TH>{m.sayfa.gun}</TH>
                <TH>{m.sayfa.hareket}</TH>
                <TH numeric>{m.sayfa.miktar}</TH>
                <TH numeric>{m.sayfa.bakiye}</TH>
                <TH numeric>{m.sayfa.deger}</TH>
              </tr>
            </THead>
            <tbody>
              {rows.map((r, i) => (
                <TR key={`${r.date}:${r.kind}:${r.ref ?? ""}:${i}`}>
                  <TD className="whitespace-nowrap">{dayMonthTR(r.date, dil)}</TD>
                  <TD>
                    <span className="block">{ledgerMoveLabel(dil)[r.kind]}</span>
                    <span className="block text-[12px] text-ink-mute">
                      {moveSourceText(r.ref, invoices, dil)}
                      <InvoiceLink refKey={r.ref} invoices={invoices} />
                      {r.short > 1e-9 ? m.sayfa.eksikPartiden(num(r.short, 3), birimAdi(line.countUnit, dil, num(r.short, 3))) : ""}
                    </span>
                  </TD>
                  <TD numeric>{countText(r.qty, line, dil)}</TD>
                  <TD numeric>{countText(r.balance, line, dil)}</TD>
                  <TD numeric>{tl(r.value, 2)}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
        {line.layers.length ? (
          <div className="text-[12px] text-ink-mute">
            <p className="font-medium text-ink-soft">{m.sayfa.kalanPartilerEnEski}</p>
            <ul className="tabular">
              {line.layers.map((l, i) => (
                <li key={i}>
                  {countText(l.qty / (line.factor || 1), line, dil)} · {tl(l.unitCost * (line.factor || 1), 2)} / {birimAdi(line.countUnit, dil)}
                  {l.estimated ? m.sayfa.tahminiFiyat : ""} · {moveSourceText(l.kind === "baslangic" ? null : l.ref, invoices, dil)}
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
async function InvoiceLink({ refKey, invoices }: { refKey: string | null; invoices: ReadonlyMap<number, InvoiceInfo> }) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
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
        {m.sayfa.tarihliFatura(dayMonthTR(info.date, dil))}
      </Link>
    </>
  );
}

/**
 * Fatura girişinin özeti (§8.1): kaç faturadan kaç giriş, kaç iade; girmeyen kalem ve şubesi seçilmemiş fatura Bekleyenler'de.
 * Faturası olmayan alım (elle girilen kalemsiz fatura, market alımı) stoğa girmez: mal girişi sonraki adımda
 */
async function InflowNotice({ view, branchId }: { view: LedgerView; branchId: string }) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  const { num, tarihSaat: dateTimeTR } = ortakBicim(dil);
  const f = view.inflows;
  if (!f) return null;
  const waiting = pendingEntryCount(view.pending);
  const flow = view.invoiceFlow;
  return (
    <Notice
      tone="neutral"
      size="sm"
      title={f.entries || f.refunds ? m.sayfa.faturaStogaGirdi(num(f.invoices)) : m.sayfa.donemdeFaturaylaGirenMal}
      text={m.sayfa.subeninFaturalarindaHammaddeye(f.entries ? m.sayfa.giris(num(f.entries), f.refunds ? m.sayfa.iade(num(f.refunds)) : "") : "", waiting ? m.sayfa.bekleyen2(num(waiting)) : "")}
    >
      {m.sayfa.kalemiOlmayanAlimNakit(f.dropped > 0 ? m.sayfa.kaleminTutariGecersizOldugu(num(f.dropped)) : "")}
      {flow.linked ? (
        <>
          {" "}{m.sayfa.faturaylaStokGirisiSimdi}{" "}<span className="font-medium">{invoiceToStockText(flow.state.on, flow.state.since, (d) => dayAblativeTR(d, dil), dil)}</span>
          {m.sayfa.subeAyarlarindanDegistirilir(flow.state.next ? m.sayfa.itibaren(dayAblativeTR(flow.state.next.from, dil), flow.state.next.on ? m.sayfa.acilacak : m.sayfa.kapanacak) : "")}{" "}
          <NoticeLink href={`/panel/subeler/${encodeURIComponent(branchId)}#stok-fatura`}>{m.sayfa.subeAyarlari}</NoticeLink>
          {flow.lastPull ? m.sayfa.sonFaturaCekimiGunde(dateTimeTR(flow.lastPull)) : ""}
        </>
      ) : null}
    </Notice>
  );
}

/** Bekleyen girişler (§8.2, §8.3): türü, nedeni ve çözümü için var olan ekrana bağlantı; geç gelen fatura yalnız bilgidir */
async function PendingEntriesCard({ entries, branchId, lineAi, acik }: { entries: PendingEntry[]; branchId: string; lineAi: LineAiPage; acik: (href: string) => boolean }) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  const { num } = ortakBicim(dil);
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
        title={/* dil-sabit: sözlük anahtarı */ <Terim ad="bekleyen girişler">{m.sayfa.bekleyenGirisler2}</Terim>}
        description={m.sayfa.faturadaOlupStogaGirmeyen}
        meta={<span className="tabular">{m.sayfa.bekleyen3(num(work), entries.length > work ? m.sayfa.bilgi(num(entries.length - work)) : "")}</span>}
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
            const cozum = pendingEntryAction(dil)[e.kind];
            const action = cozum && acik(cozum.href) ? cozum : null;
            return (
              <li key={`${e.kind}:${e.title}:${i}`} className="flex flex-col gap-1 py-2.5">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Badge tone={e.info ? "gray" : "amber"} dot>
                    {pendingEntryLabel(dil)[e.kind]}
                  </Badge>
                  <span className="font-medium text-ink">{e.title}</span>
                </span>
                <span className="text-[12px] text-ink-mute">
                  {/* dil-sabit: buildPendingEntries kişinin dilinde yazar */ e.reason}
                  {e.lines > 0 ? m.sayfa.kalem(num(e.lines), e.invoices > 1 ? m.sayfa.fatura(num(e.invoices)) : "") : ""}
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
        {entries.length > shown.length ? <p className="text-[12px] text-ink-mute">{m.sayfa.satirDaha(num(entries.length - shown.length))}</p> : null}
      </CardContent>
    </Card>
  );
}

/**
 * Azalan ve biten kalemler (ST1-5b, §11.3): eldeki miktar asgari seviyede ya da altında, ya da bitti. Asgari seviye Tahmini
 * stok'taki kritik eşikle aynı kayıttır (şube ve malzeme başına; Stok sayımı › Tahmini stok'tan girilir). Faturasız şubede
 * giriş kaydı olmayan kalem uyarı vermez (§9.1)
 */
async function AlertsNotice({ alerts }: { alerts: LedgerAlert[] }) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  const { num } = ortakBicim(dil);
  const done = alerts.filter((a) => a.status === "bitti").length;
  const low = alerts.length - done;
  const shown = alerts.slice(0, 8);
  return (
    <Notice
      tone="warn"
      size="sm"
      title={[done ? m.sayfa.malzemeBitti(num(done)) : null, low ? m.sayfa.malzemeAzaldi(num(low)) : null].filter(Boolean).join(" · ")}
      text={m.sayfa.asgariSeviyeTahminiStok(shown.map((a) => `${a.name} (${ledgerAlertText(a, true, dil).toLocaleLowerCase(dil === "en" ? "en" : "tr")})`).join(", "), alerts.length > shown.length ? m.sayfa.veMalzemeDaha(num(alerts.length - shown.length)) : "")}
    />
  );
}

/** Personelin Eldeki stok'u (ST1-5b): biten ve azalan malzemeler; rakam yok */
async function StaffAlerts({ branchName, rows, open }: { branchName: string; rows: StaffAlertRow[]; open: boolean }) {
  const dil = await istekDili();
  const m = eldekiMetin(dil);
  if (!open) return <Notice tone="neutral" title={m.sayfa.surekliStokAcikDegil(branchName)} text={m.sayfa.aySonuSayiminiStok} />;
  if (!rows.length) return <Notice tone="good" title={m.sayfa.azalanMalzemeYok(branchName)} text={m.sayfa.bitenYaDaAsgari} />;
  return (
    <Card>
      <CardHeader icon={<PackageOpen />} title={m.sayfa.azalanMalzemeler(branchName)} description={m.sayfa.bitenVeAsgariSeviyeye} />
      <CardContent>
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.name} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span className="text-ink">{r.name}</span>
              <Badge tone={r.status === "bitti" ? "red" : "amber"} dot>
                {odemeKartiMetin(dil)[r.status]}
              </Badge>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
