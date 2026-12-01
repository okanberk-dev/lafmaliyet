import { Boxes, History, PackageOpen, Unlink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { BranchChooser } from "@/components/panel/branch-chooser";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import { tillBranches } from "@/lib/branches";
import { dateTimeTR, monthLabel, num, tl } from "@/lib/format";
import { dayAblativeTR, dayMonthTR } from "@/lib/reminders";
import { adminActor } from "@/lib/roles";
import {
  LEDGER_MOVE_LABEL,
  moveHistory,
  moveSourceText,
  onHandValue,
  openingViewNote,
  pendingTotals,
  STOCK_LEDGER_PATH,
  type OnHandLine,
  type OpeningExtra,
  type PendingSale,
} from "@/lib/stok-defteri";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope, currentBranchView, currentPhysicalBranch } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadLedgerView, type LedgerView } from "@/server/data/stok-defteri";

import { StartLedgerButton, StopLedgerButton } from "./ledger-actions";

export const metadata: Metadata = { title: "Eldeki stok" };

/** Tek cümle, 100 harfi geçmez (docs/planlar/ux-sade.md §8) */
const DESCRIPTION = "Şubenin sürekli stoğu: başlangıç sayımından bu yana satışla düşen ve eldeki malzeme.";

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
 * defteri. Yalnız yönetici; eldeki stok = başlangıç sayımı − satış düşüşü (satış × satış günündeki reçete, fire, zayi,
 * ikram, iptal, online; ST1-2). Fatura girişi sonraki adımda. Defter açılmamış şubede "Sürekli stoğu başlat" (yalnız en
 * son tam sayımdan), açıksa "Durdur". `?malzeme=<id>` malzemenin hareket geçmişini açar (§11.2).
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
  const user = adminActor(await requireCan("kayit.yaz"));
  const raw = (await searchParams).malzeme;
  const focus = Number(Array.isArray(raw) ? raw[0] : raw);
  if (user.role !== "admin") {
    // Personelin görünümü (yalnız durum rozeti, miktarsız; K9) ST1-5 ile gelir: bugün hiçbir rakam gönderilmez
    return (
      <>
        <Header role={user.role} />
        <Notice tone="neutral" title="Eldeki stok şimdilik yalnız yöneticide" text="Ay sonu sayımını Stok sayımı ekranından girin." />
      </>
    );
  }
  // Defter şube başına (K8): seçili fiziksel şube; "Tümü" ya da online kanal seçiliyken birden çok kasa açıksa şube sorulur
  const [branch, branches, scope, stockView] = await Promise.all([currentPhysicalBranch(), listBranches(), currentBranchScope(), currentBranchView("stok_degeri")]);
  const tills = tillBranches(branches);
  if (tills.length > 1 && !tills.some((b) => b.id === scope)) {
    return (
      <>
        <Header role="admin" />
        <BranchChooser title="Hangi şubenin stoğu?" description="Sürekli stok şube başına tutulur. Şubeyi seçin." path={STOCK_LEDGER_PATH} branches={tills} />
      </>
    );
  }
  const view = await loadLedgerView(branch.id);
  const { current, opening, lines, start, outflows } = view;
  const focused = Number.isInteger(focus) && focus > 0 ? (lines.find((l) => l.ingredientId === focus) ?? null) : null;
  const name = view.branch?.name ?? branch.name;
  const open = current?.status === "acik";
  const canStart = !open && start.month !== null && start.issue === null;
  // Açılış Stok değeri alanının şube kipiyle okunur (§6.3); kişinin Stok sayımı ekranı firma genelindeyse orada başka tutar
  const viewNote = openingViewNote(stockView, branches.filter((b) => b.active).length);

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
          <Notice tone="neutral" size="sm" title="Şimdi başlatılamaz" text={start.issue ?? "Şubenin tam bir sayımı yok."} />
        )}
      </CardContent>
    </Card>
  ) : null;

  const meta =
    current && opening ? (
      <span className="tabular">
        {/* Durdurulan dönemin rakamları durdurulduğu günde biter (periodEnd): başlık da o günü yazar */}
        {monthLabel(opening.month)} sayımından beri · {dayMonthTR(opening.startsOn)} – {current.status === "durduruldu" && view.through && view.through >= opening.startsOn ? dayMonthTR(view.through) : "bugün"}
        {current.status === "durduruldu" ? " · durduruldu" : ""}
      </span>
    ) : undefined;

  return (
    <>
      <Header role="admin" meta={meta} actions={open ? <StopLedgerButton branchId={branch.id} branchName={name} /> : undefined} />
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
            <Notice
              tone="neutral"
              size="sm"
              title="Faturalar henüz stoğa girmiyor"
              text="Eldeki stok başlangıçtan satış, fire, zayi, ikram ve iptal düşülerek bulunur; gelen mal sonraki adımda girer."
            >
              Satış, satış günündeki reçeteyle düşer. Gelen mal girene dek miktarlar olduğundan düşük, eksi de görünebilir. Gelir-gider ve Stok sayımı bu
              ekrandan etkilenmez.
            </Notice>
            <OutflowNotices view={view} />
            {!opening.complete ? (
              <Notice
                tone="warn"
                size="sm"
                title={`${monthLabel(opening.month)} sayımı artık tam değil`}
                text="Başlatıldıktan sonra sayımdan kalem silinmiş ya da listeye kalem eklenmiş: sayılmayan kalem defterde yok."
              />
            ) : null}
            {focused ? <HistoryCard line={focused} /> : null}
            <LinesCard lines={lines} extras={opening.extras} openingValue={opening.value} viewNote={viewNote} />
            {outflows?.pending.length ? <PendingCard pending={outflows.pending} /> : null}
          </>
        ) : null}
      </div>
    </>
  );
}

/** Kalem satırının durum rozetleri (eksi bakiye, yeniden sayılmalı) */
function LineBadges({ line }: { line: OnHandLine }) {
  return (
    <>
      {line.qty < -1e-9 ? (
        <Badge tone="red" dot>
          Eksi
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

/**
 * Malzemeler ve izlenmeyen kalemler; toplam açılış değeriyle (Stok sayımı tutarı, Yalnız şube görünümü) yan yana.
 * `viewNote`: kişinin Stok sayımı ekranı firma genelindeyse oradaki tutarın neden farklı olabileceği
 */
function LinesCard({ lines, extras, openingValue, viewNote }: { lines: OnHandLine[]; extras: OpeningExtra[]; openingValue: number; viewNote: string | null }) {
  const total = onHandValue(lines, { extras });
  const groups: { name: string; lines: OnHandLine[] }[] = [];
  for (const l of lines) {
    const g = groups.at(-1);
    if (g && g.name === l.group) g.lines.push(l);
    else groups.push({ name: l.group, lines: [l] });
  }
  return (
    <Card>
      <CardHeader
        icon={<Boxes />}
        title="Malzemeler"
        description="Miktar sayım biriminde; değer KDV hariç, FIFO (en eski parti önce çıkar). Malzemeye dokunun: hareket geçmişi."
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
                <TH numeric>Düşen</TH>
                <TH numeric>Eldeki</TH>
                <TH>Son hareket</TH>
                <TH numeric>Değer</TH>
              </tr>
            </THead>
            {groups.map((g) => (
              <tbody key={g.name}>
                <tr>
                  <th colSpan={6} scope="colgroup" className="px-2 pt-4 pb-1 text-left text-[12px] font-medium text-ink-mute">
                    {g.name}
                  </th>
                </tr>
                {g.lines.map((l) => (
                  <TR key={l.ingredientId}>
                    <TD>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <LineName line={l} />
                        <LineBadges line={l} />
                      </span>
                    </TD>
                    <TD numeric className="text-ink-mute">{countText(l.openingCountQty, l)}</TD>
                    <TD numeric className="text-ink-mute">{l.outCountQty > 1e-9 ? countText(-l.outCountQty, l) : "–"}</TD>
                    <TD numeric>{qtyText(l)}</TD>
                    <TD className="text-ink-mute">{lastText(l)}</TD>
                    <TD numeric>{tl(l.value, 2)}</TD>
                  </TR>
                ))}
              </tbody>
            ))}
            {extras.length ? (
              <tbody>
                <tr>
                  <th colSpan={6} scope="colgroup" className="px-2 pt-4 pb-1 text-left text-[12px] font-medium text-ink-mute">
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
                    <TD numeric>{`${num(e.qty, 3)} ${e.unit}`}</TD>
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
                        <LineBadges line={l} />
                      </span>
                      <span className="block text-[12px] text-ink-mute tabular">
                        Başlangıç {countText(l.openingCountQty, l)}
                        {l.outCountQty > 1e-9 ? ` · düşen ${countText(l.outCountQty, l)}` : ""}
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
 * Çıkışların uyarıları: gün sonu gelmeyen günler (o günlerin satışı düşmedi), başlangıç sayımında olmayan malzemeler,
 * birimi değiştiği için düşüşü bekleyen malzemeler. Online sipariş yalnız siteye bağlı şubede anılır
 */
function OutflowNotices({ view }: { view: LedgerView }) {
  const o = view.outflows;
  if (!o) return null;
  const held = view.lines.filter((l) => l.held > 0);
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
      {view.untracked.length ? (
        <Notice
          tone="neutral"
          size="sm"
          title="Başlangıç sayımında olmayan malzemeler izlenmiyor"
          text={`${view.untracked
            .slice(0, 5)
            .map((u) => u.name)
            .join(", ")}${view.untracked.length > 5 ? ` ve ${num(view.untracked.length - 5)} malzeme daha` : ""}: reçetede geçiyor ama başlangıç sayımında yok; bir sonraki sayımla deftere girer.`}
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
function HistoryCard({ line }: { line: OnHandLine }) {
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
                      {moveSourceText(r.ref)}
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
                  {l.estimated ? " · tahmini fiyat" : ""} · {moveSourceText(l.kind === "baslangic" ? null : l.ref)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
