import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { Suspense } from "react";

import { Yukleniyor } from "@/components/dil/yukleniyor";
import { PageHeader } from "@/components/panel/page-header";
import { KapaliEkran, tipKapisi } from "@/components/panel/tip-kapisi";
import { ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { adresParcasi } from "@/lib/adres-parcasi";
import { hasFeature, siteScopeVisible } from "@/lib/branch-features";
import { ALL_BRANCHES, anaParaSubesi, tillBranches, tumuMu } from "@/lib/branches";
import { productSalesHistory, soldWithOnline } from "@/lib/calc/insights";
import { monthLabel } from "@/lib/format";
import { datasetIngredientCategories } from "@/lib/ingredient-lists";
import { urunKartiSubeleri, yabanciSubeFiyati } from "@/lib/menu/branches";
import { gorselKaynagi, kasaGorseli, siteGorselAdresi, siteKoku } from "@/lib/menu/urun-gorseli";
import { subeParaBirimi } from "@/lib/para";
import { branchPriceAt, defaultEffectiveFrom, HOME_BRANCH_ID } from "@/lib/prices/branch";
import { productBranchPrice } from "@/lib/prices/branch-view";
import { productDeleteBlocker } from "@/lib/product-delete";
import { existingSiteRows, siteCreateOption, siteFaceFor } from "@/lib/site-menu/create";
import { LAST_BRANCH_TEXT, LISTED_UNSUPPORTED, ownPricedBranches, planListed } from "@/lib/site-menu/listed";
import { keptPlansText } from "@/lib/site-menu/link-prices";
import { suggestLinks } from "@/lib/site-menu/names";
import type { SiteBranchPrice, SiteMenuItem } from "@/lib/site-menu/schema";
import { fromMinor } from "@/lib/site-menu/slot";
import { soldOutWhen } from "@/lib/site-menu/sold-out";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { availableMonths, loadModel, resolveMonth } from "@/server/data/dataset";
import { loadBranchPrices } from "@/server/data/branch-prices";
import { soldOutNoteFor } from "@/server/data/menu-status";
import { loadPriceAlerts } from "@/server/data/price-alerts";
import { loadProductPriceHistory } from "@/server/data/prices";
import { productHistoryCounts } from "@/server/data/product-history";
import { loadRecipeVersions } from "@/server/data/recipe-versions";
import { getDb } from "@/server/db";
import { istekDili } from "@/server/dil";
import { karmaSiteBlock, loadItemBranchesForProduct, sitePlansKeptOnUnlink } from "@/server/menu/sale-items";
import { linkPricePreview } from "@/server/site-menu/link-prices";
import { readBranchPrices, syncSiteMenuForPage } from "@/server/site-menu/sync";
import { loadSiteLinks } from "@/server/site-menu/view";
import { siteUrl } from "@/server/site-link";

import type { ProductBranchesInfo } from "./branches-card";
import type { ProductMenuInfo } from "./menu-card";
import { RecipeEditor } from "./recipe-editor";

export const metadata: Metadata = { title: "Reçete kartı" };
// "Sitede aç ve bağla" ve "Siteye bağla" bu sayfanın sunucu eylemleriyle siteye birkaç kez gider (her biri en çok
// 8 sn; bağlanırken şube fiyatı, geri alması ve yeniden okuma dahil en kötü durum ~50 sn, docs/SUBE.md).
// `maxDuration` bilerek yok (tests/sayfa-suresi.test.ts)

export default function RecipePage({ params, searchParams }: PageProps<"/panel/urunler/[id]">) {
  return (
    <Suspense fallback={<RecipeSkeleton />}>
      <RecipeContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** Yüklenirken reçete kartının iki sütunlu iskeleti (telefonda özet üstte); geri bağlantısı hemen kullanılabilir */
function RecipeSkeleton() {
  return (
    <>
      <PageHeader
        path="/panel/urunler"
        title="Reçete kartı"
        actions={
          <ButtonLink href="/panel/urunler" variant="ghost" size="sm">
            <ArrowLeft size={16} /> Ürünler
          </ButtonLink>
        }
      />
      <Yukleniyor className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <div className="space-y-2.5 rounded-card bg-panel p-5">
            <div className="mb-4 flex items-center gap-3">
              <Skeleton className="size-9 rounded-full bg-surface" />
              <Skeleton className="h-9 w-56 bg-surface" />
            </div>
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="size-9 shrink-0 bg-surface" />
                <Skeleton className="h-11 flex-1 bg-surface/70" />
              </div>
            ))}
          </div>
          <Skeleton className="h-56 rounded-card" />
        </div>
        <div className="order-first space-y-3 rounded-card bg-panel p-5 lg:order-none">
          <Skeleton className="h-10 w-44 bg-surface" />
          <Skeleton className="h-52 rounded-card bg-surface" />
          <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3">
            <Skeleton className="h-9 rounded-full bg-surface" />
            <Skeleton className="h-9 rounded-full bg-surface" />
          </div>
          <Skeleton className="h-10 rounded-full bg-surface" />
          <Skeleton className="h-32 rounded-card bg-surface/70" />
        </div>
      </Yukleniyor>
    </>
  );
}

async function RecipeContent({
  params,
  searchParams,
}: {
  params: PageProps<"/panel/urunler/[id]">["params"];
  searchParams: PageProps<"/panel/urunler/[id]">["searchParams"];
}) {
  await requireAdmin("isletme");
  const { id } = await params;
  const adres = adresParcasi(id);
  // Ekranın para birimi kapısı (P3; src/lib/ekran-para.ts): Türk lirası olmayan şubede kart kapalı (site eşitlemesi de
  // başlamaz)
  const kapali = await tipKapisi(`/panel/urunler/${encodeURIComponent(adres)}`, { admin: true });
  if (kapali) {
    return <KapaliEkran path={`/panel/urunler/${encodeURIComponent(adres)}`} baslik={<PageHeader path="/panel/urunler" title="Reçete kartı" />} kart={kapali} />;
  }
  // laffogato.net menüsü en çok beş dakikada bir (Ürünler sayfasıyla aynı kural; sayfa beklemez, yalnız sitenin kalem
  // açma duyurusu panelin kopyasında yokken bekler: "Sitede aç ve bağla" ilk açılışta da görünür)
  await syncSiteMenuForPage(after);
  const sp = await searchParams;
  // Şube listesi modele bağlı değil: modelle aynı anda okunur (G1-2; önceden ürünün okumalarından sonra sırayla bekleniyordu)
  const branchListP = listBranches();
  // Ürün bulunamazsa (404) beklenmeden kalır: işlenmemiş ret sayılmasın; hata aşağıdaki await'te yine fırlar
  branchListP.catch(() => {});
  const [model, siteLinks, scope] = await Promise.all([loadModel(), loadSiteLinks(), currentBranchScope()]);
  const product = model.productById.get(Number(id));
  if (!product) notFound();
  const link = siteLinks.links.find((l) => l.productId === product.id) ?? null;
  // Şube seçiliyken şubenin kendi fiyatı (şube ayrımı parça 5): kartta kutudaki fiyat "Taban fiyat", şubenin fiyatı ve
  // o fiyatla birim kâr ayrıca; okunamazsa yok. Menü kartının şube fiyatı satırları da (bağlı üründe) şimdi başlar
  const branchPricesP = link && !tumuMu(scope) ? loadBranchPrices(scope).catch(() => null) : null;
  const branchPriceRowsP = link ? readBranchPrices().catch(() => null) : null;
  const branchPrices = await branchPricesP;
  const branchPriceValue = branchPrices?.branch?.id === scope ? productBranchPrice(link, branchPrices.items, product.price) : null;
  const siteItems = siteLinks.snapshot.at ? siteLinks.snapshot.items : [];
  const pc = model.computeProduct(product);
  const month = resolveMonth(sp.ay, model);
  // Fiyat geçmişi kartı (son 20 değişiklik ve kasanın durumu) okunamazsa kart görünmez, reçete kartı açılır
  // Siparişler ekranının Tükenenler kartıyla kapatıldıysa kim ve ne zaman (dalga 10 §2.1; okunamazsa not yok)
  const [prices, priceHistory, soldOut, counts, recipeHistory] = await Promise.all([
    loadPriceAlerts(model).catch(() => null),
    loadProductPriceHistory(product.id).catch(() => null),
    soldOutNoteFor(link?.siteMenuId ?? null).catch(() => null),
    // Silme engelinin sayıları eylemin sayacından, bütün şubelerden (şube kapsamı C P2-6): şubenin modeli Marina
    // seçiliyken Tuzla'nın zayisini görmüyordu. Okunamazsa kart düğmeyi açık bırakır, eylem yine veritabanından sayar
    productHistoryCounts({ id: product.id, siteMenuId: link?.siteMenuId ?? null, siteMenuSlot: link?.slot ?? null }).catch(() => null),
    // Reçete geçmişi (son 30 değişiklik); okunamazsa kart görünmez
    loadRecipeVersions(product.id).catch(() => null),
  ]);
  const impact = prices?.impacts.find((i) => i.productId === product.id) ?? null;
  // Satıldığı şubeler (Ş-E4): satış kaleminin şubeleri ve şubedeki fiyat. Bağsız kalemde panelin şube satırları; bağlı
  // kalemde sitenin şube fiyatı kopyası (ana şubede taban). Okunamazsa kart görünmez
  const branchList = await branchListP;
  // Ş-E9 (DS-1): sitesiz şube seçiliyken site kartı, "Sitede aç ve bağla", "Müşteri menüsünde de göster" ve site sözü
  // geçen bildirim cümleleri yok. Tuzla, Marina, "Tümü" ve online kanalda bugünkü gibi
  const siteVisible = siteScopeVisible(scope, branchList);
  const branchesInfoP = productBranchesInfo(product.id, link?.siteMenuId ?? null, {
    branchList,
    siteVisible,
    // P5: "Müşteri menüsünde de göster" (ana şube dışındaki site şubesi) yalnız site şube şube yazımı duyurduysa
    listed: siteVisible && siteLinks.configured && siteLinks.state.writesListed,
    homeBranch: siteLinks.state.homeBranch,
    siteItem: link ? (siteItems.find((i) => i.id === link.siteMenuId) ?? null) : null,
  }).catch(() => null);
  const branchPriceRows = (await branchPriceRowsP)?.rows ?? [];
  // Menüde (P10): menüden kaldır / geri koy, müşteriye görünen ad, menü kategorisi. Bağlı üründe yalnız site öğeleri
  // görünürken (sitesiz kapsamda bağlı ürünün menüsü burada değişmez); bağsız üründe her kapsamda (site yokken de).
  // Okunamazsa kart görünmez
  const menuInfoP = productMenuInfo(product, link, {
    siteVisible,
    configured: siteLinks.configured,
    state: siteLinks.state,
    branchList,
    siteItem: link ? (siteItems.find((i) => i.id === link.siteMenuId) ?? null) : null,
    branchPriceRows,
    categories: model.categories,
  }).catch(() => null);
  // Satıldığı şubeler ve Menüde kartları aynı anda (ikisi de yalnız okur)
  const [branchesInfo, menuInfo] = await Promise.all([branchesInfoP, menuInfoP]);

  // Satılan adet ModPOS + laffogato.net online: Ürünler, Genel bakış ve Claude aracının (panelAdresi) sayısıyla aynı
  const history = productSalesHistory(model, product.id).map((h) => ({ ...h, label: monthLabel(h.month) }));
  // Silme engeli (src/lib/product-delete.ts; eylem aynı kuralı veritabanından yeniden sayar): kart silmek yerine pasif
  // yapmayı önerir. Fiyat geçmişinin ilk 20 satırı yeter: bir değişiklik bile engeldir
  const deleteBlocker = counts ? productDeleteBlocker(counts) : null;
  const siblings = model.products
    .filter((p) => p.product.name === product.name)
    .map((p) => ({ id: p.product.id, size: p.product.size }));
  // "Sitede aç ve bağla" (docs/SITE-MENU.md › Var olan ürünü sitede açmak): bağlı değilken ve site bağı kuruluyken;
  // koşullar Yeni ürün'ün "Sitede de satılsın"ıyla aynı (siteCreateOption), ek olarak aynı adın satırlarından hiçbiri
  // bağlı olmamalı. Eylem hepsini yeniden denetler
  const openRows = !link && siteLinks.configured ? existingSiteRows(product, model.products.map((p) => p.product)) : [];
  const linkedIds = new Set(siteLinks.links.map((l) => l.productId));
  // P5: site şubeyle açmayı duyurduysa ürün, menüsünde olduğu site şubelerinde açılır (Marina'ya özel ürün yalnız
  // Marina'da; eylem aynı kuralla, src/server/site-menu/create.ts › openExistingSiteProduct); şube seçiciden bağımsız
  const memberSite =
    siteLinks.state.writesCreateBranches && branchesInfo
      ? branchesInfo.branches.filter((b) => b.member && b.onMenu && branchList.some((x) => x.id === b.id && hasFeature(x, "site"))).map((b) => b.id)
      : [];
  const memberFace = memberSite.length ? siteFaceFor(memberSite, branchList, siteLinks.state.homeBranch) : null;
  const baseOption =
    openRows.length && !openRows.some((r) => linkedIds.has(r.productId))
      ? siteCreateOption({
          configured: true,
          writesCreate: siteLinks.state.writesCreate,
          categories: siteLinks.state.siteCategories,
          homeBranch: siteLinks.state.homeBranch,
          scope: memberFace ? ALL_BRANCHES : scope,
          branches: branchList,
        })
      : null;
  const openOption = baseOption?.kind === "available" && memberFace && (memberFace.others.length || !memberFace.home) ? { ...baseOption, face: memberFace } : baseOption;
  // Karma şubesinin menüsündeki bağsız ürün siteye bağlanmaz (tasarım §4.2 madde 4): seçenek kapalı, nedeni yazılı;
  // eylem siteye istek göndermeden aynı denetimi yapar. Okunamazsa seçenek açık kalır, eylem yine reddeder
  const karma = openOption && openOption.kind === "available" ? await karmaSiteBlock(getDb(), { productIds: openRows.map((r) => r.productId) }).catch(() => []) : [];
  // Bağlama önizlemesi (KALANLAR §4 #11): ana şubenin elle fiyatı ve kalkacak ileri tarihli şube fiyatları. Okunamazsa
  // önizleme yok, bağlama yine kendi denetimini yapar
  const linkPrices = !link && siteVisible && siteLinks.configured ? await linkPricePreview(getDb(), product.id, siteLinks.state.homeBranch).catch(() => null) : null;
  // Bağlıyken "Bağlantıyı kaldır"ın önizlemesi: panelde kalacak sitenin ileri tarihli şube fiyatları. Okunamazsa söz yok
  // (bağlantıyı kaldırmanın sonuç iletisi yine söyler)
  const unlinkPlans = link && siteVisible ? keptPlansText((await sitePlansKeptOnUnlink(getDb(), [product.id]).catch(() => new Map())).get(product.id) ?? [], await istekDili()) : null;
  const openOnSite =
    openOption && openOption.kind !== "hidden"
      ? { option: openOption, rows: openRows, items: siteItems.map((i) => ({ id: i.id, name: i.name })), karma: karma.length ? karma.join(" ve ") : null }
      : null;
  const usedIds = new Set(pc.lines.map((l) => l.item.ingredientId));
  const ingredients = model.ds.ingredients
    .filter((i) => i.active || usedIds.has(i.id))
    .map((i) => ({
      id: i.id,
      name: i.name,
      unit: i.unit,
      category: i.category,
      unitCost: model.unitCost.get(i.id) ?? 0,
      vatRate: i.vatRate,
      isEstimate: i.isEstimate,
      priceSource: i.priceSource,
    }));

  return (
    <RecipeEditor
      // Yalnızca ürün değişince baştan kurulur: kayıttan sonra sayfa yeniden çizilmez (sekme, deneme fiyatı korunur);
      // editör alanları kaydedilen biçime kendisi getirir
      key={product.id}
      product={{
        id: product.id,
        name: product.name,
        size: product.size,
        categoryId: product.categoryId,
        price: product.price,
        fireOverride: product.fireOverride,
        note: product.note,
        active: product.active,
        showOnMenu: product.showOnMenu,
      }}
      items={pc.lines.map((l) => ({
        ingredientId: l.item.ingredientId,
        qty: l.item.qty,
        qtyExpr: l.item.qtyExpr,
        note: l.item.note,
      }))}
      categories={model.categories.map((c) => ({ id: c.id, name: c.name }))}
      ingredientCategories={datasetIngredientCategories(model.ds)}
      ingredients={ingredients}
      settings={model.settings}
      soldQty={soldWithOnline(model, month).get(product.id) ?? 0}
      month={month}
      months={availableMonths(model)}
      monthLabel={monthLabel(month)}
      history={history}
      deleteBlocker={deleteBlocker}
      siblings={siblings}
      site={
        siteVisible
          ? {
              configured: siteLinks.configured,
              link: link ? { siteMenuId: link.siteMenuId, slot: link.slot } : null,
              item: link ? (siteItems.find((i) => i.id === link.siteMenuId) ?? null) : null,
              snapshotAt: siteLinks.snapshot.at,
              lastError: siteLinks.state.lastError,
              // "Sitedeki adı" (docs/SITE-MENU.md › Sitedeki ad): site yazma ucunda adı duyurduysa
              renameOk: siteLinks.configured && siteLinks.state.writesName,
              open: openOnSite,
              linkPrices,
              unlinkPlans,
              // Bağlı değilse ada göre öneri (yalnız gösterilir; bağlamak yöneticinin)
              suggestion:
                !link && siteLinks.configured
                  ? (suggestLinks([{ id: product.id, name: product.name, size: product.size, price: product.price }], siteItems, siteLinks.links)[0] ?? null)
                  : null,
            }
          : null
      }
      // Sitesiz şube seçiliyken bağlı ürün: kayıt öbür şubelere de gider; kart yan etkiyi site sözü geçmeden söyler (DS-1)
      shared={!siteVisible && !!link}
      priceHistory={priceHistory}
      branches={branchesInfo}
      menu={menuInfo}
      branchPrice={branchPriceValue !== null && branchPrices?.branch ? { value: branchPriceValue, label: branchPrices.branch.name } : null}
      recipeHistory={recipeHistory}
      soldOutNote={soldOut ? `${soldOut.staff ? "Personel tükendi yaptı" : "Siparişler ekranında tükendi yapıldı"} · ${soldOut.by} ${soldOutWhen(soldOut.at, new Date())}` : null}
      priceImpact={
        impact
          ? {
              costBefore: impact.costBefore,
              costAfter: impact.costAfter,
              ratioBefore: impact.ratioBefore,
              ratioAfter: impact.ratioAfter,
              suggestedPrice: impact.suggestedPrice,
              basis: impact.basis,
              needsPrice: impact.needsPrice,
              acknowledged: impact.acknowledged,
              drivers: impact.drivers.map((d) => ({ name: d.name, pct: d.pct })),
              // Zammın bu üründen ayda götürdüğü kâr (son satış ayıyla; satış verisi yoksa cümle yok)
              monthly: impact.monthly,
              monthlyQty: impact.monthlyQty,
              lossBasis: prices?.loss.basis ? { month: prices.loss.basis.month, scale: prices.loss.basis.scale } : null,
            }
          : null
      }
    />
  );
}

/** Menüden kaldırılmış üründe şube şube satış değişmez (P10) */
const REMOVED_BRANCHES_TEXT = "Ürün menüden kaldırılmış: önce Menüye geri koyun; ürün eski şubelerinde döner.";

/** Ürün kartının "Satıldığı şubeler" kartının verisi; kalemi yoksa ya da satırı okunamazsa null */
async function productBranchesInfo(
  productId: number,
  siteMenuId: string | null,
  ctx: { branchList: Awaited<ReturnType<typeof listBranches>>; siteVisible: boolean; listed: boolean; homeBranch: string | null; siteItem: { branches?: string[]; archived?: boolean } | null },
): Promise<ProductBranchesInfo | null> {
  const { branchList } = ctx;
  const item = await loadItemBranchesForProduct(productId);
  if (!item || !item.base || item.archived) return null;
  const now = new Date();
  const t = now.getTime();
  const base = { M: fromMinor(item.base.priceMinor), L: fromMinor(item.base.priceMinorL) };
  // Yabancı para birimli şube yalnız kalem orada menüdeyse (P10c; menüye alınmaz, çıkarılabilir)
  const selling = urunKartiSubeleri(tillBranches(branchList), item.branches);
  // Bağlı kalemde şube fiyatı sitenin satırıdır (Fiyatlar › Şube fiyatı'nın kopyası); ana şubede taban
  const siteRows = item.bound && siteMenuId ? await Promise.all(selling.filter((b) => b.id !== HOME_BRANCH_ID).map((b) => loadBranchPrices(b.id, now).catch(() => null))) : [];
  // P5: bağlı kalemde ana şube dışındaki site şubesinin "Müşteri menüsünde de göster"i (site `writes.listed` duyurduysa
  // ve kopyada kalemin şubeleri varsa); işaret kopyadaki `branches`'tan (sitenin dediği), satır da onu izler
  const customer = item.bound && ctx.listed && ctx.homeBranch && ctx.siteItem?.branches ? { home: ctx.homeBranch, branches: ctx.siteItem.branches } : null;
  const homeName = branchList.find((b) => b.id === ctx.homeBranch)?.name ?? null;
  return {
    productId,
    saleItemId: item.id,
    name: item.name,
    bound: item.bound,
    siteVisible: ctx.siteVisible,
    customerSwitch: customer !== null,
    // P10: menüden kaldırılmış kalemde şubeler değişmez (bağlıda sitenin kopyası)
    removed: item.bound ? ctx.siteItem?.archived === true : item.removed,
    homeName,
    base,
    defaultEffective: defaultEffectiveFrom(now),
    now: now.toISOString(),
    branches: selling.map((b) => {
      const row = item.branches.find((r) => r.branchId === b.id) ?? null;
      // Yabancı para birimli şubede lira tabanı fiyat değildir; alan yalnız orada eklenir
      let para = anaParaSubesi(b) ? undefined : subeParaBirimi(b);
      let price: ProductBranchesInfo["branches"][number]["price"] = null;
      let rows: ProductBranchesInfo["branches"][number]["rows"] = [];
      if (item.bound) {
        if (b.id === HOME_BRANCH_ID) price = { ...base, from: null };
        else {
          const okunan = siteRows.find((r) => r?.branch?.id === b.id);
          const site = okunan?.items.find((i) => i.id === siteMenuId);
          // Sitenin satırı okunamadı ya da şube fiyatlarının kopyası henüz alınmadı: fiyat bilinmiyor, "girilmemiş" denmez
          if (!site || (para && !okunan?.ctx.rowsAt)) para = undefined;
          else price = para ? yabanciSubeFiyati(site.base.L > 0, site.rows, t) : { M: site.current.M, L: site.current.L, from: site.current.from };
        }
      } else {
        rows = item.prices.filter((p) => p.branchId === b.id).map((p) => ({ priceMinor: p.priceMinor, priceMinorL: p.priceMinorL, effectiveFrom: p.effectiveFrom }));
        const p = branchPriceAt(item.base!, rows, t);
        price = !row ? null : para ? yabanciSubeFiyati(base.L > 0, rows, t) : { M: fromMinor(p.priceMinor), L: fromMinor(p.priceMinorL), from: p.from };
      }
      const switchable = customer !== null && b.id !== customer.home && hasFeature(b, "site");
      return {
        id: b.id,
        name: b.name,
        member: row !== null,
        onMenu: row?.onMenu ?? false,
        customerMenu: row?.customerMenu ?? false,
        // Sitenin dediği (kopyadaki `branches`): anahtar bunu gösterir
        customerListed: switchable ? customer.branches.includes(b.id) : null,
        price,
        rows,
        ...(para ? { para } : {}),
      };
    }),
  };
}

/**
 * Ürün kartının "Menüde" kartının verisi (P10). Bağlı üründe ad, kategori ve menüden kaldırılma sitenin kopyasından
 * (önce sitede yazılır), düğmeler sitenin duyurduğu yazımlarla açılır; bağsız üründe satış kaleminin adı, panelin
 * kategorisi ve panelin kaydı. Sitesiz kapsamda bağlı ürün için ve satış kalemi yoksa null
 */
async function productMenuInfo(
  product: { id: number; name: string },
  link: { siteMenuId: string } | null,
  ctx: {
    siteVisible: boolean;
    configured: boolean;
    state: {
      writesArchive: boolean;
      writesName: boolean;
      writesCategory: boolean;
      writesListed: boolean;
      homeBranch: string | null;
      siteCategories: { key: string; label: string }[];
    };
    branchList: Awaited<ReturnType<typeof listBranches>>;
    siteItem: SiteMenuItem | null;
    /** Sitenin şube fiyatı kopyası (fiyat bağı kuralı); bağsız üründe boş */
    branchPriceRows: readonly SiteBranchPrice[];
    categories: readonly { id: number; name: string }[];
  },
): Promise<ProductMenuInfo | null> {
  if (link && !ctx.siteVisible) return null;
  const item = await loadItemBranchesForProduct(product.id);
  if (!item || item.archived) return null;
  // Yabancı para birimli şube yalnız kalem orada menüdeyse (P10c; menüye alınmaz, çıkarılabilir)
  const selling = urunKartiSubeleri(tillBranches(ctx.branchList), item.branches);
  const branchNames = selling
    .filter((b) => item.branches.some((r) => r.branchId === b.id && r.onMenu))
    .map((b) => b.name)
    .join(" ve ");
  const home = ctx.state.homeBranch;
  const site = siteUrl();
  // Kasadaki görsel (7 Ara): elle verilen, yoksa bağlı üründe sitenin görseli (src/lib/menu/urun-gorseli.ts)
  const siteImage = link ? siteGorselAdresi(ctx.siteItem?.image, site) : null;
  const image = {
    url: kasaGorseli({ imageUrl: item.imageUrl, siteMenuId: link?.siteMenuId ?? null }, siteImage),
    source: gorselKaynagi({ imageUrl: item.imageUrl, siteMenuId: link?.siteMenuId ?? null }, siteImage),
    siteImage,
    siteHost: siteKoku(site) ? new URL(site).host : "laffogato.net",
  };
  if (!link) {
    const sellingIds = selling.filter((b) => item.branches.some((r) => r.branchId === b.id && r.onMenu)).map((b) => b.id);
    return {
      productId: product.id,
      name: product.name,
      bound: false,
      removed: item.removed,
      branchNames,
      // Tek şubeden kaldır (bağsız): panelin kaydı, her açık şubede (sitesiz şube dahil)
      branches: selling.map((b) => {
        const on = sellingIds.includes(b.id);
        // Son şube (P10): kalem hiçbir şubede kalmazdı; eylem (setSaleItemBranches) aynısını reddeder
        const last = on && sellingIds.length === 1;
        return { id: b.id, name: b.name, home: b.id === home, selling: on, reason: item.removed ? REMOVED_BRANCHES_TEXT : last ? LAST_BRANCH_TEXT : null };
      }),
      displayName: item.name,
      categoryLabel: ctx.categories.find((c) => c.id === item.categoryId)?.name ?? "",
      image,
      site: null,
    };
  }
  const si = ctx.siteItem;
  // Tek şubeden kaldır (bağlı): sitenin şubeleri, önce sitede (`listed`); kural planListed'in (eylem aynısını yeniden sorar)
  const names = Object.fromEntries(ctx.branchList.map((b) => [b.id, b.name]));
  // Fiyat bağı kuralı (P10): kendi geçerli fiyatı olan şubeler sitenin şube fiyatı kopyasından (eylem aynısını yeniden okur)
  const ownPriced = si ? ownPricedBranches(si, ctx.branchPriceRows, home, Date.now()) : [];
  const listedOff = !ctx.configured
    ? "Site bağlantısı kurulmamış: siteye bağlı ürünün şubeleri buradan değişmez."
    : !ctx.state.writesListed || !home
      ? LISTED_UNSUPPORTED
      : null;
  const siteBranches = selling
    .filter((b) => hasFeature(b, "site"))
    .map((b) => {
      const on = si?.branches ? si.branches.includes(b.id) : item.branches.some((r) => r.branchId === b.id && r.onMenu);
      let reason = listedOff;
      if (!reason) {
        const plan = planListed({ item: si, branch: b.id, listed: !on, homeBranch: home, writesListed: true, names, ownPriced });
        if (plan.kind === "refuse") reason = plan.error;
      }
      return { id: b.id, name: b.name, home: b.id === home, selling: on, reason };
    });
  return {
    productId: product.id,
    name: product.name,
    bound: true,
    removed: si?.archived === true,
    siteClosed: si !== null && si.archived !== true && si.onMenu === false,
    branchNames,
    branches: siteBranches,
    displayName: si?.name || item.name,
    categoryLabel: si ? si.categoryLabel || (ctx.state.siteCategories.find((c) => c.key === si.categoryKey)?.label ?? si.categoryKey) : "",
    image,
    site: {
      configured: ctx.configured,
      siteMenuId: link.siteMenuId,
      categoryKey: si?.categoryKey ?? "",
      archiveOk: ctx.state.writesArchive && si !== null,
      renameOk: ctx.state.writesName && si !== null,
      categoryOk: ctx.state.writesCategory && si !== null,
      categories: ctx.state.siteCategories,
    },
  };
}
