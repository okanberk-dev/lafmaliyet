"use client";

import { ChartBar, ChevronRight, LayoutGrid, Table2 } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";

import { HBarChart } from "@/components/charts";
import { useMetin, useBicim } from "@/components/dil/dil-saglayici";
import { CardHeader, Well } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { Avatar } from "@/components/ui/icon-tile";
import { EmptyState, InfoTip } from "@/components/ui/misc";
import { Segmented } from "@/components/ui/segmented";
import { SortButton, Table, TableWrap, TD, TFootRow, TH, THead, TR } from "@/components/ui/table";
import type { CategoryStat } from "@/lib/calc/insights";
import { genelBakisKartMetin } from "@/lib/genel-bakis-kart-metin";
import { cn } from "@/lib/utils";

type SortKey = "name" | "count" | "avgMargin" | "avgUnitProfit" | "avgCostRatio" | "soldQty" | "weightedMargin";
type Metin = typeof genelBakisKartMetin.tr;
type Sort = { key: SortKey; dir: "asc" | "desc" } | null;

/** Satış adedine bağlı sütunlar (ayın satış listesinden) */
const SALES_COLUMNS = new Set<SortKey>(["soldQty", "weightedMargin"]);

const columnsOf = (m: Metin): { key: Exclude<SortKey, "name">; label: string }[] => [
  { key: "count", label: m.urun },
  { key: "avgMargin", label: m.ortKarMarji },
  { key: "avgUnitProfit", label: m.ortBirimKar },
  { key: "avgCostRatio", label: m.ortMaliyetOrani },
  { key: "soldQty", label: m.satisAdet },
  { key: "weightedMargin", label: m.satisAgirlikliMarj },
];

/** Telefondaki "Sırala" seçimi: tablodaki başlık tıklamalarının karşılığı (ilk değer menü sırası) */
const phoneSortsOf = (m: Metin): { value: string; label: string }[] => [
  { value: "", label: m.menuSirasi },
  { value: "name:asc", label: m.adaGoreAZ },
  { value: "count:desc", label: m.urunSayisi },
  { value: "avgMargin:desc", label: m.ortKarMarji },
  { value: "avgUnitProfit:desc", label: m.ortBirimKar },
  { value: "avgCostRatio:desc", label: m.ortMaliyetOrani },
  { value: "soldQty:desc", label: m.satisAdet },
  { value: "weightedMargin:desc", label: m.satisAgirlikliMarj },
];

/** Maliyet oranının hedefe göre tonu: 10 puandan fazla üstünde kırmızı, üstünde turuncu */
function costTone(ratio: number, target: number): "over" | "warn" | null {
  if (ratio > target + 0.1) return "over";
  if (ratio > target) return "warn";
  return null;
}

/**
 * Genel bakış · Kategoriler sekmesi: sıralanabilir tablo (ilk tıklamada büyükten küçüğe, adda A→Z;
 * üçüncü tıklama menü sırasına döner) ya da kategori marjı grafiği. Altta menünün toplamı.
 * `salesMonth`: satış adetleri seçili aydan değil başka bir aydan geliyorsa o ayın kısa adı ("Eyl 2026");
 * satış sütunlarının başlığına eklenir, rakamın hangi aya ait olduğu sessizce kaybolmaz.
 * Telefon ve tablette (lg altı) tablo yerine kategori kartları (yana kaydırma yok); sıralama kartların üstündeki "Sırala" ile.
 */
export function CategoriesPanel({
  cats,
  target,
  description,
  salesMonth,
  menu,
  urunlerAcik = true,
}: {
  cats: CategoryStat[];
  target: number;
  description: string;
  salesMonth?: string | null;
  /** "Bütün menü" ortalamaları (reçeteli ürünlerin basit ortalaması, her ürün bir oy) */
  menu?: { count: number; margin: number | null; costRatio: number | null; unitProfit: number | null };
  /** Ürünler ekranı kişiye açık mı (şubelerle sınırlı yöneticide kapalı olabilir): değilse kategori adı bağlantısız */
  urunlerAcik?: boolean;
}) {
  const m = useMetin(genelBakisKartMetin);
  const phoneSorts = phoneSortsOf(m);
  const { pct, tl, num } = useBicim();
  const [sort, setSort] = useState<Sort>(null);
  const [view, setView] = useState<"tablo" | "grafik">("tablo");

  const toggle = (key: SortKey) =>
    setSort((s) => {
      const first = key === "name" ? "asc" : "desc";
      if (!s || s.key !== key) return { key, dir: first };
      if (s.dir === first) return { key, dir: first === "asc" ? "desc" : "asc" };
      return null;
    });
  const dirOf = (key: SortKey) => (sort?.key === key ? sort.dir : null);
  const ariaSort = (key: SortKey) => (sort?.key === key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined);

  const rows = sort
    ? [...cats].sort((a, b) => {
        const d = sort.key === "name" ? a.name.localeCompare(b.name, "tr") : a[sort.key] - b[sort.key];
        return sort.dir === "asc" ? d : -d;
      })
    : cats;

  const totalCount = cats.reduce((s, c) => s + c.count, 0);
  const totalQty = cats.reduce((s, c) => s + c.soldQty, 0);
  const totalRevenue = cats.reduce((s, c) => s + c.revenueNet, 0);
  const totalProfit = cats.reduce((s, c) => s + c.profit, 0);

  return (
    <>
      <CardHeader
        icon={<LayoutGrid />}
        title={m.kategoriBazinda}
        description={description}
        meta={<span className="tabular">{m.kategori(cats.length)}</span>}
        actions={
          cats.length ? (
            <Segmented
              label={m.kategoriGorunumu}
              value={view}
              onChange={setView}
              options={[
                {
                  value: "tablo",
                  label: (
                    <>
                      <Table2 size={14} aria-hidden="true" /> {m.tablo}
                    </>
                  ),
                },
                {
                  value: "grafik",
                  label: (
                    <>
                      <ChartBar size={14} aria-hidden="true" /> {m.grafik}
                    </>
                  ),
                },
              ]}
            />
          ) : null
        }
      />
      {!cats.length ? (
        <EmptyState title={m.kategoriYok} description={m.urunlereKategoriAtanincaOrtalamalar} />
      ) : view === "grafik" ? (
        <div className="px-5 pb-5">
          <Well className="p-2 sm:p-4">
            <h3 className="mb-2 px-2 text-[13px] font-semibold text-ink sm:px-0">{m.kategoriyeGoreOrtalamaKar}</h3>
            <HBarChart data={rows.map((c) => ({ label: c.name, value: c.avgMargin }))} format="percent" valueLabel={m.ortKarMarji} />
          </Well>
        </div>
      ) : (
        <div className="pb-5">
          {/* Telefon ve tablet (lg altı): her kategori bir kart, bütün ortalamalar etiketleriyle. Yedi sütunlu tablo
              dik tutulan tablette (720px) sığmaz, son sütunlar yana kaydırmadan görünmezdi; tablette kartlar iki sütun. */}
          <div className="space-y-2 px-4 sm:px-5 lg:hidden">
            <Select
              aria-label={m.kategorileriSirala}
              value={sort ? `${sort.key}:${sort.dir}` : ""}
              onChange={(e) => {
                const [key, dir] = e.target.value.split(":") as [SortKey, "asc" | "desc"];
                setSort(e.target.value ? { key, dir } : null);
              }}
              className={cn("w-full sm:w-72", sort && "ring-ink/40")}
            >
              {phoneSorts.some((o) => o.value === (sort ? `${sort.key}:${sort.dir}` : "")) ? null : (
                <option value={sort ? `${sort.key}:${sort.dir}` : ""}>{m.tablodakiSira}</option>
              )}
              {phoneSorts.map((o) => (
                <option key={o.value} value={o.value}>
                  {m.sirala(o.label)}
                </option>
              ))}
            </Select>
            <ul className="grid gap-2 sm:grid-cols-2" aria-label={m.kategoriler}>
              {rows.map((c) => (
                <li key={c.categoryId}>
                  <CategoryCard
                    href={urunlerAcik ? `/panel/urunler?kategori=${c.categoryId}` : undefined}
                    name={c.name}
                    count={c.count}
                    margin={pct(c.avgMargin)}
                    unitProfit={tl(c.avgUnitProfit, 2)}
                    costRatio={pct(c.avgCostRatio)}
                    tone={costTone(c.avgCostRatio, target)}
                    soldQty={num(c.soldQty)}
                    weighted={c.soldQty ? pct(c.weightedMargin) : "–"}
                    salesMonth={salesMonth}
                  />
                </li>
              ))}
            </ul>
            <CategoryCard
              total
              name={m.butunMenu}
              info={
                menu && menu.count !== totalCount
                  ? m.ortalamalarRecetesiOlanUrunun(num(menu.count), num(totalCount - menu.count))
                  : undefined
              }
              count={totalCount}
              margin={menu?.margin != null ? pct(menu.margin) : "–"}
              unitProfit={menu?.unitProfit != null ? tl(menu.unitProfit, 2) : "–"}
              costRatio={menu?.costRatio != null ? pct(menu.costRatio) : "–"}
              tone={null}
              soldQty={num(totalQty)}
              weighted={totalRevenue ? pct(totalProfit / totalRevenue) : "–"}
              salesMonth={salesMonth}
            />
          </div>
          <TableWrap className="pb-0 max-lg:hidden">
            <Table>
              <THead>
                <tr>
                  <TH sticky aria-sort={ariaSort("name")}>
                    <SortButton dir={dirOf("name")} onClick={() => toggle("name")}>
                      {m.kategori2}
                    </SortButton>
                  </TH>
                  {columnsOf(m).map((c) => (
                    <TH key={c.key} numeric aria-sort={ariaSort(c.key)}>
                      <SortButton numeric dir={dirOf(c.key)} onClick={() => toggle(c.key)}>
                        {c.label}
                        {salesMonth && SALES_COLUMNS.has(c.key) ? <span className="font-normal text-ink-mute"> · {salesMonth}</span> : null}
                      </SortButton>
                    </TH>
                  ))}
                </tr>
              </THead>
              <tbody>
                {rows.map((c) => {
                  const tone = costTone(c.avgCostRatio, target);
                  const over = tone === "over";
                  const warn = tone === "warn";
                  return (
                    <TR key={c.categoryId}>
                      <TD sticky className="py-1">
                        {urunlerAcik ? (
                          <Link
                            href={`/panel/urunler?kategori=${c.categoryId}`}
                            className="inline-flex min-h-10 items-center gap-2.5 font-medium whitespace-nowrap text-ink hover:underline pointer-coarse:min-h-11"
                          >
                            <Avatar name={c.name} size="sm" />
                            {c.name}
                          </Link>
                        ) : (
                          <span className="inline-flex min-h-10 items-center gap-2.5 font-medium whitespace-nowrap text-ink pointer-coarse:min-h-11">
                            <Avatar name={c.name} size="sm" />
                            {c.name}
                          </span>
                        )}
                      </TD>
                      <TD numeric>{c.count}</TD>
                      <TD numeric>{pct(c.avgMargin)}</TD>
                      <TD numeric>{tl(c.avgUnitProfit, 2)}</TD>
                      <TD
                        numeric
                        className={cn(over && "font-medium text-bad", warn && "font-medium text-warn")}
                        title={over ? m.hedefin10PuandanFazla : warn ? m.hedefinUstunde : undefined}
                      >
                        {pct(c.avgCostRatio)}
                        {over ? <span className="sr-only"> {m.hedefin10PuandanFazlaUstunde}</span> : warn ? <span className="sr-only"> {m.hedefinUstunde2}</span> : null}
                      </TD>
                      <TD numeric>{num(c.soldQty)}</TD>
                      <TD numeric>{c.soldQty ? pct(c.weightedMargin) : "–"}</TD>
                    </TR>
                  );
                })}
              </tbody>
              <tfoot>
                <TFootRow>
                  <TD sticky>
                    <span className="inline-flex items-center gap-1.5">
                      {m.butunMenu}
                      {menu && menu.count !== totalCount ? (
                        <InfoTip text={m.ortalamalarRecetesiOlanUrunun(num(menu.count), num(totalCount - menu.count))} />
                      ) : null}
                    </span>
                  </TD>
                  <TD numeric>{num(totalCount)}</TD>
                  <TD numeric className={cn(menu?.margin == null && "font-normal text-ink-mute")}>{menu?.margin != null ? pct(menu.margin) : "–"}</TD>
                  <TD numeric className={cn(menu?.unitProfit == null && "font-normal text-ink-mute")}>{menu?.unitProfit != null ? tl(menu.unitProfit, 2) : "–"}</TD>
                  <TD numeric className={cn(menu?.costRatio == null && "font-normal text-ink-mute")}>{menu?.costRatio != null ? pct(menu.costRatio) : "–"}</TD>
                  <TD numeric>{num(totalQty)}</TD>
                  <TD numeric>{totalRevenue ? pct(totalProfit / totalRevenue) : "–"}</TD>
                </TFootRow>
              </tfoot>
            </Table>
          </TableWrap>
          <p className="mt-2 px-5 text-xs text-ink-mute max-lg:mt-3 max-sm:px-4">
            {m.maliyetOraniHedefinUstundeyse(pct(target, 0))} <span className="font-medium text-warn">{m.turuncu}</span>{m.s10PuandanFazlaUstundeyse} <span className="font-medium text-bad">{m.kirmizi}</span>.{" "}
            <span className="max-lg:hidden">{m.basligaTiklayincaSiralanir}{urunlerAcik ? m.kategoriAdiUrunListesini : ""}.</span>
            {urunlerAcik ? <span className="lg:hidden">{m.kategoriyeDokununcaUrunListesi}</span> : null}
          </p>
        </div>
      )}
    </>
  );
}

/** Telefon ve tabletteki kategori kartı: ad (ürün listesine gider) + ürün sayısı, altında altı ortalama */
function CategoryCard({
  href,
  name,
  info,
  total,
  count,
  margin,
  unitProfit,
  costRatio,
  tone,
  soldQty,
  weighted,
  salesMonth,
}: {
  href?: string;
  name: string;
  info?: string;
  /** "Bütün menü" satırı: koyu zemin, bağlantısız */
  total?: boolean;
  count: number;
  margin: string;
  unitProfit: string;
  costRatio: string;
  tone: "over" | "warn" | null;
  soldQty: string;
  weighted: string;
  salesMonth?: string | null;
}) {
  const m = useMetin(genelBakisKartMetin);
  const { num } = useBicim();
  const head = (
    <span className="flex min-h-11 items-center gap-2.5">
      {total ? null : <Avatar name={name} size="sm" />}
      <span className="min-w-0 flex-1 text-[15px] font-semibold text-pretty text-ink">{name}</span>
      {info ? <InfoTip text={info} /> : null}
      <span className="shrink-0 text-[13px] text-ink-mute tabular">{m.urun2(num(count))}</span>
      {href ? <ChevronRight size={16} className="shrink-0 text-ink-quiet" aria-hidden="true" /> : null}
    </span>
  );
  // Üç sütunlu ızgara: kartlar alt alta karşılaştırılırken aynı değer hep aynı yerde (tablodaki sütun gibi)
  const cell = (label: string, value: ReactNode, className?: string, span?: string) => (
    <div className={cn("min-w-0", span)}>
      <dt className="truncate text-[11px] leading-4 text-ink-mute">{label}</dt>
      <dd className={cn("text-sm leading-5 font-semibold whitespace-nowrap text-ink tabular", className)}>{value}</dd>
    </div>
  );
  return (
    <div className={cn("rounded-card px-3.5 pt-1.5 pb-3", total ? "bg-panel-deep/60" : "bg-surface ring-1 ring-line")}>
      {href ? (
        <Link href={href} className="block rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent/50">
          {head}
        </Link>
      ) : (
        head
      )}
      <dl className="grid grid-cols-3 gap-x-3 gap-y-1.5">
        {cell(m.ortMarj, margin)}
        {cell(m.birimKar, unitProfit)}
        {cell(
          m.maliyet,
          <>
            {costRatio}
            {tone ? (
              <>
                <span aria-hidden="true"> ↑</span>
                <span className="sr-only">{tone === "over" ? m.hedefin10PuandanFazlaUstunde2 : m.hedefinUstunde3}</span>
              </>
            ) : null}
          </>,
          tone === "over" ? "text-bad" : tone === "warn" ? "text-warn" : undefined,
        )}
        {cell(salesMonth ? m.satis(salesMonth) : m.satisAdet, soldQty)}
        {cell(m.satisAgirlikliMarj, weighted, undefined, "col-span-2")}
      </dl>
    </div>
  );
}
