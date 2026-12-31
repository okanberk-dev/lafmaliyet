"use client";

import { ChevronLeft, ChevronRight, Eraser, MessageSquareText, PencilLine } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useLayoutEffect, useState, useTransition } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, NumberInput, Textarea } from "@/components/ui/form";
import { InfoTip } from "@/components/ui/misc";
import { SHEET_BTN } from "@/components/ui/mobile-filters";
import { Notice } from "@/components/ui/notice";
import { useIsPhone } from "@/components/ui/use-media";
import type { PnlCell, PnlRowDef } from "@/lib/calc/engine";
import type { Role } from "@/lib/constants";
import { monthKasa } from "@/lib/asilpos/kasa";
import { taslakSayisi } from "@/lib/dil/taslak-sayi";
import { denemeHatasi } from "@/lib/uyari/cumle";
import { cn } from "@/lib/utils";

import { CELL_NOTE_MAX, noteSaveEffect, openDaysError, planCellEdit, planCellRestore, sectionTotalKey, shiftMonth, type CellEditPlan, type CellField } from "./cell-rules";
import type { GridSection } from "./pnl-grid";
import { rowLink, rowLinkFor, type RowLink } from "./row-links";
import { gelirGiderTablo } from "./tablo-metin";

/**
 * Gelir-gider telefonda: tek ay. Üstte yapışkan ay seçici (yıl sınırını geçer), ayın özeti (kâr / zarar, ciro,
 * gider, açık gün, ay notu), altta bölüm bölüm tek sütun kalemler; bölüm toplamı başlıkta. Girilebilen kaleme
 * dokununca alttan açılan sayfada tutar (ve not) girilir. 12 aylık ızgara md'den itibaren aynen kalır.
 */

/** Hücre değerinin yazımı, kişinin dilinde */
function useFmt() {
  const { money, num, pct, tl } = useBicim();
  return (v: number | null, format?: string, exact = false) => {
    if (v === null || v === undefined) return "–";
    if (format === "percent") return pct(v);
    if (format === "days") return num(v);
    // Elle girilen tutar kuruşuyla görünür (12,50 girildiyse 13 ₺ değil); hesaplananlar tam lira
    return exact ? money(v) : tl(v);
  };
}

/** Düzenleme sayfasına giden hücre */
interface EditTarget {
  field: CellField;
  rowKey: string;
  label: string;
  hint?: string;
  kind: "auto" | "manual";
  format?: string;
  cell: PnlCell;
  /** Açık günde ayın gün sayısı */
  dim?: number;
  /** Tutarın kaynağı (rowLink): sayfanın altında bağlantı, ör. "Stok sayımı · Eylül 2026" */
  source?: RowLink | null;
}

const ROW = "flex min-h-12 w-full items-center gap-3 px-3.5 py-2.5 text-left";

/**
 * Yıl sınırını geçen ay değişiminde kaydırma yeri. Başka yılın sayfası yeni bir sayfa olarak açılır; Next eskisini
 * gizlerken (Activity, display: none) sayfa bir an kısalır ve tarayıcı kaydırmayı başa çeker ({ scroll: false }
 * bunu önlemez). Yeni sayfanın ay görünümü açılınca okunan yer geri verilir.
 */
let carryScroll: { month: string; y: number } | null = null;

export function MonthView({
  months,
  month,
  onMonth,
  activeMonths,
  sections,
  shownSections,
  showOpenDays,
  openDays,
  openDaysKasa,
  openDaysManual,
  dims,
  monthNotes,
  currentMonth,
  onMonthNote,
  onSave,
  expectedDebts,
  asilposSwitch = null,
  openDaysLocked = null,
  role = "admin",
}: {
  /** Bakanın rolü: kaynak bağlantıları rolün açabildiği ekranlara (rowLink) */
  role?: Role;
  months: string[];
  /** Seçili ay (bu yılın aylarından biri) */
  month: string;
  onMonth: (m: string) => void;
  activeMonths: string[];
  /** Süzgeçsiz bölümler: özet ve bölüm toplamı bunlardan */
  sections: GridSection[];
  /** Süzgece uyan bölümler (bu aya göre) */
  shownSections: GridSection[];
  showOpenDays: boolean;
  openDays: (number | null)[];
  /** Kasa raporlarından açık gün ve elle yazılan (verilmezse açık gün hep elle) */
  openDaysKasa?: (number | null)[];
  openDaysManual?: (number | null)[];
  dims: number[];
  monthNotes: (string | null)[];
  currentMonth: string;
  onMonthNote: (i: number) => void;
  /** Kaydı yapar; hata varsa metnini döndürür */
  onSave: (month: string, field: CellField, rowKey: string, plan: Extract<CellEditPlan, { action: "save" | "clear" }>) => Promise<string | null>;
  /** Ay → faturası beklenen cari alımlar: Mal alışları'nın altında bilgi satırı (toplamlara katılmaz) */
  expectedDebts?: Readonly<Record<string, { total: number; href: string | null; name: string }>>;
  /** AsilPOS'a geçiş günü (yalnız metinler: ayın kasası; denetim E-39) */
  asilposSwitch?: string | null;
  /** Açık gün yazılmıyorsa nedeni ("Tümü" birden çok şubenin toplamı; src/lib/branches.ts monthTotalsLocked) */
  openDaysLocked?: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const dil = useDil();
  const soz = useMetin(gelirGiderTablo);
  const { monthLabel, monthShort, pct, tl } = useBicim();
  const fmt = useFmt();
  const [target, setTarget] = useState<EditTarget | null>(null);
  const i = months.indexOf(month);
  const all = sections.flatMap((s) => s.rows);
  const cellOf = (key: string): PnlCell | undefined => all.find((r) => r.def.key === key)?.cells[i];
  const profit = cellOf("profit")?.value ?? null;
  const revenueNet = cellOf("revenueNet")?.value ?? null;
  // laffogato.net online satışı (KDV hariç): ay çekildiyse kâr ve oranlar ModPOS + online cirosuyla
  const onlineCells = ["site:cafe", "site:shop", "site:karaoke"].map((k) => cellOf(k)?.value ?? null);
  const online = onlineCells.some((v) => v !== null) ? onlineCells.reduce<number>((a, v) => a + (v ?? 0), 0) : null;
  const revenueBase = online !== null ? (revenueNet ?? 0) + online : revenueNet;
  const revenue = cellOf("revenue")?.value ?? null;
  const expenses = cellOf("total:expenses")?.value ?? null;
  const active = activeMonths.includes(month);
  const note = monthNotes[i];
  // Telefonda en sık girilen kalem (POS cirosu) listenin en altında: özetteki ciroya dokununca da açılır
  const revenueRow = all.find((r) => r.def.key === "revenue" && r.def.editable);

  /** Ay değiştir: yılın dışına çıkınca o yılın sayfasına geçilir (?yil=…&ay=…) */
  const go = (m: string) => {
    if (months.includes(m)) return onMonth(m);
    // Kaydırma korunur: okunan bölüm ve yapışkan ay seçici yerinde kalır
    carryScroll = { month: m, y: window.scrollY };
    start(() => router.push(`/panel/gelir-gider?yil=${m.slice(0, 4)}&ay=${m}`, { scroll: false }));
  };
  useLayoutEffect(() => {
    const c = carryScroll;
    if (!c || c.month !== month) return;
    carryScroll = null;
    if (Math.abs(window.scrollY - c.y) > 40) window.scrollTo({ top: c.y, behavior: "instant" });
  }, [month]);

  const openEdit = (def: PnlRowDef, cell: PnlCell) =>
    setTarget({
      field: def.key === "revenue" ? "revenue" : "pnl",
      rowKey: def.key,
      label: def.label,
      hint: def.hint,
      // Kasa raporlarından gelen ciro hesaplanan gibi: elle yazılanı boşaltmak kasaya döndürür
      kind: def.kind === "manual" && !(def.key === "revenue" && cell.computed !== null) ? "manual" : "auto",
      format: def.format,
      cell,
      source: rowLinkFor(role, rowLink(def.key, month, { value: cell.value, current: currentMonth }, dil)),
    });
  const daysKasa = openDaysKasa?.[i] ?? null;
  const daysManual = openDaysManual ? openDaysManual[i] !== null : openDays[i] !== null;

  return (
    <div className="md:hidden">
      {/* Yapışkan ay seçici: telefondaki üst çubuğun (--mobile-top-h) hemen altında */}
      <div className="sticky top-(--mobile-top-h) z-20 border-y border-line bg-panel/95 px-4 py-2 backdrop-blur-md">
        <div role="group" aria-label={soz.ay} aria-busy={pending || undefined} className={cn("flex items-center gap-2", pending && "opacity-60")}>
          <button
            type="button"
            onClick={() => go(shiftMonth(month, -1))}
            aria-label={soz.oncekiAy(monthLabel(shiftMonth(month, -1)))}
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface text-ink-mute ring-1 ring-line-strong ring-inset hover:text-ink"
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <select
            value={month}
            onChange={(e) => go(e.target.value)}
            aria-label={soz.aySecin}
            className={cn(
              "h-11 min-w-0 flex-1 cursor-pointer appearance-none rounded-full border-0 bg-surface text-center text-base font-semibold text-ink ring-1 ring-line-strong ring-inset focus:ring-2 focus:ring-ink/25 focus:outline-none",
              // İngilizce ay adı ve eki daha uzun: kısa ayla ve kutunun bütün eninde 320 px'e sığar
              dil === "en" ? "px-0" : "px-3",
            )}
          >
            {months.map((m) => (
              <option key={m} value={m}>
                {dil === "en" ? `${monthShort(m)} ${m.slice(0, 4)}` : monthLabel(m)}
                {m === currentMonth ? soz.buAy : activeMonths.includes(m) ? "" : soz.veriYokEk}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => go(shiftMonth(month, 1))}
            aria-label={soz.sonrakiAy(monthLabel(shiftMonth(month, 1)))}
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface text-ink-mute ring-1 ring-line-strong ring-inset hover:text-ink"
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Ayın özeti */}
      <div className="px-4 pt-3">
        <div className="rounded-card bg-surface p-4 ring-1 ring-line" aria-live="polite">
          <p className="text-[13px] text-ink-mute">{soz.ayKarZarar(monthLabel(month))}</p>
          <p className={cn("mt-0.5 text-2xl font-semibold tracking-tight tabular", profit !== null && profit < 0 ? "text-bad" : profit ? "text-good" : "text-ink")}>
            {revenue === null && !expenses ? "–" : fmt(profit)}
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <div className="min-w-0">
              <dt className="text-xs text-ink-mute">{soz.ciroKdvHaric}</dt>
              <dd className={cn("font-medium tabular", revenueNet === null ? "text-warn" : "text-ink")}>
                {revenueRow ? (
                  <button
                    type="button"
                    onClick={() => openEdit(revenueRow.def, revenueRow.cells[i])}
                    className="relative -mx-1 my-1 inline-flex cursor-pointer items-center gap-1.5 rounded-full px-1 text-left underline decoration-line-strong decoration-dotted underline-offset-4 after:absolute after:inset-x-0 after:-inset-y-3 after:content-['']"
                    aria-label={soz.ciroyu(revenueNet === null ? soz.girin : soz.duzenleyin)}
                  >
                    {revenueNet === null ? soz.girilmediGir : fmt(revenueNet)}
                    <PencilLine size={13} className="shrink-0 text-ink-quiet" aria-hidden="true" />
                  </button>
                ) : revenueNet === null ? (
                  soz.girilmedi
                ) : (
                  fmt(revenueNet)
                )}
                {online !== null ? <span className="block text-xs font-normal text-ink-mute">{soz.artiOnline(fmt(online))}</span> : null}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-ink-mute">{soz.giderler}</dt>
              <dd className="font-medium text-ink tabular">{fmt(expenses)}</dd>
            </div>
            {revenueBase ? (
              <div className="col-span-2 min-w-0">
                <dt className="sr-only">{soz.maliyetOrani}</dt>
                <dd className="text-xs text-ink-mute tabular">
                  {soz.oranSatiri(pct((expenses ?? 0) / revenueBase, 0), pct((profit ?? 0) / revenueBase), online !== null ? soz.ciroKaynagi(monthKasa(month, asilposSwitch, undefined, dil).short) : "")}
                </dd>
              </div>
            ) : null}
          </dl>
          {!active ? <p className="mt-2 text-xs text-ink-mute">{soz.ayBos}</p> : null}
          <button
            type="button"
            onClick={() => onMonthNote(i)}
            className="mt-3 flex min-h-11 w-full cursor-pointer items-start gap-2 rounded-card bg-panel px-3 py-2.5 text-left text-[13px] text-ink-soft"
          >
            <MessageSquareText size={15} className={cn("mt-0.5 shrink-0", note ? "text-warn" : "text-ink-quiet")} aria-hidden="true" />
            <span className="min-w-0 flex-1 break-words">{note ? note : <span className="text-ink-mute">{soz.ayNotuEkle}</span>}</span>
            <span className="sr-only">{note ? soz.ayNotuDuzenle : ""}</span>
          </button>
        </div>
      </div>

      {showOpenDays && openDaysLocked ? (
        // "Tümü" birden çok şubenin toplamıyken açık gün yazılmaz (yazılan tek şubenin ay satırına inerdi)
        <ul className="mx-4 mt-3 rounded-card bg-surface ring-1 ring-line">
          <li className={ROW}>
            <span className="min-w-0 flex-1 text-[15px] font-medium text-ink">
              {soz.acikGunSayisi}
              {openDaysLocked ? (
                <span className="block text-xs font-normal text-ink-mute">{openDaysLocked}</span>
              ) : daysKasa !== null && !daysManual ? (
                <span className="block text-xs font-normal text-ink-mute">{soz.kasadan}</span>
              ) : null}
            </span>
            <Value value={openDays[i]} format="days" suffix={`/${dims[i]}`} />
          </li>
        </ul>
      ) : showOpenDays ? (
        <ul className="mx-4 mt-3 rounded-card bg-surface ring-1 ring-line">
          <li>
            <button
              type="button"
              onClick={() =>
                setTarget({
                  field: "openDays",
                  rowKey: "openDays",
                  label: soz.acikGunSayisi,
                  hint: soz.acikGunIpucu,
                  kind: daysKasa !== null ? "auto" : "manual",
                  format: "days",
                  cell: { value: openDays[i], computed: daysKasa, overridden: daysManual },
                  dim: dims[i],
                })
              }
              className={cn(ROW, "cursor-pointer rounded-card")}
            >
              <span className="min-w-0 flex-1 text-[15px] font-medium text-ink">
                {soz.acikGunSayisi}
                {daysKasa !== null && !daysManual ? <span className="block text-xs font-normal text-ink-mute">{soz.kasadan}</span> : null}
              </span>
              <Value value={openDays[i]} format="days" suffix={`/${dims[i]}`} editable manual={daysKasa === null || daysManual} overridden={daysKasa !== null && daysManual} />
            </button>
          </li>
        </ul>
      ) : null}

      {shownSections.length === 0 && !showOpenDays ? (
        <p className="mx-4 mt-4 rounded-card bg-surface px-4 py-6 text-center text-sm text-ink-mute ring-1 ring-line">{soz.suzgecBosNokta}</p>
      ) : null}

      {shownSections.map((sec) => {
        const full = sections.find((s) => s.key === sec.key) ?? sec;
        const totalKey = sectionTotalKey(full.rows);
        const totalRow = totalKey ? full.rows.find((r) => r.def.key === totalKey) : undefined;
        const rows = sec.rows.filter((r) => r.def.key !== totalKey);
        return (
          <section key={sec.key} aria-label={sec.label} className="mt-5">
            {/* Bölüm başlığı ay seçicinin (üst çubuk + 62px) altında yapışık: uzun bölümde nerede olunduğu belli */}
            <h3 className="sticky top-[calc(var(--mobile-top-h)+3.875rem)] z-10 flex items-baseline justify-between gap-3 bg-panel/95 px-5 pt-2 pb-2 text-[13px] font-semibold text-ink-soft backdrop-blur-md">
              <span>{sec.label}</span>
              {totalRow ? (
                <span className={cn("text-right text-sm text-ink tabular", (totalRow.cells[i].value ?? 0) < 0 && "text-bad")}>
                  <span className="sr-only">{soz.toplam}</span>
                  {fmt(totalRow.cells[i].value, totalRow.def.format)}
                  {/* Hesabın yöntemi (mal maliyetinde sayım / dağıtıldı / tahmini) */}
                  {totalRow.cells[i].tag ? (
                    <span className="block text-[11px] leading-4 font-normal text-ink-mute" title={totalRow.cells[i].info}>
                      {totalRow.cells[i].tag}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </h3>
            {rows.length ? (
              <ul className="mx-4 divide-y divide-line rounded-card bg-surface ring-1 ring-line">
                {rows.map(({ def, cells }) => {
                  const c = cells[i];
                  const isProfit = def.key === "profit" || def.key === "ratio:profit";
                  const source = rowLinkFor(role, rowLink(def.key, month, { value: c.value, current: currentMonth }, dil));
                  const label = (
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-[15px] leading-5 break-words", def.strong ? "font-semibold text-ink" : "text-ink-soft")}>{def.label}</span>
                      {def.sub ? <span className="mt-0.5 block text-xs leading-4 text-ink-mute">{def.sub}</span> : null}
                      {c.tag ? <span className="mt-0.5 block text-xs leading-4 text-ink-mute">{c.info ? `${c.tag}: ${c.info}` : c.tag}</span> : null}
                      {c.note ? (
                        <span className="mt-1 flex items-start gap-1 text-xs leading-4 text-warn">
                          <MessageSquareText size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                          <span className="min-w-0 break-words">
                            <span className="sr-only">{soz.notOn}</span>
                            {c.note}
                          </span>
                        </span>
                      ) : null}
                      {c.warn ? <Notice tone="warn" size="line" className="mt-1" title={c.warn} /> : null}
                    </span>
                  );
                  return (
                    <li key={def.key}>
                      {/* Geçerlilik aralığının dışındaki sabit gider kaleminin boş hücresi salt okunur (setPnlCell de reddeder);
                          satır Sabit giderler'e götürür */}
                      {def.editable && !(c.outOfRange && !c.overridden) ? (
                        <button type="button" onClick={() => openEdit(def, c)} className={cn(ROW, "cursor-pointer")}>
                          {label}
                          <Value
                            value={c.value}
                            format={def.format}
                            editable
                            manual={def.kind === "manual" && !(def.key === "revenue" && c.computed !== null && !c.overridden)}
                            overridden={c.overridden && (def.kind === "auto" || (def.key === "revenue" && c.computed !== null))}
                            muted={c.outOfRange && !c.overridden}
                          />
                        </button>
                      ) : source ? (
                        // Girilemeyen satır kaynağından gelir (rowLink): dokununca o ayın faturaları (komisyon faturaları
                        // dahil), harcamaları ya da personel / sabit giderler açılır. O ayda faturası olmayan tedarikçi
                        // satırı bağlantısız (boş aramaya gitmesin). Bağlantı satırı kaplar; açıklama (i) onun üstünde
                        // ayrı dokunulur (bağlantının içinde düğme olmaz)
                        <div className={cn(ROW, "relative")}>
                          <Link
                            href={source.href}
                            className="absolute inset-0 cursor-pointer rounded-[inherit]"
                            aria-label={soz.satirAc(def.label, fmt(c.value, def.format), source.label)}
                          />
                          {label}
                          {def.hint ? <InfoTip text={def.hint} className="relative z-10 shrink-0" /> : null}
                          <span className={cn("shrink-0 text-right text-[15px] text-ink-mute tabular", c.value === null && "text-ink-quiet", c.value !== null && c.value < 0 && "text-bad")}>
                            {fmt(c.value, def.format)}
                          </span>
                          <ChevronRight size={16} className="-mr-1 shrink-0 text-ink-quiet" aria-hidden="true" />
                        </div>
                      ) : (
                        <div className={ROW}>
                          {label}
                          {def.hint ? <InfoTip text={def.hint} className="shrink-0" /> : null}
                          <span
                            className={cn(
                              "shrink-0 text-right text-[15px] tabular",
                              def.strong ? "font-semibold text-ink" : "text-ink-mute",
                              c.value !== null && c.value < 0 && "text-bad",
                              isProfit && c.value !== null && c.value > 0 && "text-good",
                              c.value === null && "text-ink-quiet",
                            )}
                          >
                            {fmt(c.value, def.format)}
                          </span>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {sec.key === "mal" && expectedDebts?.[month]?.total ? (
              <p className="mx-5 mt-2 text-xs leading-5 text-ink-mute">
                {soz.beklenenAy(tl(expectedDebts[month].total, 2))}
                {expectedDebts[month].href ? (
                  <>
                    {" · "}
                    <Link href={expectedDebts[month].href!} className="font-medium text-info underline-offset-2 hover:underline">
                      {soz.tedarikciler}
                    </Link>
                  </>
                ) : null}
              </p>
            ) : null}
          </section>
        );
      })}

      <p className="px-5 pt-4 pb-5 text-xs leading-5 text-ink-mute">
        {soz.maviNot}
      </p>

      {target ? (
        <CellSheet
          key={`${month}-${target.rowKey}`}
          target={target}
          title={`${target.label} · ${monthLabel(month)}`}
          month={month}
          onClose={() => setTarget(null)}
          onSave={async (plan) => {
            const err = await onSave(month, target.field, target.rowKey, plan);
            if (err) return err;
            setTarget(null);
            return null;
          }}
        />
      ) : null}
    </div>
  );
}

/** Kalemin sağındaki değer: girilebilen hücre beyaz kutu (dokunulacağı belli), elle girilen mavi, üzerine yazılan mavi zeminli */
function Value({
  value,
  format,
  suffix,
  editable,
  manual,
  overridden,
  muted,
}: {
  value: number | null;
  format?: string;
  suffix?: string;
  editable?: boolean;
  manual?: boolean;
  overridden?: boolean;
  muted?: boolean;
}) {
  const soz = useMetin(gelirGiderTablo);
  const fmt = useFmt();
  const negative = value !== null && value < 0;
  return (
    <span
      className={cn(
        "relative inline-flex h-10 min-w-24 shrink-0 items-center justify-end gap-1.5 rounded-xl px-3 text-[15px] tabular",
        editable && "bg-panel ring-1 ring-line ring-inset",
        (manual || overridden) && !negative && value !== null && "cell-input font-medium",
        overridden && "bg-info-soft",
        negative && "text-bad",
        value === null && "text-ink-quiet",
        muted && "bg-transparent outline-1 -outline-offset-1 outline-line-strong outline-dashed",
      )}
    >
      {fmt(value, format, manual || overridden)}
      {suffix ? <span className="text-xs font-normal text-ink-quiet">{suffix}</span> : null}
      {editable ? <PencilLine size={13} className="shrink-0 text-ink-quiet" aria-hidden="true" /> : null}
      {overridden ? <span className="absolute top-1 right-1 size-1.5 rounded-full bg-info" aria-hidden="true" /> : null}
      {overridden ? <span className="sr-only">{soz.uzerineYazilmisEk}</span> : null}
    </span>
  );
}

/** Tek hücrenin düzenleme sayfası: büyük tutar alanı, varsa not; "Temizle" hesaplanana döndürür / boşaltır */
function CellSheet({
  target,
  title,
  month,
  onClose,
  onSave,
}: {
  target: EditTarget;
  title: string;
  month: string;
  onClose: () => void;
  onSave: (plan: Extract<CellEditPlan, { action: "save" | "clear" }>) => Promise<string | null>;
}) {
  const dil = useDil();
  const soz = useMetin(gelirGiderTablo);
  const { monthLabel, num, tl } = useBicim();
  const fmt = useFmt();
  const formId = useId();
  const { cell, field, kind, format } = target;
  const initial = cell.value === null ? "" : format === "days" ? String(cell.value) : num(cell.value, 2);
  const [amountText, setAmountText] = useState(initial);
  const [noteText, setNoteText] = useState(cell.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useYazimDili(dil, (yazildigi) => {
    setAmountText((t) => taslakSayisi(t, yazildigi, dil));
    setError(null);
  });
  const days = field === "openDays";
  const validate = days ? (v: number | null) => openDaysError(month, v, dil) : undefined;
  const input = { field, kind, overridden: cell.overridden, value: cell.value, computed: cell.computed, prevNote: cell.note ?? null, noteText, validate };
  const plan = planCellEdit({ ...input, amountText }, dil);
  const clearPlan = planCellEdit({ ...input, amountText: "", noteText: "" }, dil);
  const canClear = clearPlan.action === "clear";
  const amount = plan.action === "save" ? plan.amount : null;
  const freezeWarn =
    field === "pnl" && amount !== null && noteText.trim() && noteSaveEffect({ kind, overridden: cell.overridden, amount, computed: cell.computed }) === "freeze";

  async function run(p: CellEditPlan) {
    if (p.action === "error") return setError(p.message);
    if (p.action === "none") return onClose();
    setBusy(true);
    const err = await onSave(p);
    setBusy(false);
    if (err) {
      setError(denemeHatasi(err));
      toast.error(err);
      return;
    }
    if (p.action !== "clear") return void toast.success(p.message);
    // Temizle tek dokunuşla siler: bildirimde 10 saniye "Geri al" (önceki tutar ve not aynen geri yazılır)
    const restore = planCellRestore({ field, kind, overridden: cell.overridden, value: cell.value, prevNote: cell.note ?? null }, dil);
    toast.success(p.message, {
      duration: 10000,
      action: restore
        ? {
            label: soz.geriAl,
            onClick: () => {
              void onSave(restore).then((e) => (e ? toast.error(e) : toast.success(restore.message)));
            },
          }
        : undefined,
    });
  }

  // Telefonda "Temizle" altbilgide Vazgeç'in yanında değil, tutar alanının altında durur: başparmağın durduğu
  // köşede yanlışlıkla dokunulmasın. Masaüstü ve tablette altbilginin solunda.
  const phone = useIsPhone();
  // Ciro ve açık gün kasa raporlarından geliyorsa (kind "auto"): boşaltmak kasaya döndürür
  const fromKasa = kind === "auto" && field !== "pnl";
  const clearLabel = kind === "auto" && field === "pnl" ? soz.hesaplananaDon : fromKasa ? soz.kasayaDon : soz.temizle;

  return (
    <Dialog
      open
      onClose={() => {
        if (!busy) onClose();
      }}
      size="sm"
      title={title}
      description={
        fromKasa && cell.computed !== null
          ? soz.kasadanDeger(fmt(cell.computed, format), cell.overridden ? soz.elleGecerli : "")
          : kind === "auto" && cell.computed !== null
            ? soz.hesaplananDeger(fmt(cell.computed, format), cell.overridden ? soz.elleTutarGecerli : "")
            : days
              ? soz.ayGunCeker(monthLabel(month), target.dim!)
              : field === "revenue"
                ? soz.posAlani
                : soz.elleTutar
      }
      footerStart={
        canClear && !phone ? (
          <Button variant="ghost" className="text-bad hover:bg-bad-soft hover:text-bad" disabled={busy} onClick={() => void run(clearPlan)}>
            {clearLabel}
          </Button>
        ) : null
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy} className={SHEET_BTN}>
            {soz.vazgec}
          </Button>
          <Button type="submit" form={formId} disabled={busy} className={SHEET_BTN}>
            {busy ? soz.kaydediliyor : soz.kaydet}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="space-y-4 pb-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(plan);
        }}
      >
        <Field
          label={days ? soz.acikGun : field === "revenue" ? soz.tutarDahil : soz.tutarHaric}
          htmlFor={`${formId}-a`}
          error={error}
          hint={
            kind === "auto" && field === "pnl"
              ? soz.bosHesaplanana
              : fromKasa
                ? soz.bosKasaya(days ? soz.tamSayiCumle(target.dim!) : "")
                : days
                ? soz.tamSayi(target.dim!)
                : soz.bosHucre
          }
        >
          <NumberInput
            id={`${formId}-a`}
            data-autofocus="always"
            inputMode={days ? "numeric" : "decimal"}
            enterKeyHint="done"
            value={amountText}
            onChange={(e) => {
              setError(null);
              setAmountText(days ? e.target.value.replace(/\D/g, "").slice(0, 2) : e.target.value);
            }}
            onFocus={(e) => e.currentTarget.select()}
            aria-invalid={error ? true : undefined}
            className={cn("h-14 text-xl font-semibold pointer-coarse:h-14 pointer-coarse:text-xl", !error && "cell-input")}
          />
        </Field>
        {canClear && phone ? (
          <div className="-mt-2 flex justify-end">
            <Button variant="ghost" size="sm" className="text-bad hover:bg-bad-soft hover:text-bad" disabled={busy} onClick={() => void run(clearPlan)}>
              <Eraser size={15} aria-hidden="true" /> {clearLabel}
            </Button>
          </div>
        ) : null}
        {cell.warn ? <Notice tone="warn" size="line" title={cell.warn} /> : null}
        {target.hint || cell.info ? <p className="text-xs leading-5 text-ink-mute">{[cell.info, target.hint].filter(Boolean).join(" ")}</p> : null}
        {/* Tutarın kaynağı (rowLink): o ayın sayımı, satışları, personel ya da sabit giderler */}
        {target.source ? (
          <Link
            href={target.source.href}
            className="-mx-1 -mt-2 flex min-h-11 items-center gap-1.5 rounded-full px-1 text-sm font-medium text-info underline-offset-2 hover:underline"
          >
            <span className="min-w-0 flex-1">{soz.sayfayiAc(target.source.label)}</span>
            <ChevronRight size={16} className="shrink-0" aria-hidden="true" />
          </Link>
        ) : null}
        {field === "pnl" ? (
          <Field label={soz.not} htmlFor={`${formId}-n`} hint={`${noteText.trim().length} / ${CELL_NOTE_MAX}`}>
            <Textarea
              id={`${formId}-n`}
              value={noteText}
              onChange={(e) => {
                setError(null);
                setNoteText(e.target.value);
              }}
              rows={2}
              maxLength={CELL_NOTE_MAX}
              placeholder={soz.notOrnek}
              className="max-h-40 [field-sizing:content]"
            />
          </Field>
        ) : null}
        {freezeWarn ? (
          <Notice tone="warn" size="line" live="polite" title={soz.dondurma(tl(amount, 2))} />
        ) : null}
      </form>
    </Dialog>
  );
}
