import { Receipt } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import { MonthPicker } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { SalesSourceLine } from "@/components/panel/sales-source-line";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { MENU_CLASS_INFO, menuEngineering, scenarioBase } from "@/lib/calc/insights";
import { monthLabel } from "@/lib/format";
import { monthKasa } from "@/lib/asilpos/kasa";
import { salesSourceOf } from "@/lib/sales-source";
import { acikAdres } from "@/lib/yonetici-kapsami";
import { requireAdmin } from "@/server/auth/dal";
import { loadModel, resolveMonth } from "@/server/data/dataset";
import { loadProductAliases } from "@/server/data/product-aliases";

import { AnalysisTabs, MenuEngineering, ScenarioSimulator } from "./analysis-client";
import { scenarioBreakEvenItems, scenarioFixedItems } from "./breakdowns";

export const metadata: Metadata = { title: "Analiz & senaryo" };

const TITLE = "Analiz & senaryo";
const DESCRIPTION = "Hangi ürünü öne çıkarmalı, hangisine zam yapmalı; fiyat değişirse ay sonu ne olur.";
// Eski uzun açıklama: başlıktaki ⓘ "Nasıl çalışır?" (docs/planlar/ux-sade.md §8)
const MORE =
  "Menü mühendisliği ürünleri satış payı ve birim kâra göre gruplar; senaryo ay sonunu yeniden hesaplar.";

export default function AnalysisPage({ searchParams }: PageProps<"/panel/analiz">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader path="/panel/analiz" title={TITLE} description={DESCRIPTION} more={MORE} />
          <PageSkeleton rows={10} />
        </>
      }
    >
      <EkranKapisi path="/panel/analiz" baslik={<PageHeader path="/panel/analiz" title={TITLE} description={DESCRIPTION} more={MORE} />}>
        <AnalysisContent searchParams={searchParams} />
      </EkranKapisi>
    </Suspense>
  );
}

async function AnalysisContent({ searchParams }: { searchParams: PageProps<"/panel/analiz">["searchParams"] }) {
  const kisi = await requireAdmin("sube");
  const sp = await searchParams;
  const model = await loadModel();
  const month = resolveMonth(sp.ay, model);
  const hasSales = model.monthSales(month).lines.length > 0;
  // Ayın satış kaynağı (docs/planlar/ux-sade.md §10): başlığın altındaki satır ve boş durumun metni
  const source = salesSourceOf(month, model.settings.asilposGecisGunu, model.ds.asilposSales);

  return (
    <>
      <PageHeader
        path="/panel/analiz"
        title={TITLE}
        description={DESCRIPTION}
        more={MORE}
        meta={<SalesSourceLine source={source} />}
        actions={<MonthPicker months={model.salesMonths} value={month} />}
      />
      {hasSales ? (
        <AnalysisReady model={model} month={month} urunlerAcik={acikAdres(kisi, "/panel/urunler") !== null} />
      ) : (
        <Card>
          <EmptyState
            icon={<Receipt />}
            title="Bu ay için satış verisi yok"
            description={`Analiz için satış verisi gerekir. ${source.missing}. Ya da satış verisi olan bir ay seçin.`}
            action={
              <ButtonLink href="/panel/satislar" variant="secondary" size="sm">
                Satışlara git
              </ButtonLink>
            }
          />
        </Card>
      )}
    </>
  );
}

/** İki araç sekmeli; seçili sekme ?gorunum=senaryo ile adreste (AnalysisTabs okur) */
async function AnalysisReady({ model, month, urunlerAcik }: { model: Awaited<ReturnType<typeof loadModel>>; month: string; urunlerAcik: boolean }) {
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
          classInfo={MENU_CLASS_INFO}
          categories={model.categories.map((c) => ({ id: c.id, name: c.name }))}
        />
      }
      scenario={
        <ScenarioSimulator
          base={scenarioBase(model, month)}
          acikGun={model.settings.acikGun}
          month={month}
          monthLabel={monthLabel(month)}
          fixedItems={scenarioFixedItems(model, month)}
          breakEvenItems={scenarioBreakEvenItems(model, month)}
          kasa={monthKasa(month, model.settings.asilposGecisGunu).short}
        />
      }
    />
  );
}
