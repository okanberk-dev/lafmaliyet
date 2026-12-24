import { Banknote, CalendarRange, Percent, PiggyBank, Wallet } from "lucide-react";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { HashScroll } from "@/components/panel/hash-scroll";
import { BranchViewChip } from "@/components/panel/branch-view-chip";
import { PageHeader } from "@/components/panel/page-header";
import { SalesSourceLine } from "@/components/panel/sales-source-line";
import { tipKapisi } from "@/components/panel/tip-kapisi";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState, InfoTip, PageSkeleton, Stat } from "@/components/ui/misc";
import { Table, TableWrap, TD, TH, THead, TR } from "@/components/ui/table";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { SegmentedLinks } from "@/components/ui/segmented";
import { ParaStatBreakdown } from "@/components/ui/stat-breakdown";
import { branchBreakdown, type BranchBreakdown } from "@/lib/branch-breakdown";
import { branchViewNote, monthWriteBranch, monthWriteLock, monthWriteNote, toplamaSubeleri } from "@/lib/branches";
import { daysInMonth, IADE_NET_KEY, pnlYearValue, uncountedCogsSummary, yearMonths, type PnlRowDef } from "@/lib/calc/engine";
import { manualOf } from "@/lib/cash-month";
import { sumKurus } from "@/lib/money";
import { missingRevenueText, yearTotals } from "@/lib/calc/insights";
import { MONTH_NAMES, type Role } from "@/lib/constants";
import { monthLabel, num, pct, type ParaBicimi } from "@/lib/format";
import { periodKasa } from "@/lib/asilpos/kasa";
import { can, openableHref, removedNotice } from "@/lib/roles";
import { periodSalesSource } from "@/lib/sales-source";
import { cn } from "@/lib/utils";
import { IADE_NET_ALT, IADE_NET_ETIKETI, kdvHaricNotu, oranYazisi, subeYeri, YABANCI_KAR_ETIKETI, YABANCI_KAR_NOTU, yabanciKar, yabanciParada, yabanciPnlSatiriMi } from "@/lib/yabanci-rapor";
import { YABANCI_BRUT_ETIKETI, yabanciBrutMarjToplami, yabanciBrutNotu, type YabanciBrutMarj } from "@/lib/yabanci-brut-marj";
import { salesMonthsToPull, siteGross } from "@/lib/site-sales/calc";
import { acikAdres, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requireCan } from "@/server/auth/dal";
import { currentBranchScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { istekDili } from "@/server/dil";
import { aySonuScopeOf, loadAySonu } from "@/server/data/ay-sonu";
import { loadExpectedDebtsInYear } from "@/server/data/cari";
import { loadModel } from "@/server/data/dataset";
import { brutMarjNotta, yabanciBrutMarjlari } from "@/server/perakende/brut-marj";
import { seciliPara } from "@/server/para";
import { siteLinkSecret, siteUrl } from "@/server/site-link";
import { readSalesState, SITE_SALES_FIRST_MONTH } from "@/server/site-sales/sync";

import { AySonuCard } from "../ay-sonu-card";
import { ProfitTargetButton } from "../ay-sonu-hedef";
import { pnlRowLabel, revenueBreakdown, yearBreakdowns } from "./breakdowns";
import { CountUp, PnlGrid, YearPicker, type GridSection, type StripMonth } from "./pnl-grid";
import { SiteSalesCard, type SiteSalesCardData } from "./site-sales-card";

export const metadata: Metadata = { title: "Gelir-gider" };

const DESCRIPTION = "Ay ay gelir, gider ve kâr / zarar (KDV hariç); su faturası gibi tutarları yazın.";
// Eski uzun açıklama: başlıktaki ⓘ "Nasıl çalışır?" (docs/planlar/ux-sade.md §8)
const MORE = "Mal alışları faturalardan, sabit giderler ayın gün oranıyla kendiliğinden gelir.";

const SECTION_LABELS: Record<string, string> = {
  mal: "Mal alışları",
  devir: "Devirler",
  personel: "Personel giderleri",
  faturalar: "Faturalar",
  kira: "Kira",
  genel: "İşletme genel giderleri",
  komisyon: "Komisyon giderleri",
  // Yalnız şube seçiliyken: işletme geneli giderlerin toplamı, kâra girmez (Faz 5)
  isletme: "İşletme geneli (bilgi)",
  toplam: "Toplamlar",
  sonuc: "Maliyet",
  oran: "Oranlar",
};

const MAX_YEAR_TABS = 5;

export default function PnlPage({ searchParams }: PageProps<"/panel/gelir-gider">) {
  return (
    <Suspense
      fallback={
        <>
          {/* Ekranı yalnız yönetici açar (docs/ROLLER.md) */}
          <PageHeader path="/panel/gelir-gider" role="admin" title="Gelir-gider" description={DESCRIPTION} />
          <PageSkeleton rows={14} />
        </>
      }
    >
      <PnlContent searchParams={searchParams} />
    </Suspense>
  );
}

async function PnlContent({ searchParams }: { searchParams: PageProps<"/panel/gelir-gider">["searchParams"] }) {
  // Yalnız yönetici (docs/ROLLER.md); açamayacağı ekrana bağlantı çizilmez (openableHref)
  const viewer = await requireCan("muhasebe.oku", "sube");
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): cari ve elle yazılan satırlar işletme genelinindir, yalnız bütün Türk lirası şubeleri onunsa
  const ortak = yoneticiSubeyiGorur(viewer, null);
  // Ekranın para birimi kapısı (P3; src/lib/ekran-para.ts). P10a'dan beri yabancı para birimli şubede de açık ("hazir"):
  // orada sade, salt okunur görünüm (YabanciGelirGider); kapı tanınmayan tipte ya da kayıtsız adreste kapatır
  // yönetici-kapsamı: muaf kapının metni
  const kapali = await tipKapisi("/panel/gelir-gider", { admin: viewer.role === "admin" });
  if (kapali) {
    return (
      <>
        <PageHeader path="/panel/gelir-gider" role={viewer.role} title="Gelir-gider" description={DESCRIPTION} />
        {kapali}
      </>
    );
  }
  const para = await seciliPara();
  if (yabanciParada(para.birim)) return <YabanciGelirGider searchParams={searchParams} para={para} role={viewer.role} />;
  // Personel hücrelerinin kişi kişi metni (part-time'ın adı, günü, günlük ücreti; yemek kartının AsilPOS'lularının adı)
  // yalnız maaşı görenin (`maas`; bugün yalnız yönetici). Hücreler
  // istemciye (PnlGrid, ay görünümü) ipucu ve uyarısıyla gider, metin motorda kişisiz kurulur
  const personal = can(viewer.role, "maas");
  const dil = await istekDili();
  const sp = await searchParams;
  // Kaldırılan Mutabakat'ın eski adresinden gelindi (/panel/mutabakat → ?kaldirildi=mutabakat; src/lib/roles.ts RETIRED_PATHS)
  const removed = removedNotice(sp.kaldirildi);
  const [model, salesState, monthWrite, branchList] = await Promise.all([
    // para-ağacı: Türkiye görünümü; motorun bilgi metinleri (bordro, yemek kartı, komisyon) Türk lirasıyla, yabancı şube YabanciGelirGider'e gider
    loadModel({ personal }),
    readSalesState(),
    // Ay hücrelerinin (ciro, açık gün, ay notu) yazdığı şube ve yazılamıyorsa nedeni: "Tümü"de (birden çok kasa açıkken)
    // şubelerin toplamıdır, online kanalın kasa satışı yok. Hücre şubeyi gönderir (gönderim anındaki seçime değil);
    // okunamazsa hücreler kilitli
    Promise.all([currentBranchScope(), listBranches()])
      .then(([scope, branches]) => ({ note: monthWriteNote(scope, branches), lock: monthWriteLock(scope, branches), branch: monthWriteBranch(scope, branches) }))
      .catch(() => ({ note: null, lock: "Şube seçimi okunamadı; sayfayı yenileyin.", branch: null })),
    // Tümü'nün şube kırılımı (Faz 5): açık fiziksel şubeler; okunamazsa kart yok
    listBranches().catch(() => []),
  ]);
  const known = [...model.monthInfo.keys(), ...model.ds.invoices.map((i) => i.date.slice(0, 7))].sort();
  const knownYears = new Set(known.map((k) => Number(k.slice(0, 4))));
  // Varsayılan yıl: bu yıl (verisi varsa); yoksa verisi olan son yıl. İleri tarihli tek bir kayıt tabloyu boş bir yıla atmasın.
  const thisYear = Number(model.currentMonth.slice(0, 4));
  const latestYear = knownYears.has(thisYear) ? thisYear : known.length ? Number(known[known.length - 1].slice(0, 4)) : thisYear;
  const yilParam = Array.isArray(sp.yil) ? sp.yil[0] : sp.yil;
  const year = yilParam && /^\d{4}$/.test(yilParam) ? Number(yilParam) : latestYear;
  const months = yearMonths(year);
  const calcs = months.map((m) => model.pnlMonth(m));
  const current = model.currentMonth;
  // Yıl toplamları (kartlar ve tablonun yıl sütunu) tek kuraldan: bu aya kadar, POS cirosu girilmiş aylar (yearTotals;
  // Genel bakış, Claude ve dışa aktarımın yıl sütunu da aynı). Bu ay sayılınca sonraki ayın açılış stoğu ay başlamadan onun
  // gideri görünürdü (denetim E-16); cirosu girilmemiş ayın gideri de kâra girmez (NEW-02, inceleme B02-D4). Tablo o
  // ayların sütunlarını yine gösterir
  const indexes = (keep: (m: string) => boolean) => months.flatMap((m, i) => (keep(m) ? [i] : []));
  const throughIdx = indexes((m) => m <= current);
  // Başlığın satış kaynağı satırı yılın bu aya kadarki aylarından (yıl tablosu; karışık yılda "ModPOS / AsilPOS"). Henüz
  // başlamamış yılda yılın ilk ayı
  const sourceMonths = throughIdx.length ? throughIdx.map((i) => months[i]) : months.slice(0, 1);
  const yt = yearTotals(model, year);
  // Şube görünümü (soldaki seçici; docs/SUBE.md): bilgi notu, mal maliyeti şubenin satışından reçeteye göre
  const branchNote = model.ds.branchView ? branchViewNote(model.ds.branchView, { sharedHidden: Boolean(model.ds.sharedCostsHidden) }) : null;
  // "Tümü"nün şube kırılımı (Faz 5, sahibin kararı 4; docs/SUBE.md): birden çok fiziksel şube açıkken, yıl kartlarıyla aynı
  // aylar. Her şube kendi görünümündeki gibi (işletme geneli şubeye bölünmez), işletme geneli ayrı sütunda bir kez.
  // Okunamazsa kart çizilmez
  // Ana para birimindeki kasalar (P4: yabancı para birimli şube Tümü'nün kırılımına girmez)
  const physical = toplamaSubeleri(branchList);
  const branchSplit =
    !model.ds.branchView && physical.length > 1 && yt.counted.length
      ? // para-ağacı: "Tümü"nün kırılımı yalnız Türk lirası şubelerinden (toplamaSubeleri; P4), motorun metinleri Türk lirası
        await Promise.all(physical.map(async (b) => ({ id: b.id, name: b.name, model: await loadModel({ scope: b.id, personal }) })))
          .then((list) =>
            branchBreakdown(
              list.map((x) => ({ id: x.id, name: x.name, months: yt.counted.map((m) => x.model.pnlMonth(m)) })),
              yt.counted.map((m) => model.pnlMonth(m)),
              // Fiziksel olmayan kanala (online) yazılan giderin sütunu kanalın adıyla (inceleme bulgusu 5)
              Object.fromEntries(branchList.map((b) => [b.id, b.name])),
            ),
          )
          .catch((e) => {
            console.error("[gelir-gider] şube kırılımı", e);
            return null;
          })
      : null;
  const countedIdx = indexes((m) => yt.counted.includes(m));
  // Faturası beklenen cari alımlar (bilgi satırı; gidere girmez, fatura gelince fatura gider olur). Okunamazsa satır yok.
  // Şube seçiliyken satır yok (şube ayrımı, 27 Kasım 2026): cari kaydının şubesi yok (supplier_entries.branch_id
  // gelene kadar), önceden Marina'nın Gelir-gider'inde Tuzla'nın beklenen alımları da görünüyordu
  const expected = model.ds.branchView || !ortak
    ? {}
    : await loadExpectedDebtsInYear(year).catch((e) => {
        console.error("[gelir-gider] faturası beklenen alımlar", e);
        return {};
      });
  // Tutar herkese; tedarikçinin sayfasına bağlantı yalnız orayı açabilene
  const expectedShown = Object.fromEntries(Object.entries(expected).map(([m, e]) => [m, { ...e, href: e.href ? acikAdres(viewer, e.href) : null }]));
  // Süren ayın ay sonu tahmini (docs/AY-SONU-TAHMINI.md): seçili yıl bu ayı içeriyorsa yıl kartlarının altında; online
  // kanalda yok. Model rolün kişi seçeneğiyle; hesaplanamazsa kart çizilmez, sayfa açılır
  const aySonu = months.includes(current)
    ? await loadAySonu(model).catch((e: unknown) => {
        console.error("[gelir-gider] ay sonu tahmini", e);
        return null;
      })
    : null;
  // yönetici-kapsamı: isletme "Tümü"nün hedefi yalnız işletme geneli onunsa (saveProfitTarget de denetler)
  const hedefYazar = viewer.role === "admin" && (ortak || Boolean(model.ds.branchView));
  const defs = model.pnlRowDefs(months);
  const years = [...new Set([...known.map((k) => Number(k.slice(0, 4))), year])].sort();

  // Yıl sütunu çalışma kitabının "YILI" sütunuyla tek kaynaktan (engine.ts › pnlYearValue); hangi ayların sayıldığı burada
  const totalOf = (key: string, idx: number[] = countedIdx): number | null =>
    pnlYearValue(
      model,
      idx.map((i) => calcs[i]),
      key,
    );

  // Satır adları: tedarikçi ve sabit gider adları girildiği gibi, diğerleri cümle düzeninde
  const fixedNames = new Map(model.ds.fixedExpenses.map((f) => [`fixed:${f.id}`, f.name]));
  // Sabit gider satırının alt yazısı: yıl içinde başlayan ya da biten kalem hangi aylarda sayıldığını söylesin
  const yearStart = months[0];
  const yearEnd = months[months.length - 1];
  const fixedSub = new Map<string, string | undefined>(
    model.fixedList.map((f) => {
      const parts: string[] = [];
      if (f.startMonth && f.startMonth > yearStart && f.startMonth <= yearEnd && (!model.firstDataMonth || f.startMonth > model.firstDataMonth)) {
        parts.push(`${monthLabel(f.startMonth)} itibarıyla`);
      }
      if (f.endMonth && f.endMonth >= yearStart && f.endMonth < yearEnd) parts.push(`son ay ${monthLabel(f.endMonth)}`);
      return [`fixed:${f.id}`, parts.length ? parts.join(" · ") : undefined];
    }),
  );
  const rowLabel = (def: PnlRowDef): string => pnlRowLabel(def, fixedNames);

  const sections: GridSection[] = [];
  for (const def of defs) {
    let sec = sections.find((x) => x.key === def.section);
    if (!sec) {
      sec = { key: def.section, label: SECTION_LABELS[def.section] ?? def.section, rows: [] };
      sections.push(sec);
    }
    sec.rows.push({
      def: { ...def, label: rowLabel(def), sub: def.sub ?? fixedSub.get(def.key) },
      cells: calcs.map((c) => model.pnlValue(c, def.key)),
      total: totalOf(def.key),
    });
  }

  const openDays = calcs.map((c) => c.info?.openDays ?? null);
  // Açık gün kasa raporlarından da gelir: kasanın değeri hesaplanan gibi, elle yazılan onun üzerine yazılmış sayılır
  const openDaysKasa = calcs.map((c) => c.info?.kasa?.values.openDays ?? null);
  const openDaysManual = calcs.map((c) => manualOf(c.info, "openDays"));
  // Ay sütunu başlığındaki not (Satışlar'daki ay notuyla aynı alan) ve ayın gün sayısı (açık gün sınırı)
  const monthNotes = calcs.map((c) => c.info?.note ?? null);
  const dims = months.map(daysInMonth);
  const activeMonths = months.filter(
    (m, i) => m <= current && (calcs[i].revenue !== null || calcs[i].expenses !== 0 || openDays[i] !== null || calcs[i].site !== null),
  );
  // Ciro: ModPOS (KDV hariç) + laffogato.net online satışı (KDV hariç; çekilmemiş ayda yok); yalnız cirosu girilmiş aylar
  const { revenueNet, online, expenses, profit } = yt;

  // laffogato.net online satışları kartı: yılın çekilmiş ayları, elle çekilebilecek aylar
  const siteCard: SiteSalesCardData = {
    configured: Boolean(siteLinkSecret()),
    lastPullAt: salesState.lastPullAt,
    lastOkAt: salesState.lastOkAt,
    lastError: salesState.lastError,
    months: months
      .map((m) => ({ m, rec: model.siteSales(m), rev: model.siteRevenue(m) }))
      .filter((x) => x.rec && x.rev)
      .reverse()
      .map(({ m, rec, rev }) => ({
        month: m,
        pulledAt: rec!.pulledAt,
        closed: rec!.closed,
        cafe: rev!.cafe,
        shop: rev!.shop,
        karaoke: rev!.karaoke,
        total: rev!.total,
        cafeOrders: rec!.cafe.orders,
        shopOrders: rec!.shop.orders,
        bookings: rec!.karaoke.bookings,
        // KDV dahil döküm: kafe + mağaza + karaoke (kasada ödenen ve elle girilen siparişler bu üçünün dışında)
        // Ayın KDV oranları (docs/AYARLAR.md): oran sonradan değişse de geçmiş ayın KDV'si kendi değeriyle
        ...siteGross(rec!, model.settingsAt(m).kdv, model.settingsAt(m).kdvHizmet),
        manualOrders: rec!.manual.orders,
        manualNet: rec!.manual.netMinor / 100,
        // Kasada ödenen uygulama / web siparişleri (ModPOS'ta da var) ve iadesi bekleyen karaoke: bilgi, ciroya girmez
        counterOrders: rec!.counter?.orders ?? 0,
        counterNet: (rec!.counter?.netMinor ?? 0) / 100,
        refundPending: rec!.karaoke.refundPendingMinor / 100,
        unmapped: model.siteLines(m).unmapped.length,
      })),
    choices: months.filter((m) => m <= current && m >= SITE_SALES_FIRST_MONTH).reverse(),
    // Günlük işle aynı aylar: bu ay ve önceki iki ay (geç gelen iadeler kapanmış ayı düşürür)
    refreshMonths: salesMonthsToPull(`${current}-01`).filter((m) => m >= SITE_SALES_FIRST_MONTH),
    sitePanelUrl: `${siteUrl()}/admin`,
    // Bu ayın oranı (açıklama metni); her ayın satırı yukarıda kendi ayının oranıyla
    kdvRate: model.settings.kdv,
    serviceKdvRate: model.settings.kdvHizmet,
    switchDay: model.settings.asilposGecisGunu,
    current,
  };

  // Yılın 12 ayı: kâr yeşil, zarar kırmızı, cirosu girilmemiş aktif ay sarı, boş ay ve bu aydan sonrası gri; verisi olan
  // son ay çerçeveli. Kapanış sayımı olmayan ayda mal maliyeti tahmini (kapanış stoğu 0)
  const latestMonth = activeMonths[activeMonths.length - 1];
  const strip: StripMonth[] = months.map((m, i) => {
    const c = calcs[i];
    const name = MONTH_NAMES[i];
    const short = name.slice(0, 3);
    const last = m === latestMonth ? " (son ay)" : "";
    if (!activeMonths.includes(m)) return { key: m, short, tone: "empty", label: m > current ? `${name}: henüz başlamadı` : `${name}: veri yok` };
    if (c.revenue === null) return { key: m, short, tone: "warn", label: `${name}${last}: ciro girilmedi · giderler ${para.tl(c.expenses)} (yıl kârına girmez)` };
    const guess = yt.uncounted.includes(m) ? " · ay sayılmadı: mal maliyeti tahmini" : "";
    return { key: m, short, tone: c.profit < 0 ? "bad" : "good", label: `${name}${last}: ${c.profit < 0 ? "zarar" : "kâr"} ${para.tl(c.profit)}${guess}` };
  });
  const cogs = yt.cogs;
  const cogsRatio = revenueNet ? cogs / revenueNet : null;
  // Kartların dökümü (karta dokununca): tablonun yıl sütunuyla aynı aylardan (cirosu girilmiş, bu ay ya da öncesi), sunucuda
  const breakdown = {
    ...yearBreakdowns(
      sections,
      countedIdx.map((i) => calcs[i]),
      periodKasa(
        countedIdx.map((i) => months[i]),
        model.settings.asilposGecisGunu,
      ).short,
    ),
    // para-ağacı: ciro dökümü Türkiye'nin KDV oranlarıyla ve online satışla; yabancı şubede çizilmez (KDV hariç ciro tablonun satırında)
    revenue: revenueBreakdown(
      throughIdx.map((i) => calcs[i]),
      activeMonths,
      viewer.role,
    ),
  };
  // Yıl kartlarının notu: toplama girmeyen aylar ve sayımı olmayan aylar (tablo bu ayları yine gösterir)
  // "Sayım gir" Stok sayımı'na götürür: yalnız orayı açabilene (uyarının kendisi kalır)
  const countHref = yt.uncounted.length ? openableHref(viewer.role, `/panel/sayim?ay=${yt.uncounted[yt.uncounted.length - 1]}`) : null;
  const yearNotes = [
    // para-ağacı: yılın notları Türkiye görünümünün yıl toplamından (mal maliyeti, sayım); yabancı şubede çizilmez
    ...yt.missingRevenue.map((r) => missingRevenueText(r)),
    ...(yt.uncounted.length ? [`Ay sonu sayımı yok: ${uncountedCogsSummary((m) => model.pnlMonth(m).cogsMethod, yt.uncounted)}`] : []),
  ];

  return (
    <>
      <PageHeader
        path="/panel/gelir-gider"
        role={viewer.role}
        title="Gelir-gider"
        description={DESCRIPTION}
        more={MORE}
        meta={<SalesSourceLine source={periodSalesSource(sourceMonths, model.settings.asilposGecisGunu, model.ds.asilposSales)} />}
        actions={
          // Tek yıl varsa seçim göstermeyiz (tek seçenekli sekme düğme gibi durur, bir şey yapmaz)
          years.length < 2 ? null : years.length <= MAX_YEAR_TABS ? (
            <SegmentedLinks
              label="Yıl"
              value={String(year)}
              options={years.map((y) => ({ value: String(y), label: String(y), href: `/panel/gelir-gider?yil=${y}` }))}
            />
          ) : (
            <YearPicker year={year} years={years} />
          )
        }
      />
      {removed ? <Notice tone="neutral" size="sm" live="polite" className="mb-4" title={removed.title} text={removed.text} /> : null}
      {/* ⌘K "Kâr / zarar" (#kar-zarar) başka sayfadan gelince içerik akınca iner */}
      <HashScroll key={`capa-${year}`} />
      {/* ⌘K "Kâr / zarar" buraya iner (docs/planlar/ux-sade.md §3.7) */}
      <div id="kar-zarar" className="mb-6 grid scroll-mt-20 grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-6">
        <ParaStatBreakdown
          birim={para.birim}
          title={`${year} cirosu`}
          description={`Ay ay ciro (KDV hariç): Satışlar'a girilen POS cirosundan ayın KDV'si düşülür (bu ay ${pct(model.ds.settings.kdv, 0)}; HİZMET işaretli satırlar, karaoke odası: ${pct(model.ds.settings.kdvHizmet, 0)}); laffogato.net online satışları (KDV hariç) eklenir. Yıl kartlarına bu aya kadar, POS cirosu girilmiş aylar girer (Genel bakış ve Claude da aynı kuralla).${openableHref(viewer.role, "/panel/satislar") ? " Aya dokununca Satışlar'da o ay açılır." : ""}`}
          groups={breakdown.revenue}
          total={revenueNet}
          totalLabel="Ciro (KDV hariç)"
          order="given"
          empty="Bu yıl ciro girilmedi."
        >
          <Stat
            icon={<Banknote />}
            label={`${year} ciro (KDV hariç)`}
            value={<CountUp value={revenueNet} birim={para.birim} />}
            sub={online ? `${yt.counted.length} ay · online ${para.tl(online)}` : `${yt.counted.length} ayın toplamı`}
          />
        </ParaStatBreakdown>
        <ParaStatBreakdown
          birim={para.birim}
          title={`${year} giderleri`}
          description="Yılın giderleri bölüm bölüm, kalem kalem (KDV hariç). Pay, yılın bütün giderleri içinde."
          groups={breakdown.expenses}
          total={expenses}
          totalLabel="Giderler toplamı"
          empty="Bu yıl gider yok."
        >
          <Stat
            icon={<Wallet />}
            label={`${year} giderler`}
            value={<CountUp value={expenses} birim={para.birim} />}
            sub={revenueNet ? `Cironun ${pct(expenses / revenueNet, 0)}` : null}
          />
        </ParaStatBreakdown>
        <ParaStatBreakdown
          birim={para.birim}
          title={`${year} kâr / zarar`}
          description={`Ciro (KDV hariç) − giderler, bölüm bölüm; bu aya kadar, POS cirosu girilmiş ${yt.counted.length} ay. Ayrıntısı Giderler kartında.${yearNotes.length ? ` ${yearNotes.join(". ")}.` : ""}`}
          groups={breakdown.profit}
          total={profit}
          totalLabel="Kâr / zarar"
          order="given"
          shares={false}
          empty="Bu yıl ciro ya da gider yok."
        >
          <Stat
            icon={<PiggyBank />}
            label={`${year} kâr / zarar`}
            value={<CountUp value={profit} birim={para.birim} />}
            tone={profit < 0 ? "bad" : "good"}
            sub={revenueNet ? `Kâr oranı ${pct(profit / revenueNet)}` : null}
          />
        </ParaStatBreakdown>
        <ParaStatBreakdown
          birim={para.birim}
          title={`${year} satılan mal maliyeti`}
          description={`Mal alışları (tedarikçi tedarikçi) ve stok devri, yıl toplamı (KDV hariç).${cogsRatio !== null ? ` Ciroya oranı ${pct(cogsRatio)}.` : ""}`}
          groups={breakdown.cogs}
          total={cogs}
          totalLabel="Satılan mal maliyeti"
          empty="Bu yıl mal alışı yok."
        >
          <Stat
            icon={<Percent />}
            label="Mal maliyeti oranı"
            value={<CountUp value={cogsRatio} birim={para.birim} format="pct" />}
            sub={branchNote ? "Şubenin satışından reçeteye göre" : "Stok sayımı girilirse devir düşülür"}
            info={
              branchNote
                ? "Şube seçiliyken: şubenin satışındaki ürünlerin reçete maliyeti × (1 + genel fire) + ödenmezlerin malzeme maliyeti. Faturalar ve stok devri işletme genelinde."
                : "Ay içinde satılan mal maliyeti = önceki aydan devir + ay içinde alınan − sonraki aya devreden (sayım)."
            }
          />
        </ParaStatBreakdown>
      </div>
      {/* Süren ayın ay sonu tahmini: "Bugüne kadar net" bu tablonun aynı ayki KÂR / ZARAR hücresidir (aynı model) */}
      {aySonu ? (
        // Bu sayfada yalnız bu kart kişinin dilinde (docs/DIL.md); öbür bölümler çevrilene dek Türkçe
        <DilKoku dil={dil}>
          {
            // para-ağacı: ay sonu tahmini Türkiye bordrosu ve mal maliyetiyle kurulur (ülkeye göre bordro yok); yabancı şubede çizilmez
            <AySonuCard data={aySonu} role={viewer.role} acik={(href) => acikAdres(viewer, href)} place="gelir-gider" actions={hedefYazar ? <ProfitTargetButton {...aySonuScopeOf(model)} amount={aySonu.target?.amount ?? null} /> : null} className="mb-6" dil={dil} />
          }
        </DilKoku>
      ) : null}
      {/* "Tümü": şube kırılımı, işletme geneli ayrı sütunda bir kez (Faz 5) */}
      {branchSplit ? <BranchSplitCard year={year} months={yt.counted.length} split={branchSplit} para={para} /> : null}
      {/* Şube seçili (soldaki seçici): neyin şubenin, neyin işletme genelinin olduğu (docs/SUBE.md) */}
      {branchNote ? (
        <Notice tone="neutral" size="sm" className="-mt-2 mb-4" title={branchNote.title}>
          {branchNote.text}
        </Notice>
      ) : null}
      {/* İşletme geneli giderler alanının çipi (şube ayrımı parça 6): "Yalnız not" ya da "Tutarla göster" */}
      <BranchViewChip area="ortak_gider" className="mb-4" />
      {/* Sayımı olmayan ay: mal maliyeti tahmini (para riski, katlanmaz); cirosu girilmemiş ayın gideri gri dipnot.
          Yıl kartlarına girmeyen aylar tabloda yine görünür */}
      {yt.uncounted.length ? (
        <Notice
          tone="warn"
          size="sm"
          risk="para"
          className="-mt-2 mb-4"
          title={`${yt.uncounted.map((m) => monthLabel(m)).join(", ")} sayımı yok: mal maliyeti tahmini`}
          action={countHref ? <NoticeLink href={countHref}>Sayım gir</NoticeLink> : undefined}
        >
          {`${uncountedCogsSummary((m) => model.pnlMonth(m).cogsMethod, yt.uncounted)}.`}
        </Notice>
      ) : null}
      {/* "Tümü"de birden çok kasa açıkken: elle yazılan ay bilgisi Tuzla'nın ay satırına iner (docs/SUBE.md › Yazarken hangi şube) */}
      {monthWrite.note ? <Notice tone="neutral" size="line" className="-mt-2 mb-4" title={monthWrite.note} /> : null}
      {yt.missingRevenue.length ? (
        <p className="-mt-2 mb-6 text-xs text-pretty text-ink-mute" role="note">
          Yıl kartları POS cirosu girilmiş {yt.counted.length} ayın toplamı. {
            // para-ağacı: cirosu girilmemiş ayların notu Türkiye görünümünün yıl toplamından; yabancı şubede çizilmez (tablo boş hücreyi gösterir)
            yt.missingRevenue.map((r) => missingRevenueText(r)).join(" · ")
          }
          .
        </p>
      ) : null}
      {/* Online satış işletmenin cirosudur: fiziksel şube seçiliyken kart yok (docs/SUBE.md) */}
      {model.ds.branchView?.kind === "fiziksel" ? null : (
        <div className="mb-6">
          {
            // para-ağacı: laffogato.net online satışı işletmenin Türk lirası cirosu; fiziksel şubede ve yabancı şubede çizilmez
            <SiteSalesCard data={siteCard} />
          }
        </div>
      )}
      {/* Yıl değişince tablo yeniden kurulur: "Aktif aylar / 12 ay" seçimi o yılın verisine göre baştan belirlenir */}
      {
        // para-ağacı: Türkiye'nin gelir-gider tablosu: Türk KDV'siyle ciro, mal maliyeti, bordro, stopaj, komisyon ve elle yazılan işletme geneli hücreler Türk lirasıyla; yabancı şube YabanciGelirGider'in tablosunu çizer
        <PnlGrid
          key={year}
          year={year}
          months={months}
          activeMonths={activeMonths}
          sections={sections}
          openDays={openDays}
          openDaysKasa={openDaysKasa}
          openDaysManual={openDaysManual}
          dims={dims}
          monthNotes={monthNotes}
          currentMonth={model.currentMonth}
          strip={strip}
          latestMonth={latestMonth}
          expectedDebts={expectedShown}
          asilposSwitch={model.settings.asilposGecisGunu}
          openDaysLocked={monthWrite.lock}
          writeBranch={monthWrite.branch}
          role={viewer.role}
          yearNote={
            yt.counted.length < activeMonths.length
              ? { short: `cirosu girilmiş ${yt.counted.length} ay`, long: [`${year} yılı: bu aya kadar, POS cirosu girilmiş ${yt.counted.length} ay (yıl kartları gibi)`, ...yearNotes].join(". ") }
              : null
          }
        />
      }
    </>
  );
}

/**
 * "Tümü"nün şube kırılımı (Faz 5, sahibin kararı 4; docs/SUBE.md › Dalga 2'nin kararları): her şubenin kârı kendi
 * görünümündeki gibi, işletme geneli giderler ayrı sütunda bir kez (bölüştürme yok), Tümü işletmenin toplamı. Tutarlar
 * sayfanın para birimiyle ("Tümü" ana para birimidir; P4)
 */
function BranchSplitCard({ year, months, split, para }: { year: number; months: number; split: BranchBreakdown; para: ParaBicimi }) {
  const rows: { key: "revenue" | "expenses" | "profit"; label: string }[] = [
    { key: "revenue", label: "Ciro (KDV hariç)" },
    { key: "expenses", label: "Mal maliyeti ve giderler" },
    { key: "profit", label: "Kâr / zarar" },
  ];
  return (
    <Card className="mb-6">
      <CardHeader
        title={`Şube kırılımı · ${year}`}
        description={
          <>
            Yıl kartlarıyla aynı {months} ay. Şubenin kârı kendi görünümündeki gibi: işletme geneli giderler şubeye bölünmez, ayrı sütunda bir kez sayılır.{" "}
            <InfoTip text="İşletme geneli: şubesi seçilmemiş sabit giderler ve stopajı, şubesi boş harcamalar ve harcamaya bağlı faturalar, Gelir-gider'e elle yazılan tutarlar, komisyon faturaları; cirosu laffogato.net online satışı. Fiziksel şube olmayan kanala (online) yazılan sabit gider, harcama ve personel varsa kendi sütununda (tek kanalsa onun adıyla, yoksa Diğer kanallar). Şubelerin mal maliyeti satışından reçeteye göre, Tümü'nün sayımla." />
          </>
        }
      />
      {/* Telefonda sütun başına bir blok: üç dört tutar sütunu 343 px'e sığmaz, satır adları kelime kelime kırılırdı */}
      <ul className="divide-y divide-line px-5 pb-2 sm:hidden">
        {split.columns.map((c) => (
          <li key={c.key} className="py-3">
            <p className="text-sm font-semibold text-ink">{c.label}</p>
            <dl className="mt-1.5 space-y-1 text-[13px]">
              {rows.map((r) => (
                <div key={r.key} className="flex items-baseline justify-between gap-3">
                  <dt className="text-ink-mute">{r.label}</dt>
                  <dd className={cn("text-ink tabular", r.key === "profit" && "font-semibold", r.key === "profit" && c[r.key] < 0 && "text-bad")}>{para.tl(c[r.key])}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
      <TableWrap className="max-sm:hidden">
        <Table>
          <THead>
            <tr>
              <TH sticky>
                <span className="sr-only">Satır</span>
              </TH>
              {split.columns.map((c) => (
                <TH key={c.key} numeric>
                  {c.label}
                </TH>
              ))}
            </tr>
          </THead>
          <tbody>
            {rows.map((r) => (
              <TR key={r.key}>
                <TD sticky className={r.key === "profit" ? "font-semibold" : undefined}>
                  {r.label}
                </TD>
                {split.columns.map((c) => (
                  <TD key={c.key} numeric className={cn(r.key === "profit" && "font-semibold", r.key === "profit" && c[r.key] < 0 && "text-bad")}>
                    {para.tl(c[r.key])}
                  </TD>
                ))}
              </TR>
            ))}
          </tbody>
        </Table>
      </TableWrap>
      {split.residual ? (
        <p className="px-5 pb-4 text-xs text-pretty text-ink-mute">
          Sütunların toplamı Tümü&apos;yü {para.tl(split.residual)} farkla verir: Tümü&apos;nün mal maliyeti sayım ve faturalardan, şubelerinki satıştan reçeteye
          göre; Tümü&apos;de elle yazılan personel ve POS komisyonu da şubelere bölünmez. Hiçbir gider iki kez sayılmaz.
        </p>
      ) : null}
    </Card>
  );
}

/**
 * Yabancı para birimli şubenin Gelir-gider'i (P10a, P11; docs/PARA-BICIMI.md › P10a ve P11): yılın ayları sütunda, şubenin
 * para biriminde (Kenya şubesinde "5.260 KES", kuruşsuz) salt okunur. Satırlar: açık gün, aylık ciro (KDV dahil, POS;
 * Satışlar'ın ay bilgisi ya da kasa raporları), aylık ciro (KDV hariç; günün kasa KDV dökümü, dökümsüz günde ülkenin
 * standart oranı, motorun `revenueNet`'i; P11), şubenin kendi sabit giderleri ve aylık harcamaları (şubeye bağlı kayıtlar,
 * şubenin para biriminde girilir) ve en altta kayıtlı giderlerle kâr / zarar (KDV hariç ciro − bu gider satırları,
 * `yabanciKar`; Genel bakış'ın kartıyla aynı sayı; P11). Yıl sütunu bu aya kadarki ayların toplamı. Ülkenin KDV oranı
 * bilinmiyorsa KDV hariç ciro ve kâr satırı çizilmez, not P10a'daki gibi. Mağazada (perakende) ve alış maliyetini gören rolde
 * altta ayrı kartta brüt marj (PN12; mağazanın kataloğunun alış fiyatıyla, maliyeti bilinmeyen satış ayrı; kâra girmez).
 *
 * Çizilmeyenler ve nedeni: mal alışları, devir ve mal maliyeti (Türk lirası faturalar, reçeteler ve sayım), motorun kâr /
 * zararı ve oranları (mal maliyeti ve bordroyla), yıl kartları ve dökümleri, ay sonu tahmini ve kâr hedefi (tahmin
 * Türkiye bordrosu ve mal maliyetiyle kurulur), personel satırları (Türkiye bordrosu: SGK, gelir vergisi), kira stopajı
 * (Türkiye vergisi), banka POS komisyonu ve komisyon faturaları, işletme geneli giderler ve elle yazılan hücreler (Türk
 * lirası; pnl_entries şubesizdir), faturası beklenen cari alımlar, laffogato.net online satışları ve şube kırılımı.
 * Hücreye yazılmaz: ciro ve açık gün Satışlar'ın ay bilgisinden, giderler kendi ekranlarından (setPnlCell yabancı şubede
 * reddeder)
 */
async function YabanciGelirGider({ searchParams, para, role }: { searchParams: PageProps<"/panel/gelir-gider">["searchParams"]; para: ParaBicimi; role: Role }) {
  const sp = await searchParams;
  // para-ağacı: modelden yalnız ayın kasa cirosu, açık günü, KDV hariç cirosu (ülkenin oranıyla) ve şubenin kendi sabit gider ve harcama hücreleri okunur; motorun Türk lirası metinleri (bordro, yemek kartı, komisyon) bu görünümde yazılmaz
  const model = await loadModel();
  const [scope, branches] = await Promise.all([currentBranchScope(), listBranches()]);
  const current = model.currentMonth;
  const thisYear = Number(current.slice(0, 4));
  const knownYears = [...new Set([...model.monthInfo.keys()].map((k) => Number(k.slice(0, 4))))];
  const latestYear = knownYears.includes(thisYear) || !knownYears.length ? thisYear : Math.max(...knownYears);
  const yilParam = Array.isArray(sp.yil) ? sp.yil[0] : sp.yil;
  const year = yilParam && /^\d{4}$/.test(yilParam) ? Number(yilParam) : latestYear;
  const years = [...new Set([...knownYears, thisYear, year])].sort();
  const yearCalcs = yearMonths(year).map((m) => ({ m, c: model.pnlMonth(m) }));
  // Sütunlar Türkiye tablosundaki gibi aktif aylar: bu aya kadar, cirosu, gideri ya da açık günü olan (sonrası henüz
  // başlamadı; boş ay sütun olmaz)
  const active = yearCalcs.filter(({ m, c }) => m <= current && (c.revenue !== null || c.expenses !== 0 || (c.info?.openDays ?? null) !== null));
  const months = active.map((x) => x.m);
  const calcs = active.map((x) => x.c);
  const sum = (cells: (number | null)[]): number | null => {
    const vals = cells.filter((v): v is number => v !== null);
    return vals.length ? vals.reduce((a, v) => a + v, 0) : null;
  };
  const fixedNames = new Map(model.ds.fixedExpenses.map((f) => [`fixed:${f.id}`, f.name]));
  // Ülkenin standart KDV oranı (P11): biliniyorsa KDV hariç ciro ve kayıtlı giderlerle kâr satırı çizilir
  const oran = model.ds.yabanciKdv?.oran ?? null;
  const rows: { key: string; label: string; sub?: string; cells: (number | null)[]; total: number | null; strong?: boolean; kar?: boolean }[] = model
    .pnlRowDefs(months)
    .filter((def) => yabanciPnlSatiriMi(def.key))
    .map((def) => {
      const cells = calcs.map((c) => model.pnlValue(c, def.key).value);
      return { key: def.key, label: def.key === "revenue" ? "Aylık ciro (KDV dahil – POS)" : pnlRowLabel(def, fixedNames), cells, total: sum(cells), strong: def.key === "revenue" };
    })
    // Gider satırı yalnız yılda tutarı varsa (boş kategori satırı Türkiye'nin kategorileridir)
    .filter((r) => r.strong || r.cells.some((v) => v !== null && v !== 0));
  // Ciro satırı tabloda başta
  rows.sort((a, b) => Number(b.strong) - Number(a.strong));
  if (oran !== null) {
    // KDV hariç ciro ciro satırının altında; kâr en altta: KDV hariç ciro − bu tablonun gider satırları (yabanciKar; Genel
    // bakış'ın kartıyla aynı hesap)
    const net = calcs.map((c) => c.revenueNet);
    rows.splice(1, 0, { key: "revenueNet", label: "Aylık ciro (KDV hariç)", sub: `Günün kasa KDV dökümünden; dökümü olmayan gün ülkenin oranıyla (${oranYazisi(oran)})`, cells: net, total: sum(net), strong: true });
    const kar = calcs.map((c) => yabanciKar(c).kar);
    rows.push({ key: "kar", label: YABANCI_KAR_ETIKETI, sub: YABANCI_KAR_NOTU, cells: kar, total: sum(kar), strong: true, kar: true });
  }
  // Önceki gün iadeli yıl (PN05): ciro satırının hemen altında net ciro (KDV dahil, Z − iade; motorun IADE_NET_KEY hücresi,
  // Türkiye tablosundaki satırla aynı sayı). İadesiz yılda satır yok: tablo bugünkü gibi
  const iadeli = calcs.some((c) => c.iade);
  if (iadeli) {
    const net = calcs.map((c) => model.pnlValue(c, IADE_NET_KEY).value);
    // Yıl toplamı tamsayı kuruşta (hücreler kuruş; boş ay sayılmaz, hepsi boşsa yok)
    const dolu = net.filter((v): v is number => v !== null);
    rows.splice(1, 0, { key: IADE_NET_KEY, label: IADE_NET_ETIKETI, sub: IADE_NET_ALT, cells: net, total: dolu.length ? sumKurus(dolu) : null });
  }
  const openDays = calcs.map((c) => c.info?.openDays ?? null);
  // Brüt marj (PN12): mağazanın kataloğunun alış fiyatıyla, ayrı tabloda (kâr / zarara girmez); ülkenin oranı biliniyorsa,
  // perakende şubede, alış maliyetini gören rolde ve yılın sütunlarında satış satırı varsa (src/server/perakende/brut-marj.ts)
  const brutlar = await yabanciBrutMarjlari(role, scope, branches, model.ds, months);
  const note = kdvHaricNotu("gelir-gider", subeYeri(scope, branches), para.birim, oran, iadeli, brutMarjNotta(role, scope, branches));
  const satislar = openableHref(role, "/panel/satislar");
  /** Kâr hücresinin rengi Türkiye tablosundaki gibi: zarar kırmızı, kâr yeşil */
  const karTonu = (v: number | null) => (v !== null && v < 0 ? "text-bad" : v !== null && v > 0 ? "text-good" : undefined);

  return (
    <>
      <PageHeader
        path="/panel/gelir-gider"
        role={role}
        title="Gelir-gider"
        description={
          oran !== null
            ? "Ay ay ciro, şubenin kendi giderleri ve kayıtlı giderlerle kâr / zarar, bu şubenin para biriminde."
            : "Ay ay ciro ve şubenin kendi giderleri, bu şubenin para biriminde; kâr / zarar henüz hesaplanmıyor."
        }
        more={
          oran !== null
            ? `Ciro Satışlar'daki ay bilgisinden ya da kasa raporlarından; KDV hariç tutarı günün kasa KDV dökümünden, dökümü olmayan gün ülkenin standart oranıyla (${oranYazisi(oran)}). Sabit giderler ayın açık gün oranıyla, harcamalar kendi kayıtlarından gelir; kâr / zarar KDV hariç ciro ile bu giderlerin farkıdır. ${YABANCI_KAR_NOTU} Tablo salt okunurdur.`
            : "Ciro Satışlar'daki ay bilgisinden ya da kasa raporlarından, sabit giderler ayın açık gün oranıyla, harcamalar kendi kayıtlarından gelir. Tablo salt okunurdur."
        }
        actions={
          years.length < 2 ? null : years.length <= MAX_YEAR_TABS ? (
            <SegmentedLinks
              label="Yıl"
              value={String(year)}
              options={years.map((y) => ({ value: String(y), label: String(y), href: `/panel/gelir-gider?yil=${y}` }))}
            />
          ) : (
            <YearPicker year={year} years={years} />
          )
        }
      />
      {/* ⌘K "Kâr / zarar" (#kar-zarar): ülkenin oranı biliniyorsa kâr satırı olan tabloya (satırın altındaki not neyin
          dahil olmadığını söyler), bilinmiyorsa notun üstüne (kâr hesaplanmıyor, not nedenini söyler) */}
      <HashScroll key={`capa-${year}`} />
      <div id={oran === null ? "kar-zarar" : undefined} className="mb-4 scroll-mt-20">
        <Notice
          tone="neutral"
          size="sm"
          title={note.title}
          text={note.text}
          action={satislar ? <NoticeLink href={satislar}>Ayın cirosu Satışlar&apos;da</NoticeLink> : undefined}
        />
      </div>
      <Card id={oran !== null ? "kar-zarar" : undefined} className={oran !== null ? "scroll-mt-20" : undefined}>
        <CardHeader
          title={oran !== null ? `Gelir, şubenin giderleri ve kâr / zarar · ${year}` : `Gelir ve şubenin giderleri · ${year}`}
          description="Tutarlar bu şubenin para biriminde; boş hücre: o ay kayıt yok."
        />
        {!months.length ? (
          <EmptyState icon={<CalendarRange />} title="Veri yok" description={`${year} için bu şubede ciro, gider ya da açık gün girilmemiş.`} />
        ) : (
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <TH sticky>
                    <span className="sr-only">Satır</span>
                  </TH>
                  {months.map((m) => (
                    <TH key={m} numeric>
                      {MONTH_NAMES[Number(m.slice(5, 7)) - 1].slice(0, 3)}
                    </TH>
                  ))}
                  <TH numeric>Yıl</TH>
                </tr>
              </THead>
              <tbody>
                <TR>
                  <TD sticky>Açık gün</TD>
                  {openDays.map((v, i) => (
                    <TD key={months[i]} numeric>
                      {v === null ? <span className="text-ink-mute">–</span> : num(v)}
                    </TD>
                  ))}
                  <TD numeric>{sum(openDays) === null ? <span className="text-ink-mute">–</span> : num(sum(openDays))}</TD>
                </TR>
                {rows.map((r) => (
                  <TR key={r.key}>
                    <TD sticky className={r.strong ? "font-semibold" : undefined}>
                      {r.label}
                      {r.sub ? <span className="block text-xs leading-4 font-normal text-pretty text-ink-mute">{r.sub}</span> : null}
                    </TD>
                    {r.cells.map((v, i) => (
                      <TD key={months[i]} numeric className={cn(r.strong && "font-semibold", r.kar && karTonu(v))}>
                        {v === null ? <span className="text-ink-mute">–</span> : para.tl(v)}
                      </TD>
                    ))}
                    <TD numeric className={cn("font-semibold", r.kar && karTonu(r.total))}>
                      {r.total === null ? <span className="text-ink-mute">–</span> : para.tl(r.total)}
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </TableWrap>
        )}
      </Card>
      {brutlar ? <YabanciBrutMarjTablosu year={year} months={months} brutlar={brutlar} para={para} iadeli={iadeli} /> : null}
    </>
  );
}

/**
 * Yabancı mağazanın brüt marjı yılın aylarında (PN12, K-12a; src/lib/yabanci-brut-marj.ts): ana tablonun sütunlarıyla, ayrı
 * kartta (kâr / zarar kayıtlı giderlerle kalır, brüt kâr ona girmez). Yıl sütunu ayların toplamı, marj ve bilinmeyen payı
 * toplamlardan (yabanciBrutMarjToplami). Satış satırı olmayan ay boş
 */
function YabanciBrutMarjTablosu({ year, months, brutlar, para, iadeli }: { year: number; months: readonly string[]; brutlar: ReadonlyMap<string, YabanciBrutMarj>; para: ParaBicimi; iadeli: boolean }) {
  const aylar = months.map((m) => brutlar.get(m) ?? null);
  const yil = yabanciBrutMarjToplami(aylar.filter((a): a is YabanciBrutMarj => a !== null));
  const tutar = (v: number | null | undefined) => (v === null || v === undefined ? <span className="text-ink-mute">–</span> : para.tl(v));
  const oran = (v: number | null | undefined) => (v === null || v === undefined ? <span className="text-ink-mute">–</span> : pct(v));
  const satirlar: { key: string; label: string; sub?: string; deger: (a: YabanciBrutMarj) => ReactNode; strong?: boolean }[] = [
    { key: "net", label: "Satış (KDV hariç; alış fiyatı bilinen)", deger: (a) => tutar(a.bilinen.net) },
    { key: "maliyet", label: "Mal maliyeti (alış fiyatı × satılan adet)", deger: (a) => tutar(a.bilinen.maliyet) },
    { key: "brut", label: YABANCI_BRUT_ETIKETI, deger: (a) => tutar(a.brut), strong: true },
    { key: "marj", label: "Brüt marj", deger: (a) => oran(a.marj) },
    { key: "bilinmeyen", label: "Maliyeti bilinmeyen satış (KDV dahil)", sub: "Brüt kâra girmez", deger: (a) => tutar(a.bilinmeyen.ciro) },
    { key: "pay", label: "Maliyeti bilinmeyen payı", sub: "Ayın satış cirosunda (KDV dahil)", deger: (a) => oran(a.bilinmeyen.pay) },
  ];
  return (
    <Card id="brut-marj" className="mt-4 scroll-mt-20">
      <CardHeader
        title={`${YABANCI_BRUT_ETIKETI} · ${year}`}
        description={
          <span className="inline-flex items-center gap-1.5">
            Mağazanın kataloğundaki alış fiyatlarıyla; kâr / zarara girmez.
            <InfoTip text={yabanciBrutNotu(iadeli)} />
          </span>
        }
      />
      <TableWrap>
        <Table>
          <THead>
            <tr>
              <TH sticky>
                <span className="sr-only">Satır</span>
              </TH>
              {months.map((m) => (
                <TH key={m} numeric>
                  {MONTH_NAMES[Number(m.slice(5, 7)) - 1].slice(0, 3)}
                </TH>
              ))}
              <TH numeric>Yıl</TH>
            </tr>
          </THead>
          <tbody>
            {satirlar.map((r) => (
              <TR key={r.key}>
                <TD sticky className={r.strong ? "font-semibold" : undefined}>
                  {r.label}
                  {r.sub ? <span className="block text-xs leading-4 font-normal text-pretty text-ink-mute">{r.sub}</span> : null}
                </TD>
                {aylar.map((a, i) => (
                  <TD key={months[i]} numeric className={r.strong ? "font-semibold" : undefined}>
                    {a === null ? <span className="text-ink-mute">–</span> : r.deger(a)}
                  </TD>
                ))}
                <TD numeric className="font-semibold">
                  {r.deger(yil)}
                </TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </TableWrap>
    </Card>
  );
}
