import { Scale } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { tipKapisi } from "@/components/panel/tip-kapisi";
import { BranchChooser } from "@/components/panel/branch-chooser";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import { monthLabel, num, tl } from "@/lib/format";
import { countGroupName } from "@/lib/ingredient-lists";
import type { NamedList } from "@/lib/named-list";
import { dayMonthTR } from "@/lib/reminders";
import { adminActor } from "@/lib/roles";
import { STOCK_LEDGER_PATH, STOCK_PERIOD_PATH, type PeriodLine } from "@/lib/stok-defteri";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope, currentPhysicalBranch, gorunurSubeler } from "@/server/branch-scope";
import { loadPeriodReport } from "@/server/data/stok-defteri-donem";
import { ekranAcikSubeler } from "@/server/ekran-tipi";

export const metadata: Metadata = { title: "Geçmiş dönem" };

const DESCRIPTION = "İki tam sayım arasında beklenen ve sayılan stok: açılış, faturayla giren, satışla düşen ve fark.";

function Header({ role, meta, actions }: { role: "admin" | "staff"; meta?: ReactNode; actions?: ReactNode }) {
  return (
    <PageHeader
      path={STOCK_PERIOD_PATH}
      role={role}
      title="Geçmiş dönem"
      description={DESCRIPTION}
      meta={meta}
      actions={actions}
      tabs={<SectionTabs section="stok" current="/panel/sayim" role={role} />}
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
  );
}

async function PeriodReportContent({ searchParams }: { searchParams: PageProps<"/panel/sayim/gecmis-donem">["searchParams"] }) {
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  // yönetici-kapsamı: sube görünüm düzeyi
  const kapali = await tipKapisi("/panel/sayim/gecmis-donem", { admin: user.role === "admin" });
  if (kapali) {
    return (
      <>
        <PageHeader path="/panel/sayim/gecmis-donem" role={user.role} title="Geçmiş dönem" />
        {kapali}
      </>
    );
  }
  const raw = (await searchParams).kapanis;
  const requested = (Array.isArray(raw) ? raw[0] : raw) ?? null;
  // yönetici-kapsamı: sube görünüm düzeyi
  if (user.role !== "admin") {
    return (
      <>
        <Header role={user.role} />
        <Notice tone="neutral" title="Geçmiş dönem raporu yalnız yöneticide" text="Ay sonu sayımını Stok sayımı ekranından girin." />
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
        <BranchChooser title="Hangi şubenin dönemi?" description="Stok şube başına tutulur. Şubeyi seçin." path={STOCK_PERIOD_PATH} params={{ kapanis: requested ?? undefined }} branches={tills} />
      </>
    );
  }
  const view = await loadPeriodReport(branch.id, requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : null);
  const back = (
    <ButtonLink href={STOCK_LEDGER_PATH} variant="secondary">
      Eldeki stok
    </ButtonLink>
  );
  if (!view.pick || !view.report) {
    return (
      <>
        <Header role="admin" actions={back} />
        <Notice
          tone="neutral"
          title="Karşılaştırılacak iki tam sayım yok"
          text={`${branch.name} için en az iki ayın sayımı tam olmalı (listedeki her kalem sayılmış). Rapor ikisi arasındaki ayı açıklar.`}
        />
      </>
    );
  }
  const { report, pick } = view;
  const meta = (
    <span className="tabular">
      {branch.name} · {monthLabel(pick.from)} sayımı → {monthLabel(pick.to)} sayımı · {dayMonthTR(view.startsOn!)} – {dayMonthTR(view.endsOn!)}
    </span>
  );
  return (
    <>
      <Header role="admin" meta={meta} actions={back} />
      <div className="space-y-4">
        {view.pairs.length > 1 ? (
          <nav className="flex flex-wrap items-center gap-2" aria-label="Dönem seçimi">
            <span className="text-sm text-ink-mute">Dönem:</span>
            {[...view.pairs].reverse().map((p) => (
              <ButtonLink key={p.to} href={`${STOCK_PERIOD_PATH}?kapanis=${p.to}`} variant={p.to === pick.to ? "primary" : "secondary"} size="sm">
                {monthLabel(p.from)} → {monthLabel(p.to)}
              </ButtonLink>
            ))}
          </nav>
        ) : null}
        <Notice tone="neutral" size="sm" title="Nasıl hesaplandı" text="Beklenen = açılış + giren − düşen ± düzeltme; fark = sayılan − beklenen.">
          Açılış {monthLabel(pick.from)} sayımı; giren şubenin faturalarından (iade düşülmüş) ve Mal girişi&apos;nden; düzeltme yöneticinin Mal girişi › Düzeltme kaydı; satış fire payıyla. Satış
          gün gün değil ay ay gelir: eski kasa ayında ay satış listesinden, AsilPOS günlerinde o günlerin ay toplamından; her ayın tüketimi ayın son günü düşer, bu
          yüzden TL farkı ay ortalaması kadar kabadır. Sayılan {monthLabel(pick.to)} sayımıdır. Bu ekran hiçbir şeyi değiştirmez: Gelir-gider ve kapalı aylar aynı kalır.
        </Notice>
        {view.onlineNotDeducted ? (
          <Notice
            tone="warn"
            size="sm"
            title="Online siparişler düşülmedi"
            text="Kasadan geçmeyen online siparişler bu raporda düşülmedi; beklenen miktar o kadar fazla, fark o kadar eksi çıkabilir."
          />
        ) : null}
        <LinesCard report={report} countGroups={view.countGroups} />
      </div>
    </>
  );
}

const sign = (v: number, digits = 3) => `${v > 1e-9 ? "+" : ""}${num(v, digits)}`;
const qty = (v: number, l: Pick<PeriodLine, "countUnit">) => `${num(v, 3)} ${l.countUnit}`;
const diffClass = (v: number | null) => (v === null || Math.abs(v) < 1e-9 ? "text-ink-mute" : v < 0 ? "text-bad-ink" : "text-warn-ink");

function LinesCard({ report, countGroups }: { report: NonNullable<Awaited<ReturnType<typeof loadPeriodReport>>["report"]>; countGroups: NamedList }) {
  // Düzeltme sütunu yalnız dönemde düzeltme varsa (ST1-4)
  const adjustedAny = report.lines.some((l) => Math.abs(l.adjusted) > 1e-9);
  const groups: { name: string; lines: PeriodLine[] }[] = [];
  for (const l of report.lines) {
    const g = groups.at(-1);
    const name = countGroupName(countGroups, l.group);
    if (g && g.name === name) g.lines.push(l);
    else groups.push({ name, lines: [l] });
  }
  const t = report.totals;
  return (
    <Card>
      <CardHeader
        icon={<Scale />}
        title="Beklenen ve sayılan"
        description="Miktar sayım biriminde, değer KDV hariç FIFO. Fark = sayılan − beklenen: eksi, beklenenden az çıktı (kayıp ya da kayıtsız çıkış), artı fazla çıktı."
        meta={
          <>
            <span className="tabular">{num(report.lines.length)} malzeme</span>
            {t.uncounted ? <span className="tabular">· {num(t.uncounted)} sayılmadı</span> : null}
            <span className={`tabular ${diffClass(t.diffValue)}`}>· fark {tl(t.diffValue, 2)}</span>
          </>
        }
      />
      <CardContent className="px-3 sm:px-5">
        <TableWrap className="-mx-2 max-md:hidden">
          <Table>
            <THead>
              <tr>
                <TH>Malzeme</TH>
                <TH numeric>Açılış</TH>
                <TH numeric>Giren</TH>
                <TH numeric>Satışla düşen</TH>
                <TH numeric>Zayi, ikram</TH>
                {adjustedAny ? <TH numeric>Düzeltme</TH> : null}
                <TH numeric>Beklenen</TH>
                <TH numeric>Sayılan</TH>
                <TH numeric>Fark</TH>
                <TH numeric>Fark ₺</TH>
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
                          <Badge tone="amber" dot title="Birimi sayımdan sonra değişti: tüketim ve fark hesaplanmadı">
                            Yeniden sayılmalı
                          </Badge>
                        ) : null}
                      </span>
                    </TD>
                    <TD numeric className="text-ink-mute">{qty(l.opening, l)}</TD>
                    <TD numeric className="text-ink-mute">{Math.abs(l.inflow) > 1e-9 ? qty(l.inflow, l) : "–"}</TD>
                    <TD numeric className="text-ink-mute">{l.sold > 1e-9 ? qty(-l.sold, l) : "–"}</TD>
                    <TD numeric className="text-ink-mute">{l.wasted > 1e-9 ? qty(-l.wasted, l) : "–"}</TD>
                    {adjustedAny ? <TD numeric className="text-ink-mute">{Math.abs(l.adjusted) > 1e-9 ? `${sign(l.adjusted)} ${l.countUnit}` : "–"}</TD> : null}
                    <TD numeric>{qty(l.expected, l)}</TD>
                    <TD numeric>{l.counted === null ? <span className="text-ink-mute">sayılmadı</span> : qty(l.counted, l)}</TD>
                    <TD numeric className={diffClass(l.diff)}>{l.diff === null ? "–" : `${sign(l.diff)} ${l.countUnit}`}</TD>
                    <TD numeric className={diffClass(l.diffValue)}>{l.diffValue === null ? "–" : tl(l.diffValue, 2)}</TD>
                  </TR>
                ))}
              </tbody>
            ))}
            <tfoot>
              <TFootRow>
                <TD>Toplam</TD>
                <TD />
                <TD />
                <TD />
                {adjustedAny ? <TD /> : null}
                <TD className="text-ink-mute">Açılış {tl(t.openingValue, 2)}</TD>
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
                        Açılış {qty(l.opening, l)}
                        {Math.abs(l.inflow) > 1e-9 ? ` · giren ${qty(l.inflow, l)}` : ""}
                        {l.sold > 1e-9 ? ` · satış ${qty(-l.sold, l)}` : ""}
                        {l.wasted > 1e-9 ? ` · zayi ${qty(-l.wasted, l)}` : ""}
                        {Math.abs(l.adjusted) > 1e-9 ? ` · düzeltme ${sign(l.adjusted)} ${l.countUnit}` : ""}
                      </span>
                      <span className="block text-[12px] text-ink-mute tabular">
                        Beklenen {qty(l.expected, l)} · sayılan {l.counted === null ? "sayılmadı" : qty(l.counted, l)}
                      </span>
                    </span>
                    <span className={`shrink-0 text-right tabular ${diffClass(l.diff)}`}>
                      <span className="block">{l.diff === null ? "–" : `${sign(l.diff)} ${l.countUnit}`}</span>
                      <span className="block text-[12px]">{l.diffValue === null ? "" : tl(l.diffValue, 2)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <p className="flex justify-between border-t border-line-strong py-3 text-[13px] font-medium text-ink tabular">
            <span>Toplam fark</span>
            <span className={diffClass(t.diffValue)}>{tl(t.diffValue, 2)}</span>
          </p>
        </div>
        <p className="pb-3 text-[12px] text-ink-mute">
          Kapanış sayımının listesinde olup açılışta olmayan kalem açılışı 0 sayılır. <Link href={STOCK_LEDGER_PATH} className="underline decoration-ink/20 underline-offset-2 hover:decoration-ink">Eldeki stok</Link>{" "}
          bugünkü sürekli stoğu gösterir.
        </p>
      </CardContent>
    </Card>
  );
}
