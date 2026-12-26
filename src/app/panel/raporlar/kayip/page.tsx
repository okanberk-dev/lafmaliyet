import { ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { MonthPicker, MonthPickerSkeleton } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { ToplamdaYok } from "@/components/panel/toplamda-yok";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { SegmentedLinks } from "@/components/ui/segmented";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Terim } from "@/components/ui/terim";
import { selectedChannel } from "@/lib/branches";
import { bugunOrtakMetin } from "@/lib/bugun-ortak-metin";
import { businessDate } from "@/lib/cash-report";
import type { Dil } from "@/lib/dil";
import { ortakBicim, paraDilde } from "@/lib/dil/ortak-bicim";
import type { ParaBicimi } from "@/lib/format";
import { kayipOlcusu, MIN_DAYS, type LossMetric, type MetricCompare } from "@/lib/kayip-onleme";
import { raporAyi } from "@/lib/rapor-suzgec";
import { shiftMonth } from "@/lib/reminders";
import { COMPARE_SPANS, spanParam } from "@/lib/sube-karsilastirma";
import { cn } from "@/lib/utils";
import { subeYeri, yabanciKayitNotu, yabanciParada } from "@/lib/yabanci-rapor";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { monthParam } from "@/server/data/dataset";
import { loadLossSummary, type LossData } from "@/server/data/kayip-onleme";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { sayfaIsYeri, seciliSubeTipi } from "@/server/ekran-tipi";
import { seciliPara } from "@/server/para";

import { ReportHeader } from "../header";
import { isaretliTutar, kayipNotlari, kayipSubeAdi, zayiBolumuVar } from "../ortak";
import { RaporIndir } from "../rapor-indir";
import { kayipMetin } from "./kayip-metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => kayipMetin(dil).kayipOnleme);

const PATH = "/panel/raporlar/kayip";

/** AsilPOS'tan gelmeyen alanlar (ekranda ve raporda açıkça) */
const asilposGondermez = (soz: typeof kayipMetin.tr) => [
  soz.iptaliYapan,
  soz.ikramiVeOdenmeziVeren,
  soz.indirimiYapan,
  soz.asilposTaKasayiSayan,
];

const PICKER_MONTHS = 24;
const METRICS: LossMetric[] = ["cashDiff", "iptal", "ikram", "discount"];

export default function LossPage(props: PageProps<"/panel/raporlar/kayip">) {
  return (
    <Suspense fallback={<PageSkeleton rows={12} />}>
      <DilKoku>
        <DilliSayfa {...props} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa({ searchParams }: PageProps<"/panel/raporlar/kayip">) {
  const dil = await istekDili();
  const soz = kayipMetin(dil);
  const magaza = (await sayfaIsYeri()) === "magaza";
  return (
    <Suspense
      fallback={
        <>
          <ReportHeader path={PATH} title={soz.kayipOnleme} description={soz.kayipAciklama} more={magaza ? soz.kayipNasilMagaza : soz.kayipNasil} actions={<MonthPickerSkeleton />} role="admin" dil={dil} />
          <PageSkeleton rows={12} />
        </>
      }
    >
      <EkranKapisi path="/panel/raporlar/kayip" baslik={<PageHeader path={PATH} title={soz.kayipOnleme} description={soz.kayipAciklama} dil={dil} />}>
        <LossContent searchParams={searchParams} />
      </EkranKapisi>
    </Suspense>
  );
}

async function LossContent({ searchParams }: { searchParams: PageProps<"/panel/raporlar/kayip">["searchParams"] }) {
  await requireAdmin("sube");
  const dil = await istekDili();
  const soz = kayipMetin(dil);
  const { tarih } = ortakBicim(dil);
  // Seçili şubenin tipi (KP-10): sekmelerin para sınıfına girer (PN13: yabancı para birimli mağazada Kaçak raporu sekmesi var)
  const tip = await seciliSubeTipi();
  // Mağaza zayi ve ikram kaydı girmez (docs/DIL.md › Mağazanın sözü): açıklamada anılmaz, kaydı yoksa kartı da çizilmez
  const magaza = (await sayfaIsYeri()) === "magaza";
  const sp = await searchParams;
  const current = businessDate().slice(0, 7);
  const last = raporAyi(monthParam(sp.ay), current);
  const span = spanParam(sp.sure);
  const data = await loadLossSummary(last, span);
  // Seçili şubenin para birimi (P10b): kasa farkı, kör sayım, ikram ve indirim şubenin kasasından, onun para biriminde.
  // Yabancı para birimli şubede zayi ve ikramın malzeme maliyeti (Türk lirası reçete) çizilmez, kayıt sayısı kalır
  const para = paraDilde(await seciliPara(), dil);
  const yabanci = yabanciParada(para.birim);
  const months = Array.from({ length: PICKER_MONTHS }, (_, i) => shiftMonth(current, i - PICKER_MONTHS + 1));
  const actions = (
    <>
      <SegmentedLinks
        label={soz.donem}
        value={String(span)}
        options={COMPARE_SPANS.map((n) => ({ value: String(n), label: n === 1 ? soz.birAy : soz.ayAdet(n), href: `${PATH}?ay=${last}&sure=${n}` }))}
      />
      <MonthPicker months={months} value={last} />
      {data ? <RaporIndir rapor="kayip" ad={soz.kayipOnleme} dil={dil} ay={last} sure={span} /> : null}
    </>
  );
  const header = <ReportHeader path={PATH} title={soz.kayipOnleme} description={soz.kayipAciklama} more={magaza ? soz.kayipNasilMagaza : soz.kayipNasil} actions={actions} role="admin" tip={tip} para={para.birim} toplam={<ToplamdaYok path={PATH} dil={dil} />} dil={dil} />;
  if (!data) {
    // Online kanal seçiliyken kanalın kasası yok (şube ayrımı): rapor şubelerin
    const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
    const channel = selectedChannel(scope, branches);
    return (
      <>
        {header}
        {channel ? (
          <EmptyState icon={<ShieldAlert />} title={bugunOrtakMetin(dil).kanalKasasiYok} description={soz.kayipOnlemeSubelerinKasa} />
        ) : (
          <EmptyState icon={<ShieldAlert />} title={soz.acikSubeYok} description={soz.acikSubeAciklama} />
        )}
      </>
    );
  }
  const nameOf = (id: string) => kayipSubeAdi(data, id);
  const notlar = kayipNotlari(data, para, yabanci || magaza, dil);
  const note = yabanci ? yabanciKayitNotu("kayip", subeYeri(await currentBranchScope(), await listBranches(), dil), para.birim, dil, magaza) : null;
  return (
    <>
      {header}
      <p className="-mt-2 mb-4 text-xs text-pretty text-ink-mute" role="note">
        {tarih(data.from)} – {tarih(data.to)} · {data.branches.map((b) => b.name).join(", ")}
      </p>
      <Notice tone="neutral" size="sm" className="mb-6" title={soz.asilposTanGelmeyenlerKisiye}>
        {soz.asilposSunlariGondermiyorBunlar(asilposGondermez(soz).join("; "), data.modpos ? soz.eskiKasaGunleriDe : "")}
      </Notice>
      {note ? <Notice tone="neutral" size="sm" className="mb-6" title={note.title} text={note.text} /> : null}
      <div className="space-y-6">
        <CashCard data={data} nameOf={nameOf} not={notlar.kasa} para={para} dil={dil} />
        {data.summary.recount.branches.length ? <RecountCard data={data} nameOf={nameOf} not={notlar.korSayim} para={para} dil={dil} /> : null}
        {zayiBolumuVar(data, magaza) ? <WasteCard data={data} nameOf={nameOf} not={notlar.zayi} para={para} yabanci={yabanci} magaza={magaza} dil={dil} /> : null}
        <DaysCard data={data} nameOf={nameOf} not={notlar.gunler} para={para} dil={dil} />
      </div>
    </>
  );
}

function CashCard({ data, nameOf, not, para, dil }: { data: LossData; nameOf: (id: string) => string; not: string | null; para: ParaBicimi; dil: Dil }) {
  const soz = kayipMetin(dil);
  const { num } = ortakBicim(dil);
  const { rows } = data.summary.cash;
  const { tl } = para;
  const signed = isaretliTutar(para);
  return (
    <Card>
      <CardHeader
        title={soz.kasaFarkiKasayiSayana}
        description={soz.kasaRaporununKasayiSayan(MIN_DAYS)}
      />
      {rows.length ? (
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH sticky>{soz.kisi}</TH>
                <TH>{soz.sube}</TH>
                <TH numeric>{soz.rapor}</TH>
                <TH numeric>{soz.toplamFark}</TH>
                <TH numeric>{soz.ortalama}</TH>
                <TH numeric>{soz.eksikGun}</TH>
                <TH numeric>{soz.enBuyukEksik}</TH>
                <TH numeric>{soz.sapma}</TH>
              </tr>
            </THead>
            <tbody>
              {rows.map((r) => (
                <TR key={`${r.branchId}|${r.person.key}`}>
                  <TD sticky className="whitespace-nowrap">
                    {r.person.name}
                    {r.flag ? (
                      <Badge tone="red" className="ml-2">
                        {soz.dikkat}
                      </Badge>
                    ) : null}
                  </TD>
                  <TD className="text-ink-mute">{nameOf(r.branchId)}</TD>
                  <TD numeric>{num(r.reports)}</TD>
                  <TD numeric className={cn(r.total < 0 && "text-bad")}>
                    {signed(r.total)}
                  </TD>
                  <TD numeric>{signed(r.mean)}</TD>
                  <TD numeric>{num(r.shortDays)}</TD>
                  <TD numeric className={cn(r.worst < 0 && "text-bad")}>
                    {r.worst < 0 ? tl(r.worst) : "—"}
                  </TD>
                  <TD numeric className={cn("font-semibold", r.flag && "text-bad")}>
                    {r.deviation === null ? <span className="font-normal text-ink-mute">{soz.azRapor}</span> : signed(r.deviation)}
                  </TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      ) : (
        <p className="px-5 pb-4 text-sm text-ink-mute">{soz.buDonemdeKisisiBelli}</p>
      )}
      {not ? <p className="px-5 pb-4 text-xs text-pretty text-ink-mute">{not}</p> : null}
    </Card>
  );
}

function RecountCard({ data, nameOf, not, para, dil }: { data: LossData; nameOf: (id: string) => string; not: string; para: ParaBicimi; dil: Dil }) {
  const soz = kayipMetin(dil);
  const { num } = ortakBicim(dil);
  const { rows } = data.summary.recount;
  const signed = isaretliTutar(para);
  return (
    <Card>
      <CardHeader
        title={
          <>
            {/* dil-sabit: sözlük anahtarı */}<Terim ad="kör sayım">{soz.korSayim}</Terim>{soz.sayimiSonradanDegistireneGore}
          </>
        }
        description={soz.korSayimAcikSubede}
      />
      {rows.length ? (
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH sticky>{soz.kisi}</TH>
                <TH>{soz.sube}</TH>
                <TH numeric>{soz.korSayim}</TH>
                <TH numeric>{soz.degisiklik}</TH>
                <TH numeric>{soz.degistirdigiGun}</TH>
                <TH numeric>{soz.toplamDegisiklik}</TH>
                <TH numeric>{soz.enBuyuk}</TH>
              </tr>
            </THead>
            <tbody>
              {rows.map((r) => (
                <TR key={`${r.branchId}|${r.person.key}`}>
                  <TD sticky className="whitespace-nowrap">
                    {r.person.name}
                  </TD>
                  <TD className="text-ink-mute">{nameOf(r.branchId)}</TD>
                  <TD numeric>{num(r.locks)}</TD>
                  <TD numeric className={cn(r.changes > 0 && "font-semibold")}>
                    {num(r.changes)}
                  </TD>
                  <TD numeric>{num(r.changeDays)}</TD>
                  <TD numeric>{r.changes ? signed(r.net) : "—"}</TD>
                  <TD numeric>{r.changes ? signed(r.largest) : "—"}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      ) : null}
      <p className="px-5 pb-4 text-xs text-pretty text-ink-mute">{not}</p>
    </Card>
  );
}

/** `magaza`: perakende şube (docs/DIL.md › Mağazanın sözü): zayi yerine hasarlı ürün, malzeme maliyeti yok */
function WasteCard({ data, nameOf, not, para, yabanci: yabanciPara, magaza, dil }: { data: LossData; nameOf: (id: string) => string; not: string | null; para: ParaBicimi; yabanci: boolean; magaza: boolean; dil: Dil }) {
  const yabanci = yabanciPara || magaza;
  const soz = kayipMetin(dil);
  const { num, pct } = ortakBicim(dil);
  const { rows } = data.summary.waste;
  const { tl } = para;
  return (
    <Card>
      <CardHeader
        title={magaza ? soz.ikramHasarKaydiGirene : soz.zayiIkramKaydiGirene}
        description={magaza ? soz.paneldeGirilenIkramHasar : yabanci ? soz.paneldeGirilenZayiVe : soz.paneldeGirilenZayiVeIkram}
      />
      {rows.length ? (
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH sticky>{soz.kisi}</TH>
                <TH>{soz.sube}</TH>
                <TH numeric>{soz.kayit}</TH>
                {yabanci ? null : (
                  <>
                    <TH numeric>{soz.zayi}</TH>
                    <TH numeric>{soz.ikram}</TH>
                    <TH numeric>{soz.subedekiPayi}</TH>
                  </>
                )}
              </tr>
            </THead>
            <tbody>
              {rows.map((r) => (
                <TR key={`${r.branchId}|${r.person.key}`}>
                  <TD sticky className="whitespace-nowrap">
                    {r.person.name}
                  </TD>
                  <TD className="text-ink-mute">{nameOf(r.branchId)}</TD>
                  <TD numeric>{num(r.entries)}</TD>
                  {yabanci ? null : (
                    <>
                      <TD numeric>{tl(r.zayiCost)}</TD>
                      <TD numeric>{tl(r.ikramCost)}</TD>
                      <TD numeric>{r.share === null ? "—" : pct(r.share, 0)}</TD>
                    </>
                  )}
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      ) : (
        <p className="px-5 pb-4 text-sm text-ink-mute">{soz.buDonemdePaneldeZayi}</p>
      )}
      {not ? <p className="px-5 pb-4 text-xs text-ink-mute">{not}</p> : null}
    </Card>
  );
}

function MetricCell({ m, metric, missing, para, dil }: { m: MetricCompare; metric: LossMetric; missing: boolean; para: ParaBicimi; dil: Dil }) {
  const soz = kayipMetin(dil);
  const { tl } = para;
  const signed = isaretliTutar(para);
  if (missing) return <span className="text-ink-mute">{soz.gelmiyor}</span>;
  if (m.worked === null) return <span className="text-ink-mute">—</span>;
  return (
    <span className="inline-flex flex-col items-end">
      <span>{metric === "cashDiff" ? signed(m.worked) : tl(m.worked)}</span>
      <span className={cn("text-xs", m.flag ? "font-semibold text-bad" : "text-ink-mute")}>
        {m.deviation === null ? soz.azGun : soz.sapmaTutari(m.flag ? "▲ " : "", signed(m.deviation))}
      </span>
    </span>
  );
}

function DaysCard({ data, nameOf, not, para, dil }: { data: LossData; nameOf: (id: string) => string; not: string | null; para: ParaBicimi; dil: Dil }) {
  const soz = kayipMetin(dil);
  const { num } = ortakBicim(dil);
  const { rows, branches } = data.summary.days;
  const missingOf = new Map(branches.map((b) => [b.branchId, new Set(b.missingMetrics)]));
  return (
    <Card>
      <CardHeader
        title={soz.calistigiGunlereGoreKisiye}
        description={soz.kisininCalistigiGunlerinGunluk(MIN_DAYS)}
      />
      {rows.length ? (
        <TableWrap>
          <Table>
            <THead>
              <tr>
                <TH sticky>{soz.kisi}</TH>
                <TH>{soz.sube}</TH>
                <TH numeric>{soz.gun}</TH>
                {METRICS.map((m) => (
                  <TH key={m} numeric>
                    {kayipOlcusu(m, dil)}
                  </TH>
                ))}
              </tr>
            </THead>
            <tbody>
              {rows.map((r) => (
                <TR key={`${r.branchId}|${r.person.key}`}>
                  <TD sticky className="whitespace-nowrap">
                    {r.person.name}
                  </TD>
                  <TD className="text-ink-mute">{nameOf(r.branchId)}</TD>
                  <TD numeric>{num(r.workedDays)}</TD>
                  {METRICS.map((m) => (
                    <TD key={m} numeric>
                      <MetricCell m={r.metrics[m]} metric={m} missing={missingOf.get(r.branchId)?.has(m) ?? false} para={para} dil={dil} />
                    </TD>
                  ))}
                </TR>
              ))}
            </tbody>
          </Table>
        </TableWrap>
      ) : (
        <p className="px-5 pb-4 text-sm text-ink-mute">{soz.buDonemdeCalisaniBilinen}</p>
      )}
      {not ? <p className="px-5 pb-4 text-xs text-pretty text-ink-mute">{not}</p> : null}
    </Card>
  );
}
