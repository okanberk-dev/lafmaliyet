import { Boxes, PackageOpen } from "lucide-react";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { BranchChooser } from "@/components/panel/branch-chooser";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import { tillBranches } from "@/lib/branches";
import { dateTimeTR, monthLabel, num, tl } from "@/lib/format";
import { dayAblativeTR, dayMonthTR } from "@/lib/reminders";
import { adminActor } from "@/lib/roles";
import { LEDGER_MOVE_LABEL, onHandValue, openingViewNote, STOCK_LEDGER_PATH, type OnHandLine, type OpeningExtra } from "@/lib/stok-defteri";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope, currentBranchView, currentPhysicalBranch } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadLedgerView } from "@/server/data/stok-defteri";

import { StartLedgerButton, StopLedgerButton } from "./ledger-actions";

export const metadata: Metadata = { title: "Eldeki stok" };

/** Tek cümle, 100 harfi geçmez (docs/planlar/ux-sade.md §8) */
const DESCRIPTION = "Şubenin sürekli stoğu: başlangıç sayımından bu yana eldeki malzeme, miktar ve değer.";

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
 * defteri. Bu sürümde (ST1-1) yalnız yönetici; eldeki stok başlangıç sayımıdır (satış düşüşü ve fatura girişi sonraki
 * PR'larda). Defter açılmamış şubede "Sürekli stoğu başlat" (yalnız en son tam sayımdan), açıksa "Durdur".
 */
export default function StockLedgerPage() {
  return (
    <Suspense
      fallback={
        <>
          <Header role="staff" />
          <PageSkeleton rows={10} />
        </>
      }
    >
      <StockLedgerContent />
    </Suspense>
  );
}

async function StockLedgerContent() {
  const user = adminActor(await requireCan("kayit.yaz"));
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
  const { current, opening, lines, start } = view;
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
        {monthLabel(opening.month)} sayımından beri · {dayMonthTR(opening.startsOn)} – bugün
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
              title="Bu sürümde eldeki stok başlangıç sayımıdır"
              text="Satışların reçeteye göre düşmesi ve faturaların stoğa girmesi sonraki adımlarda eklenecek. Gelir-gider ve Stok sayımı bu ekrandan etkilenmez."
            />
            {!opening.complete ? (
              <Notice
                tone="warn"
                size="sm"
                title={`${monthLabel(opening.month)} sayımı artık tam değil`}
                text="Başlatıldıktan sonra sayımdan kalem silinmiş ya da listeye kalem eklenmiş: sayılmayan kalem defterde yok."
              />
            ) : null}
            <LinesCard lines={lines} extras={opening.extras} openingValue={opening.value} viewNote={viewNote} />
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
        <Badge tone="amber" dot>
          Yeniden sayılmalı
        </Badge>
      ) : null}
    </>
  );
}

const qtyText = (l: OnHandLine) => `${num(l.countQty, 3)} ${l.countUnit}`;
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
        description="Miktar sayım biriminde; değer KDV hariç, FIFO (en eski parti önce çıkar)."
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
                <TH numeric>Miktar</TH>
                <TH>Son hareket</TH>
                <TH numeric>Değer</TH>
              </tr>
            </THead>
            {groups.map((g) => (
              <tbody key={g.name}>
                <tr>
                  <th colSpan={4} scope="colgroup" className="px-2 pt-4 pb-1 text-left text-[12px] font-medium text-ink-mute">
                    {g.name}
                  </th>
                </tr>
                {g.lines.map((l) => (
                  <TR key={l.ingredientId}>
                    <TD>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-medium">{l.name}</span>
                        <LineBadges line={l} />
                      </span>
                    </TD>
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
                  <th colSpan={4} scope="colgroup" className="px-2 pt-4 pb-1 text-left text-[12px] font-medium text-ink-mute">
                    İzlenmeyen kalemler (değeri açılışa girer, hareket görmez)
                  </th>
                </tr>
                {extras.map((e, i) => (
                  <TR key={`${e.name}:${i}`}>
                    <TD>
                      <span className="font-medium">{e.name}</span> <span className="text-ink-mute">· {e.reason === "su" ? "su ve buz" : "listede olmayan"}</span>
                    </TD>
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
                        <span className="font-medium text-ink">{l.name}</span>
                        <LineBadges line={l} />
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
