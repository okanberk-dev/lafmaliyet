import { Store } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { BranchViewChip } from "@/components/panel/branch-view-chip";
import { MonthPicker, MonthPickerSkeleton } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { ToplamdaYok } from "@/components/panel/toplamda-yok";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, InfoTip, PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { SegmentedLinks } from "@/components/ui/segmented";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { businessDate } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { bicim, type Bicim } from "@/lib/dil/bicim";
import { shiftMonth } from "@/lib/reminders";
import { COMPARE_SPANS, karsilastirmaSatiri, spanParam, type CompareFormat, type ComparePeriod } from "@/lib/sube-karsilastirma";
import { cn } from "@/lib/utils";
import { requireAdmin } from "@/server/auth/dal";
import { monthParam } from "@/server/data/dataset";
import { loadBranchCompare, type BranchCompareData } from "@/server/data/sube-karsilastirma";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { seciliSubeTipi } from "@/server/ekran-tipi";

import { compareEmpty } from "./compare-empty";
import { ReportHeader } from "./header";
import { raporlarMetin } from "./raporlar-metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => raporlarMetin(dil).subeKarsilastirma);

const PATH = "/panel/raporlar";

/** Ay seçicide gösterilen aylar: bu aydan geriye iki yıl */
const PICKER_MONTHS = 24;

export default function BranchComparePage(props: PageProps<"/panel/raporlar">) {
  return (
    <Suspense fallback={<PageSkeleton rows={14} />}>
      <DilKoku>
        <DilliSayfa {...props} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa({ searchParams }: PageProps<"/panel/raporlar">) {
  const dil = await istekDili();
  const soz = raporlarMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <ReportHeader path={PATH} title={soz.subeKarsilastirma} description={soz.karsilastirmaAciklama} more={soz.karsilastirmaNasil} actions={<MonthPickerSkeleton />} role="admin" dil={dil} />
          <PageSkeleton rows={14} />
        </>
      }
    >
      <EkranKapisi path="/panel/raporlar" baslik={<PageHeader path={PATH} title={soz.subeKarsilastirma} description={soz.karsilastirmaAciklama} dil={dil} />}>
        <BranchCompareContent searchParams={searchParams} />
      </EkranKapisi>
    </Suspense>
  );
}

async function BranchCompareContent({ searchParams }: { searchParams: PageProps<"/panel/raporlar">["searchParams"] }) {
  await requireAdmin("sube");
  const dil = await istekDili();
  const soz = raporlarMetin(dil);
  const { monthLabel } = bicim(dil);
  // Seçili şubenin tipi (KP-10): perakende şubede Kaçak raporu sekmesi yok
  const tip = await seciliSubeTipi();
  const sp = await searchParams;
  const current = businessDate().slice(0, 7);
  const asked = monthParam(sp.ay);
  const last = asked && asked <= current ? asked : current;
  const span = spanParam(sp.sure);
  const data = await loadBranchCompare(last, span);
  const months = Array.from({ length: PICKER_MONTHS }, (_, i) => shiftMonth(current, i - PICKER_MONTHS + 1));
  const actions = (
    <>
      <SegmentedLinks
        label={soz.donem}
        value={String(span)}
        options={COMPARE_SPANS.map((n) => ({ value: String(n), label: n === 1 ? soz.birAy : soz.ayAdet(n), href: `${PATH}?ay=${last}&sure=${n}` }))}
      />
      <MonthPicker months={months} value={last} />
    </>
  );
  if (!data) {
    return (
      <>
        <ReportHeader path={PATH} title={soz.subeKarsilastirma} description={soz.karsilastirmaAciklama} more={soz.karsilastirmaNasil} actions={actions} role="admin" tip={tip} toplam={<ToplamdaYok path={PATH} dil={dil} />} dil={dil} />
        <BranchViewChip area="karsilastirma" className="mb-4" dil={dil} />
        <EmptyState icon={<Store />} {...(await compareEmpty(dil))} />
      </>
    );
  }
  return (
    <>
      <ReportHeader path={PATH} title={soz.subeKarsilastirma} description={soz.karsilastirmaAciklama} more={soz.karsilastirmaNasil} actions={actions} role="admin" tip={tip} toplam={<ToplamdaYok path={PATH} dil={dil} />} dil={dil} />
      <BranchViewChip area="karsilastirma" className="mb-4" dil={dil} />
      {data.branches.length < 2 && !data.only ? (
        <Notice tone="neutral" size="sm" className="mb-4" title={soz.tekSubeAcik}>
          {soz.karsilastirmaBirdenCokSube}
        </Notice>
      ) : null}
      {data.months.includes(data.current) ? (
        <p className="-mt-2 mb-4 text-xs text-pretty text-ink-mute" role="note">
          {soz.suruyorRakamlariBuguneKadar(monthLabel(data.current))}
        </p>
      ) : null}
      <div className="space-y-6">
        {data.periods.map((p) => (
          <PeriodCard key={p.key} period={p} data={data} dil={dil} />
        ))}
      </div>
      <p className="mt-4 text-xs text-pretty text-ink-mute">
        <span className="font-semibold text-good" aria-hidden>
          ●
        </span>{soz.satirdaEnIyiSube}
      </p>
    </>
  );
}

function periodTitle(p: ComparePeriod, data: BranchCompareData, dil: Dil): string {
  const soz = raporlarMetin(dil);
  const { monthLabel } = bicim(dil);
  if (p.key !== "toplam") return `${monthLabel(p.key)}${p.key === data.current ? soz.buguneKadar : ""}`;
  return soz.toplamDonem(monthLabel(data.months[0]), monthLabel(data.months[data.months.length - 1]));
}

function fmt(v: number | null, f: CompareFormat, { tl, pct, num }: Bicim): string {
  if (v === null) return "—";
  return f === "tl" ? tl(v) : f === "pct" ? pct(v) : num(v);
}

function PeriodCard({ period, data, dil }: { period: ComparePeriod; data: BranchCompareData; dil: Dil }) {
  const soz = raporlarMetin(dil);
  const b = bicim(dil);
  const total = period.key === "toplam";
  return (
    <Card>
      <CardHeader
        icon={<Store />}
        title={periodTitle(period, data, dil)}
        description={total ? soz.ayinToplamiOranlarToplamlarin(data.months.length) : undefined}
      />
      <TableWrap>
        <Table>
          <THead>
            <tr>
              <TH sticky>
                <span className="sr-only">{soz.satir}</span>
              </TH>
              {data.branches.map((sube) => (
                <TH key={sube.id} numeric>
                  {sube.name}
                </TH>
              ))}
            </tr>
          </THead>
          <tbody>
            {period.rows.map((r) => {
              const satir = karsilastirmaSatiri(r.def.key, dil);
              const strong = r.def.key === "kar" || r.def.key === "ciro";
              return (
                <TR key={r.def.key}>
                  <TD sticky className={cn("sm:whitespace-nowrap", strong && "font-semibold")}>
                    {satir.ad} <InfoTip text={satir.ipucu} />
                  </TD>
                  {r.cells.map((c, i) => (
                    <TD
                      key={data.branches[i].id}
                      numeric
                      className={cn(strong && "font-semibold", c.value === null && "text-ink-mute", (r.def.key === "kar" || r.def.key === "kasa-farki") && c.value !== null && c.value < 0 && "text-bad")}
                      title={c.value === null ? soz.bilinmiyorVeriGirilmemis : undefined}
                    >
                      {c.best ? (
                        <span className="mr-1 text-good" aria-label={soz.enIyi}>
                          ●
                        </span>
                      ) : null}
                      {fmt(c.value, r.def.format, b)}
                    </TD>
                  ))}
                </TR>
              );
            })}
          </tbody>
        </Table>
      </TableWrap>
    </Card>
  );
}
