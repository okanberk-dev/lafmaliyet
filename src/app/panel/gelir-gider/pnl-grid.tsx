"use client";

import { ArrowUpRight, CalendarRange, MessageSquareText, RotateCcw } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { useBicim, useDil, useMetin } from "@/components/dil/dil-saglayici";
import { useYazimDili } from "@/components/dil/yazim-dili";
import { actionErrorText, toastUnreachable, useActionTransition } from "@/components/ui/action-error";
import { useCalmMotion } from "@/components/ui/motion";
import { AnimatedNumber } from "@/components/akmanos/charts/animated-number";
import { EASE_OUT } from "@/components/akmanos/lib/motion-ease";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, Well } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { clearQuery, FilterBar, FilterChip, matches, SearchField, useQueryState, useQueryText } from "@/components/ui/filters";
import { Field, NumberInput, Select, Textarea } from "@/components/ui/form";
import { EmptyState, InfoTip, SegmentStrip } from "@/components/ui/misc";
import { ActiveFilters, FilterButton, SHEET_BTN, type ActiveFilter } from "@/components/ui/mobile-filters";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { ToggleRow } from "@/components/ui/toggle-row";
import { TableWrap, TD, TH } from "@/components/ui/table";
import type { PnlCell, PnlRowDef } from "@/lib/calc/engine";
import type { Role } from "@/lib/constants";
import { ortakBicim } from "@/lib/dil/ortak-bicim";
import { taslakSayisi } from "@/lib/dil/taslak-sayi";
import { gelirGiderKural } from "@/lib/gelir-gider-kural-metin";
import { cn } from "@/lib/utils";
import { setMonthField, setMonthNote, setPnlCell } from "@/server/actions/pnl";

import {
  CELL_NOTE_MAX,
  cleanNote,
  defaultMonth,
  enterProblem,
  hucreKarti,
  hucreSayisi,
  MONTH_NOTE_MAX,
  noteSaveEffect,
  noteSaveMessage,
  openDaysError,
  type CellEditPlan,
  type CellField,
} from "./cell-rules";
import { MonthView } from "./month-view";
import { rowLink, rowLinkFor, type RowLink } from "./row-links";
import { gelirGiderTablo } from "./tablo-metin";

export interface GridSection {
  key: string;
  label: string;
  rows: { def: PnlRowDef; cells: PnlCell[]; total: number | null }[];
}

/** Yıl şeridinin bir ayı (sayfa hesaplar, tablo gösterir) */
export interface StripMonth {
  key: string;
  tone: "good" | "bad" | "warn" | "empty";
  label: string;
  /** Çubuğun altındaki kısa ad, ör. "Eyl" */
  short: string;
}

/**
 * Sunucu sayfasının özet rakamları için AkmanOS sayacı (charts/animated-number).
 * Biçim işlevi sunucudan istemciye geçemediği için adıyla verilir; tutar sayfanın para birimiyle (`birim`, sunucudaki
 * `seciliPara()`'dan; P10a)
 */
export function CountUp({ value, birim, format = "tl" }: { value: number | null; birim: string; format?: "tl" | "pct" }) {
  const { paraBicimi, pct } = ortakBicim(useDil());
  const para = paraBicimi(birim);
  if (value === null) return <>{format === "pct" ? pct(null) : para.tl(null)}</>;
  return <AnimatedNumber value={value} format={format === "pct" ? (v) => pct(v) : (v) => para.tl(v)} className="tabular" />;
}

/** Çok yıl olduğunda sekmeler yerine açılır liste */
export function YearPicker({ year, years, ad }: { year: number; years: number[]; ad: string }) {
  const router = useRouter();
  const [pending, start] = useActionTransition();
  return (
    <Select
      value={year}
      onChange={(e) => start(() => router.push(`/panel/gelir-gider?yil=${e.target.value}`))}
      className={cn("w-32", pending && "opacity-60")}
      aria-label={ad}
    >
      {years.map((y) => (
        <option key={y} value={y}>
          {y}
        </option>
      ))}
    </Select>
  );
}

/** Hücre değerinin yazımı, kişinin dilinde */
function useFmt() {
  const { pct, num, tl } = useBicim();
  return (v: number | null, format?: string) => {
    if (v === null || v === undefined) return "–";
    if (format === "percent") return pct(v);
    if (format === "days") return num(v);
    return tl(v);
  };
}

/** Ayın adı, yılsız: "Eylül" / "September" */
export function useAyAdi() {
  const { monthLabel } = useBicim();
  return (month: string) => monthLabel(month).replace(/ \d{4}$/, "");
}

/**
 * Sabit ilk sütun: paylaşılan TH/TD `sticky` (opak panel zemini, satır üzerine gelince aynı ton) +
 * genişlik ve sağında ince çizgi. Telefonda dar: "Son ay" görünümünde kalem + ay + yıl toplamı 375px ekrana
 * yatay kaydırmasız sığar. Geniş ekranda tam ad sığar.
 */
const STICKY = "w-32 min-w-32 pl-4 pr-2 shadow-[inset_-1px_0_0_var(--color-line-strong)] sm:w-72 sm:min-w-72 sm:pl-5 sm:pr-3";
/** Yıl toplamı sütunu */
const YEAR_COL = "bg-ink/[0.03] pr-3 pl-2 text-right whitespace-nowrap tabular sm:pr-5 sm:pl-3";
/** Girilebilir hücrenin en dar hali (telefonda biraz daha dar) */
const CELL_MIN = "min-w-20 sm:min-w-24";
/**
 * Başlık satırı tablo kabının içinde yukarıda sabit kalır (uzun tabloda ay adları kaybolmasın).
 * Zemin opak olmalı: altından geçen satırlar görünmesin. Yıl sütununun başlığı aynı tonun opak karşılığı.
 */
const HEAD = "sticky top-0 z-20 bg-panel";
const HEAD_YEAR = "sticky top-0 z-20 bg-[color-mix(in_oklab,var(--color-panel),black_3%)]";
/**
 * Hücre çizgileri hücrede (border-separate): sabit sütun kayarken çizgisini korur.
 * Üzerine gelme tonu paylaşılan TR ile aynı (surface/60); sabit hücre TD sticky ile eşleşir.
 */
const ROW = "group transition-colors hover:bg-surface/60 [&>td]:border-t [&>td]:border-line";
/** Değer hücrelerinin ortak dolgusu (paylaşılan TD'nin 12px'i bu sık ızgarada fazla) */
const CELL = "px-1.5 py-1";

/** Not penceresine giden hücre bilgisi */
export interface NoteTarget {
  month: string;
  rowKey: string;
  /** "Kira · Eylül 2026" */
  title: string;
  kind: "auto" | "manual";
  /** Düzenlemede yazılmış (ya da hücredeki) tutar metni */
  amountText: string;
  /** Hücrede kayıtlı (gösterilen) tutar: kaydedince neyin değiştiği söylenir */
  value: number | null;
  computed: number | null;
  overridden: boolean;
  note: string | null;
}

function EditableCell({
  value,
  computed,
  overridden,
  kind,
  format,
  label,
  col,
  note,
  outOfRange,
  suffix,
  validate,
  onSave,
  onNote,
  computedLabel,
  info,
  warn,
  tag,
  source,
}: {
  value: number | null;
  computed: number | null;
  overridden: boolean;
  kind: string;
  format?: string;
  /** Ekran okuyucu için "Satır · Ay" */
  label: string;
  /** Sütun (ay): Enter'dan sonra odak aynı sütunda alttaki hücreye geçer */
  col: string;
  /** Hücre notu (elle düzeltmenin açıklaması) */
  note?: string | null;
  /** Sabit gider bu ay geçerlilik aralığının dışında: soluk ve kesik çizgili (yazılırsa yine de sayılır) */
  outOfRange?: boolean;
  /** Değerin yanında soluk ek, ör. açık günde "/31" */
  suffix?: string;
  /** Kaydetmeden önce denetim; hata metni dönerse kaydedilmez */
  validate?: (v: number | null) => string | null;
  onSave: (v: number | null) => Promise<void>;
  /** Not penceresini açar (verilmezse hücreye not eklenemez: ciro ve açık gün ay bilgisidir) */
  onNote?: (amountText: string) => void;
  /** Hesaplanan değerin adı (ipucunda): ciro ve açık günde "Kasa raporlarından" */
  computedLabel?: string;
  /** Bu ayın hesabının açıklaması (ipucuna eklenir), ör. POS komisyonunun kart payı */
  info?: string;
  /** Bu ayda dikkat edilecek durum: hücrede uyarı işareti, ipucunun başında */
  warn?: string;
  /** Değerin altında küçük yazı: hesabın yöntemi (ör. devreden malda "tahmini") */
  tag?: string;
  /**
   * Hücrenin solundaki kaynak bağlantısı (SourceLink). Yalnız gösterimde: düzenlerken kutu hücrenin bütün genişliğini
   * alır (dokunmatikte rakamın başı kesilmesin)
   */
  source?: ReactNode;
}) {
  const dil = useDil();
  const soz = useMetin(gelirGiderTablo);
  const { num } = useBicim();
  const fmt = useFmt();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  /** Düzenlemeye başlarken gösterilen metin: değişmeden çıkılırsa kaydedilmez (2 ondalığa yuvarlanmış değer üzerine yazılmasın) */
  const [startText, setStartText] = useState("");
  useYazimDili(dil, (yazildigi) => {
    setText((t) => taslakSayisi(t, yazildigi, dil));
    setStartText((t) => taslakSayisi(t, yazildigi, dil));
  });
  /** Esc ile vazgeçildi ya da not penceresi açıldı: ardından gelen blur kaydetmesin */
  const cancelled = useRef(false);
  /** Klavyeyle bitince odak nereye: Esc hücrenin kendisine, Enter alttaki hücreye (tablo düzeni) */
  const refocus = useRef<"self" | "next" | null>(null);
  const negative = value !== null && value < 0;
  const invalid = hucreSayisi(text, dil).hata !== null;
  const valueText = () => (value === null ? "" : format === "days" ? String(value) : num(value, 2));
  const muted = outOfRange && !overridden;

  /** Düzenlemeyi başlatır; `typed` verilirse (hücre seçiliyken rakama basıldı) kutu o karakterle açılır */
  function begin(typed?: string) {
    const initial = valueText();
    setStartText(initial);
    cancelled.current = false;
    refocus.current = null;
    setText(typed ?? initial);
    setEditing(true);
  }

  /** Not penceresi: düzenlenen tutar metniyle açılır (Shift+F2) */
  function openNote(amountText: string) {
    if (!onNote) return;
    cancelled.current = true;
    setEditing(false);
    onNote(amountText);
  }

  const noteKeys = (e: React.KeyboardEvent, amountText: string) => {
    if (onNote && ((e.key === "F2" && e.shiftKey) || (e.altKey && e.code === "KeyN"))) {
      e.preventDefault();
      openNote(amountText);
      return true;
    }
    return false;
  };

  // Salt okunur kutuda düzenleme hiç başlamaz (düğme çizilmez): `editing` hep kapalı kalır
  if (editing) {
    return (
      <div className="relative">
        {onNote ? (
          <button
            type="button"
            tabIndex={-1}
            // Odak kutuda kalsın: tıklama blur ile kaydetmeyi tetiklemesin
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => openNote(text)}
            aria-label={note ? soz.notuDuzenle : soz.notEkle}
            title={note ? soz.notMetni(note) : soz.notEkle}
            className={cn(
              "absolute top-1/2 left-1 z-10 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md hover:bg-panel pointer-coarse:size-8",
              note ? "text-warn" : "text-ink-quiet hover:text-ink",
            )}
          >
            <MessageSquareText size={14} aria-hidden="true" />
          </button>
        ) : null}
        <input
          autoFocus
          inputMode="decimal"
          autoComplete="off"
          aria-label={label}
          aria-invalid={invalid || undefined}
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          onBlur={async () => {
            if (cancelled.current) return;
            const t = text.trim();
            const { deger: v, hata, belirsiz } = hucreSayisi(t, dil);
            if (hata) {
              toast.error(belirsiz ? soz.kaydedilmedi(hata) : soz.gecersizKaydedilmedi); // uyari-kodsuz: form
              setEditing(false);
              return;
            }
            if (t === startText.trim() || v === value || (v === null && !overridden && kind !== "manual")) {
              setEditing(false);
              return;
            }
            const problem = validate?.(v) ?? null;
            if (problem) {
              toast.error(soz.kaydedilmedi(problem)); // uyari-kodsuz: form
              setEditing(false);
              return;
            }
            setBusy(true);
            try {
              await onSave(v);
            } catch (e) {
              // Ağ kesildi ya da panel güncellendi (E-51): kaydedilmediği söylenir, hücre eski değerine döner
              toastUnreachable(e);
            } finally {
              setBusy(false);
              setEditing(false);
            }
          }}
          onFocus={(e) => {
            // Değerle açıldıysa tümü seçili (yazınca yerine geçer); rakamla açıldıysa imleç sona
            const el = e.currentTarget;
            if (text === startText) el.select();
            else el.setSelectionRange(el.value.length, el.value.length);
          }}
          onKeyDown={(e) => {
            if (noteKeys(e, text)) return;
            if (e.key === "Enter") {
              e.preventDefault();
              const input = e.target as HTMLInputElement;
              // Kabul edilmeyen değerde hücrede kalınır, yazılan kaybolmaz (düzeltin ya da Esc)
              const problem = text.trim() === startText.trim() ? null : enterProblem(text, validate, dil);
              if (problem) {
                toast.error(problem, { id: "pnl-cell-error" }); // uyari-kodsuz: form
                input.select();
                return;
              }
              refocus.current = "next";
              input.blur();
            }
            if (e.key === "Escape") {
              // Açık bir pencere yokken Esc yalnızca bu hücreden vazgeçer
              e.preventDefault();
              cancelled.current = true;
              refocus.current = "self";
              setEditing(false);
            }
          }}
          className={cn(
            // Form kontrolleriyle aynı dil: beyaz, ince halka, odakta mürekkep halkası; telefonda 16px (iOS yakınlaştırmasın)
            "h-8 w-full rounded-lg border-0 bg-surface px-2 text-right text-base tabular ring-2 ring-ink/20 outline-none pointer-coarse:h-11 sm:text-sm sm:pointer-coarse:text-base",
            CELL_MIN,
            onNote && "pl-8 pointer-coarse:pl-9",
            "aria-invalid:bg-bad-soft aria-invalid:text-bad aria-invalid:ring-bad/50 disabled:opacity-60",
            // .cell-input katmansız: geçersizken kırmızı metnin önüne geçmesin
            !invalid && "cell-input",
          )}
        />
      </div>
    );
  }
  const help = muted
    ? soz.aralikDisi
    : overridden && computed !== null
      ? soz.elleGirildi(computedLabel ?? soz.hesaplanan, fmt(computed, format))
      : computed !== null && kind === "auto" && computedLabel !== undefined
        ? soz.degerIcinAd(computedLabel)
        : soz.degerIcin;
  // Uyarı ve bu ayın açıklaması dokunmatikte de okunur: hücrenin solunda dokununca açılan ipucu (title yalnız farede).
  // Düğmenin içinde değil (düğmede düğme olmaz), üstüne konumlu; düğmeye dokunmak yine düzenlemeyi açar
  const tip = [warn ? soz.dikkat(warn) : null, info ?? null].filter(Boolean).join(" ");
  const boxClass = cn(
    "relative flex h-8 w-full cursor-text items-center justify-end rounded-lg bg-surface/80 px-2 tabular ring-1 ring-line ring-inset transition-[background-color,box-shadow] pointer-coarse:h-11",
    CELL_MIN,
    "hover:bg-surface hover:ring-line-strong focus-visible:ring-2 focus-visible:ring-accent/50",
    // .cell-input katmansız bir kural olduğu için negatifte kırmızının önüne geçmesin
    (overridden || kind === "manual") && !negative && "cell-input",
    overridden && kind === "auto" && "bg-info-soft font-medium",
    overridden && kind === "auto" && "hover:bg-info-soft",
    negative && "text-bad",
    value === null && "text-ink-quiet",
    muted && "bg-transparent ring-0 outline-1 -outline-offset-1 outline-line-strong outline-dashed",
    muted && "hover:bg-surface/60",
    tip && "pl-6",
  );
  const shown = (
    <>
      {fmt(value, format)}
      {suffix ? <span className="ml-0.5 text-xs font-normal text-ink-quiet">{suffix}</span> : null}
      {note ? (
        // Not üçgeni: sol üst köşede
        <span className="absolute top-0 left-0 size-0 rounded-tl-lg border-t-[7px] border-r-[7px] border-t-warn border-r-transparent" aria-hidden="true" />
      ) : null}
      {overridden && kind === "auto" ? <span className="absolute top-1 right-1 size-1.5 rounded-full bg-info" aria-hidden="true" /> : null}
    </>
  );
  const said = `${label}: ${fmt(value, format)}${suffix ?? ""}${note ? `. ${soz.notMetni(note)}` : ""}${warn ? `. ${soz.dikkat(warn)}` : ""}`;
  return (
    <div className="flex items-center gap-0.5">
      {source}
      <div className="relative min-w-0 flex-1">
        {tip ? <InfoTip text={tip} tone={warn ? "warn" : undefined} className="absolute top-1/2 left-1.5 z-10 -translate-y-1/2" /> : null}
        <button
          type="button"
          data-pnl-col={col}
          ref={(el) => {
            if (!el || !refocus.current) return;
            const where = refocus.current;
            refocus.current = null;
            if (where === "next") {
              // Aynı aydaki bir sonraki girilebilir hücre (sayfadaki sırayla); yoksa bu hücrede kalır
              const list = [...document.querySelectorAll<HTMLButtonElement>(`button[data-pnl-col="${col}"]`)];
              const next = list[list.indexOf(el) + 1];
              (next ?? el).focus();
              next?.scrollIntoView({ block: "nearest", inline: "nearest" });
            } else el.focus();
          }}
          onClick={() => begin()}
          onKeyDown={(e) => {
            if (noteKeys(e, valueText())) return;
            // Hücre seçiliyken rakam yazmak düzenlemeyi o rakamla başlatır
            if (!e.metaKey && !e.ctrlKey && !e.altKey && /^[\d,.-]$/.test(e.key)) {
              e.preventDefault();
              begin(e.key);
            }
          }}
          title={[warn ? soz.dikkat(warn) : null, note ? soz.notMetni(note) : null, info ?? null, note ? help : `${help}${onNote ? soz.notIcin : ""}`]
            .filter(Boolean)
            .join("\n\n")}
          aria-label={soz.degistirmekIcin(said)}
          className={boxClass}
        >
          {shown}
        </button>
        {tag ? <CellTag tag={tag} /> : null}
      </div>
    </div>
  );
}

/** Hücrenin altındaki yöntem yazısı (mal maliyetinde "sayım", "sayım aralığına dağıtıldı (tahmini)", "reçeteye göre tahmini") */
function CellTag({ tag }: { tag: string }) {
  return <span className="block px-2 pt-0.5 text-right text-[10px] leading-3 font-normal whitespace-normal text-ink-mute">{tag}</span>;
}

/**
 * Hücre notu penceresi: tutar ve not birlikte kaydedilir (not, elle girilen tutarın açıklamasıdır).
 * Kaydetmenin etkisi açıkça yazılır: tutar boşsa hücre hesaplanana döner ve not silinir; hesaplanan bir
 * hücreye yalnızca not eklenirse o tutar elle girilmiş sayılır.
 */
function CellNoteDialog({ target, onClose }: { target: NoteTarget; onClose: () => void }) {
  const formId = useId();
  const dil = useDil();
  const soz = useMetin(gelirGiderTablo);
  const { tl } = useBicim();
  const [amountText, setAmountText] = useState(target.amountText);
  /** Pencere açılırkenki yazım: notu silince tutar bununla kalır */
  const [acilis, setAcilis] = useState(target.amountText);
  const [note, setNote] = useState(target.note ?? "");
  const [busy, setBusy] = useState(false);
  useYazimDili(dil, (yazildigi) => {
    setAmountText((x) => taslakSayisi(x, yazildigi, dil));
    setAcilis((x) => taslakSayisi(x, yazildigi, dil));
  });
  const { deger: amount, hata, belirsiz } = hucreSayisi(amountText, dil);
  const amountError = belirsiz ? hata : hata ? soz.gecerliYazin : null;
  const effect = noteSaveEffect({ kind: target.kind, overridden: target.overridden, amount, computed: target.computed });

  async function run(nextAmount: number | null, nextNote: string | null | undefined, done: string) {
    setBusy(true);
    const kart = `pnl-note-${target.month}-${target.rowKey}`;
    let res: Awaited<ReturnType<typeof setPnlCell>>;
    try {
      res = await setPnlCell(target.month, target.rowKey, nextAmount, nextNote);
    } catch (e) {
      // Pencere ve yazılanlar yerinde kalır, yeniden denenir (E-51)
      return toastUnreachable(e, kart);
    } finally {
      setBusy(false);
    }
    if (!res.ok) return toast.error(res.error);
    toast.dismiss(kart);
    toast.success(done);
    onClose();
  }

  function save() {
    if (amountError) return;
    const n = cleanNote(note);
    if (amount === null) {
      // Kayıt silinir: not tutarsız saklanamaz
      if (!target.overridden && target.kind === "auto") return onClose();
      return void run(null, undefined, target.kind === "auto" ? soz.hesaplananaNotsuz : soz.bosNotsuz);
    }
    void run(amount, n, noteSaveMessage({ prevValue: target.value, amount, prevNote: target.note, note: n, freeze: effect === "freeze" }, dil));
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={target.title}
      description={soz.notAciklama}
      footerStart={
        target.note ? (
          <Button
            variant="ghost"
            className="text-bad hover:bg-bad-soft hover:text-bad pointer-coarse:h-11"
            disabled={busy}
            onClick={() => {
              const { deger: keep, hata: okunmadi, belirsiz: ikiTurlu } = hucreSayisi(acilis, dil);
              if (ikiTurlu) return void toast.error(okunmadi); // uyari-kodsuz: form
              if (keep === null) return void run(null, undefined, soz.notSilindiBuyuk);
              void run(keep, null, soz.notSilindiBuyuk);
            }}
          >
            {soz.notuSil}
          </Button>
        ) : null
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="pointer-coarse:h-11">
            {soz.vazgec}
          </Button>
          <Button type="submit" form={formId} disabled={busy || !!amountError} className="pointer-coarse:h-11">
            {busy ? soz.kaydediliyor : soz.kaydet}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="space-y-3 pb-2"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Field
          label={soz.tutarHaric}
          htmlFor={`${formId}-a`}
          error={amountError}
          hint={
            target.kind === "auto" && target.computed !== null
              ? soz.hesaplananBos(tl(target.computed, 2))
              : soz.bosBirak
          }
        >
          <NumberInput
            id={`${formId}-a`}
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            aria-invalid={amountError ? true : undefined}
            className="cell-input"
          />
        </Field>
        <Field label={soz.not} htmlFor={`${formId}-n`} hint={`${note.trim().length} / ${CELL_NOTE_MAX}`}>
          <Textarea
            id={`${formId}-n`}
            data-autofocus="always"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={CELL_NOTE_MAX}
            placeholder={soz.notOrnekTutar}
          />
        </Field>
        {effect === "clear" && (target.overridden || target.kind === "manual") ? (
          <Notice tone="warn" size="line" live="polite" title={soz.kayitSilinir(target.note || note.trim() ? soz.notDaGider : "")} />
        ) : effect === "clear" && cleanNote(note) ? (
          <Notice tone="warn" size="line" live="polite" title={soz.notTutarsiz} />
        ) : effect === "freeze" && cleanNote(note) ? (
          <Notice tone="warn" size="line" live="polite" title={soz.dondurma(tl(amount, 2))} />
        ) : null}
      </form>
    </Dialog>
  );
}

/** Ay notu penceresi (Satışlar sayfasındaki ay notuyla aynı alan) */
function MonthNoteDialog({
  month,
  note,
  branchId,
  locked,
  onClose,
}: {
  month: string;
  note: string | null;
  /** Notun yazılacağı şube (sayfanın gösterdiği); null: bu seçimde ay notu yazılmaz (`locked` nedeni söyler) */
  branchId: string | null;
  locked: string | null;
  onClose: () => void;
}) {
  const soz = useMetin(gelirGiderTablo);
  const { monthLabel } = useBicim();
  // yönetici-kapsamı: muaf notun yazılacağı şube yok, yetki kararı değil
  const readOnly = branchId === null;
  const formId = useId();
  const [text, setText] = useState(note ?? "");
  const [busy, setBusy] = useState(false);

  async function run(next: string | null) {
    setBusy(true);
    const kart = `pnl-month-note-${branchId ?? ""}-${month}`;
    let res: Awaited<ReturnType<typeof setMonthNote>>;
    try {
      res = await setMonthNote(month, next, branchId);
    } catch (e) {
      return toastUnreachable(e, kart);
    } finally {
      setBusy(false);
    }
    if (!res.ok) return toast.error(res.error);
    toast.dismiss(kart);
    toast.success(next ? soz.ayNotuKaydedildi : soz.ayNotuSilindi);
    onClose();
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={soz.ayNotu(monthLabel(month))}
      description={soz.ayNotuAciklama}
      footerStart={
        note && !readOnly ? (
          <Button variant="ghost" className="text-bad hover:bg-bad-soft hover:text-bad pointer-coarse:h-11" disabled={busy} onClick={() => void run(null)}>
            {soz.notuSil}
          </Button>
        ) : null
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy} className="pointer-coarse:h-11">
            {soz.vazgec}
          </Button>
          <Button type="submit" form={formId} disabled={busy || readOnly} className="pointer-coarse:h-11">
            {busy ? soz.kaydediliyor : soz.kaydet}
          </Button>
        </>
      }
    >
      {readOnly ? <Notice tone="neutral" size="sm" className="mb-3" title={soz.ayNotuSube} text={locked ?? soz.subeyiSecin} /> : null}
      <form
        id={formId}
        noValidate
        className="pb-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(cleanNote(text));
        }}
      >
        <Field label={soz.not} htmlFor={`${formId}-n`} hint={`${text.trim().length} / ${MONTH_NOTE_MAX}`}>
          <Textarea
            id={`${formId}-n`}
            data-autofocus="always"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            maxLength={MONTH_NOTE_MAX}
            readOnly={readOnly}
          />
        </Field>
      </form>
    </Dialog>
  );
}

/** Gösterilen aylar: verisi olan aylar, yılın tamamı ya da yalnızca son ay (telefonda tek ay + yıl toplamı) */
type MonthView = "aktif" | "12" | "son";
type Flag = "" | "1";
type GridRow = GridSection["rows"][number];

const FILTER_KEYS = ["ara", "bolum", "girilebilir", "yazilan", "dolu"];

/** Ay → faturası beklenen cari alımlar (Tedarikçiler'de "Faturası gelecek" denen, faturası henüz bağlanmamış alımlar) */
export type ExpectedDebts = Readonly<Record<string, { total: number; href: string | null; name: string }>>;
const NO_EXPECTED: ExpectedDebts = {};

/**
 * Masaüstü tablonun altında: görünen aylarda faturası beklenen alımlar (bu ayların giderinde yok; fatura gelince
 * fatura gider olur). Tutar cari borcun kendisi, KDV dahil: tablo KDV hariç, fatura gelince satır KDV'siz tutarı kadar
 * büyür (denetim E-63). Yoksa çizilmez.
 */
function ExpectedDebtsNote({ months, expected, className }: { months: readonly string[]; expected: ExpectedDebts; className?: string }) {
  const soz = useMetin(gelirGiderTablo);
  const { monthLabel, tl } = useBicim();
  const shown = months.filter((m) => expected[m]?.total);
  if (!shown.length) return null;
  return (
    <p className={cn("px-5 pt-1 pb-3 text-xs leading-5 text-ink-mute", className)}>
      {soz.beklenenler}
      {shown.map((m, i) => {
        const e = expected[m];
        return (
          <span key={m}>
            {i ? " · " : ""}
            {monthLabel(m)} {tl(e.total, 2)}
            {e.href ? (
              <>
                {" "}
                (
                <Link href={e.href} className="font-medium text-info underline-offset-2 hover:underline">
                  {e.name}
                </Link>
                )
              </>
            ) : null}
          </span>
        );
      })}
    </p>
  );
}

export function PnlGrid({
  year,
  months,
  activeMonths,
  sections,
  openDays,
  openDaysKasa,
  openDaysManual,
  dims,
  monthNotes,
  currentMonth,
  strip,
  latestMonth,
  expectedDebts = NO_EXPECTED,
  yearNote = null,
  asilposSwitch = null,
  openDaysLocked = null,
  writeBranch = null,
  role = "admin",
}: {
  /** Bakanın rolü: kaynak bağlantıları yalnız rolün açabildiği ekranlara (rowLink › openableHref) */
  role?: Role;
  year: number;
  months: string[];
  activeMonths: string[];
  sections: GridSection[];
  openDays: (number | null)[];
  /** Kasa raporlarından açık gün (uygulanmayan ayda null) ve elle yazılan (yoksa null); verilmezse açık gün hep elle */
  openDaysKasa?: (number | null)[];
  openDaysManual?: (number | null)[];
  /** Her ayın gün sayısı: açık gün en fazla bu kadar */
  dims: number[];
  /** Ay notları (Satışlar'daki ay bilgisiyle aynı alan) */
  monthNotes: (string | null)[];
  /** "Bu ay" (YYYY-MM): başlıkta işaretlenir */
  currentMonth: string;
  strip: StripMonth[];
  /** Verisi olan son ay: şeritte çerçevelenir */
  latestMonth?: string;
  /** Ay → faturası beklenen cari alımlar (bilgi satırı, toplamlara katılmaz; §5.6) */
  expectedDebts?: ExpectedDebts;
  /**
   * Yıl sütunu bazı aktif ayları toplamaz (yıl kartlarıyla aynı kural: bu aya kadar, POS cirosu girilmiş aylar):
   * başlığın altındaki kısa yazı ve açıklaması. Hepsi toplanıyorsa null
   */
  yearNote?: { short: string; long: string } | null;
  /** AsilPOS'a geçiş günü (yalnız metinler: ayın kasası, src/lib/asilpos/kasa.ts; denetim E-39) */
  asilposSwitch?: string | null;
  /** Açık gün yazılmıyorsa nedeni ("Tümü" birden çok şubenin toplamı; src/lib/branches.ts monthTotalsLocked) */
  openDaysLocked?: string | null;
  /**
   * Ay hücrelerinin (ciro, açık gün, ay notu) yazdığı şube (src/lib/branches.ts monthWriteBranch): sayfanın gösterdiği,
   * gönderim anındaki seçim değil. Yazılamıyorsa null (sunucu reddeder)
   */
  writeBranch?: string | null;
}) {
  const dil = useDil();
  const soz = useMetin(gelirGiderTablo);
  const { monthLabel, num } = useBicim();
  const fmt = useFmt();
  const ayAdi = useAyAdi();
  const reduce = useCalmMotion();
  const [noteTarget, setNoteTarget] = useState<NoteTarget | null>(null);
  const [monthNoteFor, setMonthNoteFor] = useState<number | null>(null);
  const [view, setView] = useQueryState<MonthView>("aylar", activeMonths.length ? "aktif" : "12");
  const [q, setQ] = useQueryText("ara");
  const [bolum, setBolum] = useQueryState<string>("bolum", "tumu");
  const [onlyEditable, setOnlyEditable] = useQueryState<Flag>("girilebilir", "");
  const [onlyOverridden, setOnlyOverridden] = useQueryState<Flag>("yazilan", "");
  const [hideEmpty, setHideEmpty] = useQueryState<Flag>("dolu", "");
  /** Telefon: tek ay görünümünün ayı (?ay=YYYY-AA) ve süzgeç sayfası */
  const [rawMonth, setPhoneMonth] = useQueryState<string>("ay", "");
  const phoneMonth = defaultMonth(months, rawMonth, currentMonth, latestMonth);
  const phoneIdx = [{ m: phoneMonth, i: months.indexOf(phoneMonth) }];
  const [sheetOpen, setSheetOpen] = useState(false);

  const visibleIdx = months
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => {
      if (view === "son" && latestMonth) return m === latestMonth;
      if (view === "aktif" && activeMonths.length) return activeMonths.includes(m);
      return true;
    });
  const profitable = strip.filter((s) => s.tone === "good").length;
  const losing = strip.filter((s) => s.tone === "bad").length;
  const latestIdx = latestMonth ? months.indexOf(latestMonth) : -1;

  // Satır süzgeçleri yalnızca görünen aylara bakar ("boş" = görünen aylarda değer yok). Izgara görünen aylarla,
  // telefondaki tek ay görünümü yalnızca seçili ayla süzülür.
  const filterFor = (idx: { m: string; i: number }[]) => {
    const isOverridden = (r: GridRow) => r.def.kind === "auto" && idx.some(({ i }) => r.cells[i].overridden);
    const isEmpty = (r: GridRow) => idx.every(({ i }) => !r.cells[i].value);
    const rowMatches = (sec: GridSection, r: GridRow) =>
      (bolum === "tumu" || sec.key === bolum) &&
      matches(`${r.def.label} ${sec.label}`, q) &&
      (!onlyEditable || r.def.editable) &&
      (!onlyOverridden || isOverridden(r)) &&
      (!hideEmpty || !isEmpty(r));
    const shownSections = sections.map((sec) => ({ ...sec, rows: sec.rows.filter((r) => rowMatches(sec, r)) })).filter((sec) => sec.rows.length > 0);
    // Açık gün satırı bölümsüz, her zaman girilebilir; "üzerine yazılan" süzgecinde yer almaz
    const showOpenDays =
      bolum === "tumu" &&
      matches(soz.acikGunSayisi, q) &&
      !onlyOverridden &&
      (!hideEmpty || idx.some(({ i }) => openDays[i] !== null && openDays[i] !== 0));
    const shownRows = shownSections.reduce((a, s) => a + s.rows.length, 0) + (showOpenDays ? 1 : 0);
    return { shownSections, showOpenDays, shownRows, isOverridden };
  };
  const { shownSections, showOpenDays, shownRows, isOverridden } = filterFor(visibleIdx);
  const phone = filterFor(phoneIdx);

  const allRows = sections.flatMap((s) => s.rows);
  const totalRows = allRows.length + 1;
  const overriddenCount = allRows.filter(isOverridden).length;
  const editableCount = allRows.filter((r) => r.def.editable).length + (openDaysLocked ? 0 : 1);
  const filtered = q.trim() !== "" || bolum !== "tumu" || onlyEditable === "1" || onlyOverridden === "1" || hideEmpty === "1";
  const clearFilters = () => {
    setQ("");
    clearQuery(FILTER_KEYS);
  };
  const chips: ActiveFilter[] = [];
  if (bolum !== "tumu") chips.push({ key: "bolum", label: sections.find((s) => s.key === bolum)?.label ?? bolum, onRemove: () => setBolum("tumu") });
  if (onlyEditable) chips.push({ key: "girilebilir", label: soz.girilebilir, onRemove: () => setOnlyEditable("") });
  if (onlyOverridden) chips.push({ key: "yazilan", label: soz.uzerineYazilan, onRemove: () => setOnlyOverridden("") });
  if (hideEmpty) chips.push({ key: "dolu", label: soz.boslarGizli, onRemove: () => setHideEmpty("") });

  /** Telefondaki hücre sayfasının kaydı; hata metni döner (eylem atarsa da: ağ kesildi, panel güncellendi; E-51) */
  async function savePlan(month: string, field: CellField, rowKey: string, plan: Extract<CellEditPlan, { action: "save" | "clear" }>): Promise<string | null> {
    const amount = plan.action === "clear" ? null : plan.amount;
    try {
      const res =
        field === "revenue"
          ? await setMonthField(month, "posRevenue", amount, writeBranch)
          : field === "openDays"
            ? await setMonthField(month, "openDays", amount, writeBranch)
            : await setPnlCell(month, rowKey, amount, plan.action === "save" ? plan.note : undefined);
      return res.ok ? null : res.error;
    } catch (e) {
      return actionErrorText(e, "kayit");
    }
  }

  async function save(month: string, key: string, v: number | null, hadNote?: boolean, kasa?: boolean): Promise<void> {
    let res: Awaited<ReturnType<typeof setPnlCell>>;
    const kart = hucreKarti(month, key, writeBranch);
    try {
      res =
        key === "revenue"
          ? await setMonthField(month, "posRevenue", v, writeBranch)
          : key === "openDays"
            ? await setMonthField(month, "openDays", v, writeBranch)
            : await setPnlCell(month, key, v);
    } catch (e) {
      // Hücre eski değerine döner; kaydedilip kaydedilmediği bilinmiyorsa yenileyip bakması söylenir (E-51)
      return toastUnreachable(e, kart);
    }
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.dismiss(kart);
    // Elle yazılan ciro / açık gün boşaltılınca kasa raporlarının değeri geri gelir
    if (v === null && kasa) toast.success(key === "revenue" ? soz.ciroKasaya : soz.gunKasaya);
    // Boşaltılan hücrenin notu da silinir: sessizce kaybolmasın
    else if (v === null && hadNote) toast(soz.bosNotuDa);
  }

  /** Not penceresi: satır ve ay bilgisiyle */
  function openNote(month: string, i: number, def: PnlRowDef, c: PnlCell, amountText: string) {
    setNoteTarget({
      month,
      rowKey: def.key,
      title: `${def.label} · ${monthLabel(month)}`,
      kind: def.kind === "manual" ? "manual" : "auto",
      amountText,
      value: c.value,
      computed: c.computed,
      overridden: c.overridden,
      note: c.note ?? null,
    });
  }
  const notedCount = sections.reduce((a, sec) => a + sec.rows.reduce((b, r) => b + r.cells.filter((c) => c.note).length, 0), 0);

  return (
    <Card>
      <CardHeader
        icon={<CalendarRange />}
        title={soz.tabloBaslik(year)}
        description={
          <>
            <span className="md:hidden">{soz.telefonAciklama}</span>
            <span className="max-md:hidden">{soz.masaAciklama}</span>
          </>
        }
        // Telefonda tek ay görünümü var; ay seçimi aşağıda
        actionsClassName="max-md:hidden"
        actions={
          <Segmented<MonthView>
            label={soz.gosterilenAylar}
            value={view === "aktif" && !activeMonths.length ? "12" : view}
            onChange={setView}
            options={[
              ...(activeMonths.length ? [{ value: "aktif" as const, label: soz.aktifAylar, count: activeMonths.length }] : []),
              { value: "12", label: soz.onIkiAy },
              ...(latestIdx >= 0 ? [{ value: "son" as const, label: soz.sonAyAdi(ayAdi(months[latestIdx])) }] : []),
            ]}
          />
        }
      />

      <CardContent className="pb-4">
        <Well className="p-3 sm:p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
            <p className="text-[13px] font-medium text-ink">
              {soz.aylaraGore}
              <span className="ml-2 font-normal text-ink-mute tabular">
                <AnimatedNumber value={profitable} format={(v) => num(v)} />{soz.karliAy}<AnimatedNumber value={losing} format={(v) => num(v)} />{soz.zararliAy}
              </span>
            </p>
            <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-mute">
              <LegendItem tone="good">{soz.kar}</LegendItem>
              <LegendItem tone="bad">{soz.zarar}</LegendItem>
              <LegendItem tone="warn">{soz.ciroGirilmedi}</LegendItem>
              <LegendItem tone="empty">{soz.veriYok}</LegendItem>
            </ul>
          </div>
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, ease: EASE_OUT }}
          >
            {/* Şerit beyaz kuyuda: çerçevenin boşluğu da beyaz olsun (bileşen panel zeminine göre çizer). md'den itibaren
                verisi olan son ay çerçeveli; telefonda aşağıdaki tek ay görünümünün ayı çerçeveli ve aya dokununca o ay açılır.
                Telefonda şerit kuyunun yan payına 6 px taşar: 375 px'te (343 px içerik) her ayın düğmesi 24 px'ten geniş, 53 px
                yüksek (12 × 44 px tek satıra sığmaz; 44 px'lik eşdeğeri tek ay görünümünün yapışkan ay seçicisi). */}
            <SegmentStrip segments={strip} activeKey={latestMonth} showLabels className="[&_li]:ring-offset-surface max-md:hidden" />
            <div className="relative -mx-1.5 md:hidden">
              {/* Ekran okuyucu ayları üzerine konan düğmelerden okur */}
              <div aria-hidden="true">
                <SegmentStrip segments={strip} activeKey={phoneMonth} showLabels className="[&_li]:ring-offset-surface" />
              </div>
              <div role="group" aria-label={soz.aySecin} className="absolute inset-0 flex">
                {strip.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => setPhoneMonth(s.key)}
                    aria-pressed={s.key === phoneMonth}
                    aria-label={soz.buAyiGoster(s.label)}
                    className="min-w-0 flex-1 cursor-pointer rounded-md focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none"
                  />
                ))}
              </div>
            </div>
          </motion.div>
        </Well>
      </CardContent>

      {/* Telefon: arama + "Süzgeç" düğmesi; seçimler alt sayfada */}
      <div role="search" className="space-y-2.5 px-4 pb-3 md:hidden">
        <div className="flex items-center gap-2">
          <SearchField value={q} onChange={setQ} placeholder={soz.kalemAra} label={soz.kalemAraUzun} shortcut={false} className="flex-1 [&_input]:h-11" />
          <FilterButton count={chips.length} onClick={() => setSheetOpen(true)} />
        </div>
        <ActiveFilters items={chips} />
        {filtered ? (
          <p className="text-[13px] text-ink-mute tabular" aria-live="polite">
            <span className="font-semibold text-ink">{phone.shownRows}</span>{soz.kalemSayisi(totalRows)}
          </p>
        ) : null}
      </div>
      <Dialog
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={soz.suzgec}
        description={soz.suzgecOzeti(monthLabel(phoneMonth), phone.shownRows, totalRows)}
        footer={
          <>
            <Button variant="ghost" className={SHEET_BTN} disabled={!filtered} onClick={clearFilters}>
              {soz.temizle}
            </Button>
            <Button className={SHEET_BTN} onClick={() => setSheetOpen(false)}>
              {phone.shownRows ? soz.kalemiGoster(phone.shownRows) : soz.kapat}
            </Button>
          </>
        }
      >
        <div className="space-y-3 pb-2 max-sm:[&_select]:h-12">
          <Field label={soz.bolum} htmlFor="pnl-m-bolum">
            <Select id="pnl-m-bolum" value={bolum} onChange={(e) => setBolum(e.target.value)}>
              <option value="tumu">{soz.tumBolumler}</option>
              {sections.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label} ({s.rows.length})
                </option>
              ))}
            </Select>
          </Field>
          <ToggleRow
            title={soz.yalnizGirilebilir}
            description={soz.girilebilirSayisi(editableCount)}
            checked={onlyEditable === "1"}
            onChange={(on) => setOnlyEditable(on ? "1" : "")}
            label={soz.yalnizGirilebilirKalem}
            onText={soz.acik}
            offText={soz.kapali}
          />
          <ToggleRow
            title={soz.yalnizYazilan}
            description={soz.yazilanAciklama}
            checked={onlyOverridden === "1"}
            onChange={(on) => setOnlyOverridden(on ? "1" : "")}
            label={soz.yalnizYazilanKalem}
            onText={soz.acik}
            offText={soz.kapali}
          />
          <ToggleRow
            title={soz.boslariGizle}
            description={soz.bosAciklama}
            checked={hideEmpty === "1"}
            onChange={(on) => setHideEmpty(on ? "1" : "")}
            label={soz.bosKalemGizle}
            onText={soz.acik}
            offText={soz.kapali}
          />
        </div>
      </Dialog>

      <div className="space-y-3 px-5 pb-3 max-md:hidden">
        <FilterBar active={filtered} onClear={clearFilters} shown={shownRows} total={totalRows} unit={soz.kalem}>
          <SearchField value={q} onChange={setQ} placeholder={soz.kalemAra} label={soz.kalemAraUzun} className="w-full sm:w-64" />
          <Select value={bolum} onChange={(e) => setBolum(e.target.value)} aria-label={soz.bolum} className="w-auto max-sm:flex-1 pointer-coarse:h-11">
            <option value="tumu">{soz.tumBolumler}</option>
            {sections.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label} ({s.rows.length})
              </option>
            ))}
          </Select>
          <FilterChip active={onlyEditable === "1"} onToggle={() => setOnlyEditable(onlyEditable ? "" : "1")} count={editableCount}>
            {soz.girilebilir}
          </FilterChip>
          <FilterChip active={onlyOverridden === "1"} onToggle={() => setOnlyOverridden(onlyOverridden ? "" : "1")} count={overriddenCount}>
            {soz.uzerineYazilan}
          </FilterChip>
          <FilterChip active={hideEmpty === "1"} onToggle={() => setHideEmpty(hideEmpty ? "" : "1")}>
            {soz.boslariGizle}
          </FilterChip>
        </FilterBar>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-ink-mute">
          <span className="flex items-center gap-1.5">
            <span className="cell-input inline-flex h-6 items-center rounded-md bg-surface px-1.5 font-semibold tabular ring-1 ring-line ring-inset">123</span>
            {soz.elleGirilen}
          </span>
          <span className="flex items-center gap-1.5">
            <span className="relative inline-flex h-6 w-9 items-center rounded-md bg-info-soft ring-1 ring-line ring-inset">
              <span className="absolute top-1 right-1 size-1.5 rounded-full bg-info" />
            </span>
            {soz.uzerineYazilmis}
            <InfoTip text={soz.siliniceDoner} />
          </span>
          <span className="flex items-center gap-1.5">
            <span className="relative inline-flex h-6 w-9 items-center rounded-md bg-surface ring-1 ring-line ring-inset">
              <span className="absolute top-0 left-0 size-0 rounded-tl-md border-t-[7px] border-r-[7px] border-t-warn border-r-transparent" />
            </span>
            {soz.notluHucre(notedCount ? ` (${notedCount})` : "")}
            <InfoTip text={soz.notluBilgi} />
          </span>
        </div>
      </div>

      <MonthView
        months={months}
        month={phoneMonth}
        onMonth={setPhoneMonth}
        activeMonths={activeMonths}
        sections={sections}
        shownSections={phone.shownSections}
        showOpenDays={phone.showOpenDays}
        openDays={openDays}
        openDaysKasa={openDaysKasa}
        openDaysManual={openDaysManual}
        dims={dims}
        monthNotes={monthNotes}
        currentMonth={currentMonth}
        onMonthNote={setMonthNoteFor}
        onSave={savePlan}
        expectedDebts={expectedDebts}
        asilposSwitch={asilposSwitch}
        openDaysLocked={openDaysLocked}
        role={role}
      />
      <ExpectedDebtsNote months={visibleIdx.map((v) => v.m)} expected={expectedDebts} className="max-md:hidden" />

      {shownRows === 0 ? (
        <div className="max-md:hidden">
          <EmptyState
            title={soz.suzgecBos}
            description={soz.suzgecBosAlt}
            action={
              <Button size="sm" variant="secondary" onClick={clearFilters}>
                {soz.suzgeciTemizle}
              </Button>
            }
          />
        </div>
      ) : (
        // Tablo kendi içinde kayar: başlık satırı ve kalem sütunu kaydırırken yerinde kalır. `isolate`: sabit
        // hücrelerin z sırası tablonun içinde kalır, telefondaki üst çubuğun (z-30) üzerine çıkmaz.
        <TableWrap className="isolate max-h-[calc(100dvh-7rem)] overflow-y-auto px-0 pb-0 max-md:hidden">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <TH sticky className={cn(STICKY, "top-0 z-30")}>
                  {soz.kalemBaslik}
                </TH>
                {visibleIdx.map(({ m, i }) => (
                  <TH key={m} numeric className={cn(HEAD, "min-w-24 px-1.5 sm:min-w-28")}>
                    {/* Ay adı ay notunu açar; not varsa yanında ⓘ ile okunur */}
                    <span className="inline-flex items-center justify-end gap-1 px-1">
                      {monthNotes[i] ? <InfoTip text={monthNotes[i]} /> : null}
                      <button
                        type="button"
                        onClick={() => setMonthNoteFor(i)}
                        title={monthNotes[i] ? soz.ayNotunuDuzenle(ayAdi(m)) : soz.ayIcinNot(ayAdi(m))}
                        aria-label={soz.ayNotuEtiket(ayAdi(m), year, monthNotes[i] ? `: ${monthNotes[i]}` : soz.ekleEk)}
                        className="cursor-pointer rounded-md px-1 underline decoration-transparent decoration-dotted underline-offset-4 hover:decoration-ink-quiet focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none"
                      >
                        {ayAdi(m)}
                      </button>
                    </span>
                    {m === currentMonth ? <span className="block px-2 text-[11px] font-normal text-ink-mute">{soz.buAyBaslik}</span> : null}
                  </TH>
                ))}
                <TH numeric className={cn(YEAR_COL, HEAD_YEAR, "min-w-28 text-ink sm:min-w-32")}>
                  {soz.yilSutunu(year)}
                  {yearNote ? (
                    <span className="flex items-center justify-end gap-1 text-[11px] font-normal text-ink-mute">
                      {yearNote.short}
                      <InfoTip text={yearNote.long} />
                    </span>
                  ) : null}
                </TH>
              </tr>
            </thead>
            <tbody>
              {showOpenDays ? (
                <tr className={cn(ROW, "[&>td]:border-t-0")}>
                  <TD sticky className={cn(STICKY, "py-1.5 font-medium")}>
                    <span className="flex items-center gap-1.5">
                      {soz.acikGunSayisi}
                      <InfoTip
                        text={soz.acikGunBilgi(openDaysLocked ? ` ${openDaysLocked}` : "")}
                      />
                    </span>
                  </TD>
                  {visibleIdx.map(({ m, i }) => {
                    // Kasa raporlarından gelen açık gün hesaplanan gibi: elle yazılan onun üzerine yazılmıştır
                    const kasa = openDaysKasa?.[i] ?? null;
                    // "Tümü" birden çok şubenin toplamıyken yazılmaz (yazılan tek şubenin ay satırına inerdi)
                    if (openDaysLocked) {
                      return (
                        <td key={m} className={cn(CELL, "text-right")}>
                          <span
                            className={cn("block px-2 py-1 whitespace-nowrap tabular text-ink-mute", openDays[i] === null && "text-ink-quiet")}
                            title={openDaysLocked ?? (kasa !== null && !(openDaysManual ? openDaysManual[i] !== null : false) ? soz.kasadan : undefined)}
                          >
                            {fmt(openDays[i], "days")}
                            {openDays[i] !== null ? <span className="text-ink-quiet">/{dims[i]}</span> : null}
                          </span>
                        </td>
                      );
                    }
                    return (
                      <td key={m} className={CELL}>
                        <EditableCell
                          value={openDays[i]}
                          computed={kasa}
                          overridden={openDaysManual ? openDaysManual[i] !== null : openDays[i] !== null}
                          kind={kasa !== null ? "auto" : "manual"}
                          computedLabel={soz.kasadan}
                          format="days"
                          label={soz.enFazla(soz.acikGunSayisi, ayAdi(m), dims[i])}
                          col={m}
                          suffix={`/${dims[i]}`}
                          validate={(v) => openDaysError(m, v, dil)}
                          onSave={(v) => save(m, "openDays", v, false, kasa !== null)}
                        />
                      </td>
                    );
                  })}
                  <td className={cn(YEAR_COL, "font-semibold text-ink")}>{soz.gunToplami(num(openDays.reduce<number>((a, v) => a + (v ?? 0), 0)))}</td>
                </tr>
              ) : null}
              {shownSections.map((sec) => (
                <SectionRows key={sec.key} sec={sec} visibleIdx={visibleIdx} current={currentMonth} onSave={save} onNote={openNote} role={role} />
              ))}
            </tbody>
          </table>
        </TableWrap>
      )}

      {noteTarget ? <CellNoteDialog key={`${noteTarget.month}-${noteTarget.rowKey}`} target={noteTarget} onClose={() => setNoteTarget(null)} /> : null}
      {monthNoteFor !== null ? <MonthNoteDialog month={months[monthNoteFor]} note={monthNotes[monthNoteFor]} branchId={writeBranch} locked={openDaysLocked} onClose={() => setMonthNoteFor(null)} /> : null}

      <CardFooter className="justify-start gap-2 max-md:hidden">
        <RotateCcw size={14} className="shrink-0 text-ink-quiet" aria-hidden="true" />
        <span>
          {soz.altBilgi1}
          <ArrowUpRight size={13} className="inline align-[-2px]" aria-hidden="true" />{soz.altBilgi2}
          <Link href="/panel/faturalar" className="font-medium text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink">
            {soz.faturalar}
          </Link>{soz.altBilgi3}
        </span>
      </CardFooter>
    </Card>
  );
}

/**
 * Şerit açıklaması. Örnek kare, şeridin kendisiyle (SegmentStrip) çizilir:
 * renkler paylaşılan bileşende tanımlı, burada tekrar yazılmaz.
 */
function LegendItem({ tone, children }: { tone: StripMonth["tone"]; children: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <div aria-hidden="true" className="flex">
        <SegmentStrip segments={[{ key: tone, tone, label: children }]} className="w-2.5 [&_ul]:h-2.5" />
      </div>
      {children}
    </li>
  );
}

/**
 * Kaynak bağlantısı simgesi (rowLink): satırın adında (personel, sabit gider: her ay aynı sayfa) ya da girilebilen
 * hücrenin solunda (stok sayımı, satışlar: o ayın sayfası). Girilemeyen hücrede tutarın kendisi bağlantıdır
 */
function SourceLink({ link, label, className }: { link: RowLink; label: string; className?: string }) {
  const soz = useMetin(gelirGiderTablo);
  return (
    <Link
      href={link.href}
      aria-label={soz.kaynakAc(label, link.label)}
      title={`${link.label} ›`}
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-md text-ink-quiet transition-colors hover:bg-surface hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none pointer-coarse:size-9",
        className,
      )}
    >
      <ArrowUpRight size={14} aria-hidden="true" />
    </Link>
  );
}

function SectionRows({
  sec,
  visibleIdx,
  current,
  onSave,
  onNote,
  role,
}: {
  /** Bakanın rolü: bağlantılar rolün açabildiği ekranlara */
  role: Role;
  sec: GridSection;
  visibleIdx: { m: string; i: number }[];
  /** "Bu ay": stok sayımı bağlantısı sonraki aylara gitmez */
  current: string;
  onSave: (month: string, key: string, v: number | null, hadNote?: boolean, kasa?: boolean) => Promise<unknown>;
  onNote: (month: string, i: number, def: PnlRowDef, c: PnlCell, amountText: string) => void;
}) {
  const dil = useDil();
  const soz = useMetin(gelirGiderTablo);
  const fmt = useFmt();
  const ayAdi = useAyAdi();
  return (
    <>
      <tr>
        <TD sticky className={cn(STICKY, "pt-6 pb-2 text-[13px] font-semibold text-ink-soft")}>
          {sec.label}
        </TD>
        <td colSpan={visibleIdx.length} className="pt-6 pb-2" />
        {/* Yıl sütununun gri şeridi bölüm başlığında da kesilmesin */}
        <td className={cn(YEAR_COL, "pt-6 pb-2")} />
      </tr>
      {sec.rows.map(({ def, cells, total }) => {
        const isProfit = def.key === "profit" || def.key === "ratio:profit";
        const tone = (v: number | null) => (v !== null && v < 0 ? "text-bad" : isProfit && v !== null && v > 0 ? "text-good" : null);
        // Her ay aynı kaynak (personel, sabit giderler): satırın adında tek bağlantı
        const rowSource = rowLinkFor(role, rowLink(def.key, current, {}, dil));
        return (
          <tr key={`${sec.key}-${def.key}`} className={cn(ROW, def.strong && "font-semibold [&>td]:border-line-strong")}>
            <TD sticky className={cn(STICKY, "py-1.5", def.strong ? "text-ink" : "text-ink-soft")}>
              <span className="flex items-center gap-1.5">
                <span className="min-w-0">
                  {def.label}
                  {def.sub ? <span className="block text-xs leading-4 font-normal text-ink-mute max-sm:line-clamp-2">{def.sub}</span> : null}
                </span>
                {def.hint ? <InfoTip text={def.hint} className="shrink-0" /> : null}
                {rowSource?.scope === "row" ? <SourceLink link={rowSource} label={def.label} /> : null}
              </span>
            </TD>
            {visibleIdx.map(({ m, i }) => {
              const c = cells[i];
              // Aylık ciro kasa raporlarından geliyorsa hesaplanan hücre gibi (elle yazılan mavi, boşaltınca kasaya döner)
              const kasa = def.key === "revenue" && c.computed !== null;
              // Bu ayın kaynağı (faturalar, harcamalar, stok sayımı, komisyon, satışlar); faturasız ayda yok
              const link = rowLinkFor(role, rowLink(def.key, m, { value: c.value, current }, dil));
              const monthLink = link?.scope === "month" ? link : null;
              // Geçerlilik aralığının dışındaki sabit gider kalemi (bitmiş ya da başlamamış): boş hücreye yeni tutar yazılmaz
              // (sunucu da reddeder: setPnlCell, fixed-expense-rules.ts); önceden yazılmış tutar düzenlenir ve silinir
              const locked = c.outOfRange && !c.overridden;
              return (
                <td key={m} className={cn(CELL, "text-right")}>
                  {def.editable && !locked ? (
                    <EditableCell
                      value={c.value}
                      computed={c.computed}
                      overridden={c.overridden}
                      kind={kasa ? "auto" : def.kind}
                      computedLabel={kasa ? soz.kasadan : undefined}
                      format={def.format}
                      label={`${def.label} · ${ayAdi(m)}`}
                      col={m}
                      note={c.note}
                      outOfRange={c.outOfRange}
                      info={c.info}
                      warn={c.warn}
                      tag={c.tag}
                      source={monthLink ? <SourceLink link={monthLink} label={`${def.label} · ${ayAdi(m)}`} /> : null}
                      onSave={async (v) => {
                        await onSave(m, def.key, v, !!c.note, kasa);
                      }}
                      // Ciro ay bilgisidir (Satışlar ile ortak): notu ay notunda
                      onNote={def.key === "revenue" ? undefined : (text) => onNote(m, i, def, c, text)}
                    />
                  ) : monthLink ? (
                    // Girilemeyen hücre kaynağından gelir: tutara tıklayınca o ayın faturaları / harcamaları açılır
                    <Link
                      href={monthLink.href}
                      title={`${monthLink.label} ›`}
                      aria-label={soz.hucreAc(def.label, ayAdi(m), fmt(c.value, def.format), monthLink.label)}
                      className={cn(
                        "block rounded-md px-2 py-1 whitespace-nowrap tabular underline decoration-line-strong decoration-dotted underline-offset-4 transition-colors hover:bg-surface hover:text-ink hover:decoration-ink-quiet focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none",
                        def.strong ? "text-ink" : "text-ink-mute",
                        tone(c.value),
                      )}
                    >
                      {fmt(c.value, def.format)}
                      {c.tag ? <CellTag tag={c.tag} /> : null}
                    </Link>
                  ) : (
                    <span
                      className={cn(
                        "block px-2 py-1 whitespace-nowrap tabular",
                        def.strong ? "text-ink" : "text-ink-mute",
                        tone(c.value),
                        c.value === null && "text-ink-quiet",
                      )}
                      title={locked ? gelirGiderKural(dil).kilitliHucre : c.info}
                    >
                      {fmt(c.value, def.format)}
                      {c.tag ? <CellTag tag={c.tag} /> : null}
                    </span>
                  )}
                </td>
              );
            })}
            <td className={cn(YEAR_COL, def.strong ? "font-semibold text-ink" : "text-ink-soft", tone(total))}>{fmt(total, def.format)}</td>
          </tr>
        );
      })}
    </>
  );
}
