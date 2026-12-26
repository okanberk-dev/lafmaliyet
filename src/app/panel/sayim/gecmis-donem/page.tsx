import { Scale } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { KapaliEkran, tipKapisi } from "@/components/panel/tip-kapisi";
import { BranchChooser } from "@/components/panel/branch-chooser";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import { countGroupName } from "@/lib/ingredient-lists";
import type { NamedList } from "@/lib/named-list";
import { dayMonthTR } from "@/lib/reminders";
import { adminActor } from "@/lib/roles";
import { STOCK_LEDGER_PATH, STOCK_PERIOD_PATH, type PeriodLine } from "@/lib/stok-defteri";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope, currentPhysicalBranch, gorunurSubeler } from "@/server/branch-scope";
import { loadPeriodReport } from "@/server/data/stok-defteri-donem";
import { ekranAcikSubeler } from "@/server/ekran-tipi";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { bicim } from "@/lib/dil/bicim";
import { birimAdi, miktarBirimi } from "@/lib/dil/birim";
import { DilKoku } from "@/components/dil/dil-koku";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { donemMetin } from "./metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => donemMetin(dil).sayfa.gecmisDonem);


async function Header({ role, meta, actions }: { role: "admin" | "staff"; meta?: ReactNode; actions?: ReactNode }) {
  const dil = await istekDili();
  const m = donemMetin(dil);
  return (
    <PageHeader
      dil={dil}
      path={STOCK_PERIOD_PATH}
      role={role}
      title={m.sayfa.gecmisDonem}
      description={m.sayfa.ikiTamSayimArasinda}
      meta={meta}
      actions={actions}
      tabs={<SectionTabs dil={dil} section="stok" current="/panel/sayim" role={role} />}
    />
  );
}

/**
 * Geçmiş dönem defter raporu (docs/STOK-DEFTERI.md › Geçmiş dönem raporu; ST1-5a): seçili şubenin iki tam sayımı arası (ör. Ekim
 * → Kasım), Eldeki stok'la aynı biçimde ve salt okur. Beklenen = açılış + faturayla giren − satış × reçete (fire payıyla) − zayi
 * ve ikram; fark = sayılan − beklenen. Gelir-gider ve kapalı aylar değişmez. Yalnız yönetici (personele miktar ve tutar gitmez).
 */
export default function PeriodReportPage({ searchParams }: PageProps<"/panel/sayim/gecmis-donem">) {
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
          <PeriodReportContent searchParams={searchParams} />
        </Suspense>
      </DilKoku>
    </Suspense>
  );
}

async function PeriodReportContent({ searchParams }: { searchParams: PageProps<"/panel/sayim/gecmis-donem">["searchParams"] }) {
  const dil = await istekDili();
  const m = donemMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  // yönetici-kapsamı: sube görünüm düzeyi
  const kapali = await tipKapisi("/panel/sayim/gecmis-donem", { admin: user.role === "admin" });
  if (kapali) {
    return <KapaliEkran path="/panel/sayim/gecmis-donem" baslik={<PageHeader dil={dil} path="/panel/sayim/gecmis-donem" role={user.role} title={m.sayfa.gecmisDonem} />} kart={kapali} />;
  }
  const raw = (await searchParams).kapanis;
  const requested = (Array.isArray(raw) ? raw[0] : raw) ?? null;
  // yönetici-kapsamı: sube görünüm düzeyi
  if (user.role !== "admin") {
    return (
      <>
        <Header role={user.role} />
        <Notice tone="neutral" title={m.sayfa.gecmisDonemRaporuYalniz} text={m.sayfa.aySonuSayiminiStok} />
      </>
    );
  }
  // Şube sorusu kişinin görebildiği şubelerle (KP-56 kural b, `gorunurSubeler`): şubesiz personele mağaza ve yurt dışı
  // şubesinin düğmesi çıkmaz; görebildiği tek şube kalınca soru hiç sorulmaz. Yönetici, müdür ve kilitli personelde bugünkü gibi
  const [branch, g, scope] = await Promise.all([currentPhysicalBranch(), gorunurSubeler(), currentBranchScope()]);
  // Sorulan şubeler ekranın açık olduğu şubeler (`ekranAcikSubeler`, sayfanın kapısıyla aynı kural): kafe ekranı olan stok
  // sayfası mağazanın düğmesini kimseye (yönetici dahil) göstermez; düğme "bu şubede kullanılmıyor" kartına götürüyordu
  const tills = ekranAcikSubeler(STOCK_PERIOD_PATH, g.subeler);
  if (tills.length > 1 && !tills.some((b) => b.id === scope)) {
    return (
      <>
        <Header role="admin" />
        <BranchChooser title={m.sayfa.hangiSubeninDonemi} description={m.sayfa.stokSubeBasinaTutulur} path={STOCK_PERIOD_PATH} params={{ kapanis: requested ?? undefined }} branches={tills} />
      </>
    );
  }
  const view = await loadPeriodReport(branch.id, requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : null);
  const back = (
    <ButtonLink href={STOCK_LEDGER_PATH} variant="secondary">
      {m.sayfa.eldekiStok}
    </ButtonLink>
  );
  if (!view.pick || !view.report) {
    return (
      <>
        <Header role="admin" actions={back} />
        <Notice
          tone="neutral"
          title={m.sayfa.karsilastirilacakIkiTamSayim}
          text={m.sayfa.icinEnAzIki(branch.name)}
        />
      </>
    );
  }
  const { report, pick } = view;
  const meta = (
    <span className="tabular">
      {m.sayfa.sayimiSayimi(branch.name, monthLabel(pick.from), monthLabel(pick.to), dayMonthTR(view.startsOn!, dil), dayMonthTR(view.endsOn!, dil))}
    </span>
  );
  return (
    <>
      <Header role="admin" meta={meta} actions={back} />
      <div className="space-y-4">
        {view.pairs.length > 1 ? (
          <nav className="flex flex-wrap items-center gap-2" aria-label={m.sayfa.donemSecimi}>
            <span className="text-sm text-ink-mute">{m.sayfa.donem}</span>
            {[...view.pairs].reverse().map((p) => (
              <ButtonLink key={p.to} href={`${STOCK_PERIOD_PATH}?kapanis=${p.to}`} variant={p.to === pick.to ? "primary" : "secondary"} size="sm">
                {monthLabel(p.from)} → {monthLabel(p.to)}
              </ButtonLink>
            ))}
          </nav>
        ) : null}
        <Notice tone="neutral" size="sm" title={m.sayfa.nasilHesaplandi} text={m.sayfa.beklenenAcilisGirenDusen}>
          {m.sayfa.acilisSayimiGirenSubenin(monthLabel(pick.from), monthLabel(pick.to))}
        </Notice>
        {view.onlineNotDeducted ? (
          <Notice
            tone="warn"
            size="sm"
            title={m.sayfa.onlineSiparislerDusulmedi}
            text={m.sayfa.kasadanGecmeyenOnlineSiparisler}
          />
        ) : null}
        <LinesCard report={report} countGroups={view.countGroups} />
      </div>
    </>
  );
}

const sign = (v: number, digits = 3, dil: Dil = "tr") => {
  const { num } = ortakBicim(dil);
  return `${v > 1e-9 ? "+" : ""}${num(v, digits)}`;
};
const qty = (v: number, l: Pick<PeriodLine, "countUnit">, dil: Dil) => {
  const { num } = ortakBicim(dil);
  return `${miktarBirimi(num(v, 3), l.countUnit, dil)}`;
};
const diffClass = (v: number | null) => (v === null || Math.abs(v) < 1e-9 ? "text-ink-mute" : v < 0 ? "text-bad-ink" : "text-warn-ink");

async function LinesCard({ report, countGroups }: { report: NonNullable<Awaited<ReturnType<typeof loadPeriodReport>>["report"]>; countGroups: NamedList }) {
  const dil = await istekDili();
  const m = donemMetin(dil);
  const { num, tl } = bicim(dil);
  // Düzeltme sütunu yalnız dönemde düzeltme varsa (ST1-4)
  const adjustedAny = report.lines.some((l) => Math.abs(l.adjusted) > 1e-9);
  const groups: { name: string; lines: PeriodLine[] }[] = [];
  for (const l of report.lines) {
    const g = groups.at(-1);
    const name = countGroupName(countGroups, l.group, dil);
    if (g && g.name === name) g.lines.push(l);
    else groups.push({ name, lines: [l] });
  }
  const t = report.totals;
  return (
    <Card>
      <CardHeader
        icon={<Scale />}
        title={m.sayfa.beklenenVeSayilan}
        description={m.sayfa.miktarSayimBirimindeDeger}
        meta={
          <>
            <span className="tabular">{m.sayfa.malzeme(num(report.lines.length))}</span>
            {t.uncounted ? <span className="tabular">{m.sayfa.sayilmadi(num(t.uncounted))}</span> : null}
            <span className={`tabular ${diffClass(t.diffValue)}`}>{m.sayfa.fark(tl(t.diffValue, 2))}</span>
          </>
        }
      />
      <CardContent className="px-3 sm:px-5">
        <TableWrap className="-mx-2 max-md:hidden">
          <Table>
            <THead>
              <tr>
                <TH>{m.sayfa.malzeme2}</TH>
                <TH numeric>{m.sayfa.acilis}</TH>
                <TH numeric>{m.sayfa.giren}</TH>
                <TH numeric>{m.sayfa.satislaDusen}</TH>
                <TH numeric>{m.sayfa.zayiIkram}</TH>
                {adjustedAny ? <TH numeric>{m.sayfa.duzeltme}</TH> : null}
                <TH numeric>{m.sayfa.beklenen}</TH>
                <TH numeric>{m.sayfa.sayilan}</TH>
                <TH numeric>{m.sayfa.fark2}</TH>
                <TH numeric>{m.sayfa.fark3}</TH>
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
                        <span className="font-medium">{l.name}</span>
                        {l.recount ? (
                          <Badge tone="amber" dot title={m.sayfa.birimiSayimdanSonraDegisti}>
                            {m.sayfa.yenidenSayilmali}
                          </Badge>
                        ) : null}
                      </span>
                    </TD>
                    <TD numeric className="text-ink-mute">{qty(l.opening, l, dil)}</TD>
                    <TD numeric className="text-ink-mute">{Math.abs(l.inflow) > 1e-9 ? qty(l.inflow, l, dil) : "–"}</TD>
                    <TD numeric className="text-ink-mute">{l.sold > 1e-9 ? qty(-l.sold, l, dil) : "–"}</TD>
                    <TD numeric className="text-ink-mute">{l.wasted > 1e-9 ? qty(-l.wasted, l, dil) : "–"}</TD>
                    {adjustedAny ? <TD numeric className="text-ink-mute">{Math.abs(l.adjusted) > 1e-9 ? `${miktarBirimi(sign(l.adjusted, undefined, dil), l.countUnit, dil)}` : "–"}</TD> : null}
                    <TD numeric>{qty(l.expected, l, dil)}</TD>
                    <TD numeric>{l.counted === null ? <span className="text-ink-mute">{m.sayfa.sayilmadi2}</span> : qty(l.counted, l, dil)}</TD>
                    <TD numeric className={diffClass(l.diff)}>{l.diff === null ? "–" : `${miktarBirimi(sign(l.diff, undefined, dil), l.countUnit, dil)}`}</TD>
                    <TD numeric className={diffClass(l.diffValue)}>{l.diffValue === null ? "–" : tl(l.diffValue, 2)}</TD>
                  </TR>
                ))}
              </tbody>
            ))}
            <tfoot>
              <TFootRow>
                <TD>{m.sayfa.toplam}</TD>
                <TD />
                <TD />
                <TD />
                {adjustedAny ? <TD /> : null}
                <TD className="text-ink-mute">{m.sayfa.acilis2(tl(t.openingValue, 2))}</TD>
                <TD numeric>{tl(t.expectedValue, 2)}</TD>
                <TD numeric>{tl(t.countedValue, 2)}</TD>
                <TD />
                <TD numeric className={diffClass(t.diffValue)}>{tl(t.diffValue, 2)}</TD>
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
                      <span className="block font-medium text-ink">{l.name}</span>
                      <span className="block text-[12px] text-ink-mute tabular">
                        {m.sayfa.acilis3(qty(l.opening, l, dil), Math.abs(l.inflow) > 1e-9 ? m.sayfa.giren2(qty(l.inflow, l, dil)) : "", l.sold > 1e-9 ? m.sayfa.satis(qty(-l.sold, l, dil)) : "", l.wasted > 1e-9 ? m.sayfa.zayi(qty(-l.wasted, l, dil)) : "", Math.abs(l.adjusted) > 1e-9 ? m.sayfa.duzeltme2(sign(l.adjusted, undefined, dil), birimAdi(l.countUnit, dil, sign(l.adjusted, undefined, dil))) : "")}
                      </span>
                      <span className="block text-[12px] text-ink-mute tabular">
                        {m.sayfa.beklenenSayilan(qty(l.expected, l, dil), l.counted === null ? m.sayfa.sayilmadi2 : qty(l.counted, l, dil))}
                      </span>
                    </span>
                    <span className={`shrink-0 text-right tabular ${diffClass(l.diff)}`}>
                      <span className="block">{l.diff === null ? "–" : `${miktarBirimi(sign(l.diff, undefined, dil), l.countUnit, dil)}`}</span>
                      <span className="block text-[12px]">{l.diffValue === null ? "" : tl(l.diffValue, 2)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <p className="flex justify-between border-t border-line-strong py-3 text-[13px] font-medium text-ink tabular">
            <span>{m.sayfa.toplamFark}</span>
            <span className={diffClass(t.diffValue)}>{tl(t.diffValue, 2)}</span>
          </p>
        </div>
        <p className="pb-3 text-[12px] text-ink-mute">
          {m.sayfa.kapanisSayimininListesindeOlup}{" "}<Link href={STOCK_LEDGER_PATH} className="underline decoration-ink/20 underline-offset-2 hover:decoration-ink">{m.sayfa.eldekiStok}</Link>{" "}{m.sayfa.bugunkuSurekliStoguGosterir}
        </p>
      </CardContent>
    </Card>
  );
}
