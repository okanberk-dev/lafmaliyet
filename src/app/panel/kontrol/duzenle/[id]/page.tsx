import { ArrowLeft, ListChecks } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { kontrolMetin } from "@/app/panel/kontrol/kontrol-metin";
import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { SayfaIsYeri } from "@/components/panel/sayfa-is-yeri";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { silinenAdi } from "@/lib/branches";
import { listTitle, ortakListeSubesi, weekdaysText } from "@/lib/checklists";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { KAPSAM_METINLERI, kapsamliMi, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requireAdmin } from "@/server/auth/dal";
import { selectedBranchRow } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadChecklistTemplate } from "@/server/data/checklists";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { photoStorage } from "@/server/storage/photos";

import { TemplateEditor } from "./template-editor";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => kontrolMetin(dil).listeyiDuzenle);

/** Bir listenin sayfası (yalnız yönetici): adı, saatleri, günleri; maddeleri (ekle, düzenle, taşı, kaldır, geri ekle) */
export default function ChecklistTemplatePage(props: PageProps<"/panel/kontrol/duzenle/[id]">) {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <DilKoku>
        <DilliSayfa {...props} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa({ params }: PageProps<"/panel/kontrol/duzenle/[id]">) {
  const dil = await istekDili();
  const isTuru = (await selectedBranchRow())?.businessType;
  const m = kontrolMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path="/panel/kontrol/duzenle" title={m.liste2} description={m.yukleniyor} dil={dil} isTuru={isTuru} />
          <PageSkeleton rows={6} />
        </>
      }
    >
      <EditorContent params={params} />
    </Suspense>
  );
}

async function EditorContent({ params }: { params: PageProps<"/panel/kontrol/duzenle/[id]">["params"] }) {
  const dil = await istekDili();
  const isTuru = (await selectedBranchRow())?.businessType;
  const m = kontrolMetin(dil);
  const me = await requireAdmin("sube");
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id) || Number(id) <= 0) notFound();
  const [t, all] = await Promise.all([loadChecklistTemplate(Number(id)), listBranches()]);
  if (!t) notFound();
  // Şubelerle sınırlı yönetici: başka şubenin listesi yok sayılır; ortak liste salt okunur (bütün şubelere uygulanır)
  if (t.branchId !== null && !yoneticiSubeyiGorur(me, t.branchId)) notFound();
  // yönetici-kapsamı: genel ortak liste salt okunur
  const salt = kapsamliMi(me) && t.branchId === null;
  // Ortak liste kafelerindir: kafesi olmayan sınırlı yöneticide yok
  if (salt && !all.some(ortakListeSubesi)) notFound();
  // Etkin fiziksel şubeler; listenin şubesi pasife alındıysa o da seçenekte kalır
  const branches = all.filter((b) => b.kind === "fiziksel" && (b.active || b.id === t.branchId)).map((b) => ({ id: b.id, name: silinenAdi(b, dil) }));
  const branchName = t.branchId ? all.find((b) => b.id === t.branchId)?.name : null;
  const photos = photoStorage().available;
  return (
    <>
      <PageHeader
        path="/panel/kontrol/duzenle"
        title={listTitle(t.name, dil)}
        description={`${branchName ? `${branchName} · ` : ""}${weekdaysText(t.weekdays, dil)} · ${t.opensAt} – ${t.dueAt}${t.active ? "" : m.pasif2}`}
        actions={
          <ButtonLink href="/panel/kontrol/duzenle" variant="ghost" size="sm">
            <ArrowLeft size={14} aria-hidden="true" /> {m.listeler}
          </ButtonLink>
        }
        dil={dil}
        isTuru={isTuru}
      />
      {!photos ? (
        <Notice
          tone="neutral"
          className="mb-4"
          title={m.fotografDeposuKurulmadiFotografli}
        >
          {m.depoBaglananaKadarFotografIsteyen}
        </Notice>
      ) : null}
      {salt ? (
        <OrtakListe template={t} />
      ) : (
        // Örnekler listenin kendi şubesinin sözüyle, ortak listede seçili kapsamınkiyle (docs/DIL.md › Mağazanın sözü)
        <SayfaIsYeri kapsam={t.branchId ?? undefined}>
          <TemplateEditor key={t.id} template={t} branches={branches} ortakYok={kapsamliMi(me)} magazaVar={all.some((b) => b.active && !ortakListeSubesi(b))} />
        </SayfaIsYeri>
      )}
    </>
  );
}

/** Ortak listenin salt okunur görünümü (şubelerle sınırlı yönetici; docs/ROLLER.md): maddeler ve neden değiştirilemediği */
async function OrtakListe({ template: t }: { template: NonNullable<Awaited<ReturnType<typeof loadChecklistTemplate>>> }) {
  const dil = await istekDili();
  const m = kontrolMetin(dil);
  const { num } = ortakBicim(dil);
  return (
    <>
      <Notice tone="neutral" className="mb-4" title={m.butunSubelerinListesi} text={KAPSAM_METINLERI(dil).GENEL} />
      <Card>
        <CardHeader icon={<ListChecks />} title={m.maddeler} meta={<span>{m.madde4(num(t.items.length))}</span>} />
        <ul className="divide-y divide-line border-t border-line">
          {t.items.map((i) => (
            <li key={i.id} className="px-5 py-3 text-sm text-ink">
              {i.section ? <span className="text-ink-mute">{i.section} · </span> : null}
              {i.label}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
