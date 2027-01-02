import { asc } from "drizzle-orm";
import { Store } from "lucide-react";
import type { Metadata } from "next";
import { after } from "next/server";
import { Suspense } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { Card } from "@/components/ui/card";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { SegmentedLinks } from "@/components/ui/segmented";
import { hasFeature } from "@/lib/branch-features";
import { anaParaSubesi, BRANCH_PARAM, tillBranches } from "@/lib/branches";
import { siteCreateOptionForDialog } from "@/lib/site-menu/create";
import { isTuruOf } from "@/lib/sube-tipi";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { loadMenuSayfasi } from "@/server/menu/menu-sayfasi";
import { syncSiteMenuForPage } from "@/server/site-menu/sync";
import { loadSiteLinks } from "@/server/site-menu/view";

import { NewProductButton, type NewProductBranches, type NewProductSite } from "../urunler/new-product";
import { MenuDurumu } from "./menu-durumu";
import { MenuListesi } from "./menu-listesi";

export const metadata: Metadata = { title: "Şube menüleri" };

const TITLE = "Şube menüleri";
const DESCRIPTION = "Kasada satılan ürünler, kategori kategori; fiyatı değiştirin, menüden kaldırın ya da geri koyun.";
const MORE = "Değişiklik kasaya gün açıkken birkaç dakika içinde gider, AsilPOS Uzaktan'da da görünür; gün kapalıysa kasa gün açılınca alır. Sitede de satılan ürünün adı, kategorisi ve görseli kasaya laffogato.net'ten gelir. Reçete, maliyet ve ad ürün kartında.";

const Baslik = ({ actions }: { actions?: React.ReactNode }) => <PageHeader path="/panel/menu" title={TITLE} description={DESCRIPTION} more={MORE} actions={actions} />;

export default function MenuPage({ searchParams }: PageProps<"/panel/menu">) {
  return (
    <Suspense
      fallback={
        <>
          <Baslik />
          <PageSkeleton rows={10} />
        </>
      }
    >
      <EkranKapisi path="/panel/menu" baslik={<Baslik />}>
        <MenuContent searchParams={searchParams} />
      </EkranKapisi>
    </Suspense>
  );
}

async function MenuContent({ searchParams }: { searchParams: PageProps<"/panel/menu">["searchParams"] }) {
  await requireAdmin("isletme");
  const [sp, scope, kutuk] = await Promise.all([searchParams, currentBranchScope(), listBranches()]);
  // Menüsü bu listeden satan şubeler: kasası olan açık kafeler (mağazanın menüsü kataloğudur; yabancı para birimli şubenin
  // fiyatı lirayla yazılmaz). Şubelerle sınırlı yönetici yalnız kendi şubelerini görür (listBranches daraltır)
  const subeler = tillBranches(kutuk).filter((b) => anaParaSubesi(b) && isTuruOf(b.businessType) === "kafe");
  const sube = subeler.find((b) => b.id === sp[BRANCH_PARAM]) ?? subeler.find((b) => b.id === scope) ?? subeler[0];
  if (!sube)
    return (
      <>
        <Baslik />
        <Card>
          <EmptyState icon={<Store />} title="Menüsü olan şube yok" description="Kasası olan bir kafe şubesi açılınca menüsü burada görünür." />
        </Card>
      </>
    );

  // Ürünler sayfasındaki gibi: site en çok beş dakikada bir sorulur, sayfa beklemez (docs/SITE-MENU.md)
  await syncSiteMenuForPage(after);
  const db = getDb();
  const now = new Date();
  const [veri, site, categories, products] = await Promise.all([
    loadMenuSayfasi(
      sube.id,
      subeler.map((b) => ({ id: b.id, name: b.name })),
      now,
      db,
    ),
    loadSiteLinks(),
    db.select({ id: s.categories.id, name: s.categories.name }).from(s.categories).orderBy(asc(s.categories.sortOrder), asc(s.categories.id)),
    db
      .select({
        id: s.products.id,
        name: s.products.name,
        size: s.products.size,
        categoryId: s.products.categoryId,
        active: s.products.active,
        price: s.products.price,
        fireOverride: s.products.fireOverride,
      })
      .from(s.products)
      .orderBy(asc(s.products.sortOrder), asc(s.products.id)),
  ]);

  // "Yeni ürün": Ürünler sayfasının penceresi, sekmedeki şube işaretli
  const siteOption = siteCreateOptionForDialog({
    configured: site.configured,
    writesCreate: site.state.writesCreate,
    categories: site.state.siteCategories,
    homeBranch: site.state.homeBranch,
    branches: kutuk,
  });
  const newSite: NewProductSite | null = siteOption.kind === "hidden" ? null : { option: siteOption, items: site.snapshot.items.map((i) => ({ id: i.id, name: i.name })) };
  const newBranches: NewProductBranches = {
    branches: tillBranches(kutuk)
      .filter(anaParaSubesi)
      .map((b) => ({ id: b.id, name: b.name, site: hasFeature(b, "site") })),
    defaults: [sube.id],
    homeBranch: site.state.homeBranch,
    createBranches: site.configured && site.state.writesCreateBranches,
  };

  return (
    <>
      <Baslik actions={<NewProductButton key={sube.id} categories={categories} products={products.map((p) => ({ ...p, label: `${p.name} · ${p.size}` }))} site={newSite} branches={newBranches} />} />
      <div className="space-y-4">
        {subeler.length > 1 ? (
          <SegmentedLinks label="Şube" value={sube.id} options={subeler.map((b) => ({ value: b.id, label: b.name, href: `/panel/menu?${BRANCH_PARAM}=${b.id}` }))} />
        ) : null}
        <MenuDurumu veri={veri} now={now} />
        <MenuListesi key={sube.id} veri={{ kaynak: veri.kaynak, kategoriler: veri.kategoriler, kalemler: veri.kalemler }} sube={{ id: sube.id, ad: sube.name }} />
      </div>
    </>
  );
}
