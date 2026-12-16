import { Coffee, Globe, ShoppingBag, Store, Tags, Target, TrendingUp } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { Suspense } from "react";

import { AnchorNote } from "@/components/panel/anchor-note";
import { MonthPicker } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { SalesSourceLine } from "@/components/panel/sales-source-line";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { ButtonLink } from "@/components/ui/button";
import { PageSkeleton, Stat } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { StatBreakdown } from "@/components/ui/stat-breakdown";
import { kasaIc } from "@/lib/asilpos/kasa-adi";
import { hasFeature, siteScopeVisible } from "@/lib/branch-features";
import { ALL_BRANCHES, anaParaSubesi, kapsamKasalari, tillBranches } from "@/lib/branches";
import { canFilterUnassigned, defaultNewProductBranches, inBranchList, isUnassigned, menuBranchIds, productListScope, type ItemMembership } from "@/lib/menu/branches";
import { soldWithOnline } from "@/lib/calc/insights";
import { monthLabel, num, pct } from "@/lib/format";
import { monthKasa } from "@/lib/asilpos/kasa";
import { economicsAtPrice, productBranchPrice } from "@/lib/prices/branch-view";
import { combineTillPos } from "@/lib/prices/pos";
import { salesSourceOf } from "@/lib/sales-source";
import { siteCreateOptionForDialog } from "@/lib/site-menu/create";
import { siteMarker } from "@/lib/site-menu/view";
import { kasadaVarSayisi } from "@/server/asilpos/yerel-urunler";
import { requireAdmin } from "@/server/auth/dal";
import { urunBaglantisiCoz } from "@/server/urun-baglantisi";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadBranchPrices, loadPanelBranchProductPrices } from "@/server/data/branch-prices";
import { loadProductAliases } from "@/server/data/product-aliases";
import { availableMonths, loadModel, resolveMonth } from "@/server/data/dataset";
import { loadPriceAlerts } from "@/server/data/price-alerts";
import { posPendingSummaries } from "@/server/data/prices";
import { loadProductMemberships } from "@/server/menu/sale-items";
import { syncSiteMenuForPage } from "@/server/site-menu/sync";
import { loadSiteLinks } from "@/server/site-menu/view";

import { BaglantiTemizle } from "./baglanti-temizle";
import { productBreakdowns } from "./breakdowns";
import { menuAverages, soldProfit, soldSourceTexts } from "./logic";
import { NewProductButton, type NewProductBranches, type NewProductSite } from "./new-product";
import { PriceImpactPanel } from "./price-impact-panel";
import { CountUp, ProductsTable, StatusShare, type ProductRow } from "./products-table";

export const metadata: Metadata = { title: "Ürünler & kârlılık" };

const DESCRIPTION = "Her ürünün fiyatı, maliyeti ve kârı; ürüne dokunun, reçete kartı açılır.";
// Eski uzun açıklama: başlıktaki ⓘ "Nasıl çalışır?" (docs/planlar/ux-sade.md §8)
const MORE = "Her boy ayrı satırdır. Önerilen fiyat, maliyetin hedef orana denk geldiği KDV dahil fiyattır (5 ₺'ye yuvarlanır).";

export default function ProductsPage({ searchParams }: PageProps<"/panel/urunler">) {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Ürünler & kârlılık" path="/panel/urunler" description={DESCRIPTION} more={MORE} />
          <PageSkeleton rows={10} />
        </>
      }
    >
      <EkranKapisi path="/panel/urunler" baslik={<PageHeader title="Ürünler & kârlılık" path="/panel/urunler" description={DESCRIPTION} more={MORE} />}>
        <ProductsContent searchParams={searchParams} />
      </EkranKapisi>
    </Suspense>
  );
}

async function ProductsContent({ searchParams }: { searchParams: PageProps<"/panel/urunler">["searchParams"] }) {
  const me = await requireAdmin();
  // Derin bağlantı (AsilPOS ve Uzaktan "Asil yönetim panelinde aç": `?kalem=`, `?site=`, `?sube=`; src/lib/urun-baglantisi.ts):
  // ürünün kartına (ya da Site menüsüne) götürür; panelde olmayan kalemde liste kalır ve not çıkar
  const sp = await searchParams;
  const baglanti = await urunBaglantisiCoz(sp);
  if (baglanti.tur === "kart" || baglanti.tur === "site-menusu") redirect(baglanti.href);
  // laffogato.net menüsü: ping kaçtıysa diye site en çok beş dakikada bir sorulur; sayfa beklemez, değişen fiyat
  // ve menü durumu sonraki açılışta görünür (docs/SITE-MENU.md). Panelin kopyasında sitenin kalem açma duyurusu
  // yokken (güncellemeden sonraki ilk açılış) sayfa eşitlemeyi bekler: "Sitede de satılsın" ilk açılışta da görünür
  await syncSiteMenuForPage(after);
  // Kasada (ModPOS) değişecek fiyatlar: Fiyatlar düğmesinin rozeti (okunamazsa rozet yok); seçimin kasalarının toplamı
  // (şube kapsamı A3: "Tümü"de birden çok kasa açıkken hepsi)
  const [model, site, pos, branchPrices, memberships] = await Promise.all([
    loadModel(),
    loadSiteLinks(),
    posPendingSummaries()
      .then(combineTillPos)
      .catch(() => null),
    // Şube seçiliyken şubenin fiyatı (şube ayrımı parça 5; sitenin şube satırları, docs/FIYATLAR.md › Şube fiyatı):
    // birim kâr ve maliyet oranı şubede geçerli fiyatla, panelin fiyatı "Taban fiyat"
    currentBranchScope().then((scope) =>
      scope === ALL_BRANCHES
        ? null
        : loadBranchPrices(scope)
            .then((r) => (r.branch?.id === scope ? { name: r.branch.name, items: r.items } : null))
            .catch(() => null),
    ),
    // Hangi şubede satılıyor (Ş-E4; satış kaleminin şubeleri): liste şube kapsamlı, "Tümü"de şubeler satırda
    loadProductMemberships(),
  ]);
  // Bağsız ürünün şubedeki fiyatı (panelin satırı; Ş-E4): şube seçiliyken kâr ve oran onunla, siteye bağlıdaki gibi
  const [scope, branchList, aliases] = await Promise.all([currentBranchScope(), listBranches(), loadProductAliases()]);
  // Yeni ürünün "Hangi şubede satılacak" seçenekleri: kasası olan, ana para birimindeki şubeler (P10c: menünün fiyatı Türk
  // lirası; yabancı para birimli şube menüye alınmaz, src/lib/menu/branches.ts yabanciMenuSubesiHatasi)
  const selling = tillBranches(branchList).filter(anaParaSubesi);
  // Kasada açılmış, panelde karşılığı olmayan ürünler (HER-ÜRÜN; kasa K7): düğmenin sayacı, seçimin kasaları. Ötekilerle
  // birlikte başlar, düğmeye gelince beklenir (okunamazsa 0; reddetmez)
  // "Tümü"de ana para birimindeki kasalar (P7: yabancı para birimli şubenin kasa ürünü panele alınmaz)
  const kasadaVarSayaci = kasadaVarSayisi(kapsamKasalari(scope, branchList).map((b) => b.id));
  const panelPrices = scope === ALL_BRANCHES ? new Map<number, number>() : await loadPanelBranchProductPrices(scope).catch(() => new Map<number, number>());
  const month = resolveMonth(sp.ay, model);
  // Ş-E9 (DS-1): sitesiz şube seçiliyken site öğeleri yok (Site menüsü düğmesi, site işaretleri, Yeni ürün'ün "Müşteri
  // menüsünde de göster"i, site sözü geçen metinler). Tuzla, Marina, "Tümü" ve online kanalda bugünkü gibi
  const siteVisible = siteScopeVisible(scope, branchList);
  // Hammadde zamları (son 30 gün) ve kârı düşen ürünler; genel bakış, zil ve sabah e-postası buraya getirir
  const prices = await loadPriceAlerts(model).catch(() => null);
  // Satılan adet ModPOS + laffogato.net online: Genel bakış, Analiz, ürün kartı, dışa aktarım ve Claude aracıyla aynı sayı
  const sold = soldWithOnline(model, month);
  const st = model.settings;
  // Ayın kasası (metinler; geçiş günü boşken ve öncesinde "ModPOS", sonra "AsilPOS"; denetim E-39)
  const mk = monthKasa(month, st.asilposGecisGunu);
  const linkOf = new Map(site.links.map((l) => [l.productId, l]));
  const siteItems = site.snapshot.at ? site.snapshot.items : null;

  const kasadaVar = await kasadaVarSayaci;
  const branchName = new Map(branchList.map((b) => [b.id, b.name]));
  const NO_ITEM: ItemMembership = { saleItemId: null, bound: false, branches: [] };
  const allRows: ProductRow[] = model.products.map((pc) => {
    const qty = sold.get(pc.product.id) ?? 0;
    const link = linkOf.get(pc.product.id) ?? null;
    // Siteye bağlıda sitenin şube satırı; bağsızda panelin satırı (tabanla aynıysa ayrı gösterilmez)
    const own = link ? undefined : panelPrices.get(pc.product.id);
    const branchPrice = link ? (branchPrices ? productBranchPrice(link, branchPrices.items, pc.price) : null) : own !== undefined && Math.abs(own - pc.price) >= 0.005 ? own : null;
    const p = branchPrice !== null ? economicsAtPrice(pc, branchPrice, st) : pc;
    return {
      id: p.product.id,
      name: p.product.name,
      size: p.product.size,
      categoryId: p.product.categoryId,
      category: p.category?.name ?? "—",
      note: p.product.note,
      active: p.product.active,
      // Düzenlenen fiyat panelin (taban) fiyatı; şubenin fiyatı ayrıca (kâr ve oran onunla)
      price: pc.price,
      branchPrice: branchPrice !== null && scope !== ALL_BRANCHES ? { value: branchPrice, label: branchPrices?.name ?? branchName.get(scope) ?? scope } : null,
      net: p.net,
      commission: p.commission,
      cost: p.cost,
      totalCost: p.totalCost,
      unitProfit: p.unitProfit,
      margin: p.margin,
      costRatio: p.costRatio,
      suggestedPrice: p.suggestedPrice,
      status: p.status,
      fireRate: p.fireRate,
      fireOverridden: p.fireOverridden,
      soldQty: qty,
      monthProfit: p.unitProfit * qty,
      monthNet: p.net * qty,
      lineCount: p.lines.length,
      hasEstimate: p.lines.some((l) => l.ingredient?.isEstimate),
      // Bağlantı kapalıysa (anahtar yok) işaret yok; bağlı kalmış ürün yine gösterilir
      site: siteVisible && (site.configured || link) ? { ...siteMarker(link, siteItems), ref: link ? `${link.siteMenuId} ${link.slot}` : null } : null,
      // Sitedeki ve kasadaki ad (panelde "Çay", sitede "Tea"): aranır, adın altında görünür
      aliases: aliases.get(pc.product.id),
      // Sitesiz şube seçiliyken bağlı ürünün yazımı öbür şubelere de gider: site sözü geçmeyen "Ortak" işareti (DS-1)
      shared: !siteVisible && !!link,
      branches: (() => {
        const m = memberships.get(pc.product.id) ?? NO_ITEM;
        return { names: menuBranchIds(m).map((id) => branchName.get(id) ?? id), unassigned: isUnassigned(m) };
      })(),
    };
  });
  // Şube seçiliyken yalnız o şubenin menüsündeki ürünler ve Şubesiz ürünler (etiketiyle; geçişte hiçbir ürün listeden
  // kaybolmasın: src/lib/menu/branches.ts › inBranchList). Yalnız satılabilen şube süzer: online kanalda bugünkü gibi
  // hepsi, sitesiz şubede siteye bağlılar da. Kartlar ve tablo aynı satırlardan
  const listScope = productListScope(scope, branchList.map((b) => ({ id: b.id, kind: b.kind, active: b.active, site: hasFeature(b, "site") })));
  const rows = allRows.filter((r) => inBranchList(memberships.get(r.id) ?? NO_ITEM, listScope));
  const siteProblems = rows.filter((r) => r.site?.kind === "broken" || r.site?.kind === "missing").length;
  // Yeni ürün › "Sitede de satılsın": site bağı yoksa hiç yok; site kalem açma ucunu duyurmadıysa tek cümle (B2). Sitede
  // seçeneği bu adımda yalnız ana şube için ürün açar: başka şube seçiliyken anahtar yok, yerinde tek cümle
  // Şube seçimi artık pencerede (Hangi şubede satılacak): seçenek şube seçiciden bağımsız hesaplanır, pencere seçilen
  // şubelere göre açar ya da nedenini yazar
  const siteOption = siteCreateOptionForDialog({
    configured: site.configured,
    writesCreate: site.state.writesCreate,
    categories: site.state.siteCategories,
    homeBranch: site.state.homeBranch,
    branches: branchList,
  });
  const newBranches: NewProductBranches = {
    // Sitesiz şube seçiliyken hiçbir şube "site şubesi" sayılmaz: pencerede müşteri menüsü seçeneği ve cümlesi yok (DS-1)
    branches: selling.map((b) => ({ id: b.id, name: b.name, site: siteVisible && hasFeature(b, "site") })),
    defaults: defaultNewProductBranches(scope, selling),
    homeBranch: site.state.homeBranch,
    // P5: site kalem açmada şubeyi duyurduysa Marina'ya özel ürün sitede yalnız Marina'da açılır
    createBranches: site.configured && site.state.writesCreateBranches,
  };
  // Yeni ürünün aynı ad + boy denetimi ve kopyalama listesi bütün ürünlerden (şube kapsamı değil)
  const productOptions = allRows.map((r) => ({
    id: r.id,
    name: r.name,
    size: r.size,
    label: `${r.name} · ${r.size}`,
    categoryId: r.categoryId,
    active: r.active,
    price: r.price,
    fireOverride: r.fireOverridden ? r.fireRate : null,
  }));
  const newSite: NewProductSite | null = !siteVisible || siteOption.kind === "hidden" ? null : { option: siteOption, items: site.snapshot.items.map((i) => ({ id: i.id, name: i.name })) };
  // Satış adedinin ve brüt kârın kaynağı: online satış yalnız "Tümü"de ve online kanalda okunur; sitesiz şubede site sözü yok
  const src = soldSourceTexts(siteVisible, mk.both);

  const active = rows.filter((r) => r.active);
  const soldRows = active.filter((r) => r.soldQty > 0);
  // Brüt kâr kartı satılan reçeteli ürünlerden: reçetesi boş ürünün kârı ~cirosu kadar görünürdü (denetim E-47)
  const { profit: totalProfit, net: totalNet, noRecipe: soldNoRecipe } = soldProfit(active);
  const count = (s: ProductRow["status"]) => active.filter((r) => r.status === s).length;
  const good = count("İyi");
  const warn = count("Dikkat");
  const low = count("Düşük kâr");
  const noRecipe = count("Reçete yok");
  const categories = model.categories.map((c) => ({ id: c.id, name: c.name }));
  const ml = monthLabel(month);
  const target = num(st.hedefMaliyet * 100);
  // Menünün basit ortalaması (her ürün bir oy)
  const avg = menuAverages(active);
  // Kartlara dokununca açılan dökümler: aynı satırlardan, kartla aynı ay ve sayılar
  const bd = productBreakdowns(rows, categories, month, st.hedefMaliyet);

  return (
    <>
      <PageHeader
        path="/panel/urunler"
        title="Ürünler & kârlılık"
        description={DESCRIPTION}
        more={MORE}
        meta={<SalesSourceLine source={salesSourceOf(month, st.asilposGecisGunu, model.ds.asilposSales)} />}
        actions={
          <>
            <MonthPicker months={availableMonths(model)} value={month} />
            {siteVisible ? (
            <ButtonLink
              href="/panel/urunler/site"
              variant="secondary"
              title={
                !site.configured
                  ? "laffogato.net menü bağlantısı kurulmamış"
                  : siteProblems
                    ? `${num(siteProblems)} ürünün site bağlantısında sorun var`
                    : site.state.lastError
                      ? `Son eşitleme hatası: ${site.state.lastError}`
                      : "Ürünleri laffogato.net menüsündeki kalemlere bağlayın; fiyat ve menü durumu iki yerde aynı kalır"
              }
            >
              <Globe size={16} aria-hidden="true" /> Site menüsü
              {site.configured && (siteProblems || site.state.lastError) ? <span className="size-2 rounded-full bg-bad" aria-label="sorun var" /> : null}
            </ButtonLink>
            ) : null}
            {/* Kasada açılmış, panelde olmayan ürünler: yalnız varken (HER-ÜRÜN) */}
            {kasadaVar ? (
              <ButtonLink href="/panel/urunler/kasada" variant="secondary" title="Kasada açılmış, panelde karşılığı olmayan ürünler: panele alın ya da bağlayın">
                <Store size={16} aria-hidden="true" /> Kasada var
                <span className="-mr-1 rounded-full bg-warn-soft px-1.5 py-0.5 text-[11px] leading-4 font-semibold text-warn tabular">{num(kasadaVar)}</span>
              </ButtonLink>
            ) : null}
            {/* Toplu fiyat, kasaya (ModPOS) işle, fiyat geçmişi; kasada bekleyen varsa doğrudan o liste */}
            <ButtonLink
              href={pos?.count ? "/panel/urunler/fiyatlar?sekme=kasa" : "/panel/urunler/fiyatlar"}
              variant="secondary"
              title={pos?.count ? `Kasada (${kasaIc(pos.kasa)}) değişecek ${num(pos.count)} fiyat` : "Menü fiyatlarını toplu değiştirin; fiyat geçmişi"}
            >
              <Tags size={16} aria-hidden="true" /> Fiyatlar
              {pos?.count ? (
                <span className="-mr-1 rounded-full bg-warn-soft px-1.5 py-0.5 text-[11px] leading-4 font-semibold text-warn tabular">Kasa {num(pos.count)}</span>
              ) : null}
            </ButtonLink>
            <NewProductButton categories={categories} products={productOptions} site={newSite} branches={newBranches} />
          </>
        }
      />
      {baglanti.tur === "bulunamadi" ? (
        <>
          <BaglantiTemizle />
          <Notice tone="neutral" className="mb-6" title="Bu ürün panelde bulunamadı" text="Ürün silinmiş ya da başka şubeye taşınmış olabilir; aşağıdaki listeden arayın." />
        </>
      ) : null}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-6">
        <StatBreakdown
          title="Menüdeki ürünler"
          description={`Menüdeki ürünler kategori kategori; her boy ayrı sayılır (${bd.menuSizes}).`}
          groups={bd.menu}
          total={active.length}
          totalLabel="Menüdeki ürün"
          unit="count"
          empty="Menüde ürün yok."
        >
          <Stat icon={<Coffee />} label="Menüdeki ürün" value={<CountUp value={active.length} />} sub={`${num(model.categories.length)} kategori`} />
        </StatBreakdown>
        <StatBreakdown
          title="Hedefin dışındaki ürünler"
          description="Maliyet oranı hedefin üstünde kalan menü ürünleri, en yüksek oran önce."
          groups={bd.offTarget}
          total={warn + low}
          totalLabel="Hedefin dışında"
          unit="count"
          order="given"
          shares={false}
        >
          <Stat
            icon={<Target />}
            label="Hedefin dışında"
            value={<CountUp value={warn + low} />}
            tone={low ? "bad" : warn ? "warn" : "good"}
            info={`Hedef maliyet oranı %${target}. İyi = hedefin altında, Dikkat = hedefin 10 puan üstüne kadar, Düşük kâr = daha fazlası. Menü ortalaması: maliyet oranı ${pct(avg.costRatio)}, kâr marjı ${pct(avg.margin)} (basit ortalama, her ürün bir oy).`}
            sub={`Hedef %${target} · menü ort. ${pct(avg.costRatio)}`}
          >
            <StatusShare
              parts={[
                { status: "İyi", count: good },
                { status: "Dikkat", count: warn },
                { status: "Düşük kâr", count: low },
                { status: "Reçete yok", count: noRecipe },
              ]}
            />
          </Stat>
        </StatBreakdown>
        <StatBreakdown
          title={`${ml} satılan çeşit`}
          description={`${ml} ${src.inReport} bir menü ürünüyle eşleşen satırlar; her ürün ve boy bir çeşit. Eşleşmeyen satış satırları sayılmaz.`}
          groups={bd.sold}
          total={soldRows.length}
          totalLabel="Satılan çeşit"
          totalDisplay={bd.soldTotal}
          unit="count"
          order="given"
          shares={false}
          empty="Bu ay eşleşen satış yok."
        >
          <Stat
            icon={<ShoppingBag />}
            label={`${ml} satılan çeşit`}
            value={<CountUp value={soldRows.length} />}
            sub={`${num(soldRows.reduce((a, r) => a + r.soldQty, 0))} adet`}
          />
        </StatBreakdown>
        <StatBreakdown
          title={`${ml} brüt kâr`}
          description={`Eşleşen reçeteli ürünlerin birim kârı × satılan adet (${src.kasaPlus}), kategori kategori (KDV ve komisyon düşülmüş). Eşleşmeyen satış satırları ve reçetesi boş ürünler dahil değil.`}
          groups={bd.profit}
          total={totalProfit}
          totalLabel="Brüt kâr"
          order="given"
          shares={!bd.profitHasLoss}
          empty="Bu ay eşleşen satış yok."
        >
          <Stat
            icon={<TrendingUp />}
            label={`${ml} brüt kâr`}
            value={<CountUp value={totalProfit} suffix=" ₺" />}
            tone={totalProfit < 0 ? "bad" : "default"}
            info={`Eşleşen ürünler: ${src.inReport} bir ürünle eşleşen satırların birim kâr × adet toplamı. Eşleşmeyen satırlar ve reçetesi boş ürünler dahil değildir. Ağırlıklı marj = brüt kâr ÷ net ciro (çok satan ürün daha çok sayılır); menünün basit ortalama marjı ${pct(avg.margin)}.`}
            sub={
              soldNoRecipe.length
                ? `${totalNet ? `Marj ${pct(totalProfit / totalNet)} · ` : ""}reçetesiz ${num(soldNoRecipe.length)} ürün hariç`
                : totalNet
                  ? `Ağırlıklı marj ${pct(totalProfit / totalNet)}`
                  : "Satış yok"
            }
          />
        </StatBreakdown>
      </div>
      {prices && prices.impacts.length ? <PriceImpactPanel
          changes={prices.changes}
          impacts={prices.impacts}
          target={st.hedefMaliyet}
          month={month}
          loss={prices.loss}
          salesMissing={salesSourceOf(month, st.asilposGecisGunu, model.ds.asilposSales).missing}
          siteVisible={siteVisible}
        /> : (
        // Kart yalnız zam varken çizilir; çapalı bağlantı (Yardım, zil, sabah e-postası: #zamlar) kısa satıra iner (UI-08)
        <AnchorNote id="zamlar" className="mb-6">
          {prices ? "Hammadde zamları: son 30 günde maliyeti artan ürün şu an yok." : "Hammadde zamları okunamadı; sayfayı yenileyin."}
        </AnchorNote>
      )}
      {/* Süzgeçler (?ara, ?kategori, ?boy, ?durum, ?pasif, ?sirala, ?goster) tablonun içinde adresten okunur; ⌘K
          paleti ve genel bakış bağlantıları aynı adları kullanır. Sunucuya yeniden gidilmez. */}
      <ProductsTable
        rows={rows}
        categories={categories}
        month={month}
        monthLabel={ml}
        target={st.hedefMaliyet}
        siteConfigured={siteVisible && site.configured}
        siteVisible={siteVisible}
        kasa={mk.both}
        newSite={newSite}
        newBranches={newBranches}
        allProducts={productOptions}
        branchColumn={listScope.kind === "all"}
        unassignedFilter={canFilterUnassigned(me.role)}
      />
    </>
  );
}
