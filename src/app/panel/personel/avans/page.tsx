import type { Metadata } from "next";
import { Suspense } from "react";

import { belgeMetin } from "@/app/panel/personel/belge-metin";
import { DilKoku } from "@/components/dil/dil-koku";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { PageSkeleton } from "@/components/ui/misc";
import { DEFAULT_BRANCH_ID } from "@/lib/branches";
import { todayTR } from "@/lib/reminders";
import { staffLeft } from "@/lib/staff-docs";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope, currentBranches } from "@/server/branch-scope";
import { loadModel } from "@/server/data/dataset";
import { getDb } from "@/server/db";
import { listAdvances } from "@/server/staff-advances";
import { calisanYokMetni, type SubeTipi } from "@/lib/sube-tipi";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { seciliSubeTipi } from "@/server/ekran-tipi";

import { AdvanceBoard, type AdvancePerson } from "./advance-board";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => belgeMetin(dil).personelAvanslari);

/** Başlık; `tip` seçili şubenin tipi (KP-10: yabancı şubede Maaşlar sekmesi yok), içerik yüklenince */
async function Header({ tip }: { tip?: SubeTipi | null } = {}) {
  const dil = await istekDili();
  const m = belgeMetin(dil);
  return (
    <PageHeader
      path="/panel/personel/avans"
      title={m.personelAvanslari}
      description={m.verilenAvanslarMaastanDusulenler}
      more={m.avansVerinceAvansVer}
      tabs={<SectionTabs section="giderler" current="/panel/personel/avans" role="admin" tip={tip} dil={dil} />}
      dil={dil}
    />
  );
}

export default function StaffAdvancePage() {
  return (
    <Suspense fallback={<PageSkeleton rows={5} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  const m = belgeMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <Header />
          <PageSkeleton rows={5} />
        </>
      }
    >
      <EkranKapisi path="/panel/personel/avans" baslik={<PageHeader path="/panel/personel/avans" title={m.personelAvanslari} description={m.verilenAvanslarMaastanDusulenler} dil={dil} />}>
        <AdvanceContent />
      </EkranKapisi>
    </Suspense>
  );
}

async function AdvanceContent() {
  const dil = await istekDili();
  await requireAdmin("sube");
  const tip = await seciliSubeTipi();
  const scope = await currentBranchScope();
  // Maaşlar'la aynı model: kişiler seçili şubenin, net maaş bu ayın (maaş değişikliği aydan itibaren)
  // Kütük istekte bir kez okunur: avans listesi "Tümü"nün para koşulu için aynısını okur (currentBranches)
  const [model, rows, branches] = await Promise.all([loadModel(), listAdvances(getDb(), scope), currentBranches()]);
  const today = todayTR();
  const physical = branches.filter((b) => b.active && b.kind === "fiziksel");
  const nameOf = new Map(branches.map((b) => [b.id, b.name]));
  const people: AdvancePerson[] = model.staffList.map((x) => ({
    id: x.id,
    name: x.name,
    // Part-time'ın aylık net maaşı yok (günlük ücret × çağrıldığı gün): ele geçecek hesaplanmaz
    net: (x.kind ?? "full_time") === "part_time" ? null : x.netSalary,
    extras: (x.kind ?? "full_time") === "part_time" ? 0 : x.extras,
    left: staffLeft(x.endMonth ?? null, today, true),
    branchName: physical.length > 1 ? (nameOf.get(x.branchId ?? DEFAULT_BRANCH_ID) ?? null) : null,
  }));
  return (
    <>
      <Header tip={tip} />
      <AdvanceBoard people={people} rows={rows} today={today} emptyText={calisanYokMetni("avans", tip, dil)} />
    </>
  );
}
