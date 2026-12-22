import { ArrowLeft, Store } from "lucide-react";
import type { Metadata } from "next";
import { after } from "next/server";
import { Suspense, type ReactNode } from "react";

import { PageHeader } from "@/components/panel/page-header";
import { PosChecklist } from "@/components/panel/pos-checklist";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, PageSkeleton } from "@/components/ui/misc";
import { SegmentedLinks } from "@/components/ui/segmented";
import { latestSalesMonth } from "@/lib/calc/insights";
import { dateTimeTR, money } from "@/lib/format";
import { salesBasis } from "@/lib/calc/price-loss";
import type { KasaName } from "@/lib/asilpos/kasa";
import { CHANNEL_NO_TILL } from "@/lib/branches";
import type { BulkRow } from "@/lib/prices/bulk";
import { todayTR } from "@/lib/reminders";
import { salesSourceOf } from "@/lib/sales-source";
import { siteMarker } from "@/lib/site-menu/view";
import { HOME_BRANCH_ID } from "@/lib/prices/branch";
import { acikAdres, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requireAdmin } from "@/server/auth/dal";
import { listBranches } from "@/server/branches";
import { currentBranchScope } from "@/server/branch-scope";
import { loadModel } from "@/server/data/dataset";
import { loadBranchBulk, loadBranchPriceHistory, loadBranchPrices, loadOldPriceReport, loadPanelBranchPrices, pickBranch, type BranchPriceHistoryRow } from "@/server/data/branch-prices";
import { loadProductAliases } from "@/server/data/product-aliases";
import { loadPosChecklist, loadPriceHistory, loadRecentPosMarks, posPendingSummary } from "@/server/data/prices";
import { loadTillScopes } from "@/server/data/till-scope";
import { loadPinRecord } from "@/server/prices/pin";
import { syncSiteMenuForPage } from "@/server/site-menu/sync";
import { loadSiteLinks } from "@/server/site-menu/view";

import { BranchPrices } from "./branch-prices";
import { BulkEditor } from "./bulk-editor";
import { siteSearchText, tabHref, tabOf, type FiyatlarTab } from "./logic";
import { OldPriceReportView } from "./old-price-report";
import { PriceHistory } from "./price-history";
import { RecentPosMarks } from "./recent-marks";

export const metadata: Metadata = { title: "Fiyatlar" };
// Toplu değişiklik ve geri alması siteye bağlı ürünleri tek tek yazar (en çok 40 sn; batch.ts): bu sayfanın sunucu
// eylemleri sayfanın süresini kullanır
export const maxDuration = 60;

const TITLE = "Fiyatlar";
const DESCRIPTION = "Menü fiyatlarını toplu değiştirin; kasada değiştirdiklerinizi işaretleyin.";
// Eski uzun açıklama: başlıktaki ⓘ "Nasıl çalışır?" (docs/planlar/ux-sade.md §8)
const MORE = "Kasada elle değiştirdiğiniz fiyatları Kasaya işle'de işaretleyin. Her fiyat değişikliği Geçmiş'te kalır.";
/** AsilPOS'a geçiş gününden itibaren (denetim E-39): siteye bağlı ürünün fiyatını AsilPOS siteden alır */
const MORE_ASILPOS =
  "AsilPOS siteye bağlı ürünlerin fiyatını siteden alır, bağlı olmayanlar Kasaya işle'de. Her fiyat değişikliği Geçmiş'te kalır.";

/** "Tümü"de şubelerin kasası farklıyken (karma): metin şubenin kasasına göre */
const MORE_MIXED =
  "AsilPOS siteye bağlı ürünlerin fiyatını siteden alır; öteki kasada değiştirdiklerinizi Kasaya işle'de işaretleyin. Her fiyat değişikliği Geçmiş'te kalır.";

/** `urunlerAcik`: Ürünler ekranı kişiye açık mı (şubelerle sınırlı yöneticide kapalı olabilir: düğme kalkar); yüklenirken çizili */
function Header({ tabs, kasa = "Eski kasa", urunlerAcik = true }: { tabs?: ReactNode; kasa?: KasaName | null; urunlerAcik?: boolean }) {
  return (
    <PageHeader
      path="/panel/urunler/fiyatlar"
      title={TITLE}
      description={DESCRIPTION}
      more={kasa === null ? MORE_MIXED : kasa === "AsilPOS" ? MORE_ASILPOS : MORE}
      actions={
        urunlerAcik ? (
          <ButtonLink href="/panel/urunler" variant="ghost" size="sm">
            <ArrowLeft size={16} aria-hidden="true" /> Ürünler
          </ButtonLink>
        ) : undefined
      }
      tabs={tabs}
    />
  );
}

export default function PricesPage({ searchParams }: PageProps<"/panel/urunler/fiyatlar">) {
  return (
    <Suspense
      fallback={
        <>
          <Header />
          <PageSkeleton rows={8} />
        </>
      }
    >
      <EkranKapisi path="/panel/urunler/fiyatlar" baslik={<PageHeader path="/panel/urunler/fiyatlar" title={TITLE} description={DESCRIPTION} />}>
        <PricesContent searchParams={searchParams} />
      </EkranKapisi>
    </Suspense>
  );
}

/** Toplu sekmede süzgeçler adreste kalır (Ürün listesinden gelen bağlantı); öteki sekmelere taşınmaz */
function bulkQuery(sp: Record<string, string | string[] | undefined>): string {
  const keep = new URLSearchParams();
  for (const k of ["kategori", "boy", "ara", "pasif"]) {
    const v = sp[k];
    if (typeof v === "string" && v) keep.set(k, v);
  }
  return keep.toString();
}

/** Ürünler'in alt ekranı (docs/FIYATLAR.md); yalnız yönetici. Her sekme yalnız kendi verisini okur */
async function PricesContent({ searchParams }: { searchParams: PageProps<"/panel/urunler/fiyatlar">["searchParams"] }) {
  const me = await requireAdmin("sube");
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): taban fiyat ve fiyat geçmişi bütün Türk lirası şubelerinindir, yalnız hepsi onunsa; kendi
  // şubesinin fiyatı ve kasası (Kasaya işle, Şube fiyatı, Eski fiyattan satılanlar) hep açık
  const ortak = yoneticiSubeyiGorur(me, null);
  const sp = await searchParams;
  const istenen = tabOf(sp.sekme);
  const tab: FiyatlarTab = !ortak && (istenen === "toplu" || istenen === "gecmis") ? "sube" : istenen;
  // Bugünün kasaları: AsilPOS gününde Kasaya işle'de yalnız siteye bağlı olmayan ürünler (denetim E-39). Kasa şube
  // başınadır (şube kapsamı A3): tek şubede onun kasası, "Tümü"de birden çok kasa açıkken her kasa ayrı liste
  const tills = await loadTillScopes();
  // Online kanal seçiliyken kasa yok (boş liste; şube ayrımı): metinler ModPOS'a göre, Kasaya işle "Bu kanalın kasası ve stoğu yok" der
  const scope = tills[0] ?? { kasa: "Eski kasa" as KasaName };
  // Başlığın açıklaması: "Tümü"de kasalar farklıysa (karma) ilk kasanın kipine göre değil, nötr metin
  const headerKasa: KasaName | null = tills.length > 1 && tills.some((t) => t.kasa !== scope.kasa) ? null : scope.kasa;
  const pending = (await Promise.all(tills.map((t) => posPendingSummary(t)))).reduce((n, p) => n + p.count, 0);
  const options: { value: FiyatlarTab; label: string; href: string; count?: number }[] = [
    { value: "toplu", label: "Toplu değiştir", href: tabHref("toplu", tab === "toplu" ? bulkQuery(sp) : undefined) },
    // Sayı yalnız kasada bekleyen varken (boş listede "0" yazmasın)
    { value: "kasa", label: "Kasaya işle", href: tabHref("kasa"), count: pending || undefined },
    { value: "gecmis", label: "Geçmiş", href: tabHref("gecmis") },
    // Şube fiyatı (docs/FIYATLAR.md › Şube fiyatı): şubenin kendi fiyatları ve AsilPOS'ta uygulanıp uygulanmadığı
    { value: "sube", label: "Şube fiyatı", href: tabHref("sube") },
    { value: "eski", label: "Eski fiyattan satılanlar", href: tabHref("eski") },
  ];
  const acikSekmeler = ortak ? options : options.filter((o) => o.value !== "toplu" && o.value !== "gecmis");
  const header = <Header kasa={headerKasa} urunlerAcik={acikAdres(me, "/panel/urunler") !== null} tabs={<SegmentedLinks label="Fiyatlar" value={tab} options={acikSekmeler} />} />;

  if (tab === "kasa") {
    const now = new Date();
    const [lists, marks] = await Promise.all([Promise.all(tills.map((t) => loadPosChecklist(t))), loadRecentPosMarks({ days: 14, now, tills })]);
    return (
      <>
        {header}
        <div className="space-y-4 lg:space-y-6">
          {tills.length ? null : <EmptyState title={CHANNEL_NO_TILL} description="Kasaya işle şubelerin kasasınındır; soldan bir şube ya da Tümü'nü seçin." />}
          {tills.map((t, i) => (
            <PosChecklist key={t.branchId} siteAcik={acikAdres(me, "/panel/urunler/site") !== null} items={lists[i]} kasa={t.kasa} branchId={t.branchId} branchName={t.name} />
          ))}
          <RecentPosMarks marks={marks} now={now.toISOString()} />
        </div>
      </>
    );
  }
  if (tab === "sube" || tab === "eski") {
    const now = new Date();
    // Şube panelin seçicisinden (şube kapsamı C P2-5): seçici `?sube=`'yi çereze benimsetip adresten düşürür, sayfa adresi
    // okumaz; önceden sekmenin `&sube=` bağlantısı bir an sonra ilk şubeye geri dönüyordu. Sol menüde hangi şube seçiliyse o
    // (Tuzla dahil); "Tümü"de Tuzla
    const chosen = await currentBranchScope();
    const data = tab === "sube" ? await loadBranchPrices(chosen, now, { aliases: true }) : null;
    // Bağsız kalemler (Ş-E4; satırın sahibi panel): şubenin menüsündeki siteye bağlı olmayan ürünler; okunamazsa kart yok
    const panelItems = data?.branch ? await loadPanelBranchPrices(data.branch.id, now).catch(() => null) : null;
    // Şubenin son sabitlemesi (Bugünkü fiyatları bu şubeye sabitle; Tuzla'da yok); okunamazsa "Geri al" görünmez
    const pin = data?.branch && !data.branch.home ? await loadPinRecord(data.branch.id).catch(() => null) : null;
    // Tuzla'nın zamanlı fiyatı yürürlüğe girmiş ama panele gelmemiş kalem varsa (sabitleme onu bekletir) site yanıttan
    // sonra sorulur (en çok beş dakikada bir): sonraki açılışta kalem sabitlenebilir
    if (data?.branch && !data.branch.home && data.items.some((i) => i.homeAhead)) await syncSiteMenuForPage(after);
    const report = tab === "eski" ? await loadOldPriceReport(chosen, now) : null;
    const ctx = data?.ctx ?? report!.ctx;
    const branch = pickBranch(ctx.branches, chosen);
    // İki şube olunca seçici (Tuzla ve Marina hep görünür): bağlantı panelin seçimini değiştirir
    const picker =
      ctx.branches.length > 1 && branch ? (
        <SegmentedLinks label="Şube" value={branch.id} options={ctx.branches.map((b) => ({ value: b.id, label: b.name, href: `${tabHref(tab)}&sube=${b.id}` }))} />
      ) : null;
    return (
      <>
        {header}
        <div className="space-y-4 lg:space-y-6">
          {picker}
          {data ? (
            data.branch ? (
              <BranchPrices
                ctx={data.ctx}
                branch={data.branch}
                items={data.items}
                panelItems={panelItems}
                now={now.toISOString()}
                pin={pin}
                kasa={tills.find((t) => t.branchId === data.branch!.id)?.kasa ?? scope.kasa}
              />
            ) : (
              <EmptyState title="Şube yok" description="Şube fiyatı açık bir şubede yazılır (Ayarlar › Şubeler)." />
            )
          ) : (
            <OldPriceReportView report={report!} />
          )}
        </div>
      </>
    );
  }
  if (tab === "gecmis") {
    // Şube fiyatları ürün fiyatı geçmişinde yok (sitede): ayrı kartta, seçili şubenin (Tümü'de hepsi; şube kapsamı C P2-8).
    // Okunamazsa kart görünmez
    const [history, branchRows] = await Promise.all([loadPriceHistory({ limit: 500 }), currentBranchScope().then((b) => loadBranchPriceHistory(b).catch(() => []))]);
    return (
      <>
        {header}
        <div className="space-y-4 lg:space-y-6">
          <PriceHistory rows={history.rows} products={history.products} kasa={scope.kasa} />
          {branchRows.length ? <BranchPriceHistory rows={branchRows} /> : null}
        </div>
      </>
    );
  }

  const [model, site, bulk, chosenBranch, branchList, aliases] = await Promise.all([
    loadModel(),
    loadSiteLinks(),
    loadBranchBulk(),
    currentBranchScope(),
    listBranches(),
    loadProductAliases(),
  ]);
  // Toplu değiştir'in boş Şube seçimi Tuzla'dır (taban): adı şube kaydından, sabit yazılmaz
  const homeBranchName = branchList.find((b) => b.id === HOME_BRANCH_ID)?.name ?? "Ana şube";
  // Toplu değiştir'in Şube seçimi panelin seçimiyle açılır (Marina seçiliyken Marina'nın fiyatı; "Tümü"de taban)
  const branchBulk = bulk ? { ...bulk, defaultBranch: bulk.branches.some((b) => b.id === chosenBranch) ? chosenBranch : "", homeName: homeBranchName } : null;
  // "Aylık etki": zam etkisiyle aynı dayanak (son satış ayı, standart aya ölçekli; price-loss.ts salesBasis)
  const month = latestSalesMonth(model);
  const sb = month ? salesBasis(model, month) : null;
  const linkOf = new Map(site.links.map((l) => [l.productId, l]));
  const items = site.snapshot.at ? site.snapshot.items : null;
  const rows: BulkRow[] = model.products.map((p) => {
    const link = linkOf.get(p.product.id) ?? null;
    // Ürün listesindeki işaretle aynı (bağlantı kuruluysa bağlı olmayan da "Bağlı değil"): arama aynı ürünleri bulsun
    const marker = site.configured || link ? siteMarker(link, items) : null;
    return {
      id: p.product.id,
      name: p.product.name,
      size: p.product.size,
      categoryId: p.product.categoryId,
      category: p.category?.name ?? "—",
      active: p.product.active,
      price: p.price,
      cost: p.cost,
      suggestedPrice: p.suggestedPrice,
      site: link && marker ? marker.kind : null,
      note: p.product.note,
      siteText: siteSearchText(marker),
      // Sitedeki ve kasadaki ad: arama "tea" ile Çay'ı bulur, satırda ikinci ad (Ürün listesiyle aynı arama)
      aliases: aliases.get(p.product.id),
      monthlyQty: sb?.perMonth.get(p.product.id) ?? 0,
      siteMenuId: link?.siteMenuId ?? null,
      siteMenuSlot: link?.slot ?? null,
    };
  });
  const st = model.settings;
  return (
    <>
      {header}
      <BulkEditor
        rows={rows}
        categories={model.categories.map((c) => ({ id: c.id, name: c.name }))}
        settings={{ kdv: st.kdv, komisyon: st.komisyon, kartOrani: st.kartOrani, hedefMaliyet: st.hedefMaliyet }}
        siteConfigured={site.configured}
        basis={sb?.basis ?? null}
        // Satış verisi yokken ne yapılacağı ayın kaynağından (bugünün ayı; docs/planlar/ux-sade.md §10)
        salesMissing={salesSourceOf(todayTR().slice(0, 7), st.asilposGecisGunu, model.ds.asilposSales).missing}
        kasa={scope.kasa}
        // Şube seçimi yalnız site şube fiyatını duyurduysa (writes.branchPrice) ve yazılabilen şube varsa
        branchPrice={branchBulk}
      />
    </>
  );
}

/** Fiyatlar › Geçmiş'in şube fiyatı kartı (sitedeki şube fiyatı satırları, yeni önce; şube kapsamı C P2-8) */
function BranchPriceHistory({ rows }: { rows: BranchPriceHistoryRow[] }) {
  return (
    <Card>
      <CardHeader icon={<Store />} title="Şube fiyatları" description="Sitedeki şube fiyatı kayıtları, yeni önce; geçerlilik anından itibaren o şubede uygulanır." />
      <ul className="divide-y divide-line border-t border-line">
        {rows.map((r) => (
          <li key={r.key} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-5 py-2.5">
            <span className="min-w-0 text-sm text-ink">
              <span className="font-medium break-words">{r.name}</span>
              <span className="text-ink-mute"> · {r.branch}</span>
            </span>
            <span className="text-sm text-ink tabular">
              {r.price === null ? "M tabandan" : money(r.price)}
              {r.priceL ? ` · L ${money(r.priceL)}` : ""}
            </span>
            <span className="w-full text-xs text-ink-mute">{dateTimeTR(r.effectiveFrom)} itibarıyla</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
