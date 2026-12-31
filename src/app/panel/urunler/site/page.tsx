import { asc, eq } from "drizzle-orm";
import { ArrowLeft, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { Suspense } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { buttonClass, ButtonLink } from "@/components/ui/button";
import { PageSkeleton } from "@/components/ui/misc";
import { siteScopeVisible } from "@/lib/branch-features";
import { keptPlansText } from "@/lib/site-menu/link-prices";
import { siteGaps, unlinkedSuggestions } from "@/lib/site-menu/names";
import { newFromSiteDraft } from "@/lib/site-menu/new-product";
import { requireAdmin } from "@/server/auth/dal";
import { pendingNewProposalRows } from "@/server/data/recipe-requests";
import { loadTillScope } from "@/server/data/till-scope";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { getDb, schema as s } from "@/server/db";
import { istekDili } from "@/server/dil";
import { sitePlansKeptOnUnlink } from "@/server/menu/sale-items";
import { siteUrl } from "@/server/site-link";
import { futurePlanGroups } from "@/server/site-menu/link-prices";
import { syncSiteMenu } from "@/server/site-menu/sync";
import { loadSiteLinks } from "@/server/site-menu/view";

import { SiteMenuMatching, type MatchProduct } from "./site-menu-matching";

export const metadata: Metadata = { title: "Site menüsü" };
// "Siteyle eşitle" ve "Önerileri bağla" bu sayfanın sunucu eylemleriyle siteye gider (en çok 8 saniye).
// `maxDuration` bilerek yok (tests/sayfa-suresi.test.ts)

const TITLE = "Site menüsü";

function Header() {
  return (
    <PageHeader
      path="/panel/urunler/site"
      title={TITLE}
      description="Panel ürünlerini laffogato.net menüsüne bağlayın; fiyat iki yerde aynı kalır."
      more="Bağlı üründe fiyatın ve menü durumunun doğru kaynağı sitedir. Ad, kategori, reçete ve maliyet eşitlenmez."
      actions={
        <>
          <ButtonLink href="/panel/urunler" variant="ghost" size="sm">
            <ArrowLeft size={16} aria-hidden="true" /> Ürünler
          </ButtonLink>
          {/* Bağlantının öbür ucu: kalemler sitenin panelinde açılır, silinir, adlandırılır */}
          <a href={`${siteUrl()}/admin`} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")}>
            laffogato.net paneli <ExternalLink size={14} aria-hidden="true" />
          </a>
        </>
      }
    />
  );
}

export default function SiteMenuPage() {
  return (
    <Suspense
      fallback={
        <>
          <Header />
          <PageSkeleton rows={10} />
        </>
      }
    >
      <EkranKapisi path="/panel/urunler/site" baslik={<PageHeader path="/panel/urunler/site" title={TITLE} />}>
        <SiteMenuContent />
      </EkranKapisi>
    </Suspense>
  );
}

async function SiteMenuContent() {
  await requireAdmin("isletme");
  // Ş-E9 (DS-1): sitesiz şube seçiliyken bu ekran yok; Ürünler'e döner (Ürünler'de de düğmesi yok). Tuzla, Marina,
  // "Tümü" ve online kanalda bugünkü gibi
  const [kapsam, subeler] = await Promise.all([currentBranchScope(), listBranches()]);
  if (!siteScopeVisible(kapsam, subeler)) redirect("/panel/urunler");
  // Ping kaçtıysa diye site en çok beş dakikada bir sorulur; sayfa beklemez ("Siteyle eşitle" hemen sorar)
  after(async () => {
    try {
      await syncSiteMenu("page");
    } catch (e) {
      console.error("[menu] sayfa eşitlemesi", e);
    }
  });
  const [site, till, rows, categories, pendingNew, planGroups] = await Promise.all([
    loadSiteLinks(),
    // Bugünün kasası (bilgi metni: AsilPOS fiyatı siteden alır; denetim E-39)
    loadTillScope().catch(() => null),
    getDb()
      .select({
        id: s.products.id,
        name: s.products.name,
        size: s.products.size,
        categoryId: s.products.categoryId,
        category: s.categories.name,
        price: s.products.price,
        active: s.products.active,
        showOnMenu: s.products.showOnMenu,
        siteMenuId: s.products.siteMenuId,
        siteMenuSlot: s.products.siteMenuSlot,
      })
      .from(s.products)
      .innerJoin(s.categories, eq(s.categories.id, s.products.categoryId))
      .orderBy(asc(s.categories.sortOrder), asc(s.products.sortOrder), asc(s.products.id)),
    getDb().select({ id: s.categories.id, name: s.categories.name }).from(s.categories).orderBy(asc(s.categories.sortOrder), asc(s.categories.id)),
    // Bekleyen yeni ürün önerileri: aynı ad + boyda öneri varken "Panelde aç ve bağla" açmaz (önce öneri onaylanır).
    // Önerenin şubesine göre (şube ayrımı doğrulaması); öbür şubede bekleyen aynı ad + boyu eylem adsız reddeder
    currentBranchScope().then((scope) => pendingNewProposalRows(getDb(), scope)),
    // Toplu bağlamanın önizlemesi (KALANLAR §4 #11 c): ileri tarihli panel şube fiyatı olan bağsız kalemler. Okunamazsa
    // önizlemesiz (bağlamanın sonuç iletisi yine söyler)
    futurePlanGroups(getDb()).catch((e) => {
      console.error("[menu] ileri tarihli şube fiyatları okunamadı", e);
      return [];
    }),
  ]);
  const items = site.snapshot.at ? site.snapshot.items : [];
  // "Bağlantıyı kaldır"ın önizlemesi: bağ kalkınca panelde kalacak sitenin ileri tarihli şube fiyatları. Okunamazsa söz
  // yok (sonuç iletisi yine söyler)
  const kept = await sitePlansKeptOnUnlink(getDb(), rows.filter((r) => r.siteMenuId).map((r) => r.id)).catch((e) => {
    console.error("[menu] bağ kalkınca kalacak şube fiyatları okunamadı", e);
    return new Map<number, never[]>();
  });
  const dil = await istekDili();
  const unlinkPlans = Object.fromEntries([...kept].flatMap(([id, plans]) => {
    const text = keptPlansText(plans, dil);
    return text ? [[id, text] as const] : [];
  }));
  const products: MatchProduct[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    size: r.size,
    categoryId: r.categoryId,
    category: r.category,
    price: r.price,
    active: r.active,
    showOnMenu: r.showOnMenu,
    link: r.siteMenuId && r.siteMenuSlot ? { siteMenuId: r.siteMenuId, slot: r.siteMenuSlot } : null,
  }));
  // Öneri yalnız bağlı olmayan ürünlere; önce aktif ürünler (toplu açmanın sunucu denetimiyle aynı liste)
  const suggestions = unlinkedSuggestions(products, items, site.links);
  const gaps = siteGaps(items, site.links);
  // "Panelde aç ve bağla" penceresinin ön dolumu: ad, kategori tahmini, boylar ve sitenin fiyatları (denetim E-48)
  const drafts = gaps.map((g) => newFromSiteDraft(g, items, products, categories));

  return (
    <>
      <Header />
      <SiteMenuMatching
        configured={site.configured}
        state={site.state}
        snapshotAt={site.snapshot.at}
        items={items}
        products={products}
        suggestions={suggestions}
        gaps={gaps}
        drafts={drafts}
        categories={categories}
        pendingNew={pendingNew}
        planGroups={planGroups}
        unlinkPlans={unlinkPlans}
        kasa={till?.kasa ?? "Eski kasa"}
      />
    </>
  );
}
