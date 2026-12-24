import { ArrowLeft, ChevronLeft, ChevronRight, History } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { kontrolMetin } from "@/app/panel/kontrol/kontrol-metin";
import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { Badge, type Tone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardFooter, CardHeader } from "@/components/ui/card";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { ALL_BRANCHES } from "@/lib/branches";
import { checklistDay, checklistHref, checklistKey, historyRange, isStarted, lateFinish, listState, nowBusinessMinute, STAFF_HISTORY_DAYS, timeTR, type ChecklistLite, type HistoryRange } from "@/lib/checklists";
import { monthTitle, prevMonth } from "@/lib/closed-period";
import type { Dil } from "@/lib/dil";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { keepUntil } from "@/lib/photo-rules";
import { longDateTR } from "@/lib/reminders";
import { adminActor } from "@/lib/roles";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope, selectedBranchRow } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { firstChecklistDay, loadChecklistHistory, type HistoryList } from "@/server/data/checklists";
import { istekDili, sayfaBasligi } from "@/server/dil";

import { RunView } from "../run-view";
import { KontrolTabs } from "../tabs";
import { MonthPdfLink } from "./month-pdf";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => kontrolMetin(dil).kontrolGecmisi);

/**
 * Kontrol geçmişi: günlerin listeleri ya da bir günün ayrıntısı (?gun=YYYY-MM-DD). Yönetici ilk kayda kadar geriye 14
 * günlük sayfalarla gider; personel (dalga 10 §2.5) yalnız doldurabildiği listelerin son 7 gününü görür, salt okunur,
 * "Erken dolduruldu" rozeti olmadan. Pencere sunucuda (historyRange); fotoğraf yolu aynı sınırı uygular.
 */
export default function ChecklistHistoryPage(props: PageProps<"/panel/kontrol/gecmis">) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <DilKoku>
        <DilliSayfa {...props} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa({ searchParams }: PageProps<"/panel/kontrol/gecmis">) {
  const dil = await istekDili();
  const isTuru = (await selectedBranchRow())?.businessType;
  const soz = kontrolMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path="/panel/kontrol/gecmis" role="staff" title={soz.gecmis} dil={dil} isTuru={isTuru} />
          <PageSkeleton rows={6} />
        </>
      }
    >
      <HistoryContent searchParams={searchParams} />
    </Suspense>
  );
}

const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function HistoryContent({ searchParams }: { searchParams: PageProps<"/panel/kontrol/gecmis">["searchParams"] }) {
  const dil = await istekDili();
  const isTuru = (await selectedBranchRow())?.businessType;
  const soz = kontrolMetin(dil);
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // yönetici-kapsamı: sube görünüm düzeyi; geçmiş kapsamla okundu
  const admin = user.role === "admin";
  const sp = await searchParams;
  const now = new Date();
  const today = checklistDay(now);
  const first = await firstChecklistDay();
  // Aylık PDF (yalnız yönetici): ilk kaydın ayından bu aya, en yeni önce; şube panelde seçili olandan başlar
  const pdf = admin && first ? await monthPdfProps(first, today, dil) : null;
  const header = (
    <PageHeader
      path="/panel/kontrol/gecmis"
      role={user.role}
      title={soz.gecmis}
      description={admin ? soz.kimHangiListeyiNe : soz.sonGunHangiListeyi(STAFF_HISTORY_DAYS)}
      tabs={<KontrolTabs current="/panel/kontrol/gecmis" role={user.role} />}
      actions={pdf ? <MonthPdfLink {...pdf} /> : undefined}
      dil={dil}
      isTuru={isTuru}
    />
  );
  if (!first) {
    return (
      <>
        {header}
        <EmptyState icon={<History />} title={soz.henuzKayitYok} description={soz.listelerDoldurulmayaBaslanincaGunler} />
      </>
    );
  }
  const range = historyRange({ role: user.role, today, first, gun: pick(sp.gun), bitis: pick(sp.bitis) });
  if (range.kind === "day") {
    return (
      <>
        {header}
        <DayDetail range={range} today={today} now={now} role={user.role} />
      </>
    );
  }
  const days = range.to < range.from ? [] : await loadChecklistHistory(range.from, range.to, user.role, now, dil);
  return (
    <>
      {header}
      <Card>
        <CardHeader icon={<History />} title={soz.gunler} description={soz.birGuneDokununListeler} />
        {days.length ? (
          <ul className="divide-y divide-line border-t border-line">
            {days.map((d) => (
              <DayRow key={d.day} day={d.day} lists={d.lists} today={today} now={now} />
            ))}
          </ul>
        ) : (
          <p className="border-t border-line px-5 py-4 text-sm text-ink-mute">{soz.buAraliktaKayitYok}</p>
        )}
        {range.older ? (
          <CardFooter>
            <ButtonLink href={`/panel/kontrol/gecmis?bitis=${range.older}`} variant="ghost" size="sm">
              <ChevronLeft size={14} aria-hidden="true" /> {soz.dahaEskiGunler}
            </ButtonLink>
          </CardFooter>
        ) : null}
      </Card>
    </>
  );
}

/** Aylık PDF'in seçenekleri: ilk kaydın ayından bu aya (en çok 24 ay), şubeler ("Bütün şubeler" dahil) ve seçili şube */
async function monthPdfProps(first: string, today: string, dil: Dil = "tr") {
  const soz = kontrolMetin(dil);
  const [branches, scope] = await Promise.all([listBranches(), currentBranchScope()]);
  const months: { month: string; title: string }[] = [];
  for (let m = today.slice(0, 7); m >= first.slice(0, 7) && months.length < 24; m = prevMonth(m)) months.push({ month: m, title: monthTitle(m, dil) });
  const physical = branches.filter((b) => b.active && b.kind === "fiziksel").map((b) => ({ id: b.id, name: b.name }));
  const options = [...physical, { id: ALL_BRANCHES, name: soz.butunSubeler }];
  return { months, branches: options, branch: options.some((o) => o.id === scope) ? scope : ALL_BRANCHES };
}

/** Gün satırındaki bir listenin çipi: "Açılış 09:42", "Kapanış geç 03:10", "Kapanış 3 eksik", "Açılış yapılmadı" … */
function chip(l: ChecklistLite, day: string, today: string, now: Date, dil: Dil = "tr"): { tone: Tone; text: string } {
  const soz = kontrolMetin(dil);
  const { num } = ortakBicim(dil);
  const run = l.run;
  if (run?.complete) {
    const at = run.completedAt ? timeTR(run.completedAt) : "";
    return lateFinish({ date: day, dueAt: l.dueAt, completedAt: run.completedAt }) ? { tone: "amber", text: soz.gec(l.name, at) } : { tone: "green", text: `${l.name} ${at}` };
  }
  if (day === today) {
    const state = listState(l, nowBusinessMinute(now), false);
    if (state === "overdue") return { tone: "amber", text: soz.gecikti2(l.name) };
    if (isStarted(l) && run) return { tone: "blue", text: `${l.name} ${num(run.done)} / ${num(run.required)}` };
    return { tone: "gray", text: soz.bekliyor2(l.name) };
  }
  if (isStarted(l) && run) return { tone: "amber", text: soz.eksik3(l.name, num(run.required - run.done)) };
  return { tone: "red", text: soz.yapilmadi2(l.name) };
}

async function DayRow({ day, lists, today, now }: { day: string; lists: HistoryList[]; today: string; now: Date }) {
  const dil = await istekDili();
  const soz = kontrolMetin(dil);
  const { num } = ortakBicim(dil);
  const issues = lists.flatMap((l) => l.lite.run?.issues ?? []);
  const ranges = issues.filter((x) => x.kind === "range").length;
  const others = issues.length - ranges;
  return (
    <li>
      <Link
        href={`/panel/kontrol/gecmis?gun=${day}`}
        className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3 outline-none hover:bg-surface/60 focus-visible:bg-surface/60 focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-inset max-sm:py-3.5"
      >
        <span className="w-36 shrink-0 text-sm font-medium text-ink">{longDateTR(day, dil)}</span>
        {/* Telefonda çipler kendi satırına iner: tarih ve sorun rozetleri üstte, çipler altta (üst üste binmez) */}
        <span className="flex min-w-0 flex-1 flex-wrap gap-1.5 max-sm:order-last max-sm:basis-full">
          {lists.length ? (
            lists.map((l) => {
              const c = chip(l.lite, day, today, now, dil);
              return (
                <Badge key={checklistKey(l.lite)} tone={c.tone} dot>
                  {c.text}
                </Badge>
              );
            })
          ) : (
            <span className="text-[13px] text-ink-mute">{soz.listeYok}</span>
          )}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {ranges ? <Badge tone="red">{soz.aralikDisi3(num(ranges))}</Badge> : null}
          {others ? <Badge tone="amber">{soz.sorun3(num(others))}</Badge> : null}
          <ChevronRight size={16} className="text-ink-quiet" aria-hidden="true" />
        </span>
      </Link>
    </li>
  );
}

async function DayDetail({ range, today, now, role }: { range: Extract<HistoryRange, { kind: "day" }>; today: string; now: Date; role: "admin" | "staff" }) {
  const dil = await istekDili();
  const soz = kontrolMetin(dil);
  const day = range.day;
  // yönetici-kapsamı: sube görünüm düzeyi; geçmiş kapsamla okundu
  const admin = role === "admin";
  const [entry] = await loadChecklistHistory(day, day, role, now, dil);
  const lists = entry?.lists ?? [];
  const nowBm = nowBusinessMinute(now);
  // Fotoğraflar günün 60. gününde silinir (src/lib/photo-rules.ts keepUntil)
  const photosExpired = now.getTime() >= keepUntil("kontrol", day).getTime();
  // Bugün: başlamış ya da aralığı açılmış liste hâlâ doldurulur (geçmiş gün doldurulamaz)
  const openHref = (l: HistoryList) => {
    if (day !== today || !l.template.active) return null;
    const state = listState(l.lite, nowBm, false);
    return isStarted(l.lite) || state === "open" || state === "overdue" ? checklistHref(l.lite) : null;
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={soz.gun}>
        <ButtonLink href="/panel/kontrol/gecmis" variant="ghost" size="sm">
          <ArrowLeft size={14} aria-hidden="true" /> {soz.gunler}
        </ButtonLink>
        <Badge tone="blue">{longDateTR(day, dil)}</Badge>
        <span className="ml-auto flex gap-2">
          {range.prev ? (
            <ButtonLink href={`/panel/kontrol/gecmis?gun=${range.prev}`} variant="secondary" size="sm">
              <ChevronLeft size={14} aria-hidden="true" /> {soz.oncekiGun}
            </ButtonLink>
          ) : null}
          {range.next ? (
            <ButtonLink href={`/panel/kontrol/gecmis?gun=${range.next}`} variant="secondary" size="sm">
              {soz.sonrakiGun} <ChevronRight size={14} aria-hidden="true" />
            </ButtonLink>
          ) : null}
        </span>
      </div>
      {lists.length ? (
        lists.map((l) => (
          <RunView
            key={checklistKey(l.lite)}
            name={l.lite.name}
            day={day}
            today={day === today}
            opensAt={l.lite.opensAt}
            dueAt={l.lite.dueAt}
            run={l.run !== null}
            completedAt={l.run?.completedAt ?? null}
            items={l.items}
            answers={l.answers}
            photosExpired={photosExpired}
            audit={admin}
            openHref={openHref(l)}
          />
        ))
      ) : (
        <EmptyState icon={<History />} title={soz.buGunListeYok} description={soz.oGunBeklenenBir} />
      )}
    </div>
  );
}
