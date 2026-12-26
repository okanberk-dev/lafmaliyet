import { and, eq, gte, isNotNull, isNull, lte } from "drizzle-orm";
import { Banknote, CreditCard, ShoppingBag, TrendingUp, Unlink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { BranchChooser } from "@/components/panel/branch-chooser";
import { MonthPicker } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { SayfaParasi } from "@/components/panel/para-sayfasi";
import { SalesSourceLine } from "@/components/panel/sales-source-line";
import { SayfaIsYeri } from "@/components/panel/sayfa-is-yeri";
import { EkranKapisi } from "@/components/panel/tip-kapisi";
import { GrowthPill, PageSkeleton, Stat } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { ParaStatBreakdown } from "@/components/ui/stat-breakdown";
import { isAnaAdmin } from "@/lib/asil-yonetici";
import { type BranchRow, DEFAULT_BRANCH_ID, toplamaSubeleri, tumuMu } from "@/lib/branches";
import { IADE_NET_KEY } from "@/lib/calc/engine";
import { COST_INCOMPLETE_TEXT, COST_INCOMPLETE_TITLE, listDaysText } from "@/lib/calc/insights";
import { asilposListPart, manualOf } from "@/lib/cash-month";
import { RECIPE_COST_NOTE } from "@/lib/constants";
import { monthLabel, num, pct, type ParaBicimi } from "@/lib/format";
import { commonListText, dayRangeTR, asilposMonthNotes, asilposMonthStatus, type AsilposMonthNotes, type GelirGiderIadesi } from "@/lib/asilpos/sales";
import { monthSource } from "@/lib/asilpos/switch";
import { posFromOf, salesFroms, switchDayFor } from "@/lib/pos/tills";
import { addDays, dayAblativeTR, todayTR } from "@/lib/reminders";
import { newFromSiteDraft, type NewFromSiteDraft } from "@/lib/site-menu/new-product";
import { siteGaps } from "@/lib/site-menu/names";
import type { SiteMenuItem } from "@/lib/site-menu/schema";
import { salesSourceOf, type SalesSourceKind } from "@/lib/sales-source";
import { isTuruOf } from "@/lib/sube-tipi";
import { kdvHaricNotu, subeYeri, yabanciKartKomisyonu, yabanciParada } from "@/lib/yabanci-rapor";
import { yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { konsolSubeYolu, panelden } from "@/lib/yonetim-host";
import { requireAdmin } from "@/server/auth/dal";
import { currentBranchScope, currentWriteBranch, paraBranchWhere, selectedBranchRow } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { availableMonths, loadModel, resolveMonth } from "@/server/data/dataset";
import { loadProductAliases } from "@/server/data/product-aliases";
import { pendingNewProposalRows } from "@/server/data/recipe-requests";
import { getDb, schema as s } from "@/server/db";
import { hazirBaslik, magazaDili } from "@/server/dil";
import { satislarSayfaBasligi } from "@/server/magaza-basligi";
import { seciliPara } from "@/server/para";
import { loadSiteLinks } from "@/server/site-menu/view";

import { karisikMagazaAdedi, salesBreakdowns } from "./breakdowns";
import { MagazaSatisBasligi, MagazaSatislari } from "./magaza-satislari";
import { salesSiteBound } from "./match-info";
import { MatchInfoBody } from "./match-info-tip";
import { CountUp, LegacyListNote, MatchCoverage, MonthInfoForm, SalesTable, type ProductOption, type SalesRow } from "./sales-client";
import { YabanciSatisTablosu, type YabanciSatisSatiri } from "./yabanci-satislar";

/** Şube yurt dışı mağazasıysa o: Satışlar'ı MagazaSatislari çizer, başlığı mağaza ekranlarının dilinde. Öbür şubelerde ve "Tümü"de null, başlık Türkçe */
const magazaOlan = (sube: BranchRow | null): BranchRow | null =>
  sube?.kind === "fiziksel" && yabanciParada(sube.currency) && isTuruOf(sube.businessType) === "perakende" ? sube : null;

export async function generateMetadata(): Promise<Metadata> {
  const magaza = magazaOlan(await selectedBranchRow().catch(() => null));
  return magaza ? hazirBaslik(await satislarSayfaBasligi(magaza)) : { title: "Satışlar" };
}

/**
 * Açıklama ayın satış kaynağına göre (docs/planlar/ux-sade.md §8, §10; src/lib/sales-source.ts). ModPOS bağlantısı
 * gelince (bugün hiçbir ay) dördüncü cümle kendiliğinden kullanılır
 */
const DESCRIPTION: Record<SalesSourceKind, string> = {
  "modpos-rapor": "Eski kasa dönemi: ürün listesi salt okunur; eşleşmeyen ürünleri bağlayın.",
  asilpos: "AsilPOS'un gün sonları her gece gelir; eşleşmeyen ürünleri bağlayın.",
  gecis: "Geçiş ayı: önce eski kasa listesi (salt okunur), sonra AsilPOS; eşleşmeyenleri bağlayın.",
  "modpos-baglanti": "Eski kasa bağlantısından kendiliğinden gelir; eşleşmeyen ürünleri bağlayın.",
};

/** Eski uzun açıklamalar: başlıktaki ⓘ "Nasıl çalışır?", kaynağa göre (docs/ASILPOS.md › Günlük satış) */
const MORE: Record<SalesSourceKind, string> = {
  "modpos-rapor": `Daha önce yüklenen eski kasa listesi durur. Her POS ürünü menüdeki bir ürünle eşleştirilir; eşleştirmeler hatırlanır. ${RECIPE_COST_NOTE}`,
  asilpos: `Her POS ürünü menüdeki bir ürünle eşleştirilir; eşleştirmeler hatırlanır. ${RECIPE_COST_NOTE}`,
  gecis: `Geçiş gününden önceki günler eski kasa listesinden, sonrası AsilPOS'tan. Eşleştirmeler hatırlanır. ${RECIPE_COST_NOTE}`,
  "modpos-baglanti": `Her POS ürünü menüdeki bir ürünle eşleştirilir; eşleştirmeler hatırlanır. ${RECIPE_COST_NOTE}`,
};

export default function SalesPage({ searchParams }: PageProps<"/panel/satislar">) {
  return (
    <Suspense fallback={<PageSkeleton rows={10} />}>
      <BaslikliSayfa searchParams={searchParams} />
    </Suspense>
  );
}

/** Ayın satırları okunurken görünen başlık seçili şubeninki: dış iskelet şubeyi ve dili bilmez, yazısızdır (docs/DIL.md › Çizim kuralları) */
async function BaslikliSayfa({ searchParams }: { searchParams: PageProps<"/panel/satislar">["searchParams"] }) {
  const magaza = magazaOlan(await selectedBranchRow());
  const dil = magaza && (await magazaDili(magaza));
  const baslik = dil ? (
    <div lang={dil}>
      <MagazaSatisBasligi dil={dil} />
    </div>
  ) : (
    <PageHeader title="Satışlar" path="/panel/satislar" description={DESCRIPTION["modpos-rapor"]} more={MORE["modpos-rapor"]} />
  );
  return (
    <Suspense
      fallback={
        <>
          {baslik}
          <PageSkeleton rows={10} />
        </>
      }
    >
      <EkranKapisi path="/panel/satislar" baslik={baslik}>
        {/* İstemci bileşenleri (sayaç, ay bilgisi, satır penceresi) tutarı sayfanın para birimiyle yazar (P10a) */}
        <SayfaParasi>
          <SayfaIsYeri>
            <SalesContent searchParams={searchParams} />
          </SayfaIsYeri>
        </SayfaParasi>
      </EkranKapisi>
    </Suspense>
  );
}

async function SalesContent({ searchParams }: { searchParams: PageProps<"/panel/satislar">["searchParams"] }) {
  const me = await requireAdmin("sube");
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): ürün eşleştirme ad hafızasına ve ürün kataloğuna yazar, ikisi de bütün Türk lirası
  // şubelerinin; yalnız hepsi onunsa. Ay bilgisi ve elle satır kendi şubesine
  const eslestirilir = yoneticiSubeyiGorur(me, null);
  // Seçili şubenin para birimi (P10a): yabancı para birimli şubede ayrı görünüm (YabanciSatislar), Türkiye'de Türk lirası
  const para = await seciliPara();
  if (yabanciParada(para.birim)) return <YabanciSatislar searchParams={searchParams} para={para} anaAdmin={isAnaAdmin(me)} />;
  const sp = await searchParams;
  const [model, mappings] = await Promise.all([
    // para-ağacı: Türkiye görünümü; motorun bilgi metinleri (bordro, yemek kartı, komisyon) Türk lirasıyla, yabancı şube YabanciSatislar'a gider
    loadModel(),
    eslestirilir ? getDb().select().from(s.posMappings) : [],
  ]);
  const month = resolveMonth(sp.ay, model);
  const sales = model.monthSales(month);
  const info = model.monthInfo.get(month);
  // Süren ayda yüklenmiş listenin son günü ve liste kasa raporlarından kısaysa dönemi (sales-coverage.ts)
  const today = todayTR();
  // AsilPOS'a geçiş günü seçiliyse ayın kaynağı (src/lib/asilpos/sales.ts); seçilmediyse ya da ay ondan önceyse null ve
  // sayfa bugünkü gibi: AsilPOS'un deneme günleri burada hiç görünmez
  const switchDay = model.settings.asilposGecisGunu;
  const asilpos = switchDay
    ? (model.ds.asilposSales?.months.find((m) => m.month === month) ?? asilposMonthStatus({ month, switchDay, today, modpos: null, asilpos: null }))
    : null;
  // Ayın satış kaynağı: başlığın açıklaması ve altındaki satır (docs/planlar/ux-sade.md §10)
  const source = salesSourceOf(month, switchDay, model.ds.asilposSales);
  // Geçiş ayında listenin kapsadığı son gün: en çok geçiş gününden önceki gün
  const lastModpos = switchDay ? addDays(switchDay, -1) : null;
  const listPeriod = sales.lines.length ? model.listPeriod(month) : null;
  const common = model.ds.commonLists?.find((c) => c.month === month) ?? null;

  const [writeId, scope, branches] = await Promise.all([currentWriteBranch(), currentBranchScope(), listBranches()]);
  // Eşleştirme penceresinin site seçenekleri: yalnız görünümde siteye bağlı bir şube varsa (siteBagli; satılan işletmede
  // e-ticaret yok, "site" sözü hiç çıkmaz). Satırın site kalemi, o ayın ürünsüz AsilPOS günlerinden (kalemin kimliği ve boyu;
  // perakende kimliği taşıyan mağaza satırı sayılmaz: siteden açılan ürüne bağlanmaz)
  const siteBound = eslestirilir && salesSiteBound(scope, branches);
  const siteByName = new Map<string, { siteMenuId: string; slot: "M" | "L" | null }>();
  if (siteBound) {
    const d = s.posDailySales;
    const siteRows = await getDb()
      .selectDistinct({ posName: d.posName, siteMenuId: d.siteMenuId, slot: d.slot })
      .from(d)
      .where(and(gte(d.date, `${month}-01`), lte(d.date, `${month}-31`), isNull(d.productId), eq(d.isService, false), isNull(d.perakendeKimligi), isNotNull(d.siteMenuId), paraBranchWhere(d.branchId, scope, branches)));
    for (const r of siteRows) if (r.siteMenuId && !siteByName.has(r.posName)) siteByName.set(r.posName, { siteMenuId: r.siteMenuId, slot: r.slot });
  }
  // Sitedeki ve kasadaki ad ("tea" → Çay): ürün seçicide aranır ve görünür
  const aliases = await loadProductAliases();
  const products: ProductOption[] = model.products.map((p) => ({
    id: p.product.id,
    name: p.product.name,
    size: p.product.size,
    category: p.category?.name ?? "",
    cost: p.cost,
    price: p.price,
    active: p.product.active,
    aliases: aliases.get(p.product.id),
  }));
  const rows: SalesRow[] = sales.lines.map((l) => ({
    id: l.line.id,
    asilposDays: l.line.asilpos?.days ?? null,
    posName: l.line.posName,
    qty: l.line.qty,
    revenue: l.line.revenue,
    productId: l.line.productId,
    productLabel: l.product ? `${l.product.product.name} · ${l.product.product.size}` : null,
    isService: l.line.isService,
    matched: l.matched,
    noRecipe: l.noRecipe,
    legacy: l.legacy,
    // Mağaza ürünü (PN07): bütün günleri perakende kimlikli; eşleşmeyen sayılmaz, panelin ürününe bağlanmaz. Yalnız doğruyken
    ...(l.perakende ? { perakende: true as const } : {}),
    // Karışık satırın (eşleşmeyende kalan) kimlikli adedi: eşleştirilince bağlanmaz, ayrı mağaza ürünü satırı olur
    ...(karisikMagazaAdedi(l) !== null ? { magazaAdet: karisikMagazaAdedi(l)! } : {}),
    siteMenuId: l.line.asilpos && !l.matched && !l.line.isService ? (siteByName.get(l.line.posName)?.siteMenuId ?? null) : null,
    siteSlot: l.line.asilpos && !l.matched && !l.line.isService ? (siteByName.get(l.line.posName)?.slot ?? null) : null,
    unitCost: l.unitCost,
    net: l.net,
    cost: l.cost,
    commission: l.commission,
    grossProfit: l.grossProfit,
    margin: l.margin,
    note: l.line.note,
    avgPrice: l.line.qty ? l.line.revenue / l.line.qty : 0,
    menuPrice: l.product?.price ?? null,
    // AsilPOS satırının indirimden önceki liste değeri ve eki (Faz 2); ModPOS satırında yok
    gross: l.line.gross ?? null,
    isAddon: l.line.isAddon ?? false,
  }));
  const unmatched = sales.unmatched.length;
  const mappingList = mappings.map((m) => ({ posName: m.posName, productId: m.productId, isService: m.isService, legacy: m.legacy, updatedAt: m.updatedAt }));
  const categories = model.categories.map((c) => ({ id: c.id, name: c.name }));
  // "Panelde ürün aç (siteden)": sitenin kalemi ve ön doldurulmuş taslağı (ad, kategori tahmini, panelde bağlısı olmayan
  // fiyatlar; Ürünler › Site menüsü'ndeki gibi, son çekmedeki kopyadan: siteye gidilmez). Kalemin her yuvası panelde bağlıysa
  // taslak yok, seçenek çıkmaz. Bağlantı kurulmamışsa (anahtar yok) seçenek yok
  const siteItems: Record<string, { item: SiteMenuItem; draft: NewFromSiteDraft }> = {};
  const wanted = new Set([...siteByName.values()].map((v) => v.siteMenuId));
  if (siteBound && wanted.size) {
    const view = await loadSiteLinks();
    const items = view.configured && view.snapshot.at ? view.snapshot.items : [];
    const draftProducts = model.products.map((p) => ({
      name: p.product.name,
      size: p.product.size,
      categoryId: p.product.categoryId,
      link: p.product.siteMenuId && p.product.siteMenuSlot ? { siteMenuId: p.product.siteMenuId, slot: p.product.siteMenuSlot } : null,
    }));
    for (const gap of siteGaps(items, view.links)) if (wanted.has(gap.item.id)) siteItems[gap.item.id] = { item: gap.item, draft: newFromSiteDraft(gap, items, draftProducts, categories) };
  }
  // Bekleyen yeni ürün önerileri: aynı ad + boyda öneri varken ürün açılmaz (önce Onaylar'da onaylanır)
  const pendingNew = eslestirilir ? await pendingNewProposalRows(getDb(), scope) : [];
  // Formda yalnız elle yazılanlar; kasa raporlarından gelenler formda "Kasadan" olarak ayrıca gösterilir. Form şubenin ay
  // satırını düzenler, Tümü'nün toplamını değil (toplam forma yazılıp kaydedilseydi öteki şubenin cirosu iki kez
  // sayılırdı; denetim 13 Kasım HM-02). "Tümü"de birden çok kasa açıkken form çizilmez, şube sorulur (aşağıda); tek kasada
  // o kasanın
  // Bandın metinleri; "Tümü"de birden çok kasa kasa raporunu bekliyorsa şube şube
  // Önceki gün iadeli ayda (PN05) bandın net cirosu Gelir-gider'in NET CİRO satırından (tek kaynak); iadesiz ayda okunmaz
  const ggIade = asilpos?.iadeler ? gelirGiderIadesi(model, month) : undefined;
  // para-ağacı: AsilPOS ve eski kasa (ModPOS) denetim metinleri Türkiye şubelerinin; yabancı şubede AsilPOS gün kabulü P12
  const notes = asilpos && switchDay ? asilposMonthNotes(asilpos, switchDay, (id) => branches.find((b) => b.id === id)?.name ?? id, ggIade) : null;
  const formInfo = info?.byBranch ? info.byBranch[writeId] : info;
  // Birden çok kasanın toplamıyken form hangi şubeye yazdığını adıyla söyler; liste ↔ POS kutusu çıkmaz (liste bütün
  // şubelerin, POS cirosu yalnız yazılan şubenin olurdu)
  const formBranch = model.ds.monthTotalsLocked ? (branches.find((b) => b.id === writeId)?.name ?? writeId) : null;
  // Online kanal seçili: kanalın kasa satışı yok, liste ve ay bilgisi yazılmaz (sunucu da reddeder, formBranch "sales")
  const channel = branches.find((b) => b.id === scope && b.kind !== "fiziksel") ?? null;
  // Elle satırın yazılabileceği şubeler (docs/SUBE.md › Yazarken hangi şube): tek şubede o şube; "Tümü"de açık kasalar,
  // ayı AsilPOS'tan gelen şube hariç. Birden çoksa form şubeyi sorar, varsayılan yok
  // "Tümü"de ana para birimindeki kasalar (P4)
  const tills = channel ? [] : tumuMu(scope) ? toplamaSubeleri(branches) : branches.filter((b) => b.id === scope);
  // Ayı AsilPOS'tan gelen şube (çok şube: her kasa kendi geçiş günüyle) yazılamaz
  const writable = tills
    .filter((b) => monthSource(month, switchDayFor(model.ds.posSwitchDays ?? {}, b.id)) !== "asilpos")
    .map((b) => ({ id: b.id, name: b.name }));
  const infoValues = {
    openDays: manualOf(formInfo, "openDays"),
    posRevenue: manualOf(formInfo, "posRevenue"),
    discounts: manualOf(formInfo, "discounts"),
    offRevenue: manualOf(formInfo, "offRevenue"),
    cardShare: manualOf(formInfo, "cardShare"),
    note: formInfo?.note ?? null,
  };
  // Bir ürüne ya da HİZMET'e bağlanmış satırların ciro payı (kalanın maliyeti tahmini)
  const assignedRevenue = rows.reduce((a, r) => a + (r.matched || r.isService ? r.revenue : 0), 0);
  const coverage = sales.revenue ? assignedRevenue / sales.revenue : 0;
  // Kartların dökümü (karta dokununca açılan pencere): aynı ay satırlarından, yeni sorgu yok
  // para-ağacı: dökümler ürün kataloğu, reçete maliyeti ve POS komisyonuyla (Türk lirası); yabancı şubede çizilmez
  const breakdown = salesBreakdowns(sales, model.settingsAt(month), month, model.cardShareOf(month).rate, model.salesPosCommission(month), model.salesCommissionIsPnl(month) ? { bankShare: model.bankShareOf(month).rate } : null);
  const label = monthLabel(month);
  // ModPOS listesinin satırları (AsilPOS'un ay toplamları ayrı); AsilPOS ayında sayılmayan listenin satırları
  const modposLines = asilpos?.source === "asilpos" ? (asilpos.modpos?.lines ?? 0) : rows.filter((r) => r.asilposDays === null).length;
  // Tablodaki AsilPOS satırları (geçiş ayında kartın metinleri iki kaynağı ayrı söyler)
  const asilposLines = rows.filter((r) => r.asilposDays !== null).length;
  // Yüklü listenin son günü (notun "… tarihine kadar"ı): yazılan şubeninki: kendi kaydı (writeCoverage; ay yoksa ayın
  // tamamı), Marina'nın listesinin günü (asilpos.modpos) ya da son yazanın ortak kaydı değil. Yazılan şubenin listesi yoksa
  // geçiş gününden sonra AsilPOS'un şubesinin listesi, öncesinde görünümün kapsamı. "Tümü"de birden çok şubeye yazılabiliyorsa
  // tek bir gün (Tuzla'nınki) gösterilmez, satır sayısı bütün şubelerin
  const writeHasList = sales.lines.some((l) => !l.line.asilpos && (l.line.branchId ?? DEFAULT_BRANCH_ID) === writeId);
  const coveredThrough =
    writable.length > 1
      ? null
      : writeHasList
        ? (model.ds.writeCoverage?.[month] ?? null)
        : asilpos
          ? (asilpos.modpos?.through ?? null)
          : (model.ds.salesCoverage?.find((c) => c.month === month)?.through ?? null);

  return (
    <>
      <PageHeader
        title="Satışlar"
        path="/panel/satislar"
        description={DESCRIPTION[source.kind]}
        more={MORE[source.kind]}
        meta={<SalesSourceLine source={source} />}
        actions={<MonthPicker months={availableMonths(model)} value={month} />}
      />

      {notes ? <AsilposBand notes={notes} source={asilpos!.source} /> : null}
      {/* "Tümü"nün dönemi şubelerin en kısa listesiyle (bulgu 62): kısaltan şube adıyla */}
      {common ? <Notice tone="neutral" size="sm" title="Tümü'de satışlar şubelerin ortak döneminden" text={commonListText(month, common.branch, common.through)} /> : null}
      {/* Reçeteli eşleşme yok: tahmini satırların maliyeti 0 sayıldı (EX1 PR 13; rakam değişmez) */}
      {sales.costIncomplete ? <Notice tone="warn" risk="para" size="sm" title={COST_INCOMPLETE_TITLE} text={COST_INCOMPLETE_TEXT} /> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-6">
        <ParaStatBreakdown
          birim={para.birim}
          title={`${label} cirosu`}
          description="Ciro (KDV dahil), kategori kategori; eşleşmeyen ve HİZMET satırları ayrı bölümde."
          groups={breakdown.revenue}
          total={sales.revenue}
          totalLabel="Ciro (KDV dahil)"
          empty="Bu ay satış yok."
        >
          <Stat
            icon={<Banknote />}
            label="Ciro (KDV dahil)"
            value={<CountUp value={sales.revenue} />}
            sub={`Net ${para.tl(sales.net)} · POS komisyonu ${para.tl(sales.commission)}`}
          />
        </ParaStatBreakdown>
        <ParaStatBreakdown
          birim={para.birim}
          title={`${label} brüt kâr`}
          description={`Net ciro − malzeme + ambalaj − POS komisyonu (KDV hariç, kira ve personel öncesi).${
            sales.net ? ` Marj ${pct(sales.margin)} (brüt kâr ÷ net ciro), maliyet oranı ${pct(sales.cost / sales.net)}.` : ""
          }`}
          groups={breakdown.grossProfit}
          total={sales.grossProfit}
          totalLabel="Brüt kâr"
          order="given"
          shares={false}
          empty="Bu ay satış yok."
        >
          <Stat
            icon={<TrendingUp />}
            label="Brüt kâr"
            value={<CountUp value={sales.grossProfit} />}
            tone={sales.grossProfit < 0 ? "bad" : "default"}
            badge={<GrowthPill value={sales.margin}>Marj {pct(sales.margin)}</GrowthPill>}
            sub={
              <>
                Kira ve personel öncesi
                <span className="block">
                  Malzeme + ambalaj {para.tl(sales.cost)}
                  {sales.net ? ` · maliyet oranı ${pct(sales.cost / sales.net)}` : null}
                </span>
              </>
            }
          />
        </ParaStatBreakdown>
        <ParaStatBreakdown
          birim={para.birim}
          title={`${label} satılan ürün`}
          description={`${num(rows.length)} POS kalemi, kategori kategori (adet); HİZMET satırları da sayılır.`}
          groups={breakdown.qty}
          total={sales.qty}
          totalLabel="Satılan ürün"
          unit="count"
          empty="Bu ay satış yok."
        >
          <Stat
            icon={<ShoppingBag />}
            label="Satılan ürün"
            value={<CountUp value={sales.qty} kind="num" />}
            suffix="adet"
            sub={`${num(rows.length)} POS kalemi`}
          />
        </ParaStatBreakdown>
        <ParaStatBreakdown
          birim={para.birim}
          title={`${label} eşleşmeyen ürünler`}
          description="Menüdeki bir ürüne ya da HİZMET'e bağlanmamış POS kalemleri. Maliyetleri, eşleşenlerin ortalama maliyet oranıyla tahmin edilir."
          groups={breakdown.unmatched}
          total={unmatched}
          totalLabel="Eşleşmeyen ürün"
          totalDisplay={`${num(unmatched)} kalem`}
          order="given"
          shares={false}
          unit="count"
          empty="Bu ay satış yok."
        >
          <Stat
            icon={<Unlink />}
            label="Eşleşmeyen ürün"
            value={<CountUp value={unmatched} kind="num" />}
            tone={unmatched ? "warn" : "good"}
            info={<MatchInfoBody site={siteBound} />}
            infoWide
            sub={
              <>
                Ort. maliyet oranı {pct(sales.avgCostRatio)}
                {sales.legacy.length ? <span className="block">{num(sales.legacy.length)} eski ürün (maliyet tahmini)</span> : null}
                {sales.perakende.length ? <span className="block">{num(sales.perakende.length)} mağaza ürünü (eşleşmeyen sayılmaz)</span> : null}
                {unmatched ? (
                  // Kartın döküm düğmesinin üstünde kalır (konumlu): dokununca doğrudan tabloya iner
                  <Link
                    href={`/panel/satislar?ay=${month}&durum=eslesmeyen#satirlar`}
                    className="relative flex w-fit items-center font-medium text-warn underline-offset-2 hover:underline pointer-coarse:min-h-11"
                  >
                    Eşleştirmeye git →
                  </Link>
                ) : null}
              </>
            }
          >
            {rows.length ? <MatchCoverage share={coverage} /> : null}
          </Stat>
        </ParaStatBreakdown>
      </div>

      {channel ? (
        // Online kanal: kasa satışı yok; ay bilgisi ve elle satır şubelerde yazılır (formBranch "sales" reddeder)
        <Notice
          tone="neutral"
          className="mt-4"
          title={`${channel.name} kanalında kasa satışı yok`}
          text="Ay bilgisi şubelerde yazılır; yazmak için şube seçiciden şubeyi seçin."
        />
      ) : (
        <div className="mt-4 grid gap-4 lg:mt-6 lg:gap-6 xl:grid-cols-12">
          <LegacyListNote
            className="xl:col-span-7"
            label={monthLabel(month)}
            lineCount={modposLines}
            asilposLines={asilposLines}
            coveredThrough={coveredThrough}
            listDays={listPeriod ? listDaysText(listPeriod) : null}
            asilpos={
              asilpos?.source === "asilpos"
                ? { source: "asilpos", days: asilpos.asilpos?.days ?? 0, last: asilpos.asilpos?.last ?? null }
                : asilpos?.source === "gecis" && switchDay && lastModpos
                  ? {
                      source: "gecis",
                      note: `Geçiş ayı: eski kasa ürün listesi en çok ${dayRangeTR(`${month}-01`, lastModpos)} günlerini kapsar, AsilPOS ${dayAblativeTR(switchDay)} itibaren sayılır.`,
                    }
                  : null
            }
          />
          {model.ds.monthTotalsLocked && tills.length > 1 ? (
            // "Tümü"de birden çok kasa: ay bilgisi (ciro, açık gün, indirim, ödenmez, not) şube başınadır, Tümü toplamdır.
            // Gelir-gider gibi yazılmaz, şube sorulur (önceden form sessizce Tuzla'nınkini açıp yazıyordu; şube kapsamı
            // inceleme bulgusu). Düğme sayfayı o şubeyle açar
            <div className="xl:col-span-5">
              <BranchChooser
                title="Hangi şubenin ay bilgisi?"
                description="Ciro, açık gün, indirim, ödenmez ve ay notu şube başına girilir; Tümü şubelerin toplamıdır. Şubeyi seçin, form o şubenin bilgisiyle açılır."
                path="/panel/satislar"
                params={{ ay: month }}
                branches={tills}
              />
            </div>
          ) : (
            <MonthInfoForm
              // Ay bilgisi başka yerden değişince (Gelir-gider, yeni kasa raporu) form yeni değerlerle açılsın
              key={`${month}|${JSON.stringify(infoValues)}|${JSON.stringify(formInfo?.kasa?.values ?? null)}`}
              className="xl:col-span-5"
              month={month}
              label={monthLabel(month)}
              branchId={writeId}
              branchName={formBranch}
              info={infoValues}
              kasa={formInfo?.kasa ?? null}
              settingsCardShare={model.settingsAt(month).kartOrani}
              listTotal={formBranch ? null : sales.revenue}
              listPeriod={
                !formBranch && listPeriod ? { label: listDaysText(listPeriod), from: listPeriod.from, through: listPeriod.through, posRevenue: listPeriod.posRevenue, discounts: listPeriod.discounts } : null
              }
              // AsilPOS günlerinin indirimi satırlarda zaten düşülmüş (engine listDiscounts); "Tümü"de yalnız formun şubesi AsilPOS'unsa
              asilposList={
                !formBranch && formInfo
                  ? asilposListPart(formInfo, info?.byBranch ? posFromOf(salesFroms(model.ds.asilposSales), writeId) : (model.ds.asilposSales?.countFrom ?? null))
                  : null
              }
              currentMonth={model.currentMonth}
              recordedIkram={model.wasteSummary(month).ikram}
            />
          )}
        </div>
      )}

      <div className="mt-4 lg:mt-6">
        {/* Süzgeçler (?durum=eslesmeyen, ?ara, ?sirala) adreste; tablo istemcide okur, sunucuya istek gitmez */}
        {
          // para-ağacı: Türkiye'nin eşleştirme tablosu: ürün kataloğu, reçete maliyeti, POS komisyonu ve kâr Türk lirasıyla; yabancı şube YabanciSatisTablosu'nu çizer (P7)
          <SalesTable
            rows={rows}
            products={products}
            mappings={mappingList}
            month={month}
            asilposMonth={asilpos?.source === "asilpos"}
            lineBranches={writable.map((b) => ({ id: b.id, name: b.name }))}
            categories={categories}
            pendingNew={pendingNew}
            siteBound={siteBound}
            siteItems={siteItems}
            eslestirilir={eslestirilir}
            totals={{
              qty: sales.qty,
              revenue: sales.revenue,
              net: sales.net,
              cost: sales.cost,
              commission: sales.commission,
              grossProfit: sales.grossProfit,
              margin: sales.margin,
            }}
          />
        }
      </div>
    </>
  );
}

/**
 * Yabancı para birimli şubenin Satışlar'ı (P10a; docs/PARA-BICIMI.md › P10a). Çizilenler, şubenin para biriminde (Kenya
 * şubesinde "5.260 KES", kuruşsuz): ayın cirosu (KDV dahil) ve satılan ürün sayacı, ay bilgisi formu (POS cirosu, açık gün,
 * indirim, ödenmez; kasa raporlarından dolar) ve elle girilen satış satırları (YabanciSatisTablosu).
 *
 * Kart komisyonu (PN06, K-09): ayın kasa raporlarındaki banka kartı × şubenin POS oranı, şubenin parasıyla
 * (yabanciKartKomisyonu; Türkiye'nin Gelir-gider ve Satışlar'daki kasa kartlı ay kuralı). Ciro ya da kartlı oran elle
 * yazıldıysa kart tutarı kasa raporlarından alınmaz, kart "–" (Türkiye'nin kartsız ay formülü Ayarlar'ın Türk oranıyla,
 * yabancı şubeye uygulanmaz). Satırlara dağıtılmaz: satır tablosunda komisyon sütunu yok. Kâr / zarara girmez.
 *
 * Çizilmeyenler ve nedeni: net ciro, brüt kâr, marj, maliyet ve eşleşmeyen ürün kartı (net ciro satış listesinin Türk lirası
 * ürünleriyle; ayın KDV hariç cirosu Genel bakış'ta ve Gelir-gider'de, P11; maliyet Türk lirası fiyatlı reçetelerden),
 * kartların dökümü (ürün kataloğuyla), ürün eşleştirme, ürün seçici ve "Yeni ürün aç" (Türkiye ürünlerine bağlanmaz,
 * ürünün fiyatı Türk lirası; P7, sunucu da reddeder), AsilPOS
 * ve eski kasa bandı (yabancı para biriminde AsilPOS gün kabulü P12), kartlı satış oranı alanı (komisyonun payı) ve ikram
 * önerisi (menü fiyatı Türk lirası; Zayi P10b)
 *
 * Mağazada (iş türü perakende) bu görünümün yerine MagazaSatislari çizilir: satırlar elle girilmez, AsilPOS'tan gelir ve
 * çeşide göre toplanır
 */
async function YabanciSatislar({ searchParams, para, anaAdmin }: { searchParams: PageProps<"/panel/satislar">["searchParams"]; para: ParaBicimi; anaAdmin: boolean }) {
  const sp = await searchParams;
  // Modelden yalnız ayın elle girilen satış satırları, ay bilgisi ve kart komisyonunun sayıları (PN06) okunur
  // para-ağacı: motorun Türk lirası metinleri (bordro, yemek kartı, komisyon) bu görünümde yazılmaz
  const model = await loadModel();
  const [writeId, scope, branches] = await Promise.all([currentWriteBranch(), currentBranchScope(), listBranches()]);
  const month = resolveMonth(sp.ay, model);
  const sales = model.monthSales(month);
  const info = model.monthInfo.get(month);
  const formInfo = info?.byBranch ? info.byBranch[writeId] : info;
  const label = monthLabel(month);
  const sube = branches.find((b) => b.id === scope) ?? null;
  // Online kanalın kasa satışı yok; ayı AsilPOS'tan gelen şubeye elle satır yazılmaz (Türkiye görünümüyle aynı kural)
  const kasali = sube?.kind === "fiziksel";
  const gecisGunu = sube ? switchDayFor(model.ds.posSwitchDays ?? {}, sube.id) : null;
  const yazilir = kasali && monthSource(month, gecisGunu) !== "asilpos";
  // AsilPOS'un ay toplamı satırları (P12; kimliği eksi) salt okunur: tablo düzenle ve sil çizmez
  const rows: YabanciSatisSatiri[] = sales.lines.map((l) => ({
    id: l.line.id,
    posName: l.line.posName,
    qty: l.line.qty,
    revenue: l.line.revenue,
    note: l.line.note,
    ...(l.line.asilpos ? { asilposGun: l.line.asilpos.days } : {}),
  }));
  const listPeriod = sales.lines.length ? model.listPeriod(month) : null;
  const infoValues = {
    openDays: manualOf(formInfo, "openDays"),
    posRevenue: manualOf(formInfo, "posRevenue"),
    discounts: manualOf(formInfo, "discounts"),
    offRevenue: manualOf(formInfo, "offRevenue"),
    cardShare: manualOf(formInfo, "cardShare"),
    note: formInfo?.note ?? null,
  };
  // Ülkenin standart KDV oranı biliniyorsa (P11) not ayın KDV hariç cirosunun Genel bakış'ta ve Gelir-gider'de olduğunu söyler
  const oran = model.ds.yabanciKdv?.oran ?? null;
  const note = kdvHaricNotu("satislar", subeYeri(scope, branches), para.birim, oran);
  // Kart komisyonu (PN06): kasa raporlarındaki kart × şubenin POS oranı; kart tutarı bilinmiyorsa (ciro elle) yok
  const komisyon = yabanciKartKomisyonu(model, month);
  const ayBilgisi = (
    <MonthInfoForm
      key={`${month}|${JSON.stringify(infoValues)}|${JSON.stringify(formInfo?.kasa?.values ?? null)}`}
      className="xl:col-span-7"
      month={month}
      label={label}
      branchId={writeId}
      info={infoValues}
      kasa={formInfo?.kasa ?? null}
      settingsCardShare={model.settingsAt(month).kartOrani}
      listTotal={sales.revenue}
      listPeriod={listPeriod ? { label: listDaysText(listPeriod), from: listPeriod.from, through: listPeriod.through, posRevenue: listPeriod.posRevenue, discounts: listPeriod.discounts } : null}
      // AsilPOS günlerinin indirimi satırlarda zaten düşülmüş (kafenin formuyla aynı kural)
      asilposList={formInfo ? asilposListPart(formInfo, info?.byBranch ? posFromOf(salesFroms(model.ds.asilposSales), writeId) : (model.ds.asilposSales?.countFrom ?? null)) : null}
      currentMonth={model.currentMonth}
      kartOrani={false}
    />
  );

  // Mağaza (iş türü perakende): satırlar AsilPOS'tan, ürün kimliğine göre; metinler şubenin dilinde
  const magaza = magazaOlan(sube);
  if (magaza) {
    return (
      <MagazaSatislari
        sube={magaza}
        aylar={availableMonths(model)}
        month={month}
        gecisGunu={gecisGunu}
        satirlar={sales.lines.map((l) => l.line)}
        toplam={{ qty: sales.qty, revenue: sales.revenue }}
        komisyon={komisyon}
        oranBiliniyor={oran !== null}
        ayBilgisi={ayBilgisi}
        ayBilgisiVar={[...Object.values(infoValues), ...Object.values(formInfo?.kasa?.values ?? {})].some((v) => v !== null)}
        gecisUrl={anaAdmin ? panelden(konsolSubeYolu(magaza.id)) : null}
      />
    );
  }

  return (
    <>
      <PageHeader
        title="Satışlar"
        path="/panel/satislar"
        description="Ayın cirosu ve satış satırları bu şubenin para biriminde; satırlar elle girilir."
        more={
          oran !== null
            ? "Satırlar Türkiye'nin ürünlerine bağlanmaz: ürün kataloğu ve reçeteler Türk lirası fiyatlı. Satırların maliyeti ve kârı bu şubede hesaplanmıyor; ayın KDV hariç cirosu ve kayıtlı giderlerle kârı Genel bakış'ta ve Gelir-gider'de."
            : "Satırlar Türkiye'nin ürünlerine bağlanmaz: ürün kataloğu ve reçeteler Türk lirası fiyatlı. Maliyet, kâr ve KDV hariç ciro bu şubede henüz hesaplanmıyor."
        }
        actions={<MonthPicker months={availableMonths(model)} value={month} />}
      />

      <Notice tone="neutral" size="sm" className="mb-4" title={note.title} text={note.text} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-6">
        <Stat icon={<Banknote />} label="Ciro (KDV dahil)" value={<CountUp value={sales.revenue} />} sub={`${label} · ${num(rows.length)} satış satırı`} />
        <Stat icon={<ShoppingBag />} label="Satılan ürün" value={<CountUp value={sales.qty} kind="num" />} suffix="adet" sub={`${num(rows.length)} POS kalemi`} />
        <Stat
          icon={<CreditCard />}
          label="Kart komisyonu"
          value={komisyon ? <CountUp value={komisyon.tutar} /> : "–"}
          sub={
            komisyon
              ? `Kart ${para.tl(komisyon.kart)}${komisyon.oran !== null ? ` × POS oranı %${num(komisyon.oran * 100, 2)}` : " × şubenin POS oranı"} (Şubeler)`
              : "Kart tutarı kasa raporlarından alınmadı (ciro ya da kartlı oran elle yazıldı ya da rapor yok)"
          }
        />
      </div>

      {kasali ? (
        <div className="mt-4 grid gap-4 lg:mt-6 lg:gap-6 xl:grid-cols-12">
          {ayBilgisi}
        </div>
      ) : (
        <Notice
          tone="neutral"
          className="mt-4"
          title={`${sube?.name ?? "Bu seçim"} kanalında kasa satışı yok`}
          text="Ay bilgisi ve satış satırları şubelerde yazılır; yazmak için şube seçiciden şubeyi seçin."
        />
      )}

      <div className="mt-4 lg:mt-6">
        <YabanciSatisTablosu
          rows={rows}
          month={month}
          lineBranches={yazilir && sube ? [{ id: sube.id, name: sube.name }] : []}
          totals={{ qty: sales.qty, revenue: sales.revenue }}
        />
      </div>
    </>
  );
}

/**
 * Gelir-gider'in ayın iadesine bakışı (PN05; Satışlar bandının net cirosu): iade düşüldüyse NET CİRO satırının sayısı ve
 * düşülen iade, düşülmediyse (ciro kasadan gelmiyor) null
 */
function gelirGiderIadesi(model: Awaited<ReturnType<typeof loadModel>>, month: string): GelirGiderIadesi {
  const pm = model.pnlMonth(month);
  const net = pm.iade ? model.pnlValue(pm, IADE_NET_KEY).value : null;
  return pm.iade && net !== null ? { net, total: pm.iade.total } : null;
}

/**
 * AsilPOS'a geçildiyse ayın kaynağı ve sorunları (src/lib/asilpos/sales.ts › asilposMonthNotes): geçiş ayında bilgi satırı
 * ve uyarılar (eksik günler, sayılmayan AsilPOS günleri, liste ↔ Z farkı); AsilPOS ayında bilgi eski kasa notunda (LegacyListNote), burada
 * yalnız uyarı (sayılmayan ModPOS listesi). Yalnız yönetici (sayfa requireAdmin)
 */
function AsilposBand({ notes, source }: { notes: AsilposMonthNotes; source: "gecis" | "asilpos" }) {
  // Tutmayan denetim (ModPOS listesi − indirim ↔ Z) bilgi kutusu: %5'i aşan fark ayrıca uyarılarda (modposOverZText),
  // aynı fark iki kez uyarı tonunda görünmez. Tutanlar tek satır (sakin)
  const off = notes.checks.filter((c) => !c.ok);
  const ok = notes.checks.filter((c) => c.ok);
  if (source === "asilpos" && !notes.warnings.length && !off.length && !ok.length && !notes.iade) return null;
  return (
    <div className="mb-4 space-y-2">
      {source === "gecis" ? <Notice tone="neutral" title={notes.info} /> : null}
      {/* Önceki gün iadeleri (KP-17a, mağaza kasası): satışların cirosuna girmez; net ciro Gelir-gider'in NET CİRO satırından (PN05) */}
      {notes.iade ? <Notice tone="neutral" title={notes.iade} /> : null}
      {/* Her ay uyarısı ayrı kutu; ayın rakamını bozar, katlanmaz (veri) */}
      {notes.warnings.map((w) => (
        <Notice key={w} tone="warn" risk="veri" title={w} />
      ))}
      {off.map((c) => (
        <Notice key={c.text} tone="neutral" title={c.text} />
      ))}
      {ok.length ? <p className="px-1 text-xs text-ink-mute">{ok.map((c) => c.text).join(" · ")}</p> : null}
    </div>
  );
}
