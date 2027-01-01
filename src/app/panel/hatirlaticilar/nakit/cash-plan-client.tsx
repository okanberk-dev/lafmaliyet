"use client";

import { ArrowDownLeft, ArrowUpRight, CalendarClock, ChartNoAxesColumn, ChevronDown, Layers, PiggyBank, SlidersHorizontal, Wallet } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useId, useState } from "react";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import { useQueryState } from "@/components/ui/filters";
import { EmptyState, InfoTip, Stat } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { lineLabel, rangeText, shortDate, STALE_BALANCE_DAYS, weekTitle, type CashPlan, type CashPlanState, type PlanLine, type PlanWeek } from "@/lib/cash-plan";
import type { BranchCashFlow, SharedWeek } from "@/lib/cash-plan-branch";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { dayLocativeTR, dayMonthTR, daysBetween, longDateTR } from "@/lib/reminders";
import { cn } from "@/lib/utils";

import { DateTile } from "../payment-ui";
import { BalanceDialog } from "./balance-dialog";
import { EstimatesSheet } from "./estimates-sheet";
import { nakitMetin } from "./nakit-metin";

/** Haftanın kesin ödemelerinden ilk bu kadarı listelenir (kalanı "ve N ödeme daha") */
const MAX_KNOWN = 8;

/** "+42.000 ₺" / "−12.400 ₺" (tipografik eksi) */
const signed = (v: number, dil: Dil) => `${v < 0 ? "−" : "+"}${bicim(dil).tl(Math.abs(v))}`;
/** Yayılan satırın ne olduğu (günü belli değil) */
const spreadNote = (m: typeof nakitMetin.tr): Partial<Record<PlanLine["kind"], string>> => ({
  fixed: m.ayIcineYayildi,
  expense: m.ayIcineYayildi,
  goods: m.tedarikcininVadesinde,
  sales: m.gunlukOrtalamayla,
  online: m.gunlukOrtalamayla,
});

/**
 * Nakit planı ekranı: karolar, uyarı şeridi, 6 haftanın listesi (aç / kapa), "Nasıl hesaplandı" ve tutarı girilmemiş
 * ödemeler. Bakiye penceresi Genel bakış'tan ?bakiye=1 ile açılır (parametre silinir).
 */
export function CashPlanClient({
  title,
  description,
  plan,
  state,
  carry,
  notes,
  scopeNote = null,
  flow = null,
  scopeChip = null,
}: {
  /** Şube kipinde şubenin akışının İşletme geneli satırları ve firmanın bakiyesi (src/lib/cash-plan-branch.ts); yoksa null */
  flow?: BranchCashFlow | null;
  /** Ekranın şube görünümü çipi (sunucu bileşeni) */
  scopeChip?: ReactNode;
  title: string;
  description: string;
  plan: CashPlan;
  state: CashPlanState;
  carry: { date: string; amount: number; tills?: number } | null;
  notes: { key: string; title: string; text: string }[];
  /** Şube kipinde şubenin akışının notu (branchFlowNote); yoksa null */
  scopeNote?: { title: string; text: string } | null;
}) {
  const dil = useDil();
  const m = useMetin(nakitMetin);
  const { monthLabel, tl } = useBicim();
  const [ask, setAsk] = useQueryState("bakiye", "");
  const [balanceOpen, setBalanceOpen] = useState(false);
  const [estimatesOpen, setEstimatesOpen] = useState(false);
  // Genel bakış'taki "Bakiyenizi girin" bağlantısı (?bakiye=1): pencere açılır, parametre adresten silinir
  const [seenAsk, setSeenAsk] = useState("");
  if (ask !== seenAsk) {
    setSeenAsk(ask);
    if (ask === "1") setBalanceOpen(true);
  }
  useEffect(() => {
    if (ask === "1") setAsk("");
  }, [ask, setAsk]);

  const { opening, totals, firstNegative, lowest } = plan;
  const out = totals.outKnown + totals.outEstimated;
  const stale = opening !== null && opening.staleDays > STALE_BALANCE_DAYS;
  const balanceButton = (
    <Button onClick={() => setBalanceOpen(true)}>
      <Wallet size={16} aria-hidden="true" /> {opening ? m.bakiyeyiGuncelle : m.bakiyeyiGir}
    </Button>
  );

  return (
    <>
      <PageHeader
        path="/panel/hatirlaticilar/nakit"
        title={title}
        description={description}
        actions={balanceButton}
        tabs={<SectionTabs section="odeme" current="/panel/hatirlaticilar/nakit" role="admin" dil={dil} />}
        dil={dil}
      />
      {scopeChip}

      {!plan.hasData ? (
        <Card>
          <EmptyState
            icon={<ChartNoAxesColumn />}
            title={m.planIcinVeriYok}
            description={m.kasaRaporuHatirlaticiFatura}
            action={
              <ButtonLink href="/panel/hatirlaticilar" variant="primary">
                {m.odemelereGit}
              </ButtonLink>
            }
          />
        </Card>
      ) : (
        <>
          {/* Karolar: telefonda 2×2, md'de 4 sütun (Ödemeler'in karolarıyla aynı ızgara) */}
          <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4 lg:mb-6 lg:gap-6">
            {flow ? (
              <Stat
                compact
                icon={<Wallet />}
                label={m.elinizdekiParaFirmaGeneli}
                value={flow.firmOpening ? tl(flow.firmOpening.amount) : m.girilmedi}
                sub={carry ? m.kasasindaBakiyeFirmanin(flow.name, tl(carry.amount), shortDate(carry.date, dil)) : m.bakiyeFirmaninSubeninAkisina}
              />
            ) : (
              <Stat
                compact
                icon={<Wallet />}
                label={m.elinizdekiPara}
                value={opening ? tl(opening.amount) : m.girilmedi}
                tone={opening && opening.amount < 0 ? "bad" : "default"}
                sub={
                  opening ? (
                    stale ? (
                      <span className="font-medium text-warn">
                        {m.gunOnceGirildi(opening.staleDays)}
                        <button type="button" onClick={() => setBalanceOpen(true)} className="cursor-pointer underline underline-offset-2 pointer-coarse:py-2">
                          {m.guncelleyin}
                        </button>
                      </span>
                    ) : (
                      m.girildi(dayLocativeTR(opening.date, dil))
                    )
                  ) : (
                    <Button size="xs" variant="secondary" onClick={() => setBalanceOpen(true)} className="mt-0.5">
                      {m.gir}
                    </Button>
                  )
                }
              />
            )}
            <Stat compact icon={<ArrowDownLeft />} label={m.gelecekPara} value={tl(totals.in)} sub={plan.basis.online ? m.satislarVeLaffogatoNet : m.satislarTahmini} />
            <Stat compact icon={<ArrowUpRight />} label={m.odenecek} value={tl(out)} sub={m.kesinTahmini(tl(totals.outKnown), tl(totals.outEstimated))} />
            {flow ? (
              <Stat
                compact
                icon={<PiggyBank />}
                label={m.netAkis}
                value={signed(totals.net, dil)}
                tone={totals.net < 0 ? "bad" : "good"}
                sub={flow.hidden ? m.isletmeGeneliOdemelerTumu : m.isletmeGeneliAyrica(tl(flow.sharedTotal))}
              />
            ) : opening ? (
              <Stat
                compact
                icon={<PiggyBank />}
                label={m.n6HaftaSonra}
                value={tl(totals.endBalance)}
                tone={totals.endBalance !== null && totals.endBalance < 0 ? "bad" : "default"}
                sub={lowest ? m.enSikisik(shortDate(lowest.date, dil), tl(lowest.value)) : undefined}
              />
            ) : plan.requiredCash > 0 ? (
              <Stat
                compact
                icon={<PiggyBank />}
                label={m.gerekenEnAzPara}
                value={tl(plan.requiredCash)}
                sub={lowest ? m.kiOdemelerIcin(dayLocativeTR(lowest.date, dil)) : undefined}
              />
            ) : (
              <Stat compact icon={<PiggyBank />} label={m.net} value={signed(totals.net, dil)} tone="good" sub={m.gelenGidendenFazla} />
            )}
          </div>

          {scopeNote ? <Notice tone="neutral" size="sm" className="mb-4" title={scopeNote.title} text={scopeNote.text} /> : null}
          {/* Tek uyarı şeridi (docs/planlar/ux-sade.md U2): para yetmiyorsa kırmızı (katlanmaz), bakiye girilmediyse nötr
              (giriş başlıktaki "Bakiyeyi gir"), yetiyorsa yeşil */}
          {flow ? null : firstNegative ? (
            <Notice
              tone="bad"
              risk="para"
              live="polite"
              className="mb-4"
              title={m.paraYetmeyebilirTahmini(longDateTR(firstNegative.date, dil), signed(firstNegative.balance, dil))}
            >
              {firstNegative.top.length ? m.oGun(firstNegative.top.map((l) => `${lineLabel(l, dil)} ${tl(l.amount)}`).join(", ")) : null}
            </Notice>
          ) : !opening && plan.requiredCash > 0 && lowest ? (
            <Notice
              tone="neutral"
              live="polite"
              className="mb-4"
              title={m.bakiyeGirilmediBugunEn(tl(plan.requiredCash))}
              text={m.enSikisikGun(dayMonthTR(lowest.date, dil))}
            />
          ) : opening && lowest ? (
            <Notice tone="good" live="polite" className="mb-4" title={m.n6HaftaBoyuncaPara} text={m.enSikisikGun2(dayMonthTR(lowest.date, dil), tl(lowest.value))} />
          ) : null}

          <div className="grid gap-4 lg:gap-6 xl:grid-cols-12 xl:items-start">
            <Weeks plan={plan} shared={flow?.shared ?? null} className="xl:col-span-8" />
            <div className="space-y-4 xl:col-span-4">
              <Card>
                <CardHeader icon={<Layers />} title={m.nasilHesaplandi} description={m.herVarsayimRakamlariylaTahminler} />
                <CardContent>
                  <dl className="space-y-3 text-[13px] leading-5">
                    {notes.map((n) => (
                      <div key={n.key}>
                        <dt className="font-semibold text-ink">{n.title}</dt>
                        <dd className="text-ink-mute">{n.text}</dd>
                      </div>
                    ))}
                  </dl>
                </CardContent>
                <CardFooter>
                  <Button variant="secondary" size="sm" onClick={() => setEstimatesOpen(true)} className="pointer-coarse:h-11">
                    <SlidersHorizontal size={14} aria-hidden="true" /> {m.tahmineKatilanlar}
                  </Button>
                </CardFooter>
              </Card>
              {plan.reminderDrift.length ? (
                <Card>
                  <CardHeader
                    icon={<CalendarClock />}
                    title={m.hatirlaticiTutariSabitGiderden}
                    description={m.planHatirlaticidakiTutariOder}
                  />
                  <CardContent className="space-y-3">
                    <ul className="divide-y divide-line rounded-card bg-surface px-3 text-sm">
                      {plan.reminderDrift.map((d) => (
                        <li key={`${d.reminderId}@${d.month}`} className="py-2.5">
                          <span className="block min-w-0 break-words text-ink">{d.title}</span>
                          <span className="block text-xs text-ink-mute tabular">
                            {d.ended
                              ? m.sabitGiderAyindaBitti(monthLabel(d.ended), monthLabel(d.month), tl(d.reminderAmount))
                              : m.sabitGiderdeHatirlaticida(monthLabel(d.month), tl(d.fixedAmount), tl(d.reminderAmount))}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <ButtonLink href="/panel/hatirlaticilar" variant="secondary" size="sm" className="pointer-coarse:h-11">
                      {m.odemelerDeDuzeltin}
                    </ButtonLink>
                  </CardContent>
                </Card>
              ) : null}
              {plan.unknownAmounts.length ? (
                <Card>
                  <CardHeader icon={<CalendarClock />} title={m.tutariGirilmemisOdemeler} description={m.tutariBilinmedigiIcinPlana} />
                  <CardContent className="space-y-3">
                    <ul className="divide-y divide-line rounded-card bg-surface px-3 text-sm">
                      {plan.unknownAmounts.map((u) => (
                        <li key={u.key} className="flex items-baseline justify-between gap-3 py-2.5">
                          <span className="min-w-0 break-words text-ink">{u.title}</span>
                          <span className="shrink-0 text-ink-mute tabular">{shortDate(u.date, dil)}</span>
                        </li>
                      ))}
                    </ul>
                    <ButtonLink href="/panel/hatirlaticilar" variant="secondary" size="sm" className="pointer-coarse:h-11">
                      {m.odemelerDeTutarGirin}
                    </ButtonLink>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          </div>
        </>
      )}

      {balanceOpen ? <BalanceDialog balance={state.balance} carry={carry} onClose={() => setBalanceOpen(false)} /> : null}
      {estimatesOpen ? <EstimatesSheet rows={plan.estimates} excluded={state.excluded} onClose={() => setEstimatesOpen(false)} /> : null}
    </>
  );
}

/** Haftalar: her biri açılır satır; ilk eksi günün haftası (yoksa bu hafta) açık gelir */
function Weeks({ plan, shared = null, className }: { plan: CashPlan; shared?: SharedWeek[] | null; className?: string }) {
  const dil = useDil();
  const m = useMetin(nakitMetin);
  const firstOpen = plan.firstNegative ? Math.max(0, plan.weeks.findIndex((w) => w.from <= plan.firstNegative!.date && plan.firstNegative!.date <= w.to)) : 0;
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set([firstOpen]));
  // Çubuklar en büyük haftalık tutara göre ölçeklenir
  const max = Math.max(1, ...plan.weeks.map((w) => Math.max(w.in, w.outKnown + w.outEstimated)));
  const toggle = (i: number) =>
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  return (
    <Card className={className}>
      <CardHeader
        icon={<ChartNoAxesColumn />}
        title={m.haftalar}
        description={m.kesinOdemelerVeTahminler(rangeText(plan.today, plan.end, dil))}
      />
      <CardContent className="px-3 sm:px-5">
        <ul className="space-y-2">
          {plan.weeks.map((w) => (
            <WeekRow
              key={w.index}
              week={w}
              today={plan.today}
              open={open.has(w.index)}
              onToggle={() => toggle(w.index)}
              max={max}
              withBalance={plan.opening !== null}
              shared={shared ? (shared.find((x) => x.index === w.index) ?? null) : undefined}
            />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/**
 * Haftanın satırı. `shared` şube kipinde verilir (undefined: firmanın planı): satır "Net akış" yazar, açılınca İşletme
 * geneli satırı (şubenin akışına girmez) en altta
 */
function WeekRow({
  week: w,
  today,
  open,
  onToggle,
  max,
  withBalance,
  shared,
}: {
  week: PlanWeek;
  today: string;
  open: boolean;
  onToggle: () => void;
  max: number;
  withBalance: boolean;
  shared?: SharedWeek | null;
}) {
  const dil = useDil();
  const m = useMetin(nakitMetin);
  const { tl } = useBicim();
  const panelId = useId();
  const out = w.outKnown + w.outEstimated;
  const end = withBalance ? w.endBalance! : w.net;
  const endText = (
    <span className="text-[13px] whitespace-nowrap text-ink-mute tabular">
      {withBalance ? m.haftaSonu : shared !== undefined ? m.netAkis : m.net} <span className={cn("text-[15px] font-semibold", end < 0 ? "text-bad" : "text-ink")}>{withBalance ? tl(end) : signed(end, dil)}</span>
    </span>
  );
  const known = w.lines.filter((l) => l.direction === "out" && !l.estimated);
  const estimated = w.lines.filter((l) => l.direction === "out" && l.estimated);
  const incoming = w.lines.filter((l) => l.direction === "in");
  return (
    <li className="rounded-card bg-surface ring-1 ring-line">
      <button type="button" aria-expanded={open} aria-controls={panelId} onClick={onToggle} className="flex min-h-11 w-full cursor-pointer flex-col gap-2 rounded-card p-3 text-left focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none sm:p-4">
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1 text-[15px] leading-5 font-semibold text-ink">
            {weekTitle(w.index, dil)} <span className="font-normal text-ink-mute">· {rangeText(w.from, w.to, dil)}</span>
          </span>
          <span className="max-sm:hidden">{endText}</span>
          <ChevronDown size={18} className={cn("shrink-0 text-ink-mute transition-transform", open && "rotate-180")} aria-hidden="true" />
        </span>
        <span className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-ink-mute tabular">
          <span>
            {m.gelen} <span className="font-semibold text-good">+{tl(w.in)}</span>
          </span>
          <span>
            {m.giden} <span className="font-semibold text-bad">−{tl(out)}</span>
          </span>
        </span>
        <span className="block space-y-1" aria-hidden="true">
          <span className="block h-1.5 overflow-hidden rounded-full bg-panel">
            <span className="block h-full rounded-full bg-good" style={{ width: `${Math.min(100, (w.in / max) * 100)}%` }} />
          </span>
          <span className="block h-1.5 overflow-hidden rounded-full bg-panel">
            <span className="block h-full rounded-full bg-bad" style={{ width: `${Math.min(100, (out / max) * 100)}%` }} />
          </span>
        </span>
        <span className="self-end sm:hidden">{endText}</span>
      </button>
      {open ? (
        <div id={panelId} className="space-y-4 border-t border-line px-3 pt-3 pb-4 sm:px-4">
          {known.length ? (
            <LineGroup title={m.odeneceklerKesin} lines={known.slice(0, MAX_KNOWN)} today={today} more={known.length - MAX_KNOWN} />
          ) : null}
          {estimated.length ? <LineGroup title={m.tahmini} lines={estimated} today={today} /> : null}
          {incoming.length ? <LineGroup title={m.gelecek} lines={incoming} today={today} /> : null}
          {!w.lines.length ? <p className="text-sm text-ink-mute">{m.buHaftaOdemeYa}</p> : null}
          {shared && shared.amount >= 0.5 ? (
            <div className="rounded-card bg-panel/60 px-3 py-2.5">
              <p className="flex items-baseline justify-between gap-3 text-sm">
                <span className="font-medium text-ink">{m.isletmeGeneli}</span>
                <span className="font-semibold text-ink-soft tabular">−{tl(shared.amount)}</span>
              </p>
              <p className="mt-0.5 text-xs text-ink-mute">
                {m.subeninAkisinaGirmez(shared.top.map((l) => `${l.title} ${tl(l.amount)}`).join(" · "), shared.count > shared.top.length ? m.kalemDaha(shared.count - shared.top.length) : "")}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function LineGroup({ title, lines, today, more = 0 }: { title: string; lines: PlanLine[]; today: string; more?: number }) {
  const m = useMetin(nakitMetin);
  return (
    <section aria-label={title}>
      <h3 className="mb-1 text-[13px] font-semibold text-ink">{title}</h3>
      <ul className="divide-y divide-line">
        {lines.map((l) => (
          <PlanLineRow key={l.key} line={l} today={today} />
        ))}
      </ul>
      {more > 0 ? (
        <Link href="/panel/hatirlaticilar" className="mt-1 inline-flex min-h-8 items-center text-[13px] text-ink-mute underline-offset-2 hover:underline pointer-coarse:min-h-11">
          {m.veOdemeDaha(more)}
        </Link>
      ) : null}
    </section>
  );
}

function PlanLineRow({ line: l, today }: { line: PlanLine; today: string }) {
  const m = useMetin(nakitMetin);
  const { money, tl } = useBicim();
  const tileDate = l.due ?? l.date;
  const shownDetail = l.detail && !l.estimated ? l.detail : null;
  const tipDetail = l.detail && l.estimated ? l.detail : null;
  const title = l.href ? (
    <Link href={l.href} className="rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent/50">
      {l.title}
    </Link>
  ) : (
    l.title
  );
  return (
    <li className="flex items-start gap-3 py-2.5">
      {tileDate ? (
        <DateTile date={tileDate} daysLeft={daysBetween(today, tileDate)} size="sm" muted={l.estimated && !l.overdue} />
      ) : (
        <span className="flex h-12 w-10 shrink-0 items-center justify-center rounded-[10px] bg-panel text-ink-mute" aria-hidden="true">
          {l.direction === "in" ? <ArrowDownLeft size={16} /> : <Layers size={16} />}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-sm leading-5 font-medium break-words text-ink">
            {title}
            {tipDetail ? <InfoTip text={tipDetail} /> : null}
          </p>
          <span className={cn("shrink-0 text-sm leading-5 font-semibold whitespace-nowrap tabular", l.direction === "in" ? "text-good" : "text-ink")}>
            {l.direction === "in" ? "+" : ""}
            {l.estimated ? tl(l.amount) : money(l.amount)}
          </span>
        </div>
        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs leading-[18px] text-ink-mute">
          {l.overdue ? (
            <Badge tone="red" dot>
              {m.gecikmis}
            </Badge>
          ) : null}
          {l.estimated ? <Badge tone="gray">{m.tahmini2}</Badge> : null}
          {shownDetail ? <span className="wrap-anywhere">{shownDetail}</span> : null}
          {!l.date && spreadNote(m)[l.kind] ? <span>{spreadNote(m)[l.kind]}</span> : null}
        </p>
      </div>
    </li>
  );
}
