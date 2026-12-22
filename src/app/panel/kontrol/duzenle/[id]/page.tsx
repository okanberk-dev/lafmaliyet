import { ArrowLeft, ListChecks } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { silinenAdi } from "@/lib/branches";
import { listTitle, ortakListeSubesi, weekdaysText } from "@/lib/checklists";
import { num } from "@/lib/format";
import { KAPSAM_METINLERI, kapsamliMi, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { loadChecklistTemplate } from "@/server/data/checklists";
import { photoStorage } from "@/server/storage/photos";

import { TemplateEditor } from "./template-editor";

export const metadata: Metadata = { title: "Listeyi düzenle" };

/** Bir listenin sayfası (yalnız yönetici): adı, saatleri, günleri; maddeleri (ekle, düzenle, taşı, kaldır, geri ekle) */
export default function ChecklistTemplatePage({ params }: PageProps<"/panel/kontrol/duzenle/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path="/panel/kontrol/duzenle" title="Liste" description="Yükleniyor…" />
          <PageSkeleton rows={6} />
        </>
      }
    >
      <EditorContent params={params} />
    </Suspense>
  );
}

async function EditorContent({ params }: { params: PageProps<"/panel/kontrol/duzenle/[id]">["params"] }) {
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
  const branches = all.filter((b) => b.kind === "fiziksel" && (b.active || b.id === t.branchId)).map((b) => ({ id: b.id, name: silinenAdi(b) }));
  const branchName = t.branchId ? all.find((b) => b.id === t.branchId)?.name : null;
  const photos = photoStorage().available;
  return (
    <>
      <PageHeader
        path="/panel/kontrol/duzenle"
        title={listTitle(t.name)}
        description={`${branchName ? `${branchName} · ` : ""}${weekdaysText(t.weekdays)} · ${t.opensAt} – ${t.dueAt}${t.active ? "" : " · pasif"}`}
        actions={
          <ButtonLink href="/panel/kontrol/duzenle" variant="ghost" size="sm">
            <ArrowLeft size={14} aria-hidden="true" /> Listeler
          </ButtonLink>
        }
      />
      {!photos ? (
        <Notice
          tone="neutral"
          className="mb-4"
          title="Fotoğraf deposu kurulmadı: fotoğraflı maddeler görünmez"
        >
          Depo bağlanana kadar fotoğraf isteyen maddeler listede görünmez.
        </Notice>
      ) : null}
      {salt ? (
        <OrtakListe template={t} />
      ) : (
        <TemplateEditor key={t.id} template={t} branches={branches} ortakYok={kapsamliMi(me)} magazaVar={all.some((b) => b.active && !ortakListeSubesi(b))} />
      )}
    </>
  );
}

/** Ortak listenin salt okunur görünümü (şubelerle sınırlı yönetici; docs/ROLLER.md): maddeler ve neden değiştirilemediği */
function OrtakListe({ template: t }: { template: NonNullable<Awaited<ReturnType<typeof loadChecklistTemplate>>> }) {
  return (
    <>
      <Notice tone="neutral" className="mb-4" title="Bütün şubelerin listesi" text={KAPSAM_METINLERI.tr.GENEL} />
      <Card>
        <CardHeader icon={<ListChecks />} title="Maddeler" meta={<span>{num(t.items.length)} madde</span>} />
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
