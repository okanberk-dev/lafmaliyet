import type { Metadata } from "next";
import { Suspense } from "react";

import { belgeMetin } from "@/app/panel/personel/belge-metin";
import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { PageSkeleton } from "@/components/ui/misc";
import { DEFAULT_BRANCH_ID } from "@/lib/branches";
import type { Dil } from "@/lib/dil";
import { todayTR } from "@/lib/reminders";
import { staffLeft } from "@/lib/staff-docs";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb } from "@/server/db";
import { listScopeStaff, listStaffDocs } from "@/server/staff-docs";
import { photoStorage } from "@/server/storage/photos";
import { calisanYokMetni, type SubeTipi, ulkeOf } from "@/lib/sube-tipi";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { seciliParaBirimi, seciliSubeTipi } from "@/server/ekran-tipi";

import { DocsBoard, type DocsPerson } from "./docs-board";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => belgeMetin(dil).personelBelgeleri);

/** Açıklama seçili şubenin ülkesinden ("Tümü" ve Türkiye şubesi bugünkü gibi) */
const descriptionFor = (tip?: SubeTipi | null, dil: Dil = "tr") => (ulkeOf(tip?.country).kod === "TR" ? belgeMetin(dil).hijyenEgitimiSaglikRaporu : belgeMetin(dil).hijyenEgitimiSaglikRaporuVe);

/** Başlık; `tip` seçili şubenin tipi (KP-10: yabancı şubede Maaşlar sekmesi yok), içerik yüklenince */
async function Header({ tip, para }: { tip?: SubeTipi | null; para?: string | null } = {}) {
  const dil = await istekDili();
  const m = belgeMetin(dil);
  return (
    <PageHeader
      path="/panel/personel/belgeler"
      title={m.personelBelgeleri}
      description={descriptionFor(tip, dil)}
      more={m.belgeyiTuruDuzenlenmeVe}
      // Ekran parasızdır (P3; src/lib/ekran-para.ts): para birimi Türk lirası olmayan şubede de açık, sekmelerden para
      // biriminde kapalı olanlar (Maaşlar, Avanslar) düşer. Sabit giderler ve Aylık harcamalar P10b'den beri o şubede açık
      tabs={<SectionTabs section="giderler" current="/panel/personel/belgeler" role="admin" tip={tip} para={para} dil={dil} />}
      dil={dil}
    />
  );
}

export default function StaffDocsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa() {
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
  const dil = await istekDili();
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
      <DocsBoard people={persons} docs={docs} today={today} storage={photoStorage().available} emptyText={calisanYokMetni("belge", tip, dil)} />
    </>
  );
}
