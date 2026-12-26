import { desc } from "drizzle-orm";
import { AlertTriangle, CircleAlert, ClipboardList, Globe, Info, Link2, Receipt, Scale, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { DilKoku } from "@/components/dil/dil-koku";
import { KapaliEkran, tipKapisi } from "@/components/panel/tip-kapisi";
import { BranchViewChip } from "@/components/panel/branch-view-chip";
import { MonthPicker, MonthPickerSkeleton } from "@/components/panel/month-picker";
import { PageHeader } from "@/components/panel/page-header";
import { SalesSourceLine } from "@/components/panel/sales-source-line";
import { SectionTabs } from "@/components/panel/section-tabs";
import { ActivityItem, ActivityList } from "@/components/ui/activity";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardContent, CardHeader, Well } from "@/components/ui/card";
import type { PastelTone } from "@/components/ui/icon-tile";
import { EmptyState, InfoTip, KeyValue, PageSkeleton, Stat } from "@/components/ui/misc";
import { Notice, NoticeLink } from "@/components/ui/notice";
import { StatBreakdown } from "@/components/ui/stat-breakdown";
import { kasaCumlede } from "@/lib/asilpos/kasa-adi";
import { tumuMu } from "@/lib/branches";
import { createModel } from "@/lib/calc/engine";
import { alerts, consistency, listDaysText, type Alert } from "@/lib/calc/insights";
import type { Dil } from "@/lib/dil";
import { bicim } from "@/lib/dil/bicim";
import { monthKasa, type MonthKasa } from "@/lib/asilpos/kasa";
import { HOLDS_HREF } from "@/lib/price-hold";
import { salesSourceOf } from "@/lib/sales-source";
import { sizeLabel, type OptionKind } from "@/lib/site-sales/calc";
import { acikAdres, kapsamliMi, yoneticiSubeyiGorur } from "@/lib/yonetici-kapsami";
import { requireAdmin } from "@/server/auth/dal";
import { areaScope } from "@/server/branch-scope";
import { listBranches } from "@/server/branches";
import { loadBranchPurchases } from "@/server/data/purchase-lots";
import { pendingWasteSummary } from "@/server/data/waste-requests";
import { availableMonths, loadDataset, resolveMonth } from "@/server/data/dataset";
import { getDb, schema as s } from "@/server/db";
import { istekDili, sayfaBasligi } from "@/server/dil";
import { siteLinkSecret } from "@/server/site-link";

import { branchPurchaseNote } from "./branch-note";
import { consistencyBreakdowns, hasNegative } from "./breakdowns";
import { ConsistencyTable, CountUp, Findings, SeverityBar } from "./consistency-client";
import { severityOf } from "./severity";
import { tutarlilikMetin } from "./tutarlilik-metin";

// Bir ekran bir ad (docs/planlar/ux-sade.md §3.6): kenar çubuğu, sekme ve başlık aynı
export const generateMetadata = (): Promise<Metadata> => sayfaBasligi((dil) => tutarlilikMetin(dil).baslik);

export default function ConsistencyPage({ searchParams }: PageProps<"/panel/tutarlilik">) {
  return (
    <Suspense fallback={<PageSkeleton rows={12} />}>
      <DilKoku>
        <DilliSayfa searchParams={searchParams} />
      </DilKoku>
    </Suspense>
  );
}

/** Başlık kişinin dilinde: içerik okunurken de görünür. Eski uzun açıklama başlıktaki ⓘ "Nasıl çalışır?"da (docs/planlar/ux-sade.md §8) */
async function DilliSayfa({ searchParams }: { searchParams: PageProps<"/panel/tutarlilik">["searchParams"] }) {
  const dil = await istekDili();
  const soz = tutarlilikMetin(dil);
  return (
    <Suspense
      fallback={
        <>
          {/* Yüklenen başlıkla aynı boy (açıklama, ay seçicinin yeri): Stok sekmeleri içerik gelince kaymaz */}
          <PageHeader
            path="/panel/tutarlilik"
            title={soz.baslik}
            description={soz.aciklama}
            more={soz.dahaFazla}
            actions={<MonthPickerSkeleton />}
            tabs={<SectionTabs section="stok" current="/panel/tutarlilik" role="admin" dil={dil} />}
            dil={dil}
          />
          <PageSkeleton rows={12} />
        </>
      }
    >
      <ConsistencyContent searchParams={searchParams} dil={dil} />
    </Suspense>
  );
}

/** Otomatik kontrol düzeyi → AkmanOS recent-activity kuyusu (0 yeşil · 1 turuncu · 2 mavi · 3 kırmızı) */
const ALERT_STYLE: Record<Alert["level"], { icon: typeof Info; tone: PastelTone; ad: "onemli" | "uyari" | "bilgi"; dot?: "danger" }> = {
  danger: { icon: CircleAlert, tone: 3, ad: "onemli", dot: "danger" },
  warning: { icon: AlertTriangle, tone: 1, ad: "uyari" },
  info: { icon: Info, tone: 2, ad: "bilgi" },
};

async function ConsistencyContent({ searchParams, dil }: { searchParams: PageProps<"/panel/tutarlilik">["searchParams"]; dil: Dil }) {
  const soz = tutarlilikMetin(dil);
  const { monthLabel, num, tl } = bicim(dil);
  const me = await requireAdmin("sube");
  // Şubelerle sınırlı yönetici (docs/ROLLER.md): bulguların hangi şubeye ait olduğu yazmaz, ona gösterilmez; elle alım miktarları işletme
  // genelinindir (yalnız bütün Türk lirası şubeleri onunsa). Öbür hesaplarda bugünkü ekran
  const sinirli = kapsamliMi(me);
  const ortak = yoneticiSubeyiGorur(me, null);
  // Fiyat onayı Hammaddeler'de: ekranı kişiye kapalıysa işareti kalır, bağlantısı çizilmez
  const onayAcik = acikAdres(me, HOLDS_HREF) !== null;
  // Şube tipine bağlı ekran (KP-10; src/lib/sube-tipi.ts TIPLI_EKRANLAR): seçili şubenin tipinde kapalıysa kart
  const kapali = await tipKapisi("/panel/tutarlilik", { admin: true });
  if (kapali) {
    return <KapaliEkran path="/panel/tutarlilik" baslik={<PageHeader path="/panel/tutarlilik" title={soz.baslik} description={soz.aciklama} more={soz.dahaFazla} dil={dil} />} kart={kapali} />;
  }
  const sp = await searchParams;
  // Tutarlılık alanının kipi (şube ayrımı parça 5; docs/SUBE.md › Şube ayrımı): şube kipinde şubenin satışı, Z'si, reçete
  // kullanımı, sayımı ve zayisi; alınan yalnız şubeye seçilmiş faturalardan (işletme geneli fatura ve elle alım dahil
  // değil, sayısı söylenir). Firma kipinde ve "Tümü"de bütün şubeler ve bütün faturalar (bugünkü gibi)
  // şube-ayrımı: alan.tutarlilik
  const scope = await areaScope("tutarlilik");
  const branchMode = !tumuMu(scope);
  const [data, findings, linkedRows, own, branches] = await Promise.all([
    loadDataset({ scope }),
    // Bulgular firmanın (şube sütunu yok): her kipte hepsi, şube kipinde "Firma geneli" rozetiyle
    sinirli ? [] : getDb().select().from(s.findings).orderBy(desc(s.findings.createdAt), desc(s.findings.id)),
    // Paraşüt'teki bir ürüne bağlı hammaddeler: alımı faturadan gelir; bu ay faturası yoksa toplu "Alım yok (0)"
    getDb().selectDistinct({ id: s.parasutProductLinks.ingredientId }).from(s.parasutProductLinks),
    branchMode ? loadBranchPurchases(scope).catch(() => null) : null,
    listBranches(),
  ]);
  // Şube kipinde alınan (ve çarpanı şüpheli alış) şubeye seçilmiş faturalardan: veri kümesinin firmanın alımı yerine
  const model = createModel(own ? { ...data, purchaseQuantities: own.quantities, heldPurchases: own.held } : data);
  const linked = new Set(linkedRows.map((r) => r.id));
  const month = resolveMonth(sp.ay, model);
  // Bu aya düşen, onay bekleyen geç zayi / ikram ve silme istekleri (dalga 10 §2.8): onaylanırsa tutarlılık değişir.
  // Görünümün şubesinin istekleri (şube kipinde öbür şubenin isteği bu şubenin tutarlılığını değiştirmez)
  const waiting = await pendingWasteSummary({ month, scope }).catch(() => null);
  const branchName = branchMode ? (branches.find((b) => b.id === scope)?.name ?? scope) : null;
  const outside = (ortak ? own?.outside[month] : null) ?? { invoices: 0, manual: 0 };
  const basisNote = branchMode ? branchPurchaseNote(outside, dil) : null;
  const c = consistency(model, month);
  // Kişiye kapalı ekrana götüren kontrol çizilmez (işletme geneli ekranlar)
  const autos = alerts(model, month, dil).filter((a) => !sinirli || !a.href || acikAdres(me, a.href) !== null);
  // Ayın ayarı (docs/AYARLAR.md): KDV, komisyon ve fire sonradan değişse de geçmiş ay kendi değeriyle
  const st = model.settingsAt(month);
  // Ayın kasası (metinler; geçiş günü boşken ve öncesinde "ModPOS", sonra "AsilPOS"; denetim E-39)
  const mk = monthKasa(month, st.asilposGecisGunu, undefined, "tr"); // dil-sabit: kasanın saklanan adı; ekrana kasaAdi ve kasaCumlede ile kişinin dilinde yazılır
  const ml = monthLabel(month);
  // Ayın satış kaynağı (docs/planlar/ux-sade.md §10): "yükleyin" yalnız elle yüklenen ayda
  const source = salesSourceOf(month, st.asilposGecisGunu, model.ds.asilposSales, undefined, dil);

  const listDays = c.sales.listPeriod ? listDaysText(c.sales.listPeriod, dil) : null;
  const salesRows: { label: string; value: string; note?: string; strong?: boolean }[] = [
    { label: soz.urunListesiToplamiIndirim, value: tl(c.sales.listTotal), note: soz.satislarSayfasindakiPosUrunleri },
    // Süren ayda yapıştırılan liste kasa raporlarından kısaysa indirim ve POS cirosu listenin günlerinin
    {
      label: listDays ? soz.yoneticiIndirimleriGunlu(listDays) : soz.yoneticiIndirimleriEksi,
      value: tl(-c.sales.discounts),
      note:
        [
          listDays ? soz.indirimGunleri(listDays) : null,
          c.sales.asilposLines ? soz.asilposSatirlariIndirimliGelir : null,
        ]
          .filter(Boolean)
          .join(". ") || undefined,
    },
    { label: soz.hesaplananCiroListeIndirim, value: tl(c.sales.computed), strong: true },
    {
      label: listDays ? soz.posCiroRaporuGunlu(listDays) : soz.posCiroRaporu,
      value: tl(c.sales.pos),
      note: listDays ? soz.zToplamiGunleri(listDays) : soz.ayBilgileri,
    },
    { label: soz.fark, value: c.sales.diff === null ? "–" : tl(c.sales.diff), strong: true },
    { label: soz.odenmezSahipPersonelTuketimi, value: tl(c.sales.offRevenue), note: soz.satisListesineDahilDegilCiroya },
    {
      label: soz.odenmezlerinTahminiMalzemeMaliyeti,
      value: tl(c.sales.offRevenueCost),
      note: soz.tutarKdvOrtalamaMaliyetOrani,
    },
  ];
  const salesDiffPct = num((Math.abs(c.sales.diff ?? 0) / (c.sales.pos || 1)) * 100, 1);
  const salesMessage = c.sales.ok
    ? soz.tutarliFark(salesDiffPct)
    : c.sales.pos === null
      ? soz.posGirilmemis
      : soz.kontrolEdinFarkDen;

  const ingredientOptions = model.ds.ingredients
    .filter((i) => i.active && i.priceSource === "manual")
    .map((i) => ({ id: i.id, name: i.name, unit: i.unit }))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));

  const severities = c.rows.map((r) => severityOf({ usage: r.usage, purchased: r.purchased, ratio: r.ratio, held: r.held, rejected: r.rejected }));
  const bigCount = severities.filter((x) => x === "big").length;
  const diffCount = severities.filter((x) => x === "big" || x === "diff").length;
  const purchasedCount = c.rows.filter((r) => r.purchased !== null).length;
  // Kartlara dokununca açılan döküm: malzeme malzeme, kartın rakamını tutar (breakdowns.ts)
  const bd = consistencyBreakdowns(c, month, dil);

  return (
    <>
      <PageHeader
        path="/panel/tutarlilik"
        title={soz.baslik}
        description={soz.aciklama}
        more={soz.dahaFazla}
        meta={<SalesSourceLine source={source} />}
        actions={<MonthPicker months={availableMonths(model)} value={month} />}
        tabs={<SectionTabs section="stok" current="/panel/tutarlilik" role="admin" dil={dil} />}
        dil={dil}
      />
      {/* Şube seçiliyken: Tutarlılık alanının kipi (şube ayrımı D) */}
      <BranchViewChip area="tutarlilik" className="mb-4" dil={dil} />
      {branchMode && basisNote ? <Notice tone="neutral" size="sm" className="mb-4" title={soz.alinanYalnizSube(branchName ?? "")} text={basisNote} /> : null}

      {waiting?.count ? (
        <Notice
          tone="warn"
          className="mb-4"
          title={soz.onayBekleyenZayi(num(waiting.count))}
          action={<NoticeLink href={`/panel/onaylar#istek-${waiting.firstId}`}>{soz.onaylar}</NoticeLink>}
        />
      ) : null}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-6">
        <StatBreakdown
          title={soz.buyukFarkAyi(ml)}
          description={soz.alimiGirilenMalzemelerdeAlinan}
          groups={bd.severity}
          total={bigCount}
          totalLabel={soz.buyukFark}
          unit="count" // dil-sabit: dökümün birimi, ekrana yazılmaz
          order="given"
          shares={false}
          empty={soz.buAyAlimMiktari}
        >
          <Stat
            icon={<AlertTriangle />}
            label={soz.buyukFark}
            value={<CountUp value={bigCount} />}
            suffix={purchasedCount ? soz.malzemeEki(bigCount) : undefined}
            tone={!purchasedCount ? "default" : bigCount ? "bad" : diffCount ? "warn" : "good"}
            info={soz.buyukFarkAlinanMiktar}
            sub={purchasedCount ? soz.malzemedeFarkVarAlim(num(diffCount), num(purchasedCount)) : soz.buAyAlimGirilmemis}
          >
            {purchasedCount ? <SeverityBar big={bigCount} diff={diffCount - bigCount} ok={purchasedCount - diffCount} /> : null}
          </Stat>
        </StatBreakdown>
        <StatBreakdown
          title={soz.faturaFarkiAyi(ml)}
          description={soz.alimiGirilenMalzemelerAlinan}
          groups={bd.diff}
          total={c.totalDiff}
          totalLabel={soz.faturaFarki}
          shares={!hasNegative(bd.diff)}
          empty={soz.buAyAlimMiktariGirilmemis}
        >
          <Stat
            icon={<Scale />}
            label={soz.faturaFarki}
            value={<CountUp value={c.totalDiff} kind="tl" />}
            info={soz.receteFaturaAlinanReceteye}
            sub={soz.alinanReceteyeGoreKullanilan}
          />
        </StatBreakdown>
        <StatBreakdown
          title={soz.sayimSapmasiAyi(ml)}
          description={soz.gercekTuketimGecenAy}
          groups={bd.variance}
          total={c.hasStockComparison ? c.totalVariance : 0}
          totalDisplay={c.hasStockComparison ? undefined : "–"}
          totalLabel={soz.sayimSapmasi}
          shares={!hasNegative(bd.variance)}
          empty={soz.ikiAyinSayimiYok}
        >
          <Stat
            icon={<ClipboardList />}
            label={soz.sayimSapmasi}
            value={c.hasStockComparison ? <CountUp value={c.totalVariance} kind="tl" /> : "–"}
            tone={c.hasStockComparison && c.totalVariance > 0 ? "bad" : "default"}
            info={soz.gercekTuketimGecenAySayimi}
            sub={
              <>
                {c.hasStockComparison ? (
                  soz.gercekTuketimReceteyeGore
                ) : c.hasCounts ? (
                  soz.ikiAyinSayimiVar
                ) : (
                  <Link href={`/panel/sayim?ay=${month}`} className="-my-3.5 inline-block py-3.5 font-medium text-ink-soft underline underline-offset-2 hover:text-ink">
                    {soz.ikiAyinSayimiGerekli}
                  </Link>
                )}
                {c.needsPurchaseCount ? (
                  <Link
                    href={`/panel/tutarlilik?ay=${month}&eksik=1`}
                    className="-my-3 block py-3 font-medium text-warn underline underline-offset-2 hover:text-ink"
                  >
                    {soz.malzemedeAlimGirilmeli(num(c.needsPurchaseCount))}
                  </Link>
                ) : null}
                {c.heldCount ? (
                  // Çarpanı onay bekleyen fatura alınana girmedi (stok partileriyle aynı); sapma onaydan sonra
                  onayAcik ? (
                    <Link href={HOLDS_HREF} className="-my-3 block py-3 font-medium text-warn underline underline-offset-2 hover:text-ink">
                      {soz.malzemedeFiyatOnayiBekliyor(num(c.heldCount))}
                    </Link>
                  ) : (
                    <span className="block font-medium text-warn">{soz.malzemedeFiyatOnayiBekliyor(num(c.heldCount))}</span>
                  )
                ) : null}
                {c.rejectedCount ? (
                  // Fiyatı reddedilen fatura alınana girmedi; bekleyen öneri yok, ayın alımı tabloda elle yazılır
                  <Link href="#malzeme-tablosu" className="-my-3 block py-3 font-medium text-warn underline underline-offset-2 hover:text-ink">
                    {soz.malzemedeReddedilenFaturaAlinana(num(c.rejectedCount))}
                  </Link>
                ) : null}
                {c.unreciped.count ? (
                  <span className="block">
                    {soz.recetesizTuketimMalzeme(num(c.unreciped.count), tl(c.unreciped.amount))}
                  </span>
                ) : null}
                {c.waste.zayi.count + c.waste.ikram.count ? (
                  <Link href={`/panel/zayi?ay=${month}`} className="-my-3 block py-3 font-medium text-ink-soft underline underline-offset-2 hover:text-ink">
                    {c.hasStockComparison
                      ? soz.kayitliZayiIkramAciklanamayan(tl(c.totalRecorded), tl(c.totalUnexplained))
                      : soz.kayitliZayiIkram(num(c.waste.zayi.count), c.waste.zayi.asilpos ? soz.asilpostan(num(c.waste.zayi.asilpos)) : "", num(c.waste.ikram.count), c.waste.ikram.asilpos ? soz.asilpostan(num(c.waste.ikram.asilpos)) : "")}
                  </Link>
                ) : null}
              </>
            }
          />
        </StatBreakdown>
        <StatBreakdown
          title={soz.satisPosAyi(ml)}
          description={soz.urunListesiYoneticiIndirimleri(c.sales.ok ? soz.buAyFark(salesDiffPct) : "")}
          groups={bd.sales}
          total={c.sales.diff ?? 0}
          totalDisplay={c.sales.diff === null ? "–" : undefined}
          totalLabel={soz.farkHesaplananPos}
          order="given"
          shares={false}
          empty={soz.satisYokDokum(source.kind === "modpos-rapor" ? "." : soz.gelinceCikar, source.missing)}
        >
          <Stat
            icon={<Receipt />}
            label={soz.satisPos}
            value={!c.sales.hasLines ? soz.raporYok : c.sales.ok ? soz.tutarli : c.sales.pos === null ? soz.posYok : <CountUp value={c.sales.diff ?? 0} kind="tl" />}
            tone={!c.sales.hasLines ? "default" : c.sales.ok ? "good" : "warn"}
            sub={!c.sales.hasLines ? soz.buAySatisVerisiYok : c.sales.ok ? soz.farkYuzde(salesDiffPct) : c.sales.pos === null ? soz.posGirilmemis : soz.farkDenBuyuk}
          />
        </StatBreakdown>
      </div>

      <ConsistencyTable
        key={month}
        month={month}
        monthLabel={ml}
        onayAcik={onayAcik}
        kasa={mk.short}
        salesSource={{ kind: source.kind, missing: source.missing }}
        readOnly={!ortak ? soz.elleAlimMiktarlariButun : branchMode ? soz.elleAlimFirmaninTumu : null}
        rows={c.rows.map((r) => ({
          ingredientId: r.ingredient.id,
          name: r.ingredient.name,
          unit: r.ingredient.unit,
          unitCost: r.unitCost,
          usage: r.usage,
          onlineUsage: r.onlineUsage,
          purchased: r.purchased,
          held: r.held,
          rejected: r.rejected,
          linked: linked.has(r.ingredient.id),
          ratio: r.ratio,
          diffAmount: r.diffAmount,
          opening: r.opening,
          closing: r.closing,
          actualUsage: r.actualUsage,
          variance: r.variance,
          varianceAmount: r.varianceAmount,
          stockDrop: r.stockDrop,
          stock: r.stock,
          inRecipe: r.inRecipe,
          note: r.note,
          recorded: r.zayi + r.ikram,
          unexplainedAmount: r.unexplainedAmount,
        }))}
        totalDiff={c.totalDiff}
        totalVariance={c.totalVariance}
        hasStock={c.hasCounts}
        hasComparison={c.hasStockComparison}
        ingredients={ingredientOptions}
        fire={st.fire}
      />

      <OnlineSalesCard online={c.online} month={month} monthLabel={ml} configured={Boolean(siteLinkSecret())} baglaAcik={acikAdres(me, "/panel/urunler/site") !== null} kasa={mk.short} dil={dil} />

      <div className="mt-6 grid gap-4 lg:grid-cols-2 lg:gap-6">
        <Card>
          <CardHeader icon={<Receipt />} title={soz.satisKaynaklariTutuyorMu} description={soz.posUrunListesiIle(ml)} />
          <CardContent>
            {c.sales.hasLines ? (
              <>
                <Well className="divide-y divide-line py-1">
                  {salesRows.map((r) => (
                    <KeyValue
                      key={r.label}
                      strong={r.strong}
                      label={
                        <span>
                          {r.label}
                          {r.note ? <InfoTip text={r.note} className="ml-1.5" /> : null}
                        </span>
                      }
                      // Uzun etiketin yanında tutar "18.815 / ₺" diye ikiye bölünmesin
                      value={<span className="whitespace-nowrap">{r.value}</span>}
                    />
                  ))}
                </Well>
                <Notice tone={c.sales.ok ? "good" : "warn"} className="mt-3" title={salesMessage} />
              </>
            ) : (
              <Well>
                <EmptyState
                  icon={<Receipt />}
                  title={soz.buAyIcinSatis}
                  description={`${source.kind === "modpos-rapor" ? "" : soz.satisGelince}${source.missing}.`}
                  action={
                    <ButtonLink href={`/panel/satislar?ay=${month}`} variant="secondary">
                      {soz.satislaraGit}
                    </ButtonLink>
                  }
                />
              </Well>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            icon={<ShieldCheck />}
            title={soz.otomatikKontroller}
            description={soz.sistemHerSayfaAcilisinda}
            meta={autos.length ? <span className="tabular">{soz.uyariSayisi(num(autos.length))}</span> : undefined}
          />
          <CardContent>
            {autos.length ? (
              <ActivityList className="-mt-2">
                {autos.map((a, i) => {
                  const { icon: Icon, tone, ad, dot } = ALERT_STYLE[a.level];
                  return (
                    <ActivityItem
                      key={i}
                      wrap
                      icon={<Icon />}
                      tone={tone}
                      dot={dot}
                      href={a.href}
                      aside={soz[ad]}
                      title={a.title}
                      description={a.detail}
                    />
                  );
                })}
              </ActivityList>
            ) : (
              <Notice tone="good" title={soz.herSeyYolundaGorunuyor} />
            )}
          </CardContent>
        </Card>
      </div>

      {sinirli ? null : (
      <div className="mt-6">
        {branchMode ? (
          // Bulguların şubesi yok: şube kipinde liste yok, yalnız sayı ("N bulgu · Tümü'de"; şube ayrımı 3, 2 Aralık 2026)
          <Notice tone="neutral" size="sm" title={findings.length ? soz.bulguTumuDe(num(findings.length)) : soz.kayitliBulguYok}>
            {findings.length ? soz.bulgularinSubesiYokBu : soz.bulgularFirmanindirSubesiYok}
          </Notice>
        ) : (
        <Findings
          scopeBadge={null}
          items={findings.map((f) => ({
            id: f.id,
            section: f.section,
            title: f.title,
            detail: f.detail,
            resolved: f.resolved,
            createdAt: f.createdAt.toISOString(),
          }))}
        />
        )}
      </div>
      )}
    </>
  );
}

/** Seçenek ürünlerinin kişinin dilindeki adı */
const SECENEK: Record<OptionKind, "ekstraShot" | "surup" | "alternatifSut"> = { extraShots: "ekstraShot", syrups: "surup", milks: "alternatifSut" };

/**
 * laffogato.net online kafe siparişlerinin tüketimi (docs/SITE-SATIS.md): ModPOS satışlarından ayrı bir kaynak. Satırlar
 * menü bağlantısıyla ürünlere eşlenir; eşlenen satırların malzemesi beklenen tüketime eklenir (tabloda "online"),
 * eşlenmeyenler listelenir: ürünü laffogato.net menüsündeki kalemine bağlayınca tüketime girer.
 */
function OnlineSalesCard({
  online,
  month,
  monthLabel: ml,
  configured,
  kasa,
  baglaAcik,
  dil,
}: {
  dil: Dil;
  online: ReturnType<typeof consistency>["online"];
  month: string;
  kasa: MonthKasa["short"];
  monthLabel: string;
  configured: boolean;
  /** Site menüsü ekranı kişiye açık mı: değilse "Ürünleri bağla" çizilmez */
  baglaAcik: boolean;
}) {
  const soz = tutarlilikMetin(dil);
  const { num, tarihSaat } = bicim(dil);
  if (!online && !configured) return null;
  return (
    <Card className="mt-6">
      <CardHeader
        icon={<Globe />}
        title={soz.onlineKafeSiparisleriLaffogato}
        description={soz.uygulamaVeWebSiparislerinin(ml, kasaCumlede(kasa, dil))}
        actions={
          baglaAcik && online?.unmapped.length ? (
            <ButtonLink href="/panel/urunler/site" variant="secondary" size="sm">
              <Link2 size={14} />{soz.urunleriBagla}
            </ButtonLink>
          ) : undefined
        }
      />
      <CardContent className="space-y-3 text-sm">
        {online ? (
          <>
            <p className="text-ink-soft">
              {soz.siparisAdetUruneEslendi(num(online.orders), num(online.mappedQty), online.unmappedQty ? soz.adetEslenmedi(num(online.unmappedQty)) : "")}
              <span className="text-ink-mute">{soz.cekildi(tarihSaat(online.pulledAt), online.closed ? "" : soz.aySuruyor)}</span>
            </p>
            {online.options.length ? (
              // Seçenekler (site gönderiyorsa): ürünü olan reçetesiyle beklenen tüketime girer, olmayan listelenir
              <p className="text-[13px] text-ink-soft">
                {soz.secenekler}
                {online.options.map((o, i) => (
                  <span key={o.kind}>
                    {i ? " · " : ""}
                    {num(o.qty)} {soz[SECENEK[o.kind]](o.qty)}{" "}
                    {o.productName ? (
                      <span className="text-ink-mute">{soz.recetesiyle(o.productName)}</span>
                    ) : (
                      <span className="text-warn">{soz.paneldeUrunuYokTuketime}</span>
                    )}
                  </span>
                ))}
              </p>
            ) : null}
            {online.unmapped.length ? (
              <Notice tone="warn" risk="para" title={soz.onlineSatirPanelUrunune(num(online.unmapped.length))}>
                <ul className="space-y-0.5">
                  {online.unmapped.map((l, i) => (
                    <li key={`${l.menuItemId}-${l.size}-${i}`}>
                      {l.qty}× {l.name}
                      {sizeLabel(l.size) ? ` ${sizeLabel(l.size)}` : ""}
                      <span className="text-ink-mute">{l.menuItemId ? ` (${l.menuItemId}, ${l.size === "L" ? soz.lYuvasi : soz.mYuvasi})` : soz.kalemsizSatir}</span>
                    </li>
                  ))}
                </ul>
              </Notice>
            ) : online.mapped.length ? (
              <Notice tone="good" size="sm" title={soz.butunOnlineSatirlarPanel} />
            ) : null}
          </>
        ) : (
          <p className="text-ink-mute">
            {soz.onlineCekilmedi}
            <Link href={`/panel/gelir-gider?yil=${month.slice(0, 4)}`} className="font-medium text-ink underline underline-offset-2">
              {soz.sitedenCekin}
            </Link>
            {soz.herSabahCekilir}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
