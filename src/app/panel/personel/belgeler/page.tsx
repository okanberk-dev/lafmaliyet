import type { Metadata } from "next";
import { Suspense } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { PageSkeleton } from "@/components/ui/misc";
import { DEFAULT_BRANCH_ID } from "@/lib/branches";
import { todayTR } from "@/lib/reminders";
import { staffLeft } from "@/lib/staff-docs";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";
import { listScopeStaff, listStaffDocs } from "@/server/staff-docs";
import { photoStorage } from "@/server/storage/photos";
import { calisanYokMetni, type SubeTipi, ulkeOf } from "@/lib/sube-tipi";
import { seciliParaBirimi, seciliSubeTipi } from "@/server/ekran-tipi";

import { DocsBoard, type DocsPerson } from "./docs-board";

export const metadata: Metadata = { title: "Personel belgeleri" };

const DESCRIPTION = "Hijyen eğitimi, sağlık raporu ve SGK belgeleri; bitişe 30 gün kala hatırlatılır.";
/** Ülkesi TR olmayan şube seçiliyken (Kenya mağazası): SGK Türkiye'nin kurumudur, orada beklenmez */
const DESCRIPTION_YURT_DISI = "Hijyen eğitimi, sağlık raporu ve diğer belgeler; bitişe 30 gün kala hatırlatılır.";

/** Açıklama seçili şubenin ülkesinden ("Tümü" ve Türkiye şubesi bugünkü gibi) */
const descriptionFor = (tip?: SubeTipi | null) => (ulkeOf(tip?.country).kod === "TR" ? DESCRIPTION : DESCRIPTION_YURT_DISI);
const MORE =
  "Belgeyi türü, düzenlenme ve bitiş tarihiyle girin; PDF ya da fotoğraf eklenebilir (en çok 4 MB, yalnız yöneticiler açar). Bitişe 30 gün kala ve süresi dolunca zilde ve sabah e-postasında hatırlatılır; yenilenen belge ve ayrılan kişininki hatırlatılmaz.";

/** Başlık; `tip` seçili şubenin tipi (KP-10: yabancı şubede Maaşlar sekmesi yok), içerik yüklenince */
function Header({ tip, para }: { tip?: SubeTipi | null; para?: string | null } = {}) {
  return (
    <PageHeader
      path="/panel/personel/belgeler"
      title="Personel belgeleri"
      description={descriptionFor(tip)}
      more={MORE}
      // Ekran parasızdır (P3; src/lib/ekran-para.ts): para birimi Türk lirası olmayan şubede de açık, sekmelerden para
      // biriminde kapalı olanlar (Maaşlar, Avanslar) düşer. Sabit giderler ve Aylık harcamalar P10b'den beri o şubede açık
      tabs={<SectionTabs section="giderler" current="/panel/personel/belgeler" role="admin" tip={tip} para={para} />}
    />
  );
}

export default function StaffDocsPage() {
  return (
    <Suspense
      fallback={
        <>
          <Header />
          <PageSkeleton rows={5} />
        </>
      }
    >
      <DocsContent />
    </Suspense>
  );
}

async function DocsContent() {
  await requireAdmin("sube");
  const [tip, para] = await Promise.all([seciliSubeTipi(), seciliParaBirimi()]);
  const scope = await currentBranchScope();
  const db = getDb();
  const [people, docs, branches] = await Promise.all([listScopeStaff(db, scope), listStaffDocs(db, scope), listBranches()]);
  const today = todayTR();
  const physical = branches.filter((b) => b.active && b.kind === "fiziksel");
  const nameOf = new Map(branches.map((b) => [b.id, b.name]));
  const countryOf = new Map(branches.map((b) => [b.id, b.country]));
  const persons: DocsPerson[] = people.map((p) => ({
    id: p.id,
    name: p.name,
    left: staffLeft(p.endMonth, today, p.active),
    branchName: physical.length > 1 ? (nameOf.get(p.branchId ?? DEFAULT_BRANCH_ID) ?? null) : null,
    // Kişinin şubesinin ülkesi: TR dışında SGK işe giriş beklenmez (kayıtlı SGK belgesi görünmeye devam eder)
    country: countryOf.get(p.branchId ?? DEFAULT_BRANCH_ID) ?? null,
  }));
  return (
    <>
      <Header tip={tip} para={para} />
      <DocsBoard people={persons} docs={docs} today={today} storage={photoStorage().available} emptyText={calisanYokMetni("belge", tip)} />
    </>
  );
}
