import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { KapaliEkran, tipKapisi } from "@/components/panel/tip-kapisi";
import { BranchViewChip } from "@/components/panel/branch-view-chip";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { PageSkeleton } from "@/components/ui/misc";
import { pendingRulesNotices } from "@/lib/bordro/rules";
import { currentMonthTR, shiftMonth } from "@/lib/calc/engine";
import { planNotes } from "@/lib/cash-plan";
import { branchFlowNote } from "@/lib/cash-plan-branch";
import { requireAdmin } from "@/server/auth/dal";
import { areaScope } from "@/server/branch-scope";
import { loadAreaCashPlan } from "@/server/data/cash-plan";
import { istekDili, sayfaBasligi } from "@/server/dil";

import { CashPlanClient } from "./cash-plan-client";
import { nakitMetin } from "./nakit-metin";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => nakitMetin(dil).nakitPlani);

export default function CashPlanPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={6} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  const m = nakitMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path="/panel/hatirlaticilar/nakit" title={m.nakitPlani} description={m.onumuzdeki6HaftaGelecek} tabs={<SectionTabs section="odeme" current="/panel/hatirlaticilar/nakit" role="admin" dil={dil} />} dil={dil} />
          <PageSkeleton rows={6} />
        </>
      }
    >
      <CashPlanContent />
    </Suspense>
  );
}

/**
 * Ödemeler'in alt ekranı: önümüzdeki 6 haftanın planı (src/lib/cash-plan.ts, docs/NAKIT-PLANI.md); yalnız yönetici.
 * Şube seçiliyken kişinin şube görünümüne göre (şube ayrımı parça 4): "Yalnız şube" kipinde şubenin nakit akışı ve
 * hafta hafta İşletme geneli satırı (src/lib/cash-plan-branch.ts), "Firma geneli" kipinde firmanın planı
 */
async function CashPlanContent() {
  const dil = await istekDili();
  const m = nakitMetin(dil);
  await requireAdmin("isletme");
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  const kapali = await tipKapisi("/panel/hatirlaticilar/nakit", { admin: true });
  if (kapali) {
    return <KapaliEkran path="/panel/hatirlaticilar/nakit" baslik={<PageHeader path="/panel/hatirlaticilar/nakit" title={m.nakitPlani} description={m.onumuzdeki6HaftaGelecek} dil={dil} />} kart={kapali} />;
  }
  // şube-ayrımı: alan.nakit
  const area = await areaScope("nakit");
  const { model, view, flow } = await loadAreaCashPlan(area, { dil });
  const { plan, state, carry, invoiceTermDays } = view;
  // Ufuktaki yılın bordro kuralı açıklanmadıysa (2027 asgari ücreti …) maaş ve SGK satırı önceki yılın değeriyle: not düşer
  const cur = currentMonthTR();
  const payrollNotes = pendingRulesNotices([cur, shiftMonth(cur, 2)], dil).map((text, i) => ({ key: `bordro-kurali-${i}`, title: m.bordroKuraliEksik, text }));
  const notes = [...payrollNotes, ...planNotes(plan, { komisyon: model.settings.komisyon, acikGun: model.settings.acikGun, invoiceTermDays }, dil)];
  return (
    <CashPlanClient
      title={m.nakitPlani}
      description={m.onumuzdeki6HaftaGelecek}
      plan={plan}
      state={state}
      carry={carry}
      notes={notes}
      flow={flow}
      scopeChip={<BranchViewChip area="nakit" className="mb-4" dil={dil} />}
      scopeNote={flow ? branchFlowNote(flow.name, flow.hidden, dil) : null}
    />
  );
}
