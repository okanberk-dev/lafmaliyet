"use client";

import {
  Calculator,
  ChartScatter,
  Eye,
  ListOrdered,
  Puzzle,
  RotateCcw,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Target,
  Tractor,
  TrendingDown,
  Wallet,
} from "lucide-react";
import { LayoutGroup, motion } from "motion/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Activity, useCallback, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { useCalmMotion } from "@/components/ui/motion";
import { AnimatedNumber } from "@/components/akmanos/charts/animated-number";
import { EASE_OUT, SPRING_PRESS, SPRING_SWAP } from "@/components/akmanos/lib/motion-ease";
import { RangeSlider } from "@/components/akmanos/range-slider";
import { MenuMatrix } from "@/components/charts";
import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { Badge, type Tone } from "@/components/ui/badge";
import { Button, IconLink } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, Well } from "@/components/ui/card";
import { clearQuery, FilterBar, FilterChip, matches, SearchField, useQueryState, useQueryText } from "@/components/ui/filters";
import { Field, NumberInput, Select } from "@/components/ui/form";
import { IconTile, type PastelTone } from "@/components/ui/icon-tile";
import { EmptyState, GrowthPill, InfoTip, Signed, Stat } from "@/components/ui/misc";
import { Notice } from "@/components/ui/notice";
import { Pagination, usePaged } from "@/components/ui/pagination";
import { Segmented } from "@/components/ui/segmented";
import { StatBreakdown } from "@/components/ui/stat-breakdown";
import { SortButton, Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import { aliasSearchText } from "@/lib/product-aliases";
import { ESKI_KASA, kasaCumlede } from "@/lib/asilpos/kasa-adi";
import { basabasMetin } from "@/lib/basabas-metin";
import type { BreakdownRow } from "@/lib/breakdown";
import { applyScenario, type MenuClass, type ScenarioBase } from "@/lib/calc/insights";
import type { MonthKasa } from "@/lib/asilpos/kasa";
import type { Dil } from "@/lib/dil";
import { belirsizMi, bicim, sayiYa, type OkunanSayi } from "@/lib/dil/bicim";
import { belirsizSozu } from "@/lib/dil/sayi-metin";
import { taslakSayisi } from "@/lib/dil/taslak-sayi";
import { cn } from "@/lib/utils";

import { productHref } from "../urunler/logic";
import { analizMetin } from "./analiz-metin";
import { breakEvenGroups, breakEvenNeedGroups, breakEvenNeeds, profitGroups, signedTl, targetDaily, targetGroups } from "./breakdowns";
import { cardSorts, DEFAULT_SORT, flipSign, normalizeSign, parseSort, selectionAfterSign, sortSlug, type SortDir, type SortKey } from "./logic";

/* ───────────────────────── Ortak hareket ───────────────────────── */

/**
 * AkmanOS sayacı (charts/animated-number): değer açılışta ve her değişimde yumuşakça sayılır, her karede
 * okuyanın dilinde biçimlenir. Ekran okuyucu yalnızca son değeri duyar; hareket azaltıldığında doğrudan son değer yazılır.
 */
function CountUp({ value, tur = "tutar" }: { value: number | null | undefined; tur?: "tutar" | "adet" }) {
  const { num, tl } = useBicim();
  const format = useCallback((v: number) => (tur === "adet" ? num(v) : tl(v)), [num, tl, tur]);
  if (value === null || value === undefined || !Number.isFinite(value)) return <>–</>;
  return (
    <>
      <span className="sr-only">{format(value)}</span>
      <span aria-hidden="true">
        <AnimatedNumber value={value} format={format} />
      </span>
    </>
  );
}

/**
 * Sırayla belirme (karolar için): kısa yukarı kayma + solma, hareket azaltılmışsa anında.
 * `initial` sunucuda da istemcide de aynı kalır (useReducedMotion sunucuda null döner); yalnızca süre değişir,
 * böylece hareketi azaltan kullanıcıda hidrasyon uyuşmazlığı olmaz.
 */
const REVEAL_FROM = { opacity: 0, y: 8 } as const;
const revealTransition = (reduce: boolean | null, index: number) =>
  reduce ? { duration: 0 } : { duration: 0.34, ease: EASE_OUT, delay: index * 0.05 };

function Reveal({ index, className, children }: { index: number; className?: string; children: ReactNode }) {
  const reduce = useCalmMotion();
  return (
    <motion.div className={className} initial={reduce ? false : REVEAL_FROM} animate={{ opacity: 1, y: 0 }} transition={revealTransition(reduce, index)}>
      {children}
    </motion.div>
  );
}

/* ───────────────────────── Sekmeler ───────────────────────── */

export type AnalysisView = "menu" | "senaryo";

/**
 * Sayfanın iki aracı arasında bölümlü seçim. İki araç da bağlı kalır (React <Activity>): sekme değişince
 * senaryodaki kaydırıcılar ve menüdeki filtreler kaybolmaz, gizli sekmedeki grafik ölçülmez.
 * Seçim adres satırına (?gorunum=senaryo) yazılır; ay değişince ya da bağlantı paylaşılınca korunur.
 * Tıklayınca sekme hemen geçer; adres dışarıdan değişirse (ör. kenar çubuğundaki bağlantı ?gorunum'u siler)
 * görünüm adrese uyar, ikisi ayrışmaz.
 */
export function AnalysisTabs({ menu, scenario }: { menu: ReactNode; scenario: ReactNode }) {
  const soz = useMetin(analizMetin);
  const urlView: AnalysisView = useSearchParams().get("gorunum") === "senaryo" ? "senaryo" : "menu";
  const [view, setView] = useState<AnalysisView>(urlView);
  const [synced, setSynced] = useState<AnalysisView>(urlView);
  if (urlView !== synced) {
    setSynced(urlView);
    setView(urlView);
  }

  const change = (v: AnalysisView) => {
    setView(v);
    const sp = new URLSearchParams(window.location.search);
    if (v === "menu") sp.delete("gorunum");
    else sp.set("gorunum", v);
    const qs = sp.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  };

  return (
    <div className="flex flex-col gap-4 lg:gap-6">
      {/* Telefonda iki sekme satırı eşit paylaşır, adlar kısalır (yana kaymadan sığsın) */}
      <Segmented
        label={soz.analizAraci}
        value={view}
        onChange={change}
        className="self-start max-sm:flex max-sm:w-full max-sm:[&>button]:flex-1 max-sm:[&>button]:justify-center"
        options={[
          {
            value: "menu",
            label: (
              <>
                <ChartScatter size={15} aria-hidden="true" />
                <span className="sm:hidden">{soz.menuAnalizi}</span>
                <span className="max-sm:hidden">{soz.menuMuhendisligi}</span>
              </>
            ),
          },
          {
            value: "senaryo",
            label: (
              <>
                <SlidersHorizontal size={15} aria-hidden="true" />
                <span className="sm:hidden">{soz.senaryo}</span>
                <span className="max-sm:hidden">{soz.senaryoSimulatoru}</span>
              </>
            ),
          },
        ]}
      />
      <Activity mode={view === "menu" ? "visible" : "hidden"}>{menu}</Activity>
      <Activity mode={view === "senaryo" ? "visible" : "hidden"}>{scenario}</Activity>
    </div>
  );
}

/* ───────────────────────── Menü mühendisliği ───────────────────────── */

interface Item {
  id: number;
  name: string;
  size: string;
  categoryId: number;
  category: string;
  qty: number;
  mix: number;
  cm: number;
  totalCm: number;
  cls: MenuClass;
  margin: number;
  price: number;
  suggestedPrice: number;
  /** Öteki adları (sitedeki ve kasadaki; src/lib/product-aliases.ts): aranır */
  aliases?: string[];
}

const ORDER: MenuClass[] = ["star", "plowhorse", "puzzle", "dog"];

/** Sınıfın karo rengi ve ikonu (rozet tonlarıyla aynı sıra: yeşil, turuncu, mavi, kırmızı) */
const CLASS_LOOK: Record<MenuClass, { icon: ReactNode; tile: PastelTone; dot: string }> = {
  star: { icon: <Star />, tile: 0, dot: "bg-good" },
  plowhorse: { icon: <Tractor />, tile: 1, dot: "bg-brass-500" },
  puzzle: { icon: <Puzzle />, tile: 2, dot: "bg-info" },
  dog: { icon: <TrendingDown />, tile: 3, dot: "bg-bad" },
};

/** Adresteki Türkçe karşılıklar: ?grup=yildiz, ?sirala=toplam-kar-azalan */
const CLASS_SLUG: Record<MenuClass, string> = { star: "yildiz", plowhorse: "beygir", puzzle: "bilmece", dog: "zayif" };

function compare(a: Item, b: Item, key: SortKey) {
  if (key === "name") return `${a.name} ${a.size}`.localeCompare(`${b.name} ${b.size}`, "tr");
  if (key === "cls") return ORDER.indexOf(a.cls) - ORDER.indexOf(b.cls);
  return a[key] - b[key];
}

const PAGE_SIZE = 25;

/** Ürünler tablosunun süzgeçleri (kategori ayrı: sınıfları da yeniden hesaplar) */
const TABLE_FILTERS = ["ara", "grup", "zam", "satilmayan"];

/** Gruplara girmeyen ürün: reçetesi boş (maliyeti bilinmiyor; insights.ts menuEngineering.noRecipe) */
/** Ürünün kartına bağlantı; `href` null: Ürünler ekranı kişiye kapalı, aynı içerik bağlantısız. `acikken`: yalnız bağlantının sınıfları */
function UrunBaglantisi({ href, className, acikken, children }: { href: string | null; className: string; acikken: string; children: ReactNode }) {
  if (href === null) return <span className={className}>{children}</span>;
  return (
    <Link href={href} className={cn(className, acikken)}>
      {children}
    </Link>
  );
}

interface SkippedItem {
  id: number;
  name: string;
  size: string;
  categoryId: number;
  qty: number;
}

/**
 * Reçetesi boş ürünler: maliyeti 0 görünür, birim kârı ~fiyatı kadar olur; gruplara ve eşiklere girmez (denetim E-47).
 * Satılanlar önce; her ürün reçete kartına gider (Ürünler ekranı kişiye kapalıysa yalnız adı)
 */
function NoRecipeNote({ items, month, urunlerAcik }: { items: SkippedItem[]; month: string; urunlerAcik: boolean }) {
  const soz = useMetin(analizMetin);
  const { num } = useBicim();
  if (!items.length) return null;
  const list = [...items].sort((a, b) => b.qty - a.qty || `${a.name} ${a.size}`.localeCompare(`${b.name} ${b.size}`, "tr"));
  const sold = list.filter((i) => i.qty > 0).length;
  // Satır başına eylemli liste (her ürünün reçetesine bağlantı): Ayrıntı açık başlar (docs/planlar/ux-sade.md §4.4)
  return (
    <Notice
      tone="warn"
      defaultOpen
      title={
        sold === items.length
          ? soz.buAySatilanUrunun(num(sold))
          : soz.recetesiBosUrunGruplara(num(items.length), sold ? soz.tanesiBuAySatildi(num(sold)) : "")
      }
      text={soz.recetesiniGirinceGruplaraKatilir}
    >
      <p>
        {soz.maliyetiBilinmedigiIcinBirim}
      </p>
      <ul className="flex flex-wrap gap-1.5 pt-1">
        {list.map((i) => (
          <li key={i.id}>
            <UrunBaglantisi
              href={urunlerAcik ? productHref(i.id, month) : null}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-surface px-3 text-[13px] font-medium text-ink ring-1 ring-line ring-inset pointer-coarse:min-h-11"
              acikken="hover:ring-line-strong"
            >
              {i.name} · {i.size}
              <span className="font-normal text-ink-mute tabular">{soz.adet(num(i.qty))}</span>
            </UrunBaglantisi>
          </li>
        ))}
      </ul>
    </Notice>
  );
}

export function MenuEngineering({
  month,
  monthLabel,
  items: allItems,
  popThreshold: allThreshold,
  avgCm: allAvg,
  noRecipe: allNoRecipe = [],
  classInfo,
  categories,
  urunlerAcik = true,
}: {
  /** Seçili ay (YYYY-MM): ürün kartı bağlantısı bu ayı taşır */
  month: string;
  monthLabel: string;
  items: Item[];
  popThreshold: number;
  avgCm: number;
  /** Reçetesi boş ürünler: sınıflanmaz, eşiklere girmez; kartta ayrı not */
  noRecipe?: SkippedItem[];
  classInfo: Record<MenuClass, { label: string; advice: string; tone: string }>;
  categories: { id: number; name: string }[];
  /** Ürünler ekranı kişiye açık mı (şubelerle sınırlı yöneticide kapalı olabilir): değilse ürün adı bağlantısız */
  urunlerAcik?: boolean;
}) {
  const dil = useDil();
  const soz = analizMetin(dil);
  const { num, pct, tl } = bicim(dil);
  // Süzgeçler adreste: ?kategori=3&grup=yildiz&ara=latte&zam=1&satilmayan=1&sirala=satis-azalan
  const [catParam, setCatParam] = useQueryState<string>("kategori", "");
  const [clsParam, setClsParam] = useQueryState<string>("grup", "");
  const [q, setQ] = useQueryText("ara");
  const [lowPrice, setLowPrice] = useQueryState<string>("zam", "");
  const [unsold, setUnsold] = useQueryState<string>("satilmayan", "");
  const [sortParam, setSortParam] = useQueryState<string>("sirala", DEFAULT_SORT);
  const cat = categories.some((c) => String(c.id) === catParam) ? Number(catParam) : null;
  const cls = ORDER.find((k) => CLASS_SLUG[k] === clsParam) ?? null;
  const setCls = (k: MenuClass | null) => setClsParam(k ? CLASS_SLUG[k] : "");
  const sort = parseSort(sortParam);
  const reduce = useCalmMotion();
  const tilesId = useId();
  const tableRef = useRef<HTMLElement>(null);

  // Kategori seçilince sınıflar o kategori içinde yeniden hesaplanır
  const { items, popThreshold, avgCm } = useMemo(() => {
    if (cat === null) return { items: allItems, popThreshold: allThreshold, avgCm: allAvg };
    const list = allItems.filter((i) => i.categoryId === cat);
    const totalQty = list.reduce((a, i) => a + i.qty, 0);
    const thr = list.length ? (1 / list.length) * 0.7 : 0;
    const avg = totalQty ? list.reduce((a, i) => a + i.cm * i.qty, 0) / totalQty : 0;
    return {
      items: list.map((i) => {
        const mix = totalQty ? i.qty / totalQty : 0;
        const c: MenuClass = mix >= thr ? (i.cm >= avg ? "star" : "plowhorse") : i.cm >= avg ? "puzzle" : "dog";
        return { ...i, mix, cls: c };
      }),
      popThreshold: thr,
      avgCm: avg,
    };
  }, [cat, allItems, allThreshold, allAvg]);

  const points = items
    .filter((i) => i.qty > 0)
    .map((i) => ({ name: `${i.name} · ${i.size}`, mix: i.mix, cm: i.cm, qty: i.qty, cls: classInfo[i.cls].label }));

  // Grup karoları: ürün sayısı, toplam brüt kâr ve (toplam kâr pozitifse) kârdaki payı
  const totalCmAll = items.reduce((a, i) => a + i.totalCm, 0);
  const groups = ORDER.map((k) => {
    const list = items.filter((i) => i.cls === k);
    const sum = list.reduce((a, i) => a + i.totalCm, 0);
    return { k, count: list.length, sum, share: totalCmAll > 0 ? sum / totalCmAll : null };
  });
  const lowPriceCount = items.filter((i) => i.price < i.suggestedPrice).length;
  const unsoldCount = items.filter((i) => i.qty === 0).length;

  const sign = sort.dir === "asc" ? 1 : -1;
  const shown = items
    .filter(
      (i) =>
        (!cls || i.cls === cls) &&
        (!lowPrice || i.price < i.suggestedPrice) &&
        (!unsold || i.qty === 0) &&
        matches(`${i.name}${aliasSearchText(i.aliases)} ${i.size} ${i.category}`, q),
    )
    .sort((a, b) => sign * compare(a, b, sort.key) || b.totalCm - a.totalCm);
  const paged = usePaged(shown, PAGE_SIZE, `${cat}|${cls}|${q}|${lowPrice}|${unsold}|${sortParam}`);
  const filtered = !!(cls || q.trim() || lowPrice || unsold);
  const clearFilters = () => {
    setQ("");
    clearQuery(TABLE_FILTERS);
  };

  const shownQty = shown.reduce((a, i) => a + i.qty, 0);
  const shownMix = shown.reduce((a, i) => a + i.mix, 0);
  const shownCm = shown.reduce((a, i) => a + i.totalCm, 0);

  const toggleSort = (key: SortKey) =>
    setSortParam(sortSlug(key, sort.key === key ? (sort.dir === "asc" ? "desc" : "asc") : key === "name" || key === "cls" ? "asc" : "desc"));
  const sortProps = (key: SortKey) => ({ active: sort.key === key ? sort.dir : null, onSort: () => toggleSort(key) });

  // Karoya tıklayınca tablo ekranın altında kalıyorsa (telefonda hep) tabloya kaydırılır: süzgecin etkisi görünsün
  const pickGroup = (k: MenuClass, active: boolean) => {
    setCls(active ? null : k);
    const el = tableRef.current;
    if (!active && el && el.getBoundingClientRect().top > window.innerHeight * 0.6) {
      el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }
  };

  const catName = cat === null ? soz.butunMenu : (categories.find((c) => c.id === cat)?.name ?? soz.kategori);
  const noRecipe = cat === null ? allNoRecipe : allNoRecipe.filter((i) => i.categoryId === cat);

  return (
    <div className="flex flex-col gap-4 lg:gap-6">
      <Card>
        <CardHeader
          icon={<ChartScatter />}
          title={soz.menuMuhendisligi}
          description={soz.herUrunSatisPayina}
          meta={
            <>
              <span>{monthLabel}</span>
              <span className="text-ink-quiet">·</span>
              <span className="inline-flex items-center gap-1">
                {soz.populerlikEsigi}<span className="font-medium text-ink tabular">{soz.esikYuzdesi(num(popThreshold * 100, 1))}</span>
                <InfoTip text={soz.satisPayiAdetBu} />
              </span>
              <span className="text-ink-quiet">·</span>
              <span className="inline-flex items-center gap-1">
                {soz.karEsigi}<span className="font-medium text-ink tabular">{tl(avgCm, 1)}</span>
                <InfoTip text={soz.satisAgirlikliOrtalamaBirim} />
              </span>
            </>
          }
          actionsClassName="max-sm:w-full"
          actions={
            <Select
              value={cat ?? ""}
              onChange={(e) => setCatParam(e.target.value)}
              className="w-auto min-w-44 max-sm:w-full"
              aria-label={soz.kategoriSiniflarBuKategori}
            >
              <option value="">{soz.butunMenu}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          }
        />
        <CardContent className="space-y-4">
          <div>
            <Well className="p-2 sm:p-4">
              {points.length ? (
                <MenuMatrix points={points} popThreshold={popThreshold} avgCm={avgCm} />
              ) : (
                <EmptyState
                  icon={<ChartScatter />}
                  title={soz.grafikteGosterilecekSatisYok}
                  description={cat === null ? soz.butunMenudeSatilanYok : soz.icinBuAySatilan(catName)}
                  action={
                    cat !== null ? (
                      <Button variant="secondary" size="sm" onClick={() => setCatParam("")}>
                        {soz.butunMenuyeDon}
                      </Button>
                    ) : undefined
                  }
                />
              )}
            </Well>
            <p className="mt-2 text-xs text-ink-mute">
              {soz.grafikteYalnizcaBuAy}
            </p>
          </div>

          {/* Grup lejantı: dört karo; seçili karonun mürekkep çerçevesi yaylı hareketle kayar */}
          <LayoutGroup id={tilesId}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-6">
              {groups.map(({ k, count, sum, share }, index) => {
                const active = cls === k;
                return (
                  <motion.button
                    key={k}
                    type="button"
                    aria-pressed={active}
                    title={active ? soz.suzgeciKaldir : soz.tablodaYalnizcaUrunleri(classInfo[k].label)}
                    onClick={() => pickGroup(k, active)}
                    initial={reduce ? false : REVEAL_FROM}
                    animate={{ opacity: 1, y: 0, transition: revealTransition(reduce, index) }}
                    whileTap={reduce ? undefined : { scale: 0.98 }}
                    transition={SPRING_PRESS}
                    className="relative flex min-w-0 cursor-pointer flex-col items-start gap-3 rounded-card bg-surface p-3.5 text-left ring-1 ring-line ring-inset transition-shadow hover:ring-line-strong"
                  >
                    {active ? (
                      <motion.span
                        layoutId={`${tilesId}-ring`}
                        transition={reduce ? { duration: 0 } : SPRING_SWAP}
                        className="pointer-events-none absolute inset-0 rounded-card ring-2 ring-ink ring-inset"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="flex w-full items-center justify-between gap-2">
                      <IconTile tone={CLASS_LOOK[k].tile}>{CLASS_LOOK[k].icon}</IconTile>
                      <span className="text-2xl leading-none font-semibold tracking-tight text-ink tabular">
                        <CountUp value={count} tur="adet" />
                        <span className="sr-only">{soz.urunEki(count)}</span>
                      </span>
                    </span>
                    <span className="flex w-full flex-col gap-1">
                      <span className="text-sm font-semibold text-ink">{classInfo[k].label}</span>
                      <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-ink-mute tabular">
                        {/* Dar telefonda İngilizcenin uzun sözü alt satıra iner, karodan taşmaz; tutar bölünmez. Türkçesi tek satır */}
                        <span className="whitespace-nowrap max-sm:[&:lang(en)]:whitespace-normal">
                          <span className="whitespace-nowrap">
                            <Signed value={sum}>{tl(sum)}</Signed>
                          </span>
                          {soz.brutKarEki}
                        </span>
                        {share !== null ? (
                          <span title={soz.toplamBrutKardakiPayi}>
                            <span className="sr-only">{soz.toplamBrutKardakiPayiOn}</span>
                            {pct(share, 0)}
                          </span>
                        ) : null}
                      </span>
                      {share !== null ? (
                        // Düğme içinde yalnızca satır içi öğe olabilir: Progress'in görünümü span ile
                        <span className="block h-1 w-full overflow-hidden rounded-full bg-panel-deep" aria-hidden="true">
                          <span
                            className="block h-full rounded-full bg-ink transition-[width] duration-500"
                            style={{ width: `${Math.round(Math.max(0, Math.min(1, share)) * 1000) / 10}%` }}
                          />
                        </span>
                      ) : null}
                    </span>
                    <span className="text-[13px] leading-5 text-ink-mute">{classInfo[k].advice}</span>
                  </motion.button>
                );
              })}
            </div>
          </LayoutGroup>
          <NoRecipeNote items={noRecipe} month={month} urunlerAcik={urunlerAcik} />
        </CardContent>
      </Card>

      <Card ref={tableRef} className="scroll-mt-20 lg:scroll-mt-6">
        <CardHeader
          icon={<ListOrdered />}
          title={soz.urunler}
          description={soz.basligaTiklayincaSiralanir(urunlerAcik ? soz.urunAdiUrunKartini : "")}
          meta={
            <>
              <span>{catName}</span>
              <span className="text-ink-quiet">·</span>
              <span>{monthLabel}</span>
            </>
          }
        />
        <FilterBar className="px-5 pb-4" active={filtered} onClear={clearFilters} shown={shown.length} total={items.length} unit={soz.urunSozu(items.length)}>
          <SearchField value={q} onChange={setQ} placeholder={soz.urunYaDaKategori} label={soz.urunAra} className="w-full sm:w-64" />
          {groups.map(({ k, count }) => (
            <FilterChip key={k} active={cls === k} count={count} onToggle={() => setCls(cls === k ? null : k)}>
              <span aria-hidden="true" className={cn("size-1.5 rounded-full", CLASS_LOOK[k].dot)} />
              {classInfo[k].label}
            </FilterChip>
          ))}
          <span aria-hidden="true" className="mx-0.5 hidden h-5 w-px bg-line-strong sm:block" />
          <FilterChip active={!!lowPrice} count={lowPriceCount} onToggle={() => setLowPrice(lowPrice ? "" : "1")}>
            {soz.zamOnerilen}
          </FilterChip>
          <FilterChip active={!!unsold} count={unsoldCount} onToggle={() => setUnsold(unsold ? "" : "1")}>
            {soz.buAySatilmayan}
          </FilterChip>
          {/* Kart görünümünde (xl altı) tablo başlığı yok: sıralama seçimle, başlıkların iki yönü de var */}
          <Select value={sortSlug(sort.key, sort.dir)} onChange={(e) => setSortParam(e.target.value)} aria-label={soz.sirala} className="w-full sm:w-auto xl:hidden">
            {cardSorts(dil).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </FilterBar>
        {/* Sayfa değişince buraya kaydırılır (Pagination): yeni sayfanın ilk ürünü üst çubuğun hemen altında */}
        <div data-page-top>
          {paged.slice.length ? (
            <>
              {/*
                Telefon ve tablet: her ürün bir kart; satır kartı ürün kartını açar. Tablo xl ve üstünde: kenar çubuğu lg'de
                açılınca içerik 768px'teki kadar bile geniş kalmıyor (Marj, Fiyat ve göz düğmesi yana kayıp gizlenirdi).
              */}
              <ul className="divide-y divide-line border-t border-line xl:hidden">
                {paged.slice.map((i) => (
                  <li key={i.id}>
                    <UrunBaglantisi href={urunlerAcik ? productHref(i.id, month) : null} className="flex min-h-16 items-start gap-3 px-5 py-3" acikken="active:bg-surface/60">
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium break-words text-ink">
                          {i.name} · {i.size}
                        </span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-mute">
                          <Badge tone={classInfo[i.cls].tone as Tone} dot>
                            {classInfo[i.cls].label}
                          </Badge>
                          <span className="min-w-0 break-words">{i.category}</span>
                        </span>
                        <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-mute tabular">
                          <span className={cn(i.qty === 0 && "text-ink-quiet")}>
                            {soz.adet2(num(i.qty), pct(i.mix))}
                          </span>
                          <span>
                            {soz.birimOn}<Signed value={i.cm}>{tl(i.cm, 2)}</Signed>
                          </span>
                          <span>{soz.marj(pct(i.margin))}</span>
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-semibold text-ink tabular">
                          <Signed value={i.totalCm}>{tl(i.totalCm)}</Signed>
                        </span>
                        <span className="block text-xs text-ink-mute">{soz.brutKarIc}</span>
                        <span className="mt-1 block text-xs text-ink-soft tabular">
                          <span className="text-ink-mute">{soz.fiyatOn}</span>
                          {tl(i.price)}
                          {i.price < i.suggestedPrice ? (
                            <span className="block text-bad" title={soz.onerilenFiyat}>
                              → {tl(i.suggestedPrice)}
                              <span className="sr-only">{soz.onerilenEki}</span>
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </UrunBaglantisi>
                  </li>
                ))}
                {shown.length > 1 ? (
                  <li className="flex flex-wrap items-baseline justify-between gap-x-3 px-5 py-3.5 text-sm font-semibold text-ink">
                    <span>
                      {soz.urun(filtered ? soz.suzulen : soz.toplam, num(shown.length))}
                    </span>
                    <span className="tabular">
                      <Signed value={shownCm}>{tl(shownCm)}</Signed>
                    </span>
                    <span className="w-full text-xs font-normal text-ink-mute tabular">
                      {soz.adetSatisPayi(num(shownQty), pct(shownMix))}
                    </span>
                  </li>
                ) : null}
              </ul>
              <TableWrap className="max-xl:hidden">
                <Table>
                  <THead>
                    <tr>
                      <SortTH sticky {...sortProps("name")}>
                        {soz.urun2}
                      </SortTH>
                      <SortTH {...sortProps("cls")}>{soz.grup}</SortTH>
                      <SortTH numeric wrap {...sortProps("qty")}>
                        {soz.satisAdet}
                      </SortTH>
                      <SortTH numeric wrap {...sortProps("mix")}>
                        {soz.satisPayi}
                      </SortTH>
                      <SortTH numeric wrap {...sortProps("cm")}>
                        {soz.birimKar}
                      </SortTH>
                      <SortTH numeric wrap {...sortProps("totalCm")}>
                        {soz.toplamBrutKar}
                      </SortTH>
                      <SortTH numeric {...sortProps("margin")}>
                        {soz.marj2}
                      </SortTH>
                      <SortTH numeric wrap {...sortProps("price")}>
                        {soz.fiyatOnerilen}
                      </SortTH>
                      <TH className="align-bottom">
                        <span className="sr-only">{soz.eylem}</span>
                      </TH>
                    </tr>
                  </THead>
                  <tbody>
                    {paged.slice.map((i) => (
                      <TR key={i.id}>
                        <TD sticky className="min-w-40 max-sm:max-w-48">
                          <UrunBaglantisi href={urunlerAcik ? productHref(i.id, month) : null} className="font-medium text-ink" acikken="hover:underline">
                            {i.name} · {i.size}
                          </UrunBaglantisi>
                          <span className="block truncate text-xs text-ink-mute">{i.category}</span>
                        </TD>
                        <TD>
                          <Badge tone={classInfo[i.cls].tone as Tone} dot>
                            {classInfo[i.cls].label}
                          </Badge>
                        </TD>
                        <TD numeric className={cn(i.qty === 0 && "text-ink-mute")}>
                          {num(i.qty)}
                        </TD>
                        <TD numeric>{pct(i.mix)}</TD>
                        <TD numeric>
                          <Signed value={i.cm}>{tl(i.cm, 2)}</Signed>
                        </TD>
                        <TD numeric className="font-semibold">
                          <Signed value={i.totalCm}>{tl(i.totalCm)}</Signed>
                        </TD>
                        <TD numeric>{pct(i.margin)}</TD>
                        <TD numeric>
                          {tl(i.price)}
                          {/* Önerilen fiyat alt satırda: sütun dar kalır, tablo xl'de yana kaymadan sığar */}
                          {i.price < i.suggestedPrice ? (
                            <span className="block text-xs text-bad" title={soz.onerilenFiyat}>
                              → {tl(i.suggestedPrice)}
                              <span className="sr-only">{soz.onerilenEki}</span>
                            </span>
                          ) : null}
                        </TD>
                        <TD className="w-0">
                          <div className="flex justify-end">
                            {urunlerAcik ? (
                              <IconLink href={productHref(i.id, month)} label={soz.urunKartiniAc(i.name, i.size)}>
                                <Eye size={15} aria-hidden="true" />
                              </IconLink>
                            ) : null}
                          </div>
                        </TD>
                      </TR>
                    ))}
                  </tbody>
                  {shown.length > 1 ? (
                    <tfoot>
                      <TFootRow>
                        <TD sticky className="whitespace-nowrap">
                          {soz.urun(filtered ? soz.suzulen : soz.toplam, num(shown.length))}
                        </TD>
                        <TD />
                        <TD numeric>{num(shownQty)}</TD>
                        <TD numeric>{pct(shownMix)}</TD>
                        <TD />
                        <TD numeric>
                          <Signed value={shownCm}>{tl(shownCm)}</Signed>
                        </TD>
                        <TD />
                        <TD />
                        <TD />
                      </TFootRow>
                    </tfoot>
                  ) : null}
                </Table>
              </TableWrap>
            </>
          ) : (
            <EmptyState
              title={items.length ? soz.buSuzgeceUyanUrun : cat === null ? soz.butunMenudeUrunYok : soz.icindeAktifUrunYok(catName)}
              description={
                items.length
                  ? soz.aramaSozcugunuYaDa
                  : cat === null
                    ? soz.butunMenudeUrunYokAciklama
                    : soz.baskaBirKategoriSecin
              }
              action={
                filtered ? (
                  <Button variant="secondary" size="sm" onClick={clearFilters}>
                    {soz.suzgeciTemizle}
                  </Button>
                ) : cat !== null ? (
                  <Button variant="secondary" size="sm" onClick={() => setCatParam("")}>
                    {soz.butunMenuyeDon}
                  </Button>
                ) : undefined
              }
            />
          )}
          {/* Telefonda sayfa düğmeleri karta sığsın: yan boşluk ve aralık daralır */}
          <Pagination page={paged.page} pageCount={paged.pageCount} onChange={paged.setPage} className="border-t border-line max-sm:px-3 max-sm:[&>div]:gap-1" />
        </div>
      </Card>
    </div>
  );
}

/**
 * Sıralanabilir tablo başlığı: etkin sütunda yön oku ve aria-sort. Başlıklar alta hizalı; `wrap` uzun başlığı iki
 * satıra sarar (tablo 1280px ekranda yana kaymadan sığsın).
 */
function SortTH({
  children,
  numeric,
  sticky,
  wrap,
  active,
  onSort,
}: {
  children: ReactNode;
  numeric?: boolean;
  sticky?: boolean;
  wrap?: boolean;
  active: SortDir | null;
  onSort: () => void;
}) {
  return (
    <TH
      numeric={numeric}
      sticky={sticky}
      className={cn("align-bottom", wrap && "leading-5 whitespace-normal")}
      aria-sort={active === "asc" ? "ascending" : active === "desc" ? "descending" : undefined}
    >
      <SortButton numeric={numeric} dir={active} onClick={onSort}>
        {children}
      </SortButton>
    </TH>
  );
}

/* ───────────────────────── Senaryo simülatörü ───────────────────────── */

/** Yüzde değişim gösterimi: +%5, -%10, %0 (İngilizcede +5%, -10%, 0%) */
const signedPct = (v: number, dil: Dil) => `${v > 0 ? "+" : ""}${bicim(dil).pct(v / 100, 0)}`;

/**
 * Senaryo alanları okuyanın yazımıyla okunur (Türkçede -30.000 ve 12.500,50; İngilizcede -30,000 ve 12,500.50); boş alan
 * ve yazılmakta olan tek "-" 0 sayılır. Okunamayan (null) ya da iki türlü okunan değer alanda işaretlenir, hesapta 0'dır
 */
export const senaryoOku = (v: string, dil: Dil): OkunanSayi => (v.trim() === "" || v.trim() === "-" ? 0 : bicim(dil).tutarOku(v));

/**
 * Yüzde kaydırıcısı: AkmanOS RangeSlider (sürükleme, iz üzerine tıklama, ok / PageUp / Home / End tuşları
 * ve yaylı kayan tutamaç). Üstte etiket + ⓘ + değer hapı, izde %0 işareti, altta uçlar.
 */
function PercentSlider({
  label,
  value,
  onChange,
  min,
  max,
  info,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  info?: string;
}) {
  const dil = useDil();
  // Tutamacın merkezi izde 3px ile (genişlik - 3px) arasında gezer; %0 işareti aynı aralığa oturur
  const zero = (0 - min) / (max - min);
  const zeroLeft = `calc(3px + (100% - 6px) * ${zero})`;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="text-[13px] font-medium text-ink-soft">{label}</span>
          {info ? <InfoTip text={info} /> : null}
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular transition-colors",
            value === 0 ? "bg-panel text-ink-mute" : "bg-info-soft text-info",
          )}
        >
          {signedPct(value, dil)}
        </span>
      </div>
      <div className="relative">
        <RangeSlider
          value={value}
          onValueChange={onChange}
          min={min}
          max={max}
          step={1}
          showTicks={false}
          aria-label={label}
          formatValueText={(v) => signedPct(v, dil)}
        />
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-2.5 w-px -translate-x-1/2 bg-ink/25" style={{ left: zeroLeft }} />
      </div>
      <div className="relative h-4 text-[11px] text-ink-mute tabular" aria-hidden="true">
        <span className="absolute left-0">{signedPct(min, dil)}</span>
        <span className="absolute -translate-x-1/2" style={{ left: zeroLeft }}>
          {signedPct(0, dil)}
        </span>
        <span className="absolute right-0">{signedPct(max, dil)}</span>
      </div>
    </div>
  );
}

/**
 * Şu an → senaryo farkı (AkmanOS büyüme rozeti). `lowerIsBetter` başabaş gibi azalması iyi olan değerler için:
 * renk iyileşmeyi, işaret yönü gösterir.
 */
function DiffPill({ diff, lowerIsBetter }: { diff: number; lowerIsBetter?: boolean }) {
  const dil = useDil();
  const soz = analizMetin(dil);
  const flat = Math.abs(diff) < 1;
  return (
    <GrowthPill value={flat ? 0 : lowerIsBetter ? -diff : diff}>
      <span className="sr-only">{soz.suAnaGoreFark}</span>
      {flat ? soz.farkSifir : signedTl(diff, dil)}
    </GrowthPill>
  );
}

export function ScenarioSimulator({
  base,
  acikGun,
  month,
  monthLabel,
  fixedItems,
  breakEvenItems,
  kasa = ESKI_KASA,
}: {
  base: ScenarioBase;
  acikGun: number;
  /** Seçili ay (YYYY-MM): döküm satırlarının bağlantıları bu ayı taşır */
  month: string;
  monthLabel: string;
  /** Ayın kasası (src/lib/asilpos/kasa.ts monthKasa: "ModPOS", "AsilPOS", geçiş ayında "Kasa"; denetim E-39) */
  kasa?: MonthKasa["short"];
  /** Bu ayın sabit gider kalemleri (Genel bakış'taki net kârla aynı tutarlar, sunucuda kurulur): net kâr dökümünde */
  fixedItems: BreakdownRow[];
  /** Başabaşın sabit gider kalemleri (standart ay + her ay girilen harcamalar): başabaş dökümünde */
  breakEvenItems?: BreakdownRow[];
}) {
  const dil = useDil();
  const soz = analizMetin(dil);
  const basabas = basabasMetin(dil);
  const { num, pct, tl } = bicim(dil);
  const [price, setPrice] = useState(0);
  const [cost, setCost] = useState(0);
  const [volume, setVolume] = useState(0);
  const [extra, setExtra] = useState("0");
  const [target, setTarget] = useState(() => num(50_000));
  useYazimDili(dil, (yazildigi) => {
    setExtra((t) => taslakSayisi(t, yazildigi, dil));
    setTarget((t) => taslakSayisi(t, yazildigi, dil));
  });
  const extraOkunan = senaryoOku(extra, dil);
  const targetOkunan = senaryoOku(target, dil);
  const extraParsed = sayiYa(extraOkunan);
  const targetParsed = sayiYa(targetOkunan);
  const extraNum = extraParsed ?? 0;
  const { base: b, scenario: s } = applyScenario(base, { priceChangePct: price / 100, costChangePct: cost / 100, volumeChangePct: volume / 100, extraFixed: extraNum }, acikGun);

  // Başabaş için gereken ortalama zam ve satış artışı (diğerleri sabitken); hesap dökümle ortak (breakdowns.ts)
  const { price: priceForBreakEven, volume: volumeForBreakEven } = breakEvenNeeds(base);
  const targetNum = targetParsed ?? 0;
  const dailyForTarget = targetDaily(s, targetNum, acikGun);
  const baseDailyForTarget = targetDaily(b, targetNum, acikGun);

  const dirty = price !== 0 || cost !== 0 || volume !== 0 || extraNum !== 0;
  const profitDiff = s.profit - b.profit;
  // Kartların dökümü: kaydırıcılar değişince yeniden kurulur, pencere kartın o anki rakamını gösterir
  const sides = { b, s, dirty, extraFixed: extraNum };
  const scope = dirty ? soz.senaryodakiDegerlerleAltSatirda : "";

  const rows: { label: string; b: number; s: number; good: "up" | "down" }[] = [
    { label: soz.ciroKdvDahil2, b: b.revenue, s: s.revenue, good: "up" },
    { label: soz.netSatisKdvHaric, b: b.net, s: s.net, good: "up" },
    { label: soz.malzemeAmbalaj2, b: b.material, s: s.material, good: "down" },
    { label: soz.posKomisyonu2, b: b.commission, s: s.commission, good: "down" },
    { label: soz.brutKar, b: b.gross, s: s.gross, good: "up" },
    { label: soz.indirimler2, b: b.discountsNet, s: s.discountsNet, good: "down" },
    { label: soz.sabitGiderler2, b: b.fixed, s: s.fixed, good: "down" },
    ...(b.online ? [{ label: soz.laffogatoNetOnlineBrutKari, b: b.online, s: s.online, good: "up" as const }] : []),
  ];
  const period = base.listPeriod ? soz.listesi(base.listPeriod) : soz.satisKarmasi(monthLabel);
  // Net kâr tam ayın değilse (yarım liste, süren ay) başlıklar dönemi söyler; aylık değişimin o döneme düşen payı sayılır
  const profitTitle = (scenario: boolean) =>
    base.period ? (scenario ? soz.senaryodaDonemNetKari(base.period) : soz.donemNetKari(base.period)) : scenario ? soz.senaryodaAylikNetKar : soz.aylikNetKar;
  const sharePct = pct(base.fixedShare, 0);

  return (
    <div className="grid gap-4 lg:gap-6 xl:grid-cols-12">
      <Card className="xl:sticky xl:top-6 xl:col-span-4 xl:self-start">
        <CardHeader
          icon={<SlidersHorizontal />}
          title={
            <span className="inline-flex items-center gap-1.5">
              {soz.senaryo}
              <InfoTip text={soz.ornekButunMenuyeZam} />
            </span>
          }
          // Senaryo kasanın satış listesinin karmasıyladır; "Şu an" Genel bakış'taki net kârla aynı taban (denetim E-12):
          // liste döneminin sabit gideri ve indirimi, online brüt kâr ayrı satır (kaydırıcılar değiştirmez)
          description={soz.karmasindanYolaCikarLaffogato(base.listPeriod ? soz.listesinin(base.listPeriod, kasaCumlede(kasa, dil)) : soz.satis(monthLabel, kasaCumlede(kasa, dil)))}
          actions={
            <Button
              variant="secondary"
              size="sm"
              disabled={!dirty}
              onClick={() => {
                setPrice(0);
                setCost(0);
                setVolume(0);
                setExtra("0");
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
              {soz.sifirla}
            </Button>
          }
        />
        <CardContent>
          <Well className="grid gap-5 sm:grid-cols-2 xl:grid-cols-1">
            <PercentSlider
              label={soz.menuFiyatlari}
              value={price}
              onChange={setPrice}
              min={-20}
              max={40}
              info={soz.butunUrunlereAyniOranda}
            />
            <PercentSlider label={soz.malzemeMaliyetleri} value={cost} onChange={setCost} min={-20} max={50} info={soz.tedarikciZamlariYaDa} />
            <PercentSlider label={soz.satisAdedi} value={volume} onChange={setVolume} min={-50} max={100} info={soz.dahaCokDahaAz} />
            <Field
              label={soz.aylikSabitGiderDegisimi}
              hint={soz.orReklamiAzaltmakIcin(base.period ? soz.netKaraPayiBasabasa(base.period, sharePct) : "")}
              error={belirsizMi(extraOkunan) ? belirsizSozu(extra, dil) : extraParsed === null ? soz.sayiOkunamadiOrnekYa : undefined}
              htmlFor="sc-extra"
            >
              {/*
                iPhone'un sayı klavyesinde eksi tuşu yok: ± düğmesi işareti çevirir. Düğme odağı almaz; yazarken
                basılınca klavye kapanmaz, imleç sonda kalır. Odaklanınca eksi işareti seçime girmez (üstüne yazılmaz);
                imleç yine de başa düşüp "5000-" yazılırsa eksi başa alınır.
              */}
              <div className="flex gap-2">
                <NumberInput
                  id="sc-extra"
                  value={extra}
                  onChange={(e) => setExtra(normalizeSign(e.target.value))}
                  onFocus={(e) => e.currentTarget.setSelectionRange(...selectionAfterSign(e.currentTarget.value))}
                  aria-invalid={extraParsed === null || undefined}
                  className="cell-input min-w-0 flex-1"
                />
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label={soz.artiEksiIsaretiCevir}
                  title={soz.artiEksi}
                  aria-controls="sc-extra"
                  onPointerDown={(e) => e.preventDefault()}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setExtra(flipSign(extra))}
                  className="text-base font-semibold text-ink"
                >
                  ±
                </Button>
              </div>
            </Field>
          </Well>
        </CardContent>
        {/* Telefonda ve tablette sonuçlar kaydırıcıların altında kalır: kart boyunca altta yapışık özet */}
        <div className="sticky bottom-[calc(var(--mobile-nav-h,0px)+0.75rem)] z-10 mx-3 mb-3 xl:hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-card bg-surface px-4 py-3 shadow-[0_12px_40px_rgba(0,0,0,0.14)] ring-1 ring-line-strong">
            <span className="text-[13px] text-ink-mute">{profitTitle(true)}</span>
            <span className="flex items-baseline gap-2">
              <Signed value={s.profit} className={cn("text-base font-semibold whitespace-nowrap", s.profit >= 0 && "text-good")}>
                {tl(s.profit)}
              </Signed>
              {dirty ? <DiffPill diff={profitDiff} /> : null}
            </span>
          </div>
        </div>
      </Card>

      <div className="flex flex-col gap-4 lg:gap-6 xl:col-span-8">
        {/* Kartlara dokununca rakamın dökümü açılır (senaryonun o anki değerleriyle) */}
        <div className="grid gap-3 sm:grid-cols-2">
          <Reveal index={0}>
            <StatBreakdown
              className="h-full"
              title={profitTitle(dirty)}
              description={soz.ileBrutKarIndirimler(period, b.online ? soz.laffogatoNetOnlineBrutKari2 : "", base.listPeriod ? soz.listeninDonemineDusenPayiyla : base.period ? soz.simdiyeKadarkiGunlerinPayiyla : "", base.period && extraNum ? soz.aylikSabitGiderDegisiminin(sharePct) : "", scope)}
              groups={profitGroups({ ...sides, fixedItems, month }, dil)}
              total={s.profit}
              totalLabel={dirty ? soz.senaryodaNetKarZarar : soz.netKarZarar}
              order="given"
              shares={false}
              empty={soz.buAyIcinSatis}
            >
              <Stat
                className="h-full"
                icon={<Wallet />}
                label={profitTitle(false)}
                value={<CountUp value={s.profit} />}
                tone={s.profit < 0 ? "bad" : "good"}
                badge={dirty ? <DiffPill diff={profitDiff} /> : null}
                sub={
                  <>
                    {soz.suAnOn}<Signed value={b.profit}>{tl(b.profit)}</Signed>
                  </>
                }
              />
            </StatBreakdown>
          </Reveal>
          <Reveal index={1}>
            <StatBreakdown
              className="h-full"
              title={basabas.olaganBirAydaGunluk}
              description={soz.genelBakisTakiBasabasla(b.onlineCover ? soz.laffogatoNetOnlineBrutKari3 : "", num(acikGun), scope)}
              groups={breakEvenGroups({ ...sides, acikGun, breakEvenItems }, dil)}
              total={s.breakEvenDaily ?? 0}
              totalLabel={basabas.olaganBirAydaGunluk}
              totalDisplay={tl(s.breakEvenDaily)}
              order="given"
              shares={false}
            >
              <Stat
                className="h-full"
                icon={<Scale />}
                label={basabas.olaganBirAydaGunluk}
                info={soz.sabitGiderleriKarsilamakIcin(acikGun, basabas.buStandartBirAyin)}
                value={<CountUp value={s.breakEvenDaily} />}
                badge={dirty && s.breakEvenDaily !== null && b.breakEvenDaily !== null ? <DiffPill diff={s.breakEvenDaily - b.breakEvenDaily} lowerIsBetter /> : null}
                sub={soz.suAnDegeri(tl(b.breakEvenDaily))}
              />
            </StatBreakdown>
          </Reveal>
          <Reveal index={2}>
            <StatBreakdown
              className="h-full"
              title={soz.zararEtmemekIcin}
              description={soz.rakamlariylaDigerHerSey(monthLabel)}
              groups={breakEvenNeedGroups(b, dil)}
              order="given"
              shares={false}
              hideTotal
            >
              <Stat
                className="h-full"
                icon={<ShieldCheck />}
                label={soz.zararEtmemekIcin}
                info={soz.digerHerSeySabitken}
                value={priceForBreakEven !== null ? pct(priceForBreakEven, 1) : "–"}
                suffix={priceForBreakEven !== null ? soz.ortalamaZam2 : undefined}
                sub={volumeForBreakEven !== null ? soz.yaDaDahaFazla(pct(volumeForBreakEven, 0)) : undefined}
              />
            </StatBreakdown>
          </Reveal>
          <Reveal index={3}>
            <StatBreakdown
              className="h-full"
              title={soz.hedefKarIcinGunluk}
              description={soz.sabitGiderlerHedefKarBrut(b.onlineCover ? soz.onlineBrutKar : "", num(acikGun), scope)}
              groups={targetGroups({ ...sides, acikGun, target: targetNum, targetValid: targetParsed !== null }, dil)}
              total={dailyForTarget ?? 0}
              totalLabel={soz.hedefKarIcinGunluk}
              totalDisplay={tl(dailyForTarget)}
              order="given"
              shares={false}
            >
              <Stat
                className="h-full"
                icon={<Target />}
                label={soz.hedefKarIcinGunluk}
                info={soz.senaryodakiBrutKarOraniyla}
                value={<CountUp value={dailyForTarget} />}
                badge={dirty && dailyForTarget !== null && baseDailyForTarget !== null ? <DiffPill diff={dailyForTarget - baseDailyForTarget} lowerIsBetter /> : null}
                sub={soz.suAnDegeri(tl(baseDailyForTarget))}
              >
                {/* Alan döküm düğmesinin üstünde (konumlu): dokununca pencere değil alan açılır */}
                <div className="relative">
                  <Field
                    label={soz.hedefAylikKar2}
                    error={belirsizMi(targetOkunan) ? belirsizSozu(target, dil) : targetParsed === null ? soz.sayiOkunamadiOrnek : undefined}
                    htmlFor="sc-target"
                  >
                    <NumberInput
                      id="sc-target"
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                      onFocus={(e) => e.currentTarget.select()}
                      aria-invalid={targetParsed === null || undefined}
                      className="cell-input"
                    />
                  </Field>
                </div>
              </Stat>
            </StatBreakdown>
          </Reveal>
        </div>

        <Card>
          <CardHeader
            icon={<Calculator />}
            title={base.period ? soz.karsilastirma(base.period) : soz.aylikKarsilastirma}
            description={base.period ? soz.suAnIleSenaryo : soz.suAnkiAyIle}
          />
          {/* Telefonda dört sütun sığmaz: her kalem iki satır (senaryo değeri, altında şu an ve fark) */}
          <ul className="divide-y divide-line px-5 pb-2 sm:hidden">
            {rows.map((r) => {
              const d = r.s - r.b;
              const better = r.good === "up" ? d > 0 : d < 0;
              return (
                <li key={r.label} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 text-ink">{r.label}</span>
                    <span className="shrink-0 font-semibold whitespace-nowrap text-ink tabular">{tl(r.s)}</span>
                  </div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-ink-mute tabular">
                    <span className="whitespace-nowrap">{soz.suAnDegeri(tl(r.b))}</span>
                    <span className={cn("whitespace-nowrap", Math.abs(d) < 1 ? "" : better ? "text-good" : "text-bad")}>
                      {Math.abs(d) < 1 ? soz.farkYok : signedTl(d, dil)}
                    </span>
                  </div>
                </li>
              );
            })}
            <li className="py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-semibold text-ink">{soz.netKarZarar}</span>
                <Signed value={s.profit} className="text-base font-semibold whitespace-nowrap">
                  {tl(s.profit)}
                </Signed>
              </div>
              <div className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-ink-mute tabular">
                <span className="whitespace-nowrap">
                  {soz.suAnOn}<Signed value={b.profit}>{tl(b.profit)}</Signed>
                </span>
                <span className={cn("whitespace-nowrap", Math.abs(profitDiff) < 1 ? "" : profitDiff > 0 ? "text-good" : "text-bad")}>
                  {Math.abs(profitDiff) < 1 ? soz.farkYok : signedTl(profitDiff, dil)}
                </span>
              </div>
            </li>
          </ul>
          <TableWrap className="max-sm:hidden">
            <Table>
              <THead>
                <tr>
                  <TH sticky>{base.period ? soz.kalem : soz.aylik}</TH>
                  <TH numeric>{soz.suAn}</TH>
                  <TH numeric>{soz.senaryo}</TH>
                  <TH numeric>{soz.fark}</TH>
                </tr>
              </THead>
              <tbody>
                {rows.map((r) => {
                  const d = r.s - r.b;
                  const better = r.good === "up" ? d > 0 : d < 0;
                  return (
                    <TR key={r.label}>
                      <TD sticky className="whitespace-nowrap">
                        {r.label}
                      </TD>
                      <TD numeric>{tl(r.b)}</TD>
                      <TD numeric>{tl(r.s)}</TD>
                      <TD numeric className={cn(Math.abs(d) < 1 ? "text-ink-mute" : better ? "text-good" : "text-bad")}>
                        {Math.abs(d) < 1 ? "–" : signedTl(d, dil)}
                      </TD>
                    </TR>
                  );
                })}
              </tbody>
              <tfoot>
                <TFootRow className="text-base">
                  <TD sticky className="whitespace-nowrap">
                    {soz.netKarZarar}
                  </TD>
                  <TD numeric>
                    <Signed value={b.profit}>{tl(b.profit)}</Signed>
                  </TD>
                  <TD numeric>
                    <Signed value={s.profit}>{tl(s.profit)}</Signed>
                  </TD>
                  <TD numeric className={cn(Math.abs(profitDiff) < 1 ? "text-ink-mute" : profitDiff > 0 ? "text-good" : "text-bad")}>
                    {Math.abs(profitDiff) < 1 ? "–" : signedTl(profitDiff, dil)}
                  </TD>
                </TFootRow>
              </tfoot>
            </Table>
          </TableWrap>
          <CardFooter>
            <p className="text-xs">
              {soz.varsayimlarSatisKarmasiVe(acikGun)}
            </p>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
}
