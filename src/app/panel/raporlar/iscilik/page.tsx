import { Users } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { BranchViewChip } from "@/components/panel/branch-view-chip";
import { MonthPicker, MonthPickerSkeleton } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { ToplamdaYok } from "@/components/panel/toplamda-yok";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { SegmentedLinks } from "@/components/ui/segmented";
import { Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import { ALL_BRANCHES } from "@/lib/branches";
import { businessDate } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { cozHata } from "@/lib/dil/hata";
import { dayLabel, LABOR_METHOD, LABOR_METHOD_NO_WAGES, weekLabel } from "@/lib/iscilik";
import { iscilikMetin } from "@/lib/iscilik-metin";
import { shiftMonth } from "@/lib/reminders";
import { can } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { requireCan } from "@/server/auth/dal";
import { monthParam } from "@/server/data/dataset";
import { loadLaborReport, type LaborBranchReport, type LaborReport, type LaborRowShown } from "@/server/data/iscilik";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { seciliSubeTipi } from "@/server/ekran-tipi";

import { compareEmpty } from "../compare-empty";
import { ReportHeader } from "../header";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => iscilikMetin(dil).iscilikCiro);

const PATH = "/panel/raporlar/iscilik";

const PICKER_MONTHS = 24;

type View = "hafta" | "gun";

export default function LaborPage(props: PageProps<"/panel/raporlar/iscilik">) {
  return (
    <Suspense fallback={<PageSkeleton rows={12} />}>
      <DilKoku>
        <DilliSayfa {...props} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa({ searchParams }: PageProps<"/panel/raporlar/iscilik">) {
  const dil = await istekDili();
  const soz = iscilikMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          {/* Rol henüz bilinmiyor: ekranı müdür de açar. İskelet müdürün başlığıdır (sekme yok, kişisel ücretsiz
              açıklama); yöneticinin sekmeleri ve açıklaması içerik gelince çizilir */}
          <ReportHeader path={PATH} title={soz.iscilikCiro} description={soz.personelinAylikUcretlerininCiroya} more={soz.tamZamanlininAylikMaliyeti} actions={<MonthPickerSkeleton />} role="manager" dil={dil} />
          <PageSkeleton rows={12} />
        </>
      }
    >
      <EkranKapisi path="/panel/raporlar/iscilik" baslik={<PageHeader path={PATH} title={soz.iscilikCiro} description={soz.personelinAylikUcretlerininCiroya} dil={dil} />}>
        <LaborContent searchParams={searchParams} />
      </EkranKapisi>
    </Suspense>
  );
}

async function LaborContent({ searchParams }: { searchParams: PageProps<"/panel/raporlar/iscilik">["searchParams"] }) {
  const dil = await istekDili();
  const soz = iscilikMetin(dil);
  // Yönetici ve müdür (docs/ROLLER.md): müdür yalnız kendi şubesini, haftalık ve aylık oranı görür. Kişisel ücret (maaş
  // yeteneği) yalnız yöneticinin: günlük görünüm (tek kişinin günü o kişinin ücreti), işçiliğin tutarı ve part-time'ın
  // Vardiya'daki günü (müdür kendi yazdığı hücrenin öncesini ve sonrasını karşılaştırırdı) müdüre gitmez
  const me = await requireCan("rapor.sube", "sube");
  // Seçili şubenin tipi (KP-10): perakende şubede Kaçak raporu sekmesi yok
  const tip = await seciliSubeTipi();
  const admin = can(me.role, "maas");
  const description = admin ? soz.personelMaliyetininCiroyaOrani : soz.personelinAylikUcretlerininCiroya;
  const more = admin ? soz.ayinSatiriGelirGider : soz.tamZamanlininAylikMaliyeti;
  const sp = await searchParams;
  const current = businessDate().slice(0, 7);
  const asked = monthParam(sp.ay);
  const month = asked && asked <= current ? asked : current;
  const view: View = admin && (Array.isArray(sp.gorunum) ? sp.gorunum[0] : sp.gorunum) === "gun" ? "gun" : "hafta";
  const data = await loadLaborReport(month);
  const months = Array.from({ length: PICKER_MONTHS }, (_, i) => shiftMonth(current, i - PICKER_MONTHS + 1));
  const actions = (
    <>
      {admin ? (
      <SegmentedLinks
        label={soz.gorunum}
        value={view}
        options={[
          { value: "hafta", label: soz.haftalik, href: `${PATH}?ay=${month}` },
          { value: "gun", label: soz.gunluk, href: `${PATH}?ay=${month}&gorunum=gun` },
        ]}
      />
      ) : null}
      <MonthPicker months={months} value={month} />
    </>
  );
  if (!data) {
    return (
      <>
        <ReportHeader path={PATH} title={soz.iscilikCiro} description={description} more={more} actions={actions} role={me.role} tip={tip} toplam={<ToplamdaYok path={PATH} dil={dil} />} dil={dil} />
        <BranchViewChip area="karsilastirma" className="mb-4" dil={dil} />
        <EmptyState icon={<Users />} {...(await compareEmpty(dil))} />
      </>
    );
  }
  const list = data.total ? [...data.branches, { ...data.total, name: soz.subelerinToplami }] : data.branches;
  return (
    <>
      <ReportHeader path={PATH} title={soz.iscilikCiro} description={description} more={more} actions={actions} role={me.role} tip={tip} toplam={<ToplamdaYok path={PATH} dil={dil} />} dil={dil} />
      <p className="-mt-2 mb-4 text-xs text-pretty text-ink-mute" role="note">
        {soz.yontem(cozHata(data.wages ? LABOR_METHOD : LABOR_METHOD_NO_WAGES, dil))}
      </p>
      <BranchViewChip area="karsilastirma" className="mb-4" dil={dil} />
      {data.missing.length ? (
        <Notice
          tone="warn"
          size="sm"
          risk="para"
          className="mb-4"
          title={soz.kisininUcretiHesabaGirmedi(data.missing.length)}
          action={admin ? <NoticeLink href="/panel/personel">{soz.maaslar}</NoticeLink> : undefined}
        >
          {soz.uydurulmadiIscilikOldugundanAz(data.missing.map((m) => soz.ucretiHesabaGirmeyen(m.name, m.branch, m.reason === "ucret-yok" ? soz.ucretYok : soz.vardiyaBaglantisiYokCalistigi)).join(" · "))}
        </Notice>
      ) : null}
      <MonthSummary data={data} list={list} running={month === current} />
      <div className="mt-6 space-y-6">
        {list.map((b) => (
          <BranchCard key={b.id} branch={b} view={view} data={data} />
        ))}
      </div>
    </>
  );
}

const ratioText = (v: number | null, dil: Dil = "tr") => (v === null ? "—" : bicim(dil).pct(v));

async function MonthSummary({ data, list, running }: { data: LaborReport; list: LaborBranchReport[]; running: boolean }) {
  const dil = await istekDili();
  const soz = iscilikMetin(dil);
  const { monthLabel, tl } = bicim(dil);
  return (
    <Card>
      <CardHeader
        icon={<Users />}
        title={`${monthLabel(data.month)}${running ? soz.buguneKadar : ""}`}
        description={
          data.wages
            ? soz.gelirGiderInAyi
            : soz.ayinCirosuBilinenGunleri
        }
      />
      <TableWrap>
        <Table>
          <THead>
            <tr>
              <TH sticky>{soz.sube}</TH>
              <TH numeric>{soz.ciroKdvHaric}</TH>
              {data.wages ? <TH numeric>{soz.iscilik}</TH> : null}
              <TH numeric>{soz.iscilikCiro}</TH>
            </tr>
          </THead>
          <tbody>
            {list.map((b) => (
              <TR key={b.id}>
                {/* // yönetici-kapsamı: muaf raporun toplam satırının kimliği (seçim değil) */}
                <TD sticky className={cn(b.id === ALL_BRANCHES && "font-semibold")}>
                  {b.name}
                </TD>
                <TD numeric className={b.month.revenue === null ? "text-ink-mute" : undefined}>
                  {b.month.revenue === null ? soz.ciroYok : tl(b.month.revenue)}
                </TD>
                {b.month.labor === null ? null : <TD numeric>{tl(b.month.labor)}</TD>}
                <TD numeric className="font-semibold">
                  {ratioText(b.month.ratio, dil)}
                </TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </TableWrap>
    </Card>
  );
}

function rowNote(r: LaborRowShown, dil: Dil = "tr"): string | null {
  const soz = iscilikMetin(dil);
  const parts: string[] = [];
  if (r.unknownDays) parts.push(r.from === r.to ? soz.veriYok : soz.gunVeriYok(r.unknownDays));
  if (r.closedDays) parts.push(r.from === r.to ? soz.satisYok : soz.gunSatisYok(r.closedDays));
  return parts.length ? parts.join(" · ") : null;
}

async function BranchCard({ branch, view, data }: { branch: LaborBranchReport; view: View; data: LaborReport }) {
  const dil = await istekDili();
  const soz = iscilikMetin(dil);
  const { monthLabel, tl } = bicim(dil);
  const rows = view === "gun" ? branch.days : branch.weeks;
  const label = (r: LaborRowShown) => (view === "gun" ? dayLabel(r.from, dil) : weekLabel(r.from, r.to, dil));
  // Tutar yalnız yöneticide (müdürde ikisi de null: not yok)
  const gap =
    branch.daysLabor !== null && branch.month.labor !== null && Math.abs(branch.daysLabor - branch.month.labor) >= 1
      ? { days: branch.daysLabor, month: branch.month.labor }
      : null;
  return (
    <Card>
      <CardHeader
        title={branch.name}
        description={view === "gun" ? soz.gunGun(monthLabel(data.month)) : soz.pazartesidenPazaraIlkVe}
      />
      <TableWrap>
        <Table>
          <THead>
            <tr>
              <TH sticky>{view === "gun" ? soz.gun : soz.hafta}</TH>
              <TH numeric>{soz.ciroKdvHaric}</TH>
              {data.wages ? <TH numeric>{soz.iscilik}</TH> : null}
              <TH numeric>{soz.iscilikCiro}</TH>
              <TH className="max-sm:hidden">
                <span className="sr-only">{soz.not}</span>
              </TH>
            </tr>
          </THead>
          <tbody>
            {rows.map((r) => {
              const note = rowNote(r, dil);
              return (
                <TR key={r.key}>
                  <TD sticky className="sm:whitespace-nowrap">
                    {label(r)}
                    {note ? <span className="block text-xs text-ink-mute sm:hidden">{note}</span> : null}
                  </TD>
                  <TD numeric className={r.revenue === null ? "text-ink-mute" : undefined}>
                    {r.revenue === null ? soz.veriYok : tl(r.revenue)}
                  </TD>
                  {r.labor === null ? null : <TD numeric>{tl(r.labor)}</TD>}
                  <TD numeric className="font-semibold">
                    {ratioText(r.ratio, dil)}
                  </TD>
                  <TD className="text-xs whitespace-nowrap text-ink-mute max-sm:hidden">{note}</TD>
                </TR>
              );
            })}
          </tbody>
          {view === "gun" && rows.length && branch.daysLabor !== null ? (
            <tfoot>
              <TFootRow>
                <TD sticky>{soz.gunlerinToplami}</TD>
                <TD numeric>{tl(rows.reduce((a, r) => a + (r.revenue ?? 0), 0))}</TD>
                <TD numeric>{tl(branch.daysLabor)}</TD>
                <TD />
                <TD className="max-sm:hidden" />
              </TFootRow>
            </tfoot>
          ) : null}
        </Table>
      </TableWrap>
      {gap ? (
        <p className="px-5 pb-4 text-xs text-pretty text-ink-mute">
          {soz.ayinGunlerininIsciligiGelir(tl(gap.days), tl(gap.month))}
        </p>
      ) : null}
    </Card>
  );
}
