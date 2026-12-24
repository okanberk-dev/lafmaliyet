import { ListChecks } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { absentReason, checklistBoundaries, checklistDay, checklistKey, listTitle } from "@/lib/checklists";
import { addDays, clockSuffixTR } from "@/lib/reminders";
import { adminActor } from "@/lib/roles";
import { requireCan } from "@/server/auth/dal";
import { selectedBranchRow } from "@/server/branch-scope";
import { loadChecklistDay, loadChecklistTemplates } from "@/server/data/checklists";
import { istekDili, sayfaBasligi } from "@/server/dil";

import { nextRefreshAt } from "../bugun/logic";
import { TodayRefresh } from "../bugun/today-refresh";
import { kontrolMetin } from "./kontrol-metin";
import { ListCard } from "./list-card";
import { todayState } from "./status";
import { KontrolTabs } from "./tabs";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => kontrolMetin(dil).kontrolListeleri);

/**
 * Kontrol listeleri: bugünün (iş günü, 05:00'te döner) açılış / kapanış listeleri, açılış saatine göre (docs/KONTROL-LISTELERI.md).
 * İki rol de açar; personel yalnız "Personel doldurabilir" listeleri görür. Yöneticiye sekmeler (Geçmiş, Listeler) ve
 * bugün olmayan listeler satırı. Liste saatlerinde ve sekmeye geri dönülünce ekran kendiliğinden yenilenir.
 */
export default function ChecklistsPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={4} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  const isTuru = (await selectedBranchRow())?.businessType;
  const m = kontrolMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path="/panel/kontrol" role="staff" title={m.kontrolListeleri} description={m.acilisVeKapanistaMaddeleri} dil={dil} isTuru={isTuru} />
          <PageSkeleton rows={4} />
        </>
      }
    >
      <ChecklistsContent />
    </Suspense>
  );
}

async function ChecklistsContent() {
  const dil = await istekDili();
  const isTuru = (await selectedBranchRow())?.businessType;
  const m = kontrolMetin(dil);
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // yönetici-kapsamı: sube listeler kapsamla okundu
  const admin = user.role === "admin";
  const now = new Date();
  const day = checklistDay(now);
  const [lists, templates] = await Promise.all([loadChecklistDay(day, user.role, now, dil), admin ? loadChecklistTemplates({ scoped: true }) : Promise.resolve([])]);
  // Bugün liste yoksa yarının ilk listesi (rolün gördükleri; saat şablondan): boş durum ne zaman başlayacağını söyler
  const tomorrow = lists.length ? null : ((await loadChecklistDay(addDays(day, 1), user.role, now, dil))[0] ?? null);
  const states = lists.map((l) => todayState(l, now));
  // Sıradaki: önce geciken, yoksa açık olan ilk liste
  const nextIndex = states.indexOf("overdue") >= 0 ? states.indexOf("overdue") : states.indexOf("open");
  const shown = new Set(lists.map((l) => l.templateId));
  const absent = templates.flatMap((t) => {
    const why = shown.has(t.id) ? null : absentReason(t, day, dil);
    return why ? [`${t.name} (${why})`] : [];
  });
  return (
    <>
      <PageHeader path="/panel/kontrol" role={user.role} title={m.kontrolListeleri} description={m.acilisVeKapanistaMaddeleri} tabs={<KontrolTabs current="/panel/kontrol" role={user.role} />} dil={dil} isTuru={isTuru} />
      <TodayRefresh at={nextRefreshAt(now, checklistBoundaries({ day, lists }))} renderedAt={now.toISOString()} />
      {lists.length ? (
        <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
          {lists.map((l, i) => (
            <ListCard key={checklistKey(l)} list={l} state={states[i]} next={i === nextIndex} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<ListChecks />}
          title={m.bugunAcikListeYok}
          description={
            tomorrow
              ? m.yarinBaslar(listTitle(tomorrow.name, dil), dil === "en" ? tomorrow.opensAt : clockSuffixTR(tomorrow.opensAt))
              : admin
                ? m.listeleriDuzenleEkranindanAcilis
                : m.yoneticiBirListeAcinca
          }
          action={
            admin ? (
              <ButtonLink href="/panel/kontrol/duzenle" variant="primary">
                {m.listeleriDuzenle}
              </ButtonLink>
            ) : undefined
          }
        />
      )}
      {admin && absent.length ? <p className="mt-4 text-[13px] text-ink-mute">{m.bugunOlmayanListeler(absent.join(" · "))}</p> : null}
    </>
  );
}
