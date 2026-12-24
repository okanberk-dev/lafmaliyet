import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { kontrolMetin } from "@/app/panel/kontrol/kontrol-metin";
import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { BRANCH_PARAM } from "@/lib/branches";
import { ANSWER_GRACE_MIN, branchLockAllows, checklistDay, checklistHref, clockInstant, listTitle, nowBusinessMinute, ortakListeSubeleri, RUN_BRANCH_QUESTION, sharedListName } from "@/lib/checklists";
import { cozHata } from "@/lib/dil/hata";
import { addDays, longDateTR } from "@/lib/reminders";
import { adminActor } from "@/lib/roles";
import { kapsamliMi, kontrolKaydiAcik } from "@/lib/yonetici-kapsami";
import { requireCan } from "@/server/auth/dal";
import { gorunurSubeler, selectedBranchRow } from "@/server/branch-scope";
import { checklistRunBranch, loadRunView } from "@/server/data/checklists";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { photoStorage } from "@/server/storage/photos";

import { TodayRefresh } from "../../bugun/today-refresh";
import { RunForm } from "./run-form";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => kontrolMetin(dil).kontrolListesi);

/**
 * Bir listeyi doldurma (telefonda): bugünün (iş günü) kaydı, maddeler bölüm bölüm; her yanıt dokunulduğu an kaydedilir
 * (docs/KONTROL-LISTELERI.md). İki rol de açar; personel yalnız "Personel doldurabilir" listeyi, şubesine kilitliyse
 * yalnız kendi şubesinin ve bütün şubelerin listesini (adresle başka şubenin listesi açılmaz). Gece 05:00–05:30
 * arasında dünün yarım kalan kaydı açılır: başlamış liste o yarım saatte bitirilebilir. Bütün şubelerin listesi şubenin
 * kendi kaydıdır (şube ayrımı): seçili fiziksel şube, kilitli personelin şubesi ya da Bugün'ün şube satırının `?sube=`'si;
 * "Tümü"de birden çok şube açıkken önce "Hangi şubenin listesi?" sorulur. Kilitsiz personel (şubesiz ya da kafe şubesi
 * pasif) mağaza ve yurt dışı şubesinin listesini açmaz, şube sorusunda o şubelerin düğmesi yok (KP-56 kural b).
 */
export default function ChecklistRunPage(props: PageProps<"/panel/kontrol/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <DilKoku>
        <DilliSayfa {...props} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa({ params, searchParams }: PageProps<"/panel/kontrol/[id]">) {
  const dil = await istekDili();
  const isTuru = (await selectedBranchRow())?.businessType;
  const m = kontrolMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path="/panel/kontrol" role="staff" title={m.kontrolListesi} description={m.yukleniyor} dil={dil} isTuru={isTuru} />
          <PageSkeleton rows={6} />
        </>
      }
    >
      <RunContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

// Anahtar: deponun ret nedeni (loadRunView), ekranda yazılmaz
const ADMIN_HINT = (m: typeof kontrolMetin.tr): Record<string, string> => ({
  // dil-sabit: ret nedeninin anahtarı
  "Bu liste kapalı.": m.listeyiListeleriDuzenleEkranindan,
  // dil-sabit: ret nedeninin anahtarı
  "Bu listede madde yok.": m.maddeleriListeleriDuzenleEkranindan,
});

async function RunContent({ params, searchParams }: { params: PageProps<"/panel/kontrol/[id]">["params"]; searchParams: PageProps<"/panel/kontrol/[id]">["searchParams"] }) {
  const dil = await istekDili();
  const isTuru = (await selectedBranchRow())?.businessType;
  const m = kontrolMetin(dil);
  const user = adminActor(await requireCan("kayit.yaz", "sube"));
  // yönetici-kapsamı: sube listenin ve kaydın şubesi aşağıda (kontrolKaydiAcik)
  const admin = user.role === "admin";
  const { id } = await params;
  const tid = Number(id);
  if (!/^\d{1,9}$/.test(id) || tid <= 0) notFound();
  const sube = (await searchParams)[BRANCH_PARAM];
  const now = new Date();
  const today = checklistDay(now);
  // Bütün şubelerin listesinde kaydın şubesi (şubeli listede yok sayılır; kayıt listenin şubesinde) ve kişinin görebildiği
  // şubeler (kilidi; kilitsiz personelde mağaza ve yurt dışı şubesi çıkmış kütük)
  const [runBranch, gorunur] = await Promise.all([checklistRunBranch(typeof sube === "string" ? sube : null), gorunurSubeler()]);
  const lock = admin ? null : gorunur.kilit;
  const first = await loadRunView(tid, today, now, runBranch);
  let view = first;
  if (!view) notFound();
  if (!admin && !view.template.staffAllowed) redirect("/panel/kontrol");
  // Şubesine kilitli personel başka şubenin, kilitsiz personel mağaza ve yurt dışı şubesinin listesini açmaz
  // (docs/KONTROL-LISTELERI.md › Şubeler; yazım da reddeder)
  if (!admin && !branchLockAllows(view.template.branchId, lock, gorunur.gizli)) redirect("/panel/kontrol");
  // Şubelerle sınırlı yönetici: başka şubenin listesi (ya da ortak listenin başka şubedeki kaydı) yok sayılır
  if (kapsamliMi(user) && !kontrolKaydiAcik(user, view.template.branchId, view.branchId ?? view.template.branchId ?? user.subeKapsami![0] ?? null)) notFound();
  const physical = ortakListeSubeleri(gorunur.subeler);
  // yönetici-kapsamı: genel ortak liste okunur; kaydı kişinin şubesinde
  const shared = view.template.branchId === null;
  // Bütün şubelerin listesi kafelerindir: görebildiği kafe olmayan kişiye (mağazanın hesabı) liste yok
  if (shared && !physical.length) redirect("/panel/kontrol");
  // "Tümü"de birden çok kafe açıkken bütün şubelerin listesi: önce şube (kayıt şube başına; sessizce Tuzla'ya inmez)
  // yönetici-kapsamı: sube şube sorusu kişinin görebildiği şubelerle
  if (view.branchId === null) {
    return (
      <>
        <PageHeader path="/panel/kontrol" role={user.role} title={listTitle(view.name, dil)} description={cozHata(RUN_BRANCH_QUESTION, dil)} dil={dil} isTuru={isTuru} />
        <EmptyState
          title={cozHata(RUN_BRANCH_QUESTION, dil)}
          description={m.buListeButunSubelerin}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {physical.map((b) => (
                <ButtonLink key={b.id} href={checklistHref({ templateId: tid, branchId: b.id, shared: true })} variant="secondary">
                  {b.name}
                </ButtonLink>
              ))}
            </div>
          }
        />
      </>
    );
  }
  const chosen = view.branchId;
  // 05:00–05:30: dünün başlamış ama bitmemiş kaydı hâlâ bitirilebilir (lib/checklists.ts canAnswerDay)
  if (nowBusinessMinute(now) < ANSWER_GRACE_MIN && !view.run) {
    const yesterday = await loadRunView(tid, addDays(today, -1), now, chosen);
    if (yesterday?.run && !yesterday.summary.complete && yesterday.summary.lastAt) view = yesterday;
  }
  const grace = view.day !== today;
  // Bütün şubelerin listesi birden çok şube açıkken şubenin adıyla ("Marina · Açılış listesi")
  const branchName = shared && physical.length > 1 ? (physical.find((b) => b.id === chosen)?.name ?? chosen) : null;
  const title = listTitle(sharedListName(view.name, branchName), dil);
  const header = <PageHeader path="/panel/kontrol" role={user.role} title={title} description={`${longDateTR(view.day, dil)} · ${view.opensAt} – ${view.dueAt}`} dil={dil} isTuru={isTuru} />;
  const back = (
    <ButtonLink href="/panel/kontrol" variant="ghost" size="sm">
      <ArrowLeft size={14} aria-hidden="true" /> {m.kontrolListeleri}
    </ButtonLink>
  );

  if (view.refusal) {
    const hint =
      // dil-sabit: deponun ret nedeni ve anahtarı, ekranda cozHata ile yazılır
      view.refusal === "Bu liste bugün yok."
        ? // dil-sabit: absentReason anahtarı
          view.absent === "yarından"
          ? m.listeBugununSaatAraligi
          : admin
            ? m.gunleriListeleriDuzenleEkranindan
            : undefined
        : admin
          ? ADMIN_HINT(m)[view.refusal]
          : undefined;
    return (
      <>
        {header}
        <EmptyState title={cozHata(view.refusal, dil)} description={hint} action={back} />
      </>
    );
  }

  return (
    <>
      {header}
      {/* Gece 05:30'da (yeni gün, dünün yarım listesinin süresi biter), sekmeye uzun aradan sonra ve geri tuşuyla dönülünce yenilenir */}
      <TodayRefresh at={clockInstant(addDays(view.day, 1), "05:30").getTime()} renderedAt={now.toISOString()} />
      {view.template.description ? <p className="-mt-3 mb-5 max-w-3xl text-sm leading-6 text-ink-mute">{view.template.description}</p> : null}
      {grace ? (
        <Notice tone="warn" className="mb-4" title={m.dununListesi0530} text={m.yeniGun0500} />
      ) : null}
      <RunForm
        key={`${tid}:${view.day}:${chosen}`}
        templateId={tid}
        branch={shared ? chosen : null}
        day={view.day}
        title={title}
        items={view.items}
        answers={view.answers}
        completedAt={view.run?.completedAt ?? null}
        renderedAt={now.toISOString()}
        photos={photoStorage().available}
        me={user.name}
      />
    </>
  );
}
