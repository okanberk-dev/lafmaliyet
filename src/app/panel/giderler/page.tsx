import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { BranchViewChip } from "@/components/panel/branch-view-chip";
import { PageHeader } from "@/components/panel/page-header";
import { SayfaParasi } from "@/components/panel/para-sayfasi";
import { SectionTabs } from "@/components/panel/section-tabs";
import { SayfaIsYeri } from "@/components/panel/sayfa-is-yeri";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { PageSkeleton } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { costBranchFormDefault } from "@/lib/branches";
import { rentStopajOf, shiftMonth } from "@/lib/calc/engine";
import { breakEvenOf } from "@/lib/calc/insights";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { kayitliKategori } from "@/lib/harcama-kayit-metin";
import { investmentBranchLabel, investmentTotals } from "@/lib/investments";
import { subeParaBirimi } from "@/lib/para";
import { subeYeri, yabanciKayitNotu, yabanciParada } from "@/lib/yabanci-rapor";
import { fixedExpenseDeleteBlockers } from "@/server/actions/costs";
import { yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope, currentBranches } from "@/server/branch-scope";
import { loadModel } from "@/server/data/dataset";
import { loadInvestments } from "@/server/data/investments";
import { istekDili, sayfaBasligi } from "@/server/dil";
import type { SubeTipi } from "@/lib/sube-tipi";
import { seciliParaBirimi, seciliSubeTipi } from "@/server/ekran-tipi";
import { seciliPara } from "@/server/para";

import { FixedExpensesClient, FixedSummary, InvestmentsClient, type FixedBranches, type FixedRow } from "./expenses-client";
import { giderMetin } from "./gider-metin";
import { fixedSectionTotals } from "./section-totals";
import { choiceMonths, closedDataMonths } from "./history-text";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => giderMetin(dil).sabitGiderler);

/**
 * Başlık; `tip` seçili şubenin tipi (KP-10: yabancı şubede Maaşlar sekmesi yok), `para` seçili şubenin para birimi (P10b:
 * para biriminde kapalı sekme düşer; Türkiye'de ve "Tümü"de null), içerik yüklenince
 */
async function Header({ tip, para }: { tip?: SubeTipi | null; para?: string | null } = {}) {
  const dil = await istekDili();
  const m = giderMetin(dil);
  return (
    <PageHeader
      path="/panel/giderler"
      title={m.sabitGiderler}
      description={para && yabanciParada(para) ? m.aciklamaYabanci : m.aciklama}
      more={m.dahaFazla}
      tabs={<SectionTabs section="giderler" current="/panel/giderler" role="admin" tip={tip} para={para} dil={dil} />}
      dil={dil}
    />
  );
}

export default function ExpensesPage() {
  return (
    <Suspense fallback={<PageSkeleton rows={10} />}>
      <DilKoku>
        <DilliSayfa />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür */
async function DilliSayfa() {
  const dil = await istekDili();
  const m = giderMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          <Header />
          <PageSkeleton rows={10} />
        </>
      }
    >
      <EkranKapisi path="/panel/giderler" baslik={<PageHeader path="/panel/giderler" title={m.sabitGiderler} description={m.aciklama} dil={dil} />}>
        {/* İstemci bileşenleri (özet, liste, pencereler) tutarı sayfanın para birimiyle yazar (P10b) */}
        <SayfaParasi>
          <SayfaIsYeri>
            <ExpensesContent />
          </SayfaIsYeri>
        </SayfaParasi>
      </EkranKapisi>
    </Suspense>
  );
}

async function ExpensesContent() {
  const dil = await istekDili();
  const m = giderMetin(dil);
  const { monthLabel } = ortakBicim(dil);
  const me = await requireAdmin("sube");
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): işletme geneli kalem yalnız bütün Türk lirası şubeleri onunsa yazılır
  const ortak = yoneticiSubeyiGorur(me, null);
  const tip = await seciliSubeTipi();
  // Yatırımlar şube seçiliyken o şubenin ve işletme genelinin (şube ayrımı, migration 0101)
  const scope = await currentBranchScope();
  // Seçili şubenin para birimi (P10b): yabancı para birimli şubede yalnız şubenin kendi kalemleri ve yatırımları, şubenin
  // para biriminde (veri kümesi zaten yalnız onları getirir: dataset.ts fixedInScope, investments.ts). Maaşlar (Türkiye
  // bordrosu), kira stopajı, başabaş (brüt marj Türk lirası mal maliyetinden) ve işletme geneli kalemler orada çizilmez
  const [para, paraBirimi] = await Promise.all([seciliPara(), seciliParaBirimi()]);
  const yabanci = yabanciParada(para.birim);
  // Kütük istekte bir kez okunur: yatırımların para koşulu aynısını okur (currentBranches)
  const [model, investments, all] = await Promise.all([
    // para-ağacı: modelden bu sayfaya yalnız sabit gider kalemleri, maaş toplamı ve başabaş gelir; motorun yemek kartı, komisyon ve bordro metinleri çizilmez
    loadModel(),
    loadInvestments(scope),
    currentBranches(),
  ]);
  // Şube seçimi (docs/SUBE.md): şube seçiliyken o şubenin ve işletme genelinin kalemleri listelenir; yeni kalem seçili
  // şubeye; "Tümü"nde tek etkin fiziksel şube varsa ona, birden çoksa şube sorulur (şube ayrımı 1: sessiz işletme geneli yok)
  const open = all.filter((b) => b.active);
  // Yabancı para birimli şubede kalem yalnız aynı para birimli şubeye yazılır, işletme geneli seçeneği yok (Türk lirası;
  // eylem de reddeder: src/server/para.ts ayniParaKaydi)
  const options = yabanci ? open.filter((b) => subeParaBirimi(b) === para.birim) : open;
  const branches: FixedBranches = {
    options: options.map((b) => ({ id: b.id, name: b.name })),
    fallback: costBranchFormDefault(scope, all),
    ...(yabanci || !ortak ? { noShared: true as const } : {}),
  };
  const nameOf = new Map(all.map((b) => [b.id, b.name]));
  const st = model.settings;
  const cur = model.currentMonth;
  // Bu ayın kalemleri ve tutarları (bitmiş / başlamamış kalemler toplama girmez). Şube seçiliyken işletme geneli kalemler
  // toplama ve başabaşa girmez (sahibin kararı 4; model.fixedOwnInMonth), özette bilgi olarak yazılır
  const own = model.fixedOwnInMonth(cur);
  // Bölüm kartları kira stopajını da sayar: toplamları sayfanın başındaki aylık sabit giderle aynı (section-totals.ts).
  // Yabancı şubede maaş ve stopaj yok: toplam şubenin kendi kalemlerinin aylık karşılığı
  // Yabancı şubede maaş satırı yok: personel bölümünde şubenin kendi kalemi yoksa özetin parçalarına girmez ("Personel
  // giderleri 0" çizilmez; P10c). Toplam değişmez
  const bySection = yabanci
    ? fixedSectionTotals(own, st, cur, 0, false).filter((x) => x.key !== "personel" || own.some((f) => f.section === "personel"))
    : fixedSectionTotals(own, st, cur, model.personnel.total);
  // Başabaş Genel bakış ve Analiz'le aynı kuraldan (breakEvenOf, denetim E-59): her ay girilen harcamalar dahil, son
  // kapanmış online ayın brüt kârı düşülmüş. Yabancı şubede çizilmez (brüt marj Türk lirası mal maliyetiyle ve reçeteyle)
  const be = yabanci ? null : breakEvenOf(model, cur);
  const investTotals = investmentTotals(investments, scope);
  // İşletme geneli giderler alanı "Yalnız not" kipinde (şube ayrımı parça 6): işletme geneli sabit gider kalemi veri
  // kümesine hiç gelmez (liste ve toplam şubenin), işletme geneli yatırım listede yok; yalnız not
  const sharedHidden = Boolean(model.ds.branchView && model.ds.sharedCostsHidden);
  const shownInvestments = sharedHidden ? investments.filter((i) => i.branchId !== null) : investments;
  const sectionSum = (list: typeof bySection) => list.reduce((a, x) => a + x.total, 0);
  const total = yabanci ? sectionSum(bySection) : model.fixedStandardTotal;
  const nextMonth = shiftMonth(cur, 1);
  const nextTotal = yabanci ? sectionSum(fixedSectionTotals(model.fixedOwnInMonth(nextMonth), st, nextMonth, 0, false)) : model.fixedStandardTotalFor(nextMonth);
  const note = yabanci ? yabanciKayitNotu("giderler", subeYeri(scope, all, dil), para.birim, dil) : null;

  // Silinemeyecek kalemler ve nedeni (sunucudaki kural): pencere açılmadan "Sil" yerine "Durdur" önerilir
  const blockersRes = await fixedExpenseDeleteBlockers(model.fixedList.map((f) => f.id));
  const blockers: Record<number, string> = blockersRes.ok ? blockersRes.data : {};

  const rows: FixedRow[] = model.fixedList.map((f) => ({
    id: f.id,
    name: f.name,
    section: f.section,
    note: f.note,
    period: f.period,
    amount: f.amount,
    vatRate: f.vatRate ?? null,
    officialAmount: f.officialAmount ?? null,
    officialBasis: f.officialBasis ?? null,
    landlordType: f.landlordType ?? null,
    taxWithholding: f.taxWithholding ?? null,
    prorate: f.prorate !== false,
    panelGroup: f.panelGroup ?? null,
    rentStopajItem: f.rentStopajItem ?? null,
    monthly: f.monthly,
    // Kira stopajı Türkiye'nin vergisi: yabancı şubenin satırında yok
    // para-ağacı: stopaj oranı bordro kurallarından okunur; kuralların Türk lirası açıklama metinleri çizilmez
    stopaj: yabanci ? 0 : rentStopajOf(f, cur),
    startMonth: f.startMonth ?? null,
    endMonth: f.endMonth ?? null,
    status: f.status,
    inRangeNow: f.inRangeNow,
    valueMonth: f.valueMonth,
    history: f.history,
    deleteBlocker: blockers[f.id] ?? (blockersRes.ok ? null : m.silmeKontroluYapilamadi),
    branchId: f.branchId ?? null,
    branchName: open.length > 1 ? (f.branchId ? (nameOf.get(f.branchId) ?? f.branchId) : m.isletmeGeneli) : null,
  }));

  return (
    <>
      <Header tip={tip} para={paraBirimi} />
      {/* İşletme geneli giderler alanının çipi (şube ayrımı parça 6). Yabancı para birimli şubede çip zaten çizilmez
          (showViewChip): yerinde ne gösterilip ne gösterilmediğinin notu durur (P10b). Aynı yuva: Türkiye'nin çizimi değişmez */}
      {note ? (
        <div className="mb-4">
          <Notice tone="neutral" size="sm" title={note.title} text={note.text} />
        </div>
      ) : (
        <BranchViewChip area="ortak_gider" className="mb-4" dil={dil} />
      )}

      <FixedSummary
        total={total}
        month={monthLabel(cur)}
        acikGun={st.acikGun}
        sections={bySection}
        personnelCount={yabanci ? null : model.personnel.rows.length}
        breakEvenDaily={be ? be.daily : null}
        breakEvenRef={be?.refMonth ? monthLabel(be.refMonth) : null}
        breakEvenOnline={be?.onlineCover ? { month: monthLabel(be.onlineCover.month), amount: be.onlineCover.grossProfit } : null}
        monthlyExpenses={be ? be.expenses.map((x) => ({ name: kayitliKategori(x.cat.name, dil), amount: x.amount, from: x.from })) : []}
        next={Math.abs(nextTotal - total) >= 1 ? { month: monthLabel(nextMonth), total: nextTotal } : null}
        shared={
          model.ds.branchView && !yabanci
            ? { branch: model.ds.branchView.name, amount: model.fixedStandardSharedFor(cur), ...(sharedHidden ? { hidden: true } : {}) }
            : null
        }
      />

      <FixedExpensesClient
        rows={rows}
        // Maaşlar Türkiye bordrosuyla (SGK, gelir vergisi; Maaşlar ekranı Türk lirasıyla): yabancı şubede satır yok
        personnel={yabanci ? null : { total: model.personnel.total, count: model.personnel.rows.length }}
        acikGun={st.acikGun}
        currentMonth={cur}
        closed={closedDataMonths(model.ds, cur)}
        months={choiceMonths(cur, model.firstDataMonth)}
        branches={branches}
      />
      <div className="mt-6">
        <InvestmentsClient
          rows={shownInvestments.map((i) => ({
            id: i.id,
            name: i.name,
            amount: i.amount,
            date: i.date,
            note: i.note,
            branchId: i.branchId,
            branchName: investmentBranchLabel(i.branchId, scope, nameOf, open.length > 1, m.isletmeGeneli),
          }))}
          total={investTotals.total}
          // Şube seçiliyken işletme geneli yatırımlar listede, toplamda değil (bilgi; şube ayrımı)
          shared={
            model.ds.branchView && investTotals.sharedCount && !yabanci
              ? sharedHidden
                ? { branch: model.ds.branchView.name, amount: 0, count: 0, hidden: true }
                : { branch: model.ds.branchView.name, amount: investTotals.shared, count: investTotals.sharedCount }
              : null
          }
          branches={branches}
        />
      </div>
    </>
  );
}
