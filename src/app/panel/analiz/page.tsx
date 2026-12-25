import { Receipt } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { MonthPicker } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { SalesSourceLine } from "@/components/panel/sales-source-line";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { menuClassInfo, menuEngineering, scenarioBase } from "@/lib/calc/insights";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { monthKasa } from "@/lib/asilpos/kasa";
import { salesSourceOf } from "@/lib/sales-source";
import { acikAdres } from "@/lib/yonetici-kapsami";
import { requireAdmin } from "@/server/auth/dal";
import { loadModel, resolveMonth } from "@/server/data/dataset";
import { loadProductAliases } from "@/server/data/product-aliases";
import { istekDili, sayfaBasligi } from "@/server/dil";

import { AnalysisTabs, MenuEngineering, ScenarioSimulator } from "./analysis-client";
import { analizMetin } from "./analiz-metin";
import { scenarioBreakEvenItems, scenarioFixedItems } from "./breakdowns";

export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => analizMetin(dil).baslik);

export default function AnalysisPage({ searchParams }: PageProps<"/panel/analiz">) {
  return (
    <Suspense fallback={<PageSkeleton rows={10} />}>
      <DilKoku>
        <DilliSayfa searchParams={searchParams} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür. Eski uzun açıklama başlıktaki ⓘ "Nasıl çalışır?"da (docs/planlar/ux-sade.md §8) */
async function DilliSayfa({ searchParams }: { searchParams: PageProps<"/panel/analiz">["searchParams"] }) {
  const dil = await istekDili();
  const soz = analizMetin(dil);
  const baslik = <PageHeader path="/panel/analiz" title={soz.baslik} description={soz.aciklama} more={soz.dahaFazla} dil={dil} />;
  return (
    <Suspense
      fallback={
        <>
          {baslik}
          <PageSkeleton rows={10} />
        </>
      }
    >
      <EkranKapisi path="/panel/analiz" baslik={baslik}>
        <AnalysisContent searchParams={searchParams} dil={dil} />
      </EkranKapisi>
    </Suspense>
  );
}

async function AnalysisContent({ searchParams, dil }: { searchParams: PageProps<"/panel/analiz">["searchParams"]; dil: Dil }) {
  const soz = analizMetin(dil);
  const kisi = await requireAdmin("sube");
  const sp = await searchParams;
  const model = await loadModel();
  const month = resolveMonth(sp.ay, model);
  const hasSales = model.monthSales(month).lines.length > 0;
  // Ayın satış kaynağı (docs/planlar/ux-sade.md §10): başlığın altındaki satır ve boş durumun metni
  const source = salesSourceOf(month, model.settings.asilposGecisGunu, model.ds.asilposSales, undefined, dil);

  return (
    <>
      <PageHeader
        path="/panel/analiz"
        title={soz.baslik}
        description={soz.aciklama}
        more={soz.dahaFazla}
        meta={<SalesSourceLine source={source} />}
        actions={<MonthPicker months={model.salesMonths} value={month} />}
        dil={dil}
      />
      {hasSales ? (
        <AnalysisReady model={model} month={month} dil={dil} urunlerAcik={acikAdres(kisi, "/panel/urunler") !== null} />
      ) : (
        <Card>
          <EmptyState
            icon={<Receipt />}
            title={soz.satisYok}
            description={soz.satisYokAciklama(source.missing)}
            action={
              <ButtonLink href="/panel/satislar" variant="secondary" size="sm">
                {soz.satislaraGit}
              </ButtonLink>
            }
          />
        </Card>
      )}
    </>
  );
}

/** İki araç sekmeli; seçili sekme ?gorunum=senaryo ile adreste (AnalysisTabs okur) */
async function AnalysisReady({ model, month, urunlerAcik, dil }: { model: Awaited<ReturnType<typeof loadModel>>; month: string; urunlerAcik: boolean; dil: Dil }) {
  const { monthLabel } = bicim(dil);
  const me = menuEngineering(model, month);
  // Sitedeki ve kasadaki ad ("tea" → Çay): tabloda aranır
  const aliases = await loadProductAliases();
  return (
    <AnalysisTabs
      menu={
        <MenuEngineering
          urunlerAcik={urunlerAcik}
          month={month}
          monthLabel={monthLabel(month)}
          items={me.items.map((x) => ({
            id: x.p.product.id,
            name: x.p.product.name,
            size: x.p.product.size,
            categoryId: x.p.product.categoryId,
            category: x.p.category?.name ?? "",
            qty: x.qty,
            mix: x.mix,
            cm: x.cm,
            totalCm: x.totalCm,
            cls: x.cls,
            margin: x.p.margin,
            price: x.p.price,
            suggestedPrice: x.p.suggestedPrice,
            aliases: aliases.get(x.p.product.id),
          }))}
          popThreshold={me.popThreshold}
          avgCm={me.avgCm}
          noRecipe={me.noRecipe.map((x) => ({
            id: x.p.product.id,
            name: x.p.product.name,
            size: x.p.product.size,
            categoryId: x.p.product.categoryId,
            qty: x.qty,
          }))}
          classInfo={menuClassInfo(dil)}
          categories={model.categories.map((c) => ({ id: c.id, name: c.name }))}
        />
      }
      scenario={
        <ScenarioSimulator
          base={scenarioBase(model, month, dil)}
          acikGun={model.settings.acikGun}
          month={month}
          monthLabel={monthLabel(month)}
          fixedItems={scenarioFixedItems(model, month, dil)}
          breakEvenItems={scenarioBreakEvenItems(model, month, dil)}
          kasa={monthKasa(month, model.settings.asilposGecisGunu, undefined, "tr").short} // dil-sabit: istemci adı kasaCumlede ile okuyanın dilinde yazar
        />
      }
    />
  );
}
