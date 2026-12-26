import type { Metadata } from "next";
import { Suspense } from "react";

import { kontrolMetin } from "@/app/panel/kontrol/kontrol-metin";
import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { SayfaIsYeri } from "@/components/panel/sayfa-is-yeri";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { ortakListeSubesi } from "@/lib/checklists";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope, selectedBranchRow } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadChecklistTemplates } from "@/server/data/checklists";
import { photoStorage } from "@/server/storage/photos";
import { kapsamliMi } from "@/lib/yonetici-kapsami";
import { istekDili, sayfaBasligi } from "@/server/dil";

import { KontrolTabs } from "../tabs";
import { TemplatesClient } from "./templates-client";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => kontrolMetin(dil).listeleriDuzenle);

/** Listeleri düzenle (yalnız yönetici): listeler, etkin / pasif, yeni liste */
export default function ChecklistTemplatesPage() {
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
          <PageHeader path="/panel/kontrol/duzenle" title={m.listeleriDuzenle} description={m.listelerinMaddeleriVeSaatleri} dil={dil} isTuru={isTuru} />
          <PageSkeleton rows={4} />
        </>
      }
    >
      <TemplatesContent />
    </Suspense>
  );
}

async function TemplatesContent() {
  const dil = await istekDili();
  const isTuru = (await selectedBranchRow())?.businessType;
  const m = kontrolMetin(dil);
  const sinirli = kapsamliMi(await requireAdmin("sube"));
  // Şube seçiliyken o şubenin ve bütün şubelerin listeleri (şube ayrımı, 27 Kasım 2026; Kontrol listeleri gibi `scoped`):
  // önceden Marina seçiliyken Tuzla'ya özel listeler de düzenlenebilir görünüyordu. "Tümü"de hepsi
  const [templates, all, scope] = await Promise.all([loadChecklistTemplates({ scoped: true }), listBranches(), currentBranchScope()]);
  const branches = all.filter((b) => b.kind === "fiziksel" && b.active).map((b) => ({ id: b.id, name: b.name }));
  const nameOf = new Map(all.map((b) => [b.id, b.name]));
  const storage = photoStorage();
  return (
    <>
      <PageHeader path="/panel/kontrol/duzenle" title={m.listeleriDuzenle} description={m.listelerinMaddeleriVeSaatleri} tabs={<KontrolTabs current="/panel/kontrol/duzenle" role="admin" />} dil={dil} isTuru={isTuru} />
      {!storage.available ? (
        <Notice
          tone="neutral"
          className="mb-4"
          title={m.fotografDeposuKurulmadiFotografli}
        >
          {m.depoBaglananaKadarFotograf}
        </Notice>
      ) : null}
      <SayfaIsYeri>
        <TemplatesClient
          templates={templates.map((t) => ({
            id: t.id,
            name: t.name,
            // Ortak liste bütün şubelere uygulanır: şubelerle sınırlı yönetici okur, değiştirmez
            // yönetici-kapsamı: genel ortak liste salt okunur
            ...(sinirli && t.branchId === null ? { salt: true } : {}),
            branchName: t.branchId ? (nameOf.get(t.branchId) ?? t.branchId) : null,
            opensAt: t.opensAt,
            dueAt: t.dueAt,
            weekdays: t.weekdays,
            staffAllowed: t.staffAllowed,
            active: t.active,
            items: t.items.length,
            photos: t.items.filter((i) => i.type === "photo").length,
            numbers: t.items.filter((i) => i.type === "number").length,
          }))}
          branches={branches}
          // Yeni liste seçili şubeyle başlar (şube kapsamı C P2-12); "Tümü"de bütün şubeler
          defaultBranchId={branches.some((b) => b.id === scope) ? scope : sinirli && branches.length === 1 ? branches[0].id : ""}
          ortakYok={sinirli}
          magazaVar={all.some((b) => b.active && !ortakListeSubesi(b))}
        />
      </SayfaIsYeri>
    </>
  );
}
