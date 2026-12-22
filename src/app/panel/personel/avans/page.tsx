import type { Metadata } from "next";
import { Suspense } from "react";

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
import { seciliSubeTipi } from "@/server/ekran-tipi";

import { AdvanceBoard, type AdvancePerson } from "./advance-board";

export const metadata: Metadata = { title: "Personel avansları" };

const DESCRIPTION = "Verilen avanslar, maaştan düşülenler ve kişi başı kalan.";
const MORE =
  "Avans verince 'Avans ver', maaştan düşünce 'Maaştan düş' ile yazın. Avans gider değildir (maaşın erken ödenen parçası), ayrıca gider yazılmaz. 'Bu ay ele geçecek' = net maaş + ek ödeme − bu ay maaştan düşülen. Avansı kasadan verdiyseniz Kasa raporu'na 'Teslim' olarak da girin.";

/** Başlık; `tip` seçili şubenin tipi (KP-10: yabancı şubede Maaşlar sekmesi yok), içerik yüklenince */
function Header({ tip }: { tip?: SubeTipi | null } = {}) {
  return (
    <PageHeader
      path="/panel/personel/avans"
      title="Personel avansları"
      description={DESCRIPTION}
      more={MORE}
      tabs={<SectionTabs section="giderler" current="/panel/personel/avans" role="admin" tip={tip} />}
    />
  );
}

export default function StaffAdvancePage() {
  return (
    <Suspense
      fallback={
        <>
          <Header />
          <PageSkeleton rows={5} />
        </>
      }
    >
      <EkranKapisi path="/panel/personel/avans" baslik={<PageHeader path="/panel/personel/avans" title="Personel avansları" description={DESCRIPTION} />}>
        <AdvanceContent />
      </EkranKapisi>
    </Suspense>
  );
}

async function AdvanceContent() {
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
      <AdvanceBoard people={people} rows={rows} today={today} emptyText={calisanYokMetni("avans", tip)} />
    </>
  );
}
