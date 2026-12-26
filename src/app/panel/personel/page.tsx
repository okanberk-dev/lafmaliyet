import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { KapaliEkran, tipKapisi } from "@/components/panel/tip-kapisi";
import { PageHeader } from "@/components/panel/page-header";
import { SectionTabs } from "@/components/panel/section-tabs";
import { PageSkeleton } from "@/components/ui/misc";
import { staffDeleteBlockers } from "@/server/actions/costs";
import { DEFAULT_BRANCH_ID } from "@/lib/branches";
import { payrollRates } from "@/lib/bordro/payroll";
import { pendingRulesNotices, rulesFor } from "@/lib/bordro/rules";
import { shiftMonth } from "@/lib/calc/engine";
import { staffWarnings } from "@/lib/calc/personnel";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope, currentPhysicalBranch } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadModel } from "@/server/data/dataset";
import { loadStaffLinkOptions } from "@/server/data/staff-links";
import { loadEffectiveMonths } from "@/server/month-settings-view";
import { isletmeDuzeyi } from "@/lib/yonetici-kapsami";
import type { StaffLinkOptions } from "@/lib/staff-link";
import type { SubeTipi } from "@/lib/sube-tipi";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { seciliSubeTipi } from "@/server/ekran-tipi";

import { choiceMonths, closedDataMonths, sgkSettledMonths, staffDeleteBlocker } from "../giderler/history-text";
import { personelMetin } from "./personel-metin";
import { StaffEditor, type StaffBranches, type StaffRow } from "./staff-editor";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => personelMetin(dil).maaslar);

/** Başlık; `tip` seçili şubenin tipi (KP-10: yabancı şubede Maaşlar sekmesi yok), içerik yüklenince */
async function Header({ tip }: { tip?: SubeTipi | null } = {}) {
  const dil = await istekDili();
  const soz = personelMetin(dil);
  return (
    <PageHeader
      path="/panel/personel"
      title={soz.maaslar}
      description={soz.calisanlarinNetMaasiBrut}
      more={soz.netMaastanTahminiBrut}
      tabs={<SectionTabs section="giderler" current="/panel/personel" role="admin" tip={tip} dil={dil} />}
      dil={dil}
    />
  );
}

export default function StaffPage() {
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
      <StaffContent />
    </Suspense>
  );
}

async function StaffContent() {
  const dil = await istekDili();
  const me = await requireAdmin("sube");
  const tip = await seciliSubeTipi();
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  const kapali = await tipKapisi("/panel/personel", { admin: true });
  if (kapali) {
    return <KapaliEkran path="/panel/personel" baslik={<Header tip={tip} />} kart={kapali} />;
  }
  // Şube seçiliyken o şubenin personeli (docs/SUBE.md); yeni kişi seçili şubeye eklenir. "Tümü"de birden çok şube açıkken
  // şube boş başlar, form sorar (şube kapsamı C P2-12; önceden sessizce Tuzla)
  const [model, all, here, links] = await Promise.all([
    loadModel(),
    listBranches(),
    currentPhysicalBranch(),
    // Vardiya / hesap seçicisi (Faz 5): okunamazsa seçici yalnız var olan bağlantıyı gösterir
    loadStaffLinkOptions().catch((e) => {
      console.error("[personel] bağlantı seçenekleri", e);
      return { users: [], names: [] } satisfies StaffLinkOptions;
    }),
  ]);
  const physical = all.filter((b) => b.active && b.kind === "fiziksel");
  const scope = await currentBranchScope();
  const fallback = physical.some((b) => b.id === scope) ? scope : physical.length > 1 ? "" : here.id;
  const branches: StaffBranches = { options: physical.map((b) => ({ id: b.id, name: b.name })), fallback };
  const nameOf = new Map(all.map((b) => [b.id, b.name]));
  const st = model.settings;
  const cur = model.currentMonth;
  const closed = closedDataMonths(model.ds, cur);
  // Ay bazlı SGK oranlarının seçicisi; yasal işveren oranı (bordro kuralı, nakit planı) açıklama satırında
  const effectiveMonths = await loadEffectiveMonths(model.firstDataMonth ?? null);
  // Seçilebilir ayların kayıtlı SGK oranları (form seçilen ayın oranıyla karşılaştırır)
  const ratesByMonth = Object.fromEntries(
    effectiveMonths.months.map((m) => {
      const x = model.settingsAt(m);
      return [m, { isciSgk: x.isciSgk, isciIssizlik: x.isciIssizlik, isverenSgk: x.isverenSgk, isverenIssizlik: x.isverenIssizlik }];
    }),
  );
  const legal = rulesFor(Number(cur.slice(0, 4))).rules.sgk.isverenOran;
  // Hesap kuralı sürümü 3 (EX1 PR 10): o aylarda SGK oranları bordro kuralından, alanlar salt okunur
  const payrollOverrides = model.ds.payrollSettings?.overrides ?? {};
  const legalMonths = Object.fromEntries(effectiveMonths.months.map((m) => [m, model.yasalBordroAt(m)]));
  const legalRates = payrollRates(rulesFor(Number(cur.slice(0, 4)), payrollOverrides).rules);
  // Silinemeyecek kişiler ve nedeni sunucudaki kuraldan (saveStaff aynı kuralla reddeder); okunamazsa aynı kuralın istemci kopyası
  const blockersRes = await staffDeleteBlockers(model.staffList.map((x) => x.id));
  // Maaşlar bu aya (ayrılmışsa son ayına, başlamadıysa ilk ayına) göre; geçmiş ve silme izni ile
  const staff: StaffRow[] = model.staffList.map((x) => ({
    id: x.id,
    name: x.name,
    netSalary: x.netSalary,
    extras: x.extras,
    mealCard: x.mealCard ?? false,
    kind: x.kind ?? "full_time",
    dailyWage: x.dailyWage ?? 0,
    userId: x.userId ?? null,
    personRef: x.personRef ?? null,
    calledDays: x.cost.calledDays,
    // Hesap kuralı sürümü 3 ayında brüt ve maliyet yasal bordrodan (Gelir-gider'le aynı bağlam)
    legal: model.legalInputOf(x, x.valueMonth),
    asilposDays: x.asilposDays,
    asilposMealDays: x.cost.asilposDays,
    asilposUnseen: x.asilposUnseen,
    startMonth: x.startMonth ?? null,
    endMonth: x.endMonth ?? null,
    status: x.status,
    inRangeNow: x.inRangeNow,
    valueMonth: x.valueMonth,
    history: x.history,
    deleteBlocker: blockersRes.ok ? (blockersRes.data[x.id] ?? null) : staffDeleteBlocker(x, closed, dil),
    branchId: x.branchId ?? DEFAULT_BRANCH_ID,
    branchName: physical.length > 1 ? (nameOf.get(x.branchId ?? DEFAULT_BRANCH_ID) ?? null) : null,
  }));
  return (
    <>
      <Header tip={tip} />
      <StaffEditor
        staff={staff}
        rates={{ isciSgk: st.isciSgk, isciIssizlik: st.isciIssizlik, isverenSgk: st.isverenSgk, isverenIssizlik: st.isverenIssizlik }}
        settings={st}
        currentMonth={cur}
        closed={closed}
        sgkSettled={sgkSettledMonths(model.ds, cur)}
        months={choiceMonths(cur, model.firstDataMonth)}
        branches={branches}
        links={links}
        warnings={staffWarnings(model, cur, dil)}
        effectiveMonths={effectiveMonths}
        ratesByMonth={ratesByMonth}
        sgkLegal={{ year: Number(cur.slice(0, 4)), rate: legal.value, full: legal.overrideMax ?? legal.value }}
        payrollNotices={pendingRulesNotices([cur, shiftMonth(cur, 2)], dil)}
        legalMonths={legalMonths}
        legalRates={{ isciSgk: legalRates.isciSgk, isciIssizlik: legalRates.isciIssizlik, isverenSgk: legalRates.isverenSgk, isverenIssizlik: legalRates.isverenIssizlik }}
        // SGK oranları bütün Türk lirası şubelerinin: hepsini görmeyen yöneticide salt okunur
        oranlarKilitli={isletmeDuzeyi(me) !== "admin"}
        legalNew={model.yasalBordroAt(cur) ? { month: cur, cumPrev: 0, overrides: payrollOverrides } : null}
      />
    </>
  );
}
