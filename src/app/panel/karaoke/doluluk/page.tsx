import { ArrowLeft, Lightbulb, MicVocal, Settings2 } from "lucide-react";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { FeatureOff } from "@/components/panel/feature-off";
import { MonthPicker } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, InfoTip, PageSkeleton, Stat } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { SegmentedLinks } from "@/components/ui/segmented";
import { featureBranches, featureInScope } from "@/lib/branch-features";
import { KARAOKE_ELSEWHERE } from "@/lib/branches";
import { bicim } from "@/lib/dil/bicim";
import { cozHata } from "@/lib/dil/hata";
import { historyProgress } from "@/lib/karaoke/history";
import {
  businessDay,
  computeOccupancy,
  dayStart,
  KARAOKE_ROOMS,
  monthPeriod,
  monthRows,
  occupancyDelta,
  previousPeriod,
  recentMonths,
  resolvePeriod,
} from "@/lib/karaoke/occupancy";
import {
  bucket,
  cellDetail,
  cellLabel,
  cellNumber,
  hourLabel,
  hourRangesText,
  hoursText,
  insightLines,
  kpiTexts,
  longDayText,
  minutesText,
  monthsRange,
  periodLine,
} from "@/lib/karaoke/occupancy-text";
import { karaokeErrorText } from "@/lib/karaoke/sync-text";
import { todayTR } from "@/lib/reminders";
import { requireAdmin } from "@/server/auth/dal";
import { branchScope } from "@/server/branch-scope";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { readHistoryState } from "@/server/karaoke/history";
import { karaokeCoverage, loadOccupancySessions, readKaraokeHours } from "@/server/karaoke/occupancy";
import { karaokeSecret, readSyncState } from "@/server/karaoke/sync";

import { dolulukMetin } from "./doluluk-metin";
import { Heatmap, type HeatmapView } from "./heatmap";
import { HistoryButton } from "./history-button";
import { HoursButton } from "./hours-dialog";
import { MonthCompare, PointsPill } from "./month-compare";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => dolulukMetin(dil).karaokeDolulugu);
// Geçmişi siteden alma bu sayfanın sunucu eylemiyle çalışır (en çok 45 sn, ay ay okur; kendi sınırıyla biter).
// `maxDuration` bilerek yok (tests/sayfa-suresi.test.ts)

async function Header({ tabs }: { tabs?: ReactNode }) {
  const dil = await istekDili();
  const m = dolulukMetin(dil);
  return (
    <PageHeader
      path="/panel/karaoke/doluluk"
      title={m.karaokeDolulugu}
      description={m.odaHangiGunVe}
      more={m.ayricaUzatmaSonDakika}
      actions={
        <ButtonLink href="/panel/karaoke" variant="ghost" size="sm">
          <ArrowLeft size={16} aria-hidden="true" /> {m.karaoke}
        </ButtonLink>
      }
      tabs={tabs}
      dil={dil}
    />
  );
}

export default function OccupancyPage(props: PageProps<"/panel/karaoke/doluluk">) {
  return (
    <Suspense fallback={<PageSkeleton rows={8} />}>
      <DilKoku>
        <DilliSayfa {...props} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa({ searchParams }: PageProps<"/panel/karaoke/doluluk">) {
  const dil = await istekDili();
  const m = dolulukMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <Header />
          <PageSkeleton rows={8} />
        </>
      }
    >
      <EkranKapisi path="/panel/karaoke/doluluk" baslik={<PageHeader path="/panel/karaoke/doluluk" title={m.karaokeDolulugu} description={m.odaHangiGunVe} dil={dil} />}>
        <OccupancyContent searchParams={searchParams} />
      </EkranKapisi>
    </Suspense>
  );
}

const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const INFO = (m: typeof dolulukMetin.tr) => ({
  occupancy:
    m.odaninDoluOlduguSure,
  revenue:
    m.doluBirOdaSaatin,
  extension: m.n1530DkIle,
  cancel:
    m.baslangictanOnceki24Saat,
  lead: m.sitedeRezervasyonunYapildigiGun,
});

/** Karaoke'nin alt ekranı (docs/KARAOKE.md › Doluluk haritası); yalnız yönetici, proxy personeli buraya sokmaz */
async function OccupancyContent({ searchParams }: { searchParams: PageProps<"/panel/karaoke/doluluk">["searchParams"] }) {
  const dil = await istekDili();
  const m = dolulukMetin(dil);
  const { tarihSaat } = bicim(dil);
  await requireAdmin("sube");
  const sp = await searchParams;
  // Karaoke seçili şubede kullanılmıyorsa (şube özelliği; docs/SUBE.md › Şube özellikleri) harita yok, karaokenin şubesi
  const view = await branchScope();
  if (!featureInScope("karaoke", view.scope, view.branches)) {
    return (
      <>
        <Header />
        <FeatureOff title={cozHata(KARAOKE_ELSEWHERE, dil)} path="/panel/karaoke/doluluk" on={featureBranches(view.branches, "karaoke")} locked={false} admin dil={dil} />
      </>
    );
  }
  // Çerez okunduktan sonra (istek anı): önbelleğe alınan kabukta saat okunmaz
  const now = new Date().getTime();
  const [{ hours, saved }, coverage, history, { eksikGunler }] = await Promise.all([readKaraokeHours(), karaokeCoverage(), readHistoryState(), readSyncState()]);
  const configured = Boolean(karaokeSecret());
  const progress = historyProgress(history, todayTR(new Date(now)));
  const historyLabel = progress.complete && progress.done ? m.yenidenAl : progress.done ? m.devamEt : m.gecmisiSitedenAl;

  if (!coverage.total) {
    return (
      <>
        <Header />
        <Card>
          <EmptyState
            icon={<MicVocal />}
            title={m.henuzKaraokeVerisiYok}
            description={
              !configured
                ? m.laffogatoNetBaglantisiKurulunca
                : progress.done
                  ? m.sitedeGecmisKaraokeRezervasyonu
                  : m.sitedekiGecmisRezervasyonlariAlarak
            }
            action={
              configured ? (
                <HistoryButton label={historyLabel} variant="primary" />
              ) : (
                <ButtonLink href="/panel/karaoke" variant="primary">
                  {m.barEkrani}
                </ButtonLink>
              )
            }
          />
          {configured && history.lastError ? <p className="px-5 pb-5 text-center text-[13px] text-bad">{m.sonDeneme(karaokeErrorText(history.lastError, dil))}</p> : null}
        </Card>
      </>
    );
  }

  const today = businessDay(now);
  const period = resolvePeriod(pick(sp.donem), pick(sp.ay), now);
  const prev = previousPeriod(period);
  const months = recentMonths(today, coverage.firstMonth, 6);
  const pickerMonths = recentMonths(today, coverage.firstMonth, 24).reverse();
  const oldest = [period.from, prev.from, monthPeriod(months[months.length - 1], today).from].sort()[0];
  const sessions = await loadOccupancySessions(new Date(dayStart(oldest)), new Date(dayStart(today)));

  const opts = { hours, rooms: KARAOKE_ROOMS };
  const { grid, summary } = computeOccupancy(sessions, period, opts);
  const before = computeOccupancy(sessions, prev, opts).summary;
  const rows = monthRows(sessions, months, today, { ...opts, firstTimerDay: coverage.firstTimerDay });
  const insights = insightLines(grid, summary, period, dil);
  const kpi = kpiTexts(summary, dil);
  // Verinin başladığı yer: site için geçmiş alındıysa alınan ilk ayın başı (yoksa eşitlemenin ilk günü), sayaç için ilk sayaç
  const imported = progress.done && progress.first ? `${progress.first}-01` : null;
  const siteSince = [imported, coverage.firstSiteDay].filter((d): d is string => d !== null).sort()[0] ?? null;
  const since = { siteSince, timerSince: coverage.firstTimerDay };
  const delta = occupancyDelta({ period, summary }, { period: prev, summary: before }, since);

  const heat: HeatmapView = {
    hours: grid.hours.map((h) => ({ hour: h, label: hourLabel(h), short: hourLabel(h).slice(0, 2) })),
    rows: grid.rows.map((row) =>
      row.map((c) => ({ bucket: bucket(c.ratio), number: cellNumber(c, dil), label: cellLabel(c, dil), detail: cellDetail(c, dil), open: c.open, outside: !c.open && c.outsideMin > 0 })),
    ),
    outsideNote: summary.outsideMin > 0 ? m.odaSaatleriDisindaDolu(minutesText(summary.outsideMin, dil), hourRangesText(summary.outsideHours)) : null,
    overlapNote:
      summary.overlapMin > 0
        ? m.ayniAndaIkiOturum(minutesText(summary.overlapMin, dil))
        : null,
  };

  const current = today.slice(0, 7);
  const periodControls = (
    <div className="flex flex-wrap items-center gap-2">
      <SegmentedLinks
        label={m.donem}
        value={period.kind}
        options={[
          { value: "4h", label: m.son4Hafta, href: "/panel/karaoke/doluluk" },
          { value: "12h", label: m.son12Hafta, href: "/panel/karaoke/doluluk?donem=12h" },
          { value: "ay", label: m.ay, href: `/panel/karaoke/doluluk?donem=ay&ay=${period.month ?? current}` },
        ]}
      />
      {period.kind === "ay" && period.month ? <MonthPicker months={pickerMonths} value={period.month} /> : null}
    </div>
  );

  const siteText = progress.done && progress.first ? m.veSonrasi(monthsRange([progress.first], dil)) : coverage.firstSiteDay ? m.veSonrasi2(longDayText(coverage.firstSiteDay, dil)) : m.henuzYok;
  const firstDay = [coverage.firstSiteDay, coverage.firstTimerDay].filter((d): d is string => d !== null).sort()[0];

  return (
    <>
      <Header tabs={periodControls} />
      <p className="-mt-3 mb-4 text-[13px] leading-5 text-ink-mute">{periodLine(period, hours, dil)}</p>

      <div className="space-y-4">
        {configured && eksikGunler ? (
          // Uzun kesinti: düğme aynı düğmedir, aşağıdaki "geçmiş alınmadı" satırı yinelenmez
          <Notice
            tone="warn"
            title={m.uzunKesintideEksikGunler(longDayText(eksikGunler.from, dil), longDayText(eksikGunler.to, dil))}
            text={m.uzunKesintiNeYapilir(historyLabel)}
            action={<HistoryButton label={historyLabel} />}
          />
        ) : configured && !progress.complete ? (
          <Notice
            tone="neutral"
            title={
              progress.done
                ? m.gecmisRezervasyonlarinAyiAlindi(progress.done, progress.total)
                : m.gecmisRezervasyonlarHenuzSiteden(firstDay ? longDayText(firstDay, dil) : m.bugun)
            }
            action={<HistoryButton label={historyLabel} />}
          />
        ) : null}
        {!saved ? (
          <Notice
            tone="neutral"
            title={m.odaSaatleriVarsayilanHer(hoursText(hours))}
            action={<HoursButton hours={hours} variant="ghost" />}
          />
        ) : null}

        <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
          <Stat
            compact
            label={m.doluluk}
            value={kpi.occupancy.value}
            sub={kpi.occupancy.sub}
            info={INFO(m).occupancy}
            badge={delta !== null ? <PointsPill delta={delta} /> : undefined}
          />
          <Stat compact label={m.saatBasinaGelir} value={kpi.revenue.value} sub={kpi.revenue.sub} info={INFO(m).revenue} />
          <Stat compact label={m.uzatma} value={kpi.extension.value} sub={kpi.extension.sub} info={INFO(m).extension} />
          <Stat
            compact
            label={m.sonDakikaIptal}
            value={kpi.cancel.value}
            sub={kpi.cancel.sub}
            info={INFO(m).cancel}
            tone={summary.cancellations.lateRate !== null && summary.cancellations.lateRate >= 0.15 ? "warn" : "default"}
          />
          <Stat compact className="col-span-2 lg:col-span-1" label={m.kacGunOnceden} value={kpi.lead.value} sub={kpi.lead.sub} info={INFO(m).lead} />
        </div>

        <Card>
          <CardHeader icon={<Lightbulb />} title={m.oneCikanlar} />
          <div className="px-5 pb-5 text-sm leading-6">
            {insights.lines.length ? (
              <ul className="space-y-1.5">
                {insights.lines.map((l) => (
                  <li key={l} className="flex items-start gap-2 text-ink">
                    <span aria-hidden="true" className="mt-[9px] size-1.5 shrink-0 rounded-full bg-ink" />
                    {l}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-mute">{insights.reason /* dil-sabit: cümle zaten kişinin dilinde (insightLines) */}</p>
            )}
          </div>
        </Card>

        {/* Dönem ya da oda saatleri değişince seçili hücre sıfırlanır (aynı sıradaki hücre başka bir saat olabilir) */}
        <Heatmap key={`${period.from}|${period.to}|${hours.open}|${hours.close}`} view={heat} hours={hours} />

        <MonthCompare rows={rows} coverage={since} />

        <Card>
          <CardHeader icon={<Settings2 />} title={m.veriVeAyarlar} />
          <dl className="mx-5 mb-5 divide-y divide-line rounded-card bg-surface px-4 text-sm ring-1 ring-line">
            <DataRow label={m.odaSaatleri}>
              <span className="inline-flex flex-wrap items-center gap-2">
                {m.herGun(hoursText(hours))}
                {!saved ? <Badge tone="gray">{m.varsayilan}</Badge> : null}
              </span>
              <HoursButton hours={hours} />
            </DataRow>
            <DataRow label={m.siteRezervasyonlari}>
              <span className="min-w-0">
                {siteText}
                {history.lastRunAt && progress.done ? <span className="text-ink-mute"> {m.sonAlma(tarihSaat(history.lastRunAt))}</span> : null}
              </span>
              {configured ? <HistoryButton label={historyLabel} /> : null}
              <span className="basis-full text-[13px] text-ink-mute">
                {configured ? m.gecmistenAlinanRezervasyonlarAd : m.laffogatoNetBaglantisiKurulmadi}
              </span>
              {configured && history.lastError ? (
                <Notice tone="bad" size="line" className="basis-full" title={m.sonDeneme(karaokeErrorText(history.lastError, dil))} />
              ) : null}
            </DataRow>
            <DataRow label={m.rezervasyonsuzOturumlar}>
              {coverage.firstTimerDay ? m.veSonrasiBarEkranindaki(longDayText(coverage.firstTimerDay, dil)) : m.henuzYokBarEkranindaki}
            </DataRow>
            <DataRow label={m.kasadakiKaraokeVeOdadaki}>
              <span className="inline-flex items-center gap-1.5">
                {m.saatBasinaGelireGirmez}
                <InfoTip
                  text={m.uzatmalarinRezervasyonsuzOturumlarinVe}
                />
              </span>
            </DataRow>
            <DataRow label={m.gelmeyenler}>{m.gelmeyenlerAciklamasi(summary.noShows)}</DataRow>
          </dl>
        </Card>
      </div>
    </>
  );
}

/** Veri ve ayarlar kartının satırı: telefonda etiket üstte, değer altta */
function DataRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-4">
      <dt className="text-ink-mute">{label}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 text-ink">{children}</dd>
    </div>
  );
}
